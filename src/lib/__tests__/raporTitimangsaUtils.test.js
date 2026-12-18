import {
	formatIndoDateFromDate,
	formatYmdOrIndoDateToIndo,
	makeTitimangsaKey,
	matchesExpectedTitimangsaYear,
	normalizeTitimangsaEntry,
	normalizeTitimangsaSemester,
	parseIndoOrIsoDateToYmd,
	resolveTitimangsaForPeriod,
	sortTitimangsaList,
} from '../raporTitimangsaUtils';

describe('raporTitimangsaUtils', () => {
	test('normalizeTitimangsaSemester & makeTitimangsaKey handles sem 1 and 2 consistently', () => {
		expect(normalizeTitimangsaSemester('1')).toBe(1);
		expect(normalizeTitimangsaSemester(2)).toBe(2);
		expect(normalizeTitimangsaSemester('2')).toBe(2);
		expect(normalizeTitimangsaSemester(undefined)).toBe(1);

		expect(makeTitimangsaKey('2026/2027', 1)).toBe('2026/2027__sem_1');
		expect(makeTitimangsaKey('2026/2027', 2)).toBe('2026/2027__sem_2');
		expect(makeTitimangsaKey(' 2027/2028 ', '2')).toBe('2027/2028__sem_2');
		expect(makeTitimangsaKey('', 1)).toBe('');
	});

	test('sortTitimangsaList orders newest academic year and Semester Genap first', () => {
		const map = {
			'2025/2026__sem_2': normalizeTitimangsaEntry({ tahun_ajaran: '2025/2026', semester: 2, tanggal_rapor: '20 Juni 2026' }),
			'2026/2027__sem_1': normalizeTitimangsaEntry({ tahun_ajaran: '2026/2027', semester: 1, tanggal_rapor: '19 Desember 2026' }),
			'2026/2027__sem_2': normalizeTitimangsaEntry({ tahun_ajaran: '2026/2027', semester: 2, tanggal_rapor: '19 Juni 2027' }),
			'2027/2028__sem_1': normalizeTitimangsaEntry({ tahun_ajaran: '2027/2028', semester: 1, tanggal_rapor: '18 Desember 2027' }),
		};

		const sorted = sortTitimangsaList(map);
		expect(sorted.map((item) => item.key)).toEqual([
			'2027/2028__sem_1',
			'2026/2027__sem_2',
			'2026/2027__sem_1',
			'2025/2026__sem_2',
		]);
	});

	test('matchesExpectedTitimangsaYear validates year matches active TA and semester', () => {
		expect(matchesExpectedTitimangsaYear('20 Desember 2026', '2026/2027', 1)).toBe(true);
		expect(matchesExpectedTitimangsaYear('26 Juni 2027', '2026/2027', 2)).toBe(true);
		expect(matchesExpectedTitimangsaYear('20 Desember 2026', '2027/2028', 1)).toBe(false);
		expect(matchesExpectedTitimangsaYear('26 Juni 2027', '2027/2028', 2)).toBe(false);
		expect(matchesExpectedTitimangsaYear('', '2026/2027', 1)).toBe(false);
	});

	test('resolveTitimangsaForPeriod prefers periode_map entry and optional per-period kepsek override', () => {
		const periodeMap = {
			'2026/2027__sem_1': {
				key: '2026/2027__sem_1',
				tahun_ajaran: '2026/2027',
				semester: 1,
				tempat_rapor: 'Kuala Gading',
				tanggal_rapor: '19 Desember 2026',
				nama_kepsek: '',
				nip_kepsek: '',
			},
			'2026/2027__sem_2': {
				key: '2026/2027__sem_2',
				tahun_ajaran: '2026/2027',
				semester: 2,
				tempat_rapor: 'Batang Cenaku',
				tanggal_rapor: '19 Juni 2027',
				nama_kepsek: 'Kepala Baru, M.Pd',
				nip_kepsek: '198001012010011001',
			},
		};

		const sem1 = resolveTitimangsaForPeriod({
			tahunAjaran: '2026/2027',
			semester: 1,
			periodeMap,
			setRapor: { tempat_rapor: 'Kuala Gading', nama_kepsek: 'Mujib Kodar, S.Pd,I', nip_kepsek: '-' },
		});
		expect(sem1).toEqual({
			tempatRapor: 'Kuala Gading',
			tanggalRapor: '19 Desember 2026',
			isTitimangsaOfficial: true,
			namaKepsek: 'Mujib Kodar, S.Pd,I',
			nipKepsek: '-',
			source: 'periode_map',
		});

		const sem2 = resolveTitimangsaForPeriod({
			tahunAjaran: '2026/2027',
			semester: 2,
			periodeMap,
			setRapor: { tempat_rapor: 'Kuala Gading', nama_kepsek: 'Mujib Kodar, S.Pd,I', nip_kepsek: '-' },
		});
		expect(sem2).toEqual({
			tempatRapor: 'Batang Cenaku',
			tanggalRapor: '19 Juni 2027',
			isTitimangsaOfficial: true,
			namaKepsek: 'Kepala Baru, M.Pd',
			nipKepsek: '198001012010011001',
			source: 'periode_map',
		});
	});

	test('resolveTitimangsaForPeriod prevents 2026/2027 legacy global date from leaking to 2027/2028', () => {
		const futureTa = resolveTitimangsaForPeriod({
			tahunAjaran: '2027/2028',
			semester: 1,
			periodeMap: {},
			setRapor: {
				tempat_rapor: 'Kuala Gading',
				tanggal_rapor_ganjil: '20 Desember 2026',
				nama_kepsek: 'Mujib Kodar, S.Pd,I',
			},
		});

		expect(futureTa.tanggalRapor).toBe('20 Desember 2027');
		expect(futureTa.isTitimangsaOfficial).toBe(false);
		expect(futureTa.source).toBe('fallback');

		const futureFromTaRow = resolveTitimangsaForPeriod({
			tahunAjaran: '2027/2028',
			semester: 2,
			periodeMap: {},
			setRapor: { tanggal_rapor_genap: '26 Juni 2027' },
			taRow: { tanggal_selesai: '2028-06-24' },
		});
		expect(futureFromTaRow.tanggalRapor).toBe('24 Juni 2028');
		expect(futureFromTaRow.source).toBe('fallback');
	});

	test('resolveTitimangsaForPeriod uses global_legacy when year matches', () => {
		const legacyMatch = resolveTitimangsaForPeriod({
			tahunAjaran: '2026/2027',
			semester: 2,
			periodeMap: {},
			setRapor: {
				tempat_rapor: 'Kuala Gading',
				tanggal_rapor_genap: '25 Juni 2027',
			},
		});
		expect(legacyMatch.tanggalRapor).toBe('25 Juni 2027');
		expect(legacyMatch.isTitimangsaOfficial).toBe(true);
		expect(legacyMatch.source).toBe('global_legacy');
	});

	test('parseIndoOrIsoDateToYmd & formatYmdOrIndoDateToIndo convert cleanly between picker and Indonesian text', () => {
		expect(parseIndoOrIsoDateToYmd('19 Desember 2026')).toBe('2026-12-19');
		expect(parseIndoOrIsoDateToYmd('20 Des 2026')).toBe('2026-12-20');
		expect(parseIndoOrIsoDateToYmd('1 Februari 2027')).toBe('2027-02-01');
		expect(parseIndoOrIsoDateToYmd('2027-06-26')).toBe('2027-06-26');
		expect(parseIndoOrIsoDateToYmd('19/06/2027')).toBe('2027-06-19');
		expect(parseIndoOrIsoDateToYmd('31 Februari 2026')).toBe('');
		expect(parseIndoOrIsoDateToYmd('')).toBe('');

		expect(formatYmdOrIndoDateToIndo('2026-12-19')).toBe('19 Desember 2026');
		expect(formatYmdOrIndoDateToIndo('2027-06-05')).toBe('5 Juni 2027');
		expect(formatYmdOrIndoDateToIndo('20 desember 2026')).toBe('20 Desember 2026');
		expect(formatYmdOrIndoDateToIndo('')).toBe('');

		const fromIsoPeriode = resolveTitimangsaForPeriod({
			tahunAjaran: '2026/2027',
			semester: 2,
			periodeMap: {
				'2026/2027__sem_2': {
					tahun_ajaran: '2026/2027',
					semester: 2,
					tanggal_rapor: '2027-06-19',
				},
			},
		});
		expect(fromIsoPeriode.tanggalRapor).toBe('19 Juni 2027');
		expect(fromIsoPeriode.isTitimangsaOfficial).toBe(true);
	});
});
