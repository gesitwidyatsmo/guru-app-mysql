jest.mock('next/server', () => {
	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
			this.headers = new Headers(init.headers || {});
		}
		static json(body, init = {}) {
			return new MockNextResponse(body, init);
		}
		async json() {
			return this.body;
		}
	}
	return { NextResponse: MockNextResponse };
});

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

const mockAdminFrom = jest.fn();
jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: (...args) => mockAdminFrom(...args),
	},
}));

const mockGetERaporAuth = jest.fn();
jest.mock('@/lib/eraporAuth', () => ({
	getERaporAuth: (...args) => mockGetERaporAuth(...args),
}));

const mockClearSchoolBrandingCache = jest.fn();
jest.mock('@/lib/schoolBranding', () => ({
	clearSchoolBrandingCache: (...args) => mockClearSchoolBrandingCache(...args),
}));

import { GET, PUT } from '@/app/api/settings/route';

function makeReq(url, { method = 'GET', body = null, headers = {} } = {}) {
	return {
		url,
		method,
		headers: new Headers(headers),
		json: async () => body,
	};
}

function makeChain(result) {
	const chain = {
		select: jest.fn(() => chain),
		eq: jest.fn(() => chain),
		order: jest.fn(() => chain),
		limit: jest.fn(() => chain),
		upsert: jest.fn(() => chain),
		update: jest.fn(() => chain),
		single: jest.fn().mockResolvedValue(result),
		maybeSingle: jest.fn().mockResolvedValue(result),
		then: (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected),
	};
	return chain;
}

describe('/api/settings egress cache & query optimizations', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('caches profil_sekolah in memory, queries minimal kepsek columns, and invalidates on PUT', async () => {
		const userSelectCalls = [];
		let profilReads = 0;

		mockAdminFrom.mockImplementation((table) => {
			if (table === 'app_settings') {
				const chain = makeChain({
					data: { key: 'profil_sekolah', value: { nama_sekolah: 'SMP IT TEST' } },
					error: null,
				});
				const origSelect = chain.select;
				chain.select = jest.fn((...args) => {
					profilReads++;
					return origSelect(...args);
				});
				return chain;
			}
			if (table === 'users') {
				const chain = makeChain({
					data: { nama_lengkap: 'Kepala Sekolah A', nip: '12345' },
					error: null,
				});
				const origSelect = chain.select;
				chain.select = jest.fn((cols) => {
					userSelectCalls.push(cols);
					return origSelect(cols);
				});
				return chain;
			}
			return makeChain({ data: null, error: null });
		});

		// 1st GET hits DB
		const res1 = await GET(makeReq('http://localhost/api/settings?key=profil_sekolah'));
		expect(res1.status).toBe(200);
		expect(res1.headers.get('Cache-Control')).toContain('max-age=300');
		expect(profilReads).toBe(1);
		expect(userSelectCalls).toEqual(['nama_lengkap, nip']);

		// 2nd GET uses server memory cache (0 extra DB queries)
		const res2 = await GET(makeReq('http://localhost/api/settings?key=profil_sekolah'));
		expect(res2.status).toBe(200);
		expect(profilReads).toBe(1);

		// GET with ?fresh=1 bypasses cache
		const resFresh = await GET(makeReq('http://localhost/api/settings?key=profil_sekolah&fresh=1'));
		expect(resFresh.status).toBe(200);
		expect(resFresh.headers.get('Cache-Control')).toContain('no-store');
		expect(profilReads).toBe(2);

		// PUT invalidates cache
		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-1', role: 'Admin' });
		const putRes = await PUT(
			makeReq('http://localhost/api/settings', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: {
					key: 'profil_sekolah',
					value: { nama_sekolah: 'SMP IT UPDATED' },
				},
			})
		);
		expect(putRes.status).toBe(200);
		expect(mockClearSchoolBrandingCache).toHaveBeenCalled();

		// GET after PUT hits DB again
		const prevReads = profilReads;
		await GET(makeReq('http://localhost/api/settings?key=profil_sekolah'));
		expect(profilReads).toBeGreaterThan(prevReads);
	});
});
