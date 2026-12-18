/**
 * Unit tests for /api/poin route
 * Tests GET, POST, PUT, DELETE operations for points system
 */

jest.mock('next/server', () => {
	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
			this.headers = new Headers(init.headers || {});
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

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

const mockFrom = jest.fn();
jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: (...args) => mockFrom(...args),
	},
}));

const mockGetERaporAuth = jest.fn();
const mockGetWaliClassesForUser = jest.fn();
jest.mock('@/lib/eraporAuth', () => ({
	getERaporAuth: (...args) => mockGetERaporAuth(...args),
	getWaliClassesForUser: (...args) => mockGetWaliClassesForUser(...args),
}));

jest.mock('@/lib/eraporServerUtils', () => ({
	fetchOperationalStudentIdsForKelasPeriod: jest.fn().mockResolvedValue({ isArchive: false, studentIds: [] }),
	fetchPeriodKbmAndJadwal: jest.fn().mockResolvedValue({ kbmRows: [], jadwalRows: [] }),
}));

import { GET, POST, PUT, DELETE } from '@/app/api/poin/route';
import { createMockPoint, createMockStudent } from '@/__tests__/utils/test-helpers';

function createReq(url, { method = 'GET', headers = {}, body = null } = {}) {
	return {
		url,
		method,
		headers: new Headers(headers),
		json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
	};
}

function createInMemoryPoinDb(initialStore = {}) {
	const store = {
		poin: [...(initialStore.poin || [])],
		siswa: [...(initialStore.siswa || [])],
		users: [...(initialStore.users || [])],
		kelas: [...(initialStore.kelas || [])],
		tahun_ajar: initialStore.tahun_ajar || [{ nama: '2026/2027', semester: 1, is_aktif: true }],
	};

	const matchFilters = (row, filters) =>
		filters.every((f) => {
			if (f.type === 'eq') {
				if (f.col === 'siswa.kelas') {
					const student = store.siswa.find((s) => s.id === row.siswa_id);
					return student?.kelas === f.val;
				}
				return row[f.col] === f.val;
			}
			if (f.type === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
			return true;
		});

	const attachRelations = (rows, table) => {
		if (table !== 'poin') return rows.map((r) => ({ ...r }));
		return rows.map((r) => {
			const student = store.siswa.find((s) => s.id === r.siswa_id);
			const guru = store.users.find((u) => u.id_user === r.guru_id);
			return {
				...r,
				guru: guru ? { nama_lengkap: guru.nama_lengkap } : null,
				siswa: student ? { kelas: student.kelas } : null,
			};
		});
	};

	const from = (table) => {
		if (!store[table]) store[table] = [];
		const state = {
			action: 'select',
			filters: [],
			orders: [],
			payload: null,
			singleMode: null,
		};

		const execute = () => {
			const tableRows = store[table];
			if (state.action === 'insert') {
				const items = (Array.isArray(state.payload) ? state.payload : [state.payload]).map((r) => ({
					created_at: '2026-02-17T08:00:00.000Z',
					...r,
				}));
				tableRows.push(...items);
				return { data: items, error: null };
			}
			if (state.action === 'update') {
				const matched = tableRows.filter((r) => matchFilters(r, state.filters));
				const updated = matched.map((r) => Object.assign(r, state.payload));
				return { data: updated, error: null };
			}
			if (state.action === 'delete') {
				const toDelete = new Set(tableRows.filter((r) => matchFilters(r, state.filters)));
				const deleted = tableRows.filter((r) => toDelete.has(r));
				store[table] = tableRows.filter((r) => !toDelete.has(r));
				return { data: deleted, error: null };
			}

			let matched = tableRows.filter((r) => matchFilters(r, state.filters));
			matched = attachRelations(matched, table);
			for (const ord of state.orders) {
				matched.sort((a, b) => {
					const av = a[ord.col] ?? '';
					const bv = b[ord.col] ?? '';
					if (av < bv) return ord.ascending ? -1 : 1;
					if (av > bv) return ord.ascending ? 1 : -1;
					return 0;
				});
			}

			if (state.singleMode === 'single') {
				if (matched.length === 0) return { data: null, error: { message: 'Not found', code: 'PGRST116' } };
				return { data: matched[0], error: null };
			}
			if (state.singleMode === 'maybeSingle') {
				return { data: matched[0] || null, error: null };
			}
			return { data: matched, error: null };
		};

		const builder = {
			select() {
				return builder;
			},
			insert(payload) {
				state.action = 'insert';
				state.payload = payload;
				return builder;
			},
			update(payload) {
				state.action = 'update';
				state.payload = payload;
				return builder;
			},
			delete() {
				state.action = 'delete';
				return builder;
			},
			eq(col, val) {
				state.filters.push({ type: 'eq', col, val });
				return builder;
			},
			in(col, val) {
				state.filters.push({ type: 'in', col, val });
				return builder;
			},
			order(col, { ascending = true } = {}) {
				state.orders.push({ col, ascending });
				return builder;
			},
			single() {
				state.singleMode = 'single';
				return Promise.resolve(execute());
			},
			maybeSingle() {
				state.singleMode = 'maybeSingle';
				return Promise.resolve(execute());
			},
			then(onFulfilled, onRejected) {
				return Promise.resolve(execute()).then(onFulfilled, onRejected);
			},
		};
		return builder;
	};

	return { store, from };
}

describe('/api/poin', () => {
	let db;

	beforeEach(() => {
		jest.clearAllMocks();
		mockGetERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Administrator' });
		db = createInMemoryPoinDb({
			siswa: [
				createMockStudent({ id: 'SIS-1', kelas: '10A' }),
				createMockStudent({ id: 'SIS-2', kelas: '10B' }),
			],
			users: [{ id_user: 'ADM-1', nama_lengkap: 'Administrator' }],
			poin: [
				createMockPoint({ id: 'POIN-1', siswa_id: 'SIS-1', guru_id: 'ADM-1', tipe: 'positif', poin: 10 }),
				createMockPoint({ id: 'POIN-2', siswa_id: 'SIS-2', guru_id: 'ADM-1', tipe: 'negatif', poin: -5 }),
			],
		});
		mockFrom.mockImplementation((table) => db.from(table));
	});

	describe('GET', () => {
		it('should return all points when no filters applied', async () => {
			const req = createReq('http://localhost:3000/api/poin');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(2);
			expect(data[0]).toHaveProperty('id');
			expect(data[0]).toHaveProperty('siswa_id');
			expect(data[0]).toHaveProperty('poin');
		});

		it('should filter points by siswa_id', async () => {
			const req = createReq('http://localhost:3000/api/poin?siswa_id=SIS-1');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(1);
			expect(data[0].siswa_id).toBe('SIS-1');
		});

		it('should filter points by tipe', async () => {
			const req = createReq('http://localhost:3000/api/poin?tipe=positif');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(1);
			expect(data[0].tipe).toBe('positif');
		});

		it('should filter points by kelas', async () => {
			const req = createReq('http://localhost:3000/api/poin?kelas=10A');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(1);
			expect(data[0].siswa_id).toBe('SIS-1');
		});

		it('should forbid Keamanan role from reading points', async () => {
			mockGetERaporAuth.mockResolvedValue({ userId: 'KEA-1', role: 'Keamanan Putra', userName: 'Petugas' });
			const req = createReq('http://localhost:3000/api/poin');
			const response = await GET(req);

			expect(response.status).toBe(403);
		});

		it('should handle database errors gracefully', async () => {
			mockFrom.mockImplementation(() => {
				throw new Error('Connection failed');
			});

			const req = createReq('http://localhost:3000/api/poin');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(500);
			expect(data).toHaveProperty('error');
		});
	});

	describe('POST', () => {
		it('should create a new point successfully', async () => {
			const newPoint = {
				siswa_id: 'SIS-1',
				tanggal: '2024-02-17',
				tipe: 'positif',
				kategori: 'Akademik',
				aktifitas: 'Juara lomba',
				poin: 10,
				keterangan: 'Juara 1 olimpiade',
			};

			const req = createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: newPoint,
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(201);
			expect(data.success).toBe(true);
			expect(data.data[0].id).toMatch(/^POIN-/);
		});

		it('should validate required fields', async () => {
			const req = createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: { siswa_id: 'SIS-1' },
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
			expect(data.error).toContain('wajib');
		});

		it('should reject unauthenticated POST requests', async () => {
			mockGetERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });

			const req = createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: { siswa_id: 'SIS-1', tanggal: '2024-02-17', tipe: 'positif', aktifitas: 'Test', poin: 5 },
			});

			const response = await POST(req);
			expect(response.status).toBe(401);
		});

		it('should handle errors during creation', async () => {
			mockFrom.mockImplementation(() => {
				throw new Error('Database error');
			});

			const req = createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: { siswa_id: 'SIS-1', tanggal: '2024-02-17', tipe: 'positif', aktifitas: 'Test', poin: 5 },
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(500);
			expect(data).toHaveProperty('error');
		});
	});

	describe('PUT', () => {
		it('should update an existing point', async () => {
			const req = createReq('http://localhost:3000/api/poin', {
				method: 'PUT',
				body: {
					id: 'POIN-1',
					poin: 15,
					keterangan: 'Updated',
				},
			});

			const response = await PUT(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.success).toBe(true);
			expect(data.data.poin).toBe(15);
		});

		it('should return error when ID is missing', async () => {
			const req = createReq('http://localhost:3000/api/poin', {
				method: 'PUT',
				body: { poin: 15 },
			});

			const response = await PUT(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
		});

		it('should return error when point not found', async () => {
			const req = createReq('http://localhost:3000/api/poin', {
				method: 'PUT',
				body: { id: 'NONEXISTENT', poin: 15 },
			});

			const response = await PUT(req);
			const data = await response.json();

			expect(response.status).toBe(404);
			expect(data).toHaveProperty('error');
		});
	});

	describe('DELETE', () => {
		it('should delete an existing point', async () => {
			const req = createReq('http://localhost:3000/api/poin?id=POIN-1', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.success).toBe(true);
			expect(db.store.poin.find((p) => p.id === 'POIN-1')).toBeUndefined();
		});

		it('should return error when ID is missing', async () => {
			const req = createReq('http://localhost:3000/api/poin', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
		});

		it('should return error when point not found', async () => {
			const req = createReq('http://localhost:3000/api/poin?id=NONEXISTENT', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(404);
			expect(data).toHaveProperty('error');
		});
	});
});
