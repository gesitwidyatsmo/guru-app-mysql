import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { checkClassLock, getKKTPForMapel, fetchSiswaSafe } from '@/utils/erapor';
import { persistKuantitatifGrades, validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';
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
		const semester = parseInt(searchParams.get('semester') || '1', 10);
		const tahunAjaran = searchParams.get('tahun_ajaran');

		if (!kelasId) {
			return NextResponse.json({ error: 'kelas_id wajib disertakan' }, { status: 400 });
		}

		// Ambil data detail kelas untuk nama_kelas
		const { data: kelasData, error: kelasErr } = await supabase
			.from('kelas')
			.select('id, nama_kelas')
			.eq('id', kelasId)
			.single();

		if (kelasErr) throw kelasErr;

		// Validasi hak ajar di kelas & mapel ini
		if (!PRIVILEGED_ROLES.has(auth.role)) {
			if (!mapelId) {
				return NextResponse.json({ error: 'mapel_id wajib disertakan' }, { status: 400 });
			}
			const { data: mapelData } = await supabase
				.from('mapel')
				.select('id, mapel, nama_resmi')
				.eq('id', mapelId)
				.maybeSingle();

			if (!mapelData) {
				return NextResponse.json({ error: 'Data mata pelajaran tidak valid.' }, { status: 400 });
			}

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
		}

		// Ambil seluruh siswa aktif di kelas tersebut (urut nomor absen konsisten)
		const { data: siswaList, error: siswaErr } = await fetchSiswaSafe(supabase, {
			kelasNama: kelasData.nama_kelas,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'jenis_kelamin', 'nomor_absen'],
			orderByAbsen: true,
		});

		if (siswaErr) throw siswaErr;

		let existingGrades = [];
		let existingKualitatif = [];
		if (mapelId && tahunAjaran) {
			const [gradesRes, kualRes] = await Promise.all([
				supabase
					.from('rapor_nilai_kuantitatif')
					.select('*')
					.eq('kelas_id', kelasId)
					.eq('mapel_id', mapelId)
					.eq('semester', semester)
					.eq('tahun_ajaran', tahunAjaran),
				supabase
					.from('rapor_nilai_kualitatif')
					.select('*')
					.eq('kelas_id', kelasId)
					.eq('mapel_id', mapelId)
					.eq('semester', semester)
					.eq('tahun_ajaran', tahunAjaran),
			]);

			if (gradesRes.error) throw gradesRes.error;
			existingGrades = gradesRes.data || [];
			existingKualitatif = kualRes.data || [];
		}

		const { kkm, kkmSource } = await getKKTPForMapel(supabase, {
			mapelId,
			namaKelas: kelasData?.nama_kelas,
			tahunAjaran,
			semester,
		});

		const gradeMap = {};
		existingGrades.forEach((g) => {
			gradeMap[g.siswa_id] = {
				id: g.id,
				nilai_akhir: g.nilai_akhir,
			};
		});

		const kualMap = {};
		existingKualitatif.forEach((k) => {
			kualMap[k.siswa_id] = k.deskripsi_tertinggi || '';
		});

		const result = (siswaList || []).map((s) => ({
			siswa_id: s.id,
			nis: s.nis,
			nisn: s.nisn,
			nama_lengkap: s.nama_lengkap,
			jenis_kelamin: s.jenis_kelamin,
			nilai_akhir: gradeMap[s.id]?.nilai_akhir ?? '',
			deskripsi: kualMap[s.id] || '',
			record_id: gradeMap[s.id]?.id ?? null,
		}));

		const lockInfo = await checkClassLock(supabase, { kelasId, tahunAjaran, semester });

		return NextResponse.json({
			kelas: kelasData,
			semester,
			tahun_ajaran: tahunAjaran,
			kkm,
			kkm_source: kkmSource,
			is_locked: lockInfo.isLocked,
			is_locked_global: lockInfo.isGlobal,
			locked_by_name: lockInfo.lockedByName,
			students: result,
		});
	} catch (error) {
		console.error('Error GET rapor_nilai_kuantitatif:', error);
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
		const { kelas_id, mapel_id, semester, tahun_ajaran, grades } = body;

		if (!kelas_id || !mapel_id || !tahun_ajaran || !Array.isArray(grades)) {
			return NextResponse.json({ error: 'Data payload tidak lengkap' }, { status: 400 });
		}

		// Cek apakah rombel terkunci
		const lockInfo = await checkClassLock(supabase, {
			kelasId: kelas_id,
			tahunAjaran: tahun_ajaran,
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
				supabase.from('kelas').select('id, nama_kelas').eq('id', kelas_id).maybeSingle(),
				supabase.from('mapel').select('id, mapel, nama_resmi').eq('id', mapel_id).maybeSingle(),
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
				tahunAjar: tahun_ajaran,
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
		const membership = await validateStudentIdsBelongToKelas(supabase, {
			kelasId: kelas_id,
			tahunAjaran: tahun_ajaran,
			semester,
			studentIds: grades.map((g) => g?.siswa_id),
		});
		if (!membership.valid) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Terdapat siswa yang bukan merupakan anggota rombel ini.' },
				{ status: 403 }
			);
		}

		const { upsertedCount } = await persistKuantitatifGrades(supabase, {
			kelasId: kelas_id,
			mapelId: mapel_id,
			semester,
			tahunAjaran: tahun_ajaran,
			grades,
		});

		return NextResponse.json({
			success: true,
			count: upsertedCount,
			message: upsertedCount > 0 ? 'Nilai kuantitatif berhasil disimpan' : 'Seluruh nilai berhasil dikosongkan',
		});
	} catch (error) {
		console.error('Error POST rapor_nilai_kuantitatif:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
