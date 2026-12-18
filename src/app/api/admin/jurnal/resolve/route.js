import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { normalizeJamKe } from '@/lib/absensiUtils';
import { autoResolveFreedDrafts } from '@/lib/kbmConflictAutoResolver';

const isValidDateStr = (val) => typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());

async function syncAbsensiMapelForJournal({ journal, newJam, newKelas, newTanggal }) {
	const absUpdates = {};
	if (newJam && newJam !== journal.jam_ke) absUpdates.jam_ke = newJam;
	if (newKelas && newKelas !== journal.kelas) absUpdates.kelas = newKelas;
	if (newTanggal && newTanggal !== journal.tanggal) absUpdates.tanggal = newTanggal;

	if (Object.keys(absUpdates).length === 0) return;

	if (journal.sesi_absensi_id) {
		await supabaseAdmin.from('absensi_mapel').update(absUpdates).eq('sesi_id', journal.sesi_absensi_id);
	} else {
		await supabaseAdmin
			.from('absensi_mapel')
			.update(absUpdates)
			.eq('tanggal', journal.tanggal)
			.eq('kelas', journal.kelas)
			.eq('mapel', journal.mapel);
	}
}

async function checkAdminAuth(req, supabase) {
	let role = req.headers.get('x-user-role');
	let userId = req.headers.get('x-user-id');

	// Fallback 1: Cek cookie user_role & user_id dari request
	if (!role || !userId) {
		role = req.cookies.get('user_role')?.value;
		userId = req.cookies.get('user_id')?.value;
	}

	if (role) role = decodeURIComponent(role).trim();

	// Fallback 2: Cek sesi Supabase Auth & ambil data profile via supabaseAdmin
	if (!role || !userId) {
		const { data: { user } } = await supabase.auth.getUser();
		if (user) {
			const { data: profile } = await supabaseAdmin
				.from('users')
				.select('id_user, role')
				.eq('id_user', user.id)
				.single();
			if (profile) {
				role = profile.role;
				userId = profile.id_user;
			}
		}
	}

	const isAuthorized = role === 'Admin' || role === 'Kurikulum' || role === 'Kepala Sekolah';
	return { isAuthorized, role, userId };
}

// ---------------------------------------------------------------------------
// POST: Resolusi Konflik Bentrok Jam Jurnal KBM (1-Klik Auto-Resolve)
// ---------------------------------------------------------------------------
export async function POST(req) {
	try {
		const supabase = await createClient();
		const { isAuthorized } = await checkAdminAuth(req, supabase);

		if (!isAuthorized) {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin.' }, { status: 403 });
		}

		const body = await req.json();
		const {
			draft_id,
			conflict_id,
			action = 'adjust_and_approve',
			guru_a_update = {},
			guru_b_update = {},
			sync_absensi = true,
		} = body;

		if (!draft_id) {
			return NextResponse.json({ error: 'draft_id wajib disertakan.' }, { status: 400 });
		}

		// 1. Ambil data Draft Guru B menggunakan supabaseAdmin
		const { data: draftData, error: draftErr } = await supabaseAdmin
			.from('jurnal')
			.select('*, users!jurnal_guru_id_fkey(nama_lengkap)')
			.eq('id', draft_id)
			.maybeSingle();

		if (draftErr || !draftData) {
			return NextResponse.json({ error: 'Data draft KBM tidak ditemukan.' }, { status: 404 });
		}

		// 2. Ambil data Konflik Guru A (jika ada conflict_id) menggunakan supabaseAdmin
		let conflictData = null;
		const targetConflictId = conflict_id || draftData.konflik_dengan_id;
		if (targetConflictId) {
			const { data: cData } = await supabaseAdmin
				.from('jurnal')
				.select('*, users!jurnal_guru_id_fkey(nama_lengkap)')
				.eq('id', targetConflictId)
				.maybeSingle();
			conflictData = cData;
		}

		const nowStr = new Date().toLocaleString('id-ID');

		// -----------------------------------------------------------------------
		// AKSI: SAHKAN SERENTAK SEMUA DRAFT YANG SUDAH BEBAS
		// -----------------------------------------------------------------------
		if (action === 'approve_all_freed' && Array.isArray(body.draft_ids) && body.draft_ids.length > 0) {
			const approvePayload = {
				status_verifikasi: 'disetujui',
				status_kehadiran: 'Normal',
				catatan_admin: `Disahkan serentak oleh Admin pada ${nowStr} (Slot jam telah dibebaskan mandiri oleh guru).`,
			};
			const { error: batchErr } = await supabaseAdmin
				.from('jurnal')
				.update(approvePayload)
				.in('id', body.draft_ids);

			if (batchErr) throw batchErr;

			return NextResponse.json({
				success: true,
				message: `${body.draft_ids.length} Jurnal KBM yang slotnya sudah bebas berhasil disahkan serentak!`,
			});
		}

		// -----------------------------------------------------------------------
		// AKSI: SAHKAN 1 DRAFT YANG SLOTNYA SUDAH BEBAS (SELESAI MANDIRI)
		// -----------------------------------------------------------------------
		if (action === 'approve_freed_draft' || action === 'approve_draft') {
			const approvePayload = {
				status_verifikasi: 'disetujui',
				status_kehadiran: 'Normal',
				konflik_dengan_id: null,
				catatan_admin: `Disahkan oleh Admin pada ${nowStr} (Slot jam KBM telah dibebaskan mandiri oleh guru).`,
			};
			if (guru_b_update.jam_ke) approvePayload.jam_ke = normalizeJamKe(guru_b_update.jam_ke);
			if (guru_b_update.tanggal) {
				if (!isValidDateStr(guru_b_update.tanggal)) {
					return NextResponse.json({ error: 'Format tanggal Guru 2 tidak valid (gunakan YYYY-MM-DD).' }, { status: 400 });
				}
				approvePayload.tanggal = guru_b_update.tanggal.trim();
			}

			const { error: appErr } = await supabaseAdmin.from('jurnal').update(approvePayload).eq('id', draft_id);
			if (appErr) throw appErr;

			if (sync_absensi) {
				try {
					await syncAbsensiMapelForJournal({
						journal: draftData,
						newJam: approvePayload.jam_ke,
						newTanggal: approvePayload.tanggal,
					});
				} catch (syncErr) {
					console.warn('Gagal sinkronisasi absensi Guru B:', syncErr);
				}
			}

			return NextResponse.json({
				success: true,
				message: `Jurnal KBM ${draftData.mapel} oleh ${draftData.users?.nama_lengkap || 'Guru'} berhasil disahkan. Hak Bisaroh telah aktif.`,
			});
		}

		// -----------------------------------------------------------------------
		// AKSI: TOLAK DRAFT
		// -----------------------------------------------------------------------
		if (action === 'reject_draft') {
			const { error: rejectErr } = await supabaseAdmin
				.from('jurnal')
				.update({
					status_verifikasi: 'ditolak',
					status_kehadiran: 'Ditolak Admin',
					catatan_admin: `Ditolak oleh Admin pada ${nowStr}.`,
				})
				.eq('id', draft_id);

			if (rejectErr) throw rejectErr;
			return NextResponse.json({ success: true, message: 'Draft KBM berhasil ditolak.' });
		}

		// -----------------------------------------------------------------------
		// AKSI: HAPUS JURNAL KONFLIK (DUPLIKAT) & SAHKAN DRAFT
		// -----------------------------------------------------------------------
		if (action === 'delete_conflict_and_approve' && targetConflictId) {
			await supabaseAdmin.from('jurnal').delete().eq('id', targetConflictId);

			if (conflictData) {
				await autoResolveFreedDrafts({
					sourceJournalId: targetConflictId,
					oldData: conflictData,
					actionType: 'delete',
				});
			}

			const approvePayload = {
				status_verifikasi: 'disetujui',
				status_kehadiran: 'Normal',
				konflik_dengan_id: null,
				catatan_admin: `Disahkan oleh Admin pada ${nowStr} (Jurnal lawan dihapus karena duplikat).`,
			};
			if (guru_b_update.jam_ke) approvePayload.jam_ke = normalizeJamKe(guru_b_update.jam_ke);
			if (guru_b_update.tanggal) {
				if (!isValidDateStr(guru_b_update.tanggal)) {
					return NextResponse.json({ error: 'Format tanggal Guru 2 tidak valid (gunakan YYYY-MM-DD).' }, { status: 400 });
				}
				approvePayload.tanggal = guru_b_update.tanggal.trim();
			}

			const { error: appErr } = await supabaseAdmin.from('jurnal').update(approvePayload).eq('id', draft_id);
			if (appErr) throw appErr;

			return NextResponse.json({ success: true, message: 'Jurnal duplikat dihapus dan KBM berhasil disahkan.' });
		}

		// -----------------------------------------------------------------------
		// AKSI UTAMA: PENYESUAIAN JAM / KELAS / TANGGAL GURU A & SAHKAN DRAFT GURU B
		// (Menangani Pergeseran Jam, Pangkas Jam, Pindah Kelas, maupun Edit Tanggal)
		// -----------------------------------------------------------------------
		let newJamGuruA = conflictData?.jam_ke || '';
		let newKelasGuruA = conflictData?.kelas || '';
		let newTanggalGuruA = conflictData?.tanggal || '';

		if (conflictData && targetConflictId) {
			newJamGuruA = guru_a_update.jam_ke ? normalizeJamKe(guru_a_update.jam_ke) : conflictData.jam_ke;
			newKelasGuruA = guru_a_update.kelas || conflictData.kelas;
			if (guru_a_update.tanggal) {
				if (!isValidDateStr(guru_a_update.tanggal)) {
					return NextResponse.json({ error: 'Format tanggal Guru 1 tidak valid (gunakan YYYY-MM-DD).' }, { status: 400 });
				}
				newTanggalGuruA = guru_a_update.tanggal.trim();
			} else {
				newTanggalGuruA = conflictData.tanggal;
			}

			const auditPartsA = [];
			if (newTanggalGuruA !== conflictData.tanggal) {
				auditPartsA.push(`Tanggal diubah dari ${conflictData.tanggal} ke ${newTanggalGuruA}`);
			}
			if (newKelasGuruA !== conflictData.kelas) {
				auditPartsA.push(`Kelas diubah ke ${newKelasGuruA}`);
			}
			if (newJamGuruA !== conflictData.jam_ke) {
				auditPartsA.push(`Jam disesuaikan dari ${conflictData.jam_ke} ke ${newJamGuruA}`);
			}

			const updatePayloadGuruA = {
				jam_ke: newJamGuruA,
				kelas: newKelasGuruA,
				tanggal: newTanggalGuruA,
				catatan_admin:
					auditPartsA.length > 0
						? `${auditPartsA.join('. ')} oleh Admin (${nowStr}) untuk membuka slot KBM.`
						: conflictData.catatan_admin || `Diverifikasi oleh Admin (${nowStr}).`,
			};

			const { error: updErrA } = await supabaseAdmin.from('jurnal').update(updatePayloadGuruA).eq('id', targetConflictId);
			if (updErrA) throw updErrA;

			await autoResolveFreedDrafts({
				sourceJournalId: targetConflictId,
				oldData: conflictData,
				newData: { kelas: newKelasGuruA, jam_ke: newJamGuruA, tanggal: newTanggalGuruA },
				actionType: 'update',
			});

			// Sinkronisasi absensi_mapel Guru A jika diminta (jam, kelas, atau tanggal berubah)
			if (sync_absensi) {
				try {
					await syncAbsensiMapelForJournal({
						journal: conflictData,
						newJam: newJamGuruA,
						newKelas: newKelasGuruA,
						newTanggal: newTanggalGuruA,
					});
				} catch (syncErr) {
					console.warn('Gagal sinkronisasi absensi Guru A:', syncErr);
				}
			}
		}

		// Sahkan Draft Guru B
		const newJamGuruB = guru_b_update.jam_ke ? normalizeJamKe(guru_b_update.jam_ke) : draftData.jam_ke;
		let newTanggalGuruB = draftData.tanggal;
		if (guru_b_update.tanggal) {
			if (!isValidDateStr(guru_b_update.tanggal)) {
				return NextResponse.json({ error: 'Format tanggal Guru 2 tidak valid (gunakan YYYY-MM-DD).' }, { status: 400 });
			}
			newTanggalGuruB = guru_b_update.tanggal.trim();
		}

		const auditPartsB = [`Disahkan oleh Admin pada ${nowStr}.`];
		if (newTanggalGuruB !== draftData.tanggal) {
			auditPartsB.push(`Tanggal diubah dari ${draftData.tanggal} ke ${newTanggalGuruB}.`);
		}
		if (newJamGuruB !== draftData.jam_ke) {
			auditPartsB.push(`Jam disesuaikan dari ${draftData.jam_ke} ke ${newJamGuruB}.`);
		}

		const approvePayload = {
			jam_ke: newJamGuruB,
			tanggal: newTanggalGuruB,
			status_verifikasi: 'disetujui',
			status_kehadiran: 'Normal',
			konflik_dengan_id: null,
			catatan_admin: auditPartsB.join(' '),
		};

		const { error: updErrB } = await supabaseAdmin.from('jurnal').update(approvePayload).eq('id', draft_id);
		if (updErrB) throw updErrB;

		// Sinkronisasi absensi_mapel Guru B jika diminta
		if (sync_absensi) {
			try {
				await syncAbsensiMapelForJournal({
					journal: draftData,
					newJam: newJamGuruB,
					newTanggal: newTanggalGuruB,
				});
			} catch (syncErrB) {
				console.warn('Gagal sinkronisasi absensi Guru B:', syncErrB);
			}
		}

		const infoA = conflictData
			? `KBM ${conflictData.users?.nama_lengkap || 'Guru 1'} disesuaikan (${newKelasGuruA}, ${newTanggalGuruA}, Jam ${newJamGuruA})`
			: '';
		const infoB = `KBM ${draftData.users?.nama_lengkap || 'Guru 2'} (${newTanggalGuruB}, Jam ${newJamGuruB}) resmi disahkan`;

		return NextResponse.json({
			success: true,
			message: infoA ? `Konflik berhasil diselesaikan! ${infoA} dan ${infoB}.` : `Berhasil! ${infoB}.`,
		});
	} catch (error) {
		console.error('Error POST /api/admin/jurnal/resolve:', error);
		return NextResponse.json({ error: error.message || 'Gagal menyelesaikan konflik.' }, { status: 500 });
	}
}
