import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getTodayDateString } from '@/lib/dateUtils';
import { clampScore } from '@/lib/penilaianUtils';

export async function POST(request) {
	try {
		const role = request.headers.get('x-user-role');
		const userId = request.headers.get('x-user-id');
		const userName = decodeURIComponent(request.headers.get('x-user-name') || '');

		if (role !== 'Guru' && role !== 'Admin' && role !== 'Kurikulum') {
			return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
		}

		const body = await request.json();
		const { id_pengumpulan, pin, siswa_id: bodySiswaId, nilai, kelas: bodyKelas, nama_siswa: bodyNamaSiswa } = body;

		if (!id_pengumpulan || !pin) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		let numericNilai = null;
		if (nilai !== '' && nilai !== null && nilai !== undefined) {
			const parsed = Number(nilai);
			if (Number.isNaN(parsed)) {
				return NextResponse.json({ error: 'Nilai harus berupa angka yang valid' }, { status: 400 });
			}
			numericNilai = clampScore(parsed);
		}

		const supabase = await createClient();

		const normalizedPin = String(pin).trim().toUpperCase();

		// Validasi tugas_online & kepemilikan untuk role Guru
		const { data: taskRow, error: taskError } = await supabaseAdmin
			.from('tugas_online')
			.select('*')
			.eq('pin', normalizedPin)
			.single();

		if (taskError || !taskRow) {
			return NextResponse.json({ error: 'Tugas online tidak ditemukan' }, { status: 404 });
		}

		if (role === 'Guru') {
			let ownerGuruId = taskRow.created_by && taskRow.created_by.startsWith('UID-') ? taskRow.created_by : null;
			if (!ownerGuruId && taskRow.created_by) {
				const { data: ownerUser } = await supabaseAdmin
					.from('users')
					.select('id_user')
					.eq('nama_lengkap', taskRow.created_by)
					.maybeSingle();
				ownerGuruId = ownerUser?.id_user || null;
			}
			const isOwner =
				!taskRow.created_by ||
				taskRow.created_by === userId ||
				taskRow.created_by === userName ||
				(ownerGuruId && ownerGuruId === userId);
			if (!isOwner) {
				return NextResponse.json({ error: 'Forbidden: Anda bukan pemilik tugas online ini' }, { status: 403 });
			}
		}

		// 1. Update nilai di tabel pengumpulan_tugas (wajib cocok dengan PIN tugas agar tidak terjadi IDOR lintas tugas)
		const { data: updatedSubmission, error: updatePengumpulanError } = await supabaseAdmin
			.from('pengumpulan_tugas')
			.update({ nilai: numericNilai })
			.eq('id', id_pengumpulan)
			.eq('pin', normalizedPin)
			.select('id, siswa_id, nama_siswa, kelas')
			.maybeSingle();

		if (updatePengumpulanError) throw updatePengumpulanError;
		if (!updatedSubmission) {
			return NextResponse.json(
				{ error: 'Data pengumpulan tidak ditemukan atau tidak cocok dengan PIN tugas ini.' },
				{ status: 404 }
			);
		}

		// 2. Resolve siswa_id, nama_siswa, kelas secara authoritative dari baris pengumpulan_tugas
		const siswaId = updatedSubmission.siswa_id || bodySiswaId || null;
		const namaSiswa = updatedSubmission.nama_siswa || bodyNamaSiswa || null;
		const kelas = updatedSubmission.kelas || bodyKelas || null;

		// Opsi A: Satu header per kelas — TGS-ONLINE-{PIN}-{KELAS}
		const kelasKey = (kelas && kelas !== '-') ? kelas : 'UMUM';
		const tugasId = `TGS-ONLINE-${normalizedPin}-${kelasKey}`;

		// 3. Sinkronisasi ke nilai_tugas + nilai_siswa
		if (numericNilai !== null) {
			if (!taskError && taskRow) {
				let parsedTaskSoal = null;
				try {
					parsedTaskSoal = typeof taskRow?.soal === 'string' ? JSON.parse(taskRow?.soal) : taskRow?.soal;
				} catch(e) {}

				const taskMapel = taskRow.mapel || '-';
				const taskJudul = taskRow.judul || `Tugas ${pin}`;
				const taskKategori = parsedTaskSoal?.kategori || 'Formatif';
				const taskType = parsedTaskSoal?.type || 'Tugas Online';

				// Resolve guru_id
				let trueGuruId = null;
				if (taskRow?.created_by) {
					if (taskRow.created_by.startsWith('UID-')) {
						trueGuruId = taskRow.created_by;
					} else {
						const { data: guruData } = await supabaseAdmin
							.from('users')
							.select('id_user')
							.eq('nama_lengkap', taskRow.created_by)
							.single();
						if (guruData) trueGuruId = guruData.id_user;
					}
				}

				// Resolve periode aktif
				let targetTA = body.tahun_ajar || null;
				let targetSem = body.semester ? parseInt(body.semester) : null;
				if (!targetTA || !targetSem) {
					const { data: taRow } = await supabaseAdmin.from('tahun_ajar').select('nama, semester').eq('is_aktif', true).single();
					if (taRow) {
						targetTA = targetTA || taRow.nama;
						targetSem = targetSem || taRow.semester;
					}
				}
				targetTA = targetTA || '2026/2027';
				targetSem = targetSem || 1;

				// Insert Header (nilai_tugas) — satu per kelas, jangan timpa tanggal jika sudah ada
				const { error: headerError } = await supabaseAdmin.from('nilai_tugas').upsert({
					tugas_id: tugasId,
					guru_id: trueGuruId,
					kategori: taskKategori,
					type: taskType,
					deskripsi: taskJudul,
					kelas: kelasKey,
					mapel: taskMapel,
					tanggal: getTodayDateString(),
					tahun_ajar: targetTA,
					semester: targetSem
				}, {
					onConflict: 'tugas_id',
					ignoreDuplicates: true
				});

				if (headerError) {
					console.error('[Auto-Sync] Gagal sinkron header nilai_tugas:', headerError);
				} else if (siswaId) {
					const { data: siswaStatusRow } = await supabaseAdmin
						.from('siswa')
						.select('id, status')
						.eq('id', siswaId)
						.maybeSingle();
					if (siswaStatusRow && siswaStatusRow.status && siswaStatusRow.status !== 'Aktif') {
						console.warn(`[Auto-Sync] Siswa ${siswaId} berstatus ${siswaStatusRow.status}; sinkronisasi nilai_siswa dilewati.`);
					} else {
						// Upsert Student Score (nilai_siswa)
						const { error: detailError } = await supabaseAdmin.from('nilai_siswa').upsert({
							tugas_id: tugasId,
							siswa_id: siswaId,
							nama_siswa: namaSiswa,
							nilai: numericNilai
						}, {
							onConflict: 'tugas_id, siswa_id'
						});
						if (detailError) console.error('[Auto-Sync] Gagal sinkron detail nilai_siswa:', detailError);
					}
				}
			}
		} else if (numericNilai === null && siswaId) {
			// Nilai dihapus (di-clear) — hapus baris dari nilai_siswa
			await supabaseAdmin.from('nilai_siswa').delete().match({
				tugas_id: tugasId,
				siswa_id: siswaId
			});
		}

		return NextResponse.json({ success: true, message: 'Nilai berhasil disimpan' });
	} catch (error) {
		console.error('API Nilai Error:', error);
		return NextResponse.json({ error: 'Gagal menyimpan nilai' }, { status: 500 });
	}
}
