/**
 * Integration tests for student management flow
 * Tests complete workflow: Create -> Read -> Update -> Delete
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
const mockRequireSiswaClassWriteAccess = jest.fn();
jest.mock('@/lib/eraporAuth', () => ({
	PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']),
	getERaporAuth: (...args) => mockGetERaporAuth(...args),
	getWaliClassesForUser: jest.fn(),
	requireSiswaClassWriteAccess: (...args) => mockRequireSiswaClassWriteAccess(...args),
}));

jest.mock('@/lib/eraporServerUtils', () => ({
	fetchPeriodKbmAndJadwal: jest.fn(),
	isMissingColumnError: jest.fn(() => false),
}));

import {
	GET as getStudents,
	POST as createStudent,
	PUT as updateStudent,
	DELETE as deleteStudent,
} from '@/app/api/siswa/route';

function createReq(url, { method = 'GET', headers = {}, body = null } = {}) {
	return {
		url,
		method,
		headers: new Headers(headers),
		json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
	};
}

function createStatefulDb() {
	const store = {
		siswa: [],
		nilai_siswa: [],
		absensi_harian_siswa: [],
		absensi_mapel_siswa: [],
		poin: [],
	};

	const applyFilters = (rows, filters) =>
		rows.filter((row) =>
			filters.every((f) => {
				if (f.type === 'eq') return row[f.col] === f.val;
				if (f.type === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
				return true;
			})
		);

	return {
		store,
		from(table) {
			if (!store[table]) store[table] = [];
			const state = { action: 'select', selectOpts: {}, filters: [], orders: [], payload: null, singleMode: null };

			const execute = () => {
				const tableRows = store[table];
				if (state.action === 'insert') {
					const items = (Array.isArray(state.payload) ? state.payload : [state.payload]).map((r) => ({ ...r }));
					tableRows.push(...items);
					return { data: items, error: null };
				}
				if (state.action === 'update') {
					const updated = applyFilters(tableRows, state.filters).map((row) => Object.assign(row, state.payload));
					return { data: updated, error: null };
				}
				if (state.action === 'delete') {
					const toDelete = new Set(applyFilters(tableRows, state.filters));
					const deleted = tableRows.filter((r) => toDelete.has(r));
					store[table] = tableRows.filter((r) => !toDelete.has(r));
					return { data: deleted, error: null };
				}

				const matched = applyFilters(tableRows, state.filters).map((r) => ({ ...r }));
				if (state.selectOpts?.head && state.selectOpts?.count === 'exact') {
					return { data: null, count: matched.length, error: null };
				}
				if (state.singleMode === 'single') {
					return matched.length > 0
						? { data: matched[0], error: null }
						: { data: null, error: { message: 'Not found', code: 'PGRST116' } };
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
				order(col, { ascending = true } = {}) {
					state.orders.push({ col, ascending });
					return builder;
				},
				single() {
					state.singleMode = 'single';
					return Promise.resolve(execute());
				},
				then(onFulfilled, onRejected) {
					return Promise.resolve(execute()).then(onFulfilled, onRejected);
				},
			};
			return builder;
		},
	};
}

describe('Student Management Integration Flow', () => {
	let db;

	beforeEach(() => {
		jest.clearAllMocks();
		mockGetERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Administrator' });
		mockRequireSiswaClassWriteAccess.mockResolvedValue(null);
		db = createStatefulDb();
		mockFrom.mockImplementation((table) => db.from(table));
	});

	it('should complete full student lifecycle: create -> read -> update -> delete', async () => {
		// 1. CREATE
		const newStudent = {
			nis: '10001',
			nama_lengkap: 'Integration Test Student',
			kelas: '10A',
			jenis_kelamin: 'Laki-laki',
			status: 'Aktif',
		};

		const createResponse = await createStudent(
			createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: newStudent,
			})
		);
		const createData = await createResponse.json();
		expect(createResponse.status).toBe(200);
		expect(createData.success).toBe(true);

		// 2. READ
		const readResponse = await getStudents(createReq('http://localhost:3000/api/siswa?kelas=10A'));
		const students = await readResponse.json();
		expect(readResponse.status).toBe(200);
		const foundStudent = students.find((s) => s.nama_lengkap === 'Integration Test Student');
		expect(foundStudent).toBeDefined();
		expect(foundStudent.nis).toBe('10001');
		expect(foundStudent.kelas).toBe('10A');

		const createdStudentId = foundStudent.id;

		// 3. UPDATE
		const updateResponse = await updateStudent(
			createReq('http://localhost:3000/api/siswa', {
				method: 'PUT',
				body: {
					id: createdStudentId,
					nama_lengkap: 'Updated Test Student',
					kelas: '11A',
				},
			})
		);
		const updateData = await updateResponse.json();
		expect(updateResponse.status).toBe(200);
		expect(updateData.success).toBe(true);

		// 4. READ AGAIN
		const readAgainResponse = await getStudents(createReq('http://localhost:3000/api/siswa?kelas=11A'));
		const updatedStudents = await readAgainResponse.json();
		const updatedStudent = updatedStudents.find((s) => s.id === createdStudentId);
		expect(updatedStudent).toBeDefined();
		expect(updatedStudent.nama_lengkap).toBe('Updated Test Student');
		expect(updatedStudent.kelas).toBe('11A');

		// 5. DELETE
		const deleteResponse = await deleteStudent(
			createReq(`http://localhost:3000/api/siswa?id=${createdStudentId}`, { method: 'DELETE' })
		);
		const deleteData = await deleteResponse.json();
		expect(deleteResponse.status).toBe(200);
		expect(deleteData.success).toBe(true);

		// 6. VERIFY DELETION
		const finalReadResponse = await getStudents(createReq('http://localhost:3000/api/siswa'));
		const finalStudents = await finalReadResponse.json();
		expect(finalStudents.find((s) => s.id === createdStudentId)).toBeUndefined();
	});

	it('should handle concurrent student operations', async () => {
		const students = [
			{ nama_lengkap: 'Student A', kelas: '10A' },
			{ nama_lengkap: 'Student B', kelas: '10A' },
			{ nama_lengkap: 'Student C', kelas: '10B' },
		];

		const responses = await Promise.all(
			students.map((student) =>
				createStudent(
					createReq('http://localhost:3000/api/siswa', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: student,
					})
				)
			)
		);

		responses.forEach((response) => {
			expect(response.status).toBe(200);
		});

		const readResponse = await getStudents(createReq('http://localhost:3000/api/siswa'));
		const allStudents = await readResponse.json();
		expect(allStudents.length).toBeGreaterThanOrEqual(3);
	});
});
