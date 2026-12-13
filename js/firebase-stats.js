import {
  FIREBASE_CONFIG,
  getFirebaseClients,
} from './firebase-config.js?v=17';

export { FIREBASE_CONFIG };

const CACHE_KEY = 'ghb.totalBuildsCache';
const RTDB_STATS_PATH = 'system/publicStats/totalBuilds';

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

export function initFirebaseStats(onCount) {
  const cached = readCachedTotalBuilds();
  if (cached !== null && typeof onCount === 'function') {
    onCount(cached);
  }

  let unsub = null;
  let cancelled = false;

  getFirebaseClients().then((clients) => {
    if (cancelled || !clients?.db || !clients?.dbMod) return;
    const { db, dbMod } = clients;
    const statsRef = dbMod.ref(db, RTDB_STATS_PATH);
    unsub = dbMod.onValue(
      statsRef,
      (snap) => {
        const raw = snap.exists() ? snap.val() : 0;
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
  try {
    const clients = await getFirebaseClients();
    if (!clients?.auth?.currentUser || !clients?.db || !clients?.dbMod?.runTransaction) {
      return false;
    }
    const { db, dbMod } = clients;
    const statsRef = dbMod.ref(db, RTDB_STATS_PATH);
    await dbMod.runTransaction(statsRef, (curr) => Math.max(0, Math.floor(Number(curr) || 0)) + 1);
    return true;
  } catch {
    return false;
  }
}
