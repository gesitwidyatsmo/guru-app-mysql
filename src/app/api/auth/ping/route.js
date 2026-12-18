import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';

/**
 * Endpoint ringan untuk mencatat `last_seen_at` pengguna secara pasif (dipanggil dengan throttle dari client).
 */
export async function POST(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId) {
			return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
		}

		const nowIso = new Date().toISOString();
		const { error } = await supabaseAdmin
			.from('users')
			.update({ last_seen_at: nowIso })
			.eq('id_user', auth.userId);

		if (error) {
			console.warn('POST /api/auth/ping update warning:', error.message);
			return NextResponse.json(
				{ ok: false, error: 'Gagal memperbarui aktivitas pengguna.' },
				{ status: 500 }
			);
		}

		return NextResponse.json({ ok: true, last_seen_at: nowIso }, { status: 200 });
	} catch (error) {
		console.error('POST /api/auth/ping error:', error);
		return NextResponse.json({ ok: false, error: 'Terjadi kesalahan sistem.' }, { status: 500 });
	}
}
