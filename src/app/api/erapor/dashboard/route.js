import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { isEkskulMapel } from '@/lib/eraporEkskulUtils';
import { getERaporAuth, getWaliClassesForUser, PRIVILEGED_ROLES, requireERaporRole } from '@/lib/eraporAuth';
import {
	fetchAllQueryRows,
	fetchPeriodKbmAndJadwal,
	fetchScopedRaporTp,
	fetchStudentsForKelasPeriod,
} from '@/lib/eraporServerUtils';
import { extractTingkat } from '@/utils/erapor';

export const dynamic = 'force-dynamic';

const orderById = (q, col = 'id') => (typeof q?.order === 'function' ? q.order(col, { ascending: true }) : q);
const hasKualitatifDesc = (row) => {
	if (row?.deskripsi_tertinggi === undefined && row?.deskripsi_terendah === undefined) return true;
	return Boolean(String(row.deskripsi_tertinggi || '').trim() || String(row.deskripsi_terendah || '').trim());
};

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { role, userId } = auth;
		const { searchParams } = new URL(request.url);
		let semester = parseInt(searchParams.get('semester') || '1', 10);
		let tahunAjaran = searchParams.get('tahun_ajaran');

		if (!tahunAjaran) {
			const { data: taAktif } = await supabase
				.from('tahun_ajar')
				.select('nama, semester')
				.eq('is_aktif', true)
				.maybeSingle();
			if (taAktif) {
				tahunAjaran = taAktif.nama;
				semester = taAktif.semester;
			}
		}

		// 1. Cek Wali Kelas Info (konsisten: id_wali_kelas, tabel wali_kelas, & teks kelas.wali_kelas)
		let waliKelasInfo = null;
		let waliKelasList = [];
		if (userId) {
			waliKelasList = await getWaliClassesForUser(supabase, {
				userId,
				userName: auth.userName,
				tahunAjar: tahunAjaran || '',
			});
			const targetKls = waliKelasList[0] || null;
			if (targetKls) {
				const [
					activeSiswaRes,
					presCountRes,
					eksCountRes,
					nilaiKuantitatifRes,
					nilaiKualitatifRes,
					allMapelRes,
					kbmJadwalRes,
				] = await Promise.all([
					fetchStudentsForKelasPeriod(supabase, {
						kelasId: targetKls.id,
						kelasNama: targetKls.nama_kelas,
						tahunAjaran,
						semester,
						columns: ['id'],
					}),
					fetchAllQueryRows(() =>
						orderById(
							supabase
								.from('rapor_ketidakhadiran')
								.select('siswa_id')
								.eq('kelas_id', targetKls.id)
								.eq('semester', semester)
								.eq('tahun_ajaran', tahunAjaran)
						)
					),
					fetchAllQueryRows(() =>
						orderById(
							supabase
								.from('rapor_ekstrakurikuler')
								.select('siswa_id, predikat, keterangan')
								.eq('kelas_id', targetKls.id)
								.eq('semester', semester)
								.eq('tahun_ajaran', tahunAjaran)
						)
					),
					fetchAllQueryRows(() =>
						orderById(
							supabase
								.from('rapor_nilai_kuantitatif')
								.select('mapel_id, siswa_id')
								.eq('kelas_id', targetKls.id)
								.eq('semester', semester)
								.eq('tahun_ajaran', tahunAjaran)
						)
					),
					fetchAllQueryRows(() =>
						orderById(
							supabase
								.from('rapor_nilai_kualitatif')
								.select('mapel_id, siswa_id, deskripsi_tertinggi, deskripsi_terendah')
								.eq('kelas_id', targetKls.id)
								.eq('semester', semester)
								.eq('tahun_ajaran', tahunAjaran)
						)
					),
					supabase.from('mapel').select('id, mapel, nama_resmi, kelompok'),
					fetchPeriodKbmAndJadwal(supabase, {
						tahunAjar: tahunAjaran,
						semester,
						kelas: targetKls.nama_kelas,
						selectFields: 'mapel, tahun_ajar, semester',
					}),
				]);

				const activeSiswaIds = new Set((activeSiswaRes.data || []).map((s) => String(s.id)));
				const totalSiswaAktif = activeSiswaIds.size;

				const classMapelNames = new Set([
					...(kbmJadwalRes.jadwalRows || []).map((j) => j.mapel).filter(Boolean),
					...(kbmJadwalRes.kbmRows || []).map((k) => k.mapel).filter(Boolean),
				]);

				const nkActiveByMapel = new Map();
				(nilaiKuantitatifRes.data || []).forEach((r) => {
					if (!activeSiswaIds.has(String(r.siswa_id))) return;
					if (!nkActiveByMapel.has(r.mapel_id)) nkActiveByMapel.set(r.mapel_id, new Set());
					nkActiveByMapel.get(r.mapel_id).add(String(r.siswa_id));
				});

				const nklActiveByMapel = new Map();
				(nilaiKualitatifRes.data || []).forEach((r) => {
					if (!activeSiswaIds.has(String(r.siswa_id))) return;
					if (!hasKualitatifDesc(r)) return;
					if (!nklActiveByMapel.has(r.mapel_id)) nklActiveByMapel.set(r.mapel_id, new Set());
					nklActiveByMapel.get(r.mapel_id).add(String(r.siswa_id));
				});

				// Hitung hanya mapel intrakurikuler aktif pada rombel ini
				const intraMapels = (allMapelRes.data || []).filter((m) => {
					if (m.id === 'MP-ASW' || m.id === 'MP-KHOT' || m.kelompok === 'Ekskul' || isEkskulMapel(m.id, m)) {
						return false;
					}
					if (classMapelNames.size === 0) return true;
					return (
						classMapelNames.has(m.mapel) ||
						classMapelNames.has(m.nama_resmi) ||
						nkActiveByMapel.has(m.id) ||
						nklActiveByMapel.has(m.id)
					);
				});

				let mapelKuantitatifDone = 0;
				let mapelKualitatifDone = 0;
				let mapelLengkapDone = 0;

				intraMapels.forEach((m) => {
					const qDone = totalSiswaAktif > 0 && (nkActiveByMapel.get(m.id)?.size || 0) >= totalSiswaAktif;
					const klDone = totalSiswaAktif > 0 && (nklActiveByMapel.get(m.id)?.size || 0) >= totalSiswaAktif;
					if (qDone) mapelKuantitatifDone += 1;
					if (klDone) mapelKualitatifDone += 1;
					if (qDone && klDone) mapelLengkapDone += 1;
				});

				const uniquePresSiswa = new Set(
					(presCountRes.data || []).map((r) => String(r.siswa_id)).filter((sid) => activeSiswaIds.has(sid))
				).size;
				const uniqueEksSiswa = new Set(
					(eksCountRes.data || [])
						.filter((r) => Boolean(String(r.predikat || '').trim() || String(r.keterangan || '').trim()))
						.map((r) => String(r.siswa_id))
						.filter((sid) => activeSiswaIds.has(sid))
				).size;

				waliKelasInfo = {
					is_wali: true,
					id: targetKls.id,
					kelas_id: targetKls.id,
					nama_kelas: targetKls.nama_kelas,
					total_siswa: totalSiswaAktif,
					presensi_count: uniquePresSiswa,
					ekskul_count: uniqueEksSiswa,
					mapel_masuk_count: mapelKuantitatifDone,
					mapel_kuantitatif_count: mapelKuantitatifDone,
					mapel_kualitatif_count: mapelKualitatifDone,
					mapel_lengkap_count: mapelLengkapDone,
					total_mapel: intraMapels.length,
				};
			}
		}

		// 2. Progres Guru Mapel
		let guruKbmProgress = [];
		let totalSiswaGuru = 0;
		let totalMapelGuru = 0;
		let totalKelasGuru = 0;
		let totalKuantitatifGuru = 0;
		let totalKualitatifGuru = 0;
		const taughtTpPairKeys = new Set();

		if (userId) {
			const { kbmRows: periodKbmRows, jadwalRows: periodJdwRows } = await fetchPeriodKbmAndJadwal(supabase, {
				tahunAjar: tahunAjaran,
				semester,
				userId,
				selectFields: 'kelas, mapel, tahun_ajar, semester',
			});

			const combinedRaw = [...periodKbmRows, ...periodJdwRows];
			const seenKey = new Set();
			const kbmRows = [];
			for (const r of combinedRaw) {
				if (!r.kelas || !r.mapel) continue;
				const k = `${r.kelas}__${r.mapel}`;
				if (!seenKey.has(k)) {
					seenKey.add(k);
					kbmRows.push(r);
				}
			}

			if (kbmRows.length > 0) {
				const uniqueClasses = [...new Set(kbmRows.map((r) => r.kelas).filter(Boolean))];
				const uniqueMapelNames = [...new Set(kbmRows.map((r) => r.mapel).filter(Boolean))];

				totalKelasGuru = uniqueClasses.length;
				totalMapelGuru = uniqueMapelNames.length;

				const [{ data: klsList }, { data: mplList }, { data: siswaData }] = await Promise.all([
					supabase.from('kelas').select('id, nama_kelas').in('nama_kelas', uniqueClasses),
					supabase.from('mapel').select('id, mapel, nama_resmi, kelompok'),
					supabase.from('siswa').select('id, kelas').in('kelas', uniqueClasses).eq('status', 'Aktif'),
				]);

				const kelasMap = Object.fromEntries((klsList || []).map((k) => [k.nama_kelas, k.id]));
				const activeIdsByKelasId = {};
				const countByKelas = {};
				(siswaData || []).forEach((s) => {
					countByKelas[s.kelas] = (countByKelas[s.kelas] || 0) + 1;
					const kId = kelasMap[s.kelas];
					if (kId) {
						if (!activeIdsByKelasId[kId]) activeIdsByKelasId[kId] = new Set();
						activeIdsByKelasId[kId].add(String(s.id));
					}
				});
				totalSiswaGuru = (siswaData || []).length;

				const mapelMap = {};
				(mplList || []).forEach((m) => {
					mapelMap[m.mapel] = m;
					if (m.nama_resmi) mapelMap[m.nama_resmi] = m;
				});

				const classIds = Object.values(kelasMap);
				const mapelIds = (mplList || []).map((m) => m.id);

				const [nkRes, nklRes] = await Promise.all([
					classIds.length > 0 && mapelIds.length > 0
						? fetchAllQueryRows(() =>
								orderById(
									supabase
										.from('rapor_nilai_kuantitatif')
										.select('kelas_id, mapel_id, siswa_id')
										.in('kelas_id', classIds)
										.in('mapel_id', mapelIds)
										.eq('semester', semester)
										.eq('tahun_ajaran', tahunAjaran)
								)
						  )
						: { data: [] },
					classIds.length > 0 && mapelIds.length > 0
						? fetchAllQueryRows(() =>
								orderById(
									supabase
										.from('rapor_nilai_kualitatif')
										.select('kelas_id, mapel_id, siswa_id, deskripsi_tertinggi, deskripsi_terendah')
										.in('kelas_id', classIds)
										.in('mapel_id', mapelIds)
										.eq('semester', semester)
										.eq('tahun_ajaran', tahunAjaran)
								)
						  )
						: { data: [] },
				]);

				const nkSetMap = {};
				(nkRes.data || []).forEach((row) => {
					if (!activeIdsByKelasId[row.kelas_id]?.has(String(row.siswa_id))) return;
					const k = `${row.kelas_id}_${row.mapel_id}`;
					if (!nkSetMap[k]) nkSetMap[k] = new Set();
					nkSetMap[k].add(String(row.siswa_id));
				});

				const nklSetMap = {};
				(nklRes.data || []).forEach((row) => {
					if (!activeIdsByKelasId[row.kelas_id]?.has(String(row.siswa_id))) return;
					if (!hasKualitatifDesc(row)) return;
					const k = `${row.kelas_id}_${row.mapel_id}`;
					if (!nklSetMap[k]) nklSetMap[k] = new Set();
					nklSetMap[k].add(String(row.siswa_id));
				});

				guruKbmProgress = kbmRows.map((row) => {
					const kId = kelasMap[row.kelas];
					const mplObj = mapelMap[row.mapel];
					const mId = mplObj?.id;
					const tingkatNum = extractTingkat(row.kelas);
					if (mId && tingkatNum) {
						taughtTpPairKeys.add(`${mId}::${tingkatNum}`);
					}
					const sTotal = countByKelas[row.kelas] || 0;
					const key = `${kId}_${mId}`;
					const nkCount = nkSetMap[key]?.size || 0;
					const nklCount = nklSetMap[key]?.size || 0;

					totalKuantitatifGuru += nkCount;
					totalKualitatifGuru += nklCount;

					const isEkskulSubject = mId === 'MP-ASW' || mId === 'MP-KHOT' || isEkskulMapel(mId || row.mapel, mplObj);
					const isKuantitatifDone = sTotal > 0 && nkCount >= sTotal;
					const isKualitatifDone = isEkskulSubject
						? isKuantitatifDone
						: sTotal > 0 && nklCount >= sTotal;
					const isFullDone = isKuantitatifDone && isKualitatifDone;

					return {
						kelas: row.kelas,
						kelas_id: kId,
						mapel: row.mapel,
						mapel_nama_resmi: mplObj?.nama_resmi || row.mapel,
						mapel_id: mId,
						is_ekskul: isEkskulSubject,
						total_siswa: sTotal,
						nilai_kuantitatif: nkCount,
						nilai_kualitatif: isEkskulSubject && isKuantitatifDone ? nkCount : nklCount,
						is_kuantitatif_done: isKuantitatifDone,
						is_kualitatif_done: isKualitatifDone,
						is_fully_done: isFullDone,
					};
				});
			}
		}

		let tpCount = 0;
		if (PRIVILEGED_ROLES.has(role)) {
			const { count } = await supabase
				.from('rapor_tp')
				.select('id', { count: 'exact', head: true });
			tpCount = count || 0;
		} else if (taughtTpPairKeys.size > 0) {
			const taughtMapelIds = [...new Set([...taughtTpPairKeys].map((k) => k.split('::')[0]))];
			const { data: tpRows } = await fetchScopedRaporTp(supabase, {
				selectCols: 'id, mapel_id, tingkat, id_user',
				fallbackSelectCols: 'id, mapel_id, tingkat',
				mapelIds: taughtMapelIds,
				ownerUserId: userId,
			});
			tpCount = (tpRows || []).filter((tp) => taughtTpPairKeys.has(`${tp.mapel_id}::${tp.tingkat}`)).length;
		} else if (userId) {
			const { count } = await supabase
				.from('rapor_tp')
				.select('id', { count: 'exact', head: true })
				.eq('id_user', userId);
			tpCount = count || 0;
		}

		return NextResponse.json({
			role: role || 'Guru',
			is_guru: role === 'Guru' || role === 'Wali Kelas',
			is_wali_kelas: Boolean(waliKelasInfo?.is_wali),
			wali_kelas_info: waliKelasInfo,
			wali_kelas_list: waliKelasList.map((k) => ({ id: k.id, nama_kelas: k.nama_kelas })),
			guru_kbm_progress: guruKbmProgress,
			tp_count: tpCount,
			total_siswa: totalSiswaGuru,
			total_mapel: totalMapelGuru,
			total_kelas: totalKelasGuru,
			kuantitatif_count: totalKuantitatifGuru,
			kualitatif_count: totalKualitatifGuru,
			tahun_ajaran: tahunAjaran,
			semester,
		});
	} catch (error) {
		console.error('Error GET rapor dashboard progress:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
