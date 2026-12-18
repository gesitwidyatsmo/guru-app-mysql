import {
	getFaseForTingkat,
	getJenjangConfig,
	normalizeKktpTingkatKey,
	parseTingkatNumber,
	resolveSchoolBrandingDisplay,
	resolveSchoolJenjang,
	tingkatNumberToRoman,
} from '@/lib/jenjangUtils';
import { extractTingkat, extractTingkatRoman } from '@/utils/erapor';
import { isEkskulApplicableForTingkat, normalizeTingkatArray } from '@/lib/eraporEkskulUtils';
import { buildKktpLookup, resolveTaskKkm } from '@/lib/penilaianUtils';

describe('jenjangUtils & Dukungan Multi-Jenjang SMP / SMA', () => {
	describe('parseTingkatNumber, extractTingkat, & extractTingkatRoman', () => {
		it('mengenali kelas SMP (7, 8, 9 / VII, VIII, IX) tanpa salah deteksi', () => {
			expect(parseTingkatNumber('VII.A')).toBe(7);
			expect(parseTingkatNumber('VIII.B')).toBe(8);
			expect(parseTingkatNumber('IX.C')).toBe(9);
			expect(parseTingkatNumber('7A')).toBe(7);
			expect(parseTingkatNumber('9')).toBe(9);

			expect(extractTingkat('IX.A')).toBe(9);
			expect(extractTingkatRoman('VII.A')).toBe('VII');
			expect(extractTingkatRoman('VIII.B')).toBe('VIII');
			expect(extractTingkatRoman('IX.C')).toBe('IX');
		});

		it('mengenali kelas SMA (10, 11, 12 / X, XI, XII) secara akurat', () => {
			expect(parseTingkatNumber('X.A')).toBe(10);
			expect(parseTingkatNumber('X IPA 1')).toBe(10);
			expect(parseTingkatNumber('XI.B')).toBe(11);
			expect(parseTingkatNumber('XI MIPA 2')).toBe(11);
			expect(parseTingkatNumber('XII.C')).toBe(12);
			expect(parseTingkatNumber('XII IPS 1')).toBe(12);
			expect(parseTingkatNumber('10.A')).toBe(10);
			expect(parseTingkatNumber('11')).toBe(11);
			expect(parseTingkatNumber('12 IPS')).toBe(12);

			expect(extractTingkat('X IPA 1')).toBe(10);
			expect(extractTingkat('XI.B')).toBe(11);
			expect(extractTingkat('XII.A')).toBe(12);
			expect(extractTingkatRoman('X IPA 1')).toBe('X');
			expect(extractTingkatRoman('XI.B')).toBe('XI');
			expect(extractTingkatRoman('XII.A')).toBe('XII');
		});

		it('mengembalikan fase Kurikulum Merdeka sesuai tingkat', () => {
			expect(getFaseForTingkat('VII.A')).toBe('D');
			expect(getFaseForTingkat('IX.C')).toBe('D');
			expect(getFaseForTingkat('X.A')).toBe('E');
			expect(getFaseForTingkat('XI.B')).toBe('F');
			expect(getFaseForTingkat('XII.C')).toBe('F');
		});
	});

	describe('resolveSchoolJenjang & getJenjangConfig', () => {
		it('mendeteksi SMA dari nama sekolah DB meski field jenjang masih berisi default lama SMP', () => {
			expect(
				resolveSchoolJenjang({
					rawProfil: { nama_sekolah: 'SMA IT TEBUIRENG 4 AL-ISHLAH', jenjang: 'SMP' },
					kelasList: [{ nama_kelas: 'XI 2' }, { nama_kelas: 'XII 1' }],
				})
			).toBe('SMA');
		});

		it('mendeteksi SMA otomatis dari daftar kelas X/XI/XII atau mapel [10, 11, 12]', () => {
			expect(
				resolveSchoolJenjang({
					kelasList: [{ nama_kelas: 'X.A' }, { nama_kelas: 'XI.B' }, { nama_kelas: 'XII.A' }],
				})
			).toBe('SMA');

			expect(
				resolveSchoolJenjang({
					mapelList: [{ id: 'MP-MTK', tingkat: [10, 11, 12] }],
				})
			).toBe('SMA');
		});

		it('tetap mendeteksi SMP untuk instance SMP eksisting', () => {
			expect(
				resolveSchoolJenjang({
					rawProfil: { jenjang: 'SMP', nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH' },
					kelasList: [{ nama_kelas: 'VII.A' }, { nama_kelas: 'VIII.A' }],
				})
			).toBe('SMP');

			const cfgSmp = getJenjangConfig('SMP');
			expect(cfgSmp.tingkats).toEqual([7, 8, 9]);
			expect(cfgSmp.romans).toEqual(['VII', 'VIII', 'IX']);

			const cfgSma = getJenjangConfig('SMA');
			expect(cfgSma.tingkats).toEqual([10, 11, 12]);
			expect(cfgSma.romans).toEqual(['X', 'XI', 'XII']);
		});
	});

	describe('normalizeTingkatArray & KKTP lookup untuk SMP & SMA', () => {
		it('melestarikan [10, 11, 12] dan membersihkan tingkat SMP lama saat jenjang=SMA', () => {
			expect(normalizeTingkatArray([10, 11, 12], 'Matematika', 'SMA')).toEqual([10, 11, 12]);
			expect(normalizeTingkatArray([7, 8, 9], 'Informatika', 'SMA')).toEqual([10, 11, 12]);
			expect(normalizeTingkatArray(['X', 'XII'], 'Fisika', 'SMA')).toEqual([10, 12]);
			expect(normalizeTingkatArray('semua', 'Biologi', 'SMA')).toEqual([10, 11, 12]);
			expect(normalizeTingkatArray(null, 'Sejarah', 'SMA')).toEqual([10, 11, 12]);

			// Tidak merusak perilaku SMP eksisting
			expect(normalizeTingkatArray(null, 'Aswaja')).toEqual([9]);
			expect(normalizeTingkatArray([7, 8, 9], 'IPA')).toEqual([7, 8, 9]);
			expect(isEkskulApplicableForTingkat('Pramuka', 10, [10, 11, 12])).toBe(true);
			expect(isEkskulApplicableForTingkat('Pramuka', 10, [11, 12])).toBe(false);
		});

		it('menormalkan tingkat_kelas angka ("10") maupun romawi ("X") pada buildKktpLookup & resolveTaskKkm', () => {
			expect(normalizeKktpTingkatKey('10')).toBe('X');
			expect(normalizeKktpTingkatKey('xi')).toBe('XI');
			expect(tingkatNumberToRoman(12)).toBe('XII');

			const kktpList = [
				{ mapel_id: 'MP-FIS', tingkat_kelas: '10', nilai_kktp: 76, mapel: { id: 'MP-FIS', mapel: 'Fisika' } },
				{ mapel_id: 'MP-FIS', tingkat_kelas: 'XI', nilai_kktp: 78, mapel: { id: 'MP-FIS', mapel: 'Fisika' } },
			];
			const lookup = buildKktpLookup(kktpList);

			expect(resolveTaskKkm({ kelas: 'X IPA 1', mapel: 'Fisika', kktpMap: lookup })).toBe(76);
			expect(resolveTaskKkm({ kelas: 'XI.A', mapel: 'Fisika', kktpMap: lookup })).toBe(78);
			expect(resolveTaskKkm({ kelas: 'XII.B', mapel: 'Fisika', kktpMap: lookup })).toBe(75);
		});
	});

	describe('resolveSchoolBrandingDisplay', () => {
		it('menampilkan nama sekolah SMA / SMP dinamis untuk title, OpenGraph, dan manifest', () => {
			const sma = resolveSchoolBrandingDisplay({ nama: 'SMA IT TEBUIRENG 4 AL-ISHLAH', logo: 'data:image/png;base64,xx' });
			expect(sma.fullName).toBe('SMA IT TEBUIRENG 4 AL-ISHLAH');
			expect(sma.shortName).toBe('SMA IT TBI 4');
			expect(sma.jenjang).toBe('SMA');

			const custom = resolveSchoolBrandingDisplay({ nama: 'SMA NEGERI 1 CONTOH' });
			expect(custom.fullName).toBe('SMA NEGERI 1 CONTOH');
			expect(custom.shortName).toBe('SMA NEGERI 1 CONTOH');

			const fallback = resolveSchoolBrandingDisplay({});
			expect(fallback.fullName).toBe('Guru App');
			expect(fallback.shortName).toBe('Guru App');
		});
	});
});
