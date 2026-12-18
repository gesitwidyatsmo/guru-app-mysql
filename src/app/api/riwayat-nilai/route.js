import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { buildKktpLookup, isNonAcademicTask } from '@/lib/penilaianUtils';
import { ACADEMIC_ROLES, getERaporAuth, PRIVILEGED_ROLES, requireERaporRole, verifyWaliKelasByNameAccess } from '@/lib/eraporAuth';
import { fetchEffectiveKktpList, resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

const RIWAYAT_READ_ROLES = new Set([...ACADEMIC_ROLES, 'Kesiswaan']);

export async function GET(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, supabase);
		const authErr = requireERaporRole(auth, RIWAYAT_READ_ROLES);
		if (authErr) return authErr;

		const { searchParams } = new URL(req.url);
		const siswa_id = searchParams.get('siswa_id');
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');
		const includeClassSummary = searchParams.get('include_class_summary') === '1';

		if (!siswa_id) {
			return NextResponse.json({ error: 'siswa_id wajib' }, { status: 400 });
		}

		const { data: siswaRow } = await supabase
			.from('siswa')
			.select('id, kelas, status')
			.eq('id', siswa_id)
			.maybeSingle();

		if (!siswaRow) {
			return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
		}

		const { role, userId, userName } = auth;
		const isFullAccess = PRIVILEGED_ROLES.has(role) || role === 'Kesiswaan';
		let allowedMapelsForGuru = null;

		if (!isFullAccess) {
			const isWali = await verifyWaliKelasByNameAccess(supabase, {
				userId,
				role,
				userName,
				kelasNama: siswaRow.kelas,
			});

			if (!isWali) {
				const [kbmRes, jdwRes] = await Promise.all([
					supabase.from('guru_kbm').select('mapel').eq('id_user', userId).eq('kelas', siswaRow.kelas),
					supabase.from('jadwal').select('mapel').eq('id_user', userId).eq('kelas', siswaRow.kelas),
				]);
				const taughtMapels = [
					...new Set(
						[...(kbmRes.data || []), ...(jdwRes.data || [])]
							.map((r) => r.mapel)
							.filter(Boolean)
					),
				];
				if (taughtMapels.length === 0) {
					return NextResponse.json(
						{ error: 'Akses Ditolak: Anda bukan wali kelas maupun guru pengajar di kelas siswa ini.' },
						{ status: 403 }
					);
				}
				allowedMapelsForGuru = taughtMapels;
			}
		}

		let query = supabase
			.from('nilai_siswa')
			.select(`
				id,
				tugas_id,
				nilai,
				jumlah_benar,
				nilai_tugas!inner(
					tanggal,
					mapel,
					kategori,
					type,
					deskripsi,
					kelas,
					mode_penilaian,
					total_soal,
					tahun_ajar,
					semester
				)
			`)
			.eq('siswa_id', siswa_id);

		if (Array.isArray(allowedMapelsForGuru)) {
			query = query.in('nilai_tugas.mapel', allowedMapelsForGuru);
		}
		if (tahunAjar) {
			query = query.eq('nilai_tugas.tahun_ajar', tahunAjar);
		}
		if (semester) {
			const semNum = parseInt(semester, 10);
			if (!Number.isNaN(semNum)) {
				query = query.eq('nilai_tugas.semester', semNum);
			}
		}

		const { data: nilaiData, error } = await query;

		if (error) throw error;

		const nilaiSiswa = (nilaiData || []).map(r => ({
			id: r.id,
			tugas_id: r.tugas_id,
			tanggal: r.nilai_tugas.tanggal,
			mapel: r.nilai_tugas.mapel,
			kategori: r.nilai_tugas.kategori,
			type: r.nilai_tugas.type || '',
			deskripsi: r.nilai_tugas.deskripsi || '',
			nilai: r.nilai !== null && r.nilai !== undefined && r.nilai !== '' && !Number.isNaN(Number(r.nilai))
				? Number(r.nilai)
				: null,
			kelas: r.nilai_tugas.kelas,
			jumlah_benar: r.jumlah_benar,
			mode_penilaian: r.nilai_tugas.mode_penilaian,
			total_soal: r.nilai_tugas.total_soal,
			tahun_ajar: r.nilai_tugas.tahun_ajar,
			semester: r.nilai_tugas.semester,
		}));

		// Sort: Terbaru ke terlama
		nilaiSiswa.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));

		if (!includeClassSummary) {
			return NextResponse.json(nilaiSiswa);
		}

		const kelas = siswaRow?.kelas || nilaiSiswa[0]?.kelas || '';
		let classTasks = [];
		if (kelas) {
			let tQuery = supabase
				.from('nilai_tugas')
				.select('tugas_id, tanggal, mapel, kategori, type, deskripsi, kelas, mode_penilaian, total_soal, tahun_ajar, semester')
				.eq('kelas', kelas);
			if (Array.isArray(allowedMapelsForGuru)) {
				tQuery = tQuery.in('mapel', allowedMapelsForGuru);
			}
			if (tahunAjar) tQuery = tQuery.eq('tahun_ajar', tahunAjar);
			if (semester) {
				const semNum = parseInt(semester, 10);
				if (!Number.isNaN(semNum)) tQuery = tQuery.eq('semester', semNum);
			}
			const { data: tRows } = await tQuery;
			classTasks = (tRows || [])
				.filter((t) => !isNonAcademicTask(t))
				.sort((a, b) => new Date(b.tanggal || 0) - new Date(a.tanggal || 0));
		}

		const activePeriod = (!tahunAjar || !semester) ? await resolveActiveAcademicPeriod(supabase) : null;
		const { data: kktpRows } = await fetchEffectiveKktpList(supabase, {
			tahunAjar: tahunAjar || activePeriod?.tahunAjar || '',
			semester: semester ? parseInt(semester, 10) : (activePeriod?.semester || 1),
			selectCols: '*, mapel:mapel_id(id, mapel)',
		});
		const kktpMap = buildKktpLookup(kktpRows || []);

		return NextResponse.json({
			scores: nilaiSiswa,
			classTasks,
			kktpMap,
			kelas,
		});
	} catch (error) {
		console.error('GET Riwayat Nilai Error:', error);
		return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
	}
}
