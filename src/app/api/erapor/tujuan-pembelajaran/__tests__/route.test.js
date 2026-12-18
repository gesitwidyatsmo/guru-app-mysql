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
	extractTingkat: jest.fn((kelasNama) => {
		const s = String(kelasNama || '').trim();
		if (s.startsWith('9') || s.startsWith('IX')) return 9;
		if (s.startsWith('8') || s.startsWith('VIII')) return 8;
		return 7;
	}),
	cleanTpDeskripsi: jest.fn((val) => String(val || '').trim()),
	checkClassLock: jest.fn(),
}));

jest.mock('@/lib/eraporAuth', () => {
	const { NextResponse } = require('next/server');
	return {
		EDIT_PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Superadmin']),
		PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Superadmin', 'Kepala Sekolah']),
		getERaporAuth: jest.fn(),
		requireERaporRole: jest.fn((auth) =>
			auth?.userId ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
		),
		requireERaporWriteAccess: jest.fn((auth) => {
			if (!auth?.userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
			if (auth.role === 'Kepala Sekolah') return NextResponse.json({ error: 'Read-only' }, { status: 403 });
			return null;
		}),
	};
});

import { GET, POST, PUT, DELETE } from '@/app/api/erapor/tujuan-pembelajaran/route';
import { createClient } from '@/utils/supabase/server';
import { checkClassLock } from '@/utils/erapor';
import { getERaporAuth } from '@/lib/eraporAuth';

function makeSupabaseMock({
	tpRows = [],
	kbmByUser = {},
	users = [
		{ id_user: 'guru-a', nama_lengkap: 'Guru A', username: 'gurua' },
		{ id_user: 'guru-b', nama_lengkap: 'Guru B', username: 'gurub' },
	],
} = {}) {
	const insertedRows = [];
	const updatedRows = [];
	const deletedIds = [];

	return {
		insertedRows,
		updatedRows,
		deletedIds,
		from: jest.fn((table) => {
			const state = { eqs: [], ins: [], mode: 'select', updatePayload: null };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn((col, val) => {
					state.eqs.push([col, val]);
					return chain;
				}),
				in: jest.fn((col, vals) => {
					state.ins.push([col, vals]);
					return chain;
				}),
				order: jest.fn(() => chain),
				insert: jest.fn((payload) => {
					state.mode = 'insert';
					state.insertPayload = payload;
					insertedRows.push(payload);
					return chain;
				}),
				update: jest.fn((payload) => {
					state.mode = 'update';
					state.updatePayload = payload;
					updatedRows.push(payload);
					return chain;
				}),
				delete: jest.fn(() => {
					state.mode = 'delete';
					return chain;
				}),
				maybeSingle: jest.fn(async () => {
					if (table === 'tahun_ajar') {
						return { data: { nama: '2026/2027', semester: 1 }, error: null };
					}
					if (table === 'mapel') {
						const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
						if (idFilter === 'MP-IPS') {
							return { data: { id: 'MP-IPS', mapel: 'IPS', nama_resmi: 'Ilmu Pengetahuan Sosial' }, error: null };
						}
						return { data: null, error: null };
					}
					if (table === 'rapor_tp') {
						const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
						const found = tpRows.find((r) => r.id === idFilter) || null;
						return { data: found, error: null };
					}
					return { data: null, error: null };
				}),
				single: jest.fn(async () => {
					if (table === 'rapor_tp' && state.mode === 'insert') {
						return { data: { id: 'tp-new', ...state.insertPayload }, error: null };
					}
					if (table === 'rapor_tp' && state.mode === 'update') {
						const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
						return { data: { id: idFilter, ...state.updatePayload }, error: null };
					}
					return { data: null, error: null };
				}),
				then: (resolve, reject) => {
					if (table === 'guru_kbm') {
						const uid = state.eqs.find(([c]) => c === 'id_user')?.[1];
						return Promise.resolve({ data: kbmByUser[uid] || [], error: null }).then(resolve, reject);
					}
					if (table === 'jadwal') {
						return Promise.resolve({ data: [], error: null }).then(resolve, reject);
					}
					if (table === 'mapel') {
						return Promise.resolve({
							data: [{ id: 'MP-IPS', mapel: 'IPS', nama_resmi: 'Ilmu Pengetahuan Sosial' }],
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'users') {
						const ids = state.ins.find(([c]) => c === 'id_user')?.[1] || [];
						return Promise.resolve({
							data: users.filter((u) => ids.includes(u.id_user)),
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'rapor_tp') {
						if (state.mode === 'delete') {
							const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
							if (idFilter) deletedIds.push(idFilter);
							return Promise.resolve({ data: null, error: null }).then(resolve, reject);
						}
						let rows = [...tpRows];
						state.eqs.forEach(([col, val]) => {
							rows = rows.filter((r) => r[col] === val);
						});
						state.ins.forEach(([col, vals]) => {
							rows = rows.filter((r) => vals.includes(r[col]));
						});
						return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
					}
					return Promise.resolve({ data: [], error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};
}

describe('/api/erapor/tujuan-pembelajaran — Isolasi TP per Guru Pembuat', () => {
	const tpRows = [
		{ id: 'tp-a1', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 1', deskripsi: 'TP IPS milik Guru A', id_user: 'guru-a' },
		{ id: 'tp-b1', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 1', deskripsi: 'TP IPS milik Guru B', id_user: 'guru-b' },
		{ id: 'tp-legacy', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 2', deskripsi: 'TP lama tanpa pembuat', id_user: null },
	];

	const kbmByUser = {
		'guru-a': [
			{ kelas: '9.1', mapel: 'IPS', tahun_ajar: '2026/2027', semester: 1 },
			{ kelas: '9.4', mapel: 'IPS', tahun_ajar: '2026/2027', semester: 1 },
		],
		'guru-b': [
			{ kelas: '9.5', mapel: 'IPS', tahun_ajar: '2026/2027', semester: 1 },
			{ kelas: '9.8', mapel: 'IPS', tahun_ajar: '2026/2027', semester: 1 },
		],
	};

	beforeEach(() => {
		jest.clearAllMocks();
		checkClassLock.mockResolvedValue({ isLocked: false, isGlobal: false, lockedByName: '' });
	});

	it('GET mengisolasi TP IPS Kelas 9 sehingga Guru A dan Guru B hanya melihat TP buatannya sendiri', async () => {
		createClient.mockResolvedValue(makeSupabaseMock({ tpRows, kbmByUser }));

		getERaporAuth.mockResolvedValue({ userId: 'guru-a', role: 'Guru' });
		const resA = await GET({ url: 'http://localhost/api/erapor/tujuan-pembelajaran?mapel_id=MP-IPS&tingkat=9' });
		expect(resA.status).toBe(200);
		expect(resA.body.map((r) => r.id)).toEqual(['tp-a1']);

		getERaporAuth.mockResolvedValue({ userId: 'guru-b', role: 'Wali Kelas' });
		const resB = await GET({ url: 'http://localhost/api/erapor/tujuan-pembelajaran?mapel_id=MP-IPS&tingkat=9' });
		expect(resB.status).toBe(200);
		expect(resB.body.map((r) => r.id)).toEqual(['tp-b1']);
	});

	it('GET tetap menampilkan seluruh TP beserta nama pembuat untuk role Kurikulum/Admin/Kepala Sekolah', async () => {
		createClient.mockResolvedValue(makeSupabaseMock({ tpRows, kbmByUser }));
		getERaporAuth.mockResolvedValue({ userId: 'kur-1', role: 'Kurikulum' });

		const res = await GET({ url: 'http://localhost/api/erapor/tujuan-pembelajaran?mapel_id=MP-IPS&tingkat=9' });
		expect(res.status).toBe(200);
		expect(res.body.map((r) => r.id)).toEqual(['tp-a1', 'tp-b1', 'tp-legacy']);
		expect(res.body[0].pembuat?.nama_lengkap).toBe('Guru A');
		expect(res.body[1].pembuat?.nama_lengkap).toBe('Guru B');
	});

	it('POST menghasilkan nomor kode TP independen per guru pembuat (Guru B mulai dari TP 1 walau Guru A sudah punya TP)', async () => {
		const onlyGuruATp = [
			{ id: 'tp-a1', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 1', deskripsi: 'TP A1', id_user: 'guru-a' },
			{ id: 'tp-a2', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 2', deskripsi: 'TP A2', id_user: 'guru-a' },
		];
		const mockSupa = makeSupabaseMock({ tpRows: onlyGuruATp, kbmByUser });
		createClient.mockResolvedValue(mockSupa);
		getERaporAuth.mockResolvedValue({ userId: 'guru-b', role: 'Guru' });

		const res = await POST({
			json: async () => ({
				mapel_id: 'MP-IPS',
				tingkat: 9,
				deskripsi: 'menganalisis dinamika interaksi sosial',
			}),
		});

		expect(res.status).toBe(200);
		expect(mockSupa.insertedRows[0].kode_tp).toBe('TP 1');
		expect(mockSupa.insertedRows[0].id_user).toBe('guru-b');
	});

	it('PUT & DELETE menolak Guru B mengubah/menghapus TP milik Guru A maupun TP tanpa pembuat, dan mengizinkan pemiliknya', async () => {
		const mockSupa = makeSupabaseMock({ tpRows, kbmByUser });
		createClient.mockResolvedValue(mockSupa);
		getERaporAuth.mockResolvedValue({ userId: 'guru-b', role: 'Guru' });

		const putOther = await PUT({
			json: async () => ({ id: 'tp-a1', mapel_id: 'MP-IPS', tingkat: 9, deskripsi: 'ubah paksa' }),
		});
		expect(putOther.status).toBe(403);

		const putLegacy = await PUT({
			json: async () => ({ id: 'tp-legacy', mapel_id: 'MP-IPS', tingkat: 9, deskripsi: 'ubah legacy' }),
		});
		expect(putLegacy.status).toBe(403);

		const delOther = await DELETE({ url: 'http://localhost/api/erapor/tujuan-pembelajaran?id=tp-a1' });
		expect(delOther.status).toBe(403);
		expect(mockSupa.deletedIds).toEqual([]);

		const delOwn = await DELETE({ url: 'http://localhost/api/erapor/tujuan-pembelajaran?id=tp-b1' });
		expect(delOwn.status).toBe(200);
		expect(mockSupa.deletedIds).toEqual(['tp-b1']);
	});
});
