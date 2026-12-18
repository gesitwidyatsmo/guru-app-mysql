import { NextResponse } from 'next/server';
import { downloadFromR2 } from '@/lib/r2';

export const dynamic = 'force-dynamic';

const ALLOWED_PREFIXES = ['public-files/', 'tugas-siswa/', 'catatan-foto/'];

export async function GET(req) {
	try {
		const { searchParams } = new URL(req.url);
		const key = String(searchParams.get('key') || '').trim().replace(/^\/+/, '');

		if (!key || key.includes('..') || !ALLOWED_PREFIXES.some((p) => key.startsWith(p))) {
			return NextResponse.json({ error: 'Key file tidak valid.' }, { status: 400 });
		}

		const { buffer, contentType } = await downloadFromR2(key);

		return new NextResponse(buffer, {
			status: 200,
			headers: {
				'Content-Type': contentType || 'application/octet-stream',
				'Content-Length': String(buffer.length),
				'Cache-Control': 'public, max-age=3600',
			},
		});
	} catch (err) {
		console.error('GET /api/storage/file error:', err);
		return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 404 });
	}
}
