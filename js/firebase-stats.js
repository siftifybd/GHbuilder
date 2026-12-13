export const FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyB9HemcaXLHEyJuxKuBLa-Hh4Pp_A1uzYo',
  authDomain: 'apk-builder-gh.firebaseapp.com',
  projectId: 'apk-builder-gh',
  storageBucket: 'apk-builder-gh.firebasestorage.app',
  messagingSenderId: '249667040465',
  appId: '1:249667040465:web:906d683c981302f036c1f0',
  measurementId: 'G-TV9T1YQMLZ',
});

const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/11.6.0';
const CACHE_KEY = 'ghb.totalBuildsCache';
const STATS_COLLECTION = 'stats';
const STATS_DOC = 'builds';

/**
 * Formats total build count:
 * - Up to 99,999: exact integer digits (e.g. "9898", "99999")
 * - Above 99,999: YouTube-style compact notation (e.g. "100K", "1.2M", "12M", "1B")
 */
export function formatTotalBuildCount(rawCount) {
  const n = Math.max(0, Math.floor(Number(rawCount) || 0));
  if (!Number.isFinite(n)) return '0';
  if (n <= 99999) return String(n);
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K`;
  if (n < 10_000_000) {
    const val = (Math.floor(n / 100_000) / 10).toFixed(1).replace(/\.0$/, '');
    return `${val}M`;
  }
  if (n < 1_000_000_000) return `${Math.floor(n / 1_000_000)}M`;
  if (n < 10_000_000_000) {
    const val = (Math.floor(n / 100_000_000) / 10).toFixed(1).replace(/\.0$/, '');
    return `${val}B`;
  }
  return `${Math.floor(n / 1_000_000_000)}B`;
}

export function formatTotalBuildDisplay(rawCount) {
  return `${formatTotalBuildCount(rawCount)}+ APK`;
}

export function readCachedTotalBuilds() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw === null) return null;
    const num = Math.floor(Number(raw));
    return Number.isFinite(num) && num >= 0 ? num : null;
  } catch {
    return null;
  }
}

function writeCachedTotalBuilds(count) {
  try {
    const num = Math.max(0, Math.floor(Number(count) || 0));
    localStorage.setItem(CACHE_KEY, String(num));
  } catch {
    /* ignore storage errors */
  }
}

let sdkPromise = null;

async function getFirebaseClient() {
  if (typeof window === 'undefined') return null;
  if (!sdkPromise) {
    sdkPromise = (async () => {
      try {
        const [{ initializeApp, getApps }, firestoreMod] = await Promise.all([
          import(`${FIREBASE_SDK_BASE}/firebase-app.js`),
          import(`${FIREBASE_SDK_BASE}/firebase-firestore.js`),
        ]);
        const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
        const db = firestoreMod.getFirestore(app);
        return { app, db, firestoreMod };
      } catch {
        return null;
      }
    })();
  }
  return sdkPromise;
}

export function initFirebaseStats(onCount) {
  const cached = readCachedTotalBuilds();
  if (cached !== null && typeof onCount === 'function') {
    onCount(cached);
  }

  let unsub = null;
  let cancelled = false;

  getFirebaseClient().then((client) => {
    if (cancelled || !client) return;
    const { db, firestoreMod } = client;
    const ref = firestoreMod.doc(db, STATS_COLLECTION, STATS_DOC);
    unsub = firestoreMod.onSnapshot(
      ref,
      (snap) => {
        const raw = snap.exists() ? snap.data()?.total : 0;
        const count = Math.max(0, Math.floor(Number(raw) || 0));
        writeCachedTotalBuilds(count);
        if (typeof onCount === 'function') onCount(count);
      },
      () => {
        /* ignore offline/permission transient errors so UI stays responsive */
      },
    );
  });

  return () => {
    cancelled = true;
    if (typeof unsub === 'function') {
      try { unsub(); } catch { /* ignore */ }
    }
  };
}

export async function incrementTotalBuildCount() {
  const client = await getFirebaseClient();
  if (!client) return false;
  const { db, firestoreMod } = client;
  const ref = firestoreMod.doc(db, STATS_COLLECTION, STATS_DOC);
  try {
    await firestoreMod.setDoc(
      ref,
      {
        total: firestoreMod.increment(1),
        updatedAt: firestoreMod.serverTimestamp(),
      },
      { merge: true },
    );
    return true;
  } catch {
    return false;
  }
}
