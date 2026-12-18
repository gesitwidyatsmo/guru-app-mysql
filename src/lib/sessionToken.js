import { SignJWT, jwtVerify } from 'jose';

export const SESSION_TOKEN_COOKIE = 'auth_session_token';

/**
 * Mengambil secret server-only untuk menandatangani token sesi internal.
 * Tidak pernah menggunakan env publik (`NEXT_PUBLIC_*`).
 */
function getSecretKeyBytes() {
	const rawSecret =
		process.env.SESSION_SECRET ||
		process.env.AUTH_SECRET ||
		process.env.JWT_SECRET_KEY ||
		(process.env.NODE_ENV !== 'production' ? 'guru-app-dev-session-secret-key' : '');
	if (!rawSecret) return null;
	return new TextEncoder().encode(rawSecret);
}

/**
 * Menandatangani payload identitas sesi terverifikasi menjadi JWT HS256 HttpOnly.
 * Mengembalikan null apabila env secret server belum dikonfigurasi.
 */
export async function signSessionToken(payload, { maxAgeSeconds = 2 * 60 * 60 } = {}) {
	const keyBytes = getSecretKeyBytes();
	if (!keyBytes || !payload?.id || !payload?.role) return null;

	const expSeconds = Math.max(60, parseInt(maxAgeSeconds, 10) || 2 * 60 * 60);
	return new SignJWT({
		id: String(payload.id),
		role: String(payload.role),
		nama_lengkap: String(payload.nama_lengkap || ''),
	})
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime(`${expSeconds}s`)
		.sign(keyBytes);
}

/**
 * Memverifikasi cookie token sesi internal secara kriptografis.
 * Mengembalikan `{ id, role, nama_lengkap }` atau `null` jika tidak valid / kedaluwarsa.
 */
export async function verifySessionToken(token) {
	if (!token || typeof token !== 'string') return null;
	const keyBytes = getSecretKeyBytes();
	if (!keyBytes) return null;

	try {
		const { payload } = await jwtVerify(token, keyBytes, {
			algorithms: ['HS256'],
		});
		if (!payload?.id || !payload?.role) return null;
		return {
			id: String(payload.id),
			role: String(payload.role).trim(),
			nama_lengkap: String(payload.nama_lengkap || ''),
		};
	} catch {
		return null;
	}
}
