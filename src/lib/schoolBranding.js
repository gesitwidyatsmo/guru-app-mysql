import { supabaseAdmin } from '@/utils/supabase/admin';

// In-memory cache agar response SSR sub-millisecond namun tetap cepat menyegarkan perubahan DB
let cachedBranding = null;
let cachedProfilSekolah = null;
let lastFetchTime = 0;
let lastProfilFetchTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 menit (di-reset otomatis saat profil sekolah diperbarui)

/**
 * Mengambil seluruh objek profil_sekolah dari app_settings dengan in-memory cache (5 menit).
 * Mengurangi Egress DB untuk endpoint yang sering membaca identitas/logo sekolah (seperti e-Rapor).
 */
export async function getCachedProfilSekolah(client = supabaseAdmin, forceRefresh = false) {
	const now = Date.now();
	if (!forceRefresh && cachedProfilSekolah && now - lastProfilFetchTime < CACHE_TTL) {
		return cachedProfilSekolah;
	}

	try {
		const db = client || supabaseAdmin;
		const { data, error } = await db
			.from('app_settings')
			.select('value')
			.eq('key', 'profil_sekolah')
			.maybeSingle();

		if (error) {
			console.warn('Gagal memuat profil_sekolah (cache helper):', error.message);
			return cachedProfilSekolah || {};
		}

		const val = data?.value && typeof data.value === 'object' ? data.value : {};
		cachedProfilSekolah = val;
		lastProfilFetchTime = now;
		// Sinkronkan juga cache branding ringkas
		cachedBranding = {
			logo: val.logo_kiri || val.logo_kanan || null,
			nama: val.nama_sekolah || null,
		};
		lastFetchTime = now;
		return cachedProfilSekolah;
	} catch (err) {
		console.warn('Error getCachedProfilSekolah:', err);
		return cachedProfilSekolah || {};
	}
}

/**
 * Mengambil logo dan nama sekolah langsung di Server (SSR)
 * Sangat cepat dan bebas latency karena menggunakan in-memory cache
 */
export async function getSchoolBranding(forceRefresh = false) {
	const now = Date.now();
	if (!forceRefresh && cachedBranding && now - lastFetchTime < CACHE_TTL) {
		return cachedBranding;
	}

	const val = await getCachedProfilSekolah(supabaseAdmin, forceRefresh);
	if (cachedBranding) {
		return cachedBranding;
	}
	const logo = val?.logo_kiri || val?.logo_kanan || null;
	const nama = val?.nama_sekolah || null;
	return { logo, nama };
}

/**
 * Reset cache branding & profil sekolah saat admin mengubah profil sekolah
 */
export function clearSchoolBrandingCache() {
	cachedBranding = null;
	cachedProfilSekolah = null;
	lastFetchTime = 0;
	lastProfilFetchTime = 0;
}
