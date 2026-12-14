/**
 * BD Tool (BDTOOL) User Portal — Direct Firebase Auth & Realtime Database Integration
 * - No Cloud Functions, No Firebase Storage, No Custom Claims.
 * - Supports:
 *   1. Primary: GitHub OAuth via Firebase Auth (retrieves memory-only accessToken via credentialFromResult,
 *      verifies actual x-oauth-scopes against api.github.com, supports incremental re-consent)
 *   2. Secondary: Google Login via Firebase Auth
 *   3. Alternative: Classic GitHub PAT verified directly against api.github.com (memory-only)
 */
import {
  AuthPolicyError,
  DEFAULT_SYSTEM_SETTINGS,
  getFirebaseClients,
  normalizeSystemSettings,
  redactSecrets,
  safeRtdbKey,
} from './firebase-config.js?v=17';
import { incrementTotalBuildCount } from './firebase-stats.js?v=17';

export { AuthPolicyError };

export const EMAIL_VERIFICATION_CONTINUE_URL = 'https://bdtoolbox.pages.dev/verify-email';

export function getEmailActionCodeSettings(continueUrl = EMAIL_VERIFICATION_CONTINUE_URL) {
  return {
    url: String(continueUrl || EMAIL_VERIFICATION_CONTINUE_URL),
    handleCodeInApp: false,
  };
}

export function validateEmailFormat(rawEmail) {
  const email = String(rawEmail || '').trim();
  if (!email) return { valid: false, email: '', message: 'Email address is required.' };
  if (email.length > 254) return { valid: false, email, message: 'Email address is too long.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { valid: false, email, message: 'Please enter a valid email address.' };
  }
  return { valid: true, email, message: '' };
}

export function evaluatePasswordStrength(rawPassword) {
  const pw = String(rawPassword || '');
  const checks = {
    length: pw.length >= 8,
    lower: /[a-z]/.test(pw),
    upper: /[A-Z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[^A-Za-z0-9\s]/.test(pw),
  };
  const classCount = [checks.lower, checks.upper, checks.number, checks.special].filter(Boolean).length;
  let score = 0;
  if (checks.length) score += 1;
  if (pw.length >= 12) score += 1;
  if (classCount >= 2) score += 1;
  if (classCount >= 3) score += 1;
  if (classCount === 4 && pw.length >= 10) score = 4;

  let level = 'weak';
  let label = 'Weak';
  if (!pw) {
    level = 'empty';
    label = 'Enter a password';
  } else if (!checks.length || score <= 1) {
    level = 'weak';
    label = 'Weak';
  } else if (score === 2) {
    level = 'fair';
    label = 'Fair';
  } else if (score === 3) {
    level = 'good';
    label = 'Good';
  } else {
    level = 'strong';
    label = 'Strong';
  }

  const valid = checks.length && checks.lower && checks.upper && checks.number;
  return {
    valid,
    score: pw ? Math.max(1, Math.min(4, score)) : 0,
    level,
    label,
    checks,
  };
}

export function maskEmailAddress(rawEmail) {
  const email = String(rawEmail || '').trim();
  const atIdx = email.indexOf('@');
  if (atIdx <= 0) return email || 'your email';
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx);
  if (local.length <= 2) return `${local[0] || '*'}***${domain}`;
  return `${local.slice(0, 2)}***${domain}`;
}

export function mapFirebaseAuthError(err, context = 'auth') {
  if (err instanceof AuthPolicyError) {
    return {
      code: err.code || 'AUTH_POLICY_ERROR',
      message: redactSecrets(err.message || 'Authentication restricted by policy.'),
      category: 'policy',
    };
  }
  const code = String(err?.code || '').trim();
  const rawMsg = String(err?.message || '').toLowerCase();

  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return {
      code: code || 'INVALID_CREDENTIALS',
      message: context === 'reauth'
        ? 'Current password is incorrect. Please check and try again.'
        : 'Invalid email address or password.',
      category: 'credentials',
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      code,
      message: 'An account with this email already exists. Try signing in or resetting your password.',
      category: 'duplicate',
    };
  }
  if (code === 'auth/invalid-email') {
    return { code, message: 'Please enter a valid email address.', category: 'validation' };
  }
  if (code === 'auth/weak-password') {
    return {
      code,
      message: 'Password is too weak. Use at least 8 characters including uppercase, lowercase, and a number.',
      category: 'validation',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      code,
      message: 'Too many requests from this device. Please wait a few minutes before trying again.',
      category: 'rate_limit',
    };
  }
  if (code === 'auth/network-request-failed' || rawMsg.includes('network')) {
    return {
      code: code || 'NETWORK_ERROR',
      message: 'Network connection failed. Check your internet access and try again.',
      category: 'network',
    };
  }
  if (code === 'auth/user-disabled') {
    return { code, message: 'This account has been disabled. Contact support or an administrator.', category: 'disabled' };
  }
  if (code === 'auth/expired-action-code') {
    return {
      code,
      message: 'This verification or reset link has expired. Request a fresh link to continue.',
      category: 'expired',
    };
  }
  if (code === 'auth/invalid-action-code') {
    return {
      code,
      message: 'This link is invalid or has already been used.',
      category: 'invalid_link',
    };
  }
  if (code === 'auth/requires-recent-login') {
    return {
      code,
      message: 'For your security, please re-enter your current password or sign in again before making this change.',
      category: 'reauth',
    };
  }
  if (code === 'auth/user-token-expired') {
    return {
      code,
      message: 'Your session has expired. Please sign in again to continue.',
      category: 'session_expired',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message: 'Email/Password sign-in is not enabled in Firebase Authentication Console yet.',
      category: 'config',
    };
  }
  return {
    code: code || 'AUTH_ERROR',
    message: redactSecrets(err?.message || 'Authentication request failed. Please try again.'),
    category: 'unknown',
  };
}

export const GITHUB_OAUTH_SCOPE_TIERS = Object.freeze({
  identity: Object.freeze(['read:user']),
  public_workspace: Object.freeze(['public_repo', 'workflow']),
  full_workspace: Object.freeze(['repo', 'workflow']),
});

export function normalizeScopeTier(tier) {
  if (tier === 'public_workspace' || tier === 'full_workspace' || tier === 'identity') {
    return tier;
  }
  return 'identity';
}

export function evaluateGitHubScopes(rawScopes, scopesHeaderPresent = true) {
  const list = Array.isArray(rawScopes)
    ? rawScopes
    : String(rawScopes || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  const scopes = Array.from(new Set(list));

  const hasReadUser = scopes.includes('read:user') || scopes.includes('user');
  const hasPrivateRepo = scopes.includes('repo');
  const hasPublicRepo = hasPrivateRepo || scopes.includes('public_repo');
  const hasWorkflow = scopes.includes('workflow');

  // If GitHub did not expose x-oauth-scopes, only identity reading is proven; write scopes stay unverified.
  const verified = Boolean(scopesHeaderPresent);
  const effectivePublicRepo = verified && hasPublicRepo;
  const effectivePrivateRepo = verified && hasPrivateRepo;
  const effectiveWorkflow = verified && hasWorkflow;

  return {
    scopes,
    scopesHeaderPresent: verified,
    hasReadUser: hasReadUser || effectivePublicRepo || effectivePrivateRepo,
    hasPublicRepo: effectivePublicRepo,
    hasPrivateRepo: effectivePrivateRepo,
    hasWorkflow: effectiveWorkflow,
    capabilities: {
      identity: true,
      listPublicRepos: true,
      listPrivateRepos: effectivePrivateRepo,
      createPublicRepo: effectivePublicRepo,
      createPrivateRepo: effectivePrivateRepo,
      uploadSourcePublic: effectivePublicRepo,
      uploadSourcePrivate: effectivePrivateRepo,
      dispatchWorkflow: effectiveWorkflow && effectivePublicRepo,
      accessPublicArtifacts: effectivePublicRepo,
      accessPrivateArtifacts: effectivePrivateRepo,
      accessPublicReleases: true,
      accessPrivateReleases: effectivePrivateRepo,
    },
  };
}

export function emptyGitHubTokenPermissions(reason = 'NO_GITHUB_TOKEN') {
  return {
    hasToken: false,
    reason,
    scopes: [],
    scopesHeaderPresent: false,
    hasReadUser: false,
    hasPublicRepo: false,
    hasPrivateRepo: false,
    hasWorkflow: false,
    capabilities: {
      identity: false,
      listPublicRepos: false,
      listPrivateRepos: false,
      createPublicRepo: false,
      createPrivateRepo: false,
      uploadSourcePublic: false,
      uploadSourcePrivate: false,
      dispatchWorkflow: false,
      accessPublicArtifacts: false,
      accessPrivateArtifacts: false,
      accessPublicReleases: false,
      accessPrivateReleases: false,
    },
  };
}

export async function inspectGitHubTokenPermissions(
  rawToken,
  fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
) {
  const token = String(rawToken || '').trim();
  if (!token) {
    throw new AuthPolicyError('GitHub token is required.', { code: 'MISSING_GITHUB_TOKEN', status: 400 });
  }
  if (!fetchImpl) {
    throw new AuthPolicyError('Network fetch is unavailable.', { code: 'NO_FETCH', status: 0 });
  }

  let ghRes;
  try {
    ghRes = await fetchImpl('https://api.github.com/user', {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
      },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new AuthPolicyError('Could not reach GitHub API to verify token.', { code: 'GITHUB_UNREACHABLE', status: 502 });
  }

  if (ghRes.status === 401) {
    throw new AuthPolicyError('GitHub token is invalid or expired.', { code: 'INVALID_GITHUB_TOKEN', status: 401 });
  }
  if (ghRes.status === 403) {
    throw new AuthPolicyError('GitHub token was rejected or rate-limited.', { code: 'FORBIDDEN_GITHUB_TOKEN', status: 403 });
  }
  if (!ghRes.ok) {
    throw new AuthPolicyError(`GitHub verification failed (${ghRes.status}).`, { code: 'GITHUB_VERIFICATION_FAILED', status: 502 });
  }

  const ghUser = await ghRes.json();
  if (!ghUser?.id || !ghUser?.login) {
    throw new AuthPolicyError('GitHub API did not return a valid account.', { code: 'INVALID_GITHUB_USER', status: 401 });
  }

  const scopesRaw = ghRes.headers?.get ? ghRes.headers.get('x-oauth-scopes') : ghRes.headers?.['x-oauth-scopes'];
  const headerPresent = scopesRaw !== null && scopesRaw !== undefined && String(scopesRaw).trim() !== '';
  const evaluated = evaluateGitHubScopes(scopesRaw || '', headerPresent);

  return {
    hasToken: true,
    reason: 'VERIFIED',
    ...evaluated,
    profile: {
      githubUsername: ghUser.login,
      githubId: String(ghUser.id),
      displayName: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url || '',
    },
  };
}

function extractGitHubOAuthAccessToken(authMod, cred) {
  try {
    const credential = authMod?.GithubAuthProvider?.credentialFromResult?.(cred);
    const token = String(credential?.accessToken || '').trim();
    return token || null;
  } catch {
    return null;
  }
}

export async function fetchPublicPolicyAndAnnouncements() {
  const clients = await getFirebaseClients();
  if (!clients?.db || !clients?.dbMod) {
    return { settings: { ...DEFAULT_SYSTEM_SETTINGS }, announcements: [], totalBuilds: null };
  }
  const { db, dbMod } = clients;
  try {
    const [settingsSnap, annSnap, statsSnap] = await Promise.all([
      dbMod.get(dbMod.ref(db, 'system/settings')),
      dbMod.get(dbMod.ref(db, 'system/announcements')),
      dbMod.get(dbMod.ref(db, 'system/publicStats/totalBuilds')).catch(() => null),
    ]);
    const rawSettings = settingsSnap.exists() ? settingsSnap.val() : {};
    const rawAnns = annSnap.exists() ? annSnap.val() : {};
    const announcements = Object.values(rawAnns || {})
      .filter((a) => a && a.active === true)
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    const totalBuilds = statsSnap && statsSnap.exists() ? Math.max(0, Number(statsSnap.val()) || 0) : null;
    return {
      settings: normalizeSystemSettings(rawSettings),
      announcements,
      totalBuilds,
    };
  } catch {
    return { settings: { ...DEFAULT_SYSTEM_SETTINGS }, announcements: [], totalBuilds: null };
  }
}

export function subscribePublicPolicyAndAnnouncements({ onSettings, onAnnouncements } = {}) {
  let cancelled = false;
  const unsubs = [];

  getFirebaseClients().then((clients) => {
    if (cancelled || !clients?.db || !clients?.dbMod) return;
    const { db, dbMod } = clients;

    if (typeof onSettings === 'function') {
      const u1 = dbMod.onValue(
        dbMod.ref(db, 'system/settings'),
        (snap) => {
          const val = snap.exists() ? snap.val() : {};
          onSettings(normalizeSystemSettings(val));
        },
        () => {},
      );
      unsubs.push(u1);
    }

    if (typeof onAnnouncements === 'function') {
      const u2 = dbMod.onValue(
        dbMod.ref(db, 'system/announcements'),
        (snap) => {
          const raw = snap.exists() ? snap.val() : {};
          const active = Object.values(raw || {})
            .filter((a) => a && a.active === true)
            .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
          onAnnouncements(active);
        },
        () => {},
      );
      unsubs.push(u2);
    }
  });

  return () => {
    cancelled = true;
    for (const u of unsubs) {
      try { u(); } catch { /* ignore */ }
    }
  };
}

async function checkIfUidIsAdmin(clients, uid) {
  try {
    const snap = await clients.dbMod.get(clients.dbMod.ref(clients.db, `admins/${uid}`));
    return snap.exists() ? snap.val() : null;
  } catch {
    return null;
  }
}

async function getCurrentSettingsSafe(clients) {
  try {
    const snap = await clients.dbMod.get(clients.dbMod.ref(clients.db, 'system/settings'));
    return normalizeSystemSettings(snap.exists() ? snap.val() : {});
  } catch {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }
}

async function syncAuthenticatedUserRecord(
  clients,
  fbUser,
  { loginMethod = 'github_oauth', githubUsername = '', githubId = '', scopesVerified = null } = {},
) {
  const { db, dbMod, auth, authMod } = clients;
  const uid = fbUser.uid;
  const settings = await getCurrentSettingsSafe(clients);

  if (settings.maintenanceMode) {
    throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
      code: 'MAINTENANCE_MODE',
      status: 503,
    });
  }

  const adminRecord = await checkIfUidIsAdmin(clients, uid);
  if (adminRecord) {
    await authMod.signOut(auth).catch(() => {});
    throw new AuthPolicyError('Admin accounts cannot log in to the User Portal. Please use /admin.', {
      code: 'ADMIN_PORTAL_ONLY',
      status: 403,
    });
  }

  const userRef = dbMod.ref(db, `users/${uid}`);
  const userSnap = await dbMod.get(userRef);
  const ts = Date.now();

  if (userSnap.exists()) {
    const existing = userSnap.val() || {};
    const status = existing.status || { role: 'user', accountStatus: 'active', approvalStatus: 'approved' };
    const profile = existing.profile || {};
    const connections = existing.connections || {};

    if (status.accountStatus === 'suspended') {
      await authMod.signOut(auth).catch(() => {});
      throw new AuthPolicyError('Your account has been suspended by an administrator.', {
        code: 'ACCOUNT_SUSPENDED',
        status: 403,
      });
    }
    if (status.accountStatus === 'rejected' || status.approvalStatus === 'rejected') {
      await authMod.signOut(auth).catch(() => {});
      throw new AuthPolicyError('Your account registration request was rejected.', {
        code: 'ACCOUNT_REJECTED',
        status: 403,
      });
    }

    const updatedProfile = {
      ...profile,
      uid,
      email: fbUser.email || profile.email || '',
      emailVerified: Boolean(fbUser.emailVerified),
      displayName: fbUser.displayName || profile.displayName || githubUsername || fbUser.email || 'BDTOOL User',
      avatarUrl: fbUser.photoURL || profile.avatarUrl || '',
      githubUsername: githubUsername || profile.githubUsername || '',
      githubId: githubId || profile.githubId || '',
      loginMethod: profile.loginMethod || loginMethod,
      createdAt: Number(profile.createdAt) || ts,
      lastActivity: ts,
    };

    const updatedConnections = {
      ...connections,
      authMethod: loginMethod,
      oauthConnected: loginMethod === 'github_oauth' ? true : Boolean(connections.oauthConnected),
      googleConnected: loginMethod === 'google' ? true : Boolean(connections.googleConnected),
      passwordConnected: loginMethod === 'password' ? true : Boolean(connections.passwordConnected),
      ...(Array.isArray(scopesVerified) ? { scopesVerified } : {}),
      lastVerifiedAt: ts,
    };

    await dbMod.update(dbMod.ref(db, `users/${uid}/profile`), updatedProfile);
    await dbMod.update(dbMod.ref(db, `users/${uid}/connections`), updatedConnections);
    if (fbUser.emailVerified === true && status.emailVerified !== true) {
      await dbMod.set(dbMod.ref(db, `users/${uid}/status/emailVerified`), true).catch(() => {});
      status.emailVerified = true;
    }

    return {
      ok: true,
      uid,
      isNew: false,
      authMethod: loginMethod,
      emailVerified: Boolean(fbUser.emailVerified),
      firebaseUser: fbUser,
      profile: updatedProfile,
      status,
      connections: updatedConnections,
    };
  }

  // Brand-new registration
  if (settings.registrationEnabled === false) {
    await authMod.signOut(auth).catch(() => {});
    throw new AuthPolicyError('New user registration is currently disabled by the administrator.', {
      code: 'REGISTRATION_DISABLED',
      status: 403,
    });
  }

  const requiresApproval = settings.manualApprovalEnabled === true;
  const newProfile = {
    uid,
    email: fbUser.email || '',
    emailVerified: Boolean(fbUser.emailVerified),
    displayName: fbUser.displayName || githubUsername || fbUser.email || 'BDTOOL User',
    avatarUrl: fbUser.photoURL || '',
    githubUsername: githubUsername || '',
    githubId: githubId || '',
    loginMethod,
    createdAt: ts,
    lastActivity: ts,
  };
  const newStatus = {
    role: 'user',
    accountStatus: requiresApproval ? 'pending' : 'active',
    approvalStatus: requiresApproval ? 'pending' : 'approved',
    emailVerified: Boolean(fbUser.emailVerified),
    updatedAt: ts,
  };
  const newConnections = {
    authMethod: loginMethod,
    oauthConnected: loginMethod === 'github_oauth',
    googleConnected: loginMethod === 'google',
    passwordConnected: loginMethod === 'password',
    classicTokenVerified: false,
    ...(Array.isArray(scopesVerified) ? { scopesVerified } : {}),
    lastVerifiedAt: ts,
  };

  try {
    await dbMod.set(dbMod.ref(db, `users/${uid}/profile`), newProfile);
    await dbMod.set(dbMod.ref(db, `users/${uid}/status`), newStatus);
    await dbMod.set(dbMod.ref(db, `users/${uid}/connections`), newConnections);
    if (requiresApproval) {
      await dbMod.set(dbMod.ref(db, `approvals/${uid}`), {
        uid,
        email: newProfile.email,
        displayName: newProfile.displayName,
        githubUsername: newProfile.githubUsername,
        loginMethod,
        status: 'pending',
        requestedAt: ts,
      });
    }
  } catch (err) {
    await authMod.signOut(auth).catch(() => {});
    if (String(err?.code || err?.message || '').toLowerCase().includes('permission')) {
      throw new AuthPolicyError('Registration blocked by Firebase Realtime Database security rules.', {
        code: 'REGISTRATION_DISABLED',
        status: 403,
      });
    }
    throw err;
  }

  return {
    ok: true,
    uid,
    isNew: true,
    authMethod: loginMethod,
    emailVerified: Boolean(fbUser.emailVerified),
    firebaseUser: fbUser,
    profile: newProfile,
    status: newStatus,
    connections: newConnections,
  };
}

function buildGitHubOAuthProvider(authMod, scopeTier = 'identity', { forceConsent = false } = {}) {
  const tier = normalizeScopeTier(scopeTier);
  const scopes = GITHUB_OAUTH_SCOPE_TIERS[tier] || GITHUB_OAUTH_SCOPE_TIERS.identity;
  const provider = new authMod.GithubAuthProvider();
  for (const sc of scopes) {
    provider.addScope(sc);
  }
  const params = { allow_signup: 'true' };
  if (forceConsent) params.prompt = 'consent';
  provider.setCustomParameters(params);
  return { provider, tier, requestedScopes: scopes };
}

async function finalizeGitHubOAuthCredential(clients, cred) {
  const { authMod } = clients;
  const additionalInfo = authMod.getAdditionalUserInfo ? authMod.getAdditionalUserInfo(cred) : null;
  const ghProfile = additionalInfo?.profile || {};
  const githubAccessToken = extractGitHubOAuthAccessToken(authMod, cred);

  let tokenPermissions = emptyGitHubTokenPermissions('NO_OAUTH_ACCESS_TOKEN');
  let verifiedUsername = ghProfile.login || cred._tokenResponse?.screenName || cred.user?.displayName || '';
  let verifiedGithubId = ghProfile.id ? String(ghProfile.id) : '';

  let effectiveToken = null;
  if (githubAccessToken) {
    try {
      tokenPermissions = await inspectGitHubTokenPermissions(githubAccessToken);
      verifiedUsername = tokenPermissions.profile?.githubUsername || verifiedUsername;
      verifiedGithubId = tokenPermissions.profile?.githubId || verifiedGithubId;
      effectiveToken = tokenPermissions.hasToken ? githubAccessToken : null;
    } catch {
      tokenPermissions = emptyGitHubTokenPermissions('GITHUB_TOKEN_INSPECTION_FAILED');
      effectiveToken = null;
    }
  }

  const syncRes = await syncAuthenticatedUserRecord(clients, cred.user, {
    loginMethod: 'github_oauth',
    githubUsername: verifiedUsername,
    githubId: verifiedGithubId,
    scopesVerified: tokenPermissions.hasToken ? tokenPermissions.scopes : null,
  });

  return {
    redirected: false,
    ...syncRes,
    githubAccessToken: effectiveToken,
    tokenPermissions,
  };
}

export async function signInWithGitHubOAuthFirebase({ scopeTier = 'identity' } = {}) {
  const clients = await getFirebaseClients();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const settings = await getCurrentSettingsSafe(clients);
  if (settings.maintenanceMode) {
    throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
      code: 'MAINTENANCE_MODE',
      status: 503,
    });
  }
  if (!settings.githubOAuthEnabled) {
    throw new AuthPolicyError('GitHub OAuth login is currently disabled by the administrator.', {
      code: 'OAUTH_DISABLED',
      status: 403,
    });
  }

  const { auth, authMod } = clients;
  const { provider } = buildGitHubOAuthProvider(authMod, scopeTier);

  let cred;
  try {
    cred = await authMod.signInWithPopup(auth, provider);
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      throw new AuthPolicyError('GitHub sign-in was cancelled.', { code: 'OAUTH_CANCELLED', status: 400 });
    }
    if (err?.code === 'auth/popup-blocked') {
      await authMod.signInWithRedirect(auth, provider);
      return { redirected: true };
    }
    throw err;
  }

  return finalizeGitHubOAuthCredential(clients, cred);
}

/**
 * Incremental GitHub OAuth re-consent / scope upgrade flow.
 * Requests only the minimum scopes needed for the chosen tier (`public_workspace` or `full_workspace`).
 */
export async function reauthorizeGitHubOAuthFirebase(scopeTier = 'full_workspace') {
  const clients = await getFirebaseClients();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const settings = await getCurrentSettingsSafe(clients);
  if (settings.maintenanceMode) {
    throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
      code: 'MAINTENANCE_MODE',
      status: 503,
    });
  }
  if (!settings.githubOAuthEnabled) {
    throw new AuthPolicyError('GitHub OAuth login is currently disabled by the administrator.', {
      code: 'OAUTH_DISABLED',
      status: 403,
    });
  }

  const { auth, authMod } = clients;
  const { provider } = buildGitHubOAuthProvider(authMod, scopeTier, { forceConsent: true });
  const currentUser = auth.currentUser;
  const hasGithubLinked = Boolean(currentUser?.providerData?.some((p) => p.providerId === 'github.com'));

  let cred;
  try {
    if (currentUser && hasGithubLinked && authMod.reauthenticateWithPopup) {
      cred = await authMod.reauthenticateWithPopup(currentUser, provider);
    } else if (currentUser && !hasGithubLinked && authMod.linkWithPopup) {
      try {
        cred = await authMod.linkWithPopup(currentUser, provider);
      } catch (linkErr) {
        if (linkErr?.code === 'auth/credential-already-in-use' || linkErr?.code === 'auth/provider-already-linked') {
          cred = await authMod.signInWithPopup(auth, provider);
        } else {
          throw linkErr;
        }
      }
    } else {
      cred = await authMod.signInWithPopup(auth, provider);
    }
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      throw new AuthPolicyError('GitHub authorization was cancelled.', { code: 'OAUTH_CANCELLED', status: 400 });
    }
    if (err?.code === 'auth/popup-blocked') {
      if (currentUser && hasGithubLinked && authMod.reauthenticateWithRedirect) {
        await authMod.reauthenticateWithRedirect(currentUser, provider);
      } else if (currentUser && !hasGithubLinked && authMod.linkWithRedirect) {
        await authMod.linkWithRedirect(currentUser, provider);
      } else {
        await authMod.signInWithRedirect(auth, provider);
      }
      return { redirected: true };
    }
    if (err?.code === 'auth/user-mismatch') {
      cred = await authMod.signInWithPopup(auth, provider);
    } else {
      throw err;
    }
  }

  return finalizeGitHubOAuthCredential(clients, cred);
}

export async function signInWithGoogleFirebase() {
  const clients = await getFirebaseClients();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const settings = await getCurrentSettingsSafe(clients);
  if (settings.maintenanceMode) {
    throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
      code: 'MAINTENANCE_MODE',
      status: 503,
    });
  }
  if (!settings.googleLoginEnabled) {
    throw new AuthPolicyError('Google Login is currently disabled by the administrator.', {
      code: 'GOOGLE_LOGIN_DISABLED',
      status: 403,
    });
  }

  const { auth, authMod } = clients;
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  let cred;
  try {
    cred = await authMod.signInWithPopup(auth, provider);
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      throw new AuthPolicyError('Google sign-in was cancelled.', { code: 'OAUTH_CANCELLED', status: 400 });
    }
    if (err?.code === 'auth/popup-blocked') {
      await authMod.signInWithRedirect(auth, provider);
      return { redirected: true };
    }
    throw err;
  }

  return {
    redirected: false,
    ...(await syncAuthenticatedUserRecord(clients, cred.user, { loginMethod: 'google' })),
    githubAccessToken: null,
    tokenPermissions: emptyGitHubTokenPermissions('GOOGLE_ONLY_SESSION'),
  };
}

export async function completeRedirectOAuthIfPresent() {
  const clients = await getFirebaseClients();
  if (!clients?.auth || !clients?.authMod?.getRedirectResult) return null;
  try {
    const cred = await clients.authMod.getRedirectResult(clients.auth);
    if (!cred?.user) return null;
    const providerId = cred.providerId || cred.user.providerData?.[0]?.providerId || '';
    const isGitHub = providerId === 'github.com';
    if (isGitHub) {
      return await finalizeGitHubOAuthCredential(clients, cred);
    }
    return {
      redirected: false,
      ...(await syncAuthenticatedUserRecord(clients, cred.user, { loginMethod: 'google' })),
      githubAccessToken: null,
      tokenPermissions: emptyGitHubTokenPermissions('GOOGLE_ONLY_SESSION'),
    };
  } catch (err) {
    return { error: err };
  }
}

/**
 * Verifies a GitHub Classic Token directly against api.github.com in memory.
 * Never persists the token to RTDB, localStorage, URL, or logs.
 */
export async function verifyClassicTokenDirect(rawToken, fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null) {
  const token = String(rawToken || '').trim();
  if (!token) {
    throw new AuthPolicyError('GitHub Classic Token is required.', { code: 'MISSING_GITHUB_TOKEN', status: 400 });
  }
  const clients = await getFirebaseClients();
  if (clients) {
    const settings = await getCurrentSettingsSafe(clients);
    if (settings.maintenanceMode) {
      throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
        code: 'MAINTENANCE_MODE',
        status: 503,
      });
    }
    if (!settings.classicTokenEnabled) {
      throw new AuthPolicyError('GitHub Classic Token login is currently disabled by the administrator.', {
        code: 'CLASSIC_TOKEN_DISABLED',
        status: 403,
      });
    }
  }

  const permInfo = await inspectGitHubTokenPermissions(token, fetchImpl);
  if (permInfo.scopesHeaderPresent) {
    const hasRepo = permInfo.hasPublicRepo;
    const hasWorkflow = permInfo.hasWorkflow;
    if (!hasRepo || !hasWorkflow) {
      throw new AuthPolicyError('Classic Token must include both "repo" (or "public_repo") and "workflow" scopes.', {
        code: 'INSUFFICIENT_TOKEN_SCOPES',
        status: 403,
      });
    }
  }

  let statusObj = { role: 'user', accountStatus: 'active', approvalStatus: 'approved' };
  const currentUser = clients?.auth?.currentUser;
  if (currentUser) {
    const pIds = (currentUser.providerData || []).map((p) => p.providerId);
    const activeLoginMethod = pIds.includes('github.com')
      ? 'github_oauth'
      : pIds.includes('password')
        ? 'password'
        : 'google';
    const syncRes = await syncAuthenticatedUserRecord(clients, currentUser, {
      loginMethod: activeLoginMethod,
      githubUsername: permInfo.profile.githubUsername,
      githubId: permInfo.profile.githubId,
      scopesVerified: permInfo.scopes,
    });
    statusObj = syncRes.status || statusObj;
    await clients.dbMod.update(clients.dbMod.ref(clients.db, `users/${currentUser.uid}/connections`), {
      classicTokenVerified: true,
      scopesVerified: permInfo.scopes,
      lastVerifiedAt: Date.now(),
    }).catch(() => {});
  }

  return {
    ok: true,
    uid: currentUser?.uid || `gh_${permInfo.profile.githubId}`,
    authMethod: 'classic_token',
    firebaseSignedIn: Boolean(currentUser),
    scopes: permInfo.scopes,
    tokenPermissions: permInfo,
    profile: permInfo.profile,
    status: statusObj,
  };
}

export async function setAuthPersistencePreference(rememberMe = true, getClientsImpl = getFirebaseClients) {
  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod?.setPersistence) return false;
  const persistence = rememberMe
    ? clients.authMod.browserLocalPersistence
    : clients.authMod.browserSessionPersistence;
  if (!persistence) return false;
  try {
    await clients.authMod.setPersistence(clients.auth, persistence);
    return true;
  } catch {
    return false;
  }
}

async function reloadFirebaseUserSafe(authMod, user) {
  if (!user) return null;
  try {
    if (typeof authMod?.reload === 'function') {
      await authMod.reload(user);
    } else if (typeof user.reload === 'function') {
      await user.reload();
    }
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/user-token-expired' || code === 'auth/user-disabled') {
      throw err;
    }
  }
  return user;
}

export async function registerWithEmailPasswordFirebase(
  { fullName, email, password, rememberMe = true } = {},
  getClientsImpl = getFirebaseClients,
) {
  const cleanName = String(fullName || '').trim();
  if (cleanName.length < 2) {
    throw new AuthPolicyError('Please enter your full name (at least 2 characters).', {
      code: 'INVALID_DISPLAY_NAME',
      status: 400,
    });
  }
  const emailCheck = validateEmailFormat(email);
  if (!emailCheck.valid) {
    throw new AuthPolicyError(emailCheck.message, { code: 'INVALID_EMAIL', status: 400 });
  }
  const pwCheck = evaluatePasswordStrength(password);
  if (!pwCheck.valid) {
    throw new AuthPolicyError('Password must be at least 8 characters and include uppercase, lowercase, and a number.', {
      code: 'WEAK_PASSWORD',
      status: 400,
    });
  }

  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod?.createUserWithEmailAndPassword) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }

  const settings = await getCurrentSettingsSafe(clients);
  if (settings.maintenanceMode) {
    throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
      code: 'MAINTENANCE_MODE',
      status: 503,
    });
  }
  if (settings.registrationEnabled === false) {
    throw new AuthPolicyError('New user registration is currently disabled by the administrator.', {
      code: 'REGISTRATION_DISABLED',
      status: 403,
    });
  }

  const { auth, authMod } = clients;
  await setAuthPersistencePreference(rememberMe, async () => clients);

  const cred = await authMod.createUserWithEmailAndPassword(auth, emailCheck.email, String(password));
  const fbUser = cred.user;

  if (typeof authMod.updateProfile === 'function') {
    await authMod.updateProfile(fbUser, { displayName: cleanName }).catch(() => {});
  }

  const syncRes = await syncAuthenticatedUserRecord(clients, fbUser, { loginMethod: 'password' });

  let verificationEmailSent = false;
  let verificationError = null;
  try {
    if (typeof authMod.sendEmailVerification === 'function') {
      await authMod.sendEmailVerification(fbUser, getEmailActionCodeSettings());
      verificationEmailSent = true;
    }
  } catch (err) {
    verificationEmailSent = false;
    verificationError = mapFirebaseAuthError(err, 'verification_send');
  }

  return {
    redirected: false,
    ...syncRes,
    emailVerified: Boolean(fbUser.emailVerified),
    verificationEmailSent,
    verificationError,
    githubAccessToken: null,
    tokenPermissions: emptyGitHubTokenPermissions('EMAIL_PASSWORD_SESSION'),
  };
}

export async function signInWithEmailPasswordFirebase(
  { email, password, rememberMe = false } = {},
  getClientsImpl = getFirebaseClients,
) {
  const emailCheck = validateEmailFormat(email);
  if (!emailCheck.valid) {
    throw new AuthPolicyError(emailCheck.message, { code: 'INVALID_EMAIL', status: 400 });
  }
  if (!String(password || '')) {
    throw new AuthPolicyError('Password is required.', { code: 'MISSING_PASSWORD', status: 400 });
  }

  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod?.signInWithEmailAndPassword) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }

  const settings = await getCurrentSettingsSafe(clients);
  if (settings.maintenanceMode) {
    throw new AuthPolicyError(settings.maintenanceMessage || 'System is under maintenance.', {
      code: 'MAINTENANCE_MODE',
      status: 503,
    });
  }

  const { auth, authMod } = clients;
  await setAuthPersistencePreference(rememberMe, async () => clients);

  const cred = await authMod.signInWithEmailAndPassword(auth, emailCheck.email, String(password));
  const fbUser = await reloadFirebaseUserSafe(authMod, cred.user);
  const syncRes = await syncAuthenticatedUserRecord(clients, fbUser, { loginMethod: 'password' });

  return {
    redirected: false,
    ...syncRes,
    emailVerified: Boolean(fbUser.emailVerified),
    githubAccessToken: null,
    tokenPermissions: emptyGitHubTokenPermissions('EMAIL_PASSWORD_SESSION'),
  };
}

export async function resendVerificationEmailFirebase(getClientsImpl = getFirebaseClients) {
  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const user = clients.auth.currentUser;
  if (!user) {
    throw new AuthPolicyError('Your session has ended. Please sign in again to resend the verification email.', {
      code: 'NO_SIGNED_IN_USER',
      status: 401,
    });
  }

  await reloadFirebaseUserSafe(clients.authMod, user);
  if (user.emailVerified === true) {
    await syncEmailVerifiedToRtdb(clients, user);
    return { alreadyVerified: true, sent: false, email: user.email || '' };
  }

  if (typeof clients.authMod.sendEmailVerification !== 'function') {
    throw new Error('Email verification is unavailable in the loaded Firebase Auth SDK.');
  }
  await clients.authMod.sendEmailVerification(user, getEmailActionCodeSettings());
  return { alreadyVerified: false, sent: true, email: user.email || '' };
}

async function syncEmailVerifiedToRtdb(clients, user) {
  if (!clients?.db || !clients?.dbMod || !user?.uid) return;
  const uid = user.uid;
  const ts = Date.now();
  await clients.dbMod.update(clients.dbMod.ref(clients.db, `users/${uid}/profile`), {
    email: user.email || '',
    emailVerified: true,
    lastActivity: ts,
  }).catch(() => {});
  await clients.dbMod.set(clients.dbMod.ref(clients.db, `users/${uid}/status/emailVerified`), true).catch(() => {});
}

export async function refreshEmailVerificationStatusFirebase(getClientsImpl = getFirebaseClients) {
  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const user = clients.auth.currentUser;
  if (!user) {
    return { signedIn: false, emailVerified: false, user: null, email: '' };
  }
  await reloadFirebaseUserSafe(clients.authMod, user);
  const verified = Boolean(user.emailVerified);
  if (verified) {
    await syncEmailVerifiedToRtdb(clients, user);
  }
  return {
    signedIn: true,
    emailVerified: verified,
    user,
    email: user.email || '',
  };
}

export async function changeAccountEmailFirebase(
  { currentPassword = '', newEmail } = {},
  getClientsImpl = getFirebaseClients,
) {
  const emailCheck = validateEmailFormat(newEmail);
  if (!emailCheck.valid) {
    throw new AuthPolicyError(emailCheck.message, { code: 'INVALID_EMAIL', status: 400 });
  }
  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const user = clients.auth.currentUser;
  if (!user) {
    throw new AuthPolicyError('Your session has ended. Sign in again to change your email.', {
      code: 'NO_SIGNED_IN_USER',
      status: 401,
    });
  }
  const { authMod } = clients;
  if (currentPassword && authMod.EmailAuthProvider?.credential && typeof authMod.reauthenticateWithCredential === 'function') {
    const credential = authMod.EmailAuthProvider.credential(user.email || '', String(currentPassword));
    await authMod.reauthenticateWithCredential(user, credential);
  }

  if (typeof authMod.verifyBeforeUpdateEmail === 'function') {
    await authMod.verifyBeforeUpdateEmail(user, emailCheck.email, getEmailActionCodeSettings());
  } else if (typeof authMod.updateEmail === 'function') {
    await authMod.updateEmail(user, emailCheck.email);
    if (typeof authMod.sendEmailVerification === 'function') {
      await authMod.sendEmailVerification(user, getEmailActionCodeSettings());
    }
  } else {
    throw new Error('Updating email address is unsupported by this Firebase Auth SDK.');
  }
  return { ok: true, pendingEmail: emailCheck.email };
}

export async function sendPasswordResetFirebase(email, getClientsImpl = getFirebaseClients) {
  const emailCheck = validateEmailFormat(email);
  if (!emailCheck.valid) {
    throw new AuthPolicyError(emailCheck.message, { code: 'INVALID_EMAIL', status: 400 });
  }
  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod?.sendPasswordResetEmail) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  try {
    await clients.authMod.sendPasswordResetEmail(clients.auth, emailCheck.email, getEmailActionCodeSettings());
  } catch (err) {
    // Do not disclose whether an account exists for auth/user-not-found
    if (err?.code === 'auth/user-not-found') {
      return { sent: true, email: emailCheck.email };
    }
    throw err;
  }
  return { sent: true, email: emailCheck.email };
}

export async function updateDisplayNameFirebase(fullName, getClientsImpl = getFirebaseClients) {
  const cleanName = String(fullName || '').trim();
  if (cleanName.length < 2) {
    throw new AuthPolicyError('Display name must be at least 2 characters.', {
      code: 'INVALID_DISPLAY_NAME',
      status: 400,
    });
  }
  const clients = await getClientsImpl();
  const user = clients?.auth?.currentUser;
  if (!user) {
    throw new AuthPolicyError('Sign in required to update your profile.', { code: 'NO_SIGNED_IN_USER', status: 401 });
  }
  if (typeof clients.authMod?.updateProfile === 'function') {
    await clients.authMod.updateProfile(user, { displayName: cleanName });
  }
  if (clients.db && clients.dbMod) {
    await clients.dbMod.update(clients.dbMod.ref(clients.db, `users/${user.uid}/profile`), {
      displayName: cleanName,
      lastActivity: Date.now(),
    }).catch(() => {});
  }
  return { ok: true, displayName: cleanName };
}

export async function changePasswordWithReauthFirebase(
  { currentPassword, newPassword } = {},
  getClientsImpl = getFirebaseClients,
) {
  if (!String(currentPassword || '')) {
    throw new AuthPolicyError('Current password is required.', { code: 'MISSING_CURRENT_PASSWORD', status: 400 });
  }
  const pwCheck = evaluatePasswordStrength(newPassword);
  if (!pwCheck.valid) {
    throw new AuthPolicyError('New password must be at least 8 characters and include uppercase, lowercase, and a number.', {
      code: 'WEAK_PASSWORD',
      status: 400,
    });
  }
  const clients = await getClientsImpl();
  if (!clients?.auth || !clients?.authMod) {
    throw new Error('Firebase Authentication SDK could not be loaded.');
  }
  const user = clients.auth.currentUser;
  if (!user) {
    throw new AuthPolicyError('Your session has expired. Please sign in again.', {
      code: 'NO_SIGNED_IN_USER',
      status: 401,
    });
  }
  const hasPasswordProvider = Boolean(user.providerData?.some((p) => p.providerId === 'password'));
  if (!hasPasswordProvider) {
    throw new AuthPolicyError('Password change is only available for Email/Password accounts. Use "Send Password Reset Email" if needed.', {
      code: 'NO_PASSWORD_PROVIDER',
      status: 400,
    });
  }

  const credential = clients.authMod.EmailAuthProvider.credential(user.email || '', String(currentPassword));
  await clients.authMod.reauthenticateWithCredential(user, credential);
  await clients.authMod.updatePassword(user, String(newPassword));
  return { ok: true };
}

export async function requireVerifiedEmailSession(getClientsImpl = getFirebaseClients) {
  const clients = await getClientsImpl();
  const user = clients?.auth?.currentUser;
  if (!user) {
    return { status: 'unauthenticated', emailVerified: false, user: null };
  }
  try {
    await reloadFirebaseUserSafe(clients.authMod, user);
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/user-token-expired' || code === 'auth/user-disabled') {
      return { status: 'session_expired', emailVerified: false, user: null, error: err };
    }
  }
  if (user.emailVerified === true) {
    await syncEmailVerifiedToRtdb(clients, user);
    return { status: 'verified', emailVerified: true, user };
  }
  return { status: 'unverified', emailVerified: false, user };
}

export function evaluateEmailGateAccess({
  demoMode = false,
  allowDemo = false,
  sessionCheck = null,
  hasStandaloneClassicToken = false,
  operation = 'this operation',
} = {}) {
  if (demoMode) {
    return allowDemo
      ? { allowed: true, reason: 'DEMO_ALLOWED', operation }
      : { allowed: false, reason: 'DEMO_BLOCKED', operation };
  }
  if (sessionCheck?.status === 'session_expired') {
    return { allowed: false, reason: 'SESSION_EXPIRED', operation };
  }
  if (sessionCheck?.status === 'verified' && sessionCheck?.emailVerified === true) {
    return { allowed: true, reason: 'EMAIL_VERIFIED', operation };
  }
  if (sessionCheck?.status === 'unverified') {
    return { allowed: false, reason: 'EMAIL_UNVERIFIED', operation };
  }
  if (hasStandaloneClassicToken) {
    return { allowed: true, reason: 'CLASSIC_TOKEN_STANDALONE', operation };
  }
  return { allowed: false, reason: 'UNAUTHENTICATED', operation };
}

export async function syncFirebaseSessionIfSignedIn(getClientsImpl = getFirebaseClients) {
  const clients = await getClientsImpl();
  const user = clients?.auth?.currentUser;
  if (!user) return null;
  try {
    await reloadFirebaseUserSafe(clients.authMod, user);
    const providerIds = (user.providerData || []).map((p) => p.providerId);
    const loginMethod = providerIds.includes('github.com')
      ? 'github_oauth'
      : providerIds.includes('google.com')
        ? 'google'
        : providerIds.includes('password')
          ? 'password'
          : 'google';
    const syncRes = await syncAuthenticatedUserRecord(clients, user, { loginMethod });
    return {
      ...syncRes,
      emailVerified: Boolean(user.emailVerified),
      githubAccessToken: null,
      tokenPermissions: emptyGitHubTokenPermissions(
        loginMethod === 'github_oauth'
          ? 'SESSION_RELOADED_NO_OAUTH_TOKEN'
          : loginMethod === 'password'
            ? 'EMAIL_PASSWORD_SESSION'
            : 'GOOGLE_ONLY_SESSION',
      ),
    };
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/user-token-expired' || code === 'auth/user-disabled') {
      await clients.authMod?.signOut?.(clients.auth).catch(() => {});
      return { sessionExpired: true, error: err };
    }
    return { error: err };
  }
}

export async function signOutFirebaseUser(getClientsImpl = getFirebaseClients) {
  const clients = await getClientsImpl();
  if (clients?.auth && clients?.authMod?.signOut) {
    await clients.authMod.signOut(clients.auth).catch(() => {});
  }
}

export async function syncProjectToFirebase(project) {
  try {
    const clients = await getFirebaseClients();
    const user = clients?.auth?.currentUser;
    if (!user || !project) return false;
    const projectId = safeRtdbKey(project.id || project.packageName || project.appName, 'project');
    const cleanProject = {
      id: projectId,
      appName: String(project.appName || 'Untitled').slice(0, 80),
      packageName: String(project.packageName || '').slice(0, 120),
      versionName: String(project.versionName || '1.0.0').slice(0, 20),
      versionCode: Math.max(1, Math.floor(Number(project.versionCode) || 1)),
      source: String(project.source || 'website').slice(0, 20),
      outputFormat: String(project.outputFormat || 'apk').slice(0, 10),
      buildVariant: String(project.buildVariant || 'release').slice(0, 16),
      repo: String(project.repo || '').slice(0, 140),
      isDraft: Boolean(project.isDraft),
      updatedAt: Date.now(),
    };
    await clients.dbMod.set(clients.dbMod.ref(clients.db, `users/${user.uid}/projects/${projectId}`), cleanProject);
    await clients.dbMod.update(clients.dbMod.ref(clients.db, `users/${user.uid}/profile`), { lastActivity: Date.now() }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function recordBuildToFirebase(build) {
  try {
    const clients = await getFirebaseClients();
    const user = clients?.auth?.currentUser;
    if (!user || !build) return false;
    const buildId = safeRtdbKey(build.buildId || build.id || `bld_${Date.now()}`, 'build');
    const ts = Date.now();
    const existingSnap = await clients.dbMod.get(clients.dbMod.ref(clients.db, `builds/${buildId}`)).catch(() => null);
    const existing = existingSnap && existingSnap.exists() ? existingSnap.val() : null;

    const status = String(build.status || existing?.status || 'queued').slice(0, 24);
    const conclusion = build.conclusion ? String(build.conclusion).slice(0, 24) : (existing?.conclusion || null);
    const isCompletedSuccess = status === 'completed' && conclusion === 'success';
    const counted = Boolean(existing?.counted) || isCompletedSuccess;

    const record = {
      id: buildId,
      uid: user.uid,
      githubUsername: String(build.githubUsername || existing?.githubUsername || '').slice(0, 80),
      appName: String(build.appName || existing?.appName || 'App').slice(0, 80),
      packageName: String(build.packageName || existing?.packageName || '').slice(0, 120),
      versionName: String(build.versionName || existing?.versionName || '1.0.0').slice(0, 20),
      versionCode: Math.max(1, Math.floor(Number(build.versionCode || existing?.versionCode) || 1)),
      source: String(build.source || existing?.source || 'website').slice(0, 20),
      outputFormat: String(build.outputFormat || existing?.outputFormat || 'apk').slice(0, 10),
      buildVariant: String(build.buildVariant || existing?.buildVariant || 'release').slice(0, 16),
      status,
      conclusion,
      runId: build.runId ? String(build.runId) : (existing?.runId || null),
      logUrl: build.logUrl && /^https:\/\/github\.com\//.test(String(build.logUrl)) ? String(build.logUrl) : (existing?.logUrl || null),
      downloadApk: build.downloadApk && /^https:\/\/github\.com\//.test(String(build.downloadApk)) ? String(build.downloadApk) : (existing?.downloadApk || null),
      downloadAab: build.downloadAab && /^https:\/\/github\.com\//.test(String(build.downloadAab)) ? String(build.downloadAab) : (existing?.downloadAab || null),
      failureReason: build.failureReason ? redactSecrets(String(build.failureReason)).slice(0, 300) : (existing?.failureReason || null),
      counted,
      createdAt: Number(existing?.createdAt) || ts,
      updatedAt: ts,
    };

    await clients.dbMod.set(clients.dbMod.ref(clients.db, `builds/${buildId}`), record);
    await clients.dbMod.set(clients.dbMod.ref(clients.db, `users/${user.uid}/builds/${buildId}`), record);
    if (isCompletedSuccess && !existing?.counted) {
      await incrementTotalBuildCount();
    }
    return true;
  } catch {
    return false;
  }
}
