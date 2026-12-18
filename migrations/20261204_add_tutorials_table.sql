-- ==============================================================================
-- MIGRASI: TABEL TUTORIAL PENGGUNAAN APLIKASI
-- GuruApp — Jalankan di Supabase SQL Editor
-- ==============================================================================

-- 1. Buat tabel public.tutorials
CREATE TABLE IF NOT EXISTS public.tutorials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    judul TEXT NOT NULL,
    kategori TEXT NOT NULL DEFAULT 'Umum',
    target_role TEXT NOT NULL DEFAULT 'Semua',
    deskripsi TEXT DEFAULT '',
    langkah JSONB NOT NULL DEFAULT '[]'::jsonb,
    videos JSONB NOT NULL DEFAULT '[]'::jsonb,
    urutan INTEGER NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    created_by TEXT REFERENCES public.users(id_user) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tutorials_published_urutan
    ON public.tutorials (is_published, urutan, created_at);

-- 2. Trigger auto-update updated_at
CREATE OR REPLACE FUNCTION public.set_tutorials_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tutorials_updated_at ON public.tutorials;
CREATE TRIGGER tutorials_updated_at
    BEFORE UPDATE ON public.tutorials
    FOR EACH ROW
    EXECUTE FUNCTION public.set_tutorials_updated_at();

-- 3. Aktifkan Row Level Security (RLS)
ALTER TABLE public.tutorials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read tutorials for authenticated" ON public.tutorials;
CREATE POLICY "Allow read tutorials for authenticated" ON public.tutorials
    FOR SELECT TO authenticated
    USING (
        is_published = TRUE
        OR (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Superadmin', 'Kurikulum')
    );

DROP POLICY IF EXISTS "Allow write tutorials for admin and kurikulum" ON public.tutorials;
CREATE POLICY "Allow write tutorials for admin and kurikulum" ON public.tutorials
    FOR ALL TO authenticated
    USING (
        (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Superadmin', 'Kurikulum')
    )
    WITH CHECK (
        (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Superadmin', 'Kurikulum')
    );

-- 4. WAJIB: GRANT Permissions eksplisit untuk Supabase Data API (mulai 30 Oktober)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tutorials TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tutorials TO service_role;

-- 5. Seed contoh awal (hanya diisi jika tabel masih kosong)
INSERT INTO public.tutorials (judul, kategori, target_role, deskripsi, langkah, videos, urutan, is_published)
SELECT * FROM (
    VALUES
    (
        'Cara Mengisi Absensi Siswa Harian & Mapel',
        'Absensi',
        'Guru',
        'Panduan langkah demi langkah mencatat kehadiran siswa saat jam pelajaran berlangsung.',
        '[
            {"judul": "Buka Menu Absensi", "deskripsi": "Dari halaman Beranda, tekan kartu Akses Cepat \"Absensi\" atau ikon Absensi di menu bawah."},
            {"judul": "Pilih Kelas dan Tanggal", "deskripsi": "Tentukan kelas yang sedang diajar dan pastikan tanggal sudah sesuai hari ini."},
            {"judul": "Tandai Status Kehadiran", "deskripsi": "Pilih status Hadir, Sakit, Izin, atau Alpha untuk masing-masing siswa. Gunakan tombol cepat jika semua siswa hadir."},
            {"judul": "Simpan Presensi", "deskripsi": "Tekan tombol Simpan dan pastikan muncul notifikasi berhasil."}
        ]'::jsonb,
        '[]'::jsonb,
        1,
        TRUE
    ),
    (
        'Cara Mengisi Jurnal KBM Harian',
        'Jurnal KBM',
        'Guru',
        'Panduan mencatat materi pembelajaran, metode mengajar, dan catatan kelas di Jurnal KBM.',
        '[
            {"judul": "Masuk ke Menu Jurnal", "deskripsi": "Klik kartu Akses Cepat \"Jurnal\" di dashboard utama GuruApp."},
            {"judul": "Pilih Jadwal atau Input Manual", "deskripsi": "Pilih jadwal mengajar hari ini yang tampil otomatis, atau isi kelas, mapel, dan jam ke secara manual."},
            {"judul": "Isi Materi & Catatan KBM", "deskripsi": "Tuliskan ringkasan materi yang diajarkan, metode pembelajaran, serta kendala jika ada."},
            {"judul": "Kirim Jurnal", "deskripsi": "Pastikan lokasi geofence aktif (jika diwajibkan sekolah), lalu tekan Simpan Jurnal."}
        ]'::jsonb,
        '[]'::jsonb,
        2,
        TRUE
    ),
    (
        'Cara Input Penilaian & Rekap E-Rapor',
        'Penilaian & Rapor',
        'Guru',
        'Panduan memasukkan nilai tugas/ujian siswa serta menyinkronkannya ke E-Rapor.',
        '[
            {"judul": "Buka Menu Penilaian", "deskripsi": "Pilih kartu \"Penilaian\" di Beranda untuk input nilai harian/sumatif, atau \"E-Rapor\" di Menu Utama untuk nilai rapor."},
            {"judul": "Pilih Mapel & Kelas", "deskripsi": "Tentukan mata pelajaran dan kelas yang ingin dinilai."},
            {"judul": "Input Nilai Siswa", "deskripsi": "Masukkan nilai angka pada kolom tiap siswa. Sistem otomatis menghitung rata-rata/predikat sesuai KKTP."},
            {"judul": "Simpan & Cek Rekap", "deskripsi": "Simpan perubahan lalu cek ringkasannya di menu Laporan atau Rekap Nilai E-Rapor."}
        ]'::jsonb,
        '[]'::jsonb,
        3,
        TRUE
    ),
    (
        'Install GuruApp di HP (PWA) & Tips Penggunaan',
        'Umum',
        'Semua',
        'Cara memasang GuruApp ke layar utama HP Android/iPhone agar lebih cepat diakses seperti aplikasi.',
        '[
            {"judul": "Buka GuruApp di Browser", "deskripsi": "Gunakan Google Chrome (Android) atau Safari (iPhone/iPad) dan login seperti biasa."},
            {"judul": "Pilih Tambahkan ke Layar Utama", "deskripsi": "Di Chrome ketuk ikon titik tiga > \"Tambahkan ke layar utama\" / \"Install App\". Di Safari ketuk ikon Share > \"Add to Home Screen\"."},
            {"judul": "Buka dari Ikon Layar Utama", "deskripsi": "Aplikasi kini bisa dibuka langsung dari ikon GuruApp di HP tanpa mengetik ulang alamat web."}
        ]'::jsonb,
        '[]'::jsonb,
        4,
        TRUE
    )
) AS seed(judul, kategori, target_role, deskripsi, langkah, videos, urutan, is_published)
WHERE NOT EXISTS (SELECT 1 FROM public.tutorials);
