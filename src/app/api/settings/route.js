import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { clearSchoolBrandingCache } from '@/lib/schoolBranding';
import { getERaporAuth } from '@/lib/eraporAuth';
import { recordAuditLog } from '@/lib/auditLog';

export const dynamic = 'force-dynamic';

const PUBLIC_READABLE_SETTINGS_KEYS = new Set(['profil_sekolah', 'maintenance_mode']);
const PRIVILEGED_SETTINGS_LIST_ROLES = new Set(['Admin', 'Superadmin', 'Kepala Sekolah', 'Kurikulum', 'Bendahara']);
const BISAROH_SETTINGS_READ_ROLES = new Set(['Admin', 'Superadmin', 'Kepala Sekolah', 'Bendahara']);

// In-memory cache untuk key pengaturan yang sering dibaca agar hemat Egress Supabase
const CACHEABLE_SETTINGS_TTL_MS = {
	profil_sekolah: 5 * 60 * 1000, // 5 menit
	geofence: 60 * 1000, // 1 menit
	wa_admin_jurnal: 60 * 1000, // 1 menit
};
const settingsKeyCache = new Map();

function getCachedSettingResponse(key) {
	const ttl = CACHEABLE_SETTINGS_TTL_MS[key];
	if (!ttl) return null;
	const entry = settingsKeyCache.get(key);
	if (!entry) return null;
	if (Date.now() - entry.cachedAt >= ttl) {
		settingsKeyCache.delete(key);
		return null;
	}
	return entry.payload;
}

function setCachedSettingResponse(key, payload) {
	if (!CACHEABLE_SETTINGS_TTL_MS[key]) return;
	settingsKeyCache.set(key, { payload, cachedAt: Date.now() });
}

function invalidateSettingCache(key) {
	if (key) settingsKeyCache.delete(key);
}

function buildSettingHeaders(key, bypassCache = false) {
	if (bypassCache) {
		return { 'Cache-Control': 'no-store, no-cache, must-revalidate' };
	}
	if (key === 'profil_sekolah') {
		return { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' };
	}
	if (key === 'geofence' || key === 'wa_admin_jurnal') {
		return { 'Cache-Control': 'private, max-age=60, stale-while-revalidate=300' };
	}
	return {};
}

async function syncProfilAlamatToRaporSettings(client, alamatBaru) {
	const cleanAlamat = String(alamatBaru || '').trim();
	try {
		const [{ data: existingRapor }, { data: existingApp }] = await Promise.all([
			client.from('rapor_pengaturan').select('id').limit(1).maybeSingle(),
			client.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle(),
		]);

		const tasks = [];
		const nowIso = new Date().toISOString();
		if (existingRapor?.id) {
			tasks.push(
				client
					.from('rapor_pengaturan')
					.update({ alamat_sekolah: cleanAlamat, updated_at: nowIso })
					.eq('id', existingRapor.id)
			);
		}
		if (existingApp?.value && typeof existingApp.value === 'object') {
			tasks.push(
				client.from('app_settings').upsert(
					{
						key: 'rapor_settings',
						value: {
							...existingApp.value,
							alamat_sekolah: cleanAlamat,
							updated_at: nowIso,
						},
						updated_at: nowIso,
					},
					{ onConflict: 'key' }
				)
			);
		}
		if (tasks.length > 0) await Promise.all(tasks);
	} catch (syncErr) {
		console.warn('⚠️ Gagal menyinkronkan alamat ke pengaturan rapor:', syncErr?.message || syncErr);
	}
}

const DEFAULT_GEOFENCE = {
	enabled: false,
	lat: -6.200000,
	lng: 106.816666,
	radius: 200,
	nama_lokasi: 'Area Sekolah',
	berlaku_untuk: ['jurnal', 'absensi'],
	exempted_teachers: [],
};

async function getActiveKepsekInfo() {
	try {
		const { data: kepsekUser } = await supabaseAdmin
			.from('users')
			.select('nama_lengkap, nip')
			.eq('role', 'Kepala Sekolah')
			.order('created_at', { ascending: false })
			.limit(1)
			.maybeSingle();

		if (kepsekUser) {
			return {
				nama_kepsek: kepsekUser.nama_lengkap || '',
				nip_kepsek: kepsekUser.nip || '',
			};
		}
	} catch (err) {
		console.warn('⚠️ Gagal memuat user Kepala Sekolah:', err);
	}
	return { nama_kepsek: '', nip_kepsek: '' };
}

// GET — Ambil pengaturan aplikasi berdasarkan key atau semua
export async function GET(req) {
	try {
		const { searchParams } = new URL(req.url);
		const key = searchParams.get('key');
		const bypassCache = searchParams.get('fresh') === '1';

		// Hanya 'profil_sekolah' dan 'maintenance_mode' yang boleh dibaca tanpa sesi login
		if (!key || !PUBLIC_READABLE_SETTINGS_KEYS.has(key)) {
			const auth = await getERaporAuth(req, supabaseAdmin);
			if (!auth?.userId || !auth?.role) {
				return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu' }, { status: 401 });
			}
			if (!key && !PRIVILEGED_SETTINGS_LIST_ROLES.has(auth.role)) {
				return NextResponse.json({ error: 'Akses ditolak: Anda tidak berwenang melihat seluruh pengaturan.' }, { status: 403 });
			}
			if ((key === 'bisaroh_settings' || key === 'bisaroh_submissions') && !BISAROH_SETTINGS_READ_ROLES.has(auth.role)) {
				return NextResponse.json({ error: 'Akses ditolak: Pengaturan bisaroh hanya untuk Bendahara/Pimpinan.' }, { status: 403 });
			}
		}

		if (key && !bypassCache) {
			const cachedPayload = getCachedSettingResponse(key);
			if (cachedPayload) {
				return NextResponse.json(cachedPayload, { headers: buildSettingHeaders(key, false) });
			}
		}

		// Gunakan supabaseAdmin agar tidak terblokir RLS saat membaca profil sekolah / kop surat
		const supabase = supabaseAdmin || (await createClient());

		if (key) {
			const { data, error } = await supabase
				.from('app_settings')
				.select('*')
				.eq('key', key)
				.maybeSingle();

			if (error) {
				// Fallback jika tabel app_settings belum dibuat di Supabase
				if (error.code === '42P01' || error.message?.includes('does not exist')) {
					console.warn('⚠️ Tabel app_settings belum ada. Menggunakan nilai default untuk key:', key);
					if (key === 'geofence') {
						return NextResponse.json({ key: 'geofence', value: DEFAULT_GEOFENCE, _fallback: true });
					}
					if (key === 'profil_sekolah') {
						const kepsekInfo = await getActiveKepsekInfo();
						return NextResponse.json({ key: 'profil_sekolah', value: kepsekInfo, _fallback: true });
					}
					return NextResponse.json({ key, value: null, _fallback: true });
				}
				throw error;
			}

			if (!data && key === 'geofence') {
				const payload = { key: 'geofence', value: DEFAULT_GEOFENCE, _seeded: false };
				setCachedSettingResponse(key, payload);
				return NextResponse.json(payload, { headers: buildSettingHeaders(key, bypassCache) });
			}

			if (key === 'profil_sekolah') {
				let profileVal = data?.value || {};
				const kepsekInfo = await getActiveKepsekInfo();
				if (kepsekInfo.nama_kepsek) {
					profileVal = {
						...profileVal,
						nama_kepsek: kepsekInfo.nama_kepsek,
						nip_kepsek: kepsekInfo.nip_kepsek,
					};
				}
				const payload = { ...(data || { key: 'profil_sekolah' }), value: profileVal };
				setCachedSettingResponse(key, payload);
				return NextResponse.json(payload, { headers: buildSettingHeaders(key, bypassCache) });
			}

			const payload = data || { key, value: null };
			setCachedSettingResponse(key, payload);
			return NextResponse.json(payload, { headers: buildSettingHeaders(key, bypassCache) });
		}

		// Jika tanpa parameter key, ambil semua pengaturan
		const { data, error } = await supabase.from('app_settings').select('*');
		if (error) {
			if (error.code === '42P01' || error.message?.includes('does not exist')) {
				return NextResponse.json([{ key: 'geofence', value: DEFAULT_GEOFENCE, _fallback: true }]);
			}
			throw error;
		}

		if (Array.isArray(data)) {
			const kepsekInfo = await getActiveKepsekInfo();
			const enriched = data.map((item) => {
				if (item.key === 'profil_sekolah' && typeof item.value === 'object' && item.value) {
					return {
						...item,
						value: {
							...item.value,
							nama_kepsek: kepsekInfo.nama_kepsek || item.value.nama_kepsek || '',
							nip_kepsek: kepsekInfo.nip_kepsek || item.value.nip_kepsek || '',
						},
					};
				}
				return item;
			});
			return NextResponse.json(enriched);
		}
	} catch (error) {
		console.error('❌ GET settings error:', error);
		return NextResponse.json({ error: 'Gagal memuat pengaturan aplikasi' }, { status: 500 });
	}
}

// PUT — Perbarui pengaturan aplikasi (Hanya melalui sesi terverifikasi)
export async function PUT(req) {
	try {
		// Gunakan supabaseAdmin agar tidak terblokir RLS saat membaca/menulis pengaturan
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, supabase);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' }, { status: 401 });
		}
		const role = auth.role;

		const body = await req.json();
		const { key, value } = body;

		if (!key || value === undefined) {
			return NextResponse.json({ error: 'Parameter "key" dan "value" wajib diisi.' }, { status: 400 });
		}

		// Izin khusus pengaturan:
		// - Bendahara boleh mengubah 'bisaroh_settings' dan 'bisaroh_submissions'
		// - Kepala Sekolah boleh mengubah 'bisaroh_submissions' (approval) dan 'profil_sekolah' (Cover Rapor & Identitas Sekolah)
		// - Kurikulum & Admin boleh mengubah 'wa_admin_jurnal'
		// - Admin & Superadmin boleh mengubah semua
		const isBendaharaAllowed = role === 'Bendahara' && (key === 'bisaroh_settings' || key === 'bisaroh_submissions');
		const isKepsekAllowed =
			role === 'Kepala Sekolah' && (key === 'bisaroh_submissions' || key === 'profil_sekolah');
		const isKurikulumAllowed = (role === 'Kurikulum' || role === 'Admin') && key === 'wa_admin_jurnal';

		if (
			role !== 'Admin' &&
			role !== 'Superadmin' &&
			!isBendaharaAllowed &&
			!isKepsekAllowed &&
			!isKurikulumAllowed
		) {
			return NextResponse.json({ error: 'Akses ditolak: Anda tidak memiliki izin mengubah pengaturan ini.' }, { status: 403 });
		}

		// Gunakan supabaseAdmin untuk memastikan bypass RLS jika diperlukan saat upsert setting
		const client = supabaseAdmin || (await createClient());

		const { data, error } = await client
			.from('app_settings')
			.upsert(
				{
					key,
					value,
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'key' }
			)
			.select()
			.single();

		if (error) {
			if (error.code === '42P01' || error.message?.includes('does not exist')) {
				return NextResponse.json(
					{
						error: 'Tabel "app_settings" belum dibuat di database. Silakan jalankan migrasi add_app_settings_geofence.sql terlebih dahulu.',
						missingTable: true,
					},
					{ status: 500 }
				);
			}
			throw error;
		}

		invalidateSettingCache(key);

		if (key === 'profil_sekolah') {
			clearSchoolBrandingCache();
			try {
				const { revalidatePath } = await import('next/cache');
				revalidatePath('/', 'layout');
			} catch {
				// Abaikan saat dipanggil di luar konteks request Next.js (mis. unit test)
			}
			if (value && typeof value === 'object' && value.alamat !== undefined) {
				await syncProfilAlamatToRaporSettings(client, value.alamat);
			}
		}

		if (['bisaroh_settings', 'bisaroh_submissions', 'geofence', 'maintenance_mode', 'profil_sekolah'].includes(key)) {
			await recordAuditLog({
				actorId: auth.userId,
				actorRole: role,
				actorName: auth.userName,
				action: 'update_setting',
				entityType: 'app_settings',
				entityId: key,
			});
		}

		return NextResponse.json({ success: true, setting: data }, { status: 200 });
	} catch (error) {
		console.error('❌ PUT settings error:', error);
		return NextResponse.json({ error: 'Gagal menyimpan pengaturan aplikasi: ' + (error.message || error) }, { status: 500 });
	}
}
