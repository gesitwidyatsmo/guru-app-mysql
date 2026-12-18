# Peta Lengkap Data Rapor (Cover hingga Lembar Penutup)

Dokumen ini memetakan **seluruh elemen data yang tercetak pada Rapor SMP IT Tebuireng 4 Al-Ishlah** mulai dari **Lembar 1 (Cover Rapor)** sampai **Lembar Penutup (Tanda Tangan Kepala Sekolah)**, lengkap dengan sumber penyimpanan di database Supabase, menu UI tempat menginput, endpoint API, prioritas fallback, serta matriks hak akses per role.

Referensi implementasi utama:
- Agregator bundle cetak: `src/app/api/erapor/cetak/route.js`
- Renderer lembar cetak A4: `src/components/erapor/RaporPrintWorkspace.jsx`
- Resolusi kementerian cover & formatter biodata: `src/lib/eraporPrintUtils.js`
- Resolusi titimangsa multi-Tahun Ajaran & multi-Semester: `src/lib/raporTitimangsaUtils.js`
- Pengaturan titimangsa & lock global: `src/app/api/erapor/settings/route.js`
- Pengaturan profil & cover sekolah: `src/app/api/settings/route.js`
- Otentikasi & otorisasi E-Rapor: `src/lib/eraporAuth.js`

---

## Ringkasan Matriks Hak Akses Role

| Role | Cover & Identitas Sekolah (`/admin/sekolah` / `/kepsek/sekolah`) | Titimangsa Multi-TA & Pejabat (`/kurikulum/rapor` Tab 1 / `/kepsek/titimangsa`) | Biodata Siswa (`/wali-kelas/biodata`, `/admin/siswa`, `/kurikulum/siswa`) | Nilai Akademik (Kuantitatif, Kualitatif, TP) | Ekskul, Ketidakhadiran, Catatan Wali | Pleno Kenaikan Kelas (Sem 2) | Global Lock, Kunci Rombel, Master Ekskul/Catatan |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Kepala Sekolah** | **CRUD** *(portal Kepsek `/kepsek/sekolah`, khusus `profil_sekolah`)* | **CRUD** *(portal Kepsek `/kepsek/titimangsa`, tambah/edit/hapus per TA & Semester)* | Baca Saja | **Baca Saja** *(blokir tulis via `requireERaporWriteAccess`)* | **Baca Saja** *(blokir tulis)* | **Baca Saja** *(blokir tulis)* | **Baca Saja** *(ditolak 403 di `toggle_lock_only` & API lain)* |
| **Kurikulum** | Baca *(edit via `/kurikulum/rapor` untuk alamat & kepsek)* | **CRUD** | **CRUD** | **CRUD** *(termasuk override jika terkunci)* | **CRUD** *(termasuk override jika terkunci)* | **CRUD** | **CRUD** |
| **Admin / Superadmin** | **CRUD** | **CRUD** | **CRUD** | **CRUD** *(termasuk override jika terkunci)* | **CRUD** *(termasuk override jika terkunci)* | **CRUD** | **CRUD** |
| **Wali Kelas (`Guru` pengampu rombel)** | Tidak ada edit | Baca saat cetak *(override sementara di layar cetak saja)* | **CRUD khusus siswa rombel binaannya** | **CRUD hanya mapel yang diajar** *(sesuai KBM/jadwal, jika tidak terkunci)* | **CRUD khusus rombel binaannya** *(jika tidak terkunci)* | **CRUD khusus rombel binaannya** | Kunci level-1 rombel sendiri *(tergantung global lock)* |
| **Guru Mapel** | Tidak ada | Baca | Baca rombel ajar | **CRUD mapel & kelas ajar** *(jika tidak terkunci)* | Khusus mapel ekskul binaan via nilai mapel | Tidak ada | Tidak ada |
| **Kesiswaan** | Tidak ada | Tidak ada | **Tambah siswa baru (`POST /api/siswa`)** | Tidak ada | Tidak ada | Tidak ada | Tidak ada |

---

## 1. Lembar 1 — Cover Rapor (`renderCoverPage`)

| Elemen Tercetak di Rapor | Lokasi Penyimpanan (Database / JSON) | Lokasi Menu Input UI & API | Role Berhak Mengisi / Mengubah | Fallback / Nilai Bawaan |
| :--- | :--- | :--- | :--- | :--- |
| Judul **`RAPOR`** | Teks statis di komponen cetak (`RaporPrintWorkspace.jsx`) | — | Tidak perlu diinput | Selalu tercetak `RAPOR` |
| **Nama Satuan Pendidikan** | `app_settings` (`key = 'profil_sekolah'`, JSON `value.nama_sekolah`) | `/admin/sekolah` *(sidebar Kepsek: **Cover & Identitas Sekolah**)* → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'SMP IT TEBUIRENG 4 AL-ISHLAH'` |
| **Logo Sekolah** (tengah cover) | `app_settings` (`key = 'profil_sekolah'`, JSON `value.logo_kiri`) | `/admin/sekolah` (bagian Logo Kiri / Logo Sekolah) → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `DEFAULT_LOGO_KIRI` (`/logo.png`) |
| **Nama Peserta Didik** | Tabel `public.siswa` kolom `nama_lengkap` | `/admin/siswa`, `/kurikulum/siswa`, `/wali-kelas/biodata`, `/siswa/[id]` → `POST/PUT /api/siswa` | **Admin**, **Kurikulum**, **Superadmin**, **Wali Kelas** (rombelnya), **Kesiswaan** (`POST` baru) | — *(wajib diisi)* |
| **NIS / NISN** | Tabel `public.siswa` kolom `nis` dan `nisn` | `/admin/siswa`, `/kurikulum/siswa`, `/wali-kelas/biodata`, `/siswa/[id]` → `POST/PUT /api/siswa` | Sama dengan Nama Peserta Didik | `'- / -'` |
| **Teks Kementerian Resmi** | `app_settings` (`key = 'profil_sekolah'`, JSON `value.kementerian_rapor`) | `/admin/sekolah` (input **Kementerian Resmi — Cover Rapor**) → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `resolveRaporCoverMinistry()` → `'KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH'` *(otomatis menolak teks nama yayasan dari `value.kementerian`)* |
| **`REPUBLIK INDONESIA`** | Teks statis di `RaporPrintWorkspace.jsx` | — | Tidak perlu diinput | Selalu tercetak `REPUBLIK INDONESIA` |

> **Catatan Kop Surat vs Cover Rapor:** Kolom `value.kementerian` pada `profil_sekolah` tetap digunakan khusus untuk **Kop Surat / Header Yayasan** (`YAYASAN AL-ISHLAH KUALA GADING`), sedangkan Cover Rapor membaca khusus `value.kementerian_rapor` melalui `resolveRaporCoverMinistry`.

---

## 2. Lembar 2 — Identitas Sekolah (`renderSchoolIdentityPage`)

Seluruh poin di Lembar 2 bersumber dari `app_settings` (`key = 'profil_sekolah'`) melalui endpoint `GET /api/erapor/cetak`. Menu input utama berada di **`/admin/sekolah`** (`PUT /api/settings`) yang dapat dikelola penuh oleh **Admin**, **Superadmin**, dan **Kepala Sekolah**.

| Baris Identitas Sekolah | Key JSON / Kolom Database | Menu Input & API | Role Berhak | Fallback |
| :--- | :--- | :--- | :--- | :--- |
| Nama Satuan Pendidikan | `app_settings['profil_sekolah'].nama_sekolah` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'SMP IT TEBUIRENG 4 AL-ISHLAH'` |
| NPSN | `app_settings['profil_sekolah'].npsn` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'69953165'` |
| NIS / NSS / NDS | `app_settings['profil_sekolah'].nis_nss_nds` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `rapor_pengaturan.nis_nss_nds` → `'-'` |
| Alamat — Satuan Pendidikan | `rapor_pengaturan.alamat_sekolah` / `app_settings['rapor_settings'].alamat_sekolah` / `app_settings['profil_sekolah'].alamat` | `/admin/sekolah` → `PUT /api/settings` atau `/kurikulum/rapor` Tab 1 → `POST /api/erapor/settings` | **Admin**, **Superadmin**, **Kepala Sekolah**, **Kurikulum** *(Tab 1)* | `'Sekretariat Jl. Perintis Desa Kuala Gading...'` |
| Alamat — Kelurahan / Desa | `app_settings['profil_sekolah'].kelurahan_desa` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'Kuala Gading'` |
| Alamat — Kecamatan | `app_settings['profil_sekolah'].kecamatan` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'Batang Cenaku'` |
| Alamat — Kota / Kabupaten | `app_settings['profil_sekolah'].kota_kabupaten` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'Indragiri Hulu'` |
| Alamat — Provinsi | `app_settings['profil_sekolah'].provinsi` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'Riau'` |
| Website | `app_settings['profil_sekolah'].website` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'www.tebuireng4.com'` |
| E-mail | `app_settings['profil_sekolah'].email` | `/admin/sekolah` → `PUT /api/settings` | **Admin**, **Superadmin**, **Kepala Sekolah** | `'tebuireng4_alishlah@yahoo.com'` |

---

## 3. Lembar 3 — Identitas Peserta Didik / Biodata Siswa (`renderStudentBiodataPage`)

### A. Poin 1–17 Biodata Siswa
Seluruh data poin 1–17 disimpan di tabel **`public.siswa`** pada Supabase dan dapat dikelola melalui:
- Menu **Wali Kelas**: `/wali-kelas/biodata` (`ModalEditBiodataSiswa` + `ModalMassalDiterimaSiswa`)
- Menu **Admin / Kurikulum**: `/admin/siswa`, `/kurikulum/siswa` (`POST /api/siswa/bulk-import` & `PATCH /api/siswa` isi massal)
- Halaman **Detail Siswa**: `/siswa/[id]` (`ModalEditSiswa`)
- API: `POST /api/siswa`, `PUT /api/siswa`, `PATCH /api/siswa`, dan `POST /api/siswa/bulk-import`
- **Role Berhak Mengedit**: **Admin**, **Kurikulum**, **Superadmin**, serta **Guru yang tercatat sebagai Wali Kelas** rombel siswa tersebut (`kelas.id_wali_kelas`); **Kesiswaan** dapat menambah siswa baru (`POST`). **Kepala Sekolah** hanya membaca.

| No | Field Tercetak di Rapor | Kolom di Tabel `public.siswa` | Lokasi Tab pada Form Edit | Fallback Bila Kosong |
| :---: | :--- | :--- | :--- | :--- |
| 1 | Nama Peserta Didik (Lengkap) | `nama_lengkap` | Tab **Akademik & ID** | — |
| 2 | Nomor Induk / NISN | `nis` / `nisn` | Tab **Akademik & ID** | `'- / -'` |
| 3 | Tempat Tanggal Lahir | `tempat_lahir`, `tanggal_lahir` | Tab **Kelahiran & Keluarga** | `'-'` |
| 4 | Jenis Kelamin | `jenis_kelamin` | Tab **Akademik & ID** | `'-'` |
| 5 | Agama | `agama` | Tab **Kelahiran & Keluarga** | `'Islam'` |
| 6 | Status dalam Keluarga | `status_dalam_keluarga` | Tab **Kelahiran & Keluarga** | `'Anak Kandung'` |
| 7 | Anak ke | `anak_ke` | Tab **Kelahiran & Keluarga** | `'-'` |
| 8 | Alamat Peserta Didik | `alamat` | Tab **Domisili & Kontak** *(Modal Wali)* / **Alamat** *(`/siswa/[id]`)* | `'-'` |
| 9 | Nomor Telepon | `telepon_siswa` → `no_hp` → `hp` → `telepon` → `telepon_wali` | Tab **Domisili & Kontak** / **Alamat** (`no_hp`) | `'-'` |
| 10 | Sekolah Asal | `sekolah_asal` | Tab **Kelahiran & Keluarga** | `'-'` |
| 11a | Diterima di sekolah ini — **Di kelas** | `diterima_di_kelas` | Tab **Kelahiran & Keluarga** + Modal **Isi Massal Diterima** | `'-'` |
| 11b | Diterima di sekolah ini — **Pada tanggal** | `diterima_pada_tanggal` | Tab **Kelahiran & Keluarga** + Modal **Isi Massal Diterima** + Excel Import | `'-'` |
| 12a | Nama Orang Tua — **Ayah** | `nama_ayah` | Tab **Orang Tua & Wali** | `'-'` |
| 12b | Nama Orang Tua — **Ibu** | `nama_ibu` | Tab **Orang Tua & Wali** | `'-'` |
| 13 | Alamat & Nomor Telepon Orang Tua | `alamat_orang_tua` *(fallback `alamat`)* & `telepon_orang_tua` | Tab **Orang Tua & Wali** | Alamat: `siswa.alamat` → `'-'`; Telepon: `'-'` |
| 14a | Pekerjaan Orang Tua — **Ayah** | `pekerjaan_ayah` | Tab **Orang Tua & Wali** | `'-'` |
| 14b | Pekerjaan Orang Tua — **Ibu** | `pekerjaan_ibu` | Tab **Orang Tua & Wali** | `'-'` |
| 15 | Nama Wali Peserta Didik | `wali_siswa` / `nama_wali` | Tab **Orang Tua & Wali** | `'-'` |
| 16 | Alamat & Nomor Telpon Wali | `alamat_wali`, `telepon_wali` | Tab **Orang Tua & Wali** | `'-'` |
| 17 | Pekerjaan Wali Peserta Didik | `pekerjaan_wali` | Tab **Orang Tua & Wali** | `'-'` |

### B. Kotak Foto 3x4 & Tanda Tangan Kepala Sekolah di Lembar 3
| Elemen | Sumber Data & Penyimpanan | Menu Input & API | Role Berhak | Fallback |
| :--- | :--- | :--- | :--- | :--- |
| Kotak **Foto 3 x 4 cm** | Bingkai kosong statis di template (`RaporPrintWorkspace.jsx`) | — | Foto fisik ditempel setelah cetak | — |
| **Tempat** (TTD Lembar Biodata) | `tempatRaporDisplay` ← `sekolah.tempat_rapor` dari `resolveTitimangsaForPeriod()` (`rapor_settings.periode_map` → `rapor_pengaturan.tempat_rapor` → `rapor_settings.tempat_rapor` → `profil_sekolah.kota_kabupaten`) | `/kurikulum/rapor` Tab **Titimangsa & Pejabat** → `POST /api/erapor/settings` *(plus override sementara saat pratinjau cetak)* | **Kepala Sekolah**, **Kurikulum**, **Admin**, **Superadmin** | `'Kuala Gading'` |
| **Tanggal** (TTD Lembar Biodata) | `public.siswa.diterima_pada_tanggal` *(per masing-masing siswa, agar tanggal pengesahan biodata sesuai tanggal siswa masuk — termasuk siswa pindahan)* | `/wali-kelas/biodata`, `/admin/siswa`, `/kurikulum/siswa`, `/siswa/[id]` → `PUT / PATCH /api/siswa` | **Admin**, **Kurikulum**, **Superadmin**, **Wali Kelas** rombelnya | `'-'` |
| **Nama & NIP/NPY Kepala Sekolah** | `resolveTitimangsaForPeriod()`: 1) override periode `app_settings['rapor_settings'].periode_map[key]` (`nama_kepsek`, `nip_kepsek`) → 2) `rapor_pengaturan` → 3) `app_settings['rapor_settings']` → 4) `app_settings['profil_sekolah']` (disinkronkan dengan `users` role `Kepala Sekolah` di `/api/settings`) | `/kurikulum/rapor` Tab 1 → `POST /api/erapor/settings` dan/atau `/admin/pengguna` (akun role Kepala Sekolah) | **Kepala Sekolah**, **Kurikulum**, **Admin**, **Superadmin** | Nama: `'Mujib Kodar, S.Pd,I'`; NIP: `'-'` |

---

## 4. Lembar 4–5 — Header Siswa & Laporan Hasil Belajar (Nilai Akademik)

### A. Header Identitas Rapor (Atas Setiap Lembar Nilai & Ekskul)
| Field Header | Sumber Database | Menu Input | Role Berhak | Fallback |
| :--- | :--- | :--- | :--- | :--- |
| Nama Peserta Didik & NIS/NISN | Tabel `public.siswa` (`nama_lengkap`, `nis`, `nisn`) | `/admin/siswa`, `/kurikulum/siswa`, `/wali-kelas/biodata` | Admin, Kurikulum, Superadmin, Wali Kelas | `'-'` |
| Nama Sekolah & Alamat Sekolah | `app_settings['profil_sekolah']`, `rapor_pengaturan.alamat_sekolah`, `rapor_settings.alamat_sekolah` | `/admin/sekolah` & `/kurikulum/rapor` Tab 1 | Admin, Superadmin, Kepala Sekolah, Kurikulum | Nama default & alamat sekretariat |
| Kelas | Tabel `public.kelas` (`nama_kelas`) | `/admin/kelas` atau `/kurikulum/kelas` | Admin, Kurikulum, Superadmin | `siswa.kelas` |
| Fase | Nilai statis `'D'` di `cetak/route.js` (kurikulum SMP) | — | — | `'D'` |
| Semester | Parameter query `?semester=` atau `tahun_ajar.semester` (`is_aktif = true`) | `/admin/tahun-ajar` atau `/kurikulum/tahun-ajar` | Admin, Kurikulum, Superadmin | `'1 (Ganjil)'` / `'2 (Genap)'` |
| Tahun Pelajaran | Parameter query `?tahun_ajaran=` atau `tahun_ajar.nama` (`is_aktif = true`) | `/admin/tahun-ajar` atau `/kurikulum/tahun-ajar` | Admin, Kurikulum, Superadmin | `'2026/2027'` |

### B. Tabel Nilai & Capaian Kompetensi
| Kolom Tabel Nilai | Tabel Database & Query | Menu Input UI & API | Role Berhak | Aturan / Fallback |
| :--- | :--- | :--- | :--- | :--- |
| Daftar **Mata Pelajaran** | Tabel `public.mapel` (`id`, `mapel`, `nama_resmi`, `kelompok`), disaring aktif per rombel berdasar `jadwal` & `guru_kbm` (atau sudah ada nilai). Kecuali kelompok `Ekskul`, `MP-ASW`, `MP-KHOT`. | `/admin/mapel`, `/kurikulum/mapel` (dan penugasan `/admin/penugasan` atau `/kurikulum/penugasan`) | **Admin**, **Kurikulum**, **Superadmin** | Jika jadwal/KBM kosong, tampilkan seluruh mapel non-ekskul |
| **Nilai Akhir** (Angka) | Tabel `rapor_nilai_kuantitatif` (`siswa_id`, `mapel_id`, `semester`, `tahun_ajaran`, `nilai_akhir`) | `/erapor/nilai-kuantitatif` & `/erapor/rekap-nilai` → `POST /api/erapor/nilai-kuantitatif` / `rekap-nilai` | **Guru Mapel** (sesuai `guru_kbm`/`jadwal`, bila tidak terkunci), **Admin**, **Kurikulum**, **Superadmin** *(Kepala Sekolah **Baca Saja**)* | `'-'` bila belum diisi |
| **Capaian Kompetensi** | Tabel `rapor_nilai_kualitatif` (`deskripsi_tertinggi`, `deskripsi_terendah`); butir TP di `rapor_tujuan_pembelajaran` | `/erapor/tujuan-pembelajaran` & `/erapor/nilai-kualitatif` → `POST /api/erapor/nilai-kualitatif` | **Guru Mapel** (sesuai `guru_kbm`/`jadwal`, bila tidak terkunci), **Admin**, **Kurikulum**, **Superadmin** *(Kepala Sekolah **Baca Saja**)* | Menggabungkan `deskripsi_tertinggi` + `" Namun "` + `lowercaseFirstPreservingTerms(deskripsi_terendah)` (`'-'` jika kosong) |

---

## 5. Lembar 6 (Penutup) — Ekskul, Ketidakhadiran, Catatan, Pleno, & 3 TTD Akhir

### A. Ekstrakurikuler, Ketidakhadiran, Catatan Wali, & Keputusan Pleno
| Bagian Penutup | Penyimpanan Database | Menu Input UI & API | Role Berhak | Fallback / Logika Khusus |
| :--- | :--- | :--- | :--- | :--- |
| **Kegiatan Ekstrakurikuler** | Tabel `rapor_ekstrakurikuler` + sinkron otomatis dari mapel berkategori `Ekskul` / `MP-ASW` / `MP-KHOT` di `rapor_nilai_kuantitatif` & `rapor_nilai_kualitatif`; master daftar di `app_settings` / API `/api/erapor/master-ekskul` | Input siswa: `/erapor/ekstrakurikuler` (`POST /api/erapor/ekstrakurikuler`) atau otomatis saat guru pembina mengisi `/erapor/nilai-kuantitatif`. Master daftar: `/kurikulum/rapor` Tab 3. | Input siswa: **Wali Kelas** rombelnya (bila tidak terkunci), **Admin**, **Kurikulum**, **Superadmin** *(Kepala Sekolah **Baca Saja**)*. Master ekskul: **Admin**, **Kurikulum**, **Superadmin**. | Predikat & narasi mapel ekskul otomatis dikonversi via `convertMapelScoreToEkskul()`; wajib menyertakan `Praja Muda Karana (Pramuka)` jika belum ada (`'-'`). |
| **Ketidakhadiran** (Sakit, Izin, Tanpa Keterangan) | Tabel `rapor_ketidakhadiran` (`sakit`, `izin`, `tanpa_keterangan`); dapat ditarik otomatis dari rekap harian `absensi_mapel` + `absensi_mapel_siswa` *(memakai `normStatus`)* | `/erapor/ketidakhadiran` (input manual maupun tombol *Tarik Rekap Absensi*) → `POST /api/erapor/ketidakhadiran` | **Wali Kelas** rombelnya (bila tidak terkunci), **Admin**, **Kurikulum**, **Superadmin** *(Kepala Sekolah **Baca Saja**)* | `0 Hari` untuk masing-masing kolom bila belum diisi |
| **Catatan Wali Kelas** | Tabel `rapor_ketidakhadiran` (`catatan_wali_kelas`); bank template di `/api/erapor/template-catatan` | Input: `/erapor/ketidakhadiran` → `POST /api/erapor/ketidakhadiran`. Template Bank Catatan: `/kurikulum/rapor` Tab 3. | Input catatan: **Wali Kelas** rombelnya (bila tidak terkunci), **Admin**, **Kurikulum**, **Superadmin** *(Kepala Sekolah **Baca Saja**)*. Master template: **Admin**, **Kurikulum**, **Superadmin**. | `'-'` bila kosong |
| **Keputusan Pleno Kenaikan / Kelulusan** *(khusus Semester 2 / Genap)* | `app_settings` (`key = 'rapor_pleno_<tahun_ajaran>_<kelas_id>'`) **dan** tabel `rapor_pleno_kenaikan` (`keputusan_pleno`, `catatan_pleno`) | `/kurikulum/rapor` Tab 4 (**Pleno Kenaikan Kelas**) → `POST /api/erapor/pleno` | **Admin**, **Kurikulum**, **Superadmin**, serta **Wali Kelas** rombel terkait *(Kepala Sekolah **Baca Saja**)* | Jika belum diputuskan: `'(Keputusan kenaikan kelas / kelulusan belum ditetapkan di Pleno)'` |

### B. Blok 3 Tanda Tangan Resmi (Lembar Penutup Rapor)

| Posisi TTD | Elemen yang Tercetak | Sumber Database & Urutan Prioritas | Menu Input UI & API | Role Berhak | Fallback |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Kiri Atas** | `Mengetahui, Orang Tua / Wali` + garis tanda tangan | Label statis template (`RaporPrintWorkspace.jsx`) | — | Ditandatangani basah oleh Orang Tua/Wali setelah cetak | — |
| **Kanan Atas — Titimangsa** | `{tempatRapor}, {tanggalRapor}` | **`resolveTitimangsaForPeriod()`** (`raporTitimangsaUtils.js`):<br>1. `app_settings['rapor_settings'].periode_map['<TA>__sem_<1\|2>']`<br>2. Legacy `rapor_pengaturan` / `rapor_settings` (`tanggal_rapor_ganjil` / `tanggal_rapor_genap`) *bila tahun cocok dengan periode aktif*<br>3. `tahun_ajar.tanggal_selesai`<br>4. Fallback otomatis `20 Desember <tahun1>` / `26 Juni <tahun2>` | Pengaturan resmi permanen (multi-TA & semester): `/kurikulum/rapor` Tab 1 (`Titimangsa & Pejabat`) → `POST / DELETE /api/erapor/settings`. *(Dapat juga diakses Kepsek lewat sidebar **Titimangsa & Cetak Rapor**)*. Di pratinjau cetak (`/erapor/cetak`, `/kurikulum/rapor/cetak`), tersedia override sementara di layar cetak (tidak disimpan ke DB). | **Kepala Sekolah**, **Kurikulum**, **Admin**, **Superadmin** | Tempat: `'Kuala Gading'`; Tanggal: `tahun_ajar.tanggal_selesai` → `20 Desember <tahun1>` / `26 Juni <tahun2>` |
| **Kanan Atas — Wali Kelas** | Nama & NIP Wali Kelas (`Wali Kelas,`) | Tabel `public.kelas` (`id_wali_kelas` → relasi ke `public.users` kolom `nama_lengkap` dan `nip`), fallback teks `kelas.wali_kelas` | `/admin/kelas` atau `/kurikulum/kelas` (penetapan wali kelas) dan `/admin/pengguna` (nama & NIP akun guru) | **Admin**, **Kurikulum** *(penetapan kelas)*, **Superadmin** | Nama: `'Wali Kelas'`; NIP: `'-'` |
| **Bawah Tengah — Kepala SMP** | `Mengetahui, Kepala {sekolah.nama_sekolah}` + Nama & NIP/NPY Kepala Sekolah | **`resolveTitimangsaForPeriod()`**:<br>1. Override periode pada `periode_map[key].nama_kepsek` / `nip_kepsek` *(bila diisi khusus TA/Sem terkait)*<br>2. `rapor_pengaturan.nama_kepsek` / `nip_kepsek`<br>3. `app_settings['rapor_settings'].nama_kepsek` / `nip_kepsek`<br>4. `app_settings['profil_sekolah']` (juga menyinkronkan user aktif role `Kepala Sekolah` pada `GET /api/settings`) | `/kurikulum/rapor` Tab 1 (`POST /api/erapor/settings`), atau penetapan akun Kepala Sekolah di `/admin/pengguna` | **Kepala Sekolah**, **Kurikulum**, **Admin**, **Superadmin** | Nama: `'Mujib Kodar, S.Pd,I'`; NIP: `'-'` |

---

## 6. Lokasi Cetak & Manajemen Periode Mendatang

- **Manajemen Multi-Tahun Ajaran & Multi-Semester Titimangsa**:
  Disimpan di `app_settings` (`key = 'rapor_settings'`, objek `periode_map`) sehingga sekolah dapat menyiapkan tanggal pembagian rapor serta (opsional) pergantian Kepala Sekolah jauh sebelum periode aktif dimulai—baik **TA 2026/2027 Semester Ganjil**, **TA 2026/2027 Semester Genap**, maupun **TA 2027/2028, 2028/2029, dan seterusnya**—tanpa menimpa riwayat periode sebelumnya dan tanpa memerlukan tabel SQL baru.
- **Kontrol Penguncian Nilai (`lock-kelas` & Global Lock)**:
  Status penguncian disimpan di `rapor_pengaturan.is_locked_global` dan `rapor_status_kelas` (`/api/erapor/lock-kelas`, `/kurikulum/rapor` Tab 2). Penguncian dan pembukaan kunci hanya boleh dilakukan oleh **Kurikulum**, **Admin**, **Superadmin** (serta kunci level-1 oleh **Wali Kelas** rombelnya); **Kepala Sekolah** selalu diblokir pada operasi kunci dan pengubahan nilai/presensi/ekskul/pleno.
- **Halaman Pratinjau & Cetak Rapor**:
  - **Kepala Sekolah**: `/kepsek/sekolah` (Cover & Identitas Sekolah), `/kepsek/titimangsa` (Titimangsa Multi-TA & Pejabat), dan `/kepsek/rapor/cetak` (Pratinjau & Cetak Rapor dalam portal `/kepsek`).
  - **Admin / Kurikulum**: `/kurikulum/rapor/cetak` (semua rombel) atau `/erapor/cetak`.
  - **Wali Kelas**: `/erapor/cetak` (rombel binaannya).
