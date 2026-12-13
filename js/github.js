/**
 * GitHub REST API ক্লায়েন্ট। সব কল ব্রাউজার থেকে সরাসরি api.github.com-এ যায়।
 * Token শুধু Authorization header-এ যায়; URL, log বা DOM-এ কখনো বসে না।
 */
const API = 'https://api.github.com';
const BASE_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
};
export const WORKFLOW_FILE = 'build-apk.yml';

export class GitHubError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = extra.code || null;
    this.isRateLimit = Boolean(extra.isRateLimit);
    this.rateLimitReset = extra.rateLimitReset || '';
    this.retryAfter = extra.retryAfter || '';
    this.errors = Array.isArray(extra.errors) ? extra.errors : [];
  }
}

async function buildHttpError(res) {
  let body = null;
  try {
    body = await res.json();
  } catch { /* ignore */ }
  let message = typeof body?.message === 'string' ? body.message : '';
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  const remaining = res.headers?.get?.('x-ratelimit-remaining');
  const rateLimitReset = res.headers?.get?.('x-ratelimit-reset') || '';
  const retryAfter = res.headers?.get?.('retry-after') || '';
  const isRateLimit = res.status === 429 || (res.status === 403 && (remaining === '0' || /rate limit/i.test(message)));

  let code = 'API_ERROR';
  if (res.status === 401) {
    code = 'BAD_TOKEN';
    if (!message) message = 'Bad credentials';
  } else if (isRateLimit) {
    code = 'RATE_LIMIT';
  } else if (res.status === 403) {
    code = 'FORBIDDEN';
    if (!message) message = 'Forbidden';
  } else if (res.status === 404) {
    code = 'NOT_FOUND';
  } else if (res.status === 422) {
    code = 'VALIDATION_FAILED';
    const detail = errors.map((e) => e?.message || e?.code).filter(Boolean).join('; ');
    if (detail && (!message || !message.includes(detail))) {
      message = message ? `${message} (${detail})` : detail;
    }
  }

  return new GitHubError(res.status, message || `GitHub error ${res.status}`, {
    code,
    isRateLimit,
    rateLimitReset,
    retryAfter,
    errors,
  });
}

export function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function toBytes(content) {
  if (content instanceof Uint8Array) return content;
  if (typeof Blob !== 'undefined' && content instanceof Blob) {
    return new Uint8Array(await content.arrayBuffer());
  }
  throw new TypeError('Unsupported content type');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createGitHub(token) {
  async function request(path, { method = 'GET', body } = {}) {
    const url = path.startsWith('https://') ? path : `${API}${path}`;
    const headers = { ...BASE_HEADERS, Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) {
      throw await buildHttpError(res);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  async function commitFiles(repo, branch, { add, remove = [], message, onProgress }) {
    const uploadedShas = new Map();
    const total = add.size;
    let done = 0;

    for (const [path, content] of add) {
      const bytes = await toBytes(content);
      const blob = await request(`/repos/${repo}/git/blobs`, {
        method: 'POST',
        body: { content: bytesToBase64(bytes), encoding: 'base64' },
      });
      uploadedShas.set(path, blob.sha);
      done += 1;
      if (onProgress) onProgress(done, total, 'blob');
    }

    if (onProgress) onProgress(total, total, 'commit');

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const ref = await request(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
        const parent = ref.object.sha;
        const parentCommit = await request(`/repos/${repo}/git/commits/${parent}`);
        const entries = [];
        for (const [path, sha] of uploadedShas) {
          entries.push({ path, mode: '100644', type: 'blob', sha });
        }
        for (const path of remove) entries.push({ path, mode: '100644', type: 'blob', sha: null });
        const tree = await request(`/repos/${repo}/git/trees`, {
          method: 'POST',
          body: { base_tree: parentCommit.tree.sha, tree: entries },
        });
        const commit = await request(`/repos/${repo}/git/commits`, {
          method: 'POST',
          body: { message, tree: tree.sha, parents: [parent] },
        });
        await request(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
          method: 'PATCH',
          body: { sha: commit.sha, force: false },
        });
        return commit.sha;
      } catch (err) {
        const retryable = err instanceof GitHubError && (err.status === 409 || err.status === 422);
        if (!retryable || attempt === 3) throw err;
        await sleep(800);
      }
    }
    throw new GitHubError(500, 'commit ব্যর্থ');
  }

  return {
    request,
    commitFiles,
    getUser: () => request('/user'),
    async getRepo(repo) {
      try {
        return await request(`/repos/${repo}`);
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return null;
        throw err;
      }
    },
    async createRepo(name, { description = 'BDTOOL Android APK & AAB workspace — managed by BD Tool', isPrivate = true } = {}) {
      const repo = await request('/user/repos', {
        method: 'POST',
        body: { name, private: Boolean(isPrivate), auto_init: true, description },
      });
      await sleep(1200);
      return repo;
    },
    async updateRepoVisibility(repo, isPrivate) {
      return request(`/repos/${repo}`, {
        method: 'PATCH',
        body: { private: Boolean(isPrivate) },
      });
    },
    listRepos: () =>
      request('/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member'),
    listPublicRepos: (username) =>
      request(`/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed`),
    listBranches: (repo) => request(`/repos/${repo}/branches?per_page=100`),
    getTree: (repo, branch) => request(`/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`),
    getBlob: (repo, sha) => request(`/repos/${repo}/git/blobs/${sha}`),
    async listDir(repo, path) {
      try {
        const res = await request(`/repos/${repo}/contents/${path}`);
        return Array.isArray(res) ? res : [];
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return [];
        throw err;
      }
    },
    async getContent(repo, path) {
      try {
        return await request(`/repos/${repo}/contents/${path}`);
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return null;
        throw err;
      }
    },
    putContent: (repo, path, bytes, message, sha) =>
      request(`/repos/${repo}/contents/${path}`, {
        method: 'PUT',
        body: { message, content: bytesToBase64(bytes), ...(sha ? { sha } : {}) },
      }),
    async dispatch(repo, branch, buildId, runLabel) {
      const inputs = runLabel ? { build_id: buildId, run_label: runLabel } : { build_id: buildId };
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        try {
          return await request(`/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
            method: 'POST',
            body: { ref: branch, inputs },
          });
        } catch (err) {
          const retryable = err instanceof GitHubError && (err.status === 404 || err.status === 422);
          if (!retryable || attempt === 5) throw err;
          await sleep(1500);
        }
      }
      return null;
    },
    async listRuns(repo) {
      try {
        const data = await request(
          `/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=50`,
        );
        return data.workflow_runs ?? [];
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return [];
        throw err;
      }
    },
    async listRunJobs(repo, runId) {
      try {
        const data = await request(`/repos/${repo}/actions/runs/${runId}/jobs`);
        return data.jobs ?? [];
      } catch {
        return [];
      }
    },
    async listRunArtifacts(repo, runId) {
      try {
        const data = await request(`/repos/${repo}/actions/runs/${runId}/artifacts`);
        return data.artifacts ?? [];
      } catch {
        return [];
      }
    },
    async getJobAnnotations(repo, jobId) {
      try {
        const data = await request(`/repos/${repo}/check-runs/${jobId}/annotations`);
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    },
    async listReleases(repo) {
      try {
        return (await request(`/repos/${repo}/releases?per_page=50`)) ?? [];
      } catch {
        return [];
      }
    },
    async downloadReleaseAsset(assetUrl, blobUrl = null) {
      const targetBlobUrl = blobUrl
        ? (String(blobUrl).startsWith('https://') ? blobUrl : `${API}${blobUrl}`)
        : null;
      if (targetBlobUrl) {
        const blobRes = await fetch(targetBlobUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github.raw+json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (!blobRes.ok) {
          throw await buildHttpError(blobRes);
        }
        return blobRes.blob();
      }

      const url = String(assetUrl || '').startsWith('https://') ? assetUrl : `${API}${assetUrl}`;
      let res;
      try {
        res = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/octet-stream',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
      } catch (err) {
        if (err instanceof TypeError) {
          throw new GitHubError(0, 'CORS_ASSET_BLOCKED');
        }
        throw err;
      }
      if (!res.ok) {
        throw await buildHttpError(res);
      }
      return res.blob();
    },
    async downloadRunArtifact(archiveDownloadUrl) {
      const url = String(archiveDownloadUrl || '').startsWith('https://')
        ? archiveDownloadUrl
        : `${API}${archiveDownloadUrl}`;
      let res;
      try {
        res = await fetch(url, {
          method: 'GET',
          headers: {
            ...BASE_HEADERS,
            Authorization: `Bearer ${token}`,
          },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
      } catch (err) {
        if (err instanceof TypeError) {
          throw new GitHubError(0, 'CORS_ASSET_BLOCKED');
        }
        throw err;
      }
      if (!res.ok) {
        throw await buildHttpError(res);
      }
      return res.blob();
    },
  };
}
