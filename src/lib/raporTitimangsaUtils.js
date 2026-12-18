/**
 * Helper terpusat untuk manajemen dan resolusi Titimangsa Rapor per Tahun Ajaran & Semester.
 * Mendukung penyimpanan banyak periode (Ganjil/Genap per TA, termasuk TA mendatang & arsip lama)
 * di JSON `app_settings` (`key = 'rapor_settings'`, properti `periode_map`) tanpa migrasi tabel SQL baru.
 */

const MONTH_NAMES_ID = [
	'Januari',
	'Februari',
	'Maret',
	'April',
	'Mei',
	'Juni',
	'Juli',
	'Agustus',
	'September',
	'Oktober',
	'November',
	'Desember',
];

const MONTH_INDEX_MAP = {
	januari: 1,
	jan: 1,
	january: 1,
	februari: 2,
	feb: 2,
	pebruari: 2,
	february: 2,
	maret: 3,
	mar: 3,
	march: 3,
	april: 4,
	apr: 4,
	mei: 5,
	may: 5,
	juni: 6,
	jun: 6,
	june: 6,
	juli: 7,
	jul: 7,
	july: 7,
	agustus: 8,
	agu: 8,
	agt: 8,
	aug: 8,
	august: 8,
	september: 9,
	sep: 9,
	sept: 9,
	oktober: 10,
	okt: 10,
	oct: 10,
	october: 10,
	november: 11,
	nov: 11,
	nopember: 11,
	nop: 11,
	desember: 12,
	des: 12,
	dec: 12,
	december: 12,
};

function isValidCalendarDate(year, month, day) {
	if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const dt = new Date(Date.UTC(year, month - 1, day));
	return (
		dt.getUTCFullYear() === year &&
		dt.getUTCMonth() + 1 === month &&
		dt.getUTCDate() === day
	);
}

/**
 * Mengonversi tanggal format Indonesia ("19 Desember 2026"), DD/MM/YYYY, atau ISO
 * menjadi string "YYYY-MM-DD" untuk <input type="date">. Mengembalikan "" jika kosong/tidak valid.
 */
export function parseIndoOrIsoDateToYmd(value) {
	const raw = String(value || '').trim();
	if (!raw || raw === '-') return '';

	// 1. YYYY-MM-DD atau ISO timestamp
	const ymdMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(raw);
	if (ymdMatch) {
		const y = Number(ymdMatch[1]);
		const m = Number(ymdMatch[2]);
		const d = Number(ymdMatch[3]);
		if (isValidCalendarDate(y, m, d)) {
			return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
		}
		return '';
	}

	// 2. DD/MM/YYYY atau DD-MM-YYYY
	const dmyNumMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(raw);
	if (dmyNumMatch) {
		const d = Number(dmyNumMatch[1]);
		const m = Number(dmyNumMatch[2]);
		const y = Number(dmyNumMatch[3]);
		if (isValidCalendarDate(y, m, d)) {
			return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
		}
		return '';
	}

	// 3. "19 Desember 2026" atau "19 Des 2026"
	const textMatch = /^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/.exec(raw);
	if (textMatch) {
		const d = Number(textMatch[1]);
		const m = MONTH_INDEX_MAP[textMatch[2].toLowerCase()];
		const y = Number(textMatch[3]);
		if (m && isValidCalendarDate(y, m, d)) {
			return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
		}
		return '';
	}

	return '';
}

/**
 * Mengonversi nilai "YYYY-MM-DD" (dari <input type="date">) atau teks tanggal valid
 * menjadi format baku Indonesia "D Bulan YYYY" (contoh: "19 Desember 2026").
 */
export function formatYmdOrIndoDateToIndo(value) {
	const raw = String(value || '').trim();
	if (!raw || raw === '-') return '';

	const ymd = parseIndoOrIsoDateToYmd(raw);
	if (ymd) {
		const [yStr, mStr, dStr] = ymd.split('-');
		const y = Number(yStr);
		const m = Number(mStr);
		const d = Number(dStr);
		if (m >= 1 && m <= 12) {
			return `${d} ${MONTH_NAMES_ID[m - 1]} ${y}`;
		}
	}

	return raw;
}

export function formatIndoDateFromDate(dateObj) {
	if (!dateObj || Number.isNaN(dateObj.getTime())) return '';
	return `${dateObj.getDate()} ${MONTH_NAMES_ID[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
}

export function normalizeTitimangsaSemester(semester) {
	return Number(semester) === 2 ? 2 : 1;
}

export function makeTitimangsaKey(tahunAjaran, semester) {
	const ta = String(tahunAjaran || '').trim();
	if (!ta) return '';
	const sem = normalizeTitimangsaSemester(semester);
	return `${ta}__sem_${sem}`;
}

export function normalizeTitimangsaEntry(raw = {}, updatedBy = '') {
	const tahunAjaran = String(raw.tahun_ajaran || '').trim();
	const semester = normalizeTitimangsaSemester(raw.semester);
	const key = makeTitimangsaKey(tahunAjaran, semester);
	if (!key) return null;

	return {
		key,
		tahun_ajaran: tahunAjaran,
		semester,
		tempat_rapor: String(raw.tempat_rapor || '').trim(),
		tanggal_rapor: formatYmdOrIndoDateToIndo(raw.tanggal_rapor),
		nama_kepsek: String(raw.nama_kepsek || '').trim(),
		nip_kepsek: String(raw.nip_kepsek || '').trim(),
		updated_by: String(raw.updated_by || updatedBy || '').trim(),
		updated_at: raw.updated_at || new Date().toISOString(),
	};
}

export function sortTitimangsaList(periodeMap = {}) {
	return Object.values(periodeMap || {})
		.filter((item) => item && item.tahun_ajaran)
		.sort((a, b) => {
			const ya = parseInt(String(a.tahun_ajaran).split('/')[0], 10) || 0;
			const yb = parseInt(String(b.tahun_ajaran).split('/')[0], 10) || 0;
			if (yb !== ya) return yb - ya;
			return normalizeTitimangsaSemester(b.semester) - normalizeTitimangsaSemester(a.semester);
		});
}

export function matchesExpectedTitimangsaYear(dateStr, tahunAjaran, semester) {
	if (!dateStr || !String(dateStr).trim()) return false;
	const rawYearParts = String(tahunAjaran || '')
		.split('/')
		.map((s) => parseInt(s.trim(), 10))
		.filter((n) => !Number.isNaN(n));
	if (rawYearParts.length === 0) return true;

	const sem = normalizeTitimangsaSemester(semester);
	const expectedYear = sem === 2 ? rawYearParts[1] || rawYearParts[0] + 1 : rawYearParts[0];
	const yearMatch = String(dateStr).match(/\b(20\d{2})\b/);
	if (!yearMatch) return true;
	return parseInt(yearMatch[1], 10) === expectedYear;
}

/**
 * Meresolusi tempat, tanggal titimangsa, nama kepsek, dan NIP kepsek secara deterministik
 * untuk periode (tahunAjaran, semester) tertentu.
 */
export function resolveTitimangsaForPeriod({
	tahunAjaran,
	semester,
	periodeMap = {},
	setRapor = {},
	extraSet = {},
	profil = {},
	taRow = null,
} = {}) {
	const sem = normalizeTitimangsaSemester(semester);
	const key = makeTitimangsaKey(tahunAjaran, sem);
	const resolvedMap = periodeMap && typeof periodeMap === 'object' ? periodeMap : extraSet?.periode_map || {};
	const periodEntry = key ? resolvedMap?.[key] || null : null;

	const defaultTempat =
		setRapor?.tempat_rapor || extraSet?.tempat_rapor || profil?.kota_kabupaten || 'Kuala Gading';
	const defaultKepsekNama = setRapor?.nama_kepsek || extraSet?.nama_kepsek || profil?.nama_kepsek || '';
	const defaultKepsekNip = setRapor?.nip_kepsek || extraSet?.nip_kepsek || profil?.nip_kepsek || '-';

	let tempatRapor = periodEntry?.tempat_rapor || defaultTempat;
	let tanggalRapor = periodEntry?.tanggal_rapor || '';
	let isTitimangsaOfficial = Boolean(tanggalRapor);
	const namaKepsek = periodEntry?.nama_kepsek || defaultKepsekNama;
	const nipKepsek = periodEntry?.nip_kepsek || defaultKepsekNip;

	// Kompatibilitas lama: cek rapor_pengaturan / rapor_settings global bila tahunnya cocok
	if (!tanggalRapor) {
		const legacyDate =
			sem === 2
				? setRapor?.tanggal_rapor_genap || extraSet?.tanggal_rapor_genap
				: setRapor?.tanggal_rapor_ganjil || setRapor?.tanggal_rapor || extraSet?.tanggal_rapor_ganjil;
		if (matchesExpectedTitimangsaYear(legacyDate, tahunAjaran, sem)) {
			tanggalRapor = String(legacyDate).trim();
			isTitimangsaOfficial = true;
		}
	}

	// Fallback 2: tanggal_selesai dari master tahun_ajar
	if (!tanggalRapor && taRow?.tanggal_selesai) {
		const formattedEnd = formatYmdOrIndoDateToIndo(taRow.tanggal_selesai);
		if (formattedEnd) {
			tanggalRapor = formattedEnd;
		}
	}

	// Fallback 3: akhir semester standar berdasar tahunajaran
	if (!tanggalRapor) {
		const rawYearStr = String(tahunAjaran || taRow?.nama || '2026/2027');
		const yearParts = rawYearStr
			.split('/')
			.map((s) => parseInt(s.trim(), 10))
			.filter((n) => !Number.isNaN(n));
		const year1 = yearParts[0] || new Date().getFullYear();
		const year2 = yearParts[1] || year1 + 1;
		tanggalRapor = sem === 2 ? `26 Juni ${year2}` : `20 Desember ${year1}`;
	}

	return {
		tempatRapor: String(tempatRapor || 'Kuala Gading').trim(),
		tanggalRapor: formatYmdOrIndoDateToIndo(tanggalRapor) || String(tanggalRapor).trim(),
		isTitimangsaOfficial,
		namaKepsek: String(namaKepsek || '').trim(),
		nipKepsek: String(nipKepsek || '-').trim(),
		source: periodEntry?.tanggal_rapor ? 'periode_map' : isTitimangsaOfficial ? 'global_legacy' : 'fallback',
	};
}
