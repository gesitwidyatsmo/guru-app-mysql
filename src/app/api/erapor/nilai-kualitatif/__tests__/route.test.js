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
	checkClassLock: jest.fn(),
	getKKTPForMapel: jest.fn(),
	fetchSiswaSafe: jest.fn(),
	syncEkskulFromKualitatif: jest.fn(),
}));

jest.mock('@/lib/eraporServerUtils', () => {
	const actual = jest.requireActual('@/lib/eraporServerUtils');
	return {
		...actual,
		validateStudentIdsBelongToKelas: jest.fn(),
	};
});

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
		verifyTeacherMapelKelasAccess: jest.fn(),
	};
});

import { GET, POST } from '@/app/api/erapor/nilai-kualitatif/route';
import { createClient } from '@/utils/supabase/server';
import { checkClassLock, fetchSiswaSafe, getKKTPForMapel, syncEkskulFromKualitatif } from '@/utils/erapor';
import { validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';
import { getERaporAuth, verifyTeacherMapelKelasAccess } from '@/lib/eraporAuth';

function makeSupabaseMock({ tpRows = [], existingNilaiTp = [] } = {}) {
	const upsertedTp = [];
	const deletedTpIds = [];

	return {
		upsertedTp,
		deletedTpIds,
		from: jest.fn((table) => {
			const state = { eqs: [], ins: [], mode: 'select' };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn((c, v) => {
					state.eqs.push([c, v]);
					return chain;
				}),
				in: jest.fn((c, vals) => {
					state.ins.push([c, vals]);
					return chain;
				}),
				order: jest.fn(() => chain),
				delete: jest.fn(() => {
					state.mode = 'delete';
					return chain;
				}),
				upsert: jest.fn((rows) => {
					if (table === 'rapor_nilai_tp') upsertedTp.push(...rows);
					return Promise.resolve({ data: rows, error: null });
				}),
				single: jest.fn(async () => {
					if (table === 'kelas') return { data: { id: 'k-95', nama_kelas: '9.5' }, error: null };
					if (table === 'mapel') return { data: { id: 'MP-IPS', mapel: 'IPS', nama_resmi: 'Ilmu Pengetahuan Sosial' }, error: null };
					return { data: null, error: null };
				}),
				maybeSingle: jest.fn(async () => {
					if (table === 'kelas') return { data: { id: 'k-95', nama_kelas: '9.5' }, error: null };
					if (table === 'mapel') return { data: { id: 'MP-IPS', mapel: 'IPS', nama_resmi: 'Ilmu Pengetahuan Sosial' }, error: null };
					return { data: null, error: null };
				}),
				then: (resolve, reject) => {
					if (table === 'rapor_tp') {
						let rows = [...tpRows];
						state.eqs.forEach(([c, v]) => {
							rows = rows.filter((r) => r[c] === v);
						});
						return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
					}
					if (table === 'rapor_nilai_tp') {
						if (state.mode === 'delete') {
							const ids = state.ins.find(([c]) => c === 'id')?.[1] || [];
							deletedTpIds.push(...ids);
							return Promise.resolve({ data: null, error: null }).then(resolve, reject);
						}
						let rows = [...existingNilaiTp];
						state.ins.forEach(([c, vals]) => {
							rows = rows.filter((r) => vals.includes(r[c]));
						});
						return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
					}
					if (table === 'users') {
						return Promise.resolve({
							data: [
								{ id_user: 'guru-a', nama_lengkap: 'Guru A', username: 'gurua' },
								{ id_user: 'guru-b', nama_lengkap: 'Guru B', username: 'gurub' },
							],
							error: null,
						}).then(resolve, reject);
					}
					return Promise.resolve({ data: [], error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};
}

describe('/api/erapor/nilai-kualitatif — Isolasi TP per Guru Pembuat', () => {
	const tpRows = [
		{ id: 'tp-a1', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 1', deskripsi: 'TP IPS A', id_user: 'guru-a' },
		{ id: 'tp-b1', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 1', deskripsi: 'TP IPS B', id_user: 'guru-b' },
		{ id: 'tp-null', mapel_id: 'MP-IPS', tingkat: 9, kode_tp: 'TP 2', deskripsi: 'TP Legacy', id_user: null },
	];

	beforeEach(() => {
		jest.clearAllMocks();
		checkClassLock.mockResolvedValue({ isLocked: false, isGlobal: false, lockedByName: '' });
		verifyTeacherMapelKelasAccess.mockResolvedValue(true);
		getKKTPForMapel.mockResolvedValue({ kkm: 75 });
		fetchSiswaSafe.mockResolvedValue({
			data: [{ id: 's-95-1', nis: '101', nisn: '1001', nama_lengkap: 'Siswa 9.5', nomor_absen: 1 }],
			error: null,
		});
		validateStudentIdsBelongToKelas.mockResolvedValue({ valid: true, invalidIds: [] });
		syncEkskulFromKualitatif.mockResolvedValue();
	});

	it('GET hanya mengembalikan TP buatan Guru B saat Guru B membuka kelas 9.5 IPS', async () => {
		createClient.mockResolvedValue(makeSupabaseMock({ tpRows }));
		getERaporAuth.mockResolvedValue({ userId: 'guru-b', role: 'Guru' });

		const res = await GET({
			url: 'http://localhost/api/erapor/nilai-kualitatif?kelas_id=k-95&mapel_id=MP-IPS&semester=1&tahun_ajaran=2026/2027',
		});

		expect(res.status).toBe(200);
		expect(res.body.tujuan_pembelajaran.map((tp) => tp.id)).toEqual(['tp-b1']);
	});

	it('GET mengembalikan seluruh TP + info pembuat untuk role Kurikulum/Admin', async () => {
		createClient.mockResolvedValue(makeSupabaseMock({ tpRows }));
		getERaporAuth.mockResolvedValue({ userId: 'kur-1', role: 'Kurikulum' });

		const res = await GET({
			url: 'http://localhost/api/erapor/nilai-kualitatif?kelas_id=k-95&mapel_id=MP-IPS&semester=1&tahun_ajaran=2026/2027',
		});

		expect(res.status).toBe(200);
		expect(res.body.tujuan_pembelajaran.map((tp) => tp.id)).toEqual(['tp-a1', 'tp-b1', 'tp-null']);
		expect(res.body.tujuan_pembelajaran[0].pembuat?.nama_lengkap).toBe('Guru A');
	});

	it('POST Guru B mengabaikan skor TP milik Guru A dan tidak menghapus nilai TP milik Guru A', async () => {
		const mockSupa = makeSupabaseMock({
			tpRows,
			existingNilaiTp: [
				{ id: 'ntp-a', siswa_id: 's-95-1', tp_id: 'tp-a1' },
				{ id: 'ntp-b', siswa_id: 's-95-1', tp_id: 'tp-b1' },
			],
		});
		createClient.mockResolvedValue(mockSupa);
		getERaporAuth.mockResolvedValue({ userId: 'guru-b', role: 'Guru' });

		const res = await POST({
			json: async () => ({
				kelas_id: 'k-95',
				mapel_id: 'MP-IPS',
				semester: 1,
				tahun_ajaran: '2026/2027',
				payload: [
					{
						siswa_id: 's-95-1',
						tp_scores: { 'tp-a1': 4, 'tp-b1': 3 },
						deskripsi_tertinggi: 'Baik',
						deskripsi_terendah: '',
					},
				],
			}),
		});

		expect(res.status).toBe(200);
		expect(mockSupa.upsertedTp).toHaveLength(1);
		expect(mockSupa.upsertedTp[0].tp_id).toBe('tp-b1');
		expect(mockSupa.deletedTpIds).not.toContain('ntp-a');
	});
});
