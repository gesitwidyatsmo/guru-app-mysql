import { NextResponse } from 'next/server';
import { dbAdmin } from '@/lib/db';
import { TABLE_SCHEMA } from '@/lib/dbSchema';
import { getSessionUser } from '@/lib/serverAuth';
import { getWaliClassesForUser } from '@/lib/eraporAuth';
import { fetchPeriodKbmAndJadwal } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

const SAFE_USERS_SELECT = 'id_user, username, nama_lengkap, role, nip, last_seen_at, last_logout_at, created_at';
const CLIENT_QUERY_PRIVILEGED_READ = new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Bendahara', 'Kesiswaan', 'Superadmin']);
const CLIENT_QUERY_PRIVILEGED_WRITE = new Set(['Admin', 'Kurikulum', 'Superadmin']);

async function getAllowedClassesForTeacher(user) {
	const [periodData, waliClasses] = await Promise.all([
		fetchPeriodKbmAndJadwal(dbAdmin, {
			userId: user.id_user,
			selectFields: 'kelas, tahun_ajar, semester',
		}),
		getWaliClassesForUser(dbAdmin, { userId: user.id_user, userName: user.nama_lengkap }),
	]);
	const kbmClasses = [...(periodData.kbmRows || []), ...(periodData.jadwalRows || [])].map((r) => r.kelas).filter(Boolean);
	const waliClassNames = (waliClasses || []).map((r) => r.nama_kelas).filter(Boolean);
	return [...new Set([...kbmClasses, ...waliClassNames])];
}

function sanitizeUsersRows(data) {
	if (!data) return data;
	if (Array.isArray(data)) {
		return data.map((row) => {
			if (!row || typeof row !== 'object') return row;
			const { password_hash, ...rest } = row;
			return rest;
		});
	}
	if (typeof data === 'object') {
		const { password_hash, ...rest } = data;
		return rest;
	}
	return data;
}

export async function POST(req) {
	try {
		const user = await getSessionUser(req);
		if (!user) {
			return NextResponse.json({ error: { message: 'Unauthorized: Sesi login tidak valid.' } }, { status: 401 });
		}

		const spec = await req.json();
		const table = String(spec?.table || '').trim();
		const action = String(spec?.action || 'select').trim().toLowerCase();

		if (!table || !TABLE_SCHEMA[table]) {
			return NextResponse.json({ error: { message: `Tabel "${table}" tidak diizinkan.` } }, { status: 400 });
		}

		if (!['select', 'insert', 'update', 'upsert', 'delete'].includes(action)) {
			return NextResponse.json({ error: { message: `Aksi "${action}" tidak valid.` } }, { status: 400 });
		}

		// Role Kepala Sekolah bersifat hanya-baca (monitoring/supervisi)
		if (user.role === 'Kepala Sekolah' && action !== 'select') {
			return NextResponse.json(
				{ error: { message: 'Akses Ditolak: Kepala Sekolah hanya memiliki hak akses pantau (read-only).' } },
				{ status: 403 }
			);
		}

		// Mutasi akun pengguna wajib melalui /api/users atau /api/profil/akun
		if (table === 'users' && action !== 'select') {
			return NextResponse.json(
				{ error: { message: 'Akses Ditolak: Perubahan data pengguna harus melalui endpoint akun/admin.' } },
				{ status: 403 }
			);
		}

		// Mutasi app_settings wajib Admin
		if (table === 'app_settings' && action !== 'select' && user.role !== 'Admin' && user.role !== 'Superadmin') {
			return NextResponse.json(
				{ error: { message: 'Akses Ditolak: Hanya Admin yang dapat mengubah pengaturan aplikasi.' } },
				{ status: 403 }
			);
		}

		const isGuruLike = user.role === 'Guru' || user.role === 'Wali Kelas';

		// Role selain privileged read & Guru/Wali Kelas (mis. Keamanan) hanya boleh membaca profil dirinya sendiri di tabel users
		if (!CLIENT_QUERY_PRIVILEGED_READ.has(user.role) && !isGuruLike) {
			if (!(action === 'select' && table === 'users')) {
				return NextResponse.json(
					{ error: { message: 'Akses Ditolak: Peran Anda tidak diizinkan mengakses endpoint query langsung.' } },
					{ status: 403 }
				);
			}
		}

		// Non-admin/kurikulum tidak boleh memutasi tabel selain 'catatan' pribadi dan 'jadwal' milik sendiri
		if (action !== 'select' && !CLIENT_QUERY_PRIVILEGED_WRITE.has(user.role)) {
			const canGuruMutate = table === 'catatan' || (table === 'jadwal' && isGuruLike);
			if (!canGuruMutate) {
				return NextResponse.json(
					{ error: { message: `Akses Ditolak: Operasi tulis untuk tabel "${table}" harus melalui endpoint API resmi.` } },
					{ status: 403 }
				);
			}
		}

		let query = dbAdmin.from(table);

		if (action === 'insert') {
			let payload = spec.payload;
			if (table === 'catatan') {
				const list = Array.isArray(payload) ? payload : [payload];
				payload = list.map((item) => ({ ...item, user_id: user.id_user }));
			} else if (table === 'jadwal' && isGuruLike) {
				const list = Array.isArray(payload) ? payload : [payload];
				payload = list.map((item) => ({ ...item, id_user: user.id_user }));
			}
			query = query.insert(payload);
		} else if (action === 'update') {
			let payload = spec.payload;
			if (table === 'jadwal' && isGuruLike && payload && typeof payload === 'object') {
				const { id_user: _ignored, ...safePayload } = payload;
				payload = safePayload;
			}
			query = query.update(payload);
		} else if (action === 'upsert') {
			let payload = spec.payload;
			if (table === 'catatan') {
				const list = Array.isArray(payload) ? payload : [payload];
				payload = list.map((item) => ({ ...item, user_id: user.id_user }));
			}
			query = query.upsert(payload, spec.upsertOptions || {});
		} else if (action === 'delete') {
			query = query.delete();
		}

		if (action === 'select' || spec.hasSelect) {
			let selectCols = spec.select || '*';
			if (table === 'users') {
				if (String(selectCols).trim() === '*' || String(selectCols).includes('password_hash')) {
					selectCols = SAFE_USERS_SELECT;
				}
			}
			query = query.select(selectCols, spec.selectOptions || {});
		}

		for (const f of spec.filters || []) {
			if (!f) continue;
			if (f.type === 'op') {
				const col = f.col === 'auth_id' && table === 'users' ? 'id_user' : f.col;
				if (typeof query[f.op] === 'function') {
					query = query[f.op](col, f.val);
				}
			} else if (f.type === 'filter') {
				query = query.filter(f.col, f.op, f.val);
			} else if (f.type === 'not') {
				query = query.not(f.col, f.op, f.val);
			} else if (f.type === 'match') {
				query = query.match(f.obj);
			} else if (f.type === 'or') {
				query = query.or(f.expr);
			}
		}

		// Isolasi catatan pribadi agar pengguna hanya bisa membaca/mengubah catatannya sendiri
		if (table === 'catatan') {
			query = query.eq('user_id', user.id_user);
		}
		if (table === 'jadwal' && isGuruLike) {
			query = query.eq('id_user', user.id_user);
		}

		let allowedTeacherClasses = null;
		if (action === 'select' && !CLIENT_QUERY_PRIVILEGED_READ.has(user.role) && !isGuruLike && table === 'users') {
			query = query.eq('id_user', user.id_user);
		} else if (action === 'select' && !CLIENT_QUERY_PRIVILEGED_READ.has(user.role) && isGuruLike) {
			if (table === 'users') {
				query = query.eq('id_user', user.id_user);
			} else if (table === 'guru_kbm') {
				query = query.eq('id_user', user.id_user);
			} else if (table === 'jurnal') {
				query = query.eq('guru_id', user.id_user);
			} else if (table === 'siswa') {
				allowedTeacherClasses = await getAllowedClassesForTeacher(user);
				if (allowedTeacherClasses.length === 0) {
					return NextResponse.json({ data: [], error: null, count: 0 });
				}
				query = query.in('kelas', allowedTeacherClasses);
			} else if (table === 'poin' || table === 'absensi_harian_siswa' || table === 'absensi_mapel_siswa') {
				allowedTeacherClasses = await getAllowedClassesForTeacher(user);
			}
		}

		for (const o of spec.orders || []) {
			if (o?.col) {
				query = query.order(o.col, { ascending: o.ascending !== false, nullsFirst: o.nullsFirst });
			}
		}

		if (spec.offset !== null && spec.offset !== undefined && spec.limit !== null && spec.limit !== undefined) {
			const start = Math.max(0, parseInt(spec.offset, 10) || 0);
			const lim = Math.max(1, parseInt(spec.limit, 10) || 1);
			query = query.range(start, start + lim - 1);
		} else if (spec.limit !== null && spec.limit !== undefined) {
			query = query.limit(spec.limit);
		}

		if (spec.singleMode === 'single') query = query.single();
		else if (spec.singleMode === 'maybeSingle') query = query.maybeSingle();

		const result = await query;
		let data = table === 'users' ? sanitizeUsersRows(result.data) : result.data;

		if (
			action === 'select' &&
			Array.isArray(data) &&
			data.length > 0 &&
			allowedTeacherClasses !== null &&
			(table === 'poin' || table === 'absensi_harian_siswa' || table === 'absensi_mapel_siswa')
		) {
			let allowedSiswaIds = new Set();
			if (allowedTeacherClasses.length > 0) {
				const { data: allowedSiswa } = await dbAdmin
					.from('siswa')
					.select('id')
					.in('kelas', allowedTeacherClasses);
				allowedSiswaIds = new Set((allowedSiswa || []).map((s) => String(s.id)));
			}
			data = data.filter((row) => {
				if (table === 'poin' && row.guru_id && String(row.guru_id) === String(user.id_user)) return true;
				return row.siswa_id && allowedSiswaIds.has(String(row.siswa_id));
			});
		}

		return NextResponse.json({
			data,
			error: result.error,
			count: result.count ?? null,
		});
	} catch (err) {
		console.error('POST /api/client-query error:', err);
		return NextResponse.json(
			{ data: null, error: { message: err?.message || 'Query error', code: '500' } },
			{ status: 500 }
		);
	}
}
