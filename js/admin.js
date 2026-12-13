import {
  DEFAULT_SYSTEM_SETTINGS,
  FIREBASE_CONFIG,
  getFirebaseClients,
  getFirebaseInitError,
  normalizeSystemSettings,
  redactSecrets,
  safeRtdbKey,
} from './firebase-config.js?v=17';

export const ADMIN_AUTH_STATES = Object.freeze({
  INITIALIZING: 'INITIALIZING',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  AUTHENTICATED: 'AUTHENTICATED',
  VERIFYING_ADMIN: 'VERIFYING_ADMIN',
  AUTHORIZED: 'AUTHORIZED',
  DASHBOARD: 'DASHBOARD',
  ERROR: 'ERROR',
});

export class AdminAuthError extends Error {
  constructor(code, message, { showVerifyBtn = false, cause = null } = {}) {
    super(message);
    this.name = 'AdminAuthError';
    this.code = code;
    this.showVerifyBtn = Boolean(showVerifyBtn);
    if (cause) this.cause = cause;
  }
}

const DEFAULT_VERIFY_TIMEOUT_MS = 8000;

function getDoc() {
  return adminState.doc || (typeof document !== 'undefined' ? document : null);
}

const $ = (sel) => getDoc()?.querySelector?.(sel) || null;
const $$ = (sel) => Array.from(getDoc()?.querySelectorAll?.(sel) || []);
const createEl = (tag) => getDoc()?.createElement?.(tag);

export const adminState = {
  authState: ADMIN_AUTH_STATES.INITIALIZING,
  verificationSeq: 0,
  authActionInProgress: false,
  initialized: false,
  authUnsub: null,
  doc: null,
  timeoutMs: DEFAULT_VERIFY_TIMEOUT_MS,
  fetchImpl: undefined,
  currentAdmin: null,
  settings: { ...DEFAULT_SYSTEM_SETTINGS },
  overview: null,
  users: [],
  usersMap: {},
  admins: [],
  builds: [],
  logs: [],
  announcements: [],
  activeTab: 'overview',
  clients: null,
};

function isDevDiagnosticsEnabled() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.__BDTOOL_DEBUG_ADMIN__ === true) return true;
    const host = typeof location !== 'undefined' ? String(location.hostname || '') : '';
    return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.run.app');
  } catch {
    return false;
  }
}

function diagLog(level, event, meta = {}) {
  if (!isDevDiagnosticsEnabled() && level === 'info') return;
  const safeMeta = {};
  for (const [k, v] of Object.entries(meta || {})) {
    if (/token|password|secret|credential|authheader/i.test(k)) continue;
    safeMeta[k] = typeof v === 'string' ? redactSecrets(v) : v;
  }
  const fn = typeof console?.[level] === 'function' ? console[level].bind(console) : console.log.bind(console);
  fn(`[BDTOOL Admin] ${event}`, safeMeta);
}

function setAuthState(nextState, bootDetail = '') {
  adminState.authState = nextState;
  const titleEl = $('#adminBootTitle');
  const msgEl = $('#adminBootMessage');
  if (nextState === ADMIN_AUTH_STATES.INITIALIZING) {
    if (titleEl) titleEl.textContent = 'Initializing Admin Session';
    if (msgEl && bootDetail) msgEl.textContent = bootDetail;
  } else if (nextState === ADMIN_AUTH_STATES.AUTHENTICATED || nextState === ADMIN_AUTH_STATES.VERIFYING_ADMIN) {
    if (titleEl) titleEl.textContent = 'Verifying Admin Authorization';
    if (msgEl && bootDetail) msgEl.textContent = bootDetail;
  } else if (nextState === ADMIN_AUTH_STATES.AUTHORIZED) {
    if (titleEl) titleEl.textContent = 'Opening Admin Dashboard';
    if (msgEl && bootDetail) msgEl.textContent = bootDetail;
  }
  diagLog('info', `state -> ${nextState}`, bootDetail ? { detail: bootDetail } : {});
}

export function withTimeout(promise, ms, code = 'NETWORK_TIMEOUT', message = 'Operation timed out.') {
  const timeoutMs = Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_VERIFY_TIMEOUT_MS;
  let timerId = null;
  return Promise.race([
    Promise.resolve(promise).finally(() => {
      if (timerId !== null) clearTimeout(timerId);
    }),
    new Promise((_, reject) => {
      timerId = setTimeout(() => {
        reject(new AdminAuthError(code, message));
      }, timeoutMs);
    }),
  ]);
}

export function classifyAdminError(err) {
  if (err instanceof AdminAuthError) {
    return {
      code: err.code,
      message: redactSecrets(err.message),
      showVerifyBtn: Boolean(err.showVerifyBtn),
    };
  }
  const rawCode = String(err?.code || '').toLowerCase();
  const rawMsg = redactSecrets(String(err?.message || ''));
  const lowerMsg = rawMsg.toLowerCase();

  if (
    rawCode === 'firebase_config_error' ||
    rawCode.includes('invalid-api-key') ||
    rawCode.includes('app/no-app') ||
    rawCode.includes('configuration') ||
    lowerMsg.includes('firebase configuration')
  ) {
    return {
      code: 'FIREBASE_CONFIG_ERROR',
      message: 'Configuration Error (FIREBASE_CONFIG_ERROR): Firebase project configuration or SDK failed to initialize.',
      showVerifyBtn: false,
    };
  }

  if (rawCode === 'network_timeout' || lowerMsg.includes('timed out') || err?.name === 'AbortError') {
    return {
      code: 'NETWORK_TIMEOUT',
      message: 'Verification Timed Out (NETWORK_TIMEOUT): Could not reach Firebase Realtime Database in time. Check your connection and try again.',
      showVerifyBtn: false,
    };
  }

  if (
    rawCode === 'permission_denied' ||
    rawCode === 'permission-denied' ||
    rawCode.includes('permission') ||
    lowerMsg.includes('permission_denied') ||
    lowerMsg.includes('permission denied')
  ) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Access Denied (PERMISSION_DENIED): Realtime Database security rules denied access to /admins/{uid}. Ensure your /admins/{uid} record exists with your verified email.',
      showVerifyBtn: false,
    };
  }

  if (
    rawCode.includes('network-request-failed') ||
    rawCode === 'network_error' ||
    lowerMsg.includes('network') ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('disconnected')
  ) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Network Error (NETWORK_ERROR): Unable to reach Firebase services. Check your internet connection and try again.',
      showVerifyBtn: false,
    };
  }

  if (rawCode === 'auth/popup-closed-by-user' || rawCode === 'auth/cancelled-popup-request') {
    return {
      code: 'AUTH_CANCELLED',
      message: 'Sign-in was cancelled before completing.',
      showVerifyBtn: false,
    };
  }

  if (rawCode === 'auth/unauthorized-domain') {
    return {
      code: 'FIREBASE_CONFIG_ERROR',
      message: 'Configuration Error (UNAUTHORIZED_DOMAIN): Add this domain under Firebase Console → Authentication → Settings → Authorized domains.',
      showVerifyBtn: false,
    };
  }

  if (rawCode.includes('invalid-credential') || rawCode.includes('wrong-password') || rawCode.includes('user-not-found')) {
    return {
      code: 'AUTH_INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
      showVerifyBtn: false,
    };
  }

  if (rawCode.includes('too-many-requests')) {
    return {
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many sign-in attempts. Please wait a moment and try again.',
      showVerifyBtn: false,
    };
  }

  return {
    code: rawCode ? rawCode.toUpperCase() : 'AUTH_ERROR',
    message: rawMsg || 'Access Denied: Unable to verify Admin authorization.',
    showVerifyBtn: Boolean(err?.showVerifyBtn),
  };
}

function initTheme() {
  let saved = 'light';
  try {
    saved = localStorage.getItem('ghb.theme') === 'dark' ? 'dark' : 'light';
  } catch { /* ignore */ }
  getDoc()?.documentElement?.setAttribute('data-theme', saved);
}

function toggleTheme() {
  const root = getDoc()?.documentElement;
  if (!root) return;
  const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  root.setAttribute('data-theme', next);
  try { localStorage.setItem('ghb.theme', next); } catch { /* ignore */ }
}

function notify(msg, isError = false) {
  const el = $('#adminNotice');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { el.hidden = true; }, 4500);
}

function setBusy(btn, busy, label = 'Please wait…') {
  if (!btn) return;
  btn.disabled = busy;
  if (busy) {
    btn.dataset.orig ??= btn.textContent;
    btn.textContent = label;
  } else if (btn.dataset.orig) {
    btn.textContent = btn.dataset.orig;
    delete btn.dataset.orig;
  }
}

function showView(view) {
  const bootEl = $('#adminBootSection');
  const loginEl = $('#adminLoginSection');
  const dashEl = $('#adminDashboardSection');
  const sessEl = $('#adminSessionBox');
  if (bootEl) bootEl.hidden = view !== 'boot';
  if (loginEl) loginEl.hidden = view !== 'login';
  if (dashEl) dashEl.hidden = view !== 'dashboard';
  if (sessEl) sessEl.hidden = view !== 'dashboard';
}

function showLoginError(message, showVerifyBtn = false) {
  const el = $('#adminLoginError');
  const vBtn = $('#adminVerifyEmailBtn');
  if (vBtn) vBtn.hidden = !showVerifyBtn;
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.hidden = true;
    return;
  }
  el.textContent = redactSecrets(message);
  el.hidden = false;
}

function formatDate(val) {
  if (!val) return '—';
  const ts = typeof val === 'number' ? val : Date.parse(val);
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString();
}

function statusPill(text, tone = '') {
  const span = createEl('span');
  span.className = `status-tag ${tone}`.trim();
  span.textContent = text;
  return span;
}

function selectAdminTab(tab) {
  if (tab === 'admins' && adminState.currentAdmin?.role !== 'super_admin') {
    tab = 'overview';
  }
  adminState.activeTab = tab;
  $$('.admin-nav-btn').forEach((btn) => {
    const active = btn.dataset.admintab === tab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  $$('.admin-pane').forEach((pane) => {
    pane.hidden = pane.dataset.adminpane !== tab;
  });
}

async function appendAdminLog(action, target = '', details = '') {
  const clients = adminState.clients;
  const admin = adminState.currentAdmin;
  if (!clients?.db || !clients?.dbMod || !admin) return;
  const ts = Date.now();
  const id = `log_${ts}_${Math.random().toString(36).slice(2, 7)}`;
  const entry = {
    id,
    actorUid: admin.uid,
    actorEmail: admin.email,
    action: String(action).slice(0, 64),
    target: String(target || '').slice(0, 120),
    details: redactSecrets(String(details || '')).slice(0, 320),
    createdAt: ts,
  };
  await withTimeout(
    clients.dbMod.set(clients.dbMod.ref(clients.db, `adminLogs/${id}`), entry),
    3000,
    'NETWORK_TIMEOUT',
    'Log write timed out.',
  ).catch(() => {});
}

function renderOverview() {
  const ov = adminState.overview;
  if (!ov) return;
  const st = ov.stats || {};
  $('#statTotalUsers').textContent = String(st.totalUsers || 0);
  $('#statActiveUsers').textContent = String(st.activeUsers || 0);
  $('#statPendingUsers').textContent = String(st.pendingApprovals || 0);
  $('#statSuspendedUsers').textContent = String(st.suspendedUsers || 0);
  $('#statTotalProjects').textContent = String(st.totalProjects || 0);
  $('#statTotalBuilds').textContent = String(st.totalBuilds || 0);
  $('#statBuildsBreakdown').textContent = `${st.successfulBuilds || 0} ok · ${st.failedBuilds || 0} failed`;

  const s = ov.settings || adminState.settings;
  const sumMount = $('#overviewSwitchesList');
  sumMount.replaceChildren();
  const items = [
    ['Google Login', s.googleLoginEnabled],
    ['GitHub OAuth Login', s.githubOAuthEnabled],
    ['Classic Token Login', s.classicTokenEnabled],
    ['New User Registration', s.registrationEnabled],
    ['Manual User Approval', s.manualApprovalEnabled],
    ['Maintenance Mode', s.maintenanceMode, true],
  ];
  for (const [label, enabled, isWarn] of items) {
    const row = createEl('div');
    row.className = 'switch-summary-row';
    const strong = createEl('strong');
    strong.textContent = label;
    const tone = enabled ? (isWarn ? 'bad' : 'ok') : (isWarn ? 'ok' : 'warn');
    row.append(strong, statusPill(enabled ? 'ON' : 'OFF', tone));
    sumMount.appendChild(row);
  }

  const logsMount = $('#overviewRecentLogs');
  logsMount.replaceChildren();
  const recent = ov.recentLogs || [];
  if (recent.length === 0) {
    const li = createEl('li');
    li.textContent = 'No admin activity logged yet.';
    logsMount.appendChild(li);
  } else {
    for (const log of recent.slice(0, 8)) {
      const li = createEl('li');
      const strong = createEl('strong');
      strong.textContent = `${log.action} · ${log.actorEmail || 'system'}`;
      const meta = createEl('div');
      meta.className = 'hint';
      meta.textContent = `${redactSecrets(log.details || '')} (${formatDate(log.createdAt)})`;
      li.append(strong, meta);
      logsMount.appendChild(li);
    }
  }
}

function renderSettingsForm() {
  const s = adminState.settings || DEFAULT_SYSTEM_SETTINGS;
  const isSuper = adminState.currentAdmin?.role === 'super_admin';

  $('#swGoogleLogin').checked = s.googleLoginEnabled !== false;
  $('#swGithubOAuth').checked = s.githubOAuthEnabled !== false;
  $('#swClassicToken').checked = s.classicTokenEnabled !== false;
  $('#swRegistration').checked = s.registrationEnabled !== false;
  $('#swManualApproval').checked = s.manualApprovalEnabled === true;
  $('#swMaintenance').checked = s.maintenanceMode === true;
  $('#cfgMaintenanceMsg').value = s.maintenanceMessage || '';

  const readonlyHint = $('#settingsSuperOnlyHint');
  if (readonlyHint) readonlyHint.hidden = isSuper;
  const saveBtn = $('#saveSettingsBtn');
  if (saveBtn) saveBtn.disabled = !isSuper;
  $$('#adminSettingsForm input').forEach((el) => {
    el.disabled = !isSuper;
  });
}

function renderUsersTable() {
  const body = $('#usersTableBody');
  const empty = $('#usersEmptyHint');
  body.replaceChildren();
  const q = ($('#userSearchInput').value || '').trim().toLowerCase();
  const filter = $('#userStatusFilter').value || 'all';

  const rows = adminState.users.filter((u) => {
    if (filter !== 'all' && u.accountStatus !== filter && u.approvalStatus !== filter) return false;
    if (!q) return true;
    return `${u.uid} ${u.githubUsername} ${u.displayName} ${u.email}`.toLowerCase().includes(q);
  });

  empty.hidden = rows.length > 0;
  for (const u of rows) {
    const tr = createEl('tr');

    const tdUser = createEl('td');
    const userStack = createEl('div');
    userStack.className = 'admin-cell-stack';
    const nameEl = createEl('strong');
    nameEl.textContent = u.displayName || u.githubUsername || u.uid;
    const handleEl = createEl('span');
    handleEl.className = 'hint mono-text';
    handleEl.textContent = u.githubUsername ? `@${u.githubUsername} · ${u.uid}` : u.uid;
    userStack.append(nameEl, handleEl);
    tdUser.appendChild(userStack);

    const tdAuth = createEl('td');
    const authStack = createEl('div');
    authStack.className = 'admin-cell-stack';
    const emailEl = createEl('span');
    emailEl.textContent = u.email || '—';
    const methodEl = createEl('span');
    methodEl.className = 'hint';
    methodEl.textContent = u.authMethod;
    authStack.append(emailEl, methodEl);
    tdAuth.appendChild(authStack);

    const tdStatus = createEl('td');
    const tone = u.accountStatus === 'active' ? 'ok' : u.accountStatus === 'pending' ? 'warn' : 'bad';
    tdStatus.appendChild(statusPill(`${u.accountStatus} / ${u.approvalStatus}`, tone));

    const tdCounts = createEl('td');
    tdCounts.className = 'tabular-num';
    tdCounts.textContent = `${u.projectCount} proj · ${u.buildCount} builds`;

    const tdLast = createEl('td');
    tdLast.className = 'hint';
    tdLast.textContent = formatDate(u.lastActivity || u.createdAt);

    const tdAct = createEl('td');
    const actRow = createEl('div');
    actRow.className = 'admin-actions-row';

    if (u.approvalStatus === 'pending' || u.accountStatus === 'pending') {
      const appBtn = createEl('button');
      appBtn.type = 'button';
      appBtn.className = 'btn btn-primary btn-sm';
      appBtn.textContent = 'Approve';
      appBtn.addEventListener('click', () => handleUserAction(u.uid, 'approve', appBtn));
      actRow.appendChild(appBtn);

      const rejBtn = createEl('button');
      rejBtn.type = 'button';
      rejBtn.className = 'btn btn-sm btn-danger-ghost';
      rejBtn.textContent = 'Reject';
      rejBtn.addEventListener('click', () => handleUserAction(u.uid, 'reject', rejBtn));
      actRow.appendChild(rejBtn);
    }

    if (u.accountStatus !== 'suspended') {
      const susBtn = createEl('button');
      susBtn.type = 'button';
      susBtn.className = 'btn btn-sm btn-danger-ghost';
      susBtn.textContent = 'Suspend';
      susBtn.addEventListener('click', () => handleUserAction(u.uid, 'suspend', susBtn));
      actRow.appendChild(susBtn);
    } else {
      const reactBtn = createEl('button');
      reactBtn.type = 'button';
      reactBtn.className = 'btn btn-primary btn-sm';
      reactBtn.textContent = 'Reactivate';
      reactBtn.addEventListener('click', () => handleUserAction(u.uid, 'reactivate', reactBtn));
      actRow.appendChild(reactBtn);
    }

    const viewBtn = createEl('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn btn-sm';
    viewBtn.textContent = 'Inspect';
    viewBtn.addEventListener('click', () => inspectUser(u.uid));
    actRow.appendChild(viewBtn);

    tdAct.appendChild(actRow);
    tr.append(tdUser, tdAuth, tdStatus, tdCounts, tdLast, tdAct);
    body.appendChild(tr);
  }
}

function renderAdminsTable() {
  const body = $('#adminsTableBody');
  if (!body) return;
  body.replaceChildren();
  const selfUid = adminState.currentAdmin?.uid;
  for (const adm of adminState.admins) {
    const tr = createEl('tr');

    const tdEmail = createEl('td');
    const st = createEl('div');
    st.className = 'admin-cell-stack';
    const e = createEl('strong');
    e.textContent = adm.email;
    const n = createEl('span');
    n.className = 'hint';
    n.textContent = adm.displayName || '';
    st.append(e, n);
    tdEmail.appendChild(st);

    const tdUid = createEl('td');
    tdUid.className = 'mono-text';
    tdUid.textContent = adm.uid;

    const tdRole = createEl('td');
    tdRole.appendChild(statusPill(adm.role, adm.role === 'super_admin' ? 'ok' : ''));

    const tdStatus = createEl('td');
    tdStatus.appendChild(statusPill(adm.status, adm.status === 'active' ? 'ok' : 'bad'));

    const tdCreated = createEl('td');
    tdCreated.className = 'hint';
    tdCreated.textContent = formatDate(adm.createdAt);

    const tdAct = createEl('td');
    const row = createEl('div');
    row.className = 'admin-actions-row';
    const isSelf = adm.uid === selfUid;

    const roleBtn = createEl('button');
    roleBtn.type = 'button';
    roleBtn.className = 'btn btn-sm';
    roleBtn.textContent = adm.role === 'super_admin' ? 'Set Admin' : 'Make Super Admin';
    roleBtn.disabled = isSelf && adm.role === 'super_admin';
    roleBtn.addEventListener('click', () => manageAdminAction({
      action: 'set_role',
      uid: adm.uid,
      role: adm.role === 'super_admin' ? 'admin' : 'super_admin',
    }, roleBtn));

    const statBtn = createEl('button');
    statBtn.type = 'button';
    statBtn.className = 'btn btn-sm';
    statBtn.textContent = adm.status === 'active' ? 'Disable' : 'Reactivate';
    statBtn.disabled = isSelf && adm.status === 'active';
    statBtn.addEventListener('click', () => manageAdminAction({
      action: 'set_status',
      uid: adm.uid,
      status: adm.status === 'active' ? 'disabled' : 'active',
    }, statBtn));

    const remBtn = createEl('button');
    remBtn.type = 'button';
    remBtn.className = 'btn btn-sm btn-danger-ghost';
    remBtn.textContent = 'Remove';
    remBtn.disabled = isSelf;
    remBtn.addEventListener('click', () => manageAdminAction({
      action: 'remove',
      uid: adm.uid,
    }, remBtn));

    row.append(roleBtn, statBtn, remBtn);
    tdAct.appendChild(row);
    tr.append(tdEmail, tdUid, tdRole, tdStatus, tdCreated, tdAct);
    body.appendChild(tr);
  }
}

function renderGitHubConfig() {
  const mount = $('#githubStatusGrid');
  if (!mount) return;
  const s = adminState.settings || DEFAULT_SYSTEM_SETTINGS;
  mount.replaceChildren();
  const cards = [
    ['Google Login (Firebase Auth)', s.googleLoginEnabled ? 'Enabled' : 'Disabled', s.googleLoginEnabled ? 'ok' : 'warn'],
    ['GitHub OAuth Login (Identity)', s.githubOAuthEnabled ? 'Enabled' : 'Disabled', s.githubOAuthEnabled ? 'ok' : 'warn'],
    ['Classic Token Login (Browser PAT)', s.classicTokenEnabled ? 'Enabled' : 'Disabled', s.classicTokenEnabled ? 'ok' : 'warn'],
    ['GitHub Actions Build System', 'Direct GitHub API (User Workspace)', 'ok'],
    ['GitHub App Private Key / OAuth Token Exchange', 'Requires Future Backend (No Cloud Functions)', 'warn'],
    ['Admin Authorization Model', 'RTDB /admins/{uid} (No Custom Claims)', 'ok'],
  ];
  for (const [label, value, tone] of cards) {
    const card = createEl('div');
    card.className = 'card stat-card';
    const l = createEl('span');
    l.className = 'stat-label';
    l.textContent = label;
    const p = statusPill(value, tone);
    card.append(l, p);
    mount.appendChild(card);
  }
}

function renderBuildsTable() {
  const body = $('#buildsTableBody');
  const empty = $('#buildsEmptyHint');
  body.replaceChildren();
  const filter = ($('#buildStatusFilter')?.value || 'all').toLowerCase();
  const builds = (adminState.builds || []).filter((b) => {
    if (filter === 'all') return true;
    const isOk = b.status === 'completed' && b.conclusion === 'success';
    const isFail = b.status === 'completed' && b.conclusion && b.conclusion !== 'success';
    if (filter === 'success') return isOk;
    if (filter === 'failed') return isFail;
    if (filter === 'queued') return !isOk && !isFail;
    return true;
  });
  empty.hidden = builds.length > 0;

  for (const b of builds) {
    const tr = createEl('tr');

    const tdApp = createEl('td');
    const st = createEl('div');
    st.className = 'admin-cell-stack';
    const n = createEl('strong');
    n.textContent = b.appName || b.id;
    const p = createEl('span');
    p.className = 'hint mono-text';
    p.textContent = `${b.packageName || '—'} · ${b.id}`;
    st.append(n, p);
    tdApp.appendChild(st);

    const tdUser = createEl('td');
    tdUser.className = 'mono-text';
    tdUser.textContent = b.githubUsername ? `@${b.githubUsername}` : b.uid;

    const tdOut = createEl('td');
    tdOut.textContent = `${String(b.outputFormat || 'apk').toUpperCase()} · ${b.buildVariant || 'release'}`;

    const tdSt = createEl('td');
    const isOk = b.status === 'completed' && b.conclusion === 'success';
    const isFail = b.status === 'completed' && b.conclusion && b.conclusion !== 'success';
    tdSt.appendChild(statusPill(isOk ? 'Success' : isFail ? 'Failed' : b.status || 'queued', isOk ? 'ok' : isFail ? 'bad' : 'warn'));

    const tdDate = createEl('td');
    tdDate.className = 'hint';
    tdDate.textContent = formatDate(b.createdAt);

    const tdInfo = createEl('td');
    const infoRow = createEl('div');
    infoRow.className = 'admin-cell-stack';
    if (b.logUrl && /^https:\/\/github\.com\//.test(String(b.logUrl))) {
      const a = createEl('a');
      a.href = b.logUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'GitHub Run Log';
      infoRow.appendChild(a);
    }
    if (b.failureReason) {
      const err = createEl('span');
      err.className = 'hint';
      err.textContent = redactSecrets(b.failureReason);
      infoRow.appendChild(err);
    }
    tdInfo.appendChild(infoRow);

    tr.append(tdApp, tdUser, tdOut, tdSt, tdDate, tdInfo);
    body.appendChild(tr);
  }
}

function renderLogsTable() {
  const body = $('#logsTableBody');
  const empty = $('#logsEmptyHint');
  body.replaceChildren();
  const logs = adminState.logs || [];
  empty.hidden = logs.length > 0;
  for (const log of logs) {
    const tr = createEl('tr');
    const tdTime = createEl('td');
    tdTime.className = 'hint';
    tdTime.textContent = formatDate(log.createdAt);

    const tdActor = createEl('td');
    tdActor.textContent = log.actorEmail || log.actorUid;

    const tdAction = createEl('td');
    tdAction.className = 'mono-text';
    tdAction.textContent = log.action;

    const tdTarget = createEl('td');
    tdTarget.className = 'mono-text';
    tdTarget.textContent = log.target || '—';

    const tdDetails = createEl('td');
    tdDetails.textContent = redactSecrets(log.details || '');

    tr.append(tdTime, tdActor, tdAction, tdTarget, tdDetails);
    body.appendChild(tr);
  }
}

function renderAnnouncementsList() {
  const list = $('#announcementsList');
  list.replaceChildren();
  const items = adminState.announcements || [];
  if (items.length === 0) {
    const li = createEl('li');
    li.className = 'card hint';
    li.textContent = 'No announcements yet.';
    list.appendChild(li);
    return;
  }
  for (const ann of items) {
    const li = createEl('li');
    li.className = 'build-item';
    const top = createEl('div');
    top.className = 'build-top';
    const title = createEl('strong');
    title.textContent = ann.title;
    const tone = ann.active ? (ann.severity === 'danger' ? 'bad' : ann.severity === 'warning' ? 'warn' : 'ok') : '';
    const pill = statusPill(ann.active ? `Active (${ann.severity})` : 'Disabled', tone);
    top.append(title, pill);

    const msg = createEl('p');
    msg.className = 'muted';
    msg.textContent = ann.message;

    const actions = createEl('div');
    actions.className = 'build-actions';

    const editBtn = createEl('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-sm';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      $('#annEditId').value = ann.id;
      $('#annTitleInput').value = ann.title;
      $('#annSeveritySelect').value = ann.severity || 'info';
      $('#annMessageInput').value = ann.message;
      $('#annFormHeading').textContent = 'Edit Announcement';
      $('#annSubmitBtn').textContent = 'Update Announcement';
      $('#annCancelEditBtn').hidden = false;
    });

    const togBtn = createEl('button');
    togBtn.type = 'button';
    togBtn.className = 'btn btn-sm';
    togBtn.textContent = ann.active ? 'Disable' : 'Publish';
    togBtn.addEventListener('click', () => manageAnnouncement({ action: 'toggle', ann }, togBtn));

    const delBtn = createEl('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-danger-ghost';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => manageAnnouncement({ action: 'delete', ann }, delBtn));

    actions.append(editBtn, togBtn, delBtn);
    li.append(top, msg, actions);
    list.appendChild(li);
  }
}

async function refreshAllData() {
  const clients = adminState.clients;
  if (!clients?.db || !clients?.dbMod || !adminState.currentAdmin) return;
  const { db, dbMod } = clients;
  const isSuper = adminState.currentAdmin.role === 'super_admin';
  const readTimeout = adminState.timeoutMs || DEFAULT_VERIFY_TIMEOUT_MS;
  const safeRead = (path) =>
    withTimeout(
      dbMod.get(dbMod.ref(db, path)),
      readTimeout,
      'NETWORK_TIMEOUT',
      `Timed out loading ${path}`,
    ).catch((err) => {
      diagLog('warn', `dashboard read failed for ${path}`, { code: err?.code || 'READ_FAILED' });
      return null;
    });

  const [settingsSnap, usersSnap, buildsSnap, logsSnap, statsSnap, annsSnap, adminsSnap] = await Promise.all([
    safeRead('system/settings'),
    safeRead('users'),
    safeRead('builds'),
    safeRead('adminLogs'),
    safeRead('system/publicStats/totalBuilds'),
    safeRead('system/announcements'),
    isSuper ? safeRead('admins') : Promise.resolve(null),
  ]);

  const settings = normalizeSystemSettings(settingsSnap && settingsSnap.exists() ? settingsSnap.val() : {});
  adminState.settings = settings;

  const usersRaw = usersSnap && usersSnap.exists() ? usersSnap.val() : {};
  adminState.usersMap = usersRaw || {};
  const usersList = [];
  let activeUsers = 0;
  let pendingApprovals = 0;
  let suspendedUsers = 0;
  let totalProjects = 0;

  for (const [uid, u] of Object.entries(usersRaw || {})) {
    if (!u || typeof u !== 'object') continue;
    const profile = u.profile || {};
    const status = u.status || {};
    const connections = u.connections || {};
    const accountStatus = status.accountStatus || 'active';
    const approvalStatus = status.approvalStatus || 'approved';

    if (accountStatus === 'suspended') suspendedUsers += 1;
    else if (approvalStatus === 'pending' || accountStatus === 'pending') pendingApprovals += 1;
    else if (accountStatus === 'active') activeUsers += 1;

    const projectCount = u.projects ? Object.keys(u.projects).length : 0;
    const buildCount = u.builds ? Object.keys(u.builds).length : 0;
    totalProjects += projectCount;

    usersList.push({
      uid,
      githubUsername: profile.githubUsername || '',
      displayName: profile.displayName || profile.githubUsername || profile.email || uid,
      email: profile.email || '',
      authMethod: connections.authMethod || profile.loginMethod || 'unknown',
      accountStatus,
      approvalStatus,
      projectCount,
      buildCount,
      createdAt: profile.createdAt || status.createdAt || '',
      lastActivity: profile.lastActivity || '',
    });
  }
  usersList.sort((a, b) => Number(b.lastActivity || b.createdAt || 0) - Number(a.lastActivity || a.createdAt || 0));
  adminState.users = usersList;

  const buildsRaw = buildsSnap && buildsSnap.exists() ? buildsSnap.val() : {};
  const builds = Object.values(buildsRaw || {})
    .filter(Boolean)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  adminState.builds = builds;

  const successfulBuilds = builds.filter((b) => b.status === 'completed' && b.conclusion === 'success').length;
  const failedBuilds = builds.filter((b) => b.status === 'completed' && b.conclusion && b.conclusion !== 'success').length;
  const statCount = statsSnap && statsSnap.exists() ? Number(statsSnap.val()) || 0 : 0;

  const logsRaw = logsSnap && logsSnap.exists() ? logsSnap.val() : {};
  const logs = Object.values(logsRaw || {})
    .filter(Boolean)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 100);
  adminState.logs = logs;

  const annsRaw = annsSnap && annsSnap.exists() ? annsSnap.val() : {};
  adminState.announcements = Object.values(annsRaw || {})
    .filter(Boolean)
    .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));

  if (isSuper) {
    const rawAdmins = adminsSnap && adminsSnap.exists() ? adminsSnap.val() || {} : {};
    adminState.admins = Object.entries(rawAdmins)
      .filter(([, v]) => Boolean(v))
      .map(([uid, v]) => ({ uid, ...v }))
      .sort((a, b) => (a.role === 'super_admin' ? -1 : 1));
  }

  adminState.overview = {
    stats: {
      totalUsers: usersList.length,
      activeUsers,
      pendingApprovals,
      suspendedUsers,
      totalProjects,
      totalBuilds: Math.max(builds.length, statCount),
      successfulBuilds,
      failedBuilds,
    },
    settings,
    recentLogs: logs.slice(0, 10),
  };

  renderOverview();
  renderSettingsForm();
  renderUsersTable();
  renderGitHubConfig();
  renderBuildsTable();
  renderLogsTable();
  renderAnnouncementsList();
  if (isSuper) renderAdminsTable();
}

async function handleUserAction(uid, action, btn) {
  const clients = adminState.clients;
  const admin = adminState.currentAdmin;
  if (!clients?.db || !clients?.dbMod || !admin) return;
  const userNode = adminState.usersMap[uid];
  if (!userNode) return notify('User record not loaded.', true);

  setBusy(btn, true);
  try {
    const curStatus = userNode.status || {};
    const ts = Date.now();
    let nextStatus;
    if (action === 'approve') {
      nextStatus = { ...curStatus, role: 'user', accountStatus: 'active', approvalStatus: 'approved', updatedAt: ts, reviewedBy: admin.email };
      await clients.dbMod.remove(clients.dbMod.ref(clients.db, `approvals/${uid}`)).catch(() => {});
    } else if (action === 'reject') {
      nextStatus = { ...curStatus, role: 'user', accountStatus: 'rejected', approvalStatus: 'rejected', updatedAt: ts, reviewedBy: admin.email };
      await clients.dbMod.update(clients.dbMod.ref(clients.db, `approvals/${uid}`), { status: 'rejected', reviewedAt: ts, reviewedBy: admin.email }).catch(() => {});
    } else if (action === 'suspend') {
      nextStatus = { ...curStatus, role: 'user', accountStatus: 'suspended', approvalStatus: curStatus.approvalStatus || 'approved', updatedAt: ts, suspendedBy: admin.email };
    } else {
      nextStatus = { ...curStatus, role: 'user', accountStatus: 'active', approvalStatus: 'approved', updatedAt: ts, reactivatedBy: admin.email };
    }

    await clients.dbMod.set(clients.dbMod.ref(clients.db, `users/${uid}/status`), nextStatus);
    await appendAdminLog(`user_${action}`, uid, `${action} user ${userNode.profile?.githubUsername || userNode.profile?.email || uid}`);
    notify(`User ${action} completed.`);
    await refreshAllData();
  } catch (err) {
    notify(err.message || 'Action denied by Realtime Database security rules.', true);
  } finally {
    setBusy(btn, false);
  }
}

function inspectUser(uid) {
  const userNode = adminState.usersMap[uid];
  if (!userNode) return notify('User not found.', true);
  const profile = userNode.profile || {};
  const status = userNode.status || {};
  const connections = userNode.connections || {};
  const projects = Object.values(userNode.projects || {});
  const builds = Object.values(userNode.builds || {});

  $('#userDetailTitle').textContent = profile.displayName || profile.githubUsername || uid;
  $('#userDetailMeta').textContent = `${uid} · ${profile.email || 'No email'} · ${status.accountStatus || 'active'}`;

  const mount = $('#userDetailBody');
  mount.replaceChildren();

  const connSec = createEl('div');
  connSec.className = 'admin-detail-section';
  const connTitle = createEl('h3');
  connTitle.textContent = 'GitHub & Auth Connection';
  const connText = createEl('p');
  connText.className = 'hint';
  connText.textContent = `Method: ${connections.authMethod || profile.loginMethod || '—'} · GitHub: @${profile.githubUsername || '—'} · Classic Token Verified: ${connections.classicTokenVerified ? 'Yes' : 'No'}`;
  connSec.append(connTitle, connText);

  const projSec = createEl('div');
  projSec.className = 'admin-detail-section';
  const projTitle = createEl('h3');
  projTitle.textContent = `Projects (${projects.length})`;
  projSec.appendChild(projTitle);
  if (!projects.length) {
    const p = createEl('p');
    p.className = 'hint';
    p.textContent = 'No synced projects yet.';
    projSec.appendChild(p);
  } else {
    for (const pr of projects) {
      const p = createEl('p');
      p.className = 'hint mono-text';
      p.textContent = `${pr.appName || pr.id} (${pr.packageName || '—'}) · v${pr.versionName || '1.0.0'} (${pr.source || 'web'})`;
      projSec.appendChild(p);
    }
  }

  const buildSec = createEl('div');
  buildSec.className = 'admin-detail-section';
  const buildTitle = createEl('h3');
  buildTitle.textContent = `Build History (${builds.length})`;
  buildSec.appendChild(buildTitle);
  if (!builds.length) {
    const p = createEl('p');
    p.className = 'hint';
    p.textContent = 'No builds recorded yet.';
    buildSec.appendChild(p);
  } else {
    for (const b of builds) {
      const p = createEl('p');
      p.className = 'hint mono-text';
      p.textContent = `${b.appName || b.id} · ${b.outputFormat || 'apk'} (${b.buildVariant || 'release'}) · ${b.status}${b.conclusion ? `/${b.conclusion}` : ''}`;
      buildSec.appendChild(p);
    }
  }

  mount.append(connSec, projSec, buildSec);
  $('#userDetailOverlay').hidden = false;
}

async function manageAdminAction(payload, btn) {
  if (adminState.currentAdmin?.role !== 'super_admin') {
    return notify('Super Admin privileges required.', true);
  }
  const clients = adminState.clients;
  const activeSupers = adminState.admins.filter((a) => a.role === 'super_admin' && a.status === 'active').length;
  const target = adminState.admins.find((a) => a.uid === payload.uid);

  if (
    target &&
    target.role === 'super_admin' &&
    target.status === 'active' &&
    activeSupers <= 1 &&
    (payload.action === 'remove' ||
      (payload.action === 'set_status' && payload.status !== 'active') ||
      (payload.action === 'set_role' && payload.role !== 'super_admin'))
  ) {
    return notify('Cannot disable, demote, or remove the last active Super Admin.', true);
  }

  setBusy(btn, true);
  try {
    const ref = clients.dbMod.ref(clients.db, `admins/${payload.uid}`);
    if (payload.action === 'remove') {
      await clients.dbMod.remove(ref);
      await appendAdminLog('admin_remove', payload.uid, `Removed admin ${target?.email || payload.uid}`);
    } else if (payload.action === 'set_role') {
      await clients.dbMod.update(ref, { role: payload.role, updatedAt: Date.now() });
      await appendAdminLog('admin_role_change', payload.uid, `Changed role to ${payload.role}`);
    } else if (payload.action === 'set_status') {
      await clients.dbMod.update(ref, { status: payload.status, updatedAt: Date.now() });
      await appendAdminLog('admin_status_change', payload.uid, `Changed status to ${payload.status}`);
    }
    notify('Admin record updated.');
    await refreshAllData();
  } catch (err) {
    notify(err.message || 'Could not update admin (denied by security rules).', true);
  } finally {
    setBusy(btn, false);
  }
}

async function manageAnnouncement({ action, ann }, btn) {
  const clients = adminState.clients;
  if (!clients?.db || !clients?.dbMod || !ann?.id) return;
  setBusy(btn, true);
  try {
    const ref = clients.dbMod.ref(clients.db, `system/announcements/${ann.id}`);
    if (action === 'delete') {
      await clients.dbMod.remove(ref);
      await appendAdminLog('announcement_delete', ann.id, `Deleted announcement "${ann.title}"`);
    } else if (action === 'toggle') {
      const nextActive = !ann.active;
      await clients.dbMod.update(ref, { active: nextActive, updatedAt: Date.now() });
      await appendAdminLog('announcement_toggle', ann.id, `${nextActive ? 'Published' : 'Disabled'} announcement`);
    }
    notify('Announcement updated.');
    await refreshAllData();
  } catch (err) {
    notify(err.message || 'Announcement update failed.', true);
  } finally {
    setBusy(btn, false);
  }
}

export async function readAdminRecord(clients, user, { timeoutMs = DEFAULT_VERIFY_TIMEOUT_MS, fetchImpl = adminState.fetchImpl } = {}) {
  if (!clients?.db || !clients?.dbMod || !user?.uid) {
    throw new AdminAuthError('FIREBASE_CONFIG_ERROR', 'Firebase Realtime Database client is not initialized.');
  }

  const ref = clients.dbMod.ref(clients.db, `admins/${user.uid}`);
  try {
    return await withTimeout(
      clients.dbMod.get(ref),
      timeoutMs,
      'NETWORK_TIMEOUT',
      'Verification Timed Out (NETWORK_TIMEOUT): Realtime Database did not respond in time.',
    );
  } catch (err) {
    const classified = classifyAdminError(err);
    if (classified.code !== 'NETWORK_TIMEOUT') {
      throw err;
    }

    const effectiveFetch = fetchImpl === undefined ? (typeof fetch === 'function' ? fetch.bind(globalThis) : null) : fetchImpl;
    const dbUrl = String(clients.databaseURL || FIREBASE_CONFIG.databaseURL || '').replace(/\/+$/, '');
    if (!effectiveFetch || !dbUrl || typeof user.getIdToken !== 'function') {
      throw err;
    }

    diagLog('warn', 'RTDB SDK read timed out; trying authenticated REST fallback', { uid: user.uid });
    const idToken = await withTimeout(
      user.getIdToken(false),
      Math.min(timeoutMs, 4000),
      'NETWORK_TIMEOUT',
      'Verification Timed Out (NETWORK_TIMEOUT): Could not obtain auth token for REST verification.',
    ).catch(() => null);

    if (!idToken) {
      throw err;
    }

    const restController = typeof AbortController === 'function' ? new AbortController() : null;
    const restTimer = setTimeout(() => {
      try { restController?.abort(); } catch { /* ignore */ }
    }, Math.min(timeoutMs, 5000));

    try {
      const endpoint = `${dbUrl}/admins/${encodeURIComponent(user.uid)}.json?auth=${encodeURIComponent(idToken)}`;
      const res = await effectiveFetch(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        ...(restController ? { signal: restController.signal } : {}),
      });
      if (res.status === 401 || res.status === 403) {
        throw new AdminAuthError(
          'PERMISSION_DENIED',
          'Access Denied (PERMISSION_DENIED): Realtime Database security rules denied access to /admins/{uid}. Ensure your /admins/{uid} record exists with your verified email.',
        );
      }
      if (!res.ok) {
        throw new AdminAuthError(
          'NETWORK_ERROR',
          `Network Error (NETWORK_ERROR): Realtime Database verification returned HTTP ${res.status}.`,
        );
      }
      const data = await res.json();
      return {
        exists: () => data !== null && data !== undefined,
        val: () => (data === undefined ? null : data),
      };
    } catch (restErr) {
      if (restErr instanceof AdminAuthError) throw restErr;
      if (restErr?.name === 'AbortError') {
        throw new AdminAuthError(
          'NETWORK_TIMEOUT',
          'Verification Timed Out (NETWORK_TIMEOUT): Could not reach Firebase Realtime Database in time. Check your connection and try again.',
        );
      }
      throw new AdminAuthError(
        'NETWORK_ERROR',
        'Network Error (NETWORK_ERROR): Unable to reach Firebase Realtime Database. Check your connection and try again.',
        { cause: restErr },
      );
    } finally {
      clearTimeout(restTimer);
    }
  }
}

export async function verifyAndEnterAdmin(user, { provider = 'session', timeoutMs = adminState.timeoutMs, fetchImpl = adminState.fetchImpl } = {}) {
  const seq = ++adminState.verificationSeq;
  const isStale = () => seq !== adminState.verificationSeq;

  if (!user) {
    adminState.currentAdmin = null;
    setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
    showView('login');
    return { ok: false, state: ADMIN_AUTH_STATES.UNAUTHENTICATED };
  }

  const clients = adminState.clients;
  if (!clients?.auth || !clients?.authMod || !clients?.db || !clients?.dbMod) {
    const cfgErr = getFirebaseInitError();
    const classified = classifyAdminError(
      cfgErr || new AdminAuthError('FIREBASE_CONFIG_ERROR', 'Configuration Error (FIREBASE_CONFIG_ERROR): Firebase configuration or SDK is not initialized.'),
    );
    adminState.currentAdmin = null;
    setAuthState(ADMIN_AUTH_STATES.ERROR);
    showView('login');
    showLoginError(classified.message, false);
    return { ok: false, error: classified };
  }

  setAuthState(ADMIN_AUTH_STATES.AUTHENTICATED, 'Session authenticated. Refreshing account verification…');
  showView('boot');
  showLoginError('');

  try {
    setAuthState(ADMIN_AUTH_STATES.VERIFYING_ADMIN, 'Checking verified email and /admins/{uid} authorization…');

    if (typeof user.reload === 'function') {
      try {
        await withTimeout(
          user.reload(),
          timeoutMs,
          'NETWORK_TIMEOUT',
          'Verification Timed Out (NETWORK_TIMEOUT): Could not refresh Firebase user profile.',
        );
      } catch (reloadErr) {
        const reloadInfo = classifyAdminError(reloadErr);
        if (reloadInfo.code === 'AUTH/USER-DISABLED' || reloadInfo.code === 'AUTH/USER-TOKEN-EXPIRED') {
          throw reloadErr;
        }
        diagLog('warn', 'user.reload() did not complete cleanly; continuing with current user state', {
          uid: user.uid,
          code: reloadInfo.code,
        });
      }
    }

    if (isStale()) return { ok: false, stale: true };

    if (!user.email || !user.emailVerified) {
      throw new AdminAuthError(
        'EMAIL_UNVERIFIED',
        'Access Denied (EMAIL_UNVERIFIED): Admin login requires a verified email address on your Firebase account.',
        { showVerifyBtn: Boolean(user.email && !user.emailVerified) },
      );
    }

    if (typeof user.getIdToken === 'function') {
      await withTimeout(
        user.getIdToken(true),
        timeoutMs,
        'NETWORK_TIMEOUT',
        'Verification Timed Out (NETWORK_TIMEOUT): Could not refresh Firebase ID token.',
      ).catch((tokenErr) => {
        const info = classifyAdminError(tokenErr);
        if (info.code === 'NETWORK_TIMEOUT' || info.code === 'NETWORK_ERROR') {
          throw tokenErr;
        }
      });
    }

    if (isStale()) return { ok: false, stale: true };

    const snap = await readAdminRecord(clients, user, { timeoutMs, fetchImpl });

    if (isStale()) return { ok: false, stale: true };

    if (!snap || !snap.exists()) {
      throw new AdminAuthError(
        'ADMIN_RECORD_MISSING',
        'Access Denied (ADMIN_RECORD_MISSING): No /admins/{uid} record found for this account in Realtime Database.',
      );
    }

    const rec = snap.val() || {};
    const storedEmail = String(rec.email || '').trim().toLowerCase();
    const tokenEmail = String(user.email || '').trim().toLowerCase();
    if (!storedEmail || storedEmail !== tokenEmail) {
      throw new AdminAuthError(
        'EMAIL_MISMATCH',
        'Access Denied (EMAIL_MISMATCH): Verified account email does not match /admins record.',
      );
    }
    if (rec.status !== 'active') {
      throw new AdminAuthError(
        'ADMIN_DISABLED',
        'Access Denied (ADMIN_DISABLED): This Admin account has been disabled.',
      );
    }
    if (rec.role !== 'admin' && rec.role !== 'super_admin') {
      throw new AdminAuthError(
        'INVALID_ROLE',
        'Access Denied (INVALID_ROLE): Invalid Admin role in /admins/{uid}.',
      );
    }

    adminState.currentAdmin = {
      uid: user.uid,
      email: user.email,
      displayName: rec.displayName || user.displayName || user.email,
      role: rec.role,
      status: rec.status,
    };

    setAuthState(ADMIN_AUTH_STATES.AUTHORIZED, 'Admin authorization confirmed. Rendering dashboard…');

    const isSuper = rec.role === 'super_admin';
    const roleBadge = $('#adminRoleBadge');
    const idChip = $('#adminIdentityChip');
    const adminsTab = $('#navAdminsTab');
    if (roleBadge) {
      roleBadge.textContent = isSuper ? 'SUPER ADMIN' : 'ADMIN';
      roleBadge.classList.toggle('is-super', isSuper);
    }
    if (idChip) idChip.textContent = user.email;
    if (adminsTab) adminsTab.hidden = !isSuper;

    showView('dashboard');
    selectAdminTab('overview');
    setAuthState(ADMIN_AUTH_STATES.DASHBOARD);
    diagLog('info', 'dashboard rendered', { uid: user.uid, role: rec.role, provider });

    // Non-blocking post-render audit log + dashboard data hydration
    await appendAdminLog('admin_login', user.uid, `Signed in via Firebase (${provider}, ${rec.role})`);
    if (!isStale()) {
      await refreshAllData().catch((dashErr) => {
        const info = classifyAdminError(dashErr);
        diagLog('warn', 'dashboard data hydration warning', { code: info.code });
        notify(`Dashboard opened, but some data failed to load (${info.code}). Click Refresh Data to retry.`, true);
      });
    }

    return { ok: true, state: ADMIN_AUTH_STATES.DASHBOARD, admin: adminState.currentAdmin };
  } catch (err) {
    if (isStale()) return { ok: false, stale: true };
    const classified = classifyAdminError(err);
    diagLog('warn', 'admin verification failed', { uid: user?.uid || '', provider, code: classified.code });

    if (!classified.showVerifyBtn) {
      await clients.authMod.signOut(clients.auth).catch(() => {});
    }
    adminState.currentAdmin = null;
    setAuthState(ADMIN_AUTH_STATES.ERROR);
    setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
    showView('login');
    showLoginError(classified.message, classified.showVerifyBtn);
    return { ok: false, error: classified };
  }
}

export async function logoutAdmin() {
  const clients = adminState.clients;
  adminState.verificationSeq += 1;
  adminState.authActionInProgress = true;
  try {
    await appendAdminLog('admin_logout', adminState.currentAdmin?.uid || '', 'Admin signed out');
    if (clients?.auth && clients?.authMod?.signOut) {
      await withTimeout(
        clients.authMod.signOut(clients.auth),
        4000,
        'NETWORK_TIMEOUT',
        'Sign-out timed out.',
      ).catch(() => {});
    }
  } finally {
    adminState.currentAdmin = null;
    adminState.users = [];
    adminState.usersMap = {};
    adminState.admins = [];
    adminState.builds = [];
    adminState.logs = [];
    adminState.announcements = [];
    adminState.overview = null;
    const passInput = $('#adminPasswordInput');
    if (passInput) passInput.value = '';
    showLoginError('');
    setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
    showView('login');
    adminState.authActionInProgress = false;
  }
}

function bindStaticAdminListeners() {
  $('#adminThemeToggle')?.addEventListener('click', toggleTheme);
  $('#adminPassVisBtn')?.addEventListener('click', () => {
    const inp = $('#adminPasswordInput');
    const visBtn = $('#adminPassVisBtn');
    if (!inp || !visBtn) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    visBtn.textContent = show ? 'Hide' : 'Show';
  });

  $$('.admin-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectAdminTab(btn.dataset.admintab));
  });

  $('#userSearchInput')?.addEventListener('input', renderUsersTable);
  $('#userStatusFilter')?.addEventListener('change', renderUsersTable);
  $('#buildStatusFilter')?.addEventListener('change', renderBuildsTable);
  $('#adminRefreshAllBtn')?.addEventListener('click', () =>
    refreshAllData()
      .then(() => notify('Data refreshed.'))
      .catch((e) => notify(classifyAdminError(e).message, true)),
  );
  $('#userDetailCloseBtn')?.addEventListener('click', () => {
    const ov = $('#userDetailOverlay');
    if (ov) ov.hidden = true;
  });
  $('#userDetailOverlay')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.hidden = true;
  });
  $('#toggleBootstrapBtn')?.addEventListener('click', () => {
    const guide = $('#adminBootstrapGuide');
    if (guide) guide.hidden = !guide.hidden;
  });
}

export async function initAdminApp({
  doc = null,
  getClients = getFirebaseClients,
  timeoutMs = DEFAULT_VERIFY_TIMEOUT_MS,
  fetchImpl = undefined,
  forceReset = false,
} = {}) {
  if (forceReset) {
    if (typeof adminState.authUnsub === 'function') {
      try { adminState.authUnsub(); } catch { /* ignore */ }
    }
    adminState.initialized = false;
    adminState.authUnsub = null;
    adminState.currentAdmin = null;
    adminState.verificationSeq = 0;
    adminState.authActionInProgress = false;
  }

  if (adminState.initialized) return;
  adminState.initialized = true;
  adminState.doc = doc || (typeof document !== 'undefined' ? document : null);
  adminState.timeoutMs = timeoutMs;
  adminState.fetchImpl = fetchImpl;

  initTheme();
  bindStaticAdminListeners();

  setAuthState(ADMIN_AUTH_STATES.INITIALIZING, 'Initializing Firebase authentication…');
  showView('boot');
  showLoginError('');

  const clients = await withTimeout(
    getClients(),
    timeoutMs,
    'FIREBASE_CONFIG_ERROR',
    'Configuration Error (FIREBASE_CONFIG_ERROR): Firebase initialization timed out.',
  ).catch((err) => {
    diagLog('error', 'getFirebaseClients failed', { code: err?.code || 'FIREBASE_CONFIG_ERROR' });
    return null;
  });

  adminState.clients = clients;
  if (!clients?.auth || !clients?.authMod || !clients?.db || !clients?.dbMod) {
    const initErr = getFirebaseInitError();
    const classified = classifyAdminError(
      initErr || new AdminAuthError('FIREBASE_CONFIG_ERROR', 'Configuration Error (FIREBASE_CONFIG_ERROR): Could not initialize Firebase SDK.'),
    );
    setAuthState(ADMIN_AUTH_STATES.ERROR);
    setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
    showView('login');
    showLoginError(classified.message);
    return;
  }

  const { auth, authMod, db, dbMod } = clients;

  $('#adminVerifyEmailBtn')?.addEventListener('click', async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await withTimeout(
        authMod.sendEmailVerification(user),
        timeoutMs,
        'NETWORK_TIMEOUT',
        'Sending verification email timed out.',
      );
      notify(`Verification email sent to ${user.email}. Verify your inbox, then sign in again.`);
    } catch (err) {
      notify(classifyAdminError(err).message || 'Could not send verification email.', true);
    }
  });

  $('#adminGoogleBtn')?.addEventListener('click', async () => {
    showLoginError('');
    const btn = $('#adminGoogleBtn');
    setBusy(btn, true, 'Signing in with Google…');
    adminState.authActionInProgress = true;
    try {
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await authMod.signInWithPopup(auth, provider);
      await verifyAndEnterAdmin(cred.user, { provider: 'google', timeoutMs, fetchImpl });
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        try {
          const provider = new authMod.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          await authMod.signInWithRedirect(auth, provider);
          return;
        } catch (redirErr) {
          const info = classifyAdminError(redirErr);
          showView('login');
          showLoginError(info.message);
          return;
        }
      }
      const info = classifyAdminError(err);
      setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
      showView('login');
      showLoginError(info.message, info.showVerifyBtn);
    } finally {
      adminState.authActionInProgress = false;
      setBusy(btn, false);
    }
  });

  $('#adminEmailForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showLoginError('');
    const email = ($('#adminEmailInput')?.value || '').trim();
    const pass = $('#adminPasswordInput')?.value || '';
    if (!email || !pass) {
      showLoginError('Enter both admin email and password.');
      return;
    }
    const btn = $('#adminEmailSubmitBtn');
    setBusy(btn, true, 'Signing in…');
    adminState.authActionInProgress = true;
    try {
      const cred = await authMod.signInWithEmailAndPassword(auth, email, pass);
      const passEl = $('#adminPasswordInput');
      if (passEl) passEl.value = '';
      await verifyAndEnterAdmin(cred.user, { provider: 'password', timeoutMs, fetchImpl });
    } catch (err) {
      const info = classifyAdminError(err);
      setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
      showView('login');
      showLoginError(info.message, info.showVerifyBtn);
    } finally {
      adminState.authActionInProgress = false;
      setBusy(btn, false);
    }
  });

  $('#adminSettingsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (adminState.currentAdmin?.role !== 'super_admin') {
      return notify('Only Super Admins can modify system settings.', true);
    }
    const btn = $('#saveSettingsBtn');
    const savedBadge = $('#settingsSavedBadge');
    if (savedBadge) savedBadge.hidden = true;
    setBusy(btn, true, 'Saving…');
    try {
      const maint = $('#swMaintenance').checked;
      const next = {
        googleLoginEnabled: $('#swGoogleLogin').checked,
        githubOAuthEnabled: $('#swGithubOAuth').checked,
        classicTokenEnabled: $('#swClassicToken').checked,
        registrationEnabled: $('#swRegistration').checked,
        manualApprovalEnabled: $('#swManualApproval').checked,
        maintenanceMode: maint,
        maintenanceModeEnabled: maint,
        maintenanceMessage: $('#cfgMaintenanceMsg').value.trim().slice(0, 300),
        updatedAt: Date.now(),
        updatedBy: adminState.currentAdmin.email,
      };
      await dbMod.set(dbMod.ref(db, 'system/settings'), next);
      await appendAdminLog('update_settings', 'system/settings', 'Updated auth/system policy switches');
      adminState.settings = normalizeSystemSettings(next);
      if (savedBadge) savedBadge.hidden = false;
      notify('System settings updated.');
      await refreshAllData();
    } catch (err) {
      notify(classifyAdminError(err).message || 'Could not save settings.', true);
    } finally {
      setBusy(btn, false);
    }
  });

  $('#addAdminForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (adminState.currentAdmin?.role !== 'super_admin') {
      return notify('Super Admin privileges required.', true);
    }
    const btn = $('#addAdminSubmitBtn');
    const email = ($('#newAdminEmail').value || '').trim().toLowerCase();
    const uid = safeRtdbKey($('#newAdminUid').value || '', '');
    const displayName = ($('#newAdminName').value || '').trim().slice(0, 80);
    const role = $('#newAdminRole').value === 'super_admin' ? 'super_admin' : 'admin';

    if (!uid || !email.includes('@')) {
      return notify('Both Firebase UID and verified Email are required.', true);
    }

    setBusy(btn, true, 'Adding…');
    try {
      const record = {
        email,
        displayName: displayName || email,
        role,
        status: 'active',
        createdAt: Date.now(),
        createdBy: adminState.currentAdmin.email,
      };
      await dbMod.set(dbMod.ref(db, `admins/${uid}`), record);
      await appendAdminLog('admin_add', uid, `Added ${email} as ${role}`);
      $('#newAdminEmail').value = '';
      $('#newAdminUid').value = '';
      $('#newAdminName').value = '';
      notify(`Added ${email} as ${role}.`);
      await refreshAllData();
    } catch (err) {
      notify(classifyAdminError(err).message || 'Could not add admin.', true);
    } finally {
      setBusy(btn, false);
    }
  });

  $('#annCancelEditBtn')?.addEventListener('click', () => {
    $('#annEditId').value = '';
    $('#annTitleInput').value = '';
    $('#annMessageInput').value = '';
    $('#annSeveritySelect').value = 'info';
    $('#annFormHeading').textContent = 'Create Announcement';
    $('#annSubmitBtn').textContent = 'Publish Announcement';
    $('#annCancelEditBtn').hidden = true;
  });

  $('#announcementForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#annSubmitBtn');
    const editId = $('#annEditId').value.trim();
    const id = editId || `ann_${Date.now()}`;
    const title = $('#annTitleInput').value.trim().slice(0, 100);
    const message = $('#annMessageInput').value.trim().slice(0, 400);
    const severity = ['info', 'warning', 'danger'].includes($('#annSeveritySelect').value)
      ? $('#annSeveritySelect').value
      : 'info';

    setBusy(btn, true, 'Publishing…');
    try {
      const payload = {
        id,
        title,
        message,
        severity,
        active: true,
        updatedAt: Date.now(),
        updatedBy: adminState.currentAdmin.email,
        ...(editId ? {} : { createdAt: Date.now() }),
      };
      await dbMod.update(dbMod.ref(db, `system/announcements/${id}`), payload);
      await appendAdminLog(editId ? 'announcement_update' : 'announcement_create', id, title);
      $('#annCancelEditBtn').click();
      notify('Announcement published.');
      await refreshAllData();
    } catch (err) {
      notify(classifyAdminError(err).message || 'Could not save announcement.', true);
    } finally {
      setBusy(btn, false);
    }
  });

  $('#adminLogoutBtn')?.addEventListener('click', () => {
    void logoutAdmin();
  });

  let bootSettled = false;
  let firstAuthCallbackSeen = false;
  let resolveInitialAuth = null;
  const initialAuthPromise = new Promise((resolve) => {
    resolveInitialAuth = resolve;
  });

  if (typeof authMod.onAuthStateChanged === 'function') {
    adminState.authUnsub = authMod.onAuthStateChanged(
      auth,
      (user) => {
        if (!firstAuthCallbackSeen) {
          firstAuthCallbackSeen = true;
          resolveInitialAuth?.(user || null);
        }
        if (!bootSettled || adminState.authActionInProgress) return;
        if (user) {
          if (adminState.authState === ADMIN_AUTH_STATES.DASHBOARD && adminState.currentAdmin?.uid === user.uid) {
            return;
          }
          void verifyAndEnterAdmin(user, { provider: 'session', timeoutMs, fetchImpl });
        } else {
          if (adminState.authState !== ADMIN_AUTH_STATES.UNAUTHENTICATED && adminState.authState !== ADMIN_AUTH_STATES.ERROR) {
            adminState.verificationSeq += 1;
            adminState.currentAdmin = null;
            setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
            showView('login');
          }
        }
      },
      (authErr) => {
        if (!firstAuthCallbackSeen) {
          firstAuthCallbackSeen = true;
          resolveInitialAuth?.(null);
        }
        const info = classifyAdminError(authErr);
        diagLog('error', 'onAuthStateChanged error', { code: info.code });
        if (bootSettled && !adminState.authActionInProgress) {
          adminState.currentAdmin = null;
          setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
          showView('login');
          showLoginError(info.message);
        }
      },
    );
  } else {
    resolveInitialAuth?.(auth.currentUser || null);
  }

  let redirectError = null;
  try {
    if (typeof authMod.getRedirectResult === 'function') {
      const redirectCred = await withTimeout(
        authMod.getRedirectResult(auth),
        timeoutMs,
        'NETWORK_TIMEOUT',
        'Google redirect sign-in timed out.',
      );
      if (redirectCred?.user) {
        bootSettled = true;
        await verifyAndEnterAdmin(redirectCred.user, { provider: 'google_redirect', timeoutMs, fetchImpl });
        return;
      }
    }
  } catch (err) {
    redirectError = classifyAdminError(err);
    diagLog('warn', 'getRedirectResult failed', { code: redirectError.code });
  }

  const initialUser = auth.currentUser
    ? auth.currentUser
    : await withTimeout(
        initialAuthPromise,
        Math.min(timeoutMs, 4000),
        'NETWORK_TIMEOUT',
        'Firebase Auth initialization timed out.',
      ).catch(() => auth.currentUser || null);

  bootSettled = true;

  if (initialUser) {
    await verifyAndEnterAdmin(initialUser, { provider: 'session', timeoutMs, fetchImpl });
  } else {
    setAuthState(ADMIN_AUTH_STATES.UNAUTHENTICATED);
    showView('login');
    if (redirectError) {
      showLoginError(redirectError.message, redirectError.showVerifyBtn);
    }
  }
}

if (typeof document !== 'undefined' && !globalThis.__BDTOOL_ADMIN_NO_AUTO_INIT__) {
  void initAdminApp();
}
