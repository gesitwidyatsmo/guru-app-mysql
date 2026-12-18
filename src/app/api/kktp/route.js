import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { fetchEffectiveKktpList, resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

// GET — Ambil data KKTP efektif untuk semua mapel (otomatis mewarisi periode sebelumnya bila belum diubah)
export async function GET(request) {
	try {
		const { searchParams } = new URL(request.url);
		const reqTa = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';
		const reqSem = searchParams.get('semester');

		const supabase = supabaseAdmin || (await createClient());
		const active = (!reqTa || !reqSem) ? await resolveActiveAcademicPeriod(supabase) : null;
		const tahunAjar = reqTa || active?.tahunAjar || '';
		const semester = reqSem ? parseInt(reqSem, 10) : (active?.semester || 1);

		const { data, error } = await fetchEffectiveKktpList(supabase, {
			tahunAjar,
			semester,
			selectCols: '*, mapel:mapel_id(id, mapel)',
		});

		if (error) throw error;

		return NextResponse.json(data || [], {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('Error GET KKTP:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// PUT / POST — Simpan atau perbarui nilai KKTP per mapel dan tingkatan kelas
export async function PUT(request) {
	try {
		const role = request.headers.get('x-user-role');
		if (role !== 'Admin' && role !== 'Kurikulum') {
			return NextResponse.json({ error: 'Akses Ditolak (Khusus Admin & Kurikulum)' }, { status: 403 });
		}

		const body = await request.json();
		const items = Array.isArray(body) ? body : [body];

		if (items.length === 0) {
			return NextResponse.json({ error: 'Data KKTP tidak boleh kosong' }, { status: 400 });
		}

		const supabase = supabaseAdmin || (await createClient());
		const active = await resolveActiveAcademicPeriod(supabase);

		const rowsToUpsert = items.map((item) => ({
			mapel_id: item.mapel_id,
			tingkat_kelas: item.tingkat_kelas,
			nilai_kktp: item.nilai_kktp !== null && item.nilai_kktp !== '' && !isNaN(Number(item.nilai_kktp)) ? Number(item.nilai_kktp) : null,
			keterangan: item.keterangan || (item.nilai_kktp != null ? String(item.nilai_kktp) : null),
			tahun_ajar_id: item.tahun_ajar_id || active.tahunAjar,
			semester: item.semester ? parseInt(item.semester, 10) : active.semester,
			updated_at: new Date().toISOString(),
		}));

		const { data, error } = await supabase
			.from('kurikulum_kktp')
			.upsert(rowsToUpsert, {
				onConflict: 'mapel_id,tingkat_kelas,tahun_ajar_id,semester',
			})
			.select();

		if (error) throw error;

		return NextResponse.json({ success: true, count: rowsToUpsert.length, data });
	} catch (error) {
		console.error('Error PUT KKTP:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
