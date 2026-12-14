import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AuthPolicyError,
  EMAIL_VERIFICATION_CONTINUE_URL,
  changeAccountEmailFirebase,
  changePasswordWithReauthFirebase,
  evaluateEmailGateAccess,
  evaluatePasswordStrength,
  getEmailActionCodeSettings,
  mapFirebaseAuthError,
  maskEmailAddress,
  refreshEmailVerificationStatusFirebase,
  registerWithEmailPasswordFirebase,
  requireVerifiedEmailSession,
  resendVerificationEmailFirebase,
  sendPasswordResetFirebase,
  setAuthPersistencePreference,
  signInWithEmailPasswordFirebase,
  syncFirebaseSessionIfSignedIn,
  updateDisplayNameFirebase,
  validateEmailFormat,
} from '../js/firebase-auth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules;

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

function makeRuleHarness(initialData = {}) {
  const state = structuredClone(initialData);

  function evalExpr(expr, ctx) {
    const jsExpr = expr.replace(/\.contains\(/g, '.includes(');
    const fn = new Function('auth', 'root', 'data', 'newData', '$uid', `return (${jsExpr});`);
    return Boolean(fn(ctx.auth, ctx.root, ctx.data, ctx.newData, ctx.params.$uid));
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
      const err = new Error(`PERMISSION_DENIED: ${pathStr}`);
      err.code = 'PERMISSION_DENIED';
      throw err;
    }

    const leaf = chain[chain.length - 1]?.node;
    if (leaf && typeof leaf['.validate'] === 'string') {
      const dataSnap = makeRtdbSnap(state, segs);
      const newDataSnap = makeRtdbSnap({ val: value }, ['val']);
      if (!evalExpr(leaf['.validate'], { auth, root: rootSnap, data: dataSnap, newData: newDataSnap, params })) {
        const err = new Error(`VALIDATION_FAILED: ${pathStr}`);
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
    else target[last] = structuredClone(value);
  }

  return { state, write };
}

function createMockFirebaseEnv({
  initialDb = {},
  initialUser = null,
  settings = {
    googleLoginEnabled: true,
    githubOAuthEnabled: true,
    classicTokenEnabled: true,
    registrationEnabled: true,
    manualApprovalEnabled: false,
    maintenanceMode: false,
  },
  overrides = {},
} = {}) {
  const dbStore = structuredClone({
    system: { settings },
    users: {},
    admins: {},
    approvals: {},
    ...initialDb,
  });

  const calls = {
    persistence: [],
    sendEmailVerification: [],
    sendPasswordResetEmail: [],
    verifyBeforeUpdateEmail: [],
    updateProfile: [],
    updatePassword: [],
    reauth: [],
    signOut: 0,
    reload: 0,
  };

  function getPath(pathStr) {
    const segs = String(pathStr || '').split('/').filter(Boolean);
    let cur = dbStore;
    for (const s of segs) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[s];
    }
    return cur;
  }

  function setPath(pathStr, val) {
    const segs = String(pathStr || '').split('/').filter(Boolean);
    let cur = dbStore;
    for (let i = 0; i < segs.length - 1; i += 1) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    if (val === null) delete cur[segs[segs.length - 1]];
    else cur[segs[segs.length - 1]] = structuredClone(val);
  }

  const auth = {
    currentUser: initialUser,
  };

  const authMod = {
    browserLocalPersistence: { type: 'LOCAL' },
    browserSessionPersistence: { type: 'SESSION' },
    EmailAuthProvider: {
      credential: (email, password) => ({ email, password, providerId: 'password' }),
    },
    async setPersistence(_auth, persistence) {
      calls.persistence.push(persistence.type);
    },
    async createUserWithEmailAndPassword(_auth, email, password) {
      if (overrides.createUserError) throw overrides.createUserError;
      const user = {
        uid: overrides.createdUid || 'uid_new_1',
        email,
        displayName: '',
        emailVerified: Boolean(overrides.createdVerified),
        providerData: [{ providerId: 'password', email }],
        _password: password,
      };
      auth.currentUser = user;
      return { user };
    },
    async signInWithEmailAndPassword(_auth, email) {
      if (overrides.signInError) throw overrides.signInError;
      const user = overrides.signedInUser || {
        uid: 'uid_signed_1',
        email,
        displayName: 'Signed User',
        emailVerified: false,
        providerData: [{ providerId: 'password', email }],
      };
      auth.currentUser = user;
      return { user };
    },
    async updateProfile(user, data) {
      calls.updateProfile.push(data);
      if (data?.displayName !== undefined) user.displayName = data.displayName;
    },
    async sendEmailVerification(user, actionSettings) {
      calls.sendEmailVerification.push({ email: user?.email, actionSettings });
      if (overrides.sendVerificationError) throw overrides.sendVerificationError;
    },
    async reload(user) {
      calls.reload += 1;
      if (overrides.reloadError) throw overrides.reloadError;
      if (typeof overrides.onReload === 'function') overrides.onReload(user);
    },
    async verifyBeforeUpdateEmail(user, newEmail, actionSettings) {
      calls.verifyBeforeUpdateEmail.push({ uid: user.uid, newEmail, actionSettings });
      if (overrides.verifyBeforeUpdateError) throw overrides.verifyBeforeUpdateError;
    },
    async sendPasswordResetEmail(_auth, email, actionSettings) {
      calls.sendPasswordResetEmail.push({ email, actionSettings });
      if (overrides.resetError) throw overrides.resetError;
    },
    async reauthenticateWithCredential(user, cred) {
      calls.reauth.push({ uid: user.uid, email: cred.email });
      if (overrides.reauthError) throw overrides.reauthError;
    },
    async updatePassword(user, nextPw) {
      calls.updatePassword.push({ uid: user.uid, len: nextPw.length });
      if (overrides.updatePasswordError) throw overrides.updatePasswordError;
    },
    async signOut() {
      calls.signOut += 1;
      auth.currentUser = null;
    },
  };

  const db = {};
  const dbMod = {
    ref: (_db, pathStr) => ({ path: pathStr }),
    async get(refObj) {
      const val = getPath(refObj.path);
      return {
        exists: () => val !== undefined && val !== null,
        val: () => (val === undefined ? null : structuredClone(val)),
      };
    },
    async set(refObj, val) {
      setPath(refObj.path, val);
    },
    async update(refObj, patch) {
      const existing = getPath(refObj.path);
      const base = existing && typeof existing === 'object' ? existing : {};
      setPath(refObj.path, { ...base, ...patch });
    },
  };

  const clients = { auth, authMod, db, dbMod };
  return { clients, getClients: async () => clients, dbStore, calls };
}

test('Validation helpers & actionCodeSettings follow security rules', () => {
  assert.equal(validateEmailFormat('user@example.com').valid, true);
  assert.equal(validateEmailFormat('  USER@Example.COM  ').email, 'USER@Example.COM');
  assert.equal(validateEmailFormat('invalid-email').valid, false);
  assert.equal(validateEmailFormat('').valid, false);

  assert.equal(evaluatePasswordStrength('').level, 'empty');
  assert.equal(evaluatePasswordStrength('short1A').valid, false);
  assert.equal(evaluatePasswordStrength('alllowercase12').valid, false);
  assert.equal(evaluatePasswordStrength('StrongPass1').valid, true);
  assert.equal(evaluatePasswordStrength('StrongPass1!@').level, 'strong');

  assert.equal(maskEmailAddress('developer@gmail.com'), 'de***@gmail.com');
  assert.equal(maskEmailAddress('ab@gmail.com'), 'a***@gmail.com');

  const actionSettings = getEmailActionCodeSettings();
  assert.equal(actionSettings.url, EMAIL_VERIFICATION_CONTINUE_URL);
  assert.equal(actionSettings.handleCodeInApp, false);
});

test('mapFirebaseAuthError cleanly maps Firebase error codes without leaking secrets', () => {
  assert.match(mapFirebaseAuthError({ code: 'auth/invalid-credential' }).message, /invalid email address or password/i);
  assert.match(mapFirebaseAuthError({ code: 'auth/wrong-password' }, 'reauth').message, /current password is incorrect/i);
  assert.equal(mapFirebaseAuthError({ code: 'auth/email-already-in-use' }).category, 'duplicate');
  assert.equal(mapFirebaseAuthError({ code: 'auth/expired-action-code' }).category, 'expired');
  assert.equal(mapFirebaseAuthError({ code: 'auth/invalid-action-code' }).category, 'invalid_link');
  assert.equal(mapFirebaseAuthError({ code: 'auth/weak-password' }).category, 'validation');
  assert.equal(mapFirebaseAuthError({ code: 'auth/too-many-requests' }).category, 'rate_limit');
  assert.equal(mapFirebaseAuthError({ code: 'auth/network-request-failed' }).category, 'network');
  assert.equal(mapFirebaseAuthError({ code: 'auth/requires-recent-login' }).category, 'reauth');
  assert.equal(mapFirebaseAuthError({ code: 'auth/user-token-expired' }).category, 'session_expired');
  assert.equal(mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }).category, 'config');
});

test('Registration creates Firebase user, syncs RTDB profile without password, and sends verification email', async () => {
  const env = createMockFirebaseEnv();
  const res = await registerWithEmailPasswordFirebase(
    {
      fullName: 'MD APON',
      email: 'apon@example.com',
      password: 'Password123!',
      rememberMe: true,
    },
    env.getClients,
  );

  assert.equal(res.ok, true);
  assert.equal(res.isNew, true);
  assert.equal(res.emailVerified, false);
  assert.equal(res.verificationEmailSent, true);
  assert.deepEqual(env.calls.persistence, ['LOCAL']);
  assert.equal(env.calls.sendEmailVerification.length, 1);
  assert.equal(env.calls.sendEmailVerification[0].actionSettings.url, EMAIL_VERIFICATION_CONTINUE_URL);

  const stored = env.dbStore.users.uid_new_1;
  assert.equal(stored.profile.displayName, 'MD APON');
  assert.equal(stored.profile.email, 'apon@example.com');
  assert.equal(stored.profile.loginMethod, 'password');
  assert.equal(stored.status.emailVerified, false);
  assert.equal(stored.connections.passwordConnected, true);
  assert.equal(JSON.stringify(stored).includes('Password123!'), false);
});

test('Registration preserves newly created account if verification email sending hits rate limit', async () => {
  const env = createMockFirebaseEnv({
    overrides: { sendVerificationError: { code: 'auth/too-many-requests', message: 'Too many' } },
  });
  const res = await registerWithEmailPasswordFirebase(
    { fullName: 'Test Dev', email: 'dev@example.com', password: 'Password123', rememberMe: false },
    env.getClients,
  );
  assert.equal(res.ok, true);
  assert.equal(res.verificationEmailSent, false);
  assert.equal(res.verificationError.code, 'auth/too-many-requests');
  assert.ok(env.clients.auth.currentUser);
  assert.deepEqual(env.calls.persistence, ['SESSION']);
});

test('Registration blocks when admin disabled new registrations', async () => {
  const env = createMockFirebaseEnv({
    settings: {
      googleLoginEnabled: true,
      githubOAuthEnabled: true,
      classicTokenEnabled: true,
      registrationEnabled: false,
      manualApprovalEnabled: false,
      maintenanceMode: false,
    },
  });
  await assert.rejects(
    () => registerWithEmailPasswordFirebase(
      { fullName: 'Blocked', email: 'blocked@example.com', password: 'Password123' },
      env.getClients,
    ),
    (err) => err instanceof AuthPolicyError && err.code === 'REGISTRATION_DISABLED',
  );
});

test('Email/Password sign-in distinguishes verified vs unverified users and enforces persistence & policy', async () => {
  // Unverified user signs in -> allowed into auth sync so UI sends to Verify Pending
  const unverifiedEnv = createMockFirebaseEnv({
    overrides: {
      signedInUser: {
        uid: 'uid_u1',
        email: 'u1@example.com',
        displayName: 'User One',
        emailVerified: false,
        providerData: [{ providerId: 'password', email: 'u1@example.com' }],
      },
    },
  });
  const uRes = await signInWithEmailPasswordFirebase(
    { email: 'u1@example.com', password: 'Password123', rememberMe: false },
    unverifiedEnv.getClients,
  );
  assert.equal(uRes.emailVerified, false);
  assert.deepEqual(unverifiedEnv.calls.persistence, ['SESSION']);

  // Verified user signs in -> emailVerified === true & RTDB status synced
  const verifiedEnv = createMockFirebaseEnv({
    initialDb: {
      users: {
        uid_v1: {
          profile: { uid: 'uid_v1', email: 'v1@example.com', displayName: 'Verified', createdAt: 1000 },
          status: { role: 'user', accountStatus: 'active', approvalStatus: 'approved', emailVerified: false },
          connections: { passwordConnected: true },
        },
      },
    },
    overrides: {
      signedInUser: {
        uid: 'uid_v1',
        email: 'v1@example.com',
        displayName: 'Verified',
        emailVerified: true,
        providerData: [{ providerId: 'password', email: 'v1@example.com' }],
      },
    },
  });
  const vRes = await signInWithEmailPasswordFirebase(
    { email: 'v1@example.com', password: 'Password123', rememberMe: true },
    verifiedEnv.getClients,
  );
  assert.equal(vRes.emailVerified, true);
  assert.equal(verifiedEnv.dbStore.users.uid_v1.status.emailVerified, true);
  assert.deepEqual(verifiedEnv.calls.persistence, ['LOCAL']);

  // Admin account attempting User Portal sign-in is rejected
  const adminEnv = createMockFirebaseEnv({
    initialDb: { admins: { uid_adm: { email: 'adm@example.com', role: 'admin', status: 'active' } } },
    overrides: {
      signedInUser: {
        uid: 'uid_adm',
        email: 'adm@example.com',
        displayName: 'Admin',
        emailVerified: true,
        providerData: [{ providerId: 'password', email: 'adm@example.com' }],
      },
    },
  });
  await assert.rejects(
    () => signInWithEmailPasswordFirebase({ email: 'adm@example.com', password: 'Password123' }, adminEnv.getClients),
    (err) => err instanceof AuthPolicyError && err.code === 'ADMIN_PORTAL_ONLY',
  );
  assert.equal(adminEnv.calls.signOut, 1);
});

test('Verification refresh, resend, email change, password reset, displayName update & password change work', async () => {
  const user = {
    uid: 'uid_flow',
    email: 'old@example.com',
    displayName: 'Old Name',
    emailVerified: false,
    providerData: [{ providerId: 'password', email: 'old@example.com' }],
  };
  let flipVerifiedOnReload = false;
  const env = createMockFirebaseEnv({
    initialUser: user,
    initialDb: {
      users: {
        uid_flow: {
          profile: { uid: 'uid_flow', email: 'old@example.com', displayName: 'Old Name', emailVerified: false },
          status: { role: 'user', accountStatus: 'active', approvalStatus: 'approved', emailVerified: false },
        },
      },
    },
    overrides: {
      onReload(u) {
        if (flipVerifiedOnReload) u.emailVerified = true;
      },
    },
  });

  // 1. Refresh while still unverified
  const r1 = await refreshEmailVerificationStatusFirebase(env.getClients);
  assert.equal(r1.emailVerified, false);

  // 2. Resend while unverified
  const resend1 = await resendVerificationEmailFirebase(env.getClients);
  assert.equal(resend1.sent, true);
  assert.equal(resend1.alreadyVerified, false);

  // 3. Change email before verification
  const chgEmail = await changeAccountEmailFirebase(
    { currentPassword: 'OldPassword1', newEmail: 'new@example.com' },
    env.getClients,
  );
  assert.equal(chgEmail.ok, true);
  assert.equal(chgEmail.pendingEmail, 'new@example.com');
  assert.equal(env.calls.reauth.length, 1);
  assert.equal(env.calls.verifyBeforeUpdateEmail.length, 1);

  // 4. Reload flips emailVerified -> true and updates RTDB
  flipVerifiedOnReload = true;
  const r2 = await refreshEmailVerificationStatusFirebase(env.getClients);
  assert.equal(r2.emailVerified, true);
  assert.equal(env.dbStore.users.uid_flow.status.emailVerified, true);

  // 5. Resend when already verified returns alreadyVerified: true without sending
  const resend2 = await resendVerificationEmailFirebase(env.getClients);
  assert.equal(resend2.alreadyVerified, true);
  assert.equal(resend2.sent, false);

  // 6. Update display name updates Auth profile & RTDB
  const updName = await updateDisplayNameFirebase('New Name', env.getClients);
  assert.equal(updName.displayName, 'New Name');
  assert.equal(env.dbStore.users.uid_flow.profile.displayName, 'New Name');

  // 7. Change password reauthenticates & updates password
  const chgPw = await changePasswordWithReauthFirebase(
    { currentPassword: 'OldPassword1', newPassword: 'NewStrongPassword9' },
    env.getClients,
  );
  assert.equal(chgPw.ok, true);
  assert.equal(env.calls.updatePassword.length, 1);
});

test('Password reset returns non-enumerating success even when auth/user-not-found is thrown', async () => {
  const env = createMockFirebaseEnv({
    overrides: { resetError: { code: 'auth/user-not-found', message: 'No user' } },
  });
  const res = await sendPasswordResetFirebase('unknown@example.com', env.getClients);
  assert.equal(res.sent, true);
  assert.equal(res.email, 'unknown@example.com');
});

test('Global verification gate & session expiry handling enforce emailVerified before protected actions', async () => {
  // Unverified user blocked
  const unverifiedEnv = createMockFirebaseEnv({
    initialUser: { uid: 'uid_u', email: 'u@example.com', emailVerified: false, providerData: [{ providerId: 'password' }] },
  });
  const checkUnverified = await requireVerifiedEmailSession(unverifiedEnv.getClients);
  assert.equal(checkUnverified.status, 'unverified');
  assert.deepEqual(
    evaluateEmailGateAccess({ sessionCheck: checkUnverified, operation: 'start build' }),
    { allowed: false, reason: 'EMAIL_UNVERIFIED', operation: 'start build' },
  );

  // Verified user allowed
  const verifiedEnv = createMockFirebaseEnv({
    initialUser: { uid: 'uid_v', email: 'v@example.com', emailVerified: true, providerData: [{ providerId: 'password' }] },
  });
  const checkVerified = await requireVerifiedEmailSession(verifiedEnv.getClients);
  assert.equal(checkVerified.status, 'verified');
  assert.deepEqual(
    evaluateEmailGateAccess({ sessionCheck: checkVerified, operation: 'start build' }),
    { allowed: true, reason: 'EMAIL_VERIFIED', operation: 'start build' },
  );

  // Expired session detected cleanly
  const expiredEnv = createMockFirebaseEnv({
    initialUser: { uid: 'uid_e', email: 'e@example.com', emailVerified: true, providerData: [{ providerId: 'password' }] },
    overrides: { reloadError: { code: 'auth/user-token-expired', message: 'Expired' } },
  });
  const checkExpired = await requireVerifiedEmailSession(expiredEnv.getClients);
  assert.equal(checkExpired.status, 'session_expired');
  assert.deepEqual(
    evaluateEmailGateAccess({ sessionCheck: checkExpired, operation: 'export APK' }),
    { allowed: false, reason: 'SESSION_EXPIRED', operation: 'export APK' },
  );
  const syncExpired = await syncFirebaseSessionIfSignedIn(expiredEnv.getClients);
  assert.equal(syncExpired.sessionExpired, true);
  assert.equal(expiredEnv.calls.signOut, 1);

  // Standalone Classic PAT (no Firebase user) allowed; Demo mode respects allowDemo
  assert.equal(
    evaluateEmailGateAccess({ sessionCheck: { status: 'unauthenticated' }, hasStandaloneClassicToken: true }).allowed,
    true,
  );
  assert.equal(evaluateEmailGateAccess({ demoMode: true, allowDemo: false }).allowed, false);
  assert.equal(evaluateEmailGateAccess({ demoMode: true, allowDemo: true }).allowed, true);
  assert.equal(await setAuthPersistencePreference(false, unverifiedEnv.getClients), true);
});

test('RTDB Rules allow owner emailVerified sync only when email_verified token is true without privilege escalation', () => {
  const harness = makeRuleHarness({
    users: {
      uid_u1: {
        profile: { uid: 'uid_u1', email: 'u1@example.com', displayName: 'U1', createdAt: 1700000000000 },
        status: { role: 'user', accountStatus: 'active', approvalStatus: 'approved', emailVerified: false },
      },
      uid_suspended: {
        profile: { uid: 'uid_suspended', email: 'sus@example.com', displayName: 'Sus', createdAt: 1700000000000 },
        status: { role: 'user', accountStatus: 'suspended', approvalStatus: 'approved', emailVerified: false },
      },
    },
  });

  const unverifiedAuth = { uid: 'uid_u1', token: { email: 'u1@example.com', email_verified: false } };
  const verifiedAuth = { uid: 'uid_u1', token: { email: 'u1@example.com', email_verified: true } };
  const suspendedAuth = { uid: 'uid_suspended', token: { email: 'sus@example.com', email_verified: true } };

  // Unverified token cannot forge emailVerified = true
  assert.throws(() => harness.write(unverifiedAuth, 'users/uid_u1/status/emailVerified', true), { code: 'PERMISSION_DENIED' });

  // Verified non-suspended owner can update emailVerified = true
  harness.write(verifiedAuth, 'users/uid_u1/status/emailVerified', true);
  assert.equal(harness.state.users.uid_u1.status.emailVerified, true);

  // Suspended user cannot write emailVerified
  assert.throws(() => harness.write(suspendedAuth, 'users/uid_suspended/status/emailVerified', true), { code: 'PERMISSION_DENIED' });

  // Owner still cannot escalate role or override accountStatus
  assert.throws(() => harness.write(verifiedAuth, 'users/uid_u1/status', {
    role: 'super_admin',
    accountStatus: 'active',
    approvalStatus: 'approved',
    emailVerified: true,
  }), { code: 'PERMISSION_DENIED' });
});

test('Dedicated /verify-email files exist and obey static security constraints', () => {
  const verifyHtml = fs.readFileSync(path.join(ROOT, 'verify-email/index.html'), 'utf8');
  const verifyJs = fs.readFileSync(path.join(ROOT, 'js/verify-email.js'), 'utf8');
  const authJs = fs.readFileSync(path.join(ROOT, 'js/firebase-auth.js'), 'utf8');

  assert.match(verifyHtml, /js\/verify-email\.js/);
  assert.doesNotMatch(authJs, /localStorage\.setItem|sessionStorage\.setItem/);
  assert.doesNotMatch(verifyJs, /localStorage\.setItem|sessionStorage\.setItem/);
  assert.doesNotMatch(verifyJs, /firebase-functions|setCustomUserClaims|cloudfunctions\.net/i);
});

test('Header keeps GitHub + Menu Drawer button and professional Menu Drawer houses Login/Register, Login inputs, and Language system below', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');

  // Header keeps ONLY GitHub login button & Menu Drawer toggle (no standalone auth nav or language dropdown in topbar)
  const headerMatch = indexHtml.match(/<header class="topbar">[\s\S]*?<\/header>/);
  assert.ok(headerMatch, 'index.html must include topbar header');
  const headerHtml = headerMatch[0];
  assert.match(headerHtml, /id="topbarGithubLoginBtn"/);
  assert.match(headerHtml, /id="menuDrawerBtn"/);
  assert.doesNotMatch(headerHtml, /topbarAuthNav|topbarLoginBtn|topbarRegisterBtn|id="langSelect"/);
  assert.doesNotMatch(indexHtml, /class="btn btn-ghost btn-sm src-link"/);

  // Menu Drawer includes navigation, Login/Register buttons, quick login input box, and Language selector positioned AFTER login box
  const drawerMatch = indexHtml.match(/<div id="siteMenuDrawer"[\s\S]*?<\/aside>\s*<\/div>/);
  assert.ok(drawerMatch, 'index.html must include #siteMenuDrawer');
  const drawerHtml = drawerMatch[0];
  assert.match(drawerHtml, /id="drawerNavWebsiteBtn"/);
  assert.match(drawerHtml, /id="drawerNavDemoBtn"/);
  assert.match(drawerHtml, /id="drawerLoginBtn"/);
  assert.match(drawerHtml, /id="drawerRegisterBtn"/);
  assert.match(drawerHtml, /id="drawerLoginForm"/);
  assert.match(drawerHtml, /id="drawerLoginEmail"/);
  assert.match(drawerHtml, /id="drawerLoginPassword"/);
  assert.match(drawerHtml, /id="drawerLoginSubmitBtn"/);
  assert.match(drawerHtml, /id="langSelect"/);

  const loginFormPos = drawerHtml.indexOf('id="drawerLoginForm"');
  const langPos = drawerHtml.indexOf('id="langSelect"');
  assert.ok(loginFormPos > 0 && langPos > loginFormPos, 'Language selector must appear below login box in Menu Drawer');

  // JS wires Menu Drawer, drawer quick login form, and back-to-website navigation
  assert.match(appJs, /function openMenuDrawer\(/);
  assert.match(appJs, /function closeMenuDrawer\(/);
  assert.match(appJs, /#drawerLoginBtn'\)\?\.addEventListener\('click', openLoginScreenFromSwitcher\)/);
  assert.match(appJs, /#drawerRegisterBtn'\)\?\.addEventListener\('click', openRegisterScreenFromSwitcher\)/);
  assert.match(appJs, /#drawerLoginForm'\)\?\.addEventListener\('submit'/);
  assert.match(appJs, /#loginBackHomeBtn'\)\?\.addEventListener\('click', \(\) => showScreen\('website'\)\)/);
  assert.match(appJs, /#regBackHomeBtn'\)\?\.addEventListener\('click', \(\) => showScreen\('website'\)\)/);
  assert.match(appJs, /showScreen\(redirectErrMsg \? 'login' : 'website'\)/);

  // Clean #websiteScreen landing page still has ZERO login/register forms or OAuth UI inside it
  const websiteMatch = indexHtml.match(/<section id="websiteScreen"[\s\S]*?<\/section>/);
  assert.ok(websiteMatch, 'index.html must include dedicated #websiteScreen landing section');
  const websiteHtml = websiteMatch[0];
  assert.match(websiteHtml, /id="heroPipeline"/);
  assert.match(websiteHtml, /id="demoModeBtn"/);
  assert.doesNotMatch(websiteHtml, /emailLoginForm|registerForm|loginForm|oauthLoginBox|googleLoginBox|classicTokenLoginBox|loginModeSignInBtn|regModeRegBtn/);

  // Separate #loginScreen and #registerScreen remain intact
  assert.match(indexHtml, /<section id="loginScreen"/);
  assert.match(indexHtml, /<section id="registerScreen"/);
  assert.match(indexHtml, /id="loginBackHomeBtn"/);
  assert.match(indexHtml, /id="regBackHomeBtn"/);
});



