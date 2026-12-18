-- Migrasi: Ubah FK rapor_tp.id_user dari ON DELETE CASCADE menjadi ON DELETE SET NULL
-- Tujuan: Menghindari hilangnya bank Tujuan Pembelajaran (dan cascade hapus rapor_nilai_tp siswa)
-- saat akun guru pembuat TP dihapus/dinonaktifkan.

DO $$
DECLARE
  v_constraint_name text;
BEGIN
  -- Pastikan kolom id_user boleh bernilai NULL
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'rapor_tp'
      AND column_name = 'id_user'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.rapor_tp ALTER COLUMN id_user DROP NOT NULL;
  END IF;

  -- Cari constraint FK existing pada public.rapor_tp(id_user) -> public.users(id_user)
  SELECT con.conname
  INTO v_constraint_name
  FROM pg_constraint con
  JOIN pg_attribute att
    ON att.attrelid = con.conrelid
   AND att.attnum = ANY(con.conkey)
  WHERE con.conrelid = 'public.rapor_tp'::regclass
    AND con.contype = 'f'
    AND att.attname = 'id_user'
  LIMIT 1;

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.rapor_tp DROP CONSTRAINT %I', v_constraint_name);
  END IF;

  -- Buat ulang FK dengan ON DELETE SET NULL
  ALTER TABLE public.rapor_tp
    ADD CONSTRAINT rapor_tp_id_user_fkey
    FOREIGN KEY (id_user)
    REFERENCES public.users(id_user)
    ON DELETE SET NULL;
END $$;

-- Wajib GRANT permissions sesuai aturan AGENTS.md / Supabase Data API
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rapor_tp TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rapor_tp TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.rapor_nilai_tp TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rapor_nilai_tp TO service_role;
