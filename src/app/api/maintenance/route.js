import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getMaintenanceStatus, setCachedMaintenanceStatus } from '@/lib/maintenanceMode';
import { getERaporAuth } from '@/lib/eraporAuth';
import { SESSION_TOKEN_COOKIE, verifySessionToken } from '@/lib/sessionToken';

const MAX_PESAN_LENGTH = 1500;
const MAX_ESTIMASI_LENGTH = 150;
const MAX_KONTAK_LENGTH = 50;

/**
 * Verifikasi lokal (tanpa query DB) apakah pemanggil membawa JWT sesi Admin yang valid.
 * Digunakan di GET agar hanya Admin yang dapat memicu forceRefresh (?refresh=1)
 * dan melihat metadata internal, sehingga publik tidak bisa melakukan cache-busting DoS.
 */
async function isVerifiedAdminFromCookie(req) {
	try {
		const rawToken = req.cookies?.get?.(SESSION_TOKEN_COOKIE)?.value;
		if (!rawToken) return false;
		const verified = await verifySessionToken(rawToken);
		return verified?.role === 'Admin';
	} catch {
		return false;
	}
}

// GET: Ambil status pemeliharaan saat ini (Akses Publik agar halaman pemeliharaan bisa polling)
export async function GET(req) {
	try {
		const { searchParams } = new URL(req.url);
		const wantsRefresh = searchParams.get('refresh') === '1';
		const isAdmin = await isVerifiedAdminFromCookie(req);
		const status = await getMaintenanceStatus(wantsRefresh && isAdmin);

		if (isAdmin) {
			return NextResponse.json(status);
		}

		// Saring metadata internal (updated_by, allow_admin_bypass) untuk respons publik
		return NextResponse.json({
			enabled: !!status?.enabled,
			pesan: status?.pesan || '',
			estimasi_selesai: status?.estimasi_selesai || '',
			kontak_bantuan: status?.kontak_bantuan || '',
			updated_at: status?.updated_at || '',
		});
	} catch (error) {
		console.error('❌ GET /api/maintenance error:', error);
		return NextResponse.json(
			{ error: 'Gagal memuat status pemeliharaan' },
			{ status: 500 }
		);
	}
}

// POST/PUT: Mengubah status pemeliharaan (Khusus Admin terverifikasi)
export async function POST(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json(
				{ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' },
				{ status: 401 }
			);
		}

		if (auth.role !== 'Admin') {
			return NextResponse.json(
				{ error: 'Akses ditolak: Hanya Administrator yang dapat mengubah status pemeliharaan sistem.' },
				{ status: 403 }
			);
		}

		let body;
		try {
			body = await req.json();
		} catch {
			return NextResponse.json({ error: 'Format payload JSON tidak valid.' }, { status: 400 });
		}

		if (!body || typeof body !== 'object' || Array.isArray(body)) {
			return NextResponse.json({ error: 'Payload harus berupa objek JSON.' }, { status: 400 });
		}

		const currentStatus = await getMaintenanceStatus(true);

		const nextPesan =
			body.pesan !== undefined ? String(body.pesan).trim() : currentStatus.pesan;
		const nextEstimasi =
			body.estimasi_selesai !== undefined
				? String(body.estimasi_selesai).trim()
				: currentStatus.estimasi_selesai;
		const nextKontak =
			body.kontak_bantuan !== undefined
				? String(body.kontak_bantuan).trim()
				: currentStatus.kontak_bantuan;

		if (nextPesan.length > MAX_PESAN_LENGTH) {
			return NextResponse.json(
				{ error: `Pesan pemeliharaan maksimal ${MAX_PESAN_LENGTH} karakter.` },
				{ status: 400 }
			);
		}
		if (nextEstimasi.length > MAX_ESTIMASI_LENGTH) {
			return NextResponse.json(
				{ error: `Estimasi selesai maksimal ${MAX_ESTIMASI_LENGTH} karakter.` },
				{ status: 400 }
			);
		}
		if (nextKontak.length > MAX_KONTAK_LENGTH) {
			return NextResponse.json(
				{ error: `Kontak bantuan maksimal ${MAX_KONTAK_LENGTH} karakter.` },
				{ status: 400 }
			);
		}

		const nowIso = new Date().toISOString();
		const updatedValue = {
			enabled: typeof body.enabled === 'boolean' ? body.enabled : currentStatus.enabled,
			pesan: nextPesan,
			estimasi_selesai: nextEstimasi,
			kontak_bantuan: nextKontak,
			allow_admin_bypass:
				body.allow_admin_bypass !== undefined
					? body.allow_admin_bypass !== false
					: currentStatus.allow_admin_bypass !== false,
			updated_at: nowIso,
			updated_by: auth.userName || 'Administrator',
		};

		const { error } = await supabaseAdmin
			.from('app_settings')
			.upsert(
				{
					key: 'maintenance_mode',
					value: updatedValue,
					updated_at: nowIso,
				},
				{ onConflict: 'key' }
			)
			.select()
			.single();

		if (error) {
			throw error;
		}

		// Perbarui in-memory cache seketika
		setCachedMaintenanceStatus(updatedValue);

		return NextResponse.json({
			success: true,
			message: updatedValue.enabled
				? 'Mode Pemeliharaan BERHASIL DIAKTIFKAN. Seluruh website dikunci.'
				: 'Mode Pemeliharaan BERHASIL DINONAKTIFKAN. Website kembali normal.',
			maintenance: updatedValue,
		});
	} catch (error) {
		console.error('❌ POST /api/maintenance error:', error);
		return NextResponse.json(
			{ error: 'Gagal memperbarui status pemeliharaan.' },
			{ status: 500 }
		);
	}
}

export async function PUT(req) {
	return POST(req);
}
