import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { verifyGeofence } from '@/lib/geofenceServer';
import { getTimeWIB, calculateDurationMinutes, determineKBMStatus, resolveJamMulaiPresensi } from '@/lib/kbmRealtimeUtils';
import { findConflictingSession, checkJamOverlap, normalizeJamKe } from '@/lib/absensiUtils';
import { autoResolveFreedDrafts } from '@/lib/kbmConflictAutoResolver';

export const dynamic = 'force-dynamic';

function generateId() {
	return Math.random().toString(36).substring(2, 11);
}

/** Ambil tahun_ajar & semester aktif dari DB server-side. */
async function getTAAktif(supabase) {
	const { data, error } = await supabase
		.from('tahun_ajar')
		.select('nama, semester')
		.eq('is_aktif', true)
		.single();
	if (error || !data) throw new Error('Tahun ajar aktif tidak ditemukan. Hubungi Admin untuk mengaktifkan tahun ajar.');
	return { nama: data.nama, semester: data.semester };
}

// GET JURNAL
export async function GET(req) {
	try {
		const role = req.headers.get('x-user-role');
		const userId = req.headers.get('x-user-id');

		const { searchParams } = new URL(req.url);
		const kelas = searchParams.get('kelas');
		const mapel = searchParams.get('mapel');
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');
		const tanggalParam = searchParams.get('tanggal');
		const checkConflict = searchParams.get('check_conflict') === 'true';

		const supabase = await createClient();

		// Mode Cek Konflik Jam Pelajaran (Tingkat Kelas - Opsi 1)
		if (checkConflict && kelas && tanggalParam) {
			const { data: conflictJournals, error: conflictErr } = await supabase
				.from('jurnal')
				.select('id, jam_ke, mapel, guru_id, status_kehadiran, status_verifikasi, users!jurnal_guru_id_fkey(nama_lengkap, username)')
				.eq('kelas', kelas)
				.eq('tanggal', tanggalParam);

			if (conflictErr) throw conflictErr;
			// Hanya jurnal aktif/disetujui yang menjadi acuan bentrok (abaikan draft antrean)
			const activeConflictJournals = (conflictJournals || []).filter(
				(j) => j.status_verifikasi !== 'draft_bentrok' && j.status_kehadiran !== 'Draft Bentrok'
			);
			return NextResponse.json(activeConflictJournals, {
				status: 200,
				headers: { 'x-server-time': new Date().toISOString() },
			});
		}

		let query = supabase
			.from('jurnal')
			.select('*, users!jurnal_guru_id_fkey(nama_lengkap, username)')
			.order('tanggal', { ascending: false });

		// 1. Filter Isolasi Hak Akses (Guru hanya melihat miliknya)
		if (role === 'Guru' && userId) {
			query = query.eq('guru_id', userId);
		}

		// 2. Filter dari Parameter URL
		if (kelas) query = query.eq('kelas', kelas);
		if (mapel) query = query.eq('mapel', mapel);
		// 3. Filter Periode Akademik
		if (tahunAjar) query = query.eq('tahun_ajar', tahunAjar);
		if (semester) query = query.eq('semester', parseInt(semester));

		const { data, error } = await query;
		if (error) throw error;

		// Periksa status keterbebasan slot untuk jurnal yang masih berstatus draft_bentrok (batch lookup)
		const isDraftBentrok = (j) =>
			j.status_verifikasi === 'draft_bentrok' || String(j.status_kehadiran || '').toLowerCase().includes('draft bentrok');

		const draftRows = (data || []).filter(isDraftBentrok);
		const peersByKey = new Map();

		if (draftRows.length > 0) {
			const draftKelas = [...new Set(draftRows.map((d) => d.kelas).filter(Boolean))];
			const draftTanggal = [...new Set(draftRows.map((d) => d.tanggal).filter(Boolean))];
			const draftKeys = new Set(draftRows.map((d) => `${d.kelas}|${d.tanggal}`));

			if (draftKelas.length > 0 && draftTanggal.length > 0) {
				const { data: candidatePeers } = await supabase
					.from('jurnal')
					.select('id, kelas, tanggal, jam_ke, mapel, guru_id, status_verifikasi, status_kehadiran, users!jurnal_guru_id_fkey(nama_lengkap)')
					.in('kelas', draftKelas)
					.in('tanggal', draftTanggal);

				for (const peer of candidatePeers || []) {
					const key = `${peer.kelas}|${peer.tanggal}`;
					if (!draftKeys.has(key) || isDraftBentrok(peer)) continue;
					if (!peersByKey.has(key)) peersByKey.set(key, []);
					peersByKey.get(key).push(peer);
				}
			}
		}

		const enrichedData = (data || []).map((j) => {
			if (isDraftBentrok(j)) {
				const activeJournals = (peersByKey.get(`${j.kelas}|${j.tanggal}`) || []).filter((cj) => cj.id !== j.id);
				const overlap = activeJournals.find((cj) => checkJamOverlap(cj.jam_ke, j.jam_ke).isOverlap);
				return {
					...j,
					slot_is_free: !overlap,
					active_overlap: overlap || null,
				};
			}
			return j;
		});

		return NextResponse.json(enrichedData, {
			status: 200,
			headers: {
				'x-server-time': new Date().toISOString(),
				'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
			},
		});
	} catch (error) {
		console.error('❌ Error GET jurnal:', error);
		return NextResponse.json({ error: 'Gagal ambil data' }, { status: 500 });
	}
}

// POST JURNAL BARU
export async function POST(req) {
	try {
		const role = req.headers.get('x-user-role');
		if (role === 'Kepala Sekolah' || role === 'Bendahara') {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Kepala Sekolah dan Bendahara hanya memiliki hak akses pantau (read-only).' },
				{ status: 403 }
			);
		}

		const userId = req.headers.get('x-user-id');
		const body = await req.json();
		const {
			tanggal,
			jam_ke,
			pertemuan_ke,
			kelas,
			mapel,
			metode,
			materi,
			kegiatan,
			hambatan,
			solusi,
			tuntas,
			tahun_ajar,
			semester,
			user_lat,
			user_lng,
		} = body;

		const supabase = await createClient();

		const isTugasLuar =
			body.is_tugas_luar === true ||
			body.tipe_agenda === 'tugas_luar' ||
			String(body.status_kehadiran || '').toLowerCase().includes('tugas luar') ||
			String(body.kegiatan || '').toLowerCase().includes('[tugas luar') ||
			String(body.materi || '').toLowerCase().includes('[tugas luar');

		const isKegiatanSekolah =
			body.is_kegiatan_sekolah === true ||
			body.tipe_agenda === 'kegiatan_sekolah' ||
			String(body.status_kehadiran || '').toLowerCase().includes('kegiatan sekolah') ||
			String(body.status_kehadiran || '').toLowerCase().includes('hari santri') ||
			String(body.kegiatan || '').toLowerCase().includes('[kegiatan sekolah') ||
			String(body.materi || '').toLowerCase().includes('[kegiatan sekolah');

		// Verifikasi Geofence jika diaktifkan oleh Admin (Kecualikan jika Guru Tugas Luar, Kegiatan Sekolah, Admin, atau Memiliki Dispensasi GPS)
		const geoCheck = await verifyGeofence({
			supabase,
			userLat: user_lat,
			userLng: user_lng,
			userAccuracy: body.user_accuracy,
			moduleName: 'jurnal',
			role,
			isTugasLuar,
			isKegiatanSekolah,
			userId,
		});

		if (!geoCheck.allowed) {
			return NextResponse.json(
				{ error: geoCheck.error },
				{ status: geoCheck.status || 403 }
			);
		}

		// Prioritaskan ID Jurnal: Jika body menyertakan id dan data sudah ada di database, alihkan ke update
		if (body.id) {
			const { data: existingJournal } = await supabase.from('jurnal').select('id').eq('id', body.id).maybeSingle();
			if (existingJournal) {
				return await executeUpdateJurnal(supabase, body, userId, role);
			}
		}

		// Validasi Bentrok Jam Mengajar (Tingkat Kelas - Opsi 1)
		const normJamKe = normalizeJamKe(jam_ke);
		let isDraftConflict = false;
		let conflictRefId = null;

		if (tanggal && kelas && normJamKe) {
			const { data: existingJournals } = await supabase
				.from('jurnal')
				.select('id, jam_ke, mapel, guru_id, status_kehadiran, status_verifikasi, users!jurnal_guru_id_fkey(nama_lengkap)')
				.eq('kelas', kelas)
				.eq('tanggal', tanggal);

			// Hanya periksa terhadap jurnal aktif (bukan draft antrean)
			const activeJournals = (existingJournals || []).filter(
				(j) => j.status_verifikasi !== 'draft_bentrok' && j.status_kehadiran !== 'Draft Bentrok'
			);

			const conflict = findConflictingSession(activeJournals, normJamKe);
			if (conflict) {
				const guruExisting = conflict.session.users?.nama_lengkap || 'Guru lain';
				const mapelExisting = conflict.session.mapel || 'Mapel lain';
				const conflictDetail = conflict.conflicts?.length > 0 ? ` (Jam ke-${conflict.conflicts.join(', ')})` : '';

				if (body.save_as_draft === true) {
					isDraftConflict = true;
					conflictRefId = conflict.session.id;
				} else {
					return NextResponse.json(
						{
							error: `Konflik Jam Mengajar: Jam ke-${normJamKe} bertabrakan dengan jurnal ${mapelExisting} oleh ${guruExisting} (Jam ${conflict.session.jam_ke})${conflictDetail} pada kelas ${kelas} tanggal ${tanggal}. Satu kelas tidak boleh memiliki kegiatan KBM ganda di jam yang sama.`,
							conflict: {
								existingJamKe: conflict.session.jam_ke,
								conflicts: conflict.conflicts,
								existingMapel: mapelExisting,
								existingGuru: guruExisting,
								existingId: conflict.session.id,
							},
							can_save_as_draft: true,
						},
						{ status: 409 }
					);
				}
			}
		}

		const id = generateId();

		// Gunakan tahun ajar dari body; jika tidak ada, ambil yang aktif dari DB
		const taAktif = (!tahun_ajar || !semester) ? await getTAAktif(supabase) : null;

		// Otomatis sinkronisasi kehadiran KBM real-time dari absensi siswa
		let finalJamMulai = body.jam_mulai || null;
		let finalSesiAbsensiId = body.sesi_absensi_id || null;
		const nowWib = getTimeWIB(new Date());
		let finalJamSelesai = body.jam_selesai || nowWib;

		if (!finalJamMulai && tanggal && kelas && mapel) {
			try {
				let absensiQuery = supabase
					.from('absensi_mapel')
					.select('sesi_id, created_at, jam_ke, waktu_absen')
					.eq('kelas', kelas)
					.eq('mapel', mapel)
					.eq('tanggal', tanggal);
				if (userId) absensiQuery = absensiQuery.eq('guru_id', userId);
				let { data: matchedSessions, error: qErr } = await absensiQuery.order('created_at', { ascending: false });

				if (qErr && (qErr.code === 'PGRST204' || qErr.code === '42703' || String(qErr.message || '').includes('waktu_absen'))) {
					// Fallback jika waktu_absen belum dimigrasi di database
					let fallbackQuery = supabase
						.from('absensi_mapel')
						.select('sesi_id, created_at, jam_ke')
						.eq('kelas', kelas)
						.eq('mapel', mapel)
						.eq('tanggal', tanggal);
					if (userId) fallbackQuery = fallbackQuery.eq('guru_id', userId);
					const fallbackRes = await fallbackQuery.order('created_at', { ascending: false });
					matchedSessions = fallbackRes.data;
				}

				if (matchedSessions && matchedSessions.length > 0) {
					let chosen = null;
					if (jam_ke) {
						chosen = matchedSessions.find((s) => String(s.jam_ke).trim() === String(jam_ke).trim());
						if (!chosen) {
							chosen = matchedSessions.find((s) => checkJamOverlap(s.jam_ke, jam_ke).isOverlap);
						}
					} else {
						chosen = matchedSessions[0];
					}

					if (chosen) {
						finalJamMulai = resolveJamMulaiPresensi(chosen);
						finalSesiAbsensiId = chosen.sesi_id;
					}
				}
			} catch (errAbs) {
				console.warn('Gagal lookup absensi_mapel:', errAbs);
			}
		}

		const finalDurasi = calculateDurationMinutes(finalJamMulai, finalJamSelesai);
		const computedStatus = isKegiatanSekolah
			? 'Kegiatan Sekolah'
			: isTugasLuar
			? 'Tugas Luar'
			: determineKBMStatus({
					jamMulai: finalJamMulai,
					jamSelesai: finalJamSelesai,
					durasiMenit: finalDurasi,
					tanggal,
					jamKe: jam_ke,
			  });
		const finalStatus = isDraftConflict
			? 'Draft Bentrok'
			: isKegiatanSekolah
			? 'Kegiatan Sekolah'
			: isTugasLuar
			? 'Tugas Luar'
			: (body.status_kehadiran && body.status_kehadiran !== 'Normal')
			? body.status_kehadiran
			: computedStatus;

		let finalKegiatan = kegiatan || '';
		if (isKegiatanSekolah && !finalKegiatan.includes('[Kegiatan Sekolah')) {
			finalKegiatan = `[Kegiatan Sekolah] ${finalKegiatan}`.trim();
		} else if (isTugasLuar && !finalKegiatan.includes('[Tugas Luar')) {
			const locInfo = user_lat && user_lng ? ` (GPS: ${Number(user_lat).toFixed(4)}, ${Number(user_lng).toFixed(4)})` : '';
			finalKegiatan = `[Tugas Luar / Dinas Sekolah${locInfo}] ${finalKegiatan}`.trim();
		}

		const insertPayload = {
			id,
			guru_id: userId || null,
			tanggal,
			jam_ke: normJamKe || '',
			pertemuan_ke: pertemuan_ke || '',
			kelas,
			mapel,
			materi,
			kegiatan: finalKegiatan,
			hambatan: hambatan || '',
			solusi: solusi || '',
			tuntas: !!tuntas,
			tahun_ajar: tahun_ajar || taAktif.nama,
			semester: semester ? parseInt(semester) : taAktif.semester,
		};
		if (metode) insertPayload.metode = metode;
		if (finalJamMulai) insertPayload.jam_mulai = finalJamMulai;
		if (finalJamSelesai) insertPayload.jam_selesai = finalJamSelesai;
		if (finalDurasi !== undefined) insertPayload.durasi_menit = finalDurasi;
		if (finalSesiAbsensiId) insertPayload.sesi_absensi_id = finalSesiAbsensiId;
		if (finalStatus) insertPayload.status_kehadiran = finalStatus;

		if (isDraftConflict) {
			insertPayload.status_verifikasi = 'draft_bentrok';
			insertPayload.konflik_dengan_id = conflictRefId;
			insertPayload.catatan_admin = `Draft antrean bentrok dengan ID ${conflictRefId}`;
		} else {
			insertPayload.status_verifikasi = 'disetujui';
		}

		let { error } = await supabase.from('jurnal').insert(insertPayload);

		// Fallback jika kolom baru belum ada di tabel Supabase
		if (error && error.code === 'PGRST204') {
			const fallbackPayload = { ...insertPayload };
			delete fallbackPayload.metode;
			delete fallbackPayload.jam_mulai;
			delete fallbackPayload.jam_selesai;
			delete fallbackPayload.durasi_menit;
			delete fallbackPayload.sesi_absensi_id;
			delete fallbackPayload.status_kehadiran;
			delete fallbackPayload.status_verifikasi;
			delete fallbackPayload.konflik_dengan_id;
			delete fallbackPayload.catatan_admin;
			if (insertPayload.metode && !fallbackPayload.kegiatan.includes('[Metode:')) {
				fallbackPayload.kegiatan = `[Metode: ${insertPayload.metode}] ${fallbackPayload.kegiatan}`.trim();
			}
			const retry = await supabase.from('jurnal').insert(fallbackPayload);
			error = retry.error;
		}

		if (error) throw error;

		return NextResponse.json({ success: true, id, is_draft: isDraftConflict }, { status: 201 });
	} catch (error) {
		console.error('❌ Error POST jurnal:', error);
		return NextResponse.json({ error: 'Gagal simpan' }, { status: 500 });
	}
}

// Helper eksekusi update jurnal (mempertahankan created_at asli dan mencegah duplikasi)
async function executeUpdateJurnal(supabase, body, userId, role) {
	const { id, pertemuan_ke, metode, ...others } = body;
	if (!id) {
		return NextResponse.json({ error: 'ID Jurnal wajib disertakan untuk update' }, { status: 400 });
	}

	// Ambil data jurnal eksisting untuk verifikasi kepemilikan dan data tanggal/kelas
	const { data: existingData } = await supabase
		.from('jurnal')
		.select('guru_id, kelas, tanggal, jam_ke')
		.eq('id', id)
		.maybeSingle();

	// Verifikasi kepemilikan jika Guru
	if (role === 'Guru' && userId) {
		if (existingData && existingData.guru_id && existingData.guru_id !== userId) {
			return NextResponse.json({ error: 'Akses Ditolak: Ini bukan Jurnal ciptaan Anda!' }, { status: 403 });
		}
	}

	// Validasi Bentrok Jam Mengajar (Tingkat Kelas - Opsi 1) saat edit
	const targetTanggal = others.tanggal || existingData?.tanggal;
	const targetKelas = others.kelas || existingData?.kelas;
	const targetJamKe = others.jam_ke !== undefined ? normalizeJamKe(others.jam_ke) : existingData?.jam_ke;
	const bypassConflict = body.override_conflict === true && (role === 'Admin' || role === 'Kurikulum');

	if (!bypassConflict && targetTanggal && targetKelas && targetJamKe) {
		const { data: existingJournals } = await supabase
			.from('jurnal')
			.select('id, jam_ke, mapel, guru_id, status_kehadiran, status_verifikasi, users!jurnal_guru_id_fkey(nama_lengkap)')
			.eq('kelas', targetKelas)
			.eq('tanggal', targetTanggal);

		// Hanya bandingkan dengan jurnal aktif (abaikan draft antrean)
		const activeJournals = (existingJournals || []).filter(
			(j) => j.status_verifikasi !== 'draft_bentrok' && j.status_kehadiran !== 'Draft Bentrok'
		);

		const conflict = findConflictingSession(activeJournals || [], targetJamKe, id);
		if (conflict) {
			const guruExisting = conflict.session.users?.nama_lengkap || 'Guru lain';
			const mapelExisting = conflict.session.mapel || 'Mapel lain';
			const conflictDetail = conflict.conflicts?.length > 0 ? ` (Jam ke-${conflict.conflicts.join(', ')})` : '';
			return NextResponse.json(
				{
					error: `Konflik Jam Mengajar: Jam ke-${targetJamKe} bertabrakan dengan jurnal ${mapelExisting} oleh ${guruExisting} (Jam ${conflict.session.jam_ke})${conflictDetail} pada kelas ${targetKelas} tanggal ${targetTanggal}. Satu kelas tidak boleh memiliki kegiatan KBM ganda di jam yang sama.`,
					conflict: {
						existingJamKe: conflict.session.jam_ke,
						conflicts: conflict.conflicts,
						existingMapel: mapelExisting,
						existingGuru: guruExisting,
						existingId: conflict.session.id,
					},
				},
				{ status: 409 }
			);
		}
	}

	const updates = { ...others };
	if (updates.jam_ke !== undefined) updates.jam_ke = normalizeJamKe(updates.jam_ke);
	if (pertemuan_ke !== undefined) updates.pertemuan_ke = pertemuan_ke;
	if (updates.tuntas !== undefined) updates.tuntas = !!updates.tuntas;
	if (metode !== undefined) updates.metode = metode;

	if (updates.jam_mulai !== undefined) {
		updates.jam_mulai = updates.jam_mulai && String(updates.jam_mulai).trim() !== '' ? String(updates.jam_mulai).trim().slice(0, 8) : null;
	}
	if (updates.jam_selesai !== undefined) {
		updates.jam_selesai = updates.jam_selesai && String(updates.jam_selesai).trim() !== '' ? String(updates.jam_selesai).trim().slice(0, 8) : null;
	}
	if (updates.sesi_absensi_id !== undefined) {
		updates.sesi_absensi_id = updates.sesi_absensi_id && String(updates.sesi_absensi_id).trim() !== '' ? String(updates.sesi_absensi_id).trim() : null;
	}
	if (updates.durasi_menit !== undefined) {
		updates.durasi_menit = !isNaN(Number(updates.durasi_menit)) ? Number(updates.durasi_menit) : 0;
	}
	const isTugasLuar =
		body.is_tugas_luar === true ||
		body.tipe_agenda === 'tugas_luar' ||
		String(body.status_kehadiran || '').toLowerCase().includes('tugas luar') ||
		String(updates.kegiatan || '').toLowerCase().includes('[tugas luar');

	const isKegiatanSekolah =
		body.is_kegiatan_sekolah === true ||
		body.tipe_agenda === 'kegiatan_sekolah' ||
		String(body.status_kehadiran || '').toLowerCase().includes('kegiatan sekolah') ||
		String(body.status_kehadiran || '').toLowerCase().includes('hari santri') ||
		String(updates.kegiatan || '').toLowerCase().includes('[kegiatan sekolah');

	if (isKegiatanSekolah) {
		updates.status_kehadiran = 'Kegiatan Sekolah';
	} else if (isTugasLuar) {
		updates.status_kehadiran = 'Tugas Luar';
	} else if (updates.jam_mulai && updates.jam_selesai) {
		updates.status_kehadiran = determineKBMStatus({
			jamMulai: updates.jam_mulai,
			jamSelesai: updates.jam_selesai,
			durasiMenit: updates.durasi_menit,
			tanggal: updates.tanggal,
			jamKe: updates.jam_ke,
		});
	} else if (updates.status_kehadiran !== undefined) {
		updates.status_kehadiran = updates.status_kehadiran && String(updates.status_kehadiran).trim() !== '' ? String(updates.status_kehadiran).trim() : 'Normal';
	}

	// Auto-upgrade status jika jurnal sebelumnya berstatus draft_bentrok dan kini disimpan tanpa bentrok
	if (existingData?.status_verifikasi === 'draft_bentrok' || String(existingData?.status_kehadiran || '').includes('Draft Bentrok')) {
		updates.status_verifikasi = 'disetujui';
		if (!updates.status_kehadiran || updates.status_kehadiran === 'Draft Bentrok') {
			updates.status_kehadiran = 'Normal';
		}
		const nowStr = new Date().toLocaleString('id-ID');
		updates.catatan_admin = `Disahkan mandiri oleh guru pada ${nowStr} (Jam KBM disesuaikan ke ${updates.jam_ke || existingData?.jam_ke})`;
	}

	const syncAbsensi = body.sync_absensi === true;
	delete updates.is_tugas_luar;
	delete updates.is_kegiatan_sekolah;
	delete updates.tipe_agenda;
	delete updates.sync_absensi;
	delete updates.override_conflict;
	delete updates.user_lat;
	delete updates.user_lng;
	delete updates.user_accuracy;
	delete updates.save_as_draft;
	delete updates.conflict_ref_id;
	delete updates.client_time;
	delete updates.created_at;
	delete updates.users;
	delete updates.slot_is_free;
	delete updates.active_overlap;
	if (role === 'Guru') {
		delete updates.guru_id;
	}

	let { data: updatedRows, error } = await supabase.from('jurnal').update(updates).eq('id', id).select();

	// Fallback jika kolom baru belum ada di tabel Supabase
	if (error) {
		const isMissingCol =
			error.code === 'PGRST204' ||
			error.code === '42703' ||
			String(error.message || '').toLowerCase().includes('column') ||
			String(error.message || '').toLowerCase().includes('schema cache');

		if (isMissingCol) {
			const fallbackUpdates = { ...updates };
			delete fallbackUpdates.metode;
			delete fallbackUpdates.jam_mulai;
			delete fallbackUpdates.jam_selesai;
			delete fallbackUpdates.durasi_menit;
			delete fallbackUpdates.sesi_absensi_id;
			delete fallbackUpdates.status_kehadiran;
			delete fallbackUpdates.status_verifikasi;
			delete fallbackUpdates.konflik_dengan_id;
			delete fallbackUpdates.catatan_admin;
			const retry = await supabase.from('jurnal').update(fallbackUpdates).eq('id', id).select();
			error = retry.error;
			updatedRows = retry.data;
		}
	}

	if (error) throw error;
	if (!updatedRows || updatedRows.length === 0) {
		return NextResponse.json({ error: 'Data jurnal tidak ditemukan atau akses ubah ditolak.' }, { status: 403 });
	}

	// Otomatis cek & sahkan draft rekan yang sebelumnya terblokir jika kelas/tanggal/jam KBM ini dipindahkan
	await autoResolveFreedDrafts({
		sourceJournalId: id,
		oldData: existingData,
		newData: { kelas: targetKelas, jam_ke: targetJamKe, tanggal: targetTanggal },
		actionType: 'update',
	});

	// Sinkronisasi ke absensi_mapel jika diminta oleh admin
	if (syncAbsensi && updates.jam_ke) {
		try {
			const sesiId = updates.sesi_absensi_id || existingData?.sesi_absensi_id;
			if (sesiId) {
				await supabase.from('absensi_mapel').update({ jam_ke: updates.jam_ke }).eq('sesi_id', sesiId);
			} else if (targetTanggal && targetKelas) {
				const mapelTarget = others.mapel || existingData?.mapel;
				let q = supabase.from('absensi_mapel').update({ jam_ke: updates.jam_ke }).eq('tanggal', targetTanggal).eq('kelas', targetKelas);
				if (mapelTarget) q = q.eq('mapel', mapelTarget);
				await q;
			}
		} catch (absSyncErr) {
			console.warn('Gagal sinkronisasi absensi_mapel saat update jurnal:', absSyncErr);
		}
	}

	return NextResponse.json({ success: true, id, mode: 'update' });
}

// PUT UPDATE JURNAL
export async function PUT(req) {
	try {
		const role = req.headers.get('x-user-role');
		if (role === 'Kepala Sekolah' || role === 'Bendahara') {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Kepala Sekolah dan Bendahara hanya memiliki hak akses pantau (read-only).' },
				{ status: 403 }
			);
		}

		const userId = req.headers.get('x-user-id');
		const body = await req.json();
		const supabase = await createClient();

		return await executeUpdateJurnal(supabase, body, userId, role);
	} catch (error) {
		console.error('PUT Jurnal Error:', error);
		return NextResponse.json({ error: error?.message || 'Gagal update' }, { status: 500 });
	}
}

// DELETE JURNAL
export async function DELETE(req) {
	try {
		const role = req.headers.get('x-user-role');
		if (role === 'Kepala Sekolah' || role === 'Bendahara') {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Kepala Sekolah dan Bendahara hanya memiliki hak akses pantau (read-only).' },
				{ status: 403 }
			);
		}

		const userId = req.headers.get('x-user-id');

		const { searchParams } = new URL(req.url);
		const id = searchParams.get('id');

		if (!id) return NextResponse.json({ error: 'ID diperlukan' }, { status: 400 });

		const supabase = await createClient();

		// Ambil data jurnal sebelum dihapus untuk kepentingan auto-resolusi draft antrean rekan
		const { data: targetJournal } = await supabase
			.from('jurnal')
			.select('id, kelas, tanggal, jam_ke, guru_id')
			.eq('id', id)
			.maybeSingle();

		// Verifikasi kepemilikan jika Guru
		if (role === 'Guru') {
			if (!targetJournal) {
				return NextResponse.json({ error: 'Data Jurnal spesifik tidak ditemukan' }, { status: 404 });
			}
			if (targetJournal.guru_id !== userId) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda mencoba menghapus Jurnal kolega Anda.' }, { status: 403 });
			}
		}

		const { data: deletedRows, error } = await supabase.from('jurnal').delete().eq('id', id).select();
		if (error) throw error;
		if (!deletedRows || deletedRows.length === 0) {
			return NextResponse.json({ error: 'Data jurnal tidak ditemukan atau akses hapus ditolak.' }, { status: 403 });
		}

		// Otomatis bebaskan draft antrean yang sebelumnya terhalang oleh jurnal ini
		if (targetJournal) {
			await autoResolveFreedDrafts({
				sourceJournalId: id,
				oldData: targetJournal,
				actionType: 'delete',
			});
		}

		return NextResponse.json({ success: true });
	} catch (error) {
		console.error('DELETE Jurnal Error:', error);
		return NextResponse.json({ error: 'Gagal hapus' }, { status: 500 });
	}
}
