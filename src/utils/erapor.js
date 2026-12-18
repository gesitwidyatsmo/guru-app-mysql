/**
 * Helper & Utility Functions untuk Modul E-Rapor (Kurikulum Merdeka)
 * SMP IT Tebuireng 4 Al-Ishlah
 */
import {
	isEkskulMapel,
	isMatchingEkskulMapel,
	getOfficialEkskulName,
	getPredikatFromNilai,
	getDefaultNarasiEkskul,
} from '@/lib/eraporEkskulUtils';
import {
	DEFAULT_KKTP_BY_TINGKAT_ALL,
	parseTingkatNumber,
	tingkatNumberToRoman,
} from '@/lib/jenjangUtils';
import {
	lowercaseFirstPreservingTerms,
	cleanTpDeskripsi,
	generateCapaianDeskripsi,
	isAutoCapaianMatch,
} from '@/lib/eraporCapaianUtils';

export {
	lowercaseFirstPreservingTerms,
	cleanTpDeskripsi,
	generateCapaianDeskripsi,
	isAutoCapaianMatch,
};

/**
 * Ekstrak tingkat kelas dari nama rombel (SMP: "VII.A" -> 7..9, SMA: "X.A" / "10.A" -> 10..12)
 * @param {string} namaKelas
 * @returns {number} Tingkat 7..12 (default 7)
 */
export function extractTingkat(namaKelas = '') {
	return parseTingkatNumber(namaKelas) ?? 7;
}

export function extractTingkatRoman(namaKelas = '') {
	return tingkatNumberToRoman(extractTingkat(namaKelas));
}

export const DEFAULT_KKTP_BY_TINGKAT = DEFAULT_KKTP_BY_TINGKAT_ALL;

/**
 * Mengambil nilai KKM / KKTP resmi dari kurikulum_kktp berdasarkan mapel, jenjang, dan periode.
 * Mendukung format romawi ('VII'..'XII') maupun angka ('7'..'12') di kolom tingkat_kelas.
 */
export async function getKKTPForMapel(supabase, { mapelId, namaKelas, tahunAjaran, semester }) {
	const tingkatNum = extractTingkat(namaKelas);
	const tingkat = tingkatNumberToRoman(tingkatNum);
	const tingkatCandidates = [...new Set([tingkat, String(tingkatNum)])];
	const fallbackKkm = DEFAULT_KKTP_BY_TINGKAT[tingkat] || 75;
	if (!mapelId || !namaKelas) {
		return { kkm: fallbackKkm, kkmSource: 'Standar Sekolah', tingkat };
	}

	if (tahunAjaran && semester) {
		const { data: exactRows } = await supabase
			.from('kurikulum_kktp')
			.select('nilai_kktp')
			.eq('mapel_id', mapelId)
			.in('tingkat_kelas', tingkatCandidates)
			.eq('tahun_ajar_id', tahunAjaran)
			.eq('semester', parseInt(semester, 10))
			.limit(1);

		const row = exactRows?.[0];
		if (row && row.nilai_kktp !== null && !isNaN(Number(row.nilai_kktp))) {
			return { kkm: Number(row.nilai_kktp), kkmSource: `Kurikulum (Kelas ${tingkat})`, tingkat };
		}
	}

	const { data: fallbackRows } = await supabase
		.from('kurikulum_kktp')
		.select('nilai_kktp')
		.eq('mapel_id', mapelId)
		.in('tingkat_kelas', tingkatCandidates)
		.order('updated_at', { ascending: false })
		.limit(1);

	const fb = fallbackRows?.[0];
	if (fb && fb.nilai_kktp !== null && !isNaN(Number(fb.nilai_kktp))) {
		return { kkm: Number(fb.nilai_kktp), kkmSource: `Kurikulum (Kelas ${tingkat})`, tingkat };
	}

	return { kkm: fallbackKkm, kkmSource: `Standar Jenjang (Kelas ${tingkat})`, tingkat };
}

/**
 * Cek apakah kelas/rombel dalam status terkunci (Read-Only) baik secara Global (Kurikulum)
 * maupun oleh Wali Kelas di Leger Nilai.
 * @param {object} supabase Client Supabase terotentikasi
 * @param {{ kelasId?: string, kelas_id?: string, tahunAjaran?: string, tahun_ajaran?: string, semester: number|string }} params
 * @returns {Promise<{ isLocked: boolean, isGlobal: boolean, lockedByName: string }>}
 */
export async function checkClassLock(supabase, { kelasId, kelas_id, tahunAjaran, tahun_ajaran, semester }) {
	const targetKelasId = kelasId || kelas_id;
	let sem = semester ? parseInt(semester, 10) : null;
	let ta = tahunAjaran || tahun_ajaran || '';
	if (targetKelasId && (!ta || !sem)) {
		try {
			const { data: activeTa } = await supabase
				.from('tahun_ajar')
				.select('nama, semester')
				.eq('is_aktif', true)
				.maybeSingle?.();
			if (!ta && activeTa?.nama) ta = activeTa.nama;
			if (!sem && activeTa?.semester) sem = parseInt(activeTa.semester, 10);
		} catch {
			// ignore mock without maybeSingle
		}
	}
	sem = sem || 1;
	ta = ta || '2026/2027';

	// 1. Cek kunci global Kurikulum (authoritative dari rapor_pengaturan jika baris tersedia)
	let resolvedGlobalFromDb = false;
	try {
		const { data: setRapor, error: setErr } = await supabase
			.from('rapor_pengaturan')
			.select('is_locked_global')
			.limit(1)
			.maybeSingle();
		if (!setErr && setRapor !== null && setRapor !== undefined) {
			resolvedGlobalFromDb = true;
			if (setRapor.is_locked_global) {
				return { isLocked: true, isGlobal: true, lockedByName: 'Kurikulum (Global)' };
			}
		}
	} catch {
		// fallback ke app_settings
	}

	if (!resolvedGlobalFromDb) {
		try {
			const { data: appSet } = await supabase
				.from('app_settings')
				.select('value')
				.eq('key', 'rapor_settings')
				.maybeSingle();
			if (appSet?.value?.is_locked_global) {
				return { isLocked: true, isGlobal: true, lockedByName: 'Kurikulum (Global)' };
			}
		} catch {
			// fallback
		}
	}

	// 2. Cek kunci rombel tingkat Wali Kelas (authoritative dari rapor_status_kelas jika baris tersedia)
	if (targetKelasId) {
		let resolvedWaliFromDb = false;
		try {
			const { data: dbLock, error: lockErr } = await supabase
				.from('rapor_status_kelas')
				.select('is_locked_wali, locked_by:locked_by_wali(nama_lengkap)')
				.eq('id_kelas', targetKelasId)
				.eq('tahun_ajaran', ta)
				.eq('semester', sem)
				.maybeSingle();

			if (!lockErr && dbLock !== null && dbLock !== undefined) {
				resolvedWaliFromDb = true;
				if (dbLock.is_locked_wali) {
					return {
						isLocked: true,
						isGlobal: false,
						lockedByName: dbLock.locked_by?.nama_lengkap || 'Wali Kelas',
					};
				}
			}
		} catch {
			// fallback
		}

		if (!resolvedWaliFromDb) {
			try {
				const key = `rapor_locks_${ta}_${sem}`;
				const { data: appLocks } = await supabase
					.from('app_settings')
					.select('value')
					.eq('key', key)
					.maybeSingle();
				if (appLocks?.value?.[targetKelasId]?.is_locked_wali) {
					return {
						isLocked: true,
						isGlobal: false,
						lockedByName: appLocks.value[targetKelasId].locked_by_name || 'Wali Kelas',
					};
				}
			} catch {
				// fallback
			}
		}
	}

	return { isLocked: false, isGlobal: false, lockedByName: '' };
}

/**
 * Ambil data siswa dengan progressive column fallback apabila kolom opsional
 * (mis. `nisn` atau `nomor_absen`) belum dimigrasi di database Supabase live
 * (PostgreSQL SQLSTATE 42703 / undefined_column).
 *
 * @param {object} supabase - Instance Supabase client atau admin client
 * @param {object} [options]
 * @param {string|null} [options.kelasNama=null] - Filter nama kelas (`eq('kelas', kelasNama)` jika diisi)
 * @param {string|null} [options.status='Aktif'] - Filter status siswa (`null` untuk tanpa filter status)
 * @param {string[]} [options.columns=['id', 'nis', 'nisn', 'nama_lengkap']] - Daftar kolom yang diminta
 * @param {string[]} [options.optionalColumns=['nisn', 'nomor_absen']] - Kolom opsional yang aman di-drop bila belum ada di DB
 * @param {boolean} [options.orderByAbsen=false] - Urutkan berdasarkan `nomor_absen` lalu `nama_lengkap`
 * @returns {Promise<{ data: Array|null, error: object|null, hasNomorAbsen: boolean }>}
 */
export async function fetchSiswaSafe(supabase, options = {}) {
	const {
		kelasNama = null,
		status = 'Aktif',
		siswaIds = null,
		columns = ['id', 'nis', 'nisn', 'nama_lengkap'],
		optionalColumns = ['nisn', 'nomor_absen'],
		orderByAbsen = false,
	} = options;

	let activeCols = [...columns];
	const allowStar = activeCols.length === 1 && activeCols[0] === '*';
	let useAbsenOrder = Boolean(orderByAbsen && (allowStar || activeCols.includes('nomor_absen')));
	let hasNomorAbsen = allowStar || activeCols.includes('nomor_absen');

	// Retry hanya selama masih ada kolom opsional yang bisa diturunkan bila error 42703
	const maxAttempts = optionalColumns.length + 2;
	for (let attempt = 0; attempt < maxAttempts; attempt++) {
		let query = supabase.from('siswa').select(activeCols.join(', '));
		if (Array.isArray(siswaIds) && siswaIds.length > 0) {
			query = query.in('id', siswaIds);
		}
		if (kelasNama) {
			query = query.eq('kelas', kelasNama);
		}
		if (status) {
			query = query.eq('status', status);
		}
		if (useAbsenOrder) {
			query = query.order('nomor_absen', { ascending: true, nullsFirst: false });
		}
		query = query.order('nama_lengkap', { ascending: true });

		const { data, error } = await query;
		if (!error) {
			return { data: data || [], error: null, hasNomorAbsen };
		}

		const msg = String(error.message || '');
		const isMissingColError =
			error.code === '42703' ||
			/does not exist/i.test(msg) ||
			/could not find the .* column/i.test(msg);

		if (!isMissingColError) {
			return { data: null, error, hasNomorAbsen };
		}

		const remainingOpts = optionalColumns.filter((col) => activeCols.includes(col));
		if (remainingOpts.length === 0) {
			if (useAbsenOrder && /nomor_absen/i.test(msg)) {
				useAbsenOrder = false;
				hasNomorAbsen = false;
				continue;
			}
			return { data: null, error, hasNomorAbsen: false };
		}

		const matchedOpt = remainingOpts.find((col) =>
			new RegExp(`(?:^|[^a-zA-Z0-9_])${col}(?:[^a-zA-Z0-9_]|$)`, 'i').test(msg)
		);

		const colsToDrop = matchedOpt ? [matchedOpt] : remainingOpts;
		activeCols = activeCols.filter((c) => !colsToDrop.includes(c));
		if (colsToDrop.includes('nomor_absen')) {
			useAbsenOrder = false;
			hasNomorAbsen = false;
		}
	}

	return { data: [], error: null, hasNomorAbsen: false };
}

/**
 * Komparator peringkat siswa seragam untuk Leger dan Juara Kelas E-Rapor.
 * Mengutamakan rata-rata tertinggi, lalu total nilai tertinggi, lalu urutan abjad nama.
 *
 * @param {{ rata_rata?: number, total_nilai?: number, nama_lengkap?: string }} a
 * @param {{ rata_rata?: number, total_nilai?: number, nama_lengkap?: string }} b
 * @returns {number}
 */
export function compareStudentRanking(a, b) {
	const avgDiff = (Number(b?.rata_rata) || 0) - (Number(a?.rata_rata) || 0);
	if (Math.abs(avgDiff) > 1e-6) return avgDiff;
	const totalDiff = (Number(b?.total_nilai) || 0) - (Number(a?.total_nilai) || 0);
	if (Math.abs(totalDiff) > 1e-6) return totalDiff;
	return String(a?.nama_lengkap || '').localeCompare(String(b?.nama_lengkap || ''), 'id');
}

/**
 * Menyinkronkan nilai akhir kuantitatif ke tabel `rapor_ekstrakurikuler`
 * apabila mata pelajaran bertipe Ekstrakurikuler (`kelompok === 'Ekskul'`).
 */
export async function syncEkskulFromKuantitatif(
	supabase,
	{ kelasId, mapelId, semester, tahunAjaran, grades = [] }
) {
	if (!kelasId || !mapelId || !Array.isArray(grades) || grades.length === 0) return;

	const { data: mapelInfo } = await supabase
		.from('mapel')
		.select('id, mapel, nama_resmi, kelompok')
		.eq('id', mapelId)
		.maybeSingle();

	if (!(mapelInfo?.kelompok === 'Ekskul' || isEkskulMapel(mapelId, mapelInfo))) {
		return;
	}

	const semNum = parseInt(semester, 10) || 1;
	const ekskulName = getOfficialEkskulName(mapelId, mapelInfo);
	const allSiswaIds = [...new Set(grades.map((g) => g?.siswa_id).filter(Boolean))];
	if (allSiswaIds.length === 0) return;

	const validGrades = grades.filter(
		(g) => g?.siswa_id && g.nilai_akhir !== '' && g.nilai_akhir !== null && !isNaN(g.nilai_akhir)
	);
	const validSiswaSet = new Set(validGrades.map((g) => g.siswa_id));
	const emptySiswaIds = allSiswaIds.filter((sid) => !validSiswaSet.has(sid));

	const { data: existingRows } = await supabase
		.from('rapor_ekstrakurikuler')
		.select('id, siswa_id, kelas_id, nama_ekskul, predikat, keterangan')
		.in('siswa_id', allSiswaIds)
		.eq('semester', semNum)
		.eq('tahun_ajaran', tahunAjaran);

	const matchingRows = (existingRows || []).filter((row) =>
		isMatchingEkskulMapel(row.nama_ekskul, mapelInfo || mapelId)
	);

	// Hapus baris rapor_ekstrakurikuler untuk siswa yang nilai ekskul mapel-nya dikosongkan
	const emptySet = new Set(emptySiswaIds);
	const duplicateIdsToDelete = [];
	const existingByStudent = new Map();
	matchingRows.forEach((row) => {
		if (!validSiswaSet.has(row.siswa_id)) return;
		const prev = existingByStudent.get(row.siswa_id);
		if (!prev) {
			existingByStudent.set(row.siswa_id, row);
			return;
		}
		// Bila ada duplikasi nama lama & nama singkat baru pada DB, pertahankan baris yang sudah bernama kanonik
		if (row.nama_ekskul === ekskulName && prev.nama_ekskul !== ekskulName) {
			if (prev.id) duplicateIdsToDelete.push(prev.id);
			existingByStudent.set(row.siswa_id, row);
		} else if (row.id) {
			duplicateIdsToDelete.push(row.id);
		}
	});

	const idsToDelete = [
		...matchingRows.filter((row) => emptySet.has(row.siswa_id)).map((row) => row.id),
		...duplicateIdsToDelete,
	].filter(Boolean);
	if (idsToDelete.length > 0) {
		await supabase.from('rapor_ekstrakurikuler').delete().in('id', idsToDelete);
	}

	if (validGrades.length === 0) return;

	const nowIso = new Date().toISOString();
	const toInsert = [];
	const updatePromises = [];

	for (const g of validGrades) {
		const numScore = parseFloat(g.nilai_akhir);
		const pred = getPredikatFromNilai(numScore);
		const existingEks = existingByStudent.get(g.siswa_id);
		const existingPred = (existingEks?.predikat || '').trim();
		const existingKet = (existingEks?.keterangan || '').trim();
		// Jangan warisi narasi lama apabila predikat berubah dan guru tidak mengirim narasi kustom baru
		const canReuseExistingKet =
			Boolean(existingKet && existingKet !== '-') && (!existingPred || existingPred === pred);
		const ket =
			g.deskripsi?.trim() ||
			(canReuseExistingKet ? existingKet : '') ||
			getDefaultNarasiEkskul(mapelId, pred) ||
			'-';

		if (existingEks) {
			updatePromises.push(
				supabase
					.from('rapor_ekstrakurikuler')
					.update({
						kelas_id: kelasId,
						nama_ekskul: ekskulName,
						predikat: pred,
						keterangan: ket,
						updated_at: nowIso,
					})
					.eq('id', existingEks.id)
			);
		} else {
			toInsert.push({
				siswa_id: g.siswa_id,
				kelas_id: kelasId,
				semester: semNum,
				tahun_ajaran: tahunAjaran,
				nama_ekskul: ekskulName,
				predikat: pred,
				keterangan: ket,
				updated_at: nowIso,
			});
		}
	}

	if (updatePromises.length > 0) await Promise.all(updatePromises);
	if (toInsert.length > 0) await supabase.from('rapor_ekstrakurikuler').insert(toInsert);
}

/**
 * Menyinkronkan deskripsi capaian kualitatif ke kolom `rapor_ekstrakurikuler.keterangan`
 * menggunakan nama kolom skema resmi `nama_ekskul` (bukan `nama_kegiatan`).
 */
export async function syncEkskulFromKualitatif(
	supabase,
	{ kelasId, mapelId, semester, tahunAjaran, items = [] }
) {
	if (!kelasId || !mapelId || !Array.isArray(items) || items.length === 0) return;

	const { data: mapelInfo } = await supabase
		.from('mapel')
		.select('id, mapel, nama_resmi, kelompok')
		.eq('id', mapelId)
		.maybeSingle();

	if (!(mapelInfo?.kelompok === 'Ekskul' || isEkskulMapel(mapelId, mapelInfo))) {
		return;
	}

	const validItems = items.filter((item) => item?.siswa_id && item?.deskripsi_tertinggi && item.deskripsi_tertinggi.trim());
	if (validItems.length === 0) return;

	const semNum = parseInt(semester, 10) || 1;
	const ekskulName = getOfficialEkskulName(mapelId, mapelInfo);
	const siswaIds = validItems.map((i) => i.siswa_id);

	const { data: existingRows } = await supabase
		.from('rapor_ekstrakurikuler')
		.select('id, siswa_id, nama_ekskul')
		.in('siswa_id', siswaIds)
		.eq('semester', semNum)
		.eq('tahun_ajaran', tahunAjaran);

	const existingByStudent = new Map();
	const duplicateIdsToDelete = [];
	(existingRows || []).forEach((row) => {
		if (!isMatchingEkskulMapel(row.nama_ekskul, mapelInfo || mapelId)) return;
		const prev = existingByStudent.get(row.siswa_id);
		if (!prev) {
			existingByStudent.set(row.siswa_id, row);
			return;
		}
		if (row.nama_ekskul === ekskulName && prev.nama_ekskul !== ekskulName) {
			if (prev.id) duplicateIdsToDelete.push(prev.id);
			existingByStudent.set(row.siswa_id, row);
		} else if (row.id) {
			duplicateIdsToDelete.push(row.id);
		}
	});
	if (duplicateIdsToDelete.length > 0) {
		await supabase.from('rapor_ekstrakurikuler').delete().in('id', duplicateIdsToDelete);
	}

	const nowIso = new Date().toISOString();
	const updates = [];
	for (const item of validItems) {
		const existingEks = existingByStudent.get(item.siswa_id);
		if (existingEks) {
			updates.push(
				supabase
					.from('rapor_ekstrakurikuler')
					.update({
						kelas_id: kelasId,
						nama_ekskul: ekskulName,
						keterangan: item.deskripsi_tertinggi.trim(),
						updated_at: nowIso,
					})
					.eq('id', existingEks.id)
			);
		}
	}

	if (updates.length > 0) await Promise.all(updates);
}
