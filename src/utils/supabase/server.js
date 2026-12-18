import { createDbClient } from '@/lib/db';
import { getSessionUser } from '@/lib/serverAuth';
import { createR2StorageAdapter } from '@/lib/r2StorageAdapter';

/**
 * Server database, auth & storage client (MySQL + JWT Session + Cloudflare R2).
 * Menggantikan Supabase SSR Server Client.
 */
export async function createClient() {
	const db = createDbClient();
	return {
		from(table) {
			return db.from(table);
		},
		auth: {
			async getUser() {
				const user = await getSessionUser();
				if (!user) {
					return { data: { user: null }, error: null };
				}
				return {
					data: { user },
					error: null,
				};
			},
			async signOut() {
				return { error: null };
			},
		},
		storage: createR2StorageAdapter(),
	};
}
