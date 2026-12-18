import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { isJumatOrLibur } from '@/lib/absensiUtils';
import {
	ACADEMIC_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	verifyTeacherMapelKelasAccess,
	verifyWaliKelasByNameAccess,
} from '@/lib/eraporAuth';
import { fetchOperationalStudentsForKelasPeriod } from '@/lib/eraporServerUtils';

const REKAP_READ_ROLES = new Set([...ACADEMIC_ROLES, 'Kesiswaan']);

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authErr = requireERaporRole(auth, REKAP_READ_ROLES);
		if (authErr) return authErr;

		const { searchParams } = new URL(request.url);
		const kelas = searchParams.get('kelas');
		const mapel = searchParams.get('mapel');
		const bulan = searchParams.get('bulan');
		const tahun = searchParams.get('tahun') || new Date().getFullYear();
		const tahunAjar = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';
		const semester = searchParams.get('semester');

		if (!kelas || !mapel || !bulan) {
			return NextResponse.json({ error: 'Parameter kelas, mapel, dan bulan harus diisi' }, { status: 400 });
		}

		const { role, userId, userName } = auth;
		if (!PRIVILEGED_ROLES.has(role) && role !== 'Kesiswaan') {
			const isWali = await verifyWaliKelasByNameAccess(supabase, {
				userId,
				role,
				userName,
				kelasNama: kelas,
				tahunAjar,
			});
			if (!isWali) {
				const isTeacher = await verifyTeacherMapelKelasAccess(supabase, {
					userId,
					role,
					kelasNama: kelas,
					mapelNames: [mapel],
					tahunAjar,
					semester,
				});
				if (!isTeacher) {
					return NextResponse.json(
						{ error: 'Akses Ditolak: Anda tidak ditugaskan mengajar mata pelajaran ini di kelas tersebut.' },
						{ status: 403 }
					);
				}
			}
		}

		// 1. Ambil daftar siswa kelas pada periode ini (aktif atau rekonstruksi historis saat arsip)
		const { data: siswaData, error: siswaError } = await fetchOperationalStudentsForKelasPeriod(supabase, {
			kelasNama: kelas,
			tahunAjar,
			semester,
			columns: ['id', 'nis', 'nama_lengkap', 'kelas'],
			optionalColumns: [],
		});

		if (siswaError) throw siswaError;

		const siswaDiKelas = siswaData || [];
		
		const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
		const periode = bulan === 'all' ? `Semua Bulan ${tahun}` : `${namaBulan[parseInt(bulan) - 1]} ${tahun}`;

		if (siswaDiKelas.length === 0) {
			return NextResponse.json({
				kelas,
				periode,
				mapel,
				tanggalList: [],
				siswa: [],
				totalSiswa: 0
			});
		}

		// 2. Ambil Data Absensi Mapel (Sesi)
		let querySesi = supabase.from('absensi_mapel').select('sesi_id, tanggal, jam_ke').eq('kelas', kelas).eq('mapel', mapel);
		if (tahunAjar) querySesi = querySesi.eq('tahun_ajar', tahunAjar);
		if (semester) {
			const semNum = parseInt(semester, 10);
			if (!Number.isNaN(semNum)) querySesi = querySesi.eq('semester', semNum);
		}

		if (bulan !== 'all') {
			const b = parseInt(bulan, 10);
			const y = parseInt(tahun, 10);
			const startDate = `${y}-${String(b).padStart(2, '0')}-01`;
			const lastDay = new Date(y, b, 0).getDate();
			const endDate = `${y}-${String(b).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
			querySesi = querySesi.gte('tanggal', startDate).lte('tanggal', endDate);
		} else {
			const startDate = `${tahun}-01-01`;
			const endDate = `${tahun}-12-31`;
			querySesi = querySesi.gte('tanggal', startDate).lte('tanggal', endDate);
		}

		const { data: sesiData, error: sesiError } = await querySesi;
		if (sesiError) throw sesiError;

		const sessions = sesiData || [];
		
		const tanggalSet = new Set();
		sessions.forEach(s => {
			if (s.tanggal) {
				const tStr = String(s.tanggal).slice(0, 10);
				if (!isJumatOrLibur(tStr)) tanggalSet.add(tStr);
			}
		});
		const tanggalList = Array.from(tanggalSet).sort();

		if (sessions.length === 0) {
			const rekapSiswa = siswaDiKelas.map((siswa) => ({
				...siswa,
				absensi: {},
				ringkasan: { H: 0, I: 0, S: 0, A: 0, T: 0, C: 0 },
			}));

			return NextResponse.json({
				kelas,
				periode,
				mapel,
				tanggalList: [],
				siswa: rekapSiswa,
				totalSiswa: rekapSiswa.length
			});
		}

		const sesiIds = sessions.map(s => s.sesi_id);

		// 3. Ambil Detail Absensi Siswa
		const { data: detailData, error: detailError } = await supabase
			.from('absensi_mapel_siswa')
			.select('sesi_id, siswa_id, status, keterangan')
			.in('sesi_id', sesiIds);

		if (detailError) throw detailError;
		
		const absensiDetails = detailData || [];

		// Map sesi_id ke tanggal
		const sesiTanggalMap = {};
		sessions.forEach(s => {
			sesiTanggalMap[s.sesi_id] = String(s.tanggal).slice(0, 10);
		});

		// 4. Build Result
		const rekapSiswa = siswaDiKelas.map(siswa => {
			const absensiSiswa = {};
			const ringkasan = { H: 0, I: 0, S: 0, A: 0, T: 0, C: 0 };

			const studentAbsensi = absensiDetails.filter(d => String(d.siswa_id) === String(siswa.id));

			studentAbsensi.forEach(detail => {
				const tanggal = sesiTanggalMap[detail.sesi_id];
				if (!tanggal) return;

				const status = detail.status || '';
				const keterangan = detail.keterangan || '';
				
				// Handle multiple sessions in same day if exists by overriding or just accepting the last one
				absensiSiswa[tanggal] = { status, keterangan };

				// Hitung ringkasan
				const s = status.toLowerCase();
				if (s === 'hadir' || s === 'h') ringkasan.H++;
				else if (s === 'izin' || s === 'i') ringkasan.I++;
				else if (s === 'sakit' || s === 's') ringkasan.S++;
				else if (s === 'alfa' || s === 'alpa' || s === 'alpha' || s === 'a') ringkasan.A++;
				else if (s === 'terlambat' || s === 't') ringkasan.T++;
				else if (s === 'cabut' || s === 'c') ringkasan.C++;
			});

			return {
				...siswa,
				absensi: absensiSiswa,
				ringkasan
			};
		});

		return NextResponse.json({
			kelas,
			periode,
			mapel,
			tanggalList,
			siswa: rekapSiswa,
			totalSiswa: rekapSiswa.length
		});
	} catch (error) {
		console.error('Error rekap mapel:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
