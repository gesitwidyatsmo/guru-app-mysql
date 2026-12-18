import {
	createTugasViaApi,
	fetchTaskDetailFromApi,
	fetchTaskSidebarList,
	fetchTaskSidebarListFromApi,
	patchStudentGradeViaApi,
	recalculateTaskScoresFromJumlahBenar,
	resolveClientUserContext,
	syncTaskStudentGradesBatch,
	updateTugasViaApi,
} from '../penilaianClient';

function createMockSupabase({ tugasData = [], nilaiData = [] }) {
	const calls = { deletedIn: [], upserted: [], inserted: [] };
	const client = {
		calls,
		from: jest.fn((table) => {
			if (table === 'nilai_tugas') {
				const chain = {
					select: jest.fn(() => chain),
					eq: jest.fn(() => chain),
					then: (resolve) => Promise.resolve({ data: tugasData, error: null }).then(resolve),
				};
				return chain;
			}
			if (table === 'nilai_siswa') {
				const chain = {
					_isDelete: false,
					select: jest.fn(() => chain),
					eq: jest.fn(() => chain),
					not: jest.fn(() => Promise.resolve({ data: nilaiData, error: null })),
					in: jest.fn((col, vals) => {
						if (chain._isDelete) {
							calls.deletedIn.push({ col, vals });
							return Promise.resolve({ error: null });
						}
						return Promise.resolve({ data: nilaiData, error: null });
					}),
					delete: jest.fn(() => {
						chain._isDelete = true;
						return chain;
					}),
					upsert: jest.fn((payload, opts) => {
						calls.upserted.push({ payload, opts });
						return Promise.resolve({ error: null });
					}),
					insert: jest.fn((payload) => {
						calls.inserted.push(payload);
						return Promise.resolve({ error: null });
					}),
					then: (resolve) => Promise.resolve({ data: nilaiData, error: null }).then(resolve),
				};
				return chain;
			}
			throw new Error(`Unexpected table: ${table}`);
		}),
	};
	return client;
}

describe('penilaianClient', () => {
	describe('fetchTaskSidebarList', () => {
		it('mengecualikan siswa boyong yang masih punya nilai 0 agar jumlah siswa ternilai 26/26 bukan 28/26', async () => {
			const activeStudents = Array.from({ length: 26 }, (_, i) => ({
				id: `AKTIF-${i + 1}`,
				nama_lengkap: `Siswa ${i + 1}`,
				kelas: '8A',
				status: 'Aktif',
			}));
			const boyongStudents = [
				{ id: 'BOYONG-1', nama_lengkap: 'Boyong Satu', kelas: '8A', status: 'Boyong' },
				{ id: 'BOYONG-2', nama_lengkap: 'Boyong Dua', kelas: '8A', status: 'Keluar' },
			];
			const otherClassStudents = [{ id: 'LAIN-1', nama_lengkap: 'Lain', kelas: '8B', status: 'Aktif' }];

			const nilaiData = [
				...activeStudents.map((s) => ({ tugas_id: 'TGS-1', siswa_id: s.id, nilai: 85 })),
				...boyongStudents.map((s) => ({ tugas_id: 'TGS-1', siswa_id: s.id, nilai: 0 })),
				{ tugas_id: 'TGS-1', siswa_id: 'AKTIF-1', nilai: 90 },
			];

			const supabase = createMockSupabase({
				tugasData: [
					{
						tugas_id: 'TGS-1',
						kategori: 'UH Matematika',
						deskripsi: 'Bab 1 Aljabar',
						type: 'Formatif',
						tanggal: '2026-09-01',
						kelas: '8A',
						mapel: 'Matematika',
						guru_id: 'G1',
					},
				],
				nilaiData,
			});

			const result = await fetchTaskSidebarList(supabase, {
				kelas: '8A',
				mapel: 'Matematika',
				tahunAjar: '2026/2027',
				semester: 1,
				role: 'Admin',
				userId: 'ADM-1',
				siswaList: [...activeStudents, ...boyongStudents, ...otherClassStudents],
			});

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				tugas_id: 'TGS-1',
				judul: 'UH Matematika',
				isOnline: false,
				jumlahSiswaMengumpulkan: 26,
				totalSiswa: 26,
				belumDinilaiCount: 0,
				diBawahKkmCount: 0,
			});
		});

		it('menggunakan judul tugas online dari kolom deskripsi serta menghitung belum dinilai & di bawah KKM dinamis', async () => {
			const siswaList = [
				{ id: 'S1', nama_lengkap: 'Ani', kelas: '7A', status: 'Aktif' },
				{ id: 'S2', nama_lengkap: 'Bima', kelas: '7A', status: 'Aktif' },
				{ id: 'S3', nama_lengkap: 'Candra', kelas: '7A', status: 'Aktif' },
				{ id: 'S4', nama_lengkap: 'Boyong', kelas: '7A', status: 'Boyong' },
			];

			const supabase = createMockSupabase({
				tugasData: [
					{
						tugas_id: 'TGS-ONLINE-ABCD-7A',
						kategori: 'Formatif',
						deskripsi: 'Kuis Online Bangun Datar',
						type: 'Formatif',
						tanggal: '2026-09-10',
						kelas: '7A',
						mapel: 'Matematika',
						guru_id: 'G1',
					},
					{
						tugas_id: 'TGS-MANUAL-1',
						kategori: 'UH 1 Persamaan',
						deskripsi: 'Catatan tambahan guru',
						type: 'Sumatif',
						tanggal: '2026-09-05',
						kelas: '7A',
						mapel: 'Matematika',
						guru_id: 'G1',
					},
				],
				nilaiData: [
					{ tugas_id: 'TGS-ONLINE-ABCD-7A', siswa_id: 'S1', nilai: 80 },
					{ tugas_id: 'TGS-ONLINE-ABCD-7A', siswa_id: 'S2', nilai: 65 },
					{ tugas_id: 'TGS-ONLINE-ABCD-7A', siswa_id: 'S4', nilai: 0 },
				],
			});

			const result = await fetchTaskSidebarList(supabase, {
				kelas: '7A',
				mapel: 'Matematika',
				siswaList,
				kktpMap: { matematika_VII: 75 },
			});

			expect(result).toHaveLength(2);
			expect(result[0]).toMatchObject({
				tugas_id: 'TGS-ONLINE-ABCD-7A',
				judul: 'Kuis Online Bangun Datar',
				kategori: 'Formatif',
				isOnline: true,
				pin: 'ABCD',
				kkm: 75,
				jumlahSiswaMengumpulkan: 2,
				totalSiswa: 3,
				belumDinilaiCount: 1,
				diBawahKkmCount: 1,
			});
			expect(result[0].unscoredStudents.map((s) => s.nama_lengkap)).toEqual(['Candra']);
			expect(result[0].belowKkmStudents.map((s) => `${s.nama_lengkap}:${s.nilai}`)).toEqual(['Bima:65']);
			expect(result[1]).toMatchObject({
				tugas_id: 'TGS-MANUAL-1',
				judul: 'UH 1 Persamaan',
				isOnline: false,
				jumlahSiswaMengumpulkan: 0,
				totalSiswa: 3,
				belumDinilaiCount: 3,
				diBawahKkmCount: 0,
			});
		});
	});

	describe('syncTaskStudentGradesBatch & recalculateTaskScoresFromJumlahBenar', () => {
		it('menyimpan perubahan nilai secara batch dan melindungi siswa boyong agar tidak tersentuh/terhapus', async () => {
			const supabase = createMockSupabase({
				nilaiData: [
					{ id: 'ROW-1', siswa_id: 'S1', nama_siswa: 'Ani' },
					{ id: 'ROW-2', siswa_id: 'S2', nama_siswa: 'Bima' },
					{ id: 'ROW-BOYONG', siswa_id: 'B1', nama_siswa: 'Eks Boyong' },
				],
			});

			const res = await syncTaskStudentGradesBatch(supabase, {
				tugasId: 'TGS-1',
				entries: [
					{ siswa_id: 'S1', nama_siswa: 'Ani', nilai: 88, jumlah_benar: null, status: 'Aktif', isValid: true },
					{ siswa_id: 'S2', nama_siswa: 'Bima', nilai: null, jumlah_benar: null, status: 'Aktif', isValid: false },
					{ siswa_id: 'S3', nama_siswa: 'Candra', nilai: 76, jumlah_benar: null, status: 'Aktif', isValid: true },
					{ siswa_id: 'B1', nama_siswa: 'Eks Boyong', nilai: null, jumlah_benar: null, status: 'Boyong', isValid: false },
				],
			});

			expect(res).toEqual({ updatedCount: 1, insertedCount: 1, deletedCount: 1 });
			expect(supabase.calls.deletedIn).toEqual([{ col: 'siswa_id', vals: ['S2'] }]);
			expect(supabase.calls.upserted[0]).toMatchObject({
				opts: { onConflict: 'id' },
				payload: [{ id: 'ROW-1', tugas_id: 'TGS-1', siswa_id: 'S1', nilai: 88 }],
			});
			expect(supabase.calls.inserted[0]).toEqual([
				{ tugas_id: 'TGS-1', siswa_id: 'S3', nama_siswa: 'Candra', nilai: 76, jumlah_benar: null },
			]);
		});

		it('recalculateTaskScoresFromJumlahBenar melakukan 1 batch upsert berdasarkan primary key id', async () => {
			const supabase = createMockSupabase({
				nilaiData: [
					{ id: 'R1', tugas_id: 'TGS-1', siswa_id: 'S1', nama_siswa: 'Ani', jumlah_benar: 20 },
					{ id: 'R2', tugas_id: 'TGS-1', siswa_id: 'S2', nama_siswa: 'Bima', jumlah_benar: 0 },
				],
			});

			const count = await recalculateTaskScoresFromJumlahBenar(supabase, 'TGS-1', 25, 100, 'round');
			expect(count).toBe(2);
			expect(supabase.calls.upserted).toHaveLength(1);
			expect(supabase.calls.upserted[0].payload.map((p) => p.nilai)).toEqual([80, 0]);
		});
	});

	describe('API client wrappers & resolveClientUserContext fallback', () => {
		const originalFetch = global.fetch;

		afterEach(() => {
			global.fetch = originalFetch;
		});

		it('fetchTaskSidebarListFromApi mengambil tasks & scores via /api/nilai dan meneruskan auth', async () => {
			global.fetch = jest.fn(() =>
				Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							tasks: [
								{
									tugas_id: 'TGS-1',
									kategori: 'UH 1',
									type: 'Formatif',
									tanggal: '2026-12-01',
									kelas: 'XA',
									mapel: 'Fiqih',
									guru_id: 'UID-1',
								},
							],
							scores: [{ tugas_id: 'TGS-1', siswa_id: 'S1', nilai: 85 }],
							auth: { role: 'Guru', userId: 'UID-1' },
						}),
				})
			);

			const authCallback = jest.fn();
			const list = await fetchTaskSidebarListFromApi({
				kelas: 'XA',
				mapel: 'Fiqih',
				tahunAjar: '2026/2027',
				semester: 1,
				siswaList: [{ id: 'S1', nama_lengkap: 'Dafa winanda', kelas: 'XA', status: 'Aktif' }],
				onAuthResolved: authCallback,
			});

			expect(global.fetch).toHaveBeenCalledWith(
				expect.stringContaining('/api/nilai?mode=tasks'),
				expect.objectContaining({ method: 'GET' })
			);
			expect(authCallback).toHaveBeenCalledWith({ role: 'Guru', userId: 'UID-1' });
			expect(list).toHaveLength(1);
			expect(list[0]).toMatchObject({
				tugas_id: 'TGS-1',
				jumlahSiswaMengumpulkan: 1,
				totalSiswa: 1,
			});
		});

		it('createTugasViaApi, updateTugasViaApi, patchStudentGradeViaApi, dan fetchTaskDetailFromApi memanggil /api/nilai dan melempar error server yang jelas', async () => {
			global.fetch = jest
				.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: () => Promise.resolve({ success: true, tugasId: 'TGS-NEW' }),
				})
				.mockResolvedValueOnce({
					ok: true,
					json: () => Promise.resolve({ success: true, updatedCount: 1 }),
				})
				.mockResolvedValueOnce({
					ok: true,
					json: () => Promise.resolve({ success: true, finalScore: 92 }),
				})
				.mockResolvedValueOnce({
					ok: true,
					json: () => Promise.resolve({ header: { tugas_id: 'TGS-NEW' }, scores: [] }),
				})
				.mockResolvedValueOnce({
					ok: false,
					json: () => Promise.resolve({ error: 'Unauthorized: Sesi login tidak valid' }),
				});

			const created = await createTugasViaApi({ judul: 'UH 1', kelas: 'XA', mapel: 'Fiqih', tanggal: '2026-12-04' });
			expect(created.tugasId).toBe('TGS-NEW');
			expect(global.fetch).toHaveBeenNthCalledWith(1, '/api/nilai', expect.objectContaining({ method: 'POST' }));

			const updated = await updateTugasViaApi({ tugasId: 'TGS-NEW', judul: 'UH 1 Rev', tanggal: '2026-12-04' });
			expect(updated.updatedCount).toBe(1);
			expect(global.fetch).toHaveBeenNthCalledWith(2, '/api/nilai', expect.objectContaining({ method: 'PUT' }));

			const patched = await patchStudentGradeViaApi({ tugasId: 'TGS-NEW', siswaId: 'S1', nilai: 92 });
			expect(patched.finalScore).toBe(92);
			expect(global.fetch).toHaveBeenNthCalledWith(3, '/api/nilai', expect.objectContaining({ method: 'PATCH' }));

			const detail = await fetchTaskDetailFromApi('TGS-NEW');
			expect(detail.header.tugas_id).toBe('TGS-NEW');
			expect(global.fetch).toHaveBeenNthCalledWith(
				4,
				'/api/nilai?mode=detail&tugasId=TGS-NEW',
				expect.objectContaining({ method: 'GET' })
			);

			await expect(createTugasViaApi({ judul: 'Fail' })).rejects.toThrow('Unauthorized: Sesi login tidak valid');
		});

		it('resolveClientUserContext fallback ke /api/auth/me ketika sesi auth browser kosong', async () => {
			const supabaseExpired = {
				auth: {
					getUser: jest.fn().mockResolvedValue({ data: { user: null } }),
				},
			};
			global.fetch = jest.fn().mockResolvedValue({
				ok: true,
				json: () => Promise.resolve({ user: { id: 'UID-SRV', role: 'Guru' } }),
			});

			const ctx = await resolveClientUserContext(supabaseExpired);
			expect(ctx).toEqual({ role: 'Guru', userId: 'UID-SRV' });
			expect(global.fetch).toHaveBeenCalledWith('/api/auth/me', { cache: 'no-store' });
		});
	});
});
