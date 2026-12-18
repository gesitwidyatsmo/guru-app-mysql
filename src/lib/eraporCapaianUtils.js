/**
 * Helper terpusat untuk normalisasi deskripsi Tujuan Pembelajaran (TP)
 * dan generator narasi capaian kompetensi Kurikulum Merdeka.
 */

export function lowercaseFirstPreservingTerms(text = '') {
	const clean = String(text || '').trim();
	if (!clean) return '';
	const firstWord = clean.split(' ')[0];
	const lettersOnly = firstWord.replace(/[^a-zA-Z0-9-]/g, '');
	const isSpecial =
		/^(al-|al\b|allah|qur|hadits|pabp|ipa|ips|mtk|ppkn|pjok|bmr|bmk|tik|it)/i.test(firstWord) ||
		(lettersOnly.length > 1 && lettersOnly === lettersOnly.toUpperCase() && /[A-Z]/.test(lettersOnly));

	if (isSpecial) return clean;
	return clean.charAt(0).toLowerCase() + clean.slice(1);
}

export function cleanTpDeskripsi(text = '') {
	if (!text) return '';
	let clean = String(text).trim();

	// 1. Hilangkan penomoran daftar di awal jika ada spasi pemisah (misal: "1. ", "a) ", "• ", "- ")
	clean = clean.replace(/^(?:\d{1,3}|[a-zA-Z])[\.\)]\s+|^[•\-\*]\s+/, '');

	// 2. Hilangkan awalan subjek + predikat klise penulisan RPP/Modul Ajar
	const patterns = [
		/^(peserta\s+didik|siswa|santri|murid|ananda)\s+(mampu|dapat|bisa|terampil|memiliki\s+kemampuan\s+untuk)\s+/i,
		/^(peserta\s+didik|siswa|santri|murid|ananda)\s+/i,
		/^(mampu|dapat|bisa|terampil\s+dalam)\s+/i,
		/^(dalam\s+hal|dalam)\s+/i,
	];

	for (const pattern of patterns) {
		clean = clean.replace(pattern, '').trim();
	}

	// 3. Pastikan huruf pertama bukan kapital kecuali singkatan/istilah nama khusus
	clean = lowercaseFirstPreservingTerms(clean);

	// 4. Hilangkan titik dan spasi berlebih di akhir agar rapi saat digabung
	clean = clean.replace(/[\.\s]+$/, '');

	return clean;
}

const CAPAIAN_TEMPLATES = {
	current: {
		4: 'Menunjukkan penguasaan yang sangat baik dalam',
		3: 'Menunjukkan penguasaan yang baik dalam',
		2: 'Perlu peningkatan dalam',
		1: 'Perlu bimbingan lebih lanjut dalam',
	},
	legacy: {
		4: 'Menunjukkan penguasaan sangat baik dalam',
		3: 'Menunjukkan penguasaan baik dalam',
		2: 'Cukup mampu dalam',
		1: 'Perlu bimbingan lebih lanjut dalam',
	},
};

function buildCapaianWithTemplate(tpList = [], scores = {}, template = CAPAIAN_TEMPLATES.current) {
	const groups = { 4: [], 3: [], 2: [], 1: [] };

	(tpList || []).forEach((tp) => {
		const val = Number(scores?.[tp.id]);
		const cleanedDesc = cleanTpDeskripsi(tp?.deskripsi);
		if (!cleanedDesc || !groups[val]) return;
		groups[val].push(cleanedDesc);
	});

	const joinGroup = (level) =>
		groups[level].length > 0 ? `${template[level]} ${groups[level].join(', ')}. ` : '';

	const tertinggi = `${joinGroup(4)}${joinGroup(3)}`.trim();
	const terendah = `${joinGroup(2)}${joinGroup(1)}`.trim();

	return {
		deskripsi_tertinggi: tertinggi,
		deskripsi_terendah: terendah,
	};
}

/**
 * Generator narasi capaian kompetensi Kurikulum Merdeka berdasarkan rubrik TP (skala 1-4)
 * sesuai pedoman PPA Kemendikdasmen & e-Rapor KM SMP.
 * @param {Array} tpList Daftar Tujuan Pembelajaran [{ id, deskripsi, kode_tp }]
 * @param {Object} scores Map skor TP siswa { [tpId]: number (1-4) }
 * @returns {{ deskripsi_tertinggi: string, deskripsi_terendah: string }}
 */
export function generateCapaianDeskripsi(tpList = [], scores = {}) {
	return buildCapaianWithTemplate(tpList, scores, CAPAIAN_TEMPLATES.current);
}

/**
 * Memeriksa apakah teks deskripsi saat ini masih berupa hasil generator otomatis
 * (baik format PPA terbaru maupun format legacy sebelum penyesuaian) atau sudah diedit manual oleh guru.
 * @param {string} currentText Teks deskripsi yang tersimpan
 * @param {Array} tpList Daftar TP
 * @param {Object} scores Map skor TP siswa
 * @param {'tertinggi'|'terendah'} kind Jenis field deskripsi
 * @returns {boolean}
 */
export function isAutoCapaianMatch(currentText = '', tpList = [], scores = {}, kind = 'tertinggi') {
	const trimmed = String(currentText || '').trim();
	if (!trimmed) return true;
	const field = kind === 'terendah' ? 'deskripsi_terendah' : 'deskripsi_tertinggi';
	const currentAuto = buildCapaianWithTemplate(tpList, scores, CAPAIAN_TEMPLATES.current)[field];
	const legacyAuto = buildCapaianWithTemplate(tpList, scores, CAPAIAN_TEMPLATES.legacy)[field];
	return trimmed === currentAuto || trimmed === legacyAuto;
}
