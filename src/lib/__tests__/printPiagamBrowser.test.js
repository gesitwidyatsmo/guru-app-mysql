import { buildPiagamPrintDocumentHtml, buildPiagamSheetSvg } from '../printPiagamBrowser';

describe('printPiagamBrowser helpers', () => {
	const sampleItem = {
		siswa: {
			nama_lengkap: 'Aisyah Putri & Co',
			nis: '2401001',
			nisn: '0098765432',
			kelas: 'VII.A',
		},
		juaraLabel: 'JUARA I KELAS VII.A',
		kategori: 'Hasil Belajar Akademik',
		kelas: 'VII.A',
		tahunAjaran: '2026/2027',
		semester: '1',
		rataRata: 94.55,
		totalNilai: 1135,
	};

	it('merender SVG 297mm x 210mm full-bleed tanpa sisa putih dan meng-escape karakter XML', () => {
		const svg = buildPiagamSheetSvg(sampleItem, 0);
		expect(svg).toContain('viewBox="0 0 297 210"');
		expect(svg).toContain('width="297mm" height="210mm"');
		expect(svg).toContain('AISYAH PUTRI &amp; CO');
		expect(svg).toContain('JUARA I KELAS VII.A');
		expect(svg).toContain('94,55');
		expect(svg).toContain('1.135');
		expect(svg).not.toContain('(E-Rapor)');
	});

	it('menyetel @page A4 landscape dengan margin 0mm dan mendukung cetak batch', () => {
		const html = buildPiagamPrintDocumentHtml(
			[
				sampleItem,
				{ ...sampleItem, juaraLabel: 'JUARA II KELAS VII.A' },
				{ ...sampleItem, juaraLabel: 'JUARA III KELAS VII.A' },
			],
			{},
			'Piagam_Batch_Test'
		);

		expect(html).toContain('size: 297mm 210mm;');
		expect(html).toContain('margin: 0mm !important;');
		expect(html).toContain('print-color-adjust: exact !important;');
		expect(html.match(/<section class="piagam-sheet">/g)).toHaveLength(3);
		// Palet segel medali: gold (212,175,55), silver (203,213,225), bronze (205,127,50)
		expect(html).toContain('rgb(212, 175, 55)');
		expect(html).toContain('rgb(203, 213, 225)');
		expect(html).toContain('rgb(205, 127, 50)');
	});
});
