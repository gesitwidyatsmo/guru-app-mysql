import { getTodayDateString, isSameHari, normalizeHariName } from './dateUtils';
import { checkJamOverlap, normalizeJamKe, parseJamPelajaran } from './absensiUtils';
import { getDayNameID } from './kbmRealtimeUtils';

const HARI_ORDER = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];

/**
 * Mengubah array slot angka menjadi format string ringkas.
 * Contoh: [1, 2] -> "1-2", [3] -> "3"
 * @param {number[]} slots
 * @returns {string}
 */
export const formatSlotsToJamKe = (slots = []) => {
	const clean = Array.from(new Set((slots || []).filter((n) => Number.isInteger(n) && n > 0))).sort((a, b) => a - b);
	if (clean.length === 0) return '';
	if (clean.length === 1) return String(clean[0]);
	return `${clean[0]}-${clean[clean.length - 1]}`;
};

const toMinutes = (timeStr) => {
	if (!timeStr) return Number.MAX_SAFE_INTEGER;
	const match = String(timeStr).match(/^(\d{1,2}):(\d{2})/);
	if (!match) return Number.MAX_SAFE_INTEGER;
	return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
};

const sortJadwalChronological = (list = []) => {
	return [...list].sort((a, b) => {
		const hariA = HARI_ORDER.indexOf(normalizeHariName(a.hari));
		const hariB = HARI_ORDER.indexOf(normalizeHariName(b.hari));
		if (hariA !== hariB) {
			if (hariA === -1) return 1;
			if (hariB === -1) return -1;
			return hariA - hariB;
		}

		const slotsA = parseJamPelajaran(a.jam_ke);
		const slotsB = parseJamPelajaran(b.jam_ke);
		const firstA = slotsA.length > 0 ? slotsA[0] : Number.MAX_SAFE_INTEGER;
		const firstB = slotsB.length > 0 ? slotsB[0] : Number.MAX_SAFE_INTEGER;
		if (firstA !== firstB) return firstA - firstB;

		return toMinutes(a.jam_mulai) - toMinutes(b.jam_mulai);
	});
};

/**
 * Menggabungkan entri jadwal yang berurutan (misal Jam 1 dan Jam 2 pada hari, kelas, dan mapel yang sama)
 * menjadi satu sesi mengajar utuh (misal Jam 1-2, 07:15 - 08:35).
 * @param {Array<Object>} jadwalList
 * @returns {Array<Object>}
 */
export const mergeConsecutiveJadwal = (jadwalList = []) => {
	if (!Array.isArray(jadwalList) || jadwalList.length === 0) return [];

	const sorted = sortJadwalChronological(jadwalList);
	const merged = [];

	for (const item of sorted) {
		if (!item || !item.kelas || !item.mapel) continue;

		const itemSlots = parseJamPelajaran(item.jam_ke);
		const normalizedJam = itemSlots.length > 0 ? formatSlotsToJamKe(itemSlots) : normalizeJamKe(item.jam_ke);
		const prev = merged[merged.length - 1];

		if (prev && itemSlots.length > 0 && prev._slots.length > 0) {
			const sameDay = isSameHari(prev.hari, item.hari);
			const sameKelas = String(prev.kelas).trim().toLowerCase() === String(item.kelas).trim().toLowerCase();
			const sameMapel = String(prev.mapel).trim().toLowerCase() === String(item.mapel).trim().toLowerCase();

			const prevMaxSlot = prev._slots[prev._slots.length - 1];
			const currMinSlot = itemSlots[0];
			const isContiguousOrOverlapping = currMinSlot <= prevMaxSlot + 1 && itemSlots[itemSlots.length - 1] >= prev._slots[0];

			if (sameDay && sameKelas && sameMapel && isContiguousOrOverlapping) {
				const combinedSlots = Array.from(new Set([...prev._slots, ...itemSlots])).sort((a, b) => a - b);
				prev._slots = combinedSlots;
				prev.jam_ke = formatSlotsToJamKe(combinedSlots);

				if (item.jam_mulai && (!prev.jam_mulai || toMinutes(item.jam_mulai) < toMinutes(prev.jam_mulai))) {
					prev.jam_mulai = item.jam_mulai;
				}
				if (item.jam_selesai && (!prev.jam_selesai || toMinutes(item.jam_selesai) > toMinutes(prev.jam_selesai))) {
					prev.jam_selesai = item.jam_selesai;
				}
				prev.sourceIds.push(item.id);
				continue;
			}
		}

		merged.push({
			...item,
			kelas: String(item.kelas).trim(),
			mapel: String(item.mapel).trim(),
			jam_ke: normalizedJam || String(item.jam_ke || '').trim(),
			sourceIds: [item.id].filter(Boolean),
			_slots: itemSlots,
		});
	}

	return merged.map(({ _slots, ...rest }) => rest);
};

/**
 * Mengambil daftar jadwal mengajar untuk tanggal tertentu (default hari ini WIB),
 * sudah terurut kronologis dan tergabung per blok sesi berurutan.
 * @param {Array<Object>} jadwalList
 * @param {string} [targetDateStr]
 * @returns {Array<Object>}
 */
export const getJadwalHariIni = (jadwalList = [], targetDateStr = getTodayDateString()) => {
	if (!Array.isArray(jadwalList) || jadwalList.length === 0) return [];
	const dayName = getDayNameID(targetDateStr);
	if (!dayName) return [];

	const todayRows = jadwalList.filter((item) => isSameHari(item?.hari, dayName));
	return mergeConsecutiveJadwal(todayRows);
};

/**
 * Mengelompokkan & menggabungkan seluruh jadwal user (semua hari) secara terurut.
 * @param {Array<Object>} jadwalList
 * @returns {Array<Object>}
 */
export const getAllMergedJadwal = (jadwalList = []) => {
	return mergeConsecutiveJadwal(jadwalList);
};

/**
 * Mencocokkan nilai string dari jadwal terhadap daftar opsi dropdown (case-insensitive & trim-safe).
 * @param {Array<Object>} options
 * @param {string} targetValue
 * @param {string[]} keys
 * @returns {string}
 */
export const matchOptionCaseInsensitive = (options = [], targetValue = '', keys = ['kelas', 'nama_kelas']) => {
	const cleanTarget = String(targetValue || '').trim();
	if (!cleanTarget) return '';
	const lowerTarget = cleanTarget.toLowerCase();

	for (const opt of options || []) {
		for (const k of keys) {
			const val = opt?.[k];
			if (val && String(val).trim().toLowerCase() === lowerTarget) {
				return String(val);
			}
		}
	}
	return cleanTarget;
};

const isSessionMatchingJadwal = (session, jadwalItem) => {
	if (!session || !jadwalItem) return false;
	const sameKelas = String(session.kelas || '').trim().toLowerCase() === String(jadwalItem.kelas || '').trim().toLowerCase();
	const sameMapel = String(session.mapel || '').trim().toLowerCase() === String(jadwalItem.mapel || '').trim().toLowerCase();
	if (!sameKelas || !sameMapel) return false;

	if (session.jam_ke && jadwalItem.jam_ke) {
		return checkJamOverlap(session.jam_ke, jadwalItem.jam_ke).isOverlap;
	}
	return true;
};

/**
 * Mencari apakah jadwal mengajar tertentu sudah memiliki entri jurnal pada tanggal target.
 * @param {Object} jadwalItem
 * @param {Array<Object>} journals
 * @param {string} targetDateStr
 * @returns {Object|null}
 */
export const findFilledJurnalForJadwal = (jadwalItem, journals = [], targetDateStr = getTodayDateString()) => {
	if (!jadwalItem || !Array.isArray(journals) || journals.length === 0) return null;
	return (
		journals.find((j) => {
			if (String(j.tanggal || '').slice(0, 10) !== String(targetDateStr || '').slice(0, 10)) return false;
			return isSessionMatchingJadwal(j, jadwalItem);
		}) || null
	);
};

/**
 * Mencari apakah jadwal mengajar tertentu sudah memiliki entri absensi mapel pada tanggal target.
 * @param {Object} jadwalItem
 * @param {Array<Object>} absensiSessions
 * @param {string} targetDateStr
 * @returns {Object|null}
 */
export const findSavedAbsensiForJadwal = (jadwalItem, absensiSessions = [], targetDateStr = getTodayDateString()) => {
	if (!jadwalItem || !Array.isArray(absensiSessions) || absensiSessions.length === 0) return null;
	return (
		absensiSessions.find((s) => {
			if (s.tanggal && String(s.tanggal).slice(0, 10) !== String(targetDateStr || '').slice(0, 10)) return false;
			return isSessionMatchingJadwal(s, jadwalItem);
		}) || null
	);
};

/**
 * Menghitung ringkasan beban mengajar mingguan dari daftar jadwal (sudah digabung per blok).
 * @param {Array<Object>} jadwalList
 * @returns {{ totalHari: number, totalSesi: number, totalJP: number, mergedList: Array<Object> }}
 */
export const computeJadwalSummary = (jadwalList = []) => {
	const mergedList = mergeConsecutiveJadwal(jadwalList);
	const hariSet = new Set();
	let totalJP = 0;

	for (const item of mergedList) {
		const hariNorm = normalizeHariName(item.hari);
		if (hariNorm) hariSet.add(hariNorm);
		const slots = parseJamPelajaran(item.jam_ke);
		totalJP += slots.length > 0 ? slots.length : 1;
	}

	return {
		totalHari: hariSet.size,
		totalSesi: mergedList.length,
		totalJP,
		mergedList,
	};
};

/**
 * Menghasilkan fingerprint deterministik dari daftar jadwal user agar sistem tahu
 * apakah jadwal berubah sejak terakhir kali dikonfirmasi oleh guru.
 * @param {Array<Object>} jadwalList
 * @returns {string}
 */
export const computeJadwalFingerprint = (jadwalList = []) => {
	if (!Array.isArray(jadwalList) || jadwalList.length === 0) return 'empty';
	const normalizedRows = jadwalList
		.map((item) => {
			const hari = normalizeHariName(item?.hari);
			const jamKe = normalizeJamKe(item?.jam_ke) || String(item?.jam_ke || '').trim();
			const kelas = String(item?.kelas || '').trim().toLowerCase();
			const mapel = String(item?.mapel || '').trim().toLowerCase();
			const mulai = String(item?.jam_mulai || '').trim().slice(0, 5);
			const selesai = String(item?.jam_selesai || '').trim().slice(0, 5);
			return `${hari}|${jamKe}|${kelas}|${mapel}|${mulai}-${selesai}`;
		})
		.sort();
	return normalizedRows.join(';');
};

