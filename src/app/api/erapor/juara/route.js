import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { fetchSiswaSafe } from '@/utils/erapor';
import { parseTingkatNumber, tingkatNumberToRoman } from '@/lib/jenjangUtils';
import { isEkskulMapel } from '@/lib/eraporEkskulUtils';
import { buildCategorizedAssignments, calculateStudentGradesList, isNonAcademicTask } from '@/lib/penilaianUtils';
import { getERaporAuth, getWaliClassesForUser, PRIVILEGED_ROLES, requireERaporRole } from '@/lib/eraporAuth';
import {
	compareStudentRankingFair,
	computeStudentAggregate,
	fetchAllQueryRows,
	fetchPeriodKbmAndJadwal,
	resolveActiveAcademicPeriod,
} from '@/lib/eraporServerUtils';

function detectTingkat(namaKelas = '') {
	const num = parseTingkatNumber(namaKelas);
	if (num) return tingkatNumberToRoman(num);
	const raw = String(namaKelas || '').toUpperCase();
	if (raw.includes('SEMBILAN')) return 'IX';
	if (raw.includes('DELAPAN')) return 'VIII';
	if (raw.includes('TUJUH')) return 'VII';
	if (raw.includes('DUA BELAS')) return 'XII';
	if (raw.includes('SEBELAS')) return 'XI';
	if (raw.includes('SEPULUH')) return 'X';
	return 'Lainnya';
}

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		let tahunAjaran = searchParams.get('tahun_ajaran');
		let semester = parseInt(searchParams.get('semester') || '0', 10);

		// Hanya Admin/Kurikulum/Kepala Sekolah atau Wali Kelas yang berhak mengakses rekap juara
		if (!PRIVILEGED_ROLES.has(auth.role)) {
			const waliClasses = await getWaliClassesForUser(supabase, {
				userId: auth.userId,
				userName: auth.userName,
				tahunAjar: tahunAjaran || '',
			});
			if (!waliClasses || waliClasses.length === 0) {
				return NextResponse.json(
					{ error: 'Akses Ditolak: Rekap Juara & Piagam hanya dapat diakses oleh Wali Kelas atau Administrator.' },
					{ status: 403 }
				);
			}
		}

		if (!tahunAjaran || !semester) {
			const { data: taAktif } = await supabase
				.from('tahun_ajar')
				.select('nama, semester, is_aktif')
				.eq('is_aktif', true)
				.maybeSingle();

			if (taAktif) {
				tahunAjaran = tahunAjaran || taAktif.nama || '2026/2027';
				semester = semester || taAktif.semester || 1;
			} else {
				tahunAjaran = tahunAjaran || '2026/2027';
				semester = semester || 1;
			}
		}

		const { data: kelasListRaw, error: klsErr } = await supabase
			.from('kelas')
			.select(`
				id,
				nama_kelas,
				id_wali_kelas,
				wali_kelas,
				users!kelas_id_wali_kelas_fkey(id_user, nama_lengkap, nip)
			`)
			.order('nama_kelas', { ascending: true });

		if (klsErr) throw klsErr;
		const kelasList = (kelasListRaw || []).map((k) => ({
			id: k.id,
			nama_kelas: k.nama_kelas,
			tingkat: detectTingkat(k.nama_kelas),
			wali_kelas: k.users?.nama_lengkap || k.wali_kelas || '',
			nip_wali: k.users?.nip || '',
		}));

		const [{ data: mapelList }, activePeriod, { data: rGrades, error: gErr }] = await Promise.all([
			supabase.from('mapel').select('id, mapel, nama_resmi, kelompok'),
			resolveActiveAcademicPeriod(supabase),
			fetchAllQueryRows(() => {
				const q = supabase
					.from('rapor_nilai_kuantitatif')
					.select('siswa_id, mapel_id, kelas_id, nilai_akhir')
					.eq('semester', semester)
					.eq('tahun_ajaran', tahunAjaran);
				return typeof q?.order === 'function' ? q.order('id', { ascending: true }) : q;
			}),
		]);

		const grades = !gErr && rGrades && rGrades.length > 0 ? rGrades : [];
		const kelasIdToName = new Map(kelasList.map((k) => [k.id, k.nama_kelas]));
		const isSameAcademicYear = !tahunAjaran || activePeriod.tahunAjar === String(tahunAjaran).trim();

		let siswaList = [];
		if (!isSameAcademicYear && grades.length > 0) {
			const historicalClassBySiswa = new Map();
			grades.forEach((g) => {
				const kName = kelasIdToName.get(g.kelas_id);
				if (g.siswa_id && kName && !historicalClassBySiswa.has(g.siswa_id)) {
					historicalClassBySiswa.set(g.siswa_id, kName);
				}
			});
			const { data: archSiswa, error: archErr } = await fetchSiswaSafe(supabase, {
				kelasNama: null,
				status: null,
				siswaIds: [...historicalClassBySiswa.keys()],
				columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'kelas', 'jenis_kelamin'],
			});
			if (archErr) throw archErr;
			siswaList = (archSiswa || []).map((s) => ({
				...s,
				kelas: historicalClassBySiswa.get(s.id) || s.kelas,
			}));
		} else {
			const { data: siswaListRaw, error: sErr } = await fetchSiswaSafe(supabase, {
				columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'kelas', 'jenis_kelamin'],
			});
			if (sErr) throw sErr;
			siswaList = siswaListRaw || [];
		}

		const excludedMapelIds = new Set(
			(mapelList || [])
				.filter((m) => m.id === 'MP-ASW' || m.id === 'MP-KHOT' || m.kelompok === 'Ekskul' || isEkskulMapel(m.id, m))
				.map((m) => m.id)
		);
		const excludedMapelNames = new Set(
			(mapelList || [])
				.filter((m) => m.id === 'MP-ASW' || m.id === 'MP-KHOT' || m.kelompok === 'Ekskul' || isEkskulMapel(m.id, m))
				.map((m) => (m.mapel || '').toLowerCase())
		);

		// Prioritaskan nilai dari kelas saat ini bila siswa pernah mutasi di semester yang sama
		const studentCurrentClassMap = new Map(siswaList.map((s) => [s.id, s.kelas]));
		const prioritizedGrades = [...grades].sort((a, b) => {
			const aMatch = kelasIdToName.get(a.kelas_id) === studentCurrentClassMap.get(a.siswa_id) ? 1 : 0;
			const bMatch = kelasIdToName.get(b.kelas_id) === studentCurrentClassMap.get(b.siswa_id) ? 1 : 0;
			return aMatch - bMatch;
		});

		const officialStudentMapelKeys = new Set();
		const gradeMap = {};
		prioritizedGrades.forEach((g) => {
			if (!gradeMap[g.siswa_id]) gradeMap[g.siswa_id] = {};
			const val = parseFloat(g.nilai_akhir);
			if (!isNaN(val)) {
				gradeMap[g.siswa_id][g.mapel_id] = val;
				officialStudentMapelKeys.add(`${g.siswa_id}::${g.mapel_id}`);
			}
		});

		// Fallback hanya untuk pasangan (kelas, mapel) yang belum punya satu pun nilai resmi di rapor_nilai_kuantitatif
		const mapelNameToId = new Map();
		(mapelList || []).forEach((m) => {
			if (m.mapel) mapelNameToId.set(String(m.mapel).trim().toLowerCase(), m.id);
			if (m.nama_resmi) mapelNameToId.set(String(m.nama_resmi).trim().toLowerCase(), m.id);
		});

		const { data: kbmTasks } = await supabase
			.from('nilai_tugas')
			.select('tugas_id, kategori, type, deskripsi, mapel, kelas, tanggal, tahun_ajar, semester')
			.eq('tahun_ajar', tahunAjaran)
			.eq('semester', semester);

		const academicTasks = (kbmTasks || []).filter((t) => {
			if (!t?.tugas_id || isNonAcademicTask(t)) return false;
			const mName = String(t.mapel || '').trim().toLowerCase();
			const resolvedId = mapelNameToId.get(mName);
			if (resolvedId && excludedMapelIds.has(resolvedId)) return false;
			if (excludedMapelNames.has(mName) || isEkskulMapel(resolvedId || t.mapel)) return false;
			return Boolean(t.kelas && t.mapel);
		});

		let usedFallbackCalculation = false;

		if (academicTasks.length > 0 && siswaList.length > 0) {
			const studentsByKelas = new Map();
			siswaList.forEach((s) => {
				if (!s.kelas) return;
				if (!studentsByKelas.has(s.kelas)) studentsByKelas.set(s.kelas, []);
				studentsByKelas.get(s.kelas).push(s);
			});

			const groupsMap = new Map();
			academicTasks.forEach((t) => {
				const mKey = mapelNameToId.get(String(t.mapel).trim().toLowerCase()) || String(t.mapel).trim();
				const groupKey = `${t.kelas}::${mKey}`;

				const kelasStudents = studentsByKelas.get(t.kelas) || [];
				if (kelasStudents.length === 0) return;

				// Lewati fallback hanya jika seluruh siswa di kelas ini sudah memiliki nilai resmi di rapor_nilai_kuantitatif
				const allStudentsGradedOfficially = kelasStudents.every((s) =>
					officialStudentMapelKeys.has(`${s.id}::${mKey}`)
				);
				if (allStudentsGradedOfficially) return;

				if (!groupsMap.has(groupKey)) {
					groupsMap.set(groupKey, { kelas: t.kelas, mapelKey: mKey, tasks: [] });
				}
				groupsMap.get(groupKey).tasks.push(t);
			});

			const neededTugasIds = [];
			groupsMap.forEach((grp) => {
				grp.tasks.forEach((t) => neededTugasIds.push(t.tugas_id));
			});

			if (neededTugasIds.length > 0) {
				usedFallbackCalculation = true;
				const { data: rawKbmScores } = await supabase
					.from('nilai_siswa')
					.select('tugas_id, siswa_id, nilai')
					.in('tugas_id', neededTugasIds);

				const scoresByTugas = new Map();
				(rawKbmScores || []).forEach((sc) => {
					if (!scoresByTugas.has(sc.tugas_id)) scoresByTugas.set(sc.tugas_id, []);
					scoresByTugas.get(sc.tugas_id).push(sc);
				});

				groupsMap.forEach((grp) => {
					const kelasStudents = studentsByKelas.get(grp.kelas) || [];
					const groupScores = [];
					grp.tasks.forEach((t) => {
						const rows = scoresByTugas.get(t.tugas_id) || [];
						rows.forEach((r) => groupScores.push(r));
					});

					const assignments = buildCategorizedAssignments(grp.tasks, groupScores, {
						activeStudentIds: kelasStudents.map((s) => s.id),
					});
					const computed = calculateStudentGradesList({
						siswaList: kelasStudents.map((s) => ({ siswa_id: s.id })),
						assignments,
						bobot: { harian: 50, sumatif: 25, uas: 25 },
						calcMethod: 'persentase',
						convertConfig: { useConversion: false },
						countMissingAsZero: true,
					});

					computed.forEach((res) => {
						if (!res.hasAnyScore) return;
						if (!gradeMap[res.siswa_id]) gradeMap[res.siswa_id] = {};
						if (gradeMap[res.siswa_id][grp.mapelKey] === undefined) {
							gradeMap[res.siswa_id][grp.mapelKey] = Math.round(res.finalOrig);
						}
					});
				});
			}
		}

		// 6. Hitung kelengkapan mapel per kelas sesuai periode & Hitung Total + Rata-Rata secara adil
		const { jadwalRows: jadwalAllRows, kbmRows: kbmAllRows } = await fetchPeriodKbmAndJadwal(supabase, {
			tahunAjar: tahunAjaran,
			semester,
			selectFields: 'kelas, mapel, tahun_ajar, semester',
		});

		const isExcludedMapelKey = (mKey) => {
			const mStr = String(mKey || '').trim().toLowerCase();
			return (
				!mStr ||
				excludedMapelIds.has(mKey) ||
				mKey === 'MP-ASW' ||
				mKey === 'MP-KHOT' ||
				excludedMapelNames.has(mStr) ||
				isEkskulMapel(mKey)
			);
		};

		const gradedMapelsByClass = new Map();
		siswaList.forEach((s) => {
			const kName = s.kelas;
			if (!kName) return;
			if (!gradedMapelsByClass.has(kName)) gradedMapelsByClass.set(kName, new Set());
			const set = gradedMapelsByClass.get(kName);
			Object.keys(gradeMap[s.id] || {}).forEach((mKey) => {
				if (!isExcludedMapelKey(mKey)) set.add(mKey);
			});
		});

		const expectedMapelsByClass = new Map();
		[...jadwalAllRows, ...kbmAllRows].forEach((row) => {
			const kName = row?.kelas;
			const mName = String(row?.mapel || '').trim();
			if (!kName || !mName) return;
			const canonicalKey = mapelNameToId.get(mName.toLowerCase()) || mName;
			if (isExcludedMapelKey(canonicalKey)) return;
			if (!expectedMapelsByClass.has(kName)) expectedMapelsByClass.set(kName, new Set());
			expectedMapelsByClass.get(kName).add(canonicalKey);
		});

		gradedMapelsByClass.forEach((gradedSet, kName) => {
			if (!expectedMapelsByClass.has(kName)) expectedMapelsByClass.set(kName, new Set());
			const targetSet = expectedMapelsByClass.get(kName);
			gradedSet.forEach((k) => targetSet.add(k));
		});

		const studentScores = siswaList.map((s) => {
			const sGrades = gradeMap[s.id] || {};
			const validValues = Object.entries(sGrades)
				.filter(([mKey]) => !isExcludedMapelKey(mKey))
				.map(([, val]) => val);

			const gradedInClassCount = gradedMapelsByClass.get(s.kelas)?.size || 0;
			const expectedInClassCount = expectedMapelsByClass.get(s.kelas)?.size || gradedInClassCount;
			const agg = computeStudentAggregate(validValues, { expectedCount: expectedInClassCount });
			const isNilaiLengkapKelas = gradedInClassCount > 0 && agg.count >= gradedInClassCount;
			const targetKls = kelasList.find((k) => k.nama_kelas === s.kelas);

			return {
				id: s.id,
				nis: s.nis,
				nisn: s.nisn,
				nama_lengkap: s.nama_lengkap,
				jenis_kelamin: s.jenis_kelamin,
				kelas: s.kelas,
				tingkat: targetKls?.tingkat || detectTingkat(s.kelas),
				wali_kelas: targetKls?.wali_kelas || '',
				nip_wali: targetKls?.nip_wali || '',
				kelas_id: targetKls?.id || null,
				total_nilai: agg.totalNilai,
				rata_rata: agg.rataRata,
				rata_rata_ranking: agg.rataRataRanking,
				jumlah_mapel: agg.count,
				graded_mapel_kelas: gradedInClassCount,
				expected_mapel: expectedInClassCount,
				is_nilai_lengkap_kelas: isNilaiLengkapKelas,
				is_nilai_lengkap: agg.isNilaiLengkap,
			};
		});

		const juaraKelasMap = {};
		kelasList.forEach((k) => {
			const inClass = studentScores.filter((s) => s.kelas === k.nama_kelas && s.is_nilai_lengkap_kelas && s.rata_rata > 0);
			inClass.sort(compareStudentRankingFair);

			const rankedClass = inClass.map((st, idx) => {
				const rank = idx + 1;
				let juaraBadge = 'PERINGKAT';
				let juaraLabel = `PERINGKAT KE-${rank} KELAS ${k.nama_kelas}`;

				if (rank === 1) {
					juaraBadge = 'JUARA_1';
					juaraLabel = `JUARA I KELAS ${k.nama_kelas}`;
				} else if (rank === 2) {
					juaraBadge = 'JUARA_2';
					juaraLabel = `JUARA II KELAS ${k.nama_kelas}`;
				} else if (rank === 3) {
					juaraBadge = 'JUARA_3';
					juaraLabel = `JUARA III KELAS ${k.nama_kelas}`;
				} else if (rank === 4) {
					juaraBadge = 'HARAPAN_1';
					juaraLabel = `HARAPAN I KELAS ${k.nama_kelas}`;
				} else if (rank === 5) {
					juaraBadge = 'HARAPAN_2';
					juaraLabel = `HARAPAN II KELAS ${k.nama_kelas}`;
				}

				return {
					...st,
					rank_kelas: rank,
					juara_badge: juaraBadge,
					juara_label: juaraLabel,
				};
			});

			juaraKelasMap[k.nama_kelas] = rankedClass.slice(0, 3);
		});

		const hitungJuaraTingkat = (tingkat) => {
			const allInTingkat = studentScores.filter((s) => s.tingkat === tingkat && s.rata_rata > 0);
			const completeInTingkat = allInTingkat.filter((s) => s.is_nilai_lengkap);
			const inTingkat = completeInTingkat.length > 0 ? [...completeInTingkat] : [...allInTingkat];
			inTingkat.sort(compareStudentRankingFair);

			return inTingkat.slice(0, 3).map((st, idx) => {
				const rank = idx + 1;
				const roman = rank === 1 ? 'I' : rank === 2 ? 'II' : 'III';
				return {
					...st,
					rank_tingkat: rank,
					juara_badge: `JUARA_PARALEL_${rank}`,
					juara_label: `JUARA PARALEL ${roman} TINGKAT ${tingkat}`,
				};
			});
		};

		const juaraUmumTingkat7 = hitungJuaraTingkat('VII');
		const juaraUmumTingkat8 = hitungJuaraTingkat('VIII');
		const juaraUmumTingkat9 = hitungJuaraTingkat('IX');
		const juaraUmumTingkat10 = hitungJuaraTingkat('X');
		const juaraUmumTingkat11 = hitungJuaraTingkat('XI');
		const juaraUmumTingkat12 = hitungJuaraTingkat('XII');

		const allValidRaw = studentScores.filter((s) => s.rata_rata > 0);
		const completeSchoolStudents = allValidRaw.filter((s) => s.is_nilai_lengkap);
		const allValidStudents = completeSchoolStudents.length > 0 ? [...completeSchoolStudents] : [...allValidRaw];
		allValidStudents.sort(compareStudentRankingFair);

		const juaraUmumSekolah = allValidStudents.slice(0, 3).map((st, idx) => {
			const rank = idx + 1;
			const roman = rank === 1 ? 'I' : rank === 2 ? 'II' : 'III';
			return {
				...st,
				rank_sekolah: rank,
				juara_badge: `JUARA_UMUM_SEKOLAH_${rank}`,
				juara_label: `JUARA UMUM ${roman} SEKOLAH`,
			};
		});

		return NextResponse.json({
			tahun_ajaran: tahunAjaran,
			semester,
			used_kbm_fallback: usedFallbackCalculation,
			kelas_list: kelasList,
			juara_kelas_map: juaraKelasMap,
			juara_umum: {
				tingkat_7: juaraUmumTingkat7,
				tingkat_8: juaraUmumTingkat8,
				tingkat_9: juaraUmumTingkat9,
				tingkat_10: juaraUmumTingkat10,
				tingkat_11: juaraUmumTingkat11,
				tingkat_12: juaraUmumTingkat12,
				sekolah: juaraUmumSekolah,
			},
			stats: {
				total_siswa: siswaList.length,
				total_dinilai: allValidStudents.length,
				total_kelas: kelasList.length,
				nilai_tertinggi: allValidStudents[0]?.rata_rata || 0,
			},
		});
	} catch (error) {
		console.error('Error GET /api/erapor/juara:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
