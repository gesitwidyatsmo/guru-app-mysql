import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
	getERaporAuth,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyWaliKelasAccess,
} from '@/lib/eraporAuth';
import { isMissingColumnError, isMissingRelationError, resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const active = await resolveActiveAcademicPeriod(supabase);
		const tahunAjaran = String(searchParams.get('tahun_ajaran') || active.tahunAjar).trim();
		const semester = parseInt(searchParams.get('semester') || String(active.semester), 10) === 2 ? 2 : 1;
		const kelasId = searchParams.get('kelas_id');

		const backupKey = `rapor_print_status_${tahunAjaran}_${semester}`;
		let printStatusMap = {};

		try {
			const { data: backupSet } = await supabase
				.from('app_settings')
				.select('value')
				.eq('key', backupKey)
				.maybeSingle();
			if (backupSet?.value && typeof backupSet.value === 'object') {
				printStatusMap = { ...backupSet.value };
			}
		} catch {
			// ignore fallback read error
		}

		try {
			let query = supabase
				.from('rapor_status_kelas')
				.select('id_kelas, is_printed_complete, printed_at, printed_by, catatan_cetak')
				.eq('tahun_ajaran', tahunAjaran)
				.eq('semester', semester);
			if (kelasId) query = query.eq('id_kelas', kelasId);

			const { data: rows, error } = await query;
			if (!error && Array.isArray(rows)) {
				const printerIds = [...new Set(rows.map((r) => r.printed_by).filter(Boolean))];
				let userMap = new Map();
				if (printerIds.length > 0) {
					const { data: users } = await supabase
						.from('users')
						.select('id_user, nama_lengkap')
						.in('id_user', printerIds);
					userMap = new Map((users || []).map((u) => [String(u.id_user), u.nama_lengkap]));
				}

				rows.forEach((row) => {
					const kId = String(row.id_kelas);
					printStatusMap[kId] = {
						is_printed_complete: Boolean(row.is_printed_complete),
						printed_at: row.printed_at || null,
						printed_by_name:
							(row.printed_by && userMap.get(String(row.printed_by))) ||
							printStatusMap[kId]?.printed_by_name ||
							null,
						catatan_cetak: row.catatan_cetak || '',
					};
				});
			}
		} catch {
			// graceful fallback to app_settings when migration hasn't run yet
		}

		if (kelasId) {
			const status = printStatusMap[String(kelasId)] || {
				is_printed_complete: false,
				printed_at: null,
				printed_by_name: null,
				catatan_cetak: '',
			};
			return NextResponse.json({
				tahun_ajaran: tahunAjaran,
				semester,
				kelas_id: kelasId,
				status,
			});
		}

		return NextResponse.json({
			tahun_ajaran: tahunAjaran,
			semester,
			statuses: printStatusMap,
		});
	} catch (error) {
		console.error('Error GET /api/erapor/print-status:', error);
		return NextResponse.json({ error: error.message || 'Gagal memuat status cetak rapor' }, { status: 500 });
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const body = await request.json();
		const { kelas_id, tahun_ajaran, semester, is_printed_complete, catatan_cetak } = body || {};

		if (!kelas_id || !tahun_ajaran || !semester) {
			return NextResponse.json({ error: 'kelas_id, tahun_ajaran, dan semester wajib diisi' }, { status: 400 });
		}

		const isAllowed = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId: kelas_id,
			forWrite: true,
		});

		if (!isAllowed) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Anda bukan Wali Kelas dari rombel ini atau Administrator.' },
				{ status: 403 }
			);
		}

		const semNum = parseInt(semester, 10) === 2 ? 2 : 1;
		const isDone = Boolean(is_printed_complete);
		const printedAt = isDone ? new Date().toISOString() : null;
		const printedBy = isDone ? auth.userId : null;
		const cleanCatatan = String(catatan_cetak || '').trim();

		// 1. Upsert ke rapor_status_kelas (toleran jika kolom migrasi belum dijalankan)
		try {
			const { error: upsertErr } = await supabase.from('rapor_status_kelas').upsert(
				{
					id_kelas: kelas_id,
					tahun_ajaran: String(tahun_ajaran).trim(),
					semester: semNum,
					is_printed_complete: isDone,
					printed_at: printedAt,
					printed_by: printedBy,
					catatan_cetak: cleanCatatan,
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'id_kelas,tahun_ajaran,semester' }
			);
			if (upsertErr && !isMissingColumnError(upsertErr) && !isMissingRelationError(upsertErr)) {
				console.warn('rapor_status_kelas print upsert warning:', upsertErr.message);
			}
		} catch (dbErr) {
			console.warn('rapor_status_kelas print upsert fallback:', dbErr.message);
		}

		// 2. Simpan backup konsisten di app_settings
		const backupKey = `rapor_print_status_${String(tahun_ajaran).trim()}_${semNum}`;
		try {
			const { data: existingApp } = await supabase.from('app_settings').select('value').eq('key', backupKey).maybeSingle();
			const currentMap = existingApp?.value && typeof existingApp.value === 'object' ? { ...existingApp.value } : {};
			currentMap[String(kelas_id)] = {
				is_printed_complete: isDone,
				printed_at: printedAt,
				printed_by_name: isDone ? auth.userName || 'Petugas' : null,
				catatan_cetak: cleanCatatan,
			};

			await supabase.from('app_settings').upsert(
				{
					key: backupKey,
					value: currentMap,
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'key' }
			);
		} catch (appErr) {
			console.warn('Backup print status app_settings warning:', appErr.message);
		}

		return NextResponse.json({
			success: true,
			kelas_id,
			is_printed_complete: isDone,
			printed_at: printedAt,
			printed_by_name: isDone ? auth.userName || 'Petugas' : null,
			catatan_cetak: cleanCatatan,
		});
	} catch (error) {
		console.error('Error POST /api/erapor/print-status:', error);
		return NextResponse.json({ error: error.message || 'Gagal menyimpan status cetak rapor' }, { status: 500 });
	}
}
