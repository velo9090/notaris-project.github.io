/* ==========================================================
   SiNotaris & PPAT — Application Logic (Clean & Auto-Sync)
   ========================================================== */

const AUTH_CREDENTIALS = {
  username: 'admin',
  password: '990123'
};

const PROCESS_STEPS = [
  { key: 'dispenda', label: 'Dispenda' },
  { key: 'kpp', label: 'Kantor Pajak (KPP)' },
  { key: 'bpn', label: 'BPN' }
];

const STATE = {
  data: null,
  user: null,
  jenis: 'PPAT', // 'PPAT' | 'NOTARIS'
  view: 'dashboard', // 'dashboard' | 'masuk' | 'siap' | 'diproses' | 'selesai-berkas' | 'pembayaran' | 'notaris-list' | 'pengaturan'
  search: '',
  filterKeperluan: 'Semua',
  filterPembayaran: 'semua',
  activeDetailId: null,
  activeDetailTab: 'masuk',
  draftMasukAttachments: [],
  confirmCallback: null,
  ghConfig: null,
  ghBusy: false,
  ghFeedback: null,
  autoSyncTimer: null,
  pendingSyncReason: '',
  syncState: 'local' // 'local' | 'syncing' | 'synced' | 'error'
};

/* ========================
   THEME (LIGHT / DARK)
   ======================== */
function applyTheme(theme) {
  const mode = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', mode);
  try { localStorage.setItem(THEME_KEY, mode); } catch { /* ignore */ }
  document.querySelectorAll('.theme-label').forEach((el) => {
    el.textContent = mode === 'dark' ? 'Mode Terang' : 'Mode Gelap';
  });
}

function initTheme() {
  let saved = 'light';
  try { saved = localStorage.getItem(THEME_KEY) || 'light'; } catch { saved = 'light'; }
  applyTheme(saved);
}

function toggleTheme() {
  const curr = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(curr === 'dark' ? 'light' : 'dark');
}

/* ========================
   HELPERS
   ======================== */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRupiah(num) {
  const n = Math.max(0, Number(num) || 0);
  return 'Rp ' + n.toLocaleString('id-ID');
}

function formatThousands(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('id-ID');
}

function parseRupiahInput(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

function bindRupiahInputs(scope = document) {
  scope.querySelectorAll('.rupiah-input').forEach((inp) => {
    if (inp.dataset.rupiahBound) return;
    inp.dataset.rupiahBound = '1';
    inp.addEventListener('input', () => {
      const formatted = formatThousands(inp.value);
      inp.value = formatted;
    });
  });
}

function instansiTagClass(instansi) {
  const s = String(instansi || '').toLowerCase();
  if (s === 'dispenda') return 'dispenda';
  if (s === 'kpp') return 'kpp';
  return 'bpn';
}

function formatDate(iso) {
  if (!iso) return '-';
  const parts = String(iso).split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const m = parseInt(parts[1], 10) - 1;
  return `${parseInt(parts[2], 10)} ${months[m] || parts[1]} ${parts[0]}`;
}

function countChecked(list) {
  const arr = Array.isArray(list) ? list : [];
  const done = arr.filter((x) => x.checked).length;
  return { done, total: arr.length, pct: arr.length ? Math.round((done / arr.length) * 100) : 0 };
}

function countStepsDone(record) {
  return PROCESS_STEPS.filter((s) => record.proses?.[s.key]?.status === 'selesai').length;
}

function stageBadgeInfo(tahap) {
  switch (tahap) {
    case 'masuk': return { label: 'Berkas Masuk', cls: 'badge-masuk' };
    case 'siap': return { label: 'Berkas Siap', cls: 'badge-siap' };
    case 'diproses': return { label: 'Sedang Diproses', cls: 'badge-diproses' };
    case 'selesai': return { label: 'Berkas Selesai', cls: 'badge-lunas' };
    default: return { label: tahap, cls: 'badge-neutral' };
  }
}

function processStatusLabel(status) {
  if (status === 'selesai') return 'Selesai';
  if (status === 'proses') return 'Diproses';
  return 'Menunggu';
}

function paymentBadgeInfo(payStatus) {
  if (payStatus === 'lunas') return { label: 'Lunas', cls: 'badge-lunas' };
  if (payStatus === 'sudah_dibayar') return { label: 'Sebagian Dibayar', cls: 'badge-sebagian' };
  return { label: 'Belum Dibayar', cls: 'badge-neutral' };
}

function getUncheckedLabels(list) {
  return (Array.isArray(list) ? list : []).filter((x) => !x.checked).map((x) => x.label);
}

function latestFinishDate(rec) {
  const dates = PROCESS_STEPS.map((s) => rec.proses?.[s.key]?.updatedAt || '').filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : '';
}

function getPaymentRecords() {
  return STATE.data.ppat.filter((r) => {
    const p = computePayment(r);
    return r.tahap === 'selesai' || p.totalBiaya > 0 || p.totalDibayar > 0 || p.riwayat.length > 0;
  });
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  if (document.querySelectorAll('.modal:not(.hidden)').length === 0) {
    document.body.style.overflow = '';
  }
}

function askConfirm(title, message, onConfirm, okLabel = 'Ya, Lanjutkan', okClass = 'btn-danger') {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-message').textContent = message;
  const okBtn = document.getElementById('confirm-ok-btn');
  okBtn.textContent = okLabel;
  okBtn.className = `btn ${okClass}`;
  STATE.confirmCallback = onConfirm;
  openModal('confirm-modal');
}

function getRecordById(id) {
  return STATE.data.ppat.find((r) => r.id === id) || null;
}

function getNotarisById(id) {
  return STATE.data.notaris.find((r) => r.id === id) || null;
}

/* ========================
   PERSIST + AUTO-PUSH TO GITHUB
   ======================== */
function updateSyncIndicator() {
  // Status tersimpan/tersinkron di sidebar dihilangkan sesuai permintaan.
}

function scheduleAutoGitHubSync(reason = '') {
  const token = GitHubSync.getToken();
  if (!token) return;
  STATE.pendingSyncReason = reason || STATE.pendingSyncReason || 'Perbarui data berkas';
  clearTimeout(STATE.autoSyncTimer);
  STATE.autoSyncTimer = setTimeout(() => {
    runAutoGitHubSync();
  }, 650);
}

async function runAutoGitHubSync() {
  const token = GitHubSync.getToken();
  if (!token || STATE.ghBusy) return;
  const cfg = STATE.ghConfig || GitHubSync.loadConfig();
  const reason = STATE.pendingSyncReason || 'Perbarui data berkas';
  STATE.pendingSyncReason = '';
  STATE.ghBusy = true;

  try {
    const result = await GitHubSync.pushJson(cfg, token, STATE.data, `update: ${reason}`);
    STATE.ghConfig = GitHubSync.saveConfig({
      ...cfg,
      lastPushAt: result.pushedAt,
      lastCommitUrl: result.commitUrl,
      lastCommitMsg: result.message
    });
    STATE.ghFeedback = {
      type: 'success',
      html: `Data tersimpan &amp; tersinkron otomatis ke <strong>${esc(cfg.owner)}/${esc(cfg.repo)}</strong>.${result.commitUrl ? ` <a href="${esc(result.commitUrl)}" target="_blank" rel="noopener">Lihat riwayat</a>` : ''}`
    };
    updateSyncIndicator('synced', 'Tersimpan & tersinkron');
    if (STATE.view === 'pengaturan') renderCurrentView();
  } catch (err) {
    STATE.ghFeedback = { type: 'error', message: err.message };
    updateSyncIndicator('error', 'Gagal sinkron otomatis');
    showToast('Data tersimpan lokal, namun gagal sinkron ke GitHub.', 'warning');
    if (STATE.view === 'pengaturan') renderCurrentView();
  } finally {
    STATE.ghBusy = false;
  }
}

function persistData(successMsg = '', syncReason = '') {
  const res = Store.save(STATE.data);
  if (!res.ok) {
    showToast('Penyimpanan penuh. Kurangi lampiran foto atau cadangkan data.', 'error');
    return false;
  }
  updateSidebarBadges();
  if (successMsg) showToast(successMsg, 'success');
  scheduleAutoGitHubSync(syncReason || successMsg || 'Perbarui data');
  return true;
}

/* ========================
   AUTH
   ======================== */
function checkSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.username === AUTH_CREDENTIALS.username) STATE.user = parsed;
    }
  } catch {
    STATE.user = null;
  }
}

function renderAuthState() {
  const loginView = document.getElementById('login-view');
  const appShell = document.getElementById('app-shell');
  if (STATE.user) {
    loginView.classList.add('hidden');
    appShell.classList.remove('hidden');
    document.getElementById('current-user-name').textContent = STATE.user.username;
    updateSidebarBadges();
    renderCurrentView();
    syncLatestFromRemote({ silent: true });
  } else {
    appShell.classList.add('hidden');
    loginView.classList.remove('hidden');
  }
}

async function syncLatestFromRemote({ silent = true } = {}) {
  const cfg = STATE.ghConfig || GitHubSync.loadConfig();
  const token = GitHubSync.getToken();
  try {
    const remote = await GitHubSync.pullPublicLatest(cfg, token);
    if (!remote) return false;
    const localTime = Date.parse(STATE.data?.updatedAt || '') || 0;
    const remoteTime = Date.parse(remote.updatedAt || '') || 0;
    const hasLocalRaw = Boolean(localStorage.getItem(STORAGE_KEY));

    if (!hasLocalRaw || remoteTime > localTime) {
      STATE.data = remote;
      Store.save(STATE.data);
      updateSidebarBadges();
      if (STATE.user) {
        renderCurrentView();
        if (STATE.activeDetailId && !document.getElementById('ppat-detail-modal').classList.contains('hidden')) {
          refreshDetailModal();
        }
      }
      if (!silent) showToast('Data terbaru berhasil dimuat dari server.', 'success');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/* ========================
   SIDEBAR & TOPBAR
   ======================== */
function updateSidebarBadges() {
  const counts = { masuk: 0, siap: 0, diproses: 0, selesai: 0 };
  for (const r of STATE.data.ppat) {
    if (counts[r.tahap] !== undefined) counts[r.tahap] += 1;
  }
  const paymentCount = getPaymentRecords().length;

  document.getElementById('badge-masuk').textContent = counts.masuk;
  document.getElementById('badge-siap').textContent = counts.siap;
  document.getElementById('badge-diproses').textContent = counts.diproses;
  document.getElementById('badge-selesai').textContent = counts.selesai;
  document.getElementById('badge-pembayaran').textContent = paymentCount;
  document.getElementById('badge-notaris').textContent = STATE.data.notaris.length;
}

function syncNavUI() {
  document.querySelectorAll('.jenis-btn').forEach((btn) => {
    const active = btn.dataset.jenis === STATE.jenis;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  document.getElementById('ppat-nav').classList.toggle('hidden', STATE.jenis !== 'PPAT');
  document.getElementById('notaris-nav').classList.toggle('hidden', STATE.jenis !== 'NOTARIS');

  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.view === STATE.view);
  });

  const meta = {
    dashboard: ['Ringkasan', 'Pantau alur berkas dari kedatangan client hingga selesai dan pembayaran.'],
    masuk: ['Berkas Masuk', 'Client datang ke kantor dan melampirkan berkas yang diperlukan. Lengkapi semua lampiran sebelum dikonfirmasi.'],
    siap: ['Berkas Sudah Siap', 'Lengkapi berkas dari lampiran client agar siap diproses ke Dispenda, KPP, dan BPN.'],
    diproses: ['Sedang Diproses', 'Catat progres di Dispenda, KPP, dan BPN. Jika ketiganya selesai, berkas otomatis masuk ke Berkas Selesai.'],
    'selesai-berkas': ['Berkas Selesai', 'Daftar berkas yang seluruh tahapan instansinya sudah dikonfirmasi selesai.'],
    pembayaran: ['Pembayaran', 'Pantau tagihan yang Sebagian Dibayar (beserta sisa) dan yang sudah Lunas.'],
    'notaris-list': ['Daftar Akta Notaris', 'Kelola akta pendirian, perubahan, perjanjian, legalisasi & surat kuasa.'],
    pengaturan: ['Pengaturan & Data', 'Kelola sinkronisasi online otomatis dan cadangan file JSON.']
  };
  const [title, subtitle] = meta[STATE.view] || meta.dashboard;
  document.getElementById('topbar-page-title').textContent = title;
  document.getElementById('topbar-subtitle').textContent = subtitle;

  // Tampilkan tombol Tambah Berkas HANYA di Ringkasan, Berkas Masuk, dan Daftar Notaris
  const addBtn = document.getElementById('primary-add-btn');
  const allowAdd = STATE.view === 'dashboard' || STATE.view === 'masuk' || STATE.view === 'notaris-list';
  addBtn.classList.toggle('hidden', !allowAdd);
  if (allowAdd) {
    addBtn.querySelector('span').textContent = STATE.jenis === 'NOTARIS' ? 'Tambah Akta' : 'Tambah Berkas';
  }
}

function setJenis(jenis) {
  STATE.jenis = jenis;
  STATE.search = '';
  STATE.filterKeperluan = 'Semua';
  STATE.view = jenis === 'NOTARIS' ? 'notaris-list' : 'dashboard';
  closeMobileSidebar();
  renderCurrentView();
}

function setView(view) {
  STATE.view = view;
  closeMobileSidebar();
  renderCurrentView();
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-backdrop').classList.add('hidden');
}

/* ========================
   FILTERING
   ======================== */
function getFilteredPpat(tahapFilter = null) {
  const q = STATE.search.trim().toLowerCase();
  const source = tahapFilter === 'pembayaran' ? getPaymentRecords() : STATE.data.ppat;

  return source.filter((r) => {
    if (tahapFilter && tahapFilter !== 'pembayaran' && r.tahap !== tahapFilter) return false;
    if (STATE.filterKeperluan !== 'Semua' && r.keperluan !== STATE.filterKeperluan) return false;
    if (tahapFilter === 'pembayaran' && STATE.filterPembayaran !== 'semua') {
      if (computePayment(r).status !== STATE.filterPembayaran) return false;
    }
    if (q) {
      const hay = [
        r.noBerkas,
        r.namaClient,
        r.noHp,
        r.keperluan,
        r.lokasiObjek,
        r.catatanAwal,
        r.proses?.dispenda?.catatan,
        r.proses?.kpp?.catatan,
        r.proses?.bpn?.catatan
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => (b.tanggalMasuk || '').localeCompare(a.tanggalMasuk || ''));
}

/* ========================
   SHARED TOOLBAR
   ======================== */
function renderToolbarHTML({ includePaymentFilter = false } = {}) {
  const keperluanChips = ['Semua', 'Balik Nama', 'Hibah'].map((k) =>
    `<button type="button" class="chip ${STATE.filterKeperluan === k ? 'active' : ''}" data-filter-keperluan="${k}">${k}</button>`
  ).join('');

  let payChips = '';
  if (includePaymentFilter) {
    const opts = [
      { val: 'semua', label: 'Semua' },
      { val: 'sudah_dibayar', label: 'Sebagian Dibayar' },
      { val: 'lunas', label: 'Lunas' },
      { val: 'belum_lunas', label: 'Belum Dibayar' }
    ];
    payChips = `<div class="filter-group">${opts.map((o) => `<button type="button" class="chip ${STATE.filterPembayaran === o.val ? 'active' : ''}" data-filter-pay="${o.val}">${o.label}</button>`).join('')}</div>`;
  }

  return `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="view-search-input" placeholder="Cari nama client atau nomor berkas..." value="${esc(STATE.search)}" />
      </div>
      <div class="filter-group">${keperluanChips}</div>
      ${payChips}
    </div>
  `;
}

/* ========================
   VIEW RENDERERS
   ======================== */
function renderCurrentView() {
  syncNavUI();
  const area = document.getElementById('content-area');
  switch (STATE.view) {
    case 'dashboard': area.innerHTML = renderDashboardHTML(); break;
    case 'masuk': area.innerHTML = renderMasukViewHTML(); break;
    case 'siap': area.innerHTML = renderSiapViewHTML(); break;
    case 'diproses': area.innerHTML = renderProsesViewHTML(); break;
    case 'selesai-berkas': area.innerHTML = renderSelesaiBerkasViewHTML(); break;
    case 'pembayaran': area.innerHTML = renderPembayaranViewHTML(); break;
    case 'notaris-list': area.innerHTML = renderNotarisViewHTML(); break;
    case 'pengaturan': area.innerHTML = renderPengaturanViewHTML(); break;
    default: area.innerHTML = renderDashboardHTML();
  }
  bindViewEvents();
}

function renderDashboardHTML() {
  const list = STATE.data.ppat;
  const cMasuk = list.filter((r) => r.tahap === 'masuk').length;
  const cSiap = list.filter((r) => r.tahap === 'siap').length;
  const cProses = list.filter((r) => r.tahap === 'diproses').length;
  const cSelesai = list.filter((r) => r.tahap === 'selesai').length;
  const cBayar = getPaymentRecords().length;
  const filtered = getFilteredPpat(null);

  const rowsHTML = filtered.length
    ? filtered.map((r) => {
        const st = stageBadgeInfo(r.tahap);
        const pay = computePayment(r);
        const payBadge = paymentBadgeInfo(pay.status);
        return `
          <tr>
            <td class="client-cell">
              <strong>${esc(r.namaClient)}</strong>
              <span>${esc(r.noBerkas)} • ${esc(r.lokasiObjek || formatDate(r.tanggalMasuk))}</span>
            </td>
            <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
            <td><span class="badge ${st.cls}">${st.label}</span></td>
            <td>
              <span class="badge ${payBadge.cls}">${payBadge.label}</span>
              ${pay.status === 'sudah_dibayar' ? `<div class="muted-text" style="font-size:12px;margin-top:3px;">Sisa ${formatRupiah(pay.sisa)}</div>` : ''}
            </td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="${r.tahap === 'selesai' ? 'selesai-berkas' : r.tahap}">Buka</button>
              </div>
            </td>
          </tr>
        `;
      }).join('')
    : '';

  return `
    <div class="flow-grid">
      <button type="button" class="flow-card" data-jump-view="masuk">
        <div class="flow-step-label">Langkah 1</div>
        <div class="flow-title">Berkas Masuk</div>
        <div class="flow-count">${cMasuk}</div>
        <div class="flow-hint">Lampiran dari client</div>
      </button>
      <button type="button" class="flow-card" data-jump-view="siap">
        <div class="flow-step-label">Langkah 2</div>
        <div class="flow-title">Berkas Sudah Siap</div>
        <div class="flow-count">${cSiap}</div>
        <div class="flow-hint">Dilengkapi ke instansi</div>
      </button>
      <button type="button" class="flow-card" data-jump-view="diproses">
        <div class="flow-step-label">Langkah 3</div>
        <div class="flow-title">Sedang Diproses</div>
        <div class="flow-count">${cProses}</div>
        <div class="flow-hint">Dispenda • KPP • BPN</div>
      </button>
      <button type="button" class="flow-card" data-jump-view="selesai-berkas">
        <div class="flow-step-label">Langkah 4</div>
        <div class="flow-title">Berkas Selesai</div>
        <div class="flow-count">${cSelesai}</div>
        <div class="flow-hint">Otomatis terisi</div>
      </button>
      <button type="button" class="flow-card" data-jump-view="pembayaran">
        <div class="flow-step-label">Langkah 5</div>
        <div class="flow-title">Pembayaran</div>
        <div class="flow-count">${cBayar}</div>
        <div class="flow-hint">Cicilan &amp; pelunasan</div>
      </button>
    </div>

    ${renderToolbarHTML()}

    <div class="panel">
      <div class="panel-header">
        <h3>Semua Berkas PPAT (${filtered.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas</button>
      </div>
      ${filtered.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Client &amp; Berkas</th>
                <th>Keperluan</th>
                <th>Tahap</th>
                <th>Pembayaran</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>${rowsHTML}</tbody>
          </table>
        </div>
      ` : `
        <div class="empty-state">
          <h4>Belum ada berkas</h4>
          <p>Klik tombol Tambah Berkas untuk mencatat client pertama.</p>
          <button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas</button>
        </div>
      `}
    </div>
  `;
}

function renderMasukViewHTML() {
  const rows = getFilteredPpat('masuk');
  const body = rows.map((r) => {
    const stat = countChecked(r.berkasMasuk);
    const missing = getUncheckedLabels(r.berkasMasuk);
    const complete = missing.length === 0 && stat.total > 0;
    return `
      <tr>
        <td class="client-cell">
          <strong>${esc(r.namaClient)}</strong>
          <span>${esc(r.noBerkas)} • Datang ${formatDate(r.tanggalMasuk)}</span>
          ${!complete ? `<span class="missing-hint">Kurang: ${esc(missing.join(', '))}</span>` : ''}
        </td>
        <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
        <td>
          <div class="progress-inline">
            <div class="progress-bar"><div class="progress-fill ${complete ? 'green' : ''}" style="width:${stat.pct}%"></div></div>
            <span class="progress-text">${stat.done}/${stat.total}</span>
          </div>
        </td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="masuk">${complete ? 'Lihat Lampiran' : 'Lengkapi Lampiran'}</button>
            <button type="button" class="btn ${complete ? 'btn-success' : 'btn-outline'} btn-xs" data-confirm-masuk="${esc(r.id)}" ${complete ? '' : 'disabled title="Lengkapi semua lampiran client terlebih dahulu"'}>Konfirmasi → Siap</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Berkas Masuk (${rows.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas</button>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Client &amp; Berkas</th>
                <th>Keperluan</th>
                <th>Lampiran Client</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      ` : `
        <div class="empty-state">
          <h4>Tidak ada berkas masuk saat ini</h4>
          <p>Semua berkas masuk sudah dikonfirmasi atau belum ada client baru.</p>
          <button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas</button>
        </div>
      `}
    </div>
  `;
}

function renderSiapViewHTML() {
  const rows = getFilteredPpat('siap');
  const body = rows.map((r) => {
    const stat = countChecked(r.berkasSiap);
    const complete = stat.done === stat.total && stat.total > 0;
    return `
      <tr>
        <td class="client-cell">
          <strong>${esc(r.namaClient)}</strong>
          <span>${esc(r.noBerkas)} • ${esc(r.lokasiObjek || '-')}</span>
        </td>
        <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
        <td>
          <div class="progress-inline">
            <div class="progress-bar"><div class="progress-fill ${complete ? 'green' : 'teal'}" style="width:${stat.pct}%"></div></div>
            <span class="progress-text">${stat.done}/${stat.total} siap</span>
          </div>
        </td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-primary btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="siap">Update Berkas</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Berkas Sudah Siap (${rows.length})</h3>
        <span class="muted-text">Data berasal otomatis dari Berkas Masuk yang sudah dikonfirmasi</span>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Client &amp; Berkas</th>
                <th>Keperluan</th>
                <th>Kelengkapan</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      ` : `
        <div class="empty-state">
          <h4>Belum ada berkas di tahap ini</h4>
          <p>Konfirmasi berkas dari menu <strong>Berkas Masuk</strong> agar otomatis masuk ke sini.</p>
          <button type="button" class="btn btn-outline btn-sm" data-jump-view="masuk">Buka Berkas Masuk</button>
        </div>
      `}
    </div>
  `;
}

function renderProsesViewHTML() {
  const rows = getFilteredPpat('diproses');
  if (!rows.length) {
    return `
      ${renderToolbarHTML()}
      <div class="panel">
        <div class="empty-state">
          <h4>Tidak ada berkas yang sedang diproses</h4>
          <p>Kirim berkas dari menu <strong>Berkas Sudah Siap</strong> untuk mulai mencatat proses Dispenda, KPP, dan BPN.</p>
          <button type="button" class="btn btn-outline btn-sm" data-jump-view="siap">Buka Berkas Sudah Siap</button>
        </div>
      </div>
    `;
  }

  const cards = rows.map((r) => {
    const doneCount = countStepsDone(r);
    const stepsHTML = PROCESS_STEPS.map((step, idx) => {
      const data = r.proses[step.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
      return `
        <div class="step-box status-${esc(data.status)}">
          <div class="step-box-head">
            <div class="step-box-title">
              <span class="step-num">${idx + 1}</span>
              <span>${step.label}</span>
            </div>
            <span class="badge ${data.status === 'selesai' ? 'badge-lunas' : data.status === 'proses' ? 'badge-diproses' : 'badge-neutral'}">${processStatusLabel(data.status)}</span>
          </div>
          <div class="step-note-preview">${data.catatan ? esc(data.catatan) : '<em>Belum ada catatan.</em>'}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;">
            <span class="muted-text" style="font-size:12px;">${data.updatedAt ? formatDate(data.updatedAt) : ''}</span>
            ${data.status !== 'selesai'
              ? `<button type="button" class="btn btn-success btn-xs" data-quick-done-id="${esc(r.id)}" data-quick-done-step="${step.key}">Konfirmasi Selesai</button>`
              : `<span class="badge badge-lunas">Terkonfirmasi</span>`
            }
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="process-card">
        <div class="process-card-head">
          <div>
            <div class="detail-meta-top">
              <span class="file-code">${esc(r.noBerkas)}</span>
              <span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span>
              <span class="badge badge-diproses">${doneCount}/3 Selesai</span>
            </div>
            <h3 style="font-size:17px;font-weight:800;">${esc(r.namaClient)}</h3>
            <p class="muted-text">${esc(r.lokasiObjek || '-')}</p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-open-detail="${esc(r.id)}" data-detail-tab="diproses">Ubah Status &amp; Catatan</button>
        </div>
        <div class="process-steps-grid">${stepsHTML}</div>
      </div>
    `;
  }).join('');

  return `${renderToolbarHTML()}<div class="card-list">${cards}</div>`;
}

function renderSelesaiBerkasViewHTML() {
  const rows = getFilteredPpat('selesai');
  const body = rows.map((r) => {
    const pay = computePayment(r);
    const payBadge = paymentBadgeInfo(pay.status);
    const finishDate = latestFinishDate(r);
    return `
      <tr>
        <td class="client-cell">
          <strong>${esc(r.namaClient)}</strong>
          <span>${esc(r.noBerkas)} • ${esc(r.lokasiObjek || '-')}</span>
        </td>
        <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
        <td>
          <div class="mini-steps">
            <span class="mini-step selesai">Dispenda ✓</span>
            <span class="mini-step selesai">KPP ✓</span>
            <span class="mini-step selesai">BPN ✓</span>
          </div>
        </td>
        <td>${formatDate(finishDate)}</td>
        <td><span class="badge ${payBadge.cls}">${payBadge.label}</span></td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="selesai-berkas">Lihat</button>
            <button type="button" class="btn btn-primary btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="pembayaran">Pembayaran</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Berkas Selesai (${rows.length})</h3>
        <span class="muted-text">Otomatis masuk saat Dispenda, KPP, dan BPN selesai semua</span>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Client &amp; Berkas</th>
                <th>Keperluan</th>
                <th>Status Tahapan</th>
                <th>Tgl Selesai</th>
                <th>Pembayaran</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      ` : `
        <div class="empty-state">
          <h4>Belum ada berkas selesai</h4>
          <p>Konfirmasi selesai semua tahap (Dispenda, KPP, BPN) di menu <strong>Sedang Diproses</strong> agar berkas otomatis muncul di sini.</p>
          <button type="button" class="btn btn-outline btn-sm" data-jump-view="diproses">Buka Sedang Diproses</button>
        </div>
      `}
    </div>
  `;
}

function renderPembayaranViewHTML() {
  const all = getPaymentRecords();
  let sumPaidSebagian = 0;
  let sumSisa = 0;
  let sumLunas = 0;
  let countSebagian = 0;
  let countLunas = 0;

  for (const r of all) {
    const p = computePayment(r);
    if (p.status === 'lunas') {
      countLunas += 1;
      sumLunas += p.totalBiaya || p.totalDibayar;
    } else if (p.status === 'sudah_dibayar') {
      countSebagian += 1;
      sumPaidSebagian += p.totalDibayar;
      sumSisa += p.sisa;
    } else {
      sumSisa += p.sisa;
    }
  }

  const rows = getFilteredPpat('pembayaran');
  const body = rows.map((r) => {
    const p = computePayment(r);
    const badge = paymentBadgeInfo(p.status);
    return `
      <tr>
        <td class="client-cell">
          <strong>${esc(r.namaClient)}</strong>
          <span>${esc(r.noBerkas)} • ${esc(r.keperluan)}</span>
        </td>
        <td><span class="badge ${badge.cls}">${badge.label}</span></td>
        <td><strong>${formatRupiah(p.totalBiaya)}</strong></td>
        <td style="color:var(--green);font-weight:700;">${formatRupiah(p.totalDibayar)}</td>
        <td style="color:${p.sisa > 0 ? 'var(--red)' : 'var(--text-light)'};font-weight:700;">${p.status === 'lunas' ? 'Rp 0' : formatRupiah(p.sisa)}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-primary btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="pembayaran">Kelola Pembayaran</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div class="summary-grid-3">
      <div class="summary-card paid">
        <div class="label">Sebagian Dibayar (${countSebagian} Berkas)</div>
        <div class="value">${formatRupiah(sumPaidSebagian)}</div>
        <div class="hint">Total yang sudah dibayarkan sebagian</div>
      </div>
      <div class="summary-card rem">
        <div class="label">Sisa Belum Dibayarkan</div>
        <div class="value">${formatRupiah(sumSisa)}</div>
        <div class="hint">Sisa tagihan yang masih berjalan</div>
      </div>
      <div class="summary-card done">
        <div class="label">Sudah Lunas (${countLunas} Berkas)</div>
        <div class="value">${formatRupiah(sumLunas)}</div>
        <div class="hint">Pembayaran selesai penuh</div>
      </div>
    </div>

    ${renderToolbarHTML({ includePaymentFilter: true })}

    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Pembayaran (${rows.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" id="btn-open-add-pembayaran">+ Tambah Pembayaran</button>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Client &amp; Berkas</th>
                <th>Status</th>
                <th>Total Biaya</th>
                <th>Sudah Dibayar</th>
                <th>Sisa Belum Dibayar</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      ` : `
        <div class="empty-state">
          <h4>Belum ada data pembayaran pada filter ini</h4>
          <p>Ubah filter status atau buka berkas dari menu Berkas Selesai untuk mulai mencatat pembayaran.</p>
        </div>
      `}
    </div>
  `;
}

function renderNotarisViewHTML() {
  const q = STATE.search.trim().toLowerCase();
  const rows = STATE.data.notaris.filter((item) => {
    if (!q) return true;
    return [item.noBerkas, item.namaClient, item.jenisAkta, item.status, item.catatan].join(' ').toLowerCase().includes(q);
  });

  const body = rows.map((item) => `
    <tr>
      <td class="client-cell">
        <strong>${esc(item.namaClient)}</strong>
        <span>${esc(item.noBerkas)} • ${esc(item.noHp || '-')}</span>
      </td>
      <td><span class="badge badge-gold">${esc(item.jenisAkta)}</span></td>
      <td><span class="badge ${item.status === 'Selesai' ? 'badge-lunas' : 'badge-navy'}">${esc(item.status)}</span></td>
      <td>${formatDate(item.tanggalMasuk)}</td>
      <td class="muted-text" style="max-width:240px;">${esc(item.catatan || '-')}</td>
      <td>
        <div class="row-actions">
          <button type="button" class="btn btn-outline btn-xs" data-edit-notaris="${esc(item.id)}">Ubah</button>
          <button type="button" class="btn btn-danger-outline btn-xs" data-delete-notaris="${esc(item.id)}">Hapus</button>
        </div>
      </td>
    </tr>
  `).join('');

  return `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="view-search-input" placeholder="Cari nama client atau jenis akta..." value="${esc(STATE.search)}" />
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Akta Notaris (${rows.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-notaris">+ Tambah Akta</button>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Client / Badan Usaha</th>
                <th>Jenis Keperluan</th>
                <th>Status</th>
                <th>Tgl Masuk</th>
                <th>Catatan</th>
                <th style="text-align:right;">Aksi</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      ` : `
        <div class="empty-state">
          <h4>Belum ada akta Notaris</h4>
          <p>Klik Tambah Akta untuk mulai mencatat.</p>
        </div>
      `}
    </div>
  `;
}

function renderPengaturanViewHTML() {
  const jsonText = JSON.stringify(STATE.data, null, 2);
  const sizeKB = (new Blob([jsonText]).size / 1024).toFixed(1);
  const cfg = STATE.ghConfig || GitHubSync.loadConfig();
  const token = GitHubSync.getToken();

  const statusText = STATE.ghFeedback
    ? `<div class="sync-status-banner ${esc(STATE.ghFeedback.type)}">${STATE.ghFeedback.html || esc(STATE.ghFeedback.message)}</div>`
    : `<div class="sync-status-banner">${cfg.lastPushAt ? `Sinkronisasi otomatis terakhir: <strong>${esc(new Date(cfg.lastPushAt).toLocaleString('id-ID'))}</strong>` : 'Isi kunci akses GitHub satu kali agar setiap tombol simpan/konfirmasi langsung memperbarui data online secara otomatis.'}</div>`;

  return `
    <div class="settings-grid">
      <div class="panel">
        <div class="panel-header">
          <div>
            <h3>Sinkronisasi Online Otomatis (GitHub)</h3>
            <p class="muted-text">Jika aktif, setiap kali Anda menekan Simpan, Konfirmasi, atau Catat Pembayaran, data JSON otomatis ter-update &amp; ter-push ke GitHub.</p>
          </div>
          <span class="badge ${token ? 'badge-lunas' : 'badge-neutral'}">${token ? 'Aktif' : 'Belum Aktif'}</span>
        </div>
        <div class="panel-body">
          <div class="form-grid-2">
            <div class="form-group">
              <label for="gh-owner">Akun GitHub (Owner)</label>
              <input id="gh-owner" type="text" value="${esc(cfg.owner)}" />
            </div>
            <div class="form-group">
              <label for="gh-repo">Nama Repository</label>
              <input id="gh-repo" type="text" value="${esc(cfg.repo)}" />
            </div>
            <div class="form-group">
              <label for="gh-branch">Branch</label>
              <input id="gh-branch" type="text" value="${esc(cfg.branch)}" />
            </div>
            <div class="form-group">
              <label for="gh-path">Lokasi File JSON</label>
              <input id="gh-path" type="text" value="${esc(cfg.path)}" />
            </div>
          </div>

          <div class="form-group">
            <label for="gh-token">Kunci Akses GitHub (Personal Access Token)</label>
            <div class="input-with-action">
              <input id="gh-token" type="password" value="${esc(token)}" placeholder="Tempel github_pat_... atau ghp_..." autocomplete="off" />
              <button type="button" id="gh-toggle-token" class="input-inline-btn" aria-label="Tampilkan token">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
            </div>
          </div>

          <label class="sync-check-row">
            <input type="checkbox" id="gh-remember-token" ${cfg.rememberToken ? 'checked' : ''} />
            <span>Ingat kunci akses di perangkat ini</span>
          </label>

          <div class="sync-actions-row">
            <button type="button" class="btn btn-primary btn-sm" id="btn-gh-save">Simpan &amp; Aktifkan Otomatis</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-gh-test" ${STATE.ghBusy ? 'disabled' : ''}>Uji Koneksi</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-gh-pull" ${STATE.ghBusy ? 'disabled' : ''}>Ambil Data dari GitHub</button>
            ${token ? `<button type="button" class="btn btn-danger-outline btn-sm" id="btn-gh-clear-token">Matikan / Hapus Kunci</button>` : ''}
          </div>

          ${statusText}
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3>Cadangan Data (Format JSON)</h3>
          <span class="file-code">${sizeKB} KB</span>
        </div>
        <div class="panel-body" style="display:grid;gap:12px;">
          <div class="action-card">
            <div>
              <h4>Simpan Cadangan ke Komputer</h4>
              <p>Unduh seluruh data PPAT (${STATE.data.ppat.length}) dan Notaris (${STATE.data.notaris.length}) sebagai file <code>.json</code>.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-json">Unduh File JSON</button>
          </div>
          <div class="action-card">
            <div>
              <h4>Pulihkan dari File JSON</h4>
              <p>Unggah kembali file cadangan <code>.json</code> yang pernah disimpan.</p>
            </div>
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">
              Pilih File JSON
              <input type="file" id="input-import-json" accept="application/json,.json" hidden />
            </label>
          </div>
          <div class="action-card">
            <div>
              <h4>Reset Semua Data &amp; No. Berkas</h4>
              <p>Hapus seluruh data testing agar <strong>No. Berkas otomatis</strong> kembali mulai dari <code>001</code> (ikut memperbarui data online jika sinkronisasi aktif).</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="btn-reset-demo">Reset Demo</button>
              <button type="button" class="btn btn-danger-outline btn-sm" id="btn-clear-all">Reset Semua Data &amp; ID</button>
            </div>
          </div>

          <details style="margin-top:6px;">
            <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--text-muted);padding:6px 0;">Lihat isi data JSON</summary>
            <pre class="json-preview mt-12">${esc(jsonText)}</pre>
          </details>
        </div>
      </div>
    </div>
  `;
}

/* ========================
   VIEW EVENT BINDING
   ======================== */
function bindViewEvents() {
  const searchEl = document.getElementById('view-search-input');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      STATE.search = e.target.value;
      const caret = e.target.selectionStart;
      renderCurrentView();
      const ref = document.getElementById('view-search-input');
      if (ref) {
        ref.focus();
        ref.setSelectionRange(caret, caret);
      }
    });
  }

  document.querySelectorAll('[data-jump-view]').forEach((el) => {
    el.addEventListener('click', () => setView(el.dataset.jumpView));
  });
  document.querySelectorAll('[data-filter-keperluan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.filterKeperluan = btn.dataset.filterKeperluan;
      renderCurrentView();
    });
  });
  document.querySelectorAll('[data-filter-pay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.filterPembayaran = btn.dataset.filterPay;
      renderCurrentView();
    });
  });
  document.querySelectorAll('[data-open-new-ppat]').forEach((btn) => {
    btn.addEventListener('click', () => openPpatFormModal());
  });
  document.querySelectorAll('[data-open-detail]').forEach((btn) => {
    btn.addEventListener('click', () => openDetailModal(btn.dataset.openDetail, btn.dataset.detailTab));
  });

  // Konfirmasi cepat: Berkas Masuk -> Berkas Sudah Siap
  document.querySelectorAll('[data-confirm-masuk]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = getRecordById(btn.dataset.confirmMasuk);
      if (!rec) return;
      moveMasukToSiap(rec);
    });
  });

  // Konfirmasi cepat per step di Sedang Diproses
  document.querySelectorAll('[data-quick-done-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = getRecordById(btn.dataset.quickDoneId);
      const stepKey = btn.dataset.quickDoneStep;
      if (!rec || !stepKey) return;
      markProcessStepDone(rec, stepKey);
    });
  });

  // Notaris actions
  const addNotarisBtn = document.getElementById('btn-add-notaris');
  if (addNotarisBtn) addNotarisBtn.addEventListener('click', () => openNotarisFormModal());

  document.querySelectorAll('[data-edit-notaris]').forEach((btn) => {
    btn.addEventListener('click', () => openNotarisFormModal(btn.dataset.editNotaris));
  });
  document.querySelectorAll('[data-delete-notaris]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = getNotarisById(btn.dataset.deleteNotaris);
      if (!rec) return;
      askConfirm('Hapus Akta Notaris', `Yakin ingin menghapus "${rec.namaClient}"?`, () => {
        STATE.data.notaris = STATE.data.notaris.filter((x) => x.id !== rec.id);
        persistData('Akta Notaris dihapus.', `Hapus akta ${rec.namaClient}`);
        renderCurrentView();
      });
    });
  });

  // Pengaturan & Data
  const expBtn = document.getElementById('btn-export-json');
  if (expBtn) expBtn.addEventListener('click', () => {
    Store.exportToFile(STATE.data);
    showToast('File cadangan JSON berhasil diunduh.', 'success');
  });

  const impInput = document.getElementById('input-import-json');
  if (impInput) impInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = Store.parseImportedJson(reader.result);
        askConfirm('Pulihkan Data JSON', `Muat ${parsed.ppat.length} berkas PPAT dan ${parsed.notaris.length} akta Notaris? Data saat ini akan diganti.`, () => {
          STATE.data = parsed;
          persistData('Data berhasil dipulihkan.', 'Pulihkan data JSON');
          renderCurrentView();
        }, 'Ya, Pulihkan', 'btn-primary');
      } catch (err) {
        showToast(err.message || 'File JSON tidak valid.', 'error');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  });

  const resetBtn = document.getElementById('btn-reset-demo');
  if (resetBtn) resetBtn.addEventListener('click', () => {
    askConfirm('Reset Data Contoh', 'Data saat ini akan diganti dengan data demo awal. Lanjutkan?', () => {
      STATE.data = Store.seed();
      persistData('Data contoh dimuat ulang.', 'Reset data contoh');
      renderCurrentView();
    });
  });

  const addPayModalBtn = document.getElementById('btn-open-add-pembayaran');
  if (addPayModalBtn) addPayModalBtn.addEventListener('click', openPembayaranAddModal);

  const clearBtn = document.getElementById('btn-clear-all');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    askConfirm(
      'Reset Semua Data & ID',
      'Apakah Anda yakin ingin menghapus semua data PPAT & Notaris dan mereset No. Berkas otomatis kembali ke 001? Data online juga akan diperbarui jika sinkronisasi aktif.',
      () => {
        STATE.data = Store.empty();
        persistData('Semua data direset. No. Berkas dimulai kembali dari 001.', 'Reset semua data & No. Berkas');
        renderCurrentView();
      },
      'Ya, Reset Semua'
    );
  });

  // GitHub Settings
  const ghToggle = document.getElementById('gh-toggle-token');
  if (ghToggle) ghToggle.addEventListener('click', () => {
    const inp = document.getElementById('gh-token');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  const ghSaveBtn = document.getElementById('btn-gh-save');
  if (ghSaveBtn) ghSaveBtn.addEventListener('click', () => {
    const { token } = readAndSaveGhForm();
    if (token) {
      STATE.ghFeedback = { type: 'success', message: 'Sinkronisasi otomatis aktif. Setiap perubahan akan langsung tersimpan & ter-push ke GitHub.' };
      updateSyncIndicator('synced', 'Sinkron otomatis aktif');
      showToast('Sinkronisasi otomatis diaktifkan.', 'success');
    } else {
      STATE.ghFeedback = { type: '', message: 'Pengaturan disimpan. Isi kunci akses GitHub untuk mengaktifkan sinkronisasi otomatis.' };
      updateSyncIndicator('local', 'Tersimpan di perangkat');
    }
    renderCurrentView();
  });

  const ghClearBtn = document.getElementById('btn-gh-clear-token');
  if (ghClearBtn) ghClearBtn.addEventListener('click', () => {
    GitHubSync.clearToken();
    STATE.ghConfig.rememberToken = false;
    GitHubSync.saveConfig(STATE.ghConfig);
    STATE.ghFeedback = { type: '', message: 'Kunci akses dihapus. Data kini hanya disimpan di perangkat ini.' };
    updateSyncIndicator('local', 'Tersimpan di perangkat');
    renderCurrentView();
  });

  const ghTestBtn = document.getElementById('btn-gh-test');
  if (ghTestBtn) ghTestBtn.addEventListener('click', async () => {
    const { cfg, token } = readAndSaveGhForm();
    if (!token) {
      STATE.ghFeedback = { type: 'error', message: 'Masukkan kunci akses GitHub terlebih dahulu.' };
      renderCurrentView();
      return;
    }
    STATE.ghBusy = true;
    renderCurrentView();
    try {
      const info = await GitHubSync.testConnection(cfg, token);
      STATE.ghFeedback = {
        type: info.canPush ? 'success' : 'error',
        message: info.canPush
          ? `Koneksi berhasil ke ${info.fullName}. Siap menyimpan otomatis.`
          : `Terhubung ke ${info.fullName}, namun kunci ini belum punya izin menulis data.`
      };
      showToast(info.canPush ? 'Koneksi berhasil!' : 'Izin menulis belum aktif.', info.canPush ? 'success' : 'warning');
    } catch (err) {
      STATE.ghFeedback = { type: 'error', message: err.message };
      showToast(err.message, 'error');
    } finally {
      STATE.ghBusy = false;
      renderCurrentView();
    }
  });

  const ghPullBtn = document.getElementById('btn-gh-pull');
  if (ghPullBtn) ghPullBtn.addEventListener('click', async () => {
    const { cfg, token } = readAndSaveGhForm();
    STATE.ghBusy = true;
    renderCurrentView();
    try {
      const res = await GitHubSync.pullJson(cfg, token);
      STATE.ghBusy = false;
      renderCurrentView();
      askConfirm('Ambil Data dari GitHub', `Ditemukan ${res.data.ppat.length} berkas PPAT dan ${res.data.notaris.length} akta Notaris. Data di perangkat ini akan diganti.`, () => {
        STATE.data = res.data;
        Store.save(STATE.data);
        updateSidebarBadges();
        STATE.ghFeedback = { type: 'success', message: 'Data terbaru berhasil diambil dari GitHub.' };
        showToast('Data berhasil diambil dari GitHub.', 'success');
        renderCurrentView();
      }, 'Ya, Ambil Data', 'btn-primary');
    } catch (err) {
      STATE.ghBusy = false;
      STATE.ghFeedback = { type: 'error', message: err.message };
      showToast(err.message, 'error');
      renderCurrentView();
    }
  });
}

function readAndSaveGhForm() {
  const owner = document.getElementById('gh-owner')?.value.trim() || STATE.ghConfig.owner;
  const repo = document.getElementById('gh-repo')?.value.trim() || STATE.ghConfig.repo;
  const branch = document.getElementById('gh-branch')?.value.trim() || STATE.ghConfig.branch;
  const path = document.getElementById('gh-path')?.value.trim() || STATE.ghConfig.path;
  const rememberToken = Boolean(document.getElementById('gh-remember-token')?.checked);
  const token = (document.getElementById('gh-token')?.value || '').trim();

  STATE.ghConfig = GitHubSync.saveConfig({ ...STATE.ghConfig, owner, repo, branch, path, rememberToken });
  GitHubSync.setToken(token, rememberToken);
  return { cfg: STATE.ghConfig, token };
}

/* ========================
   WORKFLOW TRANSITIONS
   ======================== */
function moveMasukToSiap(rec) {
  const missing = getUncheckedLabels(rec.berkasMasuk);
  if (missing.length > 0) {
    showToast(`Lampiran client belum lengkap: ${missing.join(', ')}.`, 'warning');
    return;
  }
  rec.tahap = 'siap';
  persistData(`Lampiran "${rec.namaClient}" lengkap & siap dilengkapi untuk Dispenda, KPP, dan BPN.`, `Konfirmasi berkas masuk ${rec.namaClient}`);
  if (STATE.activeDetailId === rec.id) {
    STATE.activeDetailTab = 'siap';
    refreshDetailModal();
  }
  renderCurrentView();
}

function checkAutoMoveToSelesai(rec) {
  if (allProcessStepsDone(rec) && rec.tahap !== 'selesai') {
    rec.tahap = 'selesai';
    return true;
  }
  if (!allProcessStepsDone(rec) && rec.tahap === 'selesai') {
    rec.tahap = 'diproses';
  }
  return false;
}

function markProcessStepDone(rec, stepKey) {
  const execute = () => {
    rec.proses[stepKey] = {
      ...(rec.proses[stepKey] || {}),
      status: 'selesai',
      updatedAt: rec.proses[stepKey]?.updatedAt || todayISO()
    };
    const moved = checkAutoMoveToSelesai(rec);
    const stepName = PROCESS_STEPS.find((s) => s.key === stepKey)?.label || stepKey;
    const msg = moved
      ? `Semua tahap selesai! "${rec.namaClient}" otomatis masuk ke Berkas Selesai.`
      : `Tahap ${stepName} dikonfirmasi selesai.`;
    persistData(msg, `Selesai tahap ${stepName} - ${rec.namaClient}`);
    if (STATE.activeDetailId === rec.id) {
      if (moved) STATE.activeDetailTab = 'selesai-berkas';
      refreshDetailModal();
    }
    renderCurrentView();
  };

  if (stepKey === 'bpn') {
    const missingDocs = getUncheckedLabels(rec.berkasSiap);
    const dispendaDone = rec.proses.dispenda?.status === 'selesai';
    const kppDone = rec.proses.kpp?.status === 'selesai';
    if (missingDocs.length > 0 || !dispendaDone || !kppDone) {
      const notes = [];
      if (!dispendaDone) notes.push('Dispenda belum selesai');
      if (!kppDone) notes.push('KPP belum selesai');
      if (missingDocs.length > 0) notes.push(`berkas belum diceklis: ${missingDocs.join(', ')}`);
      askConfirm(
        'Konfirmasi Selesai BPN',
        `Perhatian: ${notes.join('; ')}. Apakah Anda yakin ingin tetap menandai BPN selesai?`,
        execute,
        'Ya, Tandai Selesai',
        'btn-primary'
      );
      return;
    }
  }
  execute();
}

/* ========================
   PPAT CREATE / EDIT MODAL
   ======================== */
function readSertifikatFromForm() {
  return {
    jenis: document.getElementById('ppat-sert-jenis').value || 'SHM',
    jenisCustom: document.getElementById('ppat-sert-jenis-custom').value.trim(),
    nomor: document.getElementById('ppat-sert-nomor').value.trim(),
    kelurahan: document.getElementById('ppat-sert-kelurahan').value.trim()
  };
}

function syncSertifikatPreview() {
  const sert = readSertifikatFromForm();
  const customWrap = document.getElementById('ppat-sert-custom-wrap');
  const nomorInput = document.getElementById('ppat-sert-nomor');
  customWrap.classList.toggle('hidden', sert.jenis !== 'Lainnya');
  if (sert.jenis === 'NIB') nomorInput.placeholder = 'Contoh: 10.02.01.03.00456 (NIB Elektronik)';
  else if (sert.jenis === 'SHM') nomorInput.placeholder = 'Contoh: 023211';
  else if (sert.jenis === 'SHGB') nomorInput.placeholder = 'Contoh: 00891';
  else nomorInput.placeholder = 'Masukkan nomor sertifikat';
  const out = formatSertifikat(sert);
  document.getElementById('ppat-sert-preview').textContent = out || '-';
}

function openPpatFormModal(editId = null) {
  const form = document.getElementById('ppat-form');
  form.reset();
  document.getElementById('ppat-edit-id').value = editId || '';

  if (editId) {
    const rec = getRecordById(editId);
    if (!rec) return;
    document.getElementById('ppat-modal-title').textContent = 'Ubah Informasi Berkas';
    document.getElementById('ppat-nama-client').value = rec.namaClient;
    document.getElementById('ppat-keperluan').value = rec.keperluan;
    document.getElementById('ppat-no-hp').value = rec.noHp;
    document.getElementById('ppat-tanggal-masuk').value = rec.tanggalMasuk;
    document.getElementById('ppat-no-berkas').value = rec.noBerkas;
    const sert = rec.sertifikat || parseLokasiObjek(rec.lokasiObjek);
    document.getElementById('ppat-sert-jenis').value = sert.jenis || 'SHM';
    document.getElementById('ppat-sert-jenis-custom').value = sert.jenisCustom || '';
    document.getElementById('ppat-sert-nomor').value = sert.nomor || '';
    document.getElementById('ppat-sert-kelurahan').value = sert.kelurahan || '';
    document.getElementById('ppat-catatan').value = rec.catatanAwal;
    STATE.draftMasukAttachments = rec.berkasMasuk.map((x) => ({ ...x }));
  } else {
    document.getElementById('ppat-modal-title').textContent = 'Tambah Berkas Masuk';
    document.getElementById('ppat-tanggal-masuk').value = todayISO();
    document.getElementById('ppat-no-berkas').value = Store.nextNoBerkas(STATE.data, 'PPAT');
    document.getElementById('ppat-sert-jenis').value = 'SHM';
    document.getElementById('ppat-sert-jenis-custom').value = '';
    document.getElementById('ppat-sert-nomor').value = '';
    document.getElementById('ppat-sert-kelurahan').value = '';
    STATE.draftMasukAttachments = createDefaultMasukItems();
  }

  syncSertifikatPreview();
  renderFormLampiranList();
  openModal('ppat-form-modal');
}

function renderFormLampiranList() {
  const box = document.getElementById('ppat-form-lampiran-list');
  box.innerHTML = STATE.draftMasukAttachments.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-draft-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title"><span>${esc(item.label)}</span></div>
        <div class="check-item-meta">
          <label class="file-upload-label">
            ${item.fileName ? 'Ganti File' : 'Lampirkan File'}
            <input type="file" data-draft-file="${idx}" accept="image/*,.pdf" />
          </label>
          ${item.fileName ? `<span class="file-pill" title="${esc(item.fileName)}">${esc(item.fileName)}</span>` : ''}
        </div>
      </div>
    </div>
  `).join('');

  box.querySelectorAll('[data-draft-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.draftCheck);
      STATE.draftMasukAttachments[i].checked = e.target.checked;
      e.target.closest('.check-item').classList.toggle('checked', e.target.checked);
    });
  });

  box.querySelectorAll('[data-draft-file]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const i = Number(e.target.dataset.draftFile);
      const res = await Store.compressImageFile(file);
      STATE.draftMasukAttachments[i].fileName = res.fileName;
      STATE.draftMasukAttachments[i].fileData = res.fileData;
      STATE.draftMasukAttachments[i].checked = true;
      renderFormLampiranList();
    });
  });
}

function handlePpatFormSubmit(e) {
  e.preventDefault();
  const editId = document.getElementById('ppat-edit-id').value;
  const namaClient = document.getElementById('ppat-nama-client').value.trim();
  if (!namaClient) return;

  const sertifikat = readSertifikatFromForm();
  const payload = {
    namaClient,
    keperluan: document.getElementById('ppat-keperluan').value,
    noHp: document.getElementById('ppat-no-hp').value.trim(),
    tanggalMasuk: document.getElementById('ppat-tanggal-masuk').value || todayISO(),
    noBerkas: document.getElementById('ppat-no-berkas').value.trim() || Store.nextNoBerkas(STATE.data, 'PPAT'),
    sertifikat,
    lokasiObjek: formatSertifikat(sertifikat),
    catatanAwal: document.getElementById('ppat-catatan').value.trim()
  };

  if (editId) {
    const rec = getRecordById(editId);
    if (rec) {
      Object.assign(rec, payload);
      rec.berkasMasuk = STATE.draftMasukAttachments.map((x) => ({ ...x }));
      persistData('Informasi berkas berhasil diperbarui.', `Update info ${namaClient}`);
      closeModal('ppat-form-modal');
      renderCurrentView();
      if (STATE.activeDetailId === rec.id) refreshDetailModal();
    }
  } else {
    STATE.data.ppat.unshift({
      id: makeId('ppat'),
      ...payload,
      tahap: 'masuk',
      berkasMasuk: STATE.draftMasukAttachments.map((x) => ({ ...x })),
      berkasSiap: createDefaultSiapItems(),
      proses: createDefaultProses(),
      pembayaran: createDefaultPembayaran()
    });
    persistData('Berkas masuk baru tersimpan.', `Tambah berkas masuk ${namaClient}`);
    closeModal('ppat-form-modal');
    if (STATE.jenis !== 'PPAT') {
      STATE.jenis = 'PPAT';
      STATE.view = 'masuk';
    }
    renderCurrentView();
  }
}

/* ========================
   DETAIL MODAL
   ======================== */
function openDetailModal(id, tab = null) {
  const rec = getRecordById(id);
  if (!rec) return;
  STATE.activeDetailId = id;
  if (tab) {
    STATE.activeDetailTab = tab;
  } else {
    STATE.activeDetailTab = rec.tahap === 'selesai' ? 'selesai-berkas' : rec.tahap;
  }
  refreshDetailModal();
  openModal('ppat-detail-modal');
}

function refreshDetailModal() {
  const rec = getRecordById(STATE.activeDetailId);
  if (!rec) return;

  const st = stageBadgeInfo(rec.tahap);
  document.getElementById('detail-no-berkas').textContent = rec.noBerkas;
  const kepBadge = document.getElementById('detail-keperluan-badge');
  kepBadge.textContent = rec.keperluan;
  kepBadge.className = `badge ${rec.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}`;
  const stageBadge = document.getElementById('detail-stage-badge');
  stageBadge.textContent = st.label;
  stageBadge.className = `badge ${st.cls}`;
  document.getElementById('detail-client-name').textContent = rec.namaClient;
  document.getElementById('detail-client-meta').textContent = `${rec.lokasiObjek || 'Lokasi belum diisi'} • Telp: ${rec.noHp || '-'} • Masuk: ${formatDate(rec.tanggalMasuk)}`;

  document.querySelectorAll('.detail-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.detailTab === STATE.activeDetailTab);
  });

  const body = document.getElementById('detail-tab-body');
  if (STATE.activeDetailTab === 'masuk') body.innerHTML = renderDetailMasukHTML(rec);
  else if (STATE.activeDetailTab === 'siap') body.innerHTML = renderDetailSiapHTML(rec);
  else if (STATE.activeDetailTab === 'diproses') body.innerHTML = renderDetailProsesHTML(rec);
  else if (STATE.activeDetailTab === 'selesai-berkas') body.innerHTML = renderDetailSelesaiBerkasHTML(rec);
  else body.innerHTML = renderDetailPembayaranHTML(rec);

  bindDetailEvents(rec);
}

function renderDetailMasukHTML(rec) {
  const stat = countChecked(rec.berkasMasuk);
  const missing = getUncheckedLabels(rec.berkasMasuk);
  const allComplete = missing.length === 0 && stat.total > 0;
  const items = rec.berkasMasuk.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-masuk-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title">
          <span>${esc(item.label)}</span>
          ${idx >= 4 ? `<button type="button" class="icon-btn" style="width:24px;height:24px;" data-masuk-remove="${idx}" title="Hapus">×</button>` : ''}
        </div>
        <div class="check-item-meta">
          <label class="file-upload-label">
            ${item.fileName ? 'Ganti File' : 'Lampirkan File/Foto'}
            <input type="file" data-masuk-file="${idx}" accept="image/*,.pdf" />
          </label>
          ${item.fileName ? `<span class="file-pill" title="${esc(item.fileName)}">${esc(item.fileName)}</span>` : ''}
          ${item.fileData ? `<img src="${esc(item.fileData)}" alt="${esc(item.label)}" class="attach-thumb" data-preview-img="${esc(item.fileData)}" />` : ''}
        </div>
        <input type="text" class="check-note-input" data-masuk-note="${idx}" placeholder="Catatan lampiran..." value="${esc(item.catatan || '')}" />
      </div>
    </div>
  `).join('');

  return `
    ${rec.tahap === 'masuk' ? (allComplete ? `
      <div class="ready-callout">
        <span>Semua lampiran dari client sudah lengkap (${stat.done}/${stat.total}). Siap masuk ke Berkas Sudah Siap.</span>
        <button type="button" class="btn btn-success btn-sm" id="btn-confirm-masuk-detail">Konfirmasi &amp; Lengkapi untuk Instansi →</button>
      </div>
    ` : `
      <div class="pending-callout">
        <span>Lengkapi dulu berkas yang dibawa client (${stat.done}/${stat.total}). Belum ada: <strong>${esc(missing.join(', '))}</strong></span>
        <button type="button" class="btn btn-outline btn-sm" disabled>Konfirmasi → Berkas Siap</button>
      </div>
    `) : ''}
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h4>Berkas yang Dilampirkan Client</h4>
        <p class="muted-text">Centang dan lampirkan berkas yang diserahkan client saat datang ke kantor (${stat.done}/${stat.total} diterima).</p>
      </div>
    </div>
    <div class="checklist-grid">${items}</div>
    <div class="inline-add-bar">
      <input type="text" id="new-masuk-item-label" placeholder="Tambah dokumen lain dari client..." />
      <button type="button" class="btn btn-outline btn-sm" id="btn-add-masuk-item">+ Tambah</button>
    </div>
  `;
}

function renderDetailSiapHTML(rec) {
  const stat = countChecked(rec.berkasSiap);
  const missing = getUncheckedLabels(rec.berkasSiap);
  const allComplete = missing.length === 0 && stat.total > 0;

  const clientDocsHTML = rec.berkasMasuk.map((m) => `
    <span class="client-doc-chip ${m.checked ? 'ok' : 'missing'}">
      ${m.checked ? '✓' : '○'} ${esc(m.label)}${m.fileName ? ` <em>(${esc(m.fileName)})</em>` : ''}
    </span>
  `).join('');

  const items = rec.berkasSiap.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-siap-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title"><span>${esc(item.label)}</span></div>
        <div class="check-item-meta">
          <input type="date" data-siap-date="${idx}" value="${esc(item.tanggal || '')}" style="width:auto;padding:5px 9px;font-size:12.5px;" />
        </div>
        <input type="text" class="check-note-input" data-siap-note="${idx}" placeholder="Catatan kelengkapan..." value="${esc(item.catatan || '')}" />
      </div>
    </div>
  `).join('');

  return `
    <div class="client-docs-box">
      <div class="client-docs-title">Lampiran dari Client (Tahap Berkas Masuk)</div>
      <div class="client-docs-list">${clientDocsHTML}</div>
    </div>

    ${rec.tahap === 'siap' ? `
      <div class="ready-callout" style="${allComplete ? '' : 'background:var(--blue-bg);border-color:var(--border-strong);color:var(--blue);'}">
        <span>${allComplete
          ? `Semua berkas pengajuan sudah lengkap (${stat.done}/${stat.total}). Siap dikirim ke Dispenda, KPP &amp; BPN.`
          : `Berkas siap (${stat.done}/${stat.total}). Dokumen seperti PBB, BPHTB (Dispenda) dan PPh (KPP) juga bisa dicentang langsung saat berada di menu Sedang Diproses.`
        }</span>
        <button type="button" class="btn ${allComplete ? 'btn-success' : 'btn-primary'} btn-sm" data-move-stage="diproses">Kirim ke Sedang Diproses →</button>
      </div>
    ` : ''}

    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h4>Kelengkapan untuk Diproses ke Dispenda, KPP &amp; BPN</h4>
        <p class="muted-text">${stat.done} dari ${stat.total} berkas siap. Perubahan tersimpan otomatis &amp; terhubung ke menu Sedang Diproses.</p>
      </div>
      <button type="button" class="btn btn-outline btn-sm" data-move-stage="masuk">← Kembali ke Berkas Masuk</button>
    </div>
    <div class="checklist-grid">${items}</div>
  `;
}

function renderDetailProsesHTML(rec) {
  const doneCount = countStepsDone(rec);
  const siapStat = countChecked(rec.berkasSiap);
  const docsChecklistHTML = rec.berkasSiap.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}" style="padding:10px 12px;">
      <input type="checkbox" data-siap-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title">
          <span>${esc(item.label)}</span>
          <span class="instansi-tag ${instansiTagClass(item.instansi)}">${esc(item.instansi || 'BPN')}</span>
        </div>
      </div>
    </div>
  `).join('');

  const boxes = PROCESS_STEPS.map((step, idx) => {
    const data = rec.proses[step.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
    return `
      <div class="step-box status-${esc(data.status)}">
        <div class="step-box-head">
          <div class="step-box-title">
            <span class="step-num">${idx + 1}</span>
            <span>${step.label}</span>
          </div>
          <span class="badge ${data.status === 'selesai' ? 'badge-lunas' : data.status === 'proses' ? 'badge-diproses' : 'badge-neutral'}">${processStatusLabel(data.status)}</span>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Status</label>
          <select data-proses-status="${step.key}">
            <option value="menunggu" ${data.status === 'menunggu' ? 'selected' : ''}>Menunggu</option>
            <option value="proses" ${data.status === 'proses' ? 'selected' : ''}>Sedang Diproses</option>
            <option value="selesai" ${data.status === 'selesai' ? 'selected' : ''}>Selesai</option>
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Tanggal Update</label>
          <input type="date" data-proses-date="${step.key}" value="${esc(data.updatedAt || '')}" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Keterangan / Catatan</label>
          <textarea rows="3" data-proses-note="${step.key}" placeholder="Tulis catatan proses di ${step.label}...">${esc(data.catatan || '')}</textarea>
        </div>
        ${data.status !== 'selesai' ? `<button type="button" class="btn btn-success btn-sm" data-detail-done-step="${step.key}">Konfirmasi Selesai</button>` : ''}
      </div>
    `;
  }).join('');

  return `
    <div class="proses-docs-panel">
      <h5>Checklist Berkas Sudah Siap (${siapStat.done}/${siapStat.total})</h5>
      <p class="proses-docs-sub">Centang berkas saat diurus di kantor terkait (mis. PBB &amp; BPHTB di Dispenda, PPh/SSP di KPP). Setelah lengkap, berkas siap diantar ke BPN.</p>
      <div class="checklist-grid">${docsChecklistHTML}</div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h4>Tahapan Proses Instansi (${doneCount}/3 Selesai)</h4>
        <p class="muted-text">Jika Dispenda, KPP, dan BPN sudah berstatus <strong>Selesai</strong>, berkas otomatis berpindah ke <strong>Berkas Selesai</strong>.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-save-proses">Simpan Semua Proses</button>
    </div>
    <div class="process-steps-grid">${boxes}</div>
  `;
}

function renderDetailSelesaiBerkasHTML(rec) {
  const doneAll = allProcessStepsDone(rec);
  const pay = computePayment(rec);
  const payBadge = paymentBadgeInfo(pay.status);
  const rows = PROCESS_STEPS.map((s) => {
    const d = rec.proses[s.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
    return `
      <tr>
        <td><strong>${s.label}</strong></td>
        <td><span class="badge ${d.status === 'selesai' ? 'badge-lunas' : d.status === 'proses' ? 'badge-diproses' : 'badge-neutral'}">${processStatusLabel(d.status)}</span></td>
        <td>${formatDate(d.updatedAt)}</td>
        <td class="muted-text">${esc(d.catatan || '-')}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="ready-callout" style="${doneAll ? '' : 'background:var(--amber-bg);border-color:var(--amber-border);color:var(--amber);'}">
      <span>${doneAll ? 'Seluruh proses Dispenda, KPP, dan BPN telah selesai dan terkonfirmasi.' : 'Belum semua tahapan instansi selesai. Selesaikan di tab Sedang Diproses.'}</span>
      <button type="button" class="btn btn-primary btn-sm" data-switch-detail-tab="pembayaran">Kelola Pembayaran →</button>
    </div>

    <div class="panel" style="margin-bottom:16px;">
      <div class="panel-header"><h3>Ringkasan Tahapan Instansi</h3></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Instansi</th><th>Status</th><th>Tanggal</th><th>Catatan</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h3>Ringkasan Pembayaran</h3>
        <span class="badge ${payBadge.cls}">${payBadge.label}</span>
      </div>
      <div class="panel-body">
        <div class="payment-summary-grid" style="margin-bottom:0;">
          <div class="pay-box"><div class="pay-label">Total Biaya</div><div class="pay-val">${formatRupiah(pay.totalBiaya)}</div></div>
          <div class="pay-box ${pay.status === 'lunas' ? 'done-box' : 'paid-box'}"><div class="pay-label">Sudah Dibayar</div><div class="pay-val">${formatRupiah(pay.totalDibayar)}</div></div>
          <div class="pay-box ${pay.sisa > 0 ? 'rem-box' : 'done-box'}"><div class="pay-label">Sisa Belum Dibayar</div><div class="pay-val">${formatRupiah(pay.sisa)}</div></div>
        </div>
      </div>
    </div>
  `;
}

function renderDetailPembayaranHTML(rec) {
  const pay = computePayment(rec);
  const badge = paymentBadgeInfo(pay.status);
  const riwayatHTML = pay.riwayat.length
    ? pay.riwayat.map((t) => `
      <div class="termin-item">
        <div>
          <strong>${formatRupiah(t.jumlah)} <span class="badge badge-neutral" style="margin-left:6px;">${esc(t.metode || 'Tunai')}</span></strong>
          <span>${formatDate(t.tanggal)} • ${esc(t.catatan || 'Pembayaran')}</span>
        </div>
        <button type="button" class="btn btn-danger-outline btn-xs" data-remove-pay="${esc(t.id)}">Hapus</button>
      </div>
    `).join('')
    : '<p class="muted-text">Belum ada pembayaran yang dicatat.</p>';

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
      <div>
        <h4>Pembayaran <span class="badge ${badge.cls}" style="margin-left:6px;">${badge.label}</span></h4>
        <p class="muted-text">Total yang sudah dibayar dan sisa tagihan dihitung otomatis.</p>
      </div>
    </div>

    <div class="payment-summary-grid">
      <div class="pay-box"><div class="pay-label">Total Biaya</div><div class="pay-val">${formatRupiah(pay.totalBiaya)}</div></div>
      <div class="pay-box ${pay.status === 'lunas' ? 'done-box' : 'paid-box'}"><div class="pay-label">Total Sudah Dibayarkan</div><div class="pay-val">${formatRupiah(pay.totalDibayar)}</div></div>
      <div class="pay-box ${pay.sisa > 0 ? 'rem-box' : 'done-box'}"><div class="pay-label">Sisa Belum Dibayarkan</div><div class="pay-val">${formatRupiah(pay.sisa)}</div></div>
    </div>

    <div class="panel" style="margin-bottom:16px;">
      <div class="panel-header"><h3>Atur Total Biaya &amp; Status</h3></div>
      <div class="panel-body">
        <div class="form-grid-3">
          <div class="form-group">
            <label for="pay-status-select">Status Pembayaran</label>
            <select id="pay-status-select">
              <option value="belum_lunas" ${rec.pembayaran.status === 'belum_lunas' ? 'selected' : ''}>Belum Dibayar</option>
              <option value="sudah_dibayar" ${rec.pembayaran.status === 'sudah_dibayar' ? 'selected' : ''}>Sebagian Dibayar</option>
              <option value="lunas" ${rec.pembayaran.status === 'lunas' ? 'selected' : ''}>Lunas</option>
            </select>
          </div>
          <div class="form-group">
            <label for="pay-total-biaya">Total Biaya (Rp)</label>
            <input id="pay-total-biaya" type="text" inputmode="numeric" class="rupiah-input" value="${formatThousands(pay.totalBiaya)}" placeholder="Contoh: 7.500.000" />
          </div>
          <div class="form-group">
            <label for="pay-tgl-lunas">Tanggal Lunas</label>
            <input id="pay-tgl-lunas" type="date" value="${esc(rec.pembayaran.tanggalLunas || '')}" />
          </div>
        </div>
        <div class="form-group">
          <label for="pay-catatan">Catatan Pembayaran</label>
          <input id="pay-catatan" type="text" placeholder="Contoh: Sisa dibayar saat pengambilan sertifikat..." value="${esc(rec.pembayaran.catatan || '')}" />
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-save-pay-meta">Simpan Pembayaran</button>
          ${pay.status !== 'lunas' ? `<button type="button" class="btn btn-success btn-sm" id="btn-mark-lunas">Tandai Lunas Sekarang</button>` : ''}
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header"><h3>Riwayat Pembayaran / Termin</h3></div>
      <div class="panel-body">
        <form id="form-add-payment" class="form-grid-3" style="align-items:end;margin-bottom:14px;">
          <div class="form-group" style="margin-bottom:0;">
            <label for="add-pay-amount">Jumlah Dibayar (Rp)</label>
            <input id="add-pay-amount" type="text" inputmode="numeric" class="rupiah-input" placeholder="Contoh: 1.000.000" required />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label for="add-pay-date">Tanggal</label>
            <input id="add-pay-date" type="date" value="${todayISO()}" required />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label for="add-pay-method">Metode</label>
            <select id="add-pay-method">
              <option value="Transfer Bank">Transfer Bank</option>
              <option value="Tunai">Tunai</option>
              <option value="QRIS">QRIS</option>
            </select>
          </div>
          <div class="form-group" style="grid-column:span 2;margin-bottom:0;margin-top:10px;">
            <label for="add-pay-note">Keterangan</label>
            <input id="add-pay-note" type="text" placeholder="Contoh: DP awal / Cicilan / Pelunasan" />
          </div>
          <div style="margin-top:10px;">
            <button type="submit" class="btn btn-primary btn-sm btn-block">+ Catat Pembayaran</button>
          </div>
        </form>
        <div class="termin-list">${riwayatHTML}</div>
      </div>
    </div>
  `;
}

function bindDetailEvents(rec) {
  const body = document.getElementById('detail-tab-body');
  bindRupiahInputs(body);

  body.querySelectorAll('[data-switch-detail-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.activeDetailTab = btn.dataset.switchDetailTab;
      refreshDetailModal();
    });
  });

  body.querySelectorAll('[data-move-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.moveStage;
      rec.tahap = target;
      STATE.activeDetailTab = target;
      persistData(
        target === 'diproses'
          ? `Berkas "${rec.namaClient}" dikirim ke menu Sedang Diproses.`
          : `Berkas dipindahkan ke ${stageBadgeInfo(target).label}.`,
        `Pindah tahap ${rec.namaClient}`
      );
      refreshDetailModal();
      renderCurrentView();
    });
  });

  ['btn-confirm-masuk-detail', 'btn-confirm-masuk-alt'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => moveMasukToSiap(rec));
  });

  // Berkas Masuk
  body.querySelectorAll('[data-masuk-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      rec.berkasMasuk[Number(e.target.dataset.masukCheck)].checked = e.target.checked;
      persistData('', `Update lampiran ${rec.namaClient}`);
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-masuk-note]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.berkasMasuk[Number(e.target.dataset.masukNote)].catatan = e.target.value.trim();
      persistData('Catatan tersimpan.', `Catatan lampiran ${rec.namaClient}`);
    });
  });
  body.querySelectorAll('[data-masuk-file]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const i = Number(e.target.dataset.masukFile);
      const res = await Store.compressImageFile(file);
      rec.berkasMasuk[i].fileName = res.fileName;
      rec.berkasMasuk[i].fileData = res.fileData;
      rec.berkasMasuk[i].checked = true;
      persistData('Lampiran tersimpan.', `Lampiran ${rec.namaClient}`);
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-masuk-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      rec.berkasMasuk.splice(Number(btn.dataset.masukRemove), 1);
      persistData('Item dihapus.', `Hapus lampiran ${rec.namaClient}`);
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-preview-img]').forEach((img) => {
    img.addEventListener('click', () => {
      const w = window.open('', '_blank', 'noopener');
      if (w) {
        w.document.title = img.alt || 'Lampiran';
        const preview = w.document.createElement('img');
        preview.src = img.dataset.previewImg;
        preview.style.cssText = 'max-width:100%;height:auto;display:block;margin:24px auto;';
        w.document.body.style.cssText = 'margin:0;background:#0f172a;';
        w.document.body.appendChild(preview);
      }
    });
  });
  const addMasukBtn = document.getElementById('btn-add-masuk-item');
  if (addMasukBtn) addMasukBtn.addEventListener('click', () => {
    const label = document.getElementById('new-masuk-item-label').value.trim();
    if (!label) return;
    rec.berkasMasuk.push({ id: makeId('m'), label, checked: false, fileName: '', fileData: '', catatan: '' });
    persistData('Dokumen ditambahkan.', `Tambah item lampiran ${rec.namaClient}`);
    refreshDetailModal();
    renderCurrentView();
  });

  // Berkas Siap (update only)
  body.querySelectorAll('[data-siap-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.siapCheck);
      rec.berkasSiap[i].checked = e.target.checked;
      if (e.target.checked && !rec.berkasSiap[i].tanggal) rec.berkasSiap[i].tanggal = todayISO();
      persistData('', `Update berkas siap ${rec.namaClient}`);
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-siap-date]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.berkasSiap[Number(e.target.dataset.siapDate)].tanggal = e.target.value;
      persistData('', `Tanggal berkas siap ${rec.namaClient}`);
    });
  });
  body.querySelectorAll('[data-siap-note]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.berkasSiap[Number(e.target.dataset.siapNote)].catatan = e.target.value.trim();
      persistData('Catatan tersimpan.', `Catatan berkas siap ${rec.namaClient}`);
    });
  });

  // Sedang Diproses
  const saveProsesBtn = document.getElementById('btn-save-proses');
  if (saveProsesBtn) saveProsesBtn.addEventListener('click', () => {
    for (const s of PROCESS_STEPS) {
      rec.proses[s.key] = {
        status: body.querySelector(`[data-proses-status="${s.key}"]`).value,
        updatedAt: body.querySelector(`[data-proses-date="${s.key}"]`).value || todayISO(),
        catatan: body.querySelector(`[data-proses-note="${s.key}"]`).value.trim()
      };
    }
    const moved = checkAutoMoveToSelesai(rec);
    if (!moved && (rec.tahap === 'masuk' || rec.tahap === 'siap')) rec.tahap = 'diproses';
    persistData(
      moved ? `Semua tahap selesai! "${rec.namaClient}" otomatis masuk ke Berkas Selesai.` : 'Perubahan proses tersimpan.',
      `Update proses ${rec.namaClient}`
    );
    if (moved) STATE.activeDetailTab = 'selesai-berkas';
    refreshDetailModal();
    renderCurrentView();
  });

  body.querySelectorAll('[data-detail-done-step]').forEach((btn) => {
    btn.addEventListener('click', () => markProcessStepDone(rec, btn.dataset.detailDoneStep));
  });
  body.querySelectorAll('[data-proses-status]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const key = e.target.dataset.prosesStatus;
      rec.proses[key].status = e.target.value;
      const dateInput = body.querySelector(`[data-proses-date="${key}"]`);
      if (!dateInput.value) dateInput.value = todayISO();
      rec.proses[key].updatedAt = dateInput.value;
      const moved = checkAutoMoveToSelesai(rec);
      persistData(
        moved ? `Semua tahap selesai! "${rec.namaClient}" otomatis masuk ke Berkas Selesai.` : '',
        `Status ${key} ${rec.namaClient}`
      );
      if (moved) STATE.activeDetailTab = 'selesai-berkas';
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-proses-date]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.proses[e.target.dataset.prosesDate].updatedAt = e.target.value;
      persistData('', `Tanggal proses ${rec.namaClient}`);
    });
  });
  body.querySelectorAll('[data-proses-note]').forEach((ta) => {
    ta.addEventListener('change', (e) => {
      rec.proses[e.target.dataset.prosesNote].catatan = e.target.value.trim();
      persistData('Catatan tersimpan.', `Catatan proses ${rec.namaClient}`);
      renderCurrentView();
    });
  });

  // Pembayaran (dengan konfirmasi setiap kali status berubah + format ribuan)
  const payStatusSel = document.getElementById('pay-status-select');
  if (payStatusSel) {
    payStatusSel.addEventListener('change', (e) => {
      const nextStatus = e.target.value;
      const oldStatus = rec.pembayaran.status || 'belum_lunas';
      if (nextStatus === oldStatus) return;
      const oldLabel = paymentBadgeInfo(oldStatus).label;
      const newLabel = paymentBadgeInfo(nextStatus).label;
      // Revert sementara sampai user mengonfirmasi
      e.target.value = oldStatus;
      askConfirm(
        'Ubah Status Pembayaran',
        `Apakah Anda yakin ingin mengubah status pembayaran "${rec.namaClient}" dari ${oldLabel} menjadi ${newLabel}?`,
        () => {
          rec.pembayaran.status = nextStatus;
          rec.pembayaran.totalBiaya = parseRupiahInput(document.getElementById('pay-total-biaya')?.value);
          if (nextStatus === 'lunas') {
            if (rec.pembayaran.totalBiaya > 0 && rec.pembayaran.riwayat.length === 0) {
              rec.pembayaran.totalDibayar = rec.pembayaran.totalBiaya;
            }
            if (!rec.pembayaran.tanggalLunas) rec.pembayaran.tanggalLunas = todayISO();
          }
          persistData(`Status pembayaran diubah menjadi ${newLabel}.`, `Status bayar ${rec.namaClient} -> ${newLabel}`);
          refreshDetailModal();
          renderCurrentView();
        },
        'Ya, Ubah Status',
        'btn-primary'
      );
    });
  }

  const savePayBtn = document.getElementById('btn-save-pay-meta');
  if (savePayBtn) savePayBtn.addEventListener('click', () => {
    const nextStatus = document.getElementById('pay-status-select').value;
    const oldStatus = rec.pembayaran.status || 'belum_lunas';
    const nextBiaya = parseRupiahInput(document.getElementById('pay-total-biaya').value);
    const nextTgl = document.getElementById('pay-tgl-lunas').value;
    const nextNote = document.getElementById('pay-catatan').value.trim();

    const applySave = () => {
      rec.pembayaran.status = nextStatus;
      rec.pembayaran.totalBiaya = nextBiaya;
      rec.pembayaran.tanggalLunas = nextTgl;
      rec.pembayaran.catatan = nextNote;
      if (rec.pembayaran.status === 'lunas' && rec.pembayaran.totalBiaya > 0) {
        if (rec.pembayaran.riwayat.length === 0) rec.pembayaran.totalDibayar = rec.pembayaran.totalBiaya;
        if (!rec.pembayaran.tanggalLunas) rec.pembayaran.tanggalLunas = todayISO();
      }
      persistData('Pengaturan pembayaran tersimpan.', `Update pembayaran ${rec.namaClient}`);
      refreshDetailModal();
      renderCurrentView();
    };

    if (nextStatus !== oldStatus) {
      askConfirm(
        'Ubah Status Pembayaran',
        `Apakah Anda yakin ingin mengubah status pembayaran "${rec.namaClient}" menjadi ${paymentBadgeInfo(nextStatus).label}?`,
        applySave,
        'Ya, Simpan',
        'btn-primary'
      );
    } else {
      applySave();
    }
  });

  const markLunasBtn = document.getElementById('btn-mark-lunas');
  if (markLunasBtn) markLunasBtn.addEventListener('click', () => {
    askConfirm(
      'Tandai Lunas',
      `Apakah Anda yakin ingin mengubah status pembayaran "${rec.namaClient}" menjadi Lunas?`,
      () => {
        const computed = computePayment(rec);
        const totalBiaya = Math.max(computed.totalBiaya, parseRupiahInput(document.getElementById('pay-total-biaya').value));
        rec.pembayaran.totalBiaya = totalBiaya;
        const sisa = Math.max(0, totalBiaya - computed.totalDibayar);
        if (sisa > 0) {
          rec.pembayaran.riwayat.push({
            id: makeId('pay'),
            tanggal: todayISO(),
            jumlah: sisa,
            metode: 'Transfer Bank',
            catatan: 'Pelunasan'
          });
        }
        rec.pembayaran.totalDibayar = totalBiaya;
        rec.pembayaran.status = 'lunas';
        rec.pembayaran.tanggalLunas = todayISO();
        persistData('Pembayaran ditandai Lunas.', `Pelunasan ${rec.namaClient}`);
        refreshDetailModal();
        renderCurrentView();
      },
      'Ya, Tandai Lunas',
      'btn-success'
    );
  });

  const addPayForm = document.getElementById('form-add-payment');
  if (addPayForm) addPayForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const jumlah = parseRupiahInput(document.getElementById('add-pay-amount').value);
    if (jumlah <= 0) {
      showToast('Masukkan jumlah dibayar yang valid.', 'warning');
      return;
    }
    const tanggal = document.getElementById('add-pay-date').value || todayISO();
    const metode = document.getElementById('add-pay-method').value;
    const catatan = document.getElementById('add-pay-note').value.trim();
    const totalBiaya = parseRupiahInput(document.getElementById('pay-total-biaya').value) || rec.pembayaran.totalBiaya || 0;
    const prevStatus = computePayment(rec).status;

    const previewTotal = computePayment({
      pembayaran: {
        ...rec.pembayaran,
        totalBiaya,
        riwayat: [...rec.pembayaran.riwayat, { jumlah }]
      }
    });
    const nextStatus = (totalBiaya > 0 && previewTotal.sisa === 0) ? 'lunas' : 'sudah_dibayar';

    const applyAdd = () => {
      rec.pembayaran.totalBiaya = totalBiaya;
      rec.pembayaran.riwayat.push({ id: makeId('pay'), tanggal, jumlah, metode, catatan });
      const updated = computePayment(rec);
      rec.pembayaran.totalDibayar = updated.totalDibayar;
      rec.pembayaran.status = nextStatus;
      if (nextStatus === 'lunas') rec.pembayaran.tanggalLunas = tanggal;
      persistData(`Pembayaran ${formatRupiah(jumlah)} tercatat.`, `Catat pembayaran ${rec.namaClient}`);
      refreshDetailModal();
      renderCurrentView();
    };

    if (nextStatus !== prevStatus) {
      askConfirm(
        'Konfirmasi Pembayaran',
        `Apakah Anda yakin ingin mencatat pembayaran ${formatRupiah(jumlah)} dan mengubah status menjadi ${paymentBadgeInfo(nextStatus).label}?`,
        applyAdd,
        'Ya, Catat',
        'btn-primary'
      );
    } else {
      applyAdd();
    }
  });

  body.querySelectorAll('[data-remove-pay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetPay = rec.pembayaran.riwayat.find((x) => x.id === btn.dataset.removePay);
      if (!targetPay) return;
      askConfirm(
        'Hapus Riwayat Pembayaran',
        `Apakah Anda yakin ingin menghapus catatan pembayaran sebesar ${formatRupiah(targetPay.jumlah)}?`,
        () => {
          rec.pembayaran.riwayat = rec.pembayaran.riwayat.filter((x) => x.id !== btn.dataset.removePay);
          const updated = computePayment(rec);
          rec.pembayaran.totalDibayar = updated.totalDibayar;
          if (updated.totalDibayar === 0) rec.pembayaran.status = 'belum_lunas';
          else if (updated.sisa > 0) rec.pembayaran.status = 'sudah_dibayar';
          persistData('Riwayat pembayaran dihapus.', `Hapus pembayaran ${rec.namaClient}`);
          refreshDetailModal();
          renderCurrentView();
        },
        'Ya, Hapus'
      );
    });
  });
}

/* ========================
   PRINT
   ======================== */
function printRecord(rec) {
  const pay = computePayment(rec);
  document.getElementById('print-area').innerHTML = `
    <div class="print-header">
      <div><h1>Kantor Notaris &amp; PPAT</h1><p>Ringkasan Berkas &amp; Pembayaran (${esc(rec.keperluan)})</p></div>
      <div style="text-align:right;"><strong>${esc(rec.noBerkas)}</strong><br /><span>Dicetak: ${formatDate(todayISO())}</span></div>
    </div>
    <div class="print-section">
      <h2>Data Client</h2>
      <table class="print-table">
        <tr><th width="30%">Nama Client</th><td>${esc(rec.namaClient)}</td></tr>
        <tr><th>Keperluan</th><td>${esc(rec.keperluan)}</td></tr>
        <tr><th>No. Telepon</th><td>${esc(rec.noHp || '-')}</td></tr>
        <tr><th>Lokasi / Sertifikat</th><td>${esc(rec.lokasiObjek || '-')}</td></tr>
        <tr><th>Tanggal Masuk</th><td>${formatDate(rec.tanggalMasuk)}</td></tr>
      </table>
    </div>
    <div class="print-section">
      <h2>Berkas Masuk &amp; Berkas Siap</h2>
      <table class="print-table">
        <thead><tr><th>Berkas Masuk</th><th>Status</th><th>Berkas Siap</th><th>Status</th></tr></thead>
        <tbody>
          ${Array.from({ length: Math.max(rec.berkasMasuk.length, rec.berkasSiap.length) }).map((_, i) => `
            <tr>
              <td>${esc(rec.berkasMasuk[i]?.label || '')}</td>
              <td>${rec.berkasMasuk[i] ? (rec.berkasMasuk[i].checked ? 'Ada' : 'Belum') : ''}</td>
              <td>${esc(rec.berkasSiap[i]?.label || '')}</td>
              <td>${rec.berkasSiap[i] ? (rec.berkasSiap[i].checked ? 'Siap' : 'Belum') : ''}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div class="print-section">
      <h2>Tahapan Proses</h2>
      <table class="print-table">
        <thead><tr><th>Instansi</th><th>Status</th><th>Tanggal</th><th>Catatan</th></tr></thead>
        <tbody>
          ${PROCESS_STEPS.map((s) => `
            <tr>
              <td>${s.label}</td>
              <td>${processStatusLabel(rec.proses[s.key]?.status)}</td>
              <td>${formatDate(rec.proses[s.key]?.updatedAt)}</td>
              <td>${esc(rec.proses[s.key]?.catatan || '-')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div class="print-section">
      <h2>Pembayaran (${paymentBadgeInfo(pay.status).label})</h2>
      <table class="print-table">
        <tr><th width="30%">Total Biaya</th><td><strong>${formatRupiah(pay.totalBiaya)}</strong></td></tr>
        <tr><th>Total Sudah Dibayarkan</th><td>${formatRupiah(pay.totalDibayar)}</td></tr>
        <tr><th>Sisa Belum Dibayarkan</th><td><strong>${formatRupiah(pay.sisa)}</strong></td></tr>
      </table>
    </div>
  `;
  window.print();
}

/* ========================
   NOTARIS MODAL
   ======================== */
function openNotarisFormModal(editId = null) {
  const form = document.getElementById('notaris-form');
  form.reset();
  document.getElementById('notaris-edit-id').value = editId || '';
  if (editId) {
    const rec = getNotarisById(editId);
    if (!rec) return;
    document.getElementById('notaris-modal-title').textContent = 'Ubah Akta Notaris';
    document.getElementById('notaris-client').value = rec.namaClient;
    document.getElementById('notaris-jenis-akta').value = rec.jenisAkta;
    document.getElementById('notaris-status').value = rec.status;
    document.getElementById('notaris-tanggal').value = rec.tanggalMasuk;
    document.getElementById('notaris-hp').value = rec.noHp;
    document.getElementById('notaris-catatan').value = rec.catatan;
  } else {
    document.getElementById('notaris-modal-title').textContent = 'Tambah Akta Notaris';
    document.getElementById('notaris-tanggal').value = todayISO();
  }
  openModal('notaris-form-modal');
}

function handleNotarisFormSubmit(e) {
  e.preventDefault();
  const editId = document.getElementById('notaris-edit-id').value;
  const payload = {
    namaClient: document.getElementById('notaris-client').value.trim(),
    jenisAkta: document.getElementById('notaris-jenis-akta').value,
    status: document.getElementById('notaris-status').value,
    tanggalMasuk: document.getElementById('notaris-tanggal').value || todayISO(),
    noHp: document.getElementById('notaris-hp').value.trim(),
    catatan: document.getElementById('notaris-catatan').value.trim()
  };
  if (!payload.namaClient) return;

  if (editId) {
    const rec = getNotarisById(editId);
    if (rec) Object.assign(rec, payload);
    persistData('Akta Notaris diperbarui.', `Update akta ${payload.namaClient}`);
  } else {
    STATE.data.notaris.unshift({
      id: makeId('not'),
      noBerkas: Store.nextNoBerkas(STATE.data, 'NOT'),
      ...payload
    });
    persistData('Akta Notaris ditambahkan.', `Tambah akta ${payload.namaClient}`);
  }
  closeModal('notaris-form-modal');
  renderCurrentView();
}

/* ========================
   TAMBAH PEMBAYARAN MODAL (LOOKUP NO. BERKAS)
   ======================== */
function openPembayaranAddModal() {
  const form = document.getElementById('pembayaran-add-form');
  form.reset();
  const dl = document.getElementById('pay-no-berkas-list');
  dl.innerHTML = STATE.data.ppat
    .map((r) => `<option value="${esc(r.noBerkas)}">${esc(r.namaClient)} — ${esc(r.lokasiObjek || r.keperluan)}</option>`)
    .join('');
  document.getElementById('pay-add-tanggal').value = todayISO();
  syncPembayaranLookupFields();
  bindRupiahInputs(form);
  openModal('pembayaran-add-modal');
}

function syncPembayaranLookupFields() {
  const rawId = document.getElementById('pay-add-no-berkas').value.trim();
  const namaEl = document.getElementById('pay-add-nama');
  const kepEl = document.getElementById('pay-add-keperluan');
  const shmEl = document.getElementById('pay-add-shm');
  const hpEl = document.getElementById('pay-add-hp');
  const totalEl = document.getElementById('pay-add-total-biaya');
  const statusEl = document.getElementById('pay-add-lookup-status');

  const match = rawId
    ? STATE.data.ppat.find((r) => r.noBerkas.toLowerCase() === rawId.toLowerCase())
    : null;

  if (match) {
    namaEl.value = match.namaClient || '';
    kepEl.value = match.keperluan || '';
    shmEl.value = match.lokasiObjek || '-';
    hpEl.value = match.noHp || '-';
    const pay = computePayment(match);
    if (pay.totalBiaya > 0) totalEl.value = formatThousands(pay.totalBiaya);
    statusEl.textContent = `Data ditemukan: ${match.namaClient} (${match.noBerkas}).`;
    statusEl.style.color = 'var(--green)';
  } else {
    namaEl.value = '';
    kepEl.value = '';
    shmEl.value = '';
    hpEl.value = '';
    if (!rawId) {
      statusEl.textContent = 'Ketik atau pilih No. Berkas dari daftar untuk mengisi data otomatis (jika dikosongkan, otomatis memilih berkas belum lunas terbaru).';
      statusEl.style.color = 'var(--text-muted)';
    } else {
      statusEl.textContent = 'No. Berkas tidak ditemukan. Pastikan ID sesuai daftar berkas.';
      statusEl.style.color = 'var(--amber)';
    }
  }
}

function handlePembayaranAddSubmit(e) {
  e.preventDefault();
  const rawId = document.getElementById('pay-add-no-berkas').value.trim();
  let rec = rawId
    ? STATE.data.ppat.find((r) => r.noBerkas.toLowerCase() === rawId.toLowerCase())
    : null;

  if (!rawId && STATE.data.ppat.length > 0) {
    // Jika dikosongkan, pakai berkas paling baru yang belum lunas / pertama
    rec = STATE.data.ppat.find((r) => computePayment(r).status !== 'lunas') || STATE.data.ppat[0];
  }

  if (!rec) {
    showToast('No. Berkas tidak ditemukan. Tambahkan berkas di menu Berkas Masuk terlebih dahulu.', 'warning');
    return;
  }

  const totalBiaya = parseRupiahInput(document.getElementById('pay-add-total-biaya').value) || computePayment(rec).totalBiaya;
  const dibayar = parseRupiahInput(document.getElementById('pay-add-dibayar').value);
  const metode = document.getElementById('pay-add-metode').value;
  const tanggal = document.getElementById('pay-add-tanggal').value || todayISO();
  const catatan = document.getElementById('pay-add-catatan').value.trim() || 'Pembayaran';

  const nextRiwayat = dibayar > 0
    ? [...rec.pembayaran.riwayat, { id: makeId('pay'), tanggal, jumlah: dibayar, metode, catatan }]
    : [...rec.pembayaran.riwayat];
  const nextCalc = computePayment({ pembayaran: { ...rec.pembayaran, totalBiaya, riwayat: nextRiwayat } });
  const nextStatusLabel = paymentBadgeInfo(nextCalc.status).label;

  askConfirm(
    'Simpan Data Pembayaran',
    `Apakah Anda yakin ingin menyimpan pembayaran untuk "${rec.namaClient}" (${rec.noBerkas}) dengan status ${nextStatusLabel}?`,
    () => {
      rec.pembayaran.totalBiaya = totalBiaya;
      rec.pembayaran.riwayat = nextRiwayat;
      rec.pembayaran.totalDibayar = nextCalc.totalDibayar;
      rec.pembayaran.status = nextCalc.status;
      if (nextCalc.status === 'lunas') rec.pembayaran.tanggalLunas = tanggal;
      closeModal('pembayaran-add-modal');
      persistData(`Pembayaran "${rec.namaClient}" berhasil disimpan.`, `Tambah pembayaran ${rec.namaClient}`);
      renderCurrentView();
    },
    'Ya, Simpan',
    'btn-primary'
  );
}

/* ========================
   INITIALIZATION
   ======================== */
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  STATE.data = Store.load();
  STATE.ghConfig = GitHubSync.loadConfig();
  checkSession();
  renderAuthState();
  bindRupiahInputs(document);
  syncLatestFromRemote({ silent: true });

  document.getElementById('login-theme-btn').addEventListener('click', toggleTheme);
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);

  function setLoginLoading(loading, text = 'Memeriksa akun...') {
    const btn = document.getElementById('login-submit-btn');
    const spinner = btn.querySelector('.btn-spinner');
    const label = btn.querySelector('.btn-label');
    const overlay = document.getElementById('login-loading-overlay');
    const overlayText = document.getElementById('login-loading-text');
    const userInput = document.getElementById('login-username');
    const passInput = document.getElementById('login-password');

    btn.disabled = loading;
    userInput.disabled = loading;
    passInput.disabled = loading;
    spinner.classList.toggle('hidden', !loading);
    label.textContent = loading ? 'Memuat...' : 'Masuk';
    overlayText.textContent = text;
    overlay.classList.toggle('hidden', !loading);
  }

  document.getElementById('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('login-username').value.trim();
    const p = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error');

    errEl.classList.add('hidden');
    setLoginLoading(true, 'Memeriksa akun...');

    setTimeout(() => {
      if (u === AUTH_CREDENTIALS.username && p === AUTH_CREDENTIALS.password) {
        setLoginLoading(true, 'Berhasil masuk, menyiapkan ruang kerja...');
        setTimeout(() => {
          STATE.user = { username: u, loginAt: new Date().toISOString() };
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(STATE.user));
          localStorage.setItem(SESSION_KEY, JSON.stringify(STATE.user));
          setLoginLoading(false);
          showToast(`Selamat datang, ${u}.`, 'success');
          renderAuthState();
        }, 450);
      } else {
        setLoginLoading(false);
        errEl.textContent = 'Nama notaris atau password tidak sesuai.';
        errEl.classList.remove('hidden');
      }
    }, 650);
  });

  document.getElementById('toggle-password').addEventListener('click', () => {
    const inp = document.getElementById('login-password');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    askConfirm('Keluar', 'Apakah Anda yakin ingin keluar dari aplikasi?', () => {
      STATE.user = null;
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
      document.getElementById('login-form').reset();
      renderAuthState();
    }, 'Ya, Keluar');
  });

  document.querySelectorAll('.jenis-btn').forEach((btn) => {
    btn.addEventListener('click', () => setJenis(btn.dataset.jenis));
  });
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', () => setView(item.dataset.view));
  });

  document.getElementById('open-sidebar-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').classList.remove('hidden');
  });
  document.getElementById('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  document.getElementById('primary-add-btn').addEventListener('click', () => {
    if (STATE.jenis === 'NOTARIS') openNotarisFormModal();
    else openPpatFormModal();
  });

  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.closeModal));
  });

  document.getElementById('ppat-form').addEventListener('submit', handlePpatFormSubmit);
  document.getElementById('notaris-form').addEventListener('submit', handleNotarisFormSubmit);
  document.getElementById('pembayaran-add-form').addEventListener('submit', handlePembayaranAddSubmit);
  document.getElementById('pay-add-no-berkas').addEventListener('input', syncPembayaranLookupFields);

  ['ppat-sert-jenis', 'ppat-sert-jenis-custom', 'ppat-sert-nomor', 'ppat-sert-kelurahan'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', syncSertifikatPreview);
  });

  document.querySelectorAll('.detail-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      STATE.activeDetailTab = tab.dataset.detailTab;
      refreshDetailModal();
    });
  });
  document.getElementById('detail-edit-info-btn').addEventListener('click', () => {
    if (STATE.activeDetailId) openPpatFormModal(STATE.activeDetailId);
  });
  document.getElementById('detail-print-btn').addEventListener('click', () => {
    const rec = getRecordById(STATE.activeDetailId);
    if (rec) printRecord(rec);
  });
  document.getElementById('detail-delete-btn').addEventListener('click', () => {
    const rec = getRecordById(STATE.activeDetailId);
    if (!rec) return;
    askConfirm('Hapus Berkas', `Hapus berkas "${rec.namaClient}" secara permanen?`, () => {
      STATE.data.ppat = STATE.data.ppat.filter((x) => x.id !== rec.id);
      STATE.activeDetailId = null;
      closeModal('ppat-detail-modal');
      persistData('Berkas berhasil dihapus.', `Hapus berkas ${rec.namaClient}`);
      renderCurrentView();
    });
  });

  document.getElementById('confirm-ok-btn').addEventListener('click', () => {
    const cb = STATE.confirmCallback;
    STATE.confirmCallback = null;
    closeModal('confirm-modal');
    if (typeof cb === 'function') cb();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const open = Array.from(document.querySelectorAll('.modal:not(.hidden)'));
      if (open.length) closeModal(open[open.length - 1].id);
    }
  });
});
