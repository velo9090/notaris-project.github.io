# SiNotaris & PPAT — Aplikasi Pencatatan Berkas

Aplikasi web statis (HTML, CSS, JavaScript) untuk membantu pencatatan dan pemantauan berkas **Notaris** dan **PPAT** dengan penyimpanan berformat **JSON**. Siap dijalankan langsung di browser maupun dipublikasikan melalui GitHub Pages.

## Fitur Utama

- **Login Lokal**
  - Nama Notaris: `admin`
  - Password: `990123`
- **Pilih Jenis Layanan**: **PPAT** dan **NOTARIS**
- **Modul PPAT**
  - **Keperluan**: `Balik Nama` dan `Hibah`
  - **Berkas Masuk**: Input nama client, metadata berkas, serta checklist & lampiran (Pajak PBB, Foto KTP Pihak Pertama, Foto KTP Pihak Kedua, Sertifikat Tanah + item kustom)
  - **Berkas Sudah Siap**: Checklist kesiapan (Akta Balik Nama, PBB, BPHTB, Foto KTP, Surat Kuasa, KTP Kuasa + item kustom)
  - **Berkas Sedang Diproses**: 3 tahapan instansi (**Dispenda → Kantor Pajak (KPP) → BPN**), lengkap dengan status & input keterangan/catatan di tiap langkah
  - **Berkas Selesai & Pembayaran**: Filter **Sudah Dibayar (Sebagian)** dan **Lunas / Sudah Lunas**. Untuk berkas yang sudah dibayar sebagian ditampilkan **Total Biaya**, **Total yang Sudah Dibayarkan**, **Sisa yang Belum Dibayarkan** (otomatis), dan riwayat pembayaran/termin
- **Modul Notaris**: Daftar akta umum (Pendirian PT/CV, Perubahan Akta, Perjanjian, Legalisasi/Waarmerking, Surat Kuasa)
- **Penyimpanan JSON**: Tersimpan otomatis di `localStorage` dalam format JSON, dilengkapi fitur **Ekspor `.json`**, **Impor `.json`**, pratinjau JSON langsung, dan cetak ringkasan/kwitansi.
- **Update JSON & Push ke GitHub**: Tombol **Push GitHub** di topbar serta panel sinkronisasi di menu **Data JSON & Cadangan** untuk **Update JSON & Push**, **Tarik dari GitHub**, dan **Uji Koneksi** melalui GitHub REST Contents API (`data/data.json`).

## Cara Menggunakan Tombol Push ke GitHub

1. Buka GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Buat token baru yang dibatasi hanya ke repository `velo9090/notaris-project.github.io` dengan izin **Repository permissions → Contents: Read and write**.
3. Di aplikasi, buka menu **Data JSON & Cadangan**, masukkan token tersebut pada kolom **GitHub Personal Access Token (PAT)**, lalu klik **Simpan Pengaturan** atau langsung **Update JSON & Push ke GitHub**.
4. Setelah token terisi, tombol **Push GitHub** di pojok kanan atas dapat digunakan kapan saja untuk mengirim pembaruan `data/data.json` terbaru ke branch `main`.
5. *(Keamanan)* Token tidak pernah disimpan ke dalam file JSON maupun source code; aktifkan **Ingat token di browser ini** hanya pada perangkat pribadi.

## Catatan Keamanan

Karena aplikasi ini berjalan sepenuhnya di sisi klien (statis untuk GitHub Pages tanpa server backend), kredensial login hanya berfungsi sebagai gerbang akses lokal. Untuk penggunaan produksi dengan data pribadi klien nyata, disarankan memindahkan autentikasi dan database ke backend yang aman serta rutin mengunduh cadangan file `.json`.

## Menjalankan Aplikasi

1. Buka file `index.html` langsung di browser, atau jalankan server statis lokal.
2. Untuk GitHub Pages, push branch `main` ke repository `https://github.com/velo9090/notaris-project.github.io.git` lalu aktifkan Pages dari branch `main` (root).
