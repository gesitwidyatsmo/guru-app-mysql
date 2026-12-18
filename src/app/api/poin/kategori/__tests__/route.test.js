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

const mockGetVerifiedApiAuth = jest.fn();
jest.mock('@/lib/apiAuth', () => ({
	getVerifiedApiAuth: (...args) => mockGetVerifiedApiAuth(...args),
}));

const mockAdminFrom = jest.fn();
jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: (...args) => mockAdminFrom(...args),
	},
}));

import { GET } from '@/app/api/poin/kategori/route';
import {
	DEFAULT_POIN_KATEGORI_POSITIF,
	DEFAULT_POIN_KATEGORI_NEGATIF,
	DEFAULT_POIN_BADGES,
} from '@/lib/poinKategoriDefaults';

function makeChain(result) {
	const chain = {
		select: jest.fn(() => chain),
		eq: jest.fn(() => chain),
		order: jest.fn(() => chain),
		then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
	};
	return chain;
}

describe('GET /api/poin/kategori (MySQL)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockGetVerifiedApiAuth.mockResolvedValue({ userId: 'USR-1', role: 'Kesiswaan', userName: 'QA Kesiswaan' });
	});

	it('menolak request tanpa sesi terverifikasi dengan 401', async () => {
		mockGetVerifiedApiAuth.mockResolvedValueOnce({ userId: null, role: null, userName: '' });
		const res = await GET({ url: 'http://localhost:3000/api/poin/kategori' });
		expect(res.status).toBe(401);
	});

	it('mengambil kategori positif, negatif, dan badges dari tabel MySQL', async () => {
		mockAdminFrom.mockImplementation((table) => {
			if (table === 'poin_kategori') {
				return makeChain({
					data: [
						{
							id: 10,
							tipe: 'positif',
							kategori_kode: 'tahfidz',
							kategori: 'tahfidz',
							aktivitas: 'Setoran Lancar',
							bobot_default: 20,
							tingkat: null,
							deskripsi: 'Setoran hafalan lancar',
							icon: '📖',
							urutan: 1,
						},
						{
							id: 20,
							tipe: 'negatif',
							kategori_kode: 'terlambat',
							kategori: 'terlambat',
							aktivitas: 'Terlambat Apel',
							bobot_default: 5,
							tingkat: 'Ringan',
							deskripsi: 'Terlambat masuk apel',
							icon: '⏱️',
							urutan: 1,
						},
					],
					error: null,
				});
			}
			if (table === 'poin_badges') {
				return makeChain({
					data: [
						{
							id: 1,
							badge_kode: 'disiplin',
							badge_nama: 'Disiplin',
							badge_emoji: '✅',
							kategori: 'perilaku',
							deskripsi: 'Tertib',
							syarat: 'Konsisten',
							urutan: 1,
						},
					],
					error: null,
				});
			}
			return makeChain({ data: [], error: null });
		});

		const resAll = await GET({ url: 'http://localhost:3000/api/poin/kategori' });
		expect(resAll.status).toBe(200);
		const bodyAll = await resAll.json();
		expect(bodyAll.positif).toHaveLength(1);
		expect(bodyAll.positif[0]).toMatchObject({ id: '10', aktivitas: 'Setoran Lancar', bobot_default: 20 });
		expect(bodyAll.negatif[0]).toMatchObject({ id: '20', aktivitas: 'Terlambat Apel', tingkat: 'Ringan' });
		expect(bodyAll.badges[0]).toMatchObject({ id: '1', badge_kode: 'disiplin' });

		const resPos = await GET({ url: 'http://localhost:3000/api/poin/kategori?tipe=positif' });
		expect(resPos.status).toBe(200);
		expect(await resPos.json()).toHaveLength(1);

		const resNeg = await GET({ url: 'http://localhost:3000/api/poin/kategori?tipe=negatif' });
		expect(resNeg.status).toBe(200);
		expect(await resNeg.json()).toHaveLength(1);
	});

	it('fallback ke default bawaan jika tabel MySQL kosong atau belum dimigrasi', async () => {
		mockAdminFrom.mockImplementation(() => makeChain({ data: null, error: { message: 'Table missing' } }));
		const res = await GET({ url: 'http://localhost:3000/api/poin/kategori' });
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.positif).toHaveLength(DEFAULT_POIN_KATEGORI_POSITIF.length);
		expect(body.negatif).toHaveLength(DEFAULT_POIN_KATEGORI_NEGATIF.length);
		expect(body.badges).toHaveLength(DEFAULT_POIN_BADGES.length);
	});
});
