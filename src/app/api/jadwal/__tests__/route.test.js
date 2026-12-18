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

import { GET as getJadwal, POST as postJadwal } from '@/app/api/jadwal/route';
import { createClient } from '@/utils/supabase/server';

function makeMockDb({ jadwalRows = [], activeTa = { nama: '2026/2027', semester: 2 } } = {}) {
	const inserted = [];
	const queries = [];

	const db = {
		_inserted: inserted,
		_queries: queries,
		from: jest.fn((table) => {
			const st = { table, eqs: [] };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn((c, v) => {
					st.eqs.push([c, v]);
					return chain;
				}),
				order: jest.fn(() => chain),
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
					let rows = [...jadwalRows];
					st.eqs.forEach(([c, v]) => {
						rows = rows.filter((r) => r[c] === v);
					});
					return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};

	return db;
}

function makeReq(url, { role = 'Kurikulum', userId = 'U-KUR', body = null } = {}) {
	return {
		url,
		headers: {
			get: (name) => {
				if (name === 'x-user-role') return role;
				if (name === 'x-user-id') return userId;
				return null;
			},
		},
		json: async () => body,
	};
}

describe('API /api/jadwal — Pembatas hanya per tahun_ajar (sama untuk Sem 1 & 2)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('GET /api/jadwal mengabaikan filter semester dan hanya membatasi berdasarkan tahun_ajar', async () => {
		const db = makeMockDb({
			jadwalRows: [
				{ id: 'j1', id_user: 'g1', kelas: 'VII.A', mapel: 'MTK', hari: 'Senin', jam_ke: '1', tahun_ajar: '2026/2027', semester: 1 },
				{ id: 'j2', id_user: 'g1', kelas: 'VIII.A', mapel: 'IPA', hari: 'Selasa', jam_ke: '2', tahun_ajar: '2027/2028', semester: 1 },
			],
		});
		createClient.mockResolvedValue(db);

		const res = await getJadwal(makeReq('http://localhost/api/jadwal?tahun_ajar=2026/2027&semester=2'));
		expect(res.status).toBe(200);
		expect(res.body).toHaveLength(1);
		expect(res.body[0].id).toBe('j1');
	});

	it('POST /api/jadwal menggunakan tahun_ajar aktif dari DB saat payload tidak menyertakannya', async () => {
		const db = makeMockDb({ activeTa: { nama: '2027/2028', semester: 2 } });
		createClient.mockResolvedValue(db);

		const res = await postJadwal(
			makeReq('http://localhost/api/jadwal', {
				role: 'Guru',
				userId: 'g1',
				body: {
					mapel: 'MTK',
					kelas: 'VII.A',
					hari: 'Senin',
					jam_ke: '1',
					jam_mulai: '07:30',
					jam_selesai: '08:15',
				},
			})
		);

		expect(res.status).toBe(201);
		expect(db._inserted).toHaveLength(1);
		expect(db._inserted[0].tahun_ajar).toBe('2027/2028');
	});
});
