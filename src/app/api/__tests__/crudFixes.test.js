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

const mockGetERaporAuth = jest.fn();
jest.mock('@/lib/eraporAuth', () => ({
	PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']),
	EDIT_PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Superadmin']),
	getERaporAuth: (...args) => mockGetERaporAuth(...args),
	getWaliClassesForUser: jest.fn(async () => []),
}));

jest.mock('@/lib/eraporServerUtils', () => ({
	fetchPeriodKbmAndJadwal: jest.fn(async () => ({ kbmRows: [], jadwalRows: [] })),
	fetchOperationalStudentIdsForKelasPeriod: jest.fn(async () => ({ isArchive: false, studentIds: null })),
}));

jest.mock('@/lib/geofenceServer', () => ({
	verifyGeofence: jest.fn(async () => ({ allowed: true })),
}));

jest.mock('@/lib/kbmConflictAutoResolver', () => ({
	autoResolveFreedDrafts: jest.fn(async () => {}),
}));

import { GET as getKelas, POST as postKelas, PUT as putKelas, DELETE as deleteKelas, dynamic as kelasDynamic } from '@/app/api/kelas/route';
import { GET as getTAAktif, PATCH as patchTAAktif, dynamic as taAktifDynamic } from '@/app/api/tahun-ajar/aktif/route';
import { GET as getPoin, PUT as putPoin, DELETE as deletePoin, dynamic as poinDynamic } from '@/app/api/poin/route';
import { PUT as putGrup, DELETE as deleteGrup } from '@/app/api/grup/route';
import { PUT as putJurnal, DELETE as deleteJurnal } from '@/app/api/jurnal/route';

function makeChain(result, singleResult = null) {
	const chain = {
		select: jest.fn(() => chain),
		insert: jest.fn(() => chain),
		update: jest.fn(() => chain),
		delete: jest.fn(() => chain),
		eq: jest.fn(() => chain),
		neq: jest.fn(() => chain),
		ilike: jest.fn(() => chain),
		in: jest.fn(() => chain),
		order: jest.fn(() => chain),
		single: jest.fn(async () => singleResult || result),
		maybeSingle: jest.fn(async () => singleResult || result),
		then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
	};
	return chain;
}

function makeReq(url, { method = 'GET', body = null, headers = {} } = {}) {
	return {
		url,
		method,
		headers: new Headers(headers),
		json: async () => body,
	};
}

describe('CRUD fixes & silent 0-row / no-store guards', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('API routes export force-dynamic and return Cache-Control no-store on GET', async () => {
		expect(kelasDynamic).toBe('force-dynamic');
		expect(taAktifDynamic).toBe('force-dynamic');
		expect(poinDynamic).toBe('force-dynamic');

		mockAdminFrom.mockImplementation((table) => {
			if (table === 'kelas') return makeChain({ data: [{ id: 'KLS-1', nama_kelas: 'VII A', id_wali_kelas: null, users: null }], error: null });
			if (table === 'tahun_ajar') return makeChain({ data: { id: 'TA-1', nama: '2026/2027', semester: 1, is_aktif: true }, error: null });
			if (table === 'poin') return makeChain({ data: [], error: null });
			return makeChain({ data: [], error: null });
		});

		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-1', role: 'Admin', userName: 'Admin' });

		const resKelas = await getKelas(makeReq('http://localhost/api/kelas?all=true'));
		expect(resKelas.headers.get('Cache-Control')).toContain('no-store');

		const resTA = await getTAAktif(makeReq('http://localhost/api/tahun-ajar/aktif'));
		expect(resTA.headers.get('Cache-Control')).toContain('no-store');

		const resPoin = await getPoin(makeReq('http://localhost/api/poin'));
		expect(resPoin.headers.get('Cache-Control')).toContain('no-store');
	});

	test('/api/kelas accepts both nama_kelas and legacy kelas payload and guards 0-row updates/deletes', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-ADM', role: 'Admin', userName: 'Admin' });

		let capturedUpdate = null;
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'kelas') {
				return {
					insert: jest.fn((rows) => {
						return makeChain({ data: rows, error: null });
					}),
					update: jest.fn((payload) => {
						capturedUpdate = payload;
						return makeChain({ data: [{ id: 'KLS-1', ...payload }], error: null });
					}),
					delete: jest.fn(() => makeChain({ data: [], error: null })),
				};
			}
			return makeChain({ data: null, error: null });
		});

		const resPost = await postKelas(makeReq('http://localhost/api/kelas', { method: 'POST', body: { kelas: 'VIII B', id_wali_kelas: 'USR-G1' } }));
		expect(resPost.status).toBe(201);
		const postJson = await resPost.json();
		expect(postJson.nama_kelas).toBe('VIII B');

		const resPut = await putKelas(makeReq('http://localhost/api/kelas', { method: 'PUT', body: { id: 'KLS-1', kelas: 'VIII B Unggulan' } }));
		expect(resPut.status).toBe(200);
		expect(capturedUpdate).toEqual({ nama_kelas: 'VIII B Unggulan' });

		const resBadPut = await putKelas(makeReq('http://localhost/api/kelas', { method: 'PUT', body: { id: 'KLS-1' } }));
		expect(resBadPut.status).toBe(400);

		const resDelMissing = await deleteKelas(makeReq('http://localhost/api/kelas?id=KLS-MISSING', { method: 'DELETE' }));
		expect(resDelMissing.status).toBe(404);
	});

	test('PUT /api/kelas syncs kelas.wali_kelas text and wali_kelas relation table when id_wali_kelas changes', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-ADM', role: 'Admin', userName: 'Admin' });

		let capturedUpdate = null;
		let deletedOldWali = false;
		let deleteWaliEqCalls = [];
		let insertedWaliRow = null;

		mockAdminFrom.mockImplementation((table) => {
			if (table === 'users') {
				return makeChain({ data: { id_user: 'USR-BARU', nama_lengkap: 'Ustadz Baru' }, error: null });
			}
			if (table === 'kelas') {
				return {
					update: jest.fn((payload) => {
						capturedUpdate = payload;
						return makeChain({ data: [{ id: 'KLS-1', ...payload }], error: null });
					}),
				};
			}
			if (table === 'tahun_ajar') {
				return makeChain({ data: { id: 'TA-1' }, error: null });
			}
			if (table === 'wali_kelas') {
				return {
					delete: jest.fn(() => {
						deletedOldWali = true;
						const delChain = makeChain({ data: [], error: null });
						delChain.eq = jest.fn((col, val) => {
							deleteWaliEqCalls.push([col, val]);
							return delChain;
						});
						return delChain;
					}),
					select: jest.fn(() => makeChain({ data: null, error: null })),
					insert: jest.fn((rows) => {
						insertedWaliRow = rows[0];
						return makeChain({ data: rows, error: null });
					}),
				};
			}
			return makeChain({ data: null, error: null });
		});

		const resAssign = await putKelas(
			makeReq('http://localhost/api/kelas', {
				method: 'PUT',
				body: { id: 'KLS-1', nama_kelas: 'VII A', id_wali_kelas: 'USR-BARU' },
			})
		);
		expect(resAssign.status).toBe(200);
		expect(capturedUpdate).toEqual({
			nama_kelas: 'VII A',
			id_wali_kelas: 'USR-BARU',
			wali_kelas: 'Ustadz Baru',
		});
		expect(deletedOldWali).toBe(true);
		expect(deleteWaliEqCalls).toContainEqual(['tahun_ajar_id', 'TA-1']);
		expect(insertedWaliRow).toEqual({
			user_id: 'USR-BARU',
			id_kelas: 'KLS-1',
			tahun_ajar_id: 'TA-1',
			is_active: true,
		});

		const resClear = await putKelas(
			makeReq('http://localhost/api/kelas', {
				method: 'PUT',
				body: { id: 'KLS-1', id_wali_kelas: null },
			})
		);
		expect(resClear.status).toBe(200);
		expect(capturedUpdate).toEqual({
			id_wali_kelas: null,
			wali_kelas: null,
		});
	});

	test('/api/tahun-ajar/aktif allows Kurikulum, returns 404 before deactivating others when id missing, and verifies updated rows', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-KUR', role: 'Kurikulum', userName: 'Waka Kurikulum' });

		const updateSpy = jest.fn();
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'tahun_ajar') {
				return {
					select: jest.fn(() => makeChain({ data: null, error: null })),
					update: updateSpy,
				};
			}
			return makeChain({ data: null, error: null });
		});

		const resNotFound = await patchTAAktif(makeReq('http://localhost/api/tahun-ajar/aktif', { method: 'PATCH', body: { id: 'TA-NONEXISTENT' } }));
		expect(resNotFound.status).toBe(404);
		expect(updateSpy).not.toHaveBeenCalled();
	});

	test('/api/poin allows Wali Kelas edit via supabaseAdmin and guards 0-row delete', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-WALI', role: 'Guru', userName: 'Ust. Wali' });

		mockAdminFrom.mockImplementation((table) => {
			if (table === 'poin') {
				return {
					select: jest.fn(() => makeChain({ data: { guru_id: 'USR-OTHER', siswa_id: 'SIS-1' }, error: null })),
					update: jest.fn(() => makeChain({ data: [{ id: 'POIN-1', poin: 20 }], error: null })),
					delete: jest.fn(() => makeChain({ data: [], error: null })),
				};
			}
			if (table === 'siswa') {
				return makeChain({ data: { kelas: 'VII A' }, error: null });
			}
			if (table === 'kelas') {
				return makeChain({ data: { id_wali_kelas: 'USR-WALI' }, error: null });
			}
			return makeChain({ data: null, error: null });
		});

		const resPut = await putPoin(makeReq('http://localhost/api/poin', { method: 'PUT', body: { id: 'POIN-1', poin: 20 } }));
		expect(resPut.status).toBe(200);

		const resDelZero = await deletePoin(makeReq('http://localhost/api/poin?id=POIN-1', { method: 'DELETE' }));
		expect(resDelZero.status).toBe(404);
	});

	test('/api/grup and /api/jurnal return 403 when RLS / missing row yields 0 affected rows', async () => {
		mockServerFrom.mockImplementation((table) => {
			if (table === 'grup') {
				return {
					select: jest.fn(() => makeChain({ data: { guru_id: 'USR-1' }, error: null })),
					update: jest.fn(() => makeChain({ data: [], error: null })),
					delete: jest.fn(() => makeChain({ data: [], error: null })),
				};
			}
			if (table === 'jurnal') {
				return {
					select: jest.fn(() =>
						makeChain(
							{ data: [], error: null },
							{ data: { id: 'JRN-1', guru_id: 'USR-OTHER', kelas: 'VII A', tanggal: '2026-12-12', jam_ke: '1', mapel: 'IPA' }, error: null }
						)
					),
					update: jest.fn(() => makeChain({ data: [], error: null })),
					delete: jest.fn(() => makeChain({ data: [], error: null })),
				};
			}
			return makeChain({ data: null, error: null });
		});

		const resGrupPut = await putGrup(
			makeReq('http://localhost/api/grup', {
				method: 'PUT',
				body: { id: 'GRP-1', data_grup: [{ nama: 'Kelompok 1' }] },
				headers: { 'x-user-role': 'Admin', 'x-user-id': 'USR-ADM' },
			})
		);
		expect(resGrupPut.status).toBe(403);

		const resGrupDel = await deleteGrup(
			makeReq('http://localhost/api/grup?id=GRP-1', {
				method: 'DELETE',
				headers: { 'x-user-role': 'Admin', 'x-user-id': 'USR-ADM' },
			})
		);
		expect(resGrupDel.status).toBe(403);

		const resJurnalPut = await putJurnal(
			makeReq('http://localhost/api/jurnal', {
				method: 'PUT',
				body: { id: 'JRN-1', materi: 'Revisi' },
				headers: { 'x-user-role': 'Admin', 'x-user-id': 'USR-ADM' },
			})
		);
		expect(resJurnalPut.status).toBe(403);

		const resJurnalDel = await deleteJurnal(
			makeReq('http://localhost/api/jurnal?id=JRN-1', {
				method: 'DELETE',
				headers: { 'x-user-role': 'Admin', 'x-user-id': 'USR-ADM' },
			})
		);
		expect(resJurnalDel.status).toBe(403);
	});

	test('GET /api/kelas overrides id_wali_kelas and wali_kelas from historical wali_kelas when archive tahun_ajar is requested', async () => {
		mockGetERaporAuth.mockResolvedValue({ userId: 'USR-BEN', role: 'Bendahara', userName: 'Bendahara' });

		mockAdminFrom.mockImplementation((table) => {
			if (table === 'kelas') {
				return makeChain({
					data: [
						{
							id: 'KLS-1',
							nama_kelas: 'VII A',
							id_wali_kelas: 'USR-BARU',
							users: { nama_lengkap: 'Ustadz Baru' },
						},
					],
					error: null,
				});
			}
			if (table === 'tahun_ajar') {
				return makeChain({ data: [{ id: 'TA-2025', nama: '2025/2026', is_aktif: false }], error: null });
			}
			if (table === 'wali_kelas') {
				return makeChain({
					data: [
						{
							id_kelas: 'KLS-1',
							user_id: 'USR-LAMA',
							users: { nama_lengkap: 'Ustadz Lama' },
						},
					],
					error: null,
				});
			}
			return makeChain({ data: [], error: null });
		});

		const resArchive = await getKelas(makeReq('http://localhost/api/kelas?tahun_ajar=2025/2026'));
		expect(resArchive.status).toBe(200);
		const json = await resArchive.json();
		expect(json).toEqual([
			{
				id: 'KLS-1',
				kelas: 'VII A',
				nama_kelas: 'VII A',
				id_wali_kelas: 'USR-LAMA',
				wali_kelas: 'Ustadz Lama',
			},
		]);
	});
});
