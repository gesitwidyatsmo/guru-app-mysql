jest.mock('jspdf', () => ({
	jsPDF: jest.fn(),
}));

import { formatIdentityNumber, resolvePiagamMeta, resolveSealPalette } from '@/lib/pdfPiagam';

describe('pdfPiagam helpers', () => {
	describe('formatIdentityNumber', () => {
		it('mengembalikan string kosong untuk nilai kosong atau strip', () => {
			expect(formatIdentityNumber('')).toBe('');
			expect(formatIdentityNumber('   ')).toBe('');
			expect(formatIdentityNumber('-')).toBe('');
			expect(formatIdentityNumber(null)).toBe('');
		});

		it('menambahkan awalan NIP bila hanya angka', () => {
			expect(formatIdentityNumber('198501012010011001')).toBe('NIP. 198501012010011001');
		});

		it('tidak menimpa awalan NIY, NPY, NUPTK, NRG, atau NIP yang sudah ada', () => {
			expect(formatIdentityNumber('NIY. 20160701001')).toBe('NIY. 20160701001');
			expect(formatIdentityNumber('NPY 99887766')).toBe('NPY 99887766');
			expect(formatIdentityNumber('NIP. 197902022005011002')).toBe('NIP. 197902022005011002');
		});
	});

	describe('resolvePiagamMeta', () => {
		it('memilih tanggal rapor semester genap ketika semester = 2', () => {
			const meta = resolvePiagamMeta({
				semester: 2,
				tahunAjaran: '2026/2027',
				schoolProfile: {
					tanggal_rapor_ganjil: '19 Desember 2026',
					tanggal_rapor_genap: '25 Juni 2027',
					tempat_rapor: 'Rengat',
				},
			});

			expect(meta.tanggalPiagam).toBe('25 Juni 2027');
			expect(meta.tempatPiagam).toBe('Rengat');
		});

		it('menggunakan fallback tanggal akhir semester sesuai tahun ajaran bila setting kosong', () => {
			const sem1 = resolvePiagamMeta({ semester: 1, tahunAjaran: '2026/2027', schoolProfile: {} });
			const sem2 = resolvePiagamMeta({ semester: 2, tahunAjaran: '2026/2027', schoolProfile: {} });

			expect(sem1.tanggalPiagam).toBe('20 Desember 2026');
			expect(sem2.tanggalPiagam).toBe('26 Juni 2027');
		});

		it('tidak menyisipkan nama atau NIY kepala sekolah hardcoded ketika profil kosong', () => {
			const meta = resolvePiagamMeta({
				semester: 1,
				schoolProfile: {
					nama_kepsek: '',
					nip_kepsek: '-',
				},
			});

			expect(meta.namaKepsek).toBe('Kepala Sekolah');
			expect(meta.nipKepsek).toBe('');
		});

		it('menangani tanda tangan kiri Wali Kelas dengan NIY dan Piagam Umum dengan Waka Kurikulum', () => {
			const piagamKelas = resolvePiagamMeta({
				juaraLabel: 'JUARA I KELAS VII.A',
				waliKelasName: 'Siti Aminah, S.Pd',
				waliKelasNip: 'NIY. 20200101003',
			});
			expect(piagamKelas.leftTitle).toBe('Wali Kelas,');
			expect(piagamKelas.leftName).toBe('Siti Aminah, S.Pd');
			expect(piagamKelas.leftId).toBe('NIY. 20200101003');

			const piagamUmumDefault = resolvePiagamMeta({
				juaraLabel: 'JUARA UMUM SEKOLAH',
				wakaKurikulumName: 'Waka Kurikulum',
			});
			expect(piagamUmumDefault.leftTitle).toBe('Waka Kurikulum,');
			expect(piagamUmumDefault.leftName).toBe('( ........................................ )');
			expect(piagamUmumDefault.leftId).toBe('');

			const piagamUmumConfigured = resolvePiagamMeta({
				juaraLabel: 'JUARA PARALEL I TINGKAT VIII',
				wakaKurikulumName: 'Ahmad Fauzi, M.Pd',
				wakaKurikulumNip: 'NIY. 20180701009',
			});
			expect(piagamUmumConfigured.leftTitle).toBe('Waka Kurikulum,');
			expect(piagamUmumConfigured.leftName).toBe('Ahmad Fauzi, M.Pd');
			expect(piagamUmumConfigured.leftId).toBe('NIY. 20180701009');
		});

		it('menghapus suffix (E-Rapor) pada kategori, memakai fallback akreditasi B, dan format nomor piagam SMPIT/TBI4', () => {
			const meta = resolvePiagamMeta({
				kategori: 'Hasil Belajar Akademik (E-Rapor)',
				schoolProfile: {},
				tahunAjaran: '2026/2027',
				semester: 1,
			});
			expect(meta.kategoriLabel).toBe('Hasil Belajar Akademik');
			expect(meta.school.akreditasi).toBe('B');
			expect(meta.nomorPiagam).toBe('421.3/SMPIT/TBI4/PP-RAPOR/1/2026-2027');
		});
	});

	describe('resolveSealPalette', () => {
		it('membedakan warna segel medali untuk Juara I (gold), II (silver), dan III (bronze)', () => {
			expect(resolveSealPalette('JUARA I KELAS VII.A').tier).toBe('gold');
			expect(resolveSealPalette('JUARA II KELAS VII.A').tier).toBe('silver');
			expect(resolveSealPalette('JUARA III KELAS VII.A').tier).toBe('bronze');
			expect(resolveSealPalette('JUARA UMUM II SEKOLAH').tier).toBe('silver');
			expect(resolveSealPalette('JUARA PARALEL II TINGKAT VII').tier).toBe('silver');
			expect(resolveSealPalette('JUARA PARALEL III TINGKAT IX').tier).toBe('bronze');
			expect(resolveSealPalette('HARAPAN I KELAS VIII.B').tier).toBe('gold');
		});
	});
});
