import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/serverAuth';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';

/**
 * Mengambil identitas pengguna terverifikasi untuk endpoint API non-ERapor.
 * Memprioritaskan signed HttpOnly JWT session cookie (`getSessionUser`)
 * dengan fallback aman ke sesi server + tabel `users` (tidak memercayai raw cookie/header tanpa tanda tangan).
 */
export async function getVerifiedApiAuth(request = null) {
	try {
		const sessionUser = await getSessionUser(request);
		if (sessionUser?.id && sessionUser?.role) {
			return {
				userId: sessionUser.id,
				role: String(sessionUser.role).trim(),
				userName: sessionUser.nama_lengkap || '',
			};
		}
	} catch {
		// Lanjut ke fallback session client
	}

	try {
		const sessionClient = await createClient();
		const {
			data: { user },
		} = await sessionClient.auth.getUser();
		if (user?.id) {
			const db = supabaseAdmin || sessionClient;
			const { data: profile } = await db
				.from('users')
				.select('id_user, role, nama_lengkap')
				.eq('id_user', user.id)
				.maybeSingle();
			if (profile) {
				return {
					userId: profile.id_user,
					role: String(profile.role || '').trim(),
					userName: profile.nama_lengkap || '',
				};
			}
		}
	} catch {
		// ignore
	}

	return { userId: null, role: null, userName: '' };
}

/**
 * Memastikan request berasal dari pengguna terautentikasi dengan salah satu role pada `allowedRoles`.
 * Mengembalikan NextResponse (401/403) jika ditolak, atau null jika diizinkan.
 */
export function requireApiRole(auth, allowedRoles, forbiddenMessage = 'Akses Ditolak: Anda tidak memiliki izin.') {
	if (!auth?.userId || !auth?.role) {
		return NextResponse.json(
			{ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' },
			{ status: 401 }
		);
	}
	const allowed = allowedRoles instanceof Set ? allowedRoles : new Set(allowedRoles || []);
	if (!allowed.has(auth.role)) {
		return NextResponse.json({ error: forbiddenMessage }, { status: 403 });
	}
	return null;
}
