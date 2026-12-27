/* ==========================================================
   SiNotaris & PPAT — JSON Storage & Schema Layer
   ========================================================== */

const STORAGE_KEY = 'sinotaris_ppat_json_v1';
const SESSION_KEY = 'sinotaris_session_v1';
const THEME_KEY = 'sinotaris_theme_v1';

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
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 10);
}

function makeId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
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

function createDefaultProses() {
  return {
    dispenda: { status: 'menunggu', catatan: '', updatedAt: '' },
    kpp: { status: 'menunggu', catatan: '', updatedAt: '' },
    bpn: { status: 'menunggu', catatan: '', updatedAt: '' }
  };
}

function createDefaultPembayaran() {
  return {
    status: 'belum_lunas', // 'belum_lunas' | 'sudah_dibayar' | 'lunas'
    totalBiaya: 0,
    totalDibayar: 0,
    tanggalLunas: '',
    catatan: '',
    riwayat: []
  };
}

function computePayment(record) {
  const p = record && record.pembayaran ? record.pembayaran : createDefaultPembayaran();
  const totalBiaya = Math.max(0, Number(p.totalBiaya) || 0);
  const riwayat = Array.isArray(p.riwayat) ? p.riwayat : [];
  const sumRiwayat = riwayat.reduce((acc, r) => acc + Math.max(0, Number(r.jumlah) || 0), 0);
  const totalDibayar = riwayat.length > 0 ? sumRiwayat : Math.max(0, Number(p.totalDibayar) || 0);
  const sisa = Math.max(0, totalBiaya - totalDibayar);

  let status = p.status || 'belum_lunas';
  if (totalBiaya > 0 && sisa === 0) {
    status = 'lunas';
  } else if (status !== 'lunas' && totalDibayar > 0) {
    status = 'sudah_dibayar';
  } else if (status === 'sudah_dibayar' && totalDibayar === 0) {
    status = 'belum_lunas';
  }

  return { totalBiaya, totalDibayar, sisa, status, riwayat };
}

function createSeedData() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    ppat: [
      {
        id: 'ppat-demo-1',
        noBerkas: 'PPAT-2026-001',
        namaClient: 'Budi Santoso',
        noHp: '081234567890',
        keperluan: 'Balik Nama',
        lokasiObjek: 'SHM No. 01234 / Kel. Sukamaju',
        tanggalMasuk: '2026-12-10',
        catatanAwal: 'Data contoh — transaksi jual beli tanah pekarangan.',
        tahap: 'selesai',
        berkasMasuk: [
          { id: 'pbb', label: 'Pajak PBB', checked: true, fileName: 'SPPT_PBB_2026.pdf', fileData: '', catatan: 'Lunas tahun 2026' },
          { id: 'ktp1', label: 'Foto KTP Pihak Pertama', checked: true, fileName: 'ktp_pihak_1.jpg', fileData: '', catatan: 'Penjual lengkap' },
          { id: 'ktp2', label: 'Foto KTP Pihak Kedua', checked: true, fileName: 'ktp_pihak_2.jpg', fileData: '', catatan: 'Pembeli lengkap' },
          { id: 'sertifikat', label: 'Sertifikat Tanah', checked: true, fileName: 'SHM_01234.pdf', fileData: '', catatan: 'Asli sudah diterima' }
        ],
        berkasSiap: [
          { id: 'akta', label: 'Akta Balik Nama', checked: true, tanggal: '2026-12-12', catatan: 'Ditandatangani kedua pihak' },
          { id: 'pbb_siap', label: 'PBB', checked: true, tanggal: '2026-12-12', catatan: '' },
          { id: 'bphtb', label: 'BPHTB', checked: true, tanggal: '2026-12-13', catatan: 'NTPD terlampir' },
          { id: 'foto_ktp', label: 'Foto KTP', checked: true, tanggal: '2026-12-12', catatan: '' },
          { id: 'surat_kuasa', label: 'Surat Kuasa', checked: true, tanggal: '2026-12-12', catatan: '' },
          { id: 'ktp_kuasa', label: 'KTP Kuasa', checked: true, tanggal: '2026-12-12', catatan: '' }
        ],
        proses: {
          dispenda: { status: 'selesai', catatan: 'Validasi BPHTB disetujui.', updatedAt: '2026-12-15' },
          kpp: { status: 'selesai', catatan: 'SSP PPh final terverifikasi.', updatedAt: '2026-12-18' },
          bpn: { status: 'selesai', catatan: 'Sertifikat selesai balik nama.', updatedAt: '2026-12-23' }
        },
        pembayaran: {
          status: 'sudah_dibayar',
          totalBiaya: 7500000,
          totalDibayar: 5000000,
          tanggalLunas: '',
          catatan: 'Sisa pembayaran saat pengambilan sertifikat asli.',
          riwayat: [
            { id: 'pay-demo-1', tanggal: '2026-12-10', jumlah: 3000000, metode: 'Transfer Bank', catatan: 'DP Awal' },
            { id: 'pay-demo-2', tanggal: '2026-12-18', jumlah: 2000000, metode: 'Tunai', catatan: 'Termin kedua' }
          ]
        }
      },
      {
        id: 'ppat-demo-2',
        noBerkas: 'PPAT-2026-002',
        namaClient: 'Siti Aminah',
        noHp: '081398765432',
        keperluan: 'Hibah',
        lokasiObjek: 'SHM No. 04567 / Kec. Coblong',
        tanggalMasuk: '2026-12-14',
        catatanAwal: 'Data contoh — hibah tanah dari orang tua ke anak.',
        tahap: 'diproses',
        berkasMasuk: [
          { id: 'pbb', label: 'Pajak PBB', checked: true, fileName: 'pbb_siti.pdf', fileData: '', catatan: '' },
          { id: 'ktp1', label: 'Foto KTP Pihak Pertama', checked: true, fileName: 'ktp_pemberi_hibah.jpg', fileData: '', catatan: '' },
          { id: 'ktp2', label: 'Foto KTP Pihak Kedua', checked: true, fileName: 'ktp_penerima_hibah.jpg', fileData: '', catatan: '' },
          { id: 'sertifikat', label: 'Sertifikat Tanah', checked: true, fileName: 'shm_04567.pdf', fileData: '', catatan: '' }
        ],
        berkasSiap: [
          { id: 'akta', label: 'Akta Balik Nama', checked: true, tanggal: '2026-12-16', catatan: 'Draft Akta Hibah siap' },
          { id: 'pbb_siap', label: 'PBB', checked: true, tanggal: '2026-12-16', catatan: '' },
          { id: 'bphtb', label: 'BPHTB', checked: true, tanggal: '2026-12-17', catatan: 'Menunggu validasi' },
          { id: 'foto_ktp', label: 'Foto KTP', checked: true, tanggal: '2026-12-16', catatan: '' },
          { id: 'surat_kuasa', label: 'Surat Kuasa', checked: true, tanggal: '2026-12-16', catatan: '' },
          { id: 'ktp_kuasa', label: 'KTP Kuasa', checked: true, tanggal: '2026-12-16', catatan: '' }
        ],
        proses: {
          dispenda: { status: 'selesai', catatan: 'Verifikasi NJOP dan nilai hibah selesai.', updatedAt: '2026-12-19' },
          kpp: { status: 'proses', catatan: 'Sedang diajukan surat keterangan bebas PPh (SKB).', updatedAt: '2026-12-22' },
          bpn: { status: 'menunggu', catatan: 'Menunggu hasil dari KPP.', updatedAt: '' }
        },
        pembayaran: {
          status: 'sudah_dibayar',
          totalBiaya: 5000000,
          totalDibayar: 2000000,
          tanggalLunas: '',
          catatan: 'DP sudah diterima.',
          riwayat: [
            { id: 'pay-demo-3', tanggal: '2026-12-14', jumlah: 2000000, metode: 'Transfer Bank', catatan: 'Uang muka' }
          ]
        }
      },
      {
        id: 'ppat-demo-3',
        noBerkas: 'PPAT-2026-003',
        namaClient: 'Hendra Wijaya',
        noHp: '085611223344',
        keperluan: 'Balik Nama',
        lokasiObjek: 'SHGB No. 00891 / Perum Griya Asri',
        tanggalMasuk: '2026-12-21',
        catatanAwal: 'Data contoh — menunggu tanda tangan surat kuasa.',
        tahap: 'siap',
        berkasMasuk: [
          { id: 'pbb', label: 'Pajak PBB', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'ktp1', label: 'Foto KTP Pihak Pertama', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'ktp2', label: 'Foto KTP Pihak Kedua', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'sertifikat', label: 'Sertifikat Tanah', checked: true, fileName: '', fileData: '', catatan: '' }
        ],
        berkasSiap: [
          { id: 'akta', label: 'Akta Balik Nama', checked: true, tanggal: '2026-12-23', catatan: '' },
          { id: 'pbb_siap', label: 'PBB', checked: true, tanggal: '2026-12-23', catatan: '' },
          { id: 'bphtb', label: 'BPHTB', checked: false, tanggal: '', catatan: 'Menunggu kode billing' },
          { id: 'foto_ktp', label: 'Foto KTP', checked: true, tanggal: '2026-12-23', catatan: '' },
          { id: 'surat_kuasa', label: 'Surat Kuasa', checked: false, tanggal: '', catatan: 'Jadwal TTD besok' },
          { id: 'ktp_kuasa', label: 'KTP Kuasa', checked: true, tanggal: '2026-12-23', catatan: '' }
        ],
        proses: createDefaultProses(),
        pembayaran: createDefaultPembayaran()
      },
      {
        id: 'ppat-demo-4',
        noBerkas: 'PPAT-2026-004',
        namaClient: 'Dewi Lestari',
        noHp: '082144556677',
        keperluan: 'Hibah',
        lokasiObjek: 'SHM No. 02345 / Jl. Melati No. 8',
        tanggalMasuk: '2026-12-01',
        catatanAwal: 'Data contoh — sudah selesai dan lunas.',
        tahap: 'selesai',
        berkasMasuk: [
          { id: 'pbb', label: 'Pajak PBB', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'ktp1', label: 'Foto KTP Pihak Pertama', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'ktp2', label: 'Foto KTP Pihak Kedua', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'sertifikat', label: 'Sertifikat Tanah', checked: true, fileName: '', fileData: '', catatan: '' }
        ],
        berkasSiap: [
          { id: 'akta', label: 'Akta Balik Nama', checked: true, tanggal: '2026-12-03', catatan: '' },
          { id: 'pbb_siap', label: 'PBB', checked: true, tanggal: '2026-12-03', catatan: '' },
          { id: 'bphtb', label: 'BPHTB', checked: true, tanggal: '2026-12-04', catatan: '' },
          { id: 'foto_ktp', label: 'Foto KTP', checked: true, tanggal: '2026-12-03', catatan: '' },
          { id: 'surat_kuasa', label: 'Surat Kuasa', checked: true, tanggal: '2026-12-03', catatan: '' },
          { id: 'ktp_kuasa', label: 'KTP Kuasa', checked: true, tanggal: '2026-12-03', catatan: '' }
        ],
        proses: {
          dispenda: { status: 'selesai', catatan: 'Selesai tepat waktu.', updatedAt: '2026-12-06' },
          kpp: { status: 'selesai', catatan: 'Tervalidasi.', updatedAt: '2026-12-09' },
          bpn: { status: 'selesai', catatan: 'Sertifikat sudah diserahkan ke client.', updatedAt: '2026-12-16' }
        },
        pembayaran: {
          status: 'lunas',
          totalBiaya: 4500000,
          totalDibayar: 4500000,
          tanggalLunas: '2026-12-16',
          catatan: 'Lunas seluruhnya via transfer.',
          riwayat: [
            { id: 'pay-demo-4', tanggal: '2026-12-01', jumlah: 2000000, metode: 'Transfer Bank', catatan: 'DP Awal' },
            { id: 'pay-demo-5', tanggal: '2026-12-16', jumlah: 2500000, metode: 'Transfer Bank', catatan: 'Pelunasan' }
          ]
        }
      },
      {
        id: 'ppat-demo-5',
        noBerkas: 'PPAT-2026-005',
        namaClient: 'Agus Setiawan',
        noHp: '087712349876',
        keperluan: 'Balik Nama',
        lokasiObjek: 'SHM No. 07788 / Ds. Mekarjaya',
        tanggalMasuk: '2026-12-25',
        catatanAwal: 'Data contoh — client masih melengkapi foto KTP pihak kedua.',
        tahap: 'masuk',
        berkasMasuk: [
          { id: 'pbb', label: 'Pajak PBB', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'ktp1', label: 'Foto KTP Pihak Pertama', checked: true, fileName: '', fileData: '', catatan: '' },
          { id: 'ktp2', label: 'Foto KTP Pihak Kedua', checked: false, fileName: '', fileData: '', catatan: 'Akan dikirim via WA' },
          { id: 'sertifikat', label: 'Sertifikat Tanah', checked: true, fileName: '', fileData: '', catatan: '' }
        ],
        berkasSiap: createDefaultSiapItems(),
        proses: createDefaultProses(),
        pembayaran: createDefaultPembayaran()
      }
    ],
    notaris: [
      {
        id: 'not-demo-1',
        noBerkas: 'NOT-2026-001',
        namaClient: 'PT Maju Sejahtera',
        jenisAkta: 'Pendirian PT / CV',
        status: 'Proses AHU / Instansi',
        tanggalMasuk: '2026-12-20',
        noHp: '081987654321',
        catatan: 'Data contoh — menunggu SK Kemenkumham.'
      },
      {
        id: 'not-demo-2',
        noBerkas: 'NOT-2026-002',
        namaClient: 'CV Karya Mandiri',
        jenisAkta: 'Perubahan Akta',
        status: 'Drafting',
        tanggalMasuk: '2026-12-24',
        noHp: '085233445566',
        catatan: 'Data contoh — perubahan susunan direksi.'
      }
    ]
  };
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object') return createSeedData();
  const ppat = Array.isArray(raw.ppat) ? raw.ppat.map(normalizePpatRecord) : [];
  const notaris = Array.isArray(raw.notaris) ? raw.notaris : [];
  return {
    version: 1,
    updatedAt: raw.updatedAt || new Date().toISOString(),
    ppat,
    notaris
  };
}

function allProcessStepsDone(record) {
  if (!record || !record.proses) return false;
  return (
    record.proses.dispenda?.status === 'selesai' &&
    record.proses.kpp?.status === 'selesai' &&
    record.proses.bpn?.status === 'selesai'
  );
}

function normalizePpatRecord(r) {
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
  const pembayaran = { ...createDefaultPembayaran(), ...(r.pembayaran || {}) };
  if (!Array.isArray(pembayaran.riwayat)) pembayaran.riwayat = [];

  let tahap = ['masuk', 'siap', 'diproses', 'selesai'].includes(r.tahap) ? r.tahap : 'masuk';
  if (allProcessStepsDone({ proses })) {
    tahap = 'selesai';
  }

  const sertifikat = r.sertifikat && typeof r.sertifikat === 'object'
    ? {
        jenis: r.sertifikat.jenis || 'SHM',
        jenisCustom: r.sertifikat.jenisCustom || '',
        nomor: r.sertifikat.nomor || '',
        kelurahan: r.sertifikat.kelurahan || ''
      }
    : parseLokasiObjek(r.lokasiObjek);
  const formattedLokasi = formatSertifikat(sertifikat) || r.lokasiObjek || '';

  return {
    id: r.id || makeId('ppat'),
    noBerkas: r.noBerkas || 'PPAT-000',
    namaClient: r.namaClient || 'Tanpa Nama',
    noHp: r.noHp || '',
    keperluan: r.keperluan === 'Hibah' ? 'Hibah' : 'Balik Nama',
    sertifikat,
    lokasiObjek: formattedLokasi,
    tanggalMasuk: r.tanggalMasuk || todayISO(),
    catatanAwal: r.catatanAwal || '',
    tahap,
    berkasMasuk: masuk,
    berkasSiap: siap,
    proses,
    pembayaran
  };
}

const Store = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedData();
        this.save(seed);
        return seed;
      }
      return normalizeStore(JSON.parse(raw));
    } catch (err) {
      console.error('Gagal memuat data JSON:', err);
      return createSeedData();
    }
  },

  save(data) {
    data.updatedAt = new Date().toISOString();
    const json = JSON.stringify(data, null, 2);
    try {
      localStorage.setItem(STORAGE_KEY, json);
      return { ok: true, sizeBytes: new Blob([json]).size };
    } catch (err) {
      console.error('Gagal menyimpan data JSON:', err);
      return { ok: false, error: err };
    }
  },

  exportToFile(data) {
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `data-notaris-ppat-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  parseImportedJson(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.ppat) && !Array.isArray(parsed.notaris))) {
      throw new Error('Format JSON tidak sesuai. Pastikan memiliki array "ppat" atau "notaris".');
    }
    return normalizeStore(parsed);
  },

  empty() {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      ppat: [],
      notaris: []
    };
  },

  seed() {
    return createSeedData();
  },

  nextNoBerkas(data, prefix = 'PPAT') {
    const list = prefix === 'PPAT' ? data.ppat : data.notaris;
    const year = new Date().getFullYear();
    let maxNum = 0;
    for (const item of list) {
      const m = String(item.noBerkas || '').match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return `${prefix}-${year}-${String(maxNum + 1).padStart(3, '0')}`;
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
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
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
   GitHub REST Contents API Sync (Client-side JSON Push/Pull)
   ========================================================== */
const GH_CONFIG_KEY = 'sinotaris_gh_config_v1';
const GH_TOKEN_SESSION_KEY = 'sinotaris_gh_token_session_v1';
const GH_TOKEN_LOCAL_KEY = 'sinotaris_gh_token_local_v1';

const DEFAULT_GH_CONFIG = {
  owner: 'velo9090',
  repo: 'notaris-project.github.io',
  branch: 'main',
  path: 'data/data.json',
  rememberToken: false,
  lastPushAt: '',
  lastCommitUrl: '',
  lastCommitMsg: ''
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
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function encodeRepoPath(path) {
  return String(path || '')
    .split('/')
    .map((seg) => encodeURIComponent(seg.trim()))
    .filter(Boolean)
    .join('/');
}

function translateGitHubError(status, apiMsg) {
  if (status === 401) return 'Token GitHub tidak valid atau sudah kedaluwarsa (HTTP 401).';
  if (status === 403) return 'Akses ditolak (HTTP 403). Pastikan token memiliki izin "Contents: Read and write" untuk repository ini.';
  if (status === 404) return 'Repository, branch, atau file tidak ditemukan (HTTP 404). Periksa owner, repo, branch, dan izin token.';
  if (status === 409) return 'Konflik versi file (HTTP 409). Silakan "Tarik dari GitHub" terlebih dahulu lalu push ulang.';
  if (status === 422) return `Permintaan ditolak GitHub (HTTP 422): ${apiMsg || 'Periksa branch atau isi file.'}`;
  return `Gagal terhubung ke GitHub (HTTP ${status})${apiMsg ? ': ' + apiMsg : '.'}`;
}

const GitHubSync = {
  loadConfig() {
    try {
      const raw = localStorage.getItem(GH_CONFIG_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return { ...DEFAULT_GH_CONFIG, ...(parsed || {}) };
    } catch {
      return { ...DEFAULT_GH_CONFIG };
    }
  },

  saveConfig(cfg) {
    const clean = {
      owner: String(cfg.owner || DEFAULT_GH_CONFIG.owner).trim(),
      repo: String(cfg.repo || DEFAULT_GH_CONFIG.repo).trim(),
      branch: String(cfg.branch || DEFAULT_GH_CONFIG.branch).trim(),
      path: String(cfg.path || DEFAULT_GH_CONFIG.path).trim().replace(/^\/+/, ''),
      rememberToken: Boolean(cfg.rememberToken),
      lastPushAt: cfg.lastPushAt || '',
      lastCommitUrl: cfg.lastCommitUrl || '',
      lastCommitMsg: cfg.lastCommitMsg || ''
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
    if (remember) {
      localStorage.setItem(GH_TOKEN_LOCAL_KEY, clean);
    } else {
      sessionStorage.setItem(GH_TOKEN_SESSION_KEY, clean);
    }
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
    const owner = encodeURIComponent(cfg.owner);
    const repo = encodeURIComponent(cfg.repo);
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      method: 'GET',
      headers: this.headers(token)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(translateGitHubError(res.status, body.message));
    }
    return {
      fullName: body.full_name,
      defaultBranch: body.default_branch,
      canPush: Boolean(body.permissions && body.permissions.push),
      private: Boolean(body.private)
    };
  },

  async pullJson(cfg, token) {
    const owner = encodeURIComponent(cfg.owner);
    const repo = encodeURIComponent(cfg.repo);
    const path = encodeRepoPath(cfg.path);
    const ref = encodeURIComponent(cfg.branch);
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${ref}`, {
      method: 'GET',
      headers: this.headers(token),
      cache: 'no-store'
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(translateGitHubError(res.status, body.message));
    }
    if (!body.content) {
      throw new Error('File JSON di GitHub kosong atau terlalu besar untuk dibaca via API.');
    }
    const text = base64ToUtf8(body.content);
    return {
      data: Store.parseImportedJson(text),
      sha: body.sha || '',
      htmlUrl: body.html_url || ''
    };
  },

  async pullPublicLatest(cfg, token = '') {
    // 1. Jika ada token, pakai GitHub Contents API (paling cepat & tidak kena cache CDN)
    if (token) {
      try {
        const apiRes = await this.pullJson(cfg, token);
        return apiRes.data;
      } catch {
        // lanjut fallback publik
      }
    }

    // 2. Fetch raw.githubusercontent.com (cache-busted) untuk update lintas browser tanpa token
    const owner = encodeURIComponent(cfg.owner);
    const repo = encodeURIComponent(cfg.repo);
    const branch = encodeURIComponent(cfg.branch);
    const path = encodeRepoPath(cfg.path);
    const ts = Date.now();
    const candidates = [
      `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}?t=${ts}`,
      `./${cfg.path}?t=${ts}`
    ];

    for (const url of candidates) {
      try {
        const res = await fetch(url, { method: 'GET', cache: 'no-store' });
        if (!res.ok) continue;
        const text = await res.text();
        return Store.parseImportedJson(text);
      } catch {
        // coba kandidat berikutnya
      }
    }
    return null;
  },

  async pushJson(cfg, token, data, commitMessage = '') {
    if (!token) {
      throw new Error('Token GitHub belum diisi. Silakan masukkan Personal Access Token terlebih dahulu.');
    }
    const owner = encodeURIComponent(cfg.owner);
    const repo = encodeURIComponent(cfg.repo);
    const path = encodeRepoPath(cfg.path);
    const ref = encodeURIComponent(cfg.branch);
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

    // 1. Cek SHA file yang ada di GitHub (abaikan jika 404 = file baru)
    let existingSha = '';
    const getRes = await fetch(`${url}?ref=${ref}`, {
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

    // 2. Siapkan JSON bersih (tanpa token/session)
    data.updatedAt = new Date().toISOString();
    const jsonText = JSON.stringify(data, null, 2) + '\n';
    const content = utf8ToBase64(jsonText);
    const stamp = new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
    const message = String(commitMessage || '').trim() || `chore: update ${cfg.path} (${stamp})`;

    const payload = {
      message,
      content,
      branch: cfg.branch
    };
    if (existingSha) payload.sha = existingSha;

    // 3. PUT ke GitHub Contents API
    const putRes = await fetch(url, {
      method: 'PUT',
      headers: {
        ...this.headers(token),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const putBody = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      throw new Error(translateGitHubError(putRes.status, putBody.message));
    }

    return {
      commitUrl: (putBody.commit && putBody.commit.html_url) || (putBody.content && putBody.content.html_url) || '',
      fileUrl: (putBody.content && putBody.content.html_url) || '',
      message,
      pushedAt: new Date().toISOString()
    };
  }
};
