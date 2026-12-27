/* ==========================================================
   SiNotaris & PPAT — Modular Split JSON Storage & Sync Layer
   ========================================================== */

const LEGACY_STORAGE_KEY = 'sinotaris_ppat_json_v1';
const SESSION_KEY = 'sinotaris_session_v1';
const THEME_KEY = 'sinotaris_theme_v1';
const SYNC_CHANNEL_NAME = 'sinotaris_sync_v2';

const SLICE_STORAGE_KEYS = {
  meta: 'sinotaris_v2_meta',
  ppat_masuk: 'sinotaris_v2_ppat_masuk',
  ppat_siap: 'sinotaris_v2_ppat_siap',
  ppat_diproses: 'sinotaris_v2_ppat_diproses',
  ppat_selesai: 'sinotaris_v2_ppat_selesai',
  pembayaran: 'sinotaris_v2_pembayaran',
  notaris: 'sinotaris_v2_notaris'
};

const DATA_SLICE_NAMES = [
  'ppat_masuk',
  'ppat_siap',
  'ppat_diproses',
  'ppat_selesai',
  'pembayaran',
  'notaris'
];

const SLICE_PATHS = {
  meta: 'data/meta.json',
  ppat_masuk: 'data/ppat-masuk.json',
  ppat_siap: 'data/ppat-siap.json',
  ppat_diproses: 'data/ppat-diproses.json',
  ppat_selesai: 'data/ppat-selesai.json',
  pembayaran: 'data/pembayaran.json',
  notaris: 'data/notaris.json'
};

const DEFAULT_BERKAS_MASUK = [
  { id: 'pbb', label: 'Pajak PBB' },
  { id: 'ktp1', label: 'Foto KTP Pihak Pertama' },
  { id: 'ktp2', label: 'Foto KTP Pihak Kedua' },
  { id: 'sertifikat', label: 'Sertifikat Tanah' }
];

const DEFAULT_BERKAS_SIAP = [
  { id: 'akta', label: 'Akta Balik Nama', instansi: 'BPN' },
  { id: 'pbb_siap', label: 'PBB', instansi: 'Dispenda' },
  { id: 'bphtb', label: 'BPHTB', instansi: 'Dispenda' },
  { id: 'pph', label: 'PPh / SSP', instansi: 'KPP' },
  { id: 'foto_ktp', label: 'Foto KTP', instansi: 'BPN' },
  { id: 'surat_kuasa', label: 'Surat Kuasa', instansi: 'BPN' },
  { id: 'ktp_kuasa', label: 'KTP Kuasa', instansi: 'BPN' }
];

function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function nowISO() {
  return new Date().toISOString();
}

function makeId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function stageToSlice(tahap) {
  if (tahap === 'siap') return 'ppat_siap';
  if (tahap === 'diproses') return 'ppat_diproses';
  if (tahap === 'selesai') return 'ppat_selesai';
  return 'ppat_masuk';
}

function createDefaultMasukItems() {
  return DEFAULT_BERKAS_MASUK.map((item) => ({
    id: item.id,
    label: item.label,
    checked: false,
    fileName: '',
    fileData: '',
    catatan: ''
  }));
}

function createDefaultSiapItems() {
  return DEFAULT_BERKAS_SIAP.map((item) => ({
    id: item.id,
    label: item.label,
    instansi: item.instansi || 'BPN',
    checked: false,
    tanggal: '',
    catatan: ''
  }));
}

function createDefaultProses() {
  return {
    dispenda: { status: 'menunggu', catatan: '', updatedAt: '' },
    kpp: { status: 'menunggu', catatan: '', updatedAt: '' },
    bpn: { status: 'menunggu', catatan: '', updatedAt: '' }
  };
}

function createDefaultPembayaran() {
  return {
    status: 'belum_lunas', // otomatis: 'belum_lunas' | 'sudah_dibayar' | 'lunas'
    totalBiaya: 0,
    totalDibayar: 0,
    tanggalLunas: '',
    catatan: '',
    riwayat: []
  };
}

/* Status pembayaran 100% OTOMATIS berdasarkan nominal:
   - Belum dibayar (totalDibayar === 0) => belum_lunas
   - Sudah dibayar sebagian (totalDibayar > 0 && (totalBiaya === 0 || totalDibayar < totalBiaya)) => sudah_dibayar
   - Sudah dibayar semua (totalBiaya > 0 && totalDibayar >= totalBiaya) => lunas
*/
function computePayment(recordOrPay) {
  const p = recordOrPay && recordOrPay.pembayaran
    ? recordOrPay.pembayaran
    : (recordOrPay && typeof recordOrPay === 'object' && 'totalBiaya' in recordOrPay
        ? recordOrPay
        : createDefaultPembayaran());

  const totalBiaya = Math.max(0, Number(p.totalBiaya) || 0);
  const riwayat = Array.isArray(p.riwayat) ? p.riwayat : [];
  const sumRiwayat = riwayat.reduce((acc, r) => acc + Math.max(0, Number(r.jumlah) || 0), 0);
  const totalDibayar = riwayat.length > 0 ? sumRiwayat : Math.max(0, Number(p.totalDibayar) || 0);
  const sisa = Math.max(0, totalBiaya - totalDibayar);

  let status = 'belum_lunas';
  if (totalDibayar <= 0) {
    status = 'belum_lunas';
  } else if (totalBiaya > 0 && totalDibayar >= totalBiaya) {
    status = 'lunas';
  } else {
    status = 'sudah_dibayar';
  }

  return { totalBiaya, totalDibayar, sisa, status, riwayat };
}

function formatSertifikat(sertifikat) {
  if (!sertifikat || typeof sertifikat !== 'object') return '';
  const jenisRaw = sertifikat.jenis === 'Lainnya'
    ? String(sertifikat.jenisCustom || '').trim()
    : String(sertifikat.jenis || '').trim();
  const nomor = String(sertifikat.nomor || '').trim();
  const kelurahan = String(sertifikat.kelurahan || '').trim().replace(/^kel\.?\s*/i, '');
  if (!nomor && !kelurahan) return '';
  const prefix = jenisRaw ? `${jenisRaw} ` : '';
  if (nomor && kelurahan) return `${prefix}${nomor}/${kelurahan}`;
  if (nomor) return `${prefix}${nomor}`;
  return kelurahan;
}

function parseLokasiObjek(lokasiStr) {
  const raw = String(lokasiStr || '').trim();
  if (!raw) return { jenis: 'SHM', jenisCustom: '', nomor: '', kelurahan: '' };
  const match = raw.match(/^(SHM|NIB|SHGB|SHP|HGU|Letter C|SHMRS)\s*(?:No\.?\s*)?([^/]+?)(?:\s*\/\s*(?:Kel\.?\s*)?(.+))?$/i);
  if (match) {
    return {
      jenis: match[1].toUpperCase() === 'LETTER C' ? 'Letter C' : match[1].toUpperCase(),
      jenisCustom: '',
      nomor: (match[2] || '').trim(),
      kelurahan: (match[3] || '').trim()
    };
  }
  const slashParts = raw.split('/');
  if (slashParts.length >= 2) {
    return {
      jenis: 'Lainnya',
      jenisCustom: '',
      nomor: slashParts[0].trim(),
      kelurahan: slashParts.slice(1).join('/').replace(/^kel\.?\s*/i, '').trim()
    };
  }
  return { jenis: 'SHM', jenisCustom: '', nomor: raw, kelurahan: '' };
}

function allProcessStepsDone(record) {
  if (!record || !record.proses) return false;
  return (
    record.proses.dispenda?.status === 'selesai' &&
    record.proses.kpp?.status === 'selesai' &&
    record.proses.bpn?.status === 'selesai'
  );
}

function normalizePpatRecord(r, payOverride = null) {
  const masuk = Array.isArray(r.berkasMasuk) && r.berkasMasuk.length ? r.berkasMasuk : createDefaultMasukItems();
  const rawSiap = Array.isArray(r.berkasSiap) && r.berkasSiap.length ? r.berkasSiap : createDefaultSiapItems();
  const defaultInstansiMap = DEFAULT_BERKAS_SIAP.reduce((acc, item) => {
    acc[item.id] = item.instansi;
    return acc;
  }, {});
  const siap = rawSiap.map((item) => ({
    ...item,
    instansi: item.instansi || defaultInstansiMap[item.id] || 'BPN'
  }));
  const proses = r.proses && typeof r.proses === 'object'
    ? {
        dispenda: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.dispenda || {}) },
        kpp: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.kpp || {}) },
        bpn: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.bpn || {}) }
      }
    : createDefaultProses();

  const rawPay = payOverride || r.pembayaran || {};
  const payObj = { ...createDefaultPembayaran(), ...rawPay };
  if (!Array.isArray(payObj.riwayat)) payObj.riwayat = [];
  const calc = computePayment(payObj);
  payObj.totalBiaya = calc.totalBiaya;
  payObj.totalDibayar = calc.totalDibayar;
  payObj.status = calc.status;

  let tahap = ['masuk', 'siap', 'diproses', 'selesai'].includes(r.tahap) ? r.tahap : 'masuk';
  if (allProcessStepsDone({ proses })) tahap = 'selesai';

  const sertifikat = r.sertifikat && typeof r.sertifikat === 'object'
    ? {
        jenis: r.sertifikat.jenis || 'SHM',
        jenisCustom: r.sertifikat.jenisCustom || '',
        nomor: r.sertifikat.nomor || '',
        kelurahan: r.sertifikat.kelurahan || ''
      }
    : parseLokasiObjek(r.lokasiObjek);

  return {
    id: r.id || makeId('ppat'),
    noBerkas: r.noBerkas || 'PPAT-000',
    namaClient: r.namaClient || 'Tanpa Nama',
    noHp: r.noHp || '',
    keperluan: r.keperluan === 'Hibah' ? 'Hibah' : 'Balik Nama',
    sertifikat,
    lokasiObjek: formatSertifikat(sertifikat) || r.lokasiObjek || '',
    tanggalMasuk: r.tanggalMasuk || todayISO(),
    catatanAwal: r.catatanAwal || '',
    tahap,
    berkasMasuk: masuk,
    berkasSiap: siap,
    proses,
    pembayaran: payObj
  };
}

function createEmptyMeta(ts = nowISO()) {
  return {
    version: 2,
    updatedAt: ts,
    counters: { ppat: 0, notaris: 0 },
    files: {
      ppat_masuk: ts,
      ppat_siap: ts,
      ppat_diproses: ts,
      ppat_selesai: ts,
      pembayaran: ts,
      notaris: ts
    }
  };
}

function extractMaxNum(list) {
  let maxNum = 0;
  for (const item of list || []) {
    const m = String(item.noBerkas || '').match(/(\d+)$/);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  return maxNum;
}

function createEmptyStore() {
  const ts = nowISO();
  return {
    version: 2,
    updatedAt: ts,
    meta: createEmptyMeta(ts),
    ppat: [],
    notaris: []
  };
}

function createSeedStore() {
  const ts = nowISO();
  const demoPpat = [
    {
      id: 'ppat-demo-1',
      noBerkas: 'PPAT-2026-001',
      namaClient: 'Budi Santoso',
      noHp: '081234567890',
      keperluan: 'Balik Nama',
      lokasiObjek: 'SHM 01234/Sukamaju',
      tanggalMasuk: '2026-12-10',
      catatanAwal: 'Data contoh.',
      tahap: 'selesai',
      berkasMasuk: [
        { id: 'pbb', label: 'Pajak PBB', checked: true, fileName: '', fileData: '', catatan: '' },
        { id: 'ktp1', label: 'Foto KTP Pihak Pertama', checked: true, fileName: '', fileData: '', catatan: '' },
        { id: 'ktp2', label: 'Foto KTP Pihak Kedua', checked: true, fileName: '', fileData: '', catatan: '' },
        { id: 'sertifikat', label: 'Sertifikat Tanah', checked: true, fileName: '', fileData: '', catatan: '' }
      ],
      berkasSiap: DEFAULT_BERKAS_SIAP.map((d) => ({ ...d, checked: true, tanggal: '2026-12-12', catatan: '' })),
      proses: {
        dispenda: { status: 'selesai', catatan: 'BPHTB selesai.', updatedAt: '2026-12-15' },
        kpp: { status: 'selesai', catatan: 'PPh terverifikasi.', updatedAt: '2026-12-18' },
        bpn: { status: 'selesai', catatan: 'Sertifikat terbit.', updatedAt: '2026-12-23' }
      },
      pembayaran: {
        status: 'sudah_dibayar',
        totalBiaya: 7500000,
        totalDibayar: 5000000,
        tanggalLunas: '',
        catatan: 'Sisa saat ambil sertifikat.',
        riwayat: [
          { id: 'pay-demo-1', tanggal: '2026-12-10', jumlah: 3000000, metode: 'Transfer Bank', catatan: 'DP Awal' },
          { id: 'pay-demo-2', tanggal: '2026-12-18', jumlah: 2000000, metode: 'Tunai', catatan: 'Termin 2' }
        ]
      }
    }
  ].map((r) => normalizePpatRecord(r));

  const demoNotaris = [
    {
      id: 'not-demo-1',
      noBerkas: 'NOT-2026-001',
      namaClient: 'PT Maju Sejahtera',
      jenisAkta: 'Pendirian PT / CV',
      status: 'Proses AHU / Instansi',
      tanggalMasuk: '2026-12-20',
      noHp: '081987654321',
      catatan: 'Data contoh.'
    }
  ];

  const meta = createEmptyMeta(ts);
  meta.counters = { ppat: 1, notaris: 1 };
  return { version: 2, updatedAt: ts, meta, ppat: demoPpat, notaris: demoNotaris };
}

function stripPembayaran(rec) {
  const { pembayaran, ...rest } = rec;
  return rest;
}

function splitStoreToSlices(store) {
  const ppat_masuk = [];
  const ppat_siap = [];
  const ppat_diproses = [];
  const ppat_selesai = [];
  const pembayaran = {};

  for (const r of store.ppat || []) {
    const clean = stripPembayaran(r);
    if (r.pembayaran) pembayaran[r.id] = r.pembayaran;
    const s = stageToSlice(r.tahap);
    if (s === 'ppat_masuk') ppat_masuk.push(clean);
    else if (s === 'ppat_siap') ppat_siap.push(clean);
    else if (s === 'ppat_diproses') ppat_diproses.push(clean);
    else ppat_selesai.push(clean);
  }

  return {
    ppat_masuk,
    ppat_siap,
    ppat_diproses,
    ppat_selesai,
    pembayaran,
    notaris: Array.isArray(store.notaris) ? store.notaris : []
  };
}

function joinSlicesToStore(meta, sliceMap) {
  const payItems = (sliceMap.pembayaran && typeof sliceMap.pembayaran === 'object') ? sliceMap.pembayaran : {};
  const allPpat = [
    ...(Array.isArray(sliceMap.ppat_masuk) ? sliceMap.ppat_masuk : []),
    ...(Array.isArray(sliceMap.ppat_siap) ? sliceMap.ppat_siap : []),
    ...(Array.isArray(sliceMap.ppat_diproses) ? sliceMap.ppat_diproses : []),
    ...(Array.isArray(sliceMap.ppat_selesai) ? sliceMap.ppat_selesai : [])
  ].map((r) => normalizePpatRecord(r, payItems[r.id]));

  const notaris = Array.isArray(sliceMap.notaris) ? sliceMap.notaris : [];
  const safeMeta = meta && typeof meta === 'object' ? { ...createEmptyMeta(meta.updatedAt || nowISO()), ...meta } : createEmptyMeta();
  safeMeta.counters = {
    ppat: Math.max(Number(safeMeta.counters?.ppat) || 0, extractMaxNum(allPpat)),
    notaris: Math.max(Number(safeMeta.counters?.notaris) || 0, extractMaxNum(notaris))
  };
  safeMeta.files = { ...createEmptyMeta(safeMeta.updatedAt).files, ...(safeMeta.files || {}) };

  return {
    version: 2,
    updatedAt: safeMeta.updatedAt,
    meta: safeMeta,
    ppat: allPpat,
    notaris
  };
}

function parseCombinedJson(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Format JSON tidak valid.');
  }
  const ts = parsed.updatedAt || nowISO();
  const ppat = Array.isArray(parsed.ppat) ? parsed.ppat.map((r) => normalizePpatRecord(r)) : [];
  const notaris = Array.isArray(parsed.notaris) ? parsed.notaris : [];
  const meta = createEmptyMeta(ts);
  meta.counters = {
    ppat: Math.max(Number(parsed.meta?.counters?.ppat) || 0, extractMaxNum(ppat)),
    notaris: Math.max(Number(parsed.meta?.counters?.notaris) || 0, extractMaxNum(notaris))
  };
  return { version: 2, updatedAt: ts, meta, ppat, notaris };
}

const Store = {
  readLocalSlice(sliceName) {
    try {
      const raw = localStorage.getItem(SLICE_STORAGE_KEYS[sliceName]);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  writeLocalSlice(sliceName, payload) {
    try {
      localStorage.setItem(SLICE_STORAGE_KEYS[sliceName], JSON.stringify(payload));
      return true;
    } catch (err) {
      console.error(`Gagal simpan slice ${sliceName}:`, err);
      return false;
    }
  },

  hasLocalV2() {
    return Boolean(localStorage.getItem(SLICE_STORAGE_KEYS.meta));
  },

  load() {
    // 1. Jika sudah ada format split v2 di localStorage, muat langsung (cepat)
    if (this.hasLocalV2()) {
      const meta = this.readLocalSlice('meta');
      const sliceMap = {};
      for (const s of DATA_SLICE_NAMES) {
        const obj = this.readLocalSlice(s);
        sliceMap[s] = obj && 'items' in obj ? obj.items : (s === 'pembayaran' ? {} : []);
      }
      return joinSlicesToStore(meta, sliceMap);
    }

    // 2. Migrasi otomatis dari format lama v1 jika ada
    try {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const migrated = parseCombinedJson(legacyRaw);
        this.saveSlices(migrated, DATA_SLICE_NAMES);
        return migrated;
      }
    } catch { /* abaikan */ }

    // 3. Fallback kosong / awal (remote sync akan langsung mengisi data terbaru!)
    return createEmptyStore();
  },

  saveSlices(store, sliceNames = DATA_SLICE_NAMES) {
    const ts = nowISO();
    const list = Array.from(new Set(sliceNames.filter((s) => DATA_SLICE_NAMES.includes(s))));
    if (!store.meta) store.meta = createEmptyMeta(ts);
    store.meta.version = 2;
    store.meta.updatedAt = ts;
    store.updatedAt = ts;
    if (!store.meta.files) store.meta.files = createEmptyMeta(ts).files;

    const slices = splitStoreToSlices(store);
    let ok = true;
    for (const s of list) {
      store.meta.files[s] = ts;
      const saved = this.writeLocalSlice(s, { version: 2, updatedAt: ts, items: slices[s] });
      if (!saved) ok = false;
    }
    if (!this.writeLocalSlice('meta', store.meta)) ok = false;
    return { ok, updatedSlices: list, ts };
  },

  exportToFile(store) {
    const payload = {
      version: 2,
      updatedAt: store.updatedAt || nowISO(),
      meta: store.meta,
      ppat: store.ppat,
      notaris: store.notaris
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-notaris-ppat-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  parseImportedJson(text) {
    return parseCombinedJson(text);
  },

  empty() {
    return createEmptyStore();
  },

  seed() {
    return createSeedStore();
  },

  peekNextNoBerkas(store, prefix = 'PPAT') {
    const key = prefix === 'PPAT' ? 'ppat' : 'notaris';
    const year = new Date().getFullYear();
    const list = key === 'ppat' ? store.ppat : store.notaris;
    const next = Math.max(Number(store.meta?.counters?.[key]) || 0, extractMaxNum(list)) + 1;
    return `${prefix}-${year}-${String(next).padStart(3, '0')}`;
  },

  consumeNextNoBerkas(store, prefix = 'PPAT') {
    const key = prefix === 'PPAT' ? 'ppat' : 'notaris';
    if (!store.meta) store.meta = createEmptyMeta();
    if (!store.meta.counters) store.meta.counters = { ppat: 0, notaris: 0 };
    const list = key === 'PPAT' ? store.ppat : store.notaris;
    const next = Math.max(Number(store.meta.counters[key]) || 0, extractMaxNum(list)) + 1;
    store.meta.counters[key] = next;
    const year = new Date().getFullYear();
    return `${prefix}-${year}-${String(next).padStart(3, '0')}`;
  },

  compressImageFile(file) {
    return new Promise((resolve) => {
      if (!file.type.startsWith('image/')) {
        resolve({ fileName: file.name, fileData: '' });
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 480;
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve({ fileName: file.name, fileData: canvas.toDataURL('image/jpeg', 0.62) });
        };
        img.onerror = () => resolve({ fileName: file.name, fileData: '' });
        img.src = e.target.result;
      };
      reader.onerror = () => resolve({ fileName: file.name, fileData: '' });
      reader.readAsDataURL(file);
    });
  }
};

/* ==========================================================
   GitHub REST Contents API — Real-Time Split Slice Sync
   ========================================================== */
const GH_CONFIG_KEY = 'sinotaris_gh_config_v1';
const GH_TOKEN_SESSION_KEY = 'sinotaris_gh_token_session_v1';
const GH_TOKEN_LOCAL_KEY = 'sinotaris_gh_token_local_v1';

const DEFAULT_GH_CONFIG = {
  owner: 'velo9090',
  repo: 'notaris-project.github.io',
  branch: 'main',
  rememberToken: false,
  lastPushAt: '',
  lastCommitUrl: ''
};

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function encodeRepoPath(path) {
  return String(path || '').split('/').map((s) => encodeURIComponent(s.trim())).filter(Boolean).join('/');
}

function translateGitHubError(status, apiMsg) {
  if (status === 401) return 'Token GitHub tidak valid atau kedaluwarsa (HTTP 401).';
  if (status === 403) return 'Akses ditolak (HTTP 403). Pastikan izin Contents: Read and write aktif.';
  if (status === 404) return 'Repository, branch, atau file tidak ditemukan (HTTP 404).';
  if (status === 409) return 'Konflik sinkronisasi (HTTP 409). Sedang menyinkronkan ulang.';
  return `Gagal terhubung ke GitHub (HTTP ${status})${apiMsg ? ': ' + apiMsg : '.'}`;
}

const GitHubSync = {
  loadConfig() {
    try {
      const raw = localStorage.getItem(GH_CONFIG_KEY);
      return { ...DEFAULT_GH_CONFIG, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
      return { ...DEFAULT_GH_CONFIG };
    }
  },

  saveConfig(cfg) {
    const clean = {
      owner: String(cfg.owner || DEFAULT_GH_CONFIG.owner).trim(),
      repo: String(cfg.repo || DEFAULT_GH_CONFIG.repo).trim(),
      branch: String(cfg.branch || DEFAULT_GH_CONFIG.branch).trim(),
      rememberToken: Boolean(cfg.rememberToken),
      lastPushAt: cfg.lastPushAt || '',
      lastCommitUrl: cfg.lastCommitUrl || ''
    };
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(clean));
    return clean;
  },

  getToken() {
    return sessionStorage.getItem(GH_TOKEN_SESSION_KEY) || localStorage.getItem(GH_TOKEN_LOCAL_KEY) || '';
  },

  setToken(token, remember = false) {
    const clean = String(token || '').trim();
    sessionStorage.removeItem(GH_TOKEN_SESSION_KEY);
    localStorage.removeItem(GH_TOKEN_LOCAL_KEY);
    if (!clean) return;
    if (remember) localStorage.setItem(GH_TOKEN_LOCAL_KEY, clean);
    else sessionStorage.setItem(GH_TOKEN_SESSION_KEY, clean);
  },

  clearToken() {
    sessionStorage.removeItem(GH_TOKEN_SESSION_KEY);
    localStorage.removeItem(GH_TOKEN_LOCAL_KEY);
  },

  headers(token) {
    const h = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  },

  async testConnection(cfg, token) {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, {
      method: 'GET',
      headers: this.headers(token),
      cache: 'no-store'
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(translateGitHubError(res.status, body.message));
    return {
      fullName: body.full_name,
      defaultBranch: body.default_branch,
      canPush: Boolean(body.permissions && body.permissions.push)
    };
  },

  async fetchFileJson(cfg, path, token = '') {
    const owner = encodeURIComponent(cfg.owner);
    const repo = encodeURIComponent(cfg.repo);
    const ref = encodeURIComponent(cfg.branch);
    const encPath = encodeRepoPath(path);
    const ts = Date.now();

    // 1. Jika ada token → GitHub Contents API (tanpa cache CDN, 100% real-time!)
    if (token) {
      const apiRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${encPath}?ref=${ref}&_=${ts}`, {
        method: 'GET',
        headers: this.headers(token),
        cache: 'no-store'
      });
      if (apiRes.ok) {
        const body = await apiRes.json().catch(() => ({}));
        if (body.content) return JSON.parse(base64ToUtf8(body.content));
      } else if (apiRes.status === 404) {
        return null;
      }
    }

    // 2. Fallback publik tanpa token (Pages same-origin + raw GitHub)
    const urls = [
      `./${path}?t=${ts}`,
      `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encPath}?t=${ts}`
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url, { method: 'GET', cache: 'no-store' });
        if (!res.ok) continue;
        return await res.json();
      } catch { /* lanjut */ }
    }
    return null;
  },

  async putFileJson(cfg, token, path, payloadObj, message) {
    const owner = encodeURIComponent(cfg.owner);
    const repo = encodeURIComponent(cfg.repo);
    const ref = encodeURIComponent(cfg.branch);
    const encPath = encodeRepoPath(path);
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encPath}`;
    const content = utf8ToBase64(JSON.stringify(payloadObj, null, 2) + '\n');

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let existingSha = '';
      const getRes = await fetch(`${apiUrl}?ref=${ref}&_=${Date.now()}`, {
        method: 'GET',
        headers: this.headers(token),
        cache: 'no-store'
      });
      if (getRes.ok) {
        const getBody = await getRes.json().catch(() => ({}));
        existingSha = getBody.sha || '';
      } else if (getRes.status !== 404) {
        const errBody = await getRes.json().catch(() => ({}));
        throw new Error(translateGitHubError(getRes.status, errBody.message));
      }

      const body = { message, content, branch: cfg.branch };
      if (existingSha) body.sha = existingSha;

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: { ...this.headers(token), 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (putRes.status === 409 && attempt === 0) continue; // retry dengan SHA terbaru
      const putBody = await putRes.json().catch(() => ({}));
      if (!putRes.ok) throw new Error(translateGitHubError(putRes.status, putBody.message));
      return {
        commitUrl: (putBody.commit && putBody.commit.html_url) || '',
        pushedAt: nowISO()
      };
    }
    throw new Error('Gagal memperbarui file karena konflik versi berulang.');
  },

  async pushSlices(cfg, token, store, sliceNames, commitMsg = '') {
    if (!token) throw new Error('Kunci akses GitHub belum diisi.');
    const slices = splitStoreToSlices(store);
    const ts = store.meta?.updatedAt || nowISO();
    const list = Array.from(new Set(sliceNames.filter((s) => DATA_SLICE_NAMES.includes(s))));
    let lastRes = null;

    // Push hanya file slice yang berubah
    for (const s of list) {
      lastRes = await this.putFileJson(
        cfg,
        token,
        SLICE_PATHS[s],
        { version: 2, updatedAt: ts, items: slices[s] },
        commitMsg || `update: ${s}`
      );
    }
    // Lalu push meta.json (indeks versi & counter kecil ~300 byte)
    lastRes = await this.putFileJson(
      cfg,
      token,
      SLICE_PATHS.meta,
      store.meta,
      commitMsg || `update: meta`
    );
    return lastRes;
  },

  async syncFromRemote(cfg, token, localStore, { forceAll = false } = {}) {
    const remoteMeta = await this.fetchFileJson(cfg, SLICE_PATHS.meta, token);

    // Fallback: jika meta.json belum ada, coba file lama data/data.json
    if (!remoteMeta || typeof remoteMeta !== 'object' || !remoteMeta.files) {
      const legacy = await this.fetchFileJson(cfg, 'data/data.json', token);
      if (legacy && (Array.isArray(legacy.ppat) || Array.isArray(legacy.notaris))) {
        return { changed: true, store: parseCombinedJson(JSON.stringify(legacy)) };
      }
      return { changed: false, store: localStore };
    }

    const localHasV2 = Store.hasLocalV2();
    const localFiles = localStore?.meta?.files || {};
    const remoteFiles = remoteMeta.files || {};

    const toFetch = DATA_SLICE_NAMES.filter((s) => {
      if (forceAll || !localHasV2) return true;
      return remoteFiles[s] && remoteFiles[s] !== localFiles[s];
    });

    if (toFetch.length === 0 && !forceAll && localHasV2) {
      return { changed: false, store: localStore };
    }

    // Muat slice lokal yang tidak berubah + unduh hanya slice yang berubah secara paralel
    const sliceMap = {};
    await Promise.all(
      DATA_SLICE_NAMES.map(async (s) => {
        if (toFetch.includes(s)) {
          const obj = await this.fetchFileJson(cfg, SLICE_PATHS[s], token);
          const items = obj && 'items' in obj ? obj.items : (s === 'pembayaran' ? {} : []);
          sliceMap[s] = items;
          Store.writeLocalSlice(s, { version: 2, updatedAt: remoteFiles[s] || remoteMeta.updatedAt, items });
        } else {
          const localObj = Store.readLocalSlice(s);
          sliceMap[s] = localObj && 'items' in localObj ? localObj.items : (s === 'pembayaran' ? {} : []);
        }
      })
    );

    Store.writeLocalSlice('meta', remoteMeta);
    return {
      changed: true,
      updatedSlices: toFetch,
      store: joinSlicesToStore(remoteMeta, sliceMap)
    };
  }
};
