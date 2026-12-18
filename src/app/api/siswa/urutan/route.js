import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { fetchSiswaSafe } from '@/utils/erapor';
import {
	getERaporAuth,
	requireSiswaClassWriteAccess,
	verifyWaliKelasByNameAccess,
} from '@/lib/eraporAuth';

export async function GET(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu' }, { status: 401 });
		}

		const { searchParams } = new URL(req.url);
		const kelas = searchParams.get('kelas');

		if (!kelas) {
			return NextResponse.json({ error: 'Parameter kelas wajib disertakan' }, { status: 400 });
		}

		const hasReadAccess = await verifyWaliKelasByNameAccess(db, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasNama: kelas,
			forWrite: false,
		});
		if (!hasReadAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Anda tidak memiliki izin melihat urutan siswa rombel ini.' },
				{ status: 403 }
			);
		}

		// Coba query dengan nomor_absen (otomatis fallback jika nisn/nomor_absen belum dimigrasi)
		const { data: siswaList, error, hasNomorAbsen: hasNomorAbsenColumn } = await fetchSiswaSafe(db, {
			kelasNama: kelas,
			status: null,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'kelas', 'jenis_kelamin', 'status', 'nomor_absen'],
			orderByAbsen: true,
		});
		if (error) throw error;

		return NextResponse.json({
			success: true,
			kelas,
			hasNomorAbsenColumn,
			data: siswaList || [],
		});
	} catch (error) {
		console.error('GET /api/siswa/urutan Error:', error);
		return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
	}
}

export async function PUT(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid' }, { status: 401 });
		}

		const body = await req.json();
		const { kelas, urutan } = body;

		if (!kelas || !Array.isArray(urutan) || urutan.length === 0) {
			return NextResponse.json({ error: 'Data kelas dan daftar urutan wajib diisi' }, { status: 400 });
		}

		const writeErr = await requireSiswaClassWriteAccess(db, auth, kelas, {
			allowKesiswaan: false,
			forbiddenMessage:
				'Akses Ditolak: Anda bukan wali kelas dari rombel ini. Pengaturan urutan hanya dapat dilakukan oleh Wali Kelas yang bersangkutan, Kurikulum, atau Admin.',
		});
		if (writeErr) return writeErr;

		// Update batch setiap nomor_absen siswa
		const updates = urutan.map((item) => {
			return db
				.from('siswa')
				.update({ nomor_absen: item.nomor_absen != null ? Number(item.nomor_absen) : null })
				.eq('id', item.id);
		});

		const results = await Promise.all(updates);
		const failed = results.find((r) => r.error);
		if (failed && failed.error) {
			if (failed.error.code === '42703' || failed.error.message?.includes('nomor_absen')) {
				return NextResponse.json({
					error: 'Kolom nomor_absen belum tersedia di database. Silakan jalankan file migrasi migrations/20261104_add_nomor_absen_to_siswa.sql terlebih dahulu di Supabase SQL Editor.',
					migrationNeeded: true,
				}, { status: 400 });
			}
			throw failed.error;
		}

		return NextResponse.json({
			success: true,
			message: `Berhasil memperbarui nomor urut untuk ${urutan.length} siswa di kelas ${kelas}`,
			count: urutan.length,
		});
	} catch (error) {
		console.error('PUT /api/siswa/urutan Error:', error);
		return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
	}
}
