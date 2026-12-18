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
		const tahunAjar = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';
		const semester = searchParams.get('semester');

		if (!siswa_id) {
			return NextResponse.json({ error: 'siswa_id wajib' }, { status: 400 });
		}

		const { role, userId, userName } = auth;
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
					selectFields: 'kelas, tahun_ajar, semester',
				});
				if (kbmRows.length === 0 && jadwalRows.length === 0) {
					return NextResponse.json(
						{ error: 'Akses Ditolak: Anda bukan wali kelas maupun guru pengajar di kelas siswa ini.' },
						{ status: 403 }
					);
				}
			}
		}

		let query = supabase
			.from('absensi_harian_siswa')
			.select(`
				id,
				status,
				keterangan,
				absensi_harian!inner (
					tanggal,
					tahun_ajar,
					semester
				)
			`)
			.eq('siswa_id', siswa_id);

		if (tahunAjar) query = query.eq('absensi_harian.tahun_ajar', tahunAjar);
		if (semester) {
			const semNum = parseInt(semester, 10);
			if (!Number.isNaN(semNum)) query = query.eq('absensi_harian.semester', semNum);
		}

		const { data, error } = await query;

		if (error) throw error;

		const result = (data || []).map((r) => ({
			id: r.id,
			tanggal: String(r.absensi_harian.tanggal).slice(0, 10),
			status: r.status,
			keterangan: r.keterangan || 'Harian',
		}));

		// Sort terbaru -> terlama
		result.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));

		return NextResponse.json(result);
	} catch (error) {
		console.error('GET Absensi Kelas Error:', error);
		return NextResponse.json([], { status: 500 });
	}
}
