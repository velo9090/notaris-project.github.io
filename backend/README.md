# Backend Proxy Sinkronisasi GitHub (SiNotaris & PPAT)

Karena GitHub Pages hanya melayani file statis (HTML/CSS/JS) dan tidak bisa menyimpan rahasia server, **GitHub Personal Access Token (PAT)** tidak boleh dimasukkan di kode frontend. Gunakan salah satu proxy serverless berikut agar PAT tersimpan aman di environment variable backend.

## Opsi 1 — Vercel (Gratis & Cepat)
1. Deploy folder `backend/` ke project Vercel baru (Root Directory: `backend`).
2. Di Vercel → **Settings → Environment Variables**, tambahkan:
   - `GITHUB_TOKEN`: Fine-grained PAT dengan izin **Contents: Read and write** khusus repo `velo9090/notaris-project.github.io`
   - `GITHUB_OWNER`: `velo9090`
   - `GITHUB_REPO`: `notaris-project.github.io`
   - `GITHUB_BRANCH`: `main`
   - `ALLOWED_ORIGIN`: `https://velo9090.github.io`
   - `SYNC_KEY` *(opsional)*: kode singkat tambahan untuk keamanan endpoint
3. Setelah deploy, salin URL endpoint (misal `https://sinotaris-sync.vercel.app/api/sync`).
4. Buka aplikasi SiNotaris → **Pengaturan & Data** → tempel URL tersebut pada **URL Backend Sinkronisasi** → klik **Simpan**.

## Opsi 2 — Cloudflare Workers
1. Deploy `backend/cloudflare-worker.js` ke Cloudflare Workers.
2. Tambahkan secret: `GITHUB_TOKEN` (dan opsional `SYNC_KEY`).
3. Tambahkan variabel: `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `ALLOWED_ORIGIN`.
4. Tempel URL Worker ke **Pengaturan & Data** di aplikasi SiNotaris.

## Cara Kerja
- Setiap aksi harian (tambah berkas, ubah status, catat pembayaran, update SKMHT) menyimpan data secara lokal terlebih dahulu agar sangat cepat.
- **Tombol Simpan** di pojok kanan atas mengirim semua perubahan sekaligus ke GitHub melalui backend ini.
- Aplikasi juga otomatis push **setiap 10 menit** (jika ada perubahan) dan **saat logout**.
