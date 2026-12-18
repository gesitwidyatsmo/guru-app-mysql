import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getMaintenanceStatus } from '@/lib/maintenanceMode';
import { SESSION_TOKEN_COOKIE, signSessionToken } from '@/lib/sessionToken';

export async function POST(req) {
	try {
		const { username, password, rememberMe } = await req.json();
		const cleanUsername = String(username || '').trim();

		if (!cleanUsername || !password) {
			return NextResponse.json({ error: 'Username dan Password wajib diisi.' }, { status: 400 });
		}

		// Ambil profil & password_hash dari tabel MySQL users
		const { data: userProfile, error: profileError } = await supabaseAdmin
			.from('users')
			.select('id_user, username, password_hash, nama_lengkap, role')
			.eq('username', cleanUsername)
			.maybeSingle();

		if (profileError || !userProfile || !userProfile.password_hash) {
			return NextResponse.json({ error: 'Kredensial Anda salah.' }, { status: 401 });
		}

		const isPasswordValid = await bcrypt.compare(String(password), userProfile.password_hash);
		if (!isPasswordValid) {
			return NextResponse.json({ error: 'Kredensial Anda salah.' }, { status: 401 });
		}

		// Jika sistem sedang dalam Mode Pemeliharaan, tolak login untuk semua pengguna selain Admin
		const maintenanceState = await getMaintenanceStatus();
		if (maintenanceState?.enabled && userProfile.role !== 'Admin') {
			return NextResponse.json(
				{
					error: 'Sistem sedang dalam masa pemeliharaan berkala. Akses saat ini dikunci dan hanya dapat dibuka oleh Administrator.',
					maintenance: true,
				},
				{ status: 403 }
			);
		}

		const tokenPayload = {
			id: userProfile.id_user,
			username: userProfile.username,
			nama_lengkap: userProfile.nama_lengkap,
			role: userProfile.role,
		};

		// Catat waktu aktivitas login terakhir
		try {
			const { error: seenError } = await supabaseAdmin
				.from('users')
				.update({ last_seen_at: new Date().toISOString() })
				.eq('id_user', userProfile.id_user);
			if (seenError) {
				console.warn('Skip update last_seen_at saat login:', seenError.message);
			}
		} catch (seenEx) {
			console.warn('Skip update last_seen_at saat login:', seenEx?.message);
		}

		const response = NextResponse.json(
			{
				message: 'Login sukses',
				user: tokenPayload,
			},
			{ status: 200 }
		);

		// Hapus legacy 'token' cookie agar tidak bentrok
		response.cookies.set('token', '', { expires: new Date(0), path: '/' });

		const host = req.headers.get('host') || '';
		const isLocalNetwork = /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host);
		const secureCookie = !isLocalNetwork && process.env.NODE_ENV === 'production';

		// Set cookie custom untuk mengatur limit maksimal sesi (2 Jam vs 7 Hari)
		const maxAge = rememberMe ? 7 * 24 * 60 * 60 : 2 * 60 * 60;
		response.cookies.set('auth_session_valid', 'true', {
			httpOnly: true,
			secure: secureCookie,
			sameSite: 'lax',
			path: '/',
			maxAge,
		});

		const signedToken = await signSessionToken(
			{
				id: userProfile.id_user,
				role: userProfile.role,
				nama_lengkap: userProfile.nama_lengkap,
			},
			{ maxAgeSeconds: maxAge }
		);
		if (!signedToken) {
			return NextResponse.json(
				{ error: 'Konfigurasi SESSION_SECRET / JWT_SECRET_KEY di server belum diisi.' },
				{ status: 500 }
			);
		}

		response.cookies.set(SESSION_TOKEN_COOKIE, signedToken, {
			httpOnly: true,
			secure: secureCookie,
			sameSite: 'lax',
			path: '/',
			maxAge,
		});

		// Set client-accessible cookies agar role, id & nama tersedia instan tanpa flash
		response.cookies.set('user_id', userProfile.id_user, {
			httpOnly: false,
			secure: secureCookie,
			sameSite: 'lax',
			path: '/',
			maxAge,
		});
		response.cookies.set('user_role', userProfile.role, {
			httpOnly: false,
			secure: secureCookie,
			sameSite: 'lax',
			path: '/',
			maxAge,
		});
		response.cookies.set('user_name', encodeURIComponent(userProfile.nama_lengkap), {
			httpOnly: false,
			secure: secureCookie,
			sameSite: 'lax',
			path: '/',
			maxAge,
		});

		return response;
	} catch (error) {
		console.error('Error saat Login:', error);
		return NextResponse.json({ error: 'Terjadi kesalahan sistem internal.' }, { status: 500 });
	}
}
