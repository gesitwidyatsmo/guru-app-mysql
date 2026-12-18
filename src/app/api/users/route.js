import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { recordAuditLog } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';

function generateUID() {
	return 'UID-' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase();
}

const SAFE_USER_COLUMNS = 'id_user, auth_id, username, nama_lengkap, role, nip, last_seen_at, last_logout_at, created_at';

// ---------------------------------------------------------------------------
// METHOD GET - Menampilkan Daftar Pengguna
// ---------------------------------------------------------------------------
export async function GET(req) {
	try {
		const role = req.headers.get('x-user-role');
		if (role !== 'Admin' && role !== 'Kepala Sekolah' && role !== 'Bendahara' && role !== 'Kesiswaan' && role !== 'Kurikulum') {
			return NextResponse.json({ error: 'Akses Ditolak: Hanya Admin, Kepala Sekolah, Bendahara, Kesiswaan, atau Kurikulum yang diizinkan mengakses daftar pengguna.' }, { status: 403 });
		}

		const db = await createClient();
		let query = db.from('users').select(SAFE_USER_COLUMNS).order('created_at', { ascending: false });

		const { searchParams } = new URL(req.url);
		const filterRole = searchParams.get('role');

		if (filterRole) {
			query = query.eq('role', filterRole);
		}

		const { data: users, error } = await query;

		if (error) throw error;

		return NextResponse.json(users || [], {
			status: 200,
			headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' },
		});
	} catch (error) {
		console.error('Error GET Pengguna:', error);
		return NextResponse.json({ error: 'Terjadi kesalahan sistem.' }, { status: 500 });
	}
}

// ---------------------------------------------------------------------------
// METHOD POST - Menambahkan Guru / Admin Baru
// ---------------------------------------------------------------------------
export async function POST(req) {
	try {
		const roleHeader = req.headers.get('x-user-role');
		if (roleHeader !== 'Admin') {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin.' }, { status: 403 });
		}

		const { username, password, nama_lengkap, role, nip } = await req.json();
		const cleanUsername = String(username || '').trim();

		if (!cleanUsername || !password || !nama_lengkap || !role) {
			return NextResponse.json({ error: 'Seluruh form data wajib dilengkapi.' }, { status: 400 });
		}

		if (String(password).length < 6) {
			return NextResponse.json({ error: 'Password minimal 6 karakter.' }, { status: 400 });
		}

		// Cek duplikasi username di tabel MySQL users
		const { data: existing } = await supabaseAdmin
			.from('users')
			.select('id_user')
			.eq('username', cleanUsername)
			.maybeSingle();

		if (existing) {
			return NextResponse.json({ error: `Username '${cleanUsername}' sudah dipakai pengguna lain.` }, { status: 409 });
		}

		const passwordHash = await bcrypt.hash(String(password), 10);
		const newUserId = generateUID();
		const insertPayload = {
			id_user: newUserId,
			auth_id: newUserId,
			username: cleanUsername,
			password_hash: passwordHash,
			nama_lengkap: String(nama_lengkap).trim(),
			role,
		};
		if (nip !== undefined && nip !== null) {
			insertPayload.nip = String(nip).trim() || null;
		}

		const { error: profileError } = await supabaseAdmin.from('users').insert(insertPayload);

		if (profileError) {
			console.error('Profile Create Error:', profileError.message);
			if (profileError.code === '23505') {
				return NextResponse.json({ error: `Username '${cleanUsername}' sudah dipakai pengguna lain.` }, { status: 409 });
			}
			return NextResponse.json({ error: `Gagal membuat profil pengguna: ${profileError.message}` }, { status: 500 });
		}

		await recordAuditLog({
			actorId: req.headers.get('x-user-id'),
			actorRole: roleHeader,
			actorName: req.headers.get('x-user-name') ? decodeURIComponent(req.headers.get('x-user-name')) : '',
			action: 'create_user',
			entityType: 'users',
			entityId: newUserId,
			details: { username: cleanUsername, role },
		});

		return NextResponse.json({ success: true, message: 'Akun berhasil ditambahkan', id: newUserId }, { status: 201 });
	} catch (error) {
		console.error('Error POST Pengguna:', error);
		return NextResponse.json({ error: `Terjadi kesalahan sistem: ${error.message}` }, { status: 500 });
	}
}

// ---------------------------------------------------------------------------
// METHOD PUT - Modifikasi Data / Reset Password
// ---------------------------------------------------------------------------
export async function PUT(req) {
	try {
		const roleHeader = req.headers.get('x-user-role');
		if (roleHeader !== 'Admin') {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin.' }, { status: 403 });
		}

		const body = await req.json();
		const { id_user, username, nama_lengkap, role, password_baru, nip } = body;

		if (!id_user) {
			return NextResponse.json({ error: 'Parameter id_user diperlukan.' }, { status: 400 });
		}

		const { data: userProfile, error: fetchError } = await supabaseAdmin
			.from('users')
			.select('id_user, username')
			.eq('id_user', id_user)
			.single();

		if (fetchError || !userProfile) {
			return NextResponse.json({ error: 'Sistem tidak menemukan akun ini.' }, { status: 404 });
		}

		const profileUpdates = {};
		if (username && username !== userProfile.username) {
			const cleanUsername = String(username).trim();
			const { data: dupUser } = await supabaseAdmin
				.from('users')
				.select('id_user')
				.eq('username', cleanUsername)
				.neq('id_user', id_user)
				.maybeSingle();
			if (dupUser) {
				return NextResponse.json({ error: `Username '${cleanUsername}' sudah dipakai pengguna lain.` }, { status: 409 });
			}
			profileUpdates.username = cleanUsername;
		}
		if (nama_lengkap) profileUpdates.nama_lengkap = String(nama_lengkap).trim();
		if (role) profileUpdates.role = role;
		if (nip !== undefined) profileUpdates.nip = nip ? String(nip).trim() : null;
		if (password_baru && String(password_baru).trim() !== '') {
			if (String(password_baru).length < 6) {
				return NextResponse.json({ error: 'Password baru minimal 6 karakter.' }, { status: 400 });
			}
			profileUpdates.password_hash = await bcrypt.hash(String(password_baru), 10);
		}

		if (Object.keys(profileUpdates).length > 0) {
			const { error: profileError } = await supabaseAdmin.from('users').update(profileUpdates).eq('id_user', id_user);
			if (profileError) {
				console.error('Profile Update Error:', profileError.message);
				return NextResponse.json({ error: 'Gagal mengupdate profil.' }, { status: 500 });
			}
		}

		await recordAuditLog({
			actorId: req.headers.get('x-user-id'),
			actorRole: roleHeader,
			actorName: req.headers.get('x-user-name') ? decodeURIComponent(req.headers.get('x-user-name')) : '',
			action: 'update_user',
			entityType: 'users',
			entityId: id_user,
			details: { updated_fields: Object.keys(profileUpdates).filter((k) => k !== 'password_hash'), password_changed: Boolean(profileUpdates.password_hash) },
		});

		return NextResponse.json({ success: true, message: 'Informasi pengguna berhasil dimutakhirkan.' }, { status: 200 });
	} catch (error) {
		console.error('Error PUT Pengguna:', error);
		return NextResponse.json({ error: 'Terjadi kesalahan pembaruan sistem.' }, { status: 500 });
	}
}

// ---------------------------------------------------------------------------
// METHOD DELETE - Mencabut Hak Akses
// ---------------------------------------------------------------------------
export async function DELETE(req) {
	try {
		const roleHeader = req.headers.get('x-user-role');
		const loggedInUserId = req.headers.get('x-user-id');

		if (roleHeader !== 'Admin') {
			return NextResponse.json({ error: 'Akses Ditolak: Khusus Admin.' }, { status: 403 });
		}

		const { searchParams } = new URL(req.url);
		const id_user = searchParams.get('id_user');

		if (!id_user) {
			return NextResponse.json({ error: 'ID Pengguna wajib dikirimkan.' }, { status: 400 });
		}

		if (loggedInUserId === id_user) {
			return NextResponse.json({ error: 'Peringatan: Anda tidak diizinkan menghapus akun Anda sendiri selagi aktif.' }, { status: 403 });
		}

		const { data: userProfile, error: fetchError } = await supabaseAdmin
			.from('users')
			.select('id_user')
			.eq('id_user', id_user)
			.single();

		if (fetchError || !userProfile) {
			return NextResponse.json({ error: 'Akun gagal dihapus (Tidak Ditemukan).' }, { status: 404 });
		}

		const { error: deleteError } = await supabaseAdmin
			.from('users')
			.delete()
			.eq('id_user', id_user);

		if (deleteError) {
			console.error('Delete User Error:', deleteError.message);
			return NextResponse.json({ error: 'Gagal menghapus akun pengguna.' }, { status: 500 });
		}

		await recordAuditLog({
			actorId: loggedInUserId,
			actorRole: roleHeader,
			actorName: req.headers.get('x-user-name') ? decodeURIComponent(req.headers.get('x-user-name')) : '',
			action: 'delete_user',
			entityType: 'users',
			entityId: id_user,
		});

		return NextResponse.json({ success: true, message: 'Akun Pengguna dicabut selamanya.' }, { status: 200 });
	} catch (error) {
		console.error('Error DELETE Pengguna:', error);
		return NextResponse.json({ error: 'Kegagalan komunikasi database internal.' }, { status: 500 });
	}
}
