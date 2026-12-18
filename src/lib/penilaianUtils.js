/**
 * Helper terpusat untuk normalisasi nilai, perhitungan mode jumlah benar,
 * pengelompokan kategori penilaian, resolusi KKM, serta aturan agregasi dua tingkat.
 */
import { DEFAULT_KKTP_BY_TINGKAT, extractTingkatRoman } from '@/utils/erapor';

/**
 * Mengecek apakah nilai terisi secara sah (angka 0 dianggap sah).
 * @param {unknown} val
 * @returns {boolean}
 */
export function isValidScore(val) {
	if (val === null || val === undefined) return false;
	if (typeof val === 'string' && val.trim() === '') return false;
	const num = Number(val);
	return Number.isFinite(num);
}

/**
 * Mengonversi input menjadi angka valid atau null jika kosong/tidak valid.
 * @param {unknown} val
 * @returns {number|null}
 */
export function parseNumericScore(val) {
	return isValidScore(val) ? Number(val) : null;
}

/**
 * Membatasi nilai agar tetap berada di rentang [min, max].
 * @param {number} val
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clampScore(val, min = 0, max = 100) {
	const num = Number(val);
	if (!Number.isFinite(num)) return min;
	return Math.min(Math.max(num, min), max);
}

/**
 * Menghitung skor dari jumlah jawaban benar, total soal, dan skala maksimal.
 * Skala maksimal dibatasi 1..100 agar konsisten dengan standar nilai rapor.
 *
 * @param {number|string} benar
 * @param {number|string} [totalSoal=100]
 * @param {number|string} [skalaMaks=100]
 * @param {'round'|'decimal_1'|'decimal_2'} [pembulatan='decimal_1']
 * @returns {number|''}
 */
export function calcNilaiFromBenar(benar, totalSoal = 100, skalaMaks = 100, pembulatan = 'decimal_1') {
	if (!isValidScore(benar)) return '';
	const b = Number(benar);
	const t = Number(totalSoal) || 100;
	const rawSkala = Number(skalaMaks) || 100;
	const s = clampScore(rawSkala, 1, 100);
	if (t <= 0) return '';

	const clampedBenar = clampScore(b, 0, t);
	const calculated = clampScore((clampedBenar / t) * s, 0, 100);

	if (pembulatan === 'round') return Math.round(calculated);
	if (pembulatan === 'decimal_2') return parseFloat(calculated.toFixed(2));
	return parseFloat(calculated.toFixed(1));
}

/**
 * Mengecek apakah sebuah tugas merupakan hasil sinkronisasi Tugas Online (`TGS-ONLINE-...`).
 *
 * @param {string|null|undefined} tugasId
 * @returns {boolean}
 */
export function isOnlineTaskId(tugasId) {
	return String(tugasId || '').startsWith('TGS-ONLINE-');
}

/**
 * Mengembalikan judul tampilan tugas secara seragam.
 * Untuk Tugas Online (`TGS-ONLINE-...`), judul tugas online tersimpan pada `deskripsi`
 * sementara `kategori` berisi kategori asesmen (`Formatif`/`Sumatif`).
 * Untuk tugas reguler, judul tugas tersimpan pada `kategori`.
 *
 * @param {object|null|undefined} task
 * @param {string} [fallback='Tanpa Judul']
 * @returns {string}
 */
export function getTaskDisplayTitle(task, fallback = 'Tanpa Judul') {
	if (!task) return fallback;
	if (isOnlineTaskId(task.tugas_id)) {
		return task.deskripsi || task.kategori || 'Tugas Online';
	}
	return task.kategori || task.deskripsi || fallback;
}

/**
 * Mengembalikan himpunan unik `siswa_id` siswa aktif yang memiliki nilai valid.
 * Siswa boyong/non-aktif (tidak termasuk `activeStudentIds`) dan entri duplikat diabaikan
 * agar jumlah siswa ternilai tidak melebihi total siswa aktif di kelas.
 *
 * @param {Array<object>} [scores=[]]
 * @param {Set<string>|Array<string>} [activeStudentIds=[]]
 * @returns {Set<string>}
 */
export function getActiveGradedStudentIds(scores = [], activeStudentIds = []) {
	const activeSet =
		activeStudentIds instanceof Set
			? activeStudentIds
			: new Set(Array.from(activeStudentIds || []).map((id) => String(id)));
	const gradedIds = new Set();

	(scores || []).forEach((row) => {
		if (!row || row.siswa_id === undefined || row.siswa_id === null) return;
		if (!isValidScore(row.nilai)) return;
		const sid = String(row.siswa_id);
		if (activeSet.has(sid)) {
			gradedIds.add(sid);
		}
	});

	return gradedIds;
}

/**
 * Menyaring baris nilai valid menjadi maksimal satu baris per siswa aktif di kelas terkait.
 * Digunakan pada tabel monitoring agar siswa boyong/non-aktif maupun entri duplikat
 * tidak ikut terhitung dalam jumlah siswa ternilai maupun rata-rata kelas.
 *
 * @param {Array<object>} [scores=[]]
 * @param {Set<string>|Array<string>|null} [activeStudentIds=null]
 * @returns {Array<object>}
 */
export function getActiveGradedScoreRows(scores = [], activeStudentIds = null) {
	const rawValid = (scores || []).filter((row) => row && isValidScore(row.nilai));
	if (activeStudentIds === null || activeStudentIds === undefined) {
		return rawValid;
	}
	const gradedIds = getActiveGradedStudentIds(rawValid, activeStudentIds);
	const seen = new Set();
	const result = [];
	rawValid.forEach((row) => {
		if (row.siswa_id === undefined || row.siswa_id === null) return;
		const sid = String(row.siswa_id);
		if (!gradedIds.has(sid) || seen.has(sid)) return;
		seen.add(sid);
		result.push(row);
	});
	return result;
}

/**
 * Menentukan apakah entri tugas bersifat non-akademik (mis. Sikap/Spiritual dari Tugas Online)
 * agar tidak ikut dirata-rata ke dalam nilai angka akademik.
 *
 * @param {object} task
 * @returns {boolean}
 */
export function isNonAcademicTask(task) {
	if (!task) return false;
	const typeLower = String(task.type || '').trim().toLowerCase();
	const katLower = String(task.kategori || '').trim().toLowerCase();
	const isOnlineTask = isOnlineTaskId(task.tugas_id);

	if (typeLower === 'sikap' || typeLower === 'spiritual') return true;
	if (isOnlineTask && (katLower === 'sikap' || katLower === 'spiritual')) return true;
	return false;
}

/**
 * Mengklasifikasikan tugas ke komponen 'harian' (Formatif), 'sumatif' (Sumatif), atau 'uas' (SAS).
 *
 * @param {object} task
 * @returns {'harian'|'sumatif'|'uas'}
 */
export function classifyTaskCategory(task) {
	const typeLower = String(task?.type || '').trim().toLowerCase();
	const textFallback = [task?.kategori, task?.judul, task?.deskripsi]
		.filter(Boolean)
		.join(' ')
		.toLowerCase();

	if (typeLower === 'sas' || typeLower === 'uas' || typeLower === 'pas') {
		return 'uas';
	}
	if (typeLower === 'sumatif' || typeLower === 'pts' || typeLower === 'uts' || typeLower === 'sts') {
		return 'sumatif';
	}
	if (
		typeLower === 'formatif' ||
		typeLower === 'harian' ||
		typeLower === 'tugas' ||
		typeLower === 'kuis' ||
		typeLower === 'tugas kelompok' ||
		typeLower === 'proyek' ||
		typeLower === 'praktik'
	) {
		return 'harian';
	}

	// Fallback teks untuk tipe umum seperti 'Tugas Online' atau kosong
	if (
		/\b(sas|uas|pas)\b/i.test(textFallback) ||
		textFallback.includes('akhir semester')
	) {
		return 'uas';
	}
	if (
		textFallback.includes('sumatif') ||
		/\b(pts|uts|sts)\b/i.test(textFallback) ||
		textFallback.includes('tengah semester')
	) {
		return 'sumatif';
	}

	return 'harian';
}

/**
 * Mengelompokkan tugas dan nilai siswa ke dalam kategori Formatif, Sumatif, dan SAS.
 * Daftar tugas dibentuk dari `tugasList` agar tugas yang belum memiliki banyak nilai tetap terhitung
 * sebagai kewajiban kelas. Mendeteksi pula tugas yang belum terisi 100% siswa aktif.
 *
 * @param {Array<object>} [tugasList=[]]
 * @param {Array<object>} [scoresList=[]]
 * @param {object} [options={}]
 * @param {Array<string>} [options.activeStudentIds]
 * @returns {{ harian: Array, sumatif: Array, uas: Array, all: Array, incompleteTasks: Array }}
 */
export function buildCategorizedAssignments(tugasList = [], scoresList = [], options = {}) {
	const groups = new Map();

	(tugasList || []).forEach((t) => {
		if (!t?.tugas_id || isNonAcademicTask(t)) return;
		const title = getTaskDisplayTitle(t);

		groups.set(String(t.tugas_id), {
			id: t.tugas_id,
			title,
			date: t.tanggal || '',
			category: classifyTaskCategory(t),
			type: classifyTaskCategory(t),
			rawType: t.type || '',
			scores: [],
		});
	});

	// Fallback jika caller hanya memiliki rows gabungan (nilaiList) tanpa tugasList terpisah
	(scoresList || []).forEach((row) => {
		if (!row?.tugas_id || isNonAcademicTask(row)) return;
		const tid = String(row.tugas_id);
		if (!groups.has(tid)) {
			const title = getTaskDisplayTitle(row);
			const cat = classifyTaskCategory(row);
			groups.set(tid, {
				id: row.tugas_id,
				title,
				date: row.tanggal || '',
				category: cat,
				type: cat,
				rawType: row.type || '',
				scores: [],
			});
		}

		const score = parseNumericScore(row.nilai);
		if (score !== null && row.siswa_id !== undefined && row.siswa_id !== null) {
			groups.get(tid).scores.push({
				siswa_id: String(row.siswa_id),
				nilai: score,
			});
		}
	});

	const all = Array.from(groups.values());
	const activeSet = Array.isArray(options.activeStudentIds) && options.activeStudentIds.length > 0
		? new Set(options.activeStudentIds.map((id) => String(id)))
		: null;

	const incompleteTasks = [];
	if (activeSet) {
		all.forEach((task) => {
			const filledStudentIds = new Set(
				task.scores
					.map((s) => String(s.siswa_id))
					.filter((sid) => activeSet.has(sid))
			);
			if (filledStudentIds.size < activeSet.size) {
				incompleteTasks.push({
					tugas_id: task.id,
					title: task.title,
					date: task.date,
					category: task.category,
					filledCount: filledStudentIds.size,
					totalStudents: activeSet.size,
					missingCount: activeSet.size - filledStudentIds.size,
				});
			}
		});
	}

	return {
		harian: all.filter((a) => a.category === 'harian'),
		sumatif: all.filter((a) => a.category === 'sumatif'),
		uas: all.filter((a) => a.category === 'uas'),
		all,
		incompleteTasks,
	};
}

/**
 * Membangun lookup map O(1) skor siswa per tugas (`taskId -> siswaId -> nilai`).
 *
 * @param {Array<object>} [tasks=[]]
 * @returns {Map<string, Map<string, number>>}
 */
export function buildTaskScoreLookup(tasks = []) {
	const map = new Map();
	(tasks || []).forEach((task) => {
		if (!task?.id) return;
		const scoreMap = new Map();
		(task.scores || []).forEach((sc) => {
			if (sc?.siswa_id !== undefined && sc?.siswa_id !== null && sc?.nilai !== undefined && sc?.nilai !== null) {
				scoreMap.set(String(sc.siswa_id), sc.nilai);
			}
		});
		map.set(String(task.id), scoreMap);
	});
	return map;
}

/**
 * Aturan Tingkat 1: Menghitung rata-rata siswa di dalam satu kategori tugas.
 *
 * @param {Array<object>} assignList
 * @param {string} siswaId
 * @param {object} [options={}]
 * @param {boolean} [options.countMissingAsZero=true] Jika true, pembagi = total tugas kelas (`assignList.length`).
 * @returns {number|null} null jika kategori tersebut memang tidak punya tugas di kelas.
 */
export function calculateCategoryAverage(assignList, siswaId, options = {}) {
	if (!assignList || assignList.length === 0) return null;
	const { countMissingAsZero = true } = options;
	const targetSid = String(siswaId);

	let total = 0;
	let filledCount = 0;

	assignList.forEach((task) => {
		const scoreObj = (task.scores || []).find((s) => String(s.siswa_id) === targetSid);
		const num = scoreObj ? parseNumericScore(scoreObj.nilai) : null;
		if (num !== null) {
			total += num;
			filledCount += 1;
		}
	});

	if (countMissingAsZero) {
		return total / assignList.length;
	}
	return filledCount > 0 ? total / filledCount : null;
}

/**
 * Aturan Tingkat 2: Menggabungkan nilai Formatif, Sumatif, dan SAS menjadi Nilai Akhir.
 * Komponen yang memang tidak diadakan di kelas (nilai null) tidak menghukum kelas dengan 0,
 * melainkan dinormalisasi ke komponen aktif saja.
 *
 * @param {object} params
 * @param {number|null} params.harian
 * @param {number|null} params.sumatif
 * @param {number|null} params.uas
 * @param {{ harian?: number, sumatif?: number, uas?: number }} [params.bobot]
 * @param {'persentase'|'sederhana'} [params.calcMethod='persentase']
 * @returns {number}
 */
export function calculateFinalWeightedScore({
	harian,
	sumatif,
	uas,
	bobot = { harian: 50, sumatif: 25, uas: 25 },
	calcMethod = 'persentase',
}) {
	const components = [
		{ value: harian, weight: Number(bobot?.harian) || 0 },
		{ value: sumatif, weight: Number(bobot?.sumatif) || 0 },
		{ value: uas, weight: Number(bobot?.uas) || 0 },
	];

	if (calcMethod === 'sederhana') {
		const filled = components.filter((c) => c.value !== null && c.value !== undefined);
		if (filled.length === 0) return 0;
		const sum = filled.reduce((acc, c) => acc + c.value, 0);
		return parseFloat((sum / filled.length).toFixed(2));
	}

	const activeComponents = components.filter((c) => c.value !== null && c.value !== undefined && c.weight > 0);
	const activeWeightSum = activeComponents.reduce((acc, c) => acc + c.weight, 0);

	if (activeWeightSum <= 0) {
		const filled = components.filter((c) => c.value !== null && c.value !== undefined);
		if (filled.length === 0) return 0;
		const sum = filled.reduce((acc, c) => acc + c.value, 0);
		return parseFloat((sum / filled.length).toFixed(2));
	}

	const weightedTotal = activeComponents.reduce((acc, c) => acc + (c.value * c.weight), 0);
	return parseFloat((weightedTotal / activeWeightSum).toFixed(2));
}

/**
 * Mengonversi nilai akhir asli ke rentang target secara linear (0..100).
 *
 * @param {number} score
 * @param {{ useConversion?: boolean, ncMin?: number, ncMax?: number, nhMin?: number, nhMax?: number }} [convertConfig]
 * @returns {number}
 */
export function calculateLinearConversion(score, convertConfig = {}) {
	if (!convertConfig?.useConversion) {
		return parseFloat(clampScore(score, 0, 100).toFixed(2));
	}
	const { ncMin = 0, ncMax = 100, nhMin = 75, nhMax = 95 } = convertConfig;
	if (ncMax - ncMin === 0) {
		return parseFloat(clampScore(score, 0, 100).toFixed(2));
	}
	const converted = nhMin + ((score - ncMin) / (ncMax - ncMin)) * (nhMax - nhMin);
	return parseFloat(clampScore(converted, 0, 100).toFixed(2));
}

/**
 * Menghitung ringkasan nilai lengkap seluruh siswa dalam kelas untuk rekap dan e-rapor.
 *
 * @param {object} params
 * @param {Array<object>} params.siswaList
 * @param {{ harian: Array, sumatif: Array, uas: Array }} params.assignments
 * @param {{ harian: number, sumatif: number, uas: number }} params.bobot
 * @param {'persentase'|'sederhana'} [params.calcMethod='persentase']
 * @param {object} [params.convertConfig]
 * @param {boolean} [params.countMissingAsZero=true]
 * @returns {Array<object>}
 */
export function calculateStudentGradesList({
	siswaList = [],
	assignments = { harian: [], sumatif: [], uas: [] },
	bobot = { harian: 50, sumatif: 25, uas: 25 },
	calcMethod = 'persentase',
	convertConfig = { useConversion: false },
	countMissingAsZero = true,
}) {
	const allTasks = [
		...(assignments.harian || []),
		...(assignments.sumatif || []),
		...(assignments.uas || []),
	];
	const hasAnyTask = allTasks.length > 0;
	const scoreLookup = buildTaskScoreLookup(allTasks);

	return (siswaList || []).map((siswa) => {
		const sid = siswa.siswa_id ?? siswa.id;
		const sidStr = String(sid);
		const hasAnyScore = allTasks.some((task) => {
			const val = scoreLookup.get(String(task.id))?.get(sidStr);
			return val !== undefined && val !== null;
		});

		const harian = calculateCategoryAverage(assignments.harian, sid, { countMissingAsZero });
		const sumatif = calculateCategoryAverage(assignments.sumatif, sid, { countMissingAsZero });
		const uas = calculateCategoryAverage(assignments.uas, sid, { countMissingAsZero });

		const finalOrig = calculateFinalWeightedScore({
			harian,
			sumatif,
			uas,
			bobot,
			calcMethod,
		});

		// Cegah siswa yang sama sekali belum memiliki nilai tugas terangkat ke nhMin (mis. 75) saat konversi aktif
		const finalConvert =
			convertConfig?.useConversion && !hasAnyScore
				? 0
				: calculateLinearConversion(finalOrig, convertConfig);

		return {
			...siswa,
			harian,
			sumatif,
			uas,
			finalOrig,
			finalConvert,
			hasAnyScore,
			hasAnyTask,
		};
	});
}

/**
 * Mengekstrak PIN Tugas Online dari `tugas_id` berformat `TGS-ONLINE-{PIN}-{KELAS}`.
 *
 * @param {string|null|undefined} tugasId
 * @returns {string|null}
 */
export function extractOnlineTaskPin(tugasId) {
	const match = String(tugasId || '').trim().match(/^TGS-ONLINE-([^-]+)/i);
	return match ? match[1].toUpperCase() : null;
}

/**
 * Mengembalikan label kategori standar ('Formatif' | 'Sumatif' | 'SAS') dari metadata tugas.
 *
 * @param {object} task
 * @returns {'Formatif'|'Sumatif'|'SAS'}
 */
export function getStandardCategoryLabel(task) {
	const cat = classifyTaskCategory(task);
	if (cat === 'uas') return 'SAS';
	if (cat === 'sumatif') return 'Sumatif';
	return 'Formatif';
}

import { normalizeKktpTingkatKey } from '@/lib/jenjangUtils';

/**
 * Membangun peta KKTP O(1) berindeks `${mapelLower}_${tingkat}` dari daftar `/api/kktp`.
 * Menormalkan tingkat ('10' -> 'X', '7' -> 'VII', dst) agar selalu cocok dengan extractTingkatRoman.
 *
 * @param {Array<object>} [kktpList=[]]
 * @returns {Record<string, number>}
 */
export function buildKktpLookup(kktpList = []) {
	const map = {};
	(kktpList || []).forEach((item) => {
		const tingkat = normalizeKktpTingkatKey(item?.tingkat_kelas);
		const val = Number(item?.nilai_kktp);
		if (!tingkat || Number.isNaN(val)) return;
		if (item?.mapel?.mapel) {
			map[`${String(item.mapel.mapel).toLowerCase().trim()}_${tingkat}`] = val;
		}
		if (item?.mapel_id) {
			map[`${String(item.mapel_id).toLowerCase().trim()}_${tingkat}`] = val;
		}
	});
	return map;
}

/**
 * Menentukan nilai KKM/KKTP untuk sebuah tugas berdasarkan kelas dan mata pelajaran,
 * dengan fallback ke standar sekolah per jenjang (VII=70, VIII=72, IX=75).
 *
 * @param {object} params
 * @param {string} [params.kelas]
 * @param {string} [params.mapel]
 * @param {string|null} [params.mapelId]
 * @param {Array<object>|null} [params.kktpList]
 * @param {Record<string, number>|null} [params.kktpMap]
 * @returns {number}
 */
export function resolveTaskKkm({ kelas = '', mapel = '', mapelId = null, kktpList = null, kktpMap = null } = {}) {
	const tingkat = extractTingkatRoman(kelas);
	const fallback = DEFAULT_KKTP_BY_TINGKAT[tingkat] || 75;
	const lookup = kktpMap || (kktpList ? buildKktpLookup(kktpList) : null);
	if (!lookup) return fallback;

	const byId = mapelId ? lookup[`${String(mapelId).toLowerCase().trim()}_${tingkat}`] : undefined;
	const byName = mapel ? lookup[`${String(mapel).toLowerCase().trim()}_${tingkat}`] : undefined;
	const resolved = byId ?? byName;

	return resolved !== undefined && resolved !== null && !Number.isNaN(Number(resolved))
		? Number(resolved)
		: fallback;
}

/**
 * Menghitung ringkasan siswa aktif yang belum dinilai serta siswa yang nilainya masih di bawah KKM.
 * Menerima skor berupa array baris `{ siswa_id, nilai }` maupun objek peta `{ [siswaId]: nilai }`.
 *
 * @param {object} params
 * @returns {{
 *   kkm: number,
 *   activeTotal: number,
 *   gradedCount: number,
 *   unscoredCount: number,
 *   belowKkmCount: number,
 *   gradedStudents: Array,
 *   unscoredStudents: Array,
 *   belowKkmStudents: Array
 * }}
 */
export function buildTaskCompletionSummary({ activeStudents = [], scores = [], kkm = 75 } = {}) {
	const kkmNum = Number(kkm);
	const threshold = Number.isFinite(kkmNum) ? kkmNum : 75;
	const activeList = (activeStudents || []).filter((s) => !s?.status || s.status === 'Aktif');
	const scoreMap = new Map();

	if (Array.isArray(scores)) {
		scores.forEach((row) => {
			if (!row || row.siswa_id === undefined || row.siswa_id === null) return;
			if (!isValidScore(row.nilai)) return;
			scoreMap.set(String(row.siswa_id), Number(row.nilai));
		});
	} else if (scores && typeof scores === 'object') {
		Object.entries(scores).forEach(([sid, val]) => {
			if (isValidScore(val)) {
				scoreMap.set(String(sid), Number(val));
			}
		});
	}

	const gradedStudents = [];
	const unscoredStudents = [];
	const belowKkmStudents = [];

	activeList.forEach((s) => {
		const sid = String(s.id);
		const info = {
			id: s.id,
			nama_lengkap: s.nama_lengkap || s.nama || '-',
			nis: s.nis || '',
		};
		if (!scoreMap.has(sid)) {
			unscoredStudents.push(info);
			return;
		}
		const numericNilai = scoreMap.get(sid);
		const gradedEntry = { ...info, nilai: numericNilai };
		gradedStudents.push(gradedEntry);
		if (numericNilai < threshold) {
			belowKkmStudents.push(gradedEntry);
		}
	});

	belowKkmStudents.sort(
		(a, b) => a.nilai - b.nilai || String(a.nama_lengkap).localeCompare(String(b.nama_lengkap), 'id')
	);

	return {
		kkm: threshold,
		activeTotal: activeList.length,
		gradedCount: gradedStudents.length,
		unscoredCount: unscoredStudents.length,
		belowKkmCount: belowKkmStudents.length,
		gradedStudents,
		unscoredStudents,
		belowKkmStudents,
	};
}
