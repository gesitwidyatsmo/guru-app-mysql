import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
	ACADEMIC_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	verifyWaliKelasByNameAccess,
} from '@/lib/eraporAuth';
import { fetchPeriodKbmAndJadwal } from '@/lib/eraporServerUtils';

const RIWAYAT_READ_ROLES = new Set([...ACADEMIC_ROLES, 'Kesiswaan']);

export async function GET(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, supabase);
		const authErr = requireERaporRole(auth, RIWAYAT_READ_ROLES);
		if (authErr) return authErr;

		const { searchParams } = new URL(req.url);
		const siswa_id = searchParams.get('siswa_id');
		const kelas = searchParams.get('kelas');
		const mapel = searchParams.get('mapel');
		const bulan = searchParams.get('bulan');
		const tahun = searchParams.get('tahun');
		const tahunAjar = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';
		const semester = searchParams.get('semester');

		if (!siswa_id) {
			return NextResponse.json({ error: 'Parameter siswa_id wajib' }, { status: 400 });
		}

		const { role, userId, userName } = auth;
		let allowedMapelsForGuru = null;

		if (!PRIVILEGED_ROLES.has(role) && role !== 'Kesiswaan') {
			const { data: siswaRow } = await supabase
				.from('siswa')
				.select('id, kelas')
				.eq('id', siswa_id)
				.maybeSingle();
			if (!siswaRow) {
				return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
			}
			const isWali = await verifyWaliKelasByNameAccess(supabase, {
				userId,
				role,
				userName,
				kelasNama: siswaRow.kelas,
			});
			if (!isWali) {
				const { kbmRows, jadwalRows } = await fetchPeriodKbmAndJadwal(supabase, {
					userId,
					kelas: siswaRow.kelas,
					selectFields: 'mapel, tahun_ajar, semester',
				});
				const taughtMapels = [...new Set([...kbmRows, ...jadwalRows].map((r) => r.mapel).filter(Boolean))];
				if (taughtMapels.length === 0) {
					return NextResponse.json(
						{ error: 'Akses Ditolak: Anda bukan wali kelas maupun guru pengajar di kelas siswa ini.' },
						{ status: 403 }
					);
				}
				allowedMapelsForGuru = taughtMapels;
			}
		}

		let query = supabase.from('absensi_mapel_siswa').select(`
			status,
			absensi_mapel!inner (
				sesi_id,
				tanggal,
				jam_ke,
				kelas,
				mapel
			)
		`).eq('siswa_id', siswa_id);

		if (Array.isArray(allowedMapelsForGuru)) {
			query = query.in('absensi_mapel.mapel', allowedMapelsForGuru);
		}

		if (kelas) query = query.eq('absensi_mapel.kelas', kelas);
		if (mapel) query = query.eq('absensi_mapel.mapel', mapel);
		if (tahunAjar) query = query.eq('absensi_mapel.tahun_ajar', tahunAjar);
		if (semester) {
			const semNum = parseInt(semester, 10);
			if (!Number.isNaN(semNum)) query = query.eq('absensi_mapel.semester', semNum);
		}

		if (bulan && tahun) {
			const b = parseInt(bulan, 10);
			const y = parseInt(tahun, 10);
			const startDate = `${y}-${String(b).padStart(2, '0')}-01`;
			const lastDay = new Date(y, b, 0).getDate();
			const endDate = `${y}-${String(b).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
			query = query.gte('absensi_mapel.tanggal', startDate).lte('absensi_mapel.tanggal', endDate);
		}

		const { data, error } = await query;
		if (error) throw error;

		const out = (data || []).map((r) => ({
			pertemuan_id: r.absensi_mapel.sesi_id,
			tanggal: String(r.absensi_mapel.tanggal).slice(0, 10),
			jam_ke: r.absensi_mapel.jam_ke,
			kelas: r.absensi_mapel.kelas,
			mapel: r.absensi_mapel.mapel,
			status: r.status,
		}));

		out.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
		return NextResponse.json(out);
	} catch (error) {
		console.error('GET /riwayat-absensi Error:', error);
		return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
	}
}
