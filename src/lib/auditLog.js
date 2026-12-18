import { supabaseAdmin } from '@/utils/supabase/admin';

/**
 * Mencatat log audit aksi sensitif ke tabel `audit_logs` secara non-blocking.
 * Tidak menggagalkan operasi utama jika tabel audit belum tersedia atau sedang dalam unit test.
 */
export async function recordAuditLog({
	actorId = null,
	actorRole = '',
	actorName = '',
	action,
	entityType,
	entityId = null,
	details = null,
}) {
	try {
		if (!action || !entityType || !supabaseAdmin) return;
		await supabaseAdmin.from('audit_logs').insert([
			{
				actor_id: actorId ? String(actorId) : null,
				actor_role: String(actorRole || '').slice(0, 50),
				actor_name: String(actorName || '').slice(0, 255),
				action: String(action).slice(0, 100),
				entity_type: String(entityType).slice(0, 100),
				entity_id: entityId != null ? String(entityId).slice(0, 128) : null,
				details: details ?? null,
			},
		]);
	} catch (err) {
		console.warn('Skip audit_logs insert:', err?.message || err);
	}
}
