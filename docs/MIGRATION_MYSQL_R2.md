# Panduan Migrasi Guru-App: Supabase → MySQL + Cloudflare R2

Dokumen ini menjelaskan konfigurasi dan langkah aktivasi **Guru-App** versi **MySQL + Cloudflare R2**.

---

## 1. Ringkasan Perubahan Arsitektur

| Komponen | Sebelum (Supabase) | Sesudah (MySQL + R2) |
|---|---|---|
| **Database** | Supabase PostgreSQL (`@supabase/supabase-js`) | MySQL 8.0+ (`mysql2/promise` + Query Adapter di `src/lib/db.js`) |
| **Autentikasi** | Supabase Auth (`auth.users`) | Native MySQL `users.password_hash` (`bcryptjs`) + Cookie JWT HttpOnly (`jose`) |
| **Object Storage** | Supabase Storage (`public-files`, `tugas-siswa`, `catatan-foto`) | Cloudflare R2 (`@aws-sdk/client-s3` di `src/lib/r2.js`) |
| **Client Query** | Koneksi langsung browser → Supabase PostgREST | Terpusat & terautentikasi lewat `/api/client-query`, `/api/storage/upload`, `/api/storage/delete`, `/api/storage/file` |

---

## 2. Setup Database MySQL

1. Pastikan server **MySQL 8.0+** (atau MariaDB 10.6+) sudah berjalan.
2. Jalankan file skema lengkap berikut di MySQL client / phpMyAdmin / DBeaver / CLI:
   - `sql/mysql_schema.sql`
   ```bash
   mysql -u root -p < sql/mysql_schema.sql
   ```
3. File tersebut membuat database `guru_app` beserta seluruh **41 tabel** (Master, KBM, Absensi, Kesiswaan, Keamanan, E-Rapor, Tutorials, Gamifikasi) dan trigger sinkronisasi `wali_kelas`.

---

## 3. Setup Cloudflare R2

1. Buka **Cloudflare Dashboard → R2 Object Storage → Create bucket** (mis. nama bucket: `guru-app`).
2. Buat **R2 API Token** (Permission: *Object Read & Write* pada bucket tersebut) untuk mendapatkan:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
3. *(Disarankan)* Aktifkan **Public Development URL (`r2.dev`)** atau **Custom Domain** pada bucket R2 lalu isi `R2_PUBLIC_URL` & `NEXT_PUBLIC_R2_PUBLIC_URL`.
   - Jika dikosongkan, sistem otomatis melayani file melalui endpoint proxy Next.js `/api/storage/file?key=...`.
4. Struktur folder/prefix objek di dalam bucket R2:
   - `public-files/...` — Pusat Berkas (`/berkas`, `/api/berkas`)
   - `tugas-siswa/<PIN>/...` — Lampiran pengumpulan tugas siswa (`/api/soal/submit`)
   - `catatan-foto/<userId>/...` — Lampiran foto pada Catatan Guru (`/catatan`)

---

## 4. Konfigurasi `.env.local`

Salin `.env.example` menjadi `.env.local` (atau lengkapi nilai yang ada):

```env
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=password_mysql_anda
MYSQL_DATABASE=guru_app

R2_ACCOUNT_ID=...
R2_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=guru-app
R2_PUBLIC_URL=https://pub-xxxx.r2.dev
NEXT_PUBLIC_R2_PUBLIC_URL=https://pub-xxxx.r2.dev

SESSION_SECRET=string-acak-minimal-32-karakter
JWT_SECRET_KEY=string-acak-minimal-32-karakter
```

---

## 5. Membuat Akun Admin Pertama

Setelah MySQL aktif dan `sql/mysql_schema.sql` sudah dijalankan:

```bash
npm run db:create-admin
```

Atau via argumen langsung:

```bash
node scripts/create_admin.js --username admin --password password123 --nama "Administrator"
```

---

## 6. Catatan Migrasi Data dari Supabase Lama (Jika Ada Data Eksisting)

- **Data Tabel (Backup/Restore Excel)**: Anda dapat melakukan **Backup (.xlsx)** dari aplikasi Supabase lama di `/admin/backup`, lalu melakukan **Restore** di versi MySQL melalui `/admin/backup`.
- **Password Pengguna**: Karena hash password `auth.users` di Supabase tidak ikut terbawa pada ekspor tabel `public.users`, Admin perlu menyetel ulang password guru/staf (lewat `/admin/pengguna` atau impor ulang Excel) setelah migrasi data pengguna.
- **File Storage**: Salin objek dari bucket Supabase (`public-files`, `tugas-siswa`, `catatan-foto`) ke bucket Cloudflare R2 dengan prefix folder yang sama, lalu perbarui URL lama di tabel `pengumpulan_tugas.link_file` dan `catatan.foto_url` jika domain berubah.
