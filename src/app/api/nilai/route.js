import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { calcNilaiFromBenar, clampScore, isOnlineTaskId, isValidScore } from '@/lib/penilaianUtils';
import {
	recalculateTaskScoresFromJumlahBenar,
	syncTaskStudentGradesBatch,
	verifyGuruTaskPermission,
} from '@/lib/penilaianClient';
import {
	ACADEMIC_ROLES,
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	requireERaporWriteAccess,
} from '@/lib/eraporAuth';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

function generateId() {
	return Math.random().toString(36).substring(2, 11);
}

function computeEntryScore(mode, totalSoal, skalaMaks, pembulatan, benar, rawNilai) {
	if (mode === 'jumlah_benar' && totalSoal > 0 && isValidScore(benar)) {
		return Number(calcNilaiFromBenar(benar, totalSoal, skalaMaks, pembulatan));
	}
	return isValidScore(rawNilai) ? clampScore(Number(rawNilai), 0, 100) : 0;
}

function parseScoringConfig({ mode_penilaian, total_soal, skala_maks, pembulatan } = {}, fallback = null) {
	const activeMode = mode_penilaian ?? fallback?.mode_penilaian ?? 'langsung';
	const rawTotal = total_soal !== undefined ? total_soal : fallback?.total_soal;
	const rawSkala = skala_maks !== undefined ? skala_maks : fallback?.skala_maks;
	const numTotalSoal = Math.max(1, parseInt(rawTotal, 10) || 100);
	const numSkalaMaks = clampScore(parseInt(rawSkala, 10) || 100, 1, 100);
	const activePembulatan = pembulatan ?? fallback?.pembulatan ?? 'decimal_1';
	return { activeMode, numTotalSoal, numSkalaMaks, activePembulatan };
}

async function verifyTugasWritePermission(db, { role, userId }, existingTugas, actionVerb = 'mengubah') {
	if (EDIT_PRIVILEGED_ROLES.has(role)) return null;

	if (existingTugas.guru_id && existingTugas.guru_id !== userId) {
		return NextResponse.json(
			{ error: `Akses Ditolak: Anda tidak berhak ${actionVerb} tugas buatan kolega.` },
			{ status: 403 }
		);
	}

	const isAllowed = await verifyGuruTaskPermission(db, userId, existingTugas.kelas, existingTugas.mapel);
	if (!isAllowed) {
		return NextResponse.json(
			{ error: `Akses Ditolak: Anda tidak berhak ${actionVerb} tugas di luar yurisdiksi kelas atau mata pelajaran ini.` },
			{ status: 403 }
		);
	}

	return null;
}

export async function POST(req) {
	try {
		const supabase = await createClient();
		const db = supabaseAdmin || supabase;
		const auth = await getERaporAuth(req, db);
		const authErr = requireERaporWriteAccess(auth, ACADEMIC_ROLES);
		if (authErr) return authErr;

		const { role, userId } = auth;
		const body = await req.json();
		const {
			tugasId: customTugasId,
			judul,
			type,
			deskripsi,
			mapel,
			kelas,
			tanggal,
			nilai,
			tahun_ajar,
			semester,
			mode_penilaian = 'langsung',
			total_soal = 100,
			skala_maks = 100,
			pembulatan = 'decimal_1',
		} = body;

		if (!judul || !mapel || !kelas || !tanggal) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		if (!EDIT_PRIVILEGED_ROLES.has(role)) {
			const isAllowed = await verifyGuruTaskPermission(db, userId, kelas, mapel);
			if (!isAllowed) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda di luar yurisdiksi kelas atau mata pelajaran ini.' }, { status: 403 });
			}
		}

		if (customTugasId && isOnlineTaskId(customTugasId) && !EDIT_PRIVILEGED_ROLES.has(role)) {
			return NextResponse.json({ error: 'ID tugas tidak valid untuk input manual' }, { status: 400 });
		}

		const tugasId = customTugasId || ('TGS-' + generateId());
		const { activeMode, numTotalSoal, numSkalaMaks, activePembulatan } = parseScoringConfig({
			mode_penilaian,
			total_soal,
			skala_maks,
			pembulatan,
		});

		const activePeriod = (!tahun_ajar || !semester) ? await resolveActiveAcademicPeriod(db) : null;

		// 1. Insert header to nilai_tugas
		const { error: tugasError } = await db.from('nilai_tugas').insert({
			tugas_id: tugasId,
			guru_id: userId || null,
			kategori: judul,
			type: type || '',
			deskripsi: deskripsi || '',
			kelas,
			mapel,
			tanggal,
			tahun_ajar: tahun_ajar || activePeriod?.tahunAjar || '2026/2027',
			semester: semester ? parseInt(semester, 10) : (activePeriod?.semester || 1),
			mode_penilaian: activeMode,
			total_soal: numTotalSoal,
			skala_maks: numSkalaMaks,
			pembulatan: activePembulatan,
		});

		if (tugasError) throw tugasError;

		// 2. Format students and insert to nilai_siswa (hanya siswa aktif di kelas target)
		const data_nilai = [];
		if (nilai && Array.isArray(nilai)) {
			const validItems = nilai.filter((n) => {
				if (activeMode === 'jumlah_benar') {
					return isValidScore(n.jumlah_benar);
				}
				return isValidScore(n.nilai);
			});

			const siswaIds = [...new Set(validItems.map((n) => n.siswa_id).filter(Boolean))];

			if (siswaIds.length > 0) {
				const { data: siswaData } = await db
					.from('siswa')
					.select('id, nama_lengkap, status, kelas')
					.eq('kelas', kelas)
					.in('id', siswaIds);
				const activeSiswaMap = new Map(
					(siswaData || [])
						.filter((s) => !s.status || s.status === 'Aktif')
						.map((s) => [s.id, s.nama_lengkap])
				);

				const seenSiswa = new Set();
				for (const item of validItems) {
					if (activeSiswaMap.has(item.siswa_id) && !seenSiswa.has(item.siswa_id)) {
						seenSiswa.add(item.siswa_id);
						const finalNilai = computeEntryScore(
							activeMode,
							numTotalSoal,
							numSkalaMaks,
							activePembulatan,
							item.jumlah_benar,
							item.nilai
						);
						const finalJumlahBenar = isValidScore(item.jumlah_benar)
							? clampScore(parseFloat(item.jumlah_benar), 0, numTotalSoal)
							: null;

						data_nilai.push({
							tugas_id: tugasId,
							siswa_id: item.siswa_id,
							nama_siswa: activeSiswaMap.get(item.siswa_id),
							nilai: finalNilai,
							jumlah_benar: finalJumlahBenar,
						});
					}
				}
			}
		}

		if (data_nilai.length > 0) {
			const { error: nilaiError } = await db.from('nilai_siswa').insert(data_nilai);
			if (nilaiError) {
				await db.from('nilai_tugas').delete().eq('tugas_id', tugasId);
				throw nilaiError;
			}
		}

		return NextResponse.json(
			{
				success: true,
				message: 'Tugas berhasil disimpan',
				count: data_nilai.length,
				tugasId: tugasId,
			},
			{ status: 201 }
		);
	} catch (error) {
		console.error('❌ Error saving tugas:', error);
		return NextResponse.json({ error: 'Gagal menyimpan tugas', details: error.message }, { status: 500 });
	}
}

export async function GET(req) {
	try {
		const supabase = await createClient();
		const db = supabaseAdmin || supabase;
		const auth = await getERaporAuth(req, db);
		const authErr = requireERaporRole(auth, ACADEMIC_ROLES);
		if (authErr) return authErr;

		const { role, userId } = auth;
		const { searchParams } = new URL(req.url);
		const mode = searchParams.get('mode');
		const kelas = searchParams.get('kelas');
		const mapel = searchParams.get('mapel');
		const tugasId = searchParams.get('tugasId');
		const tugasIdPrefix = searchParams.get('tugasIdPrefix');
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');

		if (mode === 'tasks') {
			let tugasQuery = db
				.from('nilai_tugas')
				.select('tugas_id, kategori, deskripsi, type, tanggal, kelas, mapel, guru_id');
			if (kelas) tugasQuery = tugasQuery.eq('kelas', kelas);
			if (mapel) tugasQuery = tugasQuery.eq('mapel', mapel);
			if (tahunAjar) tugasQuery = tugasQuery.eq('tahun_ajar', tahunAjar);
			if (semester) tugasQuery = tugasQuery.eq('semester', parseInt(semester, 10));
			if (!PRIVILEGED_ROLES.has(role) && userId) {
				tugasQuery = tugasQuery.eq('guru_id', userId);
			}

			const { data: tasks, error: tasksErr } = await tugasQuery;
			if (tasksErr) throw tasksErr;

			const taskList = tasks || [];
			const tugasIds = taskList.map((t) => t.tugas_id).filter(Boolean);
			let scores = [];
			if (tugasIds.length > 0) {
				const { data: scoreRows, error: scoresErr } = await db
					.from('nilai_siswa')
					.select('tugas_id, siswa_id, nilai')
					.in('tugas_id', tugasIds);
				if (scoresErr) throw scoresErr;
				scores = scoreRows || [];
			}

			return NextResponse.json({ tasks: taskList, scores, auth: { role, userId } }, { status: 200 });
		}

		if (mode === 'detail') {
			if (!tugasId) {
				return NextResponse.json({ error: 'Parameter tugasId wajib diisi' }, { status: 400 });
			}
			const { data: header, error: headerErr } = await db
				.from('nilai_tugas')
				.select('*')
				.eq('tugas_id', tugasId)
				.maybeSingle();
			if (headerErr) throw headerErr;
			if (!header) {
				return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
			}
			if (!PRIVILEGED_ROLES.has(role) && userId && header.guru_id && header.guru_id !== userId) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda tidak berhak melihat tugas milik rekan guru lain.' }, { status: 403 });
			}

			const { data: scores, error: scoresErr } = await db
				.from('nilai_siswa')
				.select('id, tugas_id, siswa_id, nama_siswa, nilai, jumlah_benar')
				.eq('tugas_id', tugasId);
			if (scoresErr) throw scoresErr;

			return NextResponse.json({ header, scores: scores || [], auth: { role, userId } }, { status: 200 });
		}

		// Mengambil nilai siswa dan join dengan nilai tugas
		let query = db.from('nilai_siswa').select(`
			id,
			tugas_id,
			siswa_id,
			nama_siswa,
			nilai,
			jumlah_benar,
			nilai_tugas!inner (
				guru_id,
				kategori,
				type,
				deskripsi,
				kelas,
				mapel,
				tanggal,
				mode_penilaian,
				total_soal,
				skala_maks,
				pembulatan
			)
		`);

		// Filter
		if (tugasId) query = query.eq('tugas_id', tugasId);
		if (tugasIdPrefix) query = query.ilike('tugas_id', `${tugasIdPrefix}%`);
		if (kelas) query = query.eq('nilai_tugas.kelas', kelas);
		if (mapel) query = query.eq('nilai_tugas.mapel', mapel);
		// Filter Periode Akademik
		if (tahunAjar) query = query.eq('nilai_tugas.tahun_ajar', tahunAjar);
		if (semester) query = query.eq('nilai_tugas.semester', parseInt(semester, 10));

		// Isolasi Hak Akses Guru / Wali Kelas (non-privileged hanya dapat melihat tugas miliknya)
		if (!PRIVILEGED_ROLES.has(role) && userId) {
			query = query.eq('nilai_tugas.guru_id', userId);
		}

		const { data: rawData, error } = await query;
		if (error) throw error;

		// Map to flat structure expected by frontend
		const formattedTugas = (rawData || []).map((row) => ({
			id: row.id + '_' + row.siswa_id,
			guru_id: row.nilai_tugas.guru_id || '',
			siswa_id: row.siswa_id,
			nama_siswa: row.nama_siswa,
			kelas: row.nilai_tugas.kelas,
			mapel: row.nilai_tugas.mapel,
			kategori: row.nilai_tugas.kategori,
			type: row.nilai_tugas.type || '',
			deskripsi: row.nilai_tugas.deskripsi || '',
			nilai: row.nilai,
			jumlah_benar: row.jumlah_benar,
			mode_penilaian: row.nilai_tugas.mode_penilaian || 'langsung',
			total_soal: row.nilai_tugas.total_soal || 100,
			skala_maks: row.nilai_tugas.skala_maks || 100,
			pembulatan: row.nilai_tugas.pembulatan || 'decimal_1',
			tanggal: row.nilai_tugas.tanggal,
			tugas_id: row.tugas_id,
		}));

		return NextResponse.json(formattedTugas, { status: 200 });
	} catch (error) {
		console.error('❌ Error fetching tugas:', error);
		return NextResponse.json({ error: 'Gagal mengambil data tugas', details: error.message }, { status: 500 });
	}
}

export async function PUT(req) {
	try {
		const supabase = await createClient();
		const db = supabaseAdmin || supabase;
		const auth = await getERaporAuth(req, db);
		const authErr = requireERaporWriteAccess(auth, ACADEMIC_ROLES);
		if (authErr) return authErr;

		const body = await req.json();
		const {
			tugasId,
			judul,
			type,
			deskripsi,
			tanggal,
			nilai,
			mode_penilaian,
			total_soal,
			skala_maks,
			pembulatan,
		} = body;

		if (!tugasId || !judul || !tanggal) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		// Verifikasi keberadaan dan kepemilikan
		const { data: existingTugas, error: fetchError } = await db
			.from('nilai_tugas')
			.select('*')
			.eq('tugas_id', tugasId)
			.single();

		if (fetchError || !existingTugas) {
			return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
		}

		const permissionErr = await verifyTugasWritePermission(db, auth, existingTugas, 'menyunting');
		if (permissionErr) return permissionErr;

		const { activeMode, numTotalSoal, numSkalaMaks, activePembulatan } = parseScoringConfig(
			{ mode_penilaian, total_soal, skala_maks, pembulatan },
			existingTugas
		);

		// Update Header (nilai_tugas)
		const isOnline = isOnlineTaskId(tugasId);
		const updates = isOnline
			? {
					kategori: type || existingTugas.kategori || 'Formatif',
					deskripsi: judul,
					tanggal: tanggal,
			  }
			: {
					kategori: judul,
					tanggal: tanggal,
			  };
		if (type !== undefined) updates.type = type;
		if (!isOnline && deskripsi !== undefined) updates.deskripsi = deskripsi;
		if (mode_penilaian !== undefined) updates.mode_penilaian = mode_penilaian;
		if (total_soal !== undefined) updates.total_soal = numTotalSoal;
		if (skala_maks !== undefined) updates.skala_maks = numSkalaMaks;
		if (pembulatan !== undefined) updates.pembulatan = activePembulatan;

		const { error: updateError } = await db.from('nilai_tugas').update(updates).eq('tugas_id', tugasId);
		if (updateError) throw updateError;

		let batchResult = { updatedCount: 0, insertedCount: 0, deletedCount: 0 };

		// Update Nilai Siswa secara batch (hanya siswa milik kelas tugas ini; hapus lama jika dikosongkan, simpan/update yg aktif & sah)
		if (nilai && Array.isArray(nilai)) {
			const allStudentIds = [...new Set(nilai.map((n) => n.siswa_id).filter(Boolean))];
			let studentMetaMap = new Map();
			if (allStudentIds.length > 0) {
				const { data: siswaData } = await db
					.from('siswa')
					.select('id, nama_lengkap, status, kelas')
					.eq('kelas', existingTugas.kelas)
					.in('id', allStudentIds);
				studentMetaMap = new Map((siswaData || []).map((s) => [String(s.id), s]));
			}

			const entries = nilai
				.filter((item) => studentMetaMap.has(String(item.siswa_id)))
				.map((item) => {
					const hasValidBenar = isValidScore(item.jumlah_benar);
					const hasValidScore = isValidScore(item.nilai);
					const isValid = activeMode === 'jumlah_benar' ? hasValidBenar : hasValidScore;
					const meta = studentMetaMap.get(String(item.siswa_id));

					return {
						siswa_id: item.siswa_id,
						nama_siswa: meta?.nama_lengkap || item.nama_siswa || 'Siswa',
						status: meta?.status || 'Aktif',
						isValid,
						nilai: isValid
							? computeEntryScore(activeMode, numTotalSoal, numSkalaMaks, activePembulatan, item.jumlah_benar, item.nilai)
							: null,
						jumlah_benar: hasValidBenar ? clampScore(parseFloat(item.jumlah_benar), 0, numTotalSoal) : null,
					};
				});

			batchResult = await syncTaskStudentGradesBatch(db, { tugasId, entries });
		} else if (activeMode === 'jumlah_benar') {
			const recalculated = await recalculateTaskScoresFromJumlahBenar(
				db,
				tugasId,
				numTotalSoal,
				numSkalaMaks,
				activePembulatan
			);
			batchResult.updatedCount = recalculated;
		}

		return NextResponse.json(
			{ success: true, message: 'Nilai berhasil diperbarui', ...batchResult },
			{ status: 200 }
		);
	} catch (error) {
		console.error('❌ Error updating tugas:', error);
		return NextResponse.json({ error: 'Gagal memperbarui nilai', details: error.message }, { status: 500 });
	}
}

export async function PATCH(req) {
	try {
		const supabase = await createClient();
		const db = supabaseAdmin || supabase;
		const auth = await getERaporAuth(req, db);
		const authErr = requireERaporWriteAccess(auth, ACADEMIC_ROLES);
		if (authErr) return authErr;

		const body = await req.json();
		const { tugasId, siswaId, nilai, jumlah_benar, isDelete = false } = body;

		if (!tugasId || !siswaId) {
			return NextResponse.json({ error: 'tugasId dan siswaId wajib diisi' }, { status: 400 });
		}

		const { data: existingTugas, error: fetchError } = await db
			.from('nilai_tugas')
			.select('guru_id, kelas, mapel, mode_penilaian, total_soal, skala_maks, pembulatan')
			.eq('tugas_id', tugasId)
			.single();

		if (fetchError || !existingTugas) {
			return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
		}

		const permissionErr = await verifyTugasWritePermission(db, auth, existingTugas, 'menyunting');
		if (permissionErr) return permissionErr;

		if (isDelete) {
			const { error: delErr } = await db
				.from('nilai_siswa')
				.delete()
				.eq('tugas_id', tugasId)
				.eq('siswa_id', siswaId);
			if (delErr) throw delErr;
			return NextResponse.json({ success: true, isDelete: true }, { status: 200 });
		}

		const { data: siswaRow, error: siswaErr } = await db
			.from('siswa')
			.select('id, nama_lengkap, status, kelas')
			.eq('id', siswaId)
			.maybeSingle();
		if (siswaErr) throw siswaErr;
		if (!siswaRow || siswaRow.kelas !== existingTugas.kelas) {
			return NextResponse.json({ error: 'Siswa tidak ditemukan pada kelas tugas ini' }, { status: 404 });
		}
		if (siswaRow.status && siswaRow.status !== 'Aktif') {
			return NextResponse.json({ error: 'Nilai siswa non-aktif tidak dapat diubah' }, { status: 400 });
		}

		const { activeMode, numTotalSoal, numSkalaMaks, activePembulatan } = parseScoringConfig({}, existingTugas);
		let finalScore;
		let finalJumlahBenar = null;

		if (activeMode === 'jumlah_benar') {
			if (!isValidScore(jumlah_benar) || Number(jumlah_benar) < 0 || Number(jumlah_benar) > numTotalSoal) {
				return NextResponse.json({ error: `Jumlah benar harus berada di antara 0 dan ${numTotalSoal}` }, { status: 400 });
			}
			finalJumlahBenar = clampScore(parseFloat(jumlah_benar), 0, numTotalSoal);
			finalScore = Number(calcNilaiFromBenar(finalJumlahBenar, numTotalSoal, numSkalaMaks, activePembulatan));
		} else {
			if (!isValidScore(nilai) || Number(nilai) < 0 || Number(nilai) > 100) {
				return NextResponse.json({ error: 'Nilai harus berada di antara 0 dan 100' }, { status: 400 });
			}
			finalScore = clampScore(Number(nilai), 0, 100);
		}

		const { data: existingNilai, error: checkErr } = await db
			.from('nilai_siswa')
			.select('id')
			.eq('tugas_id', tugasId)
			.eq('siswa_id', siswaId)
			.maybeSingle();
		if (checkErr) throw checkErr;

		if (existingNilai) {
			const { error: updErr } = await db
				.from('nilai_siswa')
				.update({ nilai: finalScore, jumlah_benar: finalJumlahBenar })
				.eq('id', existingNilai.id);
			if (updErr) throw updErr;
		} else {
			const { error: insErr } = await db.from('nilai_siswa').insert({
				tugas_id: tugasId,
				siswa_id: siswaId,
				nama_siswa: siswaRow.nama_lengkap || 'Siswa',
				nilai: finalScore,
				jumlah_benar: finalJumlahBenar,
			});
			if (insErr) throw insErr;
		}

		return NextResponse.json(
			{ success: true, isDelete: false, finalScore, jumlahBenar: finalJumlahBenar },
			{ status: 200 }
		);
	} catch (error) {
		console.error('❌ Error patching student grade:', error);
		return NextResponse.json({ error: 'Gagal menyimpan nilai siswa', details: error.message }, { status: 500 });
	}
}

export async function DELETE(req) {
	try {
		const { searchParams } = new URL(req.url);
		const tugasId = searchParams.get('tugasId');

		if (!tugasId) return NextResponse.json({ error: 'tugasId tidak ditemukan' }, { status: 400 });

		const supabase = await createClient();
		const db = supabaseAdmin || supabase;
		const auth = await getERaporAuth(req, db);
		const authErr = requireERaporWriteAccess(auth, ACADEMIC_ROLES);
		if (authErr) return authErr;

		const { data: existingTugas, error: fetchError } = await db
			.from('nilai_tugas')
			.select('guru_id, kelas, mapel')
			.eq('tugas_id', tugasId)
			.single();

		if (fetchError || !existingTugas) {
			return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
		}

		const permissionErr = await verifyTugasWritePermission(db, auth, existingTugas, 'menghapus');
		if (permissionErr) return permissionErr;

		// Delete Header (akan cascade mendelete detail di nilai_siswa)
		const { error: deleteError } = await db.from('nilai_tugas').delete().eq('tugas_id', tugasId);

		if (deleteError) throw deleteError;

		return NextResponse.json({ success: true, message: 'Tugas berhasil dihapus' }, { status: 200 });
	} catch (error) {
		console.error('❌ Error deleting tugas:', error);
		return NextResponse.json({ error: 'Gagal menghapus tugas', details: error.message }, { status: 500 });
	}
}
