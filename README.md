# SiNotaris & PPAT — Aplikasi Pencatatan Berkas

Aplikasi web statis (HTML, CSS, JavaScript) yang bersih dan mudah digunakan untuk kantor **Notaris** dan **PPAT**, dilengkapi **Mode Gelap**, penyimpanan format **JSON**, serta sinkronisasi otomatis ke GitHub.

## Alur Kerja PPAT

1. **Berkas Masuk** — Saat client datang ke kantor dan melampirkan berkas yang diperlukan (Pajak PBB, Foto KTP Pihak Pertama, Foto KTP Pihak Kedua, Sertifikat Tanah). Input sertifikat mendukung format otomatis **`SHM nomor/kelurahan`**, **`NIB nomor/kelurahan`** (elektronik), **`SHGB nomor/kelurahan`**, atau jenis lainnya. Berkas baru dapat dikonfirmasi ke **Berkas Sudah Siap** setelah seluruh lampiran client lengkap.
2. **Berkas Sudah Siap** — Tahap menyiapkan berkas untuk diurus ke kantor terkait (**Dispenda**, **KPP**, dan **BPN**). Berkas seperti PBB, BPHTB (Dispenda) dan PPh/SSP (KPP) juga dapat dicentang langsung di menu **Sedang Diproses**.
3. **Sedang Diproses** — Catat status, tanggal, dan catatan pada **Dispenda**, **Kantor Pajak (KPP)**, dan **BPN**, serta centang kelengkapan berkas siap selama pengurusan. Setelah lengkap & selesai semua, berkas **otomatis masuk ke Berkas Selesai**.
4. **Berkas Selesai** — Ringkasan seluruh berkas yang tahapan instansinya sudah selesai, terhubung langsung ke **Pembayaran**.
5. **Pembayaran** — Pantau status **Sebagian Dibayar** (lengkap dengan Total Biaya, Total Sudah Dibayarkan, dan Sisa Belum Dibayarkan) serta **Lunas**. Format nominal memakai pemisah ribuan (`1.000.000`), setiap perubahan status selalu meminta konfirmasi, dan mendukung **+ Tambah Pembayaran** dengan pencarian otomatis dari **No. Berkas**.

<!-- ## Login -->

<!-- - **Nama Notaris:** `admin`
- **Password:** `990123` -->

## Mode Gelap

Klik tombol **Mode Gelap / Mode Terang** di halaman login atau pojok kanan atas aplikasi. Pilihan tersimpan otomatis.

## Sinkronisasi Otomatis ke GitHub

1. Buat **Fine-grained Personal Access Token** di GitHub khusus untuk repository `velo9090/notaris-project.github.io` dengan izin **Contents: Read and write**.
2. Buka menu **Pengaturan & Data**, masukkan token tersebut, lalu klik **Simpan & Aktifkan Otomatis**.
3. Setelah aktif, setiap tombol **Simpan**, **Konfirmasi**, **Update**, dan **Catat Pembayaran** otomatis memperbarui file `data/data.json` dan mengirimnya ke GitHub di latar belakang (tanpa tombol Push terpisah).
4. *(Keamanan)* Token hanya disimpan di browser dan tidak pernah ditulis ke dalam file JSON.
