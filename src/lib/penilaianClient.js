import {
	buildTaskCompletionSummary,
	calcNilaiFromBenar,
	extractOnlineTaskPin,
	getTaskDisplayTitle,
	isOnlineTaskId,
	isValidScore,
	resolveTaskKkm,
} from './penilaianUtils';

/**
 * Memverifikasi apakah guru berhak mengelola tugas pada kelas dan mapel tertentu
 * melalui tabel guru_kbm atau jadwal tanpa gagal akibat baris multi-periode.
 *
 * @param {object} supabase
 * @param {string} userId
 * @param {string} kelas
 * @param {string} mapel
 * @returns {Promise<boolean>}
 */
export async function verifyGuruTaskPermission(supabase, userId, kelas, mapel) {
	if (!userId || !kelas || !mapel) return false;
	const [kbmRes, jdwRes] = await Promise.all([
		supabase.from('guru_kbm').select('id_kbm').eq('id_user', userId).eq('kelas', kelas).eq('mapel', mapel).limit(1),
		supabase.from('jadwal').select('id').eq('id_user', userId).eq('kelas', kelas).eq('mapel', mapel).limit(1),
	]);
	return Boolean((kbmRes.data && kbmRes.data.length > 0) || (jdwRes.data && jdwRes.data.length > 0));
}

/**
 * Mengubah daftar tugas mentah dan baris nilai siswa menjadi item ringkasan sidebar yang terurut terbaru.
 * Siswa boyong/non-aktif dikecualikan; untuk Tugas Online (`TGS-ONLINE-...`), judul diambil dari `deskripsi`.
 *
 * @param {object} params
 * @returns {Array<object>}
 */
export function buildTaskSidebarItems({
	tugasData = [],
	scoresData = [],
	kelas,
	mapel,
	siswaList = [],
	kktpList = [],
	kktpMap = null,
}) {
	const list = tugasData || [];
	const activeStudentsInClass = (siswaList || []).filter(
		(s) => s.kelas === kelas && (!s.status || s.status === 'Aktif')
	);
	const scoresByTugas = {};

	(scoresData || []).forEach((s) => {
		if (!scoresByTugas[s.tugas_id]) scoresByTugas[s.tugas_id] = [];
		scoresByTugas[s.tugas_id].push(s);
	});

	const taskKkm = resolveTaskKkm({ kelas, mapel, kktpList, kktpMap });

	return list
		.map((t) => {
			const summary = buildTaskCompletionSummary({
				activeStudents: activeStudentsInClass,
				scores: scoresByTugas[t.tugas_id] || [],
				kkm: taskKkm,
			});
			const isOnline = isOnlineTaskId(t.tugas_id);
			return {
				tugas_id: t.tugas_id,
				judul: getTaskDisplayTitle(t),
				kategori: t.kategori,
				deskripsi: t.deskripsi || '',
				type: t.type || 'Formatif',
				isOnline,
				pin: isOnline ? extractOnlineTaskPin(t.tugas_id) : null,
				tanggal: t.tanggal,
				kelas: t.kelas,
				mapel: t.mapel,
				kkm: summary.kkm,
				jumlahSiswaMengumpulkan: summary.gradedCount,
				totalSiswa: summary.activeTotal,
				belumDinilaiCount: summary.unscoredCount,
				diBawahKkmCount: summary.belowKkmCount,
				unscoredStudents: summary.unscoredStudents,
				belowKkmStudents: summary.belowKkmStudents,
			};
		})
		.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
}

/**
 * Mengambil daftar tugas untuk sidebar lengkap dengan jumlah siswa aktif ternilai,
 * daftar siswa yang belum dinilai, serta siswa aktif yang masih di bawah KKM.
 * Siswa boyong/non-aktif dikecualikan; untuk Tugas Online (`TGS-ONLINE-...`), judul diambil dari `deskripsi`.
 *
 * @param {object} supabase
 * @param {object} params
 * @returns {Promise<Array<object>>}
 */
export async function fetchTaskSidebarList(
	supabase,
	{ kelas, mapel, tahunAjar, semester, role, userId, siswaList = [], kktpList = [], kktpMap = null }
) {
	let query = supabase
		.from('nilai_tugas')
		.select('tugas_id, kategori, deskripsi, type, tanggal, kelas, mapel, guru_id')
		.eq('kelas', kelas)
		.eq('mapel', mapel);

	if (tahunAjar) query = query.eq('tahun_ajar', tahunAjar);
	if (semester !== undefined && semester !== null) query = query.eq('semester', semester);
	if (role === 'Guru' && userId) query = query.eq('guru_id', userId);

	const { data: tugasData } = await query;
	const list = tugasData || [];
	const tugasIds = list.map((t) => t.tugas_id);

	let scoresData = [];
	if (tugasIds.length > 0) {
		const { data: siswaData } = await supabase
			.from('nilai_siswa')
			.select('tugas_id, siswa_id, nilai')
			.in('tugas_id', tugasIds);
		scoresData = siswaData || [];
	}

	return buildTaskSidebarItems({
		tugasData: list,
		scoresData,
		kelas,
		mapel,
		siswaList,
		kktpList,
		kktpMap,
	});
}

/**
 * Menghitung ulang skor pada tabel nilai_siswa secara massal (1 batch upsert berindeks PK `id`)
 * ketika pengaturan total soal / skala / pembulatan berubah.
 *
 * @param {object} supabase
 * @param {string} tugasId
 * @param {number|string} totalSoal
 * @param {number|string} skalaMaks
 * @param {string} pembulatan
 * @returns {Promise<number>}
 */
export async function recalculateTaskScoresFromJumlahBenar(supabase, tugasId, totalSoal, skalaMaks, pembulatan) {
	if (!tugasId) return 0;
	const { data: rows, error } = await supabase
		.from('nilai_siswa')
		.select('id, tugas_id, siswa_id, nama_siswa, jumlah_benar')
		.eq('tugas_id', tugasId)
		.not('jumlah_benar', 'is', null);
	if (error || !rows || rows.length === 0) return 0;

	const updates = rows
		.filter((r) => isValidScore(r.jumlah_benar))
		.map((r) => ({
			id: r.id,
			tugas_id: r.tugas_id || tugasId,
			siswa_id: r.siswa_id,
			nama_siswa: r.nama_siswa,
			jumlah_benar: r.jumlah_benar,
			nilai: calcNilaiFromBenar(r.jumlah_benar, totalSoal, skalaMaks, pembulatan),
		}));

	if (updates.length === 0) return 0;

	const { error: upsertErr } = await supabase
		.from('nilai_siswa')
		.upsert(updates, { onConflict: 'id' });
	if (upsertErr) throw upsertErr;

	return updates.length;
}

/**
 * Menyimpan perubahan nilai siswa per tugas secara batch (maksimal 3 query: delete, upsert by id, insert)
 * serta mengabaikan siswa berstatus non-aktif (boyong/lulus) agar catatan historis aman.
 *
 * @param {object} supabase
 * @param {object} params
 * @param {string} params.tugasId
 * @param {Array<{ siswa_id: string, nama_siswa: string, nilai: number|null, jumlah_benar: number|null, status?: string, isValid: boolean }>} params.entries
 * @returns {Promise<{ updatedCount: number, insertedCount: number, deletedCount: number }>}
 */
export async function syncTaskStudentGradesBatch(supabase, { tugasId, entries = [] }) {
	if (!tugasId || !Array.isArray(entries) || entries.length === 0) {
		return { updatedCount: 0, insertedCount: 0, deletedCount: 0 };
	}

	const { data: existingRows, error: fetchErr } = await supabase
		.from('nilai_siswa')
		.select('id, siswa_id, nama_siswa')
		.eq('tugas_id', tugasId);
	if (fetchErr) throw fetchErr;

	const existingByStudentId = new Map((existingRows || []).map((r) => [String(r.siswa_id), r]));
	const toUpsertExisting = [];
	const toInsertNew = [];
	const toDeleteIds = [];

	entries.forEach((entry) => {
		if (!entry || entry.siswa_id === undefined || entry.siswa_id === null) return;
		if (entry.status && entry.status !== 'Aktif') return;

		const sid = String(entry.siswa_id);
		const existing = existingByStudentId.get(sid);

		if (entry.isValid) {
			if (existing) {
				toUpsertExisting.push({
					id: existing.id,
					tugas_id: tugasId,
					siswa_id: entry.siswa_id,
					nama_siswa: existing.nama_siswa || entry.nama_siswa || 'Siswa',
					nilai: entry.nilai,
					jumlah_benar: entry.jumlah_benar ?? null,
				});
			} else if (entry.nama_siswa) {
				toInsertNew.push({
					tugas_id: tugasId,
					siswa_id: entry.siswa_id,
					nama_siswa: entry.nama_siswa,
					nilai: entry.nilai,
					jumlah_benar: entry.jumlah_benar ?? null,
				});
			}
		} else if (existing) {
			toDeleteIds.push(entry.siswa_id);
		}
	});

	if (toDeleteIds.length > 0) {
		const { error: delErr } = await supabase
			.from('nilai_siswa')
			.delete()
			.eq('tugas_id', tugasId)
			.in('siswa_id', toDeleteIds);
		if (delErr) throw delErr;
	}

	if (toUpsertExisting.length > 0) {
		const { error: updErr } = await supabase
			.from('nilai_siswa')
			.upsert(toUpsertExisting, { onConflict: 'id' });
		if (updErr) throw updErr;
	}

	if (toInsertNew.length > 0) {
		const { error: insErr } = await supabase.from('nilai_siswa').insert(toInsertNew);
		if (insErr) throw insErr;
	}

	return {
		updatedCount: toUpsertExisting.length,
		insertedCount: toInsertNew.length,
		deletedCount: toDeleteIds.length,
	};
}

/**
 * Menyinkronkan perubahan judul/tipe tugas online dari halaman Penilaian ke tabel induk `tugas_online`.
 *
 * @param {object} params
 * @returns {Promise<boolean>}
 */
export async function syncOnlineTaskParent({ tugasId, judul, type, kategori } = {}) {
	if (!isOnlineTaskId(tugasId)) return false;
	try {
		const res = await fetch('/api/tugas-online', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				tugasId,
				judul,
				type,
				kategori: kategori || type,
			}),
		});
		return res.ok;
	} catch (err) {
		console.warn('Gagal menyinkronkan metadata ke tugas_online:', err);
		return false;
	}
}

async function requestNilaiApi(url, { method = 'GET', body, timeoutMs = 20000, fallbackError = 'Permintaan gagal diproses' } = {}) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const fetchOptions = {
			method,
			cache: 'no-store',
			signal: controller.signal,
		};
		if (body !== undefined) {
			fetchOptions.headers = { 'Content-Type': 'application/json' };
			fetchOptions.body = JSON.stringify(body);
		}
		const res = await fetch(url, fetchOptions);
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			throw new Error(data.error || data.details || fallbackError);
		}
		return data;
	} catch (err) {
		if (err.name === 'AbortError') {
			throw new Error('Permintaan terlalu lama (timeout). Periksa koneksi lalu coba lagi.');
		}
		throw err;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Mengambil daftar tugas beserta ringkasan penyelesaian siswa melalui API server `/api/nilai`.
 *
 * @param {object} params
 * @returns {Promise<Array<object>>}
 */
export async function fetchTaskSidebarListFromApi({
	kelas,
	mapel,
	tahunAjar,
	semester,
	siswaList = [],
	kktpList = [],
	kktpMap = null,
	onAuthResolved = null,
}) {
	const params = new URLSearchParams({ mode: 'tasks' });
	if (kelas) params.set('kelas', kelas);
	if (mapel) params.set('mapel', mapel);
	if (tahunAjar) params.set('tahun_ajar', tahunAjar);
	if (semester !== undefined && semester !== null) params.set('semester', String(semester));

	const data = await requestNilaiApi(`/api/nilai?${params.toString()}`, {
		fallbackError: 'Gagal memuat daftar tugas',
	});

	if (typeof onAuthResolved === 'function' && data?.auth) {
		onAuthResolved(data.auth);
	}

	return buildTaskSidebarItems({
		tugasData: data?.tasks || [],
		scoresData: data?.scores || [],
		kelas,
		mapel,
		siswaList,
		kktpList,
		kktpMap,
	});
}

/**
 * Mengambil detail header tugas dan daftar nilai siswa melalui API server `/api/nilai`.
 *
 * @param {string} tugasId
 * @returns {Promise<{ header: object, scores: Array<object>, auth?: object }>}
 */
export async function fetchTaskDetailFromApi(tugasId) {
	if (!tugasId) throw new Error('tugasId wajib diisi');
	return requestNilaiApi(`/api/nilai?mode=detail&tugasId=${encodeURIComponent(tugasId)}`, {
		fallbackError: 'Gagal memuat detail tugas',
	});
}

/**
 * Membuat tugas penilaian baru beserta nilai siswa melalui API server `/api/nilai`.
 *
 * @param {object} payload
 * @returns {Promise<object>}
 */
export async function createTugasViaApi(payload) {
	return requestNilaiApi('/api/nilai', {
		method: 'POST',
		body: payload,
		fallbackError: 'Gagal menyimpan nilai',
	});
}

/**
 * Memperbarui informasi/konfigurasi tugas (dan opsional batch nilai siswa) melalui API server `/api/nilai`.
 *
 * @param {object} payload
 * @returns {Promise<object>}
 */
export async function updateTugasViaApi(payload) {
	return requestNilaiApi('/api/nilai', {
		method: 'PUT',
		body: payload,
		fallbackError: 'Gagal memperbarui tugas',
	});
}

/**
 * Menyimpan, memperbarui, atau menghapus nilai satu siswa pada tugas melalui API server `/api/nilai`.
 *
 * @param {object} payload
 * @returns {Promise<object>}
 */
export async function patchStudentGradeViaApi(payload) {
	return requestNilaiApi('/api/nilai', {
		method: 'PATCH',
		body: payload,
		fallbackError: 'Gagal menyimpan nilai siswa',
	});
}

/**
 * Menghapus tugas beserta seluruh nilai siswanya melalui API server `/api/nilai`
 * dengan batas timeout agar antarmuka tidak terjebak loading berkepanjangan.
 *
 * @param {string} tugasId
 * @param {object} [options]
 * @param {number} [options.timeoutMs=20000]
 * @returns {Promise<object>}
 */
export async function deleteTugasById(tugasId, { timeoutMs = 20000 } = {}) {
	if (!tugasId) throw new Error('tugasId wajib diisi');
	return requestNilaiApi(`/api/nilai?tugasId=${encodeURIComponent(tugasId)}`, {
		method: 'DELETE',
		timeoutMs,
		fallbackError: 'Gagal menghapus tugas',
	});
}

/**
 * Mengembalikan pasangan `{ role, userId }` dari cache state bila sudah tersedia,
 * atau mengambilnya dari sesi Supabase Auth / `/api/auth/me` jika belum tersimpan di state.
 *
 * @param {object} supabase
 * @param {string} [cachedRole='']
 * @param {string} [cachedUserId='']
 * @returns {Promise<{ role: string, userId: string }>}
 */
export async function resolveClientUserContext(supabase, cachedRole = '', cachedUserId = '') {
	if (cachedRole && cachedUserId) {
		return { role: cachedRole, userId: cachedUserId };
	}
	let role = cachedRole || '';
	let userId = cachedUserId || '';
	try {
		if (supabase?.auth?.getUser) {
			const {
				data: { user },
			} = await supabase.auth.getUser();
			if (user) {
				const { data: userData } = await supabase
					.from('users')
					.select('role, id_user')
					.eq('id_user', user.id)
					.maybeSingle();
				role = userData?.role || role;
				userId = userData?.id_user || userId;
			}
		}
	} catch {
		// Abaikan error client auth dan lanjutkan ke fallback server
	}
	if ((!role || !userId) && typeof fetch === 'function') {
		try {
			const res = await fetch('/api/auth/me', { cache: 'no-store' });
			if (res.ok) {
				const data = await res.json();
				role = role || data?.user?.role || '';
				userId = userId || data?.user?.id || '';
			}
		} catch {
			// Abaikan jika offline / endpoint tidak tersedia di lingkungan test
		}
	}
	return { role, userId };
}
