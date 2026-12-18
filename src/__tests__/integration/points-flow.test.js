/**
 * Integration tests for points system flow
 * Tests complete workflow: Add student -> Add points -> Calculate total -> View history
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
	fetchOperationalStudentIdsForKelasPeriod: jest.fn().mockResolvedValue({ isArchive: false, studentIds: [] }),
	fetchPeriodKbmAndJadwal: jest.fn().mockResolvedValue({ kbmRows: [], jadwalRows: [] }),
	isMissingColumnError: jest.fn(() => false),
}));

import { GET as getStudents, POST as createStudent } from '@/app/api/siswa/route';
import { GET as getPoints, POST as createPoint } from '@/app/api/poin/route';

function createReq(url, { method = 'GET', headers = {}, body = null } = {}) {
	return {
		url,
		method,
		headers: new Headers(headers),
		json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
	};
}

function createStatefulPointsDb() {
	const store = {
		siswa: [],
		poin: [],
		users: [{ id_user: 'ADM-1', nama_lengkap: 'Administrator' }],
		tahun_ajar: [{ nama: '2026/2027', semester: 1, is_aktif: true }],
	};

	const matchFilters = (row, filters) =>
		filters.every((f) => {
			if (f.type === 'eq') {
				if (f.col === 'siswa.kelas') {
					const s = store.siswa.find((st) => st.id === row.siswa_id);
					return s?.kelas === f.val;
				}
				return row[f.col] === f.val;
			}
			if (f.type === 'in') return Array.isArray(f.val) && f.val.includes(row[f.col]);
			return true;
		});

	const attachRelations = (rows, table) => {
		if (table !== 'poin') return rows.map((r) => ({ ...r }));
		return rows.map((r) => {
			const s = store.siswa.find((st) => st.id === r.siswa_id);
			const g = store.users.find((u) => u.id_user === r.guru_id);
			return {
				...r,
				guru: g ? { nama_lengkap: g.nama_lengkap } : null,
				siswa: s ? { kelas: s.kelas } : null,
			};
		});
	};

	return {
		store,
		from(table) {
			if (!store[table]) store[table] = [];
			const state = { action: 'select', filters: [], orders: [], payload: null, singleMode: null };

			const execute = () => {
				const tableRows = store[table];
				if (state.action === 'insert') {
					const items = (Array.isArray(state.payload) ? state.payload : [state.payload]).map((r) => ({
						created_at: new Date().toISOString(),
						...r,
					}));
					tableRows.push(...items);
					return { data: items, error: null };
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
					return matched.length > 0
						? { data: matched[0], error: null }
						: { data: null, error: { message: 'Not found', code: 'PGRST116' } };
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

describe('Points System Integration Flow', () => {
	let db;
	let studentId;

	beforeEach(async () => {
		jest.clearAllMocks();
		mockGetERaporAuth.mockResolvedValue({ userId: 'ADM-1', role: 'Admin', userName: 'Administrator' });
		mockRequireSiswaClassWriteAccess.mockResolvedValue(null);
		db = createStatefulPointsDb();
		mockFrom.mockImplementation((table) => db.from(table));

		await createStudent(
			createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: {
					nama_lengkap: 'Points Test Student',
					kelas: '10A',
				},
			})
		);

		const studentsResponse = await getStudents(createReq('http://localhost:3000/api/siswa?kelas=10A'));
		const students = await studentsResponse.json();
		studentId = students.find((s) => s.nama_lengkap === 'Points Test Student').id;
	});

	it('should add positive and negative points and calculate total correctly', async () => {
		const positiveResponse = await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: studentId,
					tanggal: '2024-02-17',
					tipe: 'positif',
					kategori: 'Akademik',
					aktifitas: 'Juara lomba',
					poin: 15,
					keterangan: 'Juara 1 olimpiade matematika',
				},
			})
		);
		expect(positiveResponse.status).toBe(201);

		await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: studentId,
					tanggal: '2024-02-18',
					tipe: 'positif',
					kategori: 'Karakter',
					aktifitas: 'Membantu teman',
					poin: 5,
				},
			})
		);

		await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: studentId,
					tanggal: '2024-02-19',
					tipe: 'negatif',
					kategori: 'Pelanggaran',
					aktifitas: 'Terlambat',
					poin: -3,
					keterangan: 'Terlambat 15 menit',
				},
			})
		);

		const pointsResponse = await getPoints(createReq(`http://localhost:3000/api/poin?siswa_id=${studentId}`));
		const points = await pointsResponse.json();

		expect(points.length).toBe(3);
		const totalPoints = points.reduce((sum, point) => sum + point.poin, 0);
		expect(totalPoints).toBe(17);
		expect(new Date(points[0].tanggal) >= new Date(points[1].tanggal)).toBe(true);
	});

	it('should filter points by type correctly', async () => {
		await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: studentId,
					tanggal: '2024-02-17',
					tipe: 'positif',
					aktifitas: 'Achievement 1',
					poin: 10,
				},
			})
		);

		await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: studentId,
					tanggal: '2024-02-18',
					tipe: 'negatif',
					aktifitas: 'Violation 1',
					poin: -5,
				},
			})
		);

		const positivePoints = await (
			await getPoints(createReq(`http://localhost:3000/api/poin?siswa_id=${studentId}&tipe=positif`))
		).json();
		expect(positivePoints.length).toBe(1);
		expect(positivePoints[0].tipe).toBe('positif');

		const negativePoints = await (
			await getPoints(createReq(`http://localhost:3000/api/poin?siswa_id=${studentId}&tipe=negatif`))
		).json();
		expect(negativePoints.length).toBe(1);
		expect(negativePoints[0].tipe).toBe('negatif');
	});

	it('should get points by class (kelas)', async () => {
		await createStudent(
			createReq('http://localhost:3000/api/siswa', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: {
					nama_lengkap: 'Student in 10B',
					kelas: '10B',
				},
			})
		);

		const students10B = await (await getStudents(createReq('http://localhost:3000/api/siswa?kelas=10B'))).json();
		const student10BId = students10B[0].id;

		await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: studentId,
					tanggal: '2024-02-17',
					tipe: 'positif',
					aktifitas: 'Test',
					poin: 10,
				},
			})
		);

		await createPoint(
			createReq('http://localhost:3000/api/poin', {
				method: 'POST',
				body: {
					siswa_id: student10BId,
					tanggal: '2024-02-17',
					tipe: 'positif',
					aktifitas: 'Test',
					poin: 10,
				},
			})
		);

		const points10A = await (await getPoints(createReq('http://localhost:3000/api/poin?kelas=10A'))).json();
		expect(points10A.length).toBe(1);
		expect(points10A[0].siswa_id).toBe(studentId);
	});
});
