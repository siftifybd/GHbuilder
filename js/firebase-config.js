/**
 * BD Tool (BDTOOL) — Firebase Web Configuration & Direct RTDB/Auth Helpers
 * Architecture: Firebase Authentication + Firebase Realtime Database + Security Rules
 * (No Cloud Functions, No Firebase Storage, No Custom Claims).
 */

export const FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyB-BPHB1yBkqW-Pzrjk-BrJx-Tao2iKkyg',
  authDomain: 'golden-ripsaw-449503-c9.firebaseapp.com',
  databaseURL: 'https://golden-ripsaw-449503-c9-default-rtdb.firebaseio.com',
  projectId: 'golden-ripsaw-449503-c9',
  storageBucket: 'golden-ripsaw-449503-c9.firebasestorage.app',
  messagingSenderId: '732970624069',
  appId: '1:732970624069:web:50e3dd35eb4b6fbd582f2c',
  measurementId: 'G-M5L0EKSVR8',
});

export const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/11.6.0';

// Set by owner after enabling reCAPTCHA v3 / Enterprise in Firebase App Check console.
// Can also be injected at runtime via window.__BDTOOL_APP_CHECK_SITE_KEY__.
export const DEFAULT_APP_CHECK_SITE_KEY = '';

export const DEFAULT_SYSTEM_SETTINGS = Object.freeze({
  googleLoginEnabled: true,
  githubOAuthEnabled: true,
  classicTokenEnabled: true,
  registrationEnabled: true,
  manualApprovalEnabled: false,
  maintenanceMode: false,
  maintenanceModeEnabled: false,
  maintenanceMessage: '',
  updatedAt: null,
  updatedBy: '',
});

export function normalizeSystemSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const maintenance = Boolean(src.maintenanceMode ?? src.maintenanceModeEnabled ?? false);
  return {
    googleLoginEnabled: src.googleLoginEnabled !== false,
    githubOAuthEnabled: src.githubOAuthEnabled !== false,
    classicTokenEnabled: src.classicTokenEnabled !== false,
    registrationEnabled: src.registrationEnabled !== false,
    manualApprovalEnabled: src.manualApprovalEnabled === true,
    maintenanceMode: maintenance,
    maintenanceModeEnabled: maintenance,
    maintenanceMessage: String(src.maintenanceMessage || '').trim(),
    updatedAt: src.updatedAt || null,
    updatedBy: String(src.updatedBy || ''),
  };
}

export class AuthPolicyError extends Error {
  constructor(message, { code = 'AUTH_POLICY_ERROR', status = 403 } = {}) {
    super(message);
    this.name = 'AuthPolicyError';
    this.code = code;
    this.status = status;
  }
}

export function redactSecrets(input) {
  return String(input || '')
    .replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{8,}\b/g, '[REDACTED_TOKEN]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}\b/g, '[REDACTED_PAT]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
}

export function safeRtdbKey(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[.#$\[\]/\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return cleaned || `${fallback}_${Date.now()}`;
}

export function getAppCheckSiteKey() {
  if (typeof window !== 'undefined' && typeof window.__BDTOOL_APP_CHECK_SITE_KEY__ === 'string') {
    return window.__BDTOOL_APP_CHECK_SITE_KEY__.trim();
  }
  return DEFAULT_APP_CHECK_SITE_KEY;
}

export function validateFirebaseConfig(config = FIREBASE_CONFIG) {
  if (!config || typeof config !== 'object') {
    return { ok: false, code: 'FIREBASE_CONFIG_ERROR', message: 'Firebase configuration object is missing.' };
  }
  const required = ['apiKey', 'authDomain', 'databaseURL', 'projectId'];
  for (const field of required) {
    if (!String(config[field] || '').trim()) {
      return {
        ok: false,
        code: 'FIREBASE_CONFIG_ERROR',
        message: `Firebase configuration is missing "${field}".`,
      };
    }
  }
  if (!/^https:\/\/[a-z0-9.-]+/i.test(String(config.databaseURL))) {
    return {
      ok: false,
      code: 'FIREBASE_CONFIG_ERROR',
      message: 'Firebase Realtime Database URL is invalid.',
    };
  }
  return { ok: true };
}

let clientsPromise = null;
let lastFirebaseInitError = null;

export function getFirebaseInitError() {
  return lastFirebaseInitError;
}

export async function getFirebaseClients() {
  if (typeof window === 'undefined') return null;
  const cfgCheck = validateFirebaseConfig(FIREBASE_CONFIG);
  if (!cfgCheck.ok) {
    lastFirebaseInitError = new AuthPolicyError(cfgCheck.message, { code: cfgCheck.code, status: 500 });
    return null;
  }
  if (!clientsPromise) {
    lastFirebaseInitError = null;
    clientsPromise = (async () => {
      try {
        const [appMod, authMod, dbMod] = await Promise.all([
          import(`${FIREBASE_SDK_BASE}/firebase-app.js`),
          import(`${FIREBASE_SDK_BASE}/firebase-auth.js`),
          import(`${FIREBASE_SDK_BASE}/firebase-database.js`),
        ]);
        const fbApp = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(FIREBASE_CONFIG);
        const auth = authMod.getAuth(fbApp);
        const db = dbMod.getDatabase(fbApp, FIREBASE_CONFIG.databaseURL);

        let appCheck = null;
        let appCheckMod = null;
        const siteKey = getAppCheckSiteKey();
        if (siteKey) {
          try {
            appCheckMod = await import(`${FIREBASE_SDK_BASE}/firebase-app-check.js`);
            appCheck = appCheckMod.initializeAppCheck(fbApp, {
              provider: new appCheckMod.ReCaptchaV3Provider(siteKey),
              isTokenAutoRefreshEnabled: true,
            });
          } catch {
            appCheck = null;
          }
        }

        return {
          app: fbApp,
          auth,
          db,
          databaseURL: FIREBASE_CONFIG.databaseURL,
          appMod,
          authMod,
          dbMod,
          appCheck,
          appCheckMod,
        };
      } catch (err) {
        clientsPromise = null;
        lastFirebaseInitError = new AuthPolicyError(
          redactSecrets(err?.message || 'Could not load Firebase Authentication or Realtime Database SDK.'),
          { code: 'FIREBASE_CONFIG_ERROR', status: 500 },
        );
        return null;
      }
    })();
  }
  return clientsPromise;
}

export async function getCurrentIdToken(forceRefresh = false) {
  const clients = await getFirebaseClients();
  const user = clients?.auth?.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}
