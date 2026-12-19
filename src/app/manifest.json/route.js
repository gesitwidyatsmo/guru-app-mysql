import { NextResponse } from 'next/server';
import { getSchoolBranding } from '@/lib/schoolBranding';
import { resolveSchoolBrandingDisplay } from '@/lib/jenjangUtils';

export const dynamic = 'force-dynamic';

export async function GET() {
	const branding = await getSchoolBranding();
	const { fullName, shortName, description } = resolveSchoolBrandingDisplay(branding);

	const manifest = {
		id: '/',
		name: fullName,
		short_name: shortName,
		description,
		lang: 'id',
		start_url: '/',
		scope: '/',
		display: 'standalone',
		display_override: ['window-controls-overlay', 'standalone', 'minimal-ui', 'browser'],
		background_color: '#FFF5F0',
		theme_color: '#E8451A',
		orientation: 'any',
		categories: ['education', 'productivity'],
		prefer_related_applications: false,
		icons: [
			{
				src: '/api/app-icon?size=192&purpose=any&v=2',
				sizes: '192x192',
				type: 'image/png',
				purpose: 'any',
			},
			{
				src: '/api/app-icon?size=512&purpose=any&v=2',
				sizes: '512x512',
				type: 'image/png',
				purpose: 'any',
			},
			{
				src: '/api/app-icon?size=512&purpose=maskable&v=2',
				sizes: '512x512',
				type: 'image/png',
				purpose: 'maskable',
			},
		],
		screenshots: [
			{
				src: '/screenshots/mobile.jpg',
				sizes: '390x844',
				type: 'image/jpeg',
				form_factor: 'narrow',
				label: `Dashboard ${shortName} di perangkat mobile`,
			},
			{
				src: '/screenshots/desktop.jpg',
				sizes: '1280x720',
				type: 'image/jpeg',
				form_factor: 'wide',
				label: `Dashboard ${shortName} di perangkat desktop`,
			},
		],
	};

	return NextResponse.json(manifest, {
		headers: {
			'Content-Type': 'application/manifest+json; charset=utf-8',
			'Cache-Control': 'public, max-age=0, must-revalidate',
		},
	});
}
