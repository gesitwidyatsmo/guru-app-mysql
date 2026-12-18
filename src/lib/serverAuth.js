import { cookies } from 'next/headers';
import { SESSION_TOKEN_COOKIE, verifySessionToken } from '@/lib/sessionToken';

/**
 * Mengambil identitas sesi terverifikasi dari cookie JWT HttpOnly (`auth_session_token`).
 * Opsional memeriksa header `x-user-*` hanya bila dipanggil lewat request yang sudah divalidasi proxy.js.
 */
export async function getSessionUser(request = null) {
	try {
		const cookieStore = await cookies();
		const rawToken = cookieStore.get(SESSION_TOKEN_COOKIE)?.value;
		if (rawToken) {
			const verified = await verifySessionToken(rawToken);
			if (verified) {
				return {
					id: verified.id,
					id_user: verified.id,
					role: verified.role,
					nama_lengkap: verified.nama_lengkap || '',
				};
			}
		}
	} catch {
		// cookies() tidak tersedia di luar konteks request Next.js (mis. unit test tertentu)
	}

	if (request?.cookies?.get) {
		const rawReqToken = request.cookies.get(SESSION_TOKEN_COOKIE)?.value;
		if (rawReqToken) {
			const verified = await verifySessionToken(rawReqToken);
			if (verified) {
				return {
					id: verified.id,
					id_user: verified.id,
					role: verified.role,
					nama_lengkap: verified.nama_lengkap || '',
				};
			}
		}
	}

	return null;
}
