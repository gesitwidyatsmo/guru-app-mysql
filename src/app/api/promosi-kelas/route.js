import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, requireERaporWriteAccess } from '@/lib/eraporAuth';
import { recordAuditLog } from '@/lib/auditLog';

// POST - Promosi kelas siswa (massal atau per-siswa)
export async function POST(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const authError = requireERaporWriteAccess(auth, EDIT_PRIVILEGED_ROLES);
		if (authError) return authError;

		const body = await req.json();
		const { mode } = body;
		const items = Array.isArray(body.items) ? body.items : Array.isArray(body.data) ? body.data : null;
		let totalUpdated = 0;

		if (!mode || !Array.isArray(items) || items.length === 0) {
			await recordAuditLog({
				actorId: auth.userId,
				actorRole: auth.role,
				actorName: auth.userName,
				action: 'promosi_kelas',
				entityType: 'siswa',
				details: { mode, total_updated: totalUpdated, items_count: Array.isArray(items) ? items.length : 0 },
			});

			return NextResponse.json({ error: 'mode dan items wajib diisi' }, { status: 400 });
		}

		if (mode === 'massal') {
			for (const item of items) {
				const { dari_kelas, ke_kelas } = item;
				if (!dari_kelas || !ke_kelas) continue;

				const updatePayload = ke_kelas === 'Lulus' ? { status: 'Lulus' } : { kelas: ke_kelas };
				const { data, error } = await db
					.from('siswa')
					.update(updatePayload)
					.eq('kelas', dari_kelas)
					.eq('status', 'Aktif')
					.select('id');
				if (error) throw error;
				if (data) totalUpdated += data.length;
			}
		} else if (mode === 'individual') {
			const validStatuses = new Set(['Lulus', 'Pindah', 'Boyong', 'Non-Aktif']);
			for (const item of items) {
				const { siswa_id, nis, ke_kelas } = item;
				if ((!siswa_id && !nis) || !ke_kelas) continue;

				const isStatusChange = validStatuses.has(ke_kelas);
				let query = db
					.from('siswa')
					.update(isStatusChange ? { status: ke_kelas } : { kelas: ke_kelas, status: 'Aktif' });

				if (siswa_id) {
					query = query.eq('id', siswa_id);
				} else if (nis) {
					query = query.eq('nis', String(nis));
				}

				const { error } = await query;
				if (error) throw error;
				totalUpdated++;
			}
		} else {
			await recordAuditLog({
			actorId: auth.userId,
			actorRole: auth.role,
			actorName: auth.userName,
			action: 'promosi_kelas',
			entityType: 'siswa',
			details: { mode, total_updated: totalUpdated, items_count: items.length },
		});

		return NextResponse.json({ error: 'mode tidak valid. Gunakan massal atau individual' }, { status: 400 });
		}

		await recordAuditLog({
			actorId: auth.userId,
			actorRole: auth.role,
			actorName: auth.userName,
			action: 'promosi_kelas',
			entityType: 'siswa',
			details: { mode, total_updated: totalUpdated, items_count: items.length },
		});

		return NextResponse.json({
			success: true,
			message: `Promosi/penjurusan kelas berhasil: ${totalUpdated} siswa diperbarui`,
			total: totalUpdated,
		});
	} catch (error) {
		console.error('POST promosi-kelas error:', error);
		await recordAuditLog({
			actorId: auth.userId,
			actorRole: auth.role,
			actorName: auth.userName,
			action: 'promosi_kelas',
			entityType: 'siswa',
			details: { mode, total_updated: totalUpdated, items_count: items.length },
		});

		return NextResponse.json({ error: error.message || 'Gagal memproses promosi kelas' }, { status: 500 });
	}
}
