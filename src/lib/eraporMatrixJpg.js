import { extractTingkat } from '@/utils/erapor';

const PADDING = 32;
const HEADER_HEIGHT = 78;
const LEGEND_HEIGHT = 38;
const FOOTER_HEIGHT = 40;
const FIRST_COL_WIDTH = 260;
const CLASS_COL_WIDTH = 104;
const TABLE_HEADER_HEIGHT = 40;
const WALI_DIVIDER_HEIGHT = 30;
const ROW_HEIGHT = 48;
const BLOCK_TITLE_HEIGHT = 30;
const BLOCK_GAP = 26;

const STATUS_STYLE = {
	selesai: { bg: '#A7F3D0', text: '#064E3B' },
	parsial: { bg: '#FDE68A', text: '#78350F' },
	belum: { bg: '#FECDD3', text: '#881337' },
};

function getTingkatLabel(k) {
	if (k?.tingkat === 'VII' || k?.tingkat === 'VIII' || k?.tingkat === 'IX') {
		return k.tingkat;
	}
	const num = extractTingkat(k?.nama_kelas || '');
	if (num === 8) return 'VIII';
	if (num === 9) return 'IX';
	return 'VII';
}

function sortKelasListOrder(list = []) {
	return list.slice().sort((a, b) => {
		const ta = extractTingkat(a?.nama_kelas);
		const tb = extractTingkat(b?.nama_kelas);
		if (ta !== tb) return ta - tb;
		return String(a?.nama_kelas || '').localeCompare(String(b?.nama_kelas || ''), 'id', {
			numeric: true,
			sensitivity: 'base',
		});
	});
}

/**
 * Mengelompokkan daftar kelas matriks menjadi blok urut VII -> VIII -> IX.
 */
export function groupMatrixClassesByTingkat(kelasList = []) {
	const groups = { VII: [], VIII: [], IX: [] };
	sortKelasListOrder(kelasList).forEach((k) => {
		const t = getTingkatLabel(k);
		if (groups[t]) groups[t].push(k);
	});
	return ['VII', 'VIII', 'IX']
		.filter((t) => groups[t].length > 0)
		.map((t) => ({
			tingkat: t,
			label: `Kelas ${t}`,
			kelas: groups[t],
		}));
}

/**
 * Menyaring baris mapel dan wali_rows agar hanya menampilkan baris yang memiliki minimal 1 sel aktif
 * pada subset kelas tertentu (mis. menyembunyikan Aswaja di blok Kelas VII & VIII).
 */
export function filterMatrixRowsForKelasSubset(matrix, kelasSubset = []) {
	const mapels = matrix?.mapels || [];
	const cells = matrix?.cells || {};
	const waliRows = matrix?.wali_rows || [];
	const waliCells = matrix?.wali_cells || {};

	if (!kelasSubset || kelasSubset.length === 0) {
		return { mapels, wali_rows: waliRows };
	}

	const filteredMapels = mapels.filter((m) =>
		kelasSubset.some((k) => Boolean(cells[`${k.id}__${m.id}`]))
	);
	const filteredWaliRows = waliRows.filter((r) =>
		kelasSubset.some((k) => Boolean(waliCells[`${k.id}__${r.id}`]))
	);

	return {
		mapels: filteredMapels.length > 0 ? filteredMapels : mapels,
		wali_rows: filteredWaliRows,
	};
}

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

function drawRoundedRect(ctx, x, y, w, h, r) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.lineTo(x + w - radius, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
	ctx.lineTo(x + w, y + h - radius);
	ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
	ctx.lineTo(x + radius, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
	ctx.lineTo(x, y + radius);
	ctx.quadraticCurveTo(x, y, x + radius, y);
	ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
	const str = String(text || '');
	if (!str) return '';
	if (ctx.measureText(str).width <= maxWidth) return str;
	let out = str;
	while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
		out = out.slice(0, -1);
	}
	return `${out}...`;
}

function computeSingleBlockTableSize({ mapelCount = 0, kelasCount = 0, waliRowCount = 0 }) {
	const safeMapel = Math.max(0, Number(mapelCount) || 0);
	const safeKelas = Math.max(0, Number(kelasCount) || 0);
	const safeWali = Math.max(0, Number(waliRowCount) || 0);
	const waliSectionHeaderHeight = safeWali > 0 ? WALI_DIVIDER_HEIGHT : 0;
	const tableWidth = FIRST_COL_WIDTH + safeKelas * CLASS_COL_WIDTH;
	const tableHeight =
		TABLE_HEADER_HEIGHT + safeMapel * ROW_HEIGHT + waliSectionHeaderHeight + safeWali * ROW_HEIGHT;
	return { tableWidth, tableHeight, waliSectionHeaderHeight };
}

/**
 * Menghitung dimensi kanvas tabel matriks Mapel × Kelas (mendukung 1 blok atau susun vertikal multi-blok).
 */
export function computeMatrixCanvasMetrics({
	mapelCount = 0,
	kelasCount = 0,
	waliRowCount = 0,
	blocks = null,
} = {}) {
	if (Array.isArray(blocks) && blocks.length > 0) {
		const isMulti = blocks.length > 1;
		let maxTableWidth = 0;
		let totalBlocksHeight = 0;
		const blockMetrics = blocks.map((b, idx) => {
			const sz = computeSingleBlockTableSize(b);
			if (sz.tableWidth > maxTableWidth) maxTableWidth = sz.tableWidth;
			totalBlocksHeight += (isMulti ? BLOCK_TITLE_HEIGHT : 0) + sz.tableHeight;
			if (idx < blocks.length - 1) totalBlocksHeight += BLOCK_GAP;
			return sz;
		});
		const width = Math.max(maxTableWidth + PADDING * 2, 820);
		const height = PADDING * 2 + HEADER_HEIGHT + LEGEND_HEIGHT + totalBlocksHeight + FOOTER_HEIGHT;
		return {
			width,
			height,
			tableWidth: maxTableWidth,
			tableHeight: totalBlocksHeight,
			blockMetrics,
			firstColWidth: FIRST_COL_WIDTH,
			classColWidth: CLASS_COL_WIDTH,
			rowHeight: ROW_HEIGHT,
			tableHeaderHeight: TABLE_HEADER_HEIGHT,
			waliSectionHeaderHeight: blockMetrics[0]?.waliSectionHeaderHeight || 0,
			padding: PADDING,
			headerHeight: HEADER_HEIGHT,
			legendHeight: LEGEND_HEIGHT,
			footerHeight: FOOTER_HEIGHT,
		};
	}

	const { tableWidth, tableHeight, waliSectionHeaderHeight } = computeSingleBlockTableSize({
		mapelCount,
		kelasCount,
		waliRowCount,
	});
	const width = Math.max(tableWidth + PADDING * 2, 820);
	const height = PADDING * 2 + HEADER_HEIGHT + LEGEND_HEIGHT + tableHeight + FOOTER_HEIGHT;
	return {
		width,
		height,
		tableWidth,
		tableHeight,
		firstColWidth: FIRST_COL_WIDTH,
		classColWidth: CLASS_COL_WIDTH,
		rowHeight: ROW_HEIGHT,
		tableHeaderHeight: TABLE_HEADER_HEIGHT,
		waliSectionHeaderHeight,
		padding: PADDING,
		headerHeight: HEADER_HEIGHT,
		legendHeight: LEGEND_HEIGHT,
		footerHeight: FOOTER_HEIGHT,
	};
}

function drawHeaderAndLegend(ctx, { startX, matrixMode, tahunAjaran, semester, titleSuffix = '' }) {
	let curY = PADDING;

	ctx.fillStyle = '#000000';
	ctx.font = 'bold 20px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
	ctx.textAlign = 'left';
	ctx.textBaseline = 'top';
	ctx.fillText(
		`MATRIKS KELENGKAPAN E-RAPOR (MAPEL × KELAS)${titleSuffix ? ` ${titleSuffix}` : ''}`,
		startX,
		curY
	);

	ctx.fillStyle = '#374151';
	ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
	ctx.fillText(
		`${getModeSubtitle(matrixMode)}  •  Periode: ${tahunAjaran || '-'} (Semester ${semester})`,
		startX,
		curY + 28
	);

	const printedLabel = `Dicetak: ${new Date().toLocaleString('id-ID', {
		day: '2-digit',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
	})}`;
	ctx.fillStyle = '#6B7280';
	ctx.font = '600 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
	ctx.fillText(printedLabel, startX, curY + 50);

	curY += HEADER_HEIGHT;

	const legendItems = [
		{ label: '100% Lengkap', bg: '#A7F3D0' },
		{ label: 'Parsial', bg: '#FDE68A' },
		{ label: 'Belum', bg: '#FECDD3' },
		{ label: '— Tidak Diajar', bg: '#F3F4F6' },
	];

	let legX = startX;
	ctx.font = 'bold 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
	legendItems.forEach((item) => {
		const textW = ctx.measureText(item.label).width;
		const boxW = textW + 18;
		drawRoundedRect(ctx, legX, curY, boxW, 24, 6);
		ctx.fillStyle = item.bg;
		ctx.fill();
		ctx.strokeStyle = '#000000';
		ctx.lineWidth = 1.2;
		ctx.stroke();

		ctx.fillStyle = '#111827';
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'center';
		ctx.fillText(item.label, legX + boxW / 2, curY + 12);
		legX += boxW + 10;
	});

	if (matrixMode === 'both') {
		ctx.fillStyle = '#374151';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.font = 'bold 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.fillText('A = Kuantitatif (Angka)   D = Kualitatif (Deskripsi)', legX + 6, curY + 12);
	}

	return curY + LEGEND_HEIGHT;
}

function drawMatrixTableBlock(
	ctx,
	{ startX, startY, mapels, kelas, cells, waliRows, waliCells, matrixMode, blockTitle = '' }
) {
	let tableTopY = startY;
	const { tableWidth, tableHeight } = computeSingleBlockTableSize({
		mapelCount: mapels.length,
		kelasCount: kelas.length,
		waliRowCount: waliRows.length,
	});

	if (blockTitle) {
		ctx.fillStyle = '#111827';
		ctx.font = 'bold 15px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillText(blockTitle, startX, tableTopY + BLOCK_TITLE_HEIGHT / 2);
		tableTopY += BLOCK_TITLE_HEIGHT;
	}

	// Table Header
	ctx.fillStyle = '#FEF08A';
	ctx.fillRect(startX, tableTopY, tableWidth, TABLE_HEADER_HEIGHT);
	ctx.strokeStyle = '#000000';
	ctx.lineWidth = 1.5;
	ctx.strokeRect(startX, tableTopY, tableWidth, TABLE_HEADER_HEIGHT);

	ctx.fillStyle = '#000000';
	ctx.font = 'bold 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
	ctx.textAlign = 'left';
	ctx.textBaseline = 'middle';
	ctx.fillText('MATA PELAJARAN', startX + 12, tableTopY + TABLE_HEADER_HEIGHT / 2);

	kelas.forEach((k, colIdx) => {
		const colX = startX + FIRST_COL_WIDTH + colIdx * CLASS_COL_WIDTH;
		ctx.beginPath();
		ctx.moveTo(colX, tableTopY);
		ctx.lineTo(colX, tableTopY + TABLE_HEADER_HEIGHT);
		ctx.strokeStyle = colIdx === 0 ? '#000000' : 'rgba(0,0,0,0.35)';
		ctx.lineWidth = colIdx === 0 ? 1.5 : 1;
		ctx.stroke();

		ctx.fillStyle = '#000000';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.fillText(
			truncateText(ctx, k.nama_kelas, CLASS_COL_WIDTH - 10),
			colX + CLASS_COL_WIDTH / 2,
			tableTopY + TABLE_HEADER_HEIGHT / 2
		);
	});

	const rowsStartY = tableTopY + TABLE_HEADER_HEIGHT;

	// Mapel Rows
	mapels.forEach((m, rowIdx) => {
		const rowY = rowsStartY + rowIdx * ROW_HEIGHT;
		ctx.fillStyle = rowIdx % 2 === 0 ? '#FFFFFF' : '#FAFAFA';
		ctx.fillRect(startX, rowY, tableWidth, ROW_HEIGHT);

		ctx.beginPath();
		ctx.moveTo(startX, rowY + ROW_HEIGHT);
		ctx.lineTo(startX + tableWidth, rowY + ROW_HEIGHT);
		ctx.strokeStyle = '#D1D5DB';
		ctx.lineWidth = 1;
		ctx.stroke();

		const hasResmi = m.nama_resmi && m.nama_resmi !== m.mapel;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = '#000000';
		ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.fillText(
			truncateText(ctx, m.mapel, FIRST_COL_WIDTH - 22),
			startX + 12,
			hasResmi ? rowY + 16 : rowY + ROW_HEIGHT / 2
		);
		if (hasResmi) {
			ctx.fillStyle = '#4B5563';
			ctx.font = '600 11px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
			ctx.fillText(truncateText(ctx, m.nama_resmi, FIRST_COL_WIDTH - 22), startX + 12, rowY + 34);
		}

		kelas.forEach((k, colIdx) => {
			const colX = startX + FIRST_COL_WIDTH + colIdx * CLASS_COL_WIDTH;
			const cell = cells[`${k.id}__${m.id}`];

			if (!cell) {
				ctx.fillStyle = '#F3F4F6';
				ctx.fillRect(colX, rowY, CLASS_COL_WIDTH, ROW_HEIGHT - 1);
				ctx.fillStyle = '#9CA3AF';
				ctx.font = 'bold 14px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText('—', colX + CLASS_COL_WIDTH / 2, rowY + ROW_HEIGHT / 2);
			} else if (matrixMode === 'kuan' || matrixMode === 'kual') {
				const st = matrixMode === 'kuan' ? cell.kuan_status : cell.kual_status;
				const cnt = matrixMode === 'kuan' ? cell.kuan_count : cell.kual_count;
				const palette = STATUS_STYLE[st] || STATUS_STYLE.belum;
				const badgeW = CLASS_COL_WIDTH - 16;
				const badgeH = 26;
				const bx = colX + 8;
				const by = rowY + (ROW_HEIGHT - badgeH) / 2;

				drawRoundedRect(ctx, bx, by, badgeW, badgeH, 6);
				ctx.fillStyle = palette.bg;
				ctx.fill();
				ctx.strokeStyle = '#000000';
				ctx.lineWidth = 1.2;
				ctx.stroke();

				ctx.fillStyle = palette.text;
				ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText(`${cnt}/${cell.total_siswa}`, colX + CLASS_COL_WIDTH / 2, rowY + ROW_HEIGHT / 2);
			} else {
				const kuanPal = STATUS_STYLE[cell.kuan_status] || STATUS_STYLE.belum;
				const kualPal = STATUS_STYLE[cell.kual_status] || STATUS_STYLE.belum;
				const badgeW = 34;
				const badgeH = 26;
				const gap = 7;
				const totalGroupW = badgeW * 2 + gap;
				const bx1 = colX + (CLASS_COL_WIDTH - totalGroupW) / 2;
				const bx2 = bx1 + badgeW + gap;
				const by = rowY + (ROW_HEIGHT - badgeH) / 2;

				drawRoundedRect(ctx, bx1, by, badgeW, badgeH, 6);
				ctx.fillStyle = kuanPal.bg;
				ctx.fill();
				ctx.strokeStyle = '#000000';
				ctx.lineWidth = 1.2;
				ctx.stroke();

				ctx.fillStyle = kuanPal.text;
				ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText('A', bx1 + badgeW / 2, rowY + ROW_HEIGHT / 2);

				drawRoundedRect(ctx, bx2, by, badgeW, badgeH, 6);
				ctx.fillStyle = kualPal.bg;
				ctx.fill();
				ctx.strokeStyle = '#000000';
				ctx.lineWidth = 1.2;
				ctx.stroke();

				ctx.fillStyle = kualPal.text;
				ctx.fillText('D', bx2 + badgeW / 2, rowY + ROW_HEIGHT / 2);
			}

			ctx.beginPath();
			ctx.moveTo(colX, rowY);
			ctx.lineTo(colX, rowY + ROW_HEIGHT);
			ctx.strokeStyle = colIdx === 0 ? '#000000' : '#E5E7EB';
			ctx.lineWidth = colIdx === 0 ? 1.5 : 1;
			ctx.stroke();
		});
	});

	// Wali Kelas & Ekskul Rows
	if (waliRows.length > 0) {
		const dividerY = rowsStartY + mapels.length * ROW_HEIGHT;
		ctx.fillStyle = '#CCFBF1';
		ctx.fillRect(startX, dividerY, tableWidth, WALI_DIVIDER_HEIGHT);
		ctx.strokeStyle = '#000000';
		ctx.lineWidth = 1.5;
		ctx.strokeRect(startX, dividerY, tableWidth, WALI_DIVIDER_HEIGHT);

		ctx.fillStyle = '#134E4A';
		ctx.font = 'bold 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillText(
			'EKSTRAKURIKULER & DATA WALI KELAS',
			startX + 12,
			dividerY + WALI_DIVIDER_HEIGHT / 2
		);

		const waliStartY = dividerY + WALI_DIVIDER_HEIGHT;
		waliRows.forEach((wRow, rowIdx) => {
			const rowY = waliStartY + rowIdx * ROW_HEIGHT;
			ctx.fillStyle = rowIdx % 2 === 0 ? '#FFFFFF' : '#F0FDFA';
			ctx.fillRect(startX, rowY, tableWidth, ROW_HEIGHT);

			ctx.beginPath();
			ctx.moveTo(startX, rowY + ROW_HEIGHT);
			ctx.lineTo(startX + tableWidth, rowY + ROW_HEIGHT);
			ctx.strokeStyle = '#D1D5DB';
			ctx.lineWidth = 1;
			ctx.stroke();

			ctx.textAlign = 'left';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = '#000000';
			ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
			ctx.fillText(
				truncateText(ctx, wRow.label, FIRST_COL_WIDTH - 22),
				startX + 12,
				wRow.sublabel ? rowY + 16 : rowY + ROW_HEIGHT / 2
			);
			if (wRow.sublabel) {
				ctx.fillStyle = '#0F766E';
				ctx.font = '600 11px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
				ctx.fillText(truncateText(ctx, wRow.sublabel, FIRST_COL_WIDTH - 22), startX + 12, rowY + 34);
			}

			kelas.forEach((k, colIdx) => {
				const colX = startX + FIRST_COL_WIDTH + colIdx * CLASS_COL_WIDTH;
				const cell = waliCells[`${k.id}__${wRow.id}`];

				if (!cell) {
					ctx.fillStyle = '#F3F4F6';
					ctx.fillRect(colX, rowY, CLASS_COL_WIDTH, ROW_HEIGHT - 1);
					ctx.fillStyle = '#9CA3AF';
					ctx.font = 'bold 14px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
					ctx.textAlign = 'center';
					ctx.textBaseline = 'middle';
					ctx.fillText('—', colX + CLASS_COL_WIDTH / 2, rowY + ROW_HEIGHT / 2);
				} else {
					const palette = STATUS_STYLE[cell.status] || STATUS_STYLE.belum;
					const badgeW = CLASS_COL_WIDTH - 16;
					const badgeH = 26;
					const bx = colX + 8;
					const by = rowY + (ROW_HEIGHT - badgeH) / 2;

					drawRoundedRect(ctx, bx, by, badgeW, badgeH, 6);
					ctx.fillStyle = palette.bg;
					ctx.fill();
					ctx.strokeStyle = '#000000';
					ctx.lineWidth = 1.2;
					ctx.stroke();

					ctx.fillStyle = palette.text;
					ctx.font = 'bold 13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
					ctx.textAlign = 'center';
					ctx.textBaseline = 'middle';
					ctx.fillText(`${cell.count}/${cell.total_siswa}`, colX + CLASS_COL_WIDTH / 2, rowY + ROW_HEIGHT / 2);
				}

				ctx.beginPath();
				ctx.moveTo(colX, rowY);
				ctx.lineTo(colX, rowY + ROW_HEIGHT);
				ctx.strokeStyle = colIdx === 0 ? '#000000' : '#E5E7EB';
				ctx.lineWidth = colIdx === 0 ? 1.5 : 1;
				ctx.stroke();
			});
		});
	}

	ctx.strokeStyle = '#000000';
	ctx.lineWidth = 1.5;
	ctx.strokeRect(startX, tableTopY, tableWidth, tableHeight);

	return tableTopY + tableHeight;
}

function triggerPngDownload(canvas, filename) {
	const dataUrl = canvas.toDataURL('image/png');
	const link = document.createElement('a');
	link.href = dataUrl;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
}

/**
 * Merender satu tabel Matriks Mapel × Kelas ke HTML5 Canvas dan mengunduh gambar PNG lossless.
 */
export function exportMatrixTableToJpg({
	matrix,
	matrixMode = 'both',
	tahunAjaran = '',
	semester = 1,
	summary = null,
	titleSuffix = '',
	fileSuffix = '',
} = {}) {
	if (typeof document === 'undefined') {
		throw new Error('Export PNG hanya tersedia di browser.');
	}
	const mapels = matrix?.mapels || [];
	const kelas = sortKelasListOrder(matrix?.kelas || []);
	const cells = matrix?.cells || {};
	const waliRows = matrix?.wali_rows || [];
	const waliCells = matrix?.wali_cells || {};

	if (mapels.length === 0 || kelas.length === 0) {
		throw new Error('Data matriks Mapel × Kelas masih kosong.');
	}

	const metrics = computeMatrixCanvasMetrics({
		mapelCount: mapels.length,
		kelasCount: kelas.length,
		waliRowCount: waliRows.length,
	});
	const scale = 2;

	const canvas = document.createElement('canvas');
	canvas.width = metrics.width * scale;
	canvas.height = metrics.height * scale;

	const ctx = canvas.getContext('2d');
	if (!ctx) {
		throw new Error('Canvas 2D tidak didukung pada browser ini.');
	}

	ctx.scale(scale, scale);
	ctx.fillStyle = '#FFFFFF';
	ctx.fillRect(0, 0, metrics.width, metrics.height);

	const startX = PADDING;
	const contentStartY = drawHeaderAndLegend(ctx, {
		startX,
		matrixMode,
		tahunAjaran,
		semester,
		titleSuffix,
	});

	const tableBottomY = drawMatrixTableBlock(ctx, {
		startX,
		startY: contentStartY,
		mapels,
		kelas,
		cells,
		waliRows,
		waliCells,
		matrixMode,
	});

	if (summary) {
		const footerY = tableBottomY + 16;
		ctx.fillStyle = '#374151';
		ctx.font = 'bold 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'top';
		const footerText = `Ringkasan: Kuantitatif Selesai ${summary.mapel_kuantitatif_selesai}/${summary.total_mapel_kelas} (${summary.persen_kuantitatif}%)  •  Kualitatif Selesai ${summary.mapel_kualitatif_selesai}/${summary.total_mapel_kelas} (${summary.persen_kualitatif}%)  •  Kelas Selesai Print ${summary.kelas_printed_complete}/${summary.total_kelas}`;
		ctx.fillText(footerText, startX, footerY);
	}

	const safeTa = String(tahunAjaran || 'periode').replace(/[^\w.-]+/g, '-');
	const suffixPart = fileSuffix ? `_${fileSuffix}` : '';
	const filename = `Matriks_ERapor_${getModeFileTag(matrixMode)}${suffixPart}_${safeTa}_Sem${semester}.png`;
	triggerPngDownload(canvas, filename);
	return filename;
}

/**
 * Mengekspor gambar PNG terpisah per tingkat (Kelas VII, VIII, IX) agar tajam dan lossless.
 */
export async function exportMatrixPerTingkatToJpg({
	matrix,
	matrixMode = 'both',
	tahunAjaran = '',
	semester = 1,
	summary = null,
	selectedTingkat = 'ALL',
} = {}) {
	if (typeof document === 'undefined') {
		throw new Error('Export PNG hanya tersedia di browser.');
	}
	const allBlocks = groupMatrixClassesByTingkat(matrix?.kelas || []);
	const blocks =
		selectedTingkat && selectedTingkat !== 'ALL'
			? allBlocks.filter((b) => b.tingkat === selectedTingkat)
			: allBlocks;

	if (blocks.length === 0 || (matrix?.mapels || []).length === 0) {
		throw new Error('Data matriks Mapel × Kelas masih kosong.');
	}

	const filenames = [];
	for (let i = 0; i < blocks.length; i += 1) {
		const block = blocks[i];
		const sliced = filterMatrixRowsForKelasSubset(matrix, block.kelas);
		const fname = exportMatrixTableToJpg({
			matrix: {
				...matrix,
				kelas: block.kelas,
				mapels: sliced.mapels,
				wali_rows: sliced.wali_rows,
			},
			matrixMode,
			tahunAjaran,
			semester,
			summary,
			titleSuffix: `— KELAS ${block.tingkat}`,
			fileSuffix: `Kelas_${block.tingkat}`,
		});
		filenames.push(fname);
		if (i < blocks.length - 1) {
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
	}

	return filenames;
}

/**
 * Mengekspor 1 gambar PNG tersusun vertikal per blok tingkat (VII → VIII → IX) agar lebar kolom tetap lega.
 */
export function exportMatrixStackedToJpg({
	matrix,
	matrixMode = 'both',
	tahunAjaran = '',
	semester = 1,
	summary = null,
	selectedTingkat = 'ALL',
} = {}) {
	if (typeof document === 'undefined') {
		throw new Error('Export PNG hanya tersedia di browser.');
	}
	const allBlocks = groupMatrixClassesByTingkat(matrix?.kelas || []);
	const blocks =
		selectedTingkat && selectedTingkat !== 'ALL'
			? allBlocks.filter((b) => b.tingkat === selectedTingkat)
			: allBlocks;

	if (blocks.length === 0 || (matrix?.mapels || []).length === 0) {
		throw new Error('Data matriks Mapel × Kelas masih kosong.');
	}

	if (blocks.length === 1) {
		const b = blocks[0];
		const sliced = filterMatrixRowsForKelasSubset(matrix, b.kelas);
		return exportMatrixTableToJpg({
			matrix: {
				...matrix,
				kelas: b.kelas,
				mapels: sliced.mapels,
				wali_rows: sliced.wali_rows,
			},
			matrixMode,
			tahunAjaran,
			semester,
			summary,
			titleSuffix: `— KELAS ${b.tingkat}`,
			fileSuffix: `Kelas_${b.tingkat}`,
		});
	}

	const preparedBlocks = blocks.map((b) => {
		const sliced = filterMatrixRowsForKelasSubset(matrix, b.kelas);
		return {
			...b,
			mapels: sliced.mapels,
			wali_rows: sliced.wali_rows,
			mapelCount: sliced.mapels.length,
			kelasCount: b.kelas.length,
			waliRowCount: sliced.wali_rows.length,
		};
	});

	const metrics = computeMatrixCanvasMetrics({ blocks: preparedBlocks });
	const scale = 2;

	const canvas = document.createElement('canvas');
	canvas.width = metrics.width * scale;
	canvas.height = metrics.height * scale;

	const ctx = canvas.getContext('2d');
	if (!ctx) {
		throw new Error('Canvas 2D tidak didukung pada browser ini.');
	}

	ctx.scale(scale, scale);
	ctx.fillStyle = '#FFFFFF';
	ctx.fillRect(0, 0, metrics.width, metrics.height);

	const startX = PADDING;
	let curY = drawHeaderAndLegend(ctx, {
		startX,
		matrixMode,
		tahunAjaran,
		semester,
		titleSuffix: '(SUSUN VERTIKAL PER TINGKAT)',
	});

	preparedBlocks.forEach((b, idx) => {
		const bottomY = drawMatrixTableBlock(ctx, {
			startX,
			startY: curY,
			mapels: b.mapels,
			kelas: b.kelas,
			cells: matrix?.cells || {},
			waliRows: b.wali_rows,
			waliCells: matrix?.wali_cells || {},
			matrixMode,
			blockTitle: `KELAS ${b.tingkat} (${b.kelas.length} Rombel)`,
		});
		curY = bottomY + (idx < preparedBlocks.length - 1 ? BLOCK_GAP : 0);
	});

	if (summary) {
		const footerY = curY + 16;
		ctx.fillStyle = '#374151';
		ctx.font = 'bold 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'top';
		const footerText = `Ringkasan: Kuantitatif Selesai ${summary.mapel_kuantitatif_selesai}/${summary.total_mapel_kelas} (${summary.persen_kuantitatif}%)  •  Kualitatif Selesai ${summary.mapel_kualitatif_selesai}/${summary.total_mapel_kelas} (${summary.persen_kualitatif}%)  •  Kelas Selesai Print ${summary.kelas_printed_complete}/${summary.total_kelas}`;
		ctx.fillText(footerText, startX, footerY);
	}

	const safeTa = String(tahunAjaran || 'periode').replace(/[^\w.-]+/g, '-');
	const filename = `Matriks_ERapor_${getModeFileTag(matrixMode)}_SusunVertikal_${safeTa}_Sem${semester}.png`;
	triggerPngDownload(canvas, filename);
	return filename;
}
