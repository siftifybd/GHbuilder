import {
  DEFAULT_SYSTEM_SETTINGS,
  getFirebaseClients,
  normalizeSystemSettings,
  redactSecrets,
  safeRtdbKey,
} from './firebase-config.js?v=17';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const adminState = {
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

function initTheme() {
  let saved = 'light';
  try {
    saved = localStorage.getItem('ghb.theme') === 'dark' ? 'dark' : 'light';
  } catch { /* ignore */ }
  document.documentElement.setAttribute('data-theme', saved);
}

function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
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
  $('#adminBootSection').hidden = view !== 'boot';
  $('#adminLoginSection').hidden = view !== 'login';
  $('#adminDashboardSection').hidden = view !== 'dashboard';
  $('#adminSessionBox').hidden = view !== 'dashboard';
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
  el.textContent = message;
  el.hidden = false;
}

function formatDate(val) {
  if (!val) return '—';
  const ts = typeof val === 'number' ? val : Date.parse(val);
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString();
}

function statusPill(text, tone = '') {
  const span = document.createElement('span');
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
  await clients.dbMod.set(clients.dbMod.ref(clients.db, `adminLogs/${id}`), entry).catch(() => {});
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
    const row = document.createElement('div');
    row.className = 'switch-summary-row';
    const strong = document.createElement('strong');
    strong.textContent = label;
    const tone = enabled ? (isWarn ? 'bad' : 'ok') : (isWarn ? 'ok' : 'warn');
    row.append(strong, statusPill(enabled ? 'ON' : 'OFF', tone));
    sumMount.appendChild(row);
  }

  const logsMount = $('#overviewRecentLogs');
  logsMount.replaceChildren();
  const recent = ov.recentLogs || [];
  if (recent.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No admin activity logged yet.';
    logsMount.appendChild(li);
  } else {
    for (const log of recent.slice(0, 8)) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = `${log.action} · ${log.actorEmail || 'system'}`;
      const meta = document.createElement('div');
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
    const tr = document.createElement('tr');

    const tdUser = document.createElement('td');
    const userStack = document.createElement('div');
    userStack.className = 'admin-cell-stack';
    const nameEl = document.createElement('strong');
    nameEl.textContent = u.displayName || u.githubUsername || u.uid;
    const handleEl = document.createElement('span');
    handleEl.className = 'hint mono-text';
    handleEl.textContent = u.githubUsername ? `@${u.githubUsername} · ${u.uid}` : u.uid;
    userStack.append(nameEl, handleEl);
    tdUser.appendChild(userStack);

    const tdAuth = document.createElement('td');
    const authStack = document.createElement('div');
    authStack.className = 'admin-cell-stack';
    const emailEl = document.createElement('span');
    emailEl.textContent = u.email || '—';
    const methodEl = document.createElement('span');
    methodEl.className = 'hint';
    methodEl.textContent = u.authMethod;
    authStack.append(emailEl, methodEl);
    tdAuth.appendChild(authStack);

    const tdStatus = document.createElement('td');
    const tone = u.accountStatus === 'active' ? 'ok' : u.accountStatus === 'pending' ? 'warn' : 'bad';
    tdStatus.appendChild(statusPill(`${u.accountStatus} / ${u.approvalStatus}`, tone));

    const tdCounts = document.createElement('td');
    tdCounts.className = 'tabular-num';
    tdCounts.textContent = `${u.projectCount} proj · ${u.buildCount} builds`;

    const tdLast = document.createElement('td');
    tdLast.className = 'hint';
    tdLast.textContent = formatDate(u.lastActivity || u.createdAt);

    const tdAct = document.createElement('td');
    const actRow = document.createElement('div');
    actRow.className = 'admin-actions-row';

    if (u.approvalStatus === 'pending' || u.accountStatus === 'pending') {
      const appBtn = document.createElement('button');
      appBtn.type = 'button';
      appBtn.className = 'btn btn-primary btn-sm';
      appBtn.textContent = 'Approve';
      appBtn.addEventListener('click', () => handleUserAction(u.uid, 'approve', appBtn));
      actRow.appendChild(appBtn);

      const rejBtn = document.createElement('button');
      rejBtn.type = 'button';
      rejBtn.className = 'btn btn-sm btn-danger-ghost';
      rejBtn.textContent = 'Reject';
      rejBtn.addEventListener('click', () => handleUserAction(u.uid, 'reject', rejBtn));
      actRow.appendChild(rejBtn);
    }

    if (u.accountStatus !== 'suspended') {
      const susBtn = document.createElement('button');
      susBtn.type = 'button';
      susBtn.className = 'btn btn-sm btn-danger-ghost';
      susBtn.textContent = 'Suspend';
      susBtn.addEventListener('click', () => handleUserAction(u.uid, 'suspend', susBtn));
      actRow.appendChild(susBtn);
    } else {
      const reactBtn = document.createElement('button');
      reactBtn.type = 'button';
      reactBtn.className = 'btn btn-primary btn-sm';
      reactBtn.textContent = 'Reactivate';
      reactBtn.addEventListener('click', () => handleUserAction(u.uid, 'reactivate', reactBtn));
      actRow.appendChild(reactBtn);
    }

    const viewBtn = document.createElement('button');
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
    const tr = document.createElement('tr');

    const tdEmail = document.createElement('td');
    const st = document.createElement('div');
    st.className = 'admin-cell-stack';
    const e = document.createElement('strong');
    e.textContent = adm.email;
    const n = document.createElement('span');
    n.className = 'hint';
    n.textContent = adm.displayName || '';
    st.append(e, n);
    tdEmail.appendChild(st);

    const tdUid = document.createElement('td');
    tdUid.className = 'mono-text';
    tdUid.textContent = adm.uid;

    const tdRole = document.createElement('td');
    tdRole.appendChild(statusPill(adm.role, adm.role === 'super_admin' ? 'ok' : ''));

    const tdStatus = document.createElement('td');
    tdStatus.appendChild(statusPill(adm.status, adm.status === 'active' ? 'ok' : 'bad'));

    const tdCreated = document.createElement('td');
    tdCreated.className = 'hint';
    tdCreated.textContent = formatDate(adm.createdAt);

    const tdAct = document.createElement('td');
    const row = document.createElement('div');
    row.className = 'admin-actions-row';
    const isSelf = adm.uid === selfUid;

    const roleBtn = document.createElement('button');
    roleBtn.type = 'button';
    roleBtn.className = 'btn btn-sm';
    roleBtn.textContent = adm.role === 'super_admin' ? 'Set Admin' : 'Make Super Admin';
    roleBtn.disabled = isSelf && adm.role === 'super_admin';
    roleBtn.addEventListener('click', () => manageAdminAction({
      action: 'set_role',
      uid: adm.uid,
      role: adm.role === 'super_admin' ? 'admin' : 'super_admin',
    }, roleBtn));

    const statBtn = document.createElement('button');
    statBtn.type = 'button';
    statBtn.className = 'btn btn-sm';
    statBtn.textContent = adm.status === 'active' ? 'Disable' : 'Reactivate';
    statBtn.disabled = isSelf && adm.status === 'active';
    statBtn.addEventListener('click', () => manageAdminAction({
      action: 'set_status',
      uid: adm.uid,
      status: adm.status === 'active' ? 'disabled' : 'active',
    }, statBtn));

    const remBtn = document.createElement('button');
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
    const card = document.createElement('div');
    card.className = 'card stat-card';
    const l = document.createElement('span');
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
    const tr = document.createElement('tr');

    const tdApp = document.createElement('td');
    const st = document.createElement('div');
    st.className = 'admin-cell-stack';
    const n = document.createElement('strong');
    n.textContent = b.appName || b.id;
    const p = document.createElement('span');
    p.className = 'hint mono-text';
    p.textContent = `${b.packageName || '—'} · ${b.id}`;
    st.append(n, p);
    tdApp.appendChild(st);

    const tdUser = document.createElement('td');
    tdUser.className = 'mono-text';
    tdUser.textContent = b.githubUsername ? `@${b.githubUsername}` : b.uid;

    const tdOut = document.createElement('td');
    tdOut.textContent = `${String(b.outputFormat || 'apk').toUpperCase()} · ${b.buildVariant || 'release'}`;

    const tdSt = document.createElement('td');
    const isOk = b.status === 'completed' && b.conclusion === 'success';
    const isFail = b.status === 'completed' && b.conclusion && b.conclusion !== 'success';
    tdSt.appendChild(statusPill(isOk ? 'Success' : isFail ? 'Failed' : b.status || 'queued', isOk ? 'ok' : isFail ? 'bad' : 'warn'));

    const tdDate = document.createElement('td');
    tdDate.className = 'hint';
    tdDate.textContent = formatDate(b.createdAt);

    const tdInfo = document.createElement('td');
    const infoRow = document.createElement('div');
    infoRow.className = 'admin-cell-stack';
    if (b.logUrl && /^https:\/\/github\.com\//.test(String(b.logUrl))) {
      const a = document.createElement('a');
      a.href = b.logUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'GitHub Run Log';
      infoRow.appendChild(a);
    }
    if (b.failureReason) {
      const err = document.createElement('span');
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
    const tr = document.createElement('tr');
    const tdTime = document.createElement('td');
    tdTime.className = 'hint';
    tdTime.textContent = formatDate(log.createdAt);

    const tdActor = document.createElement('td');
    tdActor.textContent = log.actorEmail || log.actorUid;

    const tdAction = document.createElement('td');
    tdAction.className = 'mono-text';
    tdAction.textContent = log.action;

    const tdTarget = document.createElement('td');
    tdTarget.className = 'mono-text';
    tdTarget.textContent = log.target || '—';

    const tdDetails = document.createElement('td');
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
    const li = document.createElement('li');
    li.className = 'card hint';
    li.textContent = 'No announcements yet.';
    list.appendChild(li);
    return;
  }
  for (const ann of items) {
    const li = document.createElement('li');
    li.className = 'build-item';
    const top = document.createElement('div');
    top.className = 'build-top';
    const title = document.createElement('strong');
    title.textContent = ann.title;
    const tone = ann.active ? (ann.severity === 'danger' ? 'bad' : ann.severity === 'warning' ? 'warn' : 'ok') : '';
    const pill = statusPill(ann.active ? `Active (${ann.severity})` : 'Disabled', tone);
    top.append(title, pill);

    const msg = document.createElement('p');
    msg.className = 'muted';
    msg.textContent = ann.message;

    const actions = document.createElement('div');
    actions.className = 'build-actions';

    const editBtn = document.createElement('button');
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

    const togBtn = document.createElement('button');
    togBtn.type = 'button';
    togBtn.className = 'btn btn-sm';
    togBtn.textContent = ann.active ? 'Disable' : 'Publish';
    togBtn.addEventListener('click', () => manageAnnouncement({ action: 'toggle', ann }, togBtn));

    const delBtn = document.createElement('button');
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

  const [settingsSnap, usersSnap, buildsSnap, logsSnap, statsSnap, annsSnap, adminsSnap] = await Promise.all([
    dbMod.get(dbMod.ref(db, 'system/settings')),
    dbMod.get(dbMod.ref(db, 'users')).catch(() => null),
    dbMod.get(dbMod.ref(db, 'builds')).catch(() => null),
    dbMod.get(dbMod.ref(db, 'adminLogs')).catch(() => null),
    dbMod.get(dbMod.ref(db, 'system/publicStats/totalBuilds')).catch(() => null),
    dbMod.get(dbMod.ref(db, 'system/announcements')).catch(() => null),
    isSuper ? dbMod.get(dbMod.ref(db, 'admins')).catch(() => null) : Promise.resolve(null),
  ]);

  const settings = normalizeSystemSettings(settingsSnap.exists() ? settingsSnap.val() : {});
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

  if (isSuper && adminsSnap && adminsSnap.exists()) {
    const rawAdmins = adminsSnap.val() || {};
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

  const connSec = document.createElement('div');
  connSec.className = 'admin-detail-section';
  const connTitle = document.createElement('h3');
  connTitle.textContent = 'GitHub & Auth Connection';
  const connText = document.createElement('p');
  connText.className = 'hint';
  connText.textContent = `Method: ${connections.authMethod || profile.loginMethod || '—'} · GitHub: @${profile.githubUsername || '—'} · Classic Token Verified: ${connections.classicTokenVerified ? 'Yes' : 'No'}`;
  connSec.append(connTitle, connText);

  const projSec = document.createElement('div');
  projSec.className = 'admin-detail-section';
  const projTitle = document.createElement('h3');
  projTitle.textContent = `Projects (${projects.length})`;
  projSec.appendChild(projTitle);
  if (!projects.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No synced projects yet.';
    projSec.appendChild(p);
  } else {
    for (const pr of projects) {
      const p = document.createElement('p');
      p.className = 'hint mono-text';
      p.textContent = `${pr.appName || pr.id} (${pr.packageName || '—'}) · v${pr.versionName || '1.0.0'} (${pr.source || 'web'})`;
      projSec.appendChild(p);
    }
  }

  const buildSec = document.createElement('div');
  buildSec.className = 'admin-detail-section';
  const buildTitle = document.createElement('h3');
  buildTitle.textContent = `Build History (${builds.length})`;
  buildSec.appendChild(buildTitle);
  if (!builds.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No builds recorded yet.';
    buildSec.appendChild(p);
  } else {
    for (const b of builds) {
      const p = document.createElement('p');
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

async function verifyAndEnterAdmin(user) {
  if (!user) {
    showView('login');
    return;
  }
  showView('boot');
  showLoginError('');
  const clients = adminState.clients;
  try {
    await user.reload().catch(() => {});
    if (!user.email || !user.emailVerified) {
      throw Object.assign(
        new Error('Access Denied: Admin login requires a verified email address on your Firebase account.'),
        { showVerifyBtn: Boolean(user.email && !user.emailVerified) },
      );
    }

    const snap = await clients.dbMod.get(clients.dbMod.ref(clients.db, `admins/${user.uid}`));
    if (!snap.exists()) {
      throw new Error('Access Denied: This account is not authorized to access the Admin Panel.');
    }

    const rec = snap.val() || {};
    const storedEmail = String(rec.email || '').trim().toLowerCase();
    const tokenEmail = String(user.email || '').trim().toLowerCase();
    if (!storedEmail || storedEmail !== tokenEmail) {
      throw new Error('Access Denied: Verified account email does not match /admins record.');
    }
    if (rec.status !== 'active') {
      throw new Error('Access Denied: This Admin account has been disabled.');
    }
    if (rec.role !== 'admin' && rec.role !== 'super_admin') {
      throw new Error('Access Denied: Invalid Admin role.');
    }

    adminState.currentAdmin = {
      uid: user.uid,
      email: user.email,
      displayName: rec.displayName || user.displayName || user.email,
      role: rec.role,
      status: rec.status,
    };

    const isSuper = rec.role === 'super_admin';
    $('#adminRoleBadge').textContent = isSuper ? 'SUPER ADMIN' : 'ADMIN';
    $('#adminRoleBadge').classList.toggle('is-super', isSuper);
    $('#adminIdentityChip').textContent = user.email;
    $('#navAdminsTab').hidden = !isSuper;

    showView('dashboard');
    selectAdminTab('overview');
    await appendAdminLog('admin_login', user.uid, `Signed in via Firebase (${rec.role})`);
    await refreshAllData();
  } catch (err) {
    const showVerify = Boolean(err?.showVerifyBtn);
    if (!showVerify) {
      await clients.authMod.signOut(clients.auth).catch(() => {});
    }
    adminState.currentAdmin = null;
    showView('login');
    const code = String(err?.code || '');
    const msg = code.includes('permission')
      ? 'Access Denied: This account is not authorized to access the Admin Panel.'
      : (err?.message || 'Access Denied: This account is not authorized to access the Admin Panel.');
    showLoginError(msg, showVerify);
  }
}

async function initAdminApp() {
  initTheme();
  $('#adminThemeToggle')?.addEventListener('click', toggleTheme);
  $('#adminPassVisBtn')?.addEventListener('click', () => {
    const inp = $('#adminPasswordInput');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    $('#adminPassVisBtn').textContent = show ? 'Hide' : 'Show';
  });

  $$('.admin-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectAdminTab(btn.dataset.admintab));
  });

  $('#userSearchInput')?.addEventListener('input', renderUsersTable);
  $('#userStatusFilter')?.addEventListener('change', renderUsersTable);
  $('#buildStatusFilter')?.addEventListener('change', renderBuildsTable);
  $('#adminRefreshAllBtn')?.addEventListener('click', () => refreshAllData().then(() => notify('Data refreshed.')).catch((e) => notify(e.message, true)));
  $('#userDetailCloseBtn')?.addEventListener('click', () => { $('#userDetailOverlay').hidden = true; });
  $('#userDetailOverlay')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) $('#userDetailOverlay').hidden = true; });
  $('#toggleBootstrapBtn')?.addEventListener('click', () => {
    const guide = $('#adminBootstrapGuide');
    if (guide) guide.hidden = !guide.hidden;
  });

  const clients = await getFirebaseClients();
  adminState.clients = clients;
  if (!clients) {
    showView('login');
    showLoginError('Could not initialize Firebase SDK.');
    return;
  }

  const { auth, authMod, db, dbMod } = clients;

  $('#adminVerifyEmailBtn')?.addEventListener('click', async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await authMod.sendEmailVerification(user);
      notify(`Verification email sent to ${user.email}. Verify your inbox, then sign in again.`);
    } catch (err) {
      notify(err?.message || 'Could not send verification email.', true);
    }
  });

  $('#adminGoogleBtn')?.addEventListener('click', async () => {
    showLoginError('');
    const btn = $('#adminGoogleBtn');
    setBusy(btn, true, 'Signing in with Google…');
    try {
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await authMod.signInWithPopup(auth, provider);
      await verifyAndEnterAdmin(cred.user);
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        const provider = new authMod.GoogleAuthProvider();
        await authMod.signInWithRedirect(auth, provider);
        return;
      }
      showLoginError(err?.message || 'Google sign-in failed.');
    } finally {
      setBusy(btn, false);
    }
  });

  $('#adminEmailForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showLoginError('');
    const email = ($('#adminEmailInput').value || '').trim();
    const pass = $('#adminPasswordInput').value || '';
    if (!email || !pass) {
      showLoginError('Enter both admin email and password.');
      return;
    }
    const btn = $('#adminEmailSubmitBtn');
    setBusy(btn, true, 'Signing in…');
    try {
      const cred = await authMod.signInWithEmailAndPassword(auth, email, pass);
      $('#adminPasswordInput').value = '';
      await verifyAndEnterAdmin(cred.user);
    } catch (err) {
      showLoginError(err?.message || 'Invalid email or password.');
    } finally {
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
    savedBadge.hidden = true;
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
      await appendAdminLog('update_settings', 'system/settings', `Updated auth/system policy switches`);
      adminState.settings = normalizeSystemSettings(next);
      savedBadge.hidden = false;
      notify('System settings updated.');
      await refreshAllData();
    } catch (err) {
      notify(err.message || 'Could not save settings.', true);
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
      notify(err.message || 'Could not add admin.', true);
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
      notify(err.message || 'Could not save announcement.', true);
    } finally {
      setBusy(btn, false);
    }
  });

  $('#adminLogoutBtn')?.addEventListener('click', async () => {
    await appendAdminLog('admin_logout', adminState.currentAdmin?.uid || '', 'Admin signed out');
    await authMod.signOut(auth).catch(() => {});
    adminState.currentAdmin = null;
    showView('login');
  });

  try {
    const redirectCred = await authMod.getRedirectResult(auth);
    if (redirectCred?.user) {
      await verifyAndEnterAdmin(redirectCred.user);
      return;
    }
  } catch { /* ignore */ }

  if (auth.currentUser) {
    await verifyAndEnterAdmin(auth.currentUser);
  } else {
    showView('login');
  }
}

initAdminApp();
