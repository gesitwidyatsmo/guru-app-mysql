/**
 * Shared Helper untuk Deteksi Jenjang Sekolah (SMP / SMA) dan Normalisasi Tingkat Kelas.
 * Mendukung SMP (Kelas 7, 8, 9 / VII, VIII, IX) dan SMA (Kelas 10, 11, 12 / X, XI, XII).
 */

export const SMP_TINGKAT_NUMS = [7, 8, 9];
export const SMA_TINGKAT_NUMS = [10, 11, 12];
export const ALL_VALID_TINGKAT_NUMS = [7, 8, 9, 10, 11, 12];

export const ROMAN_BY_TINGKAT = {
	7: 'VII',
	8: 'VIII',
	9: 'IX',
	10: 'X',
	11: 'XI',
	12: 'XII',
};

export const TINGKAT_BY_ROMAN = {
	VII: 7,
	VIII: 8,
	IX: 9,
	X: 10,
	XI: 11,
	XII: 12,
};

export const DEFAULT_KKTP_BY_TINGKAT_ALL = {
	VII: 70,
	VIII: 72,
	IX: 75,
	X: 70,
	XI: 72,
	XII: 75,
};

export const JENJANG_CONFIGS = {
	SMP: {
		jenjang: 'SMP',
		tingkats: [7, 8, 9],
		romans: ['VII', 'VIII', 'IX'],
		tingkatAkhir: 9,
		faseLabel: 'Fase D',
		sampleRombelPlaceholder: 'Contoh: VII.A, VIII.B, IX.C',
		ekskulWajibNote: '• Ekskul Wajib Pesantren: Pramuka & Khot (Aswaja khusus Kelas 9)',
	},
	SMA: {
		jenjang: 'SMA',
		tingkats: [10, 11, 12],
		romans: ['X', 'XI', 'XII'],
		tingkatAkhir: 12,
		faseLabel: 'Fase E / F',
		sampleRombelPlaceholder: 'Contoh: X.A, XI.B, XII.C',
		ekskulWajibNote: '• Ekskul Wajib Pesantren: Pramuka & Khot',
	},
};

/**
 * Normalisasi string jenjang menjadi 'SMP' atau 'SMA' (atau null jika tidak dikenali).
 */
export function normalizeJenjang(val) {
	const raw = String(val || '').trim().toUpperCase();
	if (!raw) return null;
	if (raw === 'SMA' || raw === 'MA' || raw === 'SMK' || raw === 'SLTA') return 'SMA';
	if (raw === 'SMP' || raw === 'MTS' || raw === 'SLTP') return 'SMP';
	if (/\b(SMA|MA|SMK|SLTA)\b/.test(raw)) return 'SMA';
	if (/\b(SMP|MTS|SLTP)\b/.test(raw)) return 'SMP';
	return null;
}

/**
 * Ekstrak tingkat kelas numerik (7..12) dari nama rombel atau string tingkat.
 * Urutan pengecekan penting agar 'XII' tidak terbaca 'XI'/'X', 'IX' tidak terbaca 'X',
 * dan 'VIII' tidak terbaca 'VII'.
 */
export function parseTingkatNumber(val) {
	if (typeof val === 'number') {
		return ALL_VALID_TINGKAT_NUMS.includes(val) ? val : null;
	}
	const clean = String(val || '').trim().toUpperCase();
	if (!clean) return null;

	// Cek exact numeric or roman match terlebih dahulu
	if (clean === '12' || clean === 'XII') return 12;
	if (clean === '11' || clean === 'XI') return 11;
	if (clean === '10' || clean === 'X') return 10;
	if (clean === '9' || clean === 'IX') return 9;
	if (clean === '8' || clean === 'VIII') return 8;
	if (clean === '7' || clean === 'VII') return 7;

	// Cek token angka dua digit sebelum satu digit (12, 11, 10, 9, 8, 7)
	const digitMatch = clean.match(/(?:^|\D)(12|11|10|9|8|7)(?=\D|$)/);
	if (digitMatch) {
		return parseInt(digitMatch[1], 10);
	}

	// Cek token romawi dengan batas non-huruf (XII -> XI -> IX -> VIII -> VII -> X)
	const romanTokenRegex = /(?:^|[^A-Z])(XII|XI|IX|VIII|VII|X)(?=[^A-Z]|$)/;
	const romanMatch = clean.match(romanTokenRegex);
	if (romanMatch && TINGKAT_BY_ROMAN[romanMatch[1]]) {
		return TINGKAT_BY_ROMAN[romanMatch[1]];
	}

	// Fallback substring untuk format tanpa pemisah seperti 'VIIA', 'VIIIA', 'IXB'
	if (clean.includes('XII')) return 12;
	if (clean.includes('VIII')) return 8;
	if (clean.includes('VII')) return 7;
	if (clean.includes('IX')) return 9;
	if (clean.includes('XI')) return 11;
	if (clean.includes('7')) return 7;
	if (clean.includes('8')) return 8;
	if (clean.includes('9')) return 9;

	return null;
}

export function tingkatNumberToRoman(num) {
	return ROMAN_BY_TINGKAT[Number(num)] || 'VII';
}

/**
 * Menormalkan kunci tingkat KKTP ('10' / 'X' -> 'X', '7' / 'VII' -> 'VII', dst).
 */
export function normalizeKktpTingkatKey(val) {
	const parsed = parseTingkatNumber(val);
	if (parsed) return ROMAN_BY_TINGKAT[parsed];
	return String(val || '').trim().toUpperCase();
}

/**
 * Mengembalikan label Fase Kurikulum Merdeka berdasarkan tingkat kelas.
 * 7, 8, 9 -> 'D'; 10 -> 'E'; 11, 12 -> 'F'.
 */
export function getFaseForTingkat(tingkatOrNamaKelas) {
	const num = parseTingkatNumber(tingkatOrNamaKelas);
	if (num === 10) return 'E';
	if (num === 11 || num === 12) return 'F';
	return 'D';
}

/**
 * Mendeteksi jenjang sekolah secara otomatis ('SMP' | 'SMA') berdasarkan:
 * 1. Variabel lingkungan (jika diset)
 * 2. Profil sekolah eksplisit (jenjang / nama_sekolah dari DB)
 * 3. Data aktual rombel kelas / mapel.tingkat di database
 * 4. Fallback default 'SMP' (aman untuk instance SMP eksisting)
 */
export function resolveSchoolJenjang({
	profil = null,
	rawProfil = null,
	kelasList = null,
	mapelList = null,
	envJenjang = null,
} = {}) {
	// 1. Env override eksplisit jika ada
	const envResolved = normalizeJenjang(
		envJenjang ?? (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_SCHOOL_JENJANG : null)
	);
	if (envResolved) return envResolved;

	// 2. Cek nama sekolah dari DB (karena profil_sekolah lama sering menyimpan default jenjang='SMP' meski namanya 'SMA ...')
	const rawNameJenjang = normalizeJenjang(rawProfil?.nama_sekolah);
	if (rawNameJenjang === 'SMA') return 'SMA';

	// 3. Cek apakah data aktual kelas menunjukkan SMA (10/11/12 atau X/XI/XII) atau SMP (7/8/9 atau VII/VIII/IX)
	if (Array.isArray(kelasList) && kelasList.length > 0) {
		let hasSma = false;
		let hasSmp = false;
		for (const k of kelasList) {
			const label = typeof k === 'string' ? k : k?.nama_kelas || k?.kelas || k?.tingkat || '';
			const num = parseTingkatNumber(label);
			if (num >= 10 && num <= 12) hasSma = true;
			if (num >= 7 && num <= 9) hasSmp = true;
		}
		if (hasSma && !hasSmp) return 'SMA';
		if (hasSmp && !hasSma) return 'SMP';
	}

	if (rawNameJenjang) return rawNameJenjang;

	// 4. Field `jenjang` eksplisit dari DB (rawProfil)
	const rawJenjang = normalizeJenjang(rawProfil?.jenjang);
	if (rawJenjang) return rawJenjang;

	// 5. Cek apakah data aktual mapel.tingkat menunjukkan SMA ([10, 11, 12])
	if (Array.isArray(mapelList) && mapelList.length > 0) {
		let hasSma = false;
		let hasSmp = false;
		for (const m of mapelList) {
			const tArr = Array.isArray(m?.tingkat) ? m.tingkat : [];
			for (const t of tArr) {
				const num = parseTingkatNumber(t);
				if (num >= 10 && num <= 12) hasSma = true;
				if (num >= 7 && num <= 9) hasSmp = true;
			}
		}
		if (hasSma && !hasSmp) return 'SMA';
		if (hasSmp && !hasSma) return 'SMP';
	}

	// 6. Profil gabungan (perhatikan nama_sekolah jika default jenjang masih 'SMP')
	const profilNameJenjang = normalizeJenjang(profil?.nama_sekolah);
	if (profilNameJenjang) return profilNameJenjang;

	const profilJenjang = normalizeJenjang(profil?.jenjang);
	if (profilJenjang) return profilJenjang;

	return 'SMP';
}

export function getJenjangConfig(jenjangOrOptions = 'SMP') {
	const resolved =
		typeof jenjangOrOptions === 'string'
			? normalizeJenjang(jenjangOrOptions) || 'SMP'
			: resolveSchoolJenjang(jenjangOrOptions);
	return JENJANG_CONFIGS[resolved] || JENJANG_CONFIGS.SMP;
}

/**
 * Menyusun judul situs, nama singkat PWA/tab, dan deskripsi SEO dari branding sekolah DB.
 */
export function resolveSchoolBrandingDisplay(branding = null) {
	const rawName = String(branding?.nama || '').trim();
	const jenjang = normalizeJenjang(rawName);
	const fullName = rawName || 'Guru App';

	let shortName = fullName;
	if (rawName) {
		if (/tebuireng\s*4/i.test(rawName)) {
			shortName = jenjang === 'SMA' ? 'SMA IT TBI 4' : 'SMP IT TBI 4';
		} else if (rawName.length > 24) {
			shortName = rawName.slice(0, 24).trim();
		}
	}

	const description = rawName
		? `Aplikasi manajemen KBM, Jurnal Mengajar, dan E-Rapor ${rawName}`
		: 'Aplikasi manajemen KBM dan Jurnal Mengajar untuk Guru';

	return {
		fullName,
		shortName,
		jenjang: jenjang || 'SMP',
		description,
		hasCustomSchool: Boolean(rawName || branding?.logo),
	};
}
