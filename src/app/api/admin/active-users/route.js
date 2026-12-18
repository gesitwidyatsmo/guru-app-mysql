import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import { classifyUserActivity } from '@/lib/activeUsersUtils';

const ALLOWED_ROLES = new Set(['Admin', 'Kepala Sekolah']);

/**
 * Endpoint On-Demand (hanya dipanggil saat tombol Cek User Aktif diklik di halaman Pemeliharaan).
 * Mengembalikan daftar pengguna terurut dari aktivitas terbaru beserta klasifikasi statusnya.
 */
export async function GET(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json(
				{ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' },
				{ status: 401 }
			);
		}

		if (!ALLOWED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: 'Akses ditolak: Hanya Administrator yang dapat memeriksa aktivitas pengguna.' },
				{ status: 403 }
			);
		}

		const { data: users, error } = await supabaseAdmin
			.from('users')
			.select('id_user, username, nama_lengkap, role, last_seen_at, last_logout_at');

		if (error) {
			const msg = String(error.message || '');
			if (msg.includes('last_seen_at') || msg.includes('last_logout_at')) {
				return NextResponse.json(
					{
						error: 'Kolom pelacakan aktivitas belum tersedia di database. Jalankan migrasi SQL `20261212_add_user_activity_tracking.sql` terlebih dahulu.',
						migrationRequired: true,
					},
					{ status: 503 }
				);
			}
			throw error;
		}

		const nowMs = Date.now();
		const enrichedUsers = (users || []).map((u) => {
			const activity = classifyUserActivity(u, nowMs);
			return {
				id_user: u.id_user,
				username: u.username,
				nama_lengkap: u.nama_lengkap,
				role: u.role,
				last_seen_at: u.last_seen_at || null,
				last_logout_at: u.last_logout_at || null,
				...activity,
			};
		});

		enrichedUsers.sort((a, b) => {
			if (a.sortPriority !== b.sortPriority) {
				return a.sortPriority - b.sortPriority;
			}
			const aTime = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
			const bTime = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
			if (aTime !== bTime) return bTime - aTime;
			return String(a.nama_lengkap || '').localeCompare(String(b.nama_lengkap || ''), 'id');
		});

		const summary = {
			total: enrichedUsers.length,
			active_now: enrichedUsers.filter((u) => u.status === 'active_now').length,
			recent: enrichedUsers.filter((u) => u.status === 'recent').length,
			today: enrichedUsers.filter((u) => u.status === 'today').length,
			logged_out: enrichedUsers.filter((u) => u.status === 'logged_out').length,
			inactive: enrichedUsers.filter((u) => u.status === 'inactive').length,
			never: enrichedUsers.filter((u) => u.status === 'never').length,
		};

		return NextResponse.json(
			{
				checkedAt: new Date(nowMs).toISOString(),
				summary,
				users: enrichedUsers,
			},
			{ status: 200 }
		);
	} catch (error) {
		console.error('GET /api/admin/active-users error:', error);
		return NextResponse.json(
			{ error: 'Gagal memeriksa aktivitas pengguna.' },
			{ status: 500 }
		);
	}
}
