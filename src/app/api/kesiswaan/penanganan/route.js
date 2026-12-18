import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getTodayDateString } from '@/lib/dateUtils';
import { getWaliClassesForUser, resolveWaliKelasName, verifyWaliKelasByNameAccess } from '@/lib/eraporAuth';
import { getVerifiedApiAuth, requireApiRole } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const PENANGANAN_READ_ROLES = new Set(['Admin', 'Kesiswaan', 'Kepala Sekolah', 'Kurikulum', 'Superadmin', 'Guru', 'Wali Kelas']);
const PENANGANAN_WRITE_ROLES = new Set(['Admin', 'Kesiswaan', 'Superadmin', 'Guru', 'Wali Kelas']);

export async function GET(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		const authErr = requireApiRole(auth, PENANGANAN_READ_ROLES, 'Akses Ditolak: Anda tidak memiliki izin melihat data penanganan santri.');
		if (authErr) return authErr;

		const isGuruLike = auth.role === 'Guru' || auth.role === 'Wali Kelas';
		let allowedWaliClassNames = null;
		if (isGuruLike) {
			const waliClasses = await getWaliClassesForUser(supabaseAdmin, {
				userId: auth.userId,
				userName: auth.userName,
			});
			allowedWaliClassNames = new Set((waliClasses || []).map((k) => k.nama_kelas).filter(Boolean));
		}

		const { searchParams } = new URL(req.url);
		const filterKelas = searchParams.get('kelas');
		const filterStatus = searchParams.get('status');
		const search = searchParams.get('search');

		// 1. Ambil data kelas untuk memetakan nama wali kelas (prioritas live join users via id_wali_kelas)
		const { data: kelasListRaw } = await supabaseAdmin
			.from('kelas')
			.select('id, nama_kelas, id_wali_kelas, wali_kelas, users!kelas_id_wali_kelas_fkey(nama_lengkap)')
			.order('nama_kelas', { ascending: true });

		const waliKelasMap = {};
		const kelasList = [];
		(kelasListRaw || []).forEach((k) => {
			if (k.nama_kelas) {
				const liveWali = resolveWaliKelasName(k);
				kelasList.push({ id: k.id, nama_kelas: k.nama_kelas, wali_kelas: liveWali });
				waliKelasMap[k.nama_kelas] = liveWali || 'Wali Kelas';
			}
		});

		// 2. Ambil data seluruh siswa aktif
		const { data: allSiswaRaw, error: errSiswa } = await supabaseAdmin
			.from('siswa')
			.select('id, nis, nama_lengkap, kelas, jenis_kelamin, status')
			.eq('status', 'Aktif')
			.order('kelas', { ascending: true })
			.order('nama_lengkap', { ascending: true })
			.limit(2000);

		if (errSiswa) {
			console.error('Error fetching allSiswa:', errSiswa);
		}

		const allSiswa = (allSiswaRaw || []).filter((s) =>
			allowedWaliClassNames === null ? true : allowedWaliClassNames.has(s.kelas)
		);

		// 3. Ambil data penanganan santri
		let query = supabaseAdmin
			.from('kesiswaan_penanganan_santri')
			.select(`
				id,
				siswa_id,
				nama_santri,
				kelas,
				wali_kelas_id,
				wali_kelas_nama,
				jenis_pelanggaran,
				jumlah_alpa,
				tanggal_bimbingan,
				bentuk_penanganan,
				hasil_catatan,
				status,
				rekomendasi_tindak_lanjut,
				catatan_kesiswaan,
				created_by,
				created_at,
				updated_at
			`)
			.order('created_at', { ascending: false });

		if (filterKelas && filterKelas !== 'Semua') {
			query = query.eq('kelas', filterKelas);
		}
		if (filterStatus && filterStatus !== 'Semua') {
			query = query.eq('status', filterStatus);
		}

		let isTableReady = true;
		const { data: penangananListRaw, error: errPenanganan } = await query;
		let penangananList = [];

		if (errPenanganan) {
			console.warn('Tabel kesiswaan_penanganan_santri belum siap atau error:', errPenanganan.message);
			isTableReady = false;
			penangananList = [];
		} else {
			penangananList = (penangananListRaw || []).filter((item) =>
				allowedWaliClassNames === null ? true : allowedWaliClassNames.has(item.kelas)
			);
		}

		// Filter pencarian nama / kelas jika ada
		if (search && search.trim() !== '') {
			const s = search.toLowerCase();
			penangananList = penangananList.filter(
				(item) =>
					(item.nama_santri && item.nama_santri.toLowerCase().includes(s)) ||
					(item.kelas && item.kelas.toLowerCase().includes(s)) ||
					(item.wali_kelas_nama && item.wali_kelas_nama.toLowerCase().includes(s)) ||
					(item.jenis_pelanggaran && item.jenis_pelanggaran.toLowerCase().includes(s))
			);
		}

		// Hitung ringkasan status
		const summary = {
			total: penangananList.length,
			menungguBimbingan: penangananList.filter((p) => p.status === 'Menunggu Bimbingan').length,
			sudahDibina: penangananList.filter((p) => p.status === 'Sudah Dibina').length,
			perluPanggilanOrtu: penangananList.filter((p) => p.status === 'Perlu Panggilan Orang Tua').length,
			selesai: penangananList.filter((p) => p.status === 'Selesai').length,
		};

		return NextResponse.json({
			success: true,
			isTableReady,
			penangananList,
			summary,
			kelasList,
			waliKelasMap,
			allSiswa,
		}, {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (err) {
		console.error('API Penanganan GET Error:', err);
		return NextResponse.json({ error: err.message }, { status: 500 });
	}
}

export async function POST(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		const authErr = requireApiRole(auth, PENANGANAN_WRITE_ROLES, 'Akses Ditolak: Hanya Tim Kesiswaan, Admin, atau Wali Kelas terkait yang dapat mencatat penanganan santri.');
		if (authErr) return authErr;

		const body = await req.json();
		const {
			siswa_id,
			nama_santri,
			kelas,
			wali_kelas_id,
			wali_kelas_nama,
			jenis_pelanggaran,
			jumlah_alpa,
			tanggal_bimbingan,
			bentuk_penanganan,
			hasil_catatan,
			status,
			rekomendasi_tindak_lanjut,
			catatan_kesiswaan,
			created_by,
		} = body;

		if (!siswa_id || !nama_santri || !kelas) {
			return NextResponse.json(
				{ error: 'Nama Santri, Siswa ID, dan Kelas wajib diisi' },
				{ status: 400 }
			);
		}

		if (!bentuk_penanganan || !hasil_catatan) {
			return NextResponse.json(
				{ error: 'Bentuk Penanganan dan Hasil/Catatan wajib diisi' },
				{ status: 400 }
			);
		}

		if (auth.role === 'Guru' || auth.role === 'Wali Kelas') {
			const isWali = await verifyWaliKelasByNameAccess(supabaseAdmin, {
				userId: auth.userId,
				role: auth.role,
				userName: auth.userName,
				kelasNama: kelas,
				forWrite: true,
			});
			if (!isWali) {
				return NextResponse.json({ error: 'Akses Ditolak: Anda bukan wali kelas dari rombel santri ini.' }, { status: 403 });
			}
		}

		const newRecord = {
			siswa_id: String(siswa_id),
			nama_santri,
			kelas,
			wali_kelas_id: wali_kelas_id || null,
			wali_kelas_nama: wali_kelas_nama || 'Wali Kelas',
			jenis_pelanggaran: jenis_pelanggaran || 'Bolos Jam Pelajaran',
			jumlah_alpa: Number(jumlah_alpa) || 1,
			tanggal_bimbingan: tanggal_bimbingan || getTodayDateString(),
			bentuk_penanganan,
			hasil_catatan,
			status: status || 'Sudah Dibina',
			rekomendasi_tindak_lanjut: rekomendasi_tindak_lanjut || 'Pembinaan Wali Kelas',
			catatan_kesiswaan: catatan_kesiswaan || null,
			created_by: created_by || 'Kesiswaan',
			created_at: new Date().toISOString(),
			updated_at: new Date().toISOString(),
		};

		const { data, error } = await supabaseAdmin
			.from('kesiswaan_penanganan_santri')
			.insert([newRecord])
			.select()
			.single();

		if (error) {
			console.error('Error insert penanganan santri:', error);
			return NextResponse.json({ error: error.message }, { status: 500 });
		}

		return NextResponse.json({
			success: true,
			message: 'Laporan penanganan santri berhasil disimpan.',
			data,
		});
	} catch (err) {
		console.error('API Penanganan POST Error:', err);
		return NextResponse.json({ error: err.message }, { status: 500 });
	}
}

export async function PUT(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		const authErr = requireApiRole(auth, PENANGANAN_WRITE_ROLES, 'Akses Ditolak: Hanya Tim Kesiswaan, Admin, atau Wali Kelas terkait yang dapat memperbarui penanganan santri.');
		if (authErr) return authErr;

		const body = await req.json();
		const { id, ...updates } = body;

		if (!id) {
			return NextResponse.json({ error: 'ID penanganan santri diperlukan' }, { status: 400 });
		}

		if (auth.role === 'Guru' || auth.role === 'Wali Kelas') {
			const { data: existingRow } = await supabaseAdmin
				.from('kesiswaan_penanganan_santri')
				.select('kelas')
				.eq('id', id)
				.maybeSingle();
			if (!existingRow) {
				return NextResponse.json({ error: 'Data penanganan santri tidak ditemukan' }, { status: 404 });
			}
			const isWali = await verifyWaliKelasByNameAccess(supabaseAdmin, {
				userId: auth.userId,
				role: auth.role,
				userName: auth.userName,
				kelasNama: existingRow.kelas,
				forWrite: true,
			});
			if (!isWali) {
				return NextResponse.json({ error: 'Akses Ditolak: Kasus ini bukan berada di kelas binaan Anda.' }, { status: 403 });
			}
		}

		updates.updated_at = new Date().toISOString();

		const { data, error } = await supabaseAdmin
			.from('kesiswaan_penanganan_santri')
			.update(updates)
			.eq('id', id)
			.select()
			.single();

		if (error) {
			console.error('Error update penanganan santri:', error);
			return NextResponse.json({ error: error.message }, { status: 500 });
		}

		return NextResponse.json({
			success: true,
			message: 'Data penanganan santri berhasil diperbarui.',
			data,
		});
	} catch (err) {
		console.error('API Penanganan PUT Error:', err);
		return NextResponse.json({ error: err.message }, { status: 500 });
	}
}

export async function DELETE(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		const authErr = requireApiRole(auth, PENANGANAN_WRITE_ROLES, 'Akses Ditolak: Hanya Tim Kesiswaan, Admin, atau Wali Kelas terkait yang dapat menghapus penanganan santri.');
		if (authErr) return authErr;

		const { searchParams } = new URL(req.url);
		const id = searchParams.get('id');

		if (!id) {
			return NextResponse.json({ error: 'ID penanganan santri diperlukan' }, { status: 400 });
		}

		if (auth.role === 'Guru' || auth.role === 'Wali Kelas') {
			const { data: existingRow } = await supabaseAdmin
				.from('kesiswaan_penanganan_santri')
				.select('kelas')
				.eq('id', id)
				.maybeSingle();
			if (!existingRow) {
				return NextResponse.json({ error: 'Data penanganan santri tidak ditemukan' }, { status: 404 });
			}
			const isWali = await verifyWaliKelasByNameAccess(supabaseAdmin, {
				userId: auth.userId,
				role: auth.role,
				userName: auth.userName,
				kelasNama: existingRow.kelas,
				forWrite: true,
			});
			if (!isWali) {
				return NextResponse.json({ error: 'Akses Ditolak: Kasus ini bukan berada di kelas binaan Anda.' }, { status: 403 });
			}
		}

		const { error } = await supabaseAdmin
			.from('kesiswaan_penanganan_santri')
			.delete()
			.eq('id', id);

		if (error) {
			console.error('Error delete penanganan santri:', error);
			return NextResponse.json({ error: error.message }, { status: 500 });
		}

		return NextResponse.json({
			success: true,
			message: 'Laporan penanganan santri berhasil dihapus.',
		});
	} catch (err) {
		console.error('API Penanganan DELETE Error:', err);
		return NextResponse.json({ error: err.message }, { status: 500 });
	}
}
