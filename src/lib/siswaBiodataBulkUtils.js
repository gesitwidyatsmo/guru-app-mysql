import { normalizeDateInput } from '@/lib/siswaDiterimaUtils';

/**
 * Definisi lengkap kolom biodata siswa beserta alias header Excel (Dapodik, laporan anak, export app)
 * untuk keperluan template pre-filled, auto-mapping impor, isi seragam, dan mode spreadsheet.
 */
export const BIODATA_FIELD_DEFINITIONS = [
	{
		key: 'id',
		label: 'ID Siswa',
		group: 'kunci',
		type: 'id',
		textCell: true,
		editableInBulk: false,
		uniformAllowed: false,
		aliases: ['id siswa', 'id', 'student id', 'kode siswa'],
	},
	{
		key: 'nomor_absen',
		label: 'No. Absen',
		group: 'identitas',
		type: 'int',
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['no. absen', 'no absen', 'absen', 'nomor absen', 'urutan'],
	},
	{
		key: 'nis',
		label: 'NIS',
		group: 'identitas',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['nis', 'nis lokal', 'no induk', 'nomor induk', 'nipd'],
	},
	{
		key: 'nisn',
		label: 'NISN',
		group: 'identitas',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['nisn', 'nomor induk siswa nasional'],
	},
	{
		key: 'nik',
		label: 'NIK',
		group: 'identitas',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['nik', 'no nik', 'no ktp', 'nomor induk kependudukan'],
	},
	{
		key: 'nama_lengkap',
		label: 'Nama Lengkap',
		group: 'identitas',
		type: 'text',
		required: true,
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['nama lengkap', 'nama', 'nama siswa', 'nama peserta didik', 'peserta didik', 'nama santri'],
	},
	{
		key: 'jenis_kelamin',
		label: 'Jenis Kelamin',
		group: 'identitas',
		type: 'gender',
		editableInBulk: true,
		uniformAllowed: false,
		options: ['Laki-laki', 'Perempuan'],
		aliases: ['jenis kelamin', 'jk', 'l/p', 'kelamin', 'gender'],
	},
	{
		key: 'status',
		label: 'Status',
		group: 'identitas',
		type: 'status',
		editableInBulk: true,
		uniformAllowed: true,
		options: ['Aktif', 'Lulus', 'Pindah', 'Boyong', 'Salah Kelas', 'Non-Aktif'],
		aliases: ['status', 'status siswa', 'status akademik'],
	},
	{
		key: 'tempat_lahir',
		label: 'Tempat Lahir',
		group: 'kelahiran',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['tempat lahir', 'tmp lahir', 'kota lahir'],
	},
	{
		key: 'tanggal_lahir',
		label: 'Tanggal Lahir',
		group: 'kelahiran',
		type: 'date',
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['tanggal lahir', 'tgl lahir', 'tgl_lahir'],
	},
	{
		key: 'agama',
		label: 'Agama',
		group: 'kelahiran',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['agama', 'kepercayaan'],
	},
	{
		key: 'status_dalam_keluarga',
		label: 'Status dalam Keluarga',
		group: 'kelahiran',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['status dalam keluarga', 'status keluarga', 'hub keluarga', 'hubungan keluarga'],
	},
	{
		key: 'anak_ke',
		label: 'Anak Ke',
		group: 'kelahiran',
		type: 'int',
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['anak ke', 'anak ke-', 'anak keberapa', 'anak ke berapa'],
	},
	{
		key: 'jumlah_saudara',
		label: 'Jumlah Saudara',
		group: 'kelahiran',
		type: 'int',
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['jumlah saudara', 'jml saudara', 'jumlah saudara kandung', 'saudara'],
	},
	{
		key: 'sekolah_asal',
		label: 'Sekolah Asal',
		group: 'kelahiran',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['sekolah asal', 'asal sekolah', 'sd/mi', 'asal sd', 'sekolah asal (sd/mi)'],
	},
	{
		key: 'diterima_di_kelas',
		label: 'Diterima di Kelas',
		group: 'kelahiran',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['diterima di kelas', 'diterima kelas', 'kelas diterima', 'kelas awal'],
	},
	{
		key: 'diterima_pada_tanggal',
		label: 'Tanggal Diterima',
		group: 'kelahiran',
		type: 'date',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['tanggal diterima', 'tgl diterima', 'diterima pada tanggal', 'tanggal masuk'],
	},
	{
		key: 'alamat',
		label: 'Alamat Jalan',
		group: 'domisili',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['alamat', 'alamat jalan', 'alamat lengkap', 'jalan', 'alamat tinggal'],
	},
	{
		key: 'rt',
		label: 'RT',
		group: 'domisili',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['rt'],
	},
	{
		key: 'rw',
		label: 'RW',
		group: 'domisili',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['rw'],
	},
	{
		key: 'dusun',
		label: 'Dusun',
		group: 'domisili',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['dusun', 'nama dusun', 'kampung'],
	},
	{
		key: 'kelurahan',
		label: 'Kelurahan / Desa',
		group: 'domisili',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['kelurahan / desa', 'kelurahan', 'desa', 'desa/kelurahan', 'kel/desa', 'kelurahan/desa'],
	},
	{
		key: 'kecamatan',
		label: 'Kecamatan',
		group: 'domisili',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['kecamatan', 'kec'],
	},
	{
		key: 'kode_pos',
		label: 'Kode Pos',
		group: 'domisili',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['kode pos', 'kodepos'],
	},
	{
		key: 'jenis_tinggal',
		label: 'Jenis Tinggal',
		group: 'domisili',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		options: ['Bersama orang tua', 'Asrama', 'Kost', 'Wali', 'Lainnya'],
		aliases: ['jenis tinggal', 'jenis tempat tinggal', 'tempat tinggal'],
	},
	{
		key: 'no_hp',
		label: 'No HP / WA',
		group: 'orangtua',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['no hp / wa', 'no. hp / wa', 'no hp', 'hp', 'no. hp', 'telepon siswa', 'wa', 'whatsapp', 'no wa', 'nomor hp'],
	},
	{
		key: 'nama_ayah',
		label: 'Nama Ayah',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['nama ayah', 'ayah', 'nama ayah kandung'],
	},
	{
		key: 'pendidikan_ayah',
		label: 'Pendidikan Ayah',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['pendidikan ayah', 'pend ayah', 'jenjang pendidikan ayah'],
	},
	{
		key: 'pekerjaan_ayah',
		label: 'Pekerjaan Ayah',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['pekerjaan ayah', 'kerja ayah'],
	},
	{
		key: 'nama_ibu',
		label: 'Nama Ibu',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['nama ibu', 'ibu', 'nama ibu kandung'],
	},
	{
		key: 'pendidikan_ibu',
		label: 'Pendidikan Ibu',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['pendidikan ibu', 'pend ibu', 'jenjang pendidikan ibu'],
	},
	{
		key: 'pekerjaan_ibu',
		label: 'Pekerjaan Ibu',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['pekerjaan ibu', 'kerja ibu'],
	},
	{
		key: 'alamat_orang_tua',
		label: 'Alamat Orang Tua',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['alamat orang tua', 'alamat ortu'],
	},
	{
		key: 'telepon_orang_tua',
		label: 'Telp Orang Tua',
		group: 'orangtua',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: false,
		aliases: ['telp orang tua', 'telepon orang tua', 'no hp orang tua', 'hp ortu', 'telp ortu', 'kontak orang tua'],
	},
	{
		key: 'nama_wali',
		label: 'Nama Wali',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['nama wali', 'wali', 'wali siswa'],
	},
	{
		key: 'pendidikan_wali',
		label: 'Pendidikan Wali',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['pendidikan wali', 'pend wali'],
	},
	{
		key: 'pekerjaan_wali',
		label: 'Pekerjaan Wali',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['pekerjaan wali', 'kerja wali'],
	},
	{
		key: 'alamat_wali',
		label: 'Alamat Wali',
		group: 'orangtua',
		type: 'text',
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['alamat wali'],
	},
	{
		key: 'telepon_wali',
		label: 'Telp Wali',
		group: 'orangtua',
		type: 'text',
		textCell: true,
		editableInBulk: true,
		uniformAllowed: true,
		aliases: ['telp wali', 'telepon wali', 'no hp wali', 'hp wali'],
	},
];

export const BIODATA_FIELD_MAP = new Map(BIODATA_FIELD_DEFINITIONS.map((f) => [f.key, f]));
export const EDITABLE_BIODATA_KEYS = BIODATA_FIELD_DEFINITIONS.filter((f) => f.editableInBulk).map((f) => f.key);
export const UNIFORM_ALLOWED_FIELDS = BIODATA_FIELD_DEFINITIONS.filter((f) => f.uniformAllowed);

const NUMERIC_CODE_SENSITIVE_KEYS = new Set([
	'nis',
	'nisn',
	'nik',
	'no_hp',
	'telepon_orang_tua',
	'telepon_wali',
	'kode_pos',
]);

const CLEAR_TOKENS = new Set(['[kosong]', '[hapus]', '<kosong>', '<hapus>']);

const HEADER_GROUP_STYLES = {
	kunci: {
		fill: { patternType: 'solid', fgColor: { rgb: '334155' } },
		font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
	},
	identitas: {
		fill: { patternType: 'solid', fgColor: { rgb: 'F5C518' } },
		font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '0D0D0D' } },
	},
	kelahiran: {
		fill: { patternType: 'solid', fgColor: { rgb: 'DBEAFE' } },
		font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '1E3A8A' } },
	},
	domisili: {
		fill: { patternType: 'solid', fgColor: { rgb: 'D1FAE5' } },
		font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '064E3B' } },
	},
	orangtua: {
		fill: { patternType: 'solid', fgColor: { rgb: 'FCE7F3' } },
		font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '831843' } },
	},
};

const THIN_DARK_BORDER = {
	top: { style: 'thin', color: { rgb: '0D0D0D' } },
	bottom: { style: 'thin', color: { rgb: '0D0D0D' } },
	left: { style: 'thin', color: { rgb: '0D0D0D' } },
	right: { style: 'thin', color: { rgb: '0D0D0D' } },
};

const THIN_GRID_BORDER = {
	top: { style: 'thin', color: { rgb: 'CBD5E1' } },
	bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
	left: { style: 'thin', color: { rgb: 'CBD5E1' } },
	right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

/**
 * Menormalkan string header untuk pencocokan alias kolom Excel.
 * @param {string} header
 * @returns {string}
 */
export function normalizeHeaderText(header) {
	return String(header || '')
		.toLowerCase()
		.replace(/\(opsional\)|\*|:/g, ' ')
		.replace(/[_\s]+/g, ' ')
		.trim();
}

/**
 * Menormalkan nama siswa untuk fallback pencocokan nama saat ID/NIK/NISN/NIS tidak tersedia.
 * @param {string} name
 * @returns {string}
 */
export function normalizeStudentName(name) {
	return String(name || '')
		.toLowerCase()
		.replace(/[.,'`"]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function levenshteinDistance(a, b) {
	if (a === b) return 0;
	if (!a.length) return b.length;
	if (!b.length) return a.length;
	const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
	for (let i = 0; i <= a.length; i++) dp[i][0] = i;
	for (let j = 0; j <= b.length; j++) dp[0][j] = j;
	for (let i = 1; i <= a.length; i++) {
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
		}
	}
	return dp[a.length][b.length];
}

/**
 * Menghitung skor kemiripan dua nama siswa (0..1) menggunakan kombinasi Levenshtein + kecocokan kata.
 * Berguna untuk menyarankan siswa lama saat nama di file eksternal berubah sedikit.
 * @param {string} rawA
 * @param {string} rawB
 * @returns {number}
 */
export function computeNameSimilarity(rawA, rawB) {
	const a = normalizeStudentName(rawA);
	const b = normalizeStudentName(rawB);
	if (!a || !b) return 0;
	if (a === b) return 1;

	const maxLen = Math.max(a.length, b.length);
	const levScore = Math.max(0, 1 - levenshteinDistance(a, b) / maxLen);

	const tokensA = a.split(' ').filter(Boolean);
	const tokensB = b.split(' ').filter(Boolean);
	const setB = new Set(tokensB);
	let overlap = 0;
	tokensA.forEach((tok) => {
		if (setB.has(tok)) overlap++;
		else if (tok.length === 1 && tokensB.some((tb) => tb.startsWith(tok))) overlap += 0.6;
	});
	const tokenScore = overlap / Math.max(tokensA.length, tokensB.length, 1);

	return Math.max(levScore, tokenScore * 0.92, levScore * 0.6 + tokenScore * 0.4);
}

/**
 * Menormalkan nilai Jenis Kelamin dari berbagai variasi input Excel.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeGenderInput(raw) {
	const clean = String(raw || '').trim();
	if (!clean) return null;
	const lower = clean.toLowerCase();
	if (lower === 'l' || lower === 'lk' || lower.startsWith('laki')) return 'Laki-laki';
	if (lower === 'p' || lower === 'pr' || lower.startsWith('perempuan') || lower === 'wanita') return 'Perempuan';
	return clean;
}

const VALID_STATUS_MAP = new Map([
	['aktif', 'Aktif'],
	['lulus', 'Lulus'],
	['pindah', 'Pindah'],
	['boyong', 'Boyong'],
	['salah kelas', 'Salah Kelas'],
	['non-aktif', 'Non-Aktif'],
	['non aktif', 'Non-Aktif'],
	['nonaktif', 'Non-Aktif'],
]);

/**
 * Menormalkan status akademik siswa.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeStatusInput(raw) {
	const clean = String(raw || '').trim();
	if (!clean) return null;
	return VALID_STATUS_MAP.get(clean.toLowerCase()) || clean;
}

/**
 * Menilai apakah sel Excel benar-benar kosong.
 * @param {*} raw
 * @returns {boolean}
 */
export function isBlankExcelCell(raw) {
	return raw === undefined || raw === null || String(raw).trim() === '';
}

/**
 * Menilai apakah isi sel adalah perintah pengosongan data (`-` atau `[KOSONG]`).
 * @param {*} raw
 * @param {Object} [options]
 * @param {boolean} [options.treatDashAsClear=true]
 * @returns {boolean}
 */
export function isExplicitClearCell(raw, { treatDashAsClear = true } = {}) {
	if (isBlankExcelCell(raw)) return false;
	const clean = String(raw).trim();
	if (CLEAR_TOKENS.has(clean.toLowerCase())) return true;
	if (treatDashAsClear && clean === '-') return true;
	return false;
}

/**
 * Memeriksa kemungkinan kerusakan angka oleh Excel (scientific notation `E+`).
 * @param {*} raw
 * @param {string} fieldKey
 * @returns {string|null}
 */
export function detectExcelNumberCorruption(raw, fieldKey) {
	if (!NUMERIC_CODE_SENSITIVE_KEYS.has(fieldKey)) return null;
	if (raw === undefined || raw === null || raw === '') return null;
	const str = String(raw).trim();
	if (/^\d+(\.\d+)?e\+\d+$/i.test(str)) {
		return `Nilai "${str}" pada kolom ${BIODATA_FIELD_MAP.get(fieldKey)?.label || fieldKey} terpotong oleh format ilmiah Excel.`;
	}
	if (fieldKey === 'nik' && typeof raw === 'number' && Math.abs(raw) >= 1e15) {
		return `NIK terbaca sebagai angka Excel (${str}) sehingga digit terakhir berisiko dibulatkan. Format kolom NIK sebagai Text di Excel.`;
	}
	return null;
}

/**
 * Mengambil nilai field eksisting siswa (termasuk fallback field legacy).
 * @param {Object} student
 * @param {string} fieldKey
 * @returns {string}
 */
export function getStudentFieldDisplayValue(student, fieldKey) {
	if (!student) return '';
	let val = student[fieldKey];
	if ((val === undefined || val === null || val === '') && fieldKey === 'no_hp') {
		val = student.telepon_siswa;
	}
	if ((val === undefined || val === null || val === '') && fieldKey === 'nama_wali') {
		val = student.wali_siswa;
	}
	if (val === undefined || val === null) return '';
	if (fieldKey === 'tanggal_lahir' || fieldKey === 'diterima_pada_tanggal') {
		return String(val).substring(0, 10);
	}
	return String(val).trim();
}

/**
 * Menormalkan satu nilai sel sesuai tipe field biodata.
 * @param {string} fieldKey
 * @param {*} raw
 * @param {Object} [options]
 * @returns {{ skip?: boolean, clear?: boolean, value?: *, warning?: string }}
 */
export function normalizeFieldCellValue(fieldKey, raw, { treatDashAsClear = true } = {}) {
	const def = BIODATA_FIELD_MAP.get(fieldKey);
	if (!def) return { skip: true };

	if (isBlankExcelCell(raw)) {
		return { skip: true };
	}

	if (isExplicitClearCell(raw, { treatDashAsClear })) {
		if (def.required || fieldKey === 'jenis_kelamin' || fieldKey === 'status') {
			return { skip: true };
		}
		return { clear: true, value: null };
	}

	const corruptionWarning = detectExcelNumberCorruption(raw, fieldKey);

	if (def.type === 'int') {
		const num = parseInt(String(raw).trim(), 10);
		if (Number.isNaN(num)) {
			return { skip: true, warning: `Nilai "${raw}" pada ${def.label} bukan angka bulat yang valid.` };
		}
		return { value: num };
	}

	if (def.type === 'date') {
		const normalized = normalizeDateInput(raw);
		if (!normalized) {
			return { skip: true, warning: `Format tanggal "${raw}" pada ${def.label} tidak dikenali (gunakan YYYY-MM-DD atau DD/MM/YYYY).` };
		}
		return { value: normalized };
	}

	if (def.type === 'gender') {
		return { value: normalizeGenderInput(raw) };
	}

	if (def.type === 'status') {
		return { value: normalizeStatusInput(raw) };
	}

	let str = String(raw).trim();
	// Hapus apostrof pembuka yang biasa dipakai di Excel untuk memaksa teks (mis. '081234...)
	if (def.textCell && str.startsWith("'") && str.length > 1) {
		str = str.slice(1).trim();
	}
	return {
		value: str,
		...(corruptionWarning ? { warning: corruptionWarning } : {}),
	};
}

/**
 * Memetakan otomatis header Excel ke key field biodata aplikasi.
 * @param {string[]} headers
 * @returns {Record<string, string>} map { [excelHeader]: fieldKey | '' }
 */
export function autoMapExcelColumns(headers = []) {
	const mapping = {};
	const usedFields = new Set();

	for (const header of headers) {
		const norm = normalizeHeaderText(header);
		if (!norm) {
			mapping[header] = '';
			continue;
		}

		let matchedKey = '';
		for (const def of BIODATA_FIELD_DEFINITIONS) {
			if (usedFields.has(def.key)) continue;
			const labelNorm = normalizeHeaderText(def.label);
			const keyNorm = normalizeHeaderText(def.key);
			if (norm === labelNorm || norm === keyNorm || def.aliases.some((alias) => normalizeHeaderText(alias) === norm)) {
				matchedKey = def.key;
				break;
			}
		}

		if (matchedKey) {
			usedFields.add(matchedKey);
		}
		mapping[header] = matchedKey;
	}

	return mapping;
}

/**
 * Mengekstrak daftar sheet, header terdeteksi (termasuk file Dapodik dengan baris kop), dan baris data.
 * @param {Object} XLSX
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {string} [preferredSheetName]
 */
export function extractExcelSheetData(XLSX, buffer, preferredSheetName = '') {
	const workbook = XLSX.read(buffer, { type: 'array' });
	const sheetNames = Array.isArray(workbook.SheetNames) ? workbook.SheetNames : [];
	if (sheetNames.length === 0) {
		return { sheetNames: [], activeSheet: '', headers: [], rows: [] };
	}

	const activeSheet =
		preferredSheetName && sheetNames.includes(preferredSheetName)
			? preferredSheetName
			: sheetNames[0];
	const sheet = workbook.Sheets[activeSheet];
	const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });

	if (!Array.isArray(matrix) || matrix.length === 0) {
		return { sheetNames, activeSheet, headers: [], rows: [] };
	}

	// Cari baris header terbaik pada 12 baris pertama (mengatasi file Dapodik yang memiliki baris judul/kop)
	let bestHeaderIdx = -1;
	let bestScore = -1;
	const scanLimit = Math.min(matrix.length, 12);

	for (let r = 0; r < scanLimit; r++) {
		const rowCells = Array.isArray(matrix[r]) ? matrix[r] : [];
		const nonEmpty = rowCells.filter((c) => String(c ?? '').trim() !== '');
		if (nonEmpty.length === 0) continue;

		const mapped = autoMapExcelColumns(nonEmpty.map((c) => String(c).trim()));
		const matchedCount = Object.values(mapped).filter(Boolean).length;

		if (matchedCount > bestScore) {
			bestScore = matchedCount;
			bestHeaderIdx = r;
		}
	}

	if (bestHeaderIdx === -1) {
		return { sheetNames, activeSheet, headers: [], rows: [] };
	}

	const rawHeaders = Array.isArray(matrix[bestHeaderIdx]) ? matrix[bestHeaderIdx] : [];
	const seenHeaders = new Map();
	const headers = rawHeaders.map((cell) => {
		const base = String(cell ?? '').trim();
		if (!base) return '';
		const count = seenHeaders.get(base) || 0;
		seenHeaders.set(base, count + 1);
		return count === 0 ? base : `${base} (${count + 1})`;
	});

	const validHeaderIndices = headers
		.map((h, idx) => (h ? idx : -1))
		.filter((idx) => idx !== -1);
	const cleanHeaders = validHeaderIndices.map((idx) => headers[idx]);

	const rows = [];
	for (let r = bestHeaderIdx + 1; r < matrix.length; r++) {
		const rowCells = Array.isArray(matrix[r]) ? matrix[r] : [];
		const obj = {};
		let hasValue = false;
		for (const idx of validHeaderIndices) {
			const val = rowCells[idx] ?? '';
			if (!isBlankExcelCell(val)) hasValue = true;
			obj[headers[idx]] = val;
		}
		if (hasValue) {
			rows.push({ __rowNumber: r + 1, ...obj });
		}
	}

	return {
		sheetNames,
		activeSheet,
		headerRowNumber: bestHeaderIdx + 1,
		headers: cleanHeaders,
		rows,
	};
}

/**
 * Membuat workbook template Excel pre-filled yang rapi & terstruktur:
 * - Header berwarna per kategori (Kunci, Identitas, Kelahiran, Domisili, Orang Tua/Wali)
 * - Baris data zebra striping + format Text (`@`) untuk kolom angka sensitif
 * - Kolom A (`ID Siswa`) dan baris Header dikunci oleh proteksi sheet Excel, sementara kolom B..end bebas diedit
 * - Baris ekstra kosong di bagian bawah (opsional) untuk menambah siswa baru
 * - Sheet `Panduan` terformat rapi
 *
 * @param {Object} XLSX
 * @param {Object} params
 * @returns {Object} SheetJS workbook
 */
export function buildBiodataTemplateWorkbook(
	XLSX,
	{ students = [], kelasNama = '', includeExtraBlankRows = 15, sheetName = 'Template_Biodata' } = {}
) {
	const templateDefs = BIODATA_FIELD_DEFINITIONS;
	const headers = templateDefs.map((f) => f.label);

	const aoa = [headers];
	students.forEach((s) => {
		const row = templateDefs.map((def) => {
			if (def.key === 'id') return s.id || '';
			return getStudentFieldDisplayValue(s, def.key);
		});
		aoa.push(row);
	});

	for (let i = 0; i < includeExtraBlankRows; i++) {
		aoa.push(templateDefs.map(() => ''));
	}

	const ws = XLSX.utils.aoa_to_sheet(aoa);
	const totalRows = aoa.length;

	// Terapkan styling & paksa format teks pada kolom sensitif
	for (let c = 0; c < templateDefs.length; c++) {
		const def = templateDefs[c];
		const headerAddr = XLSX.utils.encode_cell({ r: 0, c });
		const groupStyle = HEADER_GROUP_STYLES[def.group] || HEADER_GROUP_STYLES.identitas;
		if (ws[headerAddr]) {
			ws[headerAddr].s = {
				...groupStyle,
				border: THIN_DARK_BORDER,
				alignment: {
					horizontal: def.key === 'nomor_absen' || def.key === 'anak_ke' || def.key === 'jumlah_saudara' || def.key === 'jenis_kelamin' || def.key === 'status' ? 'center' : 'left',
					vertical: 'center',
					wrapText: true,
				},
			};
		}

		const isLockedCol = def.key === 'id';
		for (let r = 1; r < totalRows; r++) {
			const cellAddr = XLSX.utils.encode_cell({ r, c });
			const isZebra = r % 2 === 0;
			const bgRgb = isLockedCol ? 'E5E7EB' : isZebra ? 'FFFDF5' : 'FFFFFF';
			const textRgb = isLockedCol ? '374151' : '0D0D0D';

			if (!ws[cellAddr]) {
				ws[cellAddr] = { t: 's', v: '' };
			}
			if (def.textCell) {
				ws[cellAddr].t = 's';
				ws[cellAddr].v = String(ws[cellAddr].v ?? '');
				ws[cellAddr].z = '@';
			}

			ws[cellAddr].s = {
				fill: { patternType: 'solid', fgColor: { rgb: bgRgb } },
				font: { name: 'Calibri', sz: 10.5, color: { rgb: textRgb }, bold: def.key === 'nama_lengkap' },
				border: THIN_GRID_BORDER,
				alignment: {
					horizontal: def.key === 'nomor_absen' || def.key === 'anak_ke' || def.key === 'jumlah_saudara' ? 'center' : 'left',
					vertical: 'center',
				},
			};
		}
	}

	ws['!cols'] = templateDefs.map((def) => {
		if (def.key === 'id') return { wch: 24 };
		if (def.key === 'nama_lengkap') return { wch: 28 };
		if (def.key === 'alamat' || def.key === 'alamat_orang_tua' || def.key === 'alamat_wali') return { wch: 32 };
		if (def.key === 'nik') return { wch: 19 };
		if (def.key === 'nisn' || def.key === 'no_hp' || def.key === 'telepon_orang_tua' || def.key === 'telepon_wali') return { wch: 16 };
		if (def.key === 'rt' || def.key === 'rw' || def.key === 'nomor_absen' || def.key === 'anak_ke') return { wch: 10 };
		return { wch: 16 };
	});

	ws['!rows'] = [
		{ hpt: 28 },
		...Array.from({ length: Math.max(0, totalRows - 1) }, () => ({ hpt: 20 })),
	];

	// Kunci kolom ID Siswa & baris Header; tetap izinkan filter, sortir, ubah lebar kolom, & edit kolom biodata lainnya
	ws['!protect'] = {
		sheet: true,
		formatColumns: false,
		formatRows: false,
		insertRows: false,
		autoFilter: false,
		sort: false,
	};

	if (totalRows > 1) {
		const lastColRef = XLSX.utils.encode_col(templateDefs.length - 1);
		ws['!autofilter'] = { ref: `A1:${lastColRef}${Math.max(students.length + 1, 2)}` };
	}

	const guideRows = [
		['PANDUAN PENGISIAN TEMPLATE BIODATA SISWA', ''],
		['Rombel / Kelas', kelasNama || '-'],
		['1. Kolom ID Siswa (Terkunci)', 'Kolom A (abu-abu) sengaja DIKUNCI agar tidak sengaja terubah. Selama ID Siswa utuh, Anda bebas memperbaiki Nama Lengkap, NIS, dan NISN sekaligus.'],
		['2. Sel Kosong', 'Sel yang dibiarkan KOSONG tidak akan menghapus data lama di aplikasi (aman untuk update sebagian).'],
		['3. Mengosongkan Data Lama', 'Jika data memang harus kosong (misalnya Data Wali bagi siswa yang tidak punya wali), ketik tanda strip "-" atau "[KOSONG]".'],
		['4. Format NIK / NISN / No HP', 'Kolom sudah diformat Text. Jika mengetik manual di Excel, awali tanda petik satu (\') misal \'08123456789 agar angka 0 depan tidak hilang.'],
		['5. Format Tanggal', 'Gunakan format YYYY-MM-DD (contoh: 2012-05-14) atau DD/MM/YYYY (contoh: 14/05/2012).'],
		['6. Menambah Siswa Baru', 'Isi baris kosong di bagian bawah (kolom ID Siswa tetap dikosongkan). Saat di-upload, aplikasi akan meminta konfirmasi sebelum menambahkannya.'],
	];
	const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
	wsGuide['!cols'] = [{ wch: 30 }, { wch: 88 }];
	wsGuide['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
	wsGuide['!rows'] = [
		{ hpt: 28 },
		{ hpt: 22 },
		{ hpt: 32 },
		{ hpt: 26 },
		{ hpt: 32 },
		{ hpt: 32 },
		{ hpt: 24 },
		{ hpt: 32 },
	];
	for (let r = 0; r < guideRows.length; r++) {
		for (let c = 0; c < 2; c++) {
			const addr = XLSX.utils.encode_cell({ r, c });
			if (!wsGuide[addr]) wsGuide[addr] = { t: 's', v: '' };
			if (r === 0) {
				wsGuide[addr].s = {
					fill: { patternType: 'solid', fgColor: { rgb: 'F5C518' } },
					font: { name: 'Calibri', sz: 12, bold: true, color: { rgb: '0D0D0D' } },
					border: THIN_DARK_BORDER,
					alignment: { horizontal: 'left', vertical: 'center' },
				};
			} else {
				wsGuide[addr].s = {
					fill: { patternType: 'solid', fgColor: { rgb: r % 2 === 0 ? 'F8FAFC' : 'FFF7ED' } },
					font: { name: 'Calibri', sz: 10.5, bold: c === 0, color: { rgb: '0D0D0D' } },
					border: THIN_GRID_BORDER,
					alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
				};
			}
		}
	}
	wsGuide['!protect'] = { sheet: true };

	const wb = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(wb, ws, sheetName);
	XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan');
	return wb;
}

function decodeUtf8Bytes(bytes) {
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(arr);
	if (typeof Buffer !== 'undefined') return Buffer.from(arr).toString('utf8');
	let out = '';
	for (let i = 0; i < arr.length; i++) out += String.fromCharCode(arr[i]);
	return out;
}

function encodeUtf8Bytes(str) {
	if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
	if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'utf8'));
	const arr = new Uint8Array(str.length);
	for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0xff;
	return arr;
}

/**
 * Menghasilkan byte array `.xlsx` final dengan menyuntikkan `<protection locked="0"/>`
 * pada style sel yang dapat diedit (bukan kolom `ID Siswa` / Header) dan membekukan baris Header (`ySplit="1"`).
 * @param {Object} XLSX
 * @param {Object} wb
 * @returns {Uint8Array}
 */
export function finalizeBiodataWorkbookBytes(XLSX, wb) {
	const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
	const rawBytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);

	if (!XLSX?.CFB?.read || !XLSX?.CFB?.find || !XLSX?.CFB?.write) {
		return rawBytes;
	}

	const cfb = XLSX.CFB.read(rawBytes, { type: 'array' });

	// 1. Buka kunci protection (<protection locked="0"/>) pada style sel isi putih/zebra (FFFFFF / FFFDF5)
	const stylesEntry = XLSX.CFB.find(cfb, '/xl/styles.xml');
	if (stylesEntry?.content) {
		let stylesXml = decodeUtf8Bytes(stylesEntry.content);

		const fillsMatch = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(stylesXml);
		if (fillsMatch) {
			const fillTags = fillsMatch[1].match(/<fill>[\s\S]*?<\/fill>/g) || [];
			const editableFillIds = new Set();
			fillTags.forEach((tag, idx) => {
				if (/rgb="(?:FFFFFFFF|FFFFFDF5)"/i.test(tag)) {
					editableFillIds.add(String(idx));
				}
			});

			if (editableFillIds.size > 0) {
				stylesXml = stylesXml.replace(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/, (fullBlock, inner) => {
					const updatedInner = inner.replace(
						/<xf\b([^>]*?)(\/>|>([\s\S]*?)<\/xf>)/g,
						(xfFull, attrs, tail, children) => {
							const fillIdMatch = /\bfillId="(\d+)"/.exec(attrs);
							if (!fillIdMatch || !editableFillIds.has(fillIdMatch[1])) {
								return xfFull;
							}
							const nextAttrs = attrs.includes('applyProtection=')
								? attrs
								: `${attrs} applyProtection="1"`;
							const innerXml = tail === '/>' ? '' : children || '';
							if (innerXml.includes('<protection')) return xfFull;
							return `<xf${nextAttrs}>${innerXml}<protection locked="0"/></xf>`;
						}
					);
					return fullBlock.replace(inner, updatedInner);
				});
				stylesEntry.content = encodeUtf8Bytes(stylesXml);
			}
		}
	}

	// 2. Bekukan baris header (Row 1) pada sheet pertama (Template_Biodata)
	const sheet1Entry = XLSX.CFB.find(cfb, '/xl/worksheets/sheet1.xml');
	if (sheet1Entry?.content) {
		let sheetXml = decodeUtf8Bytes(sheet1Entry.content);
		if (!sheetXml.includes('<pane ')) {
			sheetXml = sheetXml.replace(
				'<sheetView workbookViewId="0"/>',
				'<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'
			);
			sheet1Entry.content = encodeUtf8Bytes(sheetXml);
		}
	}

	const out = XLSX.CFB.write(cfb, { type: 'array', fileType: 'zip' });
	return out instanceof Uint8Array ? out : new Uint8Array(out);
}

/**
 * Memicu unduhan file `.xlsx` di browser dari Uint8Array.
 * @param {Uint8Array} bytes
 * @param {string} filename
 */
export function triggerXlsxDownload(bytes, filename) {
	const blob = new Blob([bytes], {
		type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	});
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Membangun hasil pratinjau (preview) impor/update biodata dari data Excel terpetakan.
 * Mencocokkan baris ke siswa eksisting (Manual -> ID -> NIK -> NISN -> NIS -> Nama Lengkap),
 * menyarankan kandidat mirip untuk nama yang berubah sedikit,
 * mendeteksi siswa baru untuk konfirmasi eksplisit, dan mengumpulkan diff & peringatan.
 *
 * @param {Object} params
 * @returns {Object}
 */
export function buildBiodataImportPreview({
	rows = [],
	columnMap = {},
	existingStudents = [],
	onlyFillEmpty = false,
	treatDashAsClear = true,
	manualMatches = {},
}) {
	// Buat indeks lookup siswa eksisting
	const byId = new Map();
	const byNik = new Map();
	const byNisn = new Map();
	const byNis = new Map();
	const byName = new Map();

	existingStudents.forEach((s) => {
		if (!s?.id) return;
		byId.set(String(s.id).trim(), s);

		const nik = String(s.nik || '').trim();
		if (nik) {
			if (!byNik.has(nik)) byNik.set(nik, []);
			byNik.get(nik).push(s);
		}

		const nisn = String(s.nisn || '').trim();
		if (nisn) {
			if (!byNisn.has(nisn)) byNisn.set(nisn, []);
			byNisn.get(nisn).push(s);
		}

		const nis = String(s.nis || '').trim();
		if (nis) {
			if (!byNis.has(nis)) byNis.set(nis, []);
			byNis.get(nis).push(s);
		}

		const nameKey = normalizeStudentName(s.nama_lengkap);
		if (nameKey) {
			if (!byName.has(nameKey)) byName.set(nameKey, []);
			byName.get(nameKey).push(s);
		}
	});

	// Invert mapping: fieldKey -> excelHeader
	const fieldToHeader = new Map();
	Object.entries(columnMap).forEach(([excelHeader, fieldKey]) => {
		if (fieldKey && !fieldToHeader.has(fieldKey)) {
			fieldToHeader.set(fieldKey, excelHeader);
		}
	});

	const updates = [];
	const newCandidates = [];
	const skipped = [];
	const warnings = [];
	const matchedStudentIds = new Set();
	let unchangedCount = 0;

	const getMappedRaw = (row, fieldKey) => {
		const header = fieldToHeader.get(fieldKey);
		return header ? row[header] : undefined;
	};

	const buildSuggestions = (rawName, rawAbsen) => {
		const absNum = parseInt(String(rawAbsen ?? '').trim(), 10);
		return existingStudents
			.filter((s) => s?.id && !matchedStudentIds.has(String(s.id)))
			.map((s) => {
				let score = rawName ? computeNameSimilarity(rawName, s.nama_lengkap) : 0;
				if (!Number.isNaN(absNum) && s.nomor_absen === absNum) {
					score = Math.min(1, score + 0.25);
				}
				return {
					id: s.id,
					nama_lengkap: s.nama_lengkap,
					nomor_absen: s.nomor_absen ?? null,
					nis: s.nis || '',
					nisn: s.nisn || '',
					score,
				};
			})
			.filter((item) => item.score >= 0.45)
			.sort((a, b) => b.score - a.score)
			.slice(0, 3);
	};

	rows.forEach((row, index) => {
		const rowNumber = row.__rowNumber || index + 2;
		const manualId = String(manualMatches?.[rowNumber] || '').trim();
		const rawId = String(getMappedRaw(row, 'id') ?? '').trim();
		const rawNik = String(getMappedRaw(row, 'nik') ?? '').trim().replace(/^'/, '');
		const rawNisn = String(getMappedRaw(row, 'nisn') ?? '').trim().replace(/^'/, '');
		const rawNis = String(getMappedRaw(row, 'nis') ?? '').trim().replace(/^'/, '');
		const rawName = String(getMappedRaw(row, 'nama_lengkap') ?? '').trim();
		const rawAbsen = getMappedRaw(row, 'nomor_absen');

		let matchedStudent = null;
		let matchMethod = '';

		if (manualId && byId.has(manualId)) {
			matchedStudent = byId.get(manualId);
			matchMethod = 'Dipasangkan Manual';
		} else if (rawId && byId.has(rawId)) {
			matchedStudent = byId.get(rawId);
			matchMethod = 'ID Siswa';
		} else if (rawNik && byNik.has(rawNik)) {
			const list = byNik.get(rawNik);
			if (list.length === 1) {
				matchedStudent = list[0];
				matchMethod = 'NIK';
			}
		} else if (rawNisn && byNisn.has(rawNisn)) {
			const list = byNisn.get(rawNisn);
			if (list.length === 1) {
				matchedStudent = list[0];
				matchMethod = 'NISN';
			} else {
				skipped.push({
					rowNumber,
					nama: rawName || rawNisn,
					reason: `NISN ${rawNisn} dimiliki lebih dari 1 siswa di kelas ini.`,
					canPairManually: true,
					suggestions: buildSuggestions(rawName, rawAbsen),
				});
				return;
			}
		} else if (rawNis && byNis.has(rawNis)) {
			const list = byNis.get(rawNis);
			if (list.length === 1) {
				matchedStudent = list[0];
				matchMethod = 'NIS';
			} else {
				skipped.push({
					rowNumber,
					nama: rawName || rawNis,
					reason: `NIS ${rawNis} dimiliki lebih dari 1 siswa di kelas ini.`,
					canPairManually: true,
					suggestions: buildSuggestions(rawName, rawAbsen),
				});
				return;
			}
		} else if (rawName) {
			const nameKey = normalizeStudentName(rawName);
			const list = byName.get(nameKey) || [];
			if (list.length === 1) {
				matchedStudent = list[0];
				matchMethod = 'Nama Lengkap';
			} else if (list.length > 1) {
				skipped.push({
					rowNumber,
					nama: rawName,
					reason: `Ada ${list.length} siswa bernama sama "${rawName}". Pilih pasangan siswa secara manual atau sertakan ID/NIK/NISN.`,
					canPairManually: true,
					suggestions: list.map((s) => ({
						id: s.id,
						nama_lengkap: s.nama_lengkap,
						nomor_absen: s.nomor_absen ?? null,
						nis: s.nis || '',
						nisn: s.nisn || '',
						score: 1,
					})),
				});
				return;
			}
		}

		// Jika tidak cocok dengan siswa mana pun di rombel
		if (!matchedStudent) {
			if (!rawName) {
				// Abaikan baris kosong ekstra dari template
				return;
			}

			const createPayload = {
				nama_lengkap: rawName,
				jenis_kelamin: 'Laki-laki',
				status: 'Aktif',
			};
			const rowWarnings = [];

			for (const fieldKey of EDITABLE_BIODATA_KEYS) {
				if (!fieldToHeader.has(fieldKey)) continue;
				const parsed = normalizeFieldCellValue(fieldKey, getMappedRaw(row, fieldKey), { treatDashAsClear });
				if (parsed.warning) rowWarnings.push(parsed.warning);
				if (parsed.skip || parsed.clear) continue;
				createPayload[fieldKey] = parsed.value;
			}

			if (rowWarnings.length > 0) {
				warnings.push({ rowNumber, nama: rawName, messages: rowWarnings });
			}

			newCandidates.push({
				rowNumber,
				nama_lengkap: createPayload.nama_lengkap,
				nomor_absen: createPayload.nomor_absen ?? null,
				nis: createPayload.nis || '',
				nisn: createPayload.nisn || '',
				jenis_kelamin: createPayload.jenis_kelamin,
				fields: createPayload,
				warnings: rowWarnings,
				suggestions: buildSuggestions(rawName, rawAbsen),
			});
			return;
		}

		matchedStudentIds.add(String(matchedStudent.id));

		// Hitung diff untuk siswa yang cocok
		const fieldUpdates = {};
		const changes = [];
		const rowWarnings = [];

		for (const fieldKey of EDITABLE_BIODATA_KEYS) {
			if (!fieldToHeader.has(fieldKey)) continue;
			const rawCell = getMappedRaw(row, fieldKey);
			const parsed = normalizeFieldCellValue(fieldKey, rawCell, { treatDashAsClear });
			if (parsed.warning) rowWarnings.push(parsed.warning);
			if (parsed.skip) continue;

			const currentDisplay = getStudentFieldDisplayValue(matchedStudent, fieldKey);
			const def = BIODATA_FIELD_MAP.get(fieldKey);

			if (parsed.clear) {
				if (currentDisplay !== '') {
					fieldUpdates[fieldKey] = null;
					changes.push({
						field: fieldKey,
						label: def?.label || fieldKey,
						oldValue: currentDisplay,
						newValue: '(Dikosongkan)',
						isClear: true,
					});
				}
				continue;
			}

			const nextStr = parsed.value === null || parsed.value === undefined ? '' : String(parsed.value).trim();
			if (onlyFillEmpty && currentDisplay !== '') {
				continue;
			}

			if (nextStr !== currentDisplay) {
				fieldUpdates[fieldKey] = parsed.value;
				changes.push({
					field: fieldKey,
					label: def?.label || fieldKey,
					oldValue: currentDisplay || '-',
					newValue: nextStr,
					isClear: false,
				});
			}
		}

		if (rowWarnings.length > 0) {
			warnings.push({ rowNumber, nama: matchedStudent.nama_lengkap, messages: rowWarnings });
		}

		if (changes.length === 0) {
			unchangedCount++;
			return;
		}

		updates.push({
			rowNumber,
			id: matchedStudent.id,
			nama_lengkap: matchedStudent.nama_lengkap,
			matchMethod,
			isManualMatch: Boolean(manualId),
			fields: fieldUpdates,
			changes,
			warnings: rowWarnings,
		});
	});

	return {
		updates,
		newCandidates,
		skipped,
		warnings,
		matchedStudentIds: Array.from(matchedStudentIds),
		stats: {
			totalRows: rows.length,
			updateCount: updates.length,
			newCandidateCount: newCandidates.length,
			unchangedCount,
			skippedCount: skipped.length,
			warningCount: warnings.length,
		},
	};
}

/**
 * Membersihkan payload fields biodata di backend (dipakai oleh PATCH bulk_biodata & bulk_uniform).
 * @param {Object} rawFields
 * @param {Set<string>} [allowedSet]
 * @returns {Object}
 */
export function sanitizeBiodataFieldsForDb(rawFields = {}, allowedSet = new Set(EDITABLE_BIODATA_KEYS)) {
	const clean = {};
	if (!rawFields || typeof rawFields !== 'object') return clean;

	Object.entries(rawFields).forEach(([key, val]) => {
		if (!allowedSet.has(key)) return;
		const def = BIODATA_FIELD_MAP.get(key);
		if (!def) return;

		if (val === null || val === undefined || val === '') {
			if (!def.required) clean[key] = null;
			return;
		}

		if (def.type === 'date') {
			clean[key] = normalizeDateInput(val);
		} else if (def.type === 'int') {
			const parsed = parseInt(String(val).trim(), 10);
			clean[key] = Number.isNaN(parsed) ? null : parsed;
		} else if (def.type === 'gender') {
			clean[key] = normalizeGenderInput(val) || 'Laki-laki';
		} else if (def.type === 'status') {
			clean[key] = normalizeStatusInput(val) || 'Aktif';
		} else {
			const trimmed = String(val).trim();
			if (trimmed === '' && !def.required) {
				clean[key] = null;
			} else if (trimmed !== '') {
				clean[key] = trimmed;
			}
		}
	});

	return clean;
}

/**
 * Menghitung update per siswa untuk mode Isi Massal Seragam / Kosongkan Massal (Opsi 3).
 * @param {Array<Object>} students
 * @param {Object} options
 * @returns {{ toUpdate: Array<{ id: string, updates: Object }>, skippedCount: number }}
 */
export function buildBulkUniformUpdates(
	students = [],
	{ fieldValues = {}, clearFields = [], overwriteExisting = false } = {}
) {
	const allowedUniformSet = new Set(UNIFORM_ALLOWED_FIELDS.map((f) => f.key));
	const sanitizedValues = sanitizeBiodataFieldsForDb(fieldValues, allowedUniformSet);
	const cleanClearFields = (Array.isArray(clearFields) ? clearFields : []).filter((k) => allowedUniformSet.has(k));

	const toUpdate = [];
	let skippedCount = 0;

	students.forEach((student) => {
		if (!student?.id) return;
		const updates = {};

		// 1. Field yang diminta untuk diisi nilai seragam
		Object.entries(sanitizedValues).forEach(([key, nextVal]) => {
			if (nextVal === null || nextVal === undefined || nextVal === '') return;
			const currentDisplay = getStudentFieldDisplayValue(student, key);
			const nextDisplay = String(nextVal).trim();

			if ((overwriteExisting || currentDisplay === '') && currentDisplay !== nextDisplay) {
				updates[key] = nextVal;
			}
		});

		// 2. Field yang diminta untuk dikosongkan massal (mis. data wali)
		cleanClearFields.forEach((key) => {
			const currentDisplay = getStudentFieldDisplayValue(student, key);
			if (currentDisplay !== '') {
				updates[key] = null;
			}
		});

		if (Object.keys(updates).length > 0) {
			toUpdate.push({ id: student.id, updates });
		} else {
			skippedCount++;
		}
	});

	return { toUpdate, skippedCount };
}

/**
 * Mem-parsing teks clipboard dari Excel / Google Sheets (TSV: tab antar kolom, newline antar baris)
 * untuk paste langsung ke mode Spreadsheet di web.
 * @param {string} rawText
 * @returns {string[][]}
 */
export function parseClipboardGrid(rawText = '') {
	const normalized = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	// Hapus satu trailing newline yang biasa ditambahkan Excel saat copy range
	const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
	if (!trimmed) return [];
	return trimmed.split('\n').map((line) => line.split('\t'));
}
