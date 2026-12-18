import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

function generateKBMId() {
	return 'KBM-' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase();
}

async function resolveKbmAuth(req, db) {
	const auth = await getERaporAuth(req, db);
	const role = auth?.role || req.headers.get('x-user-role');
	const userId = auth?.userId || req.headers.get('x-user-id');
	return { role, userId };
}

async function resolveTargetTahunAjar(db, reqTahunAjar = '') {
	let tahunAjar = String(reqTahunAjar || '').trim();
	if (!tahunAjar) {
		const active = await resolveActiveAcademicPeriod(db);
		tahunAjar = active.tahunAjar;
	}
	return tahunAjar;
}

// 1. GET: Ambil baris penugasan kelas+mapel secara eksplisit sesuai tahun ajar aktif/diminta
// (Penugasan KBM berlaku sama untuk Semester 1 dan Semester 2 pada tahun ajar yang sama)
export async function GET(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const { role, userId } = await resolveKbmAuth(req, supabase);

		if ((role !== 'Guru' && role !== 'Wali Kelas') || !userId) {
			return NextResponse.json({ error: 'Akses Ditolak: Hanya Guru yang dapat melihat Profil Ajarnya.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const showAll = searchParams.get('all') === 'true';
		const reqTa = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';

		let query = supabase
			.from('guru_kbm')
			.select('id_kbm, kelas, mapel, tahun_ajar, semester')
			.eq('id_user', userId)
			.order('kelas', { ascending: true })
			.order('mapel', { ascending: true });

		if (!showAll) {
			const tahunAjar = await resolveTargetTahunAjar(supabase, reqTa);
			if (tahunAjar) query = query.eq('tahun_ajar', tahunAjar);
		}

		const { data: myRows, error } = await query;

		if (error) throw error;

		// Deduplikasi bila ada entri kembar beda semester di tahun ajar yang sama
		const seen = new Set();
		const dedupedRows = [];
		for (const row of myRows || []) {
			const key = `${String(row.kelas || '').trim().toLowerCase()}::${String(row.mapel || '').trim().toLowerCase()}::${row.tahun_ajar || ''}`;
			if (seen.has(key)) continue;
			seen.add(key);
			dedupedRows.push(row);
		}

		return NextResponse.json(dedupedRows, {
			status: 200,
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('Error GET KBM Mandiri:', error);
		return NextResponse.json({ error: 'Terjadi kegagalan penarikan data.' }, { status: 500 });
	}
}

// 2. POST: Insert satu baris penugasan secara spesifik pada tahun ajar aktif/diminta
export async function POST(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const { role, userId } = await resolveKbmAuth(req, supabase);

		if ((role !== 'Guru' && role !== 'Wali Kelas') || !userId) {
			return NextResponse.json({ error: 'Akses Ditolak.' }, { status: 403 });
		}

		const body = await req.json();
		const { kelas, mapel } = body;

		if (!kelas || !mapel) {
			return NextResponse.json({ error: 'Kelas dan Mapel harus diisi lengkap.' }, { status: 400 });
		}

		const tahunAjar = await resolveTargetTahunAjar(
			supabase,
			body.tahun_ajar || body.tahun_ajaran
		);

		// Cek apakah kombinasi kelas+mapel pada tahun ajar ini sudah ada (lintas semester)
		const { data: existingList } = await supabase
			.from('guru_kbm')
			.select('id_kbm')
			.eq('id_user', userId)
			.eq('kelas', kelas)
			.eq('mapel', mapel)
			.eq('tahun_ajar', tahunAjar)
			.limit(1);

		if (existingList && existingList.length > 0) {
			return NextResponse.json({ error: 'Anda sudah mendaftarkan mapel ini di kelas tersebut pada tahun ajar ini.' }, { status: 409 });
		}

		const rowToInsert = {
			id_kbm: generateKBMId(),
			id_user: userId,
			kelas,
			mapel,
			tahun_ajar: tahunAjar,
			semester: 1,
		};

		const { error: insertError } = await supabase.from('guru_kbm').insert([rowToInsert]);

		if (insertError) throw insertError;

		return NextResponse.json(
			{ success: true, message: 'Penugasan berhasil ditambahkan.', data: rowToInsert },
			{ status: 201 }
		);
	} catch (error) {
		console.error('Error POST KBM Mandiri:', error);
		return NextResponse.json({ error: 'Kegagalan menyimpan penugasan.' }, { status: 500 });
	}
}

// 3. DELETE: Hapus spesifik satu baris penugasan
export async function DELETE(req) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const { role, userId } = await resolveKbmAuth(req, supabase);

		if ((role !== 'Guru' && role !== 'Wali Kelas') || !userId) {
			return NextResponse.json({ error: 'Akses Ditolak.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const id_kbm = searchParams.get('id_kbm');

		if (!id_kbm) {
			return NextResponse.json({ error: 'ID penugasan tak ditemukan.' }, { status: 400 });
		}

		// Memastikan hanya bisa menghapus miliknya sendiri
		const { error } = await supabase
			.from('guru_kbm')
			.delete()
			.match({ id_kbm, id_user: userId });

		if (error) throw error;

		return NextResponse.json({ success: true, message: 'Hak mengajar kelas ini berhasil dicabut.' }, { status: 200 });
	} catch (error) {
		console.error('Error DELETE KBM Mandiri:', error);
		return NextResponse.json({ error: 'Pencabutan penugasan gagal.' }, { status: 500 });
	}
}
