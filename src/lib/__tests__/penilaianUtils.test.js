import {
	isValidScore,
	parseNumericScore,
	calcNilaiFromBenar,
	isNonAcademicTask,
	isOnlineTaskId,
	getTaskDisplayTitle,
	getActiveGradedStudentIds,
	getActiveGradedScoreRows,
	extractOnlineTaskPin,
	getStandardCategoryLabel,
	buildKktpLookup,
	resolveTaskKkm,
	buildTaskCompletionSummary,
	classifyTaskCategory,
	buildCategorizedAssignments,
	buildTaskScoreLookup,
	calculateCategoryAverage,
	calculateFinalWeightedScore,
	calculateLinearConversion,
	calculateStudentGradesList,
} from '../penilaianUtils';

describe('penilaianUtils', () => {
	describe('isValidScore & parseNumericScore', () => {
		it('mengakui angka 0 dan string "0" sebagai nilai yang sah', () => {
			expect(isValidScore(0)).toBe(true);
			expect(isValidScore('0')).toBe(true);
			expect(isValidScore(0.0)).toBe(true);
			expect(parseNumericScore(0)).toBe(0);
			expect(parseNumericScore('0')).toBe(0);
		});

		it('menolak null, undefined, string kosong, dan NaN', () => {
			expect(isValidScore(null)).toBe(false);
			expect(isValidScore(undefined)).toBe(false);
			expect(isValidScore('')).toBe(false);
			expect(isValidScore('   ')).toBe(false);
			expect(isValidScore('abc')).toBe(false);
			expect(parseNumericScore('')).toBeNull();
			expect(parseNumericScore(null)).toBeNull();
		});
	});

	describe('calcNilaiFromBenar', () => {
		it('mengembalikan 0 ketika jumlah benar = 0 dan membatasi skala maksimal 1..100', () => {
			expect(calcNilaiFromBenar(0, 25, 100, 'decimal_1')).toBe(0);
			expect(calcNilaiFromBenar(20, 25, 100, 'decimal_1')).toBe(80);
			expect(calcNilaiFromBenar(25, 25, 150, 'round')).toBe(100);
			expect(calcNilaiFromBenar(25, 25, 80, 'round')).toBe(80);
			expect(calcNilaiFromBenar('', 25, 100, 'decimal_1')).toBe('');
		});
	});

	describe('isNonAcademicTask & classifyTaskCategory', () => {
		it('memfilter tugas online kategori Sikap/Spiritual sebagai non-akademik', () => {
			expect(isNonAcademicTask({ tugas_id: 'TGS-ONLINE-ABC-7A', kategori: 'Sikap', type: 'Tugas Online' })).toBe(true);
			expect(isNonAcademicTask({ tugas_id: 'TGS-ONLINE-ABC-7A', kategori: 'Spiritual', type: 'Tugas Online' })).toBe(true);
			expect(isNonAcademicTask({ tugas_id: 'TGS-ONLINE-ABC-7A', kategori: 'Pengetahuan', type: 'Sumatif' })).toBe(false);
			expect(isNonAcademicTask({ tugas_id: 'TGS-123', kategori: 'UH 1', type: 'Formatif' })).toBe(false);
		});

		it('mengklasifikasikan tipe dan fallback judul dengan akurat tanpa false-positive kata "pas"', () => {
			expect(classifyTaskCategory({ type: 'SAS', kategori: 'Pengetahuan' })).toBe('uas');
			expect(classifyTaskCategory({ type: 'Sumatif', kategori: 'Bab 1' })).toBe('sumatif');
			expect(classifyTaskCategory({ type: 'Tugas Kelompok', kategori: 'Diskusi' })).toBe('harian');
			expect(classifyTaskCategory({ type: 'Tugas Online', kategori: 'Pengetahuan', deskripsi: 'Sumatif Tengah Semester' })).toBe('sumatif');
			expect(classifyTaskCategory({ type: '', kategori: 'Kapasitas Kalor' })).toBe('harian');
			expect(classifyTaskCategory({ type: '', kategori: 'PAS Ganjil' })).toBe('uas');
		});
	});

	describe('Aturan Dua Tingkat (buildCategorizedAssignments, Tingkat 1, & Tingkat 2)', () => {
		it('Tingkat 1: tugas formatif kosong dihitung 0 dengan pembagi total tugas kelas (100+90+0)/3 = 63.33', () => {
			const tugasList = [
				{ tugas_id: 'T1', kategori: 'UH 1', type: 'Formatif', tanggal: '2026-08-01' },
				{ tugas_id: 'T2', kategori: 'UH 2', type: 'Formatif', tanggal: '2026-08-08' },
				{ tugas_id: 'T3', kategori: 'Tugas Online Bab 3', type: 'Formatif', tanggal: '2026-08-15' },
			];
			const scoresList = [
				{ tugas_id: 'T1', siswa_id: 'S1', nilai: 90 },
				{ tugas_id: 'T2', siswa_id: 'S1', nilai: 90 },
				{ tugas_id: 'T3', siswa_id: 'S1', nilai: 85 },
				{ tugas_id: 'T1', siswa_id: 'S2', nilai: 100 },
				{ tugas_id: 'T2', siswa_id: 'S2', nilai: 90 },
				// S2 tidak mengerjakan T3 (kosong / null)
			];

			const assignments = buildCategorizedAssignments(tugasList, scoresList, {
				activeStudentIds: ['S1', 'S2'],
			});

			expect(assignments.harian).toHaveLength(3);
			expect(assignments.incompleteTasks).toHaveLength(1);
			expect(assignments.incompleteTasks[0]).toMatchObject({
				tugas_id: 'T3',
				filledCount: 1,
				totalStudents: 2,
				missingCount: 1,
			});

			const avgRajin = calculateCategoryAverage(assignments.harian, 'S1');
			const avgBolos = calculateCategoryAverage(assignments.harian, 'S2');
			expect(avgRajin).toBeCloseTo(88.33, 2);
			expect(avgBolos).toBeCloseTo(63.33, 2);

			// Mode preview opsional (hanya tugas terisi)
			expect(calculateCategoryAverage(assignments.harian, 'S2', { countMissingAsZero: false })).toBe(95);
		});

		it('Tingkat 1: jika semua siswa pada suatu tugas belum mengumpulkan atau tugas baru 10/30, tugas tetap masuk pembagi', () => {
			const tugasList = [
				{ tugas_id: 'T1', kategori: 'UH 1', type: 'Formatif', tanggal: '2026-08-01' },
				{ tugas_id: 'T2', kategori: 'UH 2', type: 'Formatif', tanggal: '2026-08-08' },
			];
			const scoresList = [
				{ tugas_id: 'T1', siswa_id: 'S1', nilai: 80 },
				// T2 belum punya 1 baris nilai pun di nilai_siswa
			];

			const assignments = buildCategorizedAssignments(tugasList, scoresList);
			expect(assignments.harian).toHaveLength(2);
			expect(calculateCategoryAverage(assignments.harian, 'S1')).toBe(40);
		});

		it('Tingkat 1 + 2: nilai eksplisit 0 pada tugas wajib ikut dihitung dan tidak hilang', () => {
			const tugasList = [
				{ tugas_id: 'T1', kategori: 'UH 1', type: 'Formatif', tanggal: '2026-08-01' },
				{ tugas_id: 'T2', kategori: 'UTS', type: 'Sumatif', tanggal: '2026-09-01' },
			];
			const scoresList = [
				{ tugas_id: 'T1', siswa_id: 'S1', nilai: 0 },
				{ tugas_id: 'T2', siswa_id: 'S1', nilai: 80 },
			];

			const assignments = buildCategorizedAssignments(tugasList, scoresList);
			const result = calculateStudentGradesList({
				siswaList: [{ siswa_id: 'S1', nama_lengkap: 'Ahmad' }],
				assignments,
				bobot: { harian: 50, sumatif: 25, uas: 25 },
				calcMethod: 'persentase',
			});

			// Kelas punya Formatif (0) & Sumatif (80), tidak ada SAS -> normalisasi ke 50+25=75: (0*50 + 80*25)/75 = 26.67
			expect(result[0].harian).toBe(0);
			expect(result[0].sumatif).toBe(80);
			expect(result[0].uas).toBeNull();
			expect(result[0].finalOrig).toBeCloseTo(26.67, 2);
		});

		it('Tingkat 2: membedakan bolos Sumatif (kena 0 & bobot penuh) vs kelas memang tidak ada Sumatif (bobot dinormalisasi)', () => {
			// Skenario A: Kelas mengadakan Formatif, Sumatif, dan SAS; S1 bolos Sumatif
			const bobot = { harian: 50, sumatif: 25, uas: 25 };
			const tugasLengkap = [
				{ tugas_id: 'F1', kategori: 'Tugas 1', type: 'Formatif' },
				{ tugas_id: 'S1', kategori: 'PTS', type: 'Sumatif' },
				{ tugas_id: 'U1', kategori: 'SAS', type: 'SAS' },
			];
			const skorBolosSumatif = [
				{ tugas_id: 'F1', siswa_id: 'A', nilai: 80 },
				// A tidak ikut Sumatif (kosong -> Tingkat 1 memberi 0)
				{ tugas_id: 'U1', siswa_id: 'A', nilai: 80 },
			];
			const assignLengkap = buildCategorizedAssignments(tugasLengkap, skorBolosSumatif);
			const hasilBolos = calculateStudentGradesList({
				siswaList: [{ siswa_id: 'A' }],
				assignments: assignLengkap,
				bobot,
			});
			// 80*50% + 0*25% + 80*25% = 60
			expect(hasilBolos[0].sumatif).toBe(0);
			expect(hasilBolos[0].finalOrig).toBe(60);

			// Skenario B: Kelas TIDAK mengadakan Sumatif sama sekali (hanya Formatif & SAS)
			const tugasTanpaSumatif = [
				{ tugas_id: 'F1', kategori: 'Tugas 1', type: 'Formatif' },
				{ tugas_id: 'U1', kategori: 'SAS', type: 'SAS' },
			];
			const skorTanpaSumatif = [
				{ tugas_id: 'F1', siswa_id: 'A', nilai: 100 },
				{ tugas_id: 'U1', siswa_id: 'A', nilai: 80 },
			];
			const assignTanpaSumatif = buildCategorizedAssignments(tugasTanpaSumatif, skorTanpaSumatif);
			const hasilTanpaSumatif = calculateStudentGradesList({
				siswaList: [{ siswa_id: 'A' }],
				assignments: assignTanpaSumatif,
				bobot,
			});
			// Normalisasi ke bobot aktif 50+25=75: (100*50 + 80*25)/75 = 93.33
			expect(hasilTanpaSumatif[0].sumatif).toBeNull();
			expect(hasilTanpaSumatif[0].finalOrig).toBeCloseTo(93.33, 2);
		});

		it('calculateFinalWeightedScore mode sederhana menghitung rata-rata komponen terisi saja', () => {
			expect(calculateFinalWeightedScore({ harian: 80, sumatif: null, uas: 90, calcMethod: 'sederhana' })).toBe(85);
			expect(calculateFinalWeightedScore({ harian: 0, sumatif: 80, uas: null, calcMethod: 'sederhana' })).toBe(40);
		});

		it('calculateLinearConversion menjaga nilai dalam rentang 0..100 dan aman saat ncMax === ncMin', () => {
			expect(calculateLinearConversion(50, { useConversion: true, ncMin: 50, ncMax: 90, nhMin: 75, nhMax: 95 })).toBe(75);
			expect(calculateLinearConversion(90, { useConversion: true, ncMin: 50, ncMax: 90, nhMin: 75, nhMax: 95 })).toBe(95);
			expect(calculateLinearConversion(82, { useConversion: true, ncMin: 80, ncMax: 80, nhMin: 75, nhMax: 95 })).toBe(82);
			expect(calculateLinearConversion(120, { useConversion: true, ncMin: 50, ncMax: 100, nhMin: 75, nhMax: 110 })).toBe(100);
		});
	});

	describe('buildTaskScoreLookup', () => {
		it('memetakan skor per tugas dan siswa dalam O(1) termasuk nilai 0 dan mengabaikan null', () => {
			const assign = buildCategorizedAssignments(
				[
					{ tugas_id: 'T1', kategori: 'Tugas 1', type: 'Formatif' },
					{ tugas_id: 'T2', kategori: 'Tugas 2', type: 'Formatif' },
				],
				[
					{ tugas_id: 'T1', siswa_id: 'S1', nilai: 0 },
					{ tugas_id: 'T1', siswa_id: 'S2', nilai: '88' },
					{ tugas_id: 'T1', siswa_id: 'S3', nilai: '' },
				]
			);

			const lookup = buildTaskScoreLookup(assign.all);
			expect(lookup.get('T1').get('S1')).toBe(0);
			expect(lookup.get('T1').get('S2')).toBe(88);
			expect(lookup.get('T1').has('S3')).toBe(false);
			expect(lookup.get('T2').size).toBe(0);
		});
	});

	describe('isOnlineTaskId, getTaskDisplayTitle & getActiveGradedScoreRows', () => {
		it('mengambil judul tugas online dari kolom deskripsi dan judul reguler dari kategori', () => {
			expect(isOnlineTaskId('TGS-ONLINE-XYZ-7A')).toBe(true);
			expect(isOnlineTaskId('TGS-12345')).toBe(false);

			expect(
				getTaskDisplayTitle({
					tugas_id: 'TGS-ONLINE-XYZ-7A',
					kategori: 'Formatif',
					deskripsi: 'Evaluasi Harian Bab 2',
				})
			).toBe('Evaluasi Harian Bab 2');

			expect(
				getTaskDisplayTitle({
					tugas_id: 'TGS-ONLINE-XYZ-7A',
					kategori: 'Sumatif',
					deskripsi: '',
				})
			).toBe('Sumatif');

			expect(
				getTaskDisplayTitle({
					tugas_id: 'TGS-99',
					kategori: 'UH 1 Aljabar',
					deskripsi: 'Catatan remedial',
				})
			).toBe('UH 1 Aljabar');
		});

		it('mengecualikan siswa boyong (meski bernilai 0) dan duplikat dalam getActiveGradedStudentIds / getActiveGradedScoreRows', () => {
			const activeIds = Array.from({ length: 26 }, (_, i) => `S-${i + 1}`);
			const scores = [
				...activeIds.map((id) => ({ siswa_id: id, nilai: 80 })),
				{ siswa_id: 'S-1', nilai: 90 }, // duplikat siswa aktif
				{ siswa_id: 'BOYONG-1', nilai: 0 }, // paksa simpan 0 sebelum pindah
				{ siswa_id: 'BOYONG-2', nilai: 0 },
				{ siswa_id: 'S-2', nilai: '' }, // duplikat kosong diabaikan
			];

			const gradedSet = getActiveGradedStudentIds(scores, activeIds);
			const activeRows = getActiveGradedScoreRows(scores, activeIds);

			expect(gradedSet.size).toBe(26);
			expect(activeRows).toHaveLength(26);
		});
	});

	describe('extractOnlineTaskPin, getStandardCategoryLabel, resolveTaskKkm & buildTaskCompletionSummary', () => {
		it('mengekstrak PIN tugas online termasuk kelas yang mengandung tanda hubung dan menstandarkan label kategori', () => {
			expect(extractOnlineTaskPin('TGS-ONLINE-ab12cd-VII-A')).toBe('AB12CD');
			expect(extractOnlineTaskPin('TGS-MANUAL-1')).toBeNull();

			expect(getStandardCategoryLabel({ type: 'Tugas Kelompok', kategori: 'UH 1' })).toBe('Formatif');
			expect(getStandardCategoryLabel({ type: 'Sumatif', kategori: 'Bab 2' })).toBe('Sumatif');
			expect(getStandardCategoryLabel({ type: 'SAS', kategori: 'SAS' })).toBe('SAS');
		});

		it('meresolusi KKM/KKTP dinamis per mapel & tingkat dengan fallback standar sekolah', () => {
			const kktpList = [
				{ mapel_id: 'MP-MTK', tingkat_kelas: 'VIII', nilai_kktp: 78, mapel: { id: 'MP-MTK', mapel: 'Matematika' } },
			];
			const lookup = buildKktpLookup(kktpList);
			expect(resolveTaskKkm({ kelas: 'VIII.A', mapel: 'Matematika', kktpMap: lookup })).toBe(78);
			expect(resolveTaskKkm({ kelas: 'VII.B', mapel: 'Matematika', kktpMap: lookup })).toBe(70);
			expect(resolveTaskKkm({ kelas: 'IX.A', mapel: 'IPA', kktpList })).toBe(75);
		});

		it('buildTaskCompletionSummary mengelompokkan siswa aktif belum dinilai dan di bawah KKM dengan mengecualikan siswa boyong', () => {
			const activeStudents = [
				{ id: 'S1', nama_lengkap: 'Ahmad', nis: '101', status: 'Aktif' },
				{ id: 'S2', nama_lengkap: 'Budi', nis: '102', status: 'Aktif' },
				{ id: 'S3', nama_lengkap: 'Citra', nis: '103', status: 'Aktif' },
				{ id: 'S4', nama_lengkap: 'Dina', nis: '104', status: 'Aktif' },
				{ id: 'B1', nama_lengkap: 'Eks Boyong', nis: '199', status: 'Boyong' },
			];
			const scores = [
				{ siswa_id: 'S1', nilai: 85 },
				{ siswa_id: 'S2', nilai: 65 },
				{ siswa_id: 'S3', nilai: 0 }, // 0 tetap dihitung ternilai dan di bawah KKM
				{ siswa_id: 'B1', nilai: 0 }, // boyong tidak boleh ikut masuk
			];

			const summary = buildTaskCompletionSummary({ activeStudents, scores, kkm: 75 });
			expect(summary.activeTotal).toBe(4);
			expect(summary.gradedCount).toBe(3);
			expect(summary.unscoredCount).toBe(1);
			expect(summary.belowKkmCount).toBe(2);
			expect(summary.unscoredStudents.map((s) => s.nama_lengkap)).toEqual(['Dina']);
			expect(summary.belowKkmStudents.map((s) => `${s.nama_lengkap}:${s.nilai}`)).toEqual(['Citra:0', 'Budi:65']);

			// Mendukung format state map form `{ [siswaId]: nilai }`
			const summaryFromMap = buildTaskCompletionSummary({
				activeStudents,
				scores: { S1: '90', S2: '72', S3: '', S4: '75' },
				kkm: 75,
			});
			expect(summaryFromMap.gradedCount).toBe(3);
			expect(summaryFromMap.unscoredStudents.map((s) => s.id)).toEqual(['S3']);
			expect(summaryFromMap.belowKkmStudents.map((s) => s.id)).toEqual(['S2']);
		});
	});
});
