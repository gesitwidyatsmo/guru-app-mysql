jest.mock('next/server', () => {
	class MockCookies {
		constructor() {
			this.store = new Map();
		}
		set(name, value, options) {
			this.store.set(name, { name, value, ...(options || {}) });
		}
		get(name) {
			return this.store.get(name);
		}
		getAll() {
			return Array.from(this.store.values());
		}
		has(name) {
			return this.store.has(name);
		}
	}

	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
			this.headers = new Headers(init.headers || {});
			this.cookies = new MockCookies();
			this.requestHeaders = init.request?.headers || null;
		}
		static json(body, init = {}) {
			return new MockNextResponse(body, init);
		}
		static next(init = {}) {
			return new MockNextResponse(null, { status: 200, ...init });
		}
		static redirect(url) {
			const res = new MockNextResponse(null, { status: 307 });
			res.redirectUrl = String(url);
			return res;
		}
	}

	return { NextResponse: MockNextResponse };
});

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: jest.fn(),
	},
}));

jest.mock('@/lib/maintenanceMode', () => ({
	getMaintenanceStatus: jest.fn(),
	setCachedMaintenanceStatus: jest.fn(),
}));

jest.mock('@/lib/eraporAuth', () => ({
	getERaporAuth: jest.fn(),
}));

jest.mock('@/lib/sessionToken', () => ({
	SESSION_TOKEN_COOKIE: 'auth_session_token',
	signSessionToken: jest.fn(),
	verifySessionToken: jest.fn(),
}));

import { GET, POST, PUT } from '@/app/api/maintenance/route';
import { proxy } from '@/proxy';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getMaintenanceStatus, setCachedMaintenanceStatus } from '@/lib/maintenanceMode';
import { getERaporAuth } from '@/lib/eraporAuth';
import { verifySessionToken } from '@/lib/sessionToken';

function makeMockRequest({
	url = 'http://localhost:3000/api/maintenance',
	method = 'GET',
	headers = {},
	cookies = {},
	jsonBody = undefined,
	throwJsonError = false,
} = {}) {
	const parsedUrl = new URL(url);
	const cookieEntries = Object.entries(cookies).map(([name, value]) => ({ name, value }));
	const cookieMap = new Map(cookieEntries.map((c) => [c.name, c]));

	return {
		url,
		method,
		nextUrl: parsedUrl,
		headers: new Headers(headers),
		cookies: {
			get: (name) => cookieMap.get(name),
			getAll: () => cookieEntries,
			has: (name) => cookieMap.has(name),
			set: (name, value) => cookieMap.set(name, { name, value }),
		},
		json: async () => {
			if (throwJsonError) throw new SyntaxError('Unexpected token');
			return jsonBody;
		},
	};
}

describe('Security: /api/maintenance & src/proxy.js', () => {
	const baseStatus = {
		enabled: false,
		pesan: 'Pesan default',
		estimasi_selesai: 'Segera Kembali',
		kontak_bantuan: '081277813478',
		updated_at: '2026-12-11T15:00:00.000Z',
		updated_by: 'Admin Sekolah',
		allow_admin_bypass: true,
	};

	beforeEach(() => {
		jest.clearAllMocks();
		getMaintenanceStatus.mockResolvedValue(baseStatus);
		verifySessionToken.mockResolvedValue(null);
		getERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });
	});

	describe('POST/PUT /api/maintenance authorization & validation', () => {
		test('menolak request tanpa login (401) meski menyertakan cookie user_role=Admin dan header x-user-role=Admin palsu', async () => {
			const req = makeMockRequest({
				method: 'POST',
				headers: { 'x-user-role': 'Admin', 'x-user-name': 'Attacker' },
				cookies: { user_role: 'Admin' },
				jsonBody: { enabled: true, pesan: 'Hacked' },
			});

			const res = await POST(req);
			expect(res.status).toBe(401);
			expect(supabaseAdmin.from).not.toHaveBeenCalled();
			expect(setCachedMaintenanceStatus).not.toHaveBeenCalled();

			const putRes = await PUT(req);
			expect(putRes.status).toBe(401);
		});

		test('menolak pengguna terautentikasi non-Admin (Guru / Kepala Sekolah) dengan 403', async () => {
			getERaporAuth.mockResolvedValue({ userId: 'U-1', role: 'Kepala Sekolah', userName: 'Kepsek' });
			const req = makeMockRequest({
				method: 'POST',
				cookies: { user_role: 'Admin' },
				jsonBody: { enabled: true },
			});

			const res = await POST(req);
			expect(res.status).toBe(403);
			expect(supabaseAdmin.from).not.toHaveBeenCalled();
		});

		test('mengizinkan Admin terverifikasi mengubah mode pemeliharaan dan menyimpan updated_by dari sesi terverifikasi', async () => {
			getERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Budi Admin' });
			const singleMock = jest.fn().mockResolvedValue({ data: { key: 'maintenance_mode' }, error: null });
			const selectMock = jest.fn(() => ({ single: singleMock }));
			const upsertMock = jest.fn(() => ({ select: selectMock }));
			supabaseAdmin.from.mockReturnValue({ upsert: upsertMock });

			const req = makeMockRequest({
				method: 'POST',
				headers: { 'x-user-name': 'SpoofedName' },
				jsonBody: { enabled: true, pesan: 'Upgrade server malam ini', estimasi_selesai: '05:00 WIB' },
			});

			const res = await POST(req);
			expect(res.status).toBe(200);
			expect(res.body.success).toBe(true);
			expect(res.body.maintenance.enabled).toBe(true);
			expect(res.body.maintenance.updated_by).toBe('Budi Admin');
			expect(upsertMock).toHaveBeenCalledTimes(1);
			expect(setCachedMaintenanceStatus).toHaveBeenCalledTimes(1);
		});

		test('menolak payload non-objek, JSON rusak, atau pesan terlalu panjang dengan 400', async () => {
			getERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Budi Admin' });

			const badJsonRes = await POST(makeMockRequest({ method: 'POST', throwJsonError: true }));
			expect(badJsonRes.status).toBe(400);

			const arrayRes = await POST(makeMockRequest({ method: 'POST', jsonBody: ['bad'] }));
			expect(arrayRes.status).toBe(400);

			const longMsgRes = await POST(
				makeMockRequest({ method: 'POST', jsonBody: { pesan: 'A'.repeat(1600) } })
			);
			expect(longMsgRes.status).toBe(400);
			expect(supabaseAdmin.from).not.toHaveBeenCalled();
		});

		test('tidak membocorkan pesan error internal database pada status 500', async () => {
			getERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Budi Admin' });
			supabaseAdmin.from.mockReturnValue({
				upsert: jest.fn(() => ({
					select: jest.fn(() => ({
						single: jest.fn().mockResolvedValue({
							data: null,
							error: new Error('relation "app_settings" secret detail'),
						}),
					})),
				})),
			});

			const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
			const res = await POST(makeMockRequest({ method: 'POST', jsonBody: { enabled: true } }));
			consoleSpy.mockRestore();

			expect(res.status).toBe(500);
			expect(res.body.error).toBe('Gagal memperbarui status pemeliharaan.');
			expect(res.body.error).not.toContain('app_settings');
		});
	});

	describe('GET /api/maintenance cache-busting protection & metadata filtering', () => {
		test('publik dengan ?refresh=1 dan cookie user_role=Admin palsu tidak memicu forceRefresh dan tidak menerima updated_by', async () => {
			const req = makeMockRequest({
				url: 'http://localhost:3000/api/maintenance?refresh=1',
				method: 'GET',
				cookies: { user_role: 'Admin' },
			});

			const res = await GET(req);
			expect(res.status).toBe(200);
			expect(getMaintenanceStatus).toHaveBeenCalledWith(false);
			expect(res.body).not.toHaveProperty('updated_by');
			expect(res.body).not.toHaveProperty('allow_admin_bypass');
			expect(res.body.pesan).toBe('Pesan default');
		});

		test('Admin dengan JWT sesi tertandatangani valid dapat memicu forceRefresh dan melihat updated_by', async () => {
			verifySessionToken.mockResolvedValue({ id: 'ADM-1', role: 'Admin', nama_lengkap: 'Budi Admin' });
			const req = makeMockRequest({
				url: 'http://localhost:3000/api/maintenance?refresh=1',
				method: 'GET',
				cookies: {
					auth_session_token: 'valid-jwt',
					'sb-project-auth-token': 'active-session',
				},
			});

			const res = await GET(req);
			expect(res.status).toBe(200);
			expect(getMaintenanceStatus).toHaveBeenCalledWith(true);
			expect(res.body.updated_by).toBe('Admin Sekolah');
		});
	});

	describe('src/proxy.js access control for /api/maintenance', () => {
		test('memblokir POST /api/maintenance tanpa login dengan 401 walau cookie user_role=Admin dikirim', async () => {
			const req = makeMockRequest({
				url: 'http://localhost:3000/api/maintenance',
				method: 'POST',
				headers: { 'x-user-role': 'Admin' },
				cookies: { user_role: 'Admin' },
			});

			const res = await proxy(req);
			expect(res.status).toBe(401);
		});

		test('mengizinkan GET /api/maintenance tanpa login dan membersihkan header x-user-* palsu', async () => {
			const req = makeMockRequest({
				url: 'http://localhost:3000/api/maintenance',
				method: 'GET',
				headers: { 'X-User-Role': 'Admin', 'x-user-id': 'FAKE' },
			});

			const res = await proxy(req);
			expect(res.status).toBe(200);
			expect(res.requestHeaders.has('x-user-role')).toBe(false);
			expect(res.requestHeaders.has('x-user-id')).toBe(false);
		});

		test('saat maintenance aktif, memblokir POST /api/maintenance non-Admin (503) namun tetap mengizinkan GET', async () => {
			getMaintenanceStatus.mockResolvedValue({ ...baseStatus, enabled: true });

			const postRes = await proxy(
				makeMockRequest({
					url: 'http://localhost:3000/api/maintenance',
					method: 'POST',
					cookies: { user_role: 'Admin' },
				})
			);
			expect(postRes.status).toBe(503);

			const getRes = await proxy(
				makeMockRequest({
					url: 'http://localhost:3000/api/maintenance',
					method: 'GET',
				})
			);
			expect(getRes.status).toBe(200);
		});
	});
});
