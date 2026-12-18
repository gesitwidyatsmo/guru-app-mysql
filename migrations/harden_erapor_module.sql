-- ==============================================================================
-- MIGRATION: Hardening & Optimasi Modul E-Rapor (Idempoten & Self-Healing)
-- Tujuan:
-- 1. Menjamin kolom tambahan pada `rapor_pengaturan`, `rapor_tp`, dan `master_ekstrakurikuler`
-- 2. Membuat tabel manajemen rapor (`rapor_status_kelas`, `master_ekstrakurikuler`,
--    `master_template_catatan`, `rapor_pleno_kenaikan`) jika migrasi sebelumnya belum dijalankan
-- 3. Menambahkan index performa pada kolom yang terverifikasi pada schema
-- 4. Memastikan RLS aktif dan GRANT Permissions eksplisit terpasang (Aturan AGENTS.md)
-- ==============================================================================

-- 1. Pastikan kolom lanjutan rapor_pengaturan & rapor_tp tersedia jika tabel intinya sudah ada
DO $$
BEGIN
    IF to_regclass('public.rapor_pengaturan') IS NOT NULL THEN
        ALTER TABLE public.rapor_pengaturan
            ADD COLUMN IF NOT EXISTS alamat_sekolah TEXT DEFAULT 'Sekretariat Jl. Perintis Desa Kuala Gading, Batang Cenaku, Indragiri Hulu, Riau Kode Pos 29355',
            ADD COLUMN IF NOT EXISTS tanggal_rapor_ganjil VARCHAR(100) DEFAULT '20 Desember 2026',
            ADD COLUMN IF NOT EXISTS tanggal_rapor_genap VARCHAR(100) DEFAULT '26 Juni 2027',
            ADD COLUMN IF NOT EXISTS nama_kepsek VARCHAR(150) DEFAULT 'Mujib Kodar, S.Pd,I',
            ADD COLUMN IF NOT EXISTS nip_kepsek VARCHAR(50) DEFAULT '-',
            ADD COLUMN IF NOT EXISTS is_locked_global BOOLEAN DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS locked_at_global TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS locked_by_global TEXT;
    END IF;

    IF to_regclass('public.rapor_tp') IS NOT NULL AND to_regclass('public.users') IS NOT NULL THEN
        ALTER TABLE public.rapor_tp
            ADD COLUMN IF NOT EXISTS id_user TEXT REFERENCES public.users(id_user) ON DELETE CASCADE;
    END IF;
END $$;

-- 2. Buat 4 tabel Manajemen E-Rapor jika belum ada (kompatibel jika migration_manajemen_rapor.sql belum dijalankan)
DO $$
BEGIN
    IF to_regclass('public.kelas') IS NOT NULL AND to_regclass('public.users') IS NOT NULL THEN
        CREATE TABLE IF NOT EXISTS public.rapor_status_kelas (
            id SERIAL PRIMARY KEY,
            id_kelas TEXT NOT NULL REFERENCES public.kelas(id) ON DELETE CASCADE,
            tahun_ajaran VARCHAR(20) NOT NULL,
            semester INT NOT NULL,
            is_locked_wali BOOLEAN DEFAULT FALSE,
            locked_at_wali TIMESTAMPTZ,
            locked_by_wali TEXT REFERENCES public.users(id_user),
            catatan_kunci TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(id_kelas, tahun_ajaran, semester)
        );
    END IF;

    CREATE TABLE IF NOT EXISTS public.master_ekstrakurikuler (
        id SERIAL PRIMARY KEY,
        nama_ekskul VARCHAR(150) NOT NULL,
        kategori VARCHAR(50) DEFAULT 'Pilihan',
        deskripsi_standar TEXT,
        tingkat JSONB DEFAULT '[7,8,9]'::jsonb,
        is_aktif BOOLEAN DEFAULT TRUE,
        urutan INT DEFAULT 1,
        created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.master_template_catatan (
        id SERIAL PRIMARY KEY,
        kategori VARCHAR(50) NOT NULL,
        judul VARCHAR(100) NOT NULL,
        isi_catatan TEXT NOT NULL,
        urutan INT DEFAULT 1,
        is_aktif BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW()
    );

    IF to_regclass('public.siswa') IS NOT NULL AND to_regclass('public.users') IS NOT NULL THEN
        CREATE TABLE IF NOT EXISTS public.rapor_pleno_kenaikan (
            id SERIAL PRIMARY KEY,
            siswa_id TEXT NOT NULL REFERENCES public.siswa(id) ON DELETE CASCADE,
            tahun_ajaran VARCHAR(20) NOT NULL,
            status_rekomendasi_sistem VARCHAR(50),
            alasan_sistem TEXT,
            sikap_ki1 VARCHAR(5) DEFAULT 'B',
            sikap_ki2 VARCHAR(5) DEFAULT 'B',
            keputusan_pleno VARCHAR(100) NOT NULL,
            catatan_pleno TEXT,
            diputuskan_oleh TEXT REFERENCES public.users(id_user),
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(siswa_id, tahun_ajaran)
        );
    END IF;
END $$;

ALTER TABLE IF EXISTS public.master_ekstrakurikuler
ADD COLUMN IF NOT EXISTS tingkat JSONB DEFAULT '[7,8,9]'::jsonb;

-- 3. Index performa & RLS + Policy + GRANT secara aman (hanya jika tabel tersedia)
DO $$
DECLARE
    tbl TEXT;
    target_tables TEXT[] := ARRAY[
        'rapor_tp',
        'rapor_nilai_kuantitatif',
        'rapor_nilai_tp',
        'rapor_nilai_kualitatif',
        'rapor_ekstrakurikuler',
        'rapor_ketidakhadiran',
        'rapor_pengaturan',
        'rapor_status_kelas',
        'master_ekstrakurikuler',
        'master_template_catatan',
        'rapor_pleno_kenaikan'
    ];
BEGIN
    IF to_regclass('public.rapor_tp') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_tp_id_user
            ON public.rapor_tp (id_user);
    END IF;

    IF to_regclass('public.rapor_nilai_kuantitatif') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_kuantitatif_periode_kelas
            ON public.rapor_nilai_kuantitatif (kelas_id, tahun_ajaran, semester);
        CREATE INDEX IF NOT EXISTS idx_rapor_kuantitatif_periode_siswa
            ON public.rapor_nilai_kuantitatif (siswa_id, tahun_ajaran, semester);
    END IF;

    IF to_regclass('public.rapor_nilai_kualitatif') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_kualitatif_periode_kelas
            ON public.rapor_nilai_kualitatif (kelas_id, tahun_ajaran, semester);
        CREATE INDEX IF NOT EXISTS idx_rapor_kualitatif_periode_siswa
            ON public.rapor_nilai_kualitatif (siswa_id, tahun_ajaran, semester);
    END IF;

    IF to_regclass('public.rapor_nilai_tp') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_nilai_tp_periode_siswa
            ON public.rapor_nilai_tp (siswa_id, tahun_ajaran, semester);
    END IF;

    IF to_regclass('public.rapor_ekstrakurikuler') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_ekskul_periode_kelas
            ON public.rapor_ekstrakurikuler (kelas_id, tahun_ajaran, semester);
    END IF;

    IF to_regclass('public.rapor_ketidakhadiran') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_ketidakhadiran_periode_kelas
            ON public.rapor_ketidakhadiran (kelas_id, tahun_ajaran, semester);
    END IF;

    IF to_regclass('public.rapor_status_kelas') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_status_kelas_periode
            ON public.rapor_status_kelas (id_kelas, tahun_ajaran, semester);
    END IF;

    IF to_regclass('public.rapor_pleno_kenaikan') IS NOT NULL THEN
        CREATE INDEX IF NOT EXISTS idx_rapor_pleno_kenaikan_periode
            ON public.rapor_pleno_kenaikan (siswa_id, tahun_ajaran);
    END IF;

    FOREACH tbl IN ARRAY target_tables LOOP
        IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
            EXECUTE format(
                'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role',
                tbl
            );
        END IF;
    END LOOP;
END $$;

-- 4. Policy default untuk 4 tabel manajemen rapor jika baru dibuat di langkah 2
DO $$
DECLARE
    tbl TEXT;
    mgmt_tables TEXT[] := ARRAY[
        'rapor_status_kelas',
        'master_ekstrakurikuler',
        'master_template_catatan',
        'rapor_pleno_kenaikan'
    ];
BEGIN
    FOREACH tbl IN ARRAY mgmt_tables LOOP
        IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'public' AND tablename = tbl
            ) THEN
                EXECUTE format(
                    'CREATE POLICY "allow_authenticated_all" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
                    tbl
                );
            END IF;
        END IF;
    END LOOP;
END $$;

-- 5. Hak akses sequence untuk PostgREST / Supabase JS (Aturan AGENTS.md)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
