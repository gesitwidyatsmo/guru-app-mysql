jest.mock('next/server', () => {
	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
		}
		async json() {
			return this.body;
		}
		static json(body, init = {}) {
			return new MockNextResponse(body, init);
		}
	}
	return { NextResponse: MockNextResponse };
});

const mockServerFrom = jest.fn();
jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(async () => ({
		from: (...args) => mockServerFrom(...args),
	})),
}));

const mockAdminFrom = jest.fn();
jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: (...args) => mockAdminFrom(...args),
	},
}));

const mockGetVerifiedApiAuth = jest.fn();
jest.mock('@/lib/apiAuth', () => ({
	getVerifiedApiAuth: (...args) => mockGetVerifiedApiAuth(...args),
	requireApiRole: (auth, allowedRoles, msg) => {
		if (!auth?.userId) return { status: 401, body: { error: 'Unauthorized' } };
		if (!allowedRoles.has(auth.role)) return { status: 403, body: { error: msg } };
		return null;
	},
}));

import { GET, POST } from '@/app/api/kesiswaan/sanksi/route';

function makeChain(responder) {
	const st = { filters: [], inserted: null };
	const chain = {
		select: jest.fn(() => chain),
		insert: jest.fn((payload) => {
			st.inserted = payload;
			return chain;
		}),
		eq: jest.fn((col, val) => {
			st.filters.push(['eq', col, val]);
			return chain;
		}),
		in: jest.fn((col, val) => {
			st.filters.push(['in', col, val]);
			return chain;
		}),
		order: jest.fn(() => chain),
		single: jest.fn(async () => responder(st)),
		maybeSingle: jest.fn(async () => responder(st)),
		then: (resolve, reject) => Promise.resolve(responder(st)).then(resolve, reject),
	};
	return chain;
}

describe('/api/kesiswaan/sanksi period filtering', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('GET memfilter kesiswaan_sanksi berdasarkan tahun_ajar (resolved via tahun_ajar_id) dan semester', async () => {
		mockGetVerifiedApiAuth.mockResolvedValue({ userId: 'USR-KSW', role: 'Kesiswaan' });

		const capturedFilters = [];
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'tahun_ajar') {
				return makeChain(() => ({ data: [{ id: 'TA-2025-S2' }], error: null }));
			}
			return makeChain(() => ({ data: [], error: null }));
		});

		mockServerFrom.mockImplementation((table) => {
			if (table === 'kesiswaan_sanksi') {
				return makeChain((st) => {
					capturedFilters.push(...st.filters);
					return { data: [{ id: 10, jenis_sanksi: 'SP1', tahun_ajar_id: 'TA-2025-S2', semester: 2 }], error: null };
				});
			}
			return makeChain(() => ({ data: [], error: null }));
		});

		const res = await GET({ url: 'http://localhost/api/kesiswaan/sanksi?tahun_ajar=2025/2026&semester=2' });
		expect(res.status).toBe(200);
		const json = await res.json();
		expect(json).toHaveLength(1);
		expect(capturedFilters).toContainEqual(['eq', 'tahun_ajar_id', 'TA-2025-S2']);
		expect(capturedFilters).toContainEqual(['eq', 'semester', 2]);
	});

	it('POST mengisi tahun_ajar_id dan semester dari tahun ajaran aktif DB bila tidak dikirim di body', async () => {
		mockGetVerifiedApiAuth.mockResolvedValue({ userId: 'USR-KSW', role: 'Kesiswaan' });

		let insertedPayload = null;
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'tahun_ajar') {
				return makeChain(() => ({ data: { id: 'TA-2026-S2', semester: 2 }, error: null }));
			}
			return makeChain(() => ({ data: null, error: null }));
		});

		mockServerFrom.mockImplementation((table) => {
			if (table === 'kesiswaan_sanksi') {
				return makeChain((st) => {
					insertedPayload = st.inserted;
					return { data: { id: 99, ...st.inserted }, error: null };
				});
			}
			return makeChain(() => ({ data: null, error: null }));
		});

		const res = await POST({
			url: 'http://localhost/api/kesiswaan/sanksi',
			json: async () => ({
				siswa_id: 'S-1',
				jenis_sanksi: 'SP1',
				alasan: 'Terlambat berulang',
			}),
		});

		expect(res.status).toBe(201);
		expect(insertedPayload).toEqual(
			expect.objectContaining({
				siswa_id: 'S-1',
				jenis_sanksi: 'SP1',
				tahun_ajar_id: 'TA-2026-S2',
				semester: 2,
			})
		);
	});
});
