# SiNotaris & PPAT — Aplikasi Pencatatan Berkas

Aplikasi web statis (HTML, CSS, JavaScript) dengan penyimpanan JSON terpisah per bagian, **Mode Gelap**, **idle timeout 45 menit**, **SKMHT Bank (Notaris & PPAT)** dengan tenggat otomatis 3 bulan, serta **sinkronisasi GitHub via backend proxy** (PAT disimpan aman di backend).

## Alur Kerja Utama
- **PPAT:**
  1. **Berkas Masuk** — Lampiran dari client (format sertifikat otomatis `SHM nomor/kelurahan`, `NIB nomor/kelurahan` elektronik, `SHGB`, dll., dan `No. Berkas` otomatis read-only).
  2. **Berkas Sudah Siap** — Kelengkapan berkas untuk diurus ke Dispenda, KPP, dan BPN.
  3. **Sedang Diproses** — Checklist berkas siap tersedia langsung; ubah status dropdown ke `Selesai` untuk konfirmasi.
  4. **Status Berkas** *(pengganti Berkas Selesai)* — Client/staf dapat melihat status berkas, dokumen yang diperlukan, serta informasi pembayaran lengkap termasuk yang sudah **Lunas**.
  5. **Pembayaran** — Hanya menampilkan tagihan **Belum Dibayar** dan **Sebagian Dibayar**. Saat sudah **Lunas** (otomatis), data hilang dari daftar ini dan tetap tercatat di **Status Berkas**.
  6. **SKMHT (Akta)** — Terhubung dengan menu **SKMHT (Bank)** di Notaris.
- **NOTARIS:**
  - **Daftar Akta Notaris** (terpisah di `data/notaris.json`).
  - **SKMHT (Bank)** — Tenggat otomatis **3 bulan**, **notifikasi berjalan (marquee)** otomatis muncul mulai **H-10** sebelum tanggal tenggat, dan tombol **Perpanjang Tenggat (+3 Bulan)** aktif saat masuk rentang H-10.

## Mekanisme Save & Push GitHub
- **PAT tidak disimpan di frontend.** Deploy folder `backend/` (Vercel atau Cloudflare Worker) dan simpan `GITHUB_TOKEN` pada environment variable backend — lihat [backend/README.md](backend/README.md).
- Setiap aksi harian menyimpan cepat ke perangkat lokal.
- **Tombol `Simpan`** di pojok kanan atas menjadi pusat untuk push semua perubahan sekaligus ke GitHub.
- Aplikasi otomatis melakukan **push setiap 10 menit** selama login (jika ada perubahan) dan **push saat logout**.
- **Idle timeout 45 menit** otomatis mengakhiri sesi jika tidak ada aktivitas (peringatan muncul di menit ke-44).

## Login
- **Nama Notaris:** `admin`
- **Password:** `990123`
