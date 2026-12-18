import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth } from '@/lib/eraporAuth';

export const dynamic = 'force-dynamic';

// GET - List semua tahun ajar
export async function GET() {
	try {
		const db = supabaseAdmin || (await createClient());
		const { data, error } = await db
			.from('tahun_ajar')
			.select('*')
			.order('nama', { ascending: false })
			.order('semester', { ascending: true });

		if (error) throw error;

		return NextResponse.json(data || [], {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('GET tahun_ajar error:', error);
		return NextResponse.json({ error: 'Gagal mengambil data tahun ajar' }, { status: 500 });
	}
}

// POST - Buat tahun ajar baru (Admin & Kurikulum)
export async function POST(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const role = auth?.role;
		if (!role || !EDIT_PRIVILEGED_ROLES.has(role)) {
			return NextResponse.json({ error: 'Akses ditolak: khusus Admin dan Kurikulum' }, { status: 403 });
		}

		const body = await req.json();
		const { nama, semester, tanggal_mulai, tanggal_selesai } = body;

		if (!nama || !semester) {
			return NextResponse.json({ error: 'nama dan semester wajib diisi' }, { status: 400 });
		}

		const id = `TA-${nama.replace('/', '-')}-S${semester}`;

		const { data, error } = await db
			.from('tahun_ajar')
			.insert({
				id,
				nama,
				semester: parseInt(semester),
				is_aktif: false,
				tanggal_mulai: tanggal_mulai || null,
				tanggal_selesai: tanggal_selesai || null,
			})
			.select();

		if (error) {
			if (error.code === '23505') {
				return NextResponse.json({ error: `Tahun Ajar ${nama} Semester ${semester} sudah ada` }, { status: 409 });
			}
			throw error;
		}
		if (!data || data.length === 0) {
			return NextResponse.json({ error: 'Gagal menyimpan tahun ajar (tidak ada baris dibuat).' }, { status: 500 });
		}

		return NextResponse.json({ success: true, id, data: data[0] }, { status: 201 });
	} catch (error) {
		console.error('POST tahun_ajar error:', error);
		return NextResponse.json({ error: 'Gagal membuat tahun ajar' }, { status: 500 });
	}
}
