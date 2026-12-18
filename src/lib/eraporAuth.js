import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { SESSION_TOKEN_COOKIE, verifySessionToken } from '@/lib/sessionToken';

export const PRIVILEGED_ROLES = new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']);
export const EDIT_PRIVILEGED_ROLES = new Set(['Admin', 'Kurikulum', 'Superadmin']);
export const SISWA_WRITE_PRIVILEGED_ROLES = new Set(['Admin', 'Kurikulum', 'Superadmin', 'Kesiswaan']);
export const ACADEMIC_ROLES = new Set(['Guru', 'Wali Kelas', 'Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']);
export const READ_ONLY_ERAPOR_ROLES = new Set(['Kepala Sekolah']);

/**
 * Mengambil identitas pengguna secara aman pada server API E-Rapor.
 * Hanya memercayai token JWT HttpOnly tertandatangani atau sesi Supabase Auth terverifikasi,
 * TIDAK pernah memercayai cookie `user_role`/`user_id` mentah atau header tak terverifikasi.
 */
export async function getERaporAuth(request, supabaseOverride = null) {
	const cookieStore = await cookies();
	const rawToken = cookieStore.get(SESSION_TOKEN_COOKIE)?.value;

	if (rawToken) {
		const verified = await verifySessionToken(rawToken);
		if (verified) {
			return {
				userId: verified.id,
				role: verified.role,
				userName: verified.nama_lengkap || '',
			};
		}
	}

	// Fallback aman: verifikasi sesi via server client + tabel users
	try {
		const sessionClient = await createClient();
		const {
			data: { user },
		} = await sessionClient.auth.getUser();
		if (!user) {
			return { userId: null, role: null, userName: '' };
		}

		const db = supabaseAdmin || supabaseOverride || sessionClient;
		const { data: userProfile } = await db
			.from('users')
			.select('id_user, role, nama_lengkap')
			.eq('id_user', user.id)
			.maybeSingle();

		if (userProfile) {
			return {
				userId: userProfile.id_user,
				role: String(userProfile.role || '').trim(),
				userName: userProfile.nama_lengkap || '',
			};
		}
	} catch (err) {
		console.error('getERaporAuth error:', err);
	}

	return { userId: null, role: null, userName: '' };
}

/**
 * Memastikan pengguna terautentikasi dan memiliki role yang diizinkan.
 * Mengembalikan NextResponse (401/403) jika ditolak, atau null jika lolos.
 */
export function requireERaporRole(auth, allowedRoles = ACADEMIC_ROLES) {
	if (!auth?.userId || !auth?.role) {
		return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' }, { status: 401 });
	}
	if (allowedRoles && !allowedRoles.has(auth.role)) {
		return NextResponse.json({ error: 'Akses Ditolak: Anda tidak memiliki hak akses untuk modul E-Rapor ini.' }, { status: 403 });
	}
	return null;
}

/**
 * Memastikan pengguna berhak melakukan operasi tulis (mutasi data) E-Rapor.
 * Role Kepala Sekolah bersifat hanya-baca (monitoring/supervisi) dan selalu ditolak pada endpoint tulis.
 */
export function requireERaporWriteAccess(auth, allowedRoles = ACADEMIC_ROLES) {
	const roleError = requireERaporRole(auth, allowedRoles);
	if (roleError) return roleError;
	if (READ_ONLY_ERAPOR_ROLES.has(auth.role)) {
		return NextResponse.json(
			{ error: 'Akses Ditolak: Akun Kepala Sekolah bersifat hanya-baca (monitoring/supervisi) dan tidak dapat mengubah data E-Rapor.' },
			{ status: 403 }
		);
	}
	return null;
}

/**
 * Pencocokan ketat nama Wali Kelas pada kolom teks `kelas.wali_kelas`
 * (menghindari false-positive substring seperti "Adi" cocok dengan "Adi Putra").
 */
export function matchesWaliNameStrict(waliKelasField, userNamaLengkap) {
	const target = String(userNamaLengkap || '').trim().toLowerCase();
	const raw = String(waliKelasField || '').trim().toLowerCase();
	if (!target || !raw) return false;
	if (raw === target) return true;
	const tokens = raw.split(/[,;/&|\n]+/).map((t) => t.trim()).filter(Boolean);
	return tokens.some((t) => t === target);
}

export function resolveWaliKelasName(kls) {
	if (!kls) return '';
	const joinedName = Array.isArray(kls.users)
		? kls.users[0]?.nama_lengkap
		: kls.users?.nama_lengkap;
	return String(joinedName || kls.wali_kelas || '').trim();
}

const KELAS_WITH_WALI_SELECT =
	'id, nama_kelas, id_wali_kelas, wali_kelas, users!kelas_id_wali_kelas_fkey(nama_lengkap)';

const hasQueryRows = (data) => (Array.isArray(data) ? data.length > 0 : Boolean(data));

/**
 * Mengembalikan daftar id `tahun_ajar` bila `tahunAjar` merujuk ke tahun ajaran arsip (is_aktif = false),
 * atau `null` jika tidak ada parameter, sama dengan tahun aktif, atau tabel belum tersedia.
 */
async function resolveArchiveTahunAjarIds(db, tahunAjar) {
	const cleanTa = String(tahunAjar || '').trim();
	if (!cleanTa || typeof db?.from !== 'function') return null;
	try {
		const res = await db.from('tahun_ajar').select('id, nama, is_aktif').eq('nama', cleanTa);
		const rows = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];
		if (rows.length === 0) return null;
		if (rows.some((r) => Boolean(r?.is_aktif))) return null;
		const ids = rows.map((r) => r?.id).filter(Boolean);
		return ids.length > 0 ? ids : null;
	} catch {
		return null;
	}
}

/**
 * Mengambil seluruh daftar rombel binaan Wali Kelas secara konsisten dari:
 * 1) riwayat tabel `wali_kelas` bila `tahunAjar` arsip,
 * 2) kolom `kelas.id_wali_kelas`, 3) tabel relasi `wali_kelas`, dan 4) fallback nama ketat `kelas.wali_kelas`.
 */
export async function getWaliClassesForUser(supabase, { userId, userName = '', tahunAjar = '' } = {}) {
	if (!userId) return [];

	const db = supabaseAdmin || supabase;
	const archiveTaIds = tahunAjar ? await resolveArchiveTahunAjarIds(db, tahunAjar) : null;
	if (archiveTaIds && archiveTaIds.length > 0) {
		const [{ data: userArchiveRows }, { data: anyArchiveRows }] = await Promise.all([
			db
				.from('wali_kelas')
				.select(`id_kelas, kelas:id_kelas(${KELAS_WITH_WALI_SELECT})`)
				.eq('user_id', userId)
				.in('tahun_ajar_id', archiveTaIds),
			db.from('wali_kelas').select('id').in('tahun_ajar_id', archiveTaIds).limit(1),
		]);

		if (hasQueryRows(anyArchiveRows)) {
			const archivedMap = new Map();
			(userArchiveRows || []).forEach((r) => {
				const kls = r?.kelas;
				if (!kls?.id || archivedMap.has(kls.id)) return;
				archivedMap.set(kls.id, {
					id: kls.id,
					nama_kelas: kls.nama_kelas,
					id_wali_kelas: kls.id_wali_kelas,
					wali_kelas: resolveWaliKelasName(kls) || null,
				});
			});
			return Array.from(archivedMap.values()).sort((a, b) =>
				String(a.nama_kelas || '').localeCompare(String(b.nama_kelas || ''), 'id')
			);
		}
	}
	const trimmedUserName = String(userName || '').trim();
	const [{ data: directRows }, { data: relasiRows }, userRowRes, initialByNameRes] = await Promise.all([
		db.from('kelas').select(KELAS_WITH_WALI_SELECT).eq('id_wali_kelas', userId),
		db
			.from('wali_kelas')
			.select(`id_kelas, kelas:id_kelas(${KELAS_WITH_WALI_SELECT})`)
			.eq('user_id', userId)
			.eq('is_active', true),
		trimmedUserName
			? Promise.resolve({ data: { nama_lengkap: trimmedUserName } })
			: db.from('users').select('nama_lengkap').eq('id_user', userId).maybeSingle(),
		trimmedUserName
			? db
					.from('kelas')
					.select(KELAS_WITH_WALI_SELECT)
					.ilike('wali_kelas', `%${trimmedUserName}%`)
			: Promise.resolve({ data: null }),
	]);

	const resolvedName = String(userRowRes?.data?.nama_lengkap || trimmedUserName || '').trim();
	let textRows = [];
	if (resolvedName) {
		let byName = initialByNameRes?.data;
		if (!trimmedUserName) {
			const res = await db
				.from('kelas')
				.select(KELAS_WITH_WALI_SELECT)
				.ilike('wali_kelas', `%${resolvedName}%`);
			byName = res?.data;
		}
		textRows = (byName || []).filter(
			(r) =>
				(!r.id_wali_kelas || r.id_wali_kelas === userId) &&
				matchesWaliNameStrict(r.wali_kelas, resolvedName)
		);
	}

	const validRelasiClasses = (relasiRows || [])
		.map((r) => r.kelas)
		.filter((kls) => Boolean(kls) && (!kls.id_wali_kelas || kls.id_wali_kelas === userId));

	const merged = new Map();
	[...(directRows || []), ...validRelasiClasses, ...textRows].forEach((kls) => {
		if (!kls?.id) return;
		if (!merged.has(kls.id)) {
			merged.set(kls.id, {
				id: kls.id,
				nama_kelas: kls.nama_kelas,
				id_wali_kelas: kls.id_wali_kelas,
				wali_kelas: resolveWaliKelasName(kls) || null,
			});
		}
	});

	return Array.from(merged.values()).sort((a, b) =>
		String(a.nama_kelas || '').localeCompare(String(b.nama_kelas || ''), 'id')
	);
}

/**
 * Memvalidasi apakah pengguna boleh mengakses/mengelola data Wali Kelas suatu rombel.
 */
export async function verifyWaliKelasAccess(
	supabase,
	{ userId, role, userName = '', kelasId = null, kelasRow = null, tahunAjar = '', forWrite = false }
) {
	if (forWrite) {
		if (READ_ONLY_ERAPOR_ROLES.has(role)) return false;
		if (EDIT_PRIVILEGED_ROLES.has(role)) return true;
	} else if (PRIVILEGED_ROLES.has(role)) {
		return true;
	}
	if ((role !== 'Guru' && role !== 'Wali Kelas') || !userId) return false;

	let kls = kelasRow;
	if (!kls && kelasId) {
		const { data } = await supabase
			.from('kelas')
			.select('id, id_wali_kelas, wali_kelas')
			.eq('id', kelasId)
			.maybeSingle();
		kls = data;
	}
	if (!kls) return false;

	if (!forWrite && tahunAjar) {
		const archiveTaIds = await resolveArchiveTahunAjarIds(supabase, tahunAjar);
		if (archiveTaIds && archiveTaIds.length > 0) {
			const targetKelasId = kls.id || kelasId;
			const [{ data: userArchiveRelasi }, { data: anyClassArchiveRelasi }] = await Promise.all([
				supabase
					.from('wali_kelas')
					.select('id')
					.eq('user_id', userId)
					.eq('id_kelas', targetKelasId)
					.in('tahun_ajar_id', archiveTaIds)
					.limit(1),
				supabase
					.from('wali_kelas')
					.select('id')
					.eq('id_kelas', targetKelasId)
					.in('tahun_ajar_id', archiveTaIds)
					.limit(1),
			]);
			if (hasQueryRows(userArchiveRelasi)) return true;
			if (hasQueryRows(anyClassArchiveRelasi)) return false;
		}
	}

	if (kls.id_wali_kelas) {
		return kls.id_wali_kelas === userId;
	}

	const { data: relasi } = await supabase
		.from('wali_kelas')
		.select('id')
		.eq('user_id', userId)
		.eq('id_kelas', kls.id || kelasId)
		.eq('is_active', true)
		.maybeSingle();
	if (relasi) return true;

	if (kls.wali_kelas) {
		let nama = userName;
		if (!nama) {
			const db = supabaseAdmin || supabase;
			const { data: userRow } = await db.from('users').select('nama_lengkap').eq('id_user', userId).maybeSingle();
			nama = userRow?.nama_lengkap || '';
		}
		if (matchesWaliNameStrict(kls.wali_kelas, nama)) {
			return true;
		}
	}

	return false;
}

/**
 * Memvalidasi apakah Guru memang ditugaskan mengajar mata pelajaran & kelas tersebut.
 */
export async function verifyTeacherMapelKelasAccess(
	supabase,
	{ userId, role, kelasNama, mapelNames = [], tahunAjar = '', semester = null, forWrite = false }
) {
	if (forWrite) {
		if (READ_ONLY_ERAPOR_ROLES.has(role)) return false;
		if (EDIT_PRIVILEGED_ROLES.has(role)) return true;
	} else if (PRIVILEGED_ROLES.has(role)) {
		return true;
	}
	if ((role !== 'Guru' && role !== 'Wali Kelas') || !userId || !kelasNama || mapelNames.length === 0) return false;

	const runLookup = async (taFilter = '') => {
		let kbmQ = supabase
			.from('guru_kbm')
			.select('id_kbm')
			.eq('id_user', userId)
			.eq('kelas', kelasNama)
			.in('mapel', mapelNames);
		let jdwQ = supabase
			.from('jadwal')
			.select('id')
			.eq('id_user', userId)
			.eq('kelas', kelasNama)
			.in('mapel', mapelNames);

		// Baik guru_kbm maupun jadwal berlaku lintas semester dalam 1 tahun ajar
		if (taFilter) {
			kbmQ = kbmQ.eq('tahun_ajar', taFilter);
			jdwQ = jdwQ.eq('tahun_ajar', taFilter);
		}

		return Promise.all([kbmQ.limit(1), jdwQ.limit(1)]);
	};

	let targetTa = String(tahunAjar || '').trim();
	const targetSem = semester ? parseInt(semester, 10) : null;

	// Jika pemanggil menyertakan periode eksplisit, enforce tahun_ajar (berlaku sama untuk Sem 1 & 2)
	if (targetTa || targetSem) {
		if (!targetTa) {
			try {
				const taRes = await supabase.from('tahun_ajar').select('nama').eq('is_aktif', true).maybeSingle?.();
				targetTa = taRes?.data?.nama || '';
			} catch {
				// ignore mock without maybeSingle
			}
		}
		let [kbmRes, jdwRes] = await runLookup(targetTa);

		const isMissingCol = (err) =>
			err?.code === '42703' || /does not exist|could not find/i.test(String(err?.message || ''));
		if (isMissingCol(kbmRes?.error) || isMissingCol(jdwRes?.error)) {
			[kbmRes, jdwRes] = await runLookup('');
			return Boolean((kbmRes?.data && kbmRes.data.length > 0) || (jdwRes?.data && jdwRes.data.length > 0));
		}

		return Boolean((kbmRes?.data && kbmRes.data.length > 0) || (jdwRes?.data && jdwRes.data.length > 0));
	}

	const [kbmRes, jdwRes] = await runLookup('');
	return Boolean((kbmRes.data && kbmRes.data.length > 0) || (jdwRes.data && jdwRes.data.length > 0));
}

/**
 * Memvalidasi akses Wali Kelas berdasarkan nama kelas (mendelegasikan ke verifyWaliKelasAccess).
 */
export async function verifyWaliKelasByNameAccess(
	supabase,
	{ userId, role, userName = '', kelasNama, tahunAjar = '', forWrite = false }
) {
	if (forWrite) {
		if (READ_ONLY_ERAPOR_ROLES.has(role)) return false;
		if (EDIT_PRIVILEGED_ROLES.has(role)) return true;
	} else if (PRIVILEGED_ROLES.has(role)) {
		return true;
	}

	const cleanNama = String(kelasNama || '').trim();
	if (!cleanNama) return false;

	const db = supabaseAdmin || supabase;
	const { data: kelasRow } = await db
		.from('kelas')
		.select('id, nama_kelas, id_wali_kelas, wali_kelas')
		.ilike('nama_kelas', cleanNama)
		.maybeSingle();

	if (!kelasRow) return false;

	return verifyWaliKelasAccess(db, {
		userId,
		role,
		userName,
		kelasId: kelasRow.id,
		kelasRow,
		tahunAjar,
		forWrite,
	});
}

/**
 * Memvalidasi izin tulis data siswa/rombel untuk Admin/Kurikulum/Superadmin/(Kesiswaan)
 * atau Wali Kelas yang membina kelas target. Mengembalikan NextResponse jika ditolak, atau null jika lolos.
 */
export async function requireSiswaClassWriteAccess(
	supabase,
	auth,
	kelasNama,
	{ allowKesiswaan = false, forbiddenMessage } = {}
) {
	if (!auth?.userId || !auth?.role) {
		return NextResponse.json(
			{ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' },
			{ status: 401 }
		);
	}
	if (READ_ONLY_ERAPOR_ROLES.has(auth.role)) {
		return NextResponse.json(
			{ error: 'Akses Ditolak: Akun Kepala Sekolah bersifat hanya-baca dan tidak dapat mengubah data siswa/rombel.' },
			{ status: 403 }
		);
	}
	if (EDIT_PRIVILEGED_ROLES.has(auth.role) || (allowKesiswaan && auth.role === 'Kesiswaan')) {
		return null;
	}
	if (auth.role === 'Guru' || auth.role === 'Wali Kelas') {
		const isWali = await verifyWaliKelasByNameAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasNama,
			forWrite: true,
		});
		if (isWali) return null;
		return NextResponse.json(
			{
				error:
					forbiddenMessage ||
					'Akses Ditolak: Anda bukan wali kelas dari rombel ini.',
			},
			{ status: 403 }
		);
	}
	return NextResponse.json(
		{ error: forbiddenMessage || 'Akses Ditolak: Peran pengguna tidak memiliki hak mengubah data ini.' },
		{ status: 403 }
	);
}
