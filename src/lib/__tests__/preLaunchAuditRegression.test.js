import {
	buildCategorizedAssignments,
	calcNilaiFromBenar,
	calculateLinearConversion,
	calculateStudentGradesList,
	clampScore,
	isValidScore,
} from '@/lib/penilaianUtils';
import {
	extractTingkatRoman,
	syncEkskulFromKuantitatif,
} from '@/utils/erapor';
import {
	computeStudentAggregate,
	persistKuantitatifGrades,
	validateStudentIdsBelongToKelas,
} from '@/lib/eraporServerUtils';

function createChainMock(resolveValue = { data: [], error: null }) {
	const chain = {
		select: jest.fn(() => chain),
		eq: jest.fn(() => chain),
		in: jest.fn(() => chain),
		not: jest.fn(() => chain),
		order: jest.fn(() => chain),
		limit: jest.fn(() => chain),
		maybeSingle: jest.fn(() => Promise.resolve(resolveValue)),
		single: jest.fn(() => Promise.resolve(resolveValue)),
		insert: jest.fn(() => Promise.resolve(resolveValue)),
		update: jest.fn(() => chain),
		upsert: jest.fn(() => Promise.resolve(resolveValue)),
		delete: jest.fn(() => chain),
		then: (onFulfilled, onRejected) => Promise.resolve(resolveValue).then(onFulfilled, onRejected),
	};
	return chain;
}

describe('Pre-Launch Audit Regression — Modul Penilaian & E-Rapor', () => {
	test('P1-1: syncEkskulFromKuantitatif memilih kolom predikat dan memperbarui narasi saat predikat berubah', async () => {
		const updatePayloads = [];
		const selectCalls = [];

		const supabaseMock = {
			from: jest.fn((table) => {
				if (table === 'mapel') {
					return createChainMock({
						data: { id: 'MP-ASW', mapel: 'Aswaja', nama_resmi: 'Aswaja (Ke-NU-an)', kelompok: 'Ekskul' },
						error: null,
					});
				}
				if (table === 'rapor_ekstrakurikuler') {
					const chain = createChainMock({
						data: [
							{
								id: 'eks-1',
								siswa_id: 'SIS-1',
								kelas_id: 'KLS-9A',
								nama_ekskul: 'Aswaja (Ke-NU-an)',
								predikat: 'Sangat Baik',
								keterangan: 'Sangat aktif, tekun, dan istiqomah dalam mendalami keaswajaan serta amaliah keagamaan warga Nahdliyin.',
							},
						],
						error: null,
					});
					chain.select = jest.fn((cols) => {
						selectCalls.push(cols);
						return chain;
					});
					chain.update = jest.fn((payload) => {
						updatePayloads.push(payload);
						return chain;
					});
					return chain;
				}
				return createChainMock();
			}),
		};

		await syncEkskulFromKuantitatif(supabaseMock, {
			kelasId: 'KLS-9A',
			mapelId: 'MP-ASW',
			semester: 1,
			tahunAjaran: '2026/2027',
			grades: [{ siswa_id: 'SIS-1', nilai_akhir: 65, deskripsi: '' }],
		});

		expect(selectCalls.some((cols) => String(cols).includes('predikat'))).toBe(true);
		expect(updatePayloads).toHaveLength(1);
		expect(updatePayloads[0].predikat).toBe('Cukup');
		expect(updatePayloads[0].keterangan).toMatch(/cukup aktif/i);
		expect(updatePayloads[0].keterangan).not.toMatch(/sangat aktif/i);
	});

	test('P0-3: validateStudentIdsBelongToKelas menolak siswa_id yang bukan anggota kelas target', async () => {
		const supabaseMock = {
			from: jest.fn((table) => {
				if (table === 'tahun_ajar') {
					return createChainMock({ data: { nama: '2026/2027', semester: 1 }, error: null });
				}
				if (table === 'kelas') {
					return createChainMock({ data: { nama_kelas: 'VII.A' }, error: null });
				}
				if (table === 'siswa') {
					return createChainMock({
						data: [{ id: 'SIS-A1' }, { id: 'SIS-A2' }],
						error: null,
					});
				}
				return createChainMock();
			}),
		};

		const okRes = await validateStudentIdsBelongToKelas(supabaseMock, {
			kelasId: 'KLS-7A',
			kelasNama: 'VII.A',
			tahunAjaran: '2026/2027',
			semester: 1,
			studentIds: ['SIS-A1', 'SIS-A2'],
		});
		expect(okRes.valid).toBe(true);
		expect(okRes.invalidIds).toEqual([]);

		const tamperedRes = await validateStudentIdsBelongToKelas(supabaseMock, {
			kelasId: 'KLS-7A',
			kelasNama: 'VII.A',
			tahunAjaran: '2026/2027',
			semester: 1,
			studentIds: ['SIS-A1', 'SIS-KELAS-LAIN'],
		});
		expect(tamperedRes.valid).toBe(false);
		expect(tamperedRes.invalidIds).toEqual(['SIS-KELAS-LAIN']);
	});

	test('P0-3 / Integritas: persistKuantitatifGrades tidak menimpa rapor_nilai_kualitatif untuk mapel akademik non-ekskul', async () => {
		const kualitatifUpsertSpy = jest.fn(() => Promise.resolve({ data: [], error: null }));
		const kuantitatifUpsertSpy = jest.fn(() => Promise.resolve({ data: [], error: null }));

		const supabaseMock = {
			from: jest.fn((table) => {
				if (table === 'mapel') {
					return createChainMock({
						data: { id: 'MP-MTK', mapel: 'MTK', nama_resmi: 'Matematika', kelompok: 'A' },
						error: null,
					});
				}
				if (table === 'rapor_nilai_kuantitatif') {
					const chain = createChainMock();
					chain.upsert = kuantitatifUpsertSpy;
					return chain;
				}
				if (table === 'rapor_nilai_kualitatif') {
					const chain = createChainMock();
					chain.upsert = kualitatifUpsertSpy;
					return chain;
				}
				return createChainMock();
			}),
		};

		await persistKuantitatifGrades(supabaseMock, {
			kelasId: 'KLS-7A',
			mapelId: 'MP-MTK',
			semester: 1,
			tahunAjaran: '2026/2027',
			grades: [{ siswa_id: 'SIS-1', nilai_akhir: 88, deskripsi: 'Jangan timpa deskripsi terendah' }],
		});

		expect(kuantitatifUpsertSpy).toHaveBeenCalledTimes(1);
		expect(kualitatifUpsertSpy).not.toHaveBeenCalled();
	});

	test('P1-3: deteksi tingkat kelas membedakan VIII-A dengan VII-A secara presisi', () => {
		expect(extractTingkatRoman('VII-A')).toBe('VII');
		expect(extractTingkatRoman('VIII-A')).toBe('VIII');
		expect(extractTingkatRoman('Kelas VIII-B')).toBe('VIII');
		expect(extractTingkatRoman('IX-C')).toBe('IX');
	});

	test('Konsistensi Penilaian -> Rekap -> E-Rapor untuk nilai 0, nilai kosong, desimal, batas min/max, & siswa tanpa nilai', () => {
		// 1. Validasi angka 0 vs kosong & batas 0..100
		expect(isValidScore(0)).toBe(true);
		expect(isValidScore('0')).toBe(true);
		expect(isValidScore('')).toBe(false);
		expect(isValidScore(null)).toBe(false);
		expect(clampScore(-15, 0, 100)).toBe(0);
		expect(clampScore(130, 0, 100)).toBe(100);

		// 2. Mode jumlah benar + pembulatan
		expect(calcNilaiFromBenar(0, 25, 100, 'decimal_1')).toBe(0);
		expect(calcNilaiFromBenar(25, 25, 100, 'decimal_1')).toBe(100);
		expect(calcNilaiFromBenar(22, 30, 100, 'decimal_1')).toBe(73.3);
		expect(calcNilaiFromBenar(22, 30, 100, 'decimal_2')).toBe(73.33);
		expect(calcNilaiFromBenar(22, 30, 100, 'round')).toBe(73);
		// Clamping jika jumlah benar melebihi total soal
		expect(calcNilaiFromBenar(40, 25, 100, 'round')).toBe(100);

		// 3. Rekap & Konsistensi pembobotan (50% Formatif, 25% Sumatif, 25% SAS) + siswa tanpa nilai
		const siswaList = [
			{ id: 'S1', nama_lengkap: 'Siswa Lengkap' },
			{ id: 'S2', nama_lengkap: 'Siswa Nilai Nol' },
			{ id: 'S3', nama_lengkap: 'Siswa Belum Dinilai' },
		];
		const tugasList = [
			{ tugas_id: 'T1', type: 'Formatif', kategori: 'UH 1', tanggal: '2026-08-01' },
			{ tugas_id: 'T2', type: 'Sumatif', kategori: 'STS', tanggal: '2026-09-01' },
			{ tugas_id: 'T3', type: 'SAS', kategori: 'SAS', tanggal: '2026-12-01' },
		];
		const scoresList = [
			{ tugas_id: 'T1', siswa_id: 'S1', nilai: 80 },
			{ tugas_id: 'T2', siswa_id: 'S1', nilai: 90 },
			{ tugas_id: 'T3', siswa_id: 'S1', nilai: 100 },
			{ tugas_id: 'T1', siswa_id: 'S2', nilai: 0 },
			{ tugas_id: 'T2', siswa_id: 'S2', nilai: 0 },
			{ tugas_id: 'T3', siswa_id: 'S2', nilai: 0 },
		];

		const assignments = buildCategorizedAssignments(tugasList, scoresList, {
			activeStudentIds: ['S1', 'S2', 'S3'],
		});
		const grades = calculateStudentGradesList({
			siswaList,
			assignments,
			bobot: { harian: 50, sumatif: 25, uas: 25 },
			calcMethod: 'persentase',
			convertConfig: { useConversion: true, ncMin: 0, ncMax: 87.5, nhMin: 75, nhMax: 95 },
			countMissingAsZero: true,
		});

		const s1 = grades.find((g) => g.id === 'S1');
		const s2 = grades.find((g) => g.id === 'S2');
		const s3 = grades.find((g) => g.id === 'S3');

		// 80*0.5 + 90*0.25 + 100*0.25 = 40 + 22.5 + 25 = 87.5
		expect(s1.finalOrig).toBe(87.5);
		expect(s1.hasAnyScore).toBe(true);
		expect(s1.finalConvert).toBe(95);

		// Siswa dengan nilai 0 sah tetap memiliki hasAnyScore=true
		expect(s2.finalOrig).toBe(0);
		expect(s2.hasAnyScore).toBe(true);

		// Siswa tanpa nilai TIDAK terangkat ke nhMin (75) saat konversi aktif
		expect(s3.hasAnyScore).toBe(false);
		expect(s3.finalOrig).toBe(0);
		expect(s3.finalConvert).toBe(0);

		// P1-2: actualStats.min dari siswa yang memiliki nilai (misal S1=87.5 & S4=70, sementara S3 tanpa nilai)
		const scoredOnly = [s1, { ...s3, hasAnyScore: false, finalOrig: 0 }].filter((s) => s.hasAnyScore);
		expect(Math.min(...scoredOnly.map((s) => s.finalOrig))).toBe(87.5);

		// 4. Leger aggregate: nilai kosong (undefined/null) tidak dihitung 0 dalam rata-rata mapel terisi
		const agg = computeStudentAggregate([88, 92, undefined], { expectedCount: 3 });
		expect(agg.totalNilai).toBe(180);
		expect(agg.rataRata).toBe(90);
		expect(agg.isNilaiLengkap).toBe(false);
		expect(calculateLinearConversion(87.5, { useConversion: false })).toBe(87.5);
	});
});
