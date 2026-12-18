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
	checkClassLock: jest.fn(),
	getKKTPForMapel: jest.fn(),
	fetchSiswaSafe: jest.fn(),
}));

jest.mock('@/lib/eraporServerUtils', () => ({
	persistKuantitatifGrades: jest.fn(),
	validateStudentIdsBelongToKelas: jest.fn(),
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
			if (auth.role === 'Kepala Sekolah') {
				return NextResponse.json({ error: 'Read-only' }, { status: 403 });
			}
			return null;
		}),
		verifyTeacherMapelKelasAccess: jest.fn(),
	};
});

import { DELETE } from '@/app/api/erapor/rekap-nilai/route';
import { createClient } from '@/utils/supabase/server';
import { checkClassLock } from '@/utils/erapor';
import { persistKuantitatifGrades, validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';
import { getERaporAuth, verifyTeacherMapelKelasAccess } from '@/lib/eraporAuth';

function makeSupabaseMock({ existingRows = [] } = {}) {
	return {
		from: jest.fn((table) => {
			const state = { inFilter: null };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn(() => chain),
				in: jest.fn((col, vals) => {
					if (col === 'siswa_id') state.inFilter = vals;
					return chain;
				}),
				maybeSingle: jest.fn(() => {
					if (table === 'kelas') {
						return Promise.resolve({ data: { id: 'k1', nama_kelas: 'VII A' }, error: null });
					}
					if (table === 'mapel') {
						return Promise.resolve({ data: { id: 'm1', mapel: 'Matematika', nama_resmi: 'Matematika' }, error: null });
					}
					return Promise.resolve({ data: null, error: null });
				}),
				then: (resolve, reject) => {
					let rows = existingRows;
					if (table === 'rapor_nilai_kuantitatif' && Array.isArray(state.inFilter)) {
						rows = existingRows.filter((r) => state.inFilter.includes(r.siswa_id));
					}
					return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};
}

function makeDeleteRequest(body) {
	return {
		json: async () => body,
	};
}

describe('DELETE /api/erapor/rekap-nilai', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		getERaporAuth.mockResolvedValue({ userId: 'guru-1', role: 'Guru' });
		checkClassLock.mockResolvedValue({ isLocked: false, isGlobal: false, lockedByName: '' });
		verifyTeacherMapelKelasAccess.mockResolvedValue(true);
		validateStudentIdsBelongToKelas.mockResolvedValue({ valid: true, invalidIds: [] });
		persistKuantitatifGrades.mockResolvedValue({ upsertedCount: 0, deletedCount: 1 });
	});

	it('menolak payload yang tidak menyertakan siswa_ids maupun clear_all', async () => {
		createClient.mockResolvedValue(makeSupabaseMock());
		const res = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
			})
		);

		expect(res.status).toBe(400);
		expect(persistKuantitatifGrades).not.toHaveBeenCalled();
	});

	it('menolak Kepala Sekolah (read-only) dengan status 403', async () => {
		createClient.mockResolvedValue(makeSupabaseMock());
		getERaporAuth.mockResolvedValue({ userId: 'kepsek-1', role: 'Kepala Sekolah' });

		const res = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				clear_all: true,
			})
		);

		expect(res.status).toBe(403);
		expect(persistKuantitatifGrades).not.toHaveBeenCalled();
	});

	it('menolak Guru jika rombel terkunci, namun mengizinkan Kurikulum', async () => {
		createClient.mockResolvedValue(makeSupabaseMock({ existingRows: [{ siswa_id: 's1' }] }));
		checkClassLock.mockResolvedValue({ isLocked: true, isGlobal: false, lockedByName: 'Wali Kelas' });

		const guruRes = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				clear_all: true,
			})
		);
		expect(guruRes.status).toBe(403);
		expect(persistKuantitatifGrades).not.toHaveBeenCalled();

		getERaporAuth.mockResolvedValue({ userId: 'kur-1', role: 'Kurikulum' });
		const kurRes = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				clear_all: true,
			})
		);
		expect(kurRes.status).toBe(200);
		expect(kurRes.body.deleted_count).toBe(1);
		expect(persistKuantitatifGrades).toHaveBeenCalledWith(expect.anything(), {
			kelasId: 'k1',
			mapelId: 'm1',
			semester: 1,
			tahunAjaran: '2026/2027',
			grades: [{ siswa_id: 's1', nilai_akhir: '' }],
		});
	});

	it('menolak siswa_ids yang bukan anggota kelas target', async () => {
		createClient.mockResolvedValue(makeSupabaseMock());
		validateStudentIdsBelongToKelas.mockResolvedValue({ valid: false, invalidIds: ['s-luar'] });

		const res = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				siswa_ids: ['s-luar'],
			})
		);

		expect(res.status).toBe(403);
		expect(persistKuantitatifGrades).not.toHaveBeenCalled();
	});

	it('menghapus nilai rapor per baris sesuai siswa_ids yang dipilih', async () => {
		const supa = makeSupabaseMock({ existingRows: [{ siswa_id: 's1' }, { siswa_id: 's2' }] });
		createClient.mockResolvedValue(supa);

		const res = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				siswa_ids: ['s1'],
			})
		);

		expect(res.status).toBe(200);
		expect(res.body.success).toBe(true);
		expect(res.body.deleted_count).toBe(1);
		expect(persistKuantitatifGrades).toHaveBeenCalledWith(supa, {
			kelasId: 'k1',
			mapelId: 'm1',
			semester: 1,
			tahunAjaran: '2026/2027',
			grades: [{ siswa_id: 's1', nilai_akhir: '' }],
		});
	});

	it('membersihkan seluruh nilai rapor tersimpan saat clear_all=true', async () => {
		const supa = makeSupabaseMock({ existingRows: [{ siswa_id: 's1' }, { siswa_id: 's2' }] });
		createClient.mockResolvedValue(supa);

		const res = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 2,
				tahun_ajaran: '2026/2027',
				clear_all: true,
			})
		);

		expect(res.status).toBe(200);
		expect(res.body.deleted_count).toBe(2);
		expect(persistKuantitatifGrades).toHaveBeenCalledWith(supa, {
			kelasId: 'k1',
			mapelId: 'm1',
			semester: 2,
			tahunAjaran: '2026/2027',
			grades: [
				{ siswa_id: 's1', nilai_akhir: '' },
				{ siswa_id: 's2', nilai_akhir: '' },
			],
		});
	});

	it('mengembalikan deleted_count=0 bila belum ada nilai tersimpan saat clear_all=true', async () => {
		createClient.mockResolvedValue(makeSupabaseMock({ existingRows: [] }));

		const res = await DELETE(
			makeDeleteRequest({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				clear_all: true,
			})
		);

		expect(res.status).toBe(200);
		expect(res.body.deleted_count).toBe(0);
		expect(persistKuantitatifGrades).not.toHaveBeenCalled();
	});
});
