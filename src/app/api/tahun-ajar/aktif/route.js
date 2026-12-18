import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth } from '@/lib/eraporAuth';

export const dynamic = 'force-dynamic';

// GET - Ambil periode yang sedang aktif
export async function GET() {
	try {
		const db = supabaseAdmin || (await createClient());
		const { data, error } = await db
			.from('tahun_ajar')
			.select('*')
			.eq('is_aktif', true)
			.single();

		if (error && error.code !== 'PGRST116') throw error;

		// Fallback jika tidak ada yang aktif
		if (!data) {
			return NextResponse.json(
				{ nama: '2026/2027', semester: 1, id: 'TA-2026-S1', is_aktif: true },
				{ headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
			);
		}

		return NextResponse.json(data, {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('GET tahun_ajar/aktif error:', error);
		return NextResponse.json({ error: 'Gagal mengambil periode aktif' }, { status: 500 });
	}
}

// PATCH - Set tahun ajar tertentu sebagai aktif (Admin & Kurikulum)
export async function PATCH(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const role = auth?.role;
		if (!role || !EDIT_PRIVILEGED_ROLES.has(role)) {
			return NextResponse.json({ error: 'Akses ditolak: khusus Admin dan Kurikulum' }, { status: 403 });
		}

		const body = await req.json();
		const { id } = body;

		if (!id) {
			return NextResponse.json({ error: 'ID tahun ajar wajib diisi' }, { status: 400 });
		}

		// Pastikan target periode ada sebelum menonaktifkan periode lain
		const { data: targetRow, error: findErr } = await db
			.from('tahun_ajar')
			.select('id')
			.eq('id', id)
			.maybeSingle();
		if (findErr) throw findErr;
		if (!targetRow) {
			return NextResponse.json({ error: 'Tahun ajar tidak ditemukan' }, { status: 404 });
		}

		// Set semua is_aktif = false dulu
		const { error: resetErr } = await db.from('tahun_ajar').update({ is_aktif: false }).neq('id', '');
		if (resetErr) throw resetErr;

		// Set yang dipilih = true dan verifikasi ada baris terubah
		const { data: updated, error } = await db
			.from('tahun_ajar')
			.update({ is_aktif: true })
			.eq('id', id)
			.select();

		if (error) throw error;
		if (!updated || updated.length === 0) {
			return NextResponse.json({ error: 'Gagal mengaktifkan periode (tidak ada baris diperbarui).' }, { status: 500 });
		}

		return NextResponse.json({ success: true, data: updated[0], message: `Periode berhasil diaktifkan` });
	} catch (error) {
		console.error('PATCH tahun_ajar/aktif error:', error);
		return NextResponse.json({ error: 'Gagal mengaktifkan periode' }, { status: 500 });
	}
}
