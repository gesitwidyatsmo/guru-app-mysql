import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
	getOfficialEkskulName,
	isEkskulApplicableForTingkat,
	isEkskulMapel,
	isKkaEkskul,
	normalizeTingkatArray,
} from '@/lib/eraporEkskulUtils';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, requireERaporRole, requireERaporWriteAccess } from '@/lib/eraporAuth';
import { fetchSchoolJenjangFromDb, isMissingColumnError, isMissingRelationError, isValidSerialId } from '@/lib/eraporServerUtils';

const DEFAULT_EKSKUL = [
	{ id: 1, nama_ekskul: 'Pramuka', kategori: 'Wajib', deskripsi_standar: 'Aktif dan tertib mengikuti kegiatan kepramukaan mingguan.', urutan: 1, is_aktif: true, tingkat: [7, 8, 9] },
	{ id: 2, nama_ekskul: 'Tahfidz Al-Qur\'an', kategori: 'Pilihan', deskripsi_standar: 'Disiplin menambah ziyadah dan memutqinkan hafalan Al-Qur\'an.', urutan: 2, is_aktif: true, tingkat: [7, 8, 9] },
	{ id: 3, nama_ekskul: 'Futsal & Olahraga', kategori: 'Pilihan', deskripsi_standar: 'Memiliki sportivitas tinggi, fisik tangguh, dan kerjasama tim yang baik.', urutan: 3, is_aktif: true, tingkat: [7, 8, 9] },
	{ id: 4, nama_ekskul: 'Hadrah & Seni Islami', kategori: 'Pilihan', deskripsi_standar: 'Terampil membawakan lantunan shalawat dan seni hadrah dengan kompak.', urutan: 4, is_aktif: true, tingkat: [7, 8, 9] },
	{ id: 5, nama_ekskul: 'Palang Merah Remaja (PMR)', kategori: 'Pilihan', deskripsi_standar: 'Cekatan, berempati tinggi, dan aktif dalam pertolongan pertama serta kepalangmerahan.', urutan: 5, is_aktif: true, tingkat: [7, 8, 9] },
	{ id: 6, nama_ekskul: 'Seni Baca Al-Qur\'an (Tilawah)', kategori: 'Pilihan', deskripsi_standar: 'Mampu melantunkan ayat suci Al-Qur\'an dengan kaidah tajwid dan nagham yang indah.', urutan: 6, is_aktif: true, tingkat: [7, 8, 9] },
];

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const tingkatParam = searchParams.get('tingkat');

		// 1. Baca tabel master_ekstrakurikuler sebagai sumber primer dan app_settings sebagai pelengkap/fallback
		const [dbRes, appRes] = await Promise.allSettled([
			supabase.from('master_ekstrakurikuler').select('*').order('urutan', { ascending: true }),
			supabase.from('app_settings').select('value').eq('key', 'master_ekstrakurikuler').maybeSingle(),
		]);

		const dbData = dbRes.status === 'fulfilled' ? dbRes.value : null;
		const appData = appRes.status === 'fulfilled' ? appRes.value : null;
		const appList = Array.isArray(appData?.data?.value) ? appData.data.value : null;

		const appTingkatById = new Map();
		const appTingkatByName = new Map();
		(appList || []).forEach((item) => {
			if (item?.id != null && Array.isArray(item.tingkat)) appTingkatById.set(String(item.id), item.tingkat);
			if (item?.nama_ekskul && Array.isArray(item.tingkat)) {
				appTingkatByName.set(String(item.nama_ekskul).trim().toLowerCase(), item.tingkat);
			}
		});

		let rawList = null;
		if (dbData && !dbData.error && Array.isArray(dbData.data)) {
			if (dbData.data.length > 0) {
				rawList = dbData.data.map((row) => ({
					...row,
					tingkat:
						row.tingkat ??
						appTingkatById.get(String(row.id)) ??
						appTingkatByName.get(String(row.nama_ekskul || '').trim().toLowerCase()),
				}));
			} else if (appList) {
				rawList = appList;
			}
		} else if (dbData?.error && !isMissingRelationError(dbData.error)) {
			throw dbData.error;
		} else if (appList) {
			rawList = appList;
		}

		const schoolJenjang = await fetchSchoolJenjangFromDb(supabase);
		const defaultTingkat = schoolJenjang === 'SMA' ? [10, 11, 12] : [7, 8, 9];

		if (!rawList) {
			rawList = DEFAULT_EKSKUL.map((item) => ({ ...item, tingkat: defaultTingkat }));
		}

		const normalized = (rawList || [])
			.filter((e) => !isEkskulMapel(e.nama_ekskul) && !isKkaEkskul(e.nama_ekskul))
			.map((e) => ({
				...e,
				nama_ekskul: getOfficialEkskulName(e.nama_ekskul),
				tingkat: normalizeTingkatArray(e.tingkat, e.nama_ekskul, schoolJenjang),
			}));

		if (tingkatParam) {
			const filtered = normalized.filter((e) =>
				isEkskulApplicableForTingkat(e.nama_ekskul, tingkatParam, e.tingkat)
			);
			return NextResponse.json(filtered);
		}

		return NextResponse.json(normalized);
	} catch (error) {
		console.error('Error GET master-ekskul:', error);
		return NextResponse.json(DEFAULT_EKSKUL);
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth, EDIT_PRIVILEGED_ROLES);
		if (authError) return authError;

		const schoolJenjang = await fetchSchoolJenjangFromDb(supabase);
		const body = await request.json();
		const rawList = Array.isArray(body) ? body : body.list || [];
		const list = rawList
			.filter((e) => Boolean(e?.nama_ekskul && String(e.nama_ekskul).trim()))
			.map((e, idx) => ({
				...e,
				nama_ekskul: String(e.nama_ekskul).trim(),
				kategori: e.kategori || 'Pilihan',
				deskripsi_standar: e.deskripsi_standar || '',
				urutan: e.urutan || idx + 1,
				is_aktif: e.is_aktif ?? true,
				tingkat: normalizeTingkatArray(e.tingkat, e.nama_ekskul, schoolJenjang),
			}));

		const tingkatByName = new Map();
		list.forEach((e) => {
			tingkatByName.set(e.nama_ekskul.toLowerCase(), e.tingkat);
		});

		let syncedList = list;

		// 1. Sinkronkan tabel master_ekstrakurikuler secara sinkron (awaited)
		try {
			const validDbIds = list.map((item) => item.id).filter(isValidSerialId);
			if (validDbIds.length > 0) {
				await supabase
					.from('master_ekstrakurikuler')
					.delete()
					.not('id', 'in', `(${validDbIds.join(',')})`);
			} else {
				await supabase.from('master_ekstrakurikuler').delete().gte('id', 0);
			}

			const toUpdate = list.filter((item) => isValidSerialId(item.id));
			const toInsert = list.filter((item) => !isValidSerialId(item.id));

			if (toUpdate.length > 0) {
				const updateRows = toUpdate.map((item) => ({
					id: item.id,
					nama_ekskul: item.nama_ekskul,
					kategori: item.kategori,
					deskripsi_standar: item.deskripsi_standar,
					urutan: item.urutan,
					is_aktif: item.is_aktif,
					tingkat: item.tingkat,
				}));
				let { error: updErr } = await supabase.from('master_ekstrakurikuler').upsert(updateRows);
				if (updErr && isMissingColumnError(updErr, 'tingkat')) {
					const fallbackUpdateRows = updateRows.map(({ tingkat: _t, ...rest }) => rest);
					const retry = await supabase.from('master_ekstrakurikuler').upsert(fallbackUpdateRows);
					updErr = retry.error;
				}
				if (updErr) throw updErr;
			}

			if (toInsert.length > 0) {
				const insertRows = toInsert.map((item) => ({
					nama_ekskul: item.nama_ekskul,
					kategori: item.kategori,
					deskripsi_standar: item.deskripsi_standar,
					urutan: item.urutan,
					is_aktif: item.is_aktif,
					tingkat: item.tingkat,
				}));
				let { error: insErr } = await supabase.from('master_ekstrakurikuler').insert(insertRows);
				if (insErr && isMissingColumnError(insErr, 'tingkat')) {
					const fallbackInsertRows = insertRows.map(({ tingkat: _t, ...rest }) => rest);
					const retry = await supabase.from('master_ekstrakurikuler').insert(fallbackInsertRows);
					insErr = retry.error;
				}
				if (insErr) throw insErr;
			}

			const { data: freshRows, error: freshErr } = await supabase
				.from('master_ekstrakurikuler')
				.select('*')
				.order('urutan', { ascending: true });
			if (freshErr) throw freshErr;
			if (Array.isArray(freshRows)) {
				syncedList = freshRows.map((row) => ({
					...row,
					tingkat: normalizeTingkatArray(
						row.tingkat ?? tingkatByName.get(String(row.nama_ekskul || '').toLowerCase()),
						row.nama_ekskul,
						schoolJenjang
					),
				}));
			}
		} catch (dbErr) {
			if (!isMissingRelationError(dbErr)) {
				throw dbErr;
			}
			console.warn('Tabel master_ekstrakurikuler belum tersedia, memakai fallback app_settings:', dbErr.message);
		}

		// 2. Simpan ke app_settings setelah ID sinkron
		await supabase.from('app_settings').upsert(
			{
				key: 'master_ekstrakurikuler',
				value: syncedList,
				updated_at: new Date().toISOString(),
			},
			{ onConflict: 'key' }
		);

		return NextResponse.json({
			success: true,
			count: syncedList.length,
			list: syncedList,
		});
	} catch (error) {
		console.error('Error POST master-ekskul:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
