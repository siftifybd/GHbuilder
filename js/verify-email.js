import { getFirebaseClients } from './firebase-config.js?v=17';
import {
  mapFirebaseAuthError,
  refreshEmailVerificationStatusFirebase,
  resendVerificationEmailFirebase,
} from './firebase-auth.js?v=18';

const THEME_KEY = 'ghb.theme';
const $ = (sel) => document.querySelector(sel);

function applySavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    const theme = saved === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
  } catch { /* ignore */ }
}

function showView(viewId) {
  for (const id of ['veProcessing', 'veSuccess', 'vePendingOrError']) {
    const el = $(`#${id}`);
    if (el) el.hidden = id !== viewId;
  }
}

function setFeedback(msg, isOk = false) {
  const box = $('#veFeedbackBox');
  if (!box) return;
  box.textContent = msg;
  box.classList.toggle('is-ok', isOk);
  box.hidden = !msg;
}

async function waitForUser() {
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
    }, 2400);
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

function startSuccessCountdown(email) {
  const emailEl = $('#veSuccessEmail');
  const countdownEl = $('#veCountdown');
  if (emailEl) emailEl.textContent = email || '';
  showView('veSuccess');

  let secs = 4;
  if (countdownEl) countdownEl.textContent = `Redirecting to your dashboard in ${secs}s…`;
  const timer = setInterval(() => {
    secs -= 1;
    if (secs <= 0) {
      clearInterval(timer);
      window.location.assign('../');
      return;
    }
    if (countdownEl) countdownEl.textContent = `Redirecting to your dashboard in ${secs}s…`;
  }, 1000);
}

async function checkStatus({ silentIfPending = true } = {}) {
  showView('veProcessing');
  setFeedback('');
  try {
    await waitForUser();
    const res = await refreshEmailVerificationStatusFirebase();
    if (!res.signedIn) {
      const icon = $('#veStateIcon');
      const badge = $('#veStateBadge');
      const title = $('#veStateTitle');
      const desc = $('#veStateDesc');
      const emailEl = $('#veStateEmail');
      const resendBtn = $('#veResendBtn');
      const refreshBtn = $('#veRefreshBtn');
      if (icon) icon.className = 'auth-hero-icon is-warn';
      if (badge) {
        badge.textContent = 'Sign In to Continue';
        badge.className = 'status-tag warn';
      }
      if (title) title.textContent = 'Email Action Processed';
      if (desc) desc.textContent = 'If you verified your email in another browser or device, sign in on BD Tool to continue to your dashboard.';
      if (emailEl) emailEl.hidden = true;
      if (resendBtn) resendBtn.hidden = true;
      if (refreshBtn) refreshBtn.hidden = true;
      showView('vePendingOrError');
      return;
    }

    if (res.emailVerified) {
      startSuccessCountdown(res.email);
      return;
    }

    const emailEl = $('#veStateEmail');
    if (emailEl) {
      emailEl.textContent = res.email || '';
      emailEl.hidden = !res.email;
    }
    if ($('#veResendBtn')) $('#veResendBtn').hidden = false;
    if ($('#veRefreshBtn')) $('#veRefreshBtn').hidden = false;
    showView('vePendingOrError');
    if (!silentIfPending) {
      setFeedback('Email is still unverified. Click the verification link in your inbox, then tap Refresh Status.');
    }
  } catch (err) {
    const mapped = mapFirebaseAuthError(err, 'verification_check');
    showView('vePendingOrError');
    setFeedback(mapped.message);
  }
}

$('#veRefreshBtn')?.addEventListener('click', async () => {
  const btn = $('#veRefreshBtn');
  if (btn) btn.disabled = true;
  await checkStatus({ silentIfPending: false });
  if (btn) btn.disabled = false;
});

$('#veResendBtn')?.addEventListener('click', async () => {
  const btn = $('#veResendBtn');
  if (!btn) return;
  btn.disabled = true;
  setFeedback('');
  try {
    const res = await resendVerificationEmailFirebase();
    if (res.alreadyVerified) {
      startSuccessCountdown(res.email);
      return;
    }
    setFeedback(`Verification email sent to ${res.email || 'your address'}. Check Inbox and Spam.`, true);
  } catch (err) {
    setFeedback(mapFirebaseAuthError(err, 'verification_send').message);
  } finally {
    btn.disabled = false;
  }
});

applySavedTheme();
checkStatus({ silentIfPending: true });
