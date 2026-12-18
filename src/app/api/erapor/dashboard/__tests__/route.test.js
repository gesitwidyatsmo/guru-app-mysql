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

jest.mock('@/utils/erapor', () => ({
	extractTingkat: jest.fn(() => 9),
}));

jest.mock('@/lib/eraporEkskulUtils', () => ({
	isEkskulMapel: jest.fn(() => false),
}));

jest.mock('@/lib/eraporAuth', () => {
	const { NextResponse } = require('next/server');
	return {
		PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Superadmin', 'Kepala Sekolah']),
		getERaporAuth: jest.fn(),
		getWaliClassesForUser: jest.fn(async () => []),
		requireERaporRole: jest.fn((auth) =>
			auth?.userId ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
		),
	};
});

import { GET } from '@/app/api/erapor/dashboard/route';
import { createClient } from '@/utils/supabase/server';
import { getERaporAuth } from '@/lib/eraporAuth';

describe('GET /api/erapor/dashboard — Isolasi hitungan tp_count per guru', () => {
	it('menghitung tp_count hanya untuk TP buatan guru bersangkutan', async () => {
		const tpRows = [
			{ id: 'tp-a1', mapel_id: 'MP-IPS', tingkat: 9, id_user: 'guru-a' },
			{ id: 'tp-a2', mapel_id: 'MP-IPS', tingkat: 9, id_user: 'guru-a' },
			{ id: 'tp-b1', mapel_id: 'MP-IPS', tingkat: 9, id_user: 'guru-b' },
		];

		createClient.mockResolvedValue({
			from: jest.fn((table) => {
				const st = { eqs: [] };
				const chain = {
					select: jest.fn(() => chain),
					eq: jest.fn((c, v) => {
						st.eqs.push([c, v]);
						return chain;
					}),
					in: jest.fn(() => chain),
					maybeSingle: jest.fn(async () => {
						if (table === 'tahun_ajar') return { data: { nama: '2026/2027', semester: 1 }, error: null };
						return { data: null, error: null };
					}),
					then: (resolve, reject) => {
						if (table === 'guru_kbm') {
							return Promise.resolve({
								data: [{ kelas: '9.5', mapel: 'IPS', tahun_ajar: '2026/2027', semester: 1 }],
								error: null,
							}).then(resolve, reject);
						}
						if (table === 'kelas') {
							return Promise.resolve({ data: [{ id: 'k-95', nama_kelas: '9.5' }], error: null }).then(resolve, reject);
						}
						if (table === 'mapel') {
							return Promise.resolve({
								data: [{ id: 'MP-IPS', mapel: 'IPS', nama_resmi: 'Ilmu Pengetahuan Sosial', kelompok: 'A' }],
								error: null,
							}).then(resolve, reject);
						}
						if (table === 'rapor_tp') {
							let rows = [...tpRows];
							st.eqs.forEach(([c, v]) => {
								rows = rows.filter((r) => r[c] === v);
							});
							return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
						}
						return Promise.resolve({ data: [], error: null }).then(resolve, reject);
					},
				};
				return chain;
			}),
		});

		getERaporAuth.mockResolvedValue({ userId: 'guru-b', role: 'Guru', userName: 'Guru B' });
		const res = await GET({ url: 'http://localhost/api/erapor/dashboard?semester=1&tahun_ajaran=2026/2027' });

		expect(res.status).toBe(200);
		expect(res.body.tp_count).toBe(1);
	});
});
