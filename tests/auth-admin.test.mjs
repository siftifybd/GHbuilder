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
import { normalizeSystemSettings, redactSecrets, validateFirebaseConfig } from '../js/firebase-config.js?v=17';
globalThis.__BDTOOL_ADMIN_NO_AUTO_INIT__ = true;
const {
  ADMIN_AUTH_STATES,
  adminState,
  classifyAdminError,
  initAdminApp,
  logoutAdmin,
  verifyAndEnterAdmin,
} = await import('../js/admin.js?v=17');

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

/**
 * Lightweight DOM + Firebase Auth/RTDB harness for exercising real js/admin.js
 * state machine, verification, error classification, dashboard rendering, and logout.
 */
function makeMockElement(id = '', tagName = 'div') {
  const listeners = new Map();
  const children = [];
  const classSet = new Set();
  const el = {
    id,
    tagName: tagName.toUpperCase(),
    hidden: false,
    disabled: false,
    value: '',
    checked: false,
    type: 'text',
    textContent: '',
    dataset: {},
    attributes: {},
    classList: {
      toggle(cls, force) {
        if (force === undefined) {
          if (classSet.has(cls)) classSet.delete(cls);
          else classSet.add(cls);
        } else if (force) classSet.add(cls);
        else classSet.delete(cls);
      },
      contains: (cls) => classSet.has(cls),
    },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    append(...nodes) { children.push(...nodes); },
    appendChild(node) { children.push(node); return node; },
    replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
    get children() { return children; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async trigger(type, extra = {}) {
      const event = {
        type,
        target: el,
        currentTarget: el,
        preventDefault() {},
        ...extra,
      };
      for (const fn of listeners.get(type) || []) {
        await fn(event);
      }
    },
  };
  return el;
}

function createAdminMockDom() {
  const ids = [
    'adminThemeToggle', 'adminSessionBox', 'adminRoleBadge', 'adminIdentityChip', 'adminLogoutBtn',
    'adminBootSection', 'adminBootTitle', 'adminBootMessage', 'adminLoginSection',
    'adminGoogleBtn', 'adminEmailForm', 'adminEmailInput', 'adminPasswordInput', 'adminPassVisBtn',
    'adminLoginError', 'adminVerifyEmailBtn', 'adminEmailSubmitBtn', 'toggleBootstrapBtn', 'adminBootstrapGuide',
    'adminDashboardSection', 'navAdminsTab', 'adminRefreshAllBtn',
    'statTotalUsers', 'statActiveUsers', 'statPendingUsers', 'statSuspendedUsers', 'statTotalProjects', 'statTotalBuilds', 'statBuildsBreakdown',
    'overviewSwitchesList', 'overviewRecentLogs',
    'swGoogleLogin', 'swGithubOAuth', 'swClassicToken', 'swRegistration', 'swManualApproval', 'swMaintenance', 'cfgMaintenanceMsg',
    'settingsSuperOnlyHint', 'saveSettingsBtn', 'settingsSavedBadge', 'adminSettingsForm',
    'userSearchInput', 'userStatusFilter', 'usersTableBody', 'usersEmptyHint',
    'addAdminForm', 'newAdminEmail', 'newAdminUid', 'newAdminName', 'newAdminRole', 'addAdminSubmitBtn', 'adminsTableBody',
    'githubStatusGrid', 'buildStatusFilter', 'buildsTableBody', 'buildsEmptyHint',
    'logsTableBody', 'logsEmptyHint',
    'announcementForm', 'annEditId', 'annTitleInput', 'annSeveritySelect', 'annMessageInput', 'annFormHeading', 'annSubmitBtn', 'annCancelEditBtn', 'announcementsList',
    'userDetailOverlay', 'userDetailTitle', 'userDetailMeta', 'userDetailBody', 'userDetailCloseBtn',
    'adminNotice',
  ];
  const byId = new Map();
  for (const id of ids) byId.set(id, makeMockElement(id));
  byId.get('adminBootSection').hidden = true;
  byId.get('adminDashboardSection').hidden = true;
  byId.get('adminSessionBox').hidden = true;
  byId.get('adminLoginError').hidden = true;
  byId.get('adminVerifyEmailBtn').hidden = true;
  byId.get('navAdminsTab').hidden = true;
  byId.get('userStatusFilter').value = 'all';
  byId.get('buildStatusFilter').value = 'all';

  const navBtns = ['overview', 'settings', 'users', 'admins', 'github', 'builds', 'logs', 'announcements'].map((tab) => {
    const b = makeMockElement(`nav_${tab}`, 'button');
    b.dataset.admintab = tab;
    return b;
  });
  const panes = ['overview', 'settings', 'users', 'admins', 'github', 'builds', 'logs', 'announcements'].map((tab) => {
    const p = makeMockElement(`pane_${tab}`, 'div');
    p.dataset.adminpane = tab;
    return p;
  });

  return {
    byId,
    navBtns,
    panes,
    documentElement: makeMockElement('html', 'html'),
    createElement: (tag) => makeMockElement('', tag),
    querySelector(sel) {
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.admin-nav-btn') return navBtns;
      if (sel === '.admin-pane') return panes;
      return [];
    },
  };
}

function createMockFirebaseEnv({ rtdbData = {}, onGet = null, currentUser = null, redirectResult = null } = {}) {
  const authListeners = new Set();
  const auth = { currentUser };
  const authMod = {
    GoogleAuthProvider: class {
      setCustomParameters() {}
    },
    onAuthStateChanged(_auth, cb) {
      authListeners.add(cb);
      queueMicrotask(() => cb(auth.currentUser));
      return () => authListeners.delete(cb);
    },
    getRedirectResult: async () => redirectResult,
    signInWithPopup: async () => ({ user: auth.currentUser }),
    signInWithRedirect: async () => {},
    signInWithEmailAndPassword: async () => ({ user: auth.currentUser }),
    signOut: async () => {
      auth.currentUser = null;
      for (const cb of authListeners) cb(null);
    },
    sendEmailVerification: async () => {},
  };

  function getPathVal(pathStr) {
    const segs = String(pathStr || '').split('/').filter(Boolean);
    let cur = rtdbData;
    for (const s of segs) {
      if (cur == null || typeof cur !== 'object') {
        cur = undefined;
        break;
      }
      cur = cur[s];
    }
    return cur;
  }

  const db = {};
  const dbMod = {
    ref: (_db, pathStr) => ({ pathStr }),
    get: async ({ pathStr }) => {
      if (typeof onGet === 'function') {
        const custom = await onGet(pathStr);
        if (custom !== undefined) return custom;
      }
      const val = getPathVal(pathStr);
      return {
        exists: () => val !== undefined && val !== null,
        val: () => (val === undefined ? null : structuredClone(val)),
      };
    },
    set: async () => {},
    update: async () => {},
    remove: async () => {},
  };

  return {
    auth,
    authMod,
    db,
    dbMod,
    databaseURL: 'https://golden-ripsaw-449503-c9-default-rtdb.firebaseio.com',
  };
}

function makeMockUser(overrides = {}) {
  return {
    uid: 'uid_super',
    email: 'owner@example.com',
    emailVerified: true,
    displayName: 'Owner Super',
    reload: async () => {},
    getIdToken: async () => 'mock-id-token',
    ...overrides,
  };
}

test('Admin auth scenarios 1-6: Super Admin, Admin, Missing record, Disabled, Unverified email, Invalid role', async () => {
  const baseRtdb = {
    admins: {
      uid_super: { email: 'owner@example.com', role: 'super_admin', status: 'active', createdAt: 1765600000000 },
      uid_admin: { email: 'mod@example.com', role: 'admin', status: 'active', createdAt: 1765600000000 },
      uid_disabled: { email: 'off@example.com', role: 'admin', status: 'disabled', createdAt: 1765600000000 },
      uid_badrole: { email: 'bad@example.com', role: 'moderator', status: 'active', createdAt: 1765600000000 },
    },
    system: { settings: { googleLoginEnabled: true } },
    users: {
      u1: { profile: { email: 'u1@example.com', createdAt: 1765600000000 }, status: { accountStatus: 'active', approvalStatus: 'approved' } },
    },
    builds: {},
    adminLogs: {},
    system_unused: {},
  };

  // 1. Valid Super Admin
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({ rtdbData: baseRtdb });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser({ uid: 'uid_super', email: 'owner@example.com' }), { provider: 'google' });
    assert.equal(res.ok, true);
    assert.equal(adminState.authState, ADMIN_AUTH_STATES.DASHBOARD);
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.equal(doc.byId.get('adminLoginSection').hidden, true);
    assert.equal(doc.byId.get('adminDashboardSection').hidden, false);
    assert.equal(doc.byId.get('adminRoleBadge').textContent, 'SUPER ADMIN');
    assert.equal(doc.byId.get('navAdminsTab').hidden, false);
  }

  // 2. Valid Admin (non-super)
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({ rtdbData: baseRtdb });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser({ uid: 'uid_admin', email: 'mod@example.com' }), { provider: 'password' });
    assert.equal(res.ok, true);
    assert.equal(adminState.authState, ADMIN_AUTH_STATES.DASHBOARD);
    assert.equal(doc.byId.get('adminDashboardSection').hidden, false);
    assert.equal(doc.byId.get('adminRoleBadge').textContent, 'ADMIN');
    assert.equal(doc.byId.get('navAdminsTab').hidden, true);
  }

  // 3. Missing admin record
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({ rtdbData: baseRtdb });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser({ uid: 'uid_unknown', email: 'nobody@example.com' }));
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'ADMIN_RECORD_MISSING');
    assert.equal(adminState.authState, ADMIN_AUTH_STATES.UNAUTHENTICATED);
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.equal(doc.byId.get('adminLoginSection').hidden, false);
    assert.match(doc.byId.get('adminLoginError').textContent, /ADMIN_RECORD_MISSING/);
  }

  // 4. Disabled admin
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({ rtdbData: baseRtdb });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser({ uid: 'uid_disabled', email: 'off@example.com' }));
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'ADMIN_DISABLED');
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.equal(doc.byId.get('adminLoginSection').hidden, false);
    assert.match(doc.byId.get('adminLoginError').textContent, /ADMIN_DISABLED/);
  }

  // 5. Unverified email
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({ rtdbData: baseRtdb });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser({ uid: 'uid_super', email: 'owner@example.com', emailVerified: false }));
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'EMAIL_UNVERIFIED');
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.equal(doc.byId.get('adminVerifyEmailBtn').hidden, false);
    assert.match(doc.byId.get('adminLoginError').textContent, /EMAIL_UNVERIFIED/);
  }

  // 6. Invalid role
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({ rtdbData: baseRtdb });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser({ uid: 'uid_badrole', email: 'bad@example.com' }));
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'INVALID_ROLE');
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.match(doc.byId.get('adminLoginError').textContent, /INVALID_ROLE/);
  }
});

test('Admin auth scenarios 7-8: RTDB PERMISSION_DENIED, Network Timeout, and REST fallback recovery', async () => {
  // 7. RTDB permission denied
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({
      onGet: async (pathStr) => {
        if (pathStr.startsWith('admins/')) {
          throw Object.assign(new Error('Permission denied'), { code: 'PERMISSION_DENIED' });
        }
        return undefined;
      },
    });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser());
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'PERMISSION_DENIED');
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.equal(doc.byId.get('adminLoginSection').hidden, false);
    assert.match(doc.byId.get('adminLoginError').textContent, /PERMISSION_DENIED/);
  }

  // 8a. Network timeout when both SDK and REST fail/unavailable
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({
      onGet: async (pathStr) => {
        if (pathStr.startsWith('admins/')) {
          return new Promise(() => {}); // Never resolves (simulates hung RTDB WebSocket)
        }
        return undefined;
      },
    });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 35, fetchImpl: null, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser(), { timeoutMs: 35, fetchImpl: null });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'NETWORK_TIMEOUT');
    assert.equal(doc.byId.get('adminBootSection').hidden, true);
    assert.equal(doc.byId.get('adminLoginSection').hidden, false);
    assert.match(doc.byId.get('adminLoginError').textContent, /NETWORK_TIMEOUT/);
  }

  // 8b. RTDB SDK hangs (e.g. blocked WebSocket), REST fallback succeeds -> renders Dashboard!
  {
    const doc = createAdminMockDom();
    const env = createMockFirebaseEnv({
      onGet: async (pathStr) => {
        if (pathStr === 'admins/uid_super') {
          return new Promise(() => {}); // Simulate hung SDK socket
        }
        return undefined;
      },
    });
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ email: 'owner@example.com', role: 'super_admin', status: 'active', createdAt: 1765600000000 }),
    });
    await initAdminApp({ doc, getClients: async () => env, timeoutMs: 35, fetchImpl: mockFetch, forceReset: true });
    const res = await verifyAndEnterAdmin(makeMockUser(), { timeoutMs: 35, fetchImpl: mockFetch });
    assert.equal(res.ok, true);
    assert.equal(adminState.authState, ADMIN_AUTH_STATES.DASHBOARD);
    assert.equal(doc.byId.get('adminDashboardSection').hidden, false);
  }
});

test('Admin auth scenarios 9-12: Google login, Email/Password login, Dashboard rendering, and Logout + subsequent login', async () => {
  const rtdbData = {
    admins: {
      uid_google: { email: 'google-admin@example.com', role: 'super_admin', status: 'active', createdAt: 1765600000000 },
      uid_email: { email: 'email-admin@example.com', role: 'admin', status: 'active', createdAt: 1765600000000 },
    },
    system: {
      settings: { googleLoginEnabled: true, githubOAuthEnabled: true, classicTokenEnabled: false, registrationEnabled: true, manualApprovalEnabled: false, maintenanceMode: false },
      publicStats: { totalBuilds: 42 },
      announcements: { a1: { id: 'a1', title: 'Live', message: 'Ready', severity: 'info', active: true, createdAt: 1000 } },
    },
    users: {
      u1: { profile: { email: 'user1@example.com', createdAt: 1000 }, status: { accountStatus: 'active', approvalStatus: 'approved' }, projects: { p1: {} } },
    },
    builds: { b1: { id: 'b1', appName: 'Demo', status: 'completed', conclusion: 'success', createdAt: 2000 } },
    adminLogs: {},
  };

  const doc = createAdminMockDom();
  const env = createMockFirebaseEnv({ rtdbData });
  env.authMod.signInWithPopup = async () => {
    const user = makeMockUser({ uid: 'uid_google', email: 'google-admin@example.com', displayName: 'Google Admin' });
    env.auth.currentUser = user;
    return { user };
  };
  env.authMod.signInWithEmailAndPassword = async (_auth, email) => {
    const user = makeMockUser({ uid: 'uid_email', email, displayName: 'Email Admin' });
    env.auth.currentUser = user;
    return { user };
  };

  await initAdminApp({ doc, getClients: async () => env, timeoutMs: 80, fetchImpl: null, forceReset: true });
  assert.equal(adminState.authState, ADMIN_AUTH_STATES.UNAUTHENTICATED);
  assert.equal(doc.byId.get('adminLoginSection').hidden, false);

  // 9 & 11. Google login -> Dashboard rendered with stats
  await doc.byId.get('adminGoogleBtn').trigger('click');
  assert.equal(adminState.authState, ADMIN_AUTH_STATES.DASHBOARD);
  assert.equal(doc.byId.get('adminBootSection').hidden, true);
  assert.equal(doc.byId.get('adminLoginSection').hidden, true);
  assert.equal(doc.byId.get('adminDashboardSection').hidden, false);
  assert.equal(doc.byId.get('adminSessionBox').hidden, false);
  assert.equal(doc.byId.get('adminIdentityChip').textContent, 'google-admin@example.com');
  assert.equal(doc.byId.get('statTotalUsers').textContent, '1');
  assert.equal(doc.byId.get('statTotalBuilds').textContent, '42');
  assert.equal(doc.byId.get('adminGoogleBtn').disabled, false);

  // 12. Logout -> resets state cleanly, then 10. Email/Password login -> Dashboard rendered
  await logoutAdmin();
  assert.equal(adminState.authState, ADMIN_AUTH_STATES.UNAUTHENTICATED);
  assert.equal(adminState.currentAdmin, null);
  assert.equal(doc.byId.get('adminDashboardSection').hidden, true);
  assert.equal(doc.byId.get('adminLoginSection').hidden, false);

  doc.byId.get('adminEmailInput').value = 'email-admin@example.com';
  doc.byId.get('adminPasswordInput').value = 'correct-horse-battery-staple';
  await doc.byId.get('adminEmailForm').trigger('submit');

  assert.equal(adminState.authState, ADMIN_AUTH_STATES.DASHBOARD);
  assert.equal(doc.byId.get('adminPasswordInput').value, '');
  assert.equal(doc.byId.get('adminDashboardSection').hidden, false);
  assert.equal(doc.byId.get('adminRoleBadge').textContent, 'ADMIN');
  assert.equal(doc.byId.get('adminIdentityChip').textContent, 'email-admin@example.com');
  assert.equal(doc.byId.get('navAdminsTab').hidden, true);
  assert.equal(doc.byId.get('adminEmailSubmitBtn').disabled, false);
});

test('Admin config validation & Firebase config error classification', async () => {
  assert.equal(validateFirebaseConfig(null).ok, false);
  assert.equal(validateFirebaseConfig({ apiKey: 'k', authDomain: 'a', databaseURL: 'http://bad', projectId: 'p' }).ok, false);
  assert.equal(validateFirebaseConfig({ apiKey: 'k', authDomain: 'a', databaseURL: 'https://x.firebaseio.com', projectId: 'p' }).ok, true);

  const cfgErr = classifyAdminError({ code: 'auth/invalid-api-key', message: 'Invalid API key' });
  assert.equal(cfgErr.code, 'FIREBASE_CONFIG_ERROR');

  const doc = createAdminMockDom();
  await initAdminApp({ doc, getClients: async () => null, timeoutMs: 50, fetchImpl: null, forceReset: true });
  assert.equal(adminState.authState, ADMIN_AUTH_STATES.UNAUTHENTICATED);
  assert.equal(doc.byId.get('adminBootSection').hidden, true);
  assert.equal(doc.byId.get('adminLoginSection').hidden, false);
  assert.match(doc.byId.get('adminLoginError').textContent, /FIREBASE_CONFIG_ERROR/);
});

