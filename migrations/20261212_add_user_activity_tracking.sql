-- ==============================================================================
-- MIGRASI: PELACAKAN AKTIVITAS PENGGUNA PASIF (LAST SEEN & LOGOUT)
-- GuruApp — Jalankan di Supabase SQL Editor
-- ==============================================================================

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_logout_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_last_seen_at
    ON public.users (last_seen_at DESC NULLS LAST);
