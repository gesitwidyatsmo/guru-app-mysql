-- ==============================================================================
-- MIGRASI: PERBAIKAN RLS & GRANT PERMISSIONS TABEL PENILAIAN (nilai_tugas & nilai_siswa)
-- Tujuan:
-- 1. Menjamin GRANT SELECT, INSERT, UPDATE, DELETE eksplisit untuk role
--    `authenticated` dan `service_role` (sesuai aturan Supabase / AGENTS.md).
-- 2. Menjamin `public.users` dapat dibaca oleh `authenticated` agar subquery
--    RLS `auth_id = auth.uid()` tidak pernah gagal atau mengembalikan NULL.
-- 3. Memperbarui policy RLS pada `public.nilai_tugas` dan `public.nilai_siswa`
--    dengan klausa `USING` dan `WITH CHECK` eksplisit bagi Guru pemilik tugas
--    serta Admin / Kurikulum / Superadmin (Kepala Sekolah tetap read-only).
-- ==============================================================================

BEGIN;

-- 1. Pastikan hak baca tabel users tersedia untuk evaluasi subquery RLS
GRANT SELECT ON public.users TO authenticated, service_role;

-- 2. GRANT eksplisit untuk tabel penilaian & sequence (nilai_siswa.id SERIAL)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nilai_tugas TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nilai_siswa TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- 3. Aktifkan RLS & perbarui policy public.nilai_tugas
ALTER TABLE public.nilai_tugas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Nilai Tugas can be viewed by authenticated users" ON public.nilai_tugas;
CREATE POLICY "Nilai Tugas can be viewed by authenticated users"
    ON public.nilai_tugas
    FOR SELECT TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Guru can manage their own nilai_tugas" ON public.nilai_tugas;
DROP POLICY IF EXISTS "Guru and staff can manage nilai_tugas" ON public.nilai_tugas;
CREATE POLICY "Guru and staff can manage nilai_tugas"
    ON public.nilai_tugas
    FOR ALL TO authenticated
    USING (
        guru_id = (SELECT id_user FROM public.users WHERE auth_id = auth.uid())
        OR (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Kurikulum', 'Superadmin')
    )
    WITH CHECK (
        guru_id = (SELECT id_user FROM public.users WHERE auth_id = auth.uid())
        OR (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Kurikulum', 'Superadmin')
    );

-- 4. Aktifkan RLS & perbarui policy public.nilai_siswa
ALTER TABLE public.nilai_siswa ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Nilai Siswa can be viewed by authenticated users" ON public.nilai_siswa;
CREATE POLICY "Nilai Siswa can be viewed by authenticated users"
    ON public.nilai_siswa
    FOR SELECT TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Guru can manage their own nilai_siswa" ON public.nilai_siswa;
DROP POLICY IF EXISTS "Guru and staff can manage nilai_siswa" ON public.nilai_siswa;
CREATE POLICY "Guru and staff can manage nilai_siswa"
    ON public.nilai_siswa
    FOR ALL TO authenticated
    USING (
        (SELECT guru_id FROM public.nilai_tugas WHERE tugas_id = public.nilai_siswa.tugas_id) = (SELECT id_user FROM public.users WHERE auth_id = auth.uid())
        OR (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Kurikulum', 'Superadmin')
    )
    WITH CHECK (
        (SELECT guru_id FROM public.nilai_tugas WHERE tugas_id = public.nilai_siswa.tugas_id) = (SELECT id_user FROM public.users WHERE auth_id = auth.uid())
        OR (SELECT role FROM public.users WHERE auth_id = auth.uid()) IN ('Admin', 'Kurikulum', 'Superadmin')
    );

COMMIT;

NOTIFY pgrst, 'reload schema';
