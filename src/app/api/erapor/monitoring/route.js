import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth, PRIVILEGED_ROLES, requireERaporRole } from '@/lib/eraporAuth';
import {
	fetchAllQueryRows,
	fetchInChunks,
	fetchPeriodKbmAndJadwal,
	isMissingRelationError,
	resolveActiveAcademicPeriod,
} from '@/lib/eraporServerUtils';
import { buildERaporMonitoringData } from '@/lib/eraporMonitoringUtils';

export const dynamic = 'force-dynamic';

const orderByCol = (q, col) => (typeof q?.order === 'function' ? q.order(col, { ascending: true }) : q);

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth, PRIVILEGED_ROLES);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const activePeriod = await resolveActiveAcademicPeriod(supabase);
		const tahunAjaran = String(searchParams.get('tahun_ajaran') || activePeriod.tahunAjar).trim();
		const semester = parseInt(searchParams.get('semester') || String(activePeriod.semester), 10) === 2 ? 2 : 1;
		const isArchiveYear = tahunAjaran !== activePeriod.tahunAjar;

		const [
			kelasRes,
			siswaRes,
			mapelRes,
			usersRes,
			kbmJadwalRes,
			nkRes,
			nklRes,
			absenRes,
			ekskulRes,
			masterEkskulRes,
			kktpRes,
			plenoRes,
			statusKelasRes,
			pengaturanRes,
			appSettingsRes,
		] = await Promise.all([
			fetchAllQueryRows(() => orderByCol(supabase.from('kelas').select('id, nama_kelas, id_wali_kelas, wali_kelas'), 'id')),
			isArchiveYear
				? Promise.resolve({ data: [], error: null })
				: fetchAllQueryRows(() =>
						orderByCol(
							supabase.from('siswa').select('id, nis, nama_lengkap, kelas, status').eq('status', 'Aktif'),
							'id'
						)
				  ),
			fetchAllQueryRows(() => orderByCol(supabase.from('mapel').select('id, mapel, nama_resmi, kelompok, urutan'), 'id')),
			fetchAllQueryRows(() => orderByCol(supabase.from('users').select('id_user, nama_lengkap, role'), 'id_user')),
			fetchPeriodKbmAndJadwal(supabase, {
				tahunAjar: tahunAjaran,
				semester,
				selectFields: 'id_user, kelas, mapel, tahun_ajar, semester',
			}),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('rapor_nilai_kuantitatif')
						.select('kelas_id, mapel_id, siswa_id, nilai_akhir, updated_at')
						.eq('semester', semester)
						.eq('tahun_ajaran', tahunAjaran),
					'id'
				)
			),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('rapor_nilai_kualitatif')
						.select('kelas_id, mapel_id, siswa_id, deskripsi_tertinggi, deskripsi_terendah, updated_at')
						.eq('semester', semester)
						.eq('tahun_ajaran', tahunAjaran),
					'id'
				)
			),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('rapor_ketidakhadiran')
						.select('kelas_id, siswa_id, catatan_wali_kelas, updated_at')
						.eq('semester', semester)
						.eq('tahun_ajaran', tahunAjaran),
					'id'
				)
			),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('rapor_ekstrakurikuler')
						.select('kelas_id, siswa_id, nama_ekskul, predikat, keterangan, updated_at')
						.eq('semester', semester)
						.eq('tahun_ajaran', tahunAjaran),
					'id'
				)
			),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('master_ekstrakurikuler')
						.select('id, nama_ekskul, kategori, is_aktif, urutan')
						.order('urutan', { ascending: true }),
					'id'
				)
			),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('kurikulum_kktp')
						.select('mapel_id, tingkat_kelas, nilai_kktp, mapel:mapel_id(id, mapel)')
						.eq('tahun_ajar_id', tahunAjaran)
						.eq('semester', semester),
					'id'
				)
			),
			semester === 2
				? fetchAllQueryRows(() =>
						orderByCol(
							supabase
								.from('rapor_pleno_kenaikan')
								.select('siswa_id, keputusan_pleno, updated_at')
								.eq('tahun_ajaran', tahunAjaran),
							'id'
						)
				  )
				: Promise.resolve({ data: [], error: null }),
			fetchAllQueryRows(() =>
				orderByCol(
					supabase
						.from('rapor_status_kelas')
						.select('*')
						.eq('tahun_ajaran', tahunAjaran)
						.eq('semester', semester),
					'id'
				)
			),
			supabase.from('rapor_pengaturan').select('is_locked_global, locked_at_global').limit(1).maybeSingle(),
			supabase
				.from('app_settings')
				.select('key, value')
				.in('key', [
					'rapor_settings',
					'rapor_kka_config',
					'master_ekstrakurikuler',
					`rapor_locks_${tahunAjaran}_${semester}`,
					`rapor_print_status_${tahunAjaran}_${semester}`,
				]),
		]);

		const criticalError =
			kelasRes?.error ||
			siswaRes?.error ||
			mapelRes?.error ||
			usersRes?.error ||
			nkRes?.error ||
			nklRes?.error ||
			absenRes?.error ||
			ekskulRes?.error;
		if (criticalError) {
			throw criticalError;
		}

		const kelasList = kelasRes?.data || [];
		const usersList = usersRes?.data || [];
		const userMap = new Map(usersList.map((u) => [String(u.id_user), u.nama_lengkap || String(u.id_user)]));

		const nkRows = nkRes?.data || [];
		const nklRows = nklRes?.data || [];
		const absenRows = absenRes?.data || [];
		const ekskulRows = ekskulRes?.data || [];
		const plenoRows = plenoRes && !isMissingRelationError(plenoRes.error) ? plenoRes.data || [] : [];

		// Untuk tahun ajar arsip, rekonstruksi anggota siswa per rombel dari tabel nilai/absensi/ekskul
		let siswaList = siswaRes?.data || [];
		if (isArchiveYear) {
			const kelasNameById = new Map(kelasList.map((k) => [String(k.id), k.nama_kelas]));
			const reconstructed = new Map();
			[nkRows, nklRows, absenRows, ekskulRows].forEach((rows) => {
				(rows || []).forEach((r) => {
					if (!r?.siswa_id || !r?.kelas_id) return;
					const namaKelas = kelasNameById.get(String(r.kelas_id));
					if (!namaKelas) return;
					const key = `${r.kelas_id}__${r.siswa_id}`;
					if (!reconstructed.has(key)) {
						reconstructed.set(key, { id: r.siswa_id, kelas: namaKelas, status: 'Aktif' });
					}
				});
			});
			siswaList = Array.from(reconstructed.values());
			if (siswaList.length > 0) {
				const uniqueSids = [...new Set(siswaList.map((s) => s.id))];
				const { data: archiveSiswaInfo } = await fetchInChunks(
					(chunk) => orderByCol(supabase.from('siswa').select('id, nis, nama_lengkap').in('id', chunk), 'id'),
					uniqueSids
				);
				const infoMap = new Map((archiveSiswaInfo || []).map((s) => [String(s.id), s]));
				siswaList = siswaList.map((s) => {
					const info = infoMap.get(String(s.id));
					return info ? { ...s, nis: info.nis || '-', nama_lengkap: info.nama_lengkap || s.id } : s;
				});
			}
		}

		// Parse app_settings fallback maps
		const appSettingsMap = new Map((appSettingsRes?.data || []).map((r) => [r.key, r.value]));
		const raporSettingsVal = appSettingsMap.get('rapor_settings') || {};
		const appMasterEkskul = Array.isArray(appSettingsMap.get('master_ekstrakurikuler'))
			? appSettingsMap.get('master_ekstrakurikuler')
			: [];
		const lockBackupVal = appSettingsMap.get(`rapor_locks_${tahunAjaran}_${semester}`) || {};
		const printBackupVal = appSettingsMap.get(`rapor_print_status_${tahunAjaran}_${semester}`) || {};

		const appTingkatById = new Map();
		const appTingkatByName = new Map();
		appMasterEkskul.forEach((item) => {
			if (item?.id != null && Array.isArray(item.tingkat)) appTingkatById.set(String(item.id), item.tingkat);
			if (item?.nama_ekskul && Array.isArray(item.tingkat)) {
				appTingkatByName.set(String(item.nama_ekskul).trim().toLowerCase(), item.tingkat);
			}
		});

		const dbMasterEkskul =
			masterEkskulRes && !masterEkskulRes.error && Array.isArray(masterEkskulRes.data) ? masterEkskulRes.data : [];
		const masterEkskulList =
			dbMasterEkskul.length > 0
				? dbMasterEkskul.map((row) => ({
						...row,
						tingkat:
							row.tingkat ??
							appTingkatById.get(String(row.id)) ??
							appTingkatByName.get(String(row.nama_ekskul || '').trim().toLowerCase()),
				  }))
				: appMasterEkskul;

		let isLockedGlobal = false;
		let lockedAtGlobal = null;
		if (pengaturanRes && !pengaturanRes.error && pengaturanRes.data) {
			isLockedGlobal = Boolean(pengaturanRes.data.is_locked_global);
			lockedAtGlobal = pengaturanRes.data.locked_at_global || null;
		} else if (raporSettingsVal?.is_locked_global) {
			isLockedGlobal = Boolean(raporSettingsVal.is_locked_global);
			lockedAtGlobal = raporSettingsVal.locked_at_global || null;
		}

		const lockStatusMap = { ...lockBackupVal };
		const printStatusMap = { ...printBackupVal };

		if (statusKelasRes && !statusKelasRes.error && Array.isArray(statusKelasRes.data)) {
			statusKelasRes.data.forEach((row) => {
				const kId = String(row.id_kelas);
				lockStatusMap[kId] = {
					is_locked_wali: Boolean(row.is_locked_wali),
					locked_at_wali: row.locked_at_wali || null,
					locked_by_name: (row.locked_by_wali && userMap.get(String(row.locked_by_wali))) || 'Wali Kelas',
					catatan_kunci: row.catatan_kunci || '',
				};
				if (row.is_printed_complete !== undefined || row.printed_at !== undefined) {
					printStatusMap[kId] = {
						is_printed_complete: Boolean(row.is_printed_complete),
						printed_at: row.printed_at || null,
						printed_by_name:
							(row.printed_by && userMap.get(String(row.printed_by))) ||
							printBackupVal?.[kId]?.printed_by_name ||
							null,
						catatan_cetak: row.catatan_cetak || '',
					};
				}
			});
		}

		const payload = buildERaporMonitoringData({
			kelasList,
			siswaList,
			mapelList: mapelRes?.data || [],
			kbmRows: kbmJadwalRes?.kbmRows || [],
			jadwalRows: kbmJadwalRes?.jadwalRows || [],
			usersList,
			nkRows,
			nklRows,
			absenRows,
			ekskulRows,
			masterEkskulList,
			kkaConfig: appSettingsMap.get('rapor_kka_config') || null,
			kktpList: kktpRes && !kktpRes.error && Array.isArray(kktpRes.data) ? kktpRes.data : [],
			plenoRows,
			lockStatusMap,
			printStatusMap,
			isLockedGlobal,
			lockedAtGlobal,
			semester,
			tahunAjaran,
		});

		return NextResponse.json(payload);
	} catch (error) {
		console.error('Error GET /api/erapor/monitoring:', error);
		return NextResponse.json({ error: error.message || 'Gagal memuat data monitoring E-Rapor' }, { status: 500 });
	}
}
