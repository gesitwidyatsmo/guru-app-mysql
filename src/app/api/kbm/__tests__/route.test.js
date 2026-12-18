jest.mock('next/server', () => ({
	NextResponse: {
		json: (body, init = {}) => ({
			status: init.status || 200,
			body,
		}),
	},
}));

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: null,
}));

jest.mock('@/lib/eraporAuth', () => ({
	getERaporAuth: jest.fn(),
}));

import { GET as getKbm, POST as postKbm } from '@/app/api/kbm/route';
import { GET as getKbmMandiri, POST as postKbmMandiri } from '@/app/api/kbm/mandiri/route';
import { createClient } from '@/utils/supabase/server';
import { getERaporAuth } from '@/lib/eraporAuth';

function makeMockDb({ kbmRows = [], activeTa = { nama: '2026/2027', semester: 2 } } = {}) {
	const inserted = [];
	const queries = [];

	const db = {
		_inserted: inserted,
		_queries: queries,
		from: jest.fn((table) => {
			const st = { table, eqs: [], ins: [], limitVal: null };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn((c, v) => {
					st.eqs.push([c, v]);
					return chain;
				}),
				in: jest.fn((c, v) => {
					st.ins.push([c, v]);
					return chain;
				}),
				order: jest.fn(() => chain),
				limit: jest.fn((n) => {
					st.limitVal = n;
					return chain;
				}),
				maybeSingle: jest.fn(async () => {
					if (table === 'tahun_ajar') {
						return { data: activeTa, error: null };
					}
					return { data: null, error: null };
				}),
				insert: jest.fn(async (rows) => {
					const list = Array.isArray(rows) ? rows : [rows];
					inserted.push(...list);
					return { data: list, error: null };
				}),
				then: (resolve, reject) => {
					queries.push(st);
					let rows = [...kbmRows];
					st.eqs.forEach(([c, v]) => {
						rows = rows.filter((r) => r[c] === v);
					});
					st.ins.forEach(([c, vals]) => {
						rows = rows.filter((r) => vals.includes(r[c]));
					});
					if (st.limitVal != null) {
						rows = rows.slice(0, st.limitVal);
					}
					return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};

	return db;
}

function makeReq(url, body = null) {
	return {
		url,
		headers: { get: () => null },
		json: async () => body,
	};
}

describe('API /api/kbm & /api/kbm/mandiri — Pembatas KBM hanya per tahun_ajar', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('GET /api/kbm mengabaikan filter semester dan mendeduplikasi entri lintas semester pada tahun_ajar yang sama', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'U-KUR', role: 'Kurikulum' });
		const db = makeMockDb({
			kbmRows: [
				{
					id_kbm: 'kbm-1',
					id_user: 'g1',
					kelas: 'VII.A',
					mapel: 'Matematika',
					tahun_ajar: '2026/2027',
					semester: 1,
					users: { username: 'guru1', nama_lengkap: 'Guru Satu' },
				},
				{
					id_kbm: 'kbm-2',
					id_user: 'g1',
					kelas: 'VII.A',
					mapel: 'Matematika',
					tahun_ajar: '2026/2027',
					semester: 2,
					users: { username: 'guru1', nama_lengkap: 'Guru Satu' },
				},
				{
					id_kbm: 'kbm-3',
					id_user: 'g1',
					kelas: 'VIII.A',
					mapel: 'IPA',
					tahun_ajar: '2027/2028',
					semester: 1,
					users: { username: 'guru1', nama_lengkap: 'Guru Satu' },
				},
			],
		});
		createClient.mockResolvedValue(db);

		const res = await getKbm(makeReq('http://localhost/api/kbm?tahun_ajar=2026/2027&semester=2'));
		expect(res.status).toBe(200);
		expect(res.body).toHaveLength(1);
		expect(res.body[0].id_kbm).toBe('kbm-1');
		expect(res.body[0].tahun_ajar).toBe('2026/2027');
	});

	it('POST /api/kbm menolak duplikasi di tahun_ajar yang sama meski semester berbeda, tetapi mengizinkan di tahun_ajar baru', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'U-ADM', role: 'Admin' });
		const existing = [
			{
				id_kbm: 'kbm-1',
				id_user: 'g1',
				kelas: 'VII.A',
				mapel: 'Matematika',
				tahun_ajar: '2026/2027',
				semester: 1,
			},
		];

		const dbSameYear = makeMockDb({ kbmRows: existing, activeTa: { nama: '2026/2027', semester: 2 } });
		createClient.mockResolvedValue(dbSameYear);
		const resDup = await postKbm(
			makeReq('http://localhost/api/kbm', { id_user: 'g1', kelas: 'VII.A', mapel: 'Matematika', semester: 2 })
		);
		expect(resDup.status).toBe(409);
		expect(dbSameYear._inserted).toHaveLength(0);

		const dbNewYear = makeMockDb({ kbmRows: existing, activeTa: { nama: '2027/2028', semester: 1 } });
		createClient.mockResolvedValue(dbNewYear);
		const resNew = await postKbm(
			makeReq('http://localhost/api/kbm', { id_user: 'g1', kelas: 'VII.A', mapel: 'Matematika' })
		);
		expect(resNew.status).toBe(201);
		expect(dbNewYear._inserted).toHaveLength(1);
		expect(dbNewYear._inserted[0].tahun_ajar).toBe('2027/2028');
	});

	it('GET & POST /api/kbm/mandiri menyamakan KBM untuk semester 1 dan 2 serta membatasi duplikasi per tahun_ajar', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'g1', role: 'Guru' });
		const db = makeMockDb({
			kbmRows: [
				{ id_kbm: 'k1', id_user: 'g1', kelas: 'VII.A', mapel: 'Fiqih', tahun_ajar: '2026/2027', semester: 1 },
				{ id_kbm: 'k2', id_user: 'g1', kelas: 'VII.A', mapel: 'Fiqih', tahun_ajar: '2026/2027', semester: 2 },
				{ id_kbm: 'k3', id_user: 'g1', kelas: 'VII.B', mapel: 'Fiqih', tahun_ajar: '2025/2026', semester: 1 },
			],
			activeTa: { nama: '2026/2027', semester: 2 },
		});
		createClient.mockResolvedValue(db);

		const resGet = await getKbmMandiri(makeReq('http://localhost/api/kbm/mandiri?semester=2'));
		expect(resGet.status).toBe(200);
		expect(resGet.body).toHaveLength(1);
		expect(resGet.body[0].id_kbm).toBe('k1');

		const resDup = await postKbmMandiri(
			makeReq('http://localhost/api/kbm/mandiri', { kelas: 'VII.A', mapel: 'Fiqih', semester: 2 })
		);
		expect(resDup.status).toBe(409);
	});
});
