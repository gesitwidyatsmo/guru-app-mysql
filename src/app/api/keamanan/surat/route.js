import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getTodayDateString } from '@/lib/dateUtils';
import { getVerifiedApiAuth, requireApiRole } from '@/lib/apiAuth';
import { recordAuditLog } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';

// Helper nomor surat: SRT-KM/YYYYMMDD/XXXX
function generateNomorSurat(tanggal) {
	const cleanDate = (tanggal || getTodayDateString()).replace(/[^0-9]/g, '');
	const randomSuffix = Math.floor(1000 + Math.random() * 9000);
	return `SRT-KM/${cleanDate}/${randomSuffix}`;
}

const isSecurityRole = (role) => ['Admin', 'Keamanan', 'Keamanan Putra', 'Keamanan Putri'].includes(role);
const SURAT_READ_ROLES = new Set([
	'Admin',
	'Kepala Sekolah',
	'Kesiswaan',
	'Kurikulum',
	'Superadmin',
	'Keamanan',
	'Keamanan Putra',
	'Keamanan Putri',
	'Guru',
	'Wali Kelas',
]);

// GET: Ambil daftar surat izin keamanan
export async function GET(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		const authErr = requireApiRole(auth, SURAT_READ_ROLES, 'Akses Ditolak: Anda tidak memiliki izin melihat surat pos keamanan.');
		if (authErr) return authErr;
		const role = auth.role;
		const { searchParams } = new URL(req.url);
		const tanggal = searchParams.get('tanggal');
		const kelas = searchParams.get('kelas');
		const siswaId = searchParams.get('siswa_id');
		const statusSurat = searchParams.get('status_surat'); // 'aktif', 'selesai', 'dibatalkan', or null (all)
		const tipeSurat = searchParams.get('tipe_surat');
		const genderParam = searchParams.get('gender') || searchParams.get('jenis_kelamin');

		let query = supabaseAdmin
			.from('keamanan_surat_izin')
			.select('*')
			.order('created_at', { ascending: false });

		if (tanggal) {
			// Mendukung rentang tanggal: tanggal <= targetDate AND tanggal_selesai >= targetDate
			query = query.or(
				`and(tanggal.lte.${tanggal},tanggal_selesai.gte.${tanggal}),and(tanggal.eq.${tanggal},tanggal_selesai.is.null)`
			);
		}
		if (kelas) {
			query = query.eq('kelas', kelas);
		}
		if (siswaId) {
			query = query.eq('siswa_id', siswaId);
		}
		if (statusSurat && statusSurat !== 'all') {
			query = query.eq('status_surat', statusSurat);
		}
		if (tipeSurat && tipeSurat !== 'all') {
			query = query.eq('tipe_surat', tipeSurat);
		}

		// Isolasi data gender berbasis role / parameter
		if (role === 'Keamanan Putra') {
			query = query.eq('jenis_kelamin', 'Laki-laki');
		} else if (role === 'Keamanan Putri') {
			query = query.eq('jenis_kelamin', 'Perempuan');
		} else if (genderParam && genderParam !== 'all') {
			query = query.eq('jenis_kelamin', genderParam);
		}

		const { data, error } = await query;

		if (error) {
			// Tabel belum ada di Supabase
			if (error.code === 'PGRST205' || String(error.message).includes('keamanan_surat_izin')) {
				return NextResponse.json({
					data: [],
					tableReady: false,
					message: 'Tabel keamanan_surat_izin belum dibuat atau kolom belum lengkap. Jalankan migrasi SQL update_role_keamanan_putra_putri_and_uks.sql pada database MySQL.',
				});
			}
			throw error;
		}

		return NextResponse.json({
			data: data || [],
			tableReady: true,
		});
	} catch (err) {
		console.error('GET /api/keamanan/surat error:', err);
		return NextResponse.json({ error: err.message || 'Gagal mengambil data surat' }, { status: 500 });
	}
}

// POST: Terbitkan surat izin baru
export async function POST(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}
		const role = auth.role;
		const userId = auth.userId;
		const userName = auth.userName || 'Petugas Keamanan';

		if (!isSecurityRole(role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Petugas Keamanan atau Admin yang dapat menerbitkan surat izin.' },
				{ status: 403 }
			);
		}

		const body = await req.json();
		const {
			siswa_id,
			nama_siswa,
			nis,
			kelas,
			tanggal,
			tanggal_selesai,
			tipe_surat, // 'terlambat' | 'izin_keluar' | 'pulang_cepat' | 'tidak_masuk' | 'izin_uks'
			status_absensi,
			jam_ke_mulai,
			jam_ke_selesai,
			berlaku_seharian,
			alasan,
			penjemput,
			relasi_penjemput,
			no_telp_penjemput,
			waktu_surat,
			catatan,
		} = body;

		if (!siswa_id || !nama_siswa || !kelas || !tipe_surat || !alasan) {
			return NextResponse.json(
				{ error: 'Mohon lengkapi data wajib: Siswa, Kelas, Tipe Surat, dan Alasan.' },
				{ status: 400 }
			);
		}

		// Validasi & pastikan jenis kelamin siswa
		let studentGender = body.jenis_kelamin;
		if (!studentGender && siswa_id) {
			const { data: s } = await supabaseAdmin.from('siswa').select('jenis_kelamin').eq('id', siswa_id).maybeSingle();
			studentGender = s?.jenis_kelamin || 'Laki-laki';
		}

		// Server-side segregation validation
		if (role === 'Keamanan Putra' && studentGender === 'Perempuan') {
			return NextResponse.json(
				{ error: 'Akses Dibatasi: Petugas Keamanan Putra hanya berwenang menerbitkan izin untuk santri putra (Laki-laki).' },
				{ status: 403 }
			);
		}

		if (role === 'Keamanan Putri' && studentGender === 'Laki-laki') {
			return NextResponse.json(
				{ error: 'Akses Dibatasi: Petugas Keamanan Putri hanya berwenang menerbitkan izin untuk santriwati putri (Perempuan).' },
				{ status: 403 }
			);
		}

		const tgl = tanggal || getTodayDateString();
		const tglSelesai = tanggal_selesai || tgl;
		const isMultiDay = tglSelesai !== tgl;
		const nomorSurat = generateNomorSurat(tgl);

		// Dapatkan waktu jam WIB saat ini (HH:mm)
		const nowWib = new Date().toLocaleTimeString('id-ID', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false,
		}).replace('.', ':');

		// Status absensi default
		let finalStatusAbsensi = status_absensi;
		if (!finalStatusAbsensi) {
			if (tipe_surat === 'izin_uks') {
				finalStatusAbsensi = 'Sakit';
			} else if (tipe_surat === 'pulang_cepat' && String(alasan).toLowerCase().includes('sakit')) {
				finalStatusAbsensi = 'Sakit';
			} else {
				finalStatusAbsensi = 'Izin';
			}
		}

		const rowToInsert = {
			nomor_surat: nomorSurat,
			siswa_id,
			nama_siswa,
			nis: nis || null,
			kelas,
			tanggal: tgl,
			tanggal_selesai: tglSelesai,
			jenis_kelamin: studentGender || 'Laki-laki',
			tipe_surat, // 'terlambat' | 'izin_keluar' | 'pulang_cepat' | 'tidak_masuk' | 'izin_uks'
			status_absensi: finalStatusAbsensi,
			jam_ke_mulai: (isMultiDay || berlaku_seharian) ? null : (jam_ke_mulai || null),
			jam_ke_selesai: (isMultiDay || berlaku_seharian) ? null : (jam_ke_selesai || jam_ke_mulai || null),
			berlaku_seharian: Boolean(isMultiDay || berlaku_seharian),
			alasan,
			penjemput: penjemput || null,
			relasi_penjemput: relasi_penjemput || null,
			no_telp_penjemput: no_telp_penjemput || null,
			waktu_surat: waktu_surat || nowWib,
			status_surat: 'aktif',
			petugas_id: userId || null,
			petugas_nama: userName || 'Petugas Keamanan',
			catatan: catatan || null,
		};

		const { data, error } = await supabaseAdmin
			.from('keamanan_surat_izin')
			.insert(rowToInsert)
			.select()
			.single();

		if (error) {
			if (error.code === 'PGRST205' || String(error.message).includes('keamanan_surat_izin')) {
				return NextResponse.json({
					error: 'Tabel keamanan_surat_izin belum siap di database. Silakan jalankan file migrations/update_role_keamanan_putra_putri_and_uks.sql terlebih dahulu.',
					tableReady: false,
				}, { status: 400 });
			}
			throw error;
		}

		return NextResponse.json({
			success: true,
			data,
			message: `Surat digital ${nomorSurat} berhasil diterbitkan.`,
		});
	} catch (err) {
		console.error('POST /api/keamanan/surat error:', err);
		return NextResponse.json({ error: err.message || 'Gagal menerbitkan surat' }, { status: 500 });
	}
}

// PATCH: Perbarui status surat (misal siswa kembali ke sekolah/kelas, atau dibatalkan)
export async function PATCH(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}
		const role = auth.role;
		if (!isSecurityRole(role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Petugas Keamanan atau Admin yang dapat memperbarui status surat.' },
				{ status: 403 }
			);
		}

		const body = await req.json();
		const { id, status_surat, waktu_kembali, catatan } = body;

		if (!id) {
			return NextResponse.json({ error: 'ID Surat wajib disertakan' }, { status: 400 });
		}

		const { data: existingSurat, error: findErr } = await supabaseAdmin
			.from('keamanan_surat_izin')
			.select('id, nomor_surat, jenis_kelamin, nama_siswa')
			.eq('id', id)
			.maybeSingle();

		if (findErr) throw findErr;
		if (!existingSurat) {
			return NextResponse.json({ error: 'Surat izin tidak ditemukan.' }, { status: 404 });
		}

		if (role === 'Keamanan Putra' && existingSurat.jenis_kelamin === 'Perempuan') {
			return NextResponse.json(
				{ error: 'Akses Dibatasi: Petugas Keamanan Putra tidak berwenang mengubah surat santriwati putri.' },
				{ status: 403 }
			);
		}
		if (role === 'Keamanan Putri' && existingSurat.jenis_kelamin === 'Laki-laki') {
			return NextResponse.json(
				{ error: 'Akses Dibatasi: Petugas Keamanan Putri tidak berwenang mengubah surat santri putra.' },
				{ status: 403 }
			);
		}

		const updates = {
			updated_at: new Date().toISOString(),
		};

		if (status_surat) updates.status_surat = status_surat; // 'aktif' | 'selesai' | 'dibatalkan'
		if (waktu_kembali) updates.waktu_kembali = waktu_kembali;
		if (catatan !== undefined) updates.catatan = catatan;

		const { data, error } = await supabaseAdmin
			.from('keamanan_surat_izin')
			.update(updates)
			.eq('id', id)
			.select()
			.single();

		if (error) throw error;

		if (status_surat === 'dibatalkan') {
			await recordAuditLog({
				actorId: auth.userId,
				actorRole: role,
				actorName: auth.userName,
				action: 'cancel_keamanan_surat',
				entityType: 'keamanan_surat_izin',
				entityId: id,
				details: { nomor_surat: existingSurat.nomor_surat, nama_siswa: existingSurat.nama_siswa },
			});
		}

		return NextResponse.json({
			success: true,
			data,
			message: 'Status surat berhasil diperbarui.',
		});
	} catch (err) {
		console.error('PATCH /api/keamanan/surat error:', err);
		return NextResponse.json({ error: err.message || 'Gagal memperbarui status surat' }, { status: 500 });
	}
}

// DELETE: Hapus surat jika terjadi kesalahan fatal
export async function DELETE(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}
		const role = auth.role;
		if (role !== 'Admin') {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Demi integritas audit pos keamanan, hanya Administrator yang berwenang menghapus permanen surat izin.' },
				{ status: 403 }
			);
		}

		const { searchParams } = new URL(req.url);
		const id = searchParams.get('id');

		if (!id) {
			return NextResponse.json({ error: 'ID Surat wajib disertakan' }, { status: 400 });
		}

		const { error } = await supabaseAdmin
			.from('keamanan_surat_izin')
			.delete()
			.eq('id', id);

		if (error) throw error;

		await recordAuditLog({
			actorId: auth.userId,
			actorRole: role,
			actorName: auth.userName,
			action: 'delete_keamanan_surat',
			entityType: 'keamanan_surat_izin',
			entityId: id,
		});

		return NextResponse.json({
			success: true,
			message: 'Surat berhasil dihapus.',
		});
	} catch (err) {
		console.error('DELETE /api/keamanan/surat error:', err);
		return NextResponse.json({ error: err.message || 'Gagal menghapus surat' }, { status: 500 });
	}
}
