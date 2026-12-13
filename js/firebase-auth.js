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
      ...(Array.isArray(scopesVerified) ? { scopesVerified } : {}),
      lastVerifiedAt: ts,
    };

    await dbMod.update(dbMod.ref(db, `users/${uid}/profile`), updatedProfile);
    await dbMod.update(dbMod.ref(db, `users/${uid}/connections`), updatedConnections);

    return {
      ok: true,
      uid,
      isNew: false,
      authMethod: loginMethod,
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
    updatedAt: ts,
  };
  const newConnections = {
    authMethod: loginMethod,
    oauthConnected: loginMethod === 'github_oauth',
    googleConnected: loginMethod === 'google',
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
    const syncRes = await syncAuthenticatedUserRecord(clients, currentUser, {
      loginMethod: currentUser.providerData?.some((p) => p.providerId === 'github.com') ? 'github_oauth' : 'google',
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

export async function syncFirebaseSessionIfSignedIn() {
  const clients = await getFirebaseClients();
  const user = clients?.auth?.currentUser;
  if (!user) return null;
  try {
    const providerIds = (user.providerData || []).map((p) => p.providerId);
    const loginMethod = providerIds.includes('github.com') ? 'github_oauth' : 'google';
    const syncRes = await syncAuthenticatedUserRecord(clients, user, { loginMethod });
    return {
      ...syncRes,
      githubAccessToken: null,
      tokenPermissions: emptyGitHubTokenPermissions(
        loginMethod === 'github_oauth' ? 'SESSION_RELOADED_NO_OAUTH_TOKEN' : 'GOOGLE_ONLY_SESSION',
      ),
    };
  } catch (err) {
    return { error: err };
  }
}

export async function signOutFirebaseUser() {
  const clients = await getFirebaseClients();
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
