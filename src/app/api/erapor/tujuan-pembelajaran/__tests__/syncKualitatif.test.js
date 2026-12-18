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

jest.mock('@/utils/erapor', () => {
	const actual = jest.requireActual('@/utils/erapor');
	return {
		...actual,
		checkClassLock: jest.fn(),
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
	};
});

import { PUT, DELETE } from '@/app/api/erapor/tujuan-pembelajaran/route';
import { createClient } from '@/utils/supabase/server';
import { checkClassLock } from '@/utils/erapor';
import { getERaporAuth } from '@/lib/eraporAuth';

function makeSyncSupabaseMock({ tpRows = [], nilaiTpRows = [], kualitatifRows = [] } = {}) {
	const dbTp = tpRows.map((r) => ({ ...r }));
	let dbNilaiTp = nilaiTpRows.map((r) => ({ ...r }));
	let dbKual = kualitatifRows.map((r) => ({ ...r }));

	return {
		dbTp,
		getDbKual: () => dbKual,
		from: jest.fn((table) => {
			const state = { eqs: [], ins: [], mode: 'select', updatePayload: null };
			const applyFilters = (rows) => {
				let res = [...rows];
				state.eqs.forEach(([col, val]) => {
					res = res.filter((r) => r[col] === val);
				});
				state.ins.forEach(([col, vals]) => {
					res = res.filter((r) => vals.includes(r[col]));
				});
				return res;
			};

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
				update: jest.fn((payload) => {
					state.mode = 'update';
					state.updatePayload = payload;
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
						return { data: { id: 'MP-MTK', mapel: 'Matematika', nama_resmi: 'Matematika' }, error: null };
					}
					if (table === 'rapor_tp') {
						const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
						return { data: dbTp.find((r) => r.id === idFilter) || null, error: null };
					}
					return { data: null, error: null };
				}),
				single: jest.fn(async () => {
					if (table === 'rapor_tp' && state.mode === 'update') {
						const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
						const idx = dbTp.findIndex((r) => r.id === idFilter);
						if (idx !== -1) {
							dbTp[idx] = { ...dbTp[idx], ...state.updatePayload };
							return { data: dbTp[idx], error: null };
						}
					}
					return { data: null, error: null };
				}),
				then: (resolve, reject) => {
					if (table === 'guru_kbm') {
						return Promise.resolve({
							data: [{ kelas: 'VII A', mapel: 'Matematika', tahun_ajar: '2026/2027', semester: 1 }],
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'jadwal') {
						return Promise.resolve({ data: [], error: null }).then(resolve, reject);
					}
					if (table === 'rapor_tp') {
						if (state.mode === 'delete') {
							const idFilter = state.eqs.find(([c]) => c === 'id')?.[1];
							const idx = dbTp.findIndex((r) => r.id === idFilter);
							if (idx !== -1) dbTp.splice(idx, 1);
							// Simulasikan ON DELETE CASCADE ke rapor_nilai_tp
							dbNilaiTp = dbNilaiTp.filter((n) => n.tp_id !== idFilter);
							return Promise.resolve({ data: null, error: null }).then(resolve, reject);
						}
						return Promise.resolve({ data: applyFilters(dbTp), error: null }).then(resolve, reject);
					}
					if (table === 'rapor_nilai_tp') {
						return Promise.resolve({ data: applyFilters(dbNilaiTp), error: null }).then(resolve, reject);
					}
					if (table === 'rapor_nilai_kualitatif') {
						if (state.mode === 'update') {
							const matched = new Set(applyFilters(dbKual));
							dbKual = dbKual.map((r) => (matched.has(r) ? { ...r, ...state.updatePayload } : r));
							return Promise.resolve({ data: null, error: null }).then(resolve, reject);
						}
						if (state.mode === 'delete') {
							const matched = new Set(applyFilters(dbKual));
							dbKual = dbKual.filter((r) => !matched.has(r));
							return Promise.resolve({ data: null, error: null }).then(resolve, reject);
						}
						return Promise.resolve({ data: applyFilters(dbKual), error: null }).then(resolve, reject);
					}
					return Promise.resolve({ data: [], error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};
}

describe('Auto-Sync Nilai Kualitatif saat TP diubah/dihapus', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		getERaporAuth.mockResolvedValue({ userId: 'guru-1', role: 'Guru' });
		checkClassLock.mockResolvedValue({ isLocked: false, isGlobal: false, lockedByName: '' });
	});

	it('PUT TP otomatis memperbarui deskripsi otomatis siswa, menjaga edit manual, dan melewati kelas terkunci', async () => {
		const supa = makeSyncSupabaseMock({
			tpRows: [
				{
					id: 'tp-1',
					mapel_id: 'MP-MTK',
					tingkat: 7,
					kode_tp: 'TP 1',
					deskripsi: 'memahami konsep aljabar dasar',
					id_user: 'guru-1',
				},
				{
					id: 'tp-2',
					mapel_id: 'MP-MTK',
					tingkat: 7,
					kode_tp: 'TP 2',
					deskripsi: 'menyelesaikan persamaan linear',
					id_user: 'guru-1',
				},
			],
			nilaiTpRows: [
				{ siswa_id: 's-auto', tp_id: 'tp-1', semester: 1, tahun_ajaran: '2026/2027', nilai: 4 },
				{ siswa_id: 's-auto', tp_id: 'tp-2', semester: 1, tahun_ajaran: '2026/2027', nilai: 2 },
				{ siswa_id: 's-manual', tp_id: 'tp-1', semester: 1, tahun_ajaran: '2026/2027', nilai: 4 },
				{ siswa_id: 's-locked', tp_id: 'tp-1', semester: 1, tahun_ajaran: '2026/2027', nilai: 4 },
			],
			kualitatifRows: [
				{
					siswa_id: 's-auto',
					kelas_id: 'k-open',
					mapel_id: 'MP-MTK',
					semester: 1,
					tahun_ajaran: '2026/2027',
					deskripsi_tertinggi: 'Menunjukkan penguasaan yang sangat baik dalam memahami konsep aljabar dasar.',
					deskripsi_terendah: 'Perlu peningkatan dalam menyelesaikan persamaan linear.',
				},
				{
					siswa_id: 's-manual',
					kelas_id: 'k-open',
					mapel_id: 'MP-MTK',
					semester: 1,
					tahun_ajaran: '2026/2027',
					deskripsi_tertinggi: 'Narasi khusus buatan guru untuk siswa ini.',
					deskripsi_terendah: '',
				},
				{
					siswa_id: 's-locked',
					kelas_id: 'k-locked',
					mapel_id: 'MP-MTK',
					semester: 1,
					tahun_ajaran: '2026/2027',
					deskripsi_tertinggi: 'Menunjukkan penguasaan yang sangat baik dalam memahami konsep aljabar dasar.',
					deskripsi_terendah: '',
				},
			],
		});

		checkClassLock.mockImplementation(async (_sb, { kelasId }) => ({
			isLocked: kelasId === 'k-locked',
			isGlobal: false,
			lockedByName: kelasId === 'k-locked' ? 'Wali Kelas' : '',
		}));
		createClient.mockResolvedValue(supa);

		const res = await PUT({
			json: async () => ({
				id: 'tp-1',
				mapel_id: 'MP-MTK',
				tingkat: 7,
				deskripsi: 'memahami operasi hitung aljabar',
			}),
		});

		expect(res.status).toBe(200);
		expect(res.body.sync_summary).toEqual({
			updatedCount: 1,
			skippedManualCount: 1,
			skippedLockedCount: 1,
		});

		const updatedKual = supa.getDbKual();
		expect(updatedKual.find((r) => r.siswa_id === 's-auto').deskripsi_tertinggi).toBe(
			'Menunjukkan penguasaan yang sangat baik dalam memahami operasi hitung aljabar.'
		);
		expect(updatedKual.find((r) => r.siswa_id === 's-auto').deskripsi_terendah).toBe(
			'Perlu peningkatan dalam menyelesaikan persamaan linear.'
		);
		expect(updatedKual.find((r) => r.siswa_id === 's-manual').deskripsi_tertinggi).toBe(
			'Narasi khusus buatan guru untuk siswa ini.'
		);
		expect(updatedKual.find((r) => r.siswa_id === 's-locked').deskripsi_tertinggi).toBe(
			'Menunjukkan penguasaan yang sangat baik dalam memahami konsep aljabar dasar.'
		);
	});

	it('DELETE TP membersihkan/menyinkronkan deskripsi otomatis siswa walaupun rapor_nilai_tp ikut terhapus cascade', async () => {
		const supa = makeSyncSupabaseMock({
			tpRows: [
				{
					id: 'tp-1',
					mapel_id: 'MP-MTK',
					tingkat: 7,
					kode_tp: 'TP 1',
					deskripsi: 'memahami konsep aljabar dasar',
					id_user: 'guru-1',
				},
			],
			nilaiTpRows: [
				{ siswa_id: 's-auto', tp_id: 'tp-1', semester: 1, tahun_ajaran: '2026/2027', nilai: 4 },
			],
			kualitatifRows: [
				{
					siswa_id: 's-auto',
					kelas_id: 'k-open',
					mapel_id: 'MP-MTK',
					semester: 1,
					tahun_ajaran: '2026/2027',
					deskripsi_tertinggi: 'Menunjukkan penguasaan yang sangat baik dalam memahami konsep aljabar dasar.',
					deskripsi_terendah: '',
				},
			],
		});
		createClient.mockResolvedValue(supa);

		const res = await DELETE({
			url: 'http://localhost/api/erapor/tujuan-pembelajaran?id=tp-1',
		});

		expect(res.status).toBe(200);
		expect(res.body.sync_summary.updatedCount).toBe(1);
		expect(supa.getDbKual()).toEqual([]);
	});
});
