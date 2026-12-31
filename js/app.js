/* ==========================================================
   SiNotaris & PPAT — Main Application
   Batch Save + 10m Auto-Push + Logout Push + 45m Idle + SKMHT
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

const PAGE_SIZE = 20;
const REALTIME_POLL_MS = 30000;
const AUTO_PUSH_INTERVAL_MS = 10 * 60 * 1000; // 10 menit
const IDLE_TIMEOUT_MS = 45 * 60 * 1000;       // 45 menit
const IDLE_WARNING_MS = 44 * 60 * 1000;       // peringatan di menit ke-44

const STATE = {
  data: null,
  user: null,
  jenis: 'PPAT',
  view: 'dashboard',
  search: '',
  filterKeperluan: 'Semua',
  filterStatusTahap: 'semua',
  filterPembayaran: 'semua',
  page: 1,
  activeDetailId: null,
  activeDetailTab: 'masuk',
  activeSkmhtId: null,
  draftMasukAttachments: [],
  confirmCallback: null,
  backendCfg: null,
  pushing: false,
  pulling: false,
  syncFeedback: null,
  pendingDirtySlices: new Set(),
  searchDebounceTimer: null,
  pollTimer: null,
  autoPushTimer: null,
  idleCheckTimer: null,
  idleWarned: false,
  syncChannel: null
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
   BUTTON LOADING HELPER
   ======================== */
async function withButtonLoading(btn, loadingText, asyncFn) {
  if (!btn) return asyncFn();
  const prevDisabled = btn.disabled;
  const labelEl = btn.querySelector('.btn-label');
  const spinnerEl = btn.querySelector('.btn-spinner');
  const iconEl = btn.querySelector('.btn-icon-svg');
  const prevText = labelEl ? labelEl.textContent : btn.textContent;

  btn.disabled = true;
  if (spinnerEl) spinnerEl.classList.remove('hidden');
  if (iconEl) iconEl.classList.add('hidden');
  if (labelEl) labelEl.textContent = loadingText;
  else btn.textContent = loadingText;

  try {
    return await asyncFn();
  } finally {
    btn.disabled = prevDisabled;
    if (spinnerEl) spinnerEl.classList.add('hidden');
    if (iconEl) iconEl.classList.remove('hidden');
    if (labelEl) labelEl.textContent = prevText;
    else btn.textContent = prevText;
  }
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
  return 'Rp ' + Math.max(0, Number(num) || 0).toLocaleString('id-ID');
}

function formatThousands(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? Number(digits).toLocaleString('id-ID') : '';
}

function parseRupiahInput(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

function bindRupiahInputs(scope = document) {
  scope.querySelectorAll('.rupiah-input').forEach((inp) => {
    if (inp.dataset.rupiahBound) return;
    inp.dataset.rupiahBound = '1';
    inp.addEventListener('input', () => { inp.value = formatThousands(inp.value); });
  });
}

function formatDate(iso) {
  if (!iso) return '-';
  const parts = String(iso).split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1] || parts[1]} ${parts[0]}`;
}

function countChecked(list) {
  const arr = Array.isArray(list) ? list : [];
  const done = arr.filter((x) => x.checked).length;
  return { done, total: arr.length, pct: arr.length ? Math.round((done / arr.length) * 100) : 0 };
}

function countStepsDone(record) {
  return PROCESS_STEPS.filter((s) => record.proses?.[s.key]?.status === 'selesai').length;
}

function getUncheckedLabels(list) {
  return (Array.isArray(list) ? list : []).filter((x) => !x.checked).map((x) => x.label);
}

function stageBadgeInfo(tahap) {
  switch (tahap) {
    case 'masuk': return { label: 'Berkas Masuk', cls: 'badge-masuk' };
    case 'siap': return { label: 'Berkas Siap', cls: 'badge-siap' };
    case 'diproses': return { label: 'Sedang Diproses', cls: 'badge-diproses' };
    case 'selesai': return { label: 'Selesai', cls: 'badge-lunas' };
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

function instansiTagClass(instansi) {
  const s = String(instansi || '').toLowerCase();
  if (s === 'dispenda') return 'dispenda';
  if (s === 'kpp') return 'kpp';
  return 'bpn';
}

function latestFinishDate(rec) {
  const dates = PROCESS_STEPS.map((s) => rec.proses?.[s.key]?.updatedAt || '').filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : '';
}

/* DAFTAR PEMBAYARAN HANYA BERISI Belum Dibayar & Sebagian Dibayar (Lunas disembunyikan!) */
function getActivePaymentRecords() {
  return STATE.data.ppat.filter((r) => {
    const p = computePayment(r);
    if (p.status === 'lunas') return false;
    return r.tahap === 'selesai' || p.totalBiaya > 0 || p.totalDibayar > 0 || p.riwayat.length > 0;
  });
}

function paginateRows(rows) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (STATE.page > totalPages) STATE.page = totalPages;
  if (STATE.page < 1) STATE.page = 1;
  const start = (STATE.page - 1) * PAGE_SIZE;
  return {
    items: rows.slice(start, start + PAGE_SIZE),
    page: STATE.page,
    totalPages,
    total,
    start: total ? start + 1 : 0,
    end: Math.min(total, start + PAGE_SIZE)
  };
}

function renderPaginationHTML(meta) {
  if (meta.total <= PAGE_SIZE) return '';
  return `
    <div class="pagination-bar">
      <span class="pagination-info">Menampilkan ${meta.start}–${meta.end} dari ${meta.total} data</span>
      <div class="pagination-controls">
        <button type="button" class="btn btn-outline btn-xs" data-page-nav="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>← Sebelumnya</button>
        <span class="pagination-info">Hal ${meta.page} / ${meta.totalPages}</span>
        <button type="button" class="btn btn-outline btn-xs" data-page-nav="${meta.page + 1}" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Berikutnya →</button>
      </div>
    </div>
  `;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3600);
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

function getSkmhtById(id) {
  return (STATE.data.skmht || []).find((r) => r.id === id) || null;
}

/* ========================
   SAVE CENTER + 10m AUTO-PUSH + LOGOUT PUSH
   ======================== */
function updateSaveButtonUI() {
  const btn = document.getElementById('save-sync-btn');
  const badge = document.getElementById('save-pending-badge');
  if (!btn || !badge) return;
  const count = STATE.pendingDirtySlices.size;
  btn.classList.toggle('has-pending', count > 0);
  badge.classList.toggle('hidden', count === 0);
  badge.textContent = count;
  btn.title = count > 0
    ? `${count} bagian data belum di-push ke GitHub. Klik Simpan untuk push sekarang.`
    : 'Semua perubahan sudah tersimpan.';
}

function persistSlices(sliceNames, successMsg = '') {
  const res = Store.saveSlices(STATE.data, sliceNames);
  if (!res.ok) {
    showToast('Penyimpanan penuh. Kurangi lampiran foto atau unduh cadangan.', 'error');
    return false;
  }
  for (const s of res.updatedSlices) STATE.pendingDirtySlices.add(s);
  Store.saveDirtyQueue(STATE.pendingDirtySlices);
  updateSaveButtonUI();
  updateSidebarBadges();
  renderSkmhtMarquee();

  if (STATE.syncChannel) {
    try { STATE.syncChannel.postMessage({ type: 'updated', slices: res.updatedSlices }); } catch { /* ignore */ }
  }
  if (successMsg) showToast(successMsg, 'success');
  return true;
}

async function pushPendingToGitHub({ reason = 'manual save', silentIfEmpty = false, silentOnNoBackend = false } = {}) {
  const cfg = STATE.backendCfg || BackendSync.loadConfig();
  if (STATE.pendingDirtySlices.size === 0) {
    if (!silentIfEmpty) showToast('Tidak ada perubahan baru untuk di-push.', 'info');
    return { ok: true, skipped: true };
  }
  if (!BackendSync.isConfigured(cfg)) {
    if (!silentOnNoBackend) {
      showToast('Data tersimpan di perangkat. Atur URL Backend di Pengaturan & Data untuk push ke GitHub.', 'warning');
    }
    return { ok: false, noBackend: true };
  }
  if (STATE.pushing) return { ok: false, busy: true };

  const toPush = Array.from(STATE.pendingDirtySlices);
  STATE.pushing = true;
  try {
    const result = await BackendSync.pushSlices(cfg, STATE.data, toPush, `update: ${reason} (${toPush.join(', ')})`);
    STATE.pendingDirtySlices.clear();
    Store.saveDirtyQueue(STATE.pendingDirtySlices);
    STATE.backendCfg = BackendSync.saveConfig({ ...cfg, lastPushAt: result.pushedAt, lastCommitUrl: result.commitUrl });
    STATE.syncFeedback = {
      type: 'success',
      html: `Berhasil push ke GitHub (${esc(toPush.join(', '))}).${result.commitUrl ? ` <a href="${esc(result.commitUrl)}" target="_blank" rel="noopener">Lihat riwayat</a>` : ''}`
    };
    updateSaveButtonUI();
    if (STATE.view === 'pengaturan') renderCurrentView();
    return { ok: true, result };
  } catch (err) {
    STATE.syncFeedback = { type: 'error', message: err.message };
    if (STATE.view === 'pengaturan') renderCurrentView();
    return { ok: false, error: err.message };
  } finally {
    STATE.pushing = false;
  }
}

async function syncFromRemoteRealtime({ forceAll = false, silent = true } = {}) {
  if (STATE.pushing || STATE.pendingDirtySlices.size > 0 || STATE.pulling) return false;
  const cfg = STATE.backendCfg || BackendSync.loadConfig();
  STATE.pulling = true;
  try {
    const res = await BackendSync.syncFromRemote(cfg, STATE.data, { forceAll });
    if (res.changed) {
      STATE.data = res.store;
      updateSidebarBadges();
      renderSkmhtMarquee();
      if (STATE.user) {
        const editing = !document.getElementById('ppat-form-modal').classList.contains('hidden')
          || !document.getElementById('notaris-form-modal').classList.contains('hidden')
          || !document.getElementById('skmht-form-modal').classList.contains('hidden')
          || !document.getElementById('pembayaran-add-modal').classList.contains('hidden');
        if (!editing) renderCurrentView();
      }
      if (!silent) showToast('Data terbaru berhasil dimuat.', 'success');
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    STATE.pulling = false;
  }
}

/* ========================
   TIMERS: 10m AUTO-PUSH, 45m IDLE TIMEOUT, REALTIME POLL
   ======================== */
function touchActivity() {
  if (!STATE.user) return;
  try { localStorage.setItem(ACTIVITY_KEY, String(Date.now())); } catch { /* ignore */ }
  STATE.idleWarned = false;
}

function getIdleElapsedMs() {
  const last = Number(localStorage.getItem(ACTIVITY_KEY) || 0);
  if (!last) return 0;
  return Date.now() - last;
}

function startSessionTimers() {
  stopSessionTimers();
  touchActivity();

  // Auto-push setiap 10 menit jika ada perubahan
  STATE.autoPushTimer = setInterval(async () => {
    if (STATE.user && STATE.pendingDirtySlices.size > 0) {
      const res = await pushPendingToGitHub({ reason: 'auto-push 10 menit', silentIfEmpty: true, silentOnNoBackend: true });
      if (res.ok && !res.skipped) showToast('Perubahan otomatis di-push ke GitHub.', 'success');
    }
  }, AUTO_PUSH_INTERVAL_MS);

  // Cek idle setiap 15 detik (logout otomatis setelah 45 menit tanpa aktivitas)
  STATE.idleCheckTimer = setInterval(() => {
    if (!STATE.user) return;
    const elapsed = getIdleElapsedMs();
    if (elapsed >= IDLE_TIMEOUT_MS) {
      performLogout({ reason: 'Sesi berakhir otomatis karena tidak ada aktivitas selama 45 menit.', isIdle: true });
    } else if (elapsed >= IDLE_WARNING_MS && !STATE.idleWarned) {
      STATE.idleWarned = true;
      showToast('Sesi akan berakhir dalam 1 menit karena tidak ada aktivitas.', 'warning');
    }
  }, 15000);

  // Polling ringan data terbaru (hanya cek meta.json)
  STATE.pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && STATE.user) {
      syncFromRemoteRealtime({ silent: true });
    }
  }, REALTIME_POLL_MS);
}

function stopSessionTimers() {
  if (STATE.autoPushTimer) { clearInterval(STATE.autoPushTimer); STATE.autoPushTimer = null; }
  if (STATE.idleCheckTimer) { clearInterval(STATE.idleCheckTimer); STATE.idleCheckTimer = null; }
  if (STATE.pollTimer) { clearInterval(STATE.pollTimer); STATE.pollTimer = null; }
}

async function performLogout({ reason = 'Anda telah keluar.', isIdle = false } = {}) {
  const overlay = document.getElementById('logout-overlay');
  const overlayText = document.getElementById('logout-overlay-text');
  const cfg = STATE.backendCfg || BackendSync.loadConfig();

  if (STATE.pendingDirtySlices.size > 0 && BackendSync.isConfigured(cfg)) {
    overlayText.textContent = isIdle
      ? 'Sesi habis — menyimpan perubahan ke GitHub...'
      : 'Menyimpan perubahan ke GitHub sebelum keluar...';
    overlay.classList.remove('hidden');
    const res = await pushPendingToGitHub({
      reason: isIdle ? 'auto-push idle logout' : 'logout push',
      silentIfEmpty: true,
      silentOnNoBackend: true
    });
    overlay.classList.add('hidden');
    if (!res.ok && !res.skipped) {
      showToast(`Push saat logout gagal (${res.error || 'koneksi'}). Perubahan tetap tersimpan di perangkat ini.`, 'warning');
    }
  }

  stopSessionTimers();
  STATE.user = null;
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(ACTIVITY_KEY);
  document.getElementById('login-form').reset();
  renderAuthState();
  showToast(reason, isIdle ? 'warning' : 'info');
}

/* ========================
   SKMHT RUNNING MARQUEE NOTIFICATION (H-10)
   ======================== */
function getUrgentSkmhtAlerts() {
  const list = STATE.data.skmht || [];
  const alerts = [];
  for (const s of list) {
    if (s.status === 'APHT Selesai') continue;
    const days = daysUntilISO(s.tanggalTenggat);
    if (days <= 10) {
      alerts.push({ ...s, daysLeft: days });
    }
  }
  return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
}

function renderSkmhtMarquee() {
  const banner = document.getElementById('skmht-marquee-banner');
  const track = document.getElementById('skmht-marquee-track');
  if (!banner || !track) return;

  const alerts = getUrgentSkmhtAlerts();
  if (!STATE.user || alerts.length === 0) {
    banner.classList.add('hidden');
    track.textContent = '';
    return;
  }

  const hasOverdue = alerts.some((a) => a.daysLeft <= 0);
  banner.classList.toggle('urgent', hasOverdue);
  banner.classList.remove('hidden');

  const merged = alerts.map((a) => {
    if (a.daysLeft < 0) return `LEWAT ${Math.abs(a.daysLeft)} HARI: SKMHT ${a.namaBank} — ${a.namaDebitur} (${a.noBerkas}, tenggat ${formatDate(a.tanggalTenggat)})`;
    if (a.daysLeft === 0) return `JATUH TEMPO HARI INI: SKMHT ${a.namaBank} — ${a.namaDebitur} (${a.noBerkas})`;
    return `H-${a.daysLeft}: SKMHT ${a.namaBank} — ${a.namaDebitur} (${a.noBerkas}, tenggat ${formatDate(a.tanggalTenggat)})`;
  }).join('   •   ');

  track.textContent = `${merged}   •   Klik untuk perpanjang tenggat di menu SKMHT`;
}

/* ========================
   AUTH
   ======================== */
function checkSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.username === AUTH_CREDENTIALS.username) {
        if (getIdleElapsedMs() >= IDLE_TIMEOUT_MS && localStorage.getItem(ACTIVITY_KEY)) {
          sessionStorage.removeItem(SESSION_KEY);
          localStorage.removeItem(SESSION_KEY);
          localStorage.removeItem(ACTIVITY_KEY);
          STATE.user = null;
          return;
        }
        STATE.user = parsed;
      }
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
    updateSaveButtonUI();
    updateSidebarBadges();
    renderSkmhtMarquee();
    renderCurrentView();
    startSessionTimers();
    syncFromRemoteRealtime({ silent: true });
  } else {
    stopSessionTimers();
    appShell.classList.add('hidden');
    loginView.classList.remove('hidden');
    renderSkmhtMarquee();
  }
}

/* ========================
   SIDEBAR & TOPBAR
   ======================== */
function updateSidebarBadges() {
  const counts = { masuk: 0, siap: 0, diproses: 0 };
  for (const r of STATE.data.ppat) {
    if (counts[r.tahap] !== undefined) counts[r.tahap] += 1;
  }
  const skmhtActive = (STATE.data.skmht || []).filter((s) => s.status !== 'APHT Selesai').length;

  document.getElementById('badge-masuk').textContent = counts.masuk;
  document.getElementById('badge-siap').textContent = counts.siap;
  document.getElementById('badge-diproses').textContent = counts.diproses;
  document.getElementById('badge-status').textContent = STATE.data.ppat.length;
  document.getElementById('badge-pembayaran').textContent = getActivePaymentRecords().length;
  document.getElementById('badge-skmht-ppat').textContent = skmhtActive;
  document.getElementById('badge-skmht-notaris').textContent = skmhtActive;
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
    dashboard: ['Ringkasan', 'Perubahan disimpan lokal dan di-push saat klik Simpan, tiap 10 menit, atau saat logout.'],
    masuk: ['Berkas Masuk', 'Client datang ke kantor dan melampirkan berkas yang diperlukan.'],
    siap: ['Berkas Sudah Siap', 'Lengkapi berkas dari lampiran client untuk diproses ke Dispenda, KPP, dan BPN.'],
    diproses: ['Sedang Diproses', 'Ubah status ke Selesai jika tahap selesai. Checklist berkas siap tersedia langsung di sini.'],
    'status-berkas': ['Status Berkas', 'Ringkasan status berkas, kelengkapan dokumen, dan informasi pembayaran lengkap untuk client.'],
    pembayaran: ['Pembayaran', 'Hanya menampilkan tagihan Belum Dibayar dan Sebagian Dibayar. Data Lunas otomatis hilang dari daftar ini.'],
    skmht: [STATE.jenis === 'PPAT' ? 'SKMHT (Akta PPAT)' : 'SKMHT (Bank Notaris)', 'SKMHT diterbitkan di Notaris, pembuatan aktanya (APHT) di PPAT. Tenggat otomatis 3 bulan.'],
    'notaris-list': ['Daftar Akta Notaris', 'Tersimpan terpisah di data/notaris.json.'],
    pengaturan: ['Pengaturan & Data', 'Hubungkan URL backend (PAT tersimpan di backend), cadangkan JSON, atau reset data.']
  };
  const [title, subtitle] = meta[STATE.view] || meta.dashboard;
  document.getElementById('topbar-page-title').textContent = title;
  document.getElementById('topbar-subtitle').textContent = subtitle;

  const addBtn = document.getElementById('primary-add-btn');
  const allowAdd = ['dashboard', 'masuk', 'notaris-list', 'skmht'].includes(STATE.view);
  addBtn.classList.toggle('hidden', !allowAdd);
  if (allowAdd) {
    if (STATE.view === 'skmht') addBtn.querySelector('span').textContent = 'Tambah SKMHT';
    else if (STATE.jenis === 'NOTARIS') addBtn.querySelector('span').textContent = 'Tambah Akta';
    else addBtn.querySelector('span').textContent = 'Tambah Berkas';
  }
}

function setJenis(jenis) {
  STATE.jenis = jenis;
  STATE.search = '';
  STATE.filterKeperluan = 'Semua';
  STATE.filterStatusTahap = 'semua';
  STATE.page = 1;
  STATE.view = jenis === 'NOTARIS' ? 'notaris-list' : 'dashboard';
  closeMobileSidebar();
  renderCurrentView();
}

function setView(view) {
  STATE.view = view;
  STATE.page = 1;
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
  const source = tahapFilter === 'pembayaran' ? getActivePaymentRecords() : STATE.data.ppat;

  return source.filter((r) => {
    if (tahapFilter === 'status-berkas' && STATE.filterStatusTahap !== 'semua' && r.tahap !== STATE.filterStatusTahap) return false;
    else if (tahapFilter && tahapFilter !== 'pembayaran' && tahapFilter !== 'status-berkas' && r.tahap !== tahapFilter) return false;
    if (STATE.filterKeperluan !== 'Semua' && r.keperluan !== STATE.filterKeperluan) return false;
    if (tahapFilter === 'pembayaran' && STATE.filterPembayaran !== 'semua') {
      if (computePayment(r).status !== STATE.filterPembayaran) return false;
    }
    if (q) {
      const hay = [
        r.noBerkas, r.namaClient, r.noHp, r.keperluan, r.lokasiObjek,
        r.catatanAwal, r.proses?.dispenda?.catatan, r.proses?.kpp?.catatan, r.proses?.bpn?.catatan
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => (b.tanggalMasuk || '').localeCompare(a.tanggalMasuk || '') || (b.noBerkas || '').localeCompare(a.noBerkas || ''));
}

function renderToolbarHTML({ includePaymentFilter = false, includeStageFilter = false } = {}) {
  const keperluanChips = ['Semua', 'Balik Nama', 'Hibah'].map((k) =>
    `<button type="button" class="chip ${STATE.filterKeperluan === k ? 'active' : ''}" data-filter-keperluan="${k}">${k}</button>`
  ).join('');

  let extra = '';
  if (includePaymentFilter) {
    const opts = [
      { val: 'semua', label: 'Semua' },
      { val: 'sudah_dibayar', label: 'Sebagian Dibayar' },
      { val: 'belum_lunas', label: 'Belum Dibayar' }
    ];
    extra = `<div class="filter-group">${opts.map((o) => `<button type="button" class="chip ${STATE.filterPembayaran === o.val ? 'active' : ''}" data-filter-pay="${o.val}">${o.label}</button>`).join('')}</div>`;
  } else if (includeStageFilter) {
    const opts = [
      { val: 'semua', label: 'Semua Tahap' },
      { val: 'selesai', label: 'Selesai' },
      { val: 'diproses', label: 'Sedang Diproses' },
      { val: 'siap', label: 'Berkas Siap' },
      { val: 'masuk', label: 'Berkas Masuk' }
    ];
    extra = `<div class="filter-group">${opts.map((o) => `<button type="button" class="chip ${STATE.filterStatusTahap === o.val ? 'active' : ''}" data-filter-stage="${o.val}">${o.label}</button>`).join('')}</div>`;
  }

  return `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="view-search-input" placeholder="Cari nama client, bank, atau nomor berkas..." value="${esc(STATE.search)}" />
      </div>
      <div class="filter-group">${keperluanChips}</div>
      ${extra}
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
    case 'status-berkas': area.innerHTML = renderStatusBerkasViewHTML(); break;
    case 'pembayaran': area.innerHTML = renderPembayaranViewHTML(); break;
    case 'skmht': area.innerHTML = renderSkmhtViewHTML(); break;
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
  const cBayar = getActivePaymentRecords().length;

  const filtered = getFilteredPpat(null);
  const pg = paginateRows(filtered);
  const rowsHTML = pg.items.map((r) => {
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
            <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="${r.tahap === 'selesai' ? 'status-berkas' : r.tahap}">Buka</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div class="flow-grid">
      <button type="button" class="flow-card" data-jump-view="masuk"><div class="flow-step-label">Langkah 1</div><div class="flow-title">Berkas Masuk</div><div class="flow-count">${cMasuk}</div><div class="flow-hint">Lampiran client</div></button>
      <button type="button" class="flow-card" data-jump-view="siap"><div class="flow-step-label">Langkah 2</div><div class="flow-title">Berkas Sudah Siap</div><div class="flow-count">${cSiap}</div><div class="flow-hint">Siap ke instansi</div></button>
      <button type="button" class="flow-card" data-jump-view="diproses"><div class="flow-step-label">Langkah 3</div><div class="flow-title">Sedang Diproses</div><div class="flow-count">${cProses}</div><div class="flow-hint">Dispenda • KPP • BPN</div></button>
      <button type="button" class="flow-card" data-jump-view="status-berkas"><div class="flow-step-label">Langkah 4</div><div class="flow-title">Status Berkas</div><div class="flow-count">${list.length}</div><div class="flow-hint">Info lengkap client</div></button>
      <button type="button" class="flow-card" data-jump-view="pembayaran"><div class="flow-step-label">Langkah 5</div><div class="flow-title">Pembayaran</div><div class="flow-count">${cBayar}</div><div class="flow-hint">Belum &amp; sebagian</div></button>
    </div>

    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header">
        <h3>Semua Berkas PPAT (${filtered.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas</button>
      </div>
      ${pg.items.length ? `
        <div class="table-wrap"><table class="data-table"><thead><tr><th>Client &amp; Berkas</th><th>Keperluan</th><th>Tahap</th><th>Pembayaran</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>${rowsHTML}</tbody></table></div>
        ${renderPaginationHTML(pg)}
      ` : `<div class="empty-state"><h4>Belum ada berkas</h4><p>Klik Tambah Berkas untuk mencatat client pertama.</p></div>`}
    </div>
  `;
}

function renderMasukViewHTML() {
  const rows = getFilteredPpat('masuk');
  const pg = paginateRows(rows);
  const body = pg.items.map((r) => {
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
        <td><div class="progress-inline"><div class="progress-bar"><div class="progress-fill ${complete ? 'green' : ''}" style="width:${stat.pct}%"></div></div><span class="progress-text">${stat.done}/${stat.total}</span></div></td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="masuk">${complete ? 'Lihat Lampiran' : 'Lengkapi'}</button>
            <button type="button" class="btn ${complete ? 'btn-success' : 'btn-outline'} btn-xs" data-confirm-masuk="${esc(r.id)}" ${complete ? '' : 'disabled'}>Konfirmasi → Siap</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header"><h3>Daftar Berkas Masuk (${rows.length})</h3><button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas</button></div>
      ${pg.items.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Client &amp; Berkas</th><th>Keperluan</th><th>Lampiran</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>${body}</tbody></table></div>${renderPaginationHTML(pg)}` : `<div class="empty-state"><h4>Tidak ada berkas masuk</h4><p>Semua berkas masuk sudah dikonfirmasi atau belum ada client baru.</p></div>`}
    </div>
  `;
}

function renderSiapViewHTML() {
  const rows = getFilteredPpat('siap');
  const pg = paginateRows(rows);
  const body = pg.items.map((r) => {
    const stat = countChecked(r.berkasSiap);
    const complete = stat.done === stat.total && stat.total > 0;
    return `
      <tr>
        <td class="client-cell"><strong>${esc(r.namaClient)}</strong><span>${esc(r.noBerkas)} • ${esc(r.lokasiObjek || '-')}</span></td>
        <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
        <td><div class="progress-inline"><div class="progress-bar"><div class="progress-fill ${complete ? 'green' : 'teal'}" style="width:${stat.pct}%"></div></div><span class="progress-text">${stat.done}/${stat.total} siap</span></div></td>
        <td><div class="row-actions"><button type="button" class="btn btn-primary btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="siap">Update Berkas</button></div></td>
      </tr>
    `;
  }).join('');

  return `
    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header"><h3>Daftar Berkas Sudah Siap (${rows.length})</h3><span class="muted-text">Update berkas lalu kirim ke Sedang Diproses</span></div>
      ${pg.items.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Client &amp; Berkas</th><th>Keperluan</th><th>Kelengkapan</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>${body}</tbody></table></div>${renderPaginationHTML(pg)}` : `<div class="empty-state"><h4>Belum ada berkas di tahap ini</h4><p>Konfirmasi berkas dari menu Berkas Masuk agar tampil di sini.</p></div>`}
    </div>
  `;
}

function renderProsesViewHTML() {
  const rows = getFilteredPpat('diproses');
  if (!rows.length) {
    return `${renderToolbarHTML()}<div class="panel"><div class="empty-state"><h4>Tidak ada berkas yang sedang diproses</h4><p>Kirim berkas dari Berkas Sudah Siap untuk mulai mengurus Dispenda, KPP, dan BPN.</p></div></div>`;
  }
  const pg = paginateRows(rows);
  const cards = pg.items.map((r) => {
    const doneCount = countStepsDone(r);
    const stepsHTML = PROCESS_STEPS.map((step, idx) => {
      const data = r.proses[step.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
      return `
        <div class="step-box status-${esc(data.status)}">
          <div class="step-box-head">
            <div class="step-box-title"><span class="step-num">${idx + 1}</span><span>${step.label}</span></div>
            <span class="badge ${data.status === 'selesai' ? 'badge-lunas' : data.status === 'proses' ? 'badge-diproses' : 'badge-neutral'}">${processStatusLabel(data.status)}</span>
          </div>
          <div class="step-note-preview">${data.catatan ? esc(data.catatan) : '<em>Belum ada catatan.</em>'}</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;">
            <span class="muted-text" style="font-size:12px;">${data.updatedAt ? formatDate(data.updatedAt) : ''}</span>
            <select class="step-status-inline" style="width:auto;" data-card-status-id="${esc(r.id)}" data-card-status-step="${step.key}">
              <option value="menunggu" ${data.status === 'menunggu' ? 'selected' : ''}>Menunggu</option>
              <option value="proses" ${data.status === 'proses' ? 'selected' : ''}>Sedang Diproses</option>
              <option value="selesai" ${data.status === 'selesai' ? 'selected' : ''}>Selesai</option>
            </select>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="process-card">
        <div class="process-card-head">
          <div>
            <div class="detail-meta-top"><span class="file-code">${esc(r.noBerkas)}</span><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span><span class="badge badge-diproses">${doneCount}/3 Selesai</span></div>
            <h3 style="font-size:17px;font-weight:800;">${esc(r.namaClient)}</h3>
            <p class="muted-text">${esc(r.lokasiObjek || '-')}</p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-open-detail="${esc(r.id)}" data-detail-tab="diproses">Ubah Berkas &amp; Catatan</button>
        </div>
        <div class="process-steps-grid">${stepsHTML}</div>
      </div>
    `;
  }).join('');

  return `${renderToolbarHTML()}<div class="card-list">${cards}</div>${renderPaginationHTML(pg)}`;
}

/* STATUS BERKAS (Pengganti Berkas Selesai — menampilkan info pembayaran & data lengkap untuk client) */
function renderStatusBerkasViewHTML() {
  const rows = getFilteredPpat('status-berkas');
  const pg = paginateRows(rows);
  const body = pg.items.map((r) => {
    const st = stageBadgeInfo(r.tahap);
    const pay = computePayment(r);
    const payBadge = paymentBadgeInfo(pay.status);
    const siapStat = countChecked(r.berkasSiap);
    return `
      <tr>
        <td class="client-cell">
          <strong>${esc(r.namaClient)}</strong>
          <span>${esc(r.noBerkas)} • ${esc(r.lokasiObjek || '-')}</span>
        </td>
        <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
        <td>
          <span class="badge ${st.cls}">${st.label}</span>
          <div class="muted-text" style="font-size:11.5px;margin-top:4px;">Berkas siap: ${siapStat.done}/${siapStat.total}</div>
        </td>
        <td>
          <div class="mini-steps">
            <span class="mini-step ${esc(r.proses.dispenda?.status)}">Dispenda</span>
            <span class="mini-step ${esc(r.proses.kpp?.status)}">KPP</span>
            <span class="mini-step ${esc(r.proses.bpn?.status)}">BPN</span>
          </div>
        </td>
        <td>
          <span class="badge ${payBadge.cls}">${payBadge.label}</span>
          <div class="muted-text" style="font-size:11.5px;margin-top:3px;">
            Total: ${formatRupiah(pay.totalBiaya)}<br />
            ${pay.status === 'lunas' ? 'Dibayar penuh' : `Sisa: <strong>${formatRupiah(pay.sisa)}</strong>`}
          </div>
        </td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="status-berkas">Lihat Info</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    ${renderToolbarHTML({ includeStageFilter: true })}
    <div class="panel">
      <div class="panel-header">
        <h3>Status Berkas &amp; Informasi Client (${rows.length})</h3>
        <span class="muted-text">Termasuk berkas selesai dan status pembayaran (termasuk Lunas)</span>
      </div>
      ${pg.items.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Client &amp; Sertifikat</th><th>Keperluan</th><th>Tahap</th><th>Instansi</th><th>Info Pembayaran</th><th style="text-align:right;">Detail</th></tr>
            </thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        ${renderPaginationHTML(pg)}
      ` : `<div class="empty-state"><h4>Tidak ada data berkas pada filter ini</h4><p>Coba pilih filter tahap yang lain.</p></div>`}
    </div>
  `;
}

/* PEMBAYARAN — Hanya menampilkan Belum Dibayar & Sebagian Dibayar (Lunas dihapus dari daftar ini!) */
function renderPembayaranViewHTML() {
  const active = getActivePaymentRecords();
  let sumPaidSebagian = 0;
  let sumSisa = 0;
  let countSebagian = 0;
  let countBelum = 0;

  for (const r of active) {
    const p = computePayment(r);
    if (p.status === 'sudah_dibayar') {
      countSebagian += 1;
      sumPaidSebagian += p.totalDibayar;
      sumSisa += p.sisa;
    } else {
      countBelum += 1;
      sumSisa += p.sisa;
    }
  }

  const rows = getFilteredPpat('pembayaran');
  const pg = paginateRows(rows);
  const body = pg.items.map((r) => {
    const p = computePayment(r);
    const badge = paymentBadgeInfo(p.status);
    return `
      <tr>
        <td class="client-cell"><strong>${esc(r.namaClient)}</strong><span>${esc(r.noBerkas)} • ${esc(r.keperluan)}</span></td>
        <td><span class="badge ${badge.cls}">${badge.label}</span></td>
        <td><strong>${formatRupiah(p.totalBiaya)}</strong></td>
        <td style="color:var(--green);font-weight:700;">${formatRupiah(p.totalDibayar)}</td>
        <td style="color:${p.sisa > 0 ? 'var(--red)' : 'var(--text-light)'};font-weight:700;">${formatRupiah(p.sisa)}</td>
        <td><div class="row-actions"><button type="button" class="btn btn-primary btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="pembayaran">Kelola Pembayaran</button></div></td>
      </tr>
    `;
  }).join('');

  return `
    <div class="summary-grid-3" style="grid-template-columns:repeat(2,minmax(0,1fr));">
      <div class="summary-card paid">
        <div class="label">Sebagian Dibayar (${countSebagian} Berkas)</div>
        <div class="value">${formatRupiah(sumPaidSebagian)}</div>
        <div class="hint">Sudah ada pembayaran masuk, belum lunas</div>
      </div>
      <div class="summary-card rem">
        <div class="label">Sisa Belum Dibayarkan (${active.length} Berkas Aktif)</div>
        <div class="value">${formatRupiah(sumSisa)}</div>
        <div class="hint">${countBelum} berkas belum dibayar • Data Lunas otomatis pindah ke Status Berkas</div>
      </div>
    </div>

    ${renderToolbarHTML({ includePaymentFilter: true })}

    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Pembayaran Aktif (${rows.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" id="btn-open-add-pembayaran">+ Tambah Pembayaran</button>
      </div>
      ${pg.items.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Client &amp; Berkas</th><th>Status</th><th>Total Biaya</th><th>Sudah Dibayar</th><th>Sisa Belum Dibayar</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        ${renderPaginationHTML(pg)}
      ` : `<div class="empty-state"><h4>Semua tagihan sudah Lunas atau belum ada tagihan aktif</h4><p>Lihat riwayat pembayaran Lunas di menu <strong>Status Berkas</strong>.</p></div>`}
    </div>
  `;
}

/* SKMHT (NOTARIS & PPAT) */
function renderSkmhtViewHTML() {
  const q = STATE.search.trim().toLowerCase();
  const rows = (STATE.data.skmht || []).filter((s) => {
    if (!q) return true;
    return [s.noBerkas, s.namaDebitur, s.namaBank, s.lokasiObjek, s.status, s.catatan].join(' ').toLowerCase().includes(q);
  }).sort((a, b) => (a.tanggalTenggat || '').localeCompare(b.tanggalTenggat || ''));
  const pg = paginateRows(rows);

  const body = pg.items.map((s) => {
    const days = daysUntilISO(s.tanggalTenggat);
    const done = s.status === 'APHT Selesai';
    const checkStat = countChecked(s.berkas);
    const canExtend = !done && days <= 10;
    let deadlineBadge = `<span class="badge badge-neutral">${days} hari lagi</span>`;
    if (done) deadlineBadge = `<span class="badge badge-lunas">APHT Selesai</span>`;
    else if (days < 0) deadlineBadge = `<span class="badge badge-neutral" style="background:var(--red-bg);color:var(--red);">Lewat ${Math.abs(days)} hari</span>`;
    else if (days === 0) deadlineBadge = `<span class="badge" style="background:var(--red-bg);color:var(--red);">Jatuh tempo hari ini</span>`;
    else if (days <= 10) deadlineBadge = `<span class="badge badge-diproses">Sisa ${days} hari (H-${days})</span>`;

    return `
      <tr>
        <td class="client-cell">
          <strong>${esc(s.namaDebitur)}</strong>
          <span>${esc(s.noBerkas)} • ${esc(s.lokasiObjek || '-')}</span>
        </td>
        <td><span class="badge badge-gold">${esc(s.namaBank)}</span></td>
        <td>
          <span class="badge ${done ? 'badge-lunas' : 'badge-navy'}">${esc(s.status)}</span>
          <div class="muted-text" style="font-size:11.5px;margin-top:3px;">Berkas: ${checkStat.done}/${checkStat.total}</div>
        </td>
        <td>
          <div style="font-weight:700;font-size:13px;">${formatDate(s.tanggalTenggat)}</div>
          <div style="margin-top:3px;">${deadlineBadge}</div>
        </td>
        <td>
          <div class="row-actions">
            ${canExtend ? `<button type="button" class="btn btn-success btn-xs" data-extend-skmht="${esc(s.id)}">Perpanjang +3 Bln</button>` : ''}
            <button type="button" class="btn btn-outline btn-xs" data-open-skmht="${esc(s.id)}">Kelola</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="view-search-input" placeholder="Cari debitur, bank, atau nomor SKMHT..." value="${esc(STATE.search)}" />
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h3>Daftar SKMHT Bank (${rows.length})</h3>
          <p class="muted-text">Penerbitan SKMHT di <strong>Notaris</strong> • Pembuatan akta (APHT) di <strong>PPAT</strong> • Notifikasi berjalan aktif mulai H-10 tenggat.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-skmht">+ Tambah SKMHT</button>
      </div>
      ${pg.items.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Debitur &amp; Sertifikat</th><th>Bank</th><th>Status &amp; Berkas</th><th>Tenggat (3 Bulan)</th><th style="text-align:right;">Aksi</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        ${renderPaginationHTML(pg)}
      ` : `<div class="empty-state"><h4>Belum ada data SKMHT</h4><p>Klik <strong>+ Tambah SKMHT</strong> untuk mencatat SKMHT bank dengan tenggat otomatis 3 bulan.</p></div>`}
    </div>
  `;
}

function renderNotarisViewHTML() {
  const q = STATE.search.trim().toLowerCase();
  const rows = STATE.data.notaris.filter((item) => {
    if (!q) return true;
    return [item.noBerkas, item.namaClient, item.jenisAkta, item.status, item.catatan].join(' ').toLowerCase().includes(q);
  });
  const pg = paginateRows(rows);
  const body = pg.items.map((item) => `
    <tr>
      <td class="client-cell"><strong>${esc(item.namaClient)}</strong><span>${esc(item.noBerkas)} • ${esc(item.noHp || '-')}</span></td>
      <td><span class="badge badge-gold">${esc(item.jenisAkta)}</span></td>
      <td><span class="badge ${item.status === 'Selesai' ? 'badge-lunas' : 'badge-navy'}">${esc(item.status)}</span></td>
      <td>${formatDate(item.tanggalMasuk)}</td>
      <td class="muted-text" style="max-width:240px;">${esc(item.catatan || '-')}</td>
      <td><div class="row-actions"><button type="button" class="btn btn-outline btn-xs" data-edit-notaris="${esc(item.id)}">Ubah</button><button type="button" class="btn btn-danger-outline btn-xs" data-delete-notaris="${esc(item.id)}">Hapus</button></div></td>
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
      <div class="panel-header"><h3>Daftar Akta Notaris (${rows.length})</h3><button type="button" class="btn btn-primary btn-sm" id="btn-add-notaris">+ Tambah Akta</button></div>
      ${pg.items.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Client / Badan Usaha</th><th>Jenis Keperluan</th><th>Status</th><th>Tgl Masuk</th><th>Catatan</th><th style="text-align:right;">Aksi</th></tr></thead><tbody>${body}</tbody></table></div>${renderPaginationHTML(pg)}` : `<div class="empty-state"><h4>Belum ada akta Notaris</h4><p>Klik Tambah Akta untuk mulai mencatat.</p></div>`}
    </div>
  `;
}

function renderPengaturanViewHTML() {
  const cfg = STATE.backendCfg || BackendSync.loadConfig();
  const mode = BackendSync.getMode(cfg);
  const modeLabel = mode === 'backend' ? 'Backend Proxy Aktif' : (mode === 'direct' ? 'Mode Token Lokal Aktif' : 'Belum Terhubung');
  const modeCls = mode === 'backend' ? 'badge-lunas' : (mode === 'direct' ? 'badge-diproses' : 'badge-neutral');
  const statusBanner = STATE.syncFeedback
    ? `<div class="sync-status-banner ${esc(STATE.syncFeedback.type)}">${STATE.syncFeedback.html || esc(STATE.syncFeedback.message)}</div>`
    : `<div class="sync-status-banner">${cfg.lastPushAt ? `Push terakhir ke GitHub: <strong>${esc(new Date(cfg.lastPushAt).toLocaleString('id-ID'))}</strong>` : (mode === 'direct' ? 'Saat ini memakai kunci akses lokal yang sudah tersimpan di browser agar sistem tetap berjalan. Untuk keamanan maksimal, deploy folder <code>backend/</code> lalu isi URL Backend di bawah.' : 'Isi URL Backend Sinkronisasi (disarankan, lihat <code>backend/README.md</code>) atau gunakan token lokal sementara.')}</div>`;

  return `
    <div class="settings-grid">
      <div class="panel">
        <div class="panel-header">
          <div>
            <h3>Koneksi Sinkronisasi GitHub</h3>
            <p class="muted-text">Disarankan menyimpan PAT di <strong>backend</strong> (<code>GITHUB_TOKEN</code>). Push berjalan lewat tombol <strong>Simpan</strong>, otomatis tiap <strong>10 menit</strong>, dan saat <strong>logout</strong>.</p>
          </div>
          <span class="badge ${modeCls}">${modeLabel}</span>
        </div>
        <div class="panel-body">
          <div class="form-grid-2">
            <div class="form-group">
              <label for="cfg-backend-url">URL Backend Sinkronisasi (Disarankan)</label>
              <input id="cfg-backend-url" type="text" value="${esc(cfg.backendUrl)}" placeholder="https://sinotaris-sync.vercel.app/api/sync" />
            </div>
            <div class="form-group">
              <label for="cfg-sync-key">Kunci Sync Backend (Opsional)</label>
              <input id="cfg-sync-key" type="password" value="${esc(cfg.syncKey)}" placeholder="Kosongkan jika tidak memakai SYNC_KEY" autocomplete="off" />
            </div>
          </div>

          <details style="margin-bottom:14px;">
            <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--text-muted);padding:4px 0;">Pengaturan token lokal sementara (jika backend belum di-deploy)</summary>
            <div class="form-group mt-12">
              <label for="cfg-legacy-token">Token GitHub Lokal</label>
              <input id="cfg-legacy-token" type="password" value="${esc(BackendSync.getLegacyToken())}" placeholder="Tempel token sementara jika backend belum aktif" autocomplete="off" />
              <span class="muted-text" style="font-size:12px;">Hanya disimpan di browser perangkat ini &amp; tidak pernah dikirim ke file JSON.</span>
            </div>
          </details>

          <div class="sync-actions-row">
            <button type="button" class="btn btn-primary btn-sm" id="btn-cfg-save"><span class="btn-spinner hidden"></span><span class="btn-label">Simpan Pengaturan</span></button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-cfg-test"><span class="btn-spinner hidden"></span><span class="btn-label">Uji Koneksi</span></button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-cfg-pull"><span class="btn-spinner hidden"></span><span class="btn-label">Muat Ulang Data</span></button>
          </div>
          ${statusBanner}
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3>File JSON Terpisah &amp; Reset Data</h3>
          <span class="file-code">${STATE.data.ppat.length} PPAT • ${STATE.data.notaris.length} Notaris • ${(STATE.data.skmht || []).length} SKMHT</span>
        </div>
        <div class="panel-body" style="display:grid;gap:12px;">
          <div class="client-docs-box" style="margin-bottom:0;">
            <div class="client-docs-title">Daftar File JSON Terpisah</div>
            <div class="client-docs-list">
              <span class="client-doc-chip ok">data/ppat-masuk.json</span>
              <span class="client-doc-chip ok">data/ppat-siap.json</span>
              <span class="client-doc-chip ok">data/ppat-diproses.json</span>
              <span class="client-doc-chip ok">data/ppat-selesai.json</span>
              <span class="client-doc-chip ok">data/pembayaran.json</span>
              <span class="client-doc-chip ok">data/notaris.json</span>
              <span class="client-doc-chip ok">data/skmht.json</span>
              <span class="client-doc-chip">data/meta.json</span>
            </div>
          </div>

          <div class="action-card">
            <div><h4>Cadangkan / Pulihkan JSON</h4><p>Unduh cadangan gabungan atau pulihkan dari file <code>.json</code>.</p></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="btn-export-json">Unduh Cadangan</button>
              <label class="btn btn-outline btn-sm" style="cursor:pointer;">Pilih File<input type="file" id="input-import-json" accept="application/json,.json" hidden /></label>
            </div>
          </div>

          <div class="action-card">
            <div><h4>Reset Semua Data &amp; No. Berkas</h4><p>Hapus seluruh data testing agar ID otomatis kembali mulai dari <code>001</code>.</p></div>
            <button type="button" class="btn btn-danger-outline btn-sm" id="btn-clear-all">Reset Semua Data &amp; ID</button>
          </div>

          <details id="json-preview-details">
            <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--text-muted);padding:4px 0;">Lihat pratinjau JSON</summary>
            <pre id="json-preview-box" class="json-preview mt-12"></pre>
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
      STATE.page = 1;
      clearTimeout(STATE.searchDebounceTimer);
      STATE.searchDebounceTimer = setTimeout(() => {
        renderCurrentView();
        const ref = document.getElementById('view-search-input');
        if (ref) { ref.focus(); ref.setSelectionRange(ref.value.length, ref.value.length); }
      }, 180);
    });
  }

  document.querySelectorAll('[data-page-nav]').forEach((btn) => {
    btn.addEventListener('click', () => { STATE.page = Number(btn.dataset.pageNav) || 1; renderCurrentView(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  });
  document.querySelectorAll('[data-jump-view]').forEach((el) => {
    el.addEventListener('click', () => setView(el.dataset.jumpView));
  });
  document.querySelectorAll('[data-filter-keperluan]').forEach((btn) => {
    btn.addEventListener('click', () => { STATE.filterKeperluan = btn.dataset.filterKeperluan; STATE.page = 1; renderCurrentView(); });
  });
  document.querySelectorAll('[data-filter-pay]').forEach((btn) => {
    btn.addEventListener('click', () => { STATE.filterPembayaran = btn.dataset.filterPay; STATE.page = 1; renderCurrentView(); });
  });
  document.querySelectorAll('[data-filter-stage]').forEach((btn) => {
    btn.addEventListener('click', () => { STATE.filterStatusTahap = btn.dataset.filterStage; STATE.page = 1; renderCurrentView(); });
  });
  document.querySelectorAll('[data-open-new-ppat]').forEach((btn) => btn.addEventListener('click', () => openPpatFormModal()));
  document.querySelectorAll('[data-open-detail]').forEach((btn) => btn.addEventListener('click', () => openDetailModal(btn.dataset.openDetail, btn.dataset.detailTab)));
  document.querySelectorAll('[data-confirm-masuk]').forEach((btn) => {
    btn.addEventListener('click', () => { const rec = getRecordById(btn.dataset.confirmMasuk); if (rec) moveMasukToSiap(rec); });
  });
  document.querySelectorAll('[data-card-status-id]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const rec = getRecordById(e.target.dataset.cardStatusId);
      if (rec) handleProcessStatusChange(rec, e.target.dataset.cardStatusStep, e.target.value, e.target);
    });
  });

  // SKMHT buttons
  const addSkmhtBtn = document.getElementById('btn-add-skmht');
  if (addSkmhtBtn) addSkmhtBtn.addEventListener('click', () => openSkmhtFormModal());
  document.querySelectorAll('[data-open-skmht]').forEach((btn) => btn.addEventListener('click', () => openSkmhtDetailModal(btn.dataset.openSkmht)));
  document.querySelectorAll('[data-extend-skmht]').forEach((btn) => btn.addEventListener('click', () => confirmExtendSkmht(btn.dataset.extendSkmht)));

  // Notaris buttons
  const addNotarisBtn = document.getElementById('btn-add-notaris');
  if (addNotarisBtn) addNotarisBtn.addEventListener('click', () => openNotarisFormModal());
  document.querySelectorAll('[data-edit-notaris]').forEach((btn) => btn.addEventListener('click', () => openNotarisFormModal(btn.dataset.editNotaris)));
  document.querySelectorAll('[data-delete-notaris]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = getNotarisById(btn.dataset.deleteNotaris);
      if (!rec) return;
      askConfirm('Hapus Akta Notaris', `Yakin ingin menghapus "${rec.namaClient}"?`, () => {
        STATE.data.notaris = STATE.data.notaris.filter((x) => x.id !== rec.id);
        persistSlices(['notaris'], 'Akta Notaris dihapus (klik Simpan untuk push).');
        renderCurrentView();
      });
    });
  });

  const addPayBtn = document.getElementById('btn-open-add-pembayaran');
  if (addPayBtn) addPayBtn.addEventListener('click', openPembayaranAddModal);

  const jsonDetails = document.getElementById('json-preview-details');
  if (jsonDetails) {
    jsonDetails.addEventListener('toggle', () => {
      if (jsonDetails.open) {
        document.getElementById('json-preview-box').textContent = JSON.stringify({ meta: STATE.data.meta, ppat: STATE.data.ppat, notaris: STATE.data.notaris, skmht: STATE.data.skmht }, null, 2);
      }
    });
  }

  const expBtn = document.getElementById('btn-export-json');
  if (expBtn) expBtn.addEventListener('click', () => { Store.exportToFile(STATE.data); showToast('Cadangan JSON berhasil diunduh.', 'success'); });

  const impInput = document.getElementById('input-import-json');
  if (impInput) impInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = Store.parseImportedJson(reader.result);
        askConfirm('Pulihkan Data JSON', `Muat ${parsed.ppat.length} PPAT, ${parsed.notaris.length} Notaris, dan ${(parsed.skmht || []).length} SKMHT?`, () => {
          STATE.data = parsed;
          persistSlices(DATA_SLICE_NAMES, 'Data dipulihkan. Klik Simpan untuk push ke GitHub.');
          renderCurrentView();
        }, 'Ya, Pulihkan', 'btn-primary');
      } catch (err) {
        showToast(err.message || 'File JSON tidak valid.', 'error');
      } finally { e.target.value = ''; }
    };
    reader.readAsText(file);
  });

  const clearBtn = document.getElementById('btn-clear-all');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    askConfirm('Reset Semua Data & ID', 'Apakah Anda yakin ingin menghapus semua data PPAT, Notaris & SKMHT dan mereset ID otomatis kembali ke 001?', () => {
      STATE.data = Store.empty();
      persistSlices(DATA_SLICE_NAMES, 'Semua data direset. Klik Simpan untuk push ke GitHub.');
      renderCurrentView();
    }, 'Ya, Reset Semua');
  });

  // Backend & Fallback Settings
  const cfgSaveBtn = document.getElementById('btn-cfg-save');
  if (cfgSaveBtn) cfgSaveBtn.addEventListener('click', () => {
    STATE.backendCfg = BackendSync.saveConfig({
      ...STATE.backendCfg,
      backendUrl: document.getElementById('cfg-backend-url').value.trim(),
      syncKey: document.getElementById('cfg-sync-key').value.trim()
    });
    const tokInp = document.getElementById('cfg-legacy-token');
    if (tokInp) BackendSync.setLegacyToken(tokInp.value.trim(), true);
    STATE.syncFeedback = { type: 'success', message: 'Pengaturan sinkronisasi berhasil disimpan.' };
    showToast('Pengaturan sinkronisasi disimpan.', 'success');
    renderCurrentView();
  });

  const cfgTestBtn = document.getElementById('btn-cfg-test');
  if (cfgTestBtn) cfgTestBtn.addEventListener('click', async () => {
    const cfg = BackendSync.saveConfig({
      ...STATE.backendCfg,
      backendUrl: document.getElementById('cfg-backend-url').value.trim(),
      syncKey: document.getElementById('cfg-sync-key').value.trim()
    });
    const tokInp = document.getElementById('cfg-legacy-token');
    if (tokInp) BackendSync.setLegacyToken(tokInp.value.trim(), true);
    STATE.backendCfg = cfg;
    await withButtonLoading(cfgTestBtn, 'Menguji...', async () => {
      try {
        const res = await BackendSync.testConnection(cfg);
        STATE.syncFeedback = { type: 'success', message: res.message };
        showToast(res.message, 'success');
      } catch (err) {
        STATE.syncFeedback = { type: 'error', message: err.message };
        showToast(err.message, 'error');
      }
    });
    renderCurrentView();
  });

  const cfgPullBtn = document.getElementById('btn-cfg-pull');
  if (cfgPullBtn) cfgPullBtn.addEventListener('click', async () => {
    await withButtonLoading(cfgPullBtn, 'Memuat...', async () => {
      const updated = await syncFromRemoteRealtime({ forceAll: true, silent: false });
      if (!updated) showToast('Data sudah versi terbaru.', 'info');
    });
    renderCurrentView();
  });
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
  persistSlices(['ppat_masuk', 'ppat_siap'], `"${rec.namaClient}" dipindahkan ke Berkas Sudah Siap.`);
  if (STATE.activeDetailId === rec.id) { STATE.activeDetailTab = 'siap'; refreshDetailModal(); }
  renderCurrentView();
}

function handleProcessStatusChange(rec, stepKey, nextStatus, selectEl = null) {
  const oldStatus = rec.proses[stepKey]?.status || 'menunggu';
  if (nextStatus === oldStatus) return;
  const stepLabel = PROCESS_STEPS.find((s) => s.key === stepKey)?.label || stepKey;

  const applyChange = () => {
    const oldSlice = stageToSlice(rec.tahap);
    rec.proses[stepKey] = { ...(rec.proses[stepKey] || {}), status: nextStatus, updatedAt: rec.proses[stepKey]?.updatedAt || todayISO() };
    let movedToSelesai = false;
    if (allProcessStepsDone(rec) && rec.tahap !== 'selesai') { rec.tahap = 'selesai'; movedToSelesai = true; }
    else if (!allProcessStepsDone(rec) && rec.tahap === 'selesai') { rec.tahap = 'diproses'; }
    const newSlice = stageToSlice(rec.tahap);
    persistSlices(
      oldSlice === newSlice ? [newSlice] : [oldSlice, newSlice],
      movedToSelesai ? `Semua tahap selesai! "${rec.namaClient}" tercatat Selesai di Status Berkas.` : `Status ${stepLabel} diubah menjadi ${processStatusLabel(nextStatus)}.`
    );
    if (STATE.activeDetailId === rec.id) { if (movedToSelesai) STATE.activeDetailTab = 'status-berkas'; refreshDetailModal(); }
    renderCurrentView();
  };

  if (nextStatus === 'selesai') {
    if (selectEl) selectEl.value = oldStatus;
    const warnings = [];
    if (stepKey === 'bpn') {
      if (rec.proses.dispenda?.status !== 'selesai') warnings.push('Dispenda belum selesai');
      if (rec.proses.kpp?.status !== 'selesai') warnings.push('KPP belum selesai');
      const miss = getUncheckedLabels(rec.berkasSiap);
      if (miss.length > 0) warnings.push(`berkas belum diceklis: ${miss.join(', ')}`);
    }
    const msg = warnings.length > 0
      ? `Perhatian: ${warnings.join('; ')}. Apakah Anda yakin ingin mengubah status ${stepLabel} menjadi Selesai?`
      : `Apakah Anda yakin ingin mengubah status ${stepLabel} menjadi Selesai?`;
    askConfirm(`Konfirmasi Selesai ${stepLabel}`, msg, applyChange, 'Ya, Selesai', 'btn-success');
  } else {
    applyChange();
  }
}

/* ========================
   SKMHT MODALS & PERPANJANGAN TENGGAT (+3 BULAN)
   ======================== */
function readSkmhtSertifikat() {
  return {
    jenis: document.getElementById('skmht-sert-jenis').value || 'SHM',
    jenisCustom: '',
    nomor: document.getElementById('skmht-sert-nomor').value.trim(),
    kelurahan: document.getElementById('skmht-sert-kelurahan').value.trim()
  };
}

function syncSkmhtFormPreviews() {
  const tgl = document.getElementById('skmht-tgl-terbit').value || todayISO();
  document.getElementById('skmht-tgl-tenggat').value = addMonthsISO(tgl, 3);
  document.getElementById('skmht-sert-preview').textContent = formatSertifikat(readSkmhtSertifikat()) || '-';
}

function openSkmhtFormModal(editId = null) {
  const form = document.getElementById('skmht-form');
  form.reset();
  document.getElementById('skmht-edit-id').value = editId || '';
  if (editId) {
    const s = getSkmhtById(editId);
    if (!s) return;
    document.getElementById('skmht-modal-title').textContent = 'Ubah SKMHT Bank';
    document.getElementById('skmht-no-berkas').value = s.noBerkas;
    document.getElementById('skmht-bank').value = s.namaBank;
    document.getElementById('skmht-debitur').value = s.namaDebitur;
    document.getElementById('skmht-hp').value = s.noHp;
    document.getElementById('skmht-tgl-terbit').value = s.tanggalTerbit;
    document.getElementById('skmht-tgl-tenggat').value = s.tanggalTenggat;
    const sert = s.sertifikat || parseLokasiObjek(s.lokasiObjek);
    document.getElementById('skmht-sert-jenis').value = sert.jenis || 'SHM';
    document.getElementById('skmht-sert-nomor').value = sert.nomor || '';
    document.getElementById('skmht-sert-kelurahan').value = sert.kelurahan || '';
    document.getElementById('skmht-status').value = s.status;
    document.getElementById('skmht-catatan').value = s.catatan;
  } else {
    document.getElementById('skmht-modal-title').textContent = 'Tambah SKMHT Bank';
    document.getElementById('skmht-no-berkas').value = Store.peekNextNoBerkas(STATE.data, 'SKMHT');
    document.getElementById('skmht-tgl-terbit').value = todayISO();
    document.getElementById('skmht-status').value = 'Berjalan (Notaris)';
  }
  syncSkmhtFormPreviews();
  openModal('skmht-form-modal');
}

function handleSkmhtFormSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('skmht-submit-btn');
  const editId = document.getElementById('skmht-edit-id').value;
  const namaBank = document.getElementById('skmht-bank').value.trim();
  const namaDebitur = document.getElementById('skmht-debitur').value.trim();
  if (!namaBank || !namaDebitur) return;

  withButtonLoading(btn, 'Menyimpan...', async () => {
    await new Promise((r) => setTimeout(r, 280));
    const tanggalTerbit = document.getElementById('skmht-tgl-terbit').value || todayISO();
    const sertifikat = readSkmhtSertifikat();
    const payload = {
      namaBank,
      namaDebitur,
      noHp: document.getElementById('skmht-hp').value.trim(),
      tanggalTerbit,
      sertifikat,
      lokasiObjek: formatSertifikat(sertifikat),
      status: document.getElementById('skmht-status').value,
      catatan: document.getElementById('skmht-catatan').value.trim()
    };

    if (editId) {
      const s = getSkmhtById(editId);
      if (s) {
        const terbitChanged = s.tanggalTerbit !== tanggalTerbit;
        Object.assign(s, payload);
        if (terbitChanged && (!s.riwayatPerpanjangan || s.riwayatPerpanjangan.length === 0)) {
          s.tanggalTenggat = addMonthsISO(tanggalTerbit, 3);
        }
      }
      persistSlices(['skmht'], 'Data SKMHT diperbarui.');
      if (STATE.activeSkmhtId === editId) refreshSkmhtDetailModal();
    } else {
      const noBerkas = Store.consumeNextNoBerkas(STATE.data, 'SKMHT');
      if (!Array.isArray(STATE.data.skmht)) STATE.data.skmht = [];
      STATE.data.skmht.unshift({
        id: makeId('skmht'),
        noBerkas,
        ...payload,
        tanggalTenggat: addMonthsISO(tanggalTerbit, 3),
        berkas: createDefaultSkmhtBerkas(),
        riwayatPerpanjangan: []
      });
      persistSlices(['skmht'], `SKMHT ${noBerkas} tersimpan (tenggat otomatis +3 bulan).`);
    }
    closeModal('skmht-form-modal');
    renderCurrentView();
  });
}

function confirmExtendSkmht(id) {
  const s = getSkmhtById(id);
  if (!s) return;
  const days = daysUntilISO(s.tanggalTenggat);
  if (days > 10) {
    showToast('Perpanjangan tenggat hanya tersedia mulai 10 hari sebelum tanggal tenggat (H-10).', 'warning');
    return;
  }
  const baseDate = days < 0 ? todayISO() : s.tanggalTenggat;
  const newDeadline = addMonthsISO(baseDate, 3);
  askConfirm(
    'Perpanjang Tenggat SKMHT (+3 Bulan)',
    `Apakah Anda yakin ingin memperpanjang tenggat SKMHT "${s.namaDebitur}" (${s.namaBank}) dari ${formatDate(s.tanggalTenggat)} menjadi ${formatDate(newDeadline)}?`,
    () => {
      if (!Array.isArray(s.riwayatPerpanjangan)) s.riwayatPerpanjangan = [];
      s.riwayatPerpanjangan.push({
        tanggalPerpanjang: todayISO(),
        tenggatLama: s.tanggalTenggat,
        tenggatBaru: newDeadline
      });
      s.tanggalTenggat = newDeadline;
      persistSlices(['skmht'], `Tenggat SKMHT diperpanjang hingga ${formatDate(newDeadline)}.`);
      if (STATE.activeSkmhtId === id) refreshSkmhtDetailModal();
      renderCurrentView();
    },
    'Ya, Perpanjang',
    'btn-success'
  );
}

function openSkmhtDetailModal(id) {
  if (!getSkmhtById(id)) return;
  STATE.activeSkmhtId = id;
  refreshSkmhtDetailModal();
  openModal('skmht-detail-modal');
}

function refreshSkmhtDetailModal() {
  const s = getSkmhtById(STATE.activeSkmhtId);
  if (!s) return;
  const days = daysUntilISO(s.tanggalTenggat);
  const done = s.status === 'APHT Selesai';
  const canExtend = !done && days <= 10;

  document.getElementById('skmht-detail-no').textContent = s.noBerkas;
  document.getElementById('skmht-detail-bank').textContent = s.namaBank;
  document.getElementById('skmht-detail-status').textContent = s.status;
  document.getElementById('skmht-detail-title').textContent = s.namaDebitur;
  document.getElementById('skmht-detail-meta').textContent = `${s.lokasiObjek || '-'} • Telp/PIC: ${s.noHp || '-'} • Terbit: ${formatDate(s.tanggalTerbit)}`;

  let boxCls = '';
  let boxText = `Tenggat: ${formatDate(s.tanggalTenggat)} (${days} hari lagi). Perpanjangan terbuka mulai H-10.`;
  if (done) { boxCls = 'done'; boxText = `APHT Selesai. Tenggat sebelumnya: ${formatDate(s.tanggalTenggat)}.`; }
  else if (days < 0) { boxCls = 'urgent'; boxText = `SUDAH LEWAT TENGGAT ${Math.abs(days)} hari (${formatDate(s.tanggalTenggat)})!`; }
  else if (days === 0) { boxCls = 'urgent'; boxText = `JATUH TEMPO HARI INI (${formatDate(s.tanggalTenggat)})!`; }
  else if (days <= 10) { boxCls = 'warning'; boxText = `PERINGATAN H-${days}: Jatuh tempo pada ${formatDate(s.tanggalTenggat)}. Perpanjangan (+3 bulan) tersedia.`; }

  const checklistHTML = s.berkas.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-skmht-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title">
          <span>${esc(item.label)}</span>
          <span class="pihak-tag ${item.pihak === 'PPAT' ? 'ppat' : 'notaris'}">${esc(item.pihak || 'Notaris')}</span>
        </div>
        <input type="text" class="check-note-input" data-skmht-note="${idx}" placeholder="Catatan..." value="${esc(item.catatan || '')}" />
      </div>
    </div>
  `).join('');

  const historyHTML = (s.riwayatPerpanjangan || []).length
    ? `<div class="termin-list">${s.riwayatPerpanjangan.map((h) => `<div class="termin-item"><div><strong>Diperpanjang ke ${formatDate(h.tenggatBaru)}</strong><span>Dari ${formatDate(h.tenggatLama)} • Dicatat ${formatDate(h.tanggalPerpanjang)}</span></div></div>`).join('')}</div>`
    : '<p class="muted-text">Belum pernah diperpanjang.</p>';

  const body = document.getElementById('skmht-detail-body');
  body.innerHTML = `
    <div class="skmht-deadline-box ${boxCls}">
      <strong>${boxText}</strong>
      ${canExtend ? `<button type="button" class="btn btn-success btn-sm" id="btn-detail-extend-skmht">Perpanjang Tenggat (+3 Bulan)</button>` : ''}
    </div>

    <div class="form-grid-2" style="margin-bottom:14px;">
      <div class="form-group" style="margin-bottom:0;">
        <label for="skmht-detail-status-sel">Ubah Status SKMHT</label>
        <select id="skmht-detail-status-sel">
          <option value="Berjalan (Notaris)" ${s.status === 'Berjalan (Notaris)' ? 'selected' : ''}>Berjalan (Notaris)</option>
          <option value="Proses Akta APHT (PPAT)" ${s.status === 'Proses Akta APHT (PPAT)' ? 'selected' : ''}>Proses Akta APHT (PPAT)</option>
          <option value="APHT Selesai" ${s.status === 'APHT Selesai' ? 'selected' : ''}>APHT Selesai</option>
        </select>
      </div>
    </div>

    <div class="section-heading-sm">Berkas yang Disiapkan (SKMHT di Notaris • Akta APHT di PPAT)</div>
    <div class="checklist-grid">${checklistHTML}</div>

    <div class="section-heading-sm mt-20">Riwayat Perpanjangan Tenggat</div>
    ${historyHTML}
  `;

  const extBtn = document.getElementById('btn-detail-extend-skmht');
  if (extBtn) extBtn.addEventListener('click', () => confirmExtendSkmht(s.id));

  document.getElementById('skmht-detail-status-sel').addEventListener('change', (e) => {
    s.status = e.target.value;
    persistSlices(['skmht'], `Status SKMHT diubah menjadi ${s.status}.`);
    refreshSkmhtDetailModal();
    renderCurrentView();
  });

  body.querySelectorAll('[data-skmht-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      s.berkas[Number(e.target.dataset.skmhtCheck)].checked = e.target.checked;
      persistSlices(['skmht']);
      refreshSkmhtDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-skmht-note]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      s.berkas[Number(e.target.dataset.skmhtNote)].catatan = e.target.value.trim();
      persistSlices(['skmht'], 'Catatan SKMHT tersimpan.');
    });
  });
}

/* ========================
   PPAT FORM & DETAIL MODALS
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
  document.getElementById('ppat-sert-custom-wrap').classList.toggle('hidden', sert.jenis !== 'Lainnya');
  const nomorInput = document.getElementById('ppat-sert-nomor');
  nomorInput.placeholder = sert.jenis === 'NIB' ? 'Contoh: 10.02.01.03.00456 (NIB Elektronik)' : 'Contoh: 023211';
  document.getElementById('ppat-sert-preview').textContent = formatSertifikat(sert) || '-';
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
    document.getElementById('ppat-no-berkas').value = Store.peekNextNoBerkas(STATE.data, 'PPAT');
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
          <label class="file-upload-label">${item.fileName ? 'Ganti File' : 'Lampirkan File'}<input type="file" data-draft-file="${idx}" accept="image/*,.pdf" /></label>
          ${item.fileName ? `<span class="file-pill">${esc(item.fileName)}</span>` : ''}
        </div>
      </div>
    </div>
  `).join('');
  box.querySelectorAll('[data-draft-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      STATE.draftMasukAttachments[Number(e.target.dataset.draftCheck)].checked = e.target.checked;
      e.target.closest('.check-item').classList.toggle('checked', e.target.checked);
    });
  });
  box.querySelectorAll('[data-draft-file]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const res = await Store.compressImageFile(file);
      const i = Number(e.target.dataset.draftFile);
      STATE.draftMasukAttachments[i].fileName = res.fileName;
      STATE.draftMasukAttachments[i].fileData = res.fileData;
      STATE.draftMasukAttachments[i].checked = true;
      renderFormLampiranList();
    });
  });
}

function handlePpatFormSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('ppat-submit-btn');
  const editId = document.getElementById('ppat-edit-id').value;
  const namaClient = document.getElementById('ppat-nama-client').value.trim();
  if (!namaClient) return;

  withButtonLoading(btn, 'Menyimpan...', async () => {
    await new Promise((r) => setTimeout(r, 260));
    const sertifikat = readSertifikatFromForm();
    const payload = {
      namaClient,
      keperluan: document.getElementById('ppat-keperluan').value,
      noHp: document.getElementById('ppat-no-hp').value.trim(),
      tanggalMasuk: document.getElementById('ppat-tanggal-masuk').value || todayISO(),
      sertifikat,
      lokasiObjek: formatSertifikat(sertifikat),
      catatanAwal: document.getElementById('ppat-catatan').value.trim()
    };
    if (editId) {
      const rec = getRecordById(editId);
      if (rec) {
        Object.assign(rec, payload);
        rec.berkasMasuk = STATE.draftMasukAttachments.map((x) => ({ ...x }));
        persistSlices([stageToSlice(rec.tahap)], 'Informasi berkas diperbarui.');
        if (STATE.activeDetailId === rec.id) refreshDetailModal();
      }
    } else {
      const noBerkas = Store.consumeNextNoBerkas(STATE.data, 'PPAT');
      STATE.data.ppat.unshift({
        id: makeId('ppat'), noBerkas, ...payload, tahap: 'masuk',
        berkasMasuk: STATE.draftMasukAttachments.map((x) => ({ ...x })),
        berkasSiap: createDefaultSiapItems(), proses: createDefaultProses(), pembayaran: createDefaultPembayaran()
      });
      persistSlices(['ppat_masuk', 'pembayaran'], `Berkas ${noBerkas} tersimpan (klik Simpan untuk push).`);
      if (STATE.jenis !== 'PPAT') { STATE.jenis = 'PPAT'; STATE.view = 'masuk'; }
    }
    closeModal('ppat-form-modal');
    renderCurrentView();
  });
}

function openDetailModal(id, tab = null) {
  const rec = getRecordById(id);
  if (!rec) return;
  STATE.activeDetailId = id;
  STATE.activeDetailTab = tab || (rec.tahap === 'selesai' ? 'status-berkas' : rec.tahap);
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
  document.getElementById('detail-client-meta').textContent = `${rec.lokasiObjek || '-'} • Telp: ${rec.noHp || '-'} • Masuk: ${formatDate(rec.tanggalMasuk)}`;

  document.querySelectorAll('.detail-tab').forEach((t) => t.classList.toggle('active', t.dataset.detailTab === STATE.activeDetailTab));
  const body = document.getElementById('detail-tab-body');
  if (STATE.activeDetailTab === 'masuk') body.innerHTML = renderDetailMasukHTML(rec);
  else if (STATE.activeDetailTab === 'siap') body.innerHTML = renderDetailSiapHTML(rec);
  else if (STATE.activeDetailTab === 'diproses') body.innerHTML = renderDetailProsesHTML(rec);
  else if (STATE.activeDetailTab === 'status-berkas') body.innerHTML = renderDetailStatusBerkasHTML(rec);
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
        <div class="check-item-title"><span>${esc(item.label)}</span>${idx >= 4 ? `<button type="button" class="icon-btn" style="width:24px;height:24px;" data-masuk-remove="${idx}">×</button>` : ''}</div>
        <div class="check-item-meta">
          <label class="file-upload-label">${item.fileName ? 'Ganti File' : 'Lampirkan File/Foto'}<input type="file" data-masuk-file="${idx}" accept="image/*,.pdf" /></label>
          ${item.fileName ? `<span class="file-pill">${esc(item.fileName)}</span>` : ''}
          ${item.fileData ? `<img src="${esc(item.fileData)}" alt="${esc(item.label)}" class="attach-thumb" data-preview-img="${esc(item.fileData)}" />` : ''}
        </div>
        <input type="text" class="check-note-input" data-masuk-note="${idx}" placeholder="Catatan..." value="${esc(item.catatan || '')}" />
      </div>
    </div>
  `).join('');

  return `
    ${rec.tahap === 'masuk' ? (allComplete
      ? `<div class="ready-callout"><span>Semua lampiran client lengkap (${stat.done}/${stat.total}).</span><button type="button" class="btn btn-success btn-sm" id="btn-confirm-masuk-detail">Konfirmasi → Berkas Siap</button></div>`
      : `<div class="pending-callout"><span>Lengkapi dulu berkas client (${stat.done}/${stat.total}). Kurang: <strong>${esc(missing.join(', '))}</strong></span><button type="button" class="btn btn-outline btn-sm" disabled>Konfirmasi → Berkas Siap</button></div>`) : ''}
    <div class="checklist-grid">${items}</div>
    <div class="inline-add-bar"><input type="text" id="new-masuk-item-label" placeholder="Tambah dokumen lain..." /><button type="button" class="btn btn-outline btn-sm" id="btn-add-masuk-item">+ Tambah</button></div>
  `;
}

function renderDetailSiapHTML(rec) {
  const stat = countChecked(rec.berkasSiap);
  const allComplete = stat.done === stat.total && stat.total > 0;
  const clientDocsHTML = rec.berkasMasuk.map((m) => `<span class="client-doc-chip ${m.checked ? 'ok' : 'missing'}">${m.checked ? '✓' : '○'} ${esc(m.label)}</span>`).join('');
  const items = rec.berkasSiap.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-siap-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title"><span>${esc(item.label)}</span><span class="instansi-tag ${instansiTagClass(item.instansi)}">${esc(item.instansi || 'BPN')}</span></div>
        <div class="check-item-meta"><input type="date" data-siap-date="${idx}" value="${esc(item.tanggal || '')}" style="width:auto;padding:5px 9px;font-size:12.5px;" /></div>
        <input type="text" class="check-note-input" data-siap-note="${idx}" placeholder="Catatan..." value="${esc(item.catatan || '')}" />
      </div>
    </div>
  `).join('');

  return `
    <div class="client-docs-box"><div class="client-docs-title">Lampiran dari Client</div><div class="client-docs-list">${clientDocsHTML}</div></div>
    ${rec.tahap === 'siap' ? `<div class="ready-callout" style="${allComplete ? '' : 'background:var(--blue-bg);border-color:var(--border-strong);color:var(--blue);'}"><span>${allComplete ? 'Semua berkas lengkap.' : 'PBB/BPHTB (Dispenda) & PPh (KPP) juga bisa dicentang di Sedang Diproses.'}</span><button type="button" class="btn ${allComplete ? 'btn-success' : 'btn-primary'} btn-sm" data-move-stage="diproses">Kirim ke Sedang Diproses →</button></div>` : ''}
    <div class="checklist-grid">${items}</div>
  `;
}

function renderDetailProsesHTML(rec) {
  const siapStat = countChecked(rec.berkasSiap);
  const docsChecklistHTML = rec.berkasSiap.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}" style="padding:10px 12px;">
      <input type="checkbox" data-siap-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content"><div class="check-item-title"><span>${esc(item.label)}</span><span class="instansi-tag ${instansiTagClass(item.instansi)}">${esc(item.instansi || 'BPN')}</span></div></div>
    </div>
  `).join('');

  const boxes = PROCESS_STEPS.map((step, idx) => {
    const data = rec.proses[step.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
    return `
      <div class="step-box status-${esc(data.status)}">
        <div class="step-box-head"><div class="step-box-title"><span class="step-num">${idx + 1}</span><span>${step.label}</span></div><span class="badge ${data.status === 'selesai' ? 'badge-lunas' : data.status === 'proses' ? 'badge-diproses' : 'badge-neutral'}">${processStatusLabel(data.status)}</span></div>
        <div class="form-group" style="margin-bottom:0;"><label>Status</label><select data-proses-status="${step.key}"><option value="menunggu" ${data.status === 'menunggu' ? 'selected' : ''}>Menunggu</option><option value="proses" ${data.status === 'proses' ? 'selected' : ''}>Sedang Diproses</option><option value="selesai" ${data.status === 'selesai' ? 'selected' : ''}>Selesai</option></select></div>
        <div class="form-group" style="margin-bottom:0;"><label>Tanggal Update</label><input type="date" data-proses-date="${step.key}" value="${esc(data.updatedAt || '')}" /></div>
        <div class="form-group" style="margin-bottom:0;"><label>Keterangan / Catatan</label><textarea rows="3" data-proses-note="${step.key}" placeholder="Catatan di ${step.label}...">${esc(data.catatan || '')}</textarea></div>
      </div>
    `;
  }).join('');

  return `
    <div class="proses-docs-panel"><h5>Checklist Berkas Sudah Siap (${siapStat.done}/${siapStat.total})</h5><p class="proses-docs-sub">Centang berkas saat diurus di Dispenda / KPP sebelum diantar ke BPN.</p><div class="checklist-grid">${docsChecklistHTML}</div></div>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;"><h4>Tahapan Proses Instansi</h4><button type="button" class="btn btn-primary btn-sm" id="btn-save-proses"><span class="btn-spinner hidden"></span><span class="btn-label">Simpan Catatan</span></button></div>
    <div class="process-steps-grid">${boxes}</div>
  `;
}

function renderDetailStatusBerkasHTML(rec) {
  const pay = computePayment(rec);
  const payBadge = paymentBadgeInfo(pay.status);
  const docRows = rec.berkasMasuk.map((m) => `<span class="client-doc-chip ${m.checked ? 'ok' : 'missing'}">${m.checked ? '✓' : '○'} ${esc(m.label)}</span>`).join('')
    + rec.berkasSiap.map((m) => `<span class="client-doc-chip ${m.checked ? 'ok' : 'missing'}">${m.checked ? '✓' : '○'} ${esc(m.label)}</span>`).join('');
  const stepRows = PROCESS_STEPS.map((s) => {
    const d = rec.proses[s.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
    return `<tr><td><strong>${s.label}</strong></td><td><span class="badge ${d.status === 'selesai' ? 'badge-lunas' : d.status === 'proses' ? 'badge-diproses' : 'badge-neutral'}">${processStatusLabel(d.status)}</span></td><td>${formatDate(d.updatedAt)}</td><td class="muted-text">${esc(d.catatan || '-')}</td></tr>`;
  }).join('');
  const payHistory = pay.riwayat.length
    ? pay.riwayat.map((t) => `<div class="termin-item"><div><strong>${formatRupiah(t.jumlah)} (${esc(t.metode || 'Tunai')})</strong><span>${formatDate(t.tanggal)} • ${esc(t.catatan || 'Pembayaran')}</span></div></div>`).join('')
    : '<p class="muted-text">Belum ada pembayaran.</p>';

  return `
    <div class="client-docs-box"><div class="client-docs-title">Data &amp; Dokumen yang Diperlukan</div><div class="client-docs-list">${docRows}</div></div>
    <div class="panel" style="margin-bottom:16px;"><div class="panel-header"><h3>Status Proses Instansi</h3></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Instansi</th><th>Status</th><th>Tanggal</th><th>Catatan</th></tr></thead><tbody>${stepRows}</tbody></table></div></div>
    <div class="panel">
      <div class="panel-header"><h3>Informasi Pembayaran</h3><span class="badge ${payBadge.cls}">${payBadge.label}</span></div>
      <div class="panel-body">
        <div class="payment-summary-grid">
          <div class="pay-box"><div class="pay-label">Total Biaya</div><div class="pay-val">${formatRupiah(pay.totalBiaya)}</div></div>
          <div class="pay-box ${pay.status === 'lunas' ? 'done-box' : 'paid-box'}"><div class="pay-label">Total Sudah Dibayarkan</div><div class="pay-val">${formatRupiah(pay.totalDibayar)}</div></div>
          <div class="pay-box ${pay.sisa > 0 ? 'rem-box' : 'done-box'}"><div class="pay-label">Sisa Belum Dibayarkan</div><div class="pay-val">${formatRupiah(pay.sisa)}</div></div>
        </div>
        <div class="section-heading-sm">Riwayat Pembayaran</div>
        <div class="termin-list">${payHistory}</div>
      </div>
    </div>
  `;
}

function renderDetailPembayaranHTML(rec) {
  const pay = computePayment(rec);
  const badge = paymentBadgeInfo(pay.status);
  const riwayatHTML = pay.riwayat.length
    ? pay.riwayat.map((t) => `<div class="termin-item"><div><strong>${formatRupiah(t.jumlah)} <span class="badge badge-neutral" style="margin-left:6px;">${esc(t.metode || 'Tunai')}</span></strong><span>${formatDate(t.tanggal)} • ${esc(t.catatan || 'Pembayaran')}</span></div><button type="button" class="btn btn-danger-outline btn-xs" data-remove-pay="${esc(t.id)}">Hapus</button></div>`).join('')
    : '<p class="muted-text">Belum ada pembayaran yang dicatat.</p>';

  return `
    <div style="margin-bottom:14px;"><h4>Pembayaran <span class="badge ${badge.cls}" style="margin-left:6px;">${badge.label}</span></h4><p class="muted-text">Status otomatis berubah: <strong>Belum Dibayar</strong>, <strong>Sebagian Dibayar</strong>, atau <strong>Lunas</strong> (otomatis hilang dari Daftar Pembayaran saat Lunas).</p></div>
    <div class="payment-summary-grid">
      <div class="pay-box"><div class="pay-label">Total Biaya</div><div class="pay-val">${formatRupiah(pay.totalBiaya)}</div></div>
      <div class="pay-box ${pay.status === 'lunas' ? 'done-box' : 'paid-box'}"><div class="pay-label">Total Sudah Dibayarkan</div><div class="pay-val">${formatRupiah(pay.totalDibayar)}</div></div>
      <div class="pay-box ${pay.sisa > 0 ? 'rem-box' : 'done-box'}"><div class="pay-label">Sisa Belum Dibayarkan</div><div class="pay-val">${formatRupiah(pay.sisa)}</div></div>
    </div>
    <div class="panel" style="margin-bottom:16px;">
      <div class="panel-header"><h3>Total Biaya &amp; Catatan</h3></div>
      <div class="panel-body">
        <div class="form-grid-2">
          <div class="form-group"><label for="pay-total-biaya">Total Biaya (Rp)</label><input id="pay-total-biaya" type="text" inputmode="numeric" class="rupiah-input" value="${formatThousands(pay.totalBiaya)}" placeholder="7.500.000" /></div>
          <div class="form-group"><label for="pay-catatan">Catatan</label><input id="pay-catatan" type="text" value="${esc(rec.pembayaran.catatan || '')}" placeholder="Catatan pembayaran..." /></div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-save-pay-meta"><span class="btn-spinner hidden"></span><span class="btn-label">Simpan Total Biaya</span></button>
      </div>
    </div>
    <div class="panel">
      <div class="panel-header"><h3>Riwayat Pembayaran / Termin</h3></div>
      <div class="panel-body">
        <form id="form-add-payment" class="form-grid-3" style="align-items:end;margin-bottom:14px;">
          <div class="form-group" style="margin-bottom:0;"><label for="add-pay-amount">Jumlah Dibayar (Rp)</label><input id="add-pay-amount" type="text" inputmode="numeric" class="rupiah-input" placeholder="1.000.000" required /></div>
          <div class="form-group" style="margin-bottom:0;"><label for="add-pay-date">Tanggal</label><input id="add-pay-date" type="date" value="${todayISO()}" required /></div>
          <div class="form-group" style="margin-bottom:0;"><label for="add-pay-method">Metode</label><select id="add-pay-method"><option value="Transfer Bank">Transfer Bank</option><option value="Tunai">Tunai</option><option value="QRIS">QRIS</option></select></div>
          <div class="form-group" style="grid-column:span 2;margin-bottom:0;margin-top:10px;"><label for="add-pay-note">Keterangan</label><input id="add-pay-note" type="text" placeholder="DP / Cicilan / Pelunasan" /></div>
          <div style="margin-top:10px;"><button type="submit" id="btn-submit-add-pay" class="btn btn-primary btn-sm btn-block"><span class="btn-spinner hidden"></span><span class="btn-label">+ Catat Pembayaran</span></button></div>
        </form>
        <div class="termin-list">${riwayatHTML}</div>
      </div>
    </div>
  `;
}

function bindDetailEvents(rec) {
  const body = document.getElementById('detail-tab-body');
  bindRupiahInputs(body);

  body.querySelectorAll('[data-move-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.moveStage;
      const oldSlice = stageToSlice(rec.tahap);
      rec.tahap = target;
      STATE.activeDetailTab = target;
      persistSlices(oldSlice === stageToSlice(target) ? [oldSlice] : [oldSlice, stageToSlice(target)], `Dipindahkan ke ${stageBadgeInfo(target).label}.`);
      refreshDetailModal();
      renderCurrentView();
    });
  });

  const confirmMasukBtn = document.getElementById('btn-confirm-masuk-detail');
  if (confirmMasukBtn) confirmMasukBtn.addEventListener('click', () => moveMasukToSiap(rec));

  body.querySelectorAll('[data-masuk-check]').forEach((cb) => cb.addEventListener('change', (e) => { rec.berkasMasuk[Number(e.target.dataset.masukCheck)].checked = e.target.checked; persistSlices([stageToSlice(rec.tahap)]); refreshDetailModal(); renderCurrentView(); }));
  body.querySelectorAll('[data-masuk-note]').forEach((inp) => inp.addEventListener('change', (e) => { rec.berkasMasuk[Number(e.target.dataset.masukNote)].catatan = e.target.value.trim(); persistSlices([stageToSlice(rec.tahap)], 'Catatan tersimpan.'); }));
  body.querySelectorAll('[data-masuk-file]').forEach((inp) => inp.addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; const res = await Store.compressImageFile(f); const i = Number(e.target.dataset.masukFile); rec.berkasMasuk[i].fileName = res.fileName; rec.berkasMasuk[i].fileData = res.fileData; rec.berkasMasuk[i].checked = true; persistSlices([stageToSlice(rec.tahap)], 'Lampiran tersimpan.'); refreshDetailModal(); renderCurrentView(); }));
  body.querySelectorAll('[data-masuk-remove]').forEach((btn) => btn.addEventListener('click', () => { rec.berkasMasuk.splice(Number(btn.dataset.masukRemove), 1); persistSlices([stageToSlice(rec.tahap)], 'Item dihapus.'); refreshDetailModal(); renderCurrentView(); }));
  body.querySelectorAll('[data-preview-img]').forEach((img) => img.addEventListener('click', () => { const w = window.open('', '_blank', 'noopener'); if (w) { const p = w.document.createElement('img'); p.src = img.dataset.previewImg; p.style.cssText = 'max-width:100%;display:block;margin:24px auto;'; w.document.body.style.background = '#0f172a'; w.document.body.appendChild(p); } }));
  const addMasukBtn = document.getElementById('btn-add-masuk-item');
  if (addMasukBtn) addMasukBtn.addEventListener('click', () => { const label = document.getElementById('new-masuk-item-label').value.trim(); if (!label) return; rec.berkasMasuk.push({ id: makeId('m'), label, checked: false, fileName: '', fileData: '', catatan: '' }); persistSlices([stageToSlice(rec.tahap)], 'Dokumen ditambahkan.'); refreshDetailModal(); renderCurrentView(); });

  body.querySelectorAll('[data-siap-check]').forEach((cb) => cb.addEventListener('change', (e) => { const i = Number(e.target.dataset.siapCheck); rec.berkasSiap[i].checked = e.target.checked; if (e.target.checked && !rec.berkasSiap[i].tanggal) rec.berkasSiap[i].tanggal = todayISO(); persistSlices([stageToSlice(rec.tahap)]); refreshDetailModal(); renderCurrentView(); }));
  body.querySelectorAll('[data-siap-date]').forEach((inp) => inp.addEventListener('change', (e) => { rec.berkasSiap[Number(e.target.dataset.siapDate)].tanggal = e.target.value; persistSlices([stageToSlice(rec.tahap)]); }));
  body.querySelectorAll('[data-siap-note]').forEach((inp) => inp.addEventListener('change', (e) => { rec.berkasSiap[Number(e.target.dataset.siapNote)].catatan = e.target.value.trim(); persistSlices([stageToSlice(rec.tahap)], 'Catatan tersimpan.'); }));

  const saveProsesBtn = document.getElementById('btn-save-proses');
  if (saveProsesBtn) saveProsesBtn.addEventListener('click', async () => {
    await withButtonLoading(saveProsesBtn, 'Menyimpan...', async () => {
      await new Promise((r) => setTimeout(r, 220));
      for (const s of PROCESS_STEPS) {
        rec.proses[s.key] = { ...rec.proses[s.key], updatedAt: body.querySelector(`[data-proses-date="${s.key}"]`).value || rec.proses[s.key].updatedAt || todayISO(), catatan: body.querySelector(`[data-proses-note="${s.key}"]`).value.trim() };
      }
      persistSlices([stageToSlice(rec.tahap)], 'Catatan & tanggal tersimpan.');
    });
    refreshDetailModal();
    renderCurrentView();
  });

  body.querySelectorAll('[data-proses-status]').forEach((sel) => sel.addEventListener('change', (e) => handleProcessStatusChange(rec, e.target.dataset.prosesStatus, e.target.value, e.target)));
  body.querySelectorAll('[data-proses-date]').forEach((inp) => inp.addEventListener('change', (e) => { rec.proses[e.target.dataset.prosesDate].updatedAt = e.target.value; persistSlices([stageToSlice(rec.tahap)]); }));
  body.querySelectorAll('[data-proses-note]').forEach((ta) => ta.addEventListener('change', (e) => { rec.proses[e.target.dataset.prosesNote].catatan = e.target.value.trim(); persistSlices([stageToSlice(rec.tahap)], 'Catatan tersimpan.'); renderCurrentView(); }));

  const savePayBtn = document.getElementById('btn-save-pay-meta');
  if (savePayBtn) savePayBtn.addEventListener('click', () => {
    const nextBiaya = parseRupiahInput(document.getElementById('pay-total-biaya').value);
    const nextNote = document.getElementById('pay-catatan').value.trim();
    const prevStatus = computePayment(rec).status;
    const preview = computePayment({ pembayaran: { ...rec.pembayaran, totalBiaya: nextBiaya } });

    const applySave = async () => {
      await withButtonLoading(savePayBtn, 'Menyimpan...', async () => {
        await new Promise((r) => setTimeout(r, 220));
        rec.pembayaran.totalBiaya = nextBiaya;
        rec.pembayaran.catatan = nextNote;
        rec.pembayaran.status = preview.status;
        rec.pembayaran.tanggalLunas = preview.status === 'lunas' ? (rec.pembayaran.tanggalLunas || todayISO()) : '';
        persistSlices(['pembayaran'], preview.status === 'lunas' ? 'Total biaya tersimpan. Berkas Lunas & pindah ke Status Berkas.' : 'Total biaya tersimpan.');
      });
      if (preview.status === 'lunas') STATE.activeDetailTab = 'status-berkas';
      refreshDetailModal();
      renderCurrentView();
    };
    if (preview.status !== prevStatus) {
      askConfirm('Konfirmasi Perubahan Status', `Apakah Anda yakin? Status "${rec.namaClient}" akan berubah menjadi ${paymentBadgeInfo(preview.status).label}.`, applySave, 'Ya, Simpan', 'btn-primary');
    } else applySave();
  });

  const addPayForm = document.getElementById('form-add-payment');
  if (addPayForm) addPayForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const jumlah = parseRupiahInput(document.getElementById('add-pay-amount').value);
    if (jumlah <= 0) { showToast('Masukkan jumlah dibayar yang valid.', 'warning'); return; }
    const tanggal = document.getElementById('add-pay-date').value || todayISO();
    const metode = document.getElementById('add-pay-method').value;
    const catatan = document.getElementById('add-pay-note').value.trim();
    const totalBiaya = parseRupiahInput(document.getElementById('pay-total-biaya').value) || rec.pembayaran.totalBiaya || 0;
    const prevStatus = computePayment(rec).status;
    const preview = computePayment({ pembayaran: { ...rec.pembayaran, totalBiaya, riwayat: [...rec.pembayaran.riwayat, { jumlah }] } });

    const applyAdd = async () => {
      const btn = document.getElementById('btn-submit-add-pay');
      await withButtonLoading(btn, 'Mencatat...', async () => {
        await new Promise((r) => setTimeout(r, 240));
        rec.pembayaran.totalBiaya = totalBiaya;
        rec.pembayaran.riwayat.push({ id: makeId('pay'), tanggal, jumlah, metode, catatan });
        const updated = computePayment(rec);
        rec.pembayaran.totalDibayar = updated.totalDibayar;
        rec.pembayaran.status = updated.status;
        rec.pembayaran.tanggalLunas = updated.status === 'lunas' ? tanggal : '';
        persistSlices(['pembayaran'], updated.status === 'lunas' ? `Pembayaran ${formatRupiah(jumlah)} tercatat. Status Lunas (otomatis pindah ke Status Berkas).` : `Pembayaran ${formatRupiah(jumlah)} tercatat.`);
      });
      if (preview.status === 'lunas') STATE.activeDetailTab = 'status-berkas';
      refreshDetailModal();
      renderCurrentView();
    };
    if (preview.status !== prevStatus) {
      askConfirm('Konfirmasi Pembayaran', `Apakah Anda yakin ingin mencatat ${formatRupiah(jumlah)}? Status otomatis berubah menjadi ${paymentBadgeInfo(preview.status).label}.`, applyAdd, 'Ya, Catat', 'btn-primary');
    } else applyAdd();
  });

  body.querySelectorAll('[data-remove-pay]').forEach((btn) => btn.addEventListener('click', () => {
    const targetPay = rec.pembayaran.riwayat.find((x) => x.id === btn.dataset.removePay);
    if (!targetPay) return;
    const nextRiwayat = rec.pembayaran.riwayat.filter((x) => x.id !== btn.dataset.removePay);
    const preview = computePayment({ pembayaran: { ...rec.pembayaran, riwayat: nextRiwayat } });
    askConfirm('Hapus Riwayat Pembayaran', `Apakah Anda yakin ingin menghapus ${formatRupiah(targetPay.jumlah)}? Status menjadi ${paymentBadgeInfo(preview.status).label}.`, () => {
      rec.pembayaran.riwayat = nextRiwayat;
      rec.pembayaran.totalDibayar = preview.totalDibayar;
      rec.pembayaran.status = preview.status;
      if (preview.status !== 'lunas') rec.pembayaran.tanggalLunas = '';
      persistSlices(['pembayaran'], 'Riwayat pembayaran dihapus.');
      refreshDetailModal();
      renderCurrentView();
    }, 'Ya, Hapus');
  }));
}

/* ========================
   TAMBAH PEMBAYARAN & NOTARIS MODALS
   ======================== */
function openPembayaranAddModal() {
  const form = document.getElementById('pembayaran-add-form');
  form.reset();
  document.getElementById('pay-no-berkas-list').innerHTML = STATE.data.ppat.map((r) => `<option value="${esc(r.noBerkas)}">${esc(r.namaClient)} — ${esc(r.lokasiObjek || r.keperluan)}</option>`).join('');
  document.getElementById('pay-add-tanggal').value = todayISO();
  syncPembayaranLookupFields();
  bindRupiahInputs(form);
  openModal('pembayaran-add-modal');
}

function syncPembayaranLookupFields() {
  const rawId = document.getElementById('pay-add-no-berkas').value.trim();
  const match = rawId ? STATE.data.ppat.find((r) => r.noBerkas.toLowerCase() === rawId.toLowerCase()) : null;
  document.getElementById('pay-add-nama').value = match ? match.namaClient : '';
  document.getElementById('pay-add-keperluan').value = match ? match.keperluan : '';
  document.getElementById('pay-add-shm').value = match ? (match.lokasiObjek || '-') : '';
  document.getElementById('pay-add-hp').value = match ? (match.noHp || '-') : '';
  if (match && computePayment(match).totalBiaya > 0) document.getElementById('pay-add-total-biaya').value = formatThousands(computePayment(match).totalBiaya);
  const statusEl = document.getElementById('pay-add-lookup-status');
  statusEl.textContent = match ? `Data ditemukan: ${match.namaClient}.` : (rawId ? 'No. Berkas tidak ditemukan.' : 'Pilih No. Berkas untuk mengisi data otomatis.');
  statusEl.style.color = match ? 'var(--green)' : (rawId ? 'var(--amber)' : 'var(--text-muted)');
}

function handlePembayaranAddSubmit(e) {
  e.preventDefault();
  const rawId = document.getElementById('pay-add-no-berkas').value.trim();
  const rec = rawId ? STATE.data.ppat.find((r) => r.noBerkas.toLowerCase() === rawId.toLowerCase()) : null;
  if (!rec) { showToast('Pilih No. Berkas yang valid terlebih dahulu.', 'warning'); return; }
  const totalBiaya = parseRupiahInput(document.getElementById('pay-add-total-biaya').value) || computePayment(rec).totalBiaya;
  const dibayar = parseRupiahInput(document.getElementById('pay-add-dibayar').value);
  const metode = document.getElementById('pay-add-metode').value;
  const tanggal = document.getElementById('pay-add-tanggal').value || todayISO();
  const catatan = document.getElementById('pay-add-catatan').value.trim() || 'Pembayaran';
  const nextRiwayat = dibayar > 0 ? [...rec.pembayaran.riwayat, { id: makeId('pay'), tanggal, jumlah: dibayar, metode, catatan }] : [...rec.pembayaran.riwayat];
  const nextCalc = computePayment({ pembayaran: { ...rec.pembayaran, totalBiaya, riwayat: nextRiwayat } });

  askConfirm('Simpan Data Pembayaran', `Apakah Anda yakin menyimpan pembayaran "${rec.namaClient}"? Status otomatis: ${paymentBadgeInfo(nextCalc.status).label}.`, async () => {
    const btn = document.getElementById('pay-add-submit-btn');
    await withButtonLoading(btn, 'Menyimpan...', async () => {
      await new Promise((r) => setTimeout(r, 240));
      rec.pembayaran.totalBiaya = totalBiaya;
      rec.pembayaran.riwayat = nextRiwayat;
      rec.pembayaran.totalDibayar = nextCalc.totalDibayar;
      rec.pembayaran.status = nextCalc.status;
      rec.pembayaran.tanggalLunas = nextCalc.status === 'lunas' ? tanggal : '';
      persistSlices(['pembayaran'], `Pembayaran "${rec.namaClient}" tersimpan.`);
    });
    closeModal('pembayaran-add-modal');
    renderCurrentView();
  }, 'Ya, Simpan', 'btn-primary');
}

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
  const btn = document.getElementById('notaris-submit-btn');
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
  withButtonLoading(btn, 'Menyimpan...', async () => {
    await new Promise((r) => setTimeout(r, 240));
    if (editId) {
      const rec = getNotarisById(editId);
      if (rec) Object.assign(rec, payload);
      persistSlices(['notaris'], 'Akta Notaris diperbarui.');
    } else {
      const noBerkas = Store.consumeNextNoBerkas(STATE.data, 'NOT');
      STATE.data.notaris.unshift({ id: makeId('not'), noBerkas, ...payload });
      persistSlices(['notaris'], `Akta ${noBerkas} ditambahkan.`);
    }
    closeModal('notaris-form-modal');
    renderCurrentView();
  });
}

function printRecord(rec) {
  const pay = computePayment(rec);
  document.getElementById('print-area').innerHTML = `
    <div class="print-header"><div><h1>Kantor Notaris &amp; PPAT</h1><p>Status Berkas &amp; Pembayaran (${esc(rec.keperluan)})</p></div><div style="text-align:right;"><strong>${esc(rec.noBerkas)}</strong><br /><span>Dicetak: ${formatDate(todayISO())}</span></div></div>
    <div class="print-section"><h2>Data Client</h2><table class="print-table"><tr><th width="30%">Nama Client</th><td>${esc(rec.namaClient)}</td></tr><tr><th>Keperluan</th><td>${esc(rec.keperluan)}</td></tr><tr><th>No. Telepon</th><td>${esc(rec.noHp || '-')}</td></tr><tr><th>Sertifikat</th><td>${esc(rec.lokasiObjek || '-')}</td></tr></table></div>
    <div class="print-section"><h2>Pembayaran (${paymentBadgeInfo(pay.status).label})</h2><table class="print-table"><tr><th width="30%">Total Biaya</th><td><strong>${formatRupiah(pay.totalBiaya)}</strong></td></tr><tr><th>Sudah Dibayar</th><td>${formatRupiah(pay.totalDibayar)}</td></tr><tr><th>Sisa Belum Dibayar</th><td><strong>${formatRupiah(pay.sisa)}</strong></td></tr></table></div>
  `;
  window.print();
}

/* ========================
   INITIALIZATION
   ======================== */
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  STATE.data = Store.load();
  STATE.backendCfg = BackendSync.loadConfig();
  STATE.pendingDirtySlices = Store.loadDirtyQueue();

  // Pantau aktivitas untuk idle timeout 45 menit (di-throttle ringan)
  let lastTouch = 0;
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'].forEach((evt) => {
    document.addEventListener(evt, () => {
      const now = Date.now();
      if (STATE.user && now - lastTouch > 10000) {
        lastTouch = now;
        touchActivity();
      }
    }, { passive: true });
  });

  if (typeof BroadcastChannel !== 'undefined') {
    STATE.syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    STATE.syncChannel.onmessage = () => {
      STATE.data = Store.load();
      STATE.pendingDirtySlices = Store.loadDirtyQueue();
      updateSaveButtonUI();
      updateSidebarBadges();
      renderSkmhtMarquee();
      if (STATE.user) renderCurrentView();
    };
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && STATE.user) {
      if (getIdleElapsedMs() >= IDLE_TIMEOUT_MS) {
        performLogout({ reason: 'Sesi berakhir otomatis karena tidak ada aktivitas selama 45 menit.', isIdle: true });
        return;
      }
      syncFromRemoteRealtime({ silent: true });
    }
  });

  checkSession();
  renderAuthState();
  bindRupiahInputs(document);
  syncFromRemoteRealtime({ silent: true });

  document.getElementById('login-theme-btn').addEventListener('click', toggleTheme);
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);
  document.getElementById('skmht-marquee-banner').addEventListener('click', () => setView('skmht'));

  // Tombol SAVE utama (pusat Git Push manual)
  document.getElementById('save-sync-btn').addEventListener('click', async () => {
    const btn = document.getElementById('save-sync-btn');
    await withButtonLoading(btn, 'Menyimpan...', async () => {
      const res = await pushPendingToGitHub({ reason: 'manual save' });
      if (res.ok && !res.skipped) showToast('Semua perubahan berhasil disimpan & di-push ke GitHub!', 'success');
      else if (!res.ok && !res.noBackend && !res.busy) showToast(res.error || 'Gagal push ke GitHub.', 'error');
    });
    updateSaveButtonUI();
  });

  function setLoginLoading(loading, text = 'Memeriksa akun...') {
    const btn = document.getElementById('login-submit-btn');
    btn.disabled = loading;
    document.getElementById('login-username').disabled = loading;
    document.getElementById('login-password').disabled = loading;
    btn.querySelector('.btn-spinner').classList.toggle('hidden', !loading);
    btn.querySelector('.btn-label').textContent = loading ? 'Memuat...' : 'Masuk';
    document.getElementById('login-loading-text').textContent = text;
    document.getElementById('login-loading-overlay').classList.toggle('hidden', !loading);
  }

  document.getElementById('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('login-username').value.trim();
    const p = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');
    setLoginLoading(true, 'Memeriksa akun...');
    setTimeout(async () => {
      if (u === AUTH_CREDENTIALS.username && p === AUTH_CREDENTIALS.password) {
        setLoginLoading(true, 'Memuat data terbaru...');
        await syncFromRemoteRealtime({ silent: true });
        STATE.user = { username: u, loginAt: nowISO() };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(STATE.user));
        localStorage.setItem(SESSION_KEY, JSON.stringify(STATE.user));
        touchActivity();
        setLoginLoading(false);
        showToast(`Selamat datang, ${u}.`, 'success');
        renderAuthState();
      } else {
        setLoginLoading(false);
        errEl.textContent = 'Nama notaris atau password tidak sesuai.';
        errEl.classList.remove('hidden');
      }
    }, 550);
  });

  document.getElementById('toggle-password').addEventListener('click', () => {
    const inp = document.getElementById('login-password');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    const pendingMsg = STATE.pendingDirtySlices.size > 0
      ? 'Perubahan yang belum di-push akan otomatis dikirim ke GitHub sebelum keluar. Lanjutkan?'
      : 'Apakah Anda yakin ingin keluar dari aplikasi?';
    askConfirm('Keluar', pendingMsg, () => performLogout({ reason: 'Anda telah keluar.' }), 'Ya, Keluar', 'btn-primary');
  });

  document.querySelectorAll('.jenis-btn').forEach((btn) => btn.addEventListener('click', () => setJenis(btn.dataset.jenis)));
  document.querySelectorAll('.nav-item').forEach((item) => item.addEventListener('click', () => setView(item.dataset.view)));

  document.getElementById('open-sidebar-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').classList.remove('hidden');
  });
  document.getElementById('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  document.getElementById('primary-add-btn').addEventListener('click', () => {
    if (STATE.view === 'skmht') openSkmhtFormModal();
    else if (STATE.jenis === 'NOTARIS') openNotarisFormModal();
    else openPpatFormModal();
  });

  document.querySelectorAll('[data-close-modal]').forEach((el) => el.addEventListener('click', () => closeModal(el.dataset.closeModal)));

  document.getElementById('ppat-form').addEventListener('submit', handlePpatFormSubmit);
  document.getElementById('notaris-form').addEventListener('submit', handleNotarisFormSubmit);
  document.getElementById('skmht-form').addEventListener('submit', handleSkmhtFormSubmit);
  document.getElementById('pembayaran-add-form').addEventListener('submit', handlePembayaranAddSubmit);
  document.getElementById('pay-add-no-berkas').addEventListener('input', syncPembayaranLookupFields);

  ['ppat-sert-jenis', 'ppat-sert-jenis-custom', 'ppat-sert-nomor', 'ppat-sert-kelurahan'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', syncSertifikatPreview);
  });
  ['skmht-tgl-terbit', 'skmht-sert-jenis', 'skmht-sert-nomor', 'skmht-sert-kelurahan'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.tagName === 'SELECT' || el.type === 'date' ? 'change' : 'input', syncSkmhtFormPreviews);
  });

  document.querySelectorAll('.detail-tab').forEach((tab) => tab.addEventListener('click', () => { STATE.activeDetailTab = tab.dataset.detailTab; refreshDetailModal(); }));
  document.getElementById('detail-edit-info-btn').addEventListener('click', () => { if (STATE.activeDetailId) openPpatFormModal(STATE.activeDetailId); });
  document.getElementById('detail-print-btn').addEventListener('click', () => { const rec = getRecordById(STATE.activeDetailId); if (rec) printRecord(rec); });
  document.getElementById('detail-delete-btn').addEventListener('click', () => {
    const rec = getRecordById(STATE.activeDetailId);
    if (!rec) return;
    askConfirm('Hapus Berkas', `Hapus berkas "${rec.namaClient}" secara permanen?`, () => {
      const slice = stageToSlice(rec.tahap);
      STATE.data.ppat = STATE.data.ppat.filter((x) => x.id !== rec.id);
      STATE.activeDetailId = null;
      closeModal('ppat-detail-modal');
      persistSlices([slice, 'pembayaran'], 'Berkas dihapus (klik Simpan untuk push).');
      renderCurrentView();
    });
  });

  document.getElementById('skmht-edit-info-btn').addEventListener('click', () => { if (STATE.activeSkmhtId) openSkmhtFormModal(STATE.activeSkmhtId); });
  document.getElementById('skmht-delete-btn').addEventListener('click', () => {
    const s = getSkmhtById(STATE.activeSkmhtId);
    if (!s) return;
    askConfirm('Hapus SKMHT', `Hapus SKMHT "${s.namaDebitur}" (${s.noBerkas})?`, () => {
      STATE.data.skmht = STATE.data.skmht.filter((x) => x.id !== s.id);
      STATE.activeSkmhtId = null;
      closeModal('skmht-detail-modal');
      persistSlices(['skmht'], 'SKMHT dihapus (klik Simpan untuk push).');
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
