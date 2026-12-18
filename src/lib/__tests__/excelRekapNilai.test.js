import { buildRekapNilaiWorkbook } from '@/lib/excelRekapNilai';

describe('buildRekapNilaiWorkbook', () => {
	const sampleStudents = [
		{
			siswa_id: 's1',
			nama_lengkap: 'Ahmad Fauzi',
			nis: '1001',
			harian: 85.4,
			sumatif: 80,
			uas: 88,
			poinPositif: 3,
			poinNegatif: 0,
			finalOrig: 87,
			finalConvert: 90,
			rapor_nilai_kuantitatif: 90,
		},
		{
			siswa_id: 's2',
			nama_lengkap: 'Budi Santoso',
			nis: '1002',
			harian: 65,
			sumatif: 70,
			uas: 68,
			poinPositif: 0,
			poinNegatif: 2,
			finalOrig: 66,
			finalConvert: 78,
			rapor_nilai_kuantitatif: null,
		},
	];

	const categoryColumnsMeta = [
		{ kind: 'task', catKey: 'harian', catTitle: 'Formatif', taskId: 't1', header: 'Latihan 1', width: 16 },
		{ kind: 'avg', catKey: 'harian', catTitle: 'Formatif', key: 'harian', header: 'Formatif (Harian)', width: 18 },
		{ kind: 'avg', catKey: 'sumatif', catTitle: 'Sumatif', key: 'sumatif', header: 'Sumatif (Bab/STS)', width: 18 },
		{ kind: 'avg', catKey: 'uas', catTitle: 'SAS', key: 'uas', header: 'SAS (Akhir Semester)', width: 18 },
	];

	const taskScoreLookup = new Map([
		['t1', new Map([['s1', 86]])],
	]);

	it('builds styled Rekap Nilai and Info Konversi sheets with conversion enabled', () => {
		const wb = buildRekapNilaiWorkbook({
			studentGrades: sampleStudents,
			categoryColumnsMeta,
			taskScoreLookup,
			countMissingAsZero: true,
			customConverts: { s2: 80 },
			convertConfig: {
				useConversion: true,
				method: 'linear',
				targetMin: 75,
				targetMax: 95,
			},
			calcMethod: 'persentase',
			bobot: { harian: 50, sumatif: 25, uas: 25 },
			kkm: 75,
			namaKelas: 'VII A',
			namaMapel: 'Matematika',
			semester: 1,
			tahunAjaran: '2026/2027',
		});

		expect(wb.SheetNames).toEqual(['Rekap Nilai', 'Info Konversi']);

		const ws = wb.Sheets['Rekap Nilai'];
		expect(ws['A1'].v).toBe('REKAPITULASI & KONVERSI NILAI AKHIR E-RAPOR');
		expect(ws['A1'].s.fill.fgColor.rgb).toBe('0F172A');
		expect(ws['A2'].v).toContain('Kelas: VII A');
		expect(ws['A2'].v).toContain('Mata Pelajaran: Matematika');
		expect(ws['A3'].v).toContain('KKM: 75');
		expect(ws['!merges']).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ s: { r: 0, c: 0 } }),
				expect.objectContaining({ s: { r: 1, c: 0 } }),
				expect.objectContaining({ s: { r: 2, c: 0 } }),
			])
		);

		// 2-row grouped header: row index 4 (Excel row 5) & row index 5 (Excel row 6)
		expect(ws['A5'].v).toBe('No');
		expect(ws['B5'].v).toBe('Nama Siswa');
		expect(ws['D5'].v).toBe('Formatif (50% • 1 Tugas)');
		expect(ws['D5'].s.fill.fgColor.rgb).toBe('0F766E');
		expect(ws['D6'].v).toBe('Latihan 1');
		expect(ws['D6'].s.fill.fgColor.rgb).toBe('CCFBF1');
		expect(ws['E6'].v).toBe('Rata-rata');
		expect(ws['E6'].s.fill.fgColor.rgb).toBe('0F766E');
		expect(ws['F5'].v).toBe('Sumatif (Bab/STS)');
		expect(ws['J5'].v).toBe('Nilai Akhir (Asli)');
		expect(ws['K5'].v).toBe('Nilai Konversi (Rapor)');
		expect(ws['K5'].s.fill.fgColor.rgb).toBe('6D28D9');
		expect(ws['L5'].v).toBe('Status Rapor');
		expect(ws['!merges']).toEqual(
			expect.arrayContaining([
				{ s: { r: 4, c: 0 }, e: { r: 5, c: 0 } },
				{ s: { r: 4, c: 3 }, e: { r: 4, c: 4 } },
			])
		);

		// Student 1 (row index 6 -> Excel row 7): passed KKM
		expect(ws['B7'].v).toBe('Ahmad Fauzi');
		expect(ws['D7'].v).toBe(86);
		expect(ws['J7'].v).toBe(87);
		expect(ws['J7'].s.fill.fgColor.rgb).toBe('D1FAE5');
		expect(ws['K7'].v).toBe(90);
		expect(ws['L7'].v).toBe('Tersimpan (90)');

		// Student 2 (row index 7 -> Excel row 8): missing task counted as 0, below KKM orig, custom convert 80
		expect(ws['D8'].v).toBe(0);
		expect(ws['J8'].v).toBe(66);
		expect(ws['J8'].s.fill.fgColor.rgb).toBe('FFE4E6');
		expect(ws['K8'].v).toBe(80);
		expect(ws['L8'].v).toBe('Belum Ada');

		// Summary rows start at row index 8 (Excel row 9), merged across A:C with label in col A
		expect(ws['A9'].v).toBe('RATA-RATA KELAS');
		expect(ws['A10'].v).toBe('NILAI TERTINGGI');
		expect(ws['A11'].v).toBe('NILAI TERENDAH');
		expect(ws['A12'].v).toBe('KETUNTASAN (≥ 75)');

		const infoWs = wb.Sheets['Info Konversi'];
		expect(infoWs['A1'].v).toBe('INFORMASI PARAMETER REKAP & KONVERSI NILAI');
	});

	it('omits Nilai Konversi column when useConversion is false', () => {
		const wb = buildRekapNilaiWorkbook({
			studentGrades: sampleStudents,
			categoryColumnsMeta: [
				{ kind: 'avg', catKey: 'harian', key: 'harian', header: 'Rata-rata Formatif', width: 18 },
			],
			convertConfig: { useConversion: false },
			kkm: 75,
		});

		const ws = wb.Sheets['Rekap Nilai'];
		const headerValues = Object.keys(ws)
			.filter((addr) => /^[A-Z]+5$/.test(addr))
			.map((addr) => ws[addr].v);
		expect(headerValues).not.toContain('Nilai Konversi (Rapor)');
		expect(headerValues).toContain('Nilai Akhir (Asli)');
		expect(headerValues).toContain('Status Rapor');
	});
});
