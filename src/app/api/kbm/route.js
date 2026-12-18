import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

function generateKBMId() {
	return 'KBM-' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase();
}

async function resolveAuthRole(req, db) {
	const auth = await getERaporAuth(req, db);
	return auth?.role || req.headers.get('x-user-role') || '';
}

// ---------------------------------------------------------------------------
// METHOD GET - Ambil Seluruh Data Penugasan Mengajar + Nama Guru (Join Tabel)
// Penugasan KBM berlaku per Tahun Ajar (sama untuk Semester 1 & Semester 2).
// ---------------------------------------------------------------------------
export async function GET(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const role = await resolveAuthRole(req, supabase);
		if (role !== 'Admin' && role !== 'Kepala Sekolah' && role !== 'Kurikulum' && role !== 'Superadmin') {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin, Kepala Sekolah, dan Kurikulum.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const showAll = searchParams.get('all') === 'true';
		let tahunAjar = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';

		if (!showAll && !tahunAjar) {
			const active = await resolveActiveAcademicPeriod(supabase);
			tahunAjar = active.tahunAjar;
		}

		let kbmQuery = supabase
			.from('guru_kbm')
			.select(`
				id_kbm,
				id_user,
				kelas,
				mapel,
				tahun_ajar,
				semester,
				users!guru_kbm_id_user_fkey(username, nama_lengkap)
			`);

		// Pembatas KBM hanya tahun_ajar (semester 1 dan 2 disamakan)
		if (!showAll && tahunAjar) {
			kbmQuery = kbmQuery.eq('tahun_ajar', tahunAjar);
		}

		const { data: kbmData, error } = await kbmQuery;

		if (error) throw error;

		// Deduplikasi jika ada entri kembar beda semester pada tahun ajar yang sama
		const seen = new Set();
		const result = [];
		for (const r of kbmData || []) {
			const taVal = r.tahun_ajar || '';
			const key = `${r.id_user || ''}::${String(r.kelas || '').trim().toLowerCase()}::${String(r.mapel || '').trim().toLowerCase()}::${taVal}`;
			if (seen.has(key)) continue;
			seen.add(key);
			result.push({
				id_kbm: r.id_kbm,
				id_user: r.id_user,
				username: r.users?.username || 'Akun Terhapus',
				nama_guru: r.users?.nama_lengkap || 'Akun Terhapus',
				kelas: r.kelas,
				mapel: r.mapel,
				tahun_ajar: taVal,
				semester: r.semester || 1,
			});
		}

		result.sort((a, b) => a.nama_guru.localeCompare(b.nama_guru));

		return NextResponse.json(result, {
			status: 200,
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('Error GET Penugasan:', error);
		return NextResponse.json({ error: 'Terjadi kegagalan penarikan data relasional.' }, { status: 500 });
	}
}

// ---------------------------------------------------------------------------
// METHOD POST - Menugaskan Kombinasi (Satu atau banyak row) KBM
// ---------------------------------------------------------------------------
export async function POST(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const role = await resolveAuthRole(req, supabase);
		if (role !== 'Admin' && role !== 'Kurikulum' && role !== 'Superadmin') {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin dan Kurikulum.' }, { status: 403 });
		}

		const body = await req.json();
		const assignments = Array.isArray(body) ? body : [body];

		if (assignments.length === 0) {
			return NextResponse.json({ error: 'Data penugasan tidak terbaca.' }, { status: 400 });
		}

		const active = await resolveActiveAcademicPeriod(supabase);
		const targetTahunAjarSet = new Set();

		const normalizedTasks = assignments.map((task) => {
			const ta = String(task.tahun_ajar || task.tahun_ajaran || active.tahunAjar || '2026/2027').trim();
			targetTahunAjarSet.add(ta);
			return {
				id_user: task.id_user,
				kelas: String(task.kelas || '').trim(),
				mapel: String(task.mapel || '').trim(),
				tahun_ajar: ta,
				// Kolom semester tetap diisi 1 untuk kompatibilitas skema DB, namun KBM dibatasi per tahun_ajar saja
				semester: 1,
			};
		});

		if (normalizedTasks.some((t) => !t.id_user || !t.kelas || !t.mapel)) {
			return NextResponse.json({ error: 'Guru, kelas, dan mapel wajib diisi untuk setiap penugasan.' }, { status: 400 });
		}

		// Cek duplikasi pada tahun_ajar yang sama (lintas semester)
		const { data: existingRows, error: existErr } = await supabase
			.from('guru_kbm')
			.select('id_user, kelas, mapel, tahun_ajar')
			.in('tahun_ajar', [...targetTahunAjarSet]);
		if (existErr) throw existErr;

		const existingKeys = new Set(
			(existingRows || []).map(
				(r) => `${r.id_user}::${String(r.kelas || '').trim().toLowerCase()}::${String(r.mapel || '').trim().toLowerCase()}::${String(r.tahun_ajar || '').trim()}`
			)
		);

		const rowsToInsert = [];
		const seenBatch = new Set();
		for (const t of normalizedTasks) {
			const key = `${t.id_user}::${t.kelas.toLowerCase()}::${t.mapel.toLowerCase()}::${t.tahun_ajar}`;
			if (existingKeys.has(key) || seenBatch.has(key)) continue;
			seenBatch.add(key);
			rowsToInsert.push({
				id_kbm: generateKBMId(),
				...t,
			});
		}

		if (rowsToInsert.length === 0) {
			return NextResponse.json(
				{ error: 'Semua penugasan yang dikirim sudah terdaftar pada tahun ajar tersebut.' },
				{ status: 409 }
			);
		}

		const { error } = await supabase.from('guru_kbm').insert(rowsToInsert);
		if (error) throw error;

		return NextResponse.json(
			{
				success: true,
				inserted: rowsToInsert.length,
				skipped: normalizedTasks.length - rowsToInsert.length,
				message: `${rowsToInsert.length} penugasan mengajar telah berhasil diformalkan.`,
			},
			{ status: 201 }
		);
	} catch (error) {
		console.error('Error POST KBM:', error);
		return NextResponse.json({ error: 'Terjadi kegagalan perekaman database.' }, { status: 500 });
	}
}

// ---------------------------------------------------------------------------
// METHOD DELETE - Mencabut satu jam mengajar guru
// ---------------------------------------------------------------------------
export async function DELETE(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const role = await resolveAuthRole(req, supabase);
		if (role !== 'Admin' && role !== 'Kurikulum' && role !== 'Superadmin') {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin dan Kurikulum.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const id_kbm = searchParams.get('id_kbm');

		if (!id_kbm) {
			return NextResponse.json({ error: 'ID penugasan / Row tak ditemukan.' }, { status: 400 });
		}

		const { error } = await supabase.from('guru_kbm').delete().eq('id_kbm', id_kbm);

		if (error) throw error;

		return NextResponse.json({ success: true, message: 'Hak mengajar kelas ini berhasil dicabut.' }, { status: 200 });
	} catch (error) {
		console.error('Error DELETE KBM:', error);
		return NextResponse.json({ error: 'Pencabutan wewenang gagal.' }, { status: 500 });
	}
}
