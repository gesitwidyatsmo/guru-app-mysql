import { NextResponse } from 'next/server';
import { getMaintenanceStatus } from '@/lib/maintenanceMode';
import { SESSION_TOKEN_COOKIE, signSessionToken, verifySessionToken } from '@/lib/sessionToken';

export const config = {
	matcher: [
		// Kecualikan semua aset statis Next.js DAN aset PWA agar tidak di-intercept middleware
		'/((?!_next/static|_next/image|favicon\\.ico|favicon\\.png|manifest\\.json|sw\\.js|workbox-.*\\.js|fallback-.*\\.js|swe-worker-.*\\.js|android\\/.*|ios\\/.*|windows\\/.*|screenshots\\/.*|Pemeliharaan\\/.*|pemeliharaan\\/.*|icon.*\\.png|icon.*\\.svg|icon\\.svg|gwa\\.svg|logo.*\\.png).*)',
	],
};

export async function proxy(request) {
	const { pathname } = request.nextUrl;

	// Selalu izinkan akses langsung ke folder aset pemeliharaan agar gambar tidak diblokir
	if (pathname.startsWith('/Pemeliharaan/') || pathname.startsWith('/pemeliharaan/')) {
		return NextResponse.next({ request });
	}

	const publicPrefixRoutes = [
		'/pemeliharaan',
		'/login',
		'/soal',
		'/api/soal',
		'/api/login',
		'/api/logout',
		'/berkas',
		'/api/berkas',
		'/api/storage/file',
		'/api/app-icon',
		'/offline',        // PWA: halaman fallback saat offline harus bisa diakses tanpa login
		'/manifest.json',  // PWA: manifest harus selalu bisa diakses
	];
	// Hanya endpoint GET persis ini yang dibuka untuk kebutuhan halaman publik (/soal, ikon sekolah, & status pemeliharaan);
	// seluruh operasi tulis (POST/PUT/PATCH/DELETE) serta sub-route seperti /api/siswa/bulk-import
	// dan /api/siswa/urutan wajib terautentikasi.
	const publicExactGetRoutes = new Set([
		'/api/kelas',
		'/api/siswa',
		'/api/settings',
		'/api/maintenance',
	]);
	const isPublicRoute =
		publicPrefixRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`)) ||
		(request.method === 'GET' && publicExactGetRoutes.has(pathname));

	let payload = null;
	let verifiedFromSignedToken = false;

	// Verifikasi sesi lokal dari cookie JWT HttpOnly tertandatangani (tanpa ketergantungan Supabase)
	const hasValidSessionCookie = request.cookies.get('auth_session_valid')?.value === 'true';
	const rawSessionToken = request.cookies.get(SESSION_TOKEN_COOKIE)?.value;

	if (rawSessionToken && hasValidSessionCookie) {
		const verified = await verifySessionToken(rawSessionToken);
		if (verified) {
			payload = verified;
			verifiedFromSignedToken = true;
		}
	}

		// --- Route Protection Logic ---
	let finalResponse;

	// Helper to attach user cookies
	const attachUserCookies = (res, p) => {
		if (p?.id) {
			res.cookies.set('user_id', p.id, {
				path: '/',
				httpOnly: false,
				sameSite: 'lax',
				secure: process.env.NODE_ENV === 'production',
				maxAge: 7 * 24 * 60 * 60,
			});
		}
		if (p?.role) {
			res.cookies.set('user_role', p.role, {
				path: '/',
				httpOnly: false,
				sameSite: 'lax',
				secure: process.env.NODE_ENV === 'production',
				maxAge: 7 * 24 * 60 * 60,
			});
		}
		if (p?.nama_lengkap) {
			res.cookies.set('user_name', encodeURIComponent(p.nama_lengkap), {
				path: '/',
				httpOnly: false,
				sameSite: 'lax',
				secure: process.env.NODE_ENV === 'production',
				maxAge: 7 * 24 * 60 * 60,
			});
		}
	};

	// --- 1. Pengecekan Mode Pemeliharaan Sistem (Maintenance Mode) ---
	const maintenance = await getMaintenanceStatus();
	const isMaintenanceActive = !!maintenance?.enabled;

	if (isMaintenanceActive) {
		const isAdmin = payload?.role === 'Admin';

		if (isAdmin) {
			// Administrator dapat bypass pemeliharaan untuk mengelola sistem
			if (pathname === '/login' || pathname === '/') {
				finalResponse = NextResponse.redirect(new URL('/admin', request.url));
				attachUserCookies(finalResponse, payload);
				return finalResponse;
			}
			// Admin bebas mengakses halaman lain (termasuk /pemeliharaan untuk preview)
		} else {
			// Pengguna Non-Admin atau Publik: KUNCI TOTAL SELURUH WEBSITE
			const isAllowedDuringMaintenance =
				pathname === '/pemeliharaan' ||
				pathname === '/api/login' ||
				(pathname === '/api/maintenance' && request.method === 'GET') ||
				pathname === '/api/logout';

			if (!isAllowedDuringMaintenance) {
				if (pathname.startsWith('/api/')) {
					return NextResponse.json(
						{
							error: 'Sistem sedang dalam masa pemeliharaan (Maintenance Mode). Akses API sementara dikunci.',
							maintenance: true,
						},
						{ status: 503 }
					);
				}
				// Alihkan seluruh navigasi halaman lainnya langsung ke /pemeliharaan
				finalResponse = NextResponse.redirect(new URL('/pemeliharaan', request.url));
				return finalResponse;
			}
		}
	}

	// Halaman login: jika sudah punya sesi valid, redirect ke dashboard masing-masing
	if (pathname === '/login' && payload) {
		const isRoleKeamanan = payload.role === 'Keamanan' || payload.role === 'Keamanan Putra' || payload.role === 'Keamanan Putri';
		const destination = payload.role === 'Kepala Sekolah'
			? '/kepsek'
			: payload.role === 'Bendahara'
			? '/bendahara'
			: payload.role === 'Kesiswaan'
			? '/kesiswaan'
			: payload.role === 'Kurikulum'
			? '/kurikulum'
			: isRoleKeamanan
			? '/keamanan'
			: payload.role === 'Admin'
			? '/admin'
			: '/';
		finalResponse = NextResponse.redirect(new URL(destination, request.url));
		attachUserCookies(finalResponse, payload);
	}
	// Beranda root: arahkan ke portal masing-masing
	else if (pathname === '/' && payload?.role === 'Kepala Sekolah') {
		finalResponse = NextResponse.redirect(new URL('/kepsek', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/' && payload?.role === 'Bendahara') {
		finalResponse = NextResponse.redirect(new URL('/bendahara', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/' && payload?.role === 'Kesiswaan') {
		finalResponse = NextResponse.redirect(new URL('/kesiswaan', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/' && payload?.role === 'Kurikulum') {
		finalResponse = NextResponse.redirect(new URL('/kurikulum', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/' && (payload?.role === 'Keamanan' || payload?.role === 'Keamanan Putra' || payload?.role === 'Keamanan Putri')) {
		finalResponse = NextResponse.redirect(new URL('/keamanan', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/' && payload?.role === 'Admin') {
		finalResponse = NextResponse.redirect(new URL('/admin', request.url));
		attachUserCookies(finalResponse, payload);
	}
	// Dasbor admin utama: jika Kepala Sekolah, Bendahara, atau Kesiswaan membuka persis '/admin', arahkan ke portalnya
	else if (pathname === '/admin' && payload?.role === 'Kepala Sekolah') {
		finalResponse = NextResponse.redirect(new URL('/kepsek', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/admin' && payload?.role === 'Bendahara') {
		finalResponse = NextResponse.redirect(new URL('/bendahara', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/admin' && payload?.role === 'Kesiswaan') {
		finalResponse = NextResponse.redirect(new URL('/kesiswaan', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/admin' && payload?.role === 'Kurikulum') {
		finalResponse = NextResponse.redirect(new URL('/kurikulum', request.url));
		attachUserCookies(finalResponse, payload);
	}
	else if (pathname === '/admin' && (payload?.role === 'Keamanan' || payload?.role === 'Keamanan Putra' || payload?.role === 'Keamanan Putri')) {
		finalResponse = NextResponse.redirect(new URL('/keamanan', request.url));
		attachUserCookies(finalResponse, payload);
	}
	// Area keamanan: bisa diakses oleh Keamanan, Keamanan Putra, Keamanan Putri, Admin, Kepala Sekolah, dan Kesiswaan (monitoring)
	else if (
		pathname.startsWith('/keamanan') &&
		payload?.role !== 'Keamanan' &&
		payload?.role !== 'Keamanan Putra' &&
		payload?.role !== 'Keamanan Putri' &&
		payload?.role !== 'Admin' &&
		payload?.role !== 'Kepala Sekolah' &&
		payload?.role !== 'Kesiswaan'
	) {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area kurikulum: bisa diakses oleh Kurikulum, Admin, Kepala Sekolah (monitoring), dan Superadmin
	else if (
		pathname.startsWith('/kurikulum') &&
		payload?.role !== 'Kurikulum' &&
		payload?.role !== 'Admin' &&
		payload?.role !== 'Kepala Sekolah' &&
		payload?.role !== 'Superadmin'
	) {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area E-Rapor: khusus role akademik (Guru, Wali Kelas, Admin, Kurikulum, Kepala Sekolah, Superadmin)
	else if (
		pathname.startsWith('/erapor') &&
		payload?.role !== 'Guru' &&
		payload?.role !== 'Wali Kelas' &&
		payload?.role !== 'Admin' &&
		payload?.role !== 'Kurikulum' &&
		payload?.role !== 'Kepala Sekolah' &&
		payload?.role !== 'Superadmin'
	) {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area kesiswaan: bisa diakses oleh Kesiswaan, Admin, dan Kepala Sekolah (monitoring)
	else if (pathname.startsWith('/kesiswaan') && payload?.role !== 'Kesiswaan' && payload?.role !== 'Admin' && payload?.role !== 'Kepala Sekolah') {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area bendahara: bisa diakses oleh Bendahara, Admin, dan Kepala Sekolah (monitoring)
	else if (pathname.startsWith('/bendahara') && payload?.role !== 'Bendahara' && payload?.role !== 'Admin' && payload?.role !== 'Kepala Sekolah') {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area kepsek: hanya bisa diakses oleh Kepala Sekolah & Admin
	else if (pathname.startsWith('/kepsek') && payload?.role !== 'Kepala Sekolah' && payload?.role !== 'Admin') {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area admin operasional sensitif: khusus Admin (tidak untuk Kepala Sekolah)
	else if (
		(pathname.startsWith('/admin/pemeliharaan') ||
			pathname.startsWith('/admin/backup') ||
			pathname.startsWith('/admin/pengumuman') ||
			pathname.startsWith('/admin/lokasi-sekolah') ||
			pathname.startsWith('/admin/promosi-kelas') ||
			pathname.startsWith('/admin/tutorial')) &&
		payload?.role !== 'Admin' &&
		payload?.role !== 'Superadmin'
	) {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else if (payload.role === 'Kepala Sekolah') {
			finalResponse = NextResponse.redirect(new URL('/kepsek', request.url));
			attachUserCookies(finalResponse, payload);
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Area admin: hanya bisa diakses oleh role Admin dan Kepala Sekolah (monitoring master data)
	else if (pathname.startsWith('/admin') && payload?.role !== 'Admin' && payload?.role !== 'Kepala Sekolah') {
		if (!payload) {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		} else {
			finalResponse = NextResponse.redirect(new URL('/', request.url));
		}
	}
	// Route private: harus login
	else if (!isPublicRoute && !payload) {
		if (pathname.startsWith('/api')) {
			finalResponse = NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu' }, { status: 401 });
		} else {
			finalResponse = NextResponse.redirect(new URL('/login', request.url));
		}
	}
	// Lolos pengecekan dan memiliki sesi valid
	else if (payload) {
		const requestHeaders = new Headers(request.headers);
		requestHeaders.set('x-user-role', payload.role);
		requestHeaders.set('x-user-id', payload.id);
		requestHeaders.set('x-user-name', encodeURIComponent(payload.nama_lengkap));

		// Buat response baru dengan request headers yang dimodifikasi
		finalResponse = NextResponse.next({
			request: {
				headers: requestHeaders,
			},
		});

		attachUserCookies(finalResponse, payload);

		const host = request.headers.get('host') || '';
		const isLocalNetwork = /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host);
		const secureCookie = !isLocalNetwork && process.env.NODE_ENV === 'production';

		// Auto-renew auth_session_valid
		const hasCustomSession = request.cookies.has('auth_session_valid');
		if (!hasCustomSession) {
			finalResponse.cookies.set('auth_session_valid', 'true', {
				httpOnly: true,
				secure: secureCookie,
				sameSite: 'lax',
				path: '/',
				maxAge: 2 * 60 * 60, // 2 jam
			});
		}

		// Issue / refresh signed HttpOnly session token apabila diverifikasi ulang dari Supabase
		if (!verifiedFromSignedToken) {
			const signedToken = await signSessionToken(payload, { maxAgeSeconds: 2 * 60 * 60 });
			if (signedToken) {
				finalResponse.cookies.set(SESSION_TOKEN_COOKIE, signedToken, {
					httpOnly: true,
					secure: secureCookie,
					sameSite: 'lax',
					path: '/',
					maxAge: 2 * 60 * 60,
				});
			}
		}
	} 
	// Route publik tanpa login: bersihkan header x-user-* agar klien tidak bisa spoofing
	else {
		const hasSpoofedHeaders =
			request.headers.has('x-user-role') ||
			request.headers.has('x-user-id') ||
			request.headers.has('x-user-name');
		if (hasSpoofedHeaders) {
			const sanitizedHeaders = new Headers(request.headers);
			sanitizedHeaders.delete('x-user-role');
			sanitizedHeaders.delete('x-user-id');
			sanitizedHeaders.delete('x-user-name');
			finalResponse = NextResponse.next({
				request: {
					headers: sanitizedHeaders,
				},
			});
		} else {
			finalResponse = NextResponse.next({ request });
		}
	}

	return finalResponse;
}

export default proxy;
