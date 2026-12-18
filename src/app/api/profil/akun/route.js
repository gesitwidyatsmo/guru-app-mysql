import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { SESSION_TOKEN_COOKIE, signSessionToken } from '@/lib/sessionToken';

export const dynamic = 'force-dynamic';

async function getAuthenticatedUserProfile() {
	const supabase = await createClient();
	const {
		data: { user },
		error: authError,
	} = await supabase.auth.getUser();

	if (authError || !user) {
		return { error: 'Akses Ditolak: Sesi login tidak valid atau telah berakhir.', status: 401 };
	}

	const { data: userProfile, error: profileError } = await supabaseAdmin
		.from('users')
		.select('id_user, username, nama_lengkap, role, nip')
		.eq('id_user', user.id)
		.single();

	if (profileError || !userProfile) {
		return { error: 'Sistem tidak menemukan profil akun Anda.', status: 404 };
	}

	return { user, userProfile };
}

export async function GET() {
	try {
		const auth = await getAuthenticatedUserProfile();
		if (auth.error) {
			return NextResponse.json({ error: auth.error }, { status: auth.status });
		}

		const { userProfile } = auth;
		let waliKelasList = [];
		try {
			const { data: waliRows } = await supabaseAdmin
				.from('kelas')
				.select('nama_kelas')
				.eq('id_wali_kelas', userProfile.id_user);
			if (Array.isArray(waliRows)) {
				waliKelasList = waliRows.map((r) => r.nama_kelas).filter(Boolean);
			}
		} catch {
			waliKelasList = [];
		}

		return NextResponse.json(
			{
				user: {
					id_user: userProfile.id_user,
					username: userProfile.username,
					nama_lengkap: userProfile.nama_lengkap,
					role: userProfile.role,
					nip: userProfile.nip || '',
				},
				wali_kelas: waliKelasList,
			},
			{
				status: 200,
				headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
			}
		);
	} catch (error) {
		console.error('Error GET Profil Akun:', error);
		return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
	}
}

export async function PUT(req) {
	try {
		const auth = await getAuthenticatedUserProfile();
		if (auth.error) {
			return NextResponse.json({ error: auth.error }, { status: auth.status });
		}

		const { userProfile } = auth;
		const body = await req.json();
		const { nama_lengkap, nip, password_baru } = body || {};

		const trimmedNama = String(nama_lengkap ?? '').trim();
		if (!trimmedNama) {
			return NextResponse.json({ error: 'Nama lengkap wajib diisi.' }, { status: 400 });
		}

		const hasPasswordUpdate = typeof password_baru === 'string' && password_baru.trim() !== '';
		if (hasPasswordUpdate && password_baru.length < 6) {
			return NextResponse.json({ error: 'Kata sandi baru minimal 6 karakter.' }, { status: 400 });
		}

		const profileUpdates = {
			nama_lengkap: trimmedNama,
		};
		if (nip !== undefined) {
			const trimmedNip = String(nip ?? '').trim();
			profileUpdates.nip = trimmedNip || null;
		}

		// Hash kata sandi baru dengan bcrypt bila diisi
		if (hasPasswordUpdate) {
			profileUpdates.password_hash = await bcrypt.hash(password_baru, 10);
		}

		// Update kolom aman pada tabel users
		const { data: updatedUser, error: updateError } = await supabaseAdmin
			.from('users')
			.update(profileUpdates)
			.eq('id_user', userProfile.id_user)
			.select('id_user, username, nama_lengkap, role, nip')
			.single();

		if (updateError || !updatedUser) {
			console.error('Profile Update Error:', updateError?.message);
			return NextResponse.json(
				{ error: updateError?.message || 'Gagal menyimpan perubahan profil.' },
				{ status: 500 }
			);
		}

		// Sinkronkan cache nama wali kelas pada tabel kelas bila nama berubah
		if (updatedUser.nama_lengkap !== userProfile.nama_lengkap) {
			try {
				await supabaseAdmin
					.from('kelas')
					.update({ wali_kelas: updatedUser.nama_lengkap })
					.eq('id_wali_kelas', updatedUser.id_user);
			} catch (syncErr) {
				console.warn('Skip sinkronisasi wali_kelas di tabel kelas:', syncErr?.message || syncErr);
			}
		}

		const response = NextResponse.json(
			{
				success: true,
				message: 'Profil Anda berhasil divalidasi dan diperbarui.',
				user: {
					id_user: updatedUser.id_user,
					username: updatedUser.username,
					nama_lengkap: updatedUser.nama_lengkap,
					role: updatedUser.role,
					nip: updatedUser.nip || '',
				},
			},
			{ status: 200 }
		);

		// Perbarui cookie sesi & user_name agar perubahan nama langsung terbaca di seluruh aplikasi
		const host = req.headers.get('host') || '';
		const isLocalNetwork = /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host);
		const secureCookie = !isLocalNetwork && process.env.NODE_ENV === 'production';
		const maxAge = 2 * 60 * 60;

		const signedToken = await signSessionToken(
			{
				id: updatedUser.id_user,
				role: updatedUser.role,
				nama_lengkap: updatedUser.nama_lengkap,
			},
			{ maxAgeSeconds: maxAge }
		);
		if (signedToken) {
			response.cookies.set(SESSION_TOKEN_COOKIE, signedToken, {
				httpOnly: true,
				secure: secureCookie,
				sameSite: 'lax',
				path: '/',
				maxAge,
			});
		}

		response.cookies.set('user_name', encodeURIComponent(updatedUser.nama_lengkap), {
			httpOnly: false,
			secure: secureCookie,
			sameSite: 'lax',
			path: '/',
			maxAge,
		});

		return response;
	} catch (error) {
		console.error('Error PUT Profil Akun:', error);
		return NextResponse.json({ error: 'Terjadi kegagalan pembaruan sistem.' }, { status: 500 });
	}
}
