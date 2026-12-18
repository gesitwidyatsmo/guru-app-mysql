/**
 * Helper untuk pengelolaan data "Diterima di sekolah ini" (kelas awal & tanggal masuk)
 * serta pemetaan kolom Excel / isi massal siswa tanpa menimpa data khusus siswa pindahan.
 */

function pad2(num) {
	return String(num).padStart(2, '0');
}

const MONTH_NAME_TO_NUM = {
	jan: 1, januari: 1, january: 1,
	feb: 2, februari: 2, february: 2, peb: 2, pebruari: 2,
	mar: 3, maret: 3, march: 3,
	apr: 4, april: 4,
	mei: 5, may: 5,
	jun: 6, juni: 6, june: 6,
	jul: 7, juli: 7, july: 7,
	agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
	sep: 9, sept: 9, september: 9,
	okt: 10, oktober: 10, oct: 10, october: 10,
	nov: 11, nop: 11, november: 11, nopember: 11,
	des: 12, desember: 12, dec: 12, december: 12,
};

function expandTwoDigitYear(yy) {
	return yy <= 49 ? 2000 + yy : 1900 + yy;
}

/**
 * Menormalkan berbagai format tanggal (ISO YYYY-MM-DD, serial Excel, DD/MM/YYYY, DD-MM-YYYY, DD-MMM-YY)
 * menjadi string 'YYYY-MM-DD' yang aman untuk kolom PostgreSQL DATE.
 * @param {string|number|Date|null|undefined} raw
 * @returns {string|null}
 */
export function normalizeDateInput(raw) {
	if (raw === null || raw === undefined || raw === '') return null;

	if (raw instanceof Date) {
		if (Number.isNaN(raw.getTime())) return null;
		return `${raw.getFullYear()}-${pad2(raw.getMonth() + 1)}-${pad2(raw.getDate())}`;
	}

	if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 100000) {
		// Excel serial number (epoch 1899-12-30 UTC)
		const utcMs = Math.round((raw - 25569) * 86400 * 1000);
		const d = new Date(utcMs);
		if (!Number.isNaN(d.getTime())) {
			return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
		}
	}

	const str = String(raw).trim();
	if (!str || str === '-') return null;

	// Numeric Excel serial passed as string
	if (/^\d{5}(\.\d+)?$/.test(str)) {
		const n = Number(str);
		if (n > 1000 && n < 100000) {
			return normalizeDateInput(n);
		}
	}

	// YYYY-MM-DD or ISO timestamp
	const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(str);
	if (isoMatch) {
		const year = Number(isoMatch[1]);
		const month = Number(isoMatch[2]);
		const day = Number(isoMatch[3]);
		if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
			return `${year}-${pad2(month)}-${pad2(day)}`;
		}
	}

	// DD/MM/YYYY or DD-MM-YYYY (juga mendukung tahun 2 digit seperti DD/MM/YY atau DD-MM-YY)
	const dmyMatch = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2}|\d{4})$/.exec(str);
	if (dmyMatch) {
		const day = Number(dmyMatch[1]);
		const month = Number(dmyMatch[2]);
		const rawYear = Number(dmyMatch[3]);
		const year = dmyMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
		if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
			return `${year}-${pad2(month)}-${pad2(day)}`;
		}
	}

	// DD-MMM-YY / DD-MMM-YYYY / DD MMM YYYY (bahasa Indonesia maupun Inggris, mis. 13-Jul-26, 13-Agu-26, 13 Juli 2026)
	const dMonYMatch = /^(\d{1,2})[\s\-\/]([a-zA-Z]+)[\s\-\/,]+(\d{2}|\d{4})$/.exec(str);
	if (dMonYMatch) {
		const day = Number(dMonYMatch[1]);
		const month = MONTH_NAME_TO_NUM[dMonYMatch[2].toLowerCase()];
		const rawYear = Number(dMonYMatch[3]);
		const year = dMonYMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
		if (month && day >= 1 && day <= 31) {
			return `${year}-${pad2(month)}-${pad2(day)}`;
		}
	}

	const parsed = new Date(str);
	if (!Number.isNaN(parsed.getTime())) {
		return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
	}

	return null;
}

function getRowValueCaseInsensitive(row, candidateKeys) {
	if (!row || typeof row !== 'object') return undefined;
	const entries = Object.entries(row);
	for (const key of candidateKeys) {
		const target = key.toLowerCase();
		const found = entries.find(([k]) => String(k).trim().toLowerCase() === target);
		if (found && found[1] !== undefined && String(found[1]).trim() !== '') {
			return found[1];
		}
	}
	return undefined;
}

/**
 * Mengambil nilai diterima_di_kelas dan diterima_pada_tanggal dari baris Excel import siswa,
 * dengan fallback ke default opsional dari form import (jika ada).
 * @param {Object} row
 * @param {Object} [defaults]
 * @returns {{ diterima_di_kelas: string|null, diterima_pada_tanggal: string|null }}
 */
export function parseDiterimaFromExcelRow(row, defaults = {}) {
	const rawKelas = getRowValueCaseInsensitive(row, [
		'Diterima di Kelas',
		'diterima_di_kelas',
		'Kelas Diterima',
		'Kelas Awal',
	]);
	const rawTanggal = getRowValueCaseInsensitive(row, [
		'Tanggal Diterima',
		'diterima_pada_tanggal',
		'Diterima Pada Tanggal',
		'Tanggal Masuk',
	]);

	const defaultKelas = String(defaults.diterima_di_kelas || '').trim();
	const defaultTanggal = normalizeDateInput(defaults.diterima_pada_tanggal);

	const resolvedKelas = rawKelas !== undefined ? String(rawKelas).trim() : defaultKelas;
	const resolvedTanggal = rawTanggal !== undefined ? normalizeDateInput(rawTanggal) : defaultTanggal;

	return {
		diterima_di_kelas: resolvedKelas || null,
		diterima_pada_tanggal: resolvedTanggal || null,
	};
}

/**
 * Menghitung daftar pembaruan per-siswa untuk pengisian massal data diterima sekolah.
 * Saat `overwriteExisting` false (default), field siswa yang sudah terisi (mis. siswa pindahan)
 * tidak akan ditimpa.
 * @param {Array<Object>} students
 * @param {Object} options
 * @returns {{ toUpdate: Array<{ id: string, updates: Object }>, skippedCount: number }}
 */
export function buildMassalDiterimaUpdates(
	students = [],
	{ diterima_di_kelas = '', diterima_pada_tanggal = '', overwriteExisting = false } = {}
) {
	const targetKelas = String(diterima_di_kelas || '').trim();
	const targetTanggal = normalizeDateInput(diterima_pada_tanggal);
	const toUpdate = [];
	let skippedCount = 0;

	students.forEach((student) => {
		if (!student?.id) return;
		const currentKelas = String(student.diterima_di_kelas || '').trim();
		const currentTanggal = normalizeDateInput(student.diterima_pada_tanggal);

		const updates = {};
		if (targetKelas && (overwriteExisting || !currentKelas) && currentKelas !== targetKelas) {
			updates.diterima_di_kelas = targetKelas;
		}
		if (targetTanggal && (overwriteExisting || !currentTanggal) && currentTanggal !== targetTanggal) {
			updates.diterima_pada_tanggal = targetTanggal;
		}

		if (Object.keys(updates).length > 0) {
			toUpdate.push({ id: student.id, updates });
		} else {
			skippedCount += 1;
		}
	});

	return { toUpdate, skippedCount };
}
