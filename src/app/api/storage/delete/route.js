import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/serverAuth';
import { buildR2Key, deleteFromR2 } from '@/lib/r2';
import { dbAdmin } from '@/lib/db';

export const dynamic = 'force-dynamic';

const ALLOWED_BUCKETS = new Set(['catatan-foto', 'public-files', 'tugas-siswa']);
const STORAGE_PRIVILEGED_ROLES = new Set(['Admin', 'Kurikulum', 'Superadmin']);

export async function POST(req) {
	try {
		const user = await getSessionUser(req);
		if (!user) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}
		if (user.role === 'Kepala Sekolah') {
			return NextResponse.json({ error: 'Akses Ditolak: Akun Kepala Sekolah bersifat hanya-baca.' }, { status: 403 });
		}

		const { bucket, paths } = await req.json();
		const cleanBucket = String(bucket || '').trim();
		if (!ALLOWED_BUCKETS.has(cleanBucket)) {
			return NextResponse.json({ error: 'Bucket storage tidak diizinkan.' }, { status: 400 });
		}

		const list = (Array.isArray(paths) ? paths : [paths])
			.map((p) => String(p || '').trim().replace(/^\/+/, ''))
			.filter((p) => p && !p.includes('..'));

		if (list.length === 0) {
			return NextResponse.json({ data: [] });
		}

		if (!STORAGE_PRIVILEGED_ROLES.has(user.role)) {
			if (cleanBucket !== 'catatan-foto') {
				return NextResponse.json(
					{ error: 'Akses Ditolak: Penghapusan berkas pada bucket ini harus melalui endpoint resmi.' },
					{ status: 403 }
				);
			}

			for (const p of list) {
				if (p.startsWith(`${user.id_user}/`)) continue;
				// Izinkan file legacy di root catatan-foto hanya jika tertaut ke catatan milik user ini
				if (!p.includes('/')) {
					const { data: ownRow } = await dbAdmin
						.from('catatan')
						.select('id')
						.eq('user_id', user.id_user)
						.ilike('foto_url', `%${p}%`)
						.limit(1);
					if (ownRow && ownRow.length > 0) continue;
				}
				return NextResponse.json(
					{ error: 'Akses Ditolak: Anda tidak berhak menghapus berkas milik pengguna lain.' },
					{ status: 403 }
				);
			}
		}

		const keys = list.map((p) => buildR2Key(cleanBucket, p));
		await deleteFromR2(keys);

		return NextResponse.json({ success: true, data: keys });
	} catch (err) {
		console.error('POST /api/storage/delete error:', err);
		return NextResponse.json({ error: err?.message || 'Gagal menghapus file dari R2.' }, { status: 500 });
	}
}
