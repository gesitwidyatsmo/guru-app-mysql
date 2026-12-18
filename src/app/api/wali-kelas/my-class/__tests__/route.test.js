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
	resolveWaliKelasName: (kls) => {
		if (!kls) return '';
		const joinedName = Array.isArray(kls.users) ? kls.users[0]?.nama_lengkap : kls.users?.nama_lengkap;
		return String(joinedName || kls.wali_kelas || '').trim();
	},
}));

const mockFetchSiswaSafe = jest.fn();
jest.mock('@/utils/erapor', () => ({
	fetchSiswaSafe: (...args) => mockFetchSiswaSafe(...args),
}));

jest.mock('@/lib/eraporServerUtils', () => ({
	fetchPeriodKbmAndJadwal: jest.fn(),
	isMissingColumnError: jest.fn(() => false),
}));

import { GET as getMyClass } from '@/app/api/wali-kelas/my-class/route';
import { PUT as putSiswa } from '@/app/api/siswa/route';

describe('Wali Kelas Biodata API Routes', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('GET /api/wali-kelas/my-class?scope=biodata skips absensi & poin queries and sends Cache-Control: no-store', async () => {
		mockGetERaporAuth.mockResolvedValue({
			userId: 'UID-SMP-37',
			role: 'Guru',
			userName: 'Ahmad Aris',
		});
		mockGetWaliClassesForUser.mockResolvedValue([
			{ id: 'KLS-VII-A', nama_kelas: 'VII.A', wali_kelas: 'Ahmad Aris', id_wali_kelas: 'UID-SMP-37' },
		]);
		mockFrom.mockImplementation((table) => {
			if (table === 'tahun_ajar') {
				return {
					select: jest.fn().mockReturnThis(),
					eq: jest.fn().mockReturnThis(),
					maybeSingle: jest.fn().mockResolvedValue({ data: { id: 'TA-1', nama: '2026/2027', semester: 1, is_aktif: true } }),
				};
			}
			throw new Error(`Unexpected table queried in biodata scope: ${table}`);
		});
		mockFetchSiswaSafe.mockResolvedValue({
			data: [
				{ id: 'SIS-1', nama_lengkap: 'ABID', kelas: 'VII.A', jenis_kelamin: 'Laki-laki', status: 'Aktif' },
			],
			error: null,
		});

		const res = await getMyClass({ url: 'http://localhost:3000/api/wali-kelas/my-class?scope=biodata&_t=123' });
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toContain('no-store');
		expect(body.isWaliKelas).toBe(true);
		expect(body.allSiswa).toHaveLength(1);
		expect(mockFrom).toHaveBeenCalledTimes(1);
		expect(mockFrom).toHaveBeenCalledWith('tahun_ajar');
	});

	it('PUT /api/siswa returns updated student row with no-store header', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'UID-SMP-37', role: 'Guru', userName: 'Ahmad Aris' });
		mockRequireSiswaClassWriteAccess.mockResolvedValue(null);

		const updatedRow = { id: 'SIS-1', nama_lengkap: 'ABID BARU', kelas: 'VII.A', tempat_lahir: 'PEKANBARU' };
		mockFrom.mockImplementation(() => ({
			select: jest.fn().mockReturnThis(),
			eq: jest.fn().mockReturnThis(),
			single: jest.fn().mockResolvedValue({ data: { id: 'SIS-1', nama_lengkap: 'ABID', kelas: 'VII.A' }, error: null }),
			update: jest.fn(() => ({
				eq: jest.fn(() => ({
					select: jest.fn().mockResolvedValue({ data: [updatedRow], error: null }),
				})),
			})),
		}));

		const req = {
			json: async () => ({ id: 'SIS-1', nama_lengkap: 'ABID BARU', kelas: 'VII.A', tempat_lahir: 'PEKANBARU' }),
		};
		const res = await putSiswa(req);
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toContain('no-store');
		expect(body.success).toBe(true);
		expect(body.data).toEqual(updatedRow);
	});

	it('PUT /api/siswa returns 500 error instead of fake success when 0 rows were updated', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'UID-SMP-37', role: 'Guru', userName: 'Ahmad Aris' });
		mockRequireSiswaClassWriteAccess.mockResolvedValue(null);

		mockFrom.mockImplementation(() => ({
			select: jest.fn().mockReturnThis(),
			eq: jest.fn().mockReturnThis(),
			single: jest.fn().mockResolvedValue({ data: { id: 'SIS-1', nama_lengkap: 'ABID', kelas: 'VII.A' }, error: null }),
			update: jest.fn(() => ({
				eq: jest.fn(() => ({
					select: jest.fn().mockResolvedValue({ data: [], error: null }),
				})),
			})),
		}));

		const req = {
			json: async () => ({ id: 'SIS-1', nama_lengkap: 'ABID BARU', kelas: 'VII.A' }),
		};
		const res = await putSiswa(req);
		const body = await res.json();

		expect(res.status).toBe(500);
		expect(body.success).toBeUndefined();
		expect(body.error).toContain('tidak ada baris');
	});

	it('GET /api/wali-kelas/my-class?id_kelas=... uses live users.nama_lengkap instead of stale kelas.wali_kelas', async () => {
		mockGetERaporAuth.mockResolvedValue({
			userId: 'USR-ADMIN',
			role: 'Admin',
			userName: 'Administrator',
		});
		mockFrom.mockImplementation((table) => {
			if (table === 'tahun_ajar') {
				return {
					select: jest.fn().mockReturnThis(),
					eq: jest.fn().mockReturnThis(),
					maybeSingle: jest.fn().mockResolvedValue({ data: { id: 'TA-1', nama: '2026/2027', semester: 1, is_aktif: true } }),
				};
			}
			if (table === 'kelas') {
				return {
					select: jest.fn().mockReturnThis(),
					eq: jest.fn().mockReturnThis(),
					maybeSingle: jest.fn().mockResolvedValue({
						data: {
							id: 'KLS-VII-A',
							nama_kelas: 'VII.A',
							wali_kelas: 'Wali Kelas Lama',
							id_wali_kelas: 'UID-BARU',
							users: { nama_lengkap: 'Wali Kelas Baru' },
						},
					}),
				};
			}
			throw new Error(`Unexpected table queried: ${table}`);
		});
		mockFetchSiswaSafe.mockResolvedValue({
			data: [{ id: 'SIS-1', nama_lengkap: 'ABID', kelas: 'VII.A', jenis_kelamin: 'Laki-laki', status: 'Aktif' }],
			error: null,
		});

		const res = await getMyClass({ url: 'http://localhost:3000/api/wali-kelas/my-class?id_kelas=KLS-VII-A&scope=biodata' });
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body.kelas.id_wali_kelas).toBe('UID-BARU');
		expect(body.kelas.wali_kelas).toBe('Wali Kelas Baru');
	});
});
