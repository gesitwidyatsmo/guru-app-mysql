import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth, getWaliClassesForUser } from '@/lib/eraporAuth';
import { fetchOperationalStudentIdsForKelasPeriod, fetchPeriodKbmAndJadwal } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

function generateId() {
	return 'POIN-' + Date.now() + Math.floor(Math.random() * 1000);
}

/** Ambil tahun_ajar & semester aktif dari DB server-side. */
async function getTAAktif(supabase) {
	const { data, error } = await supabase
		.from('tahun_ajar')
		.select('nama, semester')
		.eq('is_aktif', true)
		.single();
	if (error || !data) throw new Error('Tahun ajar aktif tidak ditemukan. Hubungi Admin untuk mengaktifkan tahun ajar.');
	return { nama: data.nama, semester: data.semester };
}

// =====================
// GET - Ambil Data Poin
// =====================
export async function GET(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const role = auth?.role || req.headers.get('x-user-role');
		const userId = auth?.userId || req.headers.get('x-user-id');

		if (role === 'Keamanan' || role === 'Keamanan Putra' || role === 'Keamanan Putri') {
			return NextResponse.json({ error: 'Akses Ditolak: Petugas Keamanan tidak berwenang mengakses catatan poin.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const kelas = searchParams.get('kelas');
		const siswa_id = searchParams.get('siswa_id');
		const tipe = searchParams.get('tipe');
		const tahunAjar = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran');
		const semester = searchParams.get('semester');

		let archiveKelasMode = false;
		let archiveStudentIds = null;
		if (kelas && tahunAjar) {
			const archiveInfo = await fetchOperationalStudentIdsForKelasPeriod(db, {
				kelasNama: kelas,
				tahunAjar,
				semester,
			});
			if (archiveInfo?.isArchive) {
				archiveKelasMode = true;
				archiveStudentIds = archiveInfo.studentIds || [];
				if (archiveStudentIds.length === 0) {
					return NextResponse.json([], {
						headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
					});
				}
			}
		}

		let query = db.from('poin').select(`
			id,
			siswa_id,
			guru_id,
			tanggal,
			tipe,
			kategori,
			aktifitas,
			poin,
			keterangan,
			created_at,
			guru:guru_id (
				nama_lengkap
			),
			siswa${archiveKelasMode ? '' : '!inner'} (
				kelas
			)
		`);

		if (siswa_id) query = query.eq('siswa_id', siswa_id);
		if (tipe) query = query.eq('tipe', tipe);
		if (archiveKelasMode) {
			query = query.in('siswa_id', archiveStudentIds);
		} else if (kelas) {
			query = query.eq('siswa.kelas', kelas);
		}
		// Filter Periode Akademik
		if (tahunAjar) query = query.eq('tahun_ajar', tahunAjar);
		if (semester) query = query.eq('semester', parseInt(semester));

		const { data, error } = await query
			.order('tanggal', { ascending: false })
			.order('created_at', { ascending: false });
		if (error) throw error;

		let result = (data || []).map(d => ({
			id: d.id,
			siswa_id: d.siswa_id,
			guru_id: d.guru_id || '',
			tanggal: String(d.tanggal).slice(0, 10),
			tipe: d.tipe,
			kategori: d.kategori,
			aktifitas: d.aktifitas,
			poin: parseInt(d.poin || '0', 10),
			keterangan: d.keterangan,
			created_at: d.created_at,
			nama_guru: d.guru?.nama_lengkap || '',
			_kelas: d.siswa?.kelas // for filtering
		}));

		if (role === 'Guru') {
			const [periodData, waliList] = await Promise.all([
				fetchPeriodKbmAndJadwal(db, {
					userId,
					tahunAjar: tahunAjar || '',
					semester: semester ? parseInt(semester, 10) : null,
					selectFields: 'kelas, tahun_ajar, semester',
				}),
				getWaliClassesForUser(db, {
					userId,
					userName: auth?.userName || '',
					tahunAjar: tahunAjar || '',
				}),
			]);
			const kbmClasses = [...(periodData.kbmRows || []), ...(periodData.jadwalRows || [])].map(r => r.kelas);
			const waliClasses = (waliList || []).map(r => r.nama_kelas || r.kelas);
			const allowedClasses = [...new Set([...kbmClasses, ...waliClasses].filter(Boolean))];
			const archiveKelasAllowed = archiveKelasMode && kelas && allowedClasses.includes(kelas);

			result = result.filter(d => {
				const isAllowedClass = allowedClasses.includes(d._kelas) || archiveKelasAllowed;
				const isPembuat = String(d.guru_id) === String(userId);
				return isAllowedClass || isPembuat;
			});
		}

		// Remove temp field
		result.forEach(d => delete d._kelas);

		return NextResponse.json(result, {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('❌ Error GET poin:', error);
		return NextResponse.json({ error: 'Gagal mengambil data poin' }, { status: 500 });
	}
}

// =====================
// POST - Tambah Poin Baru
// =====================
export async function POST(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const role = auth?.role;
		const userId = auth?.userId;
		if (!role || !userId) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}
		const POIN_WRITE_ROLES = new Set(['Admin', 'Kesiswaan', 'Kurikulum', 'Superadmin', 'Guru', 'Wali Kelas']);
		if (!POIN_WRITE_ROLES.has(role)) {
			return NextResponse.json({ error: 'Akses Ditolak: Peran Anda tidak berwenang menambah catatan poin.' }, { status: 403 });
		}

		const body = await req.json();
		const { siswa_id, siswa_ids, tanggal, tipe, kategori, aktifitas, poin, keterangan, tahun_ajar, semester } = body;

		// Check if we have either a single siswa_id or an array of siswa_ids
		const targetSiswa = (siswa_ids && Array.isArray(siswa_ids) && siswa_ids.length > 0) 
			? siswa_ids 
			: (siswa_id ? [siswa_id] : []);

		if (targetSiswa.length === 0 || !tanggal || !tipe || !aktifitas || poin === undefined) {
			return NextResponse.json({ error: 'Field wajib: siswa_id/siswa_ids, tanggal, tipe, aktifitas, poin' }, { status: 400 });
		}

		// Gunakan tahun ajar dari body; jika tidak ada, ambil yang aktif dari DB
		const taAktif = (!tahun_ajar || !semester) ? await getTAAktif(db) : null;
		
		const inserts = targetSiswa.map((id, index) => ({
			id: generateId() + (index > 0 ? `-${index}` : ''),
			siswa_id: id,
			guru_id: userId || null,
			tanggal,
			tipe,
			kategori: kategori || '',
			aktifitas,
			poin: parseInt(poin, 10),
			keterangan: keterangan || '',
			tahun_ajar: tahun_ajar || taAktif.nama,
			semester: semester ? parseInt(semester) : taAktif.semester,
		}));

		const { data: inserted, error } = await db.from('poin').insert(inserts).select();

		if (error) throw error;
		if (!inserted || inserted.length === 0) {
			return NextResponse.json({ error: 'Gagal menyimpan catatan poin.' }, { status: 500 });
		}

		return NextResponse.json({ success: true, count: inserted.length, data: inserted }, { status: 201 });
	} catch (error) {
		console.error('❌ Error POST poin:', error);
		return NextResponse.json({ error: 'Gagal menyimpan poin' }, { status: 500 });
	}
}

// =====================
// PUT - Update Poin
// =====================
export async function PUT(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const role = auth?.role;
		const userId = auth?.userId;

		if (!role || !userId) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}
		const POIN_WRITE_ROLES = new Set(['Admin', 'Kesiswaan', 'Kurikulum', 'Superadmin', 'Guru', 'Wali Kelas']);
		if (!POIN_WRITE_ROLES.has(role)) {
			return NextResponse.json({ error: 'Akses Ditolak: Peran Anda tidak berwenang mengubah catatan poin.' }, { status: 403 });
		}

		const body = await req.json();
		const { id, ...updates } = body;

		if (!id) return NextResponse.json({ error: 'ID diperlukan' }, { status: 400 });

		const { data: row, error: fetchError } = await db.from('poin').select('guru_id, siswa_id').eq('id', id).single();

		if (fetchError || !row) return NextResponse.json({ error: 'Data poin tidak ditemukan' }, { status: 404 });

		if (role !== 'Admin' && role !== 'Kesiswaan') {
			const isPembuat = String(row.guru_id) === String(userId);
			let isWaliKelas = false;

			const { data: siswaData } = await db.from('siswa').select('kelas').eq('id', row.siswa_id).single();
			if (siswaData) {
				const { data: klsData } = await db.from('kelas').select('id_wali_kelas').eq('nama_kelas', siswaData.kelas).single();
				if (klsData && klsData.id_wali_kelas === userId) {
					isWaliKelas = true;
				}
			}

			if (!isPembuat && !isWaliKelas) {
				return NextResponse.json({ error: 'Akses Ditolak: Poin ini tidak dibuat oleh Anda dan bukan yurisdiksi kelas Anda.' }, { status: 403 });
			}
		}

		const validUpdates = {};
		const allowedFields = ['siswa_id', 'tanggal', 'tipe', 'kategori', 'aktifitas', 'poin', 'keterangan'];
		allowedFields.forEach((field) => {
			if (updates[field] !== undefined) {
				validUpdates[field] = field === 'poin' ? parseInt(updates[field], 10) : String(updates[field]);
			}
		});

		const { data: updated, error } = await db.from('poin').update(validUpdates).eq('id', id).select();
		if (error) throw error;
		if (!updated || updated.length === 0) {
			return NextResponse.json({ error: 'Data poin tidak ditemukan atau gagal diperbarui.' }, { status: 404 });
		}

		return NextResponse.json({ success: true, data: updated[0] });
	} catch (error) {
		console.error('❌ Error PUT poin:', error);
		return NextResponse.json({ error: 'Gagal update poin' }, { status: 500 });
	}
}

// =====================
// DELETE - Hapus Poin
// =====================
export async function DELETE(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const role = auth?.role;
		const userId = auth?.userId;

		if (!role || !userId) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}
		const POIN_WRITE_ROLES = new Set(['Admin', 'Kesiswaan', 'Kurikulum', 'Superadmin', 'Guru', 'Wali Kelas']);
		if (!POIN_WRITE_ROLES.has(role)) {
			return NextResponse.json({ error: 'Akses Ditolak: Peran Anda tidak berwenang menghapus catatan poin.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const id = searchParams.get('id');

		if (!id) return NextResponse.json({ error: 'ID diperlukan' }, { status: 400 });

		const { data: row, error: fetchError } = await db.from('poin').select('guru_id, siswa_id').eq('id', id).single();

		if (fetchError || !row) return NextResponse.json({ error: 'Data poin tidak ditemukan' }, { status: 404 });

		if (role !== 'Admin' && role !== 'Kesiswaan') {
			const isPembuat = String(row.guru_id) === String(userId);
			let isWaliKelas = false;

			const { data: siswaData } = await db.from('siswa').select('kelas').eq('id', row.siswa_id).single();
			if (siswaData) {
				const { data: klsData } = await db.from('kelas').select('id_wali_kelas').eq('nama_kelas', siswaData.kelas).single();
				if (klsData && klsData.id_wali_kelas === userId) {
					isWaliKelas = true;
				}
			}

			if (!isPembuat && !isWaliKelas) {
				return NextResponse.json({ error: 'Akses Ditolak: Penghapusan poin bukan wewenang Anda.' }, { status: 403 });
			}
		}

		const { data: deleted, error } = await db.from('poin').delete().eq('id', id).select();
		if (error) throw error;
		if (!deleted || deleted.length === 0) {
			return NextResponse.json({ error: 'Data poin tidak ditemukan atau gagal dihapus.' }, { status: 404 });
		}

		return NextResponse.json({ success: true });
	} catch (error) {
		console.error('❌ Error DELETE poin:', error);
		return NextResponse.json({ error: 'Gagal hapus poin' }, { status: 500 });
	}
}
