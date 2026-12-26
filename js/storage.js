/* ==========================================================
   SiNotaris & PPAT — JSON Storage & Schema Layer
   ========================================================== */

const STORAGE_KEY = 'sinotaris_ppat_json_v1';
const SESSION_KEY = 'sinotaris_session_v1';

const DEFAULT_BERKAS_MASUK = [
  { id: 'pbb', label: 'Pajak PBB' },
  { id: 'ktp1', label: 'Foto KTP Pihak Pertama' },
  { id: 'ktp2', label: 'Foto KTP Pihak Kedua' },
  { id: 'sertifikat', label: 'Sertifikat Tanah' }
];

const DEFAULT_BERKAS_SIAP = [
  { id: 'akta', label: 'Akta Balik Nama' },
  { id: 'pbb_siap', label: 'PBB' },
  { id: 'bphtb', label: 'BPHTB' },
  { id: 'foto_ktp', label: 'Foto KTP' },
  { id: 'surat_kuasa', label: 'Surat Kuasa' },
  { id: 'ktp_kuasa', label: 'KTP Kuasa' }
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

function normalizePpatRecord(r) {
  const masuk = Array.isArray(r.berkasMasuk) && r.berkasMasuk.length ? r.berkasMasuk : createDefaultMasukItems();
  const siap = Array.isArray(r.berkasSiap) && r.berkasSiap.length ? r.berkasSiap : createDefaultSiapItems();
  const proses = r.proses && typeof r.proses === 'object'
    ? {
        dispenda: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.dispenda || {}) },
        kpp: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.kpp || {}) },
        bpn: { status: 'menunggu', catatan: '', updatedAt: '', ...(r.proses.bpn || {}) }
      }
    : createDefaultProses();
  const pembayaran = { ...createDefaultPembayaran(), ...(r.pembayaran || {}) };
  if (!Array.isArray(pembayaran.riwayat)) pembayaran.riwayat = [];

  return {
    id: r.id || makeId('ppat'),
    noBerkas: r.noBerkas || 'PPAT-000',
    namaClient: r.namaClient || 'Tanpa Nama',
    noHp: r.noHp || '',
    keperluan: r.keperluan === 'Hibah' ? 'Hibah' : 'Balik Nama',
    lokasiObjek: r.lokasiObjek || '',
    tanggalMasuk: r.tanggalMasuk || todayISO(),
    catatanAwal: r.catatanAwal || '',
    tahap: ['masuk', 'siap', 'diproses', 'selesai'].includes(r.tahap) ? r.tahap : 'masuk',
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
