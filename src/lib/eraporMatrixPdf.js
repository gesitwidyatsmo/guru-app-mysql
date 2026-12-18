import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
	filterMatrixRowsForKelasSubset,
	groupMatrixClassesByTingkat,
} from '@/lib/eraporMatrixJpg';

const PDF_STATUS_RGB = {
	selesai: { bg: [167, 243, 208], text: [6, 78, 59] },
	parsial: { bg: [253, 230, 138], text: [120, 53, 15] },
	belum: { bg: [254, 205, 211], text: [136, 19, 55] },
};

function getModeSubtitle(matrixMode) {
	if (matrixMode === 'kuan') return 'Mode: Nilai Kuantitatif (Angka)';
	if (matrixMode === 'kual') return 'Mode: Nilai Kualitatif (Deskripsi)';
	return 'Mode: Kuantitatif (Angka) & Kualitatif (Deskripsi)';
}

function getModeFileTag(matrixMode) {
	if (matrixMode === 'kuan') return 'Kuantitatif';
	if (matrixMode === 'kual') return 'Kualitatif';
	return 'Kuan_Kual';
}

/**
 * Mengekspor Matriks Mapel × Kelas ke dokumen PDF Vektor (A4 Landscape, 1 halaman per tingkat)
 * agar tetap 100% tajam saat dibagikan sebagai Dokumen via WhatsApp.
 */
export function exportMatrixTableToPdf({
	matrix,
	matrixMode = 'both',
	tahunAjaran = '',
	semester = 1,
	summary = null,
	selectedTingkat = 'ALL',
} = {}) {
	const allBlocks = groupMatrixClassesByTingkat(matrix?.kelas || []);
	const blocks =
		selectedTingkat && selectedTingkat !== 'ALL'
			? allBlocks.filter((b) => b.tingkat === selectedTingkat)
			: allBlocks;

	if (blocks.length === 0 || (matrix?.mapels || []).length === 0) {
		throw new Error('Data matriks Mapel × Kelas masih kosong.');
	}

	const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
	const cells = matrix?.cells || {};
	const waliCells = matrix?.wali_cells || {};
	const printedTime = new Date().toLocaleString('id-ID', {
		day: '2-digit',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
	});

	blocks.forEach((block, pageIdx) => {
		if (pageIdx > 0) doc.addPage();

		const { mapels, wali_rows: waliRows } = filterMatrixRowsForKelasSubset(matrix, block.kelas);
		const pageWidth = doc.internal.pageSize.getWidth();
		const marginX = 12;

		// Header Halaman
		doc.setTextColor(0, 0, 0);
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(13);
		doc.text(
			`MATRIKS KELENGKAPAN E-RAPOR (MAPEL × KELAS) — KELAS ${block.tingkat}`,
			marginX,
			14
		);

		doc.setFont('helvetica', 'normal');
		doc.setFontSize(9);
		doc.setTextColor(60, 60, 60);
		doc.text(
			`${getModeSubtitle(matrixMode)}  •  Periode: ${tahunAjaran || '-'} (Semester ${semester})  •  Dicetak: ${printedTime}`,
			marginX,
			19.5
		);

		// Legend ringkas
		const legends = [
			{ label: '100% Lengkap', rgb: PDF_STATUS_RGB.selesai.bg },
			{ label: 'Parsial', rgb: PDF_STATUS_RGB.parsial.bg },
			{ label: 'Belum', rgb: PDF_STATUS_RGB.belum.bg },
			{ label: '— Tidak Diajar', rgb: [243, 244, 246] },
		];
		let legX = marginX;
		const legY = 22.5;
		doc.setFontSize(7.5);
		doc.setFont('helvetica', 'bold');
		legends.forEach((leg) => {
			const w = doc.getTextWidth(leg.label) + 5;
			doc.setFillColor(...leg.rgb);
			doc.setDrawColor(0, 0, 0);
			doc.rect(legX, legY, w, 5, 'FD');
			doc.setTextColor(17, 24, 39);
			doc.text(leg.label, legX + w / 2, legY + 3.4, { align: 'center' });
			legX += w + 2.5;
		});
		if (matrixMode === 'both') {
			doc.setTextColor(55, 65, 81);
			doc.text('A = Kuantitatif (Angka)   D = Kualitatif (Deskripsi)', legX + 2, legY + 3.4);
		}

		// Susun head & body
		const head = [['Mata Pelajaran', ...block.kelas.map((k) => k.nama_kelas)]];
		const body = [];
		const rowMeta = []; // metadata per baris untuk styling & custom cell drawing

		mapels.forEach((m) => {
			const label =
				m.nama_resmi && m.nama_resmi !== m.mapel ? `${m.mapel}\n(${m.nama_resmi})` : m.mapel;
			const rowCells = [label];
			const cellRefs = [null];
			block.kelas.forEach((k) => {
				const cell = cells[`${k.id}__${m.id}`] || null;
				cellRefs.push(cell);
				if (!cell) {
					rowCells.push('—');
				} else if (matrixMode === 'kuan') {
					rowCells.push(`${cell.kuan_count}/${cell.total_siswa}`);
				} else if (matrixMode === 'kual') {
					rowCells.push(`${cell.kual_count}/${cell.total_siswa}`);
				} else {
					rowCells.push(''); // Digambar kustom lewat didDrawCell sebagai 2 kotak A & D
				}
			});
			body.push(rowCells);
			rowMeta.push({ type: 'mapel', cellRefs });
		});

		if (waliRows.length > 0) {
			const dividerRow = [
				{
					content: 'EKSTRAKURIKULER & DATA WALI KELAS',
					colSpan: 1 + block.kelas.length,
					styles: {
						fillColor: [204, 251, 241],
						textColor: [19, 78, 74],
						fontStyle: 'bold',
						halign: 'left',
					},
				},
			];
			body.push(dividerRow);
			rowMeta.push({ type: 'divider', cellRefs: [] });

			waliRows.forEach((wRow) => {
				const rowCells = [`${wRow.label}${wRow.sublabel ? `\n(${wRow.sublabel})` : ''}`];
				const cellRefs = [null];
				block.kelas.forEach((k) => {
					const cell = waliCells[`${k.id}__${wRow.id}`] || null;
					cellRefs.push(cell);
					rowCells.push(cell ? `${cell.count}/${cell.total_siswa}` : '—');
				});
				body.push(rowCells);
				rowMeta.push({ type: 'wali', cellRefs });
			});
		}

		const firstColW = 54;
		const availClassW = Math.max(18, (pageWidth - marginX * 2 - firstColW) / block.kelas.length);
		const columnStyles = { 0: { cellWidth: firstColW, halign: 'left', fontStyle: 'bold' } };
		block.kelas.forEach((_, idx) => {
			columnStyles[idx + 1] = { cellWidth: availClassW, halign: 'center' };
		});

		autoTable(doc, {
			startY: 30,
			margin: { left: marginX, right: marginX, bottom: 14 },
			head,
			body,
			theme: 'grid',
			styles: {
				font: 'helvetica',
				fontSize: 7.5,
				cellPadding: 1.8,
				lineColor: [0, 0, 0],
				lineWidth: 0.25,
				valign: 'middle',
				textColor: [17, 24, 39],
			},
			headStyles: {
				fillColor: [254, 240, 138],
				textColor: [0, 0, 0],
				fontStyle: 'bold',
				halign: 'center',
				fontSize: 8.5,
			},
			columnStyles,
			didParseCell: (data) => {
				if (data.section !== 'body') return;
				const meta = rowMeta[data.row.index];
				if (!meta || meta.type === 'divider' || data.column.index === 0) return;

				const cell = meta.cellRefs[data.column.index];
				if (!cell) {
					data.cell.styles.fillColor = [243, 244, 246];
					data.cell.styles.textColor = [156, 163, 175];
					data.cell.styles.fontStyle = 'bold';
					return;
				}

				if (meta.type === 'wali') {
					const pal = PDF_STATUS_RGB[cell.status] || PDF_STATUS_RGB.belum;
					data.cell.styles.fillColor = pal.bg;
					data.cell.styles.textColor = pal.text;
					data.cell.styles.fontStyle = 'bold';
					return;
				}

				if (matrixMode === 'kuan' || matrixMode === 'kual') {
					const st = matrixMode === 'kuan' ? cell.kuan_status : cell.kual_status;
					const pal = PDF_STATUS_RGB[st] || PDF_STATUS_RGB.belum;
					data.cell.styles.fillColor = pal.bg;
					data.cell.styles.textColor = pal.text;
					data.cell.styles.fontStyle = 'bold';
				}
			},
			didDrawCell: (data) => {
				if (data.section !== 'body' || matrixMode !== 'both') return;
				const meta = rowMeta[data.row.index];
				if (!meta || meta.type !== 'mapel' || data.column.index === 0) return;

				const cell = meta.cellRefs[data.column.index];
				if (!cell) return;

				const kuanPal = PDF_STATUS_RGB[cell.kuan_status] || PDF_STATUS_RGB.belum;
				const kualPal = PDF_STATUS_RGB[cell.kual_status] || PDF_STATUS_RGB.belum;

				const boxH = Math.min(5.2, data.cell.height - 2);
				const boxW = Math.min(7.5, (data.cell.width - 4) / 2);
				const gap = 1.4;
				const totalW = boxW * 2 + gap;
				const x1 = data.cell.x + (data.cell.width - totalW) / 2;
				const x2 = x1 + boxW + gap;
				const y = data.cell.y + (data.cell.height - boxH) / 2;

				doc.setDrawColor(0, 0, 0);
				doc.setLineWidth(0.2);

				doc.setFillColor(...kuanPal.bg);
				doc.rect(x1, y, boxW, boxH, 'FD');
				doc.setTextColor(...kuanPal.text);
				doc.setFont('helvetica', 'bold');
				doc.setFontSize(7);
				doc.text('A', x1 + boxW / 2, y + boxH * 0.68, { align: 'center' });

				doc.setFillColor(...kualPal.bg);
				doc.rect(x2, y, boxW, boxH, 'FD');
				doc.setTextColor(...kualPal.text);
				doc.text('D', x2 + boxW / 2, y + boxH * 0.68, { align: 'center' });
			},
		});

		if (summary) {
			const finalY = Math.min(
				doc.internal.pageSize.getHeight() - 6,
				(doc.lastAutoTable?.finalY || 190) + 6
			);
			doc.setFont('helvetica', 'bold');
			doc.setFontSize(8);
			doc.setTextColor(55, 65, 81);
			doc.text(
				`Ringkasan Sekolah: Kuantitatif Selesai ${summary.mapel_kuantitatif_selesai}/${summary.total_mapel_kelas} (${summary.persen_kuantitatif}%)  •  Kualitatif Selesai ${summary.mapel_kualitatif_selesai}/${summary.total_mapel_kelas} (${summary.persen_kualitatif}%)  •  Kelas Selesai Print ${summary.kelas_printed_complete}/${summary.total_kelas}`,
				marginX,
				finalY
			);
		}
	});

	const safeTa = String(tahunAjaran || 'periode').replace(/[^\w.-]+/g, '-');
	const tingkatTag = selectedTingkat && selectedTingkat !== 'ALL' ? `Kelas_${selectedTingkat}` : 'SemuaTingkat';
	const filename = `Matriks_ERapor_${getModeFileTag(matrixMode)}_${tingkatTag}_${safeTa}_Sem${semester}.pdf`;
	doc.save(filename);
	return filename;
}
