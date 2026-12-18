/**
 * Konstanta warna & helper metadata bersama untuk generator Piagam Penghargaan (PDF & Print Browser).
 */

import { DEFAULT_PROFIL_SEKOLAH } from './pdfKopSurat';

export const PIAGAM_COLORS = {
	ivory: [255, 252, 245],
	emeraldDark: [6, 78, 59],
	emerald: [6, 95, 70],
	gold: [197, 155, 39],
	goldBright: [212, 175, 55],
	goldDeep: [154, 107, 22],
	goldAmber: [180, 83, 9],
	goldCream: [254, 243, 199],
	goldSoft: [253, 230, 138],
	// Warna hasil blending langsung di atas ivory [255, 252, 245] agar tampil konsisten
	zellijSubtle: [250, 244, 233],
	sideAccent: [229, 208, 152],
	plaqueInner: [142, 176, 141],
	slateDark: [15, 23, 42],
	slateBody: [51, 65, 85],
	slateMuted: [100, 116, 139],
	slateMedium: [71, 85, 105],
	slateLine: [148, 163, 184],
};

/**
 * Menentukan palet warna segel medali berdasarkan peringkat juara:
 * - Peringkat 2 (JUARA II / 2 / UMUM II / HARAPAN II): Perak (Silver)
 * - Peringkat 3 (JUARA III / 3 / UMUM III / HARAPAN III): Perunggu (Bronze)
 * - Peringkat 1 / Umum / Lainnya: Emas (Gold)
 * @param {string} juaraLabel
 * @returns {{ tier: 'gold'|'silver'|'bronze', outer: number[], stroke: number[], inner: number[], crest: number[], ribbonLeft: number[], ribbonRight: number[] }}
 */
export function resolveSealPalette(juaraLabel = '') {
	const upper = String(juaraLabel || '').toUpperCase();
	if (/\b(?:JUARA(?:\s+(?:UMUM|PARALEL))?|HARAPAN)\s*(?:III|3)\b/.test(upper)) {
		return {
			tier: 'bronze',
			outer: [205, 127, 50],
			stroke: [146, 64, 14],
			inner: [67, 36, 16],
			crest: [254, 243, 199],
			ribbonLeft: [120, 53, 15],
			ribbonRight: [146, 64, 14],
		};
	}
	if (/\b(?:JUARA(?:\s+(?:UMUM|PARALEL))?|HARAPAN)\s*(?:II|2)\b/.test(upper)) {
		return {
			tier: 'silver',
			outer: [203, 213, 225],
			stroke: [100, 116, 139],
			inner: [30, 41, 59],
			crest: [248, 250, 252],
			ribbonLeft: [51, 65, 85],
			ribbonRight: [71, 85, 105],
		};
	}
	return {
		tier: 'gold',
		outer: [212, 175, 55],
		stroke: [154, 107, 22],
		inner: [6, 78, 59],
		crest: [253, 230, 138],
		ribbonLeft: [6, 78, 59],
		ribbonRight: [6, 95, 70],
	};
}

/**
 * Menormalkan nomor identitas pegawai/guru (NIP/NIY/NPY/NUPTK/NRG) tanpa memaksakan awalan NIP.
 * @param {string} rawId
 * @param {string} defaultPrefix
 * @returns {string}
 */
export function formatIdentityNumber(rawId, defaultPrefix = 'NIP.') {
	const cleaned = String(rawId ?? '').trim();
	if (!cleaned || cleaned === '-') return '';
	if (/^(NIP|NIY|NPY|NUPTK|NRG)\b/i.test(cleaned)) {
		return cleaned;
	}
	return `${defaultPrefix} ${cleaned}`;
}

/**
 * Menyelesaikan seluruh metadata piagam & penanda tangan secara konsisten untuk Semester 1 maupun 2.
 * @param {Object} data
 * @returns {Object}
 */
export function resolvePiagamMeta(data = {}) {
	const rawProfile = data.schoolProfile || {};
	const school = {
		...DEFAULT_PROFIL_SEKOLAH,
		...rawProfile,
		akreditasi: (rawProfile.akreditasi && String(rawProfile.akreditasi).trim()) || 'B',
	};
	const siswa = data.siswa || {};
	const juaraLabel = String(data.juaraLabel || 'JUARA KELAS').toUpperCase();
	const rawKategori = String(data.kategori || 'Hasil Belajar Akademik');
	const kategoriLabel = rawKategori.replace(/\s*\(E-Rapor\)\s*/gi, '').trim() || 'Hasil Belajar Akademik';
	const kelas = data.kelas || siswa.kelas || '-';
	const tahunAjar = data.tahunAjaran || '2026/2027';
	const semester = String(data.semester ?? '1');

	const yearParts = String(tahunAjar)
		.split('/')
		.map((x) => parseInt(x.trim(), 10))
		.filter((n) => !Number.isNaN(n));
	const y1 = yearParts[0] || new Date().getFullYear();
	const y2 = yearParts[1] || y1 + 1;
	const defaultTanggal = semester === '2' ? `26 Juni ${y2}` : `20 Desember ${y1}`;
	const configuredTanggal =
		semester === '2'
			? school.tanggal_rapor_genap || school.tanggal_rapor
			: school.tanggal_rapor_ganjil || school.tanggal_rapor;

	const nomorPiagam = data.nomorPiagam || `421.3/SMPIT/TBI4/PP-RAPOR/${semester}/${tahunAjar.replace('/', '-')}`;
	const tanggalPiagam =
		(data.tanggalPiagam && String(data.tanggalPiagam).trim()) ||
		(configuredTanggal && String(configuredTanggal).trim()) ||
		defaultTanggal;
	const tempatPiagam =
		(school.tempat_rapor && String(school.tempat_rapor).trim()) ||
		(data.tempatPiagam && String(data.tempatPiagam).trim()) ||
		'Kuala Gading';
	const namaKepsek = (school.nama_kepsek && String(school.nama_kepsek).trim()) || 'Kepala Sekolah';
	const nipKepsek = formatIdentityNumber(school.nip_kepsek);
	const waliKelasName = data.waliKelasName || siswa.wali_kelas || '';
	const waliKelasNip = data.waliKelasNip || siswa.nip_wali || '';

	const isPiagamUmum = juaraLabel.includes('UMUM') || juaraLabel.includes('PARALEL');
	const rawWakaName = String(data.wakaKurikulumName || school.nama_waka_kurikulum || '').trim();
	const effectiveWakaName = rawWakaName && rawWakaName.toLowerCase() !== 'waka kurikulum' ? rawWakaName : '';
	const leftTitle = isPiagamUmum ? 'Waka Kurikulum,' : 'Wali Kelas,';
	const leftName = isPiagamUmum
		? effectiveWakaName || '( ........................................ )'
		: waliKelasName || '( ........................................ )';
	const leftId = isPiagamUmum
		? formatIdentityNumber(data.wakaKurikulumNip || school.nip_waka_kurikulum || '')
		: formatIdentityNumber(waliKelasNip);

	return {
		school,
		siswa,
		juaraLabel,
		kategoriLabel,
		kelas,
		tahunAjar,
		semester,
		nomorPiagam,
		tanggalPiagam,
		tempatPiagam,
		namaKepsek,
		nipKepsek,
		waliKelasName,
		waliKelasNip,
		leftTitle,
		leftName,
		leftId,
	};
}
