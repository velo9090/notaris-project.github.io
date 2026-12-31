/* ==========================================================
   SiNotaris & PPAT — Split JSON Storage, SKMHT & Backend Sync
   ========================================================== */

const LEGACY_STORAGE_KEY = 'sinotaris_ppat_json_v1';
const SESSION_KEY = 'sinotaris_session_v1';
const ACTIVITY_KEY = 'sinotaris_last_activity_v1';
const THEME_KEY = 'sinotaris_theme_v1';
const DIRTY_QUEUE_KEY = 'sinotaris_v2_dirty';
const SYNC_CHANNEL_NAME = 'sinotaris_sync_v2';

const SLICE_STORAGE_KEYS = {
  meta: 'sinotaris_v2_meta',
  ppat_masuk: 'sinotaris_v2_ppat_masuk',
  ppat_siap: 'sinotaris_v2_ppat_siap',
  ppat_diproses: 'sinotaris_v2_ppat_diproses',
  ppat_selesai: 'sinotaris_v2_ppat_selesai',
  pembayaran: 'sinotaris_v2_pembayaran',
  notaris: 'sinotaris_v2_notaris',
  skmht: 'sinotaris_v2_skmht'
};

const DATA_SLICE_NAMES = [
  'ppat_masuk',
  'ppat_siap',
  'ppat_diproses',
  'ppat_selesai',
  'pembayaran',
  'notaris',
  'skmht'
];

const SLICE_PATHS = {
  meta: 'data/meta.json',
  ppat_masuk: 'data/ppat-masuk.json',
  ppat_siap: 'data/ppat-siap.json',
  ppat_diproses: 'data/ppat-diproses.json',
  ppat_selesai: 'data/ppat-selesai.json',
  pembayaran: 'data/pembayaran.json',
  notaris: 'data/notaris.json',
  skmht: 'data/skmht.json'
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

const DEFAULT_SKMHT_BERKAS = [
  { id: 'order_bank', label: 'Surat Order / Instruksi dari Bank', pihak: 'Notaris' },
  { id: 'ktp_debitur', label: 'Fotokopi KTP Pemberi Hak Tanggungan & Pasangan', pihak: 'Notaris' },
  { id: 'kk_nikah', label: 'KK & Akta Nikah / Surat Belum Menikah', pihak: 'Notaris' },
  { id: 'npwp_debitur', label: 'NPWP Pemberi Hak Tanggungan', pihak: 'Notaris' },
  { id: 'pk_spk', label: 'Perjanjian Kredit (PK) / SPK Bank', pihak: 'Notaris' },
  { id: 'kuasa_bank', label: 'Surat Kuasa & KTP Kuasa Bank', pihak: 'Notaris' },
  { id: 'akta_skmht', label: 'Akta SKMHT (ditandatangani di Notaris)', pihak: 'Notaris' },
  { id: 'sertifikat_ht', label: 'Sertifikat Tanah Asli (SHM / SHGB / NIB)', pihak: 'PPAT' },
  { id: 'pbb_ht', label: 'SPPT PBB Terbaru & Bukti Lunas', pihak: 'PPAT' },
  { id: 'akta_apht', label: 'Draft / Akta Pemberian Hak Tanggungan (APHT)', pihak: 'PPAT' }
];

function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function nowISO() {
  return new Date().toISOString();
}

function addMonthsISO(isoDate, months = 3) {
  const raw = String(isoDate || todayISO()).split('-').map(Number);
  if (raw.length !== 3 || raw.some(isNaN)) return todayISO();
  const [y, m, d] = raw;
  const targetMonth = (m - 1) + months;
  const targetYear = y + Math.floor(targetMonth / 12);
  const normMonth = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normMonth + 1, 0)).getUTCDate();
  const safeDay = Math.min(d, lastDay);
  return `${targetYear}-${String(normMonth + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function daysUntilISO(targetIso) {
  if (!targetIso) return 9999;
  const t = String(targetIso).split('-').map(Number);
  const n = todayISO().split('-').map(Number);
  if (t.length !== 3 || n.length !== 3) return 9999;
  const targetMs = Date.UTC(t[0], t[1] - 1, t[2]);
  const todayMs = Date.UTC(n[0], n[1] - 1, n[2]);
  return Math.round((targetMs - todayMs) / 86400000);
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

function createDefaultSkmhtBerkas() {
  return DEFAULT_SKMHT_BERKAS.map((item) => ({
    id: item.id,
    label: item.label,
    pihak: item.pihak || 'Notaris',
    checked: false,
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
    status: 'belum_lunas',
    totalBiaya: 0,
    totalDibayar: 0,
    tanggalLunas: '',
    catatan: '',
    riwayat: []
  };
}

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
  if (totalDibayar <= 0) status = 'belum_lunas';
  else if (totalBiaya > 0 && totalDibayar >= totalBiaya) status = 'lunas';
  else status = 'sudah_dibayar';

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
  const siap = rawSiap.map((item) => ({ ...item, instansi: item.instansi || defaultInstansiMap[item.id] || 'BPN' }));
  const proses = r.proses && typeof r.proses === 'object'
    ? {
        dispenda: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.dispenda || {}) },
        kpp: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.kpp || {}) },
        bpn: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.bpn || {}) }
      }
    : createDefaultProses();

  const payObj = { ...createDefaultPembayaran(), ...(payOverride || r.pembayaran || {}) };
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

function normalizeSkmhtRecord(s) {
  const tanggalTerbit = s.tanggalTerbit || todayISO();
  const tanggalTenggat = s.tanggalTenggat || addMonthsISO(tanggalTerbit, 3);
  const sertifikat = s.sertifikat && typeof s.sertifikat === 'object'
    ? {
        jenis: s.sertifikat.jenis || 'SHM',
        jenisCustom: s.sertifikat.jenisCustom || '',
        nomor: s.sertifikat.nomor || '',
        kelurahan: s.sertifikat.kelurahan || ''
      }
    : parseLokasiObjek(s.lokasiObjek);
  const berkas = Array.isArray(s.berkas) && s.berkas.length ? s.berkas : createDefaultSkmhtBerkas();
  const riwayatPerpanjangan = Array.isArray(s.riwayatPerpanjangan) ? s.riwayatPerpanjangan : [];

  return {
    id: s.id || makeId('skmht'),
    noBerkas: s.noBerkas || 'SKMHT-000',
    namaDebitur: s.namaDebitur || 'Tanpa Nama',
    namaBank: s.namaBank || '',
    noHp: s.noHp || '',
    sertifikat,
    lokasiObjek: formatSertifikat(sertifikat) || s.lokasiObjek || '',
    tanggalTerbit,
    tanggalTenggat,
    status: ['Berjalan (Notaris)', 'Proses Akta APHT (PPAT)', 'APHT Selesai'].includes(s.status) ? s.status : 'Berjalan (Notaris)',
    catatan: s.catatan || '',
    berkas,
    riwayatPerpanjangan
  };
}

function createEmptyMeta(ts = nowISO()) {
  return {
    version: 2,
    updatedAt: ts,
    counters: { ppat: 0, notaris: 0, skmht: 0 },
    files: {
      ppat_masuk: ts,
      ppat_siap: ts,
      ppat_diproses: ts,
      ppat_selesai: ts,
      pembayaran: ts,
      notaris: ts,
      skmht: ts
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
  return { version: 2, updatedAt: ts, meta: createEmptyMeta(ts), ppat: [], notaris: [], skmht: [] };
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
    notaris: Array.isArray(store.notaris) ? store.notaris : [],
    skmht: Array.isArray(store.skmht) ? store.skmht : []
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
  const skmht = Array.isArray(sliceMap.skmht) ? sliceMap.skmht.map(normalizeSkmhtRecord) : [];
  const safeMeta = meta && typeof meta === 'object' ? { ...createEmptyMeta(meta.updatedAt || nowISO()), ...meta } : createEmptyMeta();
  safeMeta.counters = {
    ppat: Math.max(Number(safeMeta.counters?.ppat) || 0, extractMaxNum(allPpat)),
    notaris: Math.max(Number(safeMeta.counters?.notaris) || 0, extractMaxNum(notaris)),
    skmht: Math.max(Number(safeMeta.counters?.skmht) || 0, extractMaxNum(skmht))
  };
  safeMeta.files = { ...createEmptyMeta(safeMeta.updatedAt).files, ...(safeMeta.files || {}) };

  return { version: 2, updatedAt: safeMeta.updatedAt, meta: safeMeta, ppat: allPpat, notaris, skmht };
}

function parseCombinedJson(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') throw new Error('Format JSON tidak valid.');
  const ts = parsed.updatedAt || nowISO();
  const ppat = Array.isArray(parsed.ppat) ? parsed.ppat.map((r) => normalizePpatRecord(r)) : [];
  const notaris = Array.isArray(parsed.notaris) ? parsed.notaris : [];
  const skmht = Array.isArray(parsed.skmht) ? parsed.skmht.map(normalizeSkmhtRecord) : [];
  const meta = createEmptyMeta(ts);
  meta.counters = {
    ppat: Math.max(Number(parsed.meta?.counters?.ppat) || 0, extractMaxNum(ppat)),
    notaris: Math.max(Number(parsed.meta?.counters?.notaris) || 0, extractMaxNum(notaris)),
    skmht: Math.max(Number(parsed.meta?.counters?.skmht) || 0, extractMaxNum(skmht))
  };
  return { version: 2, updatedAt: ts, meta, ppat, notaris, skmht };
}

const Store = {
  readLocalSlice(sliceName) {
    try {
      const raw = localStorage.getItem(SLICE_STORAGE_KEYS[sliceName]);
      return raw ? JSON.parse(raw) : null;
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

  loadDirtyQueue() {
    try {
      const raw = localStorage.getItem(DIRTY_QUEUE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter((s) => DATA_SLICE_NAMES.includes(s)) : []);
    } catch {
      return new Set();
    }
  },

  saveDirtyQueue(dirtySet) {
    try {
      localStorage.setItem(DIRTY_QUEUE_KEY, JSON.stringify(Array.from(dirtySet)));
    } catch { /* ignore */ }
  },

  hasLocalV2() {
    return Boolean(localStorage.getItem(SLICE_STORAGE_KEYS.meta));
  },

  load() {
    if (this.hasLocalV2()) {
      const meta = this.readLocalSlice('meta');
      const sliceMap = {};
      for (const s of DATA_SLICE_NAMES) {
        const obj = this.readLocalSlice(s);
        sliceMap[s] = obj && 'items' in obj ? obj.items : (s === 'pembayaran' ? {} : []);
      }
      return joinSlicesToStore(meta, sliceMap);
    }
    try {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const migrated = parseCombinedJson(legacyRaw);
        this.saveSlices(migrated, DATA_SLICE_NAMES);
        return migrated;
      }
    } catch { /* ignore */ }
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
      if (!this.writeLocalSlice(s, { version: 2, updatedAt: ts, items: slices[s] })) ok = false;
    }
    if (!this.writeLocalSlice('meta', store.meta)) ok = false;
    return { ok, updatedSlices: list, ts };
  },

  exportToFile(store) {
    const payload = { version: 2, updatedAt: store.updatedAt || nowISO(), meta: store.meta, ppat: store.ppat, notaris: store.notaris, skmht: store.skmht };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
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

  peekNextNoBerkas(store, prefix = 'PPAT') {
    const key = prefix === 'PPAT' ? 'ppat' : (prefix === 'SKMHT' ? 'skmht' : 'notaris');
    const year = new Date().getFullYear();
    const list = key === 'ppat' ? store.ppat : (key === 'skmht' ? store.skmht : store.notaris);
    const next = Math.max(Number(store.meta?.counters?.[key]) || 0, extractMaxNum(list)) + 1;
    return `${prefix}-${year}-${String(next).padStart(3, '0')}`;
  },

  consumeNextNoBerkas(store, prefix = 'PPAT') {
    const key = prefix === 'PPAT' ? 'ppat' : (prefix === 'SKMHT' ? 'skmht' : 'notaris');
    if (!store.meta) store.meta = createEmptyMeta();
    if (!store.meta.counters) store.meta.counters = { ppat: 0, notaris: 0, skmht: 0 };
    const list = key === 'ppat' ? store.ppat : (key === 'skmht' ? store.skmht : store.notaris);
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
   Dual-Mode Sync:
   1. PRIORITAS UTAMA: Backend Proxy (PAT hanya di environment backend)
   2. FALLBACK SEMENTARA: Direct GitHub API (jika URL Backend belum diatur,
      memakai kunci akses yang tersimpan di browser user — TIDAK pernah di-hardcode)
   ========================================================== */
const BACKEND_CONFIG_KEY = 'sinotaris_backend_cfg_v1';
const GH_TOKEN_SESSION_KEY = 'sinotaris_gh_token_session_v1';
const GH_TOKEN_LOCAL_KEY = 'sinotaris_gh_token_local_v1';

const DEFAULT_BACKEND_CONFIG = {
  backendUrl: '',
  syncKey: '',
  owner: 'velo9090',
  repo: 'notaris-project.github.io',
  branch: 'main',
  rememberToken: true,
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

function ghApiHeaders(token) {
  const h = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

function translateGhStatus(status, msg) {
  if (status === 401) return 'Token GitHub tidak valid atau kedaluwarsa (HTTP 401).';
  if (status === 403) return 'Akses ditolak (HTTP 403). Pastikan izin Contents: Read and write aktif.';
  if (status === 404) return 'Repository, branch, atau file tidak ditemukan (HTTP 404).';
  if (status === 409) return 'Konflik sinkronisasi (HTTP 409). Silakan coba Simpan ulang.';
  return `Gagal terhubung ke GitHub (HTTP ${status})${msg ? ': ' + msg : '.'}`;
}

const BackendSync = {
  loadConfig() {
    try {
      const raw = localStorage.getItem(BACKEND_CONFIG_KEY);
      return { ...DEFAULT_BACKEND_CONFIG, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
      return { ...DEFAULT_BACKEND_CONFIG };
    }
  },

  saveConfig(cfg) {
    const clean = {
      backendUrl: String(cfg.backendUrl || '').trim().replace(/\/+$/, ''),
      syncKey: String(cfg.syncKey || '').trim(),
      owner: String(cfg.owner || DEFAULT_BACKEND_CONFIG.owner).trim(),
      repo: String(cfg.repo || DEFAULT_BACKEND_CONFIG.repo).trim(),
      branch: String(cfg.branch || DEFAULT_BACKEND_CONFIG.branch).trim(),
      rememberToken: Boolean(cfg.rememberToken),
      lastPushAt: cfg.lastPushAt || '',
      lastCommitUrl: cfg.lastCommitUrl || ''
    };
    localStorage.setItem(BACKEND_CONFIG_KEY, JSON.stringify(clean));
    return clean;
  },

  getLegacyToken() {
    return sessionStorage.getItem(GH_TOKEN_SESSION_KEY) || localStorage.getItem(GH_TOKEN_LOCAL_KEY) || '';
  },

  setLegacyToken(token, remember = true) {
    const clean = String(token || '').trim();
    sessionStorage.removeItem(GH_TOKEN_SESSION_KEY);
    localStorage.removeItem(GH_TOKEN_LOCAL_KEY);
    if (!clean) return;
    if (remember) localStorage.setItem(GH_TOKEN_LOCAL_KEY, clean);
    else sessionStorage.setItem(GH_TOKEN_SESSION_KEY, clean);
  },

  clearLegacyToken() {
    sessionStorage.removeItem(GH_TOKEN_SESSION_KEY);
    localStorage.removeItem(GH_TOKEN_LOCAL_KEY);
  },

  getMode(cfg) {
    if (cfg && cfg.backendUrl) return 'backend';
    if (this.getLegacyToken()) return 'direct';
    return 'none';
  },

  isConfigured(cfg) {
    return this.getMode(cfg) !== 'none';
  },

  headers(cfg) {
    const h = { 'Content-Type': 'application/json' };
    if (cfg.syncKey) h['X-Sync-Key'] = cfg.syncKey;
    return h;
  },

  async testConnection(cfg) {
    const mode = this.getMode(cfg);
    if (mode === 'backend') {
      const res = await fetch(`${cfg.backendUrl}?slice=meta&_=${Date.now()}`, {
        method: 'GET',
        headers: this.headers(cfg),
        cache: 'no-store'
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.ok === false) throw new Error(body.error || `Backend HTTP ${res.status}.`);
      return { mode: 'backend', message: 'Koneksi Backend Proxy berhasil & siap push!' };
    }
    if (mode === 'direct') {
      const token = this.getLegacyToken();
      const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, {
        method: 'GET',
        headers: ghApiHeaders(token),
        cache: 'no-store'
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(translateGhStatus(res.status, body.message));
      if (!body.permissions || !body.permissions.push) {
        throw new Error('Token valid, namun belum memiliki izin menulis (push) ke repository.');
      }
      return { mode: 'direct', message: `Terhubung langsung ke ${body.full_name} (mode token lokal).` };
    }
    throw new Error('Isi URL Backend Sinkronisasi (disarankan) atau kunci akses GitHub sementara.');
  },

  async putDirectGitHubFile(cfg, token, path, contentObj, message) {
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}`;
    const content = utf8ToBase64(JSON.stringify(contentObj, null, 2) + '\n');

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let sha = '';
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}&_=${Date.now()}`, {
        method: 'GET',
        headers: ghApiHeaders(token),
        cache: 'no-store'
      });
      if (getRes.ok) {
        const getData = await getRes.json().catch(() => ({}));
        sha = getData.sha || '';
      } else if (getRes.status !== 404) {
        const err = await getRes.json().catch(() => ({}));
        throw new Error(translateGhStatus(getRes.status, err.message));
      }

      const payload = { message, content, branch: cfg.branch };
      if (sha) payload.sha = sha;
      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: ghApiHeaders(token),
        body: JSON.stringify(payload)
      });
      if (putRes.status === 409 && attempt === 0) continue;
      const putData = await putRes.json().catch(() => ({}));
      if (!putRes.ok) throw new Error(translateGhStatus(putRes.status, putData.message));
      return { commitUrl: putData.commit?.html_url || '', pushedAt: nowISO() };
    }
    throw new Error('Konflik versi berulang. Silakan coba Simpan ulang.');
  },

  async fetchSliceJson(cfg, sliceName) {
    const ts = Date.now();
    const mode = this.getMode(cfg);
    const path = SLICE_PATHS[sliceName];

    // 1. Backend proxy (paling aman & tanpa cache CDN)
    if (mode === 'backend') {
      try {
        const res = await fetch(`${cfg.backendUrl}?slice=${encodeURIComponent(sliceName)}&_=${ts}`, {
          method: 'GET',
          headers: this.headers(cfg),
          cache: 'no-store'
        });
        if (res.ok) {
          const body = await res.json().catch(() => ({}));
          if (body && body.ok && body.data) return body.data;
        }
      } catch { /* fallback */ }
    }

    // 2. Direct GitHub API bila token lokal tersedia (tanpa cache CDN)
    const token = this.getLegacyToken();
    if (token) {
      try {
        const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}?ref=${encodeURIComponent(cfg.branch)}&_=${ts}`;
        const res = await fetch(url, { method: 'GET', headers: ghApiHeaders(token), cache: 'no-store' });
        if (res.ok) {
          const body = await res.json().catch(() => ({}));
          if (body.content) return JSON.parse(base64ToUtf8(body.content));
        }
      } catch { /* fallback */ }
    }

    // 3. Fallback publik (Pages & raw GitHub)
    const urls = [
      `./${path}?t=${ts}`,
      `https://raw.githubusercontent.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/${encodeURIComponent(cfg.branch)}/${path}?t=${ts}`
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

  async pushSlices(cfg, store, sliceNames, message = 'update: sinkronisasi data SiNotaris') {
    const mode = this.getMode(cfg);
    if (mode === 'none') {
      throw new Error('Belum terhubung ke GitHub. Isi URL Backend (atau token sementara) di menu Pengaturan & Data.');
    }

    const allSlices = splitStoreToSlices(store);
    const ts = store.meta?.updatedAt || nowISO();
    const list = Array.from(new Set(sliceNames.filter((s) => DATA_SLICE_NAMES.includes(s))));

    // Mode 1: Backend proxy (PAT hanya di backend)
    if (mode === 'backend') {
      const slicesPayload = {};
      for (const s of list) {
        slicesPayload[s] = { version: 2, updatedAt: ts, items: allSlices[s] };
      }
      const res = await fetch(cfg.backendUrl, {
        method: 'POST',
        headers: this.headers(cfg),
        body: JSON.stringify({ slices: slicesPayload, meta: store.meta, message })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.ok === false) {
        throw new Error(body.error || `Gagal push ke backend (HTTP ${res.status}).`);
      }
      return { commitUrl: body.commitUrl || '', pushedAt: body.pushedAt || nowISO() };
    }

    // Mode 2: Direct GitHub API memakai token yang sudah disimpan browser user
    const token = this.getLegacyToken();
    let last = { commitUrl: '', pushedAt: nowISO() };
    for (const s of list) {
      last = await this.putDirectGitHubFile(
        cfg,
        token,
        SLICE_PATHS[s],
        { version: 2, updatedAt: ts, items: allSlices[s] },
        `${message} [${s}]`
      );
    }
    last = await this.putDirectGitHubFile(cfg, token, SLICE_PATHS.meta, store.meta, message);
    return last;
  },

  async syncFromRemote(cfg, localStore, { forceAll = false } = {}) {
    const remoteMeta = await this.fetchSliceJson(cfg, 'meta');
    if (!remoteMeta || typeof remoteMeta !== 'object' || !remoteMeta.files) {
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

    const sliceMap = {};
    await Promise.all(
      DATA_SLICE_NAMES.map(async (s) => {
        if (toFetch.includes(s)) {
          const obj = await this.fetchSliceJson(cfg, s);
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
    return { changed: true, updatedSlices: toFetch, store: joinSlicesToStore(remoteMeta, sliceMap) };
  }
};
