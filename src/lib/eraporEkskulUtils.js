import { ALL_VALID_TINGKAT_NUMS, parseTingkatNumber, SMA_TINGKAT_NUMS, SMP_TINGKAT_NUMS } from '@/lib/jenjangUtils';

/**
 * Utility Helper untuk Konversi Nilai Ekstrakurikuler (Aswaja & Khot)
 * Digunakan untuk menyinkronkan nilai angka (0-100) dari guru mapel ke format Predikat & Keterangan Rapor.
 */

// 1. Konversi Nilai Angka ke Predikat Resmi
export const getPredikatFromNilai = (nilai) => {
	const num = parseFloat(nilai);
	if (isNaN(num)) return 'Baik';
	if (num >= 85) return 'Sangat Baik';
	if (num >= 75) return 'Baik';
	if (num >= 60) return 'Cukup';
	return 'Kurang';
};

// 2. Placeholder Contoh Narasi berdasarkan Mata Pelajaran / Kegiatan dan Predikat (Hanya Sebagai Placeholder / Panduan)
export const getPlaceholderNarasiEkskul = (mapelIdOrName = '', predikat = 'Baik') => {
	const str = String(mapelIdOrName || '').toUpperCase();
	const pred = String(predikat || '').trim();

	// A. Aswaja (Ke-NU-an)
	if (str === 'MP-ASW' || str.includes('ASWAJA') || str.includes('KE-NU-AN')) {
		if (pred === 'Sangat Baik' || pred === 'A') {
			return 'Contoh: Sangat aktif, tekun, dan istiqomah dalam mendalami keaswajaan serta amaliah keagamaan warga Nahdliyin.';
		}
		if (pred === 'Baik' || pred === 'B') {
			return 'Contoh: Aktif dan tertib mengikuti kegiatan keaswajaan dan pembiasaan amaliah keagamaan.';
		}
		if (pred === 'Cukup' || pred === 'C') {
			return 'Contoh: Cukup aktif dalam kegiatan keaswajaan, perlu meningkatkan kedisiplinan dan amaliah keagamaan.';
		}
		return 'Contoh: Perlu pembinaan dan bimbingan lebih intensif dalam kegiatan keaswajaan dan amaliah ibadah.';
	}

	// B. Khot (Kaligrafi)
	if (str === 'MP-KHOT' || str.includes('KHOT') || str.includes('KHAT') || str.includes('KALIGRAFI')) {
		if (pred === 'Sangat Baik' || pred === 'A') {
			return 'Contoh: Mampu menulis kaidah kaligrafi khat naskhi dan tulisan Arab dengan sangat rapi, proporsional, dan indah.';
		}
		if (pred === 'Baik' || pred === 'B') {
			return 'Contoh: Mampu menulis kaidah khat kaligrafi dengan baik, rapi, dan tekun.';
		}
		if (pred === 'Cukup' || pred === 'C') {
			return 'Contoh: Cukup mampu menulis kaligrafi khat, perlu lebih teliti pada ketepatan kaidah huruf dan harakat.';
		}
		return 'Contoh: Perlu latihan intensif dalam memegang pena khat dan merangkai kaidah huruf kaligrafi.';
	}

	// C. Pramuka (Praja Muda Karana)
	if (str.includes('PRAMUKA')) {
		if (pred === 'Sangat Baik' || pred === 'A') {
			return 'Sangat aktif, berdisiplin tinggi, dan berjiwa kepemimpinan dalam kegiatan kepramukaan.';
		}
		if (pred === 'Baik' || pred === 'B') {
			return 'Aktif dan tertib mengikuti seluruh kegiatan kepramukaan mingguan.';
		}
		if (pred === 'Cukup' || pred === 'C') {
			return 'Cukup aktif dalam kegiatan kepramukaan, perlu meningkatkan inisiatif dan kedisiplinan.';
		}
		return 'Perlu dorongan dan kehadiran yang lebih aktif dalam latihan kepramukaan mingguan.';
	}

	// Fallback Default
	if (pred === 'Sangat Baik' || pred === 'A') {
		return 'Contoh: Menunjukkan antusiasme, dedikasi, dan penguasaan materi kegiatan yang sangat memuaskan.';
	}
	if (pred === 'Baik' || pred === 'B') {
		return 'Contoh: Aktif berpartisipasi dan menyelesaikan seluruh agenda kegiatan dengan baik.';
	}
	if (pred === 'Cukup' || pred === 'C') {
		return 'Contoh: Cukup aktif berpartisipasi, perlu meningkatkan motivasi dan konsistensi kegiatan.';
	}
	return 'Contoh: Perlu bimbingan dan keaktifan yang lebih konsisten dalam mengikuti kegiatan.';
};

// 2b. Nilai Default Tersimpan: Nilai narasi resmi bawaan berdasarkan predikat capaian
export const getDefaultNarasiEkskul = (mapelIdOrName = '', predikat = 'Baik') => {
	const str = String(mapelIdOrName || '').toUpperCase();
	const pred = String(predikat || '').trim();

	// A. Aswaja (Ke-NU-an)
	if (str === 'MP-ASW' || str.includes('ASWAJA') || str.includes('KE-NU-AN')) {
		if (pred === 'Sangat Baik' || pred === 'A') {
			return 'Sangat aktif, tekun, dan istiqomah dalam mendalami keaswajaan serta amaliah keagamaan warga Nahdliyin.';
		}
		if (pred === 'Baik' || pred === 'B') {
			return 'Aktif dan tertib mengikuti kegiatan keaswajaan dan pembiasaan amaliah keagamaan.';
		}
		if (pred === 'Cukup' || pred === 'C') {
			return 'Cukup aktif dalam kegiatan keaswajaan, perlu meningkatkan kedisiplinan dan amaliah keagamaan.';
		}
		return 'Perlu pembinaan dan bimbingan lebih intensif dalam kegiatan keaswajaan dan amaliah ibadah.';
	}

	// B. Khot (Kaligrafi)
	if (str === 'MP-KHOT' || str.includes('KHOT') || str.includes('KHAT') || str.includes('KALIGRAFI')) {
		if (pred === 'Sangat Baik' || pred === 'A') {
			return 'Mampu menulis kaidah kaligrafi khat naskhi dan tulisan Arab dengan sangat rapi, proporsional, dan indah.';
		}
		if (pred === 'Baik' || pred === 'B') {
			return 'Mampu menulis kaidah khat kaligrafi dengan baik, rapi, dan tekun.';
		}
		if (pred === 'Cukup' || pred === 'C') {
			return 'Cukup mampu menulis kaligrafi khat, perlu lebih teliti pada ketepatan kaidah huruf dan harakat.';
		}
		return 'Perlu latihan intensif dalam memegang pena khat dan merangkai kaidah huruf kaligrafi.';
	}

	// C. Pramuka (Praja Muda Karana)
	if (str.includes('PRAMUKA')) {
		if (pred === 'Sangat Baik' || pred === 'A') {
			return 'Sangat aktif, berdisiplin tinggi, dan berjiwa kepemimpinan dalam kegiatan kepramukaan.';
		}
		if (pred === 'Baik' || pred === 'B') {
			return 'Aktif dan tertib mengikuti seluruh kegiatan kepramukaan mingguan.';
		}
		if (pred === 'Cukup' || pred === 'C') {
			return 'Cukup aktif dalam kegiatan kepramukaan, perlu meningkatkan inisiatif dan kedisiplinan.';
		}
		return 'Perlu dorongan dan kehadiran yang lebih aktif dalam latihan kepramukaan mingguan.';
	}

	// Fallback Default
	if (pred === 'Sangat Baik' || pred === 'A') {
		return 'Menunjukkan antusiasme, dedikasi, dan penguasaan materi kegiatan yang sangat memuaskan.';
	}
	if (pred === 'Baik' || pred === 'B') {
		return 'Aktif berpartisipasi dan menyelesaikan seluruh agenda kegiatan dengan baik.';
	}
	if (pred === 'Cukup' || pred === 'C') {
		return 'Cukup aktif berpartisipasi, perlu meningkatkan motivasi dan konsistensi kegiatan.';
	}
	return 'Perlu bimbingan dan keaktifan yang lebih konsisten dalam mengikuti kegiatan.';
};

// 3. Deteksi Apakah Suatu Mapel Termasuk Kategori Ekskul Wajib Pesantren (Opsi A: Database-driven via kelompok === 'Ekskul')
export const isEkskulMapel = (mapelIdOrName = '', mapelObj = null) => {
	// A. Jika objek mapel langsung diteruskan atau parameter pertama berupa objek mapel
	const obj = mapelObj || (typeof mapelIdOrName === 'object' && mapelIdOrName !== null ? mapelIdOrName : null);
	if (obj && obj.kelompok !== undefined) {
		if (obj.kelompok === 'Ekskul') return true;
	}

	// B. Fallback toleran string ID atau Nama
	const str = String((obj ? obj.id || obj.mapel || obj.nama_resmi : mapelIdOrName) || '').toUpperCase();
	return (
		str === 'MP-ASW' ||
		str === 'MP-KHOT' ||
		str.includes('ASWAJA') ||
		str.includes('KHOT') ||
		str.includes('KHAT') ||
		str.includes('KALIGRAFI')
	);
};

// 3b. Pencocokan Ketat: Apakah Nama Suatu Kegiatan Ekskul Cocok dengan Suatu Mapel Spesifik
function extractCandidates(val) {
	if (!val) return [];
	if (typeof val === 'string') {
		const s = val.trim().toUpperCase();
		return s ? [s] : [];
	}
	if (typeof val === 'object') {
		return [val.id, val.mapel, val.nama_resmi, val.nama_ekskul, val.nama_kegiatan]
			.map((v) => String(v || '').trim().toUpperCase())
			.filter(Boolean);
	}
	return [];
}

export const isMatchingEkskulMapel = (activityNameOrId = '', mapelObjOrId = '') => {
	const actCandidates = extractCandidates(activityNameOrId);
	const mapelCandidates = extractCandidates(mapelObjOrId);

	if (actCandidates.length === 0 || mapelCandidates.length === 0) return false;

	// 1. Exact match antar kandidat (case-insensitive)
	if (actCandidates.some((a) => mapelCandidates.includes(a))) return true;

	const actJoined = actCandidates.join(' | ');
	const mapelJoined = mapelCandidates.join(' | ');

	// 2. Aswaja Match
	const isActAswaja = actCandidates.includes('MP-ASW') || actJoined.includes('ASWAJA') || actJoined.includes('KE-NU-AN');
	const isMapelAswaja = mapelCandidates.includes('MP-ASW') || mapelJoined.includes('ASWAJA') || mapelJoined.includes('KE-NU-AN');
	if (isActAswaja && isMapelAswaja) return true;

	// 3. Khot Match
	const isActKhot = actCandidates.includes('MP-KHOT') || actJoined.includes('KHOT') || actJoined.includes('KHAT') || actJoined.includes('KALIGRAFI');
	const isMapelKhot = mapelCandidates.includes('MP-KHOT') || mapelJoined.includes('KHOT') || mapelJoined.includes('KHAT') || mapelJoined.includes('KALIGRAFI');
	if (isActKhot && isMapelKhot) return true;

	// 4. Pramuka Match
	if (actJoined.includes('PRAMUKA') && mapelJoined.includes('PRAMUKA')) return true;

	// 5. KKA Match
	if (isKkaEkskul(actJoined) && isKkaEkskul(mapelJoined)) return true;

	return false;
};

// 4. Nama Resmi Ekskul untuk Rapor
export const getOfficialEkskulName = (mapelIdOrName = '', mapelObj = null) => {
	const obj = mapelObj || (typeof mapelIdOrName === 'object' && mapelIdOrName !== null ? mapelIdOrName : null);
	const candidates = extractCandidates(obj || mapelIdOrName);
	if (typeof mapelIdOrName === 'string' && mapelIdOrName.trim()) {
		const rawUpper = mapelIdOrName.trim().toUpperCase();
		if (!candidates.includes(rawUpper)) candidates.push(rawUpper);
	}
	const joined = candidates.join(' | ');

	if (candidates.includes('MP-ASW') || joined.includes('ASWAJA') || joined.includes('KE-NU-AN')) {
		return 'Aswaja';
	}
	if (
		candidates.includes('MP-KHOT') ||
		joined.includes('KHOT') ||
		joined.includes('KHAT') ||
		joined.includes('KALIGRAFI')
	) {
		return 'Khot';
	}
	if (joined.includes('PRAMUKA')) {
		return 'Pramuka';
	}

	if (obj && obj.nama_resmi) {
		return obj.nama_resmi;
	}
	return obj ? obj.mapel || obj.nama_resmi || '' : String(mapelIdOrName || '').trim();
};

// 5. Konversi Komprehensif Skor Angka Mapel ke Obyek Data Ekskul
export const convertMapelScoreToEkskul = (mapelIdOrName, scoreAngka, manualDeskripsi = '') => {
	const nama_ekskul = getOfficialEkskulName(mapelIdOrName);
	const numScore = parseFloat(scoreAngka);
	const predikat = isNaN(numScore) ? 'Baik' : getPredikatFromNilai(numScore);
	const cleanManual = String(manualDeskripsi || '').trim();
	const defaultNar = getDefaultNarasiEkskul(mapelIdOrName, predikat);
	const keterangan = cleanManual && cleanManual !== '-' ? cleanManual : (defaultNar || '-');

	return {
		nama_ekskul,
		nama_kegiatan: nama_ekskul, // alias untuk kompatibilitas DB
		predikat,
		keterangan,
		nilai_angka: !isNaN(numScore) ? numScore : null,
		is_auto_synced: true,
	};
};

// 6. Target Jenjang / Tingkat Kelas Resmi untuk Setiap Ekstrakurikuler
export const getEkskulTargetTingkat = (mapelIdOrName = '', jenjang = null) => {
	const str = String(mapelIdOrName || '').toUpperCase();
	if (jenjang === 'SMA') {
		return [10, 11, 12];
	}
	// Aswaja hanya wajib/diajarkan di kelas 9 (SMP)
	if (str === 'MP-ASW' || str.includes('ASWAJA') || str.includes('KE-NU-AN')) {
		return [9];
	}
	// Khot, Pramuka, dan ekskul lainnya berlaku untuk seluruh tingkat SMP (7, 8, 9)
	return [7, 8, 9];
};

// 7. Periksa Apakah Suatu Ekstrakurikuler Berlaku untuk Tingkat Kelas Tertentu
export const isEkskulApplicableForTingkat = (mapelIdOrName = '', tingkat, customTingkat = null) => {
	const numTingkat = parseTingkatNumber(tingkat) ?? parseInt(tingkat, 10);
	if (isNaN(numTingkat)) return true;

	const obj = typeof mapelIdOrName === 'object' && mapelIdOrName !== null ? mapelIdOrName : null;
	const activeCustomTingkat = customTingkat !== null && customTingkat !== undefined ? customTingkat : obj?.tingkat;

	// 1. Jika ada customTingkat dari master_ekstrakurikuler atau mapel.tingkat
	if (activeCustomTingkat !== null && activeCustomTingkat !== undefined) {
		if (activeCustomTingkat === 'all' || activeCustomTingkat === 'semua' || activeCustomTingkat === 'Semua Tingkat') {
			return true;
		}
		if (Array.isArray(activeCustomTingkat)) {
			if (activeCustomTingkat.includes('all') || activeCustomTingkat.includes('semua')) return true;
			return activeCustomTingkat.map((x) => parseTingkatNumber(x) ?? Number(x)).includes(numTingkat);
		}
		const singleNum = parseTingkatNumber(activeCustomTingkat) ?? parseInt(activeCustomTingkat, 10);
		if (!isNaN(singleNum)) return singleNum === numTingkat;
	}

	// 2. Gunakan aturan target tingkat resmi (untuk kelas 10..12 SMA default semua tingkat SMA jika tidak diset khusus, kecuali KKA SMP)
	if (numTingkat >= 10 && numTingkat <= 12 && !isKkaEkskul(obj ? obj.id || obj.mapel || obj.nama_ekskul : mapelIdOrName)) {
		return true;
	}
	const allowed = getEkskulTargetTingkat(obj ? obj.id || obj.mapel || obj.nama_ekskul : mapelIdOrName);
	return allowed.includes(numTingkat);
};

// 8. Normalisasi Array Tingkat Kelas ([7, 8, 9] untuk SMP atau [10, 11, 12] untuk SMA)
export const normalizeTingkatArray = (tingkatVal, mapelName = '', jenjang = null) => {
	const defaultAll = jenjang === 'SMA' ? SMA_TINGKAT_NUMS : SMP_TINGKAT_NUMS;
	const allowedPool =
		jenjang === 'SMA'
			? SMA_TINGKAT_NUMS
			: jenjang === 'SMP'
			? SMP_TINGKAT_NUMS
			: ALL_VALID_TINGKAT_NUMS;

	if (Array.isArray(tingkatVal)) {
		const nums = tingkatVal
			.map((x) => {
				if (x === 'all' || x === 'semua') return defaultAll;
				return parseTingkatNumber(x);
			})
			.flat()
			.filter((n) => allowedPool.includes(n));
		if (nums.length > 0) return [...new Set(nums)].sort((a, b) => a - b);
	}
	if (typeof tingkatVal === 'string') {
		const trimmed = tingkatVal.trim().toLowerCase();
		if (trimmed === 'semua' || trimmed === 'all') return [...defaultAll];
		const num = parseTingkatNumber(tingkatVal);
		if (num !== null && allowedPool.includes(num)) return [num];
	}
	if (typeof tingkatVal === 'number' && allowedPool.includes(tingkatVal)) {
		return [tingkatVal];
	}
	if (jenjang === 'SMA') return [10, 11, 12];
	const s = String(mapelName || '').toLowerCase();
	if (s.includes('aswaja')) return [9];
	return [7, 8, 9];
};

// 9. Konfigurasi & Konversi Ekstrakurikuler Koding dan Kecerdasan Artifisial (KKA) dari Nilai Informatika
export const KKA_DEFAULT_NAME = 'Koding dan Kecerdasan Artifisial (KKA)';

export const DEFAULT_KKA_RULES = [
	{
		key: 'sangat_baik',
		min_score: 85,
		predikat: 'Sangat Baik',
		deskripsi:
			'Menunjukkan penguasaan sangat baik dalam berpikir komputasional, menyusun logika pemrograman dasar (koding), serta memahami prinsip dan etika pemanfaatan kecerdasan artifisial secara kreatif dan bertanggung jawab.',
	},
	{
		key: 'baik',
		min_score: 75,
		predikat: 'Baik',
		deskripsi:
			'Mampu menerapkan konsep berpikir komputasional, menulis langkah algoritmik dan koding sederhana dengan baik, serta memanfaatkan perangkat kecerdasan artifisial secara bijak dan efektif.',
	},
	{
		key: 'cukup',
		min_score: 60,
		predikat: 'Cukup',
		deskripsi:
			'Cukup mampu memahami dasar-dasar algoritma koding dan pengenalan kecerdasan artifisial, namun perlu latihan lebih lanjut dalam pemecahan masalah logis dan ketelitian implementasi.',
	},
	{
		key: 'kurang',
		min_score: 0,
		predikat: 'Kurang',
		deskripsi:
			'Memerlukan pendampingan lebih intensif dalam memahami logika berpikir komputasional, dasar pemrograman koding, serta penggunaan kecerdasan artifisial secara tepat.',
	},
];

export const DEFAULT_KKA_CONFIG = {
	enabled: true,
	nama_ekskul: KKA_DEFAULT_NAME,
	tingkat: [7, 8, 9],
	rules: DEFAULT_KKA_RULES,
};

export const isInformatikaMapel = (mapelIdOrName = '', mapelObj = null) => {
	const obj = mapelObj || (typeof mapelIdOrName === 'object' && mapelIdOrName !== null ? mapelIdOrName : null);
	if (obj && obj.kelompok === 'Ekskul') return false;
	const candidates = obj
		? [obj.id, obj.mapel, obj.nama_resmi]
		: [mapelIdOrName];
	return candidates.some((val) => {
		const s = String(val || '').trim().toUpperCase();
		if (!s) return false;
		return s === 'MP-INF' || s === 'MP-TIK' || s === 'TIK' || s.includes('INFORMATIKA');
	});
};

export const isKkaEkskul = (nameOrObj = '', kkaConfig = null) => {
	const candidates = extractCandidates(nameOrObj);
	const customName = String(kkaConfig?.nama_ekskul || '').trim().toUpperCase();
	if (customName && candidates.includes(customName)) return true;
	const joined = candidates.join(' | ');
	return (
		joined.includes('KODING') ||
		joined.includes('KECERDASAN ARTIFISIAL') ||
		/\bKKA\b/.test(joined)
	);
};

export const normalizeKkaConfig = (rawConfig = null) => {
	const raw = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
	const namaEkskul = String(raw.nama_ekskul || KKA_DEFAULT_NAME).trim() || KKA_DEFAULT_NAME;

	let tingkat = [...SMP_TINGKAT_NUMS];
	if (Array.isArray(raw.tingkat)) {
		const parsed = raw.tingkat
			.map((x) => parseTingkatNumber(x) ?? Number(x))
			.filter((n) => ALL_VALID_TINGKAT_NUMS.includes(n));
		tingkat = parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => a - b) : [];
	}

	const rawRules = Array.isArray(raw.rules) ? raw.rules : [];
	const rules = DEFAULT_KKA_RULES.map((defRule, idx) => {
		const match =
			rawRules.find((r) => r?.key && r.key === defRule.key) ||
			rawRules[idx] ||
			{};
		const parsedMin = Number(match.min_score);
		const minScore =
			defRule.key === 'kurang'
				? 0
				: Number.isFinite(parsedMin)
				? Math.max(0, Math.min(100, Math.round(parsedMin)))
				: defRule.min_score;
		const predikat = String(match.predikat ?? defRule.predikat).trim() || defRule.predikat;
		const deskripsi = String(match.deskripsi ?? defRule.deskripsi).trim() || defRule.deskripsi;
		return {
			key: defRule.key,
			min_score: minScore,
			predikat,
			deskripsi,
		};
	}).sort((a, b) => b.min_score - a.min_score);

	return {
		enabled: raw.enabled !== false,
		nama_ekskul: namaEkskul,
		tingkat,
		rules,
	};
};

export const convertInformatikaScoreToKka = (scoreAngka, kkaConfig = null) => {
	const cfg = normalizeKkaConfig(kkaConfig);
	const hasRaw = scoreAngka !== undefined && scoreAngka !== null && String(scoreAngka).trim() !== '';
	const numScore = hasRaw ? parseFloat(scoreAngka) : NaN;

	if (!hasRaw || Number.isNaN(numScore)) {
		return {
			nama_ekskul: cfg.nama_ekskul,
			nama_kegiatan: cfg.nama_ekskul,
			predikat: '-',
			keterangan: '-',
			nilai_angka: null,
			is_kka_auto: true,
			is_graded: false,
		};
	}

	const sortedRules = [...cfg.rules].sort((a, b) => b.min_score - a.min_score);
	const matched =
		sortedRules.find((rule) => numScore >= rule.min_score) ||
		sortedRules[sortedRules.length - 1];

	return {
		nama_ekskul: cfg.nama_ekskul,
		nama_kegiatan: cfg.nama_ekskul,
		predikat: matched.predikat,
		keterangan: matched.deskripsi,
		nilai_angka: numScore,
		is_kka_auto: true,
		is_graded: true,
	};
};

// 10. Urutan Resmi Ekstrakurikuler Rapor: 1. Pramuka, 2. Aswaja, 3. Khot, 4. KKA, 5. Pilihan Lain
export const getEkskulSortPriority = (itemOrName = '') => {
	const raw =
		typeof itemOrName === 'object' && itemOrName !== null
			? itemOrName.nama_ekskul ||
			  itemOrName.nama_kegiatan ||
			  itemOrName.label ||
			  itemOrName.mapel ||
			  itemOrName.id ||
			  ''
			: itemOrName;
	const str = String(raw || '').trim().toUpperCase();
	if (!str) return 999;
	if (str.includes('PRAMUKA')) return 1;
	if (str === 'MP-ASW' || str.includes('ASWAJA') || str.includes('KE-NU-AN')) return 2;
	if (str === 'MP-KHOT' || str.includes('KHOT') || str.includes('KHAT') || str.includes('KALIGRAFI')) return 3;
	if (isKkaEkskul(raw)) return 4;
	return 5;
};

export const sortEkskulList = (list = []) => {
	return (Array.isArray(list) ? list : [])
		.map((item, idx) => ({ item, idx }))
		.sort((a, b) => {
			const pa = getEkskulSortPriority(a.item);
			const pb = getEkskulSortPriority(b.item);
			if (pa !== pb) return pa - pb;
			return a.idx - b.idx;
		})
		.map((entry) => entry.item);
};
