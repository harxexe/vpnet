const loginScreen = document.getElementById('login-screen');
const dashboardScreen = document.getElementById('dashboard-screen');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const addForm = document.getElementById('add-form');
const addError = document.getElementById('add-error');
const clientTable = document.getElementById('client-table');
const emptyState = document.getElementById('empty-state');
const loadingState = document.getElementById('loading-state');
const peerCount = document.getElementById('peer-count');
const serverPubkeyEl = document.getElementById('server-pubkey');
const logoutBtn = document.getElementById('logout-btn');

const qrModal = document.getElementById('qr-modal');
const qrImage = document.getElementById('qr-image');
const qrTitle = document.getElementById('qr-title');
const qrDownload = document.getElementById('qr-download');
const qrClose = document.getElementById('qr-close');

let pollTimer = null;

function setBtnLoading(btn, on) {
  if (!btn) return;
  btn.classList.toggle('loading', on);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showDashboard() {
  loginScreen.classList.add('hidden');
  dashboardScreen.classList.remove('hidden');
  loadClients();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(loadClients, 15000);
}

function showLogin() {
  dashboardScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  if (pollTimer) clearInterval(pollTimer);
}

async function checkSession() {
  try {
    const { authed } = await api('/api/session');
    if (authed) showDashboard();
    else showLogin();
  } catch {
    showLogin();
  }
}

loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  loginError.textContent = '';
  const btn = loginForm.querySelector('button');
  const password = document.getElementById('password').value;
  setBtnLoading(btn, true);
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify({ password }) });
    document.getElementById('password').value = '';
    showDashboard();
  } catch (err) {
    loginError.textContent = '';
    void loginError.offsetWidth;
    loginError.textContent = err.message;
  } finally {
    setBtnLoading(btn, false);
  }
});

logoutBtn.addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' });
  showLogin();
});

addForm.addEventListener('submit', async e => {
  e.preventDefault();
  addError.textContent = '';
  const btn = addForm.querySelector('button');
  const nameInput = document.getElementById('new-client-name');
  const name = nameInput.value.trim();
  setBtnLoading(btn, true);
  try {
    await api('/api/clients', { method: 'POST', body: JSON.stringify({ name }) });
    nameInput.value = '';
    await loadClients();
  } catch (err) {
    addError.textContent = '';
    void addError.offsetWidth;
    addError.textContent = err.message;
  } finally {
    setBtnLoading(btn, false);
  }
});

function timeAgo(unixSeconds) {
  if (!unixSeconds) return 'never connected';
  const diff = Date.now() / 1000 - unixSeconds;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

let firstLoad = true;

async function loadClients() {
  try {
    const { clients, serverPublicKey } = await api('/api/clients');
    serverPubkeyEl.textContent = serverPublicKey.slice(0, 20) + '…';
    serverPubkeyEl.title = serverPublicKey;

    loadingState.classList.add('hidden');
    peerCount.textContent = `${clients.length} device${clients.length === 1 ? '' : 's'}`;

    if (clients.length === 0) {
      emptyState.classList.remove('hidden');
      clientTable.innerHTML = '';
      firstLoad = false;
      return;
    }
    emptyState.classList.add('hidden');

    clientTable.innerHTML = clients
      .map(
        (c, i) => `
      <div class="client-row" id="row-${c.id}" style="--delay: ${firstLoad ? i : 0}">
        <div class="status-dot ${c.online ? 'online' : ''}"></div>
        <div class="client-info">
          <div class="name">${escapeHtml(c.name)}</div>
          <div class="meta">${c.ip} · ↓ ${formatBytes(c.rx)} · ↑ ${formatBytes(c.tx)}</div>
        </div>
        <div class="handshake">${timeAgo(c.lastHandshake)}</div>
        <div class="client-actions">
          <button class="icon-btn" onclick="showQr('${c.id}', '${escapeHtml(c.name)}')">QR</button>
          <a class="icon-btn" href="/api/clients/${c.id}/config" download="${escapeHtml(c.name)}.conf">.conf</a>
        </div>
        <div class="client-actions">
          <button class="icon-btn danger" onclick="deleteClient('${c.id}', '${escapeHtml(c.name)}')">Remove</button>
        </div>
      </div>`
      )
      .join('');
    firstLoad = false;
  } catch (err) {
    loadingState.classList.add('hidden');
    if (err.message === 'Not authenticated') showLogin();
  }
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

window.showQr = function (id, name) {
  qrTitle.textContent = name;
  qrImage.src = `/api/clients/${id}/qr?ts=${Date.now()}`;
  qrDownload.href = `/api/clients/${id}/config`;
  qrDownload.download = `${name}.conf`;
  qrModal.classList.remove('hidden');
};

qrClose.addEventListener('click', () => qrModal.classList.add('hidden'));
qrModal.addEventListener('click', e => {
  if (e.target === qrModal) qrModal.classList.add('hidden');
});

window.deleteClient = async function (id, name) {
  if (!confirm(`Remove "${name}"? This immediately revokes its VPN access.`)) return;
  const row = document.getElementById(`row-${id}`);
  if (row) row.classList.add('removing');
  try {
    await api(`/api/clients/${id}`, { method: 'DELETE' });
    setTimeout(loadClients, row ? 280 : 0);
  } catch (err) {
    if (row) row.classList.remove('removing');
    alert(err.message);
  }
};

checkSession();
