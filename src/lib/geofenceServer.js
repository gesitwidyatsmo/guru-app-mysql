import { haversine, formatDistance, isWithinGeofence } from '@/lib/haversine';

/**
 * Memvalidasi apakah permintaan berada di dalam area geofence sekolah.
 * Memperhitungkan margin toleransi akurasi GPS (accuracy buffer).
 * 
 * @param {Object} options
 * @param {Object} options.supabase Klien Supabase (server atau admin)
 * @param {number|string|null} options.userLat Koordinat latitude dari perangkat user
 * @param {number|string|null} options.userLng Koordinat longitude dari perangkat user
 * @param {number|string|null} [options.userAccuracy=null] Akurasi GPS perangkat user dalam meter
 * @param {string} [options.moduleName='absensi'] Nama modul ('jurnal' atau 'absensi')
 * @param {string} [options.role] Peran pengguna (Admin dilewati dari validasi)
 * @param {boolean} [options.isTugasLuar=false] Apakah pengguna bertugas di luar sekolah
 * @param {boolean} [options.isKegiatanSekolah=false] Apakah kegiatan sekolah (Hari Santri, event, dll)
 * @param {string|null} [options.userId=null] ID User pengirim (id_user) untuk pengecekan dispensasi/whitelist
 * @returns {Promise<{ allowed: boolean, status?: number, error?: string, distance?: number, effectiveDistance?: number, accuracyBuffer?: number, isTugasLuar?: boolean, isKegiatanSekolah?: boolean, isExempted?: boolean }>}
 */
export async function verifyGeofence({ supabase, userLat, userLng, userAccuracy = null, moduleName = 'absensi', role, isTugasLuar = false, isKegiatanSekolah = false, userId = null }) {
	// Administrator, Guru bertugas luar, atau Kegiatan Sekolah dikecualikan dari batasan geofencing
	if (role === 'Admin' || isTugasLuar || isKegiatanSekolah) {
		return { allowed: true, isTugasLuar: !!isTugasLuar, isKegiatanSekolah: !!isKegiatanSekolah };
	}

	try {
		const { data: geofenceSetting, error } = await supabase
			.from('app_settings')
			.select('value')
			.eq('key', 'geofence')
			.maybeSingle();

		if (error || !geofenceSetting?.value) {
			return { allowed: true };
		}

		const geofence = geofenceSetting.value;
		if (!geofence.enabled) {
			return { allowed: true };
		}

		const berlakuUntuk = Array.isArray(geofence.berlaku_untuk)
			? geofence.berlaku_untuk
			: ['jurnal'];

		// Jika geofence tidak diaktifkan untuk modul ini, loloskan
		if (!berlakuUntuk.includes(moduleName)) {
			return { allowed: true };
		}

		// Pengecualian Guru Tertentu (Dispensasi GPS / Whitelist)
		const exemptedTeachers = Array.isArray(geofence.exempted_teachers) ? geofence.exempted_teachers : [];
		if (userId && exemptedTeachers.some((id) => String(id) === String(userId))) {
			return { allowed: true, isExempted: true };
		}

		// Fallback: jika userId tidak dikirim langsung, coba resolve dari sesi auth supabase jika ada
		if (!userId && supabase?.auth) {
			try {
				const { data: { user } } = await supabase.auth.getUser();
				if (user) {
					const { data: u } = await supabase.from('users').select('id_user').eq('id_user', user.id).maybeSingle();
					if (u?.id_user && exemptedTeachers.some((id) => String(id) === String(u.id_user))) {
						return { allowed: true, isExempted: true };
					}
				}
			} catch {}
		}

		// Jika lokasi tidak dikirim
		if (userLat === undefined || userLng === undefined || userLat === null || userLng === null || userLat === '' || userLng === '') {
			return {
				allowed: false,
				status: 403,
				error: `Akses Lokasi Wajib: Sistem pembatasan area aktif untuk ${geofence.nama_lokasi || 'Area Sekolah'}. Harap aktifkan GPS dan izinkan akses lokasi di browser Anda untuk mengisi ${moduleName === 'absensi' ? 'absensi' : 'jurnal'}.`,
			};
		}

		const maxRadius = Number(geofence.radius) || 200;
		const check = isWithinGeofence(userLat, userLng, geofence.lat, geofence.lng, maxRadius, userAccuracy);

		if (!check.isInside) {
			return {
				allowed: false,
				status: 403,
				distance: check.distance,
				effectiveDistance: check.effectiveDistance,
				error: `Di Luar Radius: Anda terdeteksi berada ${formatDistance(check.distance)} dari ${geofence.nama_lokasi || 'Sekolah'} (radius izin: ${maxRadius}m). Pengisian ${moduleName === 'absensi' ? 'absensi' : 'jurnal'} hanya dapat dilakukan dari lingkungan sekolah.`,
			};
		}

		return {
			allowed: true,
			distance: check.distance,
			effectiveDistance: check.effectiveDistance,
			accuracyBuffer: check.accuracyBuffer,
		};
	} catch (err) {
		console.warn('⚠️ Server geofence verification bypassed due to error:', err.message);
		return { allowed: true };
	}
}
