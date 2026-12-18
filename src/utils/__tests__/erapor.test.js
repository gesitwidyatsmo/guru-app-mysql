import { fetchSiswaSafe, compareStudentRanking, syncEkskulFromKuantitatif } from '@/utils/erapor';
import { getDefaultNarasiEkskul } from '@/lib/eraporEkskulUtils';

function createMockSupabase(responder) {
	const calls = [];
	const mock = {
		calls,
		from(table) {
			const state = { table, selectCols: '', eqs: [], orders: [] };
			const builder = {
				select(cols) {
					state.selectCols = cols;
					return builder;
				},
				eq(col, val) {
					state.eqs.push([col, val]);
					return builder;
				},
				order(col, opts) {
					state.orders.push({ col, ...opts });
					return builder;
				},
				then(resolve, reject) {
					calls.push({ ...state });
					Promise.resolve(responder(state)).then(resolve, reject);
				},
			};
			return builder;
		},
	};
	return mock;
}

describe('fetchSiswaSafe', () => {
	test('mengembalikan data langsung saat semua kolom tersedia', async () => {
		const rows = [{ id: 's1', nis: '001', nisn: '123', nama_lengkap: 'Ahmad', nomor_absen: 1 }];
		const supabase = createMockSupabase(() => ({ data: rows, error: null }));

		const res = await fetchSiswaSafe(supabase, {
			kelasNama: 'VII.A',
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'nomor_absen'],
			orderByAbsen: true,
		});

		expect(res).toEqual({ data: rows, error: null, hasNomorAbsen: true });
		expect(supabase.calls).toHaveLength(1);
		expect(supabase.calls[0].eqs).toEqual([
			['kelas', 'VII.A'],
			['status', 'Aktif'],
		]);
		expect(supabase.calls[0].orders.map((o) => o.col)).toEqual(['nomor_absen', 'nama_lengkap']);
	});

	test('fallback saat kolom siswa.nisn tidak ada di database (SQLSTATE 42703)', async () => {
		const rows = [{ id: 's1', nis: '001', nama_lengkap: 'Ahmad' }];
		const supabase = createMockSupabase((state) => {
			if (state.selectCols.includes('nisn')) {
				return {
					data: null,
					error: { code: '42703', message: 'column siswa.nisn does not exist' },
				};
			}
			return { data: rows, error: null };
		});

		const res = await fetchSiswaSafe(supabase, {
			kelasNama: 'VII.A',
			columns: ['id', 'nis', 'nisn', 'nama_lengkap'],
		});

		expect(res).toEqual({ data: rows, error: null, hasNomorAbsen: false });
		expect(supabase.calls).toHaveLength(2);
		expect(supabase.calls[1].selectCols).toBe('id, nis, nama_lengkap');
	});

	test('progressive fallback saat nisn dan nomor_absen keduanya belum dimigrasi', async () => {
		const rows = [{ id: 's1', nis: '001', nama_lengkap: 'Ahmad', status: 'Aktif' }];
		const supabase = createMockSupabase((state) => {
			if (state.selectCols.includes('nisn')) {
				return {
					data: null,
					error: { code: '42703', message: 'column siswa.nisn does not exist' },
				};
			}
			if (state.selectCols.includes('nomor_absen')) {
				return {
					data: null,
					error: { code: '42703', message: 'column siswa.nomor_absen does not exist' },
				};
			}
			return { data: rows, error: null };
		});

		const res = await fetchSiswaSafe(supabase, {
			kelasNama: 'VII.A',
			status: null,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap', 'status', 'nomor_absen'],
			orderByAbsen: true,
		});

		expect(res).toEqual({ data: rows, error: null, hasNomorAbsen: false });
		expect(supabase.calls).toHaveLength(3);
		expect(supabase.calls[2].selectCols).toBe('id, nis, nama_lengkap, status');
		expect(supabase.calls[2].eqs).toEqual([['kelas', 'VII.A']]);
		expect(supabase.calls[2].orders.map((o) => o.col)).toEqual(['nama_lengkap']);
	});

	test('meneruskan error non-42703 tanpa retry sia-sia', async () => {
		const dbErr = { code: '42501', message: 'permission denied for table siswa' };
		const supabase = createMockSupabase(() => ({ data: null, error: dbErr }));

		const res = await fetchSiswaSafe(supabase, {
			kelasNama: 'VII.A',
			columns: ['id', 'nis', 'nisn', 'nama_lengkap'],
		});

		expect(res.data).toBeNull();
		expect(res.error).toEqual(dbErr);
		expect(supabase.calls).toHaveLength(1);
	});
});

describe('compareStudentRanking', () => {
	test('mengurutkan siswa berdasarkan rata_rata tertinggi, lalu total_nilai, lalu abjad nama', () => {
		const list = [
			{ nama_lengkap: 'Zaki', rata_rata: 88.5, total_nilai: 885 },
			{ nama_lengkap: 'Budi', rata_rata: 90.0, total_nilai: 810 },
			{ nama_lengkap: 'Andi', rata_rata: 88.5, total_nilai: 885 },
			{ nama_lengkap: 'Citra', rata_rata: 88.5, total_nilai: 900 },
		];

		const sorted = [...list].sort(compareStudentRanking);
		expect(sorted.map((s) => s.nama_lengkap)).toEqual(['Budi', 'Citra', 'Andi', 'Zaki']);
	});
});

describe('syncEkskulFromKuantitatif', () => {
	function buildEkskulSyncMock(existingRows = []) {
		const updates = [];
		const mockSupa = {
			callsUpdates: updates,
			from(table) {
				if (table === 'mapel') {
					return {
						select: () => ({
							eq: () => ({
								maybeSingle: async () => ({
									data: { id: 'MP-ASW', mapel: 'ASWAJA', nama_resmi: 'Aswaja & Ke-NU-an', kelompok: 'Ekskul' },
								}),
							}),
						}),
					};
				}
				if (table === 'rapor_ekstrakurikuler') {
					return {
						select: () => ({
							in: () => ({
								eq: () => ({
									eq: async () => ({ data: existingRows }),
								}),
							}),
						}),
						update(payload) {
							return {
								eq: async (col, val) => {
									updates.push({ col, val, payload });
									return { error: null };
								},
							};
						},
						insert: async () => ({ error: null }),
					};
				}
				return {};
			},
		};
		return mockSupa;
	}

	test('tidak mewarisi narasi lama saat predikat berubah dan g.deskripsi kosong', async () => {
		const mockSupa = buildEkskulSyncMock([
			{
				id: 'eks-1',
				siswa_id: 's1',
				nama_ekskul: 'Ke-NU-an / Aswaja',
				predikat: 'Sangat Baik',
				keterangan: getDefaultNarasiEkskul('MP-ASW', 'Sangat Baik'),
			},
		]);

		await syncEkskulFromKuantitatif(mockSupa, {
			kelasId: 'k1',
			mapelId: 'MP-ASW',
			semester: 1,
			tahunAjaran: '2026/2027',
			grades: [{ siswa_id: 's1', nilai_akhir: 72, deskripsi: '' }],
		});

		expect(mockSupa.callsUpdates).toHaveLength(1);
		expect(mockSupa.callsUpdates[0].payload.predikat).toBe('Cukup');
		expect(mockSupa.callsUpdates[0].payload.keterangan).toBe(getDefaultNarasiEkskul('MP-ASW', 'Cukup'));
	});

	test('tetap mempertahankan keterangan existing apabila predikat sama dan g.deskripsi kosong', async () => {
		const mockSupa = buildEkskulSyncMock([
			{
				id: 'eks-1',
				siswa_id: 's1',
				nama_ekskul: 'Ke-NU-an / Aswaja',
				predikat: 'Sangat Baik',
				keterangan: 'Narasi khusus wali/guru yang sudah disesuaikan',
			},
		]);

		await syncEkskulFromKuantitatif(mockSupa, {
			kelasId: 'k1',
			mapelId: 'MP-ASW',
			semester: 1,
			tahunAjaran: '2026/2027',
			grades: [{ siswa_id: 's1', nilai_akhir: 95, deskripsi: '' }],
		});

		expect(mockSupa.callsUpdates).toHaveLength(1);
		expect(mockSupa.callsUpdates[0].payload.predikat).toBe('Sangat Baik');
		expect(mockSupa.callsUpdates[0].payload.keterangan).toBe('Narasi khusus wali/guru yang sudah disesuaikan');
	});
});
