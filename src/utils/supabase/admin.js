import { dbAdmin } from '@/lib/db';
import { createR2StorageAdapter } from '@/lib/r2StorageAdapter';

/**
 * Admin database & storage client (MySQL + Cloudflare R2).
 * Menggantikan Supabase Admin Client tanpa ketergantungan ke @supabase/supabase-js.
 */
export const supabaseAdmin = {
	from(table) {
		return dbAdmin.from(table);
	},
	storage: createR2StorageAdapter(),
};
