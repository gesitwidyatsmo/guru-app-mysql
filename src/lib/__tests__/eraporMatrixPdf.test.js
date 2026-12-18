const mockAddPage = jest.fn();
const mockSave = jest.fn();

jest.mock('jspdf', () => ({
	jsPDF: jest.fn(() => ({
		internal: { pageSize: { getWidth: () => 297, getHeight: () => 210 } },
		setTextColor: jest.fn(),
		setFont: jest.fn(),
		setFontSize: jest.fn(),
		setFillColor: jest.fn(),
		setDrawColor: jest.fn(),
		setLineWidth: jest.fn(),
		getTextWidth: jest.fn((s) => String(s || '').length * 2),
		rect: jest.fn(),
		text: jest.fn(),
		addPage: mockAddPage,
		save: mockSave,
	})),
}));

jest.mock('jspdf-autotable', () => ({
	__esModule: true,
	default: jest.fn((doc) => {
		doc.lastAutoTable = { finalY: 160 };
	}),
}));

import autoTable from 'jspdf-autotable';
import { exportMatrixTableToPdf } from '@/lib/eraporMatrixPdf';

describe('eraporMatrixPdf', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('menolak export PDF jika matriks kosong', () => {
		expect(() =>
			exportMatrixTableToPdf({
				matrix: { mapels: [], kelas: [], cells: {} },
			})
		).toThrow('Data matriks Mapel × Kelas masih kosong.');
	});

	it('membuat 1 halaman A4 Landscape per tingkat dan menyimpan PDF vektor', () => {
		const filename = exportMatrixTableToPdf({
			matrix: {
				mapels: [{ id: 'MP-MTK', mapel: 'MTK', nama_resmi: 'Matematika' }],
				kelas: [
					{ id: 'K-9A', nama_kelas: 'IX.A', tingkat: 'IX' },
					{ id: 'K-7A', nama_kelas: 'VII.A', tingkat: 'VII' },
					{ id: 'K-8A', nama_kelas: 'VIII.A', tingkat: 'VIII' },
				],
				cells: {
					'K-7A__MP-MTK': { kuan_count: 30, kuan_status: 'selesai', kual_count: 30, kual_status: 'selesai', total_siswa: 30 },
					'K-8A__MP-MTK': { kuan_count: 10, kuan_status: 'parsial', kual_count: 0, kual_status: 'belum', total_siswa: 30 },
					'K-9A__MP-MTK': { kuan_count: 0, kuan_status: 'belum', kual_count: 0, kual_status: 'belum', total_siswa: 30 },
				},
				wali_rows: [
					{ id: '__WALI_ABSENSI__', label: 'Ketidakhadiran (Absensi)', sublabel: 'Data Wali Kelas' },
				],
				wali_cells: {
					'K-7A____WALI_ABSENSI__': { count: 30, status: 'selesai', total_siswa: 30 },
					'K-8A____WALI_ABSENSI__': { count: 15, status: 'parsial', total_siswa: 30 },
					'K-9A____WALI_ABSENSI__': { count: 0, status: 'belum', total_siswa: 30 },
				},
			},
			matrixMode: 'both',
			tahunAjaran: '2026/2027',
			semester: 1,
			summary: {
				mapel_kuantitatif_selesai: 1,
				mapel_kualitatif_selesai: 1,
				total_mapel_kelas: 3,
				persen_kuantitatif: 33,
				persen_kualitatif: 33,
				kelas_printed_complete: 0,
				total_kelas: 3,
			},
		});

		expect(filename).toBe('Matriks_ERapor_Kuan_Kual_SemuaTingkat_2026-2027_Sem1.pdf');
		expect(autoTable).toHaveBeenCalledTimes(3); // 1 halaman per tingkat (VII, VIII, IX)
		expect(mockAddPage).toHaveBeenCalledTimes(2);
		expect(mockSave).toHaveBeenCalledWith(filename);
	});
});
