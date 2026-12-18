import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyWaliKelasAccess,
} from '@/lib/eraporAuth';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const reqTa = searchParams.get('tahun_ajaran');
		const reqSem = searchParams.get('semester');
		const activePeriod = (!reqTa || !reqSem) ? await resolveActiveAcademicPeriod(supabase) : null;

		const tahunAjaran = reqTa || activePeriod?.tahunAjar || '2026/2027';
		const semester = parseInt(reqSem || String(activePeriod?.semester || 1), 10);
		const kelasId = searchParams.get('kelas_id');

		// 1. Ambil status global lock secara authoritative dari rapor_pengaturan
		let isLockedGlobal = false;
		let lockedAtGlobal = null;
		let resolvedGlobal = false;
		try {
			const { data: setRapor, error: setErr } = await supabase.from('rapor_pengaturan').select('*').limit(1).maybeSingle();
			if (!setErr && setRapor) {
				resolvedGlobal = true;
				isLockedGlobal = Boolean(setRapor.is_locked_global);
				lockedAtGlobal = setRapor.locked_at_global;
			}
		} catch {
			// fallback
		}

		if (!resolvedGlobal) {
			const { data: appSet } = await supabase.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle();
			if (appSet?.value?.is_locked_global) {
				isLockedGlobal = true;
				lockedAtGlobal = appSet.value.locked_at_global;
			}
		}

		// 2. Ambil status kunci rombel
		let lockStatusMap = {};

		try {
			let query = supabase
				.from('rapor_status_kelas')
				.select('*, wali:locked_by_wali(id_user, nama_lengkap)')
				.eq('tahun_ajaran', tahunAjaran)
				.eq('semester', semester);

			if (kelasId) query = query.eq('id_kelas', kelasId);

			const { data: dbLocks, error: lockErr } = await query;
			if (!lockErr && dbLocks) {
				dbLocks.forEach((item) => {
					lockStatusMap[item.id_kelas] = {
						is_locked_wali: Boolean(item.is_locked_wali),
						locked_at_wali: item.locked_at_wali,
						locked_by_name: item.wali?.nama_lengkap || 'Wali Kelas',
						catatan_kunci: item.catatan_kunci || '',
					};
				});
			}
		} catch {
			// fallback ke app_settings
		}

		// Fallback hanya untuk kelas yang belum punya entri di rapor_status_kelas
		try {
			const { data: backupSet } = await supabase
				.from('app_settings')
				.select('value')
				.eq('key', `rapor_locks_${tahunAjaran}_${semester}`)
				.maybeSingle();

			if (backupSet?.value) {
				lockStatusMap = { ...backupSet.value, ...lockStatusMap };
			}
		} catch {
			// ignore
		}

		return NextResponse.json({
			is_locked_global: isLockedGlobal,
			locked_at_global: lockedAtGlobal,
			locks: lockStatusMap,
		});
	} catch (error) {
		console.error('Error GET lock-kelas:', error);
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
		const { kelas_id, tahun_ajaran, semester, lock, catatan } = body;

		if (!kelas_id || !tahun_ajaran || !semester) {
			return NextResponse.json({ error: 'kelas_id, tahun_ajaran, dan semester wajib diisi' }, { status: 400 });
		}

		const isWaliOrEditor = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId: kelas_id,
			forWrite: true,
		});

		if (!isWaliOrEditor) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Anda bukan Wali Kelas dari rombel ini atau Administrator.' },
				{ status: 403 }
			);
		}

		// Cegah perubahan lock jika global lock aktif untuk non-admin/kurikulum
		if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			const { data: setRapor } = await supabase
				.from('rapor_pengaturan')
				.select('is_locked_global')
				.limit(1)
				.maybeSingle();
			if (setRapor?.is_locked_global) {
				return NextResponse.json(
					{ error: 'Akses Ditolak: Kunci Global Kurikulum sedang aktif.' },
					{ status: 403 }
				);
			}
		}

		const isLock = Boolean(lock);
		const lockTimestamp = isLock ? new Date().toISOString() : null;
		const lockUser = isLock ? auth.userId : null;

		try {
			await supabase.from('rapor_status_kelas').upsert(
				{
					id_kelas: kelas_id,
					tahun_ajaran,
					semester: parseInt(semester, 10),
					is_locked_wali: isLock,
					locked_at_wali: lockTimestamp,
					locked_by_wali: lockUser,
					catatan_kunci: catatan || (isLock ? 'Terkunci oleh Wali Kelas' : ''),
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'id_kelas,tahun_ajaran,semester' }
			);
		} catch (dbErr) {
			console.warn('Note: rapor_status_kelas table upsert warning:', dbErr.message);
		}

		const key = `rapor_locks_${tahun_ajaran}_${semester}`;
		try {
			const { data: existingApp } = await supabase.from('app_settings').select('value').eq('key', key).maybeSingle();
			const currentMap = existingApp?.value || {};
			currentMap[kelas_id] = {
				is_locked_wali: isLock,
				locked_at_wali: lockTimestamp,
				locked_by_name: auth.userName || 'Wali Kelas',
				catatan_kunci: catatan || '',
			};

			await supabase.from('app_settings').upsert(
				{
					key,
					value: currentMap,
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'key' }
			);
		} catch (appErr) {
			console.warn('Backup lock app_settings warning:', appErr.message);
		}

		return NextResponse.json({
			success: true,
			kelas_id,
			is_locked_wali: isLock,
			locked_at_wali: lockTimestamp,
			locked_by_name: auth.userName || 'Wali Kelas',
		});
	} catch (error) {
		console.error('Error POST lock-kelas:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
