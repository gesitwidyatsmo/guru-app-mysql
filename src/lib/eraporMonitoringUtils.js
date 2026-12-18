import {
	getOfficialEkskulName,
	isEkskulApplicableForTingkat,
	isEkskulMapel,
	isInformatikaMapel,
	isKkaEkskul,
	isMatchingEkskulMapel,
	normalizeKkaConfig,
	normalizeTingkatArray,
	sortEkskulList,
} from '@/lib/eraporEkskulUtils';
import { buildKktpLookup, resolveTaskKkm } from '@/lib/penilaianUtils';
import { resolveSchoolJenjang } from '@/lib/jenjangUtils';
import { extractTingkat, extractTingkatRoman } from '@/utils/erapor';

function naturalSortKelas(a, b) {
	const ta = extractTingkat(a?.nama_kelas);
	const tb = extractTingkat(b?.nama_kelas);
	if (ta !== tb) return ta - tb;
	return String(a?.nama_kelas || '').localeCompare(String(b?.nama_kelas || ''), 'id', {
		numeric: true,
		sensitivity: 'base',
	});
}

function getMaxIsoDate(...candidates) {
	let maxMs = 0;
	let maxIso = null;
	for (const c of candidates) {
		if (!c) continue;
		const ms = new Date(c).getTime();
		if (!Number.isNaN(ms) && ms > maxMs) {
			maxMs = ms;
			maxIso = new Date(ms).toISOString();
		}
	}
	return maxIso;
}

function computeProgressStatus(count, total) {
	if (total > 0 && count >= total) return 'selesai';
	if (count > 0) return 'parsial';
	return 'belum';
}

function getTingkatRoman(namaKelas = '') {
	return extractTingkatRoman(namaKelas);
}

/**
 * Mengagregasi data monitoring E-Rapor untuk seluruh rombel, matriks mapel × kelas,
 * serta progres per guru pengampu dengan pemisahan ketat Nilai Kuantitatif & Kualitatif.
 */
export function buildERaporMonitoringData({
	kelasList = [],
	siswaList = [],
	mapelList = [],
	kbmRows = [],
	jadwalRows = [],
	usersList = [],
	nkRows = [],
	nklRows = [],
	absenRows = [],
	ekskulRows = [],
	masterEkskulList = [],
	kkaConfig: rawKkaConfig = null,
	kktpList = [],
	plenoRows = [],
	lockStatusMap = {},
	printStatusMap = {},
	isLockedGlobal = false,
	lockedAtGlobal = null,
	semester = 1,
	tahunAjaran = '',
} = {}) {
	const semNum = parseInt(semester || '1', 10) === 2 ? 2 : 1;

	// Index users by id_user
	const userMap = new Map();
	(usersList || []).forEach((u) => {
		if (u?.id_user) {
			userMap.set(String(u.id_user), u.nama_lengkap || String(u.id_user));
		}
	});

	// Pisahkan mapel intrakurikuler vs mapel ekskul (Aswaja, Khot, dll.)
	const sortMapel = (a, b) => {
		const ua = Number(a.urutan ?? 999);
		const ub = Number(b.urutan ?? 999);
		if (ua !== ub) return ua - ub;
		return String(a.nama_resmi || a.mapel || '').localeCompare(String(b.nama_resmi || b.mapel || ''), 'id');
	};

	const isMapelEkskulFlag = (m) =>
		m.id === 'MP-ASW' || m.id === 'MP-KHOT' || m.kelompok === 'Ekskul' || isEkskulMapel(m.id, m);

	const intraMapels = (mapelList || [])
		.filter((m) => m?.id && !isMapelEkskulFlag(m))
		.slice()
		.sort(sortMapel);

	const ekskulMapels = (mapelList || [])
		.filter((m) => m?.id && isMapelEkskulFlag(m))
		.slice()
		.sort(sortMapel);

	const informatikaMapels = intraMapels.filter((m) => isInformatikaMapel(m.id, m));
	const kkaConfig = normalizeKkaConfig(rawKkaConfig);

	// Mapel lookup by name/resmi (case-insensitive)
	const mapelByName = new Map();
	intraMapels.forEach((m) => {
		if (m.mapel) mapelByName.set(String(m.mapel).trim().toLowerCase(), m);
		if (m.nama_resmi) mapelByName.set(String(m.nama_resmi).trim().toLowerCase(), m);
	});

	const ekskulMapelByName = new Map();
	ekskulMapels.forEach((m) => {
		if (m.mapel) ekskulMapelByName.set(String(m.mapel).trim().toLowerCase(), m);
		if (m.nama_resmi) ekskulMapelByName.set(String(m.nama_resmi).trim().toLowerCase(), m);
	});

	// Sort classes naturally
	const sortedKelas = (kelasList || []).slice().sort(naturalSortKelas);

	// Group active students by kelas nama and track global siswa_id -> kelas_id + info
	const activeSiswaIdsByKelasId = new Map();
	const siswaIdToKelasId = new Map();
	const siswaInfoById = new Map();
	const kelasByNama = new Map();

	sortedKelas.forEach((k) => {
		activeSiswaIdsByKelasId.set(String(k.id), new Set());
		if (k.nama_kelas) {
			kelasByNama.set(String(k.nama_kelas).trim().toLowerCase(), k);
		}
	});

	(siswaList || []).forEach((s) => {
		if (!s?.id || !s?.kelas) return;
		const k = kelasByNama.get(String(s.kelas).trim().toLowerCase());
		if (!k) return;
		const kId = String(k.id);
		const sId = String(s.id);
		activeSiswaIdsByKelasId.get(kId)?.add(sId);
		siswaIdToKelasId.set(sId, kId);
		siswaInfoById.set(sId, {
			id: sId,
			nis: s.nis || '-',
			nama_lengkap: s.nama_lengkap || sId,
		});
	});

	// Map KBM & Jadwal per kelas_nama & mapel (prioritaskan guru_kbm lalu jadwal)
	const classAssignedMapelIds = new Map(); // kelasId -> Set(mapelId)
	const classHasAnySchedule = new Set(); // kelasId
	const teacherByKelasMapel = new Map(); // `${kelasId}__${mapelId}` -> { guru_id, guru_nama }

	const processAssignmentRow = (row) => {
		if (!row?.kelas || !row?.mapel) return;
		const k = kelasByNama.get(String(row.kelas).trim().toLowerCase());
		if (!k) return;
		const kId = String(k.id);
		classHasAnySchedule.add(kId);

		const m = mapelByName.get(String(row.mapel).trim().toLowerCase());
		if (m) {
			const mId = String(m.id);

			if (!classAssignedMapelIds.has(kId)) classAssignedMapelIds.set(kId, new Set());
			classAssignedMapelIds.get(kId).add(mId);

			const pairKey = `${kId}__${mId}`;
			if (!teacherByKelasMapel.has(pairKey) && row.id_user) {
				const gId = String(row.id_user);
				teacherByKelasMapel.set(pairKey, {
					guru_id: gId,
					guru_nama: userMap.get(gId) || gId,
				});
			}
			return;
		}

		const em = ekskulMapelByName.get(String(row.mapel).trim().toLowerCase());
		if (em && row.id_user) {
			const pairKey = `${kId}__${String(em.id)}`;
			if (!teacherByKelasMapel.has(pairKey)) {
				const gId = String(row.id_user);
				teacherByKelasMapel.set(pairKey, {
					guru_id: gId,
					guru_nama: userMap.get(gId) || gId,
				});
			}
		}
	};

	(kbmRows || []).forEach(processAssignmentRow);
	(jadwalRows || []).forEach(processAssignmentRow);

	// Aggregate Nilai Kuantitatif & Kualitatif per `${kelas_id}__${mapel_id}`
	const nkSetByPair = new Map();
	const nkScoresByPair = new Map(); // pairKey -> Map<siswaId, number>
	const nkUpdatedByPair = new Map();
	const latestDataByKelas = new Map();
	const mapelsWithGradesByKelas = new Map();

	const recordKelasLatest = (kelasId, ts) => {
		if (!kelasId || !ts) return;
		const prev = latestDataByKelas.get(kelasId);
		latestDataByKelas.set(kelasId, getMaxIsoDate(prev, ts));
	};

	(nkRows || []).forEach((r) => {
		const kId = String(r.kelas_id || '');
		const mId = String(r.mapel_id || '');
		const sId = String(r.siswa_id || '');
		if (!kId || !mId || !sId) return;
		if (!activeSiswaIdsByKelasId.get(kId)?.has(sId)) return;
		if (r.nilai_akhir === null || r.nilai_akhir === undefined || r.nilai_akhir === '') return;

		const pairKey = `${kId}__${mId}`;
		if (!nkSetByPair.has(pairKey)) nkSetByPair.set(pairKey, new Set());
		nkSetByPair.get(pairKey).add(sId);

		const numVal = Number(r.nilai_akhir);
		if (Number.isFinite(numVal)) {
			if (!nkScoresByPair.has(pairKey)) nkScoresByPair.set(pairKey, new Map());
			nkScoresByPair.get(pairKey).set(sId, numVal);
		}

		if (!mapelsWithGradesByKelas.has(kId)) mapelsWithGradesByKelas.set(kId, new Set());
		mapelsWithGradesByKelas.get(kId).add(mId);

		if (r.updated_at) {
			nkUpdatedByPair.set(pairKey, getMaxIsoDate(nkUpdatedByPair.get(pairKey), r.updated_at));
			recordKelasLatest(kId, r.updated_at);
		}
	});

	const nklSetByPair = new Map();
	const nklUpdatedByPair = new Map();

	(nklRows || []).forEach((r) => {
		const kId = String(r.kelas_id || '');
		const mId = String(r.mapel_id || '');
		const sId = String(r.siswa_id || '');
		if (!kId || !mId || !sId) return;
		if (!activeSiswaIdsByKelasId.get(kId)?.has(sId)) return;
		const hasDesc = Boolean(String(r.deskripsi_tertinggi || '').trim() || String(r.deskripsi_terendah || '').trim());
		if (!hasDesc) return;

		const pairKey = `${kId}__${mId}`;
		if (!nklSetByPair.has(pairKey)) nklSetByPair.set(pairKey, new Set());
		nklSetByPair.get(pairKey).add(sId);

		if (!mapelsWithGradesByKelas.has(kId)) mapelsWithGradesByKelas.set(kId, new Set());
		mapelsWithGradesByKelas.get(kId).add(mId);

		if (r.updated_at) {
			nklUpdatedByPair.set(pairKey, getMaxIsoDate(nklUpdatedByPair.get(pairKey), r.updated_at));
			recordKelasLatest(kId, r.updated_at);
		}
	});

	// Aggregate Wali Kelas data (Ketidakhadiran, Catatan, Ekskul, Pleno)
	const absenSiswaByKelas = new Map();
	const absenUpdatedByKelas = new Map();
	const catatanSiswaByKelas = new Map();
	const catatanUpdatedByKelas = new Map();
	(absenRows || []).forEach((r) => {
		const kId = String(r.kelas_id || '');
		const sId = String(r.siswa_id || '');
		if (!kId || !sId || !activeSiswaIdsByKelasId.get(kId)?.has(sId)) return;
		if (!absenSiswaByKelas.has(kId)) absenSiswaByKelas.set(kId, new Set());
		absenSiswaByKelas.get(kId).add(sId);
		if (r.updated_at) {
			absenUpdatedByKelas.set(kId, getMaxIsoDate(absenUpdatedByKelas.get(kId), r.updated_at));
		}
		if (String(r.catatan_wali_kelas || '').trim()) {
			if (!catatanSiswaByKelas.has(kId)) catatanSiswaByKelas.set(kId, new Set());
			catatanSiswaByKelas.get(kId).add(sId);
			if (r.updated_at) {
				catatanUpdatedByKelas.set(kId, getMaxIsoDate(catatanUpdatedByKelas.get(kId), r.updated_at));
			}
		}
		if (r.updated_at) recordKelasLatest(kId, r.updated_at);
	});

	const ekskulSiswaByKelas = new Map();
	const ekskulFilledRecordsByKelas = new Map();
	(ekskulRows || []).forEach((r) => {
		const kId = String(r.kelas_id || '');
		const sId = String(r.siswa_id || '');
		if (!kId || !sId || !activeSiswaIdsByKelasId.get(kId)?.has(sId)) return;
		const filled = Boolean(String(r.predikat || '').trim() || String(r.keterangan || '').trim());
		if (!filled) return;
		if (!ekskulSiswaByKelas.has(kId)) ekskulSiswaByKelas.set(kId, new Set());
		ekskulSiswaByKelas.get(kId).add(sId);
		if (!ekskulFilledRecordsByKelas.has(kId)) ekskulFilledRecordsByKelas.set(kId, []);
		ekskulFilledRecordsByKelas.get(kId).push({
			siswa_id: sId,
			nama_ekskul: String(r.nama_ekskul || '').trim(),
			updated_at: r.updated_at || null,
		});
		if (r.updated_at) {
			recordKelasLatest(kId, r.updated_at);
		}
	});

	// Susun daftar baris Ekstrakurikuler individual untuk matriks (Pramuka, Aswaja, Khot, & Pilihan terisi)
	const ekskulDefs = [];
	const matchesExistingEkskulDef = (candidate) =>
		ekskulDefs.some((d) => isMatchingEkskulMapel(candidate, d.mapelObj || d.label));

	// 1. Wajib dari master_ekstrakurikuler (selain mapel ekskul)
	(masterEkskulList || []).forEach((item) => {
		if (!item?.nama_ekskul || item.is_aktif === false) return;
		const kat = String(item.kategori || '').toLowerCase();
		if (kat !== 'wajib' && kat !== 'wajib pondok') return;
		if (ekskulMapels.some((em) => isMatchingEkskulMapel(item.nama_ekskul, em))) return;
		if (matchesExistingEkskulDef(item.nama_ekskul)) return;
		const cleanName = getOfficialEkskulName(String(item.nama_ekskul).trim());
		ekskulDefs.push({
			id: `__WALI_EKSKUL_${cleanName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}__`,
			label: cleanName,
			sublabel: 'Ekstrakurikuler Wajib',
			mapelObj: null,
			tingkat: normalizeTingkatArray(item.tingkat, cleanName),
		});
	});

	const schoolJenjang = resolveSchoolJenjang({ kelasList, mapelList });
	const defaultJenjangTingkat = schoolJenjang === 'SMA' ? [10, 11, 12] : [7, 8, 9];

	// Pastikan Pramuka selalu ada di daftar baris ekskul
	if (!matchesExistingEkskulDef('Pramuka')) {
		ekskulDefs.unshift({
			id: '__WALI_EKSKUL_PRAMUKA__',
			label: 'Pramuka',
			sublabel: 'Ekstrakurikuler Wajib',
			mapelObj: null,
			tingkat: defaultJenjangTingkat,
		});
	}

	// 2. Mapel berkategori Ekskul (seperti Aswaja & Khot)
	ekskulMapels.forEach((m) => {
		const officialName = getOfficialEkskulName(m.id, m);
		if (matchesExistingEkskulDef(m) || matchesExistingEkskulDef(officialName)) return;
		ekskulDefs.push({
			id: `__EKSKUL_MAPEL_${String(m.id)}__`,
			label: officialName,
			sublabel: 'Ekstrakurikuler (Mapel)',
			mapelObj: m,
			tingkat: null,
		});
	});

	// 2b. Ekstrakurikuler KKA otomatis dari nilai mapel Informatika
	if (kkaConfig.enabled && informatikaMapels.length > 0 && !matchesExistingEkskulDef(kkaConfig.nama_ekskul)) {
		ekskulDefs.push({
			id: '__EKSKUL_KKA__',
			label: kkaConfig.nama_ekskul,
			sublabel: 'Otomatis dari Informatika',
			mapelObj: informatikaMapels[0],
			sourceMapelIds: informatikaMapels.map((m) => String(m.id)),
			isKka: true,
			tingkat: kkaConfig.tingkat,
		});
	}

	// 3. Ekskul pilihan tambahan yang sudah memiliki isian di rapor_ekstrakurikuler
	(ekskulRows || []).forEach((r) => {
		const kId = String(r.kelas_id || '');
		const sId = String(r.siswa_id || '');
		if (!kId || !sId || !activeSiswaIdsByKelasId.get(kId)?.has(sId)) return;
		const filled = Boolean(String(r.predikat || '').trim() || String(r.keterangan || '').trim());
		const nama = String(r.nama_ekskul || '').trim();
		if (!filled || !nama || isKkaEkskul(nama, kkaConfig) || matchesExistingEkskulDef(nama)) return;
		ekskulDefs.push({
			id: `__WALI_EKSKUL_PILIHAN_${nama.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}__`,
			label: nama,
			sublabel: 'Ekstrakurikuler Pilihan',
			mapelObj: null,
			tingkat: defaultJenjangTingkat,
		});
	});

	const sortedEkskulDefs = sortEkskulList(ekskulDefs);
	ekskulDefs.splice(0, ekskulDefs.length, ...sortedEkskulDefs);

	const plenoSiswaByKelas = new Map();
	if (semNum === 2) {
		(plenoRows || []).forEach((r) => {
			const sId = String(r.siswa_id || '');
			const kId = siswaIdToKelasId.get(sId);
			if (!kId || !String(r.keputusan_pleno || '').trim()) return;
			if (!plenoSiswaByKelas.has(kId)) plenoSiswaByKelas.set(kId, new Set());
			plenoSiswaByKelas.get(kId).add(sId);
			if (r.updated_at) recordKelasLatest(kId, r.updated_at);
		});
	}

	// Build kelas_list, matrix cells, and guru_list
	const matrixCells = {};
	const waliMatrixCells = {};
	const absensiCatRows = [
		{ id: '__WALI_ABSENSI__', label: 'Ketidakhadiran (Absensi)', sublabel: 'Data Wali Kelas' },
		{ id: '__WALI_CATATAN__', label: 'Catatan Wali Kelas', sublabel: 'Data Wali Kelas' },
	];
	const waliMatrixRows = [
		...ekskulDefs.map((d) => ({ id: d.id, label: d.label, sublabel: d.sublabel })),
		...absensiCatRows,
	];
	const usedMatrixMapelIds = new Set();
	const guruMap = new Map();

	let totalMapelKelas = 0;
	let mapelKuantitatifSelesai = 0;
	let mapelKuantitatifParsial = 0;
	let mapelKuantitatifBelum = 0;
	let mapelKualitatifSelesai = 0;
	let mapelKualitatifParsial = 0;
	let mapelKualitatifBelum = 0;

	let kelasPrintedComplete = 0;
	let kelasNeedsReprint = 0;
	let kelasSiapCetak = 0;
	let kelasLockedWali = 0;
	let totalSiswaAktif = 0;
	let absensiSelesaiKelas = 0;
	let catatanSelesaiKelas = 0;
	let ekskulSelesaiKelas = 0;
	let plenoSelesaiKelas = 0;

	const kktpMap = buildKktpLookup(kktpList || []);
	const belowKktpItems = [];
	const extremeScoreItems = [];
	const uniformScoreClasses = [];
	const mapelScoreAggMap = new Map();
	let schoolScoreSum = 0;
	let schoolScoreCount = 0;

	const kelasResults = sortedKelas.map((k) => {
		const kId = String(k.id);
		const totalSiswa = activeSiswaIdsByKelasId.get(kId)?.size || 0;
		totalSiswaAktif += totalSiswa;
		const tingkatRoman = getTingkatRoman(k.nama_kelas);

		const waliNama =
			(k.id_wali_kelas && userMap.get(String(k.id_wali_kelas))) ||
			k.wali_kelas ||
			'Belum Ditentukan';

		const hasSchedule = classHasAnySchedule.has(kId);
		const assignedSet = classAssignedMapelIds.get(kId) || new Set();
		const gradedSet = mapelsWithGradesByKelas.get(kId) || new Set();

		const activeMapels = intraMapels.filter((m) => {
			if (!hasSchedule) return true;
			return assignedSet.has(String(m.id)) || gradedSet.has(String(m.id));
		});

		let kuanSelesai = 0;
		let kuanParsial = 0;
		let kuanBelum = 0;
		let kualSelesai = 0;
		let kualParsial = 0;
		let kualBelum = 0;
		let kelasScoreSum = 0;
		let kelasScoreCount = 0;
		let kelasBelowKktp = 0;
		let kelasExtremeCount = 0;

		const mapelDetails = activeMapels.map((m) => {
			const mId = String(m.id);
			usedMatrixMapelIds.add(mId);
			const pairKey = `${kId}__${mId}`;
			const kuanCount = nkSetByPair.get(pairKey)?.size || 0;
			const kualCount = nklSetByPair.get(pairKey)?.size || 0;
			const kuanStatus = computeProgressStatus(kuanCount, totalSiswa);
			const kualStatus = computeProgressStatus(kualCount, totalSiswa);

			if (kuanStatus === 'selesai') {
				kuanSelesai += 1;
				mapelKuantitatifSelesai += 1;
			} else if (kuanStatus === 'parsial') {
				kuanParsial += 1;
				mapelKuantitatifParsial += 1;
			} else {
				kuanBelum += 1;
				mapelKuantitatifBelum += 1;
			}

			if (kualStatus === 'selesai') {
				kualSelesai += 1;
				mapelKualitatifSelesai += 1;
			} else if (kualStatus === 'parsial') {
				kualParsial += 1;
				mapelKualitatifParsial += 1;
			} else {
				kualBelum += 1;
				mapelKualitatifBelum += 1;
			}

			totalMapelKelas += 1;

			const teacher = teacherByKelasMapel.get(pairKey) || null;
			const guruNama = teacher?.guru_nama || 'Belum Ditugaskan';
			const kuanUpdatedAt = nkUpdatedByPair.get(pairKey) || null;
			const kualUpdatedAt = nklUpdatedByPair.get(pairKey) || null;

			// Audit Nilai Kuantitatif (KKTP, rata-rata, nilai ekstrem, nilai seragam)
			const kktp = resolveTaskKkm({
				kelas: k.nama_kelas,
				mapel: m.mapel,
				mapelId: m.id,
				kktpMap,
			});
			const pairScoresMap = nkScoresByPair.get(pairKey);
			let pairSum = 0;
			let pairCount = 0;
			let pairBelowKktp = 0;
			const distinctScores = new Set();

			if (!mapelScoreAggMap.has(mId)) {
				mapelScoreAggMap.set(mId, {
					mapel_id: mId,
					mapel_nama: m.mapel || m.nama_resmi || mId,
					mapel_resmi: m.nama_resmi || m.mapel || mId,
					total_graded: 0,
					sum: 0,
					min_score: null,
					max_score: null,
					below_kktp_count: 0,
				});
			}
			const mAgg = mapelScoreAggMap.get(mId);

			if (pairScoresMap && pairScoresMap.size > 0) {
				pairScoresMap.forEach((nilai, sId) => {
					pairSum += nilai;
					pairCount += 1;
					kelasScoreSum += nilai;
					kelasScoreCount += 1;
					schoolScoreSum += nilai;
					schoolScoreCount += 1;
					distinctScores.add(nilai);

					mAgg.total_graded += 1;
					mAgg.sum += nilai;
					mAgg.min_score = mAgg.min_score === null ? nilai : Math.min(mAgg.min_score, nilai);
					mAgg.max_score = mAgg.max_score === null ? nilai : Math.max(mAgg.max_score, nilai);

					const sInfo = siswaInfoById.get(sId) || { id: sId, nis: '-', nama_lengkap: sId };
					const mapelLabel = m.mapel || m.nama_resmi || mId;

					if (nilai < kktp) {
						pairBelowKktp += 1;
						kelasBelowKktp += 1;
						mAgg.below_kktp_count += 1;
						belowKktpItems.push({
							siswa_id: sId,
							siswa_nama: sInfo.nama_lengkap,
							nis: sInfo.nis,
							kelas_id: kId,
							kelas_nama: k.nama_kelas,
							tingkat: tingkatRoman,
							mapel_id: mId,
							mapel_nama: mapelLabel,
							guru_nama: guruNama,
							nilai_akhir: nilai,
							kktp,
						});
					}

					if (nilai === 0 || nilai < 50) {
						kelasExtremeCount += 1;
						extremeScoreItems.push({
							siswa_id: sId,
							siswa_nama: sInfo.nama_lengkap,
							nis: sInfo.nis,
							kelas_id: kId,
							kelas_nama: k.nama_kelas,
							tingkat: tingkatRoman,
							mapel_id: mId,
							mapel_nama: mapelLabel,
							guru_nama: guruNama,
							nilai_akhir: nilai,
							kktp,
							jenis: nilai === 0 ? 'Nilai 0' : 'Nilai < 50',
						});
					}
				});

				if (pairCount >= 5 && distinctScores.size === 1) {
					uniformScoreClasses.push({
						kelas_id: kId,
						kelas_nama: k.nama_kelas,
						tingkat: tingkatRoman,
						mapel_id: mId,
						mapel_nama: m.mapel || m.nama_resmi || mId,
						guru_nama: guruNama,
						total_graded: pairCount,
						uniform_score: Array.from(distinctScores)[0],
					});
				}
			}

			const detailObj = {
				mapel_id: mId,
				mapel_nama: m.mapel || m.nama_resmi || mId,
				mapel_resmi: m.nama_resmi || m.mapel || mId,
				guru_id: teacher?.guru_id || null,
				guru_nama: guruNama,
				total_siswa: totalSiswa,
				kuan_count: kuanCount,
				kuan_status: kuanStatus,
				kuan_updated_at: kuanUpdatedAt,
				kual_count: kualCount,
				kual_status: kualStatus,
				kual_updated_at: kualUpdatedAt,
				kktp,
				avg_score: pairCount > 0 ? parseFloat((pairSum / pairCount).toFixed(2)) : null,
				below_kktp_count: pairBelowKktp,
			};

			matrixCells[pairKey] = {
				kelas_id: kId,
				kelas_nama: k.nama_kelas,
				mapel_id: mId,
				mapel_nama: detailObj.mapel_nama,
				mapel_resmi: detailObj.mapel_resmi,
				active: true,
				...detailObj,
			};

			const gKey = teacher?.guru_id || '__UNASSIGNED__';
			if (!guruMap.has(gKey)) {
				guruMap.set(gKey, {
					guru_id: teacher?.guru_id || null,
					guru_nama: teacher?.guru_nama || 'Belum Ditugaskan',
					total_penugasan: 0,
					kuan_selesai: 0,
					kuan_parsial: 0,
					kuan_belum: 0,
					kual_selesai: 0,
					kual_parsial: 0,
					kual_belum: 0,
					items: [],
				});
			}
			const gEntry = guruMap.get(gKey);
			gEntry.total_penugasan += 1;
			if (kuanStatus === 'selesai') gEntry.kuan_selesai += 1;
			else if (kuanStatus === 'parsial') gEntry.kuan_parsial += 1;
			else gEntry.kuan_belum += 1;

			if (kualStatus === 'selesai') gEntry.kual_selesai += 1;
			else if (kualStatus === 'parsial') gEntry.kual_parsial += 1;
			else gEntry.kual_belum += 1;

			gEntry.items.push({
				kelas_id: kId,
				kelas_nama: k.nama_kelas,
				...detailObj,
			});

			return detailObj;
		});

		const absensiCount = absenSiswaByKelas.get(kId)?.size || 0;
		const catatanWaliCount = catatanSiswaByKelas.get(kId)?.size || 0;
		const ekskulCount = ekskulSiswaByKelas.get(kId)?.size || 0;
		const plenoCount = plenoSiswaByKelas.get(kId)?.size || 0;

		if (totalSiswa > 0 && absensiCount >= totalSiswa) absensiSelesaiKelas += 1;
		if (totalSiswa > 0 && catatanWaliCount >= totalSiswa) catatanSelesaiKelas += 1;
		if (totalSiswa > 0 && ekskulCount >= totalSiswa) ekskulSelesaiKelas += 1;
		if (semNum === 2 && totalSiswa > 0 && plenoCount >= totalSiswa) plenoSelesaiKelas += 1;

		const kelasTingkat = extractTingkat(k.nama_kelas);
		const classEkskulRecs = ekskulFilledRecordsByKelas.get(kId) || [];

		ekskulDefs.forEach((ekDef) => {
			const applicable = isEkskulApplicableForTingkat(
				ekDef.mapelObj || ekDef.label,
				kelasTingkat,
				ekDef.tingkat
			);
			const filledIds = new Set();
			let latestEkskulTs = null;

			classEkskulRecs.forEach((rec) => {
				if (isMatchingEkskulMapel(rec.nama_ekskul, ekDef.mapelObj || ekDef.label)) {
					filledIds.add(rec.siswa_id);
					if (rec.updated_at) latestEkskulTs = getMaxIsoDate(latestEkskulTs, rec.updated_at);
				}
			});

			let teacherName = waliNama;
			if (ekDef.isKka) {
				filledIds.clear();
				latestEkskulTs = null;
				const srcIds = ekDef.sourceMapelIds || (ekDef.mapelObj ? [String(ekDef.mapelObj.id)] : []);
				for (const mId of srcIds) {
					const pairKey = `${kId}__${mId}`;
					const nkSet = nkSetByPair.get(pairKey);
					if (nkSet) {
						nkSet.forEach((sid) => filledIds.add(sid));
					}
					const nkTs = nkUpdatedByPair.get(pairKey);
					if (nkTs) latestEkskulTs = getMaxIsoDate(latestEkskulTs, nkTs);
					const assignedTeacher = teacherByKelasMapel.get(pairKey)?.guru_nama;
					if (assignedTeacher && teacherName === waliNama) teacherName = assignedTeacher;
				}
			} else if (ekDef.mapelObj) {
				const pairKey = `${kId}__${String(ekDef.mapelObj.id)}`;
				const nkSet = nkSetByPair.get(pairKey);
				if (nkSet) {
					nkSet.forEach((sid) => filledIds.add(sid));
				}
				const nkTs = nkUpdatedByPair.get(pairKey);
				if (nkTs) latestEkskulTs = getMaxIsoDate(latestEkskulTs, nkTs);
				const assignedTeacher = teacherByKelasMapel.get(pairKey)?.guru_nama;
				if (assignedTeacher) teacherName = assignedTeacher;
			}

			if (!applicable && filledIds.size === 0) return;

			waliMatrixCells[`${kId}__${ekDef.id}`] = {
				is_wali_row: true,
				is_ekskul_row: true,
				kelas_id: kId,
				kelas_nama: k.nama_kelas,
				row_id: ekDef.id,
				mapel_resmi: ekDef.label,
				guru_nama: teacherName,
				total_siswa: totalSiswa,
				count: filledIds.size,
				status: computeProgressStatus(filledIds.size, totalSiswa),
				updated_at: latestEkskulTs,
			};
		});

		const waliSpecs = [
			{
				row: absensiCatRows[0],
				count: absensiCount,
				updatedAt: absenUpdatedByKelas.get(kId) || null,
			},
			{
				row: absensiCatRows[1],
				count: catatanWaliCount,
				updatedAt: catatanUpdatedByKelas.get(kId) || null,
			},
		];
		waliSpecs.forEach(({ row, count, updatedAt }) => {
			waliMatrixCells[`${kId}__${row.id}`] = {
				is_wali_row: true,
				is_ekskul_row: false,
				kelas_id: kId,
				kelas_nama: k.nama_kelas,
				row_id: row.id,
				mapel_resmi: row.label,
				guru_nama: waliNama,
				total_siswa: totalSiswa,
				count,
				status: computeProgressStatus(count, totalSiswa),
				updated_at: updatedAt,
			};
		});

		const lockInfo = lockStatusMap?.[kId] || {};
		const isLockedWali = Boolean(lockInfo.is_locked_wali);
		if (isLockedWali) kelasLockedWali += 1;

		const printInfo = printStatusMap?.[kId] || {};
		const isPrintedComplete = Boolean(printInfo.is_printed_complete);
		const printedAt = printInfo.printed_at || null;
		const printedByName = printInfo.printed_by_name || null;
		const catatanCetak = printInfo.catatan_cetak || '';

		const latestDataUpdatedAt = latestDataByKelas.get(kId) || null;
		const needsReprint = Boolean(
			isPrintedComplete &&
				printedAt &&
				latestDataUpdatedAt &&
				new Date(latestDataUpdatedAt).getTime() > new Date(printedAt).getTime()
		);

		const isSiapCetak =
			activeMapels.length > 0 &&
			kuanSelesai >= activeMapels.length &&
			kualSelesai >= activeMapels.length &&
			totalSiswa > 0 &&
			absensiCount >= totalSiswa;

		if (isPrintedComplete) kelasPrintedComplete += 1;
		if (needsReprint) kelasNeedsReprint += 1;
		if (isSiapCetak) kelasSiapCetak += 1;

		const totalMapel = activeMapels.length;

		return {
			id: kId,
			nama_kelas: k.nama_kelas,
			tingkat: getTingkatRoman(k.nama_kelas),
			wali_nama: waliNama,
			total_siswa: totalSiswa,
			total_mapel: totalMapel,
			mapel_kuantitatif_selesai: kuanSelesai,
			mapel_kuantitatif_parsial: kuanParsial,
			mapel_kuantitatif_belum: kuanBelum,
			mapel_kualitatif_selesai: kualSelesai,
			mapel_kualitatif_parsial: kualParsial,
			mapel_kualitatif_belum: kualBelum,
			persen_kuantitatif: totalMapel > 0 ? Math.round((kuanSelesai / totalMapel) * 100) : 0,
			persen_kualitatif: totalMapel > 0 ? Math.round((kualSelesai / totalMapel) * 100) : 0,
			absensi_count: absensiCount,
			catatan_wali_count: catatanWaliCount,
			ekskul_count: ekskulCount,
			pleno_count: plenoCount,
			is_locked_wali: isLockedWali,
			locked_at_wali: lockInfo.locked_at_wali || null,
			locked_by_name: lockInfo.locked_by_name || null,
			is_printed_complete: isPrintedComplete,
			printed_at: printedAt,
			printed_by_name: printedByName,
			catatan_cetak: catatanCetak,
			latest_data_updated_at: latestDataUpdatedAt,
			needs_reprint: needsReprint,
			is_siap_cetak: isSiapCetak,
			avg_nilai_rapor: kelasScoreCount > 0 ? parseFloat((kelasScoreSum / kelasScoreCount).toFixed(2)) : null,
			graded_entries_count: kelasScoreCount,
			below_kktp_count: kelasBelowKktp,
			extreme_score_count: kelasExtremeCount,
			mapel_details: mapelDetails,
		};
	});

	const matrixMapels = intraMapels
		.filter((m) => usedMatrixMapelIds.has(String(m.id)))
		.map((m) => ({
			id: String(m.id),
			mapel: m.mapel || m.nama_resmi,
			nama_resmi: m.nama_resmi || m.mapel,
		}));

	const guruList = Array.from(guruMap.values()).sort((a, b) => {
		if (!a.guru_id && b.guru_id) return 1;
		if (a.guru_id && !b.guru_id) return -1;
		const aPending = a.total_penugasan - Math.min(a.kuan_selesai, a.kual_selesai);
		const bPending = b.total_penugasan - Math.min(b.kuan_selesai, b.kual_selesai);
		if (bPending !== aPending) return bPending - aPending;
		return String(a.guru_nama || '').localeCompare(String(b.guru_nama || ''), 'id');
	});

	const mapelStats = intraMapels
		.filter((m) => mapelScoreAggMap.has(String(m.id)))
		.map((m) => {
			const agg = mapelScoreAggMap.get(String(m.id));
			const avg = agg.total_graded > 0 ? parseFloat((agg.sum / agg.total_graded).toFixed(2)) : null;
			const tuntasCount = Math.max(0, agg.total_graded - agg.below_kktp_count);
			const tuntasPersen =
				agg.total_graded > 0 ? Math.round((tuntasCount / agg.total_graded) * 100) : 0;
			return {
				mapel_id: agg.mapel_id,
				mapel_nama: agg.mapel_nama,
				mapel_resmi: agg.mapel_resmi,
				total_graded: agg.total_graded,
				avg_score: avg,
				min_score: agg.min_score,
				max_score: agg.max_score,
				below_kktp_count: agg.below_kktp_count,
				tuntas_persen: tuntasPersen,
			};
		});

	belowKktpItems.sort((a, b) => {
		const kc = naturalSortKelas({ nama_kelas: a.kelas_nama }, { nama_kelas: b.kelas_nama });
		if (kc !== 0) return kc;
		if (a.nilai_akhir !== b.nilai_akhir) return a.nilai_akhir - b.nilai_akhir;
		return String(a.siswa_nama).localeCompare(String(b.siswa_nama), 'id');
	});

	extremeScoreItems.sort((a, b) => {
		if (a.nilai_akhir !== b.nilai_akhir) return a.nilai_akhir - b.nilai_akhir;
		return naturalSortKelas({ nama_kelas: a.kelas_nama }, { nama_kelas: b.kelas_nama });
	});

	const avgSchoolScore =
		schoolScoreCount > 0 ? parseFloat((schoolScoreSum / schoolScoreCount).toFixed(2)) : null;

	return {
		tahun_ajaran: tahunAjaran,
		semester: semNum,
		summary: {
			total_kelas: kelasResults.length,
			total_siswa_aktif: totalSiswaAktif,
			total_mapel_kelas: totalMapelKelas,
			mapel_kuantitatif_selesai: mapelKuantitatifSelesai,
			mapel_kuantitatif_parsial: mapelKuantitatifParsial,
			mapel_kuantitatif_belum: mapelKuantitatifBelum,
			persen_kuantitatif:
				totalMapelKelas > 0 ? Math.round((mapelKuantitatifSelesai / totalMapelKelas) * 100) : 0,
			mapel_kualitatif_selesai: mapelKualitatifSelesai,
			mapel_kualitatif_parsial: mapelKualitatifParsial,
			mapel_kualitatif_belum: mapelKualitatifBelum,
			persen_kualitatif:
				totalMapelKelas > 0 ? Math.round((mapelKualitatifSelesai / totalMapelKelas) * 100) : 0,
			kelas_printed_complete: kelasPrintedComplete,
			kelas_belum_print: Math.max(0, kelasResults.length - kelasPrintedComplete),
			kelas_needs_reprint: kelasNeedsReprint,
			kelas_siap_cetak: kelasSiapCetak,
			kelas_locked_wali: kelasLockedWali,
			absensi_selesai_kelas: absensiSelesaiKelas,
			catatan_selesai_kelas: catatanSelesaiKelas,
			ekskul_selesai_kelas: ekskulSelesaiKelas,
			pleno_selesai_kelas: plenoSelesaiKelas,
			is_locked_global: Boolean(isLockedGlobal),
			locked_at_global: lockedAtGlobal || null,
			avg_school_score: avgSchoolScore,
			below_kktp_count: belowKktpItems.length,
			extreme_score_count: extremeScoreItems.length,
			uniform_class_count: uniformScoreClasses.length,
		},
		kelas_list: kelasResults,
		matrix: {
			mapels: matrixMapels,
			kelas: kelasResults.map((k) => ({ id: k.id, nama_kelas: k.nama_kelas, tingkat: k.tingkat })),
			cells: matrixCells,
			wali_rows: waliMatrixRows,
			wali_cells: waliMatrixCells,
		},
		guru_list: guruList,
		grade_audit: {
			total_graded_entries: schoolScoreCount,
			avg_school_score: avgSchoolScore,
			below_kktp_count: belowKktpItems.length,
			extreme_score_count: extremeScoreItems.length,
			uniform_class_count: uniformScoreClasses.length,
			below_kktp_items: belowKktpItems,
			extreme_score_items: extremeScoreItems,
			uniform_score_classes: uniformScoreClasses,
			mapel_stats: mapelStats,
		},
	};
}
