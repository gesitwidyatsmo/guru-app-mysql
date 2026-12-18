import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, requireERaporRole, requireERaporWriteAccess } from '@/lib/eraporAuth';
import { isMissingRelationError, isValidSerialId } from '@/lib/eraporServerUtils';

const DEFAULT_TEMPLATES = [
	{
		id: 1,
		kategori: 'Spiritual & Akhlak',
		judul: 'Penguatan Akhlak & Ibadah Santri',
		isi_catatan:
			'Ananda menunjukkan sikap santun, berakhlak mulia, serta konsisten dalam menjalankan ibadah dan kegiatan keagamaan. Pertahankan keteladanan ini baik di lingkungan sekolah, asrama, maupun keluarga.',
		urutan: 1,
	},
	{
		id: 2,
		kategori: 'Prestasi & Akademik',
		judul: 'Prestasi Akademik Unggul',
		isi_catatan:
			'Ananda menunjukkan capaian akademik yang sangat baik dan aktif berpartisipasi dalam pembelajaran. Terus kembangkan rasa ingin tahu, daya nalar kritis, serta sikap rendah hati.',
		urutan: 2,
	},
	{
		id: 3,
		kategori: 'Prestasi & Akademik',
		judul: 'Konsistensi Belajar & Bernalar Kritis',
		isi_catatan:
			'Perkembangan belajar Ananda sangat konsisten di berbagai mata pelajaran. Pertahankan semangat belajar, ketekunan berdiskusi, dan kreativitas untuk meraih prestasi yang lebih tinggi.',
		urutan: 3,
	},
	{
		id: 4,
		kategori: 'Kemandirian & Kedisiplinan',
		judul: 'Penguatan Kedisiplinan & Tanggung Jawab',
		isi_catatan:
			'Ananda memiliki potensi belajar yang baik. Dengan meningkatkan kedisiplinan waktu, keteraturan kehadiran, serta kemandirian dalam menyelesaikan tugas, capaian belajar Ananda akan semakin optimal.',
		urutan: 4,
	},
	{
		id: 5,
		kategori: 'Sosial & Gotong Royong',
		judul: 'Kolaborasi & Kepedulian Sosial',
		isi_catatan:
			'Ananda mampu bekerja sama dengan baik, peduli terhadap teman, dan aktif berkontribusi dalam kegiatan kelas. Terus kembangkan jiwa kepemimpinan serta sikap saling menghargai.',
		urutan: 5,
	},
	{
		id: 6,
		kategori: 'Motivasi & Pendampingan',
		judul: 'Dorongan Fokus & Pendampingan Belajar',
		isi_catatan:
			'Ananda memiliki potensi yang dapat terus dikembangkan. Perbanyak mengulang materi pelajaran dan jangan ragu bertanya kepada guru, serta perlu pendampingan bersama antara sekolah dan orang tua.',
		urutan: 6,
	},
	{
		id: 7,
		kategori: 'Kenaikan & Kelulusan',
		judul: 'Apresiasi Akhir Tahun Ajaran',
		isi_catatan:
			'Selamat atas pencapaian Ananda selama satu tahun ajaran ini. Terus jaga semangat belajar, kedisiplinan, dan akhlak terpuji sebagai bekal untuk melangkah ke jenjang berikutnya.',
		urutan: 7,
	},
];

function deduplicateTemplates(list = []) {
	const seen = new Set();
	const result = [];
	for (const item of list) {
		if (!item) continue;
		const isi = String(item.isi_catatan || '').trim();
		if (!isi) continue;
		const kat = String(item.kategori || 'Motivasi & Pendampingan').trim();
		const judul = String(item.judul || 'Catatan Pembinaan').trim();
		const key = `${kat.toLowerCase()}::${judul.toLowerCase()}`;
		if (seen.has(key)) continue;
		seen.add(key);
		result.push({
			...item,
			kategori: kat,
			judul,
			isi_catatan: isi,
		});
	}
	return result;
}

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		// 1. Coba dari tabel master_template_catatan
		try {
			const { data: templates, error: dbErr } = await supabase
				.from('master_template_catatan')
				.select('*')
				.order('urutan', { ascending: true });

			if (!dbErr && Array.isArray(templates) && templates.length > 0) {
				return NextResponse.json(deduplicateTemplates(templates));
			}
		} catch {
			// fallback ke app_settings
		}

		// 2. Coba dari app_settings
		try {
			const { data: appSet } = await supabase
				.from('app_settings')
				.select('value')
				.eq('key', 'master_template_catatan')
				.maybeSingle();

			if (appSet?.value && Array.isArray(appSet.value)) {
				return NextResponse.json(deduplicateTemplates(appSet.value));
			}
		} catch {
			// fallback default
		}

		return NextResponse.json(DEFAULT_TEMPLATES);
	} catch (error) {
		console.error('Error GET template-catatan:', error);
		return NextResponse.json(DEFAULT_TEMPLATES);
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth, EDIT_PRIVILEGED_ROLES);
		if (authError) return authError;

		const body = await request.json();
		const rawList = (Array.isArray(body) ? body : body.list || []).filter(
			(item) => item && String(item.isi_catatan || '').trim().length > 0
		);
		const list = deduplicateTemplates(rawList);

		let syncedList = list.map((item, idx) => ({
			...item,
			kategori: item.kategori || 'Motivasi & Pendampingan',
			judul: String(item.judul || 'Catatan Pembinaan').trim(),
			isi_catatan: String(item.isi_catatan || '').trim(),
			urutan: item.urutan || idx + 1,
			is_aktif: item.is_aktif ?? true,
		}));

		// Sinkronisasi penuh ke tabel master_template_catatan (menghindari overflow SERIAL dari Date.now() dan menjalankan DELETE nyata)
		try {
			const validExistingIds = syncedList.map((item) => item.id).filter(isValidSerialId);
			if (validExistingIds.length > 0) {
				await supabase
					.from('master_template_catatan')
					.delete()
					.not('id', 'in', `(${validExistingIds.join(',')})`);
			} else {
				await supabase.from('master_template_catatan').delete().gte('id', 0);
			}

			const toUpdate = syncedList.filter((item) => isValidSerialId(item.id));
			const toInsert = syncedList.filter((item) => !isValidSerialId(item.id));

			if (toUpdate.length > 0) {
				const { error: updErr } = await supabase.from('master_template_catatan').upsert(
					toUpdate.map((item) => ({
						id: item.id,
						kategori: item.kategori,
						judul: item.judul,
						isi_catatan: item.isi_catatan,
						urutan: item.urutan,
						is_aktif: item.is_aktif,
					}))
				);
				if (updErr) throw updErr;
			}

			if (toInsert.length > 0) {
				const { error: insErr } = await supabase.from('master_template_catatan').insert(
					toInsert.map((item) => ({
						kategori: item.kategori,
						judul: item.judul,
						isi_catatan: item.isi_catatan,
						urutan: item.urutan,
						is_aktif: item.is_aktif,
					}))
				);
				if (insErr) throw insErr;
			}

			const { data: freshRows, error: freshErr } = await supabase
				.from('master_template_catatan')
				.select('*')
				.order('urutan', { ascending: true });
			if (freshErr) throw freshErr;
			if (Array.isArray(freshRows)) {
				syncedList = freshRows;
			}
		} catch (dbErr) {
			if (!isMissingRelationError(dbErr)) {
				throw dbErr;
			}
			console.warn('Tabel master_template_catatan belum tersedia, memakai fallback app_settings:', dbErr.message);
		}

		// Simpan salinan kanonik ke app_settings
		await supabase.from('app_settings').upsert(
			{
				key: 'master_template_catatan',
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
		console.error('Error POST template-catatan:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
