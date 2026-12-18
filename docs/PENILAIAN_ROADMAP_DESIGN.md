# 📋 Desain & Roadmap Pengembangan Lanjutan: Modul Penilaian (Skenario Khusus)

> **Dokumen Teknis:** Spesifikasi Logika Bisnis, Perubahan Skema Database, Aturan Perhitungan Buku Besar, dan Rencana Antarmuka untuk Pengembangan Mendatang.  
> **Target Pengguna:** Guru Mapel, Wali Kelas, Bidang Kurikulum, Kepala Sekolah, dan Administrator.  
> **Status:** ⏳ Backlog / Pengembangan Mendatang *(Belum Diimplementasikan)*

---

## Daftar Isi

1. [Ringkasan Kebijakan Saat Ini vs Pengembangan Mendatang](#1-ringkasan-kebijakan-saat-ini-vs-pengembangan-mendatang)
2. [Pengembangan 1: Tugas Remedial Terpisah — Pola B (Bukti Administrasi Kurikulum)](#2-pengembangan-1-tugas-remedial-terpisah--pola-b-bukti-administrasi-kurikulum)
3. [Pengembangan 2: Siswa Pindahan Tengah Semester & Dispensasi Khusus (`Exempt`)](#3-pengembangan-2-siswa-pindahan-tengah-semester--dispensasi-khusus-exempt)
4. [Rancangan Perubahan Skema Database (Supabase)](#4-rancangan-perubahan-skema-database-supabase)
5. [Matriks Dampak pada Halaman & API Terkait](#5-matriks-dampak-pada-halaman--api-terkait)
6. [Checklist Pentahapan Implementasi & Uji Regresi](#6-checklist-pentahapan-implementasi--uji-regresi)

---

## 1. Ringkasan Kebijakan Saat Ini vs Pengembangan Mendatang

Dokumen ini mencatat batas yang jelas antara **aturan operasional fase saat ini** dan **fitur skenario khusus yang dijadwalkan untuk pengembangan mendatang**:

| No | Skenario Khusus | Keputusan Operasional Saat Ini | Rencana Pengembangan Mendatang (Dokumen Ini) |
| :--- | :--- | :--- | :--- |
| **1** | **Tugas Masih Dikoreksi / Belum Selesai Input Semua Siswa** | ✅ **Disetujui (Berlaku Sekarang).** Tidak memaksa simpan `0` diam-diam saat buat tugas baru; biarkan kosong (`null`) sebagai penanda *"Belum Dinilai"*, gunakan **Aturan 2 Tingkat** di rekap (`assignList.length` di Tingkat 1 + normalisasi komponen kosong di Tingkat 2), serta tampilkan peringatan di halaman rekap jika masih ada siswa kosong. | Dipertahankan sebagai fondasi; bila diperlukan dapat ditambah flag status tugas (`Draft` vs `Final`) agar tugas yang masih dikoreksi belum masuk kalkulasi sementara rapor. |
| **2** | **Tugas Remedial / Perbaikan / Susulan Terbatas** | ✅ **Pakai Pola A — Tanpa Ubah Skema.** Guru memperbarui nilai siswa yang remedial langsung pada **tugas aslinya** (dengan catatan remedial di kolom `deskripsi`), sehingga jumlah tugas kelas tidak bertambah dan nilai siswa yang sudah tuntas tetap aman. | 🔄 **Upgrade ke Pola B.** Mendukung pembuatan tugas bertipe khusus **`Remedial`** secara terpisah sebagai arsip resmi bukti administrasi Kurikulum/Kepsek tanpa merusak rata-rata siswa tuntas. |
| **3** | **Siswa Pindahan Masuk Tengah Semester (atau Dispensasi Khusus)** | ✅ **Ikuti Pola Skenario 2 (Pola A).** Siswa pindahan diberikan **tugas susulan / pengganti** untuk mengisi tugas yang tertinggal (atau disesuaikan manual di `/erapor/rekap-nilai` / `/erapor/nilai-kuantitatif`). | 🔄 **Dukungan Penanda `Exempt` & `tanggal_masuk`.** Sistem mengenali sel bernilai `exempt` dan tanggal efektif masuk siswa sehingga tugas sebelum siswa masuk otomatis tidak masuk pembagi. |

---

## 2. Pengembangan 1: Tugas Remedial Terpisah — Pola B (Bukti Administrasi Kurikulum)

### 2.1 Latar Belakang & Masalah yang Dipecahkan
Dalam praktik supervisi akademik, Bidang Kurikulum dan Kepala Sekolah sering memerlukan **jejak administrasi pelaksanaan remedial** secara eksplisit: kapan remedial diadakan, siapa saja peserta remedial, berapa nilai sebelum vs sesudah remedial, serta materi apa yang diremedialkan.

Jika guru membuat tugas baru berjudul *"Remedial UH 1"* menggunakan tipe reguler (`Formatif` / `Sumatif`) pada sistem yang menerapkan pembagi `assignList.length`:
* 25 siswa yang sudah tuntas dan tidak ikut remedial menjadi kosong (`null`) pada entri tugas remedial tersebut.
* Jika dianggap `0` dan ikut membagi rata-rata kelas, **nilai siswa tuntas akan anjlok drastis** (misal `90` menjadi `(90 + 0) / 2 = 45`).

**Pola B** memisahkan tugas bertipe **`Remedial`** secara struktural agar dokumentasi tetap tersimpan di `/kurikulum/penilaian` dan `/kepsek/penilaian` tanpa mengganggu pembagi siswa yang tidak mengikuti remedial.

### 2.2 Desain Alur Data & Logika Perhitungan
1. **Penambahan Tipe Penilaian `Remedial`**:
   * Pada dropdown **Tipe** (saat ini hanya `Formatif`, `Sumatif`, `SAS`), ditambahkan opsi **`Remedial`**.
   * Guru dapat memilih **Tugas Asal yang Diremedial** (`parent_tugas_id`, opsional) serta **Target Komponen** (`Formatif` atau `Sumatif`) dan **Batas Nilai Maksimal** (misal dibatasi maksimal sebesar `KKTP/KKM`, atau sesuai nilai riil remedial tanpa batas).
2. **Aturan Agregasi di Mesin Rekap (`getAvg`)**:
   * **Filter Tugas Reguler vs Remedial:**
     Tugas dengan `type === 'Remedial'` **tidak dimasukkan** ke daftar pembagi reguler kelas (`assignments.harian` / `assignments.sumatif` / `assignments.uas`).
   * **Untuk Siswa yang TIDAK Ikut Remedial (`nilai === null` / tidak ada baris):**
     Diabaikan sepenuhnya (tidak dianggap `0` dan tidak menambah jumlah pembagi).
   * **Untuk Siswa yang MENGIKUTI Remedial (memiliki baris nilai):**
     Tersedia 2 mekanisme yang dapat dipilih sekolah (atau dikonfigurasi per tugas remedial):
     * **Mode 1 — Perbaikan Tugas Tertarget (`parent_tugas_id` terisi):**
       Nilai tugas asal milik siswa tersebut otomatis dievaluasi ulang menjadi:
       $$\text{Nilai Efektif Tugas Asal} = \max\left(\text{Nilai Awal},\; \min(\text{Nilai Remedial},\; \text{Batas Maks})\right)$$
       *(Dengan aturan tidak pernah menurunkan nilai awal bila siswa gagal di remedial.)*
     * **Mode 2 — Remedial Mandiri per Kategori (`parent_tugas_id` kosong):**
       Nilai remedial menggantikan skor terendah siswa pada kategori terkait (atau menjadi pengungkit rata-rata kategori tersebut khusus bagi siswa peserta remedial), dengan batas opsional maksimal KKTP.

### 2.3 Contoh Simulasi Angka (Pola B)
Misal Kelas VII-A mengadakan **UH 1 (Formatif)** dengan KKTP `75`:
* **Siswa A (Tuntas):** UH 1 = `90`, tidak ikut `Remedial UH 1` (`null`).
  * Hasil Formatif Siswa A tetap = **`90`** (`Remedial UH 1` diabaikan).
* **Siswa B (Remedial, Mode Batas KKTP = 75):** UH 1 = `55`, ikut `Remedial UH 1` dapat `85`.
  * Nilai awal `55` di-upgrade ke `min(85, 75) = 75`, sedangkan bukti historis bahwa Siswa B awalnya mendapat `55` dan menuntaskan remedial dengan skor `85` tetap tercatat di riwayat tugas `Remedial UH 1`.
* **Siswa C (Remedial, Tanpa Batas KKTP):** UH 1 = `55`, ikut `Remedial UH 1` dapat `85`.
  * Nilai efektif Siswa C menjadi **`85`**.

### 2.4 Kebutuhan Antarmuka (UI/UX)
* **Form Buat/Edit Tugas (`/penilaian`, `/kelas/[id]/buat-tugas`, `/kelas/[id]/nilai/[tugasId]/edit`)**:
  * Tambah opsi `Remedial` pada pilihan **Tipe**.
  * Jika `Remedial` dipilih: tampilkan field opsional **"Tautkan ke Tugas Asal"** (daftar tugas `Formatif`/`Sumatif` pada kelas & mapel terkait) dan input **"Batas Maksimal Nilai (Opsional, misal KKTP)"**.
  * Secara otomatis sorot/tampilkan siswa yang nilainya masih di bawah KKTP sebagai kandidat peserta remedial agar guru lebih cepat mengisi.
* **Laporan & Monitoring (`/laporan`, `/kelas/[id]/laporan-nilai`, `/kurikulum/penilaian`, `/kepsek/penilaian`, `/erapor/rekap-nilai`)**:
  * Tugas bertipe `Remedial` diberi badge visual distinct (misal ungu/amber `[REMEDIAL]`) pada tabel tugas/monitoring.
  * Di tabel matriks `/laporan`, kolom tugas `Remedial` dipisahkan dari kalkulasi rata-rata reguler (atau menampilkan tooltip nilai efektif setelah remedial) agar tidak mengacaukan pembagi `kolomTugas.length`.

---

## 3. Pengembangan 2: Siswa Pindahan Tengah Semester & Dispensasi Khusus (`Exempt`)

### 3.1 Latar Belakang & Masalah yang Dipecahkan
Pada aturan Tingkat 1 (kosong dihitung `0` terhadap total tugas kelas `assignList.length`), tidak adanya baris di `nilai_siswa` secara implisit bermakna *"siswa wajib mengerjakan tapi belum mengumpulkan/bolos"*.

Asumsi tersebut menjadi tidak adil pada dua kasus berikut:
1. **Siswa Pindahan Masuk Tengah Semester:**
   Tugas 1 & Tugas 2 dilaksanakan pada Agustus–September saat siswa tersebut belum bersekolah di sini; siswa baru masuk Oktober dan langsung mengerjakan Tugas 3 (`90`). Tanpa status pengecualian, rata-ratanya menjadi `(0 + 0 + 90) / 3 = 30.0`.
2. **Dispensasi Khusus Resmi:**
   Siswa mendapat tugas resmi mewakili sekolah (misal O2SN, OSN, MTQ, atau sakit rawat inap panjang dengan surat keterangan resmi) sehingga dibebaskan dari tugas/kuis harian tertentu oleh guru mapel.

### 3.2 Desain Logika 3 Status Sel Nilai
Mesin rekap harus mampu membedakan **tiga kondisi sel nilai** per `(tugas_id, siswa_id)`:

| Kondisi di Database (`nilai_siswa`) | Makna Bisnis | Perlakuan pada Pembilang | Perlakuan pada Pembagi | Tampilan di UI / Rekap |
| :--- | :--- | :--- | :--- | :--- |
| **Ada baris, `status = 'nilai'`, `nilai = angka` (termasuk `0`)** | Siswa sudah dinilai (benar-benar mendapat angka `0–100`). | `+ nilai` | `+ 1` | Angka nilai (termasuk **`0`**). |
| **Tidak ada baris / `nilai = NULL` dan `status != 'exempt'`** | Siswa tidak mengumpulkan / belum dikoreksi. | `+ 0` | `+ 1` | **`-` / Belum Dinilai** (terhitung `0` di pembagi Tingkat 1). |
| **Ada baris, `status = 'exempt'` (atau `tugas.tanggal < siswa.tanggal_masuk`)** | Pindahan / Dispensasi / Tidak diwajibkan. | *Dilewati* | *Dilewati (`+ 0`)* | Badge **`EXEMPT`** / **`PINDAHAN`** (abu-abu/biru muda). |

### 3.3 Contoh Perhitungan & Edge Case
Misal Kelas VII-A memiliki 3 tugas Formatif: Tugas 1 (tgl 10 Agu), Tugas 2 (tgl 25 Agu), Tugas 3 (tgl 10 Okt).
* **Siswa D (Pindahan mulai `1 Oktober`)**:
  * Tugas 1 → `exempt` (otomatis karena `< tanggal_masuk` atau ditandai manual)
  * Tugas 2 → `exempt`
  * Tugas 3 → nilai `90`
  * Rata-rata Formatif Siswa D = `90 / 1` = **`90.0`**.
* **Edge Case — Seluruh Tugas di 1 Komponen Berstatus `Exempt`**:
  Jika siswa baru pindah tepat menjelang SAS sehingga *semua* tugas pada komponen `Formatif` (maupun `Sumatif`) berstatus `exempt` (`effectiveCount === 0`), maka rata-rata komponen tersebut dikembalikan sebagai `null` (bukan `0`) dan **mengikuti Aturan Tingkat 2 (Normalisasi Bobot Komponen Aktif)** khusus untuk siswa tersebut, disertai indikator peringatan bagi guru/wali kelas untuk melengkapi konversi nilai dari rapor sekolah asal jika diperlukan.

### 3.4 Kebutuhan Antarmuka (UI/UX)
* **Data Master Siswa (`/siswa` & API `/api/siswa`)**:
  * Tambah field opsional **`Tanggal Masuk`** (`tanggal_masuk`) pada modal Tambah/Edit Siswa serta kolom opsional pada template Bulk Import Excel.
* **Form Input & Edit Nilai (`/penilaian`, `/kelas/[id]/buat-tugas`, `/kelas/[id]/nilai/[tugasId]/edit`, `/tugas/hasil/[pin]`)**:
  * Pada tiap baris siswa, tambahkan toggle/menu cepat di sebelah input nilai: **`Nilai`** vs **`Kecualikan (Pindahan/Dispensasi)`** + input keterangan singkat opsional (`catatan`).
  * Jika `siswa.tanggal_masuk` lebih baru dari `tanggal` tugas, baris siswa tersebut **otomatis menampilkan pratinjau status `Pindahan (Dikecualikan)`** yang tetap bisa di-override guru apabila siswa tersebut diberikan tugas susulan pengganti.
* **Halaman Rekap & Leger (`/erapor/rekap-nilai`, `/laporan`, `/kelas/[id]/laporan-nilai`, `/kurikulum/penilaian`)**:
  * Sel yang dikecualikan tampil sebagai badge informatif (`EXEMPT` / `PINDAHAN`), tidak pernah tampil sebagai `0` ataupun `-`, sehingga alasan mengapa pembaginya lebih kecil tetap transparan saat diaudit Kurikulum atau Wali Kelas.

---

## 4. Rancangan Perubahan Skema Database (Supabase)

Berikut draf perubahan skema untuk pengembangan mendatang (mengacu pada skema eksisting di `sql/supabase_schema.sql`).

> **Catatan Aturan Migrasi Repository (`AGENTS.md` / `GEMINI.md`):**  
> Karena Supabase menonaktifkan hak akses Data API default pada tabel baru di schema `public`, setiap kali ada penambahan **tabel baru (`CREATE TABLE`)** di file migrasi SQL, wajib menyertakan `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, policy RLS, serta blok `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` dan `TO service_role` (serta `GRANT USAGE, SELECT ON SEQUENCE ...` bila menggunakan `SERIAL`).

```sql
-- ============================================================================
-- DRAF MIGRASI PENGEMBANGAN MENDATANG: REMEDIAL TERPISAH & EXEMPT/PINDAHAN
-- ============================================================================

-- 1. Dukungan Tugas Remedial Terpisah (Pola B) pada public.nilai_tugas
ALTER TABLE public.nilai_tugas
    ADD COLUMN IF NOT EXISTS parent_tugas_id TEXT REFERENCES public.nilai_tugas(tugas_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS target_komponen TEXT DEFAULT NULL, -- 'Formatif' | 'Sumatif' | 'SAS'
    ADD COLUMN IF NOT EXISTS batas_nilai_maks NUMERIC DEFAULT NULL, -- Misal diisi nilai KKTP/KKM (75)
    ADD COLUMN IF NOT EXISTS mode_remedial TEXT DEFAULT 'replace_cap'; -- 'replace_cap' | 'boost_avg'

CREATE INDEX IF NOT EXISTS idx_nilai_tugas_parent ON public.nilai_tugas(parent_tugas_id);

-- 2. Dukungan Status Pengecualian (Exempt) pada public.nilai_siswa
ALTER TABLE public.nilai_siswa
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'nilai', -- 'nilai' | 'exempt'
    ADD COLUMN IF NOT EXISTS catatan TEXT DEFAULT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'nilai_siswa_status_check'
    ) THEN
        ALTER TABLE public.nilai_siswa
            ADD CONSTRAINT nilai_siswa_status_check CHECK (status IN ('nilai', 'exempt'));
    END IF;
END $$;

-- 3. Dukungan Tanggal Masuk Efektif Siswa Pindahan pada public.siswa
ALTER TABLE public.siswa
    ADD COLUMN IF NOT EXISTS tanggal_masuk DATE DEFAULT NULL;
```

*Catatan teknis `nilai_siswa`:* Saat baris memiliki `status = 'exempt'`, kolom `nilai` harus tetap `NULL` (`nilai = NULL`) agar tidak terbaca sebagai skor `0` oleh query lama selama masa transisi.

---

## 5. Matriks Dampak pada Halaman & API Terkait

Berikut daftar file yang perlu disentuh ketika fase pengembangan ini dijalankan:

| Area | File Target | Perubahan yang Diperlukan |
| :--- | :--- | :--- |
| **Input & Edit Nilai** | `src/app/penilaian/page.jsx`<br>`src/app/kelas/[id]/buat-tugas/page.jsx`<br>`src/app/kelas/[id]/nilai/[tugasId]/edit/page.jsx` | Opsi tipe `Remedial` + relasi `parent_tugas_id`; kontrol per siswa `status = 'exempt'` + deteksi `tanggal_masuk`. |
| **API Nilai Induk** | `src/app/api/nilai/route.js` | Terima & simpan field `parent_tugas_id`, `target_komponen`, `batas_nilai_maks`, `mode_remedial`, serta `status` & `catatan` pada `nilai_siswa` (jangan hapus baris `status = 'exempt'` walau `nilai === null`). |
| **API Tugas Online** | `src/app/api/tugas-online/nilai/route.js`<br>`src/app/tugas/hasil/[pin]/page.jsx` | Izinkan guru menandai siswa yang belum mengerjakan Tugas Online sebagai `exempt` (jika pindahan/dispensasi). |
| **Master Siswa** | `src/app/api/siswa/route.js` & UI `/siswa` | Simpan dan tampilkan kolom `tanggal_masuk` untuk siswa mutasi masuk. |
| **Mesin Rekap & E-Rapor** | `src/app/api/erapor/rekap-nilai/route.js`<br>`src/app/erapor/rekap-nilai/page.jsx`<br>`src/app/kelas/[id]/laporan-nilai/page.jsx` | Gunakan fungsi helper agregasi terpusat (mis. `src/lib/penilaianUtils.js`) untuk menerapkan logika `Remedial` + `exempt` + `tanggal_masuk` secara seragam. |
| **Laporan & Monitoring** | `src/app/laporan/page.jsx`<br>`src/app/api/nilai/rekap/route.js`<br>`src/app/kurikulum/penilaian/page.jsx`<br>`src/app/kepsek/penilaian/page.jsx` | Pisahkan tampilan & perhitungan `Remedial` vs reguler, dan kecualikan baris `exempt` dari pembagi rata-rata. |

---

## 6. Checklist Pentahapan Implementasi & Uji Regresi

Saat tim siap mengeksekusi pengembangan ini di masa mendatang, ikuti urutan berikut:

### Prasyarat (Selesaikan Terlebih Dahulu di Sistem Aktif)
- [ ] Seragamkan pengakuan nilai `0` sebagai nilai valid di seluruh UI & API (hentikan penggunaan `parseInt(nilai) > 0` atau `if (grade.nilai)` untuk mengecek apakah siswa sudah dinilai).
- [ ] Terapkan **Aturan 2 Tingkat** pada seluruh rekap (`/erapor/rekap-nilai`, `/kelas/[id]/laporan-nilai`, `/kurikulum/penilaian`, `/api/nilai/rekap`) + peringatan tugas belum terisi penuh.
- [ ] Ekstrak satu helper kalkulasi nilai bersama (mis. `src/lib/penilaianUtils.js`) agar rumus rata-rata di `/laporan`, `/kelas/[id]/laporan-nilai`, `/kurikulum/penilaian`, dan `/erapor/rekap-nilai` tidak lagi duplikat dan saling berbeda.

### Tahap Implementasi Pengembangan Lanjutan
- [ ] **Fase 1 (Database):** Jalankan migrasi kolom `parent_tugas_id`, `target_komponen`, `batas_nilai_maks`, `mode_remedial` pada `nilai_tugas`; `status` & `catatan` pada `nilai_siswa`; serta `tanggal_masuk` pada `siswa`.
- [ ] **Fase 2 (Pola B — Remedial Terpisah):** Aktifkan tipe `Remedial` di form input/edit tugas, integrasikan logika evaluasi remedial di helper kalkulasi, dan tambahkan filter/badge bukti remedial di dashboard Kurikulum & Kepala Sekolah.
- [ ] **Fase 3 (Siswa Pindahan & Dispensasi `Exempt`):** Tambahkan `tanggal_masuk` di manajemen siswa, tambahkan toggle `Kecualikan (Exempt)` di seluruh input nilai, dan pastikan mesin rekap mengabaikan sel `exempt` dari pembilang maupun pembagi.
- [ ] **Fase 4 (Uji Regresi):** Buat unit test pada helper kalkulasi nilai yang memverifikasi seluruh kombinasi:
  1. Nilai `0` eksplisit masuk pembagi dan tidak tampil `KOSONG`.
  2. Sel `null` pada tugas reguler masuk pembagi sebagai `0` (Aturan Tingkat 1).
  3. Sel `null` pada tugas `Remedial` tidak memengaruhi siswa yang sudah tuntas.
  4. Sel `exempt` / sebelum `tanggal_masuk` tidak masuk pembilang maupun pembagi; jika seluruh komponen `exempt`, bobot komponen dinormalisasi (Aturan Tingkat 2).
