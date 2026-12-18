import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getTodayDateString } from '@/lib/dateUtils';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

function generateId() {
	return 'GRP-' + Date.now().toString(36).toUpperCase();
}

// GET: Ambil data grup LENGKAP dengan nama siswa
export async function GET(req) {
	try {
		const role = req.headers.get('x-user-role');
		const userId = req.headers.get('x-user-id');

		const supabase = await createClient();

		// 1. Ambil Data Grup
		const { searchParams } = new URL(req.url);
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');
		let query = supabase.from('grup').select('*').order('tanggal', { ascending: false });

		// Implementasikan Isolasi Kepemilikan (Khusus Guru)
		if (role === 'Guru' && userId) {
			query = query.eq('guru_id', userId);
		}
		// Filter Periode Akademik
		if (tahunAjar) query = query.eq('tahun_ajar', tahunAjar);
		if (semester) query = query.eq('semester', parseInt(semester));

		const { data: rowsGrup, error: grupError } = await query;
		if (grupError) throw grupError;

		// 2. Parse JSON grup terlebih dahulu & kumpulkan anggota yang dibutuhkan saja
		const memberIdSet = new Set();
		const parsedRows = (rowsGrup || []).map((row) => {
			let parsedJson = [];
			try {
				parsedJson = row.data_json || [];
				if (typeof parsedJson === 'string') {
					parsedJson = JSON.parse(parsedJson);
				}
				if (!Array.isArray(parsedJson)) parsedJson = [];
			} catch (e) {
				parsedJson = [];
			}

			for (const group of parsedJson) {
				for (const siswaId of group.anggota_ids || []) {
					if (siswaId !== undefined && siswaId !== null && siswaId !== '') {
						memberIdSet.add(siswaId);
					}
				}
			}
			return { row, parsedJson };
		});

		// 3. Ambil Data Siswa hanya untuk anggota yang direferensikan
		const siswaMap = {};
		const allMemberIds = Array.from(memberIdSet);
		if (allMemberIds.length > 0) {
			const { data: rowsSiswa, error: siswaError } = await supabase
				.from('siswa')
				.select('id, nis, nama_lengkap')
				.in('id', allMemberIds);
			if (siswaError) throw siswaError;

			(rowsSiswa || []).forEach((row) => {
				siswaMap[row.id] = {
					id: row.id,
					nama: row.nama_lengkap,
					nis: row.nis,
				};
			});
		}

		// 4. Gabungkan Data (Hydration Process)
		const groups = parsedRows.map(({ row, parsedJson }) => {
			const hydratedJson = parsedJson.map((group, index) => ({
				id: group.id || `grup-${index + 1}`,
				...group,
				members: (group.anggota_ids || []).map((siswaId) => {
					return siswaMap[siswaId] || { id: siswaId, nama: 'Siswa Tidak Dikenal' };
				}),
			}));

			return {
				id: row.id,
				guru_id: row.guru_id || '',
				judul_kegiatan: row.judul_kegiatan,
				kelas_id: row.kelas_id,
				mapel_id: row.mapel_id,
				tanggal: row.tanggal,
				total_grup: parsedJson.length,
				total_siswa: parsedJson.reduce((acc, curr) => acc + (curr.anggota_ids?.length || 0), 0),
				raw_json: hydratedJson,
			};
		});

		return NextResponse.json(groups, {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('API Error:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// POST: Simpan grup baru
export async function POST(req) {
	try {
		const userId = req.headers.get('x-user-id');
		const body = await req.json();
		
		const supabase = await createClient();
		const newId = generateId();
		const activePeriod = (!body.tahun_ajar || !body.semester) ? await resolveActiveAcademicPeriod(supabase) : null;

		const { error } = await supabase.from('grup').insert({
			id: newId,
			guru_id: userId || null,
			judul_kegiatan: body.judul_kegiatan,
			kelas_id: body.kelas_id,
			mapel_id: body.mapel_id || '-',
			tanggal: getTodayDateString(),
			data_json: body.data_grup,
			tahun_ajar: body.tahun_ajar || activePeriod?.tahunAjar || '2026/2027',
			semester: body.semester ? parseInt(body.semester, 10) : (activePeriod?.semester || 1),
		});

		if (error) throw error;

		return NextResponse.json({ success: true, id: newId }, { status: 201 });
	} catch (error) {
		console.error('API Error POST Grup:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// PUT: Update struktur grup yang sudah ada
export async function PUT(req) {
	try {
		const role = req.headers.get('x-user-role');
		const userId = req.headers.get('x-user-id');

		const body = await req.json();
		const { id, data_grup } = body;

		if (!id || !data_grup) {
			return NextResponse.json({ error: 'ID dan Data Grup wajib ada' }, { status: 400 });
		}

		const supabase = await createClient();

		const { data: rowToUpdate, error: fetchError } = await supabase.from('grup').select('guru_id').eq('id', id).single();

		if (fetchError || !rowToUpdate) {
			return NextResponse.json({ error: 'Grup tidak ditemukan' }, { status: 404 });
		}

		// Proteksi: Hanya Pembuat yang Boleh Memodifikasi
		if (role === 'Guru' && String(rowToUpdate.guru_id) !== String(userId)) {
			return NextResponse.json({ error: 'Akses Ditolak: Anda mencoba menyunting Grup Formasi buatan orang lain.' }, { status: 403 });
		}

		// UPDATE DATA
		const { data: updatedGrup, error } = await supabase.from('grup').update({
			data_json: data_grup
		}).eq('id', id).select();

		if (error) throw error;
		if (!updatedGrup || updatedGrup.length === 0) {
			return NextResponse.json({ error: 'Grup tidak ditemukan atau akses ubah ditolak.' }, { status: 403 });
		}

		return NextResponse.json({ success: true, message: 'Berhasil diupdate' });
	} catch (error) {
		console.error('API Error Update Grup:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// DELETE: Hapus grup berdasarkan ID
export async function DELETE(req) {
	try {
		const role = req.headers.get('x-user-role');
		const userId = req.headers.get('x-user-id');

		const { searchParams } = new URL(req.url);
		const id = searchParams.get('id');

		if (!id) {
			return NextResponse.json({ error: 'ID wajib ada' }, { status: 400 });
		}

		const supabase = await createClient();

		const { data: rowToDelete, error: fetchError } = await supabase.from('grup').select('guru_id').eq('id', id).single();

		if (fetchError || !rowToDelete) {
			return NextResponse.json({ error: 'Grup tidak ditemukan' }, { status: 404 });
		}

		// Proteksi: Hanya Pembuat yang Boleh Menghapus
		if (role === 'Guru' && String(rowToDelete.guru_id) !== String(userId)) {
			return NextResponse.json({ error: 'Akses Ditolak: Anda mencoba menghapus Formasi Grup kolega.' }, { status: 403 });
		}

		const { data: deletedGrup, error } = await supabase.from('grup').delete().eq('id', id).select();

		if (error) throw error;
		if (!deletedGrup || deletedGrup.length === 0) {
			return NextResponse.json({ error: 'Grup tidak ditemukan atau akses hapus ditolak.' }, { status: 403 });
		}

		return NextResponse.json({ success: true, message: 'Grup berhasil dihapus' });
	} catch (error) {
		console.error('API Error Delete Grup:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
