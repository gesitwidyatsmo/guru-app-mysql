import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { checkClassLock, getKKTPForMapel, fetchSiswaSafe } from '@/utils/erapor';
import { persistKuantitatifGrades, resolveActiveAcademicPeriod, validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';
import { isNonAcademicTask } from '@/lib/penilaianUtils';
import {
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyTeacherMapelKelasAccess,
} from '@/lib/eraporAuth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const kelasId = searchParams.get('kelas_id');
		const mapelId = searchParams.get('mapel_id');
		const reqSem = parseInt(searchParams.get('semester') || '0', 10);
		const reqTa = searchParams.get('tahun_ajaran') || searchParams.get('tahun_ajar');
		const activePeriod = !reqTa || !reqSem ? await resolveActiveAcademicPeriod(supabase) : null;
		const tahunAjaran = reqTa || activePeriod?.tahunAjar || '';
		const semester = reqSem || activePeriod?.semester || 1;

		if (!kelasId) {
			return NextResponse.json({ error: 'kelas_id wajib disertakan' }, { status: 400 });
		}

		// 1. Ambil detail kelas
		const { data: kelasData, error: kelasErr } = await supabase
			.from('kelas')
			.select('id, nama_kelas')
			.eq('id', kelasId)
			.single();

		if (kelasErr) throw kelasErr;

		// 2. Ambil detail mapel (jika ada mapelId)
		let mapelData = null;
		if (mapelId) {
			const { data: mData, error: mErr } = await supabase
				.from('mapel')
				.select('id, mapel, nama_resmi')
				.eq('id', mapelId)
				.single();
			if (mErr) throw mErr;
			mapelData = mData;

			const mapelNames = [mapelData.mapel, mapelData.nama_resmi].filter(Boolean);
			const isAllowed = await verifyTeacherMapelKelasAccess(supabase, {
				userId: auth.userId,
				role: auth.role,
				kelasNama: kelasData.nama_kelas,
				mapelNames,
				tahunAjar: tahunAjaran,
				semester,
			});

			if (!isAllowed) {
				return NextResponse.json(
					{ error: `Akses Ditolak: Anda tidak ditugaskan mengajar ${mapelData.mapel} di kelas ${kelasData.nama_kelas}.` },
					{ status: 403 }
				);
			}
		} else if (!PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json({ error: 'mapel_id wajib disertakan' }, { status: 400 });
		}

		// 3. Ambil seluruh siswa aktif di kelas tersebut (urut nomor absen konsisten)
		const { data: siswaList, error: siswaErr } = await fetchSiswaSafe(supabase, {
			kelasNama: kelasData.nama_kelas,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'jenis_kelamin', 'nomor_absen'],
			orderByAbsen: true,
		});

		if (siswaErr) throw siswaErr;

		const siswaIds = (siswaList || []).map((s) => s.id);

		// 4. Ambil data nilai_tugas & nilai_siswa jika mapel dipilih
		let rawNilaiList = [];
		let filteredTugasList = [];
		if (mapelData && siswaIds.length > 0) {
			const mapelNames = [mapelData.mapel, mapelData.nama_resmi].filter(Boolean);
			let queryTugas = supabase
				.from('nilai_tugas')
				.select(`
					tugas_id,
					guru_id,
					kategori,
					type,
					deskripsi,
					kelas,
					mapel,
					tanggal,
					tahun_ajar,
					semester
				`)
				.eq('kelas', kelasData.nama_kelas)
				.in('mapel', mapelNames);

			if (tahunAjaran) {
				queryTugas = queryTugas.eq('tahun_ajar', tahunAjaran);
			}
			if (semester) {
				queryTugas = queryTugas.eq('semester', semester);
			}

			const { data: tugasList, error: tugasErr } = await queryTugas;
			if (tugasErr) throw tugasErr;

			filteredTugasList = (tugasList || []).filter((t) => !isNonAcademicTask(t));

			if (filteredTugasList.length > 0) {
				const tugasIds = filteredTugasList.map((t) => t.tugas_id);
				const { data: scoresData, error: scoresErr } = await supabase
					.from('nilai_siswa')
					.select('tugas_id, siswa_id, nilai')
					.in('tugas_id', tugasIds)
					.in('siswa_id', siswaIds);

				if (scoresErr) throw scoresErr;

				// Gabungkan informasi tugas dan nilai
				const tugasMap = {};
				filteredTugasList.forEach((t) => {
					tugasMap[t.tugas_id] = t;
				});

				rawNilaiList = (scoresData || []).map((row) => ({
					tugas_id: row.tugas_id,
					siswa_id: row.siswa_id,
					nilai: row.nilai,
					kategori: tugasMap[row.tugas_id]?.kategori || '',
					type: tugasMap[row.tugas_id]?.type || '',
					deskripsi: tugasMap[row.tugas_id]?.deskripsi || '',
					tanggal: tugasMap[row.tugas_id]?.tanggal || '',
				}));
			}
		}

		// 5. Ambil data poin siswa di kelas ini
		let poinMap = {};
		if (siswaIds.length > 0) {
			let queryPoin = supabase
				.from('poin')
				.select('siswa_id, tipe, poin, tahun_ajar, semester')
				.in('siswa_id', siswaIds);

			if (tahunAjaran) {
				queryPoin = queryPoin.eq('tahun_ajar', tahunAjaran);
			}
			if (semester) {
				queryPoin = queryPoin.eq('semester', semester);
			}

			const { data: dataPoin, error: poinErr } = await queryPoin;
			if (!poinErr && Array.isArray(dataPoin)) {
				dataPoin.forEach((p) => {
					const sid = String(p.siswa_id);
					if (!poinMap[sid]) poinMap[sid] = { positif: 0, negatif: 0 };
					const pts = Number(p.poin) || 0;
					if (p.tipe === 'positif') poinMap[sid].positif += pts;
					if (p.tipe === 'negatif') poinMap[sid].negatif += pts;
				});
			}
		}

		// 6. Ambil nilai KKM / KKTP spesifik untuk mapel, jenjang, dan periode ini
		const { kkm, kkmSource } = await getKKTPForMapel(supabase, {
			mapelId,
			namaKelas: kelasData?.nama_kelas,
			tahunAjaran,
			semester,
		});

		// 7. Ambil nilai yang sudah pernah disimpan di rapor_nilai_kuantitatif
		let existingKuantitatif = {};
		if (mapelId && tahunAjaran && siswaIds.length > 0) {
			const { data: qData } = await supabase
				.from('rapor_nilai_kuantitatif')
				.select('siswa_id, nilai_akhir')
				.eq('kelas_id', kelasId)
				.eq('mapel_id', mapelId)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran);

			(qData || []).forEach((row) => {
				existingKuantitatif[row.siswa_id] = row.nilai_akhir;
			});
		}

		// Susun student results
		const students = (siswaList || []).map((s) => ({
			siswa_id: s.id,
			nis: s.nis,
			nisn: s.nisn,
			nama_lengkap: s.nama_lengkap,
			jenis_kelamin: s.jenis_kelamin,
			poinPositif: poinMap[s.id]?.positif || 0,
			poinNegatif: poinMap[s.id]?.negatif || 0,
			rapor_nilai_kuantitatif: existingKuantitatif[s.id] ?? null,
		}));

		const lockInfo = await checkClassLock(supabase, {
			kelasId,
			tahunAjaran,
			semester,
		});

		return NextResponse.json({
			kelas: kelasData,
			mapel: mapelData,
			semester,
			tahun_ajaran: tahunAjaran,
			kkm,
			kkm_source: kkmSource,
			is_locked: lockInfo.isLocked,
			is_locked_global: lockInfo.isGlobal,
			locked_by_name: lockInfo.lockedByName,
			tugas_list: filteredTugasList,
			nilai_list: rawNilaiList,
			students,
		});
	} catch (error) {
		console.error('Error GET rapor_rekap_nilai:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

async function authorizeRekapWrite(supabase, auth, { kelasId, mapelId, tahunAjaran, semester, studentIds = [] }) {
	// Cek apakah rombel atau sistem E-Rapor sedang dikunci
	const lockInfo = await checkClassLock(supabase, {
		kelasId,
		tahunAjaran,
		semester,
	});
	if (lockInfo.isLocked && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
		return NextResponse.json(
			{
				error: `Akses Ditolak: Rombel ini telah dikunci (${lockInfo.lockedByName}). Nilai rapor tidak dapat diubah lagi. Hubungi Wali Kelas atau Kurikulum untuk membuka kunci.`,
			},
			{ status: 403 }
		);
	}

	// Validasi otorisasi Guru / Privileged (Kepala Sekolah bersifat hanya-baca)
	if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
		const [{ data: kelasData }, { data: mapelData }] = await Promise.all([
			supabase.from('kelas').select('id, nama_kelas').eq('id', kelasId).maybeSingle(),
			supabase.from('mapel').select('id, mapel, nama_resmi').eq('id', mapelId).maybeSingle(),
		]);

		if (!kelasData || !mapelData) {
			return NextResponse.json({ error: 'Data kelas atau mapel tidak valid.' }, { status: 400 });
		}

		const mapelNames = [mapelData.mapel, mapelData.nama_resmi].filter(Boolean);
		const isAllowed = await verifyTeacherMapelKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			kelasNama: kelasData.nama_kelas,
			mapelNames,
			tahunAjar: tahunAjaran,
			semester,
			forWrite: true,
		});

		if (!isAllowed) {
			return NextResponse.json(
				{ error: `Akses Ditolak: Anda tidak ditugaskan mengajar ${mapelData.mapel} di kelas ${kelasData.nama_kelas}.` },
				{ status: 403 }
			);
		}
	}

	// Validasi keanggotaan siswa agar tidak dapat menulis/menghapus nilai siswa kelas lain
	if (studentIds.length > 0) {
		const membership = await validateStudentIdsBelongToKelas(supabase, {
			kelasId,
			tahunAjaran,
			semester,
			studentIds,
		});
		if (!membership.valid) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Terdapat siswa yang bukan merupakan anggota rombel ini.' },
				{ status: 403 }
			);
		}
	}

	return null;
}

// POST - Simpan / Terapkan hasil rekap & konversi ke rapor_nilai_kuantitatif
export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const body = await request.json();
		const { kelas_id, mapel_id, semester, tahun_ajaran, grades } = body;

		if (!kelas_id || !mapel_id || !tahun_ajaran || !Array.isArray(grades)) {
			return NextResponse.json({ error: 'Data payload tidak lengkap' }, { status: 400 });
		}

		const writeError = await authorizeRekapWrite(supabase, auth, {
			kelasId: kelas_id,
			mapelId: mapel_id,
			tahunAjaran: tahun_ajaran,
			semester,
			studentIds: grades.map((g) => g?.siswa_id),
		});
		if (writeError) return writeError;

		const { upsertedCount, deletedCount } = await persistKuantitatifGrades(supabase, {
			kelasId: kelas_id,
			mapelId: mapel_id,
			semester,
			tahunAjaran: tahun_ajaran,
			grades,
		});

		return NextResponse.json({
			success: true,
			message: `${upsertedCount} nilai berhasil disinkronkan ke E-Rapor Kuantitatif.`,
			updated_count: upsertedCount,
			deleted_count: deletedCount,
		});
	} catch (error) {
		console.error('Error POST rapor_rekap_nilai:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// DELETE - Hapus / Bersihkan nilai rekap yang sudah disimpan di rapor_nilai_kuantitatif
export async function DELETE(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const body = await request.json().catch(() => ({}));
		const { kelas_id, mapel_id, semester, tahun_ajaran, siswa_ids, clear_all } = body || {};

		if (!kelas_id || !mapel_id || !tahun_ajaran) {
			return NextResponse.json({ error: 'kelas_id, mapel_id, dan tahun_ajaran wajib disertakan' }, { status: 400 });
		}

		const semNum = parseInt(semester || '1', 10) || 1;
		const requestedIds = Array.isArray(siswa_ids)
			? [...new Set(siswa_ids.map((id) => String(id || '').trim()).filter(Boolean))]
			: [];

		if (requestedIds.length === 0 && clear_all !== true) {
			return NextResponse.json(
				{ error: 'Pilih minimal satu siswa atau gunakan clear_all untuk membersihkan nilai rapor.' },
				{ status: 400 }
			);
		}

		const writeError = await authorizeRekapWrite(supabase, auth, {
			kelasId: kelas_id,
			mapelId: mapel_id,
			tahunAjaran: tahun_ajaran,
			semester: semNum,
			studentIds: requestedIds,
		});
		if (writeError) return writeError;

		let existingQuery = supabase
			.from('rapor_nilai_kuantitatif')
			.select('siswa_id')
			.eq('kelas_id', kelas_id)
			.eq('mapel_id', mapel_id)
			.eq('semester', semNum)
			.eq('tahun_ajaran', tahun_ajaran);

		if (requestedIds.length > 0) {
			existingQuery = existingQuery.in('siswa_id', requestedIds);
		}

		const { data: existingRows, error: existingErr } = await existingQuery;
		if (existingErr) throw existingErr;

		const existingIds = [...new Set((existingRows || []).map((r) => r.siswa_id).filter(Boolean))];
		const targetIds = requestedIds.length > 0 ? requestedIds : existingIds;

		if (targetIds.length === 0) {
			return NextResponse.json({
				success: true,
				deleted_count: 0,
				message: 'Tidak ada nilai rapor tersimpan yang perlu dibersihkan.',
			});
		}

		await persistKuantitatifGrades(supabase, {
			kelasId: kelas_id,
			mapelId: mapel_id,
			semester: semNum,
			tahunAjaran: tahun_ajaran,
			grades: targetIds.map((siswa_id) => ({ siswa_id, nilai_akhir: '' })),
		});

		const deletedCount = existingIds.length;
		return NextResponse.json({
			success: true,
			deleted_count: deletedCount,
			message:
				deletedCount > 0
					? `${deletedCount} nilai rapor kuantitatif berhasil dibersihkan.`
					: 'Tidak ada nilai rapor tersimpan yang perlu dibersihkan.',
		});
	} catch (error) {
		console.error('Error DELETE rapor_rekap_nilai:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
