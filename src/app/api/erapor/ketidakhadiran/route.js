import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { checkClassLock } from '@/utils/erapor';
import {
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyWaliKelasAccess,
} from '@/lib/eraporAuth';
import {
	computeSemesterAttendanceCounts,
	fetchStudentsForKelasPeriod,
	resolveSemesterDateRange,
	validateStudentIdsBelongToKelas,
} from '@/lib/eraporServerUtils';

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

		// 1. Ambil data kelas & cek otorisasi Wali Kelas
		const { data: kelasData, error: kelasErr } = await supabase
			.from('kelas')
			.select('id, nama_kelas, id_wali_kelas, wali_kelas')
			.eq('id', kelasId)
			.single();
		if (kelasErr) throw kelasErr;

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
				{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat mengelola presensi semester rombel ini.' },
				{ status: 403 }
			);
		}

		// 2. Ambil daftar siswa rombel pada periode terkait (aktif / arsip)
		const { data: siswaList, error: siswaErr } = await fetchStudentsForKelasPeriod(supabase, {
			kelasId,
			kelasNama: kelasData.nama_kelas,
			tahunAjaran,
			semester,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap'],
		});
		if (siswaErr) throw siswaErr;

		// 3. Ambil rekap absensi rapor yang sudah ada berdasarkan siswa_id (konsisten dengan cetak rapor saat siswa pindah rombel)
		let existingAbsen = [];
		const siswaIds = (siswaList || []).map((s) => s.id).filter(Boolean);
		if (tahunAjaran && siswaIds.length > 0) {
			const { data: absenData, error: absenErr } = await supabase
				.from('rapor_ketidakhadiran')
				.select('*')
				.in('siswa_id', siswaIds)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran);
			if (absenErr) throw absenErr;
			existingAbsen = absenData || [];
		}

		const mapAbsen = {};
		existingAbsen.forEach((item) => {
			const aVal = item.tanpa_keterangan ?? item.alpa ?? item.alfa ?? 0;
			const cVal = item.catatan_wali_kelas || item.catatan || '';
			mapAbsen[item.siswa_id] = {
				sakit: item.sakit ?? 0,
				izin: item.izin ?? 0,
				tanpa_keterangan: aVal,
				alfa: aVal,
				alpa: aVal,
				catatan_wali_kelas: cVal,
				catatan: cVal,
			};
		});

		const result = (siswaList || []).map((s) => ({
			siswa_id: s.id,
			nis: s.nis,
			nisn: s.nisn,
			nama_lengkap: s.nama_lengkap,
			sakit: mapAbsen[s.id]?.sakit ?? 0,
			izin: mapAbsen[s.id]?.izin ?? 0,
			tanpa_keterangan: mapAbsen[s.id]?.tanpa_keterangan ?? 0,
			alfa: mapAbsen[s.id]?.alfa ?? 0,
			alpa: mapAbsen[s.id]?.alpa ?? 0,
			catatan_wali_kelas: mapAbsen[s.id]?.catatan_wali_kelas ?? '',
			catatan: mapAbsen[s.id]?.catatan ?? '',
		}));

		return NextResponse.json({
			kelas: kelasData,
			semester,
			tahun_ajaran: tahunAjaran,
			students: result,
		});
	} catch (error) {
		console.error('Error GET rapor_ketidakhadiran:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const body = await request.json();
		const { kelas_id, semester, tahun_ajaran, payload, action } = body;

		if (!kelas_id || !tahun_ajaran) {
			return NextResponse.json({ error: 'kelas_id dan tahun_ajaran wajib diisi' }, { status: 400 });
		}

		const { data: kelasData } = await supabase
			.from('kelas')
			.select('id, nama_kelas, id_wali_kelas, wali_kelas')
			.eq('id', kelas_id)
			.maybeSingle();

		if (!kelasData) {
			return NextResponse.json({ error: 'Kelas tidak ditemukan' }, { status: 404 });
		}

		const hasAccess = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId: kelas_id,
			kelasRow: kelasData,
			forWrite: true,
		});
		if (!hasAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat mengelola data presensi ini.' },
				{ status: 403 }
			);
		}

		// Cek apakah rombel terkunci sebelum mutasi / tarik data
		const lockInfo = await checkClassLock(supabase, {
			kelasId: kelas_id,
			tahunAjaran: tahun_ajaran,
			semester,
		});
		if (lockInfo.isLocked && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{
					error: `Akses Ditolak: Rombel ini telah dikunci (${lockInfo.lockedByName}). Data presensi dan catatan rapor tidak dapat diubah lagi.`,
				},
				{ status: 403 }
			);
		}

		// Aksi 1: TARIK DARI REKAP KBM MAPEL OTOMATIS (mendukung alias sync_harian & sync_from_daily)
		if (action === 'sync_harian' || action === 'sync_from_daily') {
			const semNum = parseInt(semester, 10) || 1;
			const namaKelas = kelasData.nama_kelas;

			// Ambil batas tanggal resmi semester dari tahun_ajar (atau fallback kalender semester)
			const { data: taRow } = await supabase
				.from('tahun_ajar')
				.select('tanggal_mulai, tanggal_selesai')
				.eq('nama', tahun_ajaran)
				.eq('semester', semNum)
				.maybeSingle();

			const { startDate, endDate } = resolveSemesterDateRange(tahun_ajaran, semNum, taRow);

			let mapelQuery = supabase
				.from('absensi_mapel')
				.select(`
					sesi_id, tanggal, jam_ke, mapel,
					absensi_mapel_siswa (
						siswa_id, status, keterangan
					)
				`)
				.eq('kelas', namaKelas);

			let harianQuery = supabase
				.from('absensi_harian')
				.select(`
					sesi_id, tanggal,
					absensi_harian_siswa (
						siswa_id, status, keterangan
					)
				`)
				.eq('kelas', namaKelas);

			if (startDate && endDate) {
				mapelQuery = mapelQuery.gte('tanggal', startDate).lte('tanggal', endDate);
				harianQuery = harianQuery.gte('tanggal', startDate).lte('tanggal', endDate);
			}

			const [{ data: mapelSessions, error: mapelErr }, { data: harianSessions }, { data: siswaList, error: siswaErr }] =
				await Promise.all([
					mapelQuery,
					harianQuery,
					fetchStudentsForKelasPeriod(supabase, {
						kelasId: kelas_id,
						kelasNama: namaKelas,
						tahunAjaran: tahun_ajaran,
						semester: semNum,
						columns: ['id'],
						optionalColumns: [],
					}),
				]);

			if (mapelErr) throw mapelErr;
			if (siswaErr) throw siswaErr;

			const countMap = computeSemesterAttendanceCounts({
				siswaList: siswaList || [],
				mapelSessions: mapelSessions || [],
				harianSessions: harianSessions || [],
			});

			return NextResponse.json({
				success: true,
				message: 'Penarikan absensi KBM berhasil dihitung otomatis',
				data: countMap,
				sync_data: countMap,
				date_range: { startDate, endDate },
			});
		}

		// Aksi 2: SIMPAN REKAP PRESENSI RAPOR
		const listToSave = Array.isArray(payload) ? payload : Array.isArray(body.data_absensi) ? body.data_absensi : null;
		if (!listToSave) {
			return NextResponse.json({ error: 'Payload tidak valid' }, { status: 400 });
		}

		// Validasi keanggotaan siswa agar tidak dapat menimpa ketidakhadiran/catatan siswa kelas lain
		const semNumSave = parseInt(semester, 10) || 1;
		const membership = await validateStudentIdsBelongToKelas(supabase, {
			kelasId: kelas_id,
			kelasNama: kelasData.nama_kelas,
			tahunAjaran: tahun_ajaran,
			semester: semNumSave,
			studentIds: listToSave.map((p) => p?.siswa_id),
		});
		if (!membership.valid) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Terdapat siswa yang bukan merupakan anggota rombel ini.' },
				{ status: 403 }
			);
		}

		const rowsToUpsert = listToSave.map((p) => {
			const aVal = Math.max(0, parseInt(p.tanpa_keterangan ?? p.alfa ?? p.alpa ?? 0, 10) || 0);
			const sVal = Math.max(0, parseInt(p.sakit, 10) || 0);
			const iVal = Math.max(0, parseInt(p.izin, 10) || 0);
			const cVal = String(p.catatan_wali_kelas ?? p.catatan ?? '').trim();
			return {
				siswa_id: p.siswa_id,
				kelas_id,
				semester: semNumSave,
				tahun_ajaran,
				sakit: sVal,
				izin: iVal,
				tanpa_keterangan: aVal,
				catatan_wali_kelas: cVal,
				updated_at: new Date().toISOString(),
			};
		});

		if (rowsToUpsert.length === 0) {
			return NextResponse.json({ message: 'Tidak ada data untuk disimpan' });
		}

		const { data, error } = await supabase
			.from('rapor_ketidakhadiran')
			.upsert(rowsToUpsert, {
				onConflict: 'siswa_id,semester,tahun_ajaran',
			})
			.select();

		if (error) throw error;

		return NextResponse.json({
			success: true,
			count: data?.length || rowsToUpsert.length,
			message: 'Rekap ketidakhadiran berhasil disimpan',
		});
	} catch (error) {
		console.error('Error POST rapor_ketidakhadiran:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
