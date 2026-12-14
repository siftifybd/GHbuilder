/* BD Tool (BDTOOL) Project-First Studio Panel — Zero inline scripts, strict DOM escaping via textContent. */
import { createGitHub, base64ToBytes, GitHubError } from './github.js?v=16';
import { generateProject, sealProjectAssets } from './android.js?v=16';
import { getLang, setLang, t, applyStatic, LANGS, LANG_NAMES } from './i18n.js?v=16';
import { formatTotalBuildDisplay, initFirebaseStats, readCachedTotalBuilds } from './firebase-stats.js?v=17';
import { AuthPolicyError, DEFAULT_SYSTEM_SETTINGS, getFirebaseClients } from './firebase-config.js?v=17';
import {
  changeAccountEmailFirebase,
  changePasswordWithReauthFirebase,
  completeRedirectOAuthIfPresent,
  emptyGitHubTokenPermissions,
  evaluateEmailGateAccess,
  evaluatePasswordStrength,
  fetchPublicPolicyAndAnnouncements,
  inspectGitHubTokenPermissions,
  mapFirebaseAuthError,
  maskEmailAddress,
  reauthorizeGitHubOAuthFirebase,
  recordBuildToFirebase,
  refreshEmailVerificationStatusFirebase,
  registerWithEmailPasswordFirebase,
  requireVerifiedEmailSession,
  resendVerificationEmailFirebase,
  sendPasswordResetFirebase,
  signInWithEmailPasswordFirebase,
  signInWithGitHubOAuthFirebase,
  signInWithGoogleFirebase,
  signOutFirebaseUser,
  subscribePublicPolicyAndAnnouncements,
  syncFirebaseSessionIfSignedIn,
  syncProjectToFirebase,
  updateDisplayNameFirebase,
  validateEmailFormat,
  verifyClassicTokenDirect,
} from './firebase-auth.js?v=18';
import {
  GHBRIDGE_SNIPPETS,
  HTML_STARTER_TEMPLATES,
  auditProjectReadiness,
  buildZipArchive,
  drawAdaptiveIconCanvas,
  drawFeatureGraphicCanvas,
  generateAppAdsTxt,
  generateAssetLinksJson,
  generateGhbuilderBadgeMarkdown,
  generatePrivacyPolicy,
  generatePublicRepoBundle,
  renderQrSvgElement,
  translateBuildAnnotation,
} from './studio-kit.js?v=16';
import {
  ADMOB_APP_RE,
  ADMOB_UNIT_RE,
  ALLOWED_MIN_SDK,
  ARCHIVE_RETENTION_DAYS,
  DEFAULT_PERMISSIONS,
  LIMITS,
  REPO_RE,
  VERSION_RE,
  getArchiveStatus,
  isSafeBranch,
  isValidPackageName,
  isValidWebsiteUrl,
  isZip,
  makeProjectSlug,
  makeRunLabel,
  normalizeAllowedDomains,
  normalizeBottomNavStyle,
  normalizeBottomTabs,
  normalizeBuildVariant,
  normalizeDeepLinkHost,
  normalizeDeepLinkScheme,
  normalizeHexColor,
  normalizeHttpsOptionalUrl,
  normalizeOfflineMode,
  normalizeOrientation,
  normalizeRepoPath,
  normalizeVersionCode,
  normalizeWebsiteUrl,
  parseGithubRepoRef,
  partitionArchivedItems,
} from './validate.js?v=16';

const WORKFLOW_PATH = '.github/workflows/build-apk.yml';
const DEFAULT_BUILD_REPO = 'BDTOOL';
const SESSION_KEY = 'ghb.session';
const ACCOUNTS_KEY = 'ghb.accounts';
const ACCOUNTS_MIGRATED_KEY = 'ghb.accounts.migrated';
const META_KEY = 'ghb.meta';
const APPS_KEY = 'ghb.apps';
const ARCHIVE_KEY = 'ghb.archive';
const THEME_KEY = 'ghb.theme';
const COUNTED_BUILDS_KEY = 'ghb.countedBuilds';
const ENC = new TextEncoder();
const DEC = new TextDecoder();
const SAFE_LINK = /^https:\/\/(github\.com|([a-z0-9-]+\.)?githubusercontent\.com|api\.github\.com)\//;

const NAV_ICON_KEYS = ['home', 'search', 'cart', 'user', 'news', 'star'];
const NAV_PREVIEW_SVG_PATHS = Object.freeze({
  home: 'M10,20V14H14V20H19V12H22L12,3L2,12H5V20H10Z',
  search: 'M15.5,14H14.71L14.43,13.73C15.41,12.59 16,11.11 16,9.5C16,5.91 13.09,3 9.5,3C5.91,3 3,5.91 3,9.5C3,13.09 5.91,16 9.5,16C11.11,16 12.59,15.41 13.73,14.43L14,14.71V15.5L19,20.49L20.49,19L15.5,14M9.5,14C7.01,14 5,11.99 5,9.5C5,7.01 7.01,5 9.5,5C11.99,5 14,7.01 14,9.5C14,11.99 11.99,14 9.5,14Z',
  cart: 'M7,18C5.9,18 5.01,18.9 5.01,20C5.01,21.1 5.9,22 7,22C8.1,22 9,21.1 9,20C9,18.9 8.1,18 7,18ZM17,18C15.9,18 15.01,18.9 15.01,20C15.01,21.1 15.9,22 17,22C18.1,22 19,21.1 19,20C19,18.9 18.1,18 17,18ZM7.17,14.75L7.2,14.63L8.1,13H15.55C16.3,13 16.96,12.59 17.3,11.97L21.16,4.96L19.42,4H19.41L18.31,6L15.55,11H8.53L8.4,10.73L6.16,6L5.21,4L4.27,2H1V4H3L6.6,11.59L5.25,14.04C5.09,14.32 5,14.65 5,15C5,16.1 5.9,17 7,17H19V15H7.42C7.29,15 7.17,14.89 7.17,14.75Z',
  user: 'M12,12C14.21,12 16,10.21 16,8C16,5.79 14.21,4 12,4C9.79,4 8,5.79 8,8C8,10.21 9.79,12 12,12ZM12,14C9.33,14 4,15.34 4,18V20H20V18C20,15.34 14.67,14 12,14Z',
  news: 'M20,3H4C2.9,3 2,3.9 2,5V19C2,20.1 2.9,21 4,21H20C21.1,21 22,20.1 22,19V5C22,3.9 21.1,3 20,3ZM14,17H6V15H14V17ZM18,13H6V11H18V13ZM18,9H6V7H18V9Z',
  star: 'M12,17.27L18.18,21L16.54,13.97L22,9.24L14.81,8.62L12,2L9.19,8.62L2,9.24L7.45,13.97L5.82,21L12,17.27Z',
});

function parseLaunchRepoQuery() {
  try {
    const sp = new URLSearchParams(window.location.search);
    const rawRepo = sp.get('repo');
    if (!rawRepo) return null;
    const repo = parseGithubRepoRef(rawRepo) || (REPO_RE.test(rawRepo.trim()) ? rawRepo.trim() : null);
    if (!repo) return null;
    const branchRaw = sp.get('branch') || '';
    const folderRaw = sp.get('folder') || '';
    const nameRaw = sp.get('name') || '';
    return {
      repo,
      branch: isSafeBranch(branchRaw) ? branchRaw : '',
      folder: folderRaw ? (normalizeRepoPath(folderRaw) || '') : '',
      appName: nameRaw.trim().slice(0, 40),
    };
  } catch {
    return null;
  }
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const app = {
  token: null,
  gh: null,
  authMethod: null,
  firebaseUser: null,
  accountStatus: 'active',
  systemSettings: { ...DEFAULT_SYSTEM_SETTINGS },
  announcements: [],
  memoryTokens: new Map(),
  memoryPermissions: new Map(),
  tokenPermissions: emptyGitHubTokenPermissions('UNINITIALIZED'),
  policyUnsub: null,
  bootDone: false,
  lastActiveScreen: 'website',
  pendingVerifyEmail: '',
  pendingResetEmail: '',
  userProfileMeta: null,
  verifyCooldownTimer: null,
  verifyCooldownUntil: 0,
  resetCooldownTimer: null,
  resetCooldownUntil: 0,
  verifyRedirectTimer: null,
  repo: null,
  repoIsPrivate: true,
  repoVerified: false,
  branch: null,
  user: null,
  demoMode: false,
  repoList: null,
  branchesCache: new Map(),
  tree: null,
  template: null,
  polls: new Map(),
  setupKey: null,
  apps: [],
  archive: [],
  releases: [],
  runs: [],
  activeProject: null,
  pendingArchiveTarget: null,
  projectFilter: 'all',
  repackagingFrom: null,
  ghFetching: 0,
  activeKeystore: null,
  loadedIconImg: null,
  loadedIconDataUrl: '',
  deferredInstallPrompt: null,
  lastPanelIdx: 0,
  lastWsTabIdx: 0,
  activeKitSubtab: 'releases',
  previewMode: 'splash',
  previewBlobUrl: null,
  studioBlobUrl: null,
  activePreviewNavIdx: 0,
  urlRepoSpec: parseLaunchRepoQuery(),
  repoSha256Map: new Map(),
  totalBuilds: readCachedTotalBuilds() ?? 0,
};

/* ============ থিম ও অফলাইন / PWA ============ */
function applyTheme(theme) {
  const resolved = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', resolved);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', resolved === 'dark' ? '#090714' : '#6d28d9');
  const txt = $('#themeToggleText');
  if (txt) txt.textContent = resolved === 'dark' ? 'Dark' : 'Light';
  try { localStorage.setItem(THEME_KEY, resolved); } catch { /* ignore */ }
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
  applyTheme(saved === 'dark' ? 'dark' : 'light');
}

function currentEffectiveTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function toggleThemeAnimated(event) {
  const next = currentEffectiveTheme() === 'dark' ? 'light' : 'dark';
  const btn = $('#themeToggle');
  if (btn) {
    btn.classList.remove('is-switching');
    void btn.offsetWidth;
    btn.classList.add('is-switching');
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (!document.startViewTransition || reducedMotion) {
    if (!reducedMotion) {
      document.documentElement.classList.add('theme-animating');
      clearTimeout(toggleThemeAnimated.fallbackTimer);
      toggleThemeAnimated.fallbackTimer = setTimeout(() => {
        document.documentElement.classList.remove('theme-animating');
      }, 380);
    }
    applyTheme(next);
    return;
  }

  const rect = btn?.getBoundingClientRect();
  const x = event?.clientX > 0 ? event.clientX : rect ? rect.left + rect.width / 2 : window.innerWidth - 48;
  const y = event?.clientY > 0 ? event.clientY : rect ? rect.top + rect.height / 2 : 28;
  const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  const transition = document.startViewTransition(() => {
    applyTheme(next);
  });
  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
        },
        {
          duration: 540,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      );
    })
    .catch(() => {});
}

function updateOfflineUI() {
  const banner = $('#offlineBanner');
  if (banner) banner.hidden = navigator.onLine !== false;
}

function updatePwaInstallUI() {
  const standalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const btn = $('#pwaInstallBtn');
  const iosHint = $('#pwaIosHint');
  const badge = $('#pwaInstalledBadge');
  if (!btn || !iosHint || !badge) return;

  badge.hidden = !standalone;
  btn.hidden = standalone || !app.deferredInstallPrompt;
  iosHint.hidden = standalone || Boolean(app.deferredInstallPrompt) || !isIos;
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  app.deferredInstallPrompt = e;
  updatePwaInstallUI();
});

window.addEventListener('appinstalled', () => {
  app.deferredInstallPrompt = null;
  updatePwaInstallUI();
});

window.addEventListener('online', updateOfflineUI);
window.addEventListener('offline', updateOfflineUI);

/* ============ স্টোরেজ (টোকেন কখনো localStorage/sessionStorage-এ সংরক্ষণ হয় না) ============ */
function scrubLegacySessionTokens() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const rawSess = store.getItem(SESSION_KEY);
      if (rawSess) {
        const parsed = JSON.parse(rawSess);
        if (parsed && typeof parsed === 'object' && 'token' in parsed) {
          delete parsed.token;
          store.setItem(SESSION_KEY, JSON.stringify(parsed));
        }
      }
    } catch { /* ignore */ }
    try {
      const rawAcc = store.getItem(ACCOUNTS_KEY);
      if (rawAcc) {
        const list = JSON.parse(rawAcc);
        if (Array.isArray(list) && list.some((x) => x && typeof x === 'object' && 'token' in x)) {
          const clean = list
            .filter((x) => x && typeof x === 'object' && x.login)
            .map((x) => {
              const copy = { ...x };
              delete copy.token;
              return copy;
            });
          store.setItem(ACCOUNTS_KEY, JSON.stringify(clean));
        }
      }
    } catch { /* ignore */ }
  }
}

function readSession() {
  scrubLegacySessionTokens();
  try {
    const raw = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    delete parsed.token;
    return parsed;
  } catch {
    return null;
  }
}

function accountScopeId() {
  if (app.demoMode) return 'demo';
  const login = String(app.user?.login || '').trim().toLowerCase();
  return login;
}

function accountStorageKey(base) {
  const scope = accountScopeId();
  return scope ? `${base}.${scope}` : base;
}

function normalizeAuthMethod(val) {
  if (val === 'github_oauth' || val === 'google' || val === 'password' || val === 'classic_token') return val;
  return 'classic_token';
}

function readAccountsFromStore(store, rememberFlag) {
  try {
    const raw = JSON.parse(store.getItem(ACCOUNTS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x === 'object' && x.login)
      .map((x) => ({
        login: String(x.login).trim(),
        name: String(x.name || '').trim(),
        avatarUrl: String(x.avatarUrl || '').trim(),
        authMethod: normalizeAuthMethod(x.authMethod),
        repo: String(x.repo || `${x.login}/${DEFAULT_BUILD_REPO}`).trim(),
        branch: String(x.branch || 'main').trim() || 'main',
        repoIsPrivate: x.repoIsPrivate !== false,
        remember: rememberFlag,
        addedAt: String(x.addedAt || new Date().toISOString()),
      }));
  } catch {
    return [];
  }
}

function readSavedAccounts() {
  scrubLegacySessionTokens();
  const byLogin = new Map();
  for (const item of [...readAccountsFromStore(sessionStorage, false), ...readAccountsFromStore(localStorage, true)]) {
    byLogin.set(item.login.toLowerCase(), item);
  }
  return Array.from(byLogin.values()).sort((a, b) => a.addedAt.localeCompare(b.addedAt));
}

function writeSavedAccounts(accounts) {
  const persisted = [];
  const transient = [];
  for (const acc of accounts) {
    if (!acc?.login) continue;
    const sanitized = {
      login: String(acc.login).trim(),
      name: String(acc.name || '').trim(),
      avatarUrl: String(acc.avatarUrl || '').trim(),
      authMethod: normalizeAuthMethod(acc.authMethod),
      repo: String(acc.repo || `${acc.login}/${DEFAULT_BUILD_REPO}`).trim(),
      branch: String(acc.branch || 'main').trim() || 'main',
      repoIsPrivate: acc.repoIsPrivate !== false,
      remember: Boolean(acc.remember),
      addedAt: String(acc.addedAt || new Date().toISOString()),
    };
    if (sanitized.remember) persisted.push(sanitized);
    else transient.push(sanitized);
  }
  try {
    if (persisted.length > 0) localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(persisted));
    else localStorage.removeItem(ACCOUNTS_KEY);
  } catch { /* ignore */ }
  try {
    if (transient.length > 0) sessionStorage.setItem(ACCOUNTS_KEY, JSON.stringify(transient));
    else sessionStorage.removeItem(ACCOUNTS_KEY);
  } catch { /* ignore */ }
}

function upsertSavedAccount(entry) {
  if (!entry?.login) return readSavedAccounts();
  const key = String(entry.login).trim().toLowerCase();
  if (entry.token) {
    app.memoryTokens.set(key, String(entry.token).trim());
  }
  if (entry.tokenPermissions?.hasToken) {
    app.memoryPermissions.set(key, entry.tokenPermissions);
  }
  const list = readSavedAccounts().filter((x) => x.login.toLowerCase() !== key);
  list.push({
    login: String(entry.login).trim(),
    name: String(entry.name || '').trim(),
    avatarUrl: String(entry.avatarUrl || '').trim(),
    authMethod: normalizeAuthMethod(entry.authMethod),
    repo: String(entry.repo || `${entry.login}/${DEFAULT_BUILD_REPO}`).trim(),
    branch: String(entry.branch || 'main').trim() || 'main',
    repoIsPrivate: entry.repoIsPrivate !== false,
    remember: Boolean(entry.remember),
    addedAt: String(entry.addedAt || new Date().toISOString()),
  });
  writeSavedAccounts(list);
  return list;
}

function removeSavedAccount(login) {
  if (!login) return readSavedAccounts();
  const target = String(login).toLowerCase();
  app.memoryTokens.delete(target);
  app.memoryPermissions.delete(target);
  const next = readSavedAccounts().filter((x) => x.login.toLowerCase() !== target);
  writeSavedAccounts(next);
  return next;
}

function ensureAccountMigration() {
  const scope = accountScopeId();
  if (!scope || scope === 'demo') return;
  try {
    if (localStorage.getItem(ACCOUNTS_MIGRATED_KEY)) return;
    if (readSavedAccounts().length > 1) return;
    for (const base of [META_KEY, APPS_KEY, ARCHIVE_KEY]) {
      const legacy = localStorage.getItem(base);
      const scoped = `${base}.${scope}`;
      if (legacy && !localStorage.getItem(scoped)) {
        localStorage.setItem(scoped, legacy);
      }
    }
    localStorage.setItem(ACCOUNTS_MIGRATED_KEY, scope);
  } catch { /* ignore */ }
}

function saveSession(data, remember) {
  clearSession();
  try {
    const clean = {
      login: String(data?.login || '').trim(),
      repo: String(data?.repo || '').trim(),
      authMethod: normalizeAuthMethod(data?.authMethod),
      repoIsPrivate: data?.repoIsPrivate !== false,
    };
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(clean));
  } catch { /* ignore */ }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
}

function readMeta() {
  try { return JSON.parse(localStorage.getItem(accountStorageKey(META_KEY)) || '{}'); } catch { return {}; }
}

function rememberBuild(id, info) {
  try {
    const meta = readMeta();
    meta[id] = info;
    const keys = Object.keys(meta).sort((a, b) => (meta[b].createdAt > meta[a].createdAt ? 1 : -1));
    const trimmed = {};
    for (const k of keys.slice(0, 120)) trimmed[k] = meta[k];
    localStorage.setItem(accountStorageKey(META_KEY), JSON.stringify(trimmed));
  } catch { /* ignore */ }
}

function updateBuildCounterUI(rawCount) {
  const count = Math.max(0, Math.floor(Number(rawCount) || 0));
  app.totalBuilds = count;
  const text = formatTotalBuildDisplay(count);
  const exactTitle = count.toLocaleString();
  const landingEl = $('#landingTotalBuildVal');
  if (landingEl) {
    landingEl.textContent = text;
    landingEl.title = exactTitle;
  }
  const settingsEl = $('#settingsTotalBuildVal');
  if (settingsEl) {
    settingsEl.textContent = text;
    settingsEl.title = exactTitle;
  }
}

function readCountedBuildIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(COUNTED_BUILDS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function recordSuccessfulBuildOnce(buildId, runInfo = null) {
  if (!buildId || app.demoMode) return;
  const counted = readCountedBuildIds();
  if (counted.includes(buildId)) return;

  try {
    const next = [...counted, buildId].slice(-200);
    localStorage.setItem(COUNTED_BUILDS_KEY, JSON.stringify(next));
  } catch { /* ignore */ }

  let metaEntry = null;
  try {
    const meta = readMeta();
    metaEntry = meta[buildId] || null;
    if (meta[buildId]) {
      meta[buildId] = { ...meta[buildId], pendingCount: false, recordedOutcome: true };
      localStorage.setItem(accountStorageKey(META_KEY), JSON.stringify(meta));
    }
  } catch { /* ignore */ }

  updateBuildCounterUI((app.totalBuilds || 0) + 1);
  recordBuildToFirebase({
    buildId,
    appName: runInfo?.name || metaEntry?.appName || 'App',
    packageName: metaEntry?.packageName || '',
    versionName: metaEntry?.versionName || '1.0.0',
    versionCode: metaEntry?.versionCode || 1,
    source: runInfo?.source || metaEntry?.sourceType || 'website',
    outputFormat: metaEntry?.outputFormat || 'apk',
    buildVariant: metaEntry?.buildVariant || 'release',
    runId: runInfo?.runId || null,
    logUrl: runInfo?.logUrl || null,
    downloadApk: runInfo?.downloadApk || null,
    downloadAab: runInfo?.downloadAab || null,
    status: 'completed',
    conclusion: 'success',
  }).catch(() => {});
}

function readLocalApps() {
  try { return JSON.parse(localStorage.getItem(accountStorageKey(APPS_KEY)) || '{}'); } catch { return {}; }
}

function projectKey(profile) {
  return profile.id || makeProjectSlug(profile.packageName || profile.appName || 'project');
}

function saveLocalApp(profile) {
  try {
    const map = readLocalApps();
    const key = projectKey(profile);
    profile.id = key;
    map[key] = profile;
    localStorage.setItem(accountStorageKey(APPS_KEY), JSON.stringify(map));
  } catch { /* ignore */ }
}

function removeLocalApp(key) {
  try {
    const map = readLocalApps();
    delete map[key];
    localStorage.setItem(accountStorageKey(APPS_KEY), JSON.stringify(map));
  } catch { /* ignore */ }
}

function readLocalArchive() {
  try { return JSON.parse(localStorage.getItem(accountStorageKey(ARCHIVE_KEY)) || '{}'); } catch { return {}; }
}

function writeLocalArchiveMap(items) {
  try {
    const map = {};
    for (const item of Array.isArray(items) ? items : Object.values(items || {})) {
      if (!item || typeof item !== 'object') continue;
      const key = projectKey(item);
      item.id = key;
      map[key] = item;
    }
    localStorage.setItem(accountStorageKey(ARCHIVE_KEY), JSON.stringify(map));
  } catch { /* ignore */ }
}

function saveLocalArchiveItem(item) {
  try {
    const map = readLocalArchive();
    const key = projectKey(item);
    item.id = key;
    map[key] = item;
    localStorage.setItem(accountStorageKey(ARCHIVE_KEY), JSON.stringify(map));
  } catch { /* ignore */ }
}

function removeLocalArchiveItem(key) {
  try {
    const map = readLocalArchive();
    delete map[key];
    localStorage.setItem(accountStorageKey(ARCHIVE_KEY), JSON.stringify(map));
  } catch { /* ignore */ }
}

async function deleteRepoFileIfPresent(path, commitMessage) {
  if (app.demoMode || !canWriteTargetRepo() || !app.repo || navigator.onLine === false) return;
  try {
    const existing = await app.gh.getContent(app.repo, path);
    if (existing?.sha) {
      await app.gh.request(`/repos/${app.repo}/contents/${path}`, {
        method: 'DELETE',
        body: { message: commitMessage, sha: existing.sha },
      });
    }
  } catch { /* ignore */ }
}

function purgeExpiredArchiveItems(items) {
  const { active, expired } = partitionArchivedItems(items);
  if (expired.length > 0) {
    writeLocalArchiveMap(active);
    for (const exp of expired) {
      const k = projectKey(exp);
      deleteRepoFileIfPresent(`.ghbuilder/archive/${k}.json`, `auto-expire archive ${k}`);
    }
  }
  return active;
}

/* ============ UI helpers ============ */
function notify(message, isError = false) {
  const n = $('#notice');
  n.textContent = message;
  n.classList.toggle('error', isError);
  n.hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { n.hidden = true; }, 4500);
}

function setBusy(btn, busy, customLabel) {
  if (!btn) return;
  btn.disabled = busy;
  btn.classList.toggle('is-busy', busy);
  if (busy) {
    btn.dataset.label ??= btn.textContent;
    btn.textContent = customLabel || t('submitting');
  } else if (btn.dataset.label) {
    btn.textContent = btn.dataset.label;
    delete btn.dataset.label;
  }
}

function setBootStatus(key = 'bootLoading') {
  const el = $('#bootMessage');
  if (el) el.textContent = t(key);
}

function showPushModal(fraction = 0.06, stageText = t('pushPreparing')) {
  $('#pushStageText').textContent = stageText;
  updatePushProgress(fraction, stageText);
  $('#pushOverlay').hidden = false;
}

function updatePushProgress(fraction, stageText) {
  const clamped = Math.max(0.04, Math.min(1, Number(fraction) || 0));
  $('#pushBarFill').style.transform = `scaleX(${clamped})`;
  $('#pushPercent').textContent = `${Math.round(clamped * 100)}%`;
  if (stageText) $('#pushStageText').textContent = stageText;
}

function hidePushModal() {
  $('#pushOverlay').hidden = true;
}

async function withGithubSpinner(fn) {
  app.ghFetching += 1;
  const el = $('#githubFetchIndicator');
  if (el) el.hidden = false;
  try {
    return await fn();
  } finally {
    app.ghFetching = Math.max(0, app.ghFetching - 1);
    if (el && app.ghFetching === 0) el.hidden = true;
  }
}

function renderAnnouncements(list = []) {
  app.announcements = Array.isArray(list) ? list : [];
  const mount = $('#announcementsMount');
  if (!mount) return;
  mount.replaceChildren();
  const active = app.announcements.filter((a) => a && a.active === true && a.message);
  mount.hidden = active.length === 0;
  for (const ann of active) {
    const banner = document.createElement('div');
    const rawLevel = String(ann.severity || ann.type || 'info').toLowerCase();
    const level = rawLevel === 'warning' || rawLevel === 'warn' ? 'warning' : rawLevel === 'danger' ? 'danger' : 'info';
    banner.className = `announcement-banner is-${level}`;
    banner.setAttribute('role', level === 'danger' ? 'alert' : 'status');

    const body = document.createElement('div');
    body.className = 'announcement-copy';
    if (ann.title) {
      const strong = document.createElement('strong');
      strong.textContent = String(ann.title);
      body.appendChild(strong);
    }
    const msg = document.createElement('span');
    msg.textContent = String(ann.message);
    body.appendChild(msg);

    banner.appendChild(body);
    mount.appendChild(banner);
  }
}

function applySystemPolicyToUI(settings) {
  const next = { ...DEFAULT_SYSTEM_SETTINGS, ...(settings || {}) };
  const maint = Boolean(next.maintenanceMode ?? next.maintenanceModeEnabled);
  next.maintenanceMode = maint;
  next.maintenanceModeEnabled = maint;
  app.systemSettings = next;

  const googleBox = $('#googleLoginBox');
  const oauthBox = $('#oauthLoginBox');
  const classicBox = $('#classicTokenLoginBox');
  const classicDetails = $('#classicTokenDetails');
  const unavailBox = $('#authUnavailableBox');
  const regClosed = $('#regClosedNotice');
  const gotoRegBtn = $('#gotoRegisterBtn');
  const modeRegBtn = $('#loginModeRegBtn');
  const drawerRegBtn = $('#drawerRegisterBtn');

  if (googleBox) googleBox.hidden = next.googleLoginEnabled === false;
  if (oauthBox) oauthBox.hidden = !next.githubOAuthEnabled;
  if (classicBox) classicBox.hidden = !next.classicTokenEnabled;
  if (classicDetails) classicDetails.hidden = !next.classicTokenEnabled;
  if (unavailBox) unavailBox.hidden = Boolean(next.googleLoginEnabled !== false || next.githubOAuthEnabled || next.classicTokenEnabled);
  if (regClosed) regClosed.hidden = next.registrationEnabled !== false;
  if (gotoRegBtn) gotoRegBtn.disabled = next.registrationEnabled === false;
  if (modeRegBtn) modeRegBtn.disabled = next.registrationEnabled === false;
  if (drawerRegBtn) drawerRegBtn.disabled = next.registrationEnabled === false;

  const addSubmit = $('#addAccountSubmit');
  if (addSubmit) addSubmit.disabled = !next.classicTokenEnabled;
  if (app.user && !$('#appScreen')?.hidden) renderGitHubPermissionsUI();
  updateTopbarGithubBtn();

  if (maint) {
    const msgEl = $('#maintenanceMsgText');
    if (msgEl) msgEl.textContent = next.maintenanceMessage || t('maintDefaultMsg');
    showScreen('maintenance');
    return;
  }

  const maintEl = $('#maintenanceScreen');
  if (maintEl && !maintEl.hidden) {
    const restoreScreen = app.user ? app.lastActiveScreen || 'app' : 'website';
    showScreen(restoreScreen === 'maintenance' ? 'website' : restoreScreen);
  }
}

function showStatusGate(mode, customMessage = '') {
  const titleEl = $('#accountStatusTitle');
  const badgeEl = $('#accountStatusBadge');
  const msgEl = $('#accountStatusMsg');
  const refreshBtn = $('#statusRefreshBtn');
  const signOutBtn = $('#statusSignOutBtn');
  const adminLink = $('#statusAdminLink');

  if (adminLink) adminLink.hidden = mode !== 'admin_only';
  if (refreshBtn) refreshBtn.hidden = mode !== 'pending';
  if (signOutBtn) signOutBtn.textContent = mode === 'reg_closed' ? t('cancel') : t('logout');

  if (mode === 'pending') {
    app.accountStatus = 'pending';
    if (titleEl) titleEl.textContent = t('pendingApprovalTitle');
    if (badgeEl) {
      badgeEl.textContent = 'PENDING';
      badgeEl.className = 'status-tag warn';
    }
    if (msgEl) msgEl.textContent = customMessage || t('pendingApprovalMsg');
  } else if (mode === 'suspended') {
    app.accountStatus = 'suspended';
    if (titleEl) titleEl.textContent = t('accountSuspendedTitle');
    if (badgeEl) {
      badgeEl.textContent = 'SUSPENDED';
      badgeEl.className = 'status-tag bad';
    }
    if (msgEl) msgEl.textContent = customMessage || t('accountSuspendedMsg');
  } else if (mode === 'admin_only') {
    if (titleEl) titleEl.textContent = t('adminWrongPortalTitle');
    if (badgeEl) {
      badgeEl.textContent = 'ADMIN PORTAL';
      badgeEl.className = 'status-tag warn';
    }
    if (msgEl) msgEl.textContent = customMessage || t('adminWrongPortalMsg');
  } else {
    if (titleEl) titleEl.textContent = t('regClosedTitle');
    if (badgeEl) {
      badgeEl.textContent = 'CLOSED';
      badgeEl.className = 'status-tag bad';
    }
    if (msgEl) msgEl.textContent = customMessage || t('regClosedDesc');
  }

  showScreen('status');
}

function showScreen(name) {
  if (name === 'website' || name === 'login' || name === 'setup' || name === 'app') {
    app.lastActiveScreen = name;
  }
  const screenMap = {
    boot: $('#bootOverlay'),
    maintenance: $('#maintenanceScreen'),
    status: $('#accountStatusScreen'),
    website: $('#websiteScreen'),
    login: $('#loginScreen'),
    register: $('#registerScreen'),
    verifyPending: $('#verifyPendingScreen'),
    verifyProcessing: $('#verifyProcessingScreen'),
    verifySuccess: $('#verifySuccessScreen'),
    verifyError: $('#verifyErrorScreen'),
    forgotPassword: $('#forgotPasswordScreen'),
    resetSent: $('#resetSentScreen'),
    resetComplete: $('#resetCompleteScreen'),
    sessionExpired: $('#sessionExpiredScreen'),
    setup: $('#setupScreen'),
    app: $('#appScreen'),
  };
  for (const [key, el] of Object.entries(screenMap)) {
    if (!el) continue;
    const wasHidden = el.hidden;
    const active = key === name;
    el.hidden = !active;
    if (active && wasHidden && key !== 'boot') {
      triggerMotion(el, 'anim-enter');
    }
  }
  $('#userBox').hidden = name !== 'app' && name !== 'setup';
  updateTopbarGithubBtn(name);
}

function updateTopbarGithubBtn(activeScreenName = '') {
  const btn = $('#topbarGithubLoginBtn');
  const label = $('#topbarGithubLabel');
  const drawerAuth = $('#drawerAuthSection');
  const drawerAcct = $('#drawerAccountSection');
  const drawerWsBtn = $('#drawerNavWorkspaceBtn');
  const drawerAcctName = $('#drawerAccountName');
  const drawerAcctSub = $('#drawerAccountSub');

  const screen = activeScreenName || (
    !$('#bootOverlay')?.hidden ? 'boot'
      : !$('#maintenanceScreen')?.hidden ? 'maintenance'
        : !$('#appScreen')?.hidden ? 'app'
          : !$('#setupScreen')?.hidden ? 'setup'
            : !$('#registerScreen')?.hidden ? 'register'
              : !$('#loginScreen')?.hidden ? 'login'
                : !$('#websiteScreen')?.hidden ? 'website'
                  : 'auth'
  );

  const isRealAuthed = Boolean(app.user && !app.demoMode);
  if (drawerAuth) drawerAuth.hidden = isRealAuthed;
  if (drawerAcct) drawerAcct.hidden = !isRealAuthed;
  if (drawerWsBtn) drawerWsBtn.hidden = !isRealAuthed;
  if (isRealAuthed) {
    if (drawerAcctName) drawerAcctName.textContent = app.user?.login ? `@${app.user.login}` : (app.user?.name || 'Signed In');
    if (drawerAcctSub) drawerAcctSub.textContent = app.firebaseUser?.email || app.userProfileMeta?.email || '';
  }

  if (!btn) return;
  if (screen === 'boot' || screen === 'maintenance') {
    btn.hidden = true;
    return;
  }
  const hasConnectedGithub = Boolean(app.user && !app.demoMode && app.gh);
  if (hasConnectedGithub) {
    btn.hidden = true;
    return;
  }
  const isSignedInWithoutGh = Boolean((screen === 'app' || screen === 'setup') && app.firebaseUser && !app.demoMode && !app.gh);
  btn.hidden = false;
  if (label) {
    label.textContent = isSignedInWithoutGh ? 'Connect GitHub' : 'GitHub Login';
  }
  btn.title = isSignedInWithoutGh ? 'Connect GitHub Account' : 'Sign in with GitHub';
  btn.setAttribute('aria-label', btn.title);
}

const VIEW_ANIM_CLASSES = ['anim-enter', 'anim-slide-forward', 'anim-slide-back', 'anim-tab-right', 'anim-tab-left', 'anim-pane'];
function triggerMotion(el, cls) {
  if (!el || !cls) return;
  el.classList.remove(...VIEW_ANIM_CLASSES);
  void el.offsetWidth;
  el.classList.add(cls);
}

function showPanel(name) {
  const order = { projects: 0, history: 1, settings: 2 };
  const nextIdx = order[name] ?? 0;
  const dirCls = nextIdx > app.lastPanelIdx ? 'anim-tab-right' : nextIdx < app.lastPanelIdx ? 'anim-tab-left' : 'anim-pane';
  app.lastPanelIdx = nextIdx;

  $$('.tab[data-panel]').forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.panel === name)));
  const tabBar = $('.tabs');
  if (tabBar) tabBar.style.setProperty('--tab-idx', String(nextIdx));

  $$('.panel').forEach((p) => {
    const active = p.id === `panel-${name}`;
    p.hidden = !active;
    if (active) triggerMotion(p, dirCls);
  });
  if (name === 'projects') {
    if (!app.activeProject) showProjectsHome(false);
    refreshApps().catch((e) => notify(errorText(e), true));
  }
  if (name === 'history') refreshHistory().catch((e) => notify(errorText(e), true));
  if (name === 'settings') renderSettings();
}

function showProjectsHome(animate = true) {
  app.activeProject = null;
  app.repackagingFrom = null;
  const home = $('#projectsHomeView');
  const ws = $('#projectWorkspaceView');
  home.hidden = false;
  ws.hidden = true;
  if (animate) triggerMotion(home, 'anim-slide-back');
  renderFilteredProjects();
}

const WS_TAB_ORDER = { source: 0, design: 1, build: 2, kit: 3 };

function showKitSubtab(kitTab = 'releases') {
  const valid = ['releases', 'store', 'dev', 'export'].includes(kitTab) ? kitTab : 'releases';
  app.activeKitSubtab = valid;
  $$('#kitSubtabs .ksub-btn').forEach((btn) => {
    const active = btn.dataset.kit === valid;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  $$('#wsPaneKit .kit-pane').forEach((pane) => {
    const active = pane.dataset.kitpane === valid;
    pane.hidden = !active;
    if (active) triggerMotion(pane, 'anim-pane');
  });
  if (valid === 'releases') renderWorkspaceBuilds();
  if (valid === 'store') refreshStoreKitTools();
  if (valid === 'dev') {
    refreshStoreKitTools();
    renderSdkPlayground();
  }
  if (valid === 'export') {
    renderAuditChecklist();
    refreshBadgeGenerator();
  }
}

function showWorkspaceSubtab(tabName, kitSubtab = null) {
  const resolved = tabName === 'setup' ? 'source' : (tabName in WS_TAB_ORDER ? tabName : 'source');
  const nextIdx = WS_TAB_ORDER[resolved];
  const dirCls = nextIdx > app.lastWsTabIdx ? 'anim-tab-right' : nextIdx < app.lastWsTabIdx ? 'anim-tab-left' : 'anim-pane';
  app.lastWsTabIdx = nextIdx;

  $$('.ws-subtab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ws === resolved)));
  const setupPane = $('#wsPaneSetup');
  const kitPane = $('#wsPaneKit');

  if (resolved === 'kit') {
    setupPane.hidden = true;
    kitPane.hidden = false;
    triggerMotion(kitPane, dirCls);
    ensureProjectSha256Loaded(app.activeProject).catch(() => undefined);
    showKitSubtab(kitSubtab || app.activeKitSubtab || 'releases');
    return;
  }

  kitPane.hidden = true;
  setupPane.hidden = false;
  $$('.ws-step-pane').forEach((pane) => {
    const active = pane.dataset.wspane === resolved;
    pane.hidden = !active;
    if (active) triggerMotion(pane, dirCls);
  });
}

function openMobilePreview() {
  const backdrop = $('#previewBackdrop');
  if (!backdrop) return;
  if (window.innerWidth >= 960) {
    if ($('#wsPaneSetup')?.hidden) showWorkspaceSubtab('source');
    const aside = $('#previewAside');
    if (aside) {
      aside.scrollIntoView({ behavior: 'smooth', block: 'center' });
      aside.classList.remove('preview-highlight');
      void aside.offsetWidth;
      aside.classList.add('preview-highlight');
    }
    return;
  }
  updatePhonePreview();
  backdrop.classList.add('is-open');
}

function closeMobilePreview() {
  $('#previewBackdrop')?.classList.remove('is-open');
}

function formatRateLimitReset(err) {
  if (err?.rateLimitReset) {
    const epochMs = Number(err.rateLimitReset) * 1000;
    if (Number.isFinite(epochMs) && epochMs > Date.now()) {
      const mins = Math.max(1, Math.ceil((epochMs - Date.now()) / 60000));
      return `${mins} min`;
    }
  }
  if (err?.retryAfter) {
    const secs = Number(err.retryAfter);
    if (Number.isFinite(secs) && secs > 0) return `${Math.max(1, Math.ceil(secs))}s`;
  }
  return 'a few minutes';
}

function clearActiveGitHubCredentials(reason = 'AUTH_FAILED', { clearAllMemory = false, login = null } = {}) {
  if (clearAllMemory) {
    app.memoryTokens.clear();
    app.memoryPermissions.clear();
  } else {
    const key = String(login || app.user?.login || '').trim().toLowerCase();
    if (key) {
      app.memoryTokens.delete(key);
      app.memoryPermissions.delete(key);
    }
  }
  app.token = null;
  app.gh = null;
  app.tokenPermissions = emptyGitHubTokenPermissions(reason);
  if (app.user && !$('#appScreen')?.hidden) {
    renderGitHubPermissionsUI();
  }
}

function errorText(err) {
  if (err instanceof AuthPolicyError) {
    return err.message || 'Authentication policy error.';
  }
  if (err instanceof GitHubError) {
    if (err.status === 401) {
      if (app.token) clearActiveGitHubCredentials('BAD_TOKEN');
      return t('errBadToken');
    }
    if (err.message === 'CORS_ASSET_BLOCKED') return t('dlApiOldBuildError');
    if (err.isRateLimit) return t('errRateLimit', { reset: formatRateLimitReset(err) });
    if (err.status === 403) return err.message.includes('Resource not accessible') ? t('errPermission') : t('errForbidden');
    if (err.status === 404) return t('errNotFound');
    return err.message || t('errGeneric', { status: err.status });
  }
  return err && err.message ? err.message : t('errUnknown');
}

function setupErrorText(err) {
  if (err instanceof GitHubError && (err.status === 403 || err.status === 404)) return t('errWorkflowPerm');
  return errorText(err);
}

/* ============ ভাষা ড্রপডাউন পূরণ ============ */
function populateLanguages() {
  const sel = $('#langSelect');
  sel.replaceChildren();
  for (const code of LANGS) {
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = LANG_NAMES[code] || code;
    sel.appendChild(opt);
  }
  sel.value = getLang();
}

/* ============ লগইন ও অটো প্রাইভেট রিপো ============ */
async function loadTemplate() {
  if (app.template) return app.template;
  const res = await fetch(new URL('template/build-apk.yml', document.baseURI), { cache: 'no-cache' });
  if (!res.ok) throw new Error(t('errSetupFail'));
  app.template = await res.text();
  return app.template;
}

async function ensureWorkflowInstalled() {
  const tpl = await loadTemplate();
  const existing = await app.gh.getContent(app.repo, WORKFLOW_PATH);
  if (existing) {
    const current = DEC.decode(base64ToBytes(existing.content));
    if (current === tpl) return;
  }
  try {
    if (!(await app.gh.getContent(app.repo, 'README.md'))) {
      await app.gh.putContent(
        app.repo,
        'README.md',
        ENC.encode('# BDTOOL Workspace\n\nThis repository is managed by BD Tool for creating Android APK and AAB builds using GitHub Actions.\n\nDeveloped by MD APON.\n'),
        'BDTOOL: initialize workspace',
      );
    }
    await app.gh.putContent(
      app.repo,
      WORKFLOW_PATH,
      ENC.encode(tpl),
      'BDTOOL: install/update build workflow',
      existing?.sha,
    );
    notify(t('setupDone'));
  } catch (err) {
    if (err instanceof GitHubError && (err.status === 403 || err.status === 404)) {
      throw new Error(t('errWorkflowPerm'));
    }
    throw err;
  }
}

function resetAccountWorkspaceState() {
  closeKeystoreModal();
  closeQrModal();
  closeDownloadModal();
  closeArchiveConfirmModal();
  closeHtmlStudioModal(false);
  clearFrameBlob($('#previewLiveFrame'), 'previewBlobUrl');
  $('#newProjectOverlay').hidden = true;
  for (const timer of app.polls.values()) clearTimeout(timer);
  app.polls.clear();
  Object.assign(app, {
    repoList: null,
    tree: null,
    apps: [],
    archive: [],
    runs: [],
    releases: [],
    activeProject: null,
    pendingArchiveTarget: null,
    repackagingFrom: null,
    activeKeystore: null,
    loadedIconImg: null,
    loadedIconDataUrl: '',
  });
  app.branchesCache.clear();
  app.repoSha256Map.clear();
  $('#appsList')?.replaceChildren();
  $('#historyList')?.replaceChildren();
  $('#wsBuildsList')?.replaceChildren();
  if ($('#appsEmpty')) $('#appsEmpty').hidden = true;
  if ($('#historyEmpty')) $('#historyEmpty').hidden = true;
  if ($('#wsBuildsEmpty')) $('#wsBuildsEmpty').hidden = true;
  if ($('#repoSelect')) fillSelect($('#repoSelect'), [], 'pickRepo');
  if ($('#branchSelect')) fillSelect($('#branchSelect'), [], 'pickBranchFirst');
  if ($('#folderSelect')) fillSelect($('#folderSelect'), [], 'pickBranchFirst');
  if ($('#projectsHomeView') && $('#projectWorkspaceView')) {
    $('#projectsHomeView').hidden = false;
    $('#projectWorkspaceView').hidden = true;
  }
  clearUpdateMode();
}

async function resolveOrCreateWorkspaceRepo(gh, user, isPrivate = true, notifyOnCreate = true) {
  const targetRepo = `${user.login}/${DEFAULT_BUILD_REPO}`;
  let info = await gh.getRepo(targetRepo);

  if (!info) {
    if (notifyOnCreate) notify(t('creatingWorkspace'));
    try {
      info = await gh.createRepo(DEFAULT_BUILD_REPO, { isPrivate: Boolean(isPrivate) });
    } catch (err) {
      if (err instanceof GitHubError && err.status === 422) {
        const existing = await gh.getRepo(targetRepo);
        if (existing) {
          info = existing;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }
  }

  if (!info?.permissions?.push) throw new Error(t('errPermission'));
  return info;
}

async function connect(token, isPrivate = true, remember = false, authMethod = 'classic_token', tokenPermissions = null) {
  const gh = createGitHub(token);
  const perms = tokenPermissions?.hasToken ? tokenPermissions : await inspectGitHubTokenPermissions(token).catch(() => emptyGitHubTokenPermissions('UNVERIFIED'));
  const user = await gh.getUser();
  const info = await resolveOrCreateWorkspaceRepo(gh, user, isPrivate, true);

  resetAccountWorkspaceState();
  app.demoMode = false;
  app.authMethod = normalizeAuthMethod(authMethod);
  app.accountStatus = 'active';
  app.token = token;
  app.tokenPermissions = perms;
  app.memoryTokens.set(String(user.login).toLowerCase(), token);
  app.memoryPermissions.set(String(user.login).toLowerCase(), perms);
  app.gh = gh;
  app.user = user;
  app.repo = info.full_name;
  app.repoIsPrivate = info.private !== false;
  app.repoVerified = true;
  app.branch = info.default_branch || 'main';
  ensureAccountMigration();
  saveSession({ login: user.login, repo: info.full_name, authMethod: app.authMethod, repoIsPrivate: app.repoIsPrivate }, remember);
  upsertSavedAccount({
    login: user.login,
    name: user.name || '',
    avatarUrl: user.avatar_url || '',
    token,
    tokenPermissions: perms,
    authMethod: app.authMethod,
    repo: info.full_name,
    branch: app.branch,
    repoIsPrivate: app.repoIsPrivate,
    remember,
  });
}

async function afterConnect() {
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  setBootStatus('settingUpWorkspace');
  showScreen('boot');
  await ensureWorkflowInstalled();
  enterApp();
}

function setSetupScreen(textKey, btnKey) {
  app.setupKey = { textKey, btnKey };
  $('#setupText').textContent = t(textKey);
  $('#setupBtn').textContent = t(btnKey);
  showScreen('setup');
}

async function runSetup(btn) {
  setBusy(btn, true);
  try {
    await ensureWorkflowInstalled();
    enterApp();
  } catch (err) {
    notify(setupErrorText(err), true);
  } finally {
    setBusy(btn, false);
  }
}

function makeDemoSeedProjects() {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo-news-app',
      appName: 'Daily Pulse News',
      packageName: 'com.bdtool.dailypulse',
      versionName: '2.1.0',
      versionCode: 4,
      minSdk: 24,
      source: 'html',
      repoConfigMode: 'custom',
      url: '',
      html: HTML_STARTER_TEMPLATES.news,
      outputFormat: 'both',
      buildVariant: 'release',
      permissions: { ...DEFAULT_PERMISSIONS, notifications: true },
      themeColor: '#1d4ed8',
      splashEnabled: true,
      splashBgColor: '#1d4ed8',
      pullToRefresh: true,
      fullscreen: false,
      pinchZoom: true,
      exitConfirm: true,
      cleanUserAgent: true,
      r8Shrink: true,
      abiSplit: true,
      orientation: 'portrait',
      externalLinks: 'external_browser',
      offlineMode: 'cache_first',
      allowedDomains: ['github.com'],
      bottomNavStyle: 'floating',
      bottomNav: [
        { label: 'Home', url: '#top', icon: 'home' },
        { label: 'Headlines', url: '#feed', icon: 'news' },
        { label: 'Saved', url: '#saved', icon: 'star' },
      ],
      bridgeEnabled: true,
      appLock: 'none',
      iconBgColor: '#1d4ed8',
      iconPadding: 12,
      iconShape: 'squircle',
      tagline: 'Lightning-fast offline-ready reader app',
      privacyEmail: 'hello@example.com',
      isDraft: false,
      hasSavedKey: true,
      updatedAt: now,
    },
    {
      id: 'demo-shop-web',
      appName: 'FreshMart Store',
      packageName: 'com.bdtool.freshmart',
      versionName: '1.0.0',
      versionCode: 1,
      minSdk: 24,
      source: 'website',
      repoConfigMode: 'custom',
      url: 'https://example.com',
      html: '',
      outputFormat: 'apk',
      buildVariant: 'release',
      permissions: { ...DEFAULT_PERMISSIONS, camera: true },
      themeColor: '#059669',
      splashEnabled: true,
      splashBgColor: '#059669',
      pullToRefresh: true,
      fullscreen: false,
      pinchZoom: true,
      exitConfirm: true,
      cleanUserAgent: false,
      r8Shrink: true,
      abiSplit: false,
      orientation: 'auto',
      externalLinks: 'in_app',
      offlineMode: 'card',
      allowedDomains: [],
      bottomNavStyle: 'classic',
      bottomNav: [
        { label: 'Shop', url: 'https://example.com', icon: 'home' },
        { label: 'Cart', url: 'https://example.com/cart', icon: 'cart' },
        { label: 'Account', url: 'https://example.com/account', icon: 'user' },
      ],
      bridgeEnabled: true,
      appLock: 'none',
      iconBgColor: '#059669',
      iconPadding: 10,
      iconShape: 'squircle',
      isDraft: true,
      hasSavedKey: false,
      updatedAt: now,
    },
  ];
}

async function applyUrlRepoLaunchIfPending() {
  const spec = app.urlRepoSpec;
  if (!spec?.repo) return;
  app.urlRepoSpec = null;
  const shortName = spec.appName || spec.repo.split('/')[1] || 'GitHub App';
  const pkg = suggestPackageName(shortName);
  const draft = {
    id: makeProjectSlug(`${spec.repo}-${Date.now().toString(36).slice(-4)}`),
    appName: shortName.slice(0, 40),
    packageName: pkg,
    versionName: '1.0.0',
    versionCode: 1,
    minSdk: 24,
    source: 'github',
    repoConfigMode: 'custom',
    repo: spec.repo,
    branch: spec.branch || 'main',
    folder: spec.folder || '',
    url: '',
    html: '',
    outputFormat: 'apk',
    buildVariant: 'release',
    permissions: { ...DEFAULT_PERMISSIONS },
    themeColor: '#2563eb',
    splashEnabled: true,
    splashBgColor: '#2563eb',
    pullToRefresh: true,
    fullscreen: false,
    pinchZoom: true,
    exitConfirm: true,
    cleanUserAgent: false,
    r8Shrink: false,
    abiSplit: false,
    orientation: 'auto',
    externalLinks: 'in_app',
    offlineMode: 'card',
    allowedDomains: [],
    bottomNavStyle: 'classic',
    bottomNav: [],
    bridgeEnabled: true,
    appLock: 'none',
    iconBgColor: '#2563eb',
    iconPadding: 10,
    iconShape: 'squircle',
    isDraft: true,
    updatedAt: new Date().toISOString(),
  };
  await persistDraftToRepo(draft);
  openProjectWorkspace(draft, 'source');
}

function enterDemoMode() {
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  app.demoMode = true;
  app.authMethod = null;
  app.token = null;
  app.gh = null;
  app.tokenPermissions = emptyGitHubTokenPermissions('DEMO_MODE');
  app.repoVerified = false;
  app.user = { login: 'demo-studio' };
  app.repo = `demo/${DEFAULT_BUILD_REPO}`;
  app.branch = 'main';
  const banner = $('#demoBanner');
  if (banner) banner.hidden = false;
  const oauthBanner = $('#oauthRepoBanner');
  if (oauthBanner) oauthBanner.hidden = true;

  const existingLocal = Object.values(readLocalApps());
  if (existingLocal.length === 0) {
    for (const seed of makeDemoSeedProjects()) saveLocalApp(seed);
  }
  app.runs = [
    {
      id: 'demo-run-1',
      runId: null,
      name: 'Daily Pulse News',
      source: 'html',
      createdAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
      status: 'completed',
      conclusion: 'success',
      failedStep: null,
      failedAnnotation: null,
      failedHint: null,
      progressPct: 100,
      currentStep: null,
      logUrl: 'https://github.com/siftifybd/GHbuilder',
      downloadApk: null,
      downloadAab: null,
    },
  ];
  $('#whoami').textContent = '@demo-studio';
  $('#repoName').textContent = `demo/${DEFAULT_BUILD_REPO}`;
  showScreen('app');
  showPanel('projects');
  renderGitHubPermissionsUI();
  refreshApps().catch(() => undefined);
  applyUrlRepoLaunchIfPending().catch(() => undefined);
}

function updateVerifyTopBanner() {
  const banner = $('#emailVerifyTopBanner');
  if (!banner) return;
  const shouldShow = Boolean(!app.demoMode && app.firebaseUser && app.firebaseUser.emailVerified !== true);
  banner.hidden = !shouldShow;
}

function enterApp() {
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  app.demoMode = false;
  const banner = $('#demoBanner');
  if (banner) banner.hidden = true;
  updateVerifyTopBanner();
  $('#whoami').textContent = `@${app.user?.login || 'user'}`;
  $('#repoName').textContent = app.repo || `${app.user?.login || 'user'}/${DEFAULT_BUILD_REPO}`;
  renderGitHubPermissionsUI();
  showScreen('app');
  showPanel('projects');
  if (app.gh) loadRepoList().catch(() => undefined);
  refreshApps().catch(() => undefined);
  if (app.gh && canReadTargetRepo()) refreshHistory().catch(() => undefined);
  applyUrlRepoLaunchIfPending().catch(() => undefined);
}

/* ============ প্রজেক্ট ফর্ম ও প্রিভিউ ============ */
function currentSource() {
  return $('#buildForm').querySelector('input[name="source"]:checked')?.value ?? 'website';
}

function currentRepoConfigMode() {
  return $('#buildForm').querySelector('input[name="repoConfigMode"]:checked')?.value ?? 'custom';
}

function currentSigningMode() {
  return $('#buildForm').querySelector('input[name="signingMode"]:checked')?.value ?? 'auto';
}

function currentOutputFormat() {
  const fmt = $('#buildForm').querySelector('input[name="outputFormat"]:checked')?.value ?? 'apk';
  return ['apk', 'aab', 'both'].includes(fmt) ? fmt : 'apk';
}

function syncSource() {
  const src = currentSource();
  $$('.source-group').forEach((g) => { g.hidden = g.dataset.source !== src; });
  $('#repoConfigBox').hidden = !(src === 'zip' || src === 'github');
  if (src === 'website' || src === 'html') {
    const customRadio = $('#buildForm').querySelector('input[name="repoConfigMode"][value="custom"]');
    if (customRadio) customRadio.checked = true;
  }
  if (src === 'github') loadRepoList().catch((e) => notify(errorText(e), true));
  syncRepoConfigMode();
  updatePhonePreview();
}

function syncRepoConfigMode() {
  const src = currentSource();
  const inRepo = (src === 'zip' || src === 'github') && currentRepoConfigMode() === 'in_repo';
  $('#cfgInRepoHint').hidden = !inRepo;
  $('#customIdentityGroup').hidden = inRepo;
  $('#webviewProGroup').hidden = inRepo;
  $('#appName').required = !inRepo;
  $('#packageName').required = !inRepo;
  $('#versionName').required = !inRepo;
  $('#versionCode').required = !inRepo;
}

function syncSigning() {
  const mode = currentSigningMode();
  $('#customKeystoreBox').hidden = mode !== 'custom';
}

function fillSelect(sel, items, placeholderKey) {
  sel.replaceChildren();
  const first = document.createElement('option');
  first.value = '';
  first.textContent = t(placeholderKey);
  sel.appendChild(first);
  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = item.value;
    opt.textContent = item.label;
    sel.appendChild(opt);
  }
  sel.disabled = items.length === 0;
}

async function loadRepoList() {
  if (!app.gh) return;
  if (!app.repoList) {
    if (hasGhCap('listPrivateRepos') || hasGhCap('uploadSourcePublic')) {
      app.repoList = await withGithubSpinner(() => app.gh.listRepos());
    } else if (app.user?.login) {
      app.repoList = await withGithubSpinner(() => app.gh.listPublicRepos(app.user.login));
    } else {
      app.repoList = [];
    }
  }
  fillSelect($('#repoSelect'), app.repoList.map((r) => ({ value: r.full_name, label: r.full_name })), 'pickRepo');
}

function activeGithubRepo() {
  const pasted = parseGithubRepoRef($('#repoUrlInput').value);
  return pasted || $('#repoSelect').value || '';
}

async function onRepoChange(full, targetBranch = '', targetFolder = '') {
  fillSelect($('#branchSelect'), [], 'loading');
  fillSelect($('#folderSelect'), [], 'pickBranchFirst');
  $('#autoDetectedRepoNote').hidden = true;
  if (!full) return;
  const branches = await withGithubSpinner(() => app.gh.listBranches(full));
  app.branchesCache.set(full, branches);
  fillSelect($('#branchSelect'), branches.map((b) => ({ value: b.name, label: b.name })), 'pickBranch');
  if (branches.length > 0) {
    const def =
      (targetBranch && branches.find((b) => b.name === targetBranch)) ||
      branches.find((b) => b.name === 'main' || b.name === 'master') ||
      branches[0];
    $('#branchSelect').value = def.name;
    await onBranchChange(full, def.name, targetFolder);
  }
}

async function onBranchChange(full, branch, targetFolder = '') {
  fillSelect($('#folderSelect'), [], 'loading');
  $('#autoDetectedRepoNote').hidden = true;
  if (!full || !branch) return;
  const tree = await withGithubSpinner(() => app.gh.getTree(full, branch));
  app.tree = { key: `${full}@${branch}`, data: tree };
  const dirs = tree.tree.filter((x) => x.type === 'tree').map((x) => x.path).slice(0, 500);
  const items = ['', ...dirs].map((d) => ({ value: d, label: d || t('rootFolder') }));
  fillSelect($('#folderSelect'), items, 'pickFolder');
  $('#folderSelect').value = targetFolder || '';

  const hasNativeCfg = tree.tree.some((x) => {
    if (x.type !== 'blob') return false;
    const base = x.path.split('/').pop();
    return base === 'build.gradle' || base === 'build.gradle.kts' || base === 'pubspec.yaml';
  });
  $('#autoDetectedRepoNote').hidden = !hasNativeCfg;
}

async function fetchRepoFolder(full, branch, folder, onRepoProgress) {
  const key = `${full}@${branch}`;
  if (!app.tree || app.tree.key !== key) {
    app.tree = { key, data: await app.gh.getTree(full, branch) };
  }
  const tree = app.tree.data;
  if (tree.truncated) throw new Error(t('errTreeTruncated'));
  const prefix = folder ? `${folder}/` : '';
  const skipRe = /(^|\/)(node_modules|\.gradle|\.dart_tool|\.git|__MACOSX|\.idea\/caches)(\/|$)|(^|\/)build\/(intermediates|generated|tmp|kotlin|outputs)(\/|$)/;
  const blobs = tree.tree.filter((x) => {
    if (x.type !== 'blob' || !x.path.startsWith(prefix)) return false;
    const rel = x.path.slice(prefix.length);
    return rel && !skipRe.test(rel);
  });
  if (blobs.length === 0) throw new Error(t('errNoFilesFolder'));

  const files = new Map();
  const batchSize = 6;
  let fetched = 0;
  for (let i = 0; i < blobs.length; i += batchSize) {
    const batch = blobs.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (b) => {
        const rel = normalizeRepoPath(b.path.slice(prefix.length));
        if (!rel) return;
        const blob = await app.gh.getBlob(full, b.sha);
        files.set(rel, base64ToBytes(blob.content));
      }),
    );
    fetched += batch.length;
    if (onRepoProgress) onRepoProgress(fetched, blobs.length);
  }
  return files;
}

/* ============ অ্যাডাপ্টিভ আইকন, বটম ন্যাভ ও প্রিভিউ ============ */
async function loadIconBitmapFromFile(file) {
  if (!(file instanceof File) || file.size === 0) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(t('errIcon')));
      el.src = url;
    });
    const thumb = document.createElement('canvas');
    thumb.width = 128;
    thumb.height = 128;
    const tctx = thumb.getContext('2d');
    if (tctx) {
      const s = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const sx = Math.max(0, ((img.naturalWidth || img.width) - s) / 2);
      const sy = Math.max(0, ((img.naturalHeight || img.height) - s) / 2);
      tctx.drawImage(img, sx, sy, s, s, 0, 0, 128, 128);
      app.loadedIconDataUrl = thumb.toDataURL('image/png');
    }
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function renderAdaptiveIconPngBytes(size = 512) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  drawAdaptiveIconCanvas(c, app.loadedIconImg, {
    bgColor: $('#iconBgColor')?.value || '#2563eb',
    paddingPct: $('#iconPadding')?.value ?? 10,
    shape: $('#iconShape')?.value || 'squircle',
    appName: $('#appName')?.value || 'App',
  });
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(t('errIcon'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), canvas: c };
}

function refreshIconPreviews() {
  const opts = {
    bgColor: $('#iconBgColor')?.value || '#2563eb',
    paddingPct: $('#iconPadding')?.value ?? 10,
    shape: $('#iconShape')?.value || 'squircle',
    appName: $('#appName')?.value || 'App',
  };
  if ($('#iconPadVal')) $('#iconPadVal').textContent = `${opts.paddingPct}%`;
  const mini = $('#iconMiniCanvas');
  if (mini) drawAdaptiveIconCanvas(mini, app.loadedIconImg, opts);
  const splashIco = $('#previewIconCanvas');
  if (splashIco) drawAdaptiveIconCanvas(splashIco, app.loadedIconImg, opts);
  const appIco = $('#previewMiniIconCanvas');
  if (appIco) drawAdaptiveIconCanvas(appIco, app.loadedIconImg, opts);
}

function readBottomNavRows() {
  const rows = [];
  $$('#bottomNavRows .nav-row').forEach((row) => {
    const icon = row.querySelector('.nav-ico-sel')?.value || 'home';
    const label = row.querySelector('.nav-lbl-inp')?.value?.trim() || '';
    const url = row.querySelector('.nav-url-inp')?.value?.trim() || '';
    if (label || url) rows.push({ label, url, icon });
  });
  return normalizeBottomTabs(rows);
}

function addBottomNavRow(item = { label: '', url: '', icon: 'home' }) {
  const wrap = $('#bottomNavRows');
  if (!wrap || wrap.childElementCount >= 5) return;
  const row = document.createElement('div');
  row.className = 'nav-row';

  const icoSel = document.createElement('select');
  icoSel.className = 'nav-ico-sel';
  icoSel.setAttribute('aria-label', 'Tab icon');
  for (const key of NAV_ICON_KEYS) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = key[0].toUpperCase() + key.slice(1);
    icoSel.appendChild(opt);
  }
  icoSel.value = NAV_ICON_KEYS.includes(item.icon) ? item.icon : 'home';
  icoSel.addEventListener('change', updatePhonePreview);

  const lbl = document.createElement('input');
  lbl.type = 'text';
  lbl.maxLength = 20;
  lbl.className = 'nav-lbl-inp';
  lbl.placeholder = t('navTabLabelPh');
  lbl.value = item.label || '';
  lbl.addEventListener('input', updatePhonePreview);

  const url = document.createElement('input');
  url.type = 'text';
  url.maxLength = 512;
  url.className = 'nav-url-inp';
  url.placeholder = t('navTabUrlPh');
  url.value = item.url || '';
  url.addEventListener('input', updatePhonePreview);

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'btn btn-sm';
  del.textContent = '×';
  del.setAttribute('aria-label', 'Remove tab');
  del.addEventListener('click', () => {
    row.remove();
    updatePhonePreview();
  });

  row.append(icoSel, lbl, url, del);
  wrap.appendChild(row);
  updatePhonePreview();
}

function setBottomNavRows(tabs = []) {
  const wrap = $('#bottomNavRows');
  if (!wrap) return;
  wrap.replaceChildren();
  for (const tab of normalizeBottomTabs(tabs)) {
    addBottomNavRow(tab);
  }
}

function isLightHex(hex) {
  const clean = normalizeHexColor(hex).slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

function makeNavSvgIcon(iconKey) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('d', NAV_PREVIEW_SVG_PATHS[iconKey] || NAV_PREVIEW_SVG_PATHS.home);
  svg.appendChild(path);
  return svg;
}

function setPreviewMode(mode) {
  app.previewMode = mode === 'app' ? 'app' : 'splash';
  $$('.pmode-btn').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.pmode === app.previewMode));
  const splashView = $('#previewSplashView');
  const appView = $('#previewScreen');
  if (splashView) {
    splashView.hidden = app.previewMode !== 'splash';
    if (!splashView.hidden) triggerMotion(splashView, 'anim-pane');
  }
  if (appView) {
    appView.hidden = app.previewMode !== 'app';
    if (!appView.hidden) triggerMotion(appView, 'anim-pane');
  }
}

function renderBlobIntoFrame(frameEl, prevUrlKey, htmlText) {
  if (!frameEl) return;
  if (app[prevUrlKey]) {
    try { URL.revokeObjectURL(app[prevUrlKey]); } catch { /* ignore */ }
    app[prevUrlKey] = null;
  }
  const url = URL.createObjectURL(new Blob([String(htmlText || '')], { type: 'text/html;charset=utf-8' }));
  app[prevUrlKey] = url;
  frameEl.src = url;
}

function clearFrameBlob(frameEl, prevUrlKey) {
  if (frameEl) {
    frameEl.hidden = true;
    frameEl.src = 'about:blank';
  }
  if (app[prevUrlKey]) {
    try { URL.revokeObjectURL(app[prevUrlKey]); } catch { /* ignore */ }
    app[prevUrlKey] = null;
  }
}

function updatePhonePreview() {
  refreshIconPreviews();
  const appName = $('#appName')?.value?.trim() || 'My App';
  const themeColor = normalizeHexColor($('#themeColor')?.value);
  const splashBg = normalizeHexColor($('#splashBgColor')?.value || themeColor, themeColor);
  const src = currentSource();
  const splashOn = $('#splashBox')?.checked !== false;

  if ($('#previewAppTitle')) $('#previewAppTitle').textContent = appName;
  if ($('#previewAppLabel')) $('#previewAppLabel').textContent = appName;
  if ($('#previewSplashLabel')) $('#previewSplashLabel').textContent = appName;
  if ($('#previewStatusbar')) {
    $('#previewStatusbar').style.backgroundColor = themeColor;
    $('#previewStatusbar').style.color = isLightHex(themeColor) ? '#0f172a' : '#ffffff';
  }

  const splashView = $('#previewSplashView');
  if (splashView) {
    const activeBg = splashOn ? splashBg : '#ffffff';
    splashView.style.backgroundColor = activeBg;
    splashView.style.color = isLightHex(activeBg) ? '#0f172a' : '#ffffff';
  }

  const htmlTxt = src === 'html' ? ($('#htmlInput')?.value?.trim() || '') : '';
  const liveFrame = $('#previewLiveFrame');
  const appCanvas = $('#previewAppCanvas');
  if (liveFrame && appCanvas) {
    if (src === 'html' && htmlTxt) {
      liveFrame.hidden = false;
      appCanvas.hidden = true;
      clearTimeout(updatePhonePreview.frameTimer);
      updatePhonePreview.frameTimer = setTimeout(() => {
        renderBlobIntoFrame(liveFrame, 'previewBlobUrl', htmlTxt);
      }, 140);
    } else {
      clearTimeout(updatePhonePreview.frameTimer);
      clearFrameBlob(liveFrame, 'previewBlobUrl');
      appCanvas.hidden = false;
    }
  }

  let targetText = '';
  if (src === 'website') targetText = $('#urlInput')?.value?.trim() || 'https://example.com';
  else if (src === 'html') targetText = 'file:///android_asset/www/index.html';
  else if (src === 'zip') targetText = $('#archiveInput')?.files?.[0]?.name || 'archive.zip';
  else targetText = activeGithubRepo() || 'owner/repository';
  if ($('#previewTargetLabel')) $('#previewTargetLabel').textContent = targetText;

  const htmlBox = $('#previewHtmlBox');
  if (htmlBox) {
    htmlBox.hidden = true;
  }

  const tabs = readBottomNavRows();
  const navStyle = normalizeBottomNavStyle($('#bottomNavStyleSelect')?.value);
  const bnav = $('#previewBottomNav');
  if (bnav) {
    bnav.replaceChildren();
    bnav.hidden = tabs.length < 2;
    bnav.classList.toggle('is-floating', navStyle === 'floating');
    if (app.activePreviewNavIdx >= tabs.length) app.activePreviewNavIdx = 0;
    tabs.forEach((tab, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pnav-item';
      if (idx === app.activePreviewNavIdx) {
        btn.classList.add('is-active');
        btn.style.color = themeColor;
      }
      btn.appendChild(makeNavSvgIcon(tab.icon));
      const lbl = document.createElement('span');
      lbl.textContent = tab.label;
      btn.appendChild(lbl);
      btn.addEventListener('click', () => {
        app.activePreviewNavIdx = idx;
        updatePhonePreview();
      });
      bnav.appendChild(btn);
    });
  }
}

/* ============ কাস্টম ফর্ম helper ও প্রজেক্ট সংরক্ষণ ============ */
function addBlobOrChunks(add, path, content) {
  const size = content instanceof Blob ? content.size : content.byteLength;
  if (size <= LIMITS.CHUNK_BYTES) {
    add.set(path, content);
    return;
  }
  const totalParts = Math.ceil(size / LIMITS.CHUNK_BYTES);
  for (let i = 0; i < totalParts; i += 1) {
    const start = i * LIMITS.CHUNK_BYTES;
    const end = Math.min(size, start + LIMITS.CHUNK_BYTES);
    const slice = content instanceof Blob ? content.slice(start, end) : content.subarray(start, end);
    const suffix = String(i).padStart(3, '0');
    add.set(`${path}.part${suffix}`, slice);
  }
}

function suggestPackageName(appName) {
  const clean = appName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const seg = clean && /^[a-z]/.test(clean) ? clean : `app_${clean || 'web'}`;
  return `com.bdtool.${seg.slice(0, 40)}`;
}

function bumpVersionName(vname) {
  const parts = String(vname || '1.0.0').split('.').map((n) => Number.parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[parts.length - 1] += 1;
  return parts.join('.');
}

function clearUpdateMode() {
  app.repackagingFrom = null;
  $('#updateBanner').hidden = true;
  $('#signLockedNote').hidden = true;
  $('#signingModeGroup').hidden = false;
  $('#packageName').readOnly = false;
}

function openProjectWorkspace(profile, subtab = 'source') {
  app.activeProject = profile;
  app.repackagingFrom = null;
  app.loadedIconImg = null;
  app.loadedIconDataUrl = profile.iconDataUrl || '';
  app.lastWsTabIdx = 0;
  closeMobilePreview();

  $('#projectsHomeView').hidden = true;
  const ws = $('#projectWorkspaceView');
  ws.hidden = false;
  triggerMotion(ws, 'anim-slide-forward');
  if (typeof window !== 'undefined' && window.scrollY > 90) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  $('#wsProjectTitle').textContent = profile.appName || profile.packageName || 'Project';
  $('#wsProjectMeta').textContent = [profile.packageName || 'repo-config', `v${profile.versionName || '1.0.0'} (${profile.versionCode || 1})`].join(' · ');

  const srcRadio = $('#buildForm').querySelector(`input[name="source"][value="${profile.source || 'website'}"]`);
  if (srcRadio) srcRadio.checked = true;
  const cfgRadio = $('#buildForm').querySelector(`input[name="repoConfigMode"][value="${profile.repoConfigMode || 'custom'}"]`);
  if (cfgRadio) cfgRadio.checked = true;
  syncSource();

  $('#urlInput').value = profile.url || '';
  $('#htmlInput').value = profile.html || '';
  $('#repoUrlInput').value = profile.repo ? `https://github.com/${profile.repo}` : '';
  if (profile.source === 'github' && profile.repo) {
    onRepoChange(profile.repo, profile.branch || '', profile.folder || '').catch(() => undefined);
  }

  $('#appName').value = profile.appName || '';
  $('#packageName').value = profile.packageName || '';
  $('#packageName').dataset.touched = profile.packageName ? '1' : '';
  $('#packageName').readOnly = false;
  $('#versionName').value = profile.versionName || '1.0.0';
  $('#versionCode').value = String(profile.versionCode || 1);
  if (profile.minSdk) $('#minSdk').value = String(profile.minSdk);

  $('#iconBgColor').value = normalizeHexColor(profile.iconBgColor, '#2563eb');
  $('#iconPadding').value = String(profile.iconPadding ?? 10);
  $('#iconShape').value = profile.iconShape || 'squircle';
  if (profile.iconDataUrl) {
    const img = new Image();
    img.onload = () => { app.loadedIconImg = img; refreshIconPreviews(); };
    img.src = profile.iconDataUrl;
  }

  const fmtVal = ['apk', 'aab', 'both'].includes(profile.outputFormat) ? profile.outputFormat : 'apk';
  const fmtRadio = $('#buildForm').querySelector(`input[name="outputFormat"][value="${fmtVal}"]`);
  if (fmtRadio) fmtRadio.checked = true;

  const perms = { ...DEFAULT_PERMISSIONS, ...(profile.permissions || {}) };
  const form = $('#buildForm');
  form.querySelector('input[name="permInternet"]').checked = Boolean(perms.internet);
  form.querySelector('input[name="permCamera"]').checked = Boolean(perms.camera);
  form.querySelector('input[name="permMic"]').checked = Boolean(perms.microphone);
  form.querySelector('input[name="permLocation"]').checked = Boolean(perms.location);
  form.querySelector('input[name="permStorage"]').checked = Boolean(perms.storage);
  form.querySelector('input[name="permNotifications"]').checked = Boolean(perms.notifications);

  $('#themeColor').value = normalizeHexColor(profile.themeColor);
  $('#splashBox').checked = profile.splashEnabled !== false;
  $('#splashBgColor').value = normalizeHexColor(profile.splashBgColor || profile.themeColor);
  $('#pullRefreshBox').checked = profile.pullToRefresh !== false;
  $('#fullscreenBox').checked = Boolean(profile.fullscreen);
  $('#pinchZoomBox').checked = profile.pinchZoom !== false;
  $('#exitConfirmBox').checked = profile.exitConfirm !== false;
  if ($('#cleanUaBox')) $('#cleanUaBox').checked = Boolean(profile.cleanUserAgent);
  if ($('#r8ShrinkBox')) $('#r8ShrinkBox').checked = Boolean(profile.r8Shrink);
  if ($('#abiSplitBox')) $('#abiSplitBox').checked = Boolean(profile.abiSplit);
  if ($('#encryptAssetsBox')) $('#encryptAssetsBox').checked = Boolean(profile.encryptAssets);
  if ($('#buildVariantSelect')) $('#buildVariantSelect').value = normalizeBuildVariant(profile.buildVariant);
  $('#orientationSelect').value = normalizeOrientation(profile.orientation);
  $('#externalLinksSelect').value = profile.externalLinks === 'external_browser' ? 'external_browser' : 'in_app';
  if ($('#offlineModeSelect')) $('#offlineModeSelect').value = normalizeOfflineMode(profile.offlineMode);
  if ($('#allowedDomainsInput')) {
    $('#allowedDomainsInput').value = Array.isArray(profile.allowedDomains)
      ? profile.allowedDomains.join(', ')
      : String(profile.allowedDomains || '');
  }
  $('#offlineMsgInput').value = profile.offlineMessage || '';
  if ($('#bottomNavStyleSelect')) $('#bottomNavStyleSelect').value = normalizeBottomNavStyle(profile.bottomNavStyle);

  setBottomNavRows(profile.bottomNav || []);

  $('#bridgeBox').checked = profile.bridgeEnabled !== false;
  $('#appLockBox').checked = profile.appLock === 'biometric';
  $('#deepSchemeInput').value = profile.deepLinkScheme || '';
  $('#deepHostInput').value = profile.deepLinkHost || '';
  $('#updateFeedInput').value = profile.updateFeedUrl || '';
  if ($('#remoteConfigInput')) $('#remoteConfigInput').value = profile.remoteConfigUrl || '';
  if ($('#otaUrlInput')) $('#otaUrlInput').value = profile.otaBundleUrl || '';
  $('#customCssInput').value = profile.customCss || '';
  $('#customJsInput').value = profile.customJs || '';

  $('#admobAppInput').value = profile.admobAppId || '';
  $('#admobBannerInput').value = profile.admobBannerId || '';
  $('#admobInterInput').value = profile.admobInterstitialId || '';

  $('#featureTaglineInput').value = profile.tagline || '';
  $('#privacyEmailInput').value = profile.privacyEmail || '';
  if ($('#badgeRepoInput')) $('#badgeRepoInput').value = profile.repo || '';
  if ($('#pubRepoNameInput')) $('#pubRepoNameInput').value = makeProjectSlug(profile.appName || profile.packageName || 'my-android-app');
  if ($('#pubRepoDescInput')) $('#pubRepoDescInput').value = profile.tagline || '';
  if ($('#pubRepoResult')) {
    $('#pubRepoResult').hidden = true;
    $('#pubRepoResult').replaceChildren();
  }
  if ($('#devSha256Input')) {
    const cachedFp = profile.packageName ? (app.repoSha256Map.get(safePkgSlug(profile.packageName)) || '') : '';
    $('#devSha256Input').value = cachedFp;
  }

  if (profile.hasSavedKey && profile.packageName) {
    $('#signLockedNote').textContent = t('signLockedNote', { pkg: profile.packageName });
    $('#signLockedNote').hidden = false;
  } else {
    $('#signLockedNote').hidden = true;
  }
  $('#updateBanner').hidden = true;
  $('#buildError').textContent = '';

  showWorkspaceSubtab(subtab);
  setPreviewMode(profile.splashEnabled === false ? 'app' : (profile.source === 'html' ? 'app' : 'splash'));
  updatePhonePreview();
  checkRepoCommitSync(profile).catch(() => undefined);
}

async function checkRepoCommitSync(profile) {
  const banner = $('#repoSyncBanner');
  if (!banner) return;
  banner.hidden = true;
  if (app.demoMode || !app.gh || profile.source !== 'github' || !profile.repo || !profile.lastSyncedCommitSha) return;
  try {
    const branches = await app.gh.listBranches(profile.repo);
    const b = branches.find((x) => x.name === (profile.branch || 'main')) || branches[0];
    const latestSha = b?.commit?.sha;
    if (latestSha && latestSha !== profile.lastSyncedCommitSha) {
      $('#repoSyncText').textContent = t('repoSyncNotice', { repo: profile.repo, sha: latestSha.slice(0, 7) });
      banner.hidden = false;
    }
  } catch { /* ignore */ }
}

function enterRepackageMode(profile) {
  openProjectWorkspace(profile, 'source');
  app.repackagingFrom = profile.packageName || null;
  const cfgRadio = $('#buildForm').querySelector('input[name="repoConfigMode"][value="custom"]');
  if (cfgRadio) cfgRadio.checked = true;
  syncRepoConfigMode();

  const sameCode = Number(profile.versionCode) || 1;
  $('#updateBannerText').textContent = t('repackNotice', { name: profile.appName || profile.packageName, code: sameCode });
  $('#updateBanner').hidden = false;
  $('#packageName').readOnly = false;
  $('#versionCode').value = String(sameCode);
  $('#signLockedNote').hidden = true;

  $('#packageName').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => {
    $('#packageName').focus();
    $('#packageName').select();
  }, 180);
}

function snapshotFormAsDraft(existing = app.activeProject) {
  const form = $('#buildForm');
  const fd = new FormData(form);
  const src = currentSource();
  const repoConfigMode = (src === 'zip' || src === 'github') ? currentRepoConfigMode() : 'custom';
  const appName = String(fd.get('appName') || existing?.appName || 'My App').trim().slice(0, 40);
  let packageName = String(fd.get('packageName') || existing?.packageName || '').trim();
  if (!packageName && appName) packageName = suggestPackageName(appName);

  const rawIconBg = normalizeHexColor(fd.get('iconBgColor'));
  return {
    ...(existing || {}),
    id: existing?.id || makeProjectSlug(packageName || appName || crypto.randomUUID()),
    appName,
    packageName,
    versionName: String(fd.get('versionName') || '1.0.0').trim().replace(/^v(?=\d)/i, '') || '1.0.0',
    versionCode: normalizeVersionCode(fd.get('versionCode')) || 1,
    minSdk: Number(fd.get('minSdk')) || 24,
    source: src,
    repoConfigMode,
    url: src === 'website' ? normalizeWebsiteUrl(String(fd.get('url') || '')) : (existing?.url || ''),
    html: src === 'html' ? String(fd.get('html') || '').slice(0, 100000) : (existing?.html || ''),
    repo: activeGithubRepo() || existing?.repo || '',
    branch: String(fd.get('branch') || existing?.branch || ''),
    folder: String(fd.get('folder') || existing?.folder || ''),
    outputFormat: currentOutputFormat(),
    buildVariant: normalizeBuildVariant(fd.get('buildVariant')),
    permissions: {
      internet: form.querySelector('input[name="permInternet"]').checked,
      camera: form.querySelector('input[name="permCamera"]').checked,
      microphone: form.querySelector('input[name="permMic"]').checked,
      location: form.querySelector('input[name="permLocation"]').checked,
      storage: form.querySelector('input[name="permStorage"]').checked,
      notifications: form.querySelector('input[name="permNotifications"]').checked,
    },
    themeColor: normalizeHexColor(fd.get('themeColor')),
    splashEnabled: Boolean(form.querySelector('input[name="splashEnabled"]').checked),
    splashBgColor: normalizeHexColor(fd.get('splashBgColor')),
    pullToRefresh: Boolean(form.querySelector('input[name="pullToRefresh"]').checked),
    fullscreen: Boolean(form.querySelector('input[name="fullscreen"]').checked),
    pinchZoom: Boolean(form.querySelector('input[name="pinchZoom"]').checked),
    exitConfirm: Boolean(form.querySelector('input[name="exitConfirm"]').checked),
    cleanUserAgent: Boolean(form.querySelector('input[name="cleanUserAgent"]')?.checked),
    r8Shrink: Boolean(form.querySelector('input[name="r8Shrink"]')?.checked),
    abiSplit: Boolean(form.querySelector('input[name="abiSplit"]')?.checked),
    encryptAssets: Boolean(form.querySelector('input[name="encryptAssets"]')?.checked),
    orientation: normalizeOrientation(fd.get('orientation')),
    externalLinks: fd.get('externalLinks') === 'external_browser' ? 'external_browser' : 'in_app',
    offlineMode: normalizeOfflineMode(fd.get('offlineMode')),
    allowedDomains: normalizeAllowedDomains(fd.get('allowedDomains')),
    offlineMessage: String(fd.get('offlineMessage') || '').trim().slice(0, 200),
    bottomNavStyle: normalizeBottomNavStyle(fd.get('bottomNavStyle')),
    bottomNav: readBottomNavRows(),
    bridgeEnabled: Boolean(form.querySelector('input[name="bridgeEnabled"]').checked),
    appLock: form.querySelector('input[name="appLock"]').checked ? 'biometric' : 'none',
    deepLinkScheme: normalizeDeepLinkScheme(fd.get('deepLinkScheme')),
    deepLinkHost: normalizeDeepLinkHost(fd.get('deepLinkHost')),
    updateFeedUrl: normalizeHttpsOptionalUrl(fd.get('updateFeedUrl')),
    remoteConfigUrl: normalizeHttpsOptionalUrl(fd.get('remoteConfigUrl')),
    otaBundleUrl: normalizeHttpsOptionalUrl(fd.get('otaBundleUrl')),
    customCss: String(fd.get('customCss') || '').slice(0, 16000),
    customJs: String(fd.get('customJs') || '').slice(0, 16000),
    admobAppId: String(fd.get('admobAppId') || '').trim(),
    admobBannerId: String(fd.get('admobBannerId') || '').trim(),
    admobInterstitialId: String(fd.get('admobInterstitialId') || '').trim(),
    iconBgColor: rawIconBg,
    iconPadding: Number(fd.get('iconPadding') ?? 10),
    iconShape: String(fd.get('iconShape') || 'squircle'),
    iconDataUrl: app.loadedIconDataUrl || existing?.iconDataUrl || '',
    tagline: $('#featureTaglineInput')?.value?.trim() || existing?.tagline || '',
    privacyEmail: $('#privacyEmailInput')?.value?.trim() || existing?.privacyEmail || '',
    updatedAt: new Date().toISOString(),
  };
}

async function persistDraftToRepo(profile) {
  saveLocalApp(profile);
  const idx = app.apps.findIndex((a) => projectKey(a) === profile.id);
  if (idx >= 0) app.apps[idx] = profile;
  else app.apps.unshift(profile);

  if (!app.demoMode && navigator.onLine !== false) {
    syncProjectToFirebase(profile).catch(() => {});
  }

  if (!app.demoMode && canWriteTargetRepo() && app.repo && navigator.onLine !== false) {
    const path = `.ghbuilder/apps/${profile.id}.json`;
    try {
      const existing = await app.gh.getContent(app.repo, path);
      await app.gh.putContent(
        app.repo,
        path,
        ENC.encode(JSON.stringify(profile, null, 2)),
        `draft: ${profile.appName || profile.id}`,
        existing?.sha,
      );
    } catch { /* offline / deferred safely */ }
  }
}

class FieldValidationError extends Error {
  constructor(message, fieldSelector) {
    super(message);
    this.fieldSelector = fieldSelector;
  }
}

async function collectValues(form) {
  const fd = new FormData(form);
  const source = currentSource();
  const repoConfigMode = (source === 'zip' || source === 'github') ? currentRepoConfigMode() : 'custom';
  const useRepoConfig = repoConfigMode === 'in_repo';

  let appName = String(fd.get('appName') || '').trim();
  let packageName = String(fd.get('packageName') || '').trim();
  if (useRepoConfig && !appName) appName = app.activeProject?.appName || 'App';
  if (!packageName && appName) packageName = suggestPackageName(appName);

  const versionName = useRepoConfig
    ? (String(fd.get('versionName') || '1.0.0').trim() || '1.0.0')
    : String(fd.get('versionName') || '').trim().replace(/^v(?=\d)/i, '');
  const versionCode = useRepoConfig
    ? (normalizeVersionCode(fd.get('versionCode')) || 1)
    : normalizeVersionCode(fd.get('versionCode'));
  const signingMode = currentSigningMode();
  const outputFormat = currentOutputFormat();

  const fbFile = fd.get('firebaseJsonFile');
  let firebaseBytes = null;
  if (fbFile instanceof File && fbFile.size > 0) {
    firebaseBytes = new Uint8Array(await fbFile.arrayBuffer());
  }

  const draft = snapshotFormAsDraft(app.activeProject);
  const v = {
    ...draft,
    appName,
    packageName,
    versionName,
    versionCode,
    useRepoConfig,
    signingMode,
    outputFormat,
    keystoreBytes: null,
    keystorePass: String(fd.get('keystorePass') || ''),
    keyAlias: String(fd.get('keyAlias') || '').trim(),
    keyPass: String(fd.get('keyPass') || ''),
    firebaseGoogleServicesJson: firebaseBytes,
  };

  if (!useRepoConfig) {
    if (!v.appName || v.appName.length > 40) throw new FieldValidationError(t('errAppName'), '#appName');
    if (!isValidPackageName(v.packageName)) throw new FieldValidationError(t('errPackage'), '#packageName');
    if (!VERSION_RE.test(v.versionName)) throw new FieldValidationError(t('errVersion'), '#versionName');
    if (!v.versionCode) throw new FieldValidationError(t('errVersionCode'), '#versionCode');
    if (!ALLOWED_MIN_SDK.includes(v.minSdk)) throw new FieldValidationError(t('errMinSdk'), '#minSdk');
  }

  if (v.source === 'website' && !isValidWebsiteUrl(v.url)) throw new FieldValidationError(t('errUrl'), '#urlInput');
  if (v.source === 'html' && !v.html.trim()) throw new FieldValidationError(t('errHtmlEmpty'), '#htmlInput');
  if (v.source === 'zip') {
    const file = fd.get('archive');
    if (!(file instanceof File) || file.size === 0) throw new FieldValidationError(t('errZipMissing'), '#archiveInput');
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (!isZip(head)) throw new FieldValidationError(t('errZipInvalid'), '#archiveInput');
    v.archiveFile = file;
  }
  if (v.source === 'github') {
    if (!REPO_RE.test(v.repo)) throw new FieldValidationError(t('errRepoSelect'), '#repoUrlInput');
    if (!isSafeBranch(v.branch)) throw new FieldValidationError(t('errBranchSelect'), '#branchSelect');
    if (v.folder && !normalizeRepoPath(v.folder)) throw new FieldValidationError(t('errFolder'), '#folderSelect');
  }

  if (v.signingMode === 'custom') {
    const ksFile = fd.get('keystoreFile');
    if (!(ksFile instanceof File) || ksFile.size === 0) throw new FieldValidationError(t('errKeystoreMissing'), '#keystoreFile');
    if (!v.keystorePass || !v.keyAlias || !v.keyPass) throw new FieldValidationError(t('errKeystoreFields'), '#keystorePass');
    v.keystoreBytes = new Uint8Array(await ksFile.arrayBuffer());
  }

  if (!useRepoConfig && (app.loadedIconImg || (fd.get('icon') instanceof File && fd.get('icon').size > 0))) {
    if (fd.get('icon') instanceof File && fd.get('icon').size > 0) {
      app.loadedIconImg = await loadIconBitmapFromFile(fd.get('icon'));
    }
    const { bytes } = await renderAdaptiveIconPngBytes(512);
    v.icon = bytes;
    v.iconDataUrl = app.loadedIconDataUrl || v.iconDataUrl || '';
  } else {
    v.icon = null;
  }

  return v;
}

function isNativeProjectMap(files) {
  for (const [key, bytes] of files) {
    const base = key.split('/').pop();
    if (base === 'build.gradle' || base === 'build.gradle.kts' || base === 'settings.gradle' || base === 'settings.gradle.kts') {
      return true;
    }
    if (base === 'pubspec.yaml' && DEC.decode(bytes).includes('flutter:')) {
      return true;
    }
  }
  return false;
}

async function startBuild(v) {
  const id = crypto.randomUUID();
  const runLabel = makeRunLabel(v.packageName, v.versionCode, id);
  const dir = `builds/${id}`;
  let webFiles = new Map();
  let startUrl = null;
  const add = new Map();
  let nativeFiles = null;
  let commitShaUsed = v.lastSyncedCommitSha || '';

  updatePushProgress(0.12, t('pushPreparing'));

  if (v.source === 'website') startUrl = v.url;
  if (v.source === 'html') {
    const htmlBytes = ENC.encode(v.html);
    if (htmlBytes.byteLength <= LIMITS.CHUNK_BYTES) {
      webFiles.set('index.html', htmlBytes);
    } else {
      addBlobOrChunks(add, `${dir}/app/src/main/assets/www/index.html`, htmlBytes);
    }
  }
  if (v.source === 'zip') addBlobOrChunks(add, `${dir}/source.zip`, v.archiveFile);
  if (v.source === 'github') {
    const branches = app.branchesCache.get(v.repo) || (await app.gh.listBranches(v.repo));
    const bObj = branches.find((b) => b.name === v.branch);
    if (bObj?.commit?.sha) commitShaUsed = bObj.commit.sha;

    const repoFiles = await fetchRepoFolder(v.repo, v.branch, normalizeRepoPath(v.folder) ?? '', (done, total) => {
      updatePushProgress(0.12 + (done / Math.max(1, total)) * 0.22, t('loadingRepos'));
    });
    if (isNativeProjectMap(repoFiles)) {
      nativeFiles = repoFiles;
    } else {
      webFiles = repoFiles;
    }
  }

  if (nativeFiles) {
    for (const [path, content] of nativeFiles) {
      addBlobOrChunks(add, `${dir}/${path}`, content);
    }
    if (v.firebaseGoogleServicesJson) {
      add.set(`${dir}/.ghbuilder-firebase/google-services.json`, v.firebaseGoogleServicesJson);
    }
  } else {
    const smallWebFiles = new Map();
    const largeWebFiles = new Map();
    for (const [path, content] of webFiles) {
      if (content.byteLength > LIMITS.CHUNK_BYTES) largeWebFiles.set(path, content);
      else smallWebFiles.set(path, content);
    }
    const project = generateProject(
      {
        appName: v.appName,
        packageName: v.packageName,
        versionName: v.versionName,
        versionCode: v.versionCode,
        minSdk: v.minSdk,
        startUrl,
        icon: v.icon,
        permissions: v.permissions,
        themeColor: v.themeColor,
        splashEnabled: v.splashEnabled,
        splashBgColor: v.splashBgColor,
        fullscreen: v.fullscreen,
        pullToRefresh: v.pullToRefresh,
        pinchZoom: v.pinchZoom,
        exitConfirm: v.exitConfirm,
        orientation: v.orientation,
        externalLinks: v.externalLinks,
        allowedDomains: v.allowedDomains,
        offlineMode: v.offlineMode,
        offlineMessage: v.offlineMessage,
        bottomNavStyle: v.bottomNavStyle,
        bottomNav: v.bottomNav,
        bridgeEnabled: v.bridgeEnabled,
        appLock: v.appLock,
        deepLinkScheme: v.deepLinkScheme,
        deepLinkHost: v.deepLinkHost,
        updateFeedUrl: v.updateFeedUrl,
        remoteConfigUrl: v.remoteConfigUrl,
        otaBundleUrl: v.otaBundleUrl,
        customCss: v.customCss,
        customJs: v.customJs,
        cleanUserAgent: Boolean(v.cleanUserAgent),
        r8Shrink: Boolean(v.r8Shrink),
        abiSplit: Boolean(v.abiSplit),
        encryptAssets: Boolean(v.encryptAssets),
        admobAppId: ADMOB_APP_RE.test(v.admobAppId) ? v.admobAppId : '',
        admobBannerId: ADMOB_UNIT_RE.test(v.admobBannerId) ? v.admobBannerId : '',
        admobInterstitialId: ADMOB_UNIT_RE.test(v.admobInterstitialId) ? v.admobInterstitialId : '',
        firebaseGoogleServicesJson: v.firebaseGoogleServicesJson,
      },
      smallWebFiles,
    );
    for (const [path, content] of project) addBlobOrChunks(add, `${dir}/${path}`, content);
    for (const [path, content] of largeWebFiles) addBlobOrChunks(add, `${dir}/app/src/main/assets/www/${path}`, content);
  }

  const profileSlug = v.id || makeProjectSlug(v.packageName || v.appName);
  const appProfile = {
    ...v,
    id: profileSlug,
    archiveFile: undefined,
    keystoreBytes: undefined,
    keystorePass: undefined,
    keyPass: undefined,
    firebaseGoogleServicesJson: undefined,
    icon: undefined,
    isDraft: false,
    hasSavedKey: true,
    lastSyncedCommitSha: commitShaUsed,
    lastBuildId: id,
    runLabel,
    updatedAt: new Date().toISOString(),
  };

  add.set(`${dir}/.ghbuilder-meta.json`, ENC.encode(JSON.stringify({
    appName: v.appName,
    versionName: v.versionName,
    packageName: v.packageName,
    profileSlug,
    outputFormat: v.outputFormat,
    buildVariant: normalizeBuildVariant(v.buildVariant),
    useRepoConfig: Boolean(v.useRepoConfig),
    forcePackageName: (app.repackagingFrom && v.packageName !== app.repackagingFrom) ? v.packageName : '',
    signingMode: v.signingMode,
    runLabel,
    profile: appProfile,
  })));

  if (v.signingMode === 'custom' && v.keystoreBytes) {
    add.set(`${dir}/.ghbuilder-sign/release.jks`, v.keystoreBytes);
    add.set(`${dir}/.ghbuilder-sign/creds.json`, ENC.encode(JSON.stringify({
      storePassword: v.keystorePass,
      keyAlias: v.keyAlias,
      keyPassword: v.keyPass,
    })));
  }

  const baseFraction = v.source === 'github' ? 0.35 : 0.18;
  updatePushProgress(baseFraction, t('pushUploading', { done: 0, total: add.size }));

  await app.gh.commitFiles(app.repo, app.branch, {
    add,
    message: `build ${runLabel}`,
    onProgress: (done, total, stage) => {
      if (stage === 'commit') {
        updatePushProgress(0.90, t('pushCommit'));
      } else {
        const span = 0.88 - baseFraction;
        updatePushProgress(baseFraction + (done / Math.max(1, total)) * span, t('pushUploading', { done, total }));
      }
    },
  });

  updatePushProgress(0.95, t('pushCommit'));
  await app.gh.dispatch(app.repo, app.branch, id, runLabel);
  updatePushProgress(1, t('buildStarted'));

  saveLocalApp(appProfile);
  app.activeProject = appProfile;
  rememberBuild(id, {
    appName: v.appName,
    packageName: v.packageName,
    projectId: profileSlug,
    versionCode: v.versionCode,
    versionName: v.versionName,
    sourceType: v.source,
    outputFormat: v.outputFormat,
    buildVariant: normalizeBuildVariant(v.buildVariant),
    runLabel,
    pendingCount: true,
    recordedOutcome: false,
    createdAt: new Date().toISOString(),
  });

  syncProjectToFirebase(appProfile).catch(() => {});
  recordBuildToFirebase({
    buildId: id,
    projectId: profileSlug,
    appName: v.appName,
    packageName: v.packageName,
    versionCode: v.versionCode,
    versionName: v.versionName,
    source: v.source,
    outputFormat: v.outputFormat,
    buildVariant: normalizeBuildVariant(v.buildVariant),
    status: 'queued',
    runLabel,
  }).catch(() => {});

  return { id, runLabel };
}

function matchesRun(run, id, runLabel) {
  const title = String(run.display_title || '');
  const shortTag = id.replace(/-/g, '').slice(0, 6);
  return title === `build-${id}` || (runLabel && title === runLabel) || title.endsWith(`-${shortTag}`);
}

function watchBuild(id, runLabel) {
  if (app.polls.has(id)) return;
  let tries = 0;
  const poll = async () => {
    tries += 1;
    try {
      const runs = await app.gh.listRuns(app.repo);
      const run = runs.find((r) => matchesRun(r, id, runLabel));
      if (run && run.status === 'completed') {
        app.polls.delete(id);
        const ok = run.conclusion === 'success';
        if (ok) {
          recordSuccessfulBuildOnce(id, {
            runId: run.id,
            logUrl: SAFE_LINK.test(run.html_url) ? run.html_url : null,
          });
        } else {
          const meta = readMeta();
          const m = meta[id] || {};
          recordBuildToFirebase({
            buildId: id,
            appName: m.appName || run.display_title || 'App',
            packageName: m.packageName || '',
            source: m.sourceType || 'website',
            outputFormat: m.outputFormat || 'apk',
            buildVariant: m.buildVariant || 'release',
            status: 'completed',
            conclusion: run.conclusion || 'failure',
            runId: run.id,
            logUrl: SAFE_LINK.test(run.html_url) ? run.html_url : null,
            failureReason: `GitHub Actions conclusion: ${run.conclusion || 'failure'}`,
          }).catch(() => {});
          try {
            if (meta[id]) {
              meta[id] = { ...meta[id], pendingCount: false, recordedOutcome: true };
              localStorage.setItem(accountStorageKey(META_KEY), JSON.stringify(meta));
            }
          } catch { /* ignore */ }
        }
        notify(ok ? t('buildOk') : t('buildFail'), !ok);
        await refreshHistory();
        await refreshApps();
        if (app.activeProject) renderWorkspaceBuilds();
        return;
      }
      if (!$('#panel-history').hidden || !$('#wsPaneKit').hidden) {
        await refreshHistory();
        if (app.activeProject) renderWorkspaceBuilds();
      }
    } catch { /* retry next tick */ }
    if (tries >= 260) {
      app.polls.delete(id);
      return;
    }
    const delay = tries <= 10 ? 3000 : 8000;
    app.polls.set(id, setTimeout(poll, delay));
  };
  app.polls.set(id, setTimeout(poll, 3000));
}

/* ============ প্রজেক্ট তালিকা ও ১৫-দিনের আর্কাইভ ============ */
function updateArchiveChipLabel() {
  const chip = $('#archiveFilterChip');
  if (!chip) return;
  const count = app.archive.length;
  chip.textContent = count > 0 ? t('filterArchiveCount', { n: count }) : t('filterArchive');
}

async function refreshApps() {
  if (app.demoMode || !app.gh || !app.repo || !canReadTargetRepo()) {
    const byKey = { ...readLocalApps() };
    const archiveByKey = { ...readLocalArchive() };
    const activeArchive = purgeExpiredArchiveItems(Object.values(archiveByKey));
    writeLocalArchiveMap(activeArchive);
    app.archive = activeArchive.sort((a, b) => String(b.archivedAt || '').localeCompare(String(a.archivedAt || '')));
    app.apps = Object.values(byKey).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    updateArchiveChipLabel();
    renderFilteredProjects();
    return;
  }
  const sk = $('#appsSkeleton');
  const showSk = $('#appsList').childElementCount === 0;
  if (showSk && sk) {
    sk.hidden = false;
    $('#appsEmpty').hidden = true;
  }
  try {
    const [dirEntries, archiveEntries, releases] = await Promise.all([
      app.gh.listDir(app.repo, '.ghbuilder/apps'),
      app.gh.listDir(app.repo, '.ghbuilder/archive'),
      app.gh.listReleases(app.repo),
    ]);
    app.releases = releases;

    const byKey = { ...readLocalApps() };
    const jsonEntries = dirEntries.filter((x) => x.type === 'file' && x.name.endsWith('.json'));

    const archiveByKey = { ...readLocalArchive() };
    const archiveJsonEntries = archiveEntries.filter((x) => x.type === 'file' && x.name.endsWith('.json'));

    await Promise.all([
      ...jsonEntries.map(async (entry) => {
        try {
          const file = await app.gh.getContent(app.repo, entry.path);
          if (file?.content) {
            const parsed = JSON.parse(DEC.decode(base64ToBytes(file.content)));
            if (parsed?.packageName || parsed?.id) {
              const k = projectKey(parsed);
              parsed.id = k;
              const prev = byKey[k];
              if (!prev || String(parsed.updatedAt || '') >= String(prev.updatedAt || '')) {
                byKey[k] = parsed;
              }
            }
          }
        } catch { /* ignore */ }
      }),
      ...archiveJsonEntries.map(async (entry) => {
        try {
          const file = await app.gh.getContent(app.repo, entry.path);
          if (file?.content) {
            const parsed = JSON.parse(DEC.decode(base64ToBytes(file.content)));
            if (parsed?.packageName || parsed?.id) {
              const k = projectKey(parsed);
              parsed.id = k;
              const prev = archiveByKey[k];
              if (!prev || String(parsed.archivedAt || '') >= String(prev.archivedAt || '')) {
                archiveByKey[k] = parsed;
              }
            }
          }
        } catch { /* ignore */ }
      }),
    ]);

    const activeArchive = purgeExpiredArchiveItems(Object.values(archiveByKey));
    writeLocalArchiveMap(activeArchive);
    app.archive = activeArchive.sort((a, b) => String(b.archivedAt || '').localeCompare(String(a.archivedAt || '')));

    app.apps = Object.values(byKey).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    updateArchiveChipLabel();
    renderFilteredProjects();
  } finally {
    if (sk) sk.hidden = true;
  }
}

function renderFilteredProjects() {
  const q = ($('#projectSearch')?.value || '').trim().toLowerCase();
  const filter = app.projectFilter || 'all';
  const isArchiveView = filter === 'archive';

  if (isArchiveView) {
    const cleaned = purgeExpiredArchiveItems(app.archive);
    if (cleaned.length !== app.archive.length) {
      app.archive = cleaned;
    }
  }
  updateArchiveChipLabel();

  const banner = $('#archiveNoticeBanner');
  if (banner) banner.hidden = !isArchiveView;

  const sourceList = isArchiveView ? app.archive : app.apps;
  const filtered = sourceList.filter((item) => {
    if (!isArchiveView && filter !== 'all' && (item.source || 'website') !== filter) return false;
    if (!q) return true;
    return (
      String(item.appName || '').toLowerCase().includes(q) ||
      String(item.packageName || '').toLowerCase().includes(q)
    );
  });
  renderApps(filtered, isArchiveView);
}

const SOURCE_KEYS = { website: 'srcLabelWebsite', html: 'srcLabelHtml', zip: 'srcLabelZip', github: 'srcLabelGithub' };

function renderApps(apps, isArchiveView = false) {
  const list = $('#appsList');
  list.replaceChildren();
  const emptyCard = $('#appsEmpty');
  emptyCard.hidden = apps.length > 0;
  if (emptyCard && apps.length === 0) {
    const emptyTitle = $('#appsEmptyTitle');
    const emptyDesc = $('#appsEmptyDesc');
    const emptyBtn = $('#appsEmptyNewBtn');
    if (emptyTitle) emptyTitle.textContent = t(isArchiveView ? 'emptyArchiveTitle' : 'emptyProjectsTitle');
    if (emptyDesc) emptyDesc.textContent = t(isArchiveView ? 'emptyArchiveDesc' : 'emptyProjects');
    if (emptyBtn) emptyBtn.hidden = isArchiveView;
  }

  for (const item of apps) {
    const li = document.createElement('li');
    li.className = 'build-item';

    const top = document.createElement('div');
    top.className = 'build-top';

    const head = document.createElement('div');
    head.className = 'project-card-head';

    const avatar = document.createElement('div');
    avatar.className = 'project-avatar';
    avatar.style.backgroundColor = normalizeHexColor(item.iconBgColor || item.themeColor);
    if (item.iconDataUrl) {
      const img = document.createElement('img');
      img.src = item.iconDataUrl;
      img.alt = '';
      avatar.appendChild(img);
    } else {
      avatar.textContent = (item.appName || 'A').slice(0, 2).toUpperCase();
    }

    const titleWrap = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'build-name';
    name.textContent = item.appName || item.packageName || 'Untitled';
    const pkg = document.createElement('div');
    pkg.className = 'build-meta';
    pkg.textContent = item.packageName || t(SOURCE_KEYS[item.source] || 'srcLabelWebsite');
    titleWrap.append(name, pkg);
    head.append(avatar, titleWrap);

    if (isArchiveView) {
      const status = getArchiveStatus(item.archivedAt);
      const countdown = document.createElement('span');
      countdown.className = 'archive-countdown tabular-num';
      countdown.textContent = status.daysLeft <= 1
        ? t('archiveExpiresToday')
        : t('archiveDaysLeft', { days: status.daysLeft });
      top.append(head, countdown);
    } else {
      const badge = document.createElement('span');
      badge.className = item.isDraft ? 'status-tag warn' : 'status-tag ok';
      badge.textContent = item.isDraft ? t('draftBadge') : t('signedKeyBadge');
      top.append(head, badge);
    }

    const meta = document.createElement('div');
    meta.className = 'build-meta tabular-num';
    const srcLabel = t(SOURCE_KEYS[item.source] || 'srcLabelWebsite');
    meta.textContent = `${srcLabel} · ${t('versionMeta', { vname: item.versionName || '1.0.0', vcode: item.versionCode || 1 })}`;

    const actions = document.createElement('div');
    actions.className = 'build-actions';

    if (isArchiveView) {
      // আর্কাইভ থেকে ম্যানুয়ালি ডিলিট করা যাবে না — শুধু রিস্টোর করা যাবে।
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn btn-primary';
      restoreBtn.textContent = t('restoreProjectBtn');
      restoreBtn.addEventListener('click', () => restoreProject(item, restoreBtn));
      actions.appendChild(restoreBtn);
    } else {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-primary';
      openBtn.textContent = t('openWorkspaceBtn');
      openBtn.addEventListener('click', () => openProjectWorkspace(item, 'source'));
      actions.appendChild(openBtn);

      const cloneBtn = document.createElement('button');
      cloneBtn.type = 'button';
      cloneBtn.className = 'btn';
      cloneBtn.textContent = t('cloneProjectBtn');
      cloneBtn.addEventListener('click', () => duplicateProject(item));
      actions.appendChild(cloneBtn);

      const keyBtn = document.createElement('button');
      keyBtn.type = 'button';
      keyBtn.className = 'btn key-btn';
      keyBtn.title = t('ksModalTitle');
      keyBtn.textContent = t('keystoreBtn');
      keyBtn.addEventListener('click', () => openKeystoreModal(item));
      actions.appendChild(keyBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-sm btn-danger-ghost';
      delBtn.textContent = t('deleteProjectBtn');
      delBtn.addEventListener('click', () => openArchiveConfirmModal(item));
      actions.appendChild(delBtn);
    }

    li.append(top, meta, actions);
    list.appendChild(li);
  }
}

async function duplicateProject(item) {
  const copyPkg = `${item.packageName || 'com.example.app'}_copy`.slice(0, 100);
  const copy = {
    ...item,
    id: makeProjectSlug(`${item.id || item.appName}-copy-${Date.now().toString(36).slice(-4)}`),
    appName: `${item.appName || 'App'} Copy`.slice(0, 40),
    packageName: isValidPackageName(copyPkg) ? copyPkg : suggestPackageName(`${item.appName || 'App'} Copy`),
    isDraft: true,
    hasSavedKey: false,
    lastBuildId: null,
    updatedAt: new Date().toISOString(),
  };
  await persistDraftToRepo(copy);
  notify(t('projectCloned'));
  openProjectWorkspace(copy, 'source');
}

function openArchiveConfirmModal(item) {
  app.pendingArchiveTarget = item;
  const label = item.appName || item.packageName || 'Project';
  if ($('#confirmArchiveProjectMeta')) {
    $('#confirmArchiveProjectMeta').textContent = item.packageName ? `${label} · ${item.packageName}` : label;
  }
  if ($('#confirmArchiveDesc')) {
    $('#confirmArchiveDesc').textContent = t('confirmArchiveDesc', { name: label });
  }
  const overlay = $('#confirmArchiveOverlay');
  if (overlay) {
    overlay.hidden = false;
    setTimeout(() => $('#confirmArchiveCancelBtn')?.focus(), 80);
  }
}

function closeArchiveConfirmModal() {
  app.pendingArchiveTarget = null;
  const overlay = $('#confirmArchiveOverlay');
  if (overlay) overlay.hidden = true;
}

async function archiveProject(item) {
  if (!item) return;
  const key = projectKey(item);
  const nowIso = new Date().toISOString();
  const status = getArchiveStatus(nowIso);
  const archivedItem = {
    ...item,
    id: key,
    archivedAt: nowIso,
    expiresAt: status.expiresAt,
  };

  removeLocalApp(key);
  app.apps = app.apps.filter((a) => projectKey(a) !== key);

  saveLocalArchiveItem(archivedItem);
  app.archive = [archivedItem, ...app.archive.filter((a) => projectKey(a) !== key)];
  closeArchiveConfirmModal();
  updateArchiveChipLabel();
  renderFilteredProjects();
  notify(t('archiveMovedNotice', { name: item.appName || item.packageName || 'Project' }));

  if (!app.demoMode && canWriteTargetRepo() && app.repo && navigator.onLine !== false) {
    const archivePath = `.ghbuilder/archive/${key}.json`;
    try {
      const existingArch = await app.gh.getContent(app.repo, archivePath);
      await app.gh.putContent(
        app.repo,
        archivePath,
        ENC.encode(JSON.stringify(archivedItem, null, 2)),
        `archive ${key} (retain ${ARCHIVE_RETENTION_DAYS}d)`,
        existingArch?.sha,
      );
    } catch { /* ignore */ }
    await deleteRepoFileIfPresent(`.ghbuilder/apps/${key}.json`, `move ${key} to archive`);
  }
}

async function restoreProject(item, btn = null) {
  if (!item) return;
  const key = projectKey(item);
  setBusy(btn, true);
  try {
    const restored = { ...item };
    delete restored.archivedAt;
    delete restored.expiresAt;
    restored.id = key;
    restored.updatedAt = new Date().toISOString();

    removeLocalArchiveItem(key);
    app.archive = app.archive.filter((a) => projectKey(a) !== key);
    await persistDraftToRepo(restored);
    await deleteRepoFileIfPresent(`.ghbuilder/archive/${key}.json`, `restore ${key} from archive`);

    app.projectFilter = 'all';
    $$('#projectFilter .fchip').forEach((c) => c.classList.toggle('is-active', c.dataset.filter === 'all'));
    updateArchiveChipLabel();
    renderFilteredProjects();
    notify(t('projectRestoredNotice', { name: restored.appName || restored.packageName || 'Project' }));
  } finally {
    setBusy(btn, false);
  }
}

/* ============ স্টোর কিট ও QR মডাল ============ */
function openQrModal(url) {
  const mount = $('#qrSvgMount');
  mount.replaceChildren();
  mount.appendChild(renderQrSvgElement(url, 220));
  $('#qrUrlPreview').textContent = url;
  $('#qrOverlay').hidden = false;
}

function closeQrModal() {
  $('#qrOverlay').hidden = true;
}

function parseReleaseBlobMap(bodyText) {
  const m = String(bodyText || '').match(/<!--\s*(?:bdtool|ghbuilder)-blobs:(\{[^\n]+\})\s*-->/);
  if (!m) return {};
  try {
    const parsed = JSON.parse(m[1]);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function openDownloadModal({ apiUrl, blobUrl, directHref, filename }) {
  const verified = await requireVerifiedEmail({ operation: `download ${filename || 'build artifact'}` });
  if (!verified) return;
  app.activeDownload = { apiUrl, blobUrl, directHref, filename };
  const overlay = $('#downloadOverlay');
  if (!overlay) return;
  const metaEl = $('#dlModalMeta');
  const directBox = $('#dlDirectOptionBox');
  const directBtn = $('#dlDirectBtn');
  const apiBox = $('#dlApiOptionBox');
  const apiBtn = $('#dlApiBtn');
  const errEl = $('#dlModalError');

  if (metaEl) metaEl.textContent = filename || '';
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  const hasDirect = Boolean(directHref && SAFE_LINK.test(directHref));
  if (directBox) directBox.hidden = !hasDirect;
  if (directBtn) directBtn.href = hasDirect ? directHref : '#';

  const hasApi = Boolean((blobUrl || apiUrl) && app.gh?.downloadReleaseAsset && !app.demoMode);
  if (apiBox) apiBox.hidden = !hasApi;
  if (apiBtn) setBusy(apiBtn, false);

  overlay.hidden = false;
}

function closeDownloadModal() {
  const overlay = $('#downloadOverlay');
  if (overlay) overlay.hidden = true;
  app.activeDownload = null;
}

async function ensureProjectSha256Loaded(proj) {
  if (!proj?.packageName || !app.gh || !app.repo || navigator.onLine === false) return;
  const safePkg = safePkgSlug(proj.packageName);
  if (app.repoSha256Map.has(safePkg)) {
    const fp = app.repoSha256Map.get(safePkg);
    if (fp && $('#devSha256Input') && !$('#devSha256Input').value.trim()) {
      $('#devSha256Input').value = fp;
      refreshStoreKitTools();
    }
    return;
  }
  try {
    const credsBytes = await readRepoBytes(`.ghbuilder/keys/${safePkg}.json`);
    if (!credsBytes) return;
    const creds = JSON.parse(DEC.decode(credsBytes));
    const fp = String(creds?.sha256 || '').trim().toUpperCase();
    app.repoSha256Map.set(safePkg, fp);
    if (fp && $('#devSha256Input') && !$('#devSha256Input').value.trim() && app.activeProject?.packageName === proj.packageName) {
      $('#devSha256Input').value = fp;
      refreshStoreKitTools();
    }
  } catch { /* no saved key yet */ }
}

async function refreshStoreKitTools() {
  const proj = snapshotFormAsDraft(app.activeProject);
  const fc = $('#featureCanvas');
  if (fc) {
    const iconRes = await renderAdaptiveIconPngBytes(256).catch(() => null);
    drawFeatureGraphicCanvas(fc, {
      appName: proj.appName || 'My App',
      tagline: $('#featureTaglineInput')?.value?.trim() || 'Fast Android App built on BD Tool',
      themeColor: proj.themeColor,
      iconCanvas: iconRes?.canvas || null,
    });
  }
  const policy = generatePrivacyPolicy({
    appName: proj.appName,
    packageName: proj.packageName,
    contactEmail: $('#privacyEmailInput')?.value?.trim() || 'support@example.com',
    permissions: proj.permissions,
    admobAppId: proj.admobAppId,
    hasFirebase: Boolean(app.activeProject?.hasFirebase),
  });
  if ($('#privacyOutput')) $('#privacyOutput').value = policy.md;

  const sha256 = $('#devSha256Input')?.value?.trim() || (proj.packageName ? app.repoSha256Map.get(safePkgSlug(proj.packageName)) : '') || '';
  if ($('#assetLinksOutput')) {
    $('#assetLinksOutput').value = generateAssetLinksJson({
      packageName: proj.packageName || 'com.example.app',
      sha256,
    });
  }
  if ($('#appAdsOutput')) {
    $('#appAdsOutput').value = generateAppAdsTxt({
      admobAppId: proj.admobAppId || '',
    });
  }
}

function renderSdkPlayground() {
  const mount = $('#sdkSnippetsMount');
  if (!mount) return;
  mount.replaceChildren();
  for (const sn of GHBRIDGE_SNIPPETS) {
    const card = document.createElement('div');
    card.className = 'sdk-card';

    const head = document.createElement('div');
    head.className = 'sdk-head';
    const title = document.createElement('strong');
    title.textContent = sn.title;
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-sm';
    copyBtn.textContent = t('ksCopy');
    copyBtn.addEventListener('click', async () => {
      if (await copyText(sn.code)) notify(t('ksCopied'));
    });
    head.append(title, copyBtn);

    const desc = document.createElement('p');
    desc.className = 'hint';
    desc.textContent = sn.desc;

    const pre = document.createElement('pre');
    pre.className = 'sdk-code';
    const code = document.createElement('code');
    code.textContent = sn.code;
    pre.appendChild(code);

    card.append(head, desc, pre);
    mount.appendChild(card);
  }
}

function renderAuditChecklist() {
  const list = $('#auditChecklist');
  const scoreEl = $('#auditScoreText');
  if (!list) return;
  const proj = snapshotFormAsDraft(app.activeProject);
  const sha256 = $('#devSha256Input')?.value?.trim() || (proj.packageName ? app.repoSha256Map.get(safePkgSlug(proj.packageName)) : '') || '';
  const zipFile = $('#archiveInput')?.files?.[0];
  const ksFile = $('#keystoreFile')?.files?.[0];
  const res = auditProjectReadiness(proj, {
    hasZipFile: Boolean(zipFile && zipFile.size > 0),
    hasLoadedIcon: Boolean(app.loadedIconImg || proj.iconDataUrl),
    hasCustomKeystore: Boolean(ksFile && ksFile.size > 0),
    hasSha256: Boolean(sha256),
  });
  if (scoreEl) {
    scoreEl.textContent = t('auditScoreLabel', { score: res.score, passed: res.passed, total: res.total });
  }
  list.replaceChildren();
  for (const item of res.checks) {
    const li = document.createElement('li');
    li.className = `audit-item is-${item.level}`;

    const dot = document.createElement('span');
    dot.className = 'audit-badge';
    dot.textContent = item.level === 'ok' ? 'OK' : item.level === 'warn' ? '!' : '×';

    const copy = document.createElement('div');
    copy.className = 'audit-copy';
    const st = document.createElement('strong');
    st.textContent = item.title;
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = item.detail;
    copy.append(st, p);

    li.append(dot, copy);
    list.appendChild(li);
  }
}

function refreshBadgeGenerator() {
  const input = $('#badgeRepoInput');
  const out = $('#badgeOutput');
  if (!input || !out) return;
  const proj = snapshotFormAsDraft(app.activeProject);
  if (!input.value.trim() && proj.repo) {
    input.value = proj.repo;
  }
  const repoVal = input.value.trim() || 'owner/repo';
  const panelUrl = typeof window !== 'undefined' ? window.location.href.split('?')[0] : undefined;
  const res = generateGhbuilderBadgeMarkdown({ repo: repoVal, panelUrl });
  out.value = res.markdown;
}

function openHtmlStudioModal() {
  const overlay = $('#htmlEditorOverlay');
  const inp = $('#htmlStudioInput');
  const frame = $('#htmlStudioFrame');
  if (!overlay || !inp || !frame) return;
  inp.value = $('#htmlInput')?.value || HTML_STARTER_TEMPLATES.bio;
  renderBlobIntoFrame(frame, 'studioBlobUrl', inp.value);
  overlay.hidden = false;
  setTimeout(() => inp.focus(), 60);
}

function closeHtmlStudioModal(applyChanges = false) {
  const overlay = $('#htmlEditorOverlay');
  if (applyChanges && $('#htmlStudioInput') && $('#htmlInput')) {
    $('#htmlInput').value = $('#htmlStudioInput').value;
    updatePhonePreview();
  }
  if (overlay) overlay.hidden = true;
  clearFrameBlob($('#htmlStudioFrame'), 'studioBlobUrl');
}

function renderWorkspaceBuilds() {
  const list = $('#wsBuildsList');
  if (!list || !app.activeProject) return;
  const targetPkg = app.activeProject.packageName;
  const targetId = app.activeProject.id;
  const meta = readMeta();
  const filtered = (app.runs || []).filter((item) => {
    const m = meta[item.id];
    if (m && (m.packageName === targetPkg || m.projectId === targetId)) return true;
    return (targetPkg && String(item.name || '').includes(targetPkg)) || item.name === app.activeProject.appName;
  });
  renderHistoryItems(filtered, list, $('#wsBuildsEmpty'));
}

/* ============ কী-স্টোর ও SHA-1/SHA-256 মডাল ============ */
function safePkgSlug(pkg) {
  return String(pkg || '').replace(/[^A-Za-z0-9._-]+/g, '_') || 'default_app';
}

function setSecretRow(elId, value) {
  const el = $(`#${elId}`);
  if (!el) return;
  el.dataset.value = value || '';
  el.dataset.shown = '0';
  el.textContent = value ? '••••••••' : '—';
  const btn = document.querySelector(`[data-ks-toggle="${elId}"]`);
  if (btn) btn.textContent = t('ksShow');
}

function closeKeystoreModal() {
  const overlay = $('#keystoreOverlay');
  if (overlay) overlay.hidden = true;
  app.activeKeystore = null;
}

async function readRepoBytes(path) {
  const file = await app.gh.getContent(app.repo, path);
  if (!file) return null;
  if (file.content) return base64ToBytes(file.content);
  if (file.sha) {
    const blob = await app.gh.getBlob(app.repo, file.sha);
    if (blob?.content) return base64ToBytes(blob.content);
  }
  return null;
}

async function openKeystoreModal(item) {
  if (app.demoMode) {
    notify(t('demoCloudNotice'));
    return;
  }
  const verified = await requireVerifiedEmail({ operation: 'access release signing keystores' });
  if (!verified) return;
  if (!app.gh || !app.repo || !canReadTargetRepo()) {
    notify('Authorize GitHub repository access in Settings to read saved release keystores.', true);
    showPanel('settings');
    return;
  }
  if (!item?.packageName) return;
  const overlay = $('#keystoreOverlay');
  const loading = $('#ksLoading');
  const empty = $('#ksEmptyMsg');
  const details = $('#ksDetails');
  const meta = $('#ksAppMeta');
  if (!overlay) return;

  const safePkg = safePkgSlug(item.packageName);
  app.activeKeystore = null;
  meta.textContent = [item.appName, item.packageName].filter(Boolean).join(' · ');
  loading.hidden = false;
  empty.hidden = true;
  details.hidden = true;
  overlay.hidden = false;

  try {
    const [jksBytes, credsBytes] = await Promise.all([
      readRepoBytes(`.ghbuilder/keys/${safePkg}.jks`),
      readRepoBytes(`.ghbuilder/keys/${safePkg}.json`),
    ]);

    if (!jksBytes || !credsBytes) {
      empty.textContent = t('ksNotFound');
      empty.hidden = false;
      return;
    }

    const creds = JSON.parse(DEC.decode(credsBytes));
    app.activeKeystore = {
      safePkg,
      bytes: jksBytes,
      storePassword: String(creds.storePassword || ''),
      keyAlias: String(creds.keyAlias || ''),
      keyPassword: String(creds.keyPassword || ''),
      sha1: String(creds.sha1 || ''),
      sha256: String(creds.sha256 || ''),
    };

    setSecretRow('ksStorePassVal', app.activeKeystore.storePassword);
    setSecretRow('ksKeyPassVal', app.activeKeystore.keyPassword);
    $('#ksKeyAliasVal').textContent = app.activeKeystore.keyAlias || '—';
    $('#ksSha1Val').textContent = app.activeKeystore.sha1 || '—';
    $('#ksSha256Val').textContent = app.activeKeystore.sha256 || '—';
    details.hidden = false;
  } catch (err) {
    empty.textContent = errorText(err);
    empty.hidden = false;
  } finally {
    loading.hidden = true;
  }
}

async function copyText(text) {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ============ বিল্ড ইতিহাস ও লাইভ ধাপ শতাংশ / ডায়াগনস্টিকস ============ */
async function refreshHistory() {
  if (app.demoMode) {
    renderHistoryItems(app.runs, $('#historyList'), $('#historyEmpty'));
    if (app.activeProject) renderWorkspaceBuilds();
    return;
  }
  if (!app.gh || !app.repo || !canReadTargetRepo()) {
    renderHistoryItems(app.runs || [], $('#historyList'), $('#historyEmpty'));
    if (app.activeProject) renderWorkspaceBuilds();
    return;
  }
  const sk = $('#historySkeleton');
  const showSk = $('#historyList').childElementCount === 0;
  if (showSk && sk) {
    sk.hidden = false;
    $('#historyEmpty').hidden = true;
  }
  try {
    const [runs, releases] = await Promise.all([app.gh.listRuns(app.repo), app.gh.listReleases(app.repo)]);
    app.releases = releases;
    const byTag = new Map();
    const byTitle = new Map();
    for (const rel of releases) {
      if (!String(rel.tag_name || '').startsWith('build-')) continue;
      const assets = rel.assets || [];
      const apk = assets.find((a) => a.name.endsWith('.apk') && (SAFE_LINK.test(a.browser_download_url) || SAFE_LINK.test(a.url)));
      const aab = assets.find((a) => a.name.endsWith('.aab') && (SAFE_LINK.test(a.browser_download_url) || SAFE_LINK.test(a.url)));
      if (apk || aab) {
        const blobs = parseReleaseBlobMap(rel.body);
        const hexShaRe = /^[0-9a-f]{40}$/i;
        const apkBlobUrl = hexShaRe.test(blobs.apk || '')
          ? `https://api.github.com/repos/${app.repo}/git/blobs/${blobs.apk}`
          : null;
        const aabBlobUrl = hexShaRe.test(blobs.aab || '')
          ? `https://api.github.com/repos/${app.repo}/git/blobs/${blobs.aab}`
          : null;
        const entry = {
          apk: apk && SAFE_LINK.test(apk.browser_download_url) ? apk.browser_download_url : null,
          apkApi: apk && SAFE_LINK.test(apk.url) ? apk.url : null,
          apkBlob: apkBlobUrl,
          apkName: apk?.name || 'app-release.apk',
          aab: aab && SAFE_LINK.test(aab.browser_download_url) ? aab.browser_download_url : null,
          aabApi: aab && SAFE_LINK.test(aab.url) ? aab.url : null,
          aabBlob: aabBlobUrl,
          aabName: aab?.name || 'app-release.aab',
        };
        byTag.set(rel.tag_name.slice(6), entry);
        if (rel.name) byTitle.set(rel.name, entry);
      }
    }
    const meta = readMeta();
    const seenTags = new Set();
    const items = runs
      .filter((r) => {
        const title = String(r.display_title || '');
        return /^build-[0-9a-f-]{36}$/.test(title) || /-v\d+-[0-9a-f]{6}$/i.test(title);
      })
      .map((r) => {
        const title = String(r.display_title || '');
        let matchedId = null;
        let matchedMeta = null;
        if (title.startsWith('build-')) {
          matchedId = title.slice(6);
          matchedMeta = meta[matchedId] ?? null;
        } else {
          const suffix = title.slice(-6).toLowerCase();
          for (const [mid, minfo] of Object.entries(meta)) {
            if (minfo.runLabel === title || mid.replace(/-/g, '').startsWith(suffix)) {
              matchedId = mid;
              matchedMeta = minfo;
              break;
            }
          }
        }
        if (matchedId) seenTags.add(matchedId);
        seenTags.add(title);
        const dlEntry = (matchedId ? byTag.get(matchedId) : null) ?? byTitle.get(title) ?? null;
        if (matchedId && matchedMeta?.pendingCount && r.status === 'completed' && r.conclusion === 'success') {
          recordSuccessfulBuildOnce(matchedId, {
            name: matchedMeta?.appName || title,
            source: matchedMeta?.sourceType || 'website',
            runId: r.id,
            logUrl: SAFE_LINK.test(r.html_url) ? r.html_url : null,
            downloadApk: dlEntry?.apk || null,
            downloadAab: dlEntry?.aab || null,
          });
        }
        return {
          id: matchedId || title,
          runId: r.id,
          name: matchedMeta?.appName ?? (title.startsWith('build-') ? null : title),
          source: matchedMeta?.sourceType ?? '',
          createdAt: r.created_at,
          status: r.status,
          conclusion: r.conclusion,
          failedStep: null,
          failedAnnotation: null,
          failedHint: null,
          progressPct: null,
          currentStep: null,
          logUrl: SAFE_LINK.test(r.html_url) ? r.html_url : null,
          downloadApk: dlEntry?.apk ?? null,
          downloadApkApi: dlEntry?.apkApi ?? null,
          downloadApkBlob: dlEntry?.apkBlob ?? null,
          downloadApkName: dlEntry?.apkName ?? 'app-release.apk',
          downloadAab: dlEntry?.aab ?? null,
          downloadAabApi: dlEntry?.aabApi ?? null,
          downloadAabBlob: dlEntry?.aabBlob ?? null,
          downloadAabName: dlEntry?.aabName ?? 'app-release.aab',
        };
      });

    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [id, info] of Object.entries(meta)) {
      if (seenTags.has(id) || (info.runLabel && seenTags.has(info.runLabel))) continue;
      const ts = info?.createdAt ? Date.parse(info.createdAt) : 0;
      if (ts >= cutoff) {
        items.unshift({
          id,
          runId: null,
          name: info.appName ?? info.runLabel ?? null,
          source: info.sourceType ?? '',
          createdAt: info.createdAt,
          status: 'queued_local',
          conclusion: null,
          failedStep: null,
          failedAnnotation: null,
          failedHint: null,
          progressPct: 8,
          currentStep: null,
          logUrl: `https://github.com/${app.repo}/actions`,
          downloadApk: null,
          downloadAab: null,
        });
      }
    }

    const activeRuns = items.filter((it) => it.runId && it.status !== 'completed').slice(0, 3);
    const recentFailed = items.filter((it) => it.runId && it.status === 'completed' && it.conclusion !== 'success').slice(0, 3);
    const canFetchArtifacts = hasGhCap('accessPrivateArtifacts') || (!app.repoIsPrivate && hasGhCap('accessPublicArtifacts'));
    const artifactTargets = canFetchArtifacts
      ? items.filter((it) => it.runId && it.status === 'completed').slice(0, 5)
      : [];
    await Promise.all([
      ...activeRuns.map(async (it) => {
        try {
          const jobs = await app.gh.listRunJobs(app.repo, it.runId);
          for (const job of jobs) {
            const steps = job.steps || [];
            if (steps.length > 0) {
              const doneCount = steps.filter((s) => s.status === 'completed').length;
              it.progressPct = Math.max(10, Math.min(96, Math.round((doneCount / steps.length) * 100)));
              const activeStep = steps.find((s) => s.status === 'in_progress') || steps.find((s) => s.status !== 'completed');
              if (activeStep?.name) it.currentStep = activeStep.name;
              break;
            }
          }
        } catch { /* ignore */ }
      }),
      ...recentFailed.map(async (it) => {
        try {
          const jobs = await app.gh.listRunJobs(app.repo, it.runId);
          for (const job of jobs) {
            const bad = (job.steps || []).find((s) => s.conclusion === 'failure');
            if (bad?.name) {
              it.failedStep = bad.name;
            }
            if (job.conclusion === 'failure' && job.id) {
              const anns = await app.gh.getJobAnnotations(app.repo, job.id).catch(() => []);
              const errAnn = (anns || []).find((a) => a.annotation_level === 'failure' || a.message) || null;
              if (errAnn?.message) {
                it.failedAnnotation = String(errAnn.message).slice(0, 220);
              }
              it.failedHint = translateBuildAnnotation(it.failedAnnotation || '', it.failedStep || '');
              break;
            }
          }
        } catch { /* ignore */ }
      }),
      ...artifactTargets.map(async (it) => {
        try {
          const arts = await app.gh.listRunArtifacts(app.repo, it.runId);
          it.artifacts = (arts || [])
            .filter((a) => a && !a.expired && a.archive_download_url && SAFE_LINK.test(a.archive_download_url))
            .map((a) => ({
              id: a.id,
              name: String(a.name || 'build-artifact'),
              archive_download_url: a.archive_download_url,
            }));
        } catch { /* ignore */ }
      }),
    ]);

    app.runs = items;
    renderHistoryItems(items, $('#historyList'), $('#historyEmpty'));
    if (app.activeProject) renderWorkspaceBuilds();
  } finally {
    if (sk) sk.hidden = true;
  }
}

function statusOf(item) {
  if (item.status === 'queued_local') return [t('statusQueued'), 'warn is-live'];
  if (item.status !== 'completed') return [t('statusRunning'), 'warn is-live'];
  if (item.conclusion === 'success') return [t('statusDone'), 'ok'];
  return [t('statusFailed'), 'bad'];
}

function renderHistoryItems(items, list, emptyEl) {
  list.replaceChildren();
  if (emptyEl) emptyEl.hidden = items.length > 0;
  const locale = getLang() === 'bn' ? 'bn-BD' : 'en-US';

  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'build-item';

    const top = document.createElement('div');
    top.className = 'build-top';
    const name = document.createElement('div');
    name.className = 'build-name';
    name.textContent = item.name ?? t('unknownApp');
    const [label, tone] = statusOf(item);
    const statusEl = document.createElement('span');
    statusEl.className = `status-tag ${tone}`;
    if (tone.includes('is-live')) {
      const dot = document.createElement('span');
      dot.className = 'status-dot';
      dot.setAttribute('aria-hidden', 'true');
      statusEl.appendChild(dot);
    }
    const statusLabel = document.createElement('span');
    statusLabel.textContent = item.progressPct && item.status !== 'completed' ? `${label} · ${item.progressPct}%` : label;
    statusEl.appendChild(statusLabel);
    top.append(name, statusEl);

    const meta = document.createElement('div');
    meta.className = 'build-meta tabular-num';
    const when = item.createdAt ? new Date(item.createdAt).toLocaleString(locale) : '';
    const src = SOURCE_KEYS[item.source] ? t(SOURCE_KEYS[item.source]) : '';
    meta.textContent = [src, when].filter(Boolean).join(' · ');

    li.append(top, meta);

    if (item.status === 'queued_local' || item.status !== 'completed') {
      const liveBar = document.createElement('div');
      liveBar.className = 'live-bar';
      liveBar.setAttribute('aria-hidden', 'true');
      const liveFill = document.createElement('span');
      if (Number.isFinite(item.progressPct) && item.progressPct > 0) {
        liveFill.className = 'live-bar-fill is-determinate';
        liveFill.style.width = `${item.progressPct}%`;
      } else {
        liveFill.className = 'live-bar-fill';
      }
      liveBar.appendChild(liveFill);
      const eta = document.createElement('p');
      eta.className = 'hint';
      eta.textContent = item.currentStep ? `${item.currentStep}…` : t('runningEtaHint');
      li.append(liveBar, eta);
    }

    if (item.failedStep) {
      const errP = document.createElement('p');
      errP.className = 'build-err';
      errP.textContent = t('failedAtStep', { step: item.failedStep });
      li.appendChild(errP);
    }
    if (item.failedAnnotation) {
      const annP = document.createElement('p');
      annP.className = 'hint';
      annP.textContent = item.failedAnnotation;
      li.appendChild(annP);
    }
    if (item.failedHint) {
      const fixP = document.createElement('p');
      fixP.className = 'build-fix-hint';
      fixP.textContent = item.failedHint;
      li.appendChild(fixP);
    }

    const actions = document.createElement('div');
    actions.className = 'build-actions';
    const hasApk = Boolean(item.downloadApk || item.downloadApkApi || item.downloadApkBlob);
    const hasAab = Boolean(item.downloadAab || item.downloadAabApi || item.downloadAabBlob);

    const makeAssetDownloadControl = (label, className, apiUrl, blobUrl, fallbackHref, filename) => {
      if ((apiUrl || blobUrl) && app.gh?.downloadReleaseAsset && !app.demoMode) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        btn.textContent = label;
        btn.addEventListener('click', () => {
          openDownloadModal({
            apiUrl,
            blobUrl,
            directHref: fallbackHref,
            filename,
          });
        });
        return btn;
      }
      const a = document.createElement('a');
      a.className = className;
      a.href = fallbackHref;
      a.textContent = label;
      a.addEventListener('click', (e) => {
        if (!app.demoMode && app.firebaseUser && app.firebaseUser.emailVerified !== true) {
          e.preventDefault();
          requireVerifiedEmail({ operation: `download ${filename || 'release file'}` });
        }
      });
      return a;
    };

    if (hasApk) {
      actions.appendChild(
        makeAssetDownloadControl(
          t('downloadApk'),
          'btn btn-primary',
          item.downloadApkApi,
          item.downloadApkBlob,
          item.downloadApk,
          item.downloadApkName || 'app-release.apk',
        ),
      );

      if (item.downloadApk) {
        const qrBtn = document.createElement('button');
        qrBtn.type = 'button';
        qrBtn.className = 'btn';
        qrBtn.textContent = t('qrInstallBtn');
        qrBtn.addEventListener('click', () => openQrModal(item.downloadApk));
        actions.appendChild(qrBtn);
      }
    }
    if (hasAab) {
      actions.appendChild(
        makeAssetDownloadControl(
          t('downloadAab'),
          hasApk ? 'btn' : 'btn btn-primary',
          item.downloadAabApi,
          item.downloadAabBlob,
          item.downloadAab,
          item.downloadAabName || 'app-release.aab',
        ),
      );
    }
    if (Array.isArray(item.artifacts) && item.artifacts.length > 0 && app.gh?.downloadRunArtifact && !app.demoMode) {
      for (const art of item.artifacts.slice(0, 3)) {
        const artBtn = document.createElement('button');
        artBtn.type = 'button';
        artBtn.className = 'btn';
        artBtn.textContent = `Artifact: ${art.name}.zip`;
        artBtn.addEventListener('click', async () => {
          setBusy(artBtn, true, t('downloadingFile'));
          try {
            const blob = await app.gh.downloadRunArtifact(art.archive_download_url);
            downloadBlob(blob, `${safePkgSlug(art.name)}.zip`);
          } catch (err) {
            notify(errorText(err), true);
          } finally {
            setBusy(artBtn, false);
          }
        });
        actions.appendChild(artBtn);
      }
    }
    if (item.logUrl) {
      const a = document.createElement('a');
      a.className = 'btn';
      a.href = item.logUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = t('buildLog');
      actions.appendChild(a);
    }
    if (actions.childElementCount > 0) li.appendChild(actions);

    if (hasApk || hasAab) {
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = t('downloadHint');
      li.appendChild(hint);
    }
    list.appendChild(li);
  }
}

/* ============ সেটিংস ও মাল্টি-অ্যাকাউন্ট ============ */
function renderAccountsList() {
  const list = $('#accountsList');
  const empty = $('#accountsEmpty');
  if (!list) return;
  const accounts = readSavedAccounts();
  list.replaceChildren();
  if (empty) empty.hidden = accounts.length > 0;

  const activeLogin = !app.demoMode && app.user?.login ? app.user.login.toLowerCase() : '';
  for (const acc of accounts) {
    const isActive = activeLogin && acc.login.toLowerCase() === activeLogin;
    const li = document.createElement('li');
    li.className = isActive ? 'account-row is-active' : 'account-row';

    const main = document.createElement('div');
    main.className = 'account-main';

    const avatar = document.createElement('div');
    avatar.className = 'account-avatar';
    if (/^https:\/\//i.test(acc.avatarUrl)) {
      const img = document.createElement('img');
      img.src = acc.avatarUrl;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      avatar.appendChild(img);
    } else {
      avatar.textContent = (acc.name || acc.login || 'GH').slice(0, 2).toUpperCase();
    }

    const copy = document.createElement('div');
    copy.className = 'account-copy';
    const title = document.createElement('strong');
    title.className = 'account-name';
    title.textContent = acc.name || acc.login;
    const meta = document.createElement('span');
    meta.className = 'account-meta mono-text';
    meta.textContent = `@${acc.login} · ${acc.repo}`;
    copy.append(title, meta);
    main.append(avatar, copy);

    const actions = document.createElement('div');
    actions.className = 'account-actions';

    if (isActive) {
      const status = document.createElement('span');
      status.className = 'account-active-status';
      status.textContent = t('activeAccountLabel');
      actions.appendChild(status);
    } else {
      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = 'btn btn-primary btn-sm';
      switchBtn.textContent = t('switchAccountBtn');
      switchBtn.addEventListener('click', () => switchAccount(acc.login, switchBtn));
      actions.appendChild(switchBtn);
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost btn-sm btn-danger-ghost';
    removeBtn.textContent = t('removeAccountBtn');
    removeBtn.addEventListener('click', () => deleteSavedAccountFlow(acc.login, removeBtn));
    actions.appendChild(removeBtn);

    li.append(main, actions);
    list.appendChild(li);
  }
}

function hasGhCap(cap) {
  return Boolean(!app.demoMode && app.gh && app.token && app.tokenPermissions?.hasToken && app.tokenPermissions?.capabilities?.[cap]);
}

function canWriteTargetRepo(isPrivate = app.repoIsPrivate) {
  if (app.demoMode || !app.gh || !app.token || !app.tokenPermissions?.hasToken) return false;
  return isPrivate ? hasGhCap('uploadSourcePrivate') : hasGhCap('uploadSourcePublic');
}

function canReadTargetRepo(isPrivate = app.repoIsPrivate) {
  if (app.demoMode || !app.gh || !app.token || !app.tokenPermissions?.hasToken) return false;
  return isPrivate ? hasGhCap('listPrivateRepos') : hasGhCap('listPublicRepos');
}

function renderGitHubPermissionsUI() {
  const perms = app.tokenPermissions || emptyGitHubTokenPermissions('UNINITIALIZED');
  const canBuildTarget = canWriteTargetRepo(app.repoIsPrivate) && hasGhCap('dispatchWorkflow');
  const isOAuthOrGoogle = app.authMethod === 'github_oauth' || app.authMethod === 'google';

  const oauthBanner = $('#oauthRepoBanner');
  if (oauthBanner) {
    oauthBanner.hidden = Boolean(app.demoMode || !isOAuthOrGoogle || canBuildTarget);
    const bannerText = $('#oauthRepoBannerText');
    if (bannerText) {
      if (app.authMethod === 'google' && !app.token) {
        bannerText.textContent = 'Signed in via Google. Authorize GitHub OAuth (Public + Actions or Private + Actions) or add a Classic Token to run builds.';
      } else if (!app.token) {
        bannerText.textContent = 'GitHub OAuth session restored across reload — OAuth tokens stay memory-only (never stored in RTDB or localStorage). Re-authorize in 1 click or add a Classic Token to build.';
      } else if (app.repoIsPrivate && hasGhCap('uploadSourcePublic') && hasGhCap('dispatchWorkflow') && !hasGhCap('uploadSourcePrivate')) {
        bannerText.textContent = `Workspace ${app.repo || 'BDTOOL'} is Private, so public_repo cannot push to it. Authorize Private + Actions (repo, workflow) or switch workspace visibility.`;
      } else {
        bannerText.textContent = t('oauthRepoBannerText');
      }
    }
    const pubBtn = $('#oauthBannerReauthPublicBtn');
    const fullBtn = $('#oauthBannerReauthFullBtn');
    const oauthEnabled = Boolean(app.systemSettings.githubOAuthEnabled);
    if (pubBtn) pubBtn.hidden = !oauthEnabled;
    if (fullBtn) fullBtn.hidden = !oauthEnabled;
  }

  const card = $('#githubPermissionsCard');
  if (!card) return;
  const badge = $('#permHeaderBadge');
  const summary = $('#permSummaryText');
  const scopesRow = $('#permScopesRow');
  const opsList = $('#permOpsList');
  const reauthPub = $('#reauthPublicBtn');
  const reauthFull = $('#reauthFullBtn');

  if (reauthPub) reauthPub.hidden = Boolean(app.demoMode || !app.systemSettings.githubOAuthEnabled);
  if (reauthFull) reauthFull.hidden = Boolean(app.demoMode || !app.systemSettings.githubOAuthEnabled);

  if (app.demoMode) {
    if (badge) {
      badge.textContent = 'Demo Mode';
      badge.className = 'status-tag warn';
    }
    if (summary) summary.textContent = 'Demo Workspace runs offline previews only. Connect GitHub OAuth or a Classic Token for live GitHub API access.';
  } else if (!perms.hasToken) {
    if (badge) {
      badge.textContent = 'Identity Only (No Token)';
      badge.className = 'status-tag warn';
    }
    if (summary) {
      summary.textContent = app.authMethod === 'github_oauth'
        ? 'No active GitHub OAuth access token in tab memory (cleared on reload for security). Re-authorize GitHub OAuth below or use a Classic Token.'
        : 'No active GitHub token in tab memory. Authorize GitHub OAuth below or add a Classic Token.';
    }
  } else if (canBuildTarget) {
    if (badge) {
      badge.textContent = hasGhCap('uploadSourcePrivate') ? 'Full Private + Actions' : 'Public + Actions';
      badge.className = 'status-tag ok';
    }
    if (summary) {
      summary.textContent = `Verified directly against api.github.com (${app.authMethod === 'github_oauth' ? 'GitHub OAuth' : 'Classic PAT'}). Workspace ${app.repo || 'BDTOOL'} is authorized for builds.`;
    }
  } else {
    if (badge) {
      badge.textContent = 'Read-Only / Partial';
      badge.className = 'status-tag warn';
    }
    if (summary) {
      summary.textContent = perms.scopesHeaderPresent
        ? 'GitHub token verified with limited scopes. Authorize Public + Actions (public_repo, workflow) or Full Private + Actions (repo, workflow) to build.'
        : 'GitHub did not expose x-oauth-scopes header; write operations stay locked until verified scopes are granted.';
    }
  }

  if (scopesRow) {
    scopesRow.replaceChildren();
    if (perms.hasToken && perms.scopes.length > 0) {
      for (const sc of perms.scopes) {
        const chip = document.createElement('span');
        chip.className = 'scope-chip is-granted';
        chip.textContent = sc;
        scopesRow.appendChild(chip);
      }
    } else {
      const chip = document.createElement('span');
      chip.className = 'scope-chip';
      chip.textContent = perms.hasToken ? 'No verified x-oauth-scopes' : 'No active memory token';
      scopesRow.appendChild(chip);
    }
  }

  if (opsList) {
    opsList.replaceChildren();
    const ops = [
      {
        label: 'GitHub Identity & Profile',
        ok: hasGhCap('identity'),
        detail: hasGhCap('identity') ? 'Authorized' : 'Unavailable',
      },
      {
        label: 'List Repositories',
        ok: hasGhCap('listPublicRepos'),
        detail: hasGhCap('listPrivateRepos')
          ? 'Authorized (Public + Private)'
          : hasGhCap('listPublicRepos')
            ? 'Authorized (Public Only)'
            : 'Unavailable',
      },
      {
        label: 'Create Workspace / App Repo',
        ok: hasGhCap('createPrivateRepo') || hasGhCap('createPublicRepo'),
        detail: hasGhCap('createPrivateRepo')
          ? 'Authorized (Public + Private)'
          : hasGhCap('createPublicRepo')
            ? 'Authorized (Public Only)'
            : 'Unavailable (needs public_repo or repo)',
      },
      {
        label: `Upload Source & Drafts (${app.repoIsPrivate ? 'Private' : 'Public'} BDTOOL)`,
        ok: canWriteTargetRepo(),
        detail: canWriteTargetRepo()
          ? 'Authorized'
          : `Unavailable (needs ${app.repoIsPrivate ? 'repo' : 'public_repo'})`,
      },
      {
        label: 'Dispatch GitHub Actions Builds (workflow)',
        ok: hasGhCap('dispatchWorkflow'),
        detail: hasGhCap('dispatchWorkflow') ? 'Authorized' : 'Unavailable (needs workflow + repo)',
      },
      {
        label: 'Access Actions Build Artifacts',
        ok: hasGhCap('accessPrivateArtifacts') || (!app.repoIsPrivate && hasGhCap('accessPublicArtifacts')),
        detail: hasGhCap('accessPrivateArtifacts')
          ? 'Authorized (Public + Private)'
          : hasGhCap('accessPublicArtifacts')
            ? 'Authorized (Public Only)'
            : 'Unavailable',
      },
      {
        label: 'Access GitHub Releases (APK / AAB)',
        ok: hasGhCap('accessPrivateReleases') || (!app.repoIsPrivate && hasGhCap('accessPublicReleases')),
        detail: hasGhCap('accessPrivateReleases')
          ? 'Authorized (Public + Private)'
          : hasGhCap('accessPublicReleases')
            ? 'Authorized (Public Only)'
            : 'Unavailable',
      },
    ];
    for (const op of ops) {
      const li = document.createElement('li');
      li.className = 'perm-op-item';
      const lbl = document.createElement('span');
      lbl.className = 'perm-op-label';
      lbl.textContent = op.label;
      const st = document.createElement('span');
      st.className = `status-tag ${op.ok ? 'ok' : 'bad'}`;
      st.textContent = op.detail;
      li.append(lbl, st);
      opsList.appendChild(li);
    }
  }
}

async function handleGitHubReauthorize(scopeTier, btn = null) {
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  if (!app.systemSettings.githubOAuthEnabled) {
    notify('GitHub OAuth is currently disabled by the administrator.', true);
    return;
  }
  setBusy(btn, true);
  try {
    const res = await reauthorizeGitHubOAuthFirebase(scopeTier);
    if (res?.redirected) return;
    if (!applyOAuthSyncSession(res)) return;

    if (app.gh && app.user?.login && (hasGhCap('createPublicRepo') || hasGhCap('createPrivateRepo'))) {
      const preferPrivate = scopeTier === 'full_workspace' && hasGhCap('createPrivateRepo');
      let targetIsPrivate = preferPrivate;
      const existing = await app.gh.getRepo(`${app.user.login}/${DEFAULT_BUILD_REPO}`).catch(() => null);
      if (existing) {
        app.repo = existing.full_name;
        app.repoIsPrivate = existing.private !== false;
        app.branch = existing.default_branch || 'main';
        app.repoVerified = true;
        targetIsPrivate = app.repoIsPrivate;
      } else {
        let info;
        try {
          info = await resolveOrCreateWorkspaceRepo(app.gh, app.user, preferPrivate, true);
        } catch (repoErr) {
          if (!preferPrivate && repoErr instanceof GitHubError && repoErr.status === 422) {
            throw new Error(`Repository ${app.user.login}/${DEFAULT_BUILD_REPO} already exists as Private. Authorize Private + Actions (repo, workflow) to access it.`);
          }
          throw repoErr;
        }
        app.repo = info.full_name;
        app.repoIsPrivate = info.private !== false;
        app.branch = info.default_branch || 'main';
        app.repoVerified = true;
        targetIsPrivate = app.repoIsPrivate;
      }

      if (canWriteTargetRepo(targetIsPrivate) && hasGhCap('dispatchWorkflow')) {
        await ensureWorkflowInstalled();
      }
      app.repoList = null;
      await applySwitchedWorkspace();
      notify(`GitHub scopes verified: ${(app.tokenPermissions?.scopes || []).join(', ') || 'identity only'}`);
    } else {
      notify('GitHub returned an identity-only token without repository permissions. Try Classic Token or accept repo/workflow scopes on GitHub.', true);
    }
  } catch (err) {
    if (err?.code !== 'OAUTH_CANCELLED') {
      notify(errorText(err), true);
    }
  } finally {
    setBusy(btn, false);
  }
}

async function applySwitchedWorkspace() {
  const banner = $('#demoBanner');
  if (banner) banner.hidden = true;
  $('#whoami').textContent = `@${app.user.login}`;
  $('#repoName').textContent = app.repo;
  renderSettings();
  await Promise.all([
    loadRepoList().catch(() => undefined),
    refreshApps().catch(() => undefined),
    canReadTargetRepo() ? refreshHistory().catch(() => undefined) : Promise.resolve(),
  ]);
}

async function switchAccount(login, btn = null) {
  const entry = readSavedAccounts().find((a) => a.login.toLowerCase() === String(login || '').toLowerCase());
  if (!entry) return;
  const key = entry.login.toLowerCase();
  const memToken = app.memoryTokens.get(key);
  if (!memToken) {
    notify(t('enterToken'), true);
    showScreen('login');
    setTimeout(() => $('#tokenInput')?.focus(), 80);
    return;
  }
  setBusy(btn, true);
  try {
    const gh = createGitHub(memToken);
    const perms = app.memoryPermissions.get(key) || await inspectGitHubTokenPermissions(memToken).catch(() => emptyGitHubTokenPermissions('UNVERIFIED'));
    const user = await gh.getUser();
    const info = await resolveOrCreateWorkspaceRepo(gh, user, entry.repoIsPrivate !== false, false);

    resetAccountWorkspaceState();
    app.demoMode = false;
    app.authMethod = normalizeAuthMethod(entry.authMethod);
    app.token = memToken;
    app.tokenPermissions = perms;
    app.memoryPermissions.set(String(user.login).toLowerCase(), perms);
    app.gh = gh;
    app.user = user;
    app.repo = info.full_name;
    app.repoIsPrivate = info.private !== false;
    app.repoVerified = true;
    app.branch = info.default_branch || 'main';
    ensureAccountMigration();
    saveSession({ login: user.login, repo: info.full_name, authMethod: app.authMethod, repoIsPrivate: app.repoIsPrivate }, Boolean(entry.remember));
    upsertSavedAccount({
      ...entry,
      login: user.login,
      name: user.name || entry.name || '',
      avatarUrl: user.avatar_url || entry.avatarUrl || '',
      token: memToken,
      tokenPermissions: perms,
      authMethod: app.authMethod,
      repo: info.full_name,
      branch: app.branch,
      repoIsPrivate: app.repoIsPrivate,
    });
    if (canWriteTargetRepo() && hasGhCap('dispatchWorkflow')) {
      await ensureWorkflowInstalled();
    }
    await applySwitchedWorkspace();
    notify(t('accountSwitchedNotice', { login: user.login }));
  } catch (err) {
    if (err instanceof GitHubError && err.status === 401) {
      app.memoryTokens.delete(key);
      app.memoryPermissions.delete(key);
    }
    notify(errorText(err), true);
  } finally {
    setBusy(btn, false);
  }
}

async function deleteSavedAccountFlow(login, btn = null) {
  const isRemovingActive = !app.demoMode && app.user?.login && app.user.login.toLowerCase() === String(login || '').toLowerCase();
  const remaining = removeSavedAccount(login);
  if (!isRemovingActive) {
    renderSettings();
    notify(t('accountRemovedNotice', { login }));
    return;
  }
  const nextWithMem = remaining.find((a) => app.memoryTokens.has(a.login.toLowerCase()));
  if (nextWithMem) {
    await switchAccount(nextWithMem.login, btn);
    notify(t('accountRemovedNotice', { login }));
  } else {
    await logout();
    notify(t('accountRemovedNotice', { login }));
  }
}

function renderAccountSecurityCard() {
  const card = $('#accountSecurityCard');
  if (!card) return;
  const fbUser = app.firebaseUser;
  const profile = app.userProfileMeta || {};
  const isDemo = Boolean(app.demoMode);
  const displayName = isDemo
    ? 'Demo Studio User'
    : (fbUser?.displayName || profile.displayName || app.user?.name || app.user?.login || 'BD Tool User');
  const email = isDemo
    ? 'demo@bdtoolbox.local'
    : (fbUser?.email || profile.email || (app.user?.login ? `@${app.user.login}` : '—'));

  const avatarEl = $('#profileAvatarCircle');
  if (avatarEl) {
    avatarEl.replaceChildren();
    const photoUrl = fbUser?.photoURL || profile.avatarUrl || app.user?.avatar_url || '';
    if (photoUrl && /^https:\/\//i.test(photoUrl)) {
      const img = document.createElement('img');
      img.src = photoUrl;
      img.alt = displayName;
      avatarEl.appendChild(img);
    } else {
      const initials = String(displayName || 'BD')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'BD';
      avatarEl.textContent = initials;
    }
  }

  if ($('#profileDisplayName')) $('#profileDisplayName').textContent = displayName;
  if ($('#profileEmailVal')) $('#profileEmailVal').textContent = email;

  const editNameBtn = $('#editProfileNameBtn');
  if (editNameBtn) editNameBtn.hidden = isDemo || !fbUser;

  const verifyBadge = $('#profileVerifyBadge');
  const emailStatusEl = $('#profileEmailStatusText');
  const verifyBtn = $('#profileVerifyEmailBtn');
  const refreshBtn = $('#profileRefreshVerifyBtn');
  const isVerified = isDemo ? false : Boolean(fbUser?.emailVerified);
  const isClassicOnly = !isDemo && !fbUser && app.authMethod === 'classic_token';

  if (verifyBadge) {
    if (isDemo) {
      verifyBadge.textContent = 'DEMO MODE';
      verifyBadge.className = 'status-tag warn';
    } else if (isClassicOnly) {
      verifyBadge.textContent = 'CLASSIC PAT';
      verifyBadge.className = 'status-tag ok';
    } else if (isVerified) {
      verifyBadge.textContent = 'EMAIL VERIFIED';
      verifyBadge.className = 'status-tag ok';
    } else {
      verifyBadge.textContent = 'EMAIL NOT VERIFIED';
      verifyBadge.className = 'status-tag bad';
    }
  }
  if (emailStatusEl) {
    emailStatusEl.textContent = isDemo
      ? 'Demo Workspace (Unauthenticated)'
      : isClassicOnly
        ? 'Standalone Classic Token Session'
        : isVerified
          ? 'Verified via Firebase Auth'
          : 'Not Verified — Action Required';
  }
  if (verifyBtn) verifyBtn.hidden = isDemo || isClassicOnly || isVerified || !fbUser;
  if (refreshBtn) refreshBtn.hidden = isDemo || isClassicOnly || !fbUser;

  if ($('#profileAccountStatusVal')) {
    const st = isDemo ? 'demo' : (app.accountStatus || 'active');
    $('#profileAccountStatusVal').textContent = st.charAt(0).toUpperCase() + st.slice(1);
  }
  if ($('#profileProviderVal')) {
    $('#profileProviderVal').textContent = isDemo
      ? 'Demo Preview'
      : app.authMethod === 'password'
        ? 'Email & Password'
        : app.authMethod === 'github_oauth'
          ? 'GitHub OAuth'
          : app.authMethod === 'google'
            ? 'Google Sign-In'
            : 'GitHub Classic Token';
  }
  if ($('#profileCreatedAtVal')) {
    const createdRaw = profile.createdAt || fbUser?.metadata?.creationTime || '';
    if (createdRaw) {
      const dt = new Date(createdRaw);
      $('#profileCreatedAtVal').textContent = Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString();
    } else {
      $('#profileCreatedAtVal').textContent = '—';
    }
  }

  const hasPasswordProvider = Boolean(
    !isDemo && fbUser && (fbUser.providerData?.some((p) => p.providerId === 'password') || app.authMethod === 'password'),
  );
  const pwForm = $('#changePasswordForm');
  const oauthNote = $('#profileOAuthPasswordNote');
  if (pwForm) pwForm.hidden = !hasPasswordProvider;
  if (oauthNote) oauthNote.hidden = hasPasswordProvider;
  updateVerifyTopBanner();
}

function renderSettings() {
  renderAccountSecurityCard();
  const display = app.user
    ? (app.user.name ? `${app.user.name} (@${app.user.login})` : `@${app.user.login}`)
    : '';
  $('#settingsUser').textContent = display;
  const authMethodEl = $('#settingsAuthMethod');
  if (authMethodEl) {
    authMethodEl.textContent = app.demoMode
      ? 'Demo Workspace'
      : app.authMethod === 'github_oauth'
        ? (app.token ? 'GitHub OAuth (Memory Token)' : 'GitHub OAuth (Firebase Session)')
        : app.authMethod === 'google'
          ? 'Google Login (Firebase)'
          : app.authMethod === 'password'
            ? 'Email & Password (Firebase)'
            : 'GitHub Classic Token (Memory)';
  }
  $('#settingsRepo').textContent = app.repo ?? '';
  const visEl = $('#settingsRepoVis');
  if (visEl) {
    visEl.textContent = app.demoMode ? 'Demo' : (app.repoIsPrivate ? t('visPrivate') : t('visPublic'));
  }
  const toggleBtn = $('#toggleRepoVisBtn');
  if (toggleBtn) {
    toggleBtn.hidden = Boolean(app.demoMode || !hasGhCap('uploadSourcePrivate'));
    const key = app.repoIsPrivate ? 'switchToPublicBtn' : 'switchToPrivateBtn';
    toggleBtn.dataset.i18n = key;
    toggleBtn.textContent = t(key);
  }
  renderGitHubPermissionsUI();
  renderAccountsList();
  updateBuildCounterUI(app.totalBuilds);
  updatePwaInstallUI();
}

function clearAuthCooldownTimers() {
  if (app.verifyCooldownTimer) {
    clearInterval(app.verifyCooldownTimer);
    app.verifyCooldownTimer = null;
  }
  if (app.resetCooldownTimer) {
    clearInterval(app.resetCooldownTimer);
    app.resetCooldownTimer = null;
  }
  if (app.verifyRedirectTimer) {
    clearInterval(app.verifyRedirectTimer);
    app.verifyRedirectTimer = null;
  }
}

async function logout() {
  clearSession();
  clearAuthCooldownTimers();
  app.memoryTokens.clear();
  app.memoryPermissions.clear();
  resetAccountWorkspaceState();
  if ($('#demoBanner')) $('#demoBanner').hidden = true;
  if ($('#oauthRepoBanner')) $('#oauthRepoBanner').hidden = true;
  if ($('#emailVerifyTopBanner')) $('#emailVerifyTopBanner').hidden = true;
  if ($('#verifyRequiredOverlay')) $('#verifyRequiredOverlay').hidden = true;
  Object.assign(app, {
    token: null,
    gh: null,
    tokenPermissions: emptyGitHubTokenPermissions('SIGNED_OUT'),
    authMethod: null,
    firebaseUser: null,
    userProfileMeta: null,
    pendingVerifyEmail: '',
    pendingResetEmail: '',
    accountStatus: 'active',
    repo: null,
    repoIsPrivate: true,
    repoVerified: false,
    user: null,
    demoMode: false,
  });
  await signOutFirebaseUser().catch(() => {});
  for (const id of [
    '#tokenInput', '#emailLoginPassword', '#drawerLoginPassword', '#regPassword', '#regConfirmPassword',
    '#changeEmailPassword', '#secCurrentPassword', '#secNewPassword',
  ]) {
    const el = $(id);
    if (el) el.value = '';
  }
  for (const id of [
    '#loginError', '#oauthError', '#googleError', '#emailLoginError', '#drawerLoginError',
    '#registerError', '#forgotError', '#changeEmailError', '#secPasswordMsg',
  ]) {
    const el = $(id);
    if (el) el.textContent = '';
  }
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
  } else {
    showScreen('website');
  }
}

/* ============ ল্যান্ডিং পেজ ডুয়াল-মোড অ্যানিমেটেড শোকেস ============ */
const PIPELINE_PRESETS = {
  zip: { file: 'my-webapp.zip', sub: 'Web / Android ZIP', outTitle: 'Signed APK', outSub: 'app-release.apk' },
  website: { file: 'yourwebsite.com', sub: 'Live Website URL', outTitle: 'Signed APK', outSub: 'store-app.apk' },
  html: { file: 'index.html', sub: 'Static HTML Bundle', outTitle: 'Signed APK', outSub: 'offline-app.apk' },
  github: { file: 'owner/android-app', sub: 'GitHub Repository', outTitle: 'APK & AAB', outSub: 'bundle-release.aab' },
};
const PIPELINE_ORDER = ['zip', 'website', 'html', 'github'];
const PIPELINE_STAGES = ['GitHub Actions · Unpack', 'GitHub Actions · Gradle', 'GitHub Actions · Sign .jks'];

function renderPipelineMode(mode = 'zip', stageIdx = 0) {
  const stageGrid = $('#heroPipeline .pipe-stage-grid');
  if (!stageGrid) return;
  const preset = PIPELINE_PRESETS[mode] || PIPELINE_PRESETS.zip;
  stageGrid.dataset.activePipe = mode;

  const srcName = $('#pipeSourceName');
  const srcSub = $('#pipeSourceSub');
  const engStage = $('#pipeEngineStage');
  const outName = $('#pipeOutputName');
  const outSub = $('#pipeOutputSub');
  if (srcName) srcName.textContent = preset.file;
  if (srcSub) srcSub.textContent = preset.sub;
  if (engStage) engStage.textContent = PIPELINE_STAGES[stageIdx % PIPELINE_STAGES.length];
  if (outName) outName.textContent = preset.outTitle;
  if (outSub) outSub.textContent = preset.outSub;

  $$('.pipe-src-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.pipe === mode);
  });

  const srcNode = $('#heroPipeline .pipe-source');
  if (srcNode) {
    srcNode.classList.remove('is-swapping');
    void srcNode.offsetWidth;
    srcNode.classList.add('is-swapping');
  }
}

function setPipelineView(view = 'flow') {
  const isMorph = view === 'morph';
  const flowPane = $('#pipeViewFlow');
  const morphPane = $('#pipeViewMorph');
  if (flowPane) flowPane.hidden = isMorph;
  if (morphPane) morphPane.hidden = !isMorph;
  $$('.pipe-view-btn').forEach((btn) => {
    const active = btn.dataset.pipeview === (isMorph ? 'morph' : 'flow');
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function initHeroPipeline() {
  const wrap = $('#heroPipeline');
  if (!wrap) return;
  let pipeIdx = 0;
  let stageIdx = 0;
  let activeView = 'flow';
  let paused = false;
  let resumeTimer = null;

  const pauseBriefly = () => {
    paused = true;
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => { paused = false; }, 11000);
  };

  const syncCurrent = () => renderPipelineMode(PIPELINE_ORDER[pipeIdx], stageIdx);
  setPipelineView('flow');
  syncCurrent();

  $$('.pipe-view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeView = btn.dataset.pipeview === 'morph' ? 'morph' : 'flow';
      setPipelineView(activeView);
      pauseBriefly();
    });
  });

  $$('.pipe-src-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = PIPELINE_ORDER.indexOf(btn.dataset.pipe);
      if (idx >= 0) pipeIdx = idx;
      if (activeView !== 'flow') {
        activeView = 'flow';
        setPipelineView('flow');
      }
      pauseBriefly();
      syncCurrent();
    });
  });

  wrap.addEventListener('mouseenter', () => { paused = true; });
  wrap.addEventListener('mouseleave', () => { paused = false; });

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion) {
    let ticks = 0;
    setInterval(() => {
      if (paused || $('#websiteScreen')?.hidden) return;
      ticks += 1;
      if (ticks % 4 === 0) {
        activeView = activeView === 'flow' ? 'morph' : 'flow';
        setPipelineView(activeView);
      }
      if (activeView === 'flow') {
        stageIdx = (stageIdx + 1) % PIPELINE_STAGES.length;
        if (stageIdx === 0) {
          pipeIdx = (pipeIdx + 1) % PIPELINE_ORDER.length;
        }
        syncCurrent();
      }
    }, 2800);
  }
  return syncCurrent;
}

/* ============ প্রফেশনাল মেনু ড্রয়ার কন্ট্রোল ============ */
function openMenuDrawer() {
  const drawer = $('#siteMenuDrawer');
  const trigger = $('#menuDrawerBtn');
  if (!drawer) return;
  drawer.hidden = false;
  document.body.classList.add('drawer-open');
  if (trigger) trigger.setAttribute('aria-expanded', 'true');
  setTimeout(() => $('#menuDrawerCloseBtn')?.focus(), 40);
}

function closeMenuDrawer({ restoreFocus = false } = {}) {
  const drawer = $('#siteMenuDrawer');
  const trigger = $('#menuDrawerBtn');
  if (!drawer || drawer.hidden) return;
  drawer.hidden = true;
  document.body.classList.remove('drawer-open');
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus();
  }
}

$('#menuDrawerBtn')?.addEventListener('click', () => openMenuDrawer());
$('#menuDrawerCloseBtn')?.addEventListener('click', () => closeMenuDrawer({ restoreFocus: true }));
$('#menuDrawerBackdrop')?.addEventListener('click', () => closeMenuDrawer({ restoreFocus: true }));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#siteMenuDrawer')?.hidden) {
    closeMenuDrawer({ restoreFocus: true });
  }
});

$('#drawerNavWebsiteBtn')?.addEventListener('click', () => {
  closeMenuDrawer();
  showScreen('website');
});

$('#drawerNavDemoBtn')?.addEventListener('click', () => {
  closeMenuDrawer();
  enterDemoMode();
});

$('#drawerNavWorkspaceBtn')?.addEventListener('click', () => {
  closeMenuDrawer();
  if (app.user && !app.demoMode) showScreen('app');
  else showScreen('website');
});

$('#drawerOpenStudioBtn')?.addEventListener('click', () => {
  closeMenuDrawer();
  if (app.user && !app.demoMode) showScreen('app');
});

$('#drawerLogoutBtn')?.addEventListener('click', async () => {
  closeMenuDrawer();
  await logout();
});

/* ============ ইভেন্ট ============ */
initTheme();
updateOfflineUI();
populateLanguages();
const refreshPipelineLang = initHeroPipeline();

$('#themeToggle')?.addEventListener('click', (e) => {
  toggleThemeAnimated(e);
});

$('#tokenVisBtn')?.addEventListener('click', () => {
  const inp = $('#tokenInput');
  const btn = $('#tokenVisBtn');
  if (!inp || !btn) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  const key = show ? 'tokenHide' : 'tokenShow';
  btn.dataset.i18n = key;
  btn.textContent = t(key);
});

$('#pwaInstallBtn')?.addEventListener('click', async () => {
  if (!app.deferredInstallPrompt) return;
  app.deferredInstallPrompt.prompt();
  await app.deferredInstallPrompt.userChoice.catch(() => {});
  app.deferredInstallPrompt = null;
  updatePwaInstallUI();
});

$('#langSelect')?.addEventListener('change', (e) => {
  if (!LANGS.includes(e.target.value)) return;
  setLang(e.target.value);
  refreshPipelineLang?.();
  if (app.setupKey) setSetupScreen(app.setupKey.textKey, app.setupKey.btnKey);
  if (!$('#panel-projects').hidden) renderFilteredProjects();
  if (!$('#panel-history').hidden) refreshHistory().catch(() => undefined);
  if (!$('#panel-settings').hidden) renderSettings();
});

async function hydrateOAuthWorkspaceState() {
  if (!app.gh || !app.user?.login || app.demoMode) return;
  try {
    const info = await app.gh.getRepo(`${app.user.login}/${DEFAULT_BUILD_REPO}`);
    if (info) {
      app.repo = info.full_name;
      app.repoIsPrivate = info.private !== false;
      app.branch = info.default_branch || 'main';
      app.repoVerified = true;
      $('#repoName').textContent = app.repo;
      if (canWriteTargetRepo(app.repoIsPrivate) && hasGhCap('dispatchWorkflow')) {
        await ensureWorkflowInstalled().catch(() => undefined);
      }
      renderGitHubPermissionsUI();
      if (canReadTargetRepo(app.repoIsPrivate)) {
        refreshApps().catch(() => undefined);
        refreshHistory().catch(() => undefined);
      }
    } else if (hasGhCap('createPublicRepo') && !hasGhCap('createPrivateRepo')) {
      app.repoIsPrivate = false;
      renderGitHubPermissionsUI();
    }
  } catch { /* keep identity-only state cleanly */ }
}

function setDiagBox(selector, msg, isOk = false) {
  const el = $(selector);
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('is-ok', isOk);
  el.hidden = !msg;
}

function startButtonCooldown(btnSelector, type, seconds = 60, defaultLabel = '') {
  const btn = $(btnSelector);
  if (!btn) return;
  const label = defaultLabel || btn.dataset.origLabel || btn.textContent;
  btn.dataset.origLabel = label;
  const until = Date.now() + seconds * 1000;
  if (type === 'verify') {
    app.verifyCooldownUntil = until;
    if (app.verifyCooldownTimer) clearInterval(app.verifyCooldownTimer);
  } else {
    app.resetCooldownUntil = until;
    if (app.resetCooldownTimer) clearInterval(app.resetCooldownTimer);
  }

  const tick = () => {
    const rem = Math.ceil((until - Date.now()) / 1000);
    if (rem <= 0) {
      btn.disabled = false;
      btn.textContent = label;
      if (type === 'verify' && app.verifyCooldownTimer) {
        clearInterval(app.verifyCooldownTimer);
        app.verifyCooldownTimer = null;
      } else if (type === 'reset' && app.resetCooldownTimer) {
        clearInterval(app.resetCooldownTimer);
        app.resetCooldownTimer = null;
      }
      return;
    }
    btn.disabled = true;
    btn.textContent = `${label} (${rem}s)`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  if (type === 'verify') app.verifyCooldownTimer = timer;
  else app.resetCooldownTimer = timer;
}

function openVerifyPendingScreen(email, { initialDiag = '', initialOk = false } = {}) {
  const resolvedEmail = String(email || app.firebaseUser?.email || app.pendingVerifyEmail || '').trim();
  app.pendingVerifyEmail = resolvedEmail;
  if ($('#verifyPendingFullEmail')) $('#verifyPendingFullEmail').textContent = resolvedEmail || 'your email';
  if ($('#verifyPendingMaskedEmail')) $('#verifyPendingMaskedEmail').textContent = maskEmailAddress(resolvedEmail);
  setDiagBox('#verifyPendingDiag', initialDiag, initialOk);
  if ($('#changeEmailBox')) $('#changeEmailBox').hidden = true;
  if ($('#changeEmailError')) $('#changeEmailError').textContent = '';
  showScreen('verifyPending');
}

function openVerifySuccessScreen(email, onContinue = null) {
  if ($('#verifySuccessEmail')) $('#verifySuccessEmail').textContent = email || app.firebaseUser?.email || '';
  showScreen('verifySuccess');
  if (app.verifyRedirectTimer) clearInterval(app.verifyRedirectTimer);
  let secs = 4;
  const countdownEl = $('#verifyRedirectCountdown');
  const proceed = () => {
    if (app.verifyRedirectTimer) {
      clearInterval(app.verifyRedirectTimer);
      app.verifyRedirectTimer = null;
    }
    if (typeof onContinue === 'function') {
      onContinue();
    } else if (app.user) {
      enterApp();
    } else {
      boot();
    }
  };
  if (countdownEl) countdownEl.textContent = `Continuing to dashboard in ${secs}s…`;
  app.verifyRedirectTimer = setInterval(() => {
    secs -= 1;
    if (secs <= 0) {
      proceed();
      return;
    }
    if (countdownEl) countdownEl.textContent = `Continuing to dashboard in ${secs}s…`;
  }, 1000);
  const contBtn = $('#verifyContinueBtn');
  if (contBtn) contBtn.onclick = proceed;
}

function openVerifyErrorScreen(title, message, { showResend = true } = {}) {
  if ($('#verifyErrorTitle')) $('#verifyErrorTitle').textContent = title || 'Verification Could Not Be Completed';
  if ($('#verifyErrorDesc')) $('#verifyErrorDesc').textContent = message || 'Please try again.';
  if ($('#verifyErrorResendBtn')) $('#verifyErrorResendBtn').hidden = !showResend || !app.firebaseUser;
  showScreen('verifyError');
}

async function requireVerifiedEmail({ operation = 'continue', allowDemo = false } = {}) {
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return false;
  }
  const hasStandalonePat = Boolean(!app.demoMode && !app.firebaseUser && app.authMethod === 'classic_token' && app.gh && app.token);
  const sessionCheck = !app.demoMode && app.firebaseUser ? await requireVerifiedEmailSession() : null;

  if (sessionCheck?.user) {
    app.firebaseUser = sessionCheck.user;
  }

  const gate = evaluateEmailGateAccess({
    demoMode: app.demoMode,
    allowDemo,
    sessionCheck,
    hasStandaloneClassicToken: hasStandalonePat,
    operation,
  });

  if (gate.allowed) {
    updateVerifyTopBanner();
    return true;
  }

  if (gate.reason === 'DEMO_BLOCKED') {
    notify(t('demoCloudNotice'));
    return false;
  }
  if (gate.reason === 'SESSION_EXPIRED') {
    await signOutFirebaseUser().catch(() => {});
    app.firebaseUser = null;
    showScreen('sessionExpired');
    return false;
  }
  if (gate.reason === 'EMAIL_UNVERIFIED') {
    updateVerifyTopBanner();
    const overlay = $('#verifyRequiredOverlay');
    if (overlay) {
      if ($('#verifyModalOpMeta')) $('#verifyModalOpMeta').textContent = `Blocked action: ${operation}`;
      if ($('#verifyModalFeedback')) {
        $('#verifyModalFeedback').textContent = '';
        $('#verifyModalFeedback').hidden = true;
      }
      overlay.hidden = false;
    } else {
      openVerifyPendingScreen(app.firebaseUser?.email || '');
    }
    notify('Email verification required before completing this action.', true);
    return false;
  }

  notify('Please sign in with a verified account to perform this action.', true);
  showScreen('login');
  return false;
}

function applyOAuthSyncSession(res) {
  const profile = res?.profile || {};
  const acctStatus = res?.status?.accountStatus || res?.status?.approvalStatus || 'active';
  if (acctStatus === 'suspended' || acctStatus === 'rejected') {
    clearActiveGitHubCredentials('ACCOUNT_SUSPENDED', { clearAllMemory: true });
    showStatusGate('suspended');
    return false;
  }
  if (acctStatus === 'pending') {
    clearActiveGitHubCredentials('ACCOUNT_PENDING', { clearAllMemory: true });
    showStatusGate('pending');
    return false;
  }

  const method = res.authMethod === 'google'
    ? 'google'
    : res.authMethod === 'password'
      ? 'password'
      : 'github_oauth';

  const isEmailVerified = Boolean(res.firebaseUser?.emailVerified ?? res.emailVerified);
  app.userProfileMeta = profile;
  app.firebaseUser = res.firebaseUser || null;

  // Unverified Email/Password users MUST NOT access full dashboard before verifying email
  if (method === 'password' && !isEmailVerified) {
    clearActiveGitHubCredentials('EMAIL_UNVERIFIED', { clearAllMemory: true });
    app.authMethod = 'password';
    app.accountStatus = acctStatus;
    openVerifyPendingScreen(res.firebaseUser?.email || profile.email || '', {
      initialDiag: res.verificationError?.message || '',
    });
    return false;
  }

  resetAccountWorkspaceState();
  app.demoMode = false;
  app.authMethod = method;
  app.accountStatus = acctStatus;
  app.firebaseUser = res.firebaseUser || null;

  const perms = res.tokenPermissions || emptyGitHubTokenPermissions(res.githubAccessToken ? 'UNVERIFIED' : 'NO_OAUTH_ACCESS_TOKEN');
  const ghToken = perms.hasToken && res.githubAccessToken ? String(res.githubAccessToken).trim() : null;
  const fallbackHandle = profile.email ? String(profile.email).split('@')[0] : 'bdtool-user';
  const login = String(perms.profile?.githubUsername || profile.githubUsername || profile.displayName || fallbackHandle).replace(/\s+/g, '');

  app.token = ghToken;
  app.tokenPermissions = perms;
  app.gh = ghToken ? createGitHub(ghToken) : null;
  if (ghToken) {
    app.memoryTokens.set(login.toLowerCase(), ghToken);
    app.memoryPermissions.set(login.toLowerCase(), perms);
  }
  app.user = {
    login,
    name: perms.profile?.displayName || profile.displayName || login,
    avatar_url: perms.profile?.avatarUrl || profile.avatarUrl || '',
  };
  app.repo = `${login}/${DEFAULT_BUILD_REPO}`;
  app.repoIsPrivate = !(perms.hasPublicRepo && !perms.hasPrivateRepo);
  app.repoVerified = false;
  app.branch = 'main';
  ensureAccountMigration();
  saveSession({ login, repo: app.repo, authMethod: app.authMethod, repoIsPrivate: app.repoIsPrivate }, true);

  enterApp();
  hydrateOAuthWorkspaceState().catch(() => undefined);
  if (method !== 'password') {
    notify(t('oauthSignedInNotice', { login }));
  } else {
    notify(`Signed in as ${app.user.name || login}`);
  }
  return true;
}

async function handleFirebaseSignInClick(btn, errMount, signInFn) {
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  if (errMount) errMount.textContent = '';
  setBusy(btn, true);
  try {
    const res = await signInFn();
    if (res?.redirected) return;
    applyOAuthSyncSession(res);
  } catch (err) {
    if (err?.code === 'OAUTH_CANCELLED') {
      /* user cancelled popup */
    } else {
      clearActiveGitHubCredentials('OAUTH_FAILED', { clearAllMemory: true });
      if (err instanceof AuthPolicyError && err.code === 'ADMIN_PORTAL_ONLY') {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('admin_only', err.message);
      } else if (err instanceof AuthPolicyError && err.code === 'REGISTRATION_DISABLED') {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('reg_closed', err.message);
      } else if (err instanceof AuthPolicyError && (err.code === 'ACCOUNT_SUSPENDED' || err.code === 'ACCOUNT_REJECTED')) {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('suspended', err.message);
      } else {
        const msg = mapFirebaseAuthError(err).message;
        if (errMount) errMount.textContent = msg;
        if ($('#loginScreen')?.hidden) notify(msg, true);
      }
    }
  } finally {
    setBusy(btn, false);
  }
}

$('#googleSignInBtn')?.addEventListener('click', (e) => {
  if (!app.systemSettings.googleLoginEnabled) {
    if ($('#googleError')) $('#googleError').textContent = 'Google Login is currently disabled by the administrator.';
    return;
  }
  handleFirebaseSignInClick(e.currentTarget, $('#googleError'), signInWithGoogleFirebase);
});

$('#githubOAuthBtn')?.addEventListener('click', (e) => {
  if (!app.systemSettings.githubOAuthEnabled) {
    if ($('#oauthError')) $('#oauthError').textContent = 'GitHub OAuth login is currently disabled by the administrator.';
    return;
  }
  handleFirebaseSignInClick(e.currentTarget, $('#oauthError'), signInWithGitHubOAuthFirebase);
});

$('#topbarGithubLoginBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  const isSignedInWithoutGh = Boolean(app.firebaseUser && !app.demoMode && !app.gh);
  if (!app.systemSettings.githubOAuthEnabled) {
    showScreen('login');
    const details = $('#classicTokenDetails');
    if (details && app.systemSettings.classicTokenEnabled) {
      details.open = true;
      setTimeout(() => $('#tokenInput')?.focus(), 80);
    } else if ($('#oauthError')) {
      $('#oauthError').textContent = 'GitHub OAuth login is currently disabled by the administrator.';
    }
    return;
  }
  if (isSignedInWithoutGh) {
    await handleFirebaseSignInClick(btn, $('#oauthError'), () => reauthorizeGitHubOAuthFirebase('identity'));
    return;
  }
  await handleFirebaseSignInClick(btn, $('#oauthError'), signInWithGitHubOAuthFirebase);
});

/* ---- Email & Password Auth Flows (Screens A–K) ---- */
function wirePasswordToggle(btnSel, inputSel) {
  $(btnSel)?.addEventListener('click', () => {
    const inp = $(inputSel);
    const btn = $(btnSel);
    if (!inp || !btn) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
  });
}
wirePasswordToggle('#emailLoginVisBtn', '#emailLoginPassword');
wirePasswordToggle('#drawerLoginVisBtn', '#drawerLoginPassword');
wirePasswordToggle('#regPasswordVisBtn', '#regPassword');
wirePasswordToggle('#regConfirmVisBtn', '#regConfirmPassword');

function updateRegPasswordMeter() {
  const val = $('#regPassword')?.value || '';
  const st = evaluatePasswordStrength(val);
  const bars = $('#regPwBars');
  const label = $('#regPwLabel');
  if (bars) bars.dataset.level = st.level;
  if (label) {
    label.textContent = st.label;
    label.className = `pw-meter-label ${st.level !== 'empty' ? `is-${st.level}` : ''}`;
  }
  $('#regPwChkLen')?.classList.toggle('is-met', st.checks.length);
  $('#regPwChkUpper')?.classList.toggle('is-met', st.checks.upper);
  $('#regPwChkLower')?.classList.toggle('is-met', st.checks.lower);
  $('#regPwChkNum')?.classList.toggle('is-met', st.checks.number);
  $('#regPwChkSpec')?.classList.toggle('is-met', st.checks.special);
  return st;
}
$('#regPassword')?.addEventListener('input', updateRegPasswordMeter);

function openRegisterScreenFromSwitcher() {
  closeMenuDrawer();
  if (app.systemSettings.registrationEnabled === false) {
    showStatusGate('reg_closed');
    return;
  }
  if ($('#registerError')) $('#registerError').textContent = '';
  updateRegPasswordMeter();
  showScreen('register');
  setTimeout(() => $('#regFullName')?.focus(), 60);
}

function openLoginScreenFromSwitcher() {
  closeMenuDrawer();
  if ($('#registerError')) $('#registerError').textContent = '';
  showScreen('login');
  setTimeout(() => $('#emailLoginEmail')?.focus(), 60);
}

$('#loginBackHomeBtn')?.addEventListener('click', () => showScreen('website'));
$('#regBackHomeBtn')?.addEventListener('click', () => showScreen('website'));

$('#gotoRegisterBtn')?.addEventListener('click', openRegisterScreenFromSwitcher);
$('#loginModeRegBtn')?.addEventListener('click', openRegisterScreenFromSwitcher);
$('#drawerRegisterBtn')?.addEventListener('click', openRegisterScreenFromSwitcher);
$('#loginModeSignInBtn')?.addEventListener('click', () => $('#emailLoginEmail')?.focus());

$('#regToLoginBtn')?.addEventListener('click', openLoginScreenFromSwitcher);
$('#regModeSignInBtn')?.addEventListener('click', openLoginScreenFromSwitcher);
$('#drawerLoginBtn')?.addEventListener('click', openLoginScreenFromSwitcher);
$('#regModeRegBtn')?.addEventListener('click', () => $('#regFullName')?.focus());

function openForgotFromLogin(prefillEmail = '') {
  closeMenuDrawer();
  const prefill = String(prefillEmail || '').trim();
  if (prefill && $('#forgotEmailInput')) $('#forgotEmailInput').value = prefill;
  if ($('#forgotError')) $('#forgotError').textContent = '';
  showScreen('forgotPassword');
  setTimeout(() => $('#forgotEmailInput')?.focus(), 60);
}

$('#gotoForgotPasswordBtn')?.addEventListener('click', () => {
  openForgotFromLogin($('#emailLoginEmail')?.value || '');
});
$('#drawerForgotBtn')?.addEventListener('click', () => {
  openForgotFromLogin($('#drawerLoginEmail')?.value || '');
});

$('#forgotToLoginBtn')?.addEventListener('click', () => showScreen('login'));
$('#resetSentToLoginBtn')?.addEventListener('click', () => showScreen('login'));
$('#resetCompleteToLoginBtn')?.addEventListener('click', () => showScreen('login'));
$('#sessionExpiredLoginBtn')?.addEventListener('click', () => showScreen('login'));
$('#verifyErrorLoginBtn')?.addEventListener('click', () => logout());
$('#verifyErrorResendBtn')?.addEventListener('click', () => {
  if (app.firebaseUser) openVerifyPendingScreen(app.firebaseUser.email || '');
  else showScreen('login');
});
$('#verifyBackToLoginBtn')?.addEventListener('click', () => logout());

async function submitEmailLoginAttempt({ emailInput, passwordInput, rememberMe = true, errEl, submitBtn, onSuccess }) {
  if (app.systemSettings.maintenanceModeEnabled) {
    closeMenuDrawer();
    showScreen('maintenance');
    return;
  }
  if (errEl) errEl.textContent = '';
  const email = (emailInput?.value || '').trim();
  const password = passwordInput?.value || '';

  const emailChk = validateEmailFormat(email);
  if (!emailChk.valid) {
    if (errEl) errEl.textContent = emailChk.message;
    return;
  }
  if (!password) {
    if (errEl) errEl.textContent = 'Please enter your password.';
    return;
  }

  setBusy(submitBtn, true, 'Signing in…');
  try {
    const res = await signInWithEmailPasswordFirebase({ email: emailChk.email, password, rememberMe });
    if (passwordInput) passwordInput.value = '';
    onSuccess?.();
    applyOAuthSyncSession(res);
  } catch (err) {
    clearActiveGitHubCredentials('EMAIL_LOGIN_FAILED', { clearAllMemory: true });
    if (err instanceof AuthPolicyError && err.code === 'ADMIN_PORTAL_ONLY') {
      await signOutFirebaseUser().catch(() => {});
      closeMenuDrawer();
      showStatusGate('admin_only', err.message);
    } else if (err instanceof AuthPolicyError && (err.code === 'ACCOUNT_SUSPENDED' || err.code === 'ACCOUNT_REJECTED')) {
      await signOutFirebaseUser().catch(() => {});
      closeMenuDrawer();
      showStatusGate('suspended', err.message);
    } else if (err instanceof AuthPolicyError && err.code === 'REGISTRATION_DISABLED') {
      await signOutFirebaseUser().catch(() => {});
      closeMenuDrawer();
      showStatusGate('reg_closed', err.message);
    } else if (errEl) {
      errEl.textContent = mapFirebaseAuthError(err, 'login').message;
    }
  } finally {
    setBusy(submitBtn, false);
  }
}

$('#emailLoginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  await submitEmailLoginAttempt({
    emailInput: $('#emailLoginEmail'),
    passwordInput: $('#emailLoginPassword'),
    rememberMe: Boolean($('#emailLoginRemember')?.checked),
    errEl: $('#emailLoginError'),
    submitBtn: $('#emailLoginSubmitBtn'),
  });
});

$('#drawerLoginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  await submitEmailLoginAttempt({
    emailInput: $('#drawerLoginEmail'),
    passwordInput: $('#drawerLoginPassword'),
    rememberMe: true,
    errEl: $('#drawerLoginError'),
    submitBtn: $('#drawerLoginSubmitBtn'),
    onSuccess: () => closeMenuDrawer(),
  });
});

$('#registerForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  const errEl = $('#registerError');
  if (errEl) errEl.textContent = '';

  const fullName = ($('#regFullName')?.value || '').trim();
  const email = ($('#regEmail')?.value || '').trim();
  const password = $('#regPassword')?.value || '';
  const confirmPassword = $('#regConfirmPassword')?.value || '';
  const acceptedTerms = Boolean($('#regTermsCheck')?.checked);

  if (fullName.length < 2) {
    if (errEl) errEl.textContent = 'Please enter your full name (at least 2 characters).';
    return;
  }
  const emailChk = validateEmailFormat(email);
  if (!emailChk.valid) {
    if (errEl) errEl.textContent = emailChk.message;
    return;
  }
  const pwCheck = evaluatePasswordStrength(password);
  if (!pwCheck.valid) {
    if (errEl) errEl.textContent = 'Password must be at least 8 characters with uppercase, lowercase, and a number.';
    return;
  }
  if (password !== confirmPassword) {
    if (errEl) errEl.textContent = 'Password confirmation does not match.';
    return;
  }
  if (!acceptedTerms) {
    if (errEl) errEl.textContent = 'Please confirm the terms checkbox to create an account.';
    return;
  }

  const btn = $('#regSubmitBtn');
  setBusy(btn, true, 'Creating account…');
  try {
    const res = await registerWithEmailPasswordFirebase({
      fullName,
      email: emailChk.email,
      password,
      rememberMe: true,
    });
    if ($('#regPassword')) $('#regPassword').value = '';
    if ($('#regConfirmPassword')) $('#regConfirmPassword').value = '';
    app.firebaseUser = res.firebaseUser || null;
    app.userProfileMeta = res.profile || null;

    if (res.status?.accountStatus === 'pending') {
      showStatusGate('pending');
      return;
    }
    if (res.emailVerified) {
      openVerifySuccessScreen(emailChk.email, () => applyOAuthSyncSession(res));
      return;
    }
    if (res.verificationEmailSent) {
      startButtonCooldown('#verifyResendBtn', 'verify', 60, 'Resend Verification Email');
      openVerifyPendingScreen(emailChk.email, {
        initialDiag: 'Verification email sent! Check your Inbox and Spam folder.',
        initialOk: true,
      });
    } else {
      openVerifyPendingScreen(emailChk.email, {
        initialDiag: `Account created, but verification email could not be sent yet: ${res.verificationError?.message || 'Try clicking Resend below.'}`,
        initialOk: false,
      });
    }
  } catch (err) {
    if (err instanceof AuthPolicyError && err.code === 'REGISTRATION_DISABLED') {
      showStatusGate('reg_closed', err.message);
    } else if (errEl) {
      errEl.textContent = mapFirebaseAuthError(err, 'register').message;
    }
  } finally {
    setBusy(btn, false);
  }
});

async function handleVerifyStatusRefresh({ diagSelector = '#verifyPendingDiag', onVerified = null } = {}) {
  setDiagBox(diagSelector, '');
  showScreen('verifyProcessing');
  try {
    const res = await refreshEmailVerificationStatusFirebase();
    if (!res.signedIn) {
      openVerifyErrorScreen(
        'Session Signed Out',
        'No active account session was found. Sign in with your email and password to check verification status.',
        { showResend: false },
      );
      return false;
    }
    app.firebaseUser = res.user;
    if (res.emailVerified) {
      if (typeof onVerified === 'function') {
        onVerified(res);
      } else {
        const synced = await syncFirebaseSessionIfSignedIn();
        openVerifySuccessScreen(res.email, () => {
          if (synced && !synced.error && !synced.sessionExpired) applyOAuthSyncSession(synced);
          else boot();
        });
      }
      return true;
    }
    openVerifyPendingScreen(res.email, {
      initialDiag: 'Email is not verified yet. Open the Firebase verification link in your inbox, then tap Refresh again.',
      initialOk: false,
    });
    return false;
  } catch (err) {
    const mapped = mapFirebaseAuthError(err, 'verification_check');
    if (mapped.category === 'session_expired') {
      showScreen('sessionExpired');
    } else {
      openVerifyErrorScreen('Verification Check Failed', mapped.message, { showResend: Boolean(app.firebaseUser) });
    }
    return false;
  }
}

$('#verifyRefreshStatusBtn')?.addEventListener('click', () => {
  handleVerifyStatusRefresh();
});

$('#verifyResendBtn')?.addEventListener('click', async () => {
  if (app.verifyCooldownUntil > Date.now()) return;
  const btn = $('#verifyResendBtn');
  setDiagBox('#verifyPendingDiag', '');
  setBusy(btn, true, 'Sending…');
  try {
    const res = await resendVerificationEmailFirebase();
    if (res.alreadyVerified) {
      const synced = await syncFirebaseSessionIfSignedIn();
      openVerifySuccessScreen(res.email, () => {
        if (synced && !synced.error) applyOAuthSyncSession(synced);
        else boot();
      });
      return;
    }
    setDiagBox('#verifyPendingDiag', `Verification email sent to ${res.email || 'your inbox'}.`, true);
    startButtonCooldown('#verifyResendBtn', 'verify', 60, 'Resend Verification Email');
  } catch (err) {
    const mapped = mapFirebaseAuthError(err, 'verification_send');
    setDiagBox('#verifyPendingDiag', mapped.message, false);
  } finally {
    if (app.verifyCooldownUntil <= Date.now()) setBusy(btn, false);
    else btn.classList.remove('is-busy');
  }
});

$('#toggleChangeEmailBtn')?.addEventListener('click', () => {
  const box = $('#changeEmailBox');
  if (!box) return;
  box.hidden = !box.hidden;
  if (!box.hidden) setTimeout(() => $('#changeEmailNewInput')?.focus(), 50);
});

$('#changeEmailBox')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#changeEmailError');
  if (errEl) errEl.textContent = '';
  const newEmail = ($('#changeEmailNewInput')?.value || '').trim();
  const currentPassword = $('#changeEmailPassword')?.value || '';
  const emailChk = validateEmailFormat(newEmail);
  if (!emailChk.valid) {
    if (errEl) errEl.textContent = emailChk.message;
    return;
  }
  const btn = $('#changeEmailSubmitBtn');
  setBusy(btn, true, 'Updating…');
  try {
    const res = await changeAccountEmailFirebase({ currentPassword, newEmail: emailChk.email });
    if ($('#changeEmailPassword')) $('#changeEmailPassword').value = '';
    $('#changeEmailBox').hidden = true;
    app.pendingVerifyEmail = res.pendingEmail;
    if ($('#verifyPendingFullEmail')) $('#verifyPendingFullEmail').textContent = res.pendingEmail;
    if ($('#verifyPendingMaskedEmail')) $('#verifyPendingMaskedEmail').textContent = maskEmailAddress(res.pendingEmail);
    setDiagBox('#verifyPendingDiag', `Verification sent to ${res.pendingEmail}. Confirm the link there to complete the email update.`, true);
  } catch (err) {
    if (errEl) errEl.textContent = mapFirebaseAuthError(err, 'reauth').message;
  } finally {
    setBusy(btn, false);
  }
});

$('#forgotPasswordForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#forgotError');
  if (errEl) errEl.textContent = '';
  const email = ($('#forgotEmailInput')?.value || '').trim();
  const emailChk = validateEmailFormat(email);
  if (!emailChk.valid) {
    if (errEl) errEl.textContent = emailChk.message;
    return;
  }
  const btn = $('#forgotSubmitBtn');
  setBusy(btn, true, 'Sending…');
  try {
    await sendPasswordResetFirebase(emailChk.email);
    app.pendingResetEmail = emailChk.email;
    if ($('#resetSentMaskedEmail')) $('#resetSentMaskedEmail').textContent = maskEmailAddress(emailChk.email);
    setDiagBox('#resetSentDiag', '');
    showScreen('resetSent');
    startButtonCooldown('#resetResendBtn', 'reset', 60, 'Resend Reset Link');
  } catch (err) {
    if (errEl) errEl.textContent = mapFirebaseAuthError(err, 'reset').message;
  } finally {
    setBusy(btn, false);
  }
});

$('#resetResendBtn')?.addEventListener('click', async () => {
  if (app.resetCooldownUntil > Date.now() || !app.pendingResetEmail) return;
  const btn = $('#resetResendBtn');
  setDiagBox('#resetSentDiag', '');
  setBusy(btn, true, 'Sending…');
  try {
    await sendPasswordResetFirebase(app.pendingResetEmail);
    setDiagBox('#resetSentDiag', 'Password reset email re-sent. Please check your inbox and spam folder.', true);
    startButtonCooldown('#resetResendBtn', 'reset', 60, 'Resend Reset Link');
  } catch (err) {
    setDiagBox('#resetSentDiag', mapFirebaseAuthError(err, 'reset').message, false);
  } finally {
    if (app.resetCooldownUntil <= Date.now()) setBusy(btn, false);
    else btn.classList.remove('is-busy');
  }
});

/* ---- Top Banner, Verification Modal & Settings Profile Security Actions (Screen J) ---- */
$('#topBannerVerifyBtn')?.addEventListener('click', () => {
  openVerifyPendingScreen(app.firebaseUser?.email || '');
});
$('#topBannerRefreshBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setBusy(btn, true);
  try {
    const res = await refreshEmailVerificationStatusFirebase();
    app.firebaseUser = res.user;
    updateVerifyTopBanner();
    renderAccountSecurityCard();
    if (res.emailVerified) notify('Email verified successfully!');
    else notify('Email is not verified yet. Open the link sent to your inbox.', true);
  } catch (err) {
    notify(mapFirebaseAuthError(err).message, true);
  } finally {
    setBusy(btn, false);
  }
});

$('#verifyModalCloseBtn')?.addEventListener('click', () => {
  if ($('#verifyRequiredOverlay')) $('#verifyRequiredOverlay').hidden = true;
});
$('#verifyRequiredOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) $('#verifyRequiredOverlay').hidden = true;
});
$('#verifyModalVerifyBtn')?.addEventListener('click', () => {
  if ($('#verifyRequiredOverlay')) $('#verifyRequiredOverlay').hidden = true;
  openVerifyPendingScreen(app.firebaseUser?.email || '');
});
$('#verifyModalResendBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const fb = $('#verifyModalFeedback');
  setBusy(btn, true, 'Sending…');
  try {
    const res = await resendVerificationEmailFirebase();
    if (fb) {
      fb.textContent = res.alreadyVerified ? 'Your email is already verified!' : `Verification link sent to ${res.email}.`;
      fb.hidden = false;
    }
    if (res.alreadyVerified) {
      updateVerifyTopBanner();
      renderAccountSecurityCard();
      if ($('#verifyRequiredOverlay')) $('#verifyRequiredOverlay').hidden = true;
    }
  } catch (err) {
    if (fb) {
      fb.textContent = mapFirebaseAuthError(err).message;
      fb.hidden = false;
    }
  } finally {
    setBusy(btn, false);
  }
});
$('#verifyModalRefreshBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const fb = $('#verifyModalFeedback');
  setBusy(btn, true, 'Checking…');
  try {
    const res = await refreshEmailVerificationStatusFirebase();
    app.firebaseUser = res.user;
    updateVerifyTopBanner();
    renderAccountSecurityCard();
    if (res.emailVerified) {
      if ($('#verifyRequiredOverlay')) $('#verifyRequiredOverlay').hidden = true;
      notify('Email verified! You can retry your action now.');
    } else if (fb) {
      fb.textContent = 'Still unverified. Click the link in your email inbox first.';
      fb.hidden = false;
    }
  } catch (err) {
    if (fb) {
      fb.textContent = mapFirebaseAuthError(err).message;
      fb.hidden = false;
    }
  } finally {
    setBusy(btn, false);
  }
});

$('#editProfileNameBtn')?.addEventListener('click', () => {
  const form = $('#editProfileNameForm');
  const inp = $('#editProfileNameInput');
  if (!form || !inp) return;
  inp.value = $('#profileDisplayName')?.textContent || '';
  form.hidden = false;
  inp.focus();
});
$('#cancelProfileNameBtn')?.addEventListener('click', () => {
  if ($('#editProfileNameForm')) $('#editProfileNameForm').hidden = true;
});
$('#editProfileNameForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const nextName = ($('#editProfileNameInput')?.value || '').trim();
  const btn = $('#saveProfileNameBtn');
  setBusy(btn, true, 'Saving…');
  try {
    const res = await updateDisplayNameFirebase(nextName);
    if (app.userProfileMeta) app.userProfileMeta.displayName = res.displayName;
    if (app.user) app.user.name = res.displayName;
    $('#editProfileNameForm').hidden = true;
    renderSettings();
    notify('Display name updated.');
  } catch (err) {
    notify(mapFirebaseAuthError(err).message, true);
  } finally {
    setBusy(btn, false);
  }
});

$('#profileVerifyEmailBtn')?.addEventListener('click', () => {
  openVerifyPendingScreen(app.firebaseUser?.email || '');
});
$('#profileRefreshVerifyBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setBusy(btn, true, 'Checking…');
  try {
    const res = await refreshEmailVerificationStatusFirebase();
    app.firebaseUser = res.user;
    renderAccountSecurityCard();
    notify(res.emailVerified ? 'Email verified!' : 'Still pending email verification.', !res.emailVerified);
  } catch (err) {
    notify(mapFirebaseAuthError(err).message, true);
  } finally {
    setBusy(btn, false);
  }
});
$('#profileSignOutBtn')?.addEventListener('click', () => logout());

$('#changePasswordForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msgEl = $('#secPasswordMsg');
  if (msgEl) msgEl.textContent = '';
  const currentPassword = $('#secCurrentPassword')?.value || '';
  const newPassword = $('#secNewPassword')?.value || '';
  const btn = $('#secChangePasswordBtn');
  setBusy(btn, true, 'Updating…');
  try {
    await changePasswordWithReauthFirebase({ currentPassword, newPassword });
    if ($('#secCurrentPassword')) $('#secCurrentPassword').value = '';
    if ($('#secNewPassword')) $('#secNewPassword').value = '';
    if (msgEl) msgEl.textContent = 'Password updated securely.';
    notify('Password updated.');
  } catch (err) {
    if (msgEl) msgEl.textContent = mapFirebaseAuthError(err, 'reauth').message;
  } finally {
    setBusy(btn, false);
  }
});

$('#profileResetPasswordBtn')?.addEventListener('click', async (e) => {
  const email = app.firebaseUser?.email;
  if (!email) return;
  const btn = e.currentTarget;
  setBusy(btn, true, 'Sending…');
  try {
    await sendPasswordResetFirebase(email);
    notify(`Password reset email sent to ${maskEmailAddress(email)}.`);
  } catch (err) {
    notify(mapFirebaseAuthError(err, 'reset').message, true);
  } finally {
    setBusy(btn, false);
  }
});

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  if (!app.systemSettings.classicTokenEnabled) {
    $('#loginError').textContent = 'GitHub Classic Token login is currently disabled by the administrator.';
    return;
  }
  const token = $('#tokenInput').value.trim();
  const visRadio = $('#loginForm').querySelector('input[name="wsVisibility"]:checked');
  const isPrivate = (visRadio?.value ?? 'private') !== 'public';
  const remember = $('#rememberBox').checked;
  $('#loginError').textContent = '';
  if (!token) return ($('#loginError').textContent = t('enterToken'));
  const btn = e.submitter ?? e.target.querySelector('button[type="submit"]');
  setBusy(btn, true);
  try {
    const verifyRes = await verifyClassicTokenDirect(token);
    const verifyStatus = verifyRes?.status?.accountStatus || verifyRes?.status?.approvalStatus;
    if (verifyStatus === 'pending') {
      $('#tokenInput').value = '';
      showStatusGate('pending');
      return;
    }
    await connect(token, isPrivate, remember, 'classic_token', verifyRes?.tokenPermissions || null);
    $('#tokenInput').value = '';
    await afterConnect();
  } catch (err) {
    clearActiveGitHubCredentials('CLASSIC_TOKEN_FAILED');
    app.user = null;
    app.repo = null;
    app.repoVerified = false;
    if (err instanceof AuthPolicyError && err.code === 'ADMIN_PORTAL_ONLY') {
      $('#tokenInput').value = '';
      await signOutFirebaseUser().catch(() => {});
      showStatusGate('admin_only', err.message);
      return;
    }
    if (err instanceof AuthPolicyError && err.code === 'REGISTRATION_DISABLED') {
      $('#tokenInput').value = '';
      showStatusGate('reg_closed', err.message);
      return;
    }
    if (err instanceof AuthPolicyError && (err.code === 'ACCOUNT_SUSPENDED' || err.code === 'ACCOUNT_REJECTED')) {
      $('#tokenInput').value = '';
      showStatusGate('suspended', err.message);
      return;
    }
    showScreen('login');
    $('#loginError').textContent = errorText(err);
  } finally {
    setBusy(btn, false);
  }
});

$('#addAccountTokenVisBtn')?.addEventListener('click', () => {
  const inp = $('#addAccountToken');
  const btn = $('#addAccountTokenVisBtn');
  if (!inp || !btn) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  const key = show ? 'tokenHide' : 'tokenShow';
  btn.dataset.i18n = key;
  btn.textContent = t(key);
});

$('#addAccountForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!app.systemSettings.classicTokenEnabled) {
    if ($('#addAccountError')) $('#addAccountError').textContent = 'Classic Token access is disabled by the administrator.';
    return;
  }
  const token = ($('#addAccountToken')?.value || '').trim();
  const isPrivate = ($('#addAccountVis')?.value || 'private') !== 'public';
  const remember = Boolean($('#addAccountRemember')?.checked);
  const errEl = $('#addAccountError');
  if (errEl) errEl.textContent = '';
  if (!token) {
    if (errEl) errEl.textContent = t('enterToken');
    return;
  }
  const btn = $('#addAccountSubmit') || e.submitter;
  setBusy(btn, true);
  try {
    const verifyRes = await verifyClassicTokenDirect(token);
    const verifyStatus = verifyRes?.status?.accountStatus || verifyRes?.status?.approvalStatus;
    if (verifyStatus === 'pending') {
      if ($('#addAccountToken')) $('#addAccountToken').value = '';
      showStatusGate('pending');
      return;
    }
    await connect(token, isPrivate, remember, 'classic_token', verifyRes?.tokenPermissions || null);
    if ($('#addAccountToken')) $('#addAccountToken').value = '';
    await ensureWorkflowInstalled();
    await applySwitchedWorkspace();
    notify(t('accountAddedNotice', { login: app.user.login }));
  } catch (err) {
    const msg = errorText(err);
    if (errEl) errEl.textContent = msg;
    notify(msg, true);
  } finally {
    setBusy(btn, false);
  }
});

$('#oauthRepoBannerBtn')?.addEventListener('click', () => {
  showPanel('settings');
  setTimeout(() => $('#addAccountToken')?.focus(), 120);
});
$('#oauthBannerReauthPublicBtn')?.addEventListener('click', (e) => handleGitHubReauthorize('public_workspace', e.currentTarget));
$('#oauthBannerReauthFullBtn')?.addEventListener('click', (e) => handleGitHubReauthorize('full_workspace', e.currentTarget));
$('#reauthPublicBtn')?.addEventListener('click', (e) => handleGitHubReauthorize('public_workspace', e.currentTarget));
$('#reauthFullBtn')?.addEventListener('click', (e) => handleGitHubReauthorize('full_workspace', e.currentTarget));

$('#statusRefreshBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setBusy(btn, true);
  try {
    await boot();
  } finally {
    setBusy(btn, false);
  }
});

$('#statusSignOutBtn')?.addEventListener('click', () => {
  logout();
});

$('#toggleRepoVisBtn')?.addEventListener('click', async (e) => {
  if (app.demoMode || !app.gh || !app.repo) return notify(t('demoCloudNotice'), true);
  if (!hasGhCap('uploadSourcePrivate')) {
    notify('Changing repository visibility requires full "repo" scope. Authorize Private + Actions in Settings or use a Classic Token.', true);
    return;
  }
  const btn = e.currentTarget;
  const nextPrivate = !app.repoIsPrivate;
  setBusy(btn, true);
  try {
    const updated = await app.gh.updateRepoVisibility(app.repo, nextPrivate);
    app.repoIsPrivate = updated?.private !== false;
    if (app.user?.login) {
      const existing = readSavedAccounts().find((x) => x.login.toLowerCase() === app.user.login.toLowerCase());
      if (existing) upsertSavedAccount({ ...existing, repoIsPrivate: app.repoIsPrivate });
    }
    renderSettings();
    notify(t('wsVisUpdated'));
  } catch (err) {
    notify(errorText(err), true);
  } finally {
    setBusy(btn, false);
  }
});

$('#demoModeBtn')?.addEventListener('click', () => enterDemoMode());
$('#demoConnectBtn')?.addEventListener('click', async () => {
  await logout();
  showScreen('login');
  const details = $('#classicTokenDetails');
  if (details) details.open = true;
  setTimeout(() => $('#tokenInput')?.focus(), 100);
});

$('#setupBtn').addEventListener('click', (e) => runSetup(e.currentTarget));
$('#setupCancel').addEventListener('click', () => logout());

$('#brandReload')?.addEventListener('click', () => {
  if (!app.user) {
    showScreen('website');
    return;
  }
  window.location.reload();
});
$$('.tab[data-panel]').forEach((tab) => tab.addEventListener('click', () => showPanel(tab.dataset.panel)));
$('#logoutBtn').addEventListener('click', () => logout());
$('#forgetBtn').addEventListener('click', async () => {
  const login = !app.demoMode ? app.user?.login : '';
  if (login) {
    const remaining = removeSavedAccount(login);
    const nextWithMem = remaining.find((a) => app.memoryTokens.has(a.login.toLowerCase()));
    if (nextWithMem) {
      await switchAccount(nextWithMem.login);
      notify(t('forgotNotice'));
      return;
    }
  }
  await logout();
  notify(t('forgotNotice'));
});

/* Projects Home, Import JSON & New Project modal */
$('#projectSearch')?.addEventListener('input', renderFilteredProjects);
$$('#projectFilter .fchip').forEach((chip) => {
  chip.addEventListener('click', () => {
    $$('#projectFilter .fchip').forEach((c) => c.classList.remove('is-active'));
    chip.classList.add('is-active');
    app.projectFilter = chip.dataset.filter || 'all';
    renderFilteredProjects();
  });
});

$('#importProjectBtn')?.addEventListener('click', () => $('#importProjectFile')?.click());
$('#importProjectFile')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' || (!parsed.appName && !parsed.packageName)) {
      throw new Error(t('importInvalid'));
    }
    const cleanName = String(parsed.appName || parsed.packageName || 'Imported App').trim().slice(0, 40);
    const cleanPkg = isValidPackageName(parsed.packageName) ? parsed.packageName : suggestPackageName(cleanName);
    const imported = {
      ...parsed,
      id: makeProjectSlug(`${cleanPkg}-${Date.now().toString(36).slice(-4)}`),
      appName: cleanName,
      packageName: cleanPkg,
      isDraft: true,
      hasSavedKey: false,
      lastBuildId: null,
      updatedAt: new Date().toISOString(),
    };
    await persistDraftToRepo(imported);
    notify(t('importSuccess', { name: imported.appName }));
    openProjectWorkspace(imported, 'source');
  } catch (err) {
    notify(err?.message || t('importInvalid'), true);
  }
});

$('#newProjectBtn')?.addEventListener('click', () => {
  $('#npNameInput').value = '';
  $('#newProjectOverlay').hidden = false;
  setTimeout(() => $('#npNameInput').focus(), 100);
});
$('#appsEmptyNewBtn')?.addEventListener('click', () => $('#newProjectBtn')?.click());
$('#wsQuickPreviewBtn')?.addEventListener('click', openMobilePreview);
$('#previewCloseBtn')?.addEventListener('click', closeMobilePreview);
$('#previewBackdrop')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeMobilePreview();
});
$$('.pmode-btn').forEach((btn) => btn.addEventListener('click', () => setPreviewMode(btn.dataset.pmode)));
$('#npCloseBtn')?.addEventListener('click', () => { $('#newProjectOverlay').hidden = true; });
$('#newProjectOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) $('#newProjectOverlay').hidden = true;
});

$('#newProjectForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawName = $('#npNameInput').value.trim() || 'My App';
  const source = $('#newProjectForm').querySelector('input[name="npSource"]:checked')?.value || 'website';
  const pkg = suggestPackageName(rawName);
  const draft = {
    id: makeProjectSlug(`${rawName}-${Date.now().toString(36).slice(-4)}`),
    appName: rawName.slice(0, 40),
    packageName: pkg,
    versionName: '1.0.0',
    versionCode: 1,
    minSdk: 24,
    source,
    repoConfigMode: 'custom',
    url: '',
    html: source === 'html' ? HTML_STARTER_TEMPLATES.bio : '',
    outputFormat: 'apk',
    buildVariant: 'release',
    permissions: { ...DEFAULT_PERMISSIONS },
    themeColor: '#2563eb',
    splashEnabled: true,
    splashBgColor: '#2563eb',
    pullToRefresh: true,
    fullscreen: false,
    pinchZoom: true,
    exitConfirm: true,
    cleanUserAgent: false,
    r8Shrink: false,
    abiSplit: false,
    encryptAssets: false,
    orientation: 'auto',
    externalLinks: 'in_app',
    offlineMode: 'card',
    allowedDomains: [],
    bottomNavStyle: 'classic',
    bridgeEnabled: true,
    appLock: 'none',
    bottomNav: [],
    iconBgColor: '#2563eb',
    iconPadding: 10,
    iconShape: 'squircle',
    isDraft: true,
    updatedAt: new Date().toISOString(),
  };
  $('#newProjectOverlay').hidden = true;
  await persistDraftToRepo(draft);
  openProjectWorkspace(draft, 'source');
});

/* Workspace navigation & actions */
$('#backToProjectsBtn')?.addEventListener('click', () => showProjectsHome(true));
$('#wsCloneBtn')?.addEventListener('click', () => {
  if (app.activeProject) duplicateProject(snapshotFormAsDraft(app.activeProject));
});
$$('.ws-subtab').forEach((btn) => btn.addEventListener('click', () => showWorkspaceSubtab(btn.dataset.ws)));
$$('#kitSubtabs .ksub-btn').forEach((btn) => btn.addEventListener('click', () => showKitSubtab(btn.dataset.kit)));

$('#repoSyncRebuildBtn')?.addEventListener('click', () => {
  if (!app.activeProject) return;
  const nextCode = (Number(app.activeProject.versionCode) || 1) + 1;
  $('#versionCode').value = String(nextCode);
  $('#versionName').value = bumpVersionName($('#versionName').value);
  $('#repoSyncBanner').hidden = true;
  $('#buildSubmit').click();
});

$$('[data-tpl]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.tpl;
    if (HTML_STARTER_TEMPLATES[key]) {
      $('#htmlInput').value = HTML_STARTER_TEMPLATES[key];
      setPreviewMode('app');
      updatePhonePreview();
    }
  });
});

$('#openHtmlEditorBtn')?.addEventListener('click', openHtmlStudioModal);
$('#htmlEditorCloseBtn')?.addEventListener('click', () => closeHtmlStudioModal(false));
$('#htmlEditorOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeHtmlStudioModal(false);
});
$('#htmlStudioInput')?.addEventListener('input', () => {
  clearTimeout(openHtmlStudioModal.timer);
  openHtmlStudioModal.timer = setTimeout(() => {
    renderBlobIntoFrame($('#htmlStudioFrame'), 'studioBlobUrl', $('#htmlStudioInput').value);
  }, 180);
});
$('#htmlEditorRefreshBtn')?.addEventListener('click', () => {
  renderBlobIntoFrame($('#htmlStudioFrame'), 'studioBlobUrl', $('#htmlStudioInput')?.value || '');
});
$('#htmlEditorApplyBtn')?.addEventListener('click', () => {
  closeHtmlStudioModal(true);
  setPreviewMode('app');
});

$('#addNavTabBtn')?.addEventListener('click', () => addBottomNavRow());

$$('#buildForm input[name="source"]').forEach((r) => r.addEventListener('change', syncSource));
$$('#buildForm input[name="repoConfigMode"]').forEach((r) => r.addEventListener('change', syncRepoConfigMode));
$$('#buildForm input[name="signingMode"]').forEach((r) => r.addEventListener('change', syncSigning));
$('#cancelUpdateBtn').addEventListener('click', clearUpdateMode);

$('#iconInput')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    app.loadedIconImg = await loadIconBitmapFromFile(file);
    refreshIconPreviews();
  } catch (err) {
    notify(errorText(err), true);
  }
});

['#appName', '#urlInput', '#htmlInput', '#themeColor', '#splashBgColor', '#splashBox', '#iconBgColor', '#iconPadding', '#iconShape', '#bottomNavStyleSelect']
  .forEach((sel) => $(sel)?.addEventListener('input', updatePhonePreview));

$('#repoSelect').addEventListener('change', (e) => {
  if (e.target.value) $('#repoUrlInput').value = '';
  onRepoChange(e.target.value).catch((err) => notify(errorText(err), true));
});
$('#repoUrlInput').addEventListener('change', (e) => {
  const parsed = parseGithubRepoRef(e.target.value);
  if (parsed) {
    $('#repoSelect').value = '';
    onRepoChange(parsed).catch((err) => notify(errorText(err), true));
  }
});
$('#branchSelect').addEventListener('change', (e) => onBranchChange(activeGithubRepo(), e.target.value).catch((err) => notify(errorText(err), true)));

$('#packageName').addEventListener('input', () => {
  $('#packageName').dataset.touched = $('#packageName').value.trim() ? '1' : '';
});
$('#appName').addEventListener('input', () => {
  const pkg = $('#packageName');
  if (!pkg.dataset.touched && !pkg.readOnly) {
    const val = $('#appName').value.trim();
    pkg.value = val ? suggestPackageName(val) : '';
  }
});

$('#saveDraftBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  setBusy(btn, true);
  try {
    const draft = snapshotFormAsDraft(app.activeProject);
    draft.isDraft = app.activeProject?.isDraft ?? true;
    await persistDraftToRepo(draft);
    app.activeProject = draft;
    $('#wsProjectTitle').textContent = draft.appName || draft.packageName || 'Project';
    notify(t('draftSaved'));
  } finally {
    setBusy(btn, false);
  }
});

$('#openAuditBtn')?.addEventListener('click', () => {
  showWorkspaceSubtab('kit', 'export');
});

$('#buildForm').addEventListener('input', (e) => {
  e.target?.classList?.remove('field-invalid');
});
$('#buildForm').addEventListener('change', (e) => {
  e.target?.classList?.remove('field-invalid');
});

$('#buildForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }
  if (app.accountStatus === 'pending') {
    showStatusGate('pending');
    return;
  }
  if (app.accountStatus === 'suspended') {
    showStatusGate('suspended');
    return;
  }
  if (app.demoMode) {
    notify(t('demoCloudNotice'));
    return;
  }
  if (!(await requireVerifiedEmail({ operation: 'start Android APK/AAB build' }))) {
    return;
  }
  if (!app.gh || !app.token) {
    notify('GitHub access token required to run cloud builds. Authorize GitHub OAuth or add a Classic Token in Settings.', true);
    showPanel('settings');
    return;
  }
  if (!canWriteTargetRepo() || !hasGhCap('dispatchWorkflow')) {
    const missing = [];
    if (!canWriteTargetRepo()) missing.push(app.repoIsPrivate ? 'repo' : 'public_repo');
    if (!hasGhCap('dispatchWorkflow')) missing.push('workflow');
    notify(`Missing GitHub OAuth scope(s): ${missing.join(', ')}. Authorize in Settings to upload code and trigger builds.`, true);
    showPanel('settings');
    return;
  }
  const err = $('#buildError');
  err.textContent = '';
  $$('.field-invalid').forEach((el) => el.classList.remove('field-invalid'));
  const btn = $('#buildSubmit');
  setBusy(btn, true);
  try {
    const v = await collectValues(e.target);
    showPushModal(0.06, t('pushPreparing'));
    if (!app.repoVerified) {
      const wantPrivate = app.repoIsPrivate && hasGhCap('createPrivateRepo');
      const info = await resolveOrCreateWorkspaceRepo(app.gh, app.user, wantPrivate, true);
      app.repo = info.full_name;
      app.repoIsPrivate = info.private !== false;
      app.branch = info.default_branch || 'main';
      app.repoVerified = true;
    }
    await ensureWorkflowInstalled();
    const { id, runLabel } = await startBuild(v);
    await new Promise((r) => setTimeout(r, 260));
    hidePushModal();
    clearUpdateMode();
    notify(t('buildStarted'));
    showWorkspaceSubtab('kit', 'releases');
    await refreshHistory();
    watchBuild(id, runLabel);
  } catch (error) {
    hidePushModal();
    const msg = errorText(error);
    err.textContent = msg;
    notify(msg, true);
    if (error instanceof FieldValidationError && error.fieldSelector) {
      const targetEl = $(error.fieldSelector);
      const pane = targetEl?.closest('.ws-step-pane');
      if (pane?.dataset?.wspane) showWorkspaceSubtab(pane.dataset.wspane);
      if (targetEl) {
        targetEl.classList.add('field-invalid');
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => targetEl.focus?.(), 160);
      }
    } else {
      err.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  } finally {
    hidePushModal();
    setBusy(btn, false);
  }
});

/* Play Store Kit, Developer Verification, Export ZIP/JSON, Badge & Audit */
$('#featureTaglineInput')?.addEventListener('input', () => refreshStoreKitTools());
$('#privacyEmailInput')?.addEventListener('input', () => refreshStoreKitTools());
$('#devSha256Input')?.addEventListener('input', () => refreshStoreKitTools());
$('#badgeRepoInput')?.addEventListener('input', () => refreshBadgeGenerator());
$('#auditRefreshBtn')?.addEventListener('click', () => renderAuditChecklist());

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#kitExportIconBtn')?.addEventListener('click', async () => {
  const { bytes } = await renderAdaptiveIconPngBytes(512);
  downloadBlob(new Blob([bytes], { type: 'image/png' }), `${safePkgSlug($('#packageName').value || 'app')}-icon-512.png`);
});

$('#kitExportFeatureBtn')?.addEventListener('click', async () => {
  await refreshStoreKitTools();
  const fc = $('#featureCanvas');
  const blob = await new Promise((r) => fc.toBlob(r, 'image/png'));
  if (blob) downloadBlob(blob, `${safePkgSlug($('#packageName').value || 'app')}-feature-1024x500.png`);
});

$('#copyPolicyMdBtn')?.addEventListener('click', async () => {
  const proj = snapshotFormAsDraft(app.activeProject);
  const { md } = generatePrivacyPolicy({
    appName: proj.appName,
    packageName: proj.packageName,
    contactEmail: $('#privacyEmailInput')?.value?.trim() || 'support@example.com',
    permissions: proj.permissions,
    admobAppId: proj.admobAppId,
    hasFirebase: Boolean(app.activeProject?.hasFirebase),
  });
  if (await copyText(md)) notify(t('ksCopied'));
});

$('#copyPolicyHtmlBtn')?.addEventListener('click', async () => {
  const proj = snapshotFormAsDraft(app.activeProject);
  const { html } = generatePrivacyPolicy({
    appName: proj.appName,
    packageName: proj.packageName,
    contactEmail: $('#privacyEmailInput')?.value?.trim() || 'support@example.com',
    permissions: proj.permissions,
    admobAppId: proj.admobAppId,
    hasFirebase: Boolean(app.activeProject?.hasFirebase),
  });
  if (await copyText(html)) notify(t('ksCopied'));
});

$('#downloadPolicyBtn')?.addEventListener('click', () => {
  const proj = snapshotFormAsDraft(app.activeProject);
  const { html } = generatePrivacyPolicy({
    appName: proj.appName,
    packageName: proj.packageName,
    contactEmail: $('#privacyEmailInput')?.value?.trim() || 'support@example.com',
    permissions: proj.permissions,
    admobAppId: proj.admobAppId,
    hasFirebase: Boolean(app.activeProject?.hasFirebase),
  });
  downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), 'privacy-policy.html');
});

$('#copyAssetLinksBtn')?.addEventListener('click', async () => {
  const val = $('#assetLinksOutput')?.value || '';
  if (val && await copyText(val)) notify(t('ksCopied'));
});
$('#dlAssetLinksBtn')?.addEventListener('click', () => {
  const val = $('#assetLinksOutput')?.value || '';
  if (val) downloadBlob(new Blob([val], { type: 'application/json;charset=utf-8' }), 'assetlinks.json');
});
$('#copyAppAdsBtn')?.addEventListener('click', async () => {
  const val = $('#appAdsOutput')?.value || '';
  if (val && await copyText(val)) notify(t('ksCopied'));
});
$('#dlAppAdsBtn')?.addEventListener('click', () => {
  const val = $('#appAdsOutput')?.value || '';
  if (val) downloadBlob(new Blob([val], { type: 'text/plain;charset=utf-8' }), 'app-ads.txt');
});

$('#exportStudioZipBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (!(await requireVerifiedEmail({ operation: 'export Android Studio .zip', allowDemo: true }))) {
    return;
  }
  setBusy(btn, true);
  try {
    const draft = snapshotFormAsDraft(app.activeProject);
    const pkg = isValidPackageName(draft.packageName) ? draft.packageName : suggestPackageName(draft.appName || 'App');
    const webFiles = new Map();
    if (draft.source === 'html' && draft.html?.trim()) {
      webFiles.set('index.html', ENC.encode(draft.html));
    }
    let iconBytes = null;
    if (app.loadedIconImg) {
      const res = await renderAdaptiveIconPngBytes(512).catch(() => null);
      if (res?.bytes) iconBytes = res.bytes;
    }
    const projectFiles = generateProject(
      {
        appName: draft.appName || 'My App',
        packageName: pkg,
        versionName: VERSION_RE.test(draft.versionName || '') ? draft.versionName : '1.0.0',
        versionCode: draft.versionCode || 1,
        minSdk: ALLOWED_MIN_SDK.includes(draft.minSdk) ? draft.minSdk : 24,
        startUrl: draft.source === 'website' && isValidWebsiteUrl(draft.url) ? draft.url : null,
        icon: iconBytes,
        permissions: draft.permissions,
        themeColor: draft.themeColor,
        splashEnabled: draft.splashEnabled,
        splashBgColor: draft.splashBgColor,
        fullscreen: draft.fullscreen,
        pullToRefresh: draft.pullToRefresh,
        pinchZoom: draft.pinchZoom,
        exitConfirm: draft.exitConfirm,
        orientation: draft.orientation,
        externalLinks: draft.externalLinks,
        allowedDomains: draft.allowedDomains,
        offlineMode: draft.offlineMode,
        offlineMessage: draft.offlineMessage,
        bottomNavStyle: draft.bottomNavStyle,
        bottomNav: draft.bottomNav,
        bridgeEnabled: draft.bridgeEnabled,
        appLock: draft.appLock,
        deepLinkScheme: draft.deepLinkScheme,
        deepLinkHost: draft.deepLinkHost,
        updateFeedUrl: draft.updateFeedUrl,
        remoteConfigUrl: draft.remoteConfigUrl,
        otaBundleUrl: draft.otaBundleUrl,
        customCss: draft.customCss,
        customJs: draft.customJs,
        cleanUserAgent: draft.cleanUserAgent,
        r8Shrink: draft.r8Shrink,
        abiSplit: draft.abiSplit,
        encryptAssets: Boolean(draft.encryptAssets),
        admobAppId: ADMOB_APP_RE.test(draft.admobAppId || '') ? draft.admobAppId : '',
        admobBannerId: ADMOB_UNIT_RE.test(draft.admobBannerId || '') ? draft.admobBannerId : '',
        admobInterstitialId: ADMOB_UNIT_RE.test(draft.admobInterstitialId || '') ? draft.admobInterstitialId : '',
      },
      webFiles,
    );
    const finalProjectFiles = draft.encryptAssets ? await sealProjectAssets(projectFiles) : projectFiles;
    const zipBytes = buildZipArchive(finalProjectFiles);
    const slug = makeProjectSlug(draft.appName || pkg || 'android-app');
    downloadBlob(new Blob([zipBytes], { type: 'application/zip' }), `${slug}-android-studio.zip`);
    notify(t('zipExportedNotice'));
  } catch (err) {
    notify(errorText(err), true);
  } finally {
    setBusy(btn, false);
  }
});

$('#exportProjectJsonBtn')?.addEventListener('click', async () => {
  if (!(await requireVerifiedEmail({ operation: 'export project config backup', allowDemo: true }))) {
    return;
  }
  const draft = snapshotFormAsDraft(app.activeProject);
  const clean = {
    ...draft,
    keystoreBytes: undefined,
    keystorePass: undefined,
    keyPass: undefined,
    archiveFile: undefined,
  };
  const slug = makeProjectSlug(draft.appName || draft.packageName || 'project');
  downloadBlob(
    new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json;charset=utf-8' }),
    `${slug}-bdtool.json`,
  );
});

$('#copyBadgeMdBtn')?.addEventListener('click', async () => {
  const repoVal = $('#badgeRepoInput')?.value?.trim() || 'owner/repo';
  const panelUrl = window.location.href.split('?')[0];
  const { markdown } = generateGhbuilderBadgeMarkdown({ repo: repoVal, panelUrl });
  $('#badgeOutput').value = markdown;
  if (await copyText(markdown)) notify(t('ksCopied'));
});

$('#copyBadgeHtmlBtn')?.addEventListener('click', async () => {
  const repoVal = $('#badgeRepoInput')?.value?.trim() || 'owner/repo';
  const panelUrl = window.location.href.split('?')[0];
  const { html } = generateGhbuilderBadgeMarkdown({ repo: repoVal, panelUrl });
  $('#badgeOutput').value = html;
  if (await copyText(html)) notify(t('ksCopied'));
});

$('#createPublicRepoBtn')?.addEventListener('click', async (e) => {
  if (app.demoMode || !app.gh || !app.user) return notify(t('demoCloudNotice'), true);
  if (!(await requireVerifiedEmail({ operation: 'create a GitHub repository' }))) return;
  const nameRaw = ($('#pubRepoNameInput')?.value || '').trim();
  const repoSlug = makeProjectSlug(nameRaw || 'my-android-app');
  if (!nameRaw || !/^[A-Za-z0-9._-]{1,80}$/.test(repoSlug)) {
    return notify(t('pubRepoInvalidName'), true);
  }
  const visVal = $('#pubRepoVisSelect')?.value || 'public';
  const isPrivate = visVal === 'private';
  if (isPrivate && !hasGhCap('createPrivateRepo')) {
    notify('Creating a private repository requires "repo" scope. Authorize Private + Actions in Settings.', true);
    return;
  }
  if (!isPrivate && !hasGhCap('createPublicRepo')) {
    notify('Creating a public repository requires "public_repo" or "repo" scope. Authorize Public + Actions in Settings.', true);
    return;
  }
  if (!hasGhCap('dispatchWorkflow')) {
    notify('Pushing GitHub Actions workflows requires "workflow" scope. Authorize in Settings.', true);
    return;
  }
  const description = ($('#pubRepoDescInput')?.value || '').trim();
  const btn = e.currentTarget;
  const resultBox = $('#pubRepoResult');
  if (resultBox) {
    resultBox.hidden = true;
    resultBox.replaceChildren();
  }
  setBusy(btn, true);
  try {
    const targetFull = `${app.user.login}/${repoSlug}`;
    const existing = await app.gh.getRepo(targetFull);
    if (existing) {
      throw new Error(t('pubRepoExists', { repo: targetFull }));
    }
    const created = await app.gh.createRepo(repoSlug, {
      isPrivate,
      description: description || 'Android app built with BDTOOL Action',
    });
    const draft = snapshotFormAsDraft(app.activeProject);
    const pkg = isValidPackageName(draft.packageName) ? draft.packageName : suggestPackageName(draft.appName || repoSlug);
    const panelUrl = window.location.href.split('?')[0];
    let iconBytes = null;
    if (app.loadedIconImg) {
      const res = await renderAdaptiveIconPngBytes(512).catch(() => null);
      if (res?.bytes) iconBytes = res.bytes;
    }
    const bundle = generatePublicRepoBundle({
      repoFullName: created.full_name,
      appName: draft.appName || repoSlug,
      packageName: pkg,
      versionName: VERSION_RE.test(draft.versionName || '') ? draft.versionName : '1.0.0',
      versionCode: draft.versionCode || 1,
      minSdk: ALLOWED_MIN_SDK.includes(draft.minSdk) ? draft.minSdk : 24,
      startUrl: draft.source === 'website' && isValidWebsiteUrl(draft.url) ? draft.url : '',
      html: draft.source === 'html' ? draft.html : '',
      icon: iconBytes,
      permissions: draft.permissions,
      themeColor: draft.themeColor,
      splashEnabled: draft.splashEnabled,
      splashBgColor: draft.splashBgColor,
      fullscreen: draft.fullscreen,
      pullToRefresh: draft.pullToRefresh,
      pinchZoom: draft.pinchZoom,
      exitConfirm: draft.exitConfirm,
      orientation: draft.orientation,
      externalLinks: draft.externalLinks,
      allowedDomains: draft.allowedDomains,
      offlineMode: draft.offlineMode,
      offlineMessage: draft.offlineMessage,
      bottomNavStyle: draft.bottomNavStyle,
      bottomNav: draft.bottomNav,
      bridgeEnabled: draft.bridgeEnabled,
      appLock: draft.appLock,
      deepLinkScheme: draft.deepLinkScheme,
      deepLinkHost: draft.deepLinkHost,
      updateFeedUrl: draft.updateFeedUrl,
      remoteConfigUrl: draft.remoteConfigUrl,
      otaBundleUrl: draft.otaBundleUrl,
      customCss: draft.customCss,
      customJs: draft.customJs,
      cleanUserAgent: draft.cleanUserAgent,
      r8Shrink: draft.r8Shrink,
      abiSplit: draft.abiSplit,
      encryptAssets: Boolean(draft.encryptAssets),
      admobAppId: ADMOB_APP_RE.test(draft.admobAppId || '') ? draft.admobAppId : '',
      admobBannerId: ADMOB_UNIT_RE.test(draft.admobBannerId || '') ? draft.admobBannerId : '',
      admobInterstitialId: ADMOB_UNIT_RE.test(draft.admobInterstitialId || '') ? draft.admobInterstitialId : '',
      outputFormat: draft.outputFormat,
      buildVariant: draft.buildVariant,
      description,
      panelUrl,
    });
    const add = new Map();
    for (const [path, content] of bundle.files) {
      add.set(path, content instanceof Uint8Array ? content : ENC.encode(String(content)));
    }
    await app.gh.commitFiles(created.full_name, created.default_branch || 'main', {
      add,
      message: 'Add BDTOOL Android project, README badge & GitHub Actions workflow',
    });

    if ($('#badgeRepoInput')) $('#badgeRepoInput').value = created.full_name;
    refreshBadgeGenerator();

    if (resultBox) {
      const msg = document.createElement('strong');
      msg.textContent = t('pubRepoSuccess', { repo: created.full_name });
      const links = document.createElement('div');
      links.className = 'pub-repo-links';

      const repoHref = `https://github.com/${created.full_name}`;
      if (SAFE_LINK.test(repoHref)) {
        const repoLink = document.createElement('a');
        repoLink.className = 'btn btn-outline btn-sm';
        repoLink.href = repoHref;
        repoLink.target = '_blank';
        repoLink.rel = 'noopener noreferrer';
        repoLink.textContent = created.full_name;
        links.appendChild(repoLink);

        const actionsLink = document.createElement('a');
        actionsLink.className = 'btn btn-primary btn-sm';
        actionsLink.href = `${repoHref}/actions`;
        actionsLink.target = '_blank';
        actionsLink.rel = 'noopener noreferrer';
        actionsLink.textContent = 'GitHub Actions →';
        links.appendChild(actionsLink);
      }
      resultBox.append(msg, links);
      resultBox.hidden = false;
    }
    notify(t('pubRepoSuccess', { repo: created.full_name }));
  } catch (err) {
    notify(setupErrorText(err), true);
  } finally {
    setBusy(btn, false);
  }
});

$('#wsKeystoreBtn')?.addEventListener('click', () => {
  if (app.activeProject) openKeystoreModal(app.activeProject);
});
$('#wsRenamePkgBtn')?.addEventListener('click', () => {
  if (app.activeProject) enterRepackageMode(app.activeProject);
});

$('#refreshApps').addEventListener('click', () => refreshApps().catch((e) => notify(errorText(e), true)));
$('#refreshHistory').addEventListener('click', () => refreshHistory().catch((e) => notify(errorText(e), true)));

/* QR, Keystore, HTML Studio & Archive confirmation modals */
$('#confirmArchiveCloseBtn')?.addEventListener('click', closeArchiveConfirmModal);
$('#confirmArchiveCancelBtn')?.addEventListener('click', closeArchiveConfirmModal);
$('#confirmArchiveOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeArchiveConfirmModal();
});
$('#confirmArchiveBtn')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const target = app.pendingArchiveTarget;
  if (!target) {
    closeArchiveConfirmModal();
    return;
  }
  setBusy(btn, true);
  try {
    await archiveProject(target);
  } finally {
    setBusy(btn, false);
  }
});

$('#qrCloseBtn')?.addEventListener('click', closeQrModal);
$('#qrOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeQrModal();
});

$('#dlCloseBtn')?.addEventListener('click', closeDownloadModal);
$('#downloadOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeDownloadModal();
});
$('#dlDirectBtn')?.addEventListener('click', () => {
  closeDownloadModal();
});
$('#dlApiBtn')?.addEventListener('click', async () => {
  const dl = app.activeDownload;
  const btn = $('#dlApiBtn');
  const errEl = $('#dlModalError');
  if (!dl || !btn || !app.gh?.downloadReleaseAsset) return;
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
  setBusy(btn, true, t('downloadingFile'));
  try {
    const blob = await app.gh.downloadReleaseAsset(dl.apiUrl, dl.blobUrl);
    downloadBlob(blob, dl.filename);
    closeDownloadModal();
  } catch (err) {
    const msg = (err instanceof GitHubError && err.message === 'CORS_ASSET_BLOCKED')
      ? t('dlApiOldBuildError')
      : errorText(err);
    if (errEl) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    notify(msg, true);
  } finally {
    setBusy(btn, false);
  }
});

$('#ksCloseBtn')?.addEventListener('click', closeKeystoreModal);
$('#keystoreOverlay')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeKeystoreModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#htmlEditorOverlay')?.hidden) closeHtmlStudioModal(false);
    if (!$('#confirmArchiveOverlay')?.hidden) closeArchiveConfirmModal();
    if (!$('#keystoreOverlay')?.hidden) closeKeystoreModal();
    if (!$('#qrOverlay')?.hidden) closeQrModal();
    if (!$('#downloadOverlay')?.hidden) closeDownloadModal();
    if (!$('#newProjectOverlay')?.hidden) $('#newProjectOverlay').hidden = true;
    closeMobilePreview();
  }
});
$('#ksDownloadBtn')?.addEventListener('click', () => {
  if (!app.activeKeystore?.bytes) return;
  downloadBlob(new Blob([app.activeKeystore.bytes], { type: 'application/octet-stream' }), `${app.activeKeystore.safePkg}.jks`);
});
$$('[data-ks-toggle]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = $(`#${btn.dataset.ksToggle}`);
    if (!target) return;
    const shown = target.dataset.shown === '1';
    target.dataset.shown = shown ? '0' : '1';
    target.textContent = shown ? '••••••••' : (target.dataset.value || '—');
    btn.textContent = shown ? t('ksShow') : t('ksHide');
  });
});
$$('[data-ks-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const field = btn.dataset.ksCopy;
    const val = app.activeKeystore?.[field] || '';
    if (!val) return;
    if (await copyText(val)) notify(t('ksCopied'));
  });
});

/* ============ শুরু ============ */
applyStatic();
scrubLegacySessionTokens();
updateBuildCounterUI(app.totalBuilds);
initFirebaseStats((count) => {
  updateBuildCounterUI(count);
});

async function waitForInitialAuthReady() {
  const clients = await getFirebaseClients();
  if (!clients?.auth || !clients?.authMod?.onAuthStateChanged) return null;
  if (clients.auth.currentUser) return clients.auth.currentUser;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { unsub(); } catch { /* ignore */ }
        resolve(clients.auth.currentUser || null);
      }
    }, 2200);
    const unsub = clients.authMod.onAuthStateChanged(clients.auth, (user) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        try { unsub(); } catch { /* ignore */ }
        resolve(user || null);
      }
    });
  });
}

async function boot() {
  setBootStatus('bootLoading');
  showScreen('boot');

  try {
    const policy = await fetchPublicPolicyAndAnnouncements();
    applySystemPolicyToUI(policy.settings);
    renderAnnouncements(policy.announcements);
    if (Number.isFinite(policy.totalBuilds) && policy.totalBuilds !== null) {
      updateBuildCounterUI(policy.totalBuilds);
    }
  } catch { /* fallback defaults already active */ }

  if (!app.policyUnsub) {
    app.policyUnsub = subscribePublicPolicyAndAnnouncements({
      onSettings: (settings) => applySystemPolicyToUI(settings),
      onAnnouncements: (anns) => renderAnnouncements(anns),
    });
  }

  if (app.systemSettings.maintenanceModeEnabled) {
    showScreen('maintenance');
    return;
  }

  let redirectErrMsg = '';
  try {
    const redirectRes = await completeRedirectOAuthIfPresent();
    if (redirectRes?.error) {
      const err = redirectRes.error;
      clearActiveGitHubCredentials('OAUTH_REDIRECT_FAILED', { clearAllMemory: true });
      if (err instanceof AuthPolicyError && err.code === 'ADMIN_PORTAL_ONLY') {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('admin_only', err.message);
        return;
      }
      if (err instanceof AuthPolicyError && err.code === 'REGISTRATION_DISABLED') {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('reg_closed', err.message);
        return;
      }
      if (err instanceof AuthPolicyError && (err.code === 'ACCOUNT_SUSPENDED' || err.code === 'ACCOUNT_REJECTED')) {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('suspended', err.message);
        return;
      }
      redirectErrMsg = errorText(err);
    } else if (redirectRes && (redirectRes.profile || redirectRes.uid)) {
      applyOAuthSyncSession(redirectRes);
      return;
    }
  } catch { /* ignore */ }

  try {
    await waitForInitialAuthReady();
    const params = new URLSearchParams(window.location.search || '');
    const authParam = (params.get('auth') || '').toLowerCase();
    const isVerifyRoute = authParam === 'verify-email' || /\/verify-email\/?$/i.test(window.location.pathname || '');

    if (isVerifyRoute) {
      await handleVerifyStatusRefresh();
      return;
    }

    const sessionSync = await syncFirebaseSessionIfSignedIn();
    if (sessionSync?.sessionExpired) {
      clearActiveGitHubCredentials('SESSION_EXPIRED', { clearAllMemory: true });
      showScreen('sessionExpired');
      return;
    }
    if (sessionSync?.error) {
      const err = sessionSync.error;
      clearActiveGitHubCredentials('SESSION_SYNC_FAILED', { clearAllMemory: true });
      if (err instanceof AuthPolicyError && err.code === 'ADMIN_PORTAL_ONLY') {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('admin_only', err.message);
        return;
      }
      if (err instanceof AuthPolicyError && (err.code === 'ACCOUNT_SUSPENDED' || err.code === 'ACCOUNT_REJECTED')) {
        await signOutFirebaseUser().catch(() => {});
        showStatusGate('suspended', err.message);
        return;
      }
    } else if (
      (sessionSync?.authMethod === 'github_oauth' || sessionSync?.authMethod === 'google' || sessionSync?.authMethod === 'password') &&
      (sessionSync?.profile || sessionSync?.uid)
    ) {
      if (applyOAuthSyncSession(sessionSync)) return;
      return;
    }
  } catch { /* ignore */ }

  // Classic Tokens are strictly memory-only across full page reloads.
  readSession();
  if (redirectErrMsg && $('#oauthError')) {
    $('#oauthError').textContent = redirectErrMsg;
  }
  const sp = new URLSearchParams(window.location.search || '');
  const authMode = (sp.get('auth') || '').toLowerCase();
  if (authMode === 'register' && app.systemSettings.registrationEnabled !== false) {
    showScreen('register');
  } else if (authMode === 'login') {
    showScreen('login');
  } else if (authMode === 'forgot') {
    showScreen('forgotPassword');
  } else if (authMode === 'reset-complete' || sp.get('mode') === 'resetPassword') {
    showScreen('resetComplete');
  } else {
    showScreen(redirectErrMsg ? 'login' : 'website');
  }
}

boot();

