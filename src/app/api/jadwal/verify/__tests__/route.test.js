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

import { GET, POST } from '@/app/api/jadwal/verify/route';
import { createClient } from '@/utils/supabase/server';
import { getERaporAuth } from '@/lib/eraporAuth';
import { computeJadwalFingerprint } from '@/lib/jadwalUtils';

function makeMockDb({ jadwalRows = [], appSettings = {} } = {}) {
	const store = { ...appSettings };

	return {
		_store: store,
		from: jest.fn((table) => {
			const state = { eqs: [] };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn((col, val) => {
					state.eqs.push([col, val]);
					return chain;
				}),
				order: jest.fn(() => chain),
				maybeSingle: jest.fn(async () => {
					if (table === 'tahun_ajar') {
						return { data: { nama: '2026/2027', semester: 1 }, error: null };
					}
					if (table === 'app_settings') {
						const keyPair = state.eqs.find(([c]) => c === 'key');
						const keyVal = keyPair?.[1];
						if (keyVal && store[keyVal] !== undefined) {
							return { data: { key: keyVal, value: store[keyVal] }, error: null };
						}
						return { data: null, error: null };
					}
					return { data: null, error: null };
				}),
				upsert: jest.fn(async (payload) => {
					store[payload.key] = payload.value;
					return { data: payload, error: null };
				}),
				then: (resolve, reject) => {
					let rows = table === 'jadwal' ? [...jadwalRows] : [];
					state.eqs.forEach(([c, v]) => {
						rows = rows.filter((r) => r[c] === v);
					});
					return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};
}

describe('API /api/jadwal/verify', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('mengembalikan 401 jika pengguna belum login', async () => {
		createClient.mockResolvedValue(makeMockDb());
		getERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });

		const res = await GET({ url: 'http://localhost/api/jadwal/verify' });
		expect(res.status).toBe(401);
	});

	it('mengembalikan needsVerification=true saat awal masuk pertama dan verified=true setelah POST konfirmasi', async () => {
		const jadwalRows = [
			{ id: '1', id_user: 'g1', hari: 'Senin', jam_ke: '1', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_mulai: '07:15', jam_selesai: '07:55', tahun_ajar: '2026/2027' },
			{ id: '2', id_user: 'g1', hari: 'Senin', jam_ke: '2', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_mulai: '07:55', jam_selesai: '08:35', tahun_ajar: '2026/2027' },
		];
		const db = makeMockDb({ jadwalRows });
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'g1', role: 'Guru', userName: 'Budi' });

		const resBefore = await GET({ url: 'http://localhost/api/jadwal/verify?tahun_ajar=2026/2027' });
		expect(resBefore.status).toBe(200);
		expect(resBefore.body.verified).toBe(false);
		expect(resBefore.body.needsVerification).toBe(true);
		expect(resBefore.body.summary).toEqual({ totalHari: 1, totalSesi: 1, totalJP: 2 });

		const postRes = await POST({
			json: async () => ({ tahun_ajar: '2026/2027' }),
		});
		expect(postRes.status).toBe(200);
		expect(postRes.body.verified).toBe(true);

		const resAfter = await GET({ url: 'http://localhost/api/jadwal/verify?tahun_ajar=2026/2027' });
		expect(resAfter.status).toBe(200);
		expect(resAfter.body.verified).toBe(true);
		expect(resAfter.body.needsVerification).toBe(false);
	});

	it('otomatis meminta verifikasi ulang jika jadwal berubah dibanding fingerprint tersimpan', async () => {
		const oldRows = [
			{ id: '1', id_user: 'g1', hari: 'Senin', jam_ke: '1', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_mulai: '07:15', jam_selesai: '07:55', tahun_ajar: '2026/2027' },
		];
		const newRows = [
			...oldRows,
			{ id: '2', id_user: 'g1', hari: 'Selasa', jam_ke: '3', kelas: 'IX.B', mapel: 'Bahasa Indonesia', jam_mulai: '08:35', jam_selesai: '09:15', tahun_ajar: '2026/2027' },
		];

		const db = makeMockDb({
			jadwalRows: newRows,
			appSettings: {
				jadwal_verify_g1: {
					'2026/2027': {
						verified: true,
						fingerprint: computeJadwalFingerprint(oldRows),
					},
				},
			},
		});
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'g1', role: 'Guru', userName: 'Budi' });

		const res = await GET({ url: 'http://localhost/api/jadwal/verify?tahun_ajar=2026/2027' });
		expect(res.status).toBe(200);
		expect(res.body.verified).toBe(false);
		expect(res.body.needsVerification).toBe(true);
	});

	it('tidak meminta verifikasi otomatis lagi setelah action dismiss_forever', async () => {
		const jadwalRows = [
			{ id: '1', id_user: 'g1', hari: 'Senin', jam_ke: '1', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_mulai: '07:15', jam_selesai: '07:55', tahun_ajar: '2026/2027' },
		];
		const db = makeMockDb({ jadwalRows });
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'g1', role: 'Guru', userName: 'Budi' });

		const postRes = await POST({
			json: async () => ({ tahun_ajar: '2026/2027', action: 'dismiss_forever', dismissForever: true }),
		});
		expect(postRes.status).toBe(200);
		expect(postRes.body.dismissedForever).toBe(true);

		const getRes = await GET({ url: 'http://localhost/api/jadwal/verify?tahun_ajar=2026/2027' });
		expect(getRes.status).toBe(200);
		expect(getRes.body.dismissedForever).toBe(true);
		expect(getRes.body.needsVerification).toBe(false);
	});
});
