import fs from 'fs';
import path from 'path';
import { getSchoolBranding } from '@/lib/schoolBranding';
import { decodeDataUrlImage, parseAppIconParams, renderAppIconPng } from '@/lib/appIconUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FALLBACK_CANDIDATES = ['logo gwa.png', 'logo smp.png', 'logo_kiri.png'];

async function tryRenderIcon(buffer, options) {
	try {
		return await renderAppIconPng(buffer, options);
	} catch (err) {
		console.warn('Gagal memproses app icon dengan sharp:', err?.message || err);
		return null;
	}
}

export async function GET(request) {
	try {
		const { searchParams } = new URL(request.url);
		const options = parseAppIconParams(searchParams);

		// 1. Ambil logo dari database (menggunakan in-memory cache dari schoolBranding)
		const branding = await getSchoolBranding();
		const decodedDbLogo = decodeDataUrlImage(branding?.logo);

		if (decodedDbLogo) {
			const rendered = await tryRenderIcon(decodedDbLogo.buffer, options);
			if (rendered) {
				return new Response(rendered, {
					status: 200,
					headers: {
						'Content-Type': 'image/png',
						'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
					},
				});
			}
		}

		// 2. Fallback jika di database belum ada logo / gagal diproses: gunakan file logo di public/
		for (const filename of FALLBACK_CANDIDATES) {
			const filePath = path.join(process.cwd(), 'public', filename);
			if (!fs.existsSync(filePath)) continue;

			const rawBuffer = fs.readFileSync(filePath);
			const rendered = (await tryRenderIcon(rawBuffer, options)) || rawBuffer;

			return new Response(rendered, {
				status: 200,
				headers: {
					'Content-Type': 'image/png',
					'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
				},
			});
		}

		return new Response('Logo not found', { status: 404 });
	} catch (err) {
		console.error('Error serving app icon:', err);
		return new Response('Internal Server Error', { status: 500 });
	}
}
