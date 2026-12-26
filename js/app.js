/* ==========================================================
   SiNotaris & PPAT — Application Logic
   ========================================================== */

const AUTH_CREDENTIALS = {
  username: 'admin',
  password: '990123'
};

const STATE = {
  data: null,
  user: null,
  jenis: 'PPAT', // 'PPAT' | 'NOTARIS'
  view: 'dashboard', // 'dashboard' | 'masuk' | 'siap' | 'diproses' | 'selesai' | 'notaris-list' | 'json'
  search: '',
  filterKeperluan: 'Semua', // 'Semua' | 'Balik Nama' | 'Hibah'
  filterPembayaran: 'semua', // 'semua' | 'sudah_dibayar' | 'lunas' | 'belum_lunas'
  activeDetailId: null,
  activeDetailTab: 'masuk',
  draftMasukAttachments: [],
  confirmCallback: null,
  ghConfig: null,
  ghBusy: false,
  ghFeedback: null
};

const PROCESS_STEPS = [
  { key: 'dispenda', label: 'Dispenda' },
  { key: 'kpp', label: 'Kantor Pajak (KPP)' },
  { key: 'bpn', label: 'BPN' }
];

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

function formatDate(iso) {
  if (!iso) return '-';
  const parts = iso.split('-');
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
  if (payStatus === 'sudah_dibayar') return { label: 'Sudah Dibayar', cls: 'badge-sebagian' };
  return { label: 'Belum Dibayar', cls: 'badge-neutral' };
}

function persistData(successMsg) {
  const res = Store.save(STATE.data);
  if (!res.ok) {
    showToast('Penyimpanan browser penuh. Hapus sebagian lampiran foto atau ekspor JSON.', 'error');
    return false;
  }
  updateSidebarBadges();
  if (successMsg) showToast(successMsg, 'success');
  return true;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  const anyOpen = document.querySelectorAll('.modal:not(.hidden)').length > 0;
  if (!anyOpen) document.body.style.overflow = '';
}

function askConfirm(title, message, onConfirm) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-message').textContent = message;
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
   AUTH
   ======================== */
function checkSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.username === AUTH_CREDENTIALS.username) {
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
    updateSidebarBadges();
    renderCurrentView();
  } else {
    appShell.classList.add('hidden');
    loginView.classList.remove('hidden');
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
  document.getElementById('badge-masuk').textContent = counts.masuk;
  document.getElementById('badge-siap').textContent = counts.siap;
  document.getElementById('badge-diproses').textContent = counts.diproses;
  document.getElementById('badge-selesai').textContent = counts.selesai;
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

  const pill = document.getElementById('topbar-jenis-pill');
  pill.textContent = STATE.view === 'json' ? 'SISTEM' : STATE.jenis;
  pill.className = `jenis-pill ${STATE.view === 'json' ? 'ppat' : STATE.jenis.toLowerCase()}`;

  const titles = {
    dashboard: ['Ringkasan', 'Pantau seluruh berkas Balik Nama & Hibah secara terstruktur.'],
    masuk: ['Berkas Masuk', 'Kelola data client serta kelengkapan lampiran awal dari client.'],
    siap: ['Berkas Sudah Siap', 'Pastikan Akta Balik Nama, PBB, BPHTB, KTP, Surat Kuasa & KTP Kuasa siap.'],
    diproses: ['Sedang Diproses', 'Lacak progres Dispenda, Kantor Pajak (KPP), dan BPN beserta catatannya.'],
    selesai: ['Berkas Selesai & Pembayaran', 'Pantau berkas Sudah Dibayar (dengan sisa tagihan) dan Lunas.'],
    'notaris-list': ['Daftar Akta Notaris', 'Kelola akta pendirian, perubahan, perjanjian, legalisasi & surat kuasa.'],
    json: ['Data JSON & Cadangan', 'Ekspor, impor, pratinjau, atau kelola seluruh data dalam format JSON.']
  };
  const [title, subtitle] = titles[STATE.view] || ['Ringkasan', ''];
  document.getElementById('topbar-page-title').textContent = title;
  document.getElementById('topbar-subtitle').textContent = subtitle;

  const addBtn = document.getElementById('primary-add-btn');
  if (STATE.view === 'json') {
    addBtn.classList.add('hidden');
  } else {
    addBtn.classList.remove('hidden');
    addBtn.querySelector('span').textContent = STATE.jenis === 'NOTARIS' ? 'Akta Baru' : 'Berkas Baru';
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
  return STATE.data.ppat.filter((r) => {
    if (tahapFilter && r.tahap !== tahapFilter) return false;
    if (STATE.filterKeperluan !== 'Semua' && r.keperluan !== STATE.filterKeperluan) return false;
    if (STATE.view === 'selesai' && STATE.filterPembayaran !== 'semua') {
      const pay = computePayment(r);
      if (pay.status !== STATE.filterPembayaran) return false;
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
   RENDER VIEWS
   ======================== */
function renderCurrentView() {
  syncNavUI();
  const area = document.getElementById('content-area');
  switch (STATE.view) {
    case 'dashboard': area.innerHTML = renderDashboardHTML(); break;
    case 'masuk': area.innerHTML = renderStageListHTML('masuk'); break;
    case 'siap': area.innerHTML = renderStageListHTML('siap'); break;
    case 'diproses': area.innerHTML = renderProsesViewHTML(); break;
    case 'selesai': area.innerHTML = renderSelesaiViewHTML(); break;
    case 'notaris-list': area.innerHTML = renderNotarisViewHTML(); break;
    case 'json': area.innerHTML = renderJsonViewHTML(); break;
    default: area.innerHTML = renderDashboardHTML();
  }
  bindViewEvents();
}

function renderToolbarHTML({ includePaymentFilter = false } = {}) {
  const keperluanChips = ['Semua', 'Balik Nama', 'Hibah'].map((k) =>
    `<button type="button" class="chip ${STATE.filterKeperluan === k ? 'active' : ''}" data-filter-keperluan="${k}">${k}</button>`
  ).join('');

  let payChips = '';
  if (includePaymentFilter) {
    const opts = [
      { val: 'semua', label: 'Semua Status' },
      { val: 'sudah_dibayar', label: 'Sudah Dibayar' },
      { val: 'lunas', label: 'Lunas' },
      { val: 'belum_lunas', label: 'Belum Dibayar' }
    ];
    payChips = `
      <div class="filter-group">
        ${opts.map((o) => `<button type="button" class="chip ${STATE.filterPembayaran === o.val ? 'active' : ''}" data-filter-pay="${o.val}">${o.label}</button>`).join('')}
      </div>
    `;
  }

  return `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="view-search-input" placeholder="Cari nama client, no. berkas, lokasi..." value="${esc(STATE.search)}" />
      </div>
      <div class="filter-group">${keperluanChips}</div>
      ${payChips}
    </div>
  `;
}

function renderDashboardHTML() {
  const list = STATE.data.ppat;
  const masukCount = list.filter((r) => r.tahap === 'masuk').length;
  const siapCount = list.filter((r) => r.tahap === 'siap').length;
  const prosesCount = list.filter((r) => r.tahap === 'diproses').length;
  const selesaiList = list.filter((r) => r.tahap === 'selesai');

  let totalSudahDibayar = 0;
  let totalSisaTagihan = 0;
  let countLunas = 0;
  let countSebagian = 0;

  for (const r of selesaiList) {
    const p = computePayment(r);
    if (p.status === 'lunas') {
      countLunas += 1;
      totalSudahDibayar += p.totalBiaya || p.totalDibayar;
    } else if (p.status === 'sudah_dibayar') {
      countSebagian += 1;
      totalSudahDibayar += p.totalDibayar;
      totalSisaTagihan += p.sisa;
    } else {
      totalSisaTagihan += p.sisa;
    }
  }

  const filtered = getFilteredPpat(null);

  return `
    <div class="kpi-grid">
      <div class="kpi-card" data-jump-view="masuk">
        <div class="kpi-top">
          <span class="kpi-label">Berkas Masuk</span>
          <div class="kpi-icon" style="background:var(--blue-bg);color:var(--blue)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          </div>
        </div>
        <div class="kpi-value">${masukCount}</div>
        <div class="kpi-sub">Menunggu kelengkapan client</div>
      </div>

      <div class="kpi-card" data-jump-view="siap">
        <div class="kpi-top">
          <span class="kpi-label">Berkas Sudah Siap</span>
          <div class="kpi-icon" style="background:var(--teal-bg);color:var(--teal)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
          </div>
        </div>
        <div class="kpi-value">${siapCount}</div>
        <div class="kpi-sub">Siap diajukan ke instansi</div>
      </div>

      <div class="kpi-card" data-jump-view="diproses">
        <div class="kpi-top">
          <span class="kpi-label">Sedang Diproses</span>
          <div class="kpi-icon" style="background:var(--amber-bg);color:var(--amber)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          </div>
        </div>
        <div class="kpi-value">${prosesCount}</div>
        <div class="kpi-sub">Dispenda • KPP • BPN</div>
      </div>

      <div class="kpi-card" data-jump-view="selesai">
        <div class="kpi-top">
          <span class="kpi-label">Berkas Selesai</span>
          <div class="kpi-icon" style="background:var(--green-bg);color:var(--green)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          </div>
        </div>
        <div class="kpi-value">${selesaiList.length}</div>
        <div class="kpi-sub">${countLunas} lunas • ${countSebagian} sudah dibayar</div>
      </div>
    </div>

    <div class="finance-strip">
      <div class="finance-card paid">
        <div class="label">Total Sudah Dibayarkan (Selesai)</div>
        <div class="amount">${formatRupiah(totalSudahDibayar)}</div>
        <div class="meta">Gabungan berkas Lunas &amp; Sudah Dibayar</div>
      </div>
      <div class="finance-card remaining">
        <div class="label">Total Sisa Belum Dibayarkan</div>
        <div class="amount">${formatRupiah(totalSisaTagihan)}</div>
        <div class="meta">${countSebagian} berkas dengan pembayaran sebagian</div>
      </div>
      <div class="finance-card settled">
        <div class="label">Rekap Keperluan PPAT</div>
        <div class="amount">${list.filter((x) => x.keperluan === 'Balik Nama').length} Balik Nama • ${list.filter((x) => x.keperluan === 'Hibah').length} Hibah</div>
        <div class="meta">Total ${list.length} berkas tercatat</div>
      </div>
    </div>

    ${renderToolbarHTML()}

    <div class="panel">
      <div class="panel-header">
        <h3>Semua Berkas PPAT (${filtered.length})</h3>
        <button type="button" class="btn btn-outline btn-sm" data-open-new-ppat>+ Tambah Berkas Masuk</button>
      </div>
      ${renderPpatTableHTML(filtered, 'dashboard')}
    </div>
  `;
}

function renderStageListHTML(tahap) {
  const filtered = getFilteredPpat(tahap);
  const title = tahap === 'masuk' ? 'Daftar Berkas Masuk' : 'Daftar Berkas Sudah Siap';
  return `
    ${renderToolbarHTML()}
    <div class="panel">
      <div class="panel-header">
        <h3>${title} (${filtered.length})</h3>
        <button type="button" class="btn btn-outline btn-sm" data-open-new-ppat>+ Tambah Berkas</button>
      </div>
      ${renderPpatTableHTML(filtered, tahap)}
    </div>
  `;
}

function renderPpatTableHTML(rows, mode) {
  if (!rows.length) {
    return `
      <div class="empty-state">
        <div class="empty-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        </div>
        <h4>Belum ada berkas yang cocok</h4>
        <p>Tambahkan berkas PPAT baru atau ubah filter pencarian Anda.</p>
        <button type="button" class="btn btn-primary btn-sm" data-open-new-ppat>+ Tambah Berkas Baru</button>
      </div>
    `;
  }

  const body = rows.map((r) => {
    const masukStat = countChecked(r.berkasMasuk);
    const siapStat = countChecked(r.berkasSiap);
    const st = stageBadgeInfo(r.tahap);
    const pay = computePayment(r);
    const payBadge = paymentBadgeInfo(pay.status);

    let extraCell = '';
    if (mode === 'masuk') {
      extraCell = `
        <td>
          <div class="progress-inline">
            <div class="progress-bar"><div class="progress-fill" style="width:${masukStat.pct}%"></div></div>
            <span class="progress-text">${masukStat.done}/${masukStat.total}</span>
          </div>
        </td>
      `;
    } else if (mode === 'siap') {
      extraCell = `
        <td>
          <div class="progress-inline">
            <div class="progress-bar"><div class="progress-fill teal" style="width:${siapStat.pct}%"></div></div>
            <span class="progress-text">${siapStat.done}/${siapStat.total}</span>
          </div>
        </td>
      `;
    } else {
      extraCell = `
        <td>
          <div class="mini-steps">
            ${PROCESS_STEPS.map((s) => `<span class="mini-step ${esc(r.proses[s.key]?.status)}">${s.key === 'kpp' ? 'KPP' : s.label}</span>`).join('')}
          </div>
        </td>
        <td>
          <span class="badge ${payBadge.cls}">${payBadge.label}</span>
          ${pay.status === 'sudah_dibayar' ? `<div class="muted-text" style="font-size:11.5px;margin-top:3px;">Sisa: <strong>${formatRupiah(pay.sisa)}</strong></div>` : ''}
        </td>
      `;
    }

    const detailTab = mode === 'dashboard' ? r.tahap : mode;
    return `
      <tr>
        <td>
          <span class="code-pill">${esc(r.noBerkas)}</span>
          <div class="muted-text" style="font-size:11.5px;margin-top:4px;">${formatDate(r.tanggalMasuk)}</div>
        </td>
        <td class="client-cell">
          <strong>${esc(r.namaClient)}</strong>
          <span>${esc(r.lokasiObjek || r.noHp || 'Belum ada keterangan lokasi')}</span>
        </td>
        <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
        <td><span class="badge ${st.cls}">${st.label}</span></td>
        ${extraCell}
        <td style="text-align:right;white-space:nowrap;">
          <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="${detailTab}">Kelola</button>
        </td>
      </tr>
    `;
  }).join('');

  let extraHeaders = '';
  if (mode === 'masuk') extraHeaders = '<th>Lampiran Client</th>';
  else if (mode === 'siap') extraHeaders = '<th>Berkas Siap</th>';
  else extraHeaders = '<th>Proses Instansi</th><th>Pembayaran</th>';

  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>No. Berkas</th>
            <th>Client &amp; Objek</th>
            <th>Keperluan</th>
            <th>Tahap</th>
            ${extraHeaders}
            <th style="text-align:right;">Aksi</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  `;
}

function renderProsesViewHTML() {
  const filtered = getFilteredPpat('diproses');
  if (!filtered.length) {
    return `
      ${renderToolbarHTML()}
      <div class="panel">
        <div class="empty-state">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          </div>
          <h4>Tidak ada berkas yang sedang diproses</h4>
          <p>Pindahkan berkas dari tahap Berkas Siap ke Sedang Diproses untuk melacak Dispenda, KPP, dan BPN.</p>
        </div>
      </div>
    `;
  }

  const cards = filtered.map((r) => {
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
          <div class="step-note-preview">${data.catatan ? esc(data.catatan) : '<em>Belum ada keterangan/catatan.</em>'}</div>
          ${data.updatedAt ? `<div class="muted-text" style="font-size:11px;">Update: ${formatDate(data.updatedAt)}</div>` : ''}
        </div>
      `;
    }).join('');

    return `
      <div class="process-card">
        <div class="process-card-head">
          <div>
            <div class="detail-meta-top">
              <span class="code-pill">${esc(r.noBerkas)}</span>
              <span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span>
            </div>
            <h3 style="font-size:16px;font-weight:700;">${esc(r.namaClient)}</h3>
            <p class="muted-text">${esc(r.lokasiObjek || '-')} • Masuk ${formatDate(r.tanggalMasuk)}</p>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-open-detail="${esc(r.id)}" data-detail-tab="diproses">Update Proses &amp; Catatan</button>
        </div>
        <div class="process-steps-grid">${stepsHTML}</div>
      </div>
    `;
  }).join('');

  return `${renderToolbarHTML()}<div class="card-list">${cards}</div>`;
}

function renderSelesaiViewHTML() {
  const allSelesai = STATE.data.ppat.filter((r) => r.tahap === 'selesai');
  let sumPaidSebagian = 0;
  let sumSisaSebagian = 0;
  let countSebagian = 0;
  let countLunas = 0;
  let sumLunas = 0;

  for (const r of allSelesai) {
    const p = computePayment(r);
    if (p.status === 'lunas') {
      countLunas += 1;
      sumLunas += p.totalBiaya || p.totalDibayar;
    } else if (p.status === 'sudah_dibayar') {
      countSebagian += 1;
      sumPaidSebagian += p.totalDibayar;
      sumSisaSebagian += p.sisa;
    } else {
      sumSisaSebagian += p.sisa;
    }
  }

  const filtered = getFilteredPpat('selesai');

  let tableHTML = '';
  if (!filtered.length) {
    tableHTML = `
      <div class="empty-state">
        <h4>Belum ada berkas selesai pada filter ini</h4>
        <p>Ubah filter pembayaran atau selesaikan berkas dari tahap Sedang Diproses.</p>
      </div>
    `;
  } else {
    const rows = filtered.map((r) => {
      const p = computePayment(r);
      const badge = paymentBadgeInfo(p.status);
      return `
        <tr>
          <td>
            <span class="code-pill">${esc(r.noBerkas)}</span>
            <div class="muted-text" style="font-size:11.5px;margin-top:4px;">${formatDate(r.tanggalMasuk)}</div>
          </td>
          <td class="client-cell">
            <strong>${esc(r.namaClient)}</strong>
            <span>${esc(r.lokasiObjek || '-')}</span>
          </td>
          <td><span class="badge ${r.keperluan === 'Hibah' ? 'badge-gold' : 'badge-navy'}">${esc(r.keperluan)}</span></td>
          <td><span class="badge ${badge.cls}">${badge.label}</span></td>
          <td><strong>${formatRupiah(p.totalBiaya)}</strong></td>
          <td style="color:var(--green);font-weight:700;">${formatRupiah(p.totalDibayar)}</td>
          <td style="color:${p.sisa > 0 ? 'var(--red)' : 'var(--text-light)'};font-weight:700;">
            ${p.status === 'lunas' ? 'Rp 0' : formatRupiah(p.sisa)}
          </td>
          <td style="text-align:right;white-space:nowrap;">
            <button type="button" class="btn btn-outline btn-xs" data-open-detail="${esc(r.id)}" data-detail-tab="selesai">Rincian Bayar</button>
          </td>
        </tr>
      `;
    }).join('');

    tableHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>No. Berkas</th>
              <th>Client &amp; Objek</th>
              <th>Keperluan</th>
              <th>Status Bayar</th>
              <th>Total Biaya</th>
              <th>Sudah Dibayar</th>
              <th>Sisa Belum Dibayar</th>
              <th style="text-align:right;">Aksi</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  return `
    <div class="finance-strip">
      <div class="finance-card paid">
        <div class="label">Sudah Dibayar (${countSebagian} Berkas)</div>
        <div class="amount">${formatRupiah(sumPaidSebagian)}</div>
        <div class="meta">Total yang sudah dibayarkan sebagian</div>
      </div>
      <div class="finance-card remaining">
        <div class="label">Sisa yang Belum Dibayarkan</div>
        <div class="amount">${formatRupiah(sumSisaSebagian)}</div>
        <div class="meta">Tagihan yang masih perlu dilunasi</div>
      </div>
      <div class="finance-card settled">
        <div class="label">Sudah Lunas / Lunas (${countLunas} Berkas)</div>
        <div class="amount">${formatRupiah(sumLunas)}</div>
        <div class="meta">Total pembayaran yang sudah lunas penuh</div>
      </div>
    </div>

    ${renderToolbarHTML({ includePaymentFilter: true })}

    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Berkas Selesai (${filtered.length})</h3>
      </div>
      ${tableHTML}
    </div>
  `;
}

function renderNotarisViewHTML() {
  const q = STATE.search.trim().toLowerCase();
  const rows = STATE.data.notaris.filter((item) => {
    if (!q) return true;
    return [item.noBerkas, item.namaClient, item.jenisAkta, item.status, item.catatan].join(' ').toLowerCase().includes(q);
  });

  const body = rows.length
    ? rows.map((item) => `
      <tr>
        <td><span class="code-pill">${esc(item.noBerkas)}</span></td>
        <td class="client-cell">
          <strong>${esc(item.namaClient)}</strong>
          <span>${esc(item.noHp || '-')}</span>
        </td>
        <td><span class="badge badge-gold">${esc(item.jenisAkta)}</span></td>
        <td><span class="badge ${item.status === 'Selesai' ? 'badge-lunas' : 'badge-navy'}">${esc(item.status)}</span></td>
        <td>${formatDate(item.tanggalMasuk)}</td>
        <td class="muted-text" style="max-width:260px;">${esc(item.catatan || '-')}</td>
        <td style="text-align:right;white-space:nowrap;">
          <button type="button" class="btn btn-outline btn-xs" data-edit-notaris="${esc(item.id)}">Edit</button>
          <button type="button" class="btn btn-danger-outline btn-xs" data-delete-notaris="${esc(item.id)}">Hapus</button>
        </td>
      </tr>
    `).join('')
    : '';

  return `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="view-search-input" placeholder="Cari nama client, jenis akta..." value="${esc(STATE.search)}" />
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <h3>Daftar Akta Notaris (${rows.length})</h3>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-notaris">+ Akta Baru</button>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>No. Berkas</th>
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
          <p>Klik tombol di atas untuk mencatat akta Notaris baru.</p>
        </div>
      `}
    </div>
  `;
}

function renderJsonViewHTML() {
  const jsonText = JSON.stringify(STATE.data, null, 2);
  const sizeKB = (new Blob([jsonText]).size / 1024).toFixed(1);
  const cfg = STATE.ghConfig || GitHubSync.loadConfig();
  const token = GitHubSync.getToken();
  const lastPushInfo = cfg.lastPushAt
    ? `Push terakhir: <strong>${esc(new Date(cfg.lastPushAt).toLocaleString('id-ID'))}</strong>${cfg.lastCommitMsg ? ` — ${esc(cfg.lastCommitMsg)}` : ''}${cfg.lastCommitUrl ? ` • <a href="${esc(cfg.lastCommitUrl)}" target="_blank" rel="noopener">Lihat Commit</a>` : ''}`
    : 'Belum pernah push ke GitHub dari browser ini.';

  const feedbackBanner = STATE.ghFeedback
    ? `<div class="sync-status-banner ${esc(STATE.ghFeedback.type)}">${STATE.ghFeedback.html || esc(STATE.ghFeedback.message)}</div>`
    : `<div class="sync-status-banner">${lastPushInfo}</div>`;

  return `
    <div class="panel sync-card">
      <div class="panel-header">
        <div>
          <h3>Update Data JSON &amp; Push ke GitHub</h3>
          <p class="muted-text" style="margin-top:2px;">Simpan dan sinkronkan seluruh data berkas langsung ke file JSON di repository GitHub melalui GitHub REST API.</p>
        </div>
        <span class="badge ${token ? 'badge-lunas' : 'badge-neutral'}">${token ? 'Token Siap' : 'Token Belum Diisi'}</span>
      </div>
      <div class="panel-body">
        <div class="form-grid-2">
          <div class="form-group">
            <label for="gh-owner">Owner / Username GitHub</label>
            <input id="gh-owner" type="text" value="${esc(cfg.owner)}" placeholder="velo9090" />
          </div>
          <div class="form-group">
            <label for="gh-repo">Nama Repository</label>
            <input id="gh-repo" type="text" value="${esc(cfg.repo)}" placeholder="notaris-project.github.io" />
          </div>
          <div class="form-group">
            <label for="gh-branch">Branch</label>
            <input id="gh-branch" type="text" value="${esc(cfg.branch)}" placeholder="main" />
          </div>
          <div class="form-group">
            <label for="gh-path">Path File JSON</label>
            <input id="gh-path" type="text" value="${esc(cfg.path)}" placeholder="data/data.json" />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label for="gh-token">GitHub Personal Access Token (PAT)</label>
            <div class="input-with-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              <input id="gh-token" type="password" value="${esc(token)}" placeholder="github_pat_... atau ghp_..." autocomplete="off" />
              <button type="button" id="gh-toggle-token" class="icon-btn-inline" title="Tampilkan/Sembunyikan token" aria-label="Tampilkan token">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
            </div>
          </div>
          <div class="form-group">
            <label for="gh-commit-msg">Pesan Commit (opsional)</label>
            <input id="gh-commit-msg" type="text" placeholder="Otomatis: chore: update data/data.json (tanggal)" />
          </div>
        </div>

        <label class="sync-check-row">
          <input type="checkbox" id="gh-remember-token" ${cfg.rememberToken ? 'checked' : ''} />
          <span>Ingat token di browser ini (nonaktifkan di komputer bersama/publik)</span>
        </label>

        <div class="sync-actions-row">
          <button type="button" class="btn btn-github btn-sm" id="btn-gh-push" ${STATE.ghBusy ? 'disabled' : ''}>
            ${STATE.ghBusy ? 'Memproses...' : 'Update JSON & Push ke GitHub'}
          </button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-gh-pull" ${STATE.ghBusy ? 'disabled' : ''}>Tarik dari GitHub</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-gh-test" ${STATE.ghBusy ? 'disabled' : ''}>Uji Koneksi</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-gh-save">Simpan Pengaturan</button>
          ${token ? `<button type="button" class="btn btn-danger-outline btn-sm" id="btn-gh-clear-token">Hapus Token</button>` : ''}
        </div>

        ${feedbackBanner}

        <p class="sync-security-note">
          <strong>Catatan Keamanan:</strong> Gunakan <em>Fine-grained Personal Access Token</em> dari GitHub dengan izin <strong>Contents: Read and write</strong> khusus untuk repository <code>${esc(cfg.owner)}/${esc(cfg.repo)}</code>. Token hanya disimpan di browser dan <strong>tidak pernah</strong> ikut ditulis ke dalam file <code>${esc(cfg.path)}</code>.
        </p>
      </div>
    </div>

    <div class="json-grid">
      <div class="panel">
        <div class="panel-header">
          <h3>Kelola Penyimpanan JSON</h3>
          <span class="code-pill">${sizeKB} KB</span>
        </div>
        <div class="panel-body json-actions-stack">
          <div class="action-card">
            <div>
              <h4>Ekspor File JSON</h4>
              <p>Unduh seluruh data PPAT (${STATE.data.ppat.length}) &amp; Notaris (${STATE.data.notaris.length}) sebagai file cadangan <code>.json</code>.</p>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-export-json">Unduh JSON</button>
          </div>

          <div class="action-card">
            <div>
              <h4>Impor / Pulihkan JSON</h4>
              <p>Muat ulang data dari file <code>.json</code> yang sebelumnya sudah diunduh.</p>
            </div>
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">
              Pilih File
              <input type="file" id="input-import-json" accept="application/json,.json" hidden />
            </label>
          </div>

          <div class="action-card">
            <div>
              <h4>Salin JSON ke Clipboard</h4>
              <p>Salin teks JSON lengkap untuk ditempel atau disimpan manual.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-copy-json">Salin</button>
          </div>

          <div class="action-card">
            <div>
              <h4>Muat Ulang Data Contoh</h4>
              <p>Mengembalikan data demo awal agar mudah mencoba seluruh alur aplikasi.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="btn-reset-demo">Reset Demo</button>
          </div>

          <div class="action-card">
            <div>
              <h4>Kosongkan Semua Data</h4>
              <p>Hapus seluruh catatan contoh untuk mulai memasukkan data kantor sebenarnya.</p>
            </div>
            <button type="button" class="btn btn-danger-outline btn-sm" id="btn-clear-all">Kosongkan</button>
          </div>

          <p class="muted-text" style="font-size:12px;">
            Pembaruan terakhir: <strong>${esc(new Date(STATE.data.updatedAt).toLocaleString('id-ID'))}</strong><br />
            Data disimpan otomatis di browser (<code>localStorage</code>) dalam format JSON. Lakukan ekspor rutin sebagai cadangan file.
          </p>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <h3>Pratinjau Format JSON</h3>
          <span class="badge badge-navy">Read-only</span>
        </div>
        <div class="panel-body">
          <pre class="json-preview">${esc(jsonText)}</pre>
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

  document.querySelectorAll('[data-jump-view]').forEach((card) => {
    card.addEventListener('click', () => setView(card.dataset.jumpView));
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

  // Notaris view buttons
  const addNotarisBtn = document.getElementById('btn-add-notaris');
  if (addNotarisBtn) addNotarisBtn.addEventListener('click', () => openNotarisFormModal());

  document.querySelectorAll('[data-edit-notaris]').forEach((btn) => {
    btn.addEventListener('click', () => openNotarisFormModal(btn.dataset.editNotaris));
  });
  document.querySelectorAll('[data-delete-notaris]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = getNotarisById(btn.dataset.deleteNotaris);
      if (!rec) return;
      askConfirm('Hapus Akta Notaris', `Yakin ingin menghapus "${rec.namaClient}" (${rec.noBerkas})?`, () => {
        STATE.data.notaris = STATE.data.notaris.filter((x) => x.id !== rec.id);
        persistData('Akta Notaris dihapus.');
        renderCurrentView();
      });
    });
  });

  // JSON view actions
  const expBtn = document.getElementById('btn-export-json');
  if (expBtn) expBtn.addEventListener('click', () => {
    Store.exportToFile(STATE.data);
    showToast('File JSON berhasil diunduh.', 'success');
  });

  const impInput = document.getElementById('input-import-json');
  if (impInput) impInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = Store.parseImportedJson(reader.result);
        askConfirm(
          'Impor Data JSON',
          `Impor ${parsed.ppat.length} berkas PPAT dan ${parsed.notaris.length} akta Notaris? Data saat ini akan diganti.`,
          () => {
            STATE.data = parsed;
            persistData('Data JSON berhasil diimpor.');
            renderCurrentView();
          }
        );
      } catch (err) {
        showToast(err.message || 'File JSON tidak valid.', 'error');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  });

  const copyBtn = document.getElementById('btn-copy-json');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(STATE.data, null, 2));
      showToast('JSON disalin ke clipboard.', 'success');
    } catch {
      showToast('Tidak dapat menyalin otomatis. Gunakan tombol Unduh JSON.', 'warning');
    }
  });

  const resetBtn = document.getElementById('btn-reset-demo');
  if (resetBtn) resetBtn.addEventListener('click', () => {
    askConfirm('Muat Ulang Data Contoh', 'Data saat ini akan diganti dengan data demo awal. Lanjutkan?', () => {
      STATE.data = Store.seed();
      persistData('Data contoh dimuat ulang.');
      renderCurrentView();
    });
  });

  const clearBtn = document.getElementById('btn-clear-all');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    askConfirm('Kosongkan Semua Data', 'Seluruh data PPAT dan Notaris akan dihapus permanen dari browser ini. Pastikan Anda sudah Ekspor JSON.', () => {
      STATE.data = Store.empty();
      persistData('Semua data telah dikosongkan.');
      renderCurrentView();
    });
  });

  // GitHub Sync controls
  const ghToggle = document.getElementById('gh-toggle-token');
  if (ghToggle) ghToggle.addEventListener('click', () => {
    const inp = document.getElementById('gh-token');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  const ghSaveBtn = document.getElementById('btn-gh-save');
  if (ghSaveBtn) ghSaveBtn.addEventListener('click', () => {
    readAndSaveGhForm();
    STATE.ghFeedback = { type: 'success', message: 'Pengaturan GitHub disimpan di browser ini.' };
    showToast('Pengaturan GitHub disimpan.', 'success');
    renderCurrentView();
  });

  const ghClearTokenBtn = document.getElementById('btn-gh-clear-token');
  if (ghClearTokenBtn) ghClearTokenBtn.addEventListener('click', () => {
    GitHubSync.clearToken();
    STATE.ghConfig.rememberToken = false;
    GitHubSync.saveConfig(STATE.ghConfig);
    STATE.ghFeedback = { type: '', message: 'Token GitHub dihapus dari browser.' };
    showToast('Token GitHub dihapus.', 'info');
    renderCurrentView();
  });

  const ghTestBtn = document.getElementById('btn-gh-test');
  if (ghTestBtn) ghTestBtn.addEventListener('click', async () => {
    const { cfg, token } = readAndSaveGhForm();
    if (!token) {
      STATE.ghFeedback = { type: 'error', message: 'Masukkan Personal Access Token (PAT) terlebih dahulu.' };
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
          ? `Terhubung ke ${info.fullName} (branch default: ${info.defaultBranch}). Izin push: Aktif.`
          : `Terhubung ke ${info.fullName}, tetapi token ini tidak memiliki izin push.`
      };
      showToast(info.canPush ? 'Koneksi GitHub berhasil!' : 'Token tidak punya izin push.', info.canPush ? 'success' : 'warning');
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
      askConfirm(
        'Tarik Data dari GitHub',
        `Ditemukan ${res.data.ppat.length} berkas PPAT dan ${res.data.notaris.length} akta Notaris di ${cfg.path}. Data lokal saat ini akan diganti.`,
        () => {
          STATE.data = res.data;
          persistData('Data berhasil ditarik dari GitHub.');
          STATE.ghFeedback = {
            type: 'success',
            message: `Berhasil menarik ${res.data.ppat.length} berkas PPAT & ${res.data.notaris.length} akta Notaris dari ${cfg.owner}/${cfg.repo}/${cfg.path}.`
          };
          renderCurrentView();
        }
      );
    } catch (err) {
      STATE.ghBusy = false;
      STATE.ghFeedback = { type: 'error', message: err.message };
      showToast(err.message, 'error');
      renderCurrentView();
    }
  });

  const ghPushBtn = document.getElementById('btn-gh-push');
  if (ghPushBtn) ghPushBtn.addEventListener('click', async () => {
    const { cfg, token } = readAndSaveGhForm();
    const commitMsg = (document.getElementById('gh-commit-msg')?.value || '').trim();
    await executeGitHubPush(cfg, token, commitMsg);
  });
}

function readAndSaveGhForm() {
  const owner = document.getElementById('gh-owner')?.value.trim() || STATE.ghConfig.owner;
  const repo = document.getElementById('gh-repo')?.value.trim() || STATE.ghConfig.repo;
  const branch = document.getElementById('gh-branch')?.value.trim() || STATE.ghConfig.branch;
  const path = document.getElementById('gh-path')?.value.trim() || STATE.ghConfig.path;
  const rememberToken = Boolean(document.getElementById('gh-remember-token')?.checked);
  const token = (document.getElementById('gh-token')?.value || '').trim();

  STATE.ghConfig = GitHubSync.saveConfig({
    ...STATE.ghConfig,
    owner,
    repo,
    branch,
    path,
    rememberToken
  });
  GitHubSync.setToken(token, rememberToken);
  return { cfg: STATE.ghConfig, token };
}

async function executeGitHubPush(cfg, token, commitMsg = '') {
  if (!token) {
    STATE.ghFeedback = { type: 'error', message: 'Isi GitHub Personal Access Token (PAT) terlebih dahulu untuk melakukan push.' };
    showToast('Masukkan token GitHub terlebih dahulu.', 'warning');
    if (STATE.view !== 'json') setView('json');
    else renderCurrentView();
    setTimeout(() => document.getElementById('gh-token')?.focus(), 80);
    return;
  }

  STATE.ghBusy = true;
  const quickBtn = document.getElementById('quick-push-btn');
  if (quickBtn) {
    quickBtn.disabled = true;
    const lbl = quickBtn.querySelector('span');
    if (lbl) lbl.textContent = 'Pushing...';
  }
  if (STATE.view === 'json') renderCurrentView();

  try {
    persistData();
    const result = await GitHubSync.pushJson(cfg, token, STATE.data, commitMsg);
    STATE.ghConfig = GitHubSync.saveConfig({
      ...cfg,
      lastPushAt: result.pushedAt,
      lastCommitUrl: result.commitUrl,
      lastCommitMsg: result.message
    });
    STATE.ghFeedback = {
      type: 'success',
      html: `Berhasil update <code>${esc(cfg.path)}</code> &amp; push ke <strong>${esc(cfg.owner)}/${esc(cfg.repo)}</strong> (${esc(cfg.branch)}).${result.commitUrl ? ` <a href="${esc(result.commitUrl)}" target="_blank" rel="noopener">Lihat Commit</a>` : ''}`
    };
    showToast(`Data JSON berhasil di-push ke ${cfg.branch}!`, 'success');
  } catch (err) {
    STATE.ghFeedback = { type: 'error', message: err.message };
    showToast(err.message, 'error');
    if (STATE.view !== 'json') setView('json');
  } finally {
    STATE.ghBusy = false;
    if (quickBtn) {
      quickBtn.disabled = false;
      const lbl = quickBtn.querySelector('span');
      if (lbl) lbl.textContent = 'Push GitHub';
    }
    if (STATE.view === 'json') renderCurrentView();
  }
}

/* ========================
   PPAT CREATE / EDIT MODAL
   ======================== */
function openPpatFormModal(editId = null) {
  const form = document.getElementById('ppat-form');
  form.reset();
  document.getElementById('ppat-edit-id').value = editId || '';

  if (editId) {
    const rec = getRecordById(editId);
    if (!rec) return;
    document.getElementById('ppat-modal-title').textContent = 'Edit Informasi Berkas';
    document.getElementById('ppat-nama-client').value = rec.namaClient;
    document.getElementById('ppat-keperluan').value = rec.keperluan;
    document.getElementById('ppat-no-hp').value = rec.noHp;
    document.getElementById('ppat-tanggal-masuk').value = rec.tanggalMasuk;
    document.getElementById('ppat-no-berkas').value = rec.noBerkas;
    document.getElementById('ppat-lokasi').value = rec.lokasiObjek;
    document.getElementById('ppat-catatan').value = rec.catatanAwal;
    STATE.draftMasukAttachments = rec.berkasMasuk.map((x) => ({ ...x }));
  } else {
    document.getElementById('ppat-modal-title').textContent = 'Tambah Berkas Masuk';
    document.getElementById('ppat-tanggal-masuk').value = todayISO();
    document.getElementById('ppat-no-berkas').value = Store.nextNoBerkas(STATE.data, 'PPAT');
    STATE.draftMasukAttachments = createDefaultMasukItems();
  }

  renderFormLampiranList();
  openModal('ppat-form-modal');
}

function renderFormLampiranList() {
  const box = document.getElementById('ppat-form-lampiran-list');
  box.innerHTML = STATE.draftMasukAttachments.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-draft-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title">
          <span>${esc(item.label)}</span>
        </div>
        <div class="check-item-meta">
          <label class="file-upload-label">
            ${item.fileName ? 'Ganti Lampiran' : 'Lampirkan File'}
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

  const payload = {
    namaClient,
    keperluan: document.getElementById('ppat-keperluan').value,
    noHp: document.getElementById('ppat-no-hp').value.trim(),
    tanggalMasuk: document.getElementById('ppat-tanggal-masuk').value || todayISO(),
    noBerkas: document.getElementById('ppat-no-berkas').value.trim() || Store.nextNoBerkas(STATE.data, 'PPAT'),
    lokasiObjek: document.getElementById('ppat-lokasi').value.trim(),
    catatanAwal: document.getElementById('ppat-catatan').value.trim()
  };

  if (editId) {
    const rec = getRecordById(editId);
    if (rec) {
      Object.assign(rec, payload);
      rec.berkasMasuk = STATE.draftMasukAttachments.map((x) => ({ ...x }));
      persistData('Informasi berkas diperbarui.');
      closeModal('ppat-form-modal');
      renderCurrentView();
      if (STATE.activeDetailId === rec.id) refreshDetailModal();
    }
  } else {
    const newRec = {
      id: makeId('ppat'),
      ...payload,
      tahap: 'masuk',
      berkasMasuk: STATE.draftMasukAttachments.map((x) => ({ ...x })),
      berkasSiap: createDefaultSiapItems(),
      proses: createDefaultProses(),
      pembayaran: createDefaultPembayaran()
    };
    STATE.data.ppat.unshift(newRec);
    persistData('Berkas masuk baru berhasil ditambahkan.');
    closeModal('ppat-form-modal');
    if (STATE.jenis !== 'PPAT') {
      STATE.jenis = 'PPAT';
      STATE.view = 'masuk';
    }
    renderCurrentView();
  }
}

/* ========================
   DETAIL & WORKFLOW MODAL
   ======================== */
function openDetailModal(id, tab = null) {
  const rec = getRecordById(id);
  if (!rec) return;
  STATE.activeDetailId = id;
  STATE.activeDetailTab = tab || rec.tahap || 'masuk';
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
  else body.innerHTML = renderDetailSelesaiHTML(rec);

  bindDetailEvents(rec);
}

function renderDetailMasukHTML(rec) {
  const stat = countChecked(rec.berkasMasuk);
  const items = rec.berkasMasuk.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-masuk-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title">
          <span>${esc(item.label)}</span>
          ${idx >= 4 ? `<button type="button" class="icon-btn" style="width:24px;height:24px;" data-masuk-remove="${idx}" title="Hapus item">×</button>` : ''}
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
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h4 style="font-size:15px;">Kelengkapan Berkas Masuk dari Client</h4>
        <p class="muted-text">${stat.done} dari ${stat.total} berkas diterima (${stat.pct}%)</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" data-move-stage="siap">Lanjut ke Berkas Siap →</button>
    </div>
    ${rec.catatanAwal ? `<div class="login-hint" style="margin:0 0 14px;"><div class="hint-title">Catatan Awal</div><p>${esc(rec.catatanAwal)}</p></div>` : ''}
    <div class="checklist-grid">${items}</div>
    <div class="inline-add-bar">
      <input type="text" id="new-masuk-item-label" placeholder="Tambah dokumen lampiran lain..." />
      <button type="button" class="btn btn-outline btn-sm" id="btn-add-masuk-item">+ Tambah Item</button>
    </div>
  `;
}

function renderDetailSiapHTML(rec) {
  const stat = countChecked(rec.berkasSiap);
  const items = rec.berkasSiap.map((item, idx) => `
    <div class="check-item ${item.checked ? 'checked' : ''}">
      <input type="checkbox" data-siap-check="${idx}" ${item.checked ? 'checked' : ''} />
      <div class="check-item-content">
        <div class="check-item-title">
          <span>${esc(item.label)}</span>
          ${idx >= 6 ? `<button type="button" class="icon-btn" style="width:24px;height:24px;" data-siap-remove="${idx}" title="Hapus item">×</button>` : ''}
        </div>
        <div class="check-item-meta">
          <input type="date" data-siap-date="${idx}" value="${esc(item.tanggal || '')}" style="width:auto;padding:4px 8px;font-size:12px;" />
        </div>
        <input type="text" class="check-note-input" data-siap-note="${idx}" placeholder="Catatan kesiapan..." value="${esc(item.catatan || '')}" />
      </div>
    </div>
  `).join('');

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h4 style="font-size:15px;">Checklist Berkas yang Sudah Siap</h4>
        <p class="muted-text">${stat.done} dari ${stat.total} dokumen siap (${stat.pct}%)</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-outline btn-sm" data-move-stage="masuk">← Kembalikan ke Masuk</button>
        <button type="button" class="btn btn-primary btn-sm" data-move-stage="diproses">Mulai Proses Instansi →</button>
      </div>
    </div>
    <div class="checklist-grid">${items}</div>
    <div class="inline-add-bar">
      <input type="text" id="new-siap-item-label" placeholder="Tambah dokumen siap lain (mis. Akta Hibah)..." />
      <button type="button" class="btn btn-outline btn-sm" id="btn-add-siap-item">+ Tambah Item</button>
    </div>
  `;
}

function renderDetailProsesHTML(rec) {
  const boxes = PROCESS_STEPS.map((step, idx) => {
    const data = rec.proses[step.key] || { status: 'menunggu', catatan: '', updatedAt: '' };
    return `
      <div class="step-box status-${esc(data.status)}" style="gap:10px;">
        <div class="step-box-head">
          <div class="step-box-title">
            <span class="step-num">${idx + 1}</span>
            <span>${step.label}</span>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Status Proses</label>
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
          <textarea rows="3" data-proses-note="${step.key}" placeholder="Tulis progres, nomor berkas, atau kendala di ${step.label}...">${esc(data.catatan || '')}</textarea>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <div>
        <h4 style="font-size:15px;">Tahapan Proses Instansi (Dispenda → KPP → BPN)</h4>
        <p class="muted-text">Setiap langkah dapat menyimpan status dan keterangan/catatan masing-masing.</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-outline btn-sm" id="btn-save-proses">Simpan Catatan</button>
        <button type="button" class="btn btn-success btn-sm" data-move-stage="selesai">Tandai Berkas Selesai →</button>
      </div>
    </div>
    <div class="process-steps-grid">${boxes}</div>
  `;
}

function renderDetailSelesaiHTML(rec) {
  const pay = computePayment(rec);
  const badge = paymentBadgeInfo(pay.status);
  const riwayatHTML = pay.riwayat.length
    ? pay.riwayat.map((t) => `
      <div class="termin-item">
        <div class="termin-item-info">
          <strong>${formatRupiah(t.jumlah)} <span class="badge badge-neutral" style="margin-left:6px;">${esc(t.metode || 'Tunai')}</span></strong>
          <span>${formatDate(t.tanggal)} • ${esc(t.catatan || 'Pembayaran')}</span>
        </div>
        <button type="button" class="btn btn-danger-outline btn-xs" data-remove-pay="${esc(t.id)}">Hapus</button>
      </div>
    `).join('')
    : '<p class="muted-text">Belum ada riwayat pembayaran yang dicatat.</p>';

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
      <div>
        <h4 style="font-size:15px;">Status Berkas Selesai &amp; Pembayaran <span class="badge ${badge.cls}" style="margin-left:6px;">${badge.label}</span></h4>
        <p class="muted-text">Khusus berkas <strong>Sudah Dibayar</strong>, total dibayar &amp; sisa tagihan dihitung otomatis.</p>
      </div>
      <button type="button" class="btn btn-outline btn-sm" data-move-stage="diproses">← Kembali ke Diproses</button>
    </div>

    <div class="payment-summary-grid">
      <div class="pay-box">
        <div class="pay-label">Total Biaya / Tagihan</div>
        <div class="pay-val">${formatRupiah(pay.totalBiaya)}</div>
      </div>
      <div class="pay-box ${pay.status === 'lunas' ? 'done-box' : 'paid-box'}">
        <div class="pay-label">Total Sudah Dibayarkan</div>
        <div class="pay-val">${formatRupiah(pay.totalDibayar)}</div>
      </div>
      <div class="pay-box ${pay.sisa > 0 ? 'rem-box' : 'done-box'}">
        <div class="pay-label">Sisa Belum Dibayarkan</div>
        <div class="pay-val">${formatRupiah(pay.sisa)}</div>
      </div>
    </div>

    <div class="panel" style="margin-bottom:16px;">
      <div class="panel-header"><h3>Pengaturan Tagihan &amp; Status Pembayaran</h3></div>
      <div class="panel-body">
        <div class="form-grid-3">
          <div class="form-group">
            <label for="pay-status-select">Status Pembayaran</label>
            <select id="pay-status-select">
              <option value="belum_lunas" ${rec.pembayaran.status === 'belum_lunas' ? 'selected' : ''}>Belum Dibayar</option>
              <option value="sudah_dibayar" ${rec.pembayaran.status === 'sudah_dibayar' ? 'selected' : ''}>Sudah Dibayar (Sebagian)</option>
              <option value="lunas" ${rec.pembayaran.status === 'lunas' ? 'selected' : ''}>Sudah Lunas / Lunas</option>
            </select>
          </div>
          <div class="form-group">
            <label for="pay-total-biaya">Total Biaya (Rp)</label>
            <input id="pay-total-biaya" type="number" min="0" step="1000" value="${pay.totalBiaya}" />
          </div>
          <div class="form-group">
            <label for="pay-tgl-lunas">Tanggal Lunas (jika lunas)</label>
            <input id="pay-tgl-lunas" type="date" value="${esc(rec.pembayaran.tanggalLunas || '')}" />
          </div>
        </div>
        <div class="form-group">
          <label for="pay-catatan">Catatan Pembayaran</label>
          <input id="pay-catatan" type="text" placeholder="Contoh: Sisa dibayar saat ambil sertifikat..." value="${esc(rec.pembayaran.catatan || '')}" />
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-save-pay-meta">Simpan Pengaturan</button>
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
            <input id="add-pay-amount" type="number" min="1" step="1000" placeholder="Contoh: 2500000" required />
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
            <label for="add-pay-note">Keterangan Termin</label>
            <input id="add-pay-note" type="text" placeholder="Contoh: DP awal / Cicilan 2 / Pelunasan" />
          </div>
          <div style="margin-top:10px;">
            <button type="submit" class="btn btn-primary btn-block btn-sm">+ Catat Pembayaran</button>
          </div>
        </form>
        <div class="termin-list">${riwayatHTML}</div>
      </div>
    </div>
  `;
}

function bindDetailEvents(rec) {
  const body = document.getElementById('detail-tab-body');

  body.querySelectorAll('[data-move-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.moveStage;
      rec.tahap = target;
      STATE.activeDetailTab = target;
      persistData(`Berkas dipindahkan ke tahap "${stageBadgeInfo(target).label}".`);
      refreshDetailModal();
      renderCurrentView();
    });
  });

  // --- Tab: Berkas Masuk ---
  body.querySelectorAll('[data-masuk-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.masukCheck);
      rec.berkasMasuk[i].checked = e.target.checked;
      persistData();
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-masuk-note]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.masukNote);
      rec.berkasMasuk[i].catatan = e.target.value.trim();
      persistData('Catatan lampiran disimpan.');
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
      persistData(`Lampiran "${res.fileName}" tersimpan.`);
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-masuk-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      rec.berkasMasuk.splice(Number(btn.dataset.masukRemove), 1);
      persistData('Item lampiran dihapus.');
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
        preview.style.maxWidth = '100%';
        preview.style.height = 'auto';
        preview.style.display = 'block';
        preview.style.margin = '24px auto';
        w.document.body.style.margin = '0';
        w.document.body.style.background = '#0f172a';
        w.document.body.appendChild(preview);
      }
    });
  });
  const addMasukBtn = document.getElementById('btn-add-masuk-item');
  if (addMasukBtn) addMasukBtn.addEventListener('click', () => {
    const inp = document.getElementById('new-masuk-item-label');
    const label = inp.value.trim();
    if (!label) return;
    rec.berkasMasuk.push({ id: makeId('m'), label, checked: false, fileName: '', fileData: '', catatan: '' });
    persistData('Item lampiran ditambahkan.');
    refreshDetailModal();
    renderCurrentView();
  });

  // --- Tab: Berkas Siap ---
  body.querySelectorAll('[data-siap-check]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.siapCheck);
      rec.berkasSiap[i].checked = e.target.checked;
      if (e.target.checked && !rec.berkasSiap[i].tanggal) {
        rec.berkasSiap[i].tanggal = todayISO();
      }
      persistData();
      refreshDetailModal();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-siap-date]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.berkasSiap[Number(e.target.dataset.siapDate)].tanggal = e.target.value;
      persistData();
    });
  });
  body.querySelectorAll('[data-siap-note]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.berkasSiap[Number(e.target.dataset.siapNote)].catatan = e.target.value.trim();
      persistData('Catatan berkas siap disimpan.');
    });
  });
  body.querySelectorAll('[data-siap-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      rec.berkasSiap.splice(Number(btn.dataset.siapRemove), 1);
      persistData('Item dihapus.');
      refreshDetailModal();
      renderCurrentView();
    });
  });
  const addSiapBtn = document.getElementById('btn-add-siap-item');
  if (addSiapBtn) addSiapBtn.addEventListener('click', () => {
    const label = document.getElementById('new-siap-item-label').value.trim();
    if (!label) return;
    rec.berkasSiap.push({ id: makeId('s'), label, checked: false, tanggal: '', catatan: '' });
    persistData('Item berkas siap ditambahkan.');
    refreshDetailModal();
    renderCurrentView();
  });

  // --- Tab: Sedang Diproses ---
  const saveProsesBtn = document.getElementById('btn-save-proses');
  if (saveProsesBtn) saveProsesBtn.addEventListener('click', () => {
    for (const s of PROCESS_STEPS) {
      const statusEl = body.querySelector(`[data-proses-status="${s.key}"]`);
      const dateEl = body.querySelector(`[data-proses-date="${s.key}"]`);
      const noteEl = body.querySelector(`[data-proses-note="${s.key}"]`);
      rec.proses[s.key] = {
        status: statusEl.value,
        updatedAt: dateEl.value || todayISO(),
        catatan: noteEl.value.trim()
      };
    }
    if (rec.tahap === 'masuk' || rec.tahap === 'siap') {
      rec.tahap = 'diproses';
    }
    persistData('Progres & catatan instansi tersimpan.');
    refreshDetailModal();
    renderCurrentView();
  });

  body.querySelectorAll('[data-proses-status]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const key = e.target.dataset.prosesStatus;
      const box = e.target.closest('.step-box');
      box.className = `step-box status-${e.target.value}`;
      rec.proses[key].status = e.target.value;
      const dateInput = body.querySelector(`[data-proses-date="${key}"]`);
      if (!dateInput.value) dateInput.value = todayISO();
      rec.proses[key].updatedAt = dateInput.value;
      persistData();
      renderCurrentView();
    });
  });
  body.querySelectorAll('[data-proses-date]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      rec.proses[e.target.dataset.prosesDate].updatedAt = e.target.value;
      persistData();
    });
  });
  body.querySelectorAll('[data-proses-note]').forEach((ta) => {
    ta.addEventListener('change', (e) => {
      rec.proses[e.target.dataset.prosesNote].catatan = e.target.value.trim();
      persistData('Catatan proses tersimpan.');
      renderCurrentView();
    });
  });

  // --- Tab: Berkas Selesai & Pembayaran ---
  const savePayMetaBtn = document.getElementById('btn-save-pay-meta');
  if (savePayMetaBtn) savePayMetaBtn.addEventListener('click', () => {
    rec.pembayaran.status = document.getElementById('pay-status-select').value;
    rec.pembayaran.totalBiaya = Math.max(0, Number(document.getElementById('pay-total-biaya').value) || 0);
    rec.pembayaran.tanggalLunas = document.getElementById('pay-tgl-lunas').value;
    rec.pembayaran.catatan = document.getElementById('pay-catatan').value.trim();

    if (rec.pembayaran.status === 'lunas' && rec.pembayaran.totalBiaya > 0) {
      const computed = computePayment(rec);
      if (computed.sisa > 0 && rec.pembayaran.riwayat.length === 0) {
        rec.pembayaran.totalDibayar = rec.pembayaran.totalBiaya;
      }
      if (!rec.pembayaran.tanggalLunas) rec.pembayaran.tanggalLunas = todayISO();
    }
    persistData('Pengaturan pembayaran tersimpan.');
    refreshDetailModal();
    renderCurrentView();
  });

  const markLunasBtn = document.getElementById('btn-mark-lunas');
  if (markLunasBtn) markLunasBtn.addEventListener('click', () => {
    const computed = computePayment(rec);
    const totalBiaya = Math.max(computed.totalBiaya, Number(document.getElementById('pay-total-biaya').value) || 0);
    rec.pembayaran.totalBiaya = totalBiaya;
    const sisa = Math.max(0, totalBiaya - computed.totalDibayar);
    if (sisa > 0) {
      rec.pembayaran.riwayat.push({
        id: makeId('pay'),
        tanggal: todayISO(),
        jumlah: sisa,
        metode: 'Transfer Bank',
        catatan: 'Pelunasan otomatis'
      });
    }
    rec.pembayaran.totalDibayar = totalBiaya;
    rec.pembayaran.status = 'lunas';
    rec.pembayaran.tanggalLunas = todayISO();
    rec.tahap = 'selesai';
    persistData('Berkas ditandai Lunas.');
    refreshDetailModal();
    renderCurrentView();
  });

  const addPayForm = document.getElementById('form-add-payment');
  if (addPayForm) addPayForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const jumlah = Math.max(0, Number(document.getElementById('add-pay-amount').value) || 0);
    if (jumlah <= 0) return;
    const tanggal = document.getElementById('add-pay-date').value || todayISO();
    const metode = document.getElementById('add-pay-method').value;
    const catatan = document.getElementById('add-pay-note').value.trim();

    const currentBiaya = Math.max(0, Number(document.getElementById('pay-total-biaya').value) || rec.pembayaran.totalBiaya || 0);
    rec.pembayaran.totalBiaya = currentBiaya;
    rec.pembayaran.riwayat.push({ id: makeId('pay'), tanggal, jumlah, metode, catatan });

    const updated = computePayment(rec);
    rec.pembayaran.totalDibayar = updated.totalDibayar;
    if (updated.totalBiaya > 0 && updated.sisa === 0) {
      rec.pembayaran.status = 'lunas';
      rec.pembayaran.tanggalLunas = tanggal;
    } else {
      rec.pembayaran.status = 'sudah_dibayar';
    }
    rec.tahap = 'selesai';
    persistData('Pembayaran baru tercatat.');
    refreshDetailModal();
    renderCurrentView();
  });

  body.querySelectorAll('[data-remove-pay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.removePay;
      rec.pembayaran.riwayat = rec.pembayaran.riwayat.filter((x) => x.id !== pid);
      const updated = computePayment(rec);
      rec.pembayaran.totalDibayar = updated.totalDibayar;
      if (updated.totalDibayar === 0) rec.pembayaran.status = 'belum_lunas';
      else if (updated.sisa > 0) rec.pembayaran.status = 'sudah_dibayar';
      persistData('Riwayat pembayaran dihapus.');
      refreshDetailModal();
      renderCurrentView();
    });
  });
}

/* ========================
   PRINT RINGKASAN / KWITANSI
   ======================== */
function printRecord(rec) {
  const pay = computePayment(rec);
  const printArea = document.getElementById('print-area');
  printArea.innerHTML = `
    <div class="print-header">
      <div>
        <h1>Kantor Notaris &amp; PPAT</h1>
        <p>Ringkasan Berkas &amp; Status Pembayaran (${esc(rec.keperluan)})</p>
      </div>
      <div style="text-align:right;">
        <strong>${esc(rec.noBerkas)}</strong><br />
        <span>Dicetak: ${formatDate(todayISO())}</span>
      </div>
    </div>

    <div class="print-section">
      <h2>Informasi Client</h2>
      <table class="print-table">
        <tr><th width="30%">Nama Client</th><td>${esc(rec.namaClient)}</td></tr>
        <tr><th>Keperluan</th><td>${esc(rec.keperluan)}</td></tr>
        <tr><th>No. Telepon</th><td>${esc(rec.noHp || '-')}</td></tr>
        <tr><th>Lokasi / Objek Tanah</th><td>${esc(rec.lokasiObjek || '-')}</td></tr>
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
      <h2>Progres Instansi</h2>
      <table class="print-table">
        <thead><tr><th>Instansi</th><th>Status</th><th>Tanggal</th><th>Keterangan / Catatan</th></tr></thead>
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
      <h2>Rincian Pembayaran (${paymentBadgeInfo(pay.status).label})</h2>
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
    document.getElementById('notaris-modal-title').textContent = 'Edit Akta Notaris';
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
    persistData('Akta Notaris diperbarui.');
  } else {
    STATE.data.notaris.unshift({
      id: makeId('not'),
      noBerkas: Store.nextNoBerkas(STATE.data, 'NOT'),
      ...payload
    });
    persistData('Akta Notaris baru ditambahkan.');
  }
  closeModal('notaris-form-modal');
  renderCurrentView();
}

/* ========================
   INITIALIZATION
   ======================== */
document.addEventListener('DOMContentLoaded', () => {
  STATE.data = Store.load();
  STATE.ghConfig = GitHubSync.loadConfig();
  checkSession();
  renderAuthState();

  // Login form
  document.getElementById('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('login-username').value.trim();
    const p = document.getElementById('login-password').value;
    const errEl = document.getElementById('login-error');

    if (u === AUTH_CREDENTIALS.username && p === AUTH_CREDENTIALS.password) {
      errEl.classList.add('hidden');
      STATE.user = { username: u, loginAt: new Date().toISOString() };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(STATE.user));
      localStorage.setItem(SESSION_KEY, JSON.stringify(STATE.user));
      showToast('Selamat datang kembali, ' + u + '.', 'success');
      renderAuthState();
    } else {
      errEl.textContent = 'Nama notaris atau password tidak sesuai.';
      errEl.classList.remove('hidden');
    }
  });

  // Toggle password visibility
  document.getElementById('toggle-password').addEventListener('click', () => {
    const inp = document.getElementById('login-password');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  // Logout
  document.getElementById('logout-btn').addEventListener('click', () => {
    askConfirm('Keluar dari Aplikasi', 'Apakah Anda yakin ingin keluar dari sesi saat ini?', () => {
      STATE.user = null;
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
      document.getElementById('login-form').reset();
      renderAuthState();
    });
  });

  // Jenis switcher
  document.querySelectorAll('.jenis-btn').forEach((btn) => {
    btn.addEventListener('click', () => setJenis(btn.dataset.jenis));
  });

  // Sidebar navigation
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', () => setView(item.dataset.view));
  });

  // Mobile sidebar
  document.getElementById('open-sidebar-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').classList.remove('hidden');
  });
  document.getElementById('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  // Topbar actions
  document.getElementById('quick-push-btn').addEventListener('click', () => {
    const token = GitHubSync.getToken();
    executeGitHubPush(STATE.ghConfig, token);
  });
  document.getElementById('quick-export-btn').addEventListener('click', () => {
    Store.exportToFile(STATE.data);
    showToast('File JSON cadangan berhasil diunduh.', 'success');
  });
  document.getElementById('primary-add-btn').addEventListener('click', () => {
    if (STATE.jenis === 'NOTARIS') openNotarisFormModal();
    else openPpatFormModal();
  });

  // Modal closers
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.closeModal));
  });

  // Forms
  document.getElementById('ppat-form').addEventListener('submit', handlePpatFormSubmit);
  document.getElementById('notaris-form').addEventListener('submit', handleNotarisFormSubmit);

  // Detail modal header actions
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
    askConfirm('Hapus Berkas PPAT', `Hapus berkas "${rec.namaClient}" (${rec.noBerkas}) secara permanen?`, () => {
      STATE.data.ppat = STATE.data.ppat.filter((x) => x.id !== rec.id);
      STATE.activeDetailId = null;
      closeModal('ppat-detail-modal');
      persistData('Berkas PPAT berhasil dihapus.');
      renderCurrentView();
    });
  });

  // Confirm modal OK
  document.getElementById('confirm-ok-btn').addEventListener('click', () => {
    const cb = STATE.confirmCallback;
    STATE.confirmCallback = null;
    closeModal('confirm-modal');
    if (typeof cb === 'function') cb();
  });

  // Escape key closes topmost modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const open = Array.from(document.querySelectorAll('.modal:not(.hidden)'));
      if (open.length) closeModal(open[open.length - 1].id);
    }
  });
});
