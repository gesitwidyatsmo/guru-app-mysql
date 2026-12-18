import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/serverAuth';
import { buildR2Key, getR2PublicUrl, headR2Object, uploadToR2 } from '@/lib/r2';

export const dynamic = 'force-dynamic';

const ALLOWED_BUCKETS = new Set(['catatan-foto', 'public-files', 'tugas-siswa']);

export async function POST(req) {
	try {
		const user = await getSessionUser(req);
		if (!user) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}

		const formData = await req.formData();
		const bucket = String(formData.get('bucket') || '').trim();
		const filePath = String(formData.get('path') || '').trim().replace(/^\/+/, '');
		const upsert = String(formData.get('upsert') || 'false') === 'true';
		const contentType = String(formData.get('contentType') || '').trim();
		const file = formData.get('file');

		if (!ALLOWED_BUCKETS.has(bucket)) {
			return NextResponse.json({ error: 'Bucket storage tidak diizinkan.' }, { status: 400 });
		}
		if (!filePath || filePath.includes('..')) {
			return NextResponse.json({ error: 'Path file tidak valid.' }, { status: 400 });
		}
		if (!file || typeof file.arrayBuffer !== 'function') {
			return NextResponse.json({ error: 'File wajib dilampirkan.' }, { status: 400 });
		}

		const key = buildR2Key(bucket, filePath);
		if (!upsert) {
			const head = await headR2Object(key).catch(() => ({ exists: false }));
			if (head.exists) {
				return NextResponse.json({ error: 'File dengan nama tersebut sudah ada.' }, { status: 409 });
			}
		}

		const buffer = Buffer.from(await file.arrayBuffer());
		await uploadToR2(bucket, filePath, buffer, contentType || file.type || 'application/octet-stream');

		return NextResponse.json({
			success: true,
			key,
			path: filePath,
			url: getR2PublicUrl(key),
		});
	} catch (err) {
		console.error('POST /api/storage/upload error:', err);
		return NextResponse.json({ error: err?.message || 'Gagal mengunggah file ke R2.' }, { status: 500 });
	}
}
