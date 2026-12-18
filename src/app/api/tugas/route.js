import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { clampScore, isValidScore } from '@/lib/penilaianUtils';
import { syncTaskStudentGradesBatch, verifyGuruTaskPermission } from '@/lib/penilaianClient';
import {
	ACADEMIC_ROLES,
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyWaliKelasByNameAccess,
} from '@/lib/eraporAuth';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

function generateId() {
	return 'TGS-' + Math.random().toString(36).substring(2, 11);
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
		const { judul, mapel, kelas, tanggal, nilai, tahun_ajar, semester, type, deskripsi } = body;

		if (!judul || !mapel || !kelas || !tanggal) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		if (!EDIT_PRIVILEGED_ROLES.has(role)) {
			const isAllowed = await verifyGuruTaskPermission(db, userId, kelas, mapel);
			if (!isAllowed) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda di luar yurisdiksi kelas ini.' }, { status: 403 });
			}
		}

		const tugasId = generateId();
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
		});

		if (tugasError) throw tugasError;

		// 2. Format students and insert to nilai_siswa (hanya siswa aktif di kelas target; nilai 0 tetap sah)
		const data_nilai = [];
		if (nilai && Array.isArray(nilai)) {
			const validItems = nilai.filter((n) => isValidScore(n.nilai));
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
						data_nilai.push({
							tugas_id: tugasId,
							siswa_id: item.siswa_id,
							nama_siswa: activeSiswaMap.get(item.siswa_id),
							nilai: clampScore(Number(item.nilai), 0, 100),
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
			{ status: 201 },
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

		const { role, userId, userName } = auth;
		const { searchParams } = new URL(req.url);
		const kelas = searchParams.get('kelas');
		const mapel = searchParams.get('mapel');
		const tugasId = searchParams.get('tugasId');
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');

		let query = db.from('nilai_siswa').select(`
			id,
			tugas_id,
			siswa_id,
			nama_siswa,
			nilai,
			nilai_tugas!inner (
				guru_id,
				kategori,
				type,
				deskripsi,
				kelas,
				mapel,
				tanggal,
				tahun_ajar,
				semester
			)
		`);

		if (tugasId) query = query.eq('tugas_id', tugasId);
		if (kelas) query = query.eq('nilai_tugas.kelas', kelas);
		if (mapel) query = query.eq('nilai_tugas.mapel', mapel);
		if (tahunAjar) query = query.eq('nilai_tugas.tahun_ajar', tahunAjar);
		if (semester) query = query.eq('nilai_tugas.semester', parseInt(semester, 10));
		
		if (!PRIVILEGED_ROLES.has(role) && userId) {
			let isClassMapelAuthorized = false;
			if (kelas && mapel) {
				isClassMapelAuthorized = await verifyGuruTaskPermission(db, userId, kelas, mapel);
				if (!isClassMapelAuthorized) {
					isClassMapelAuthorized = await verifyWaliKelasByNameAccess(db, {
						userId,
						role,
						userName,
						kelasNama: kelas,
					});
				}
			}
			if (!isClassMapelAuthorized) {
				query = query.eq('nilai_tugas.guru_id', userId);
			}
		}

		const { data: rawData, error } = await query;
		if (error) throw error;

		const formattedTugas = (rawData || []).map(row => ({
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

		const { role, userId } = auth;
		const body = await req.json();
		const { tugasId, judul, kelas, mapel, tanggal, nilai } = body;

		if (!tugasId || !judul || !kelas || !mapel || !tanggal) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		const { data: existingTugas, error: fetchError } = await db
			.from('nilai_tugas')
			.select('guru_id, kelas, mapel')
			.eq('tugas_id', tugasId)
			.single();

		if (fetchError || !existingTugas) {
			return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
		}

		if (!EDIT_PRIVILEGED_ROLES.has(role)) {
			if (existingTugas.guru_id && existingTugas.guru_id !== userId) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda mencoba menyunting Tugas buatan kolega.' }, { status: 403 });
			}
			
			const isAllowed = await verifyGuruTaskPermission(db, userId, existingTugas.kelas, existingTugas.mapel);
			if (!isAllowed) {
				return NextResponse.json({ error: 'Akses Ditolak: Modifikasi tugas di luar yurisdiksi kelas ini dilarang.' }, { status: 403 });
			}
		}

		const updates = { kategori: judul, tanggal: tanggal };
		const { error: updateError } = await db.from('nilai_tugas').update(updates).eq('tugas_id', tugasId);
		if (updateError) throw updateError;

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
					const hasValidScore = isValidScore(item.nilai);
					const meta = studentMetaMap.get(String(item.siswa_id));
					return {
						siswa_id: item.siswa_id,
						nama_siswa: meta?.nama_lengkap || item.nama_siswa || 'Siswa',
						status: meta?.status || 'Aktif',
						isValid: hasValidScore,
						nilai: hasValidScore ? clampScore(Number(item.nilai), 0, 100) : null,
						jumlah_benar: null,
					};
				});

			const { updatedCount, insertedCount } = await syncTaskStudentGradesBatch(db, { tugasId, entries });

			return NextResponse.json({
				success: true,
				message: 'Nilai berhasil diperbarui',
				updated: updatedCount,
				inserted: insertedCount,
				total: updatedCount + insertedCount,
			}, { status: 200 });
		}

		return NextResponse.json({ success: true, message: 'Nilai berhasil diperbarui' }, { status: 200 });
	} catch (error) {
		console.error('❌ Error updating tugas:', error);
		return NextResponse.json({ error: 'Gagal memperbarui nilai', details: error.message }, { status: 500 });
	}
}

export async function DELETE(req) {
	try {
		const supabase = await createClient();
		const db = supabaseAdmin || supabase;
		const auth = await getERaporAuth(req, db);
		const authErr = requireERaporWriteAccess(auth, ACADEMIC_ROLES);
		if (authErr) return authErr;

		const { role, userId } = auth;
		const { searchParams } = new URL(req.url);
		const tugasId = searchParams.get('tugasId');

		if (!tugasId) return NextResponse.json({ error: 'tugasId tidak ditemukan' }, { status: 400 });

		const { data: existingTugas, error: fetchError } = await db
			.from('nilai_tugas')
			.select('guru_id, kelas, mapel')
			.eq('tugas_id', tugasId)
			.single();

		if (fetchError || !existingTugas) {
			return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
		}

		if (!EDIT_PRIVILEGED_ROLES.has(role)) {
			if (existingTugas.guru_id && existingTugas.guru_id !== userId) {
				return NextResponse.json({ error: 'Akses Ditolak: Dilarang menghapus riwayat penilaian kepunyaan rekan Guru Anda.' }, { status: 403 });
			}
			
			const isAllowed = await verifyGuruTaskPermission(db, userId, existingTugas.kelas, existingTugas.mapel);
			if (!isAllowed) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda tidak berhak menghapus tugas dari kelas eksternal.' }, { status: 403 });
			}
		}

		const { error: deleteError } = await db.from('nilai_tugas').delete().eq('tugas_id', tugasId);
		if (deleteError) throw deleteError;

		return NextResponse.json({ success: true, message: 'Tugas berhasil dihapus' }, { status: 200 });
	} catch (error) {
		console.error('❌ Error deleting tugas:', error);
		return NextResponse.json({ error: 'Gagal menghapus tugas', details: error.message }, { status: 500 });
	}
}
