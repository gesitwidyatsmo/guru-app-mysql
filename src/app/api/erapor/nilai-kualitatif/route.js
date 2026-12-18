import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
	extractTingkat,
	checkClassLock,
	getKKTPForMapel,
	fetchSiswaSafe,
	syncEkskulFromKualitatif,
} from '@/utils/erapor';
import {
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyTeacherMapelKelasAccess,
} from '@/lib/eraporAuth';
import { fetchScopedRaporTp, validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';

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

		if (!kelasId || !mapelId) {
			return NextResponse.json({ error: 'kelas_id dan mapel_id wajib disertakan' }, { status: 400 });
		}

		// 1. Ambil detail kelas & mapel
		const [{ data: kelasData, error: kelasErr }, { data: mapelData, error: mapelErr }] = await Promise.all([
			supabase.from('kelas').select('id, nama_kelas').eq('id', kelasId).single(),
			supabase.from('mapel').select('id, mapel, nama_resmi').eq('id', mapelId).single(),
		]);
		if (kelasErr) throw kelasErr;
		if (mapelErr) throw mapelErr;

		// Validasi otorisasi Guru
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

		const tingkat = extractTingkat(kelasData.nama_kelas);

		// 3. Ambil seluruh siswa aktif (urut nomor absen konsisten)
		const { data: siswaList, error: siswaErr } = await fetchSiswaSafe(supabase, {
			kelasNama: kelasData.nama_kelas,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'nomor_absen'],
			orderByAbsen: true,
		});
		if (siswaErr) throw siswaErr;

		// 4. Ambil Tujuan Pembelajaran (TP) untuk mapel dan tingkat ini
		// Untuk Guru/Wali Kelas, batasi ketat hanya TP yang dibuat sendiri oleh guru bersangkutan
		const { data: rawTpList, error: tpErr } = await fetchScopedRaporTp(supabase, {
			selectCols: 'id, kode_tp, deskripsi, tingkat, id_user',
			fallbackSelectCols: 'id, kode_tp, deskripsi, tingkat',
			mapelId,
			tingkat,
			ownerUserId: !PRIVILEGED_ROLES.has(auth.role) ? auth.userId : null,
			orderBy: [{ col: 'created_at', ascending: true }],
		});
		if (tpErr) throw tpErr;

		let tpList = rawTpList || [];
		if (PRIVILEGED_ROLES.has(auth.role) && tpList.length > 0) {
			const tpUserIds = [...new Set(tpList.map((tp) => tp.id_user).filter(Boolean))];
			let userMap = {};
			if (tpUserIds.length > 0) {
				const { data: usersData } = await supabase
					.from('users')
					.select('id_user, nama_lengkap, username')
					.in('id_user', tpUserIds);
				userMap = Object.fromEntries((usersData || []).map((u) => [u.id_user, u]));
			}
			tpList = tpList.map((tp) => ({
				...tp,
				pembuat: tp.id_user ? userMap[tp.id_user] || null : null,
			}));
		}

		const siswaIds = (siswaList || []).map((s) => s.id);
		const tpIds = (tpList || []).map((tp) => tp.id);

		// 5. Ambil nilai TP yang sudah pernah diinput (skala 1-4)
		let existingNilaiTp = [];
		if (siswaIds.length > 0 && tpIds.length > 0 && tahunAjaran) {
			const { data: ntpData } = await supabase
				.from('rapor_nilai_tp')
				.select('*')
				.in('siswa_id', siswaIds)
				.in('tp_id', tpIds)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran);
			existingNilaiTp = ntpData || [];
		}

		// 6. Ambil deskripsi tertinggi dan terendah yang tersimpan
		let existingDeskripsi = [];
		if (siswaIds.length > 0 && tahunAjaran) {
			const { data: descData } = await supabase
				.from('rapor_nilai_kualitatif')
				.select('*')
				.eq('kelas_id', kelasId)
				.eq('mapel_id', mapelId)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran);
			existingDeskripsi = descData || [];
		}

		// 7. Ambil nilai kuantitatif (nilai_akhir rapor)
		const kuantitatifMap = {};
		if (siswaIds.length > 0 && tahunAjaran) {
			const { data: kuantitatifData } = await supabase
				.from('rapor_nilai_kuantitatif')
				.select('siswa_id, nilai_akhir')
				.eq('kelas_id', kelasId)
				.eq('mapel_id', mapelId)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran);

			(kuantitatifData || []).forEach((k) => {
				kuantitatifMap[k.siswa_id] = k.nilai_akhir;
			});
		}

		const { kkm } = await getKKTPForMapel(supabase, {
			mapelId,
			namaKelas: kelasData?.nama_kelas,
			tahunAjaran,
			semester,
		});

		const descMap = {};
		existingDeskripsi.forEach((d) => {
			descMap[d.siswa_id] = {
				deskripsi_tertinggi: d.deskripsi_tertinggi || '',
				deskripsi_terendah: d.deskripsi_terendah || '',
			};
		});

		const tpScoreMap = {};
		existingNilaiTp.forEach((ntp) => {
			if (!tpScoreMap[ntp.siswa_id]) tpScoreMap[ntp.siswa_id] = {};
			tpScoreMap[ntp.siswa_id][ntp.tp_id] = ntp.nilai;
		});

		const studentResults = (siswaList || []).map((s) => ({
			siswa_id: s.id,
			nis: s.nis,
			nisn: s.nisn,
			nama_lengkap: s.nama_lengkap,
			nilai_kuantitatif: kuantitatifMap[s.id] !== undefined ? kuantitatifMap[s.id] : null,
			tp_scores: tpScoreMap[s.id] || {},
			deskripsi_tertinggi: descMap[s.id]?.deskripsi_tertinggi || '',
			deskripsi_terendah: descMap[s.id]?.deskripsi_terendah || '',
		}));

		const lockInfo = await checkClassLock(supabase, { kelasId, tahunAjaran, semester });

		return NextResponse.json(
			{
				kelas: kelasData,
				mapel: mapelData,
				tingkat,
				kkm,
				is_locked: lockInfo.isLocked,
				is_locked_global: lockInfo.isGlobal,
				locked_by_name: lockInfo.lockedByName,
				tujuan_pembelajaran: tpList || [],
				students: studentResults,
			},
			{
				headers: {
					'Cache-Control': 'no-store, no-cache, must-revalidate',
				},
			}
		);
	} catch (error) {
		console.error('Error GET rapor_nilai_kualitatif:', error);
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
		const { kelas_id, mapel_id, semester, tahun_ajaran, payload } = body;

		if (!kelas_id || !mapel_id || !tahun_ajaran || !Array.isArray(payload)) {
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

		const [{ data: kelasData }, { data: mapelData }] = await Promise.all([
			supabase.from('kelas').select('id, nama_kelas').eq('id', kelas_id).maybeSingle(),
			supabase.from('mapel').select('id, mapel, nama_resmi').eq('id', mapel_id).maybeSingle(),
		]);

		if (!kelasData || !mapelData) {
			return NextResponse.json({ error: 'Data kelas atau mapel tidak valid.' }, { status: 400 });
		}

		// Validasi otorisasi Guru (Kepala Sekolah bersifat hanya-baca)
		if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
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

		const tingkat = extractTingkat(kelasData.nama_kelas);
		const semNum = parseInt(semester, 10) || 1;

		// Validasi keanggotaan siswa agar tidak dapat menulis/menghapus rubrik TP siswa kelas lain
		const membership = await validateStudentIdsBelongToKelas(supabase, {
			kelasId: kelas_id,
			kelasNama: kelasData.nama_kelas,
			tahunAjaran: tahun_ajaran,
			semester: semNum,
			studentIds: payload.map((item) => item?.siswa_id),
		});
		if (!membership.valid) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Terdapat siswa yang bukan merupakan anggota rombel ini.' },
				{ status: 403 }
			);
		}

		// Ambil daftar TP sah untuk (mapel_id, tingkat) agar tidak dapat memodifikasi TP mapel/tingkat lain
		// Untuk Guru/Wali Kelas, batasi ketat hanya TP yang dibuat sendiri oleh guru bersangkutan
		const { data: validTpList, error: validTpErr } = await fetchScopedRaporTp(supabase, {
			selectCols: 'id, id_user',
			fallbackSelectCols: 'id',
			mapelId: mapel_id,
			tingkat,
			ownerUserId: !EDIT_PRIVILEGED_ROLES.has(auth.role) ? auth.userId : null,
		});
		if (validTpErr) throw validTpErr;
		const validTpIds = (validTpList || []).map((t) => String(t.id));
		const validTpSet = new Set(validTpIds);

		// Bersihkan skor TP siswa yang dikosongkan (baik kosong total maupun kosong sebagian pada 1+ TP)
		const payloadSiswaIds = [...new Set(payload.map((item) => item?.siswa_id).filter(Boolean))];
		if (payloadSiswaIds.length > 0 && validTpIds.length > 0) {
			const { data: existingTpRows } = await supabase
				.from('rapor_nilai_tp')
				.select('id, siswa_id, tp_id')
				.in('siswa_id', payloadSiswaIds)
				.in('tp_id', validTpIds)
				.eq('semester', semNum)
				.eq('tahun_ajaran', tahun_ajaran);

			const keptPairs = new Set();
			payload.forEach((item) => {
				const sid = String(item?.siswa_id || '');
				Object.entries(item?.tp_scores || {}).forEach(([tp_id, score]) => {
					const tid = String(tp_id);
					const parsed = parseInt(score, 10);
					if (validTpSet.has(tid) && score !== '' && score !== null && !Number.isNaN(parsed) && parsed >= 1 && parsed <= 4) {
						keptPairs.add(`${sid}::${tid}`);
					}
				});
			});

			const staleTpRowIds = (existingTpRows || [])
				.filter((row) => !keptPairs.has(`${String(row.siswa_id)}::${String(row.tp_id)}`))
				.map((row) => row.id);

			if (staleTpRowIds.length > 0) {
				await supabase.from('rapor_nilai_tp').delete().in('id', staleTpRowIds);
			}
		}

		// Selalu hapus baris deskripsi yang dikosongkan meskipun skor TP siswa belum kosong
		const emptyDescIds = payload
			.filter((item) => !String(item.deskripsi_tertinggi || '').trim() && !String(item.deskripsi_terendah || '').trim())
			.map((item) => item.siswa_id)
			.filter(Boolean);

		if (emptyDescIds.length > 0) {
			await supabase
				.from('rapor_nilai_kualitatif')
				.delete()
				.eq('kelas_id', kelas_id)
				.eq('mapel_id', mapel_id)
				.eq('semester', semNum)
				.eq('tahun_ajaran', tahun_ajaran)
				.in('siswa_id', emptyDescIds);
		}

		const rowsTp = [];
		const rowsKualitatif = [];

		payload.forEach((item) => {
			const { siswa_id, tp_scores = {}, deskripsi_tertinggi, deskripsi_terendah } = item;

			Object.entries(tp_scores).forEach(([tp_id, score]) => {
				const parsed = parseInt(score, 10);
				if (validTpSet.has(String(tp_id)) && score !== '' && score !== null && !Number.isNaN(parsed) && parsed >= 1 && parsed <= 4) {
					rowsTp.push({
						siswa_id,
						tp_id,
						semester: semNum,
						tahun_ajaran,
						nilai: parsed,
						updated_at: new Date().toISOString(),
					});
				}
			});

			const cleanTertinggi = String(deskripsi_tertinggi || '').trim();
			const cleanTerendah = String(deskripsi_terendah || '').trim();
			if (cleanTertinggi || cleanTerendah) {
				rowsKualitatif.push({
					siswa_id,
					kelas_id,
					mapel_id,
					semester: semNum,
					tahun_ajaran,
					deskripsi_tertinggi: cleanTertinggi,
					deskripsi_terendah: cleanTerendah,
					updated_at: new Date().toISOString(),
				});
			}
		});

		if (rowsTp.length > 0) {
			const { error: errTp } = await supabase.from('rapor_nilai_tp').upsert(rowsTp, {
				onConflict: 'siswa_id,tp_id,semester,tahun_ajaran',
			});
			if (errTp) throw errTp;
		}

		if (rowsKualitatif.length > 0) {
			const { error: errKual } = await supabase.from('rapor_nilai_kualitatif').upsert(rowsKualitatif, {
				onConflict: 'siswa_id,mapel_id,kelas_id,semester,tahun_ajaran',
			});
			if (errKual) throw errKual;
		}

		// Sinkronkan narasi ke tabel rapor_ekstrakurikuler menggunakan kolom resmi nama_ekskul
		await syncEkskulFromKualitatif(supabase, {
			kelasId: kelas_id,
			mapelId: mapel_id,
			semester: semNum,
			tahunAjaran: tahun_ajaran,
			items: payload,
		});

		return NextResponse.json({
			success: true,
			message: 'Capaian kompetensi kualitatif berhasil disimpan',
		});
	} catch (error) {
		console.error('Error POST rapor_nilai_kualitatif:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
