import {
	buildMassalDiterimaUpdates,
	normalizeDateInput,
	parseDiterimaFromExcelRow,
} from '@/lib/siswaDiterimaUtils';

describe('siswaDiterimaUtils', () => {
	describe('normalizeDateInput', () => {
		it('mengembalikan null untuk nilai kosong atau strip', () => {
			expect(normalizeDateInput('')).toBeNull();
			expect(normalizeDateInput(null)).toBeNull();
			expect(normalizeDateInput('-')).toBeNull();
		});

		it('menormalkan format YYYY-MM-DD, ISO timestamp, DD/MM/YYYY, DD-MMM-YY (ID/EN), dan serial Excel', () => {
			expect(normalizeDateInput('2026-07-13')).toBe('2026-07-13');
			expect(normalizeDateInput('2026-01-05T00:00:00.000Z')).toBe('2026-01-05');
			expect(normalizeDateInput('13/07/2026')).toBe('2026-07-13');
			expect(normalizeDateInput('13/07/26')).toBe('2026-07-13');
			expect(normalizeDateInput('05-01-2026')).toBe('2026-01-05');
			expect(normalizeDateInput('13-Jul-26')).toBe('2026-07-13');
			expect(normalizeDateInput('13-Agu-26')).toBe('2026-08-13');
			expect(normalizeDateInput('05-Mei-2026')).toBe('2026-05-05');
			expect(normalizeDateInput('17 Agustus 2026')).toBe('2026-08-17');
			// Serial Excel untuk 2026-07-13 adalah 46216
			expect(normalizeDateInput(46216)).toBe('2026-07-13');
		});
	});

	describe('parseDiterimaFromExcelRow', () => {
		it('mengutamakan kolom Excel per baris dan fallback ke default jika kosong', () => {
			const rowCustom = {
				NIS: '1001',
				'Nama Lengkap': 'Siswa Pindahan',
				'Diterima di Kelas': 'VIII.B',
				'Tanggal Diterima': '05/01/2026',
			};
			expect(
				parseDiterimaFromExcelRow(rowCustom, {
					diterima_di_kelas: 'VII.A',
					diterima_pada_tanggal: '2026-07-13',
				})
			).toEqual({
				diterima_di_kelas: 'VIII.B',
				diterima_pada_tanggal: '2026-01-05',
			});

			const rowDefault = {
				NIS: '1002',
				'Nama Lengkap': 'Siswa Reguler',
			};
			expect(
				parseDiterimaFromExcelRow(rowDefault, {
					diterima_di_kelas: 'VII.A',
					diterima_pada_tanggal: '2026-07-13',
				})
			).toEqual({
				diterima_di_kelas: 'VII.A',
				diterima_pada_tanggal: '2026-07-13',
			});

			expect(parseDiterimaFromExcelRow(rowDefault)).toEqual({
				diterima_di_kelas: null,
				diterima_pada_tanggal: null,
			});
		});
	});

	describe('buildMassalDiterimaUpdates', () => {
		const sampleStudents = [
			{ id: 'S-KOSONG', diterima_di_kelas: null, diterima_pada_tanggal: null },
			{ id: 'S-PARSIAL', diterima_di_kelas: 'VIII.B', diterima_pada_tanggal: null },
			{ id: 'S-PINDAHAN', diterima_di_kelas: 'VIII.B', diterima_pada_tanggal: '2026-01-05' },
		];

		it('melindungi data khusus siswa pindahan ketika overwriteExisting = false', () => {
			const res = buildMassalDiterimaUpdates(sampleStudents, {
				diterima_di_kelas: 'VII.A',
				diterima_pada_tanggal: '2024-07-15',
				overwriteExisting: false,
			});

			expect(res.toUpdate).toEqual([
				{
					id: 'S-KOSONG',
					updates: {
						diterima_di_kelas: 'VII.A',
						diterima_pada_tanggal: '2024-07-15',
					},
				},
				{
					id: 'S-PARSIAL',
					updates: {
						diterima_pada_tanggal: '2024-07-15',
					},
				},
			]);
			expect(res.skippedCount).toBe(1);
		});

		it('dapat menimpa semua siswa bila overwriteExisting = true', () => {
			const res = buildMassalDiterimaUpdates(sampleStudents, {
				diterima_di_kelas: 'VII.A',
				diterima_pada_tanggal: '2024-07-15',
				overwriteExisting: true,
			});

			expect(res.toUpdate).toHaveLength(3);
			expect(res.skippedCount).toBe(0);
		});
	});
});
