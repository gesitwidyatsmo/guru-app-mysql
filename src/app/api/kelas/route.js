import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, getWaliClassesForUser, PRIVILEGED_ROLES } from '@/lib/eraporAuth';
import { fetchPeriodKbmAndJadwal } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

const generateId = () => Math.random().toString(36).substr(2, 9);

async function resolveWaliAssignment(db, { id_wali_kelas, wali_kelas }) {
	if (id_wali_kelas !== undefined) {
		const cleanId = id_wali_kelas ? String(id_wali_kelas).trim() : null;
		if (!cleanId) {
			return { hasChange: true, id_wali_kelas: null, wali_kelas: null };
		}
		const { data: waliUser } = await db
			.from('users')
			.select('id_user, nama_lengkap')
			.eq('id_user', cleanId)
			.maybeSingle();
		return {
			hasChange: true,
			id_wali_kelas: cleanId,
			wali_kelas: waliUser?.nama_lengkap || null,
		};
	}

	if (wali_kelas !== undefined) {
		const cleanName = String(wali_kelas || '').trim();
		if (!cleanName || cleanName === 'Belum ditentukan') {
			return { hasChange: false, id_wali_kelas: undefined, wali_kelas: undefined };
		}
		const { data: waliUser } = await db
			.from('users')
			.select('id_user, nama_lengkap')
			.ilike('nama_lengkap', cleanName)
			.maybeSingle();
		if (waliUser?.id_user) {
			return {
				hasChange: true,
				id_wali_kelas: waliUser.id_user,
				wali_kelas: waliUser.nama_lengkap || cleanName,
			};
		}
	}

	return { hasChange: false, id_wali_kelas: undefined, wali_kelas: undefined };
}

async function syncWaliKelasTable(db, { kelasId, newWaliId }) {
	try {
		if (!kelasId) return;

		const { data: activeTA } = await db
			.from('tahun_ajar')
			.select('id')
			.eq('is_aktif', true)
			.maybeSingle();

		// Hapus penugasan aktif hanya pada tahun ajaran berjalan agar riwayat wali_kelas
		// pada tahun-tahun sebelumnya tetap tersimpan.
		let deleteQuery = db
			.from('wali_kelas')
			.delete()
			.eq('id_kelas', kelasId)
			.eq('is_active', true);

		if (activeTA?.id) {
			deleteQuery = deleteQuery.eq('tahun_ajar_id', activeTA.id);
		}
		if (newWaliId) {
			deleteQuery = deleteQuery.neq('user_id', newWaliId);
		}
		await deleteQuery;

		if (!newWaliId) return;

		let existQuery = db
			.from('wali_kelas')
			.select('id')
			.eq('id_kelas', kelasId)
			.eq('user_id', newWaliId)
			.eq('is_active', true);

		if (activeTA?.id) {
			existQuery = existQuery.eq('tahun_ajar_id', activeTA.id);
		}

		const { data: existingActive } = await existQuery.maybeSingle();

		if (existingActive) return;

		await db.from('wali_kelas').insert([
			{
				user_id: newWaliId,
				id_kelas: kelasId,
				tahun_ajar_id: activeTA?.id || null,
				is_active: true,
			},
		]);
	} catch (syncErr) {
		// Jangan gagalkan simpan kelas jika tabel relasi wali_kelas belum tersedia atau ada constraint unik
		console.warn('Warning sync tabel wali_kelas:', syncErr?.message || syncErr);
	}
}

async function requireKelasManageAuth(request, actionLabel = 'mengelola kelas') {
	const db = supabaseAdmin || (await createClient());
	const auth = await getERaporAuth(request, db);
	if (!auth?.userId || !auth?.role) {
		return {
			error: NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 }),
		};
	}
	if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
		return {
			error: NextResponse.json(
				{ error: `Akses Ditolak: Hanya Administrator dan Kurikulum yang berwenang ${actionLabel}.` },
				{ status: 403 }
			),
		};
	}
	return { auth, db };
}

// 1. GET: Ambil semua data kelas
export async function GET(request) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, db);
		const isAuthenticated = Boolean(auth?.userId && auth?.role);
		const role = auth?.role || null;
		const userId = auth?.userId || null;

		const { searchParams } = new URL(request.url);
		const showAll = searchParams.get('all') === 'true';
		const onlyKbm = searchParams.get('only_kbm') === 'true';
		const onlyWali = searchParams.get('only_wali') === 'true';
		const mapelParam = searchParams.get('mapel');
		const tahunAjarParam = searchParams.get('tahun_ajaran') || searchParams.get('tahun_ajar') || '';
		const semesterParam = searchParams.get('semester') ? parseInt(searchParams.get('semester'), 10) : null;

		let allowedClasses = null;

		if (!isAuthenticated) {
			// Akses publik tanpa login hanya untuk daftar nama kelas di portal tugas (/soal?all=true)
			allowedClasses = showAll ? null : [];
		} else if (showAll || PRIVILEGED_ROLES.has(role) || role === 'Kesiswaan' || role === 'Bendahara') {
			allowedClasses = null; // Ambil semua
		} else if ((role === 'Guru' || role === 'Wali Kelas') && userId) {
			if (onlyWali) {
				// Khusus menu Wali Kelas ERapor (Presensi, Ekskul, Leger, Cetak):
				// HANYA kelas binaan tempat guru bertindak sebagai WALI KELAS
				const waliClasses = await getWaliClassesForUser(db, {
					userId,
					userName: auth.userName,
					tahunAjar: tahunAjarParam,
				});
				allowedClasses = waliClasses.map((k) => k.nama_kelas).filter(Boolean);
			} else if (onlyKbm) {
				// Khusus KBM/ERapor: Hanya kelas tempat guru mengajar sesuai periode (gabungan guru_kbm & jadwal)
				const { kbmRows, jadwalRows } = await fetchPeriodKbmAndJadwal(db, {
					tahunAjar: tahunAjarParam,
					semester: semesterParam,
					userId,
					mapel: mapelParam || '',
					selectFields: 'kelas, mapel, tahun_ajar, semester',
				});
				const combined = [...kbmRows, ...jadwalRows];
				allowedClasses = [...new Set(combined.map((r) => r.kelas).filter(Boolean))];
			} else {
				const [periodData, waliClasses] = await Promise.all([
					fetchPeriodKbmAndJadwal(db, {
						tahunAjar: tahunAjarParam,
						semester: semesterParam,
						userId,
						mapel: mapelParam || '',
						selectFields: 'kelas, tahun_ajar, semester',
					}),
					mapelParam
						? Promise.resolve([])
						: getWaliClassesForUser(db, {
								userId,
								userName: auth.userName,
								tahunAjar: tahunAjarParam,
							}),
				]);

				const kbmClasses = [...periodData.kbmRows, ...periodData.jadwalRows].map((r) => r.kelas).filter(Boolean);
				const waliClassNames = (waliClasses || []).map((r) => r.nama_kelas).filter(Boolean);
				allowedClasses = [...new Set([...kbmClasses, ...waliClassNames])];
			}
		} else {
			allowedClasses = []; // Guest / unauthorized
		}

		let query = db
			.from('kelas')
			.select(`
				id,
				nama_kelas,
				id_wali_kelas,
				users!kelas_id_wali_kelas_fkey(nama_lengkap)
			`)
			.order('nama_kelas', { ascending: true });

		if (allowedClasses !== null) {
			if (allowedClasses.length === 0) {
				return NextResponse.json([]); // No classes allowed
			}
			query = query.in('nama_kelas', allowedClasses);
		}

		const { data, error } = await query;
		if (error) {
			console.error('Error fetching classes:', error);
			return NextResponse.json({ error: error.message }, { status: 500 });
		}

		// Jika diminta untuk tahun ajaran arsip (non-aktif), utamakan data historis wali kelas
		// dari tabel `wali_kelas` agar komponen berbasis rombel (mis. Bendahara/Admin) akurat.
		const archiveWaliByKelasId = new Map();
		if (isAuthenticated && tahunAjarParam && (data || []).length > 0) {
			try {
				const { data: taRows } = await db
					.from('tahun_ajar')
					.select('id, nama, is_aktif')
					.eq('nama', String(tahunAjarParam).trim());
				const taList = Array.isArray(taRows) ? taRows : taRows ? [taRows] : [];
				if (taList.length > 0 && !taList.some((r) => Boolean(r?.is_aktif))) {
					const archiveTaIds = taList.map((r) => r.id).filter(Boolean);
					const kelasIds = data.map((k) => k.id).filter(Boolean);
					if (archiveTaIds.length > 0 && kelasIds.length > 0) {
						const { data: wkRows } = await db
							.from('wali_kelas')
							.select('id_kelas, user_id, users(nama_lengkap)')
							.in('tahun_ajar_id', archiveTaIds)
							.in('id_kelas', kelasIds);
						const missingUserIds = [
							...new Set(
								(wkRows || [])
									.filter((r) => r?.user_id && !r?.users?.nama_lengkap)
									.map((r) => r.user_id)
							),
						];
						const userNameMap = new Map();
						if (missingUserIds.length > 0) {
							const { data: userRows } = await db
								.from('users')
								.select('id_user, nama_lengkap')
								.in('id_user', missingUserIds);
							(userRows || []).forEach((u) => {
								if (u?.id_user) userNameMap.set(u.id_user, u.nama_lengkap);
							});
						}
						(wkRows || []).forEach((r) => {
							if (!r?.id_kelas || !r?.user_id) return;
							archiveWaliByKelasId.set(r.id_kelas, {
								id_wali_kelas: r.user_id,
								wali_kelas: r.users?.nama_lengkap || userNameMap.get(r.user_id) || 'Belum ditentukan',
							});
						});
					}
				}
			} catch {
				// Abaikan bila tabel wali_kelas/tahun_ajar belum tersedia pada mock minimal
			}
		}

		const formattedData = (data || []).map((item) => {
			if (!isAuthenticated) {
				return {
					id: item.id,
					kelas: item.nama_kelas,
					nama_kelas: item.nama_kelas,
				};
			}
			const archiveWali = archiveWaliByKelasId.get(item.id);
			return {
				id: item.id,
				kelas: item.nama_kelas,
				nama_kelas: item.nama_kelas,
				id_wali_kelas: archiveWali ? archiveWali.id_wali_kelas : item.id_wali_kelas,
				wali_kelas: archiveWali ? archiveWali.wali_kelas : item.users ? item.users.nama_lengkap : 'Belum ditentukan',
			};
		});

		return NextResponse.json(formattedData, {
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('Error in GET /api/kelas:', error);
		return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
	}
}

// 2. POST: Tambah kelas baru
export async function POST(request) {
	try {
		const { error: authErr, db } = await requireKelasManageAuth(request, 'menambah kelas');
		if (authErr) return authErr;

		const body = await request.json();
		const { nama_kelas, kelas, id_wali_kelas, wali_kelas } = body;
		const resolvedNamaKelas = String(nama_kelas !== undefined ? nama_kelas : (kelas || '')).trim();

		if (!resolvedNamaKelas) {
			return NextResponse.json({ error: 'Nama kelas wajib diisi' }, { status: 400 });
		}

		const waliAssignment = await resolveWaliAssignment(db, { id_wali_kelas, wali_kelas });

		const newKelas = {
			id: `KLS-${generateId().toUpperCase()}`,
			nama_kelas: resolvedNamaKelas,
			id_wali_kelas: waliAssignment.hasChange ? waliAssignment.id_wali_kelas : null,
			wali_kelas: waliAssignment.hasChange ? waliAssignment.wali_kelas : null,
			created_at: new Date().toISOString(),
		};

		const { data, error } = await db.from('kelas').insert([newKelas]).select();
		if (error) throw error;

		if (newKelas.id_wali_kelas) {
			await syncWaliKelasTable(db, {
				kelasId: data?.[0]?.id || newKelas.id,
				newWaliId: newKelas.id_wali_kelas,
			});
		}

		return NextResponse.json(data[0], { status: 201 });
	} catch (error) {
		console.error('Error in POST /api/kelas:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// 3. PUT: Update data kelas
export async function PUT(request) {
	try {
		const { error: authErr, db } = await requireKelasManageAuth(request, 'mengubah kelas');
		if (authErr) return authErr;

		const body = await request.json();
		const { id, nama_kelas, kelas, id_wali_kelas, wali_kelas } = body;

		if (!id) {
			return NextResponse.json({ error: 'ID Kelas wajib diisi' }, { status: 400 });
		}

		const resolvedNamaKelas = nama_kelas !== undefined ? nama_kelas : kelas;
		const updateData = {};
		if (resolvedNamaKelas !== undefined && String(resolvedNamaKelas).trim() !== '') {
			updateData.nama_kelas = String(resolvedNamaKelas).trim();
		}

		const waliAssignment = await resolveWaliAssignment(db, { id_wali_kelas, wali_kelas });
		if (waliAssignment.hasChange) {
			updateData.id_wali_kelas = waliAssignment.id_wali_kelas;
			updateData.wali_kelas = waliAssignment.wali_kelas;
		}

		if (Object.keys(updateData).length === 0) {
			return NextResponse.json({ error: 'Tidak ada data perubahan yang valid dikirim.' }, { status: 400 });
		}

		const { data, error } = await db
			.from('kelas')
			.update(updateData)
			.eq('id', id)
			.select();

		if (error) throw error;
		if (!data || data.length === 0) {
			return NextResponse.json({ error: 'Data kelas tidak ditemukan atau gagal diperbarui.' }, { status: 404 });
		}

		if (waliAssignment.hasChange) {
			await syncWaliKelasTable(db, {
				kelasId: id,
				newWaliId: waliAssignment.id_wali_kelas,
			});
		}

		return NextResponse.json(data[0]);
	} catch (error) {
		console.error('Error in PUT /api/kelas:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// 4. DELETE: Hapus kelas
export async function DELETE(request) {
	try {
		const { error: authErr, db } = await requireKelasManageAuth(request, 'menghapus kelas');
		if (authErr) return authErr;

		const { searchParams } = new URL(request.url);
		const id = searchParams.get('id');

		if (!id) {
			return NextResponse.json({ error: 'ID Kelas wajib disertakan' }, { status: 400 });
		}

		const { data: deleted, error } = await db.from('kelas').delete().eq('id', id).select();
		if (error) throw error;
		if (!deleted || deleted.length === 0) {
			return NextResponse.json({ error: 'Data kelas tidak ditemukan' }, { status: 404 });
		}

		return NextResponse.json({ success: true, message: 'Kelas berhasil dihapus' });
	} catch (error) {
		console.error('Error in DELETE /api/kelas:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
