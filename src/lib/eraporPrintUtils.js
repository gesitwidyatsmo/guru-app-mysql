import { extractTingkat } from '@/utils/erapor';

export const formatGenderIndo = (val) => {
	const raw = String(val || '').trim();
	if (!raw) return '-';
	const upper = raw.toUpperCase();
	if (upper === 'L' || upper.startsWith('LAKI')) return 'Laki-laki';
	if (upper === 'P' || upper.startsWith('PEREMPUAN')) return 'Perempuan';
	return raw;
};

const MONTH_NAMES_ID = [
	'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
	'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const formatDateIndo = (dateStr) => {
	if (!dateStr) return '';
	const raw = String(dateStr).trim();
	const ymdMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(raw);
	if (ymdMatch) {
		const year = Number(ymdMatch[1]);
		const month = Number(ymdMatch[2]);
		const day = Number(ymdMatch[3]);
		if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
			return `${day} ${MONTH_NAMES_ID[month - 1]} ${year}`;
		}
	}
	try {
		const date = new Date(raw);
		if (Number.isNaN(date.getTime())) return raw;
		return `${date.getDate()} ${MONTH_NAMES_ID[date.getMonth()]} ${date.getFullYear()}`;
	} catch {
		return raw;
	}
};

export const formatBirthPlaceDate = (tempat, tanggal) => {
	const t = String(tempat || '').trim();
	const d = String(tanggal || '').trim();
	if (t && d) return `${t}, ${d}`;
	if (d) return d;
	if (t) return t;
	return '-';
};

export const formatStudentPhone = (siswa = {}) => {
	const raw =
		siswa?.no_hp ||
		siswa?.telepon_siswa ||
		siswa?.hp ||
		siswa?.telepon ||
		siswa?.telepon_wali ||
		'';
	const clean = String(raw || '').trim();
	return clean || '-';
};

export const formatStudentWali = (siswa = {}) => {
	const raw = siswa?.nama_wali || siswa?.wali_siswa || '';
	return formatPersonNameTitleCase(raw, '-');
};

const NAME_LOWERCASE_PARTICLES = new Set(['bin', 'binti']);
const CONNECTOR_LOWERCASE_WORDS = new Set(['dan', 'di', 'ke', 'dari', 'yang', 'atau', 'pada']);

const ADDRESS_UPPERCASE_TOKENS = new Set([
	'RT', 'RW', 'DKI', 'DIY', 'NAD', 'NTB', 'NTT',
	'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X',
	'XI', 'XII', 'XIII', 'XIV', 'XV',
]);

const ADDRESS_PRESERVE_MAP = new Map([
	['d/a', 'd/a'],
]);

const JOB_UPPERCASE_TOKENS = new Set([
	'PNS', 'TNI', 'POLRI', 'ASN', 'BUMN', 'BUMD', 'PPPK', 'P3K', 'IRT', 'TKI', 'TKW', 'ABRI',
]);

const PERSON_DOTTED_DEGREES = new Map([
	['s.pd', 'S.Pd'],
	['s.pd.i', 'S.Pd.I'],
	['s.pd.sd', 'S.Pd.SD'],
	['s.ag', 'S.Ag'],
	['s.kom', 'S.Kom'],
	['s.sos', 'S.Sos'],
	['s.hut', 'S.Hut'],
	['s.kep', 'S.Kep'],
	['s.psi', 'S.Psi'],
	['s.farm', 'S.Farm'],
	['s.gz', 'S.Gz'],
	['s.tr', 'S.Tr'],
	['s.e', 'S.E'],
	['s.h', 'S.H'],
	['s.t', 'S.T'],
	['s.si', 'S.Si'],
	['s.ip', 'S.IP'],
	['s.sn', 'S.Sn'],
	['m.pd', 'M.Pd'],
	['m.pd.i', 'M.Pd.I'],
	['m.si', 'M.Si'],
	['m.ag', 'M.Ag'],
	['m.kom', 'M.Kom'],
	['m.kes', 'M.Kes'],
	['m.sc', 'M.Sc'],
	['m.hum', 'M.Hum'],
	['m.psi', 'M.Psi'],
	['m.ak', 'M.Ak'],
	['m.m', 'M.M'],
	['m.h', 'M.H'],
	['m.t', 'M.T'],
	['a.md', 'A.Md'],
	['ph.d', 'Ph.D'],
	['s.pd,i', 'S.Pd,I'],
	['m.pd,i', 'M.Pd,I'],
]);

const POST_COMMA_UPPER_DEGREES = new Set([
	'SE', 'SH', 'ST', 'MM', 'MH', 'MA', 'BA', 'SKM', 'MKM', 'SPD', 'MPD', 'SAG', 'SS', 'SIP',
]);

function capitalizeSegmentFirstLetter(seg) {
	return seg.toLowerCase().replace(/[a-zA-Z\u00C0-\u024F]/, (ch) => ch.toUpperCase());
}

function formatTokenWithPunctuation(token, idx, options) {
	const {
		lowercaseParticles = NAME_LOWERCASE_PARTICLES,
		uppercaseTokens = null,
		preserveMap = null,
		preserveAcronymPrefix = false,
	} = options;

	const lowerFull = token.toLowerCase();
	if (preserveMap?.has(lowerFull)) {
		return preserveMap.get(lowerFull);
	}

	const match = /^([^a-zA-Z0-9\u00C0-\u024F]*)(.*?)([^a-zA-Z0-9\u00C0-\u024F]*)$/.exec(token);
	const lead = match ? match[1] : '';
	const core = match ? match[2] : token;
	const trail = match ? match[3] : '';
	if (!core) return token;

	if (core.includes('/') && !preserveMap?.has(core.toLowerCase())) {
		const slashFormatted = core
			.split('/')
			.map((part, partIdx) =>
				part
					? formatTokenWithPunctuation(part, idx + partIdx, {
							...options,
							lowercaseParticles: partIdx === 0 ? lowercaseParticles : new Set(),
					  })
					: part
			)
			.join('/');
		return `${lead}${slashFormatted}${trail}`;
	}

	const coreLower = core.toLowerCase();
	const coreUpper = core.toUpperCase();

	if (idx > 0 && lowercaseParticles.has(coreLower)) {
		return `${lead}${coreLower}${trail}`;
	}
	if (uppercaseTokens?.has(coreUpper)) {
		return `${lead}${coreUpper}${trail}`;
	}
	if (preserveAcronymPrefix && /^r[tw]\d+$/i.test(core)) {
		return `${lead}${core.slice(0, 2).toUpperCase()}${core.slice(2)}${trail}`;
	}

	const formattedCore = core.split('-').map(capitalizeSegmentFirstLetter).join('-');
	return `${lead}${formattedCore}${trail}`;
}

function formatTitleCaseTokens(val, fallback = '-', options = {}) {
	const clean = String(val ?? '').trim().replace(/\s+/g, ' ');
	if (!clean || clean === '-') return fallback;
	return clean
		.split(' ')
		.map((token, idx) => formatTokenWithPunctuation(token, idx, options))
		.join(' ');
}

/**
 * Memformat nama peserta didik ke kaidah huruf kapital di awal setiap kata (Title Case / EYD)
 * agar seragam di Identitas Rapor, Header Nilai, dan Leger Nilai meskipun data mentah DB
 * tersimpan dengan huruf kapital semua atau campuran.
 * @param {string} val
 * @param {string} [fallback='-']
 * @returns {string}
 */
export const formatStudentNameTitleCase = (val, fallback = '-') => {
	return formatTitleCaseTokens(val, fallback, {
		lowercaseParticles: NAME_LOWERCASE_PARTICLES,
	});
};

/**
 * Memformat nama orang tua/wali ke Title Case dengan dukungan partikel bin/binti
 * serta menjaga penulisan gelar akademik umum (mis. S.Pd., S.Pd.I, M.Pd., SE).
 */
export const formatPersonNameTitleCase = (val, fallback = '-') => {
	const clean = String(val ?? '').trim().replace(/\s+/g, ' ');
	if (!clean || clean === '-') return fallback;

	let afterComma = false;
	return clean
		.split(' ')
		.map((token, idx) => {
			const match = /^([^a-zA-Z0-9\u00C0-\u024F]*)(.*?)([^a-zA-Z0-9\u00C0-\u024F]*)$/.exec(token);
			const lead = match ? match[1] : '';
			const core = match ? match[2] : token;
			const trail = match ? match[3] : '';
			const hasTrailingComma = token.includes(',');

			let formatted = null;
			const coreLower = core.toLowerCase();
			const coreUpper = core.toUpperCase();

			if (PERSON_DOTTED_DEGREES.has(coreLower)) {
				formatted = `${lead}${PERSON_DOTTED_DEGREES.get(coreLower)}${trail}`;
			} else if (afterComma && POST_COMMA_UPPER_DEGREES.has(coreUpper)) {
				formatted = `${lead}${coreUpper}${trail}`;
			} else {
				formatted = formatTokenWithPunctuation(token, idx, {
					lowercaseParticles: NAME_LOWERCASE_PARTICLES,
				});
			}

			if (hasTrailingComma) {
				afterComma = true;
			}
			return formatted;
		})
		.join(' ');
};

/**
 * Memformat teks biodata umum (tempat lahir, tempat rapor, agama, status dalam keluarga) ke Title Case.
 */
export const formatBiodataTextTitleCase = (val, fallback = '-') => {
	return formatTitleCaseTokens(val, fallback, {
		lowercaseParticles: CONNECTOR_LOWERCASE_WORDS,
		uppercaseTokens: new Set(['DKI', 'DIY', 'NAD', 'NTB', 'NTT']),
	});
};

/**
 * Memformat alamat biodata ke Title Case sambil mempertahankan RT, RW, angka Romawi, dan d/a.
 */
export const formatBiodataAddressTitleCase = (val, fallback = '-') => {
	return formatTitleCaseTokens(val, fallback, {
		lowercaseParticles: CONNECTOR_LOWERCASE_WORDS,
		uppercaseTokens: ADDRESS_UPPERCASE_TOKENS,
		preserveMap: ADDRESS_PRESERVE_MAP,
		preserveAcronymPrefix: true,
	});
};

/**
 * Memformat pekerjaan orang tua/wali ke Title Case sambil menjaga akronim profesi (PNS, TNI, POLRI, dll.).
 */
export const formatBiodataJobTitleCase = (val, fallback = '-') => {
	return formatTitleCaseTokens(val, fallback, {
		lowercaseParticles: CONNECTOR_LOWERCASE_WORDS,
		uppercaseTokens: JOB_UPPERCASE_TOKENS,
	});
};

/**
 * Memformat Sekolah Asal ke HURUF KAPITAL SEMUA sesuai master data Dapodik/Ijazah (Opsi B).
 */
export const formatSekolahAsalUppercase = (val, fallback = '-') => {
	const clean = String(val ?? '').trim().replace(/\s+/g, ' ');
	if (!clean || clean === '-') return fallback;
	return clean.toUpperCase();
};

/**
 * Memformat kode kelas diterima (mis. VII.A, VIII.B) ke HURUF KAPITAL SEMUA.
 */
export const formatKelasDiterimaUppercase = (val, fallback = '-') => {
	const clean = String(val ?? '').trim().replace(/\s+/g, ' ');
	if (!clean || clean === '-') return fallback;
	return clean.toUpperCase();
};

/**
 * Menyeragamkan seluruh 17 poin biodata siswa untuk pratinjau cetak dan ekspor PDF.
 */
export const resolveStudentBiodataDisplay = (siswa = {}) => {
	const s = siswa || {};
	const tempatLahir = formatBiodataTextTitleCase(s.tempat_lahir, '');
	const tanggalLahir = formatDateIndo(s.tanggal_lahir);

	return {
		namaLengkap: formatStudentNameTitleCase(s.nama_lengkap),
		nisNisn: `${s.nis || '-'} / ${s.nisn || '-'}`,
		ttl: formatBirthPlaceDate(tempatLahir, tanggalLahir),
		jenisKelamin: formatGenderIndo(s.jenis_kelamin),
		agama: formatBiodataTextTitleCase(s.agama || 'Islam'),
		statusDalamKeluarga: formatBiodataTextTitleCase(s.status_dalam_keluarga || 'Anak Kandung'),
		anakKe: s.anak_ke || '-',
		alamat: formatBiodataAddressTitleCase(s.alamat),
		teleponSiswa: formatStudentPhone(s),
		sekolahAsal: formatSekolahAsalUppercase(s.sekolah_asal),
		diterimaDiKelas: formatKelasDiterimaUppercase(s.diterima_di_kelas),
		diterimaPadaTanggal: formatDateIndo(s.diterima_pada_tanggal) || '-',
		namaAyah: formatPersonNameTitleCase(s.nama_ayah),
		namaIbu: formatPersonNameTitleCase(s.nama_ibu),
		alamatOrangTua: formatBiodataAddressTitleCase(s.alamat_orang_tua || s.alamat),
		teleponOrangTua: s.telepon_orang_tua || '-',
		pekerjaanAyah: formatBiodataJobTitleCase(s.pekerjaan_ayah),
		pekerjaanIbu: formatBiodataJobTitleCase(s.pekerjaan_ibu),
		namaWali: formatStudentWali(s),
		alamatWali: formatBiodataAddressTitleCase(s.alamat_wali),
		teleponWali: s.telepon_wali || '-',
		pekerjaanWali: formatBiodataJobTitleCase(s.pekerjaan_wali),
	};
};

export const getTingkatKelas = (namaKelas = '') => {
	return extractTingkat(String(namaKelas || ''));
};

export const getDefaultSheetByKelas = (namaKelas = '') => {
	const tingkat = getTingkatKelas(namaKelas);
	return tingkat === 9 ? '9A' : '7B_8A';
};

const SHEET_TITLE_PREFIX = {
	semua: 'E-Rapor',
	cover: 'Cover E-Rapor',
	sekolah: 'Identitas Sekolah E-Rapor',
	biodata: 'Biodata E-Rapor',
	semester: 'Nilai Semester E-Rapor',
	nilai: 'Lembar Nilai E-Rapor',
	ekskul: 'Penutup E-Rapor',
};

function sanitizeFileSegment(val, fallback = 'Data') {
	const cleaned = String(val || '')
		.trim()
		.replace(/[^a-zA-Z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
	return cleaned || fallback;
}

/**
 * Menyusun judul dokumen rapor yang fleksibel untuk `document.title` (Save as PDF browser)
 * maupun metadata Title PDF:
 * - Cetak 1 siswa: "E-Rapor Ahmad Siswa - VII.A - Semester 1 (2026-2027)"
 * - Cetak 1 kelas: "E-Rapor Kelas VII.A - Semester 1 (2026-2027)"
 */
export function buildRaporDocumentTitle({
	bundles = [],
	activeSheet = 'semua',
	semester = 1,
	tahunAjaran = '2026/2027',
	selectedKelas = '',
} = {}) {
	const prefix = SHEET_TITLE_PREFIX[activeSheet] || 'E-Rapor';
	const semNum = Number(semester) === 2 ? 2 : 1;
	const taClean = String(tahunAjaran || '2026/2027')
		.trim()
		.replace(/[/\\]+/g, '-');

	if (!Array.isArray(bundles) || bundles.length === 0) {
		const klsPart = selectedKelas ? ` Kelas ${String(selectedKelas).trim()}` : '';
		return `${prefix}${klsPart} - Semester ${semNum} (${taClean})`;
	}

	const kelasName = String(bundles[0]?.kelas?.nama_kelas || selectedKelas || 'Kelas').trim();
	if (bundles.length === 1) {
		const siswaName = String(bundles[0]?.siswa?.nama_lengkap || 'Siswa').trim();
		return `${prefix} ${siswaName} - ${kelasName} - Semester ${semNum} (${taClean})`;
	}

	return `${prefix} Kelas ${kelasName} - Semester ${semNum} (${taClean})`;
}

/**
 * Menyusun nama file `.pdf` yang aman & fleksibel untuk unduhan jsPDF:
 * - Cetak 1 siswa: "ERapor_Ahmad_Siswa_VII_A_Semester_1_2026-2027.pdf"
 * - Cetak 1 kelas: "ERapor_Kelas_VII_A_Semester_1_2026-2027.pdf"
 */
export function buildRaporPdfFilename({
	bundles = [],
	activeSheet = 'semua',
	semester = 1,
	tahunAjaran = '2026/2027',
	selectedKelas = '',
} = {}) {
	const prefix = sanitizeFileSegment(SHEET_TITLE_PREFIX[activeSheet] || 'ERapor', 'ERapor').replace('E_Rapor', 'ERapor');
	const semNum = Number(semester) === 2 ? 2 : 1;
	const taSlug = String(tahunAjaran || '2026/2027')
		.replace(/[^\d]+/g, '-')
		.replace(/^-|-$/g, '');

	if (!Array.isArray(bundles) || bundles.length === 0) {
		const klsPart = selectedKelas ? `_Kelas_${sanitizeFileSegment(selectedKelas, 'Kelas')}` : '';
		return `${prefix}${klsPart}_Semester_${semNum}_${taSlug}.pdf`;
	}

	const kelasSlug = sanitizeFileSegment(bundles[0]?.kelas?.nama_kelas || selectedKelas, 'Kelas');
	if (bundles.length === 1) {
		const siswaSlug = sanitizeFileSegment(bundles[0]?.siswa?.nama_lengkap, 'Siswa');
		return `${prefix}_${siswaSlug}_${kelasSlug}_Semester_${semNum}_${taSlug}.pdf`;
	}

	return `${prefix}_Kelas_${kelasSlug}_Semester_${semNum}_${taSlug}.pdf`;
}

/**
 * Helper terpadu untuk penamaan file ekspor PDF / Excel di seluruh modul E-Rapor
 * agar konsisten mencantumkan konteks (kelas, mapel, siswa, semester, tahun ajaran).
 */
export function buildERaporExportFilename({
	prefix = 'ERapor_Data',
	kelas = '',
	mapel = '',
	siswa = '',
	semester = '',
	tahunAjaran = '',
	ext = 'pdf',
} = {}) {
	const parts = [sanitizeFileSegment(prefix, 'ERapor_Data')];
	if (kelas && String(kelas).trim().toUpperCase() !== 'ALL') {
		parts.push(sanitizeFileSegment(kelas, 'Kelas'));
	}
	if (mapel) {
		parts.push(sanitizeFileSegment(mapel, 'Mapel'));
	}
	if (siswa) {
		parts.push(sanitizeFileSegment(siswa, 'Siswa'));
	}
	if (semester !== '' && semester !== null && semester !== undefined) {
		parts.push(`Semester_${Number(semester) === 2 ? 2 : 1}`);
	}
	if (tahunAjaran) {
		const taSlug = String(tahunAjaran)
			.replace(/[^\d]+/g, '-')
			.replace(/^-|-$/g, '');
		if (taSlug) parts.push(taSlug);
	}
	const cleanExt = String(ext || 'pdf').replace(/^\./, '');
	return `${parts.join('_')}.${cleanExt}`;
}

/**
 * Tahapan auto-fit ukuran font kolom Capaian Kompetensi (dari paling longgar ke paling padat).
 * `cpl` = perkiraan karakter per baris pada kolom capaian (~118mm area cetak A4), `lineMm` = tinggi baris.
 * Dipakai bersama oleh estimator (JS) dan komponen cetak (CSS variable) agar konsisten.
 */
export const RAPOR_FIT_STEPS = [
	{ fs: 9.5, lh: 1.35, py: 5, mapelFs: 9.5, cpl: 68, lineMm: 4.5 },
	{ fs: 9, lh: 1.32, py: 4, mapelFs: 9.5, cpl: 72, lineMm: 4.2 },
	{ fs: 8.5, lh: 1.28, py: 3, mapelFs: 9, cpl: 76, lineMm: 3.85 },
	{ fs: 8, lh: 1.22, py: 2, mapelFs: 9, cpl: 81, lineMm: 3.45 },
	{ fs: 7.5, lh: 1.2, py: 2, mapelFs: 8.5, cpl: 86, lineMm: 3.2 },
	{ fs: 7, lh: 1.18, py: 1, mapelFs: 8, cpl: 92, lineMm: 2.9 },
];

/**
 * Mengestimasi tinggi baris tabel nilai (mm) pada layout A4 portrait untuk tahap font tertentu.
 * Hanya dipakai sebagai perkiraan (keputusan lembar penutup & peringatan); ukuran final ditentukan
 * oleh pengukuran DOM di komponen cetak.
 */
export function estimateSubjectRowHeightMm(subject = {}, stepIndex = 0) {
	const step = RAPOR_FIT_STEPS[Math.min(Math.max(0, stepIndex), RAPOR_FIT_STEPS.length - 1)];
	const nama = String(subject?.nama_mapel || subject?.nama || '').trim();
	const capaian = String(subject?.capaian || '-').trim();

	const capaianLines = capaian
		.split(/\r?\n/)
		.reduce((acc, p) => acc + Math.max(1, Math.ceil(Math.max(1, p.length) / step.cpl)), 0);
	const namaLines = Math.max(1, Math.ceil(Math.max(1, nama.length) / 20));
	const capaianMm = capaianLines * step.lineMm + (step.py * 2) / 3.78 + 0.6;
	const namaMm = namaLines * 4.3 + 2.2;

	return Number(Math.max(capaianMm, namaMm, 8).toFixed(1));
}

/**
 * Mengembalikan indeks tahap font terkecil yang diperkirakan muat dalam `budgetMm` (atau tahap terakhir).
 */
export function estimateFitStep(subjects = [], budgetMm = 186) {
	const list = Array.isArray(subjects) ? subjects : [];
	for (let i = 0; i < RAPOR_FIT_STEPS.length; i++) {
		const total = list.reduce((sum, s) => sum + estimateSubjectRowHeightMm(s, i), 0);
		if (total <= budgetMm) return i;
	}
	return RAPOR_FIT_STEPS.length - 1;
}

/**
 * Tahapan auto-fit Lembar Penutup E-Rapor (Ekskul, Ketidakhadiran, Catatan, Pleno, 3 TTD)
 * dari paling longgar (9.5pt) hingga paling padat (7.5pt) agar tetap muat 1 halaman A4.
 */
export const RAPOR_CLOSING_FIT_STEPS = [
	{
		fs: 9.5,
		lh: 1.38,
		py: 4,
		pyMm: 1.6,
		gapMm: 4.2,
		gapPx: 12,
		signGapMm: 14.5,
		signGapRem: 3.25,
		signSubGapMm: 7.5,
		signMbPx: 12,
		cplName: 26,
		cplSummary: 54,
		cplCatatan: 82,
		lineMm: 4.2,
	},
	{
		fs: 9,
		lh: 1.32,
		py: 3,
		pyMm: 1.3,
		gapMm: 3.4,
		gapPx: 9,
		signGapMm: 13.5,
		signGapRem: 2.9,
		signSubGapMm: 6.5,
		signMbPx: 9,
		cplName: 28,
		cplSummary: 58,
		cplCatatan: 88,
		lineMm: 3.85,
	},
	{
		fs: 8.5,
		lh: 1.26,
		py: 2,
		pyMm: 1.0,
		gapMm: 2.6,
		gapPx: 7,
		signGapMm: 12,
		signGapRem: 2.55,
		signSubGapMm: 5.5,
		signMbPx: 7,
		cplName: 30,
		cplSummary: 63,
		cplCatatan: 94,
		lineMm: 3.5,
	},
	{
		fs: 8,
		lh: 1.22,
		py: 2,
		pyMm: 0.85,
		gapMm: 2.0,
		gapPx: 5,
		signGapMm: 11,
		signGapRem: 2.3,
		signSubGapMm: 4.8,
		signMbPx: 5,
		cplName: 32,
		cplSummary: 68,
		cplCatatan: 100,
		lineMm: 3.25,
	},
	{
		fs: 7.5,
		lh: 1.18,
		py: 1,
		pyMm: 0.7,
		gapMm: 1.6,
		gapPx: 4,
		signGapMm: 10,
		signGapRem: 2.05,
		signSubGapMm: 4.2,
		signMbPx: 4,
		cplName: 35,
		cplSummary: 74,
		cplCatatan: 108,
		lineMm: 2.95,
	},
];

/**
 * Mengestimasi tinggi blok penutup (mm) untuk tahap auto-fit tertentu.
 */
export function estimateClosingHeightForStep(
	{
		ekskuls = [],
		catatan = '',
		semester = 1,
		hasPleno = false,
	} = {},
	stepIndex = 0
) {
	const step =
		RAPOR_CLOSING_FIT_STEPS[
			Math.min(Math.max(0, stepIndex), RAPOR_CLOSING_FIT_STEPS.length - 1)
		];
	const ekskulList =
		Array.isArray(ekskuls) && ekskuls.length > 0
			? ekskuls
			: [{ nama_ekskul: '-', predikat: '-', keterangan: '-' }];

	const ekskulRowsHeight = ekskulList.reduce((sum, ex) => {
		const nama = String(ex?.nama_kegiatan || ex?.nama_ekskul || '-').trim();
		const predText = ex?.predikat && ex.predikat !== '-' ? String(ex.predikat).trim() : '';
		const ketText = ex?.keterangan && ex.keterangan !== '-' ? String(ex.keterangan).trim() : '';
		const summary = predText
			? `${predText}${ketText ? ` — ${ketText}` : ''}`
			: ketText || '-';
		const nameLines = Math.max(1, Math.ceil(Math.max(1, nama.length) / step.cplName));
		const summaryLines = summary
			.split(/\r?\n/)
			.reduce((acc, p) => acc + Math.max(1, Math.ceil(Math.max(1, p.length) / step.cplSummary)), 0);
		const lines = Math.max(nameLines, summaryLines);
		return sum + step.pyMm * 2 + 1.2 + lines * step.lineMm;
	}, 0);
	const ekskulSectionMm = 11.5 + ekskulRowsHeight + step.gapMm;

	const absensiSectionMm = 19 + step.pyMm * 4 + step.gapMm;

	const cleanCatatan = String(catatan || '-').trim() || '-';
	const catatanLines = Math.max(
		1,
		cleanCatatan
			.split(/\r?\n/)
			.reduce((acc, p) => acc + Math.max(1, Math.ceil(Math.max(1, p.length) / step.cplCatatan)), 0)
	);
	const catatanBoxMm = Math.max(
		step.pyMm * 2 + 1.2 + step.lineMm,
		catatanLines * step.lineMm + step.pyMm * 2 + 1.2
	);
	const catatanSectionMm = 5.5 + catatanBoxMm + step.gapMm;

	const plenoSectionMm =
		parseInt(semester, 10) === 2 || hasPleno ? 14 + step.lineMm * 2 + step.gapMm : 0;
	const signatureSectionMm = 20 + step.signGapMm * 2 + step.signSubGapMm;

	return Math.round(
		ekskulSectionMm + absensiSectionMm + catatanSectionMm + plenoSectionMm + signatureSectionMm
	);
}

/**
 * Memilih tahap auto-fit Lembar Penutup terkecil (stepIndex 0..N-1) yang muat dalam budgetMm.
 */
export function selectClosingFitStep(closingContext = {}, budgetMm = 242) {
	for (let i = 0; i < RAPOR_CLOSING_FIT_STEPS.length; i++) {
		const est = estimateClosingHeightForStep(closingContext, i);
		if (est <= budgetMm) {
			return {
				stepIndex: i,
				step: RAPOR_CLOSING_FIT_STEPS[i],
				estimatedHeightMm: est,
				fits: true,
			};
		}
	}
	const lastIdx = RAPOR_CLOSING_FIT_STEPS.length - 1;
	return {
		stepIndex: lastIdx,
		step: RAPOR_CLOSING_FIT_STEPS[lastIdx],
		estimatedHeightMm: estimateClosingHeightForStep(closingContext, lastIdx),
		fits: false,
	};
}

/**
 * Mengestimasi tinggi blok penutup (Ekskul + Ketidakhadiran + Catatan + Pleno Sem 2 + 3 Tanda Tangan) dalam mm.
 */
export function estimateClosingBlockHeightMm({
	ekskuls = [],
	catatan = '',
	semester = 1,
	hasPleno = false,
} = {}) {
	return estimateClosingHeightForStep({ ekskuls, catatan, semester, hasPleno }, 0);
}

/**
 * Menghitung tinggi minimum proporsional per baris mapel (px) agar tabel maks. 6 mapel
 * terlihat seimbang pada kertas A4 tanpa mendorong tanda tangan Wali Kelas keluar halaman.
 */
export function computeBalancedRowHeightPx(subjects = [], { compact = false } = {}) {
	if (!Array.isArray(subjects) || subjects.length === 0 || compact) return null;

	let totalChars = 0;
	let maxChars = 0;
	subjects.forEach((s) => {
		const len = String(s?.capaian || '-').trim().length;
		totalChars += len;
		if (len > maxChars) maxChars = len;
	});

	if (maxChars > 240 || totalChars > 950) {
		return null;
	}

	const count = subjects.length;
	if (maxChars > 160 || totalChars > 650) {
		return Math.min(78, Math.max(58, Math.floor(390 / count)));
	}

	// 6 mapel x ~82px = ~492px (~130mm) -> menyisakan buffer luas untuk Header + TTD Wali di A4 (279mm)
	return Math.min(104, Math.max(72, Math.floor(492 / count)));
}

/**
 * Memecah daftar mata pelajaran menjadi TEPAT `maxPerPage` (default 6) mapel per lembar A4.
 * Deskripsi yang padat tidak lagi memindah mapel ke lembar berikutnya; kepadatan ditangani oleh
 * auto-fit ukuran font di komponen cetak. Fungsi ini juga menentukan apakah blok penutup muat
 * di lembar terakhir atau harus dipisah ke lembar penutup tersendiri.
 */
export function paginateRaporSubjects(
	mapelScores = [],
	{
		maxPerPage = 6,
		firstPageBudgetMm = 186,
		nextPageBudgetMm = 210,
		closingContext = null,
	} = {}
) {
	const items = Array.isArray(mapelScores) ? mapelScores : [];
	const safeMaxPerPage = Number.isFinite(maxPerPage) && maxPerPage > 0 ? Math.floor(maxPerPage) : 6;

	if (items.length === 0) {
		return {
			subjectPages: [{ items: [], startNumber: 1, pageIndex: 0, usedHeightMm: 0, remainingHeightMm: firstPageBudgetMm }],
			splitClosingToNewPage: closingContext
				? estimateClosingBlockHeightMm(closingContext) > firstPageBudgetMm
				: true,
		};
	}

	const pages = [];
	let currentItems = [];
	let currentHeight = 0;
	let currentBudget = firstPageBudgetMm;

	items.forEach((item) => {
		// Tinggi dihitung pada tahap font longgar (9.5pt) hanya untuk keputusan lembar penutup.
		const rowHeight = estimateSubjectRowHeightMm(item, 0);

		if (currentItems.length >= safeMaxPerPage) {
			pages.push({
				items: currentItems,
				pageIndex: pages.length,
				usedHeightMm: Number(currentHeight.toFixed(1)),
				remainingHeightMm: Number(Math.max(0, currentBudget - currentHeight).toFixed(1)),
			});
			currentItems = [];
			currentHeight = 0;
			currentBudget = nextPageBudgetMm;
		}

		currentItems.push(item);
		currentHeight += rowHeight;
	});

	if (currentItems.length > 0) {
		pages.push({
			items: currentItems,
			pageIndex: pages.length,
			usedHeightMm: Number(currentHeight.toFixed(1)),
			remainingHeightMm: Number(Math.max(0, currentBudget - currentHeight).toFixed(1)),
		});
	}

	// Hitung nomor urut awal tiap halaman
	let runningNo = 1;
	const subjectPages = pages.map((page) => {
		const enriched = { ...page, startNumber: runningNo };
		runningNo += page.items.length;
		return enriched;
	});

	const lastPage = subjectPages[subjectPages.length - 1];
	const closingNeededMm = closingContext ? estimateClosingBlockHeightMm(closingContext) + 10 : 130;
	const splitClosingToNewPage =
		lastPage.items.length >= 4 || lastPage.remainingHeightMm < closingNeededMm;

	return {
		subjectPages,
		splitClosingToNewPage,
	};
}

export const RAPOR_PAPER_MODES = {
	NATIVE_216X300: '216x300',
	A4_ON_216X300: 'a4_216',
};

export const DEFAULT_A4_OFFSET_X_MM = 3;
export const DEFAULT_A4_OFFSET_Y_MM = 1.5;

function clampNumber(val, min, max, fallback) {
	const num = Number(val);
	if (!Number.isFinite(num)) return fallback;
	return Math.min(max, Math.max(min, Math.round(num * 2) / 2));
}

function makePaddingBox(top, right, bottom, left) {
	return {
		top: Number(top.toFixed(1)),
		right: Number(right.toFixed(1)),
		bottom: Number(bottom.toFixed(1)),
		left: Number(left.toFixed(1)),
	};
}

export function formatCssPaddingMm(box) {
	if (!box) return '11mm 13mm';
	if (box.top === box.bottom && box.left === box.right) {
		return `${box.top}mm ${box.left}mm`;
	}
	return `${box.top}mm ${box.right}mm ${box.bottom}mm ${box.left}mm`;
}

/**
 * Menghitung geometri halaman cetak rapor untuk dua skenario:
 * - `'216x300'` (bawaan): Kertas fisik 216 x 300 mm dengan margin simetris.
 * - `'a4_216'` (Kompensasi A4): Saat driver printer guru hanya memiliki ukuran A4 (210 x 297 mm)
 *   dan mencetak pada kertas rapor fisik 216 x 300 mm (rata kiri, sisa 6 mm di kanan & 3 mm di bawah).
 *   Offset default (+3 mm kanan, +1.5 mm bawah) menggeser seluruh konten tepat ke tengah kertas fisik.
 */
export function resolveRaporPageGeometry({
	paperMode = RAPOR_PAPER_MODES.NATIVE_216X300,
	offsetXMm = DEFAULT_A4_OFFSET_X_MM,
	offsetYMm = DEFAULT_A4_OFFSET_Y_MM,
} = {}) {
	const isA4Compensation = paperMode === RAPOR_PAPER_MODES.A4_ON_216X300;
	if (!isA4Compensation) {
		return {
			paperMode: RAPOR_PAPER_MODES.NATIVE_216X300,
			isA4Compensation: false,
			pageWidthMm: 216,
			pageHeightMm: 300,
			offsetXMm: 0,
			offsetYMm: 0,
			stdPad: makePaddingBox(11, 13, 11, 13),
			coverPad: makePaddingBox(20, 15, 16, 15),
			fixedPreviewPad: makePaddingBox(9, 11, 14, 11),
			fixedPrintPad: makePaddingBox(9, 11, 10, 11),
			coverPrintMinHeightMm: 290,
		};
	}

	const ox = clampNumber(offsetXMm, -4, 6, DEFAULT_A4_OFFSET_X_MM);
	const oy = clampNumber(offsetYMm, -3, 5, DEFAULT_A4_OFFSET_Y_MM);

	return {
		paperMode: RAPOR_PAPER_MODES.A4_ON_216X300,
		isA4Compensation: true,
		pageWidthMm: 210,
		pageHeightMm: 297,
		offsetXMm: ox,
		offsetYMm: oy,
		stdPad: makePaddingBox(11 + oy, 13 - ox, 11 - oy, 13 + ox),
		coverPad: makePaddingBox(20 + oy, 15 - ox, 16 - oy, 15 + ox),
		fixedPreviewPad: makePaddingBox(9 + oy, 11 - ox, 14 - oy, 11 + ox),
		fixedPrintPad: makePaddingBox(9 + oy, 11 - ox, 10 - oy, 11 + ox),
		coverPrintMinHeightMm: 287,
	};
}

export const DEFAULT_RAPOR_COVER_MINISTRY = 'KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH';

/**
 * Mengembalikan nama Kementerian resmi untuk footer Cover Rapor (di atas "REPUBLIK INDONESIA").
 * Field `profil.kementerian` dipakai untuk nama yayasan/lembaga kop surat sekolah swasta
 * (mis. "YAYASAN AL-ISHLAH KUALA GADING"), sedangkan `profil.kementerian_rapor` menyimpan
 * nama kementerian resmi untuk Cover Rapor secara terpisah.
 * @param {string|Object} schoolOrRaw
 * @param {string} [legacyKementerian]
 * @returns {string}
 */
export function resolveRaporCoverMinistry(schoolOrRaw, legacyKementerian) {
	if (schoolOrRaw && typeof schoolOrRaw === 'object') {
		const explicit = String(schoolOrRaw.kementerian_rapor || '').trim();
		if (explicit) return explicit.toUpperCase();
		const legacy = String(schoolOrRaw.kementerian || '').trim();
		return /^kementerian\b/i.test(legacy) ? legacy.toUpperCase() : DEFAULT_RAPOR_COVER_MINISTRY;
	}
	if (legacyKementerian !== undefined) {
		const explicit = String(schoolOrRaw || '').trim();
		if (explicit) return explicit.toUpperCase();
		const legacy = String(legacyKementerian || '').trim();
		return /^kementerian\b/i.test(legacy) ? legacy.toUpperCase() : DEFAULT_RAPOR_COVER_MINISTRY;
	}
	const cleaned = String(schoolOrRaw || '').trim();
	if (/^kementerian\b/i.test(cleaned)) {
		return cleaned.toUpperCase();
	}
	return DEFAULT_RAPOR_COVER_MINISTRY;
}

const SIMULATION_SUBJECT_NAMES = [
	'Pendidikan Agama dan Budi Pekerti',
	'Pendidikan Pancasila',
	'Bahasa Indonesia',
	'Matematika',
	'Ilmu Pengetahuan Alam (IPA)',
	'Ilmu Pengetahuan Sosial (IPS)',
	'Bahasa Inggris',
	'Pendidikan Jasmani, Olahraga, dan Kesehatan',
	'Informatika',
	'Seni Budaya dan Prakarya',
	'Bahasa Arab',
	'Tahfidz Al-Qur\'an',
	'Muatan Lokal Daerah',
];

function makeSimSubject(index, nilai, capaian) {
	const name = SIMULATION_SUBJECT_NAMES[index] || `Mata Pelajaran Simulasi ${index + 1}`;
	return {
		id: `SIM-MP-${index + 1}`,
		mapel_id: `SIM-MP-${index + 1}`,
		no: index + 1,
		nama: name,
		nama_mapel: name,
		kelompok: index < 7 ? 'A' : 'B',
		nilai,
		nilai_akhir: nilai,
		capaian,
	};
}

/**
 * Menghasilkan dataset simulasi in-memory (tanpa menyentuh database Supabase)
 * berisi 5 skenario panjang deskripsi capaian kompetensi untuk menguji batas tata letak A4.
 */
export function buildRaporSimulationBundle({
	tahunAjaran = '2026/2027',
	semester = 1,
	baseSekolah = null,
} = {}) {
	const semNum = Number(semester) === 2 ? 2 : 1;
	const semesterLabel = semNum === 1 ? '1 (Ganjil)' : '2 (Genap)';
	const sekolah = {
		nama_sekolah: baseSekolah?.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH',
		npsn: baseSekolah?.npsn || '69953165',
		nis_nss_nds: baseSekolah?.nis_nss_nds || '-',
		alamat:
			baseSekolah?.alamat ||
			'Jl. Perintis Desa Kuala Gading, Kec. Batang Cenaku, Kab. Indragiri Hulu, Riau',
		kementerian: baseSekolah?.kementerian || DEFAULT_RAPOR_COVER_MINISTRY,
		kementerian_rapor: baseSekolah?.kementerian_rapor || DEFAULT_RAPOR_COVER_MINISTRY,
		tempat_rapor: baseSekolah?.tempat_rapor || 'Kuala Gading',
		tanggal_rapor: baseSekolah?.tanggal_rapor || (semNum === 1 ? '20 Desember 2026' : '20 Juni 2027'),
		is_titimangsa_official: Boolean(baseSekolah?.is_titimangsa_official),
		nama_kepsek: baseSekolah?.nama_kepsek || 'Kepala Sekolah (Simulasi)',
		nip_kepsek: baseSekolah?.nip_kepsek || '-',
		logo_kiri: baseSekolah?.logo_kiri || '',
	};

	const simKelas = {
		nama_kelas: 'VII.SIMULASI',
		fase: 'D',
		wali_nama: 'Guru Wali Simulasi, S.Pd',
		wali_nip: '198901012020121001',
	};

	const buildStudentMeta = (id, nama, nis) => ({
		id,
		nama_lengkap: nama,
		nis,
		nisn: `0099${nis}`,
		kelas: simKelas.nama_kelas,
		tempat_lahir: 'Indragiri Hulu',
		tanggal_lahir: '2013-05-14',
		jenis_kelamin: 'L',
		agama: 'Islam',
		status_dalam_keluarga: 'Anak Kandung',
		anak_ke: '1',
		alamat: 'Desa Kuala Gading, Kec. Batang Cenaku',
		no_hp: '081200000000',
		nama_ayah: 'Orang Tua Simulasi',
		nama_ibu: 'Ibu Simulasi',
		pekerjaan_ayah: 'Wiraswasta',
		pekerjaan_ibu: 'Ibu Rumah Tangga',
		diterima_di_kelas: 'VII.A',
		diterima_pada_tanggal: '2026-07-13',
	});

	// 1. Skenario Pas / Pendek (10 mapel, ~85-115 karakter)
	const studentPas = {
		siswa: buildStudentMeta('SIM-1', '1. Simulasi Pas / Pendek (10 Mapel)', '9001'),
		kelas: simKelas,
		mapel_scores: Array.from({ length: 10 }, (_, idx) =>
			makeSimSubject(
				idx,
				84 + (idx % 7),
				'Menunjukkan penguasaan yang baik dalam memahami konsep dasar materi dan menerapkannya pada latihan terstruktur di kelas.'
			)
		),
		ekstrakurikuler: [
			{
				nama_kegiatan: 'Pramuka',
				predikat: 'Baik',
				keterangan: 'Aktif mengikuti kegiatan kepramukaan mingguan dengan disiplin.',
			},
		],
		ketidakhadiran: {
			sakit: 1,
			izin: 0,
			tanpa_keterangan: 0,
			catatan_wali_kelas: 'Pertahankan semangat belajar dan kedisiplinan yang sudah baik.',
		},
		pleno_keputusan: semNum === 2 ? { keputusan: 'Naik ke kelas VIII', catatan: '' } : null,
	};

	// 2. Skenario Sedang–Padat (12 mapel, ~190-245 karakter)
	const studentPadat = {
		siswa: buildStudentMeta('SIM-2', '2. Simulasi Sedang-Padat (12 Mapel)', '9002'),
		kelas: simKelas,
		mapel_scores: Array.from({ length: 12 }, (_, idx) =>
			makeSimSubject(
				idx,
				80 + (idx % 10),
				'Menunjukkan penguasaan yang sangat baik dalam menganalisis teks bacaan, menyusun argumen logis, serta menyelesaikan soal pemecahan masalah secara mandiri.\nPerlu peningkatan dalam mempresentasikan hasil proyek kelompok dengan runtut dan percaya diri.'
			)
		),
		ekstrakurikuler: [
			{
				nama_kegiatan: 'Pramuka',
				predikat: 'Sangat Baik',
				keterangan: 'Menunjukkan kepemimpinan yang baik saat latihan regu dan kegiatan perkemahan.',
			},
			{
				nama_kegiatan: 'Palang Merah Remaja (PMR)',
				predikat: 'Baik',
				keterangan: 'Terampil mempraktikkan pertolongan pertama dasar di lingkungan sekolah.',
			},
		],
		ketidakhadiran: {
			sakit: 2,
			izin: 1,
			tanpa_keterangan: 0,
			catatan_wali_kelas:
				'Ananda menunjukkan perkembangan akademik yang konsisten di seluruh mata pelajaran. Terus tingkatkan keaktifan saat berdiskusi kelompok.',
		},
		pleno_keputusan: semNum === 2 ? { keputusan: 'Naik ke kelas VIII', catatan: '' } : null,
	};

	// 3. Skenario Sangat Panjang / Maksimal (13 mapel, ~480-500 karakter murni narasi capaian 2 baris)
	const longParagraph =
		'Menunjukkan penguasaan yang sangat baik dalam mengidentifikasi gagasan utama, menelaah struktur kebahasaan teks eksposisi serta argumentasi, menyusun kerangka karangan ilmiah sederhana berbasis observasi lapangan, dan mengolah data pendukung secara sistematis.\nPerlu peningkatan dalam menyunting ejaan sesuai kaidah EYD V, menggunakan tanda baca kutipan langsung secara konsisten, serta mengomunikasikan kesimpulan proyek secara lisan di depan kelas dengan intonasi yang terstruktur.';

	const studentEkstrem = {
		siswa: buildStudentMeta('SIM-3', '3. Simulasi Sangat Panjang (13 Mapel)', '9003'),
		kelas: simKelas,
		mapel_scores: Array.from({ length: 13 }, (_, idx) =>
			makeSimSubject(idx, 76 + (idx % 12), longParagraph)
		),
		ekstrakurikuler: [
			{
				nama_kegiatan: 'Pramuka',
				predikat: 'Sangat Baik',
				keterangan:
					'Sangat aktif berpartisipasi dalam seluruh agenda latihan rutin, penjelajahan, tali-temali, serta mampu membimbing rekan satu regu dengan tanggung jawab tinggi.',
			},
			{
				nama_kegiatan: 'Karya Ilmiah Remaja (KIR)',
				predikat: 'Baik',
				keterangan:
					'Mampu merancang proposal eksperimen sederhana dan mendokumentasikan hasil pengamatan secara rapi bersama tim.',
			},
		],
		ketidakhadiran: {
			sakit: 3,
			izin: 2,
			tanpa_keterangan: 1,
			catatan_wali_kelas:
				'Ananda memiliki potensi akademik yang sangat baik dan ketekunan tinggi dalam menyelesaikan tugas proyek. Ke depannya diharapkan dapat mengatur jadwal istirahat serta kehadiran lebih teratur agar tidak tertinggal materi praktikum maupun diskusi kelas.',
		},
		pleno_keputusan:
			semNum === 2
				? {
						keputusan: 'Naik ke kelas VIII',
						catatan: 'Tingkatkan kehadiran pada jam pelajaran pagi.',
				  }
				: null,
	};

	// 4. Skenario 3 Mapel dengan Deskripsi Campuran (Cek Penyatuan Penutup di Halaman Terakhir)
	const studentFewLong = {
		siswa: buildStudentMeta('SIM-4', '4. Simulasi 3 Mapel + Penutup Inline', '9004'),
		kelas: simKelas,
		mapel_scores: [
			makeSimSubject(
				0,
				91,
				'Menunjukkan penguasaan yang sangat baik dalam memahami nilai-nilai akhlak mulia, membaca ayat pilihan dengan tartil sesuai kaidah tajwid, serta mengamalkan adab sehari-hari di sekolah.'
			),
			makeSimSubject(
				3,
				82,
				longParagraph
			),
			makeSimSubject(
				4,
				88,
				'Menunjukkan penguasaan yang baik dalam merancang percobaan sederhana perubahan wujud zat dan menyimpulkan hasil pengamatan.'
			),
		],
		ekstrakurikuler: [
			{
				nama_kegiatan: 'Pramuka',
				predikat: 'Baik',
				keterangan: 'Mengikuti kegiatan pramuka dengan tertib dan antusias.',
			},
		],
		ketidakhadiran: {
			sakit: 0,
			izin: 1,
			tanpa_keterangan: 0,
			catatan_wali_kelas: 'Belajar sudah baik, tetap konsisten.',
		},
		pleno_keputusan: semNum === 2 ? { keputusan: 'Naik ke kelas VIII', catatan: '' } : null,
	};

	// 5. Skenario Data Kosong (-)
	const studentEmpty = {
		siswa: buildStudentMeta('SIM-5', '5. Simulasi Nilai Kosong (-)', '9005'),
		kelas: simKelas,
		mapel_scores: Array.from({ length: 12 }, (_, idx) => makeSimSubject(idx, '-', '-')),
		ekstrakurikuler: [
			{
				nama_kegiatan: 'Pramuka',
				predikat: '-',
				keterangan: '-',
			},
		],
		ketidakhadiran: {
			sakit: 0,
			izin: 0,
			tanpa_keterangan: 0,
			catatan_wali_kelas: '',
		},
		pleno_keputusan: null,
	};

	return {
		is_simulation: true,
		tahun_ajaran: tahunAjaran,
		semester: semNum,
		semester_label: semesterLabel,
		total_siswa: 5,
		sekolah,
		students: [studentPas, studentPadat, studentEkstrem, studentFewLong, studentEmpty],
	};
}
