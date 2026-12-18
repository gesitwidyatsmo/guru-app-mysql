/**
 * Unit tests for /api/siswa route
 * Tests GET, POST (manual & bulk import), PUT, DELETE operations for student management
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
const mockRequireSiswaClassWriteAccess = jest.fn();
jest.mock('@/lib/eraporAuth', () => ({
	PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']),
	getERaporAuth: (...args) => mockGetERaporAuth(...args),
	getWaliClassesForUser: (...args) => mockGetWaliClassesForUser(...args),
	requireSiswaClassWriteAccess: (...args) => mockRequireSiswaClassWriteAccess(...args),
}));

jest.mock('@/lib/eraporServerUtils', () => ({
	fetchPeriodKbmAndJadwal: jest.fn(),
	isMissingColumnError: jest.fn(() => false),
}));

jest.mock('xlsx', () => ({
	read: jest.fn(),
	utils: {
		sheet_to_json: jest.fn(),
	},
}));

import { GET, POST, PUT, DELETE } from '@/app/api/siswa/route';
import { createMockStudent } from '@/__tests__/utils/test-helpers';
import * as XLSX from 'xlsx';

function createReq(url, { method = 'GET', headers = {}, body = null, formData = null } = {}) {
	return {
		url,
		method,
		headers: new Headers(headers),
		json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
		formData: async () => formData,
	};
}

function createInMemoryDb(initialStore = {}) {
	const store = {
		siswa: [...(initialStore.siswa || [])],
		nilai_siswa: [...(initialStore.nilai_siswa || [])],
		absensi_harian_siswa: [...(initialStore.absensi_harian_siswa || [])],
		absensi_mapel_siswa: [...(initialStore.absensi_mapel_siswa || [])],
		poin: [...(initialStore.poin || [])],
	};

	const applyFilters = (rows, filters) =>
		rows.filter((row) =>
			filters.every((f) => {
				if (f.type === 'eq') return row[f.col] === f.val;
				if (f.type === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
				return true;
			})
		);

	const from = (table) => {
		if (!store[table]) store[table] = [];
		const state = {
			action: 'select',
			selectOpts: {},
			filters: [],
			orders: [],
			payload: null,
			singleMode: null,
		};

		const execute = () => {
			const tableRows = store[table];
			if (state.action === 'insert') {
				const items = (Array.isArray(state.payload) ? state.payload : [state.payload]).map((r) => ({ ...r }));
				tableRows.push(...items);
				return { data: items, error: null };
			}
			if (state.action === 'update') {
				const matched = applyFilters(tableRows, state.filters);
				const updated = matched.map((row) => Object.assign(row, state.payload));
				return { data: updated, error: null };
			}
			if (state.action === 'delete') {
				const toDelete = new Set(applyFilters(tableRows, state.filters));
				const deleted = tableRows.filter((r) => toDelete.has(r));
				store[table] = tableRows.filter((r) => !toDelete.has(r));
				return { data: deleted, error: null };
			}

			let matched = applyFilters(tableRows, state.filters).map((r) => ({ ...r }));
			if (state.selectOpts?.head && state.selectOpts?.count === 'exact') {
				return { data: null, count: matched.length, error: null };
			}
			for (const ord of state.orders) {
				matched.sort((a, b) => {
					const av = a[ord.col];
					const bv = b[ord.col];
					if (av == null && bv == null) return 0;
					if (av == null) return ord.nullsFirst === false ? 1 : -1;
					if (bv == null) return ord.nullsFirst === false ? -1 : 1;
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
			select(_cols = '*', opts = {}) {
				state.selectOpts = opts || {};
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
			order(col, { ascending = true, nullsFirst = true } = {}) {
				state.orders.push({ col, ascending, nullsFirst });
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

describe('/api/siswa', () => {
	let db;

	beforeEach(() => {
		jest.clearAllMocks();
		mockGetERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Administrator' });
		mockRequireSiswaClassWriteAccess.mockResolvedValue(null);
		db = createInMemoryDb({
			siswa: [
				createMockStudent({ id: 'SIS-1', nama_lengkap: 'Student 1', kelas: '10A', status: 'Aktif', nomor_absen: 1 }),
				createMockStudent({ id: 'SIS-2', nama_lengkap: 'Student 2', kelas: '10B', status: 'Aktif', nomor_absen: 2 }),
				createMockStudent({ id: 'SIS-3', nama_lengkap: 'Student 3', kelas: '10A', status: 'Tidak Aktif', nomor_absen: 3 }),
			],
		});
		mockFrom.mockImplementation((table) => db.from(table));
	});

	describe('GET', () => {
		it('should return all students when no filters applied', async () => {
			const req = createReq('http://localhost:3000/api/siswa');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(3);
			expect(data[0]).toHaveProperty('id');
			expect(data[0]).toHaveProperty('nama_lengkap');
			expect(data[0]).toHaveProperty('kelas');
		});

		it('should filter students by kelas', async () => {
			const req = createReq('http://localhost:3000/api/siswa?kelas=10A');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(2);
			expect(data.every((s) => s.kelas === '10A')).toBe(true);
		});

		it('should filter students by status', async () => {
			const req = createReq('http://localhost:3000/api/siswa?status=Aktif');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toHaveLength(2);
			expect(data.every((s) => s.status === 'Aktif')).toBe(true);
		});

		it('should return empty array when unauthenticated without kelas query', async () => {
			mockGetERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });
			const req = createReq('http://localhost:3000/api/siswa');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data).toEqual([]);
		});

		it('should handle database errors gracefully', async () => {
			mockFrom.mockImplementation(() => {
				throw new Error('Connection failed');
			});

			const req = createReq('http://localhost:3000/api/siswa');
			const response = await GET(req);
			const data = await response.json();

			expect(response.status).toBe(500);
			expect(data).toHaveProperty('error');
		});
	});

	describe('POST - Manual Input', () => {
		it('should create a new student successfully', async () => {
			const newStudent = {
				nis: '12345',
				nama_lengkap: 'New Student',
				kelas: '10A',
				jenis_kelamin: 'Laki-laki',
				status: 'Aktif',
			};

			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: newStudent,
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.success).toBe(true);
			expect(data.message).toContain('Berhasil');
			expect(db.store.siswa).toHaveLength(4);
		});

		it('should validate required fields', async () => {
			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: { nis: '12345' },
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
			expect(data.error).toContain('wajib');
		});

		it('should reject unauthenticated requests', async () => {
			mockGetERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });

			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: { nama_lengkap: 'New Student', kelas: '10A' },
			});

			const response = await POST(req);
			expect(response.status).toBe(401);
		});
	});

	describe('POST - Bulk Import', () => {
		const makeFormData = (entries) => ({
			get: (key) => (key in entries ? entries[key] : null),
		});

		it('should import students from Excel file', async () => {
			const mockExcelData = [
				{ NIS: '10001', 'Nama Lengkap': 'Student A', 'Jenis Kelamin': 'Laki-laki' },
				{ NIS: '10002', 'Nama Lengkap': 'Student B', 'Jenis Kelamin': 'Perempuan' },
			];

			XLSX.read.mockReturnValue({
				SheetNames: ['Sheet1'],
				Sheets: { Sheet1: {} },
			});
			XLSX.utils.sheet_to_json.mockReturnValue(mockExcelData);

			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				formData: makeFormData({
					file: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer },
					kelas_target: '10A',
				}),
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.success).toBe(true);
			expect(data.total).toBe(2);
		});

		it('should return error when file is missing', async () => {
			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				formData: makeFormData({ kelas_target: '10A' }),
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
			expect(data.error).toContain('file');
		});

		it('should return error when kelas_target is missing', async () => {
			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				formData: makeFormData({
					file: { arrayBuffer: async () => new Uint8Array([1]).buffer },
				}),
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
			expect(data.error).toContain('kelas');
		});

		it('should handle empty Excel file', async () => {
			XLSX.read.mockReturnValue({
				SheetNames: ['Sheet1'],
				Sheets: { Sheet1: {} },
			});
			XLSX.utils.sheet_to_json.mockReturnValue([]);

			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				formData: makeFormData({
					file: { arrayBuffer: async () => new Uint8Array([1]).buffer },
					kelas_target: '10A',
				}),
			});

			const response = await POST(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
			expect(data.error).toContain('kosong');
		});
	});

	describe('PUT', () => {
		it('should update an existing student', async () => {
			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'PUT',
				body: {
					id: 'SIS-1',
					nama_lengkap: 'Updated Name',
					kelas: '11A',
				},
			});

			const response = await PUT(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.success).toBe(true);
			expect(data.message).toContain('berhasil');
			expect(data.data.nama_lengkap).toBe('Updated Name');
		});

		it('should return error when student not found', async () => {
			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'PUT',
				body: { id: 'NONEXISTENT', nama_lengkap: 'Test' },
			});

			const response = await PUT(req);
			const data = await response.json();

			expect(response.status).toBe(404);
			expect(data).toHaveProperty('error');
		});
	});

	describe('DELETE', () => {
		it('should delete an existing student without academic history', async () => {
			const req = createReq('http://localhost:3000/api/siswa?id=SIS-1', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.success).toBe(true);
			expect(data.message).toContain('berhasil');
			expect(db.store.siswa.find((s) => s.id === 'SIS-1')).toBeUndefined();
		});

		it('should refuse deleting student who has academic history', async () => {
			db.store.poin.push({ id: 'POIN-1', siswa_id: 'SIS-1' });

			const req = createReq('http://localhost:3000/api/siswa?id=SIS-1', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data.hasHistory).toBe(true);
		});

		it('should return error when ID is missing', async () => {
			const req = createReq('http://localhost:3000/api/siswa', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data).toHaveProperty('error');
		});

		it('should return error when student not found', async () => {
			const req = createReq('http://localhost:3000/api/siswa?id=NONEXISTENT', {
				method: 'DELETE',
			});

			const response = await DELETE(req);
			const data = await response.json();

			expect(response.status).toBe(404);
			expect(data).toHaveProperty('error');
		});
	});
});
