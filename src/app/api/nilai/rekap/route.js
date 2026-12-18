import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { hitungTotalPoinBersih, konversiPoinKeSikap } from '@/lib/poinUtils';
import {
	buildCategorizedAssignments,
	calculateStudentGradesList,
	isNonAcademicTask,
	isValidScore,
} from '@/lib/penilaianUtils';
import { getKKTPForMapel } from '@/utils/erapor';
import {
	ACADEMIC_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	verifyTeacherMapelKelasAccess,
	verifyWaliKelasByNameAccess,
} from '@/lib/eraporAuth';
import {
	fetchOperationalStudentsForKelasPeriod,
	fetchPeriodKbmAndJadwal,
	resolveActiveAcademicPeriod,
} from '@/lib/eraporServerUtils';

const REKAP_READ_ROLES = new Set([...ACADEMIC_ROLES, 'Kesiswaan']);

export async function GET(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, supabase);
		const authErr = requireERaporRole(auth, REKAP_READ_ROLES);
		if (authErr) return authErr;

		const { role, userId, userName } = auth;
		const { searchParams } = new URL(req.url);
		const kelas = searchParams.get('kelas');
		const bulan = searchParams.get('bulan') || 'all';
		const tahun = searchParams.get('tahun') || new Date().getFullYear();
		const mapel = searchParams.get('mapel');
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');
		const countMissingParam = searchParams.get('count_missing_as_zero');
		const countMissingAsZero = countMissingParam === null ? true : countMissingParam !== 'false';

		if (!kelas) {
			return NextResponse.json({ error: 'Parameter kelas harus diisi' }, { status: 400 });
		}

		// Verifikasi yurisdiksi untuk Guru / Wali Kelas SEBELUM mengambil daftar siswa & poin
		let isPrivilegedOrKesiswaan = PRIVILEGED_ROLES.has(role) || role === 'Kesiswaan';
		let isWaliKelasTarget = false;
		let allowedMapelsForGuru = null;

		if (!isPrivilegedOrKesiswaan) {
			isWaliKelasTarget = await verifyWaliKelasByNameAccess(supabase, {
				userId,
				role,
				userName,
				kelasNama: kelas,
				tahunAjar: tahunAjar || '',
			});

			if (!isWaliKelasTarget) {
				if (mapel) {
					const hasMapelPerm = await verifyTeacherMapelKelasAccess(supabase, {
						userId,
						role,
						kelasNama: kelas,
						mapelNames: [mapel],
						tahunAjar: tahunAjar || '',
						semester,
					});
					if (!hasMapelPerm) {
						return NextResponse.json(
							{ error: `Akses Ditolak: Anda bukan wali kelas maupun pengampu ${mapel} di kelas ${kelas}.` },
							{ status: 403 }
						);
					}
				} else {
					const { kbmRows, jadwalRows } = await fetchPeriodKbmAndJadwal(supabase, {
						userId,
						kelas,
						tahunAjar: tahunAjar || '',
						semester,
						selectFields: 'mapel',
					});
					const taughtMapels = [
						...new Set(
							[...kbmRows, ...jadwalRows]
								.map((r) => r.mapel)
								.filter(Boolean)
						),
					];
					if (taughtMapels.length === 0) {
						return NextResponse.json(
							{ error: `Akses Ditolak: Anda tidak memiliki penugasan pada kelas ${kelas}.` },
							{ status: 403 }
						);
					}
					allowedMapelsForGuru = taughtMapels;
				}
			}
		}

		// 1. Ambil daftar siswa kelas pada periode ini (aktif atau rekonstruksi historis saat arsip)
		const { data: siswaDiKelas, error: siswaError } = await fetchOperationalStudentsForKelasPeriod(supabase, {
			kelasNama: kelas,
			tahunAjar: tahunAjar || '',
			semester,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'kelas', 'nomor_absen'],
			orderByAbsen: true,
		});

		if (siswaError) throw siswaError;

		// 2. Ambil data tugas (header) periode aktif termasuk tugas yang belum ada entri nilai siswa
		let queryTugas = supabase
			.from('nilai_tugas')
			.select('tugas_id, guru_id, kategori, type, deskripsi, mapel, tanggal, tahun_ajar, semester')
			.eq('kelas', kelas);

		if (mapel) {
			queryTugas = queryTugas.eq('mapel', mapel);
		} else if (Array.isArray(allowedMapelsForGuru) && allowedMapelsForGuru.length > 0) {
			queryTugas = queryTugas.in('mapel', allowedMapelsForGuru);
		}
		if (tahunAjar) {
			queryTugas = queryTugas.eq('tahun_ajar', tahunAjar);
		}
		if (semester) {
			const semNum = parseInt(semester, 10);
			if (!Number.isNaN(semNum)) {
				queryTugas = queryTugas.eq('semester', semNum);
			}
		}

		const { data: semuaTugas, error: tugasError } = await queryTugas;
		if (tugasError) throw tugasError;

		// Saring tugas non-akademik dan filter bulan kalender hanya jika pengguna memilih bulan spesifik
		const tugasFiltered = (semuaTugas || []).filter((t) => {
			if (!t?.tugas_id || isNonAcademicTask(t)) return false;
			if (bulan === 'all') {
				return true;
			}
			if (!t.tanggal) return false;
			const tanggalObj = new Date(t.tanggal);
			if (Number.isNaN(tanggalObj.getTime())) return false;
			const bulanTanggal = tanggalObj.getMonth() + 1;
			const tahunTanggal = tanggalObj.getFullYear();
			return bulanTanggal === parseInt(bulan, 10) && tahunTanggal === parseInt(tahun, 10);
		});

		// 3. Jika ada tugas, ambil nilai-nilainya
		let nilaiSiswaRaw = [];
		if (tugasFiltered.length > 0) {
			const tugasIds = tugasFiltered.map((t) => t.tugas_id);
			const { data: nilaiData, error: nilaiError } = await supabase
				.from('nilai_siswa')
				.select('tugas_id, siswa_id, nilai')
				.in('tugas_id', tugasIds);

			if (nilaiError) throw nilaiError;
			nilaiSiswaRaw = nilaiData || [];
		}

		// Sort tugas by tanggal
		const tugasList = [...tugasFiltered].sort((a, b) => new Date(a.tanggal || 0) - new Date(b.tanggal || 0));

		// 4. Ambil data poin perilaku untuk seluruh siswa di kelas ini
		const siswaIds = (siswaDiKelas || []).map((s) => s.id);
		let poinPerSiswa = {};
		if (siswaIds.length > 0) {
			let queryPoin = supabase
				.from('poin')
				.select('siswa_id, tipe, poin, tahun_ajar, semester')
				.in('siswa_id', siswaIds);

			if (tahunAjar) {
				queryPoin = queryPoin.eq('tahun_ajar', tahunAjar);
			}
			if (semester) {
				const semNum = parseInt(semester, 10);
				if (!Number.isNaN(semNum)) {
					queryPoin = queryPoin.eq('semester', semNum);
				}
			}

			const { data: poinData, error: poinError } = await queryPoin;
			if (!poinError && Array.isArray(poinData)) {
				poinData.forEach((p) => {
					const sid = String(p.siswa_id);
					if (!poinPerSiswa[sid]) poinPerSiswa[sid] = [];
					poinPerSiswa[sid].push(p);
				});
			}
		}

		// 5. Terapkan Aturan Dua Tingkat terpusat + KKTP dinamis mapel & jenjang
		const activePeriod = (!tahunAjar || !semester) ? await resolveActiveAcademicPeriod(supabase) : null;
		const effectiveTa = tahunAjar || activePeriod?.tahunAjar || '2026/2027';
		const effectiveSem = semester ? parseInt(semester, 10) : (activePeriod?.semester || 1);
		let kkm = 75;
		if (mapel) {
			const { data: mapelRow } = await supabase
				.from('mapel')
				.select('id, mapel')
				.eq('mapel', mapel)
				.maybeSingle();
			const kktpRes = await getKKTPForMapel(supabase, {
				mapelId: mapelRow?.id || null,
				namaKelas: kelas,
				tahunAjaran: effectiveTa,
				semester: effectiveSem,
			});
			if (kktpRes?.kkm) kkm = kktpRes.kkm;
		} else {
			const kktpRes = await getKKTPForMapel(supabase, {
				mapelId: null,
				namaKelas: kelas,
				tahunAjaran: effectiveTa,
				semester: effectiveSem,
			});
			if (kktpRes?.kkm) kkm = kktpRes.kkm;
		}

		const assignments = buildCategorizedAssignments(tugasList, nilaiSiswaRaw, {
			activeStudentIds: siswaIds,
		});
		const gradedStudents = calculateStudentGradesList({
			siswaList: siswaDiKelas || [],
			assignments,
			bobot: { harian: 50, sumatif: 25, uas: 25 },
			calcMethod: 'persentase',
			convertConfig: { useConversion: false },
			countMissingAsZero,
		});

		const rekapSiswa = gradedStudents.map((siswa) => {
			const nilaiSiswa = {};
			let countNilai = 0;

			const studentGrades = nilaiSiswaRaw.filter((n) => String(n.siswa_id) === String(siswa.id));
			studentGrades.forEach((grade) => {
				if (isValidScore(grade.nilai)) {
					nilaiSiswa[grade.tugas_id] = Number(grade.nilai);
					countNilai += 1;
				}
			});

			// Kalkulasi poin & predikat sikap
			const poinSiswa = poinPerSiswa[String(siswa.id)] || [];
			const totalPoinBersih = hitungTotalPoinBersih(poinSiswa);
			const predikatSikap = konversiPoinKeSikap(totalPoinBersih);
			const poinPositif = poinSiswa.filter((p) => p.tipe === 'positif').reduce((sum, p) => sum + parseInt(p.poin || 0, 10), 0);
			const poinNegatif = poinSiswa.filter((p) => p.tipe === 'negatif').reduce((sum, p) => sum + parseInt(p.poin || 0, 10), 0);

			return {
				...siswa,
				nilai: nilaiSiswa,
				harian: siswa.harian,
				sumatif: siswa.sumatif,
				uas: siswa.uas,
				avg: siswa.finalOrig,
				finalOrig: siswa.finalOrig,
				countNilai,
				totalPoinBersih,
				predikatSikap,
				poinPositif,
				poinNegatif,
			};
		});

		// 6. Format periode
		const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
		const periode =
			bulan === 'all'
				? `Periode TA ${tahunAjar || '-'} Sem ${semester || '-'}`
				: `${namaBulan[parseInt(bulan, 10) - 1]} ${tahun}`;

		return NextResponse.json({
			kelas,
			periode,
			mapel: mapel || 'Semua Mapel',
			tahun_ajar: tahunAjar || null,
			semester: semester ? parseInt(semester, 10) : null,
			kkm,
			tugasList,
			incompleteTasks: assignments.incompleteTasks || [],
			siswa: rekapSiswa,
			totalSiswa: rekapSiswa.length,
			totalTugas: tugasList.length,
		});
	} catch (error) {
		console.error('❌ Error fetching rekap nilai:', error);
		return NextResponse.json({ error: 'Gagal mengambil data rekap', details: error.message }, { status: 500 });
	}
}
