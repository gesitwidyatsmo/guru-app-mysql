import {
	computeMatrixCanvasMetrics,
	exportMatrixPerTingkatToJpg,
	exportMatrixStackedToJpg,
	exportMatrixTableToJpg,
	groupMatrixClassesByTingkat,
} from '@/lib/eraporMatrixJpg';

function setupCanvasDomMocks() {
	const mockCtx = {
		scale: jest.fn(),
		fillRect: jest.fn(),
		strokeRect: jest.fn(),
		fillText: jest.fn(),
		measureText: jest.fn((txt) => ({ width: String(txt).length * 6 })),
		beginPath: jest.fn(),
		moveTo: jest.fn(),
		lineTo: jest.fn(),
		quadraticCurveTo: jest.fn(),
		closePath: jest.fn(),
		fill: jest.fn(),
		stroke: jest.fn(),
	};

	const origCreateElement = document.createElement.bind(document);
	const downloads = [];

	jest.spyOn(document, 'createElement').mockImplementation((tag) => {
		if (tag === 'canvas') {
			return {
				width: 0,
				height: 0,
				getContext: () => mockCtx,
				toDataURL: jest.fn(() => 'data:image/png;base64,MOCKPNG'),
			};
		}
		if (tag === 'a') {
			const link = {
				href: '',
				download: '',
				click: jest.fn(() => {
					downloads.push(link.download);
				}),
			};
			return link;
		}
		return origCreateElement(tag);
	});
	jest.spyOn(document.body, 'appendChild').mockImplementation(() => {});
	jest.spyOn(document.body, 'removeChild').mockImplementation(() => {});

	return { mockCtx, downloads };
}

describe('eraporMatrixJpg', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('menghitung dimensi kanvas sesuai jumlah mapel, kelas, dan baris wali kelas', () => {
		const m = computeMatrixCanvasMetrics({ mapelCount: 10, kelasCount: 9, waliRowCount: 3 });
		expect(m.tableWidth).toBe(260 + 9 * 104);
		expect(m.tableHeight).toBe(40 + 10 * 48 + 30 + 3 * 48);
		expect(m.width).toBe(m.tableWidth + 64);
		expect(m.height).toBeGreaterThan(m.tableHeight);
	});

	it('mengelompokkan kelas dengan urutan VII -> VIII -> IX', () => {
		const blocks = groupMatrixClassesByTingkat([
			{ id: 'K-9A', nama_kelas: 'IX.A', tingkat: 'IX' },
			{ id: 'K-7B', nama_kelas: 'VII.B', tingkat: 'VII' },
			{ id: 'K-8A', nama_kelas: 'VIII.A', tingkat: 'VIII' },
			{ id: 'K-7A', nama_kelas: 'VII.A', tingkat: 'VII' },
		]);
		expect(blocks.map((b) => b.tingkat)).toEqual(['VII', 'VIII', 'IX']);
		expect(blocks[0].kelas.map((k) => k.nama_kelas)).toEqual(['VII.A', 'VII.B']);
	});

	it('menolak export jika matriks kosong', () => {
		expect(() =>
			exportMatrixTableToJpg({
				matrix: { mapels: [], kelas: [], cells: {} },
				matrixMode: 'both',
			})
		).toThrow('Data matriks Mapel × Kelas masih kosong.');
	});

	it('merender kanvas dan mengunduh file JPG tunggal dengan nama sesuai mode & periode', () => {
		const { downloads } = setupCanvasDomMocks();

		const filename = exportMatrixTableToJpg({
			matrix: {
				mapels: [{ id: 'MP-MTK', mapel: 'MTK', nama_resmi: 'Matematika' }],
				kelas: [{ id: 'K-7A', nama_kelas: 'VII.A', tingkat: 'VII' }],
				cells: {
					'K-7A__MP-MTK': {
						kuan_count: 30,
						kuan_status: 'selesai',
						kual_count: 15,
						kual_status: 'parsial',
						total_siswa: 30,
					},
				},
				wali_rows: [
					{ id: '__WALI_EKSKUL__', label: 'Ekstrakurikuler', sublabel: 'Data Wali Kelas' },
					{ id: '__WALI_ABSENSI__', label: 'Ketidakhadiran (Absensi)', sublabel: 'Data Wali Kelas' },
					{ id: '__WALI_CATATAN__', label: 'Catatan Wali Kelas', sublabel: 'Data Wali Kelas' },
				],
				wali_cells: {
					'K-7A____WALI_EKSKUL__': { count: 30, status: 'selesai', total_siswa: 30 },
					'K-7A____WALI_ABSENSI__': { count: 10, status: 'parsial', total_siswa: 30 },
					'K-7A____WALI_CATATAN__': { count: 0, status: 'belum', total_siswa: 30 },
				},
			},
			matrixMode: 'both',
			tahunAjaran: '2026/2027',
			semester: 1,
			summary: {
				mapel_kuantitatif_selesai: 1,
				mapel_kualitatif_selesai: 0,
				total_mapel_kelas: 1,
				persen_kuantitatif: 100,
				persen_kualitatif: 0,
				kelas_printed_complete: 0,
				total_kelas: 1,
			},
		});

		expect(filename).toBe('Matriks_ERapor_Kuan_Kual_2026-2027_Sem1.png');
		expect(downloads).toEqual([filename]);
	});

	it('mengekspor JPG terpisah per tingkat (VII, VIII, IX) dan 1 JPG susun vertikal', async () => {
		const { downloads } = setupCanvasDomMocks();

		const multiMatrix = {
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
				{ id: '__EKSKUL_MAPEL_MP-ASW__', label: 'Aswaja', sublabel: 'Ekstrakurikuler (Mapel)' },
			],
			wali_cells: {
				'K-9A____EKSKUL_MAPEL_MP-ASW__': { count: 0, status: 'belum', total_siswa: 30 },
			},
		};

		const files = await exportMatrixPerTingkatToJpg({
			matrix: multiMatrix,
			matrixMode: 'both',
			tahunAjaran: '2026/2027',
			semester: 1,
		});

		expect(files).toEqual([
			'Matriks_ERapor_Kuan_Kual_Kelas_VII_2026-2027_Sem1.png',
			'Matriks_ERapor_Kuan_Kual_Kelas_VIII_2026-2027_Sem1.png',
			'Matriks_ERapor_Kuan_Kual_Kelas_IX_2026-2027_Sem1.png',
		]);

		const stackedFile = exportMatrixStackedToJpg({
			matrix: multiMatrix,
			matrixMode: 'kuan',
			tahunAjaran: '2026/2027',
			semester: 1,
		});

		expect(stackedFile).toBe('Matriks_ERapor_Kuantitatif_SusunVertikal_2026-2027_Sem1.png');
		expect(downloads).toHaveLength(4);
	});
});
