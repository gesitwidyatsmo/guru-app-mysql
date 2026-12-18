jest.mock('next/server', () => {
	class MockCookies {
		constructor() {
			this.store = new Map();
		}
		set(name, value, options = {}) {
			this.store.set(name, { value, options });
		}
		get(name) {
			return this.store.get(name);
		}
	}

	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
			this.headers = new Headers(init.headers || {});
			this.cookies = new MockCookies();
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

const mockGetUser = jest.fn();
jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(async () => ({
		auth: {
			getUser: (...args) => mockGetUser(...args),
		},
	})),
}));

const mockAdminFrom = jest.fn();
jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: (...args) => mockAdminFrom(...args),
	},
}));

const mockBcryptHash = jest.fn(async () => '$2b$10$hashedpassword');
jest.mock('bcryptjs', () => ({
	hash: (...args) => mockBcryptHash(...args),
}));

const mockSignSessionToken = jest.fn(async () => 'signed-jwt-token');
jest.mock('@/lib/sessionToken', () => ({
	SESSION_TOKEN_COOKIE: 'auth_session_token',
	signSessionToken: (...args) => mockSignSessionToken(...args),
}));

import { GET, PUT, dynamic } from '@/app/api/profil/akun/route';

function makeChain(result) {
	const chain = {
		select: jest.fn(() => chain),
		update: jest.fn(() => chain),
		eq: jest.fn(() => chain),
		single: jest.fn(async () => result),
		then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
	};
	return chain;
}

function makeReq(body = null) {
	return {
		headers: new Headers({ host: 'localhost:3000' }),
		json: async () => body,
	};
}

describe('/api/profil/akun', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('exports force-dynamic', () => {
		expect(dynamic).toBe('force-dynamic');
	});

	test('GET returns 401 when user is not authenticated', async () => {
		mockGetUser.mockResolvedValue({ data: { user: null }, error: new Error('No session') });

		const res = await GET();
		expect(res.status).toBe(401);
	});

	test('GET returns user profile including nip with no-store cache header', async () => {
		mockGetUser.mockResolvedValue({ data: { user: { id: 'auth-1' } }, error: null });
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'users') {
				return makeChain({
					data: {
						id_user: 'UID-1',
						auth_id: 'auth-1',
						username: 'ahmad',
						nama_lengkap: 'Ahmad Fauzi, S.Pd.',
						role: 'Guru',
						nip: '198501012010011002',
					},
					error: null,
				});
			}
			return makeChain({ data: null, error: null });
		});

		const res = await GET();
		const body = await res.json();
		expect(res.status).toBe(200);
		expect(res.headers.get('Cache-Control')).toContain('no-store');
		expect(body.user).toEqual({
			id_user: 'UID-1',
			username: 'ahmad',
			nama_lengkap: 'Ahmad Fauzi, S.Pd.',
			role: 'Guru',
			nip: '198501012010011002',
		});
	});

	test('PUT returns 400 when nama_lengkap is empty', async () => {
		mockGetUser.mockResolvedValue({ data: { user: { id: 'auth-1' } }, error: null });
		mockAdminFrom.mockReturnValue(
			makeChain({
				data: {
					id_user: 'UID-1',
					auth_id: 'auth-1',
					username: 'ahmad',
					nama_lengkap: 'Ahmad Fauzi',
					role: 'Guru',
					nip: null,
				},
				error: null,
			})
		);

		const res = await PUT(makeReq({ nama_lengkap: '   ', nip: '123' }));
		expect(res.status).toBe(400);
	});

	test('PUT returns 400 when password_baru is shorter than 6 chars', async () => {
		mockGetUser.mockResolvedValue({ data: { user: { id: 'auth-1' } }, error: null });
		mockAdminFrom.mockReturnValue(
			makeChain({
				data: {
					id_user: 'UID-1',
					auth_id: 'auth-1',
					username: 'ahmad',
					nama_lengkap: 'Ahmad Fauzi',
					role: 'Guru',
					nip: null,
				},
				error: null,
			})
		);

		const res = await PUT(makeReq({ nama_lengkap: 'Ahmad Baru', password_baru: '12345' }));
		expect(res.status).toBe(400);
		expect(mockBcryptHash).not.toHaveBeenCalled();
	});

	test('PUT updates nama_lengkap and nip, syncs kelas wali_kelas, and refreshes session cookies', async () => {
		mockGetUser.mockResolvedValue({ data: { user: { id: 'auth-1' } }, error: null });

		const updatedProfile = {
			id_user: 'UID-1',
			username: 'ahmad',
			nama_lengkap: 'Drs. Ahmad Fauzi, M.Pd.',
			role: 'Guru',
			nip: '198501012010011002',
		};

		const usersFetchChain = makeChain({
			data: {
				id_user: 'UID-1',
				auth_id: 'auth-1',
				username: 'ahmad',
				nama_lengkap: 'Ahmad Lama',
				role: 'Guru',
				nip: null,
			},
			error: null,
		});
		const usersUpdateChain = makeChain({ data: updatedProfile, error: null });
		const kelasUpdateChain = makeChain({ data: null, error: null });

		let usersCallCount = 0;
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'users') {
				usersCallCount += 1;
				return usersCallCount === 1 ? usersFetchChain : usersUpdateChain;
			}
			if (table === 'kelas') {
				return kelasUpdateChain;
			}
			return makeChain({ data: null, error: null });
		});

		const res = await PUT(
			makeReq({
				nama_lengkap: '  Drs. Ahmad Fauzi, M.Pd.  ',
				nip: ' 198501012010011002 ',
				password_baru: '',
			})
		);
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body.success).toBe(true);
		expect(body.user).toEqual(updatedProfile);
		expect(usersUpdateChain.update).toHaveBeenCalledWith({
			nama_lengkap: 'Drs. Ahmad Fauzi, M.Pd.',
			nip: '198501012010011002',
		});
		expect(kelasUpdateChain.update).toHaveBeenCalledWith({
			wali_kelas: 'Drs. Ahmad Fauzi, M.Pd.',
		});
		expect(mockSignSessionToken).toHaveBeenCalledWith(
			{
				id: 'UID-1',
				role: 'Guru',
				nama_lengkap: 'Drs. Ahmad Fauzi, M.Pd.',
			},
			{ maxAgeSeconds: 2 * 60 * 60 }
		);
		expect(res.cookies.get('auth_session_token')?.value).toBe('signed-jwt-token');
		expect(res.cookies.get('user_name')?.value).toBe(encodeURIComponent('Drs. Ahmad Fauzi, M.Pd.'));
	});

	test('PUT updates password_hash via bcrypt when password_baru is valid', async () => {
		mockGetUser.mockResolvedValue({ data: { user: { id: 'UID-1' } }, error: null });

		const existing = {
			id_user: 'UID-1',
			username: 'ahmad',
			nama_lengkap: 'Ahmad Fauzi',
			role: 'Guru',
			nip: '',
		};
		const usersUpdateChain = makeChain({ data: { ...existing, nip: null }, error: null });
		let usersCallCount = 0;
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'users') {
				usersCallCount += 1;
				return usersCallCount === 1
					? makeChain({ data: existing, error: null })
					: usersUpdateChain;
			}
			return makeChain({ data: null, error: null });
		});

		const res = await PUT(
			makeReq({
				nama_lengkap: 'Ahmad Fauzi',
				nip: '',
				password_baru: 'rahasia123',
			})
		);
		expect(res.status).toBe(200);
		expect(mockBcryptHash).toHaveBeenCalledWith('rahasia123', 10);
		expect(usersUpdateChain.update).toHaveBeenCalledWith({
			nama_lengkap: 'Ahmad Fauzi',
			nip: null,
			password_hash: '$2b$10$hashedpassword',
		});
	});
});
