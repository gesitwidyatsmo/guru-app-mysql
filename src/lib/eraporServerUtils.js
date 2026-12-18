import { normStatus, parseJamPelajaran, calculateHariAlfa, evaluateDailyAttendance, isJumatOrLibur } from '@/lib/absensiUtils';
import { generateCapaianDeskripsi, isAutoCapaianMatch } from '@/lib/eraporCapaianUtils';
import { isEkskulMapel } from '@/lib/eraporEkskulUtils';
import { resolveSchoolJenjang, normalizeKktpTingkatKey } from '@/lib/jenjangUtils';
import { checkClassLock, fetchSiswaSafe, syncEkskulFromKuantitatif } from '@/utils/erapor';

/**
 * Menentukan rentang tanggal mulai & selesai untuk semester tertentu.
 * Memprioritaskan `tanggal_mulai` & `tanggal_selesai` dari baris `tahun_ajar`;
 * fallback ke konvensi tahun ajaran Indonesia (Sem 1: Jul-Des tahun_awal, Sem 2: Jan-Jun tahun_akhir).
 */
export function resolveSemesterDateRange(tahunAjaran = '', semester = 1, taRow = null) {
	const startRaw = taRow?.tanggal_mulai ? String(taRow.tanggal_mulai).slice(0, 10) : '';
	const endRaw = taRow?.tanggal_selesai ? String(taRow.tanggal_selesai).slice(0, 10) : '';
	if (startRaw && endRaw) {
		return { startDate: startRaw, endDate: endRaw };
	}

	const sem = parseInt(semester || '1', 10) === 2 ? 2 : 1;
	const parts = String(tahunAjaran || '')
		.split('/')
		.map((s) => parseInt(s.trim(), 10))
		.filter((n) => !Number.isNaN(n) && n >= 2000 && n <= 2100);

	if (parts.length > 0) {
		const year1 = parts[0];
		const year2 = parts[1] || year1 + 1;
		return sem === 2
			? { startDate: `${year2}-01-01`, endDate: `${year2}-06-30` }
			: { startDate: `${year1}-07-01`, endDate: `${year1}-12-31` };
	}

	return { startDate: startRaw || null, endDate: endRaw || null };
}

/**
 * Menghitung rekap Sakit, Izin, dan Alfa per siswa pada semester tertentu.
 * Memastikan hari yang diputuskan "Hadir" oleh `evaluateDailyAttendance` (minimal hadir 1 JP)
 * tidak menambah akumulasi `totalJpAlfa` palsu.
 */
export function computeSemesterAttendanceCounts({ siswaList = [], mapelSessions = [], harianSessions = [] }) {
	const tanggalSet = new Set();

	(mapelSessions || []).forEach((s) => {
		if (s.tanggal) {
			const tStr = String(s.tanggal).slice(0, 10);
			if (!isJumatOrLibur(tStr)) tanggalSet.add(tStr);
		}
	});
	(harianSessions || []).forEach((s) => {
		if (s.tanggal) {
			const tStr = String(s.tanggal).slice(0, 10);
			if (!isJumatOrLibur(tStr)) tanggalSet.add(tStr);
		}
	});

	const tanggalList = Array.from(tanggalSet);
	const mapelByDateAndStudent = {};

	(mapelSessions || []).forEach((m) => {
		const tStr = m.tanggal ? String(m.tanggal).slice(0, 10) : '';
		if (!tStr || isJumatOrLibur(tStr)) return;
		if (!mapelByDateAndStudent[tStr]) mapelByDateAndStudent[tStr] = {};

		const jpList = parseJamPelajaran(m.jam_ke);
		const jp = jpList.length > 0 ? jpList.length : 1;

		(m.absensi_mapel_siswa || []).forEach((rec) => {
			const sid = String(rec.siswa_id);
			if (!mapelByDateAndStudent[tStr][sid]) mapelByDateAndStudent[tStr][sid] = [];
			mapelByDateAndStudent[tStr][sid].push({
				jam_ke: m.jam_ke,
				mapel: m.mapel,
				jp,
				status: rec.status,
				keterangan: rec.keterangan || '',
			});
		});
	});

	const harianByDateAndStudent = {};
	(harianSessions || []).forEach((h) => {
		const tStr = h.tanggal ? String(h.tanggal).slice(0, 10) : '';
		if (!tStr || isJumatOrLibur(tStr)) return;
		if (!harianByDateAndStudent[tStr]) harianByDateAndStudent[tStr] = {};

		(h.absensi_harian_siswa || []).forEach((rec) => {
			const sid = String(rec.siswa_id);
			harianByDateAndStudent[tStr][sid] = {
				status: rec.status,
				keterangan: rec.keterangan || '',
			};
		});
	});

	const countMap = {};
	(siswaList || []).forEach((sw) => {
		const sid = sw.id;
		const sidStr = String(sid);
		countMap[sid] = { sakit: 0, izin: 0, alfa: 0, tanpa_keterangan: 0 };
		let totalJpAlfaOnAbsentDays = 0;
		let fullAlfaDays = 0;

		tanggalList.forEach((tanggal) => {
			const studentSessions = mapelByDateAndStudent[tanggal]?.[sidStr];
			let statusHarian = '';
			let dayJpAlfa = 0;

			if (studentSessions && studentSessions.length > 0) {
				const evalRes = evaluateDailyAttendance(studentSessions);
				statusHarian = evalRes.recommendedStatus;
				if (normStatus(statusHarian) !== 'hadir') {
					studentSessions.forEach((ss) => {
						if (normStatus(ss.status) === 'alfa') dayJpAlfa += ss.jp;
					});
				}
			} else if (harianByDateAndStudent[tanggal]?.[sidStr]) {
				statusHarian = harianByDateAndStudent[tanggal][sidStr].status;
				if (normStatus(statusHarian) === 'alfa') dayJpAlfa += 7;
			}

			const st = normStatus(statusHarian);
			if (st === 'sakit') {
				countMap[sid].sakit += 1;
			} else if (st === 'izin') {
				countMap[sid].izin += 1;
			} else if (st === 'alfa') {
				fullAlfaDays += 1;
				totalJpAlfaOnAbsentDays += dayJpAlfa;
			}
		});

		const alfaCalc = calculateHariAlfa(totalJpAlfaOnAbsentDays);
		const finalAlfa = Math.max(fullAlfaDays, alfaCalc.totalHari);
		countMap[sid].alfa = finalAlfa;
		countMap[sid].tanpa_keterangan = finalAlfa;
	});

	return countMap;
}

/**
 * Menghasilkan kode TP berikutnya (TP N) berbasis nomor maksimum eksisting,
 * sehingga tidak duplikat jika ada TP lama yang dihapus.
 */
export function computeNextTpCode(existingTps = []) {
	let maxNum = 0;
	(existingTps || []).forEach((tp) => {
		const match = String(tp?.kode_tp || '').match(/TP[\s-]*(\d+)/i);
		if (match) {
			const n = parseInt(match[1], 10);
			if (!Number.isNaN(n) && n > maxNum) maxNum = n;
		}
	});
	const nextNum = Math.max(maxNum, (existingTps || []).length) + 1;
	return `TP ${nextNum}`;
}

/**
 * Menghitung total & rata-rata rapor secara seragam (2 desimal) untuk Leger & Juara.
 */
export function computeTotalAndAverage(values = []) {
	let total = 0;
	let count = 0;
	(values || []).forEach((val) => {
		if (val !== undefined && val !== null && val !== '' && !Number.isNaN(Number(val))) {
			total += Number(val);
			count += 1;
		}
	});
	const totalNilai = Math.round(total * 100) / 100;
	const rataRata = count > 0 ? parseFloat((total / count).toFixed(2)) : 0;
	return { totalNilai, rataRata, count };
}

/**
 * Menghitung agregat nilai lengkap beserta indikator kelengkapan mapel dan rata-rata pemeringkatan.
 * Mencegah siswa dengan nilai mapel bolong/parsial menang peringkat dari siswa yang nilainya lengkap.
 */
export function computeStudentAggregate(values = [], { expectedCount = 0 } = {}) {
	const { totalNilai, rataRata, count } = computeTotalAndAverage(values);
	const denominator = expectedCount > 0 ? Math.max(count, expectedCount) : count;
	const isNilaiLengkap = expectedCount > 0 ? count >= expectedCount : count > 0;
	const rataRataRanking = denominator > 0 ? parseFloat((totalNilai / denominator).toFixed(2)) : 0;
	return {
		totalNilai,
		rataRata,
		rataRataRanking,
		count,
		expectedCount,
		isNilaiLengkap,
	};
}

/**
 * Pembanding peringkat siswa adil: siswa dengan kelengkapan nilai penuh diprioritaskan
 * di atas siswa yang nilainya belum lengkap, lalu dibandingkan rata-rata efektifnya.
 */
export function compareStudentRankingFair(a, b) {
	if (typeof a?.is_nilai_lengkap === 'boolean' && typeof b?.is_nilai_lengkap === 'boolean') {
		if (a.is_nilai_lengkap !== b.is_nilai_lengkap) {
			return a.is_nilai_lengkap ? -1 : 1;
		}
	}
	const rankAvgDiff = (b?.rata_rata_ranking ?? b?.rata_rata ?? 0) - (a?.rata_rata_ranking ?? a?.rata_rata ?? 0);
	if (Math.abs(rankAvgDiff) > 0.0001) return rankAvgDiff;
	const avgDiff = (b?.rata_rata || 0) - (a?.rata_rata || 0);
	if (Math.abs(avgDiff) > 0.0001) return avgDiff;
	const totalDiff = (b?.total_nilai || 0) - (a?.total_nilai || 0);
	if (totalDiff !== 0) return totalDiff;
	return String(a?.nama_lengkap || '').localeCompare(String(b?.nama_lengkap || ''), 'id');
}

/**
 * Menyimpan/menghapus nilai kuantitatif rapor secara seragam (Nilai Kuantitatif & Rekap Nilai),
 * membersihkan deskripsi ekskul yang dikosongkan, dan menyinkronkan ke rapor_ekstrakurikuler.
 */
export async function persistKuantitatifGrades(
	supabase,
	{ kelasId, mapelId, semester, tahunAjaran, grades = [] }
) {
	const semNum = parseInt(semester, 10) || 1;
	const { data: mapelInfo } = await supabase
		.from('mapel')
		.select('id, mapel, nama_resmi, kelompok')
		.eq('id', mapelId)
		.maybeSingle();

	const isEks = Boolean(mapelInfo?.kelompok === 'Ekskul' || isEkskulMapel(mapelId, mapelInfo));

	const emptySiswaIds = grades
		.filter((g) => g?.siswa_id && (g.nilai_akhir === '' || g.nilai_akhir === null || isNaN(g.nilai_akhir)))
		.map((g) => g.siswa_id);

	if (emptySiswaIds.length > 0) {
		await supabase
			.from('rapor_nilai_kuantitatif')
			.delete()
			.eq('kelas_id', kelasId)
			.eq('mapel_id', mapelId)
			.eq('semester', semNum)
			.eq('tahun_ajaran', tahunAjaran)
			.in('siswa_id', emptySiswaIds);

		if (isEks) {
			await supabase
				.from('rapor_nilai_kualitatif')
				.delete()
				.eq('kelas_id', kelasId)
				.eq('mapel_id', mapelId)
				.eq('semester', semNum)
				.eq('tahun_ajaran', tahunAjaran)
				.in('siswa_id', emptySiswaIds);
		}
	}

	const validGrades = grades.filter(
		(g) => g?.siswa_id && g.nilai_akhir !== '' && g.nilai_akhir !== null && !isNaN(g.nilai_akhir)
	);

	const rowsToUpsert = validGrades.map((g) => ({
		siswa_id: g.siswa_id,
		kelas_id: kelasId,
		mapel_id: mapelId,
		semester: semNum,
		tahun_ajaran: tahunAjaran,
		nilai_akhir: Math.min(100, Math.max(0, parseFloat(g.nilai_akhir))),
		updated_at: new Date().toISOString(),
	}));

	if (rowsToUpsert.length > 0) {
		const { error } = await supabase.from('rapor_nilai_kuantitatif').upsert(rowsToUpsert, {
			onConflict: 'siswa_id,mapel_id,kelas_id,semester,tahun_ajaran',
		});
		if (error) throw error;
	}

	// Sinkronkan narasi bila disediakan pada mapel Ekskul (non-empty upsert, empty on ekskul clears stale narasi)
	// Untuk mapel akademik non-ekskul, narasi dikelola pada Nilai Kualitatif agar deskripsi_terendah tidak tertimpa.
	const kualRows = [];
	const clearDescSiswaIds = [];
	if (isEks) {
		validGrades.forEach((g) => {
			if (g.deskripsi === undefined) return;
			const cleanDesc = String(g.deskripsi || '').trim();
			if (cleanDesc) {
				kualRows.push({
					siswa_id: g.siswa_id,
					kelas_id: kelasId,
					mapel_id: mapelId,
					semester: semNum,
					tahun_ajaran: tahunAjaran,
					deskripsi_tertinggi: cleanDesc,
					deskripsi_terendah: '',
					updated_at: new Date().toISOString(),
				});
			} else {
				clearDescSiswaIds.push(g.siswa_id);
			}
		});
	}

	if (kualRows.length > 0) {
		await supabase.from('rapor_nilai_kualitatif').upsert(kualRows, {
			onConflict: 'siswa_id,mapel_id,kelas_id,semester,tahun_ajaran',
		});
	}

	if (clearDescSiswaIds.length > 0) {
		await supabase
			.from('rapor_nilai_kualitatif')
			.delete()
			.eq('kelas_id', kelasId)
			.eq('mapel_id', mapelId)
			.eq('semester', semNum)
			.eq('tahun_ajaran', tahunAjaran)
			.in('siswa_id', clearDescSiswaIds);
	}

	await syncEkskulFromKuantitatif(supabase, {
		kelasId,
		mapelId,
		semester: semNum,
		tahunAjaran,
		grades,
	});

	return {
		upsertedCount: rowsToUpsert.length,
		deletedCount: emptySiswaIds.length,
	};
}

/**
 * Mengecek apakah ID berupa bilangan bulat positif yang aman untuk tipe SERIAL PostgreSQL.
 */
export function isValidSerialId(id) {
	return typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= 2147483647;
}

/**
 * Mengecek apakah error Supabase berasal dari tabel/relasi yang belum dibuat (SQLSTATE 42P01).
 */
export function isMissingRelationError(err) {
	const msg = String(err?.message || '');
	return err?.code === '42P01' || /does not exist|relation .* does not exist/i.test(msg);
}

/**
 * Mengecek apakah error Supabase berasal dari kolom opsional yang belum dimigrasi (SQLSTATE 42703).
 */
export function isMissingColumnError(err, columnName = '') {
	const msg = String(err?.message || '');
	const isColErr =
		err?.code === '42703' ||
		/does not exist|could not find the .* column/i.test(msg);
	if (!isColErr) return false;
	return columnName ? msg.includes(columnName) : true;
}

/**
 * Memilih baris KKTP efektif per pasangan `(mapel_id, tingkat_kelas)` dengan prioritas:
 * 1) Cocok persis `(tahunAjar, semester)`
 * 2) Cocok `tahunAjar` yang sama (semester lain)
 * 3) Data KKTP terbaru dari periode / tahun ajar sebelumnya
 * Sehingga KKTP tetap berlaku lintas semester & tahun ajar kecuali diperbarui.
 */
export function resolveEffectiveKktpRows(rows = [], { tahunAjar = '', semester = null } = {}) {
	const targetTa = String(tahunAjar || '').trim();
	const targetSem = semester ? parseInt(semester, 10) : null;

	const scoreRow = (r) => {
		const rTa = String(r?.tahun_ajar_id || '').trim();
		const rSem = Number(r?.semester);
		if (targetTa && rTa === targetTa && targetSem && rSem === targetSem) return 3;
		if (targetTa && rTa === targetTa) return 2;
		return 1;
	};

	const bestByKey = new Map();
	for (const r of rows || []) {
		if (!r?.mapel_id) continue;
		const tingkatKey = normalizeKktpTingkatKey(r.tingkat_kelas);
		const key = `${r.mapel_id}::${tingkatKey}`;
		const prev = bestByKey.get(key);
		if (!prev) {
			bestByKey.set(key, r);
			continue;
		}
		const prevRank = scoreRow(prev);
		const currRank = scoreRow(r);
		if (currRank > prevRank) {
			bestByKey.set(key, r);
		} else if (currRank === prevRank) {
			const prevTime = new Date(prev.updated_at || 0).getTime() || 0;
			const currTime = new Date(r.updated_at || 0).getTime() || 0;
			if (currTime > prevTime || (currTime === prevTime && Number(r.id || 0) > Number(prev.id || 0))) {
				bestByKey.set(key, r);
			}
		}
	}

	return Array.from(bestByKey.values());
}

/**
 * Mengambil daftar `kurikulum_kktp` efektif untuk periode `(tahunAjar, semester)`
 * dengan fallback otomatis ke semester/tahun ajar sebelumnya.
 */
export async function fetchEffectiveKktpList(
	db,
	{ tahunAjar = '', semester = null, selectCols = '*, mapel:mapel_id(id, mapel)' } = {}
) {
	const orderCol = (q) => (typeof q?.order === 'function' ? q.order('id', { ascending: true }) : q);
	const { data, error } = await fetchAllQueryRows(() =>
		orderCol(db.from('kurikulum_kktp').select(selectCols))
	);
	if (error) return { data: [], error };
	return {
		data: resolveEffectiveKktpRows(data || [], { tahunAjar, semester }),
		error: null,
	};
}

/**
 * Mengambil tahun ajar & semester aktif dari tabel `tahun_ajar` (fallback aman ke 2026/2027 sem 1).
 */
export async function resolveActiveAcademicPeriod(db) {
	try {
		const { data: activeRow } = await db
			.from('tahun_ajar')
			.select('nama, semester')
			.eq('is_aktif', true)
			.maybeSingle();
		if (activeRow?.nama) {
			return {
				tahunAjar: String(activeRow.nama).trim(),
				semester: parseInt(activeRow.semester || '1', 10) || 1,
			};
		}
	} catch {
		// fallback default
	}
	return { tahunAjar: '2026/2027', semester: 1 };
}

/**
 * Mengambil seluruh baris dari query Supabase secara berhalaman agar tidak terpotong
 * batas bawaan PostgREST (1000 baris). Tetap aman pada mock pengujian yang tidak
 * menyediakan `.range()`.
 *
 * @param {Function} buildQuery - Factory function yang mengembalikan query builder Supabase baru per halaman
 * @param {object} [options]
 * @param {number} [options.pageSize=1000]
 * @returns {Promise<{ data: Array, error: object|null }>}
 */
export async function fetchAllQueryRows(buildQuery, { pageSize = 1000 } = {}) {
	const allRows = [];
	let from = 0;

	while (true) {
		const baseQuery = buildQuery();
		if (!baseQuery || typeof baseQuery.range !== 'function') {
			const res = await baseQuery;
			if (res?.error) return { data: [], error: res.error };
			return { data: res?.data || [], error: null };
		}

		const { data, error } = await baseQuery.range(from, from + pageSize - 1);
		if (error) {
			return { data: [], error };
		}

		const batch = data || [];
		allRows.push(...batch);

		if (batch.length < pageSize) {
			break;
		}
		from += pageSize;
	}

	return { data: allRows, error: null };
}

/**
 * Menjalankan query dengan filter `.in(column, values)` secara bertahap (chunk) + paginasi
 * agar aman dari batas panjang URL PostgREST maupun batas 1000 baris.
 */
export async function fetchInChunks(buildQueryForChunk, values = [], { chunkSize = 200, pageSize = 1000 } = {}) {
	const uniqueVals = [...new Set((values || []).filter((v) => v !== null && v !== undefined && v !== ''))];
	if (uniqueVals.length === 0) return { data: [], error: null };

	const allRows = [];
	for (let i = 0; i < uniqueVals.length; i += chunkSize) {
		const chunk = uniqueVals.slice(i, i + chunkSize);
		const { data, error } = await fetchAllQueryRows(() => buildQueryForChunk(chunk), { pageSize });
		if (error) return { data: [], error };
		allRows.push(...(data || []));
	}
	return { data: allRows, error: null };
}

/**
 * Mengambil penugasan KBM & Jadwal secara aman untuk tahun ajar tertentu.
 * Baik `guru_kbm` maupun `jadwal` berlaku satu tahun ajaran penuh (sama untuk Semester 1 & 2),
 * sehingga keduanya hanya difilter berdasarkan `tahun_ajar`.
 */
export async function fetchPeriodKbmAndJadwal(
	db,
	{
		tahunAjar = '',
		semester = null,
		semesters = null,
		userId = '',
		kelas = '',
		kelasList = null,
		mapel = '',
		selectFields = 'kelas, mapel, tahun_ajar, semester',
	} = {}
) {
	let targetTa = String(tahunAjar || '').trim();
	let targetSem = semester ? parseInt(semester, 10) : null;
	if (!targetTa || (!targetSem && !Array.isArray(semesters))) {
		const active = await resolveActiveAcademicPeriod(db);
		if (!targetTa) targetTa = active.tahunAjar;
		if (!targetSem && !Array.isArray(semesters)) targetSem = active.semester;
	}

	const semList = Array.isArray(semesters) && semesters.length > 0 ? semesters : [targetSem || 1];

	const withOrder = (q, orderCol) => (typeof q?.order === 'function' && orderCol ? q.order(orderCol, { ascending: true }) : q);

	const applyYearScopedFilters = (q, orderCol, taFilter, usePeriodFilter = true) => {
		if (usePeriodFilter && taFilter) {
			q = q.eq('tahun_ajar', taFilter);
		}
		if (userId) q = q.eq('id_user', userId);
		if (kelas) q = q.eq('kelas', kelas);
		if (Array.isArray(kelasList) && kelasList.length > 0) q = q.in('kelas', kelasList);
		if (mapel) q = q.eq('mapel', mapel);
		return withOrder(q, orderCol);
	};

	const [kbmResInitial, jdwResInitial] = await Promise.all([
		fetchAllQueryRows(() => applyYearScopedFilters(db.from('guru_kbm').select(selectFields), 'id_kbm', targetTa, true)),
		fetchAllQueryRows(() => applyYearScopedFilters(db.from('jadwal').select(selectFields), 'id', targetTa, true)),
	]);

	let kbmRes = kbmResInitial;
	let jdwRes = jdwResInitial;

	if (isMissingColumnError(kbmRes.error) || isMissingColumnError(jdwRes.error)) {
		const minimalFields = selectFields
			.split(',')
			.map((s) => s.trim())
			.filter((s) => s !== 'tahun_ajar' && s !== 'semester')
			.join(', ');
		const fallbackCols = minimalFields || 'kelas, mapel';
		const kbmCols = isMissingColumnError(kbmRes.error) ? fallbackCols : selectFields;
		const jdwCols = isMissingColumnError(jdwRes.error) ? fallbackCols : selectFields;
		[kbmRes, jdwRes] = await Promise.all([
			fetchAllQueryRows(() => applyYearScopedFilters(db.from('guru_kbm').select(kbmCols), 'id_kbm', targetTa, !isMissingColumnError(kbmRes.error))),
			fetchAllQueryRows(() => applyYearScopedFilters(db.from('jadwal').select(jdwCols), 'id', targetTa, !isMissingColumnError(jdwRes.error))),
		]);
		return {
			kbmRows: kbmRes.data || [],
			jadwalRows: jdwRes.data || [],
			tahunAjar: targetTa,
			semester: semList[0],
		};
	}

	let kbmRows = kbmRes.data || [];
	// Deduplikasi KBM bila masih ada baris kembar beda semester di tahun ajar yang sama
	if (kbmRows.length > 1 && (userId || kbmRows.some((r) => r?.id_user))) {
		const seenKbm = new Set();
		kbmRows = kbmRows.filter((r) => {
			const uid = r?.id_user || userId || '';
			if (!uid) return true;
			const key = `${uid}::${String(r?.kelas || '').trim()}::${String(r?.mapel || '').trim()}`;
			if (seenKbm.has(key)) return false;
			seenKbm.add(key);
			return true;
		});
	}

	const jadwalRows = jdwRes.data || [];

	return {
		kbmRows,
		jadwalRows,
		tahunAjar: targetTa,
		semester: semList[0],
	};
}

/**
 * Mengambil daftar siswa untuk satu rombel & periode tertentu.
 * Pada periode tahun ajaran aktif, memakai daftar siswa aktif kelas saat ini.
 * Pada periode arsip (tahun ajaran berbeda, misal setelah promosi kelas atau kelulusan),
 * merekonstruksi daftar siswa dari ID yang tercatat pada tabel rapor kelas tersebut.
 */
export async function fetchStudentsForKelasPeriod(
	db,
	{
		kelasId,
		kelasNama,
		tahunAjaran,
		semester = 1,
		extraSemesters = [],
		columns = ['id', 'nis', 'nisn', 'nama_lengkap', 'jenis_kelamin'],
		optionalColumns = ['nisn', 'nomor_absen'],
		orderByAbsen = false,
	} = {}
) {
	const active = await resolveActiveAcademicPeriod(db);
	const isSameAcademicYear = !tahunAjaran || active.tahunAjar === String(tahunAjaran).trim();
	const semList = [...new Set([parseInt(semester, 10) || 1, ...extraSemesters].map((s) => parseInt(s, 10) || 1))];

	if (!isSameAcademicYear && kelasId && tahunAjaran) {
		const orderId = (q) => (typeof q?.order === 'function' ? q.order('id', { ascending: true }) : q);
		const [nkRes, nklRes, absRes, eksRes] = await Promise.all([
			fetchAllQueryRows(() =>
				orderId(
					db.from('rapor_nilai_kuantitatif').select('siswa_id').eq('kelas_id', kelasId).eq('tahun_ajaran', tahunAjaran).in('semester', semList)
				)
			),
			fetchAllQueryRows(() =>
				orderId(
					db.from('rapor_nilai_kualitatif').select('siswa_id').eq('kelas_id', kelasId).eq('tahun_ajaran', tahunAjaran).in('semester', semList)
				)
			),
			fetchAllQueryRows(() =>
				orderId(
					db.from('rapor_ketidakhadiran').select('siswa_id').eq('kelas_id', kelasId).eq('tahun_ajaran', tahunAjaran).in('semester', semList)
				)
			),
			fetchAllQueryRows(() =>
				orderId(
					db.from('rapor_ekstrakurikuler').select('siswa_id').eq('kelas_id', kelasId).eq('tahun_ajaran', tahunAjaran).in('semester', semList)
				)
			),
		]);

		const recordedIds = new Set();
		[nkRes.data, nklRes.data, absRes.data, eksRes.data].forEach((rows) => {
			(rows || []).forEach((r) => {
				if (r?.siswa_id) recordedIds.add(r.siswa_id);
			});
		});

		if (recordedIds.size > 0) {
			const res = await fetchSiswaSafe(db, {
				kelasNama: null,
				status: null,
				siswaIds: [...recordedIds],
				columns,
				optionalColumns,
				orderByAbsen,
			});
			return { ...res, isArchive: true };
		}
	}

	const res = await fetchSiswaSafe(db, {
		kelasNama,
		status: 'Aktif',
		columns,
		optionalColumns,
		orderByAbsen,
	});
	return { ...res, isArchive: !isSameAcademicYear };
}

/**
 * Mengumpulkan daftar ID siswa historis untuk laporan operasional non-eRapor
 * (rekap nilai, rekap absensi harian/mapel, poin) saat melihat tahun ajaran arsip
 * setelah terjadi promosi/kenaikan kelas atau kelulusan.
 */
export async function fetchOperationalStudentIdsForKelasPeriod(
	db,
	{ kelasNama, kelasId = null, tahunAjar = '', semester = null, includeRapor = true } = {}
) {
	const active = await resolveActiveAcademicPeriod(db);
	const cleanKelas = String(kelasNama || '').trim();
	const cleanTa = String(tahunAjar || '').trim();
	const isArchive = Boolean(cleanTa && active.tahunAjar && cleanTa !== active.tahunAjar);

	if (!isArchive || !cleanKelas) {
		return { isArchive: false, studentIds: null, active };
	}

	const semNum = semester ? parseInt(semester, 10) : null;
	const hasSem = Number.isInteger(semNum) && !Number.isNaN(semNum);

	const applyPeriodFilter = (q, taCol = 'tahun_ajar') => {
		let query = q.eq(taCol, cleanTa);
		if (hasSem) query = query.eq('semester', semNum);
		return query;
	};

	const [tugasRes, mapelSesiRes, harianSesiRes, kelasRowRes] = await Promise.all([
		fetchAllQueryRows(() =>
			applyPeriodFilter(db.from('nilai_tugas').select('tugas_id').eq('kelas', cleanKelas))
		),
		fetchAllQueryRows(() =>
			applyPeriodFilter(db.from('absensi_mapel').select('sesi_id').eq('kelas', cleanKelas))
		),
		fetchAllQueryRows(() =>
			applyPeriodFilter(db.from('absensi_harian').select('sesi_id').eq('kelas', cleanKelas))
		),
		includeRapor && !kelasId
			? db.from('kelas').select('id').ilike('nama_kelas', cleanKelas).maybeSingle()
			: Promise.resolve({ data: kelasId ? { id: kelasId } : null }),
	]);

	const tugasIds = [...new Set((tugasRes.data || []).map((r) => r?.tugas_id).filter(Boolean))];
	const mapelSesiIds = [...new Set((mapelSesiRes.data || []).map((r) => r?.sesi_id).filter(Boolean))];
	const harianSesiIds = [...new Set((harianSesiRes.data || []).map((r) => r?.sesi_id).filter(Boolean))];
	const resolvedKelasId = kelasId || kelasRowRes?.data?.id || null;

	const [nilaiSiswaRes, absMapelSiswaRes, absHarianSiswaRes, raporNkRes, raporAbsRes] = await Promise.all([
		tugasIds.length > 0
			? fetchInChunks((chunk) => db.from('nilai_siswa').select('siswa_id').in('tugas_id', chunk), tugasIds)
			: Promise.resolve({ data: [] }),
		mapelSesiIds.length > 0
			? fetchInChunks((chunk) => db.from('absensi_mapel_siswa').select('siswa_id').in('sesi_id', chunk), mapelSesiIds)
			: Promise.resolve({ data: [] }),
		harianSesiIds.length > 0
			? fetchInChunks((chunk) => db.from('absensi_harian_siswa').select('siswa_id').in('sesi_id', chunk), harianSesiIds)
			: Promise.resolve({ data: [] }),
		includeRapor && resolvedKelasId
			? fetchAllQueryRows(() =>
					applyPeriodFilter(
						db.from('rapor_nilai_kuantitatif').select('siswa_id').eq('kelas_id', resolvedKelasId),
						'tahun_ajaran'
					)
				)
			: Promise.resolve({ data: [] }),
		includeRapor && resolvedKelasId
			? fetchAllQueryRows(() =>
					applyPeriodFilter(
						db.from('rapor_ketidakhadiran').select('siswa_id').eq('kelas_id', resolvedKelasId),
						'tahun_ajaran'
					)
				)
			: Promise.resolve({ data: [] }),
	]);

	const recordedIds = new Set();
	[
		nilaiSiswaRes.data,
		absMapelSiswaRes.data,
		absHarianSiswaRes.data,
		raporNkRes.data,
		raporAbsRes.data,
	].forEach((rows) => {
		(rows || []).forEach((r) => {
			if (r?.siswa_id) recordedIds.add(r.siswa_id);
		});
	});

	return { isArchive: true, studentIds: [...recordedIds], active };
}

/**
 * Mengambil daftar lengkap siswa untuk laporan operasional non-eRapor.
 * Menggunakan siswa aktif kelas saat ini untuk tahun ajar aktif, atau rekonstruksi
 * historis dari aktivitas kelas/rapor untuk tahun ajar arsip.
 */
export async function fetchOperationalStudentsForKelasPeriod(
	db,
	{
		kelasNama,
		kelasId = null,
		tahunAjar = '',
		semester = null,
		columns = ['id', 'nis', 'nama_lengkap', 'kelas'],
		optionalColumns = ['nisn', 'nomor_absen'],
		orderByAbsen = false,
	} = {}
) {
	const { isArchive, studentIds } = await fetchOperationalStudentIdsForKelasPeriod(db, {
		kelasNama,
		kelasId,
		tahunAjar,
		semester,
	});

	if (isArchive) {
		if (!studentIds || studentIds.length === 0) {
			return { data: [], error: null, isArchive: true };
		}
		const res = await fetchSiswaSafe(db, {
			kelasNama: null,
			status: null,
			siswaIds: studentIds,
			columns,
			optionalColumns,
			orderByAbsen,
		});
		return { ...res, isArchive: true };
	}

	const res = await fetchSiswaSafe(db, {
		kelasNama,
		status: 'Aktif',
		columns,
		optionalColumns,
		orderByAbsen,
	});
	return { ...res, isArchive: false };
}

/**
 * Memvalidasi bahwa seluruh `siswa_id` dalam payload benar-benar merupakan anggota
 * kelas target pada periode akademik terkait (mencegah cross-class IDOR / manipulasi siswa_id).
 */
export async function validateStudentIdsBelongToKelas(
	db,
	{ kelasId, kelasNama = '', tahunAjaran = '', semester = 1, extraSemesters = [], studentIds = [] } = {}
) {
	const uniqueIds = [...new Set((studentIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
	if (uniqueIds.length === 0) {
		return { valid: true, invalidIds: [], allowedSet: new Set() };
	}

	let resolvedNama = kelasNama;
	if (!resolvedNama && kelasId) {
		const { data: kls } = await db.from('kelas').select('nama_kelas').eq('id', kelasId).maybeSingle();
		resolvedNama = kls?.nama_kelas || '';
	}
	if (!resolvedNama) {
		return { valid: false, invalidIds: uniqueIds, allowedSet: new Set() };
	}

	const { data: classStudents, error } = await fetchStudentsForKelasPeriod(db, {
		kelasId,
		kelasNama: resolvedNama,
		tahunAjaran,
		semester,
		extraSemesters,
		columns: ['id'],
		optionalColumns: [],
	});
	if (error) {
		throw error;
	}

	const allowedSet = new Set((classStudents || []).map((s) => String(s.id)));
	const invalidIds = uniqueIds.filter((id) => !allowedSet.has(id));
	return {
		valid: invalidIds.length === 0,
		invalidIds,
		allowedSet,
	};
}

/**
 * Mengambil data `rapor_tp` dengan isolasi opsional per guru pembuat (`id_user`)
 * serta fallback aman bila kolom `id_user` belum dimigrasi di database.
 */
export async function fetchScopedRaporTp(
	db,
	{
		selectCols = '*',
		fallbackSelectCols = '',
		mapelId = null,
		mapelIds = null,
		tingkat = null,
		tingkats = null,
		ownerUserId = null,
		orderBy = [],
	} = {}
) {
	const buildQuery = (cols, withOwnerFilter) => {
		let q = db.from('rapor_tp').select(cols);
		if (mapelId && mapelId !== 'all') {
			q = q.eq('mapel_id', mapelId);
		} else if (Array.isArray(mapelIds) && mapelIds.length > 0) {
			q = q.in('mapel_id', mapelIds);
		}

		if (tingkat !== null && tingkat !== undefined && tingkat !== '' && tingkat !== 'all') {
			const parsedTingkat = parseInt(tingkat, 10);
			if (!Number.isNaN(parsedTingkat)) {
				q = q.eq('tingkat', parsedTingkat);
			}
		} else if (Array.isArray(tingkats) && tingkats.length > 0) {
			q = q.in('tingkat', tingkats);
		}

		if (withOwnerFilter && ownerUserId) {
			q = q.eq('id_user', ownerUserId);
		}

		(orderBy || []).forEach(({ col, ascending = true }) => {
			q = q.order(col, { ascending });
		});

		return q;
	};

	let { data, error } = await buildQuery(selectCols, Boolean(ownerUserId));
	let usedMissingIdUserFallback = false;

	if (error && isMissingColumnError(error, 'id_user')) {
		usedMissingIdUserFallback = true;
		const fbCols = fallbackSelectCols || selectCols;
		const res = await buildQuery(fbCols, false);
		data = res.data;
		error = res.error;
	}

	if (error) {
		return { data: null, error, usedMissingIdUserFallback };
	}

	let rows = Array.isArray(data) ? data : [];
	const selectsOwner = selectCols
		.split(',')
		.some((part) => {
			const token = part.trim();
			return token === '*' || token === 'id_user';
		});

	if (ownerUserId && !usedMissingIdUserFallback && selectsOwner) {
		rows = rows.filter((row) => row?.id_user === ownerUserId);
	}

	return { data: rows, error: null, usedMissingIdUserFallback };
}

/**
 * Mendeteksi jenjang sekolah ('SMP' | 'SMA') di server dari profil_sekolah, daftar kelas, dan mapel.
 */
export async function fetchSchoolJenjangFromDb(supabase, { rawProfil = null, kelasList = null, mapelList = null } = {}) {
	try {
		const queries = [];
		if (!rawProfil) {
			queries.push(
				supabase.from('app_settings').select('value').eq('key', 'profil_sekolah').maybeSingle()
			);
		} else {
			queries.push(Promise.resolve({ data: { value: rawProfil } }));
		}

		if (!kelasList) {
			queries.push(supabase.from('kelas').select('nama_kelas').limit(50));
		} else {
			queries.push(Promise.resolve({ data: kelasList }));
		}

		const [profilRes, kelasRes] = await Promise.allSettled(queries);
		const fetchedProfil =
			profilRes.status === 'fulfilled' ? profilRes.value?.data?.value || null : rawProfil;
		const fetchedKelas =
			kelasRes.status === 'fulfilled' && Array.isArray(kelasRes.value?.data)
				? kelasRes.value.data
				: kelasList;

		return resolveSchoolJenjang({
			rawProfil: fetchedProfil,
			kelasList: fetchedKelas,
			mapelList,
		});
	} catch {
		return resolveSchoolJenjang({ rawProfil, kelasList, mapelList });
	}
}

/**
 * Menyinkronkan ulang teks `deskripsi_tertinggi` & `deskripsi_terendah` pada `rapor_nilai_kualitatif`
 * setelah sebuah Tujuan Pembelajaran (TP) diubah atau dihapus.
 * Hanya memperbarui deskripsi yang masih cocok dengan hasil generator otomatis berbasis `oldTpList`,
 * sehingga narasi yang sudah diedit manual oleh guru tetap terjaga dan kelas terkunci tidak tersentuh.
 */
export async function syncKualitatifAfterTpChange(
	supabase,
	{
		affectedTpId,
		mapelId,
		tingkat,
		ownerUserId = null,
		oldTpList = [],
		newTpList = null,
		preFetchedAffectedRows = null,
		isDelete = false,
		bypassClassLock = false,
		checkClassLockFn = checkClassLock,
	} = {}
) {
	const summary = { updatedCount: 0, skippedManualCount: 0, skippedLockedCount: 0 };
	if (!affectedTpId || !mapelId) return summary;

	const tpIdStr = String(affectedTpId);
	let affectedRows = preFetchedAffectedRows;
	if (!Array.isArray(affectedRows)) {
		const { data, error } = await supabase
			.from('rapor_nilai_tp')
			.select('siswa_id, tp_id, semester, tahun_ajaran, nilai')
			.eq('tp_id', affectedTpId);
		if (error) throw error;
		affectedRows = data || [];
	}

	if (!affectedRows || affectedRows.length === 0) return summary;

	let resolvedNewTpList = newTpList;
	if (!Array.isArray(resolvedNewTpList)) {
		const { data: fetchedNew, error: newTpErr } = await fetchScopedRaporTp(supabase, {
			selectCols: 'id, kode_tp, deskripsi, tingkat, id_user',
			fallbackSelectCols: 'id, kode_tp, deskripsi, tingkat',
			mapelId,
			tingkat,
			ownerUserId: ownerUserId || null,
			orderBy: [{ col: 'created_at', ascending: true }],
		});
		if (newTpErr) throw newTpErr;
		resolvedNewTpList = fetchedNew || [];
	}

	const affectedKeys = new Set();
	const siswaIdsSet = new Set();
	affectedRows.forEach((r) => {
		if (!r?.siswa_id || !r?.tahun_ajaran) return;
		const sem = parseInt(r.semester || '1', 10) || 1;
		affectedKeys.add(`${String(r.siswa_id)}::${sem}::${String(r.tahun_ajaran)}`);
		siswaIdsSet.add(r.siswa_id);
	});

	const siswaIds = [...siswaIdsSet];
	if (siswaIds.length === 0) return summary;

	const { data: kualRows, error: kualErr } = await supabase
		.from('rapor_nilai_kualitatif')
		.select('siswa_id, kelas_id, mapel_id, semester, tahun_ajaran, deskripsi_tertinggi, deskripsi_terendah')
		.eq('mapel_id', mapelId)
		.in('siswa_id', siswaIds);
	if (kualErr) throw kualErr;

	const matchingKualRows = (kualRows || []).filter((row) => {
		const sem = parseInt(row.semester || '1', 10) || 1;
		return affectedKeys.has(`${String(row.siswa_id)}::${sem}::${String(row.tahun_ajaran || '')}`);
	});

	if (matchingKualRows.length === 0) return summary;

	const allTpIds = [
		...new Set([
			tpIdStr,
			...(oldTpList || []).map((t) => String(t.id)),
			...(resolvedNewTpList || []).map((t) => String(t.id)),
		].filter(Boolean)),
	];
	const relevantSiswaIds = [...new Set(matchingKualRows.map((r) => r.siswa_id).filter(Boolean))];

	const { data: allScoreRows, error: scoresErr } = await supabase
		.from('rapor_nilai_tp')
		.select('siswa_id, tp_id, semester, tahun_ajaran, nilai')
		.in('siswa_id', relevantSiswaIds)
		.in('tp_id', allTpIds);
	if (scoresErr) throw scoresErr;

	const newScoresByKey = new Map();
	(allScoreRows || []).forEach((r) => {
		if (isDelete && String(r.tp_id) === tpIdStr) return;
		const sem = parseInt(r.semester || '1', 10) || 1;
		const key = `${String(r.siswa_id)}::${sem}::${String(r.tahun_ajaran || '')}`;
		if (!newScoresByKey.has(key)) newScoresByKey.set(key, {});
		newScoresByKey.get(key)[r.tp_id] = r.nilai;
	});

	const oldScoresByKey = new Map();
	newScoresByKey.forEach((scores, key) => {
		oldScoresByKey.set(key, { ...scores });
	});
	affectedRows.forEach((r) => {
		const sem = parseInt(r.semester || '1', 10) || 1;
		const key = `${String(r.siswa_id)}::${sem}::${String(r.tahun_ajaran || '')}`;
		if (!oldScoresByKey.has(key)) oldScoresByKey.set(key, {});
		oldScoresByKey.get(key)[r.tp_id] = r.nilai;
	});

	const lockCache = new Map();
	const nowIso = new Date().toISOString();
	const updatePromises = [];
	const deletePromises = [];

	for (const kualRow of matchingKualRows) {
		const semNum = parseInt(kualRow.semester || '1', 10) || 1;
		if (!bypassClassLock && typeof checkClassLockFn === 'function') {
			const lockKey = `${String(kualRow.kelas_id)}::${semNum}::${String(kualRow.tahun_ajaran || '')}`;
			if (!lockCache.has(lockKey)) {
				const lockInfo = await checkClassLockFn(supabase, {
					kelasId: kualRow.kelas_id,
					tahunAjaran: kualRow.tahun_ajaran,
					semester: semNum,
				});
				lockCache.set(lockKey, Boolean(lockInfo?.isLocked));
			}
			if (lockCache.get(lockKey)) {
				summary.skippedLockedCount += 1;
				continue;
			}
		}

		const rowKey = `${String(kualRow.siswa_id)}::${semNum}::${String(kualRow.tahun_ajaran || '')}`;
		const oldScores = oldScoresByKey.get(rowKey) || {};
		const newScores = newScoresByKey.get(rowKey) || {};
		const oldHigh = String(kualRow.deskripsi_tertinggi || '').trim();
		const oldLow = String(kualRow.deskripsi_terendah || '').trim();

		const isAutoHigh = isAutoCapaianMatch(oldHigh, oldTpList, oldScores, 'tertinggi');
		const isAutoLow = isAutoCapaianMatch(oldLow, oldTpList, oldScores, 'terendah');
		const generated = generateCapaianDeskripsi(resolvedNewTpList, newScores);

		const nextHigh = isAutoHigh ? generated.deskripsi_tertinggi : oldHigh;
		const nextLow = isAutoLow ? generated.deskripsi_terendah : oldLow;

		if ((!isAutoHigh && oldHigh) || (!isAutoLow && oldLow)) {
			summary.skippedManualCount += 1;
		}

		if (nextHigh === oldHigh && nextLow === oldLow) continue;

		if (!nextHigh && !nextLow) {
			deletePromises.push(
				supabase
					.from('rapor_nilai_kualitatif')
					.delete()
					.eq('siswa_id', kualRow.siswa_id)
					.eq('mapel_id', kualRow.mapel_id)
					.eq('kelas_id', kualRow.kelas_id)
					.eq('semester', semNum)
					.eq('tahun_ajaran', kualRow.tahun_ajaran)
			);
		} else {
			updatePromises.push(
				supabase
					.from('rapor_nilai_kualitatif')
					.update({
						deskripsi_tertinggi: nextHigh,
						deskripsi_terendah: nextLow,
						updated_at: nowIso,
					})
					.eq('siswa_id', kualRow.siswa_id)
					.eq('mapel_id', kualRow.mapel_id)
					.eq('kelas_id', kualRow.kelas_id)
					.eq('semester', semNum)
					.eq('tahun_ajaran', kualRow.tahun_ajaran)
			);
		}
		summary.updatedCount += 1;
	}

	const writeResults = await Promise.all([...updatePromises, ...deletePromises]);
	for (const res of writeResults) {
		if (res?.error) throw res.error;
	}

	return summary;
}
