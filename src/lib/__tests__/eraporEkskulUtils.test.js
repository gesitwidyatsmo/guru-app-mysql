import {
	DEFAULT_KKA_CONFIG,
	KKA_DEFAULT_NAME,
	convertInformatikaScoreToKka,
	getOfficialEkskulName,
	getPredikatFromNilai,
	isEkskulApplicableForTingkat,
	isEkskulMapel,
	isInformatikaMapel,
	isKkaEkskul,
	isMatchingEkskulMapel,
	normalizeKkaConfig,
	normalizeTingkatArray,
	sortEkskulList,
} from '@/lib/eraporEkskulUtils';

describe('eraporEkskulUtils', () => {
	describe('getPredikatFromNilai', () => {
		it('mengonversi nilai angka ke predikat resmi', () => {
			expect(getPredikatFromNilai(92)).toBe('Sangat Baik');
			expect(getPredikatFromNilai(85)).toBe('Sangat Baik');
			expect(getPredikatFromNilai(78)).toBe('Baik');
			expect(getPredikatFromNilai(75)).toBe('Baik');
			expect(getPredikatFromNilai(65)).toBe('Cukup');
			expect(getPredikatFromNilai(55)).toBe('Kurang');
		});
	});

	describe('isEkskulMapel & isMatchingEkskulMapel', () => {
		it('mengenali mapel kelompok Ekskul atau kode MP-ASW / MP-KHOT', () => {
			expect(isEkskulMapel('MP-ASW')).toBe(true);
			expect(isEkskulMapel('MP-KHOT')).toBe(true);
			expect(isEkskulMapel('CUSTOM-01', { id: 'CUSTOM-01', mapel: 'Hadrah', kelompok: 'Ekskul' })).toBe(true);
			expect(isEkskulMapel('MP-MTK', { id: 'MP-MTK', mapel: 'Matematika', kelompok: 'A' })).toBe(false);
		});

		it('mencocokkan seluruh variasi nama resmi, nama singkat, maupun ID mapel ekskul', () => {
			const khotObj = { id: 'MP-KHOT', mapel: 'Khot', nama_resmi: 'Khot / Kaligrafi' };
			expect(isMatchingEkskulMapel('Khot / Kaligrafi', khotObj)).toBe(true);
			expect(isMatchingEkskulMapel('Khot (Kaligrafi)', khotObj)).toBe(true);
			expect(isMatchingEkskulMapel('MP-KHOT', khotObj)).toBe(true);

			const aswajaObj = { id: 'MP-ASW', mapel: 'Aswaja', nama_resmi: 'Ke-NU-an' };
			expect(isMatchingEkskulMapel('Aswaja (Ke-NU-an)', aswajaObj)).toBe(true);
			expect(isMatchingEkskulMapel('Matematika', aswajaObj)).toBe(false);

			const customHadrah = { id: 'MP-HD', mapel: 'Hadrah', nama_resmi: 'Seni Hadrah Al-Banjari' };
			expect(isMatchingEkskulMapel('Seni Hadrah Al-Banjari', customHadrah)).toBe(true);
			expect(isMatchingEkskulMapel('Hadrah', customHadrah)).toBe(true);
		});
	});

	describe('getOfficialEkskulName', () => {
		it('menyingkat nama resmi ekskul Pramuka, Aswaja, dan Khot untuk E-Rapor namun tetap mempertahankan ekskul lain', () => {
			expect(getOfficialEkskulName('Praja Muda Karana (Pramuka)')).toBe('Pramuka');
			expect(getOfficialEkskulName('Pramuka')).toBe('Pramuka');
			expect(getOfficialEkskulName('MP-ASW', { id: 'MP-ASW', mapel: 'Aswaja', nama_resmi: 'Aswaja / Ke-NU-an' })).toBe('Aswaja');
			expect(getOfficialEkskulName('Aswaja (Ke-NU-an)')).toBe('Aswaja');
			expect(getOfficialEkskulName('MP-KHOT', { id: 'MP-KHOT', mapel: 'Khot', nama_resmi: 'Khat / Kaligrafi' })).toBe('Khot');
			expect(getOfficialEkskulName('Khot (Kaligrafi)')).toBe('Khot');
			expect(getOfficialEkskulName('MP-HD', { id: 'MP-HD', mapel: 'Hadrah', nama_resmi: 'Seni Hadrah Al-Banjari' })).toBe('Seni Hadrah Al-Banjari');
		});
	});

	describe('normalizeTingkatArray & isEkskulApplicableForTingkat', () => {
		it('menormalisasi tingkat array dan mengaplikasikan Aswaja khusus kelas 9', () => {
			expect(normalizeTingkatArray([9, 7], 'Hadrah')).toEqual([7, 9]);
			expect(normalizeTingkatArray('semua', 'Futsal')).toEqual([7, 8, 9]);
			expect(normalizeTingkatArray(null, 'Aswaja')).toEqual([9]);

			expect(isEkskulApplicableForTingkat('Aswaja (Ke-NU-an)', 7)).toBe(false);
			expect(isEkskulApplicableForTingkat('Aswaja (Ke-NU-an)', 9)).toBe(true);
			expect(isEkskulApplicableForTingkat('Khot (Kaligrafi)', 7)).toBe(true);
			expect(isEkskulApplicableForTingkat(KKA_DEFAULT_NAME, 7)).toBe(true);
			expect(isEkskulApplicableForTingkat(KKA_DEFAULT_NAME, 8)).toBe(true);
			expect(isEkskulApplicableForTingkat(KKA_DEFAULT_NAME, 9)).toBe(true);
			expect(isEkskulApplicableForTingkat(KKA_DEFAULT_NAME, 10)).toBe(false);
		});
	});

	describe('KKA (Informatika -> Ekstrakurikuler Koding dan Kecerdasan Artifisial)', () => {
		it('mengenali mapel Informatika dan aktivitas KKA tanpa menganggap Informatika sebagai mapel ekskul-only', () => {
			expect(isInformatikaMapel('8jv4ubj8f', { id: '8jv4ubj8f', mapel: 'Informatika', kelompok: 'B' })).toBe(true);
			expect(isInformatikaMapel('MP-MTK', { id: 'MP-MTK', mapel: 'Matematika', kelompok: 'A' })).toBe(false);
			expect(isEkskulMapel('8jv4ubj8f', { id: '8jv4ubj8f', mapel: 'Informatika', kelompok: 'B' })).toBe(false);

			expect(isKkaEkskul(KKA_DEFAULT_NAME)).toBe(true);
			expect(isKkaEkskul('KKA')).toBe(true);
			expect(isKkaEkskul('Pramuka')).toBe(false);
		});

		it('mengonversi nilai Informatika ke predikat dan deskripsi KKA sesuai skala default dan kustom Kurikulum', () => {
			const ungraded = convertInformatikaScoreToKka('', DEFAULT_KKA_CONFIG);
			expect(ungraded.is_graded).toBe(false);
			expect(ungraded.predikat).toBe('-');
			expect(ungraded.keterangan).toBe('-');

			const high = convertInformatikaScoreToKka(90, DEFAULT_KKA_CONFIG);
			expect(high.nama_ekskul).toBe(KKA_DEFAULT_NAME);
			expect(high.predikat).toBe('Sangat Baik');
			expect(high.keterangan).toMatch(/berpikir komputasional/i);

			const mid = convertInformatikaScoreToKka(78, DEFAULT_KKA_CONFIG);
			expect(mid.predikat).toBe('Baik');

			const low = convertInformatikaScoreToKka(55, DEFAULT_KKA_CONFIG);
			expect(low.predikat).toBe('Kurang');

			const customCfg = normalizeKkaConfig({
				nama_ekskul: 'KKA SMP',
				tingkat: [7, 8, 9],
				rules: [
					{ key: 'sangat_baik', min_score: 90, predikat: 'A (Sangat Baik)', deskripsi: 'Deskripsi A kustom' },
					{ key: 'baik', min_score: 80, predikat: 'B (Baik)', deskripsi: 'Deskripsi B kustom' },
					{ key: 'cukup', min_score: 65, predikat: 'C (Cukup)', deskripsi: 'Deskripsi C kustom' },
					{ key: 'kurang', min_score: 0, predikat: 'D (Kurang)', deskripsi: 'Deskripsi D kustom' },
				],
			});
			const customRes = convertInformatikaScoreToKka(85, customCfg);
			expect(customRes.nama_ekskul).toBe('KKA SMP');
			expect(customRes.predikat).toBe('B (Baik)');
			expect(customRes.keterangan).toBe('Deskripsi B kustom');
		});

		it('mengurutkan daftar ekskul selalu 1. Pramuka, 2. Aswaja, 3. Khot, 4. KKA, lalu pilihan lain', () => {
			const shuffled = [
				{ nama_ekskul: "Tahfidz Al-Qur'an" },
				{ nama_ekskul: KKA_DEFAULT_NAME },
				{ nama_ekskul: 'Khot' },
				{ nama_ekskul: 'Aswaja' },
				{ nama_ekskul: 'Pramuka' },
				{ nama_ekskul: 'Futsal & Olahraga' },
			];
			expect(sortEkskulList(shuffled).map((e) => e.nama_ekskul)).toEqual([
				'Pramuka',
				'Aswaja',
				'Khot',
				KKA_DEFAULT_NAME,
				"Tahfidz Al-Qur'an",
				'Futsal & Olahraga',
			]);
		});
	});
});
