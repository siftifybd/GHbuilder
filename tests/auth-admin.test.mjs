import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AuthPolicyError,
  GITHUB_OAUTH_SCOPE_TIERS,
  emptyGitHubTokenPermissions,
  evaluateGitHubScopes,
  inspectGitHubTokenPermissions,
  verifyClassicTokenDirect,
} from '../js/firebase-auth.js';
import { normalizeSystemSettings, redactSecrets } from '../js/firebase-config.js?v=17';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules;

/**
 * Lightweight RTDB rule simulator mirroring database.rules.json semantics
 * to verify authorization rules locally when Firebase Emulator is not running.
 */
function makeRtdbSnap(rootObj, segs) {
  let cur = rootObj;
  for (const s of segs) {
    if (cur == null || typeof cur !== 'object') {
      cur = undefined;
      break;
    }
    cur = cur[s];
  }
  return {
    exists: () => cur !== undefined && cur !== null,
    val: () => (cur === undefined ? null : cur),
    isString: () => typeof cur === 'string',
    isNumber: () => typeof cur === 'number',
    isBoolean: () => typeof cur === 'boolean',
    hasChild: (k) => Boolean(cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, k) && cur[k] !== undefined && cur[k] !== null),
    hasChildren: (keys) => Boolean(cur && typeof cur === 'object' && keys.every((k) => Object.prototype.hasOwnProperty.call(cur, k) && cur[k] !== undefined && cur[k] !== null)),
    child: (rel) => makeRtdbSnap(cur, String(rel).split('/').filter(Boolean)),
  };
}

function makeRtdbHarness(initialData = {}) {
  const state = structuredClone(initialData);

  function cloneVal(v) {
    return v === undefined ? null : structuredClone(v);
  }

  function evalExpr(expr, ctx) {
    const jsExpr = expr.replace(/\.contains\(/g, '.includes(');
    const fn = new Function(
      'auth',
      'root',
      'data',
      'newData',
      '$uid',
      '$annId',
      '$projectId',
      '$buildId',
      '$logId',
      `return (${jsExpr});`,
    );
    return Boolean(
      fn(
        ctx.auth,
        ctx.root,
        ctx.data,
        ctx.newData,
        ctx.params.$uid,
        ctx.params.$annId,
        ctx.params.$projectId,
        ctx.params.$buildId,
        ctx.params.$logId,
      ),
    );
  }

  function findRuleChain(segs) {
    const chain = [];
    const params = {};
    let node = RULES;
    chain.push({ node, pathSegs: [] });
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      if (!node || typeof node !== 'object') break;
      if (node[seg]) {
        node = node[seg];
      } else {
        const wildcard = Object.keys(node).find((k) => k.startsWith('$'));
        if (!wildcard) {
          node = null;
          break;
        }
        params[wildcard] = seg;
        node = node[wildcard];
      }
      chain.push({ node, pathSegs: segs.slice(0, i + 1) });
    }
    return { chain, params };
  }

  function canRead(auth, pathStr) {
    const segs = pathStr.split('/').filter(Boolean);
    const { chain, params } = findRuleChain(segs);
    const rootSnap = makeRtdbSnap(state, []);
    for (const item of chain) {
      const rule = item.node?.['.read'];
      if (rule === true) return true;
      if (typeof rule === 'string') {
        const dataSnap = makeRtdbSnap(state, item.pathSegs);
        if (evalExpr(rule, { auth, root: rootSnap, data: dataSnap, newData: dataSnap, params })) {
          return true;
        }
      }
    }
    return false;
  }

  function write(auth, pathStr, value) {
    const segs = pathStr.split('/').filter(Boolean);
    const { chain, params } = findRuleChain(segs);
    const rootSnap = makeRtdbSnap(state, []);

    let writePermitted = false;
    for (const item of chain) {
      const rule = item.node?.['.write'];
      if (rule === true) {
        writePermitted = true;
        break;
      }
      if (typeof rule === 'string') {
        const dataSnap = makeRtdbSnap(state, item.pathSegs);
        const newDataSnap = makeRtdbSnap({ val: value }, ['val']);
        if (evalExpr(rule, { auth, root: rootSnap, data: dataSnap, newData: newDataSnap, params })) {
          writePermitted = true;
          break;
        }
      }
    }
    if (!writePermitted) {
      const err = new Error(`PERMISSION_DENIED: write to ${pathStr}`);
      err.code = 'PERMISSION_DENIED';
      throw err;
    }

    const leaf = chain[chain.length - 1]?.node;
    if (leaf && typeof leaf['.validate'] === 'string') {
      const dataSnap = makeRtdbSnap(state, segs);
      const newDataSnap = makeRtdbSnap({ val: value }, ['val']);
      const valid = evalExpr(leaf['.validate'], { auth, root: rootSnap, data: dataSnap, newData: newDataSnap, params });
      if (!valid) {
        const err = new Error(`VALIDATION_FAILED: write to ${pathStr}`);
        err.code = 'PERMISSION_DENIED';
        throw err;
      }
    }

    let target = state;
    for (let i = 0; i < segs.length - 1; i += 1) {
      if (!target[segs[i]] || typeof target[segs[i]] !== 'object') target[segs[i]] = {};
      target = target[segs[i]];
    }
    const last = segs[segs.length - 1];
    if (value === null) delete target[last];
    else target[last] = cloneVal(value);
  }

  return { state, canRead, write };
}

test('RTDB Rules: Admin / Super Admin authorization without Custom Claims & last Super Admin protection', () => {
  const db = makeRtdbHarness({
    admins: {
      uid_super: { email: 'owner@example.com', role: 'super_admin', status: 'active', createdAt: 1765600000000 },
      uid_admin: { email: 'mod@example.com', role: 'admin', status: 'active', createdAt: 1765600000000 },
      uid_disabled: { email: 'off@example.com', role: 'admin', status: 'disabled', createdAt: 1765600000000 },
    },
    users: {
      uid_user1: {
        profile: { uid: 'uid_user1', email: 'u1@example.com', displayName: 'User 1', createdAt: 1765600000000 },
        status: { role: 'user', accountStatus: 'active', approvalStatus: 'approved' },
      },
    },
    system: {
      settings: {
        googleLoginEnabled: true,
        githubOAuthEnabled: true,
        classicTokenEnabled: true,
        registrationEnabled: true,
        manualApprovalEnabled: false,
        maintenanceMode: false,
      },
    },
  });

  const superAuth = { uid: 'uid_super', token: { email: 'owner@example.com', email_verified: true } };
  const adminAuth = { uid: 'uid_admin', token: { email: 'mod@example.com', email_verified: true } };
  const disabledAuth = { uid: 'uid_disabled', token: { email: 'off@example.com', email_verified: true } };
  const mismatchEmailAuth = { uid: 'uid_super', token: { email: 'attacker@example.com', email_verified: true } };
  const unverifiedAuth = { uid: 'uid_super', token: { email: 'owner@example.com', email_verified: false } };
  const normalUserAuth = { uid: 'uid_user1', token: { email: 'u1@example.com', email_verified: true } };

  // Super Admin & Admin reads
  assert.equal(db.canRead(superAuth, 'admins/uid_super'), true);
  assert.equal(db.canRead(superAuth, 'admins'), true);
  assert.equal(db.canRead(adminAuth, 'admins/uid_admin'), true);
  assert.equal(db.canRead(adminAuth, 'admins'), false);

  // Disabled, email mismatch, unverified, and normal users cannot access admin privileges
  assert.equal(db.canRead(mismatchEmailAuth, 'admins/uid_super'), false);
  assert.equal(db.canRead(unverifiedAuth, 'users'), false);
  assert.equal(db.canRead(disabledAuth, 'users'), false);
  assert.equal(db.canRead(normalUserAuth, 'admins'), false);
  assert.equal(db.canRead(normalUserAuth, 'admins/uid_super'), false);
  assert.equal(db.canRead(normalUserAuth, 'adminLogs'), false);

  // Admin cannot self-promote to Super Admin or change settings
  assert.throws(() => db.write(adminAuth, 'admins/uid_admin', {
    email: 'mod@example.com', role: 'super_admin', status: 'active', createdAt: 1765600000000,
  }), { code: 'PERMISSION_DENIED' });
  assert.throws(() => db.write(adminAuth, 'system/settings', {
    googleLoginEnabled: true, githubOAuthEnabled: true, classicTokenEnabled: true, registrationEnabled: false, manualApprovalEnabled: false,
  }), { code: 'PERMISSION_DENIED' });

  // Normal user cannot write /admins or promote themselves
  assert.throws(() => db.write(normalUserAuth, 'admins/uid_user1', {
    email: 'u1@example.com', role: 'super_admin', status: 'active', createdAt: 1765600000000,
  }), { code: 'PERMISSION_DENIED' });

  // Super Admin cannot disable, demote, or delete themselves (guards last active Super Admin)
  assert.throws(() => db.write(superAuth, 'admins/uid_super', null), { code: 'PERMISSION_DENIED' });
  assert.throws(() => db.write(superAuth, 'admins/uid_super', {
    email: 'owner@example.com', role: 'admin', status: 'active', createdAt: 1765600000000,
  }), { code: 'PERMISSION_DENIED' });
  assert.throws(() => db.write(superAuth, 'admins/uid_super', {
    email: 'owner@example.com', role: 'super_admin', status: 'disabled', createdAt: 1765600000000,
  }), { code: 'PERMISSION_DENIED' });

  // Super Admin CAN add a second admin & update system settings
  db.write(superAuth, 'admins/uid_new_mod', {
    email: 'newmod@example.com', role: 'admin', status: 'active', createdAt: 1765600001000,
  });
  assert.equal(db.state.admins.uid_new_mod.role, 'admin');

  db.write(superAuth, 'system/settings', {
    googleLoginEnabled: true, githubOAuthEnabled: false, classicTokenEnabled: true, registrationEnabled: false, manualApprovalEnabled: true, maintenanceMode: false,
  });
  assert.equal(db.state.system.settings.registrationEnabled, false);
});

test('RTDB Rules: User isolation, Registration OFF, Manual Approval, Suspension & Append-Only Logs', () => {
  const db = makeRtdbHarness({
    admins: {
      uid_admin: { email: 'mod@example.com', role: 'admin', status: 'active', createdAt: 1765600000000 },
    },
    users: {
      uid_existing: {
        profile: { uid: 'uid_existing', email: 'ex@example.com', createdAt: 1765600000000 },
        status: { role: 'user', accountStatus: 'active', approvalStatus: 'approved' },
        projects: { p1: { id: 'p1', appName: 'Private App' } },
      },
      uid_suspended: {
        profile: { uid: 'uid_suspended', email: 'sus@example.com', createdAt: 1765600000000 },
        status: { role: 'user', accountStatus: 'suspended', approvalStatus: 'approved' },
      },
    },
    system: {
      settings: {
        googleLoginEnabled: true,
        githubOAuthEnabled: true,
        classicTokenEnabled: true,
        registrationEnabled: false,
        manualApprovalEnabled: true,
        maintenanceMode: false,
      },
    },
  });

  const adminAuth = { uid: 'uid_admin', token: { email: 'mod@example.com', email_verified: true } };
  const existingAuth = { uid: 'uid_existing', token: { email: 'ex@example.com', email_verified: true } };
  const newAuth = { uid: 'uid_new', token: { email: 'new@example.com', email_verified: true } };
  const suspendedAuth = { uid: 'uid_suspended', token: { email: 'sus@example.com', email_verified: true } };

  // Existing user can access own data even when registrationEnabled=false, cannot access another user's private projects
  assert.equal(db.canRead(existingAuth, 'users/uid_existing/projects/p1'), true);
  assert.equal(db.canRead(newAuth, 'users/uid_existing/projects/p1'), false);

  // Registration OFF blocks new user profile/status creation in RTDB
  assert.throws(() => db.write(newAuth, 'users/uid_new/profile', {
    uid: 'uid_new', email: 'new@example.com', createdAt: 1765600000000,
  }), { code: 'PERMISSION_DENIED' });
  assert.throws(() => db.write(newAuth, 'users/uid_new/status', {
    role: 'user', accountStatus: 'active', approvalStatus: 'approved',
  }), { code: 'PERMISSION_DENIED' });

  // Enable registration with manualApprovalEnabled=true
  db.state.system.settings.registrationEnabled = true;

  // New user CANNOT self-approve when manualApprovalEnabled=true
  assert.throws(() => db.write(newAuth, 'users/uid_new/status', {
    role: 'user', accountStatus: 'active', approvalStatus: 'approved',
  }), { code: 'PERMISSION_DENIED' });

  // New user CAN create pending status and profile
  db.write(newAuth, 'users/uid_new/profile', { uid: 'uid_new', email: 'new@example.com', createdAt: 1765600002000 });
  db.write(newAuth, 'users/uid_new/status', { role: 'user', accountStatus: 'pending', approvalStatus: 'pending' });

  // Pending user CANNOT write projects or builds
  assert.throws(() => db.write(newAuth, 'users/uid_new/projects/p2', { id: 'p2', appName: 'Blocked' }), { code: 'PERMISSION_DENIED' });

  // Pending user CANNOT later elevate themselves to active or admin
  assert.throws(() => db.write(newAuth, 'users/uid_new/status', { role: 'user', accountStatus: 'active', approvalStatus: 'approved' }), { code: 'PERMISSION_DENIED' });

  // Admin approves new user & appends audit log (cannot overwrite/delete existing audit log)
  db.write(adminAuth, 'users/uid_new/status', { role: 'user', accountStatus: 'active', approvalStatus: 'approved' });
  db.write(adminAuth, 'adminLogs/log1', {
    id: 'log1', actorUid: 'uid_admin', actorEmail: 'mod@example.com', action: 'user_approve', target: 'uid_new', details: 'Approved', createdAt: 1765600003000,
  });
  assert.throws(() => db.write(adminAuth, 'adminLogs/log1', {
    id: 'log1', actorUid: 'uid_admin', actorEmail: 'mod@example.com', action: 'tamper', target: 'uid_new', details: 'Tampered', createdAt: 1765600004000,
  }), { code: 'PERMISSION_DENIED' });

  // Approved user CAN create project without token fields; token fields blocked by .validate
  db.write(newAuth, 'users/uid_new/projects/p2', { id: 'p2', appName: 'Approved App' });
  assert.throws(() => db.write(newAuth, 'users/uid_new/projects/p3', { id: 'p3', appName: 'Bad', token: 'ghp_1234567890' }), { code: 'PERMISSION_DENIED' });

  // Suspended user blocked from writing projects
  assert.throws(() => db.write(suspendedAuth, 'users/uid_suspended/projects/px', { id: 'px', appName: 'Blocked' }), { code: 'PERMISSION_DENIED' });
});

test('Direct Classic Token verification rejects invalid/insufficient-scope tokens and redacts secrets', async () => {
  const sampleToken = 'ghp_ValidUnitTestingToken1234567890';
  const fetchMock = async (_url, init) => {
    const authHdr = init?.headers?.Authorization;
    if (authHdr === `Bearer ${sampleToken}`) {
      return {
        ok: true,
        status: 200,
        headers: { get: (h) => (h.toLowerCase() === 'x-oauth-scopes' ? 'repo, workflow' : '') },
        json: async () => ({ id: 9001, login: 'apon-dev', name: 'Apon Dev', avatar_url: 'https://avatars.githubusercontent.com/u/9001' }),
      };
    }
    if (authHdr === 'Bearer ghp_missing_scope_1234567890') {
      return {
        ok: true,
        status: 200,
        headers: { get: (h) => (h.toLowerCase() === 'x-oauth-scopes' ? 'read:user' : '') },
        json: async () => ({ id: 9002, login: 'limited-user' }),
      };
    }
    return {
      ok: false,
      status: 401,
      headers: { get: () => '' },
      json: async () => ({ message: 'Bad credentials' }),
    };
  };

  await assert.rejects(
    () => verifyClassicTokenDirect('', fetchMock),
    (e) => e instanceof AuthPolicyError && e.code === 'MISSING_GITHUB_TOKEN',
  );
  await assert.rejects(
    () => verifyClassicTokenDirect('ghp_missing_scope_1234567890', fetchMock),
    (e) => e instanceof AuthPolicyError && e.code === 'INSUFFICIENT_TOKEN_SCOPES',
  );
  await assert.rejects(
    () => verifyClassicTokenDirect('ghp_invalid_token_xyz', fetchMock),
    (e) => e instanceof AuthPolicyError && e.code === 'INVALID_GITHUB_TOKEN',
  );

  const ok = await verifyClassicTokenDirect(sampleToken, fetchMock);
  assert.equal(ok.ok, true);
  assert.equal(ok.profile.githubUsername, 'apon-dev');
  assert.deepEqual(ok.scopes, ['repo', 'workflow']);
  assert.equal(ok.tokenPermissions.capabilities.dispatchWorkflow, true);
  assert.equal(ok.tokenPermissions.capabilities.createPrivateRepo, true);

  const settings = normalizeSystemSettings({ maintenanceMode: true, googleLoginEnabled: false });
  assert.equal(settings.maintenanceModeEnabled, true);
  assert.equal(settings.googleLoginEnabled, false);
  assert.match(redactSecrets(`Failed with ${sampleToken}`), /\[REDACTED_TOKEN\]/);
});

test('GitHub OAuth minimum scope tiers & real x-oauth-scopes capability evaluation', async () => {
  assert.deepEqual(GITHUB_OAUTH_SCOPE_TIERS.identity, ['read:user']);
  assert.deepEqual(GITHUB_OAUTH_SCOPE_TIERS.public_workspace, ['public_repo', 'workflow']);
  assert.deepEqual(GITHUB_OAUTH_SCOPE_TIERS.full_workspace, ['repo', 'workflow']);

  const identityOnly = evaluateGitHubScopes('read:user', true);
  assert.equal(identityOnly.capabilities.identity, true);
  assert.equal(identityOnly.capabilities.listPublicRepos, true);
  assert.equal(identityOnly.capabilities.listPrivateRepos, false);
  assert.equal(identityOnly.capabilities.createPublicRepo, false);
  assert.equal(identityOnly.capabilities.uploadSourcePublic, false);
  assert.equal(identityOnly.capabilities.dispatchWorkflow, false);
  assert.equal(identityOnly.capabilities.accessPublicArtifacts, false);

  const publicTier = evaluateGitHubScopes('public_repo, workflow', true);
  assert.equal(publicTier.capabilities.createPublicRepo, true);
  assert.equal(publicTier.capabilities.uploadSourcePublic, true);
  assert.equal(publicTier.capabilities.dispatchWorkflow, true);
  assert.equal(publicTier.capabilities.accessPublicArtifacts, true);
  assert.equal(publicTier.capabilities.createPrivateRepo, false);
  assert.equal(publicTier.capabilities.listPrivateRepos, false);

  const fullTier = evaluateGitHubScopes('repo, workflow', true);
  assert.equal(fullTier.capabilities.createPrivateRepo, true);
  assert.equal(fullTier.capabilities.listPrivateRepos, true);
  assert.equal(fullTier.capabilities.uploadSourcePrivate, true);
  assert.equal(fullTier.capabilities.dispatchWorkflow, true);
  assert.equal(fullTier.capabilities.accessPrivateArtifacts, true);
  assert.equal(fullTier.capabilities.accessPrivateReleases, true);

  // Missing x-oauth-scopes header must NOT fake write capabilities
  const unverifiedHeader = evaluateGitHubScopes('', false);
  assert.equal(unverifiedHeader.scopesHeaderPresent, false);
  assert.equal(unverifiedHeader.capabilities.uploadSourcePublic, false);
  assert.equal(unverifiedHeader.capabilities.dispatchWorkflow, false);

  const emptyPerms = emptyGitHubTokenPermissions('NO_TOKEN');
  assert.equal(emptyPerms.hasToken, false);
  assert.equal(emptyPerms.capabilities.identity, false);
  assert.equal(emptyPerms.capabilities.dispatchWorkflow, false);

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: (h) => (h.toLowerCase() === 'x-oauth-scopes' ? 'public_repo, workflow' : '') },
    json: async () => ({ id: 4242, login: 'gh-oauth-user', name: 'OAuth User', avatar_url: 'https://avatars.githubusercontent.com/u/4242' }),
  });
  const inspected = await inspectGitHubTokenPermissions('gho_sample_oauth_token_1234', mockFetch);
  assert.equal(inspected.hasToken, true);
  assert.deepEqual(inspected.scopes, ['public_repo', 'workflow']);
  assert.equal(inspected.profile.githubUsername, 'gh-oauth-user');
  assert.equal(inspected.capabilities.dispatchWorkflow, true);
  assert.equal(inspected.capabilities.createPrivateRepo, false);
});

test('GitHub OAuth is primary login option, uses credentialFromResult, and never persists tokens', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const oauthPos = html.indexOf('id="oauthLoginBox"');
  const googlePos = html.indexOf('id="googleLoginBox"');
  const classicPos = html.indexOf('id="classicTokenLoginBox"');
  assert.ok(oauthPos > 0 && googlePos > oauthPos && classicPos > googlePos, 'Expected GitHub OAuth first, Google second, Classic Token third');
  assert.match(html, /id="githubPermissionsCard"/);
  assert.match(html, /id="reauthPublicBtn"/);
  assert.match(html, /id="reauthFullBtn"/);

  const fbAuthJs = fs.readFileSync(path.join(ROOT, 'js/firebase-auth.js'), 'utf8');
  assert.match(fbAuthJs, /GithubAuthProvider\?\.credentialFromResult/);
  assert.doesNotMatch(fbAuthJs, /localStorage\.setItem/);
  assert.doesNotMatch(fbAuthJs, /sessionStorage\.setItem/);
  assert.match(fbAuthJs, /signInWithGitHubOAuthFirebase\(\{ scopeTier = 'identity' \}/);
  assert.match(fbAuthJs, /authMod\.linkWithRedirect/);
  assert.match(fbAuthJs, /effectiveToken = tokenPermissions\.hasToken \? githubAccessToken : null/);

  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(appJs, /function clearActiveGitHubCredentials\(/);
  assert.match(appJs, /if \(app\.token\) clearActiveGitHubCredentials\('BAD_TOKEN'\)/);
});
