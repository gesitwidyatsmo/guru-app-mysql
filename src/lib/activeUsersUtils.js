/**
 * Utilitas klasifikasi status aktivitas pengguna secara pasif (berbasis last_seen_at & last_logout_at).
 * Menghindari polling/WebSocket terus-menerus agar hemat kuota Vercel dan Supabase.
 */

export const PING_THROTTLE_MS = 2 * 60 * 1000; // 2 menit
export const ACTIVE_NOW_WINDOW_MS = 5 * 60 * 1000; // <= 5 menit dianggap aktif baru saja
export const RECENT_WINDOW_MS = 15 * 60 * 1000; // <= 15 menit dianggap baru-baru ini

const WIB_TIMEZONE = 'Asia/Jakarta';

/**
 * Mengambil tanggal kalender WIB (YYYY-MM-DD) dari timestamp.
 * @param {number|string|Date} value
 * @returns {string}
 */
export function getWIBDateKey(value) {
	const d = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(d.getTime())) return '';
	return d.toLocaleDateString('en-CA', { timeZone: WIB_TIMEZONE });
}

/**
 * Memformat selisih waktu relatif dalam Bahasa Indonesia.
 * @param {string|number|Date|null|undefined} timestamp
 * @param {number} [nowMs=Date.now()]
 * @returns {string}
 */
export function formatRelativeTimeID(timestamp, nowMs = Date.now()) {
	if (!timestamp) return 'Belum tercatat';
	const targetMs = new Date(timestamp).getTime();
	if (Number.isNaN(targetMs)) return 'Belum tercatat';

	const diffSeconds = Math.max(0, Math.floor((nowMs - targetMs) / 1000));
	if (diffSeconds < 5) return 'Baru saja';
	if (diffSeconds < 60) return `${diffSeconds} detik lalu`;

	const diffMinutes = Math.floor(diffSeconds / 60);
	if (diffMinutes < 60) return `${diffMinutes} menit lalu`;

	const diffHours = Math.floor(diffMinutes / 60);
	if (diffHours < 24) return `${diffHours} jam lalu`;

	const diffDays = Math.floor(diffHours / 24);
	return `${diffDays} hari lalu`;
}

/**
 * Mengklasifikasikan status aktivitas seorang pengguna berdasarkan `last_seen_at` dan `last_logout_at`.
 * @param {{ last_seen_at?: string|null, last_logout_at?: string|null }} user
 * @param {number} [nowMs=Date.now()]
 * @returns {{
 *   status: 'active_now'|'recent'|'today'|'logged_out'|'inactive'|'never',
 *   label: string,
 *   relativeTime: string,
 *   sortPriority: number,
 *   lastActivityAt: string|null
 * }}
 */
export function classifyUserActivity(user, nowMs = Date.now()) {
	const seenMs = user?.last_seen_at ? new Date(user.last_seen_at).getTime() : NaN;
	const logoutMs = user?.last_logout_at ? new Date(user.last_logout_at).getTime() : NaN;

	const hasValidSeen = !Number.isNaN(seenMs);
	const hasValidLogout = !Number.isNaN(logoutMs);

	// Jika user eksplisit logout setelah aktivitas terakhirnya
	if (hasValidLogout && (!hasValidSeen || logoutMs >= seenMs)) {
		return {
			status: 'logged_out',
			label: 'Sudah Logout',
			relativeTime: formatRelativeTimeID(user.last_logout_at, nowMs),
			sortPriority: 4,
			lastActivityAt: user.last_logout_at,
		};
	}

	if (!hasValidSeen) {
		return {
			status: 'never',
			label: 'Belum Pernah Tercatat',
			relativeTime: 'Belum tercatat',
			sortPriority: 5,
			lastActivityAt: null,
		};
	}

	const diffMs = Math.max(0, nowMs - seenMs);

	if (diffMs <= ACTIVE_NOW_WINDOW_MS) {
		return {
			status: 'active_now',
			label: 'Aktif (< 5 mnt)',
			relativeTime: formatRelativeTimeID(user.last_seen_at, nowMs),
			sortPriority: 0,
			lastActivityAt: user.last_seen_at,
		};
	}

	if (diffMs <= RECENT_WINDOW_MS) {
		return {
			status: 'recent',
			label: 'Baru Saja (5-15 mnt)',
			relativeTime: formatRelativeTimeID(user.last_seen_at, nowMs),
			sortPriority: 1,
			lastActivityAt: user.last_seen_at,
		};
	}

	if (getWIBDateKey(seenMs) === getWIBDateKey(nowMs)) {
		return {
			status: 'today',
			label: 'Aktif Hari Ini',
			relativeTime: formatRelativeTimeID(user.last_seen_at, nowMs),
			sortPriority: 2,
			lastActivityAt: user.last_seen_at,
		};
	}

	return {
		status: 'inactive',
		label: 'Tidak Aktif Hari Ini',
		relativeTime: formatRelativeTimeID(user.last_seen_at, nowMs),
		sortPriority: 3,
		lastActivityAt: user.last_seen_at,
	};
}
