-- ==============================================================================
-- MIGRASI STATUS CETAK E-RAPOR PER ROMBEL
-- Menambahkan kolom pelacakan selesai print rapor per kelas & periode
-- ==============================================================================

ALTER TABLE IF EXISTS public.rapor_status_kelas
    ADD COLUMN IF NOT EXISTS is_printed_complete BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS printed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS printed_by TEXT REFERENCES public.users(id_user),
    ADD COLUMN IF NOT EXISTS catatan_cetak TEXT;

-- Wajib GRANT Permissions eksplisit sesuai aturan AGENTS.md
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rapor_status_kelas TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
