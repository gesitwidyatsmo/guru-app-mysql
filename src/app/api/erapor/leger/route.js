import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth, requireERaporRole, verifyWaliKelasAccess } from '@/lib/eraporAuth';
import {
	compareStudentRankingFair,
	computeStudentAggregate,
	fetchEffectiveKktpList,
	fetchPeriodKbmAndJadwal,
	fetchStudentsForKelasPeriod,
} from '@/lib/eraporServerUtils';
import { buildKktpLookup, resolveTaskKkm } from '@/lib/penilaianUtils';
import { formatStudentNameTitleCase } from '@/lib/eraporPrintUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const kelasId = searchParams.get('kelas_id');
		const semester = parseInt(searchParams.get('semester') || '1', 10);
		const tahunAjaran = searchParams.get('tahun_ajaran');

		if (!kelasId) {
			return NextResponse.json({ error: 'kelas_id wajib disertakan' }, { status: 400 });
		}

		// 1. Ambil detail kelas & wali kelas
		const { data: kelasData, error: kelasErr } = await supabase
			.from('kelas')
			.select('*, wali:id_wali_kelas(id_user, nama_lengkap, nip)')
			.eq('id', kelasId)
			.single();
		if (kelasErr) throw kelasErr;

		// Validasi Wali Kelas / Privileged
		const hasAccess = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId,
			kelasRow: kelasData,
			tahunAjar: tahunAjaran || '',
		});
		if (!hasAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat mengakses rekap leger kelas ini.' },
				{ status: 403 }
			);
		}

		// 2. Ambil seluruh siswa kelas pada periode ini (aktif atau arsip historis)
		const { data: siswaList, error: siswaErr } = await fetchStudentsForKelasPeriod(supabase, {
			kelasId,
			kelasNama: kelasData.nama_kelas,
			tahunAjaran,
			semester,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'jenis_kelamin', 'nomor_absen'],
			orderByAbsen: true,
		});
		if (siswaErr) throw siswaErr;

		// 3. Ambil daftar mata pelajaran intrakurikuler terurut (Kelompok A & B, mengecualikan Ekskul)
		const { data: allMapels, error: mapelErr } = await supabase
			.from('mapel')
			.select('id, mapel, nama_resmi, kelompok, urutan')
			.neq('kelompok', 'Ekskul')
			.not('id', 'in', '("MP-ASW","MP-KHOT")')
			.order('kelompok', { ascending: true })
			.order('urutan', { ascending: true })
			.order('mapel', { ascending: true });
		if (mapelErr) throw mapelErr;

		// 4. Ambil seluruh nilai kuantitatif kelas ini
		let grades = [];
		if (tahunAjaran) {
			const { data: gData, error: gErr } = await supabase
				.from('rapor_nilai_kuantitatif')
				.select('siswa_id, mapel_id, nilai_akhir')
				.eq('kelas_id', kelasId)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran);
			if (gErr) throw gErr;
			grades = gData || [];
		}

		// Ambil daftar mapel yang aktif diajarkan pada kelas ini sesuai periode & KKTP (fallback lintas semester/tahun)
		const [{ jadwalRows: jadwalKlsData, kbmRows: kbmKlsData }, kktpRes] = await Promise.all([
			fetchPeriodKbmAndJadwal(supabase, {
				tahunAjar: tahunAjaran,
				semester,
				kelas: kelasData.nama_kelas,
				selectFields: 'mapel, tahun_ajar, semester',
			}),
			fetchEffectiveKktpList(supabase, {
				tahunAjar: tahunAjaran || '',
				semester,
				selectCols: 'mapel_id, tingkat_kelas, nilai_kktp, tahun_ajar_id, semester, updated_at, mapel:mapel_id(id, mapel)',
			}),
		]);

		const kktpMap = buildKktpLookup(kktpRes?.data || []);

		const classMapelNames = new Set([
			...jadwalKlsData.map((j) => j.mapel).filter(Boolean),
			...kbmKlsData.map((k) => k.mapel).filter(Boolean),
		]);

		const gradedMapelIds = new Set(grades.map((g) => g.mapel_id).filter(Boolean));

		const mapelList = (allMapels || [])
			.filter((m) => {
				if (m.id === 'MP-ASW' || m.id === 'MP-KHOT' || m.kelompok === 'Ekskul') return false;
				if (classMapelNames.size === 0) return true;
				return (
					classMapelNames.has(m.mapel) ||
					classMapelNames.has(m.nama_resmi) ||
					gradedMapelIds.has(m.id)
				);
			})
			.map((m) => ({
				...m,
				kktp: resolveTaskKkm({
					kelas: kelasData.nama_kelas,
					mapel: m.mapel,
					mapelId: m.id,
					kktpMap,
				}),
			}));

		const gradeMap = {};
		const actualGradedMapelIds = new Set();
		grades.forEach((g) => {
			if (!gradeMap[g.siswa_id]) gradeMap[g.siswa_id] = {};
			const parsed = parseFloat(g.nilai_akhir);
			if (!Number.isNaN(parsed)) {
				gradeMap[g.siswa_id][g.mapel_id] = parsed;
				if (g.mapel_id) actualGradedMapelIds.add(g.mapel_id);
			}
		});

		const activeClassMapelsCount = mapelList.filter((m) => actualGradedMapelIds.has(m.id)).length;

		// 5. Susun Baris Leger & Hitung Total + Rata-rata adil berbasis kelengkapan mapel aktif kelas
		const rows = (siswaList || []).map((s) => {
			const sGrades = gradeMap[s.id] || {};
			const { totalNilai, rataRata, rataRataRanking, count, isNilaiLengkap } = computeStudentAggregate(
				mapelList.map((m) => sGrades[m.id]),
				{ expectedCount: activeClassMapelsCount }
			);

			return {
				siswa_id: s.id,
				nis: s.nis,
				nisn: s.nisn,
				nama_lengkap: formatStudentNameTitleCase(s.nama_lengkap),
				jenis_kelamin: s.jenis_kelamin,
				nilai: sGrades,
				total: totalNilai,
				total_nilai: totalNilai,
				rata_rata: rataRata,
				rata_rata_ranking: rataRataRanking,
				jumlah_mapel_terisi: count,
				jumlah_mapel_aktif: activeClassMapelsCount,
				expected_mapel: mapelList.length,
				is_nilai_lengkap: isNilaiLengkap,
			};
		});

		// 6. Urutkan hanya siswa yang sudah punya nilai; siswa dengan mapel lengkap diprioritaskan di atas yang belum lengkap
		const rankable = rows.filter((r) => r.jumlah_mapel_terisi > 0);
		const sorted = [...rankable].sort(compareStudentRankingFair);
		const rankingMap = {};
		sorted.forEach((item, idx) => {
			rankingMap[item.siswa_id] = idx + 1;
		});

		const finalRows = rows.map((r) => ({
			...r,
			ranking: r.jumlah_mapel_terisi > 0 ? rankingMap[r.siswa_id] || '-' : '-',
		}));

		return NextResponse.json({
			kelas: {
				id: kelasData.id,
				nama_kelas: kelasData.nama_kelas,
				wali_nama: kelasData.wali?.nama_lengkap || kelasData.wali_kelas || 'Wali Kelas',
				wali_nip: kelasData.wali?.nip || '-',
			},
			semester,
			tahun_ajaran: tahunAjaran,
			mapel_list: mapelList,
			students: finalRows,
		});
	} catch (error) {
		console.error('Error GET rapor_leger:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
