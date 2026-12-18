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

jest.mock('@/lib/eraporAuth', () => {
	const { NextResponse } = require('next/server');
	const PRIVILEGED_ROLES = new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']);
	const ACADEMIC_ROLES = new Set(['Guru', 'Wali Kelas', 'Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']);
	return {
		PRIVILEGED_ROLES,
		ACADEMIC_ROLES,
		getERaporAuth: jest.fn(),
		requireERaporRole: jest.fn((auth, allowedRoles = ACADEMIC_ROLES) => {
			if (!auth?.userId || !auth?.role) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
			if (allowedRoles && !allowedRoles.has(auth.role)) {
				return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
			}
			return null;
		}),
		requireERaporWriteAccess: jest.fn((auth, allowedRoles = ACADEMIC_ROLES) => {
			if (!auth?.userId || !auth?.role) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
			if (allowedRoles && !allowedRoles.has(auth.role)) {
				return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
			}
			if (auth.role === 'Kepala Sekolah') {
				return NextResponse.json({ error: 'Read-only Kepsek' }, { status: 403 });
			}
			return null;
		}),
		verifyWaliKelasAccess: jest.fn(async (_db, { role }) => role === 'Kurikulum' || role === 'Admin'),
	};
});

import { GET as getMonitoring } from '@/app/api/erapor/monitoring/route';
import { POST as postPrintStatus } from '@/app/api/erapor/print-status/route';
import { createClient } from '@/utils/supabase/server';
import { getERaporAuth } from '@/lib/eraporAuth';

function buildMockSupabase() {
	return {
		from: jest.fn((table) => {
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn(() => chain),
				in: jest.fn(() => chain),
				order: jest.fn(() => chain),
				limit: jest.fn(() => chain),
				upsert: jest.fn(async () => ({ data: null, error: null })),
				maybeSingle: jest.fn(async () => {
					if (table === 'tahun_ajar') return { data: { nama: '2026/2027', semester: 1 }, error: null };
					return { data: null, error: null };
				}),
				then: (resolve, reject) => {
					if (table === 'kelas') {
						return Promise.resolve({
							data: [{ id: 'K-7A', nama_kelas: 'VII.A', id_wali_kelas: 'U-W1', wali_kelas: 'Wali 7A' }],
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'siswa') {
						return Promise.resolve({
							data: [{ id: 'S-1', kelas: 'VII.A', status: 'Aktif' }],
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'mapel') {
						return Promise.resolve({
							data: [{ id: 'MP-MTK', mapel: 'MTK', nama_resmi: 'Matematika', kelompok: 'A', urutan: 1 }],
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'users') {
						return Promise.resolve({
							data: [
								{ id_user: 'U-W1', nama_lengkap: 'Wali 7A', role: 'Guru' },
								{ id_user: 'U-G1', nama_lengkap: 'Guru MTK', role: 'Guru' },
							],
							error: null,
						}).then(resolve, reject);
					}
					if (table === 'guru_kbm') {
						return Promise.resolve({
							data: [{ id_user: 'U-G1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 1 }],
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

describe('API /api/erapor/monitoring & /api/erapor/print-status', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		createClient.mockResolvedValue(buildMockSupabase());
	});

	it('GET /api/erapor/monitoring mengizinkan Kepala Sekolah dan mengembalikan summary terpisah', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'U-KEPSEK', role: 'Kepala Sekolah', userName: 'Kepsek' });
		const res = await getMonitoring({
			url: 'http://localhost/api/erapor/monitoring?tahun_ajaran=2026/2027&semester=1',
		});
		expect(res.status).toBe(200);
		expect(res.body.summary.total_kelas).toBe(1);
		expect(res.body.summary.mapel_kuantitatif_selesai).toBe(0);
		expect(res.body.summary.mapel_kualitatif_selesai).toBe(0);
	});

	it('GET /api/erapor/monitoring menolak Guru (403) dan unauthenticated (401)', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'U-G1', role: 'Guru', userName: 'Guru' });
		const resGuru = await getMonitoring({ url: 'http://localhost/api/erapor/monitoring' });
		expect(resGuru.status).toBe(403);

		getERaporAuth.mockResolvedValue({ userId: null, role: null, userName: '' });
		const resAnon = await getMonitoring({ url: 'http://localhost/api/erapor/monitoring' });
		expect(resAnon.status).toBe(401);
	});

	it('POST /api/erapor/print-status menolak Kepala Sekolah (403) dan mengizinkan Kurikulum (200)', async () => {
		getERaporAuth.mockResolvedValue({ userId: 'U-KEPSEK', role: 'Kepala Sekolah', userName: 'Kepsek' });
		const resKepsek = await postPrintStatus({
			json: async () => ({
				kelas_id: 'K-7A',
				tahun_ajaran: '2026/2027',
				semester: 1,
				is_printed_complete: true,
			}),
		});
		expect(resKepsek.status).toBe(403);

		getERaporAuth.mockResolvedValue({ userId: 'U-KUR', role: 'Kurikulum', userName: 'Waka Kurikulum' });
		const resKur = await postPrintStatus({
			json: async () => ({
				kelas_id: 'K-7A',
				tahun_ajaran: '2026/2027',
				semester: 1,
				is_printed_complete: true,
			}),
		});
		expect(resKur.status).toBe(200);
		expect(resKur.body.is_printed_complete).toBe(true);
	});

	it('GET /api/erapor/monitoring mempaginasi tabel nilai > 1000 baris agar guru tidak terbaca parsial', async () => {
		const targetSiswa = Array.from({ length: 20 }, (_, i) => ({
			id: `S-${i + 1}`,
			kelas: 'VII.A',
			status: 'Aktif',
		}));
		// Buat 1250 baris nilai (siswa target diletakkan di akhir setelah baris 1000 agar terpotong jika tanpa paginasi)
		const fillerNk = Array.from({ length: 1230 }, (_, i) => ({
			id: `nk-fill-${i}`,
			kelas_id: 'K-OTHER',
			mapel_id: 'MP-MTK',
			siswa_id: `S-OTHER-${i}`,
			nilai_akhir: 85,
			updated_at: '2026-12-01T10:00:00Z',
		}));
		const targetNk = targetSiswa.map((s) => ({
			id: `nk-${s.id}`,
			kelas_id: 'K-7A',
			mapel_id: 'MP-MTK',
			siswa_id: s.id,
			nilai_akhir: 90,
			updated_at: '2026-12-02T10:00:00Z',
		}));
		const allNk = [...fillerNk, ...targetNk];

		const fillerNkl = Array.from({ length: 1230 }, (_, i) => ({
			id: `nkl-fill-${i}`,
			kelas_id: 'K-OTHER',
			mapel_id: 'MP-MTK',
			siswa_id: `S-OTHER-${i}`,
			deskripsi_tertinggi: 'Baik',
			deskripsi_terendah: '',
			updated_at: '2026-12-01T10:00:00Z',
		}));
		const targetNkl = targetSiswa.map((s) => ({
			id: `nkl-${s.id}`,
			kelas_id: 'K-7A',
			mapel_id: 'MP-MTK',
			siswa_id: s.id,
			deskripsi_tertinggi: 'Menguasai materi dengan baik',
			deskripsi_terendah: '',
			updated_at: '2026-12-02T10:00:00Z',
		}));
		const allNkl = [...fillerNkl, ...targetNkl];

		const makePagedSupabase = () => ({
			from: jest.fn((table) => {
				const st = { range: null };
				const resolveRows = () => {
					let rows = [];
					if (table === 'kelas') {
						rows = [{ id: 'K-7A', nama_kelas: 'VII.A', id_wali_kelas: 'U-W1', wali_kelas: 'Wali 7A' }];
					} else if (table === 'siswa') {
						rows = targetSiswa;
					} else if (table === 'mapel') {
						rows = [{ id: 'MP-MTK', mapel: 'MTK', nama_resmi: 'Matematika', kelompok: 'A', urutan: 1 }];
					} else if (table === 'users') {
						rows = [
							{ id_user: 'U-W1', nama_lengkap: 'Wali 7A', role: 'Guru' },
							{ id_user: 'U-G1', nama_lengkap: 'Guru MTK', role: 'Guru' },
						];
					} else if (table === 'guru_kbm') {
						rows = [{ id_user: 'U-G1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 1 }];
					} else if (table === 'rapor_nilai_kuantitatif') {
						rows = allNk;
					} else if (table === 'rapor_nilai_kualitatif') {
						rows = allNkl;
					}
					if (st.range) {
						const [from, to] = st.range;
						const cappedTo = Math.min(to, from + 999);
						return { data: rows.slice(from, cappedTo + 1), error: null };
					}
					return { data: rows.slice(0, 1000), error: null };
				};

				const chain = {
					select: jest.fn(() => chain),
					eq: jest.fn(() => chain),
					in: jest.fn(() => chain),
					order: jest.fn(() => chain),
					limit: jest.fn(() => chain),
					range: jest.fn((from, to) => {
						st.range = [from, to];
						return Promise.resolve(resolveRows());
					}),
					maybeSingle: jest.fn(async () => {
						if (table === 'tahun_ajar') return { data: { nama: '2026/2027', semester: 1 }, error: null };
						return { data: null, error: null };
					}),
					then: (resolve, reject) => Promise.resolve(resolveRows()).then(resolve, reject),
				};
				return chain;
			}),
		});

		createClient.mockResolvedValue(makePagedSupabase());
		getERaporAuth.mockResolvedValue({ userId: 'U-KUR', role: 'Kurikulum', userName: 'Waka Kurikulum' });

		const res = await getMonitoring({
			url: 'http://localhost/api/erapor/monitoring?tahun_ajaran=2026/2027&semester=1',
		});

		expect(res.status).toBe(200);
		const guruMtk = res.body.guru_list.find((g) => g.guru_id === 'U-G1');
		expect(guruMtk).toBeDefined();
		expect(guruMtk.kuan_selesai).toBe(1);
		expect(guruMtk.kuan_parsial).toBe(0);
		expect(guruMtk.kual_selesai).toBe(1);
		expect(guruMtk.kual_parsial).toBe(0);
		expect(res.body.matrix.cells['K-7A__MP-MTK'].kuan_status).toBe('selesai');
		expect(res.body.matrix.cells['K-7A__MP-MTK'].kual_status).toBe('selesai');
		expect(res.body.matrix.cells['K-7A__MP-MTK'].kuan_count).toBe(20);
		expect(res.body.matrix.cells['K-7A__MP-MTK'].kual_count).toBe(20);
	});
});
