import * as XLSX from 'xlsx-js-style';

const THIN_BORDER = {
	top: { style: 'thin', color: { rgb: 'CBD5E1' } },
	bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
	left: { style: 'thin', color: { rgb: 'CBD5E1' } },
	right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

const HEADER_BORDER = {
	top: { style: 'thin', color: { rgb: '0F172A' } },
	bottom: { style: 'medium', color: { rgb: '0F172A' } },
	left: { style: 'thin', color: { rgb: '334155' } },
	right: { style: 'thin', color: { rgb: '334155' } },
};

const SUMMARY_BORDER = {
	top: { style: 'medium', color: { rgb: '0F172A' } },
	bottom: { style: 'thin', color: { rgb: '94A3B8' } },
	left: { style: 'thin', color: { rgb: 'CBD5E1' } },
	right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

const CATEGORY_HEADER_STYLES = {
	harian: {
		label: 'Formatif',
		avgFill: '0F766E',
		taskFill: 'CCFBF1',
		taskText: '115E59',
	},
	sumatif: {
		label: 'Sumatif',
		avgFill: '1D4ED8',
		taskFill: 'DBEAFE',
		taskText: '1E3A8A',
	},
	uas: {
		label: 'SAS',
		avgFill: 'B91C1C',
		taskFill: 'FEE2E2',
		taskText: '7F1D1D',
	},
};

function getColumnHeaderColors(col) {
	let fillRgb = '1E293B';
	let textRgb = 'FFFFFF';

	if (col.kind === 'avg' || col.kind === 'task') {
		const catPalette = CATEGORY_HEADER_STYLES[col.catKey || col.key] || CATEGORY_HEADER_STYLES.harian;
		if (col.kind === 'avg') {
			fillRgb = catPalette.avgFill;
			textRgb = 'FFFFFF';
		} else {
			fillRgb = catPalette.taskFill;
			textRgb = catPalette.taskText;
		}
	} else if (col.group === 'poinPos') {
		fillRgb = '047857';
	} else if (col.group === 'poinNeg') {
		fillRgb = 'BE123C';
	} else if (col.group === 'finalOrig') {
		fillRgb = '0F172A';
	} else if (col.group === 'finalConvert') {
		fillRgb = '6D28D9';
	} else if (col.group === 'status') {
		fillRgb = 'B45309';
	}

	return { fillRgb, textRgb };
}

function makeCell(value, style = {}, numFmt) {
	const cell = { v: value, s: style };
	if (typeof value === 'number' && !Number.isNaN(value)) {
		cell.t = 'n';
		if (numFmt) cell.z = numFmt;
	} else {
		cell.t = 's';
	}
	return cell;
}

function setCell(ws, r, c, cellObj) {
	const addr = XLSX.utils.encode_cell({ r, c });
	ws[addr] = cellObj;
}

/**
 * Membangun Workbook Excel ber-style lengkap untuk Rekap & Konversi Nilai E-Rapor.
 */
export function buildRekapNilaiWorkbook({
	studentGrades = [],
	categoryColumnsMeta = [],
	assignments = {},
	taskScoreLookup = new Map(),
	countMissingAsZero = true,
	customConverts = {},
	convertConfig = {},
	calcMethod = 'persentase',
	bobot = { harian: 50, sumatif: 25, uas: 25 },
	kkm = 75,
	namaKelas = 'Kelas',
	namaMapel = 'Mapel',
	semester = 1,
	tahunAjaran = '2026/2027',
} = {}) {
	const hasManualOverrides =
		!convertConfig.useConversion &&
		Object.values(customConverts || {}).some((v) => v !== undefined && v !== '');
	const showRaporAdjustCol = Boolean(convertConfig.useConversion || hasManualOverrides);

	const columns = [
		{ key: 'no', header: 'No', width: 5.5, group: 'meta' },
		{ key: 'nama', header: 'Nama Siswa', width: 32, group: 'meta' },
		{ key: 'nis', header: 'NIS', width: 14, group: 'meta' },
		...categoryColumnsMeta,
		{ key: 'poinPos', header: 'Poin (+)', width: 10.5, group: 'poinPos' },
		{ key: 'poinNeg', header: 'Poin (-)', width: 10.5, group: 'poinNeg' },
		{ key: 'finalOrig', header: 'Nilai Akhir (Asli)', width: 16, group: 'finalOrig' },
		...(showRaporAdjustCol
			? [
					{
						key: 'finalConvert',
						header: convertConfig.useConversion ? 'Nilai Konversi (Rapor)' : 'Nilai Rapor (Penyesuaian)',
						width: 20,
						group: 'finalConvert',
					},
			  ]
			: []),
		{ key: 'status', header: 'Status Rapor', width: 21, group: 'status' },
	];

	const totalCols = columns.length;
	const lastColIdx = totalCols - 1;
	const ws = {};
	const merges = [];
	const rowsMeta = [];

	// --- 1. Banner Judul & Info Akademik (Baris 0..3) ---
	const titleStyle = {
		font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'FFFFFF' } },
		fill: { fgColor: { rgb: '0F172A' } },
		alignment: { horizontal: 'center', vertical: 'center' },
	};
	const subTitleStyle = {
		font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F172A' } },
		fill: { fgColor: { rgb: 'E2E8F0' } },
		alignment: { horizontal: 'center', vertical: 'center' },
	};
	const infoMethodText =
		calcMethod === 'persentase'
			? `Persentase Bobot (Formatif ${bobot.harian}% · Sumatif ${bobot.sumatif}% · SAS ${bobot.uas}%)`
			: 'Rata-rata Sederhana (Semua Tugas)';
	const infoConvertText = convertConfig.useConversion
		? `Konversi Aktif (Aktual ${convertConfig.ncMin}–${convertConfig.ncMax} -> Target ${convertConfig.nhMin}–${convertConfig.nhMax})`
		: 'Konversi Tidak Aktif (Nilai Asli)';
	const paramStyle = {
		font: { name: 'Calibri', sz: 9.5, italic: true, color: { rgb: '78350F' } },
		fill: { fgColor: { rgb: 'FEF3C7' } },
		alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
		border: { bottom: { style: 'thin', color: { rgb: 'F59E0B' } } },
	};

	const bannerRows = [
		{ text: 'REKAPITULASI & KONVERSI NILAI AKHIR E-RAPOR', style: titleStyle, hpt: 28 },
		{
			text: `Kelas: ${namaKelas}   |   Mata Pelajaran: ${namaMapel}   |   Semester ${semester}   |   Tahun Pelajaran ${tahunAjaran}`,
			style: subTitleStyle,
			hpt: 20,
		},
		{
			text: `KKTP / KKM: ${kkm}   |   Metode: ${infoMethodText}   |   ${infoConvertText}`,
			style: paramStyle,
			hpt: 20,
		},
	];

	bannerRows.forEach((b, rIdx) => {
		for (let c = 0; c <= lastColIdx; c++) {
			setCell(ws, rIdx, c, makeCell(c === 0 ? b.text : '', b.style));
		}
		merges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx, c: lastColIdx } });
		rowsMeta[rIdx] = { hpt: b.hpt };
	});

	// Baris 3: spacer kosong
	rowsMeta[3] = { hpt: 8 };

	// --- 2. Header Tabel (Baris 4, atau Baris 4..5 jika ada detail tugas) ---
	const hasTaskSubRow = columns.some((c) => c.kind === 'task');
	const headerRow1Idx = 4;
	const headerRow2Idx = hasTaskSubRow ? 5 : 4;

	const categoryGroups = new Map();
	columns.forEach((col, cIdx) => {
		if (col.kind === 'task' || col.kind === 'avg') {
			const catKey = col.catKey || col.key;
			const existing = categoryGroups.get(catKey) || {
				startCol: cIdx,
				endCol: cIdx,
				taskCount: 0,
				catTitle: col.catTitle,
			};
			existing.endCol = cIdx;
			if (col.kind === 'task') existing.taskCount += 1;
			if (col.catTitle && !existing.catTitle) existing.catTitle = col.catTitle;
			categoryGroups.set(catKey, existing);
		}
	});

	if (!hasTaskSubRow) {
		rowsMeta[headerRow1Idx] = { hpt: 28 };
		columns.forEach((col, cIdx) => {
			const { fillRgb, textRgb } = getColumnHeaderColors(col);
			setCell(
				ws,
				headerRow1Idx,
				cIdx,
				makeCell(col.header, {
					font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: textRgb } },
					fill: { fgColor: { rgb: fillRgb } },
					alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
					border: HEADER_BORDER,
				})
			);
		});
	} else {
		rowsMeta[headerRow1Idx] = { hpt: 24 };
		rowsMeta[headerRow2Idx] = { hpt: 28 };

		columns.forEach((col, cIdx) => {
			const catKey = col.kind === 'task' || col.kind === 'avg' ? col.catKey || col.key : null;
			const group = catKey ? categoryGroups.get(catKey) : null;
			const isExpandedGroup = Boolean(group && group.taskCount > 0);

			if (isExpandedGroup) {
				const catPalette = CATEGORY_HEADER_STYLES[catKey] || CATEGORY_HEADER_STYLES.harian;
				const groupLabel = group.catTitle || catPalette.label;
				const weightSuffix =
					calcMethod === 'persentase' ? ` (${bobot[catKey] ?? 0}% • ${group.taskCount} Tugas)` : ` (${group.taskCount} Tugas)`;
				const topText = cIdx === group.startCol ? `${groupLabel}${weightSuffix}` : '';

				setCell(
					ws,
					headerRow1Idx,
					cIdx,
					makeCell(topText, {
						font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
						fill: { fgColor: { rgb: catPalette.avgFill } },
						alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
						border: HEADER_BORDER,
					})
				);

				if (cIdx === group.startCol && group.endCol > group.startCol) {
					merges.push({ s: { r: headerRow1Idx, c: group.startCol }, e: { r: headerRow1Idx, c: group.endCol } });
				}

				const { fillRgb, textRgb } = getColumnHeaderColors(col);
				const subHeaderText = col.kind === 'avg' ? 'Rata-rata' : col.header;
				setCell(
					ws,
					headerRow2Idx,
					cIdx,
					makeCell(subHeaderText, {
						font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: textRgb } },
						fill: { fgColor: { rgb: fillRgb } },
						alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
						border: HEADER_BORDER,
					})
				);
			} else {
				const { fillRgb, textRgb } = getColumnHeaderColors(col);
				const mergedHeaderStyle = {
					font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: textRgb } },
					fill: { fgColor: { rgb: fillRgb } },
					alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
					border: HEADER_BORDER,
				};
				setCell(ws, headerRow1Idx, cIdx, makeCell(col.header, mergedHeaderStyle));
				setCell(ws, headerRow2Idx, cIdx, makeCell('', mergedHeaderStyle));
				merges.push({ s: { r: headerRow1Idx, c: cIdx }, e: { r: headerRow2Idx, c: cIdx } });
			}
		});
	}

	// --- 3. Baris Data Siswa ---
	const dataStartRow = headerRow2Idx + 1;
	const colValuesForAvg = columns.map(() => []);
	const finalOrigValues = [];
	const finalConvertValues = [];
	let tuntasCount = 0;

	studentGrades.forEach((s, idx) => {
		const rIdx = dataStartRow + idx;
		const isEven = idx % 2 === 1;
		const rowFill = isEven ? 'F8FAFC' : 'FFFFFF';
		rowsMeta[rIdx] = { hpt: 20 };

		const baseCenterStyle = {
			font: { name: 'Calibri', sz: 10, color: { rgb: '0F172A' } },
			fill: { fgColor: { rgb: rowFill } },
			alignment: { horizontal: 'center', vertical: 'center' },
			border: THIN_BORDER,
		};

		const effectiveFinalForKkm = showRaporAdjustCol
			? customConverts[s.siswa_id] !== undefined && customConverts[s.siswa_id] !== ''
				? Number(customConverts[s.siswa_id])
				: convertConfig.useConversion
				? s.finalConvert
				: s.finalOrig
			: s.finalOrig;
		if (typeof effectiveFinalForKkm === 'number' && !Number.isNaN(effectiveFinalForKkm) && effectiveFinalForKkm >= kkm) {
			tuntasCount += 1;
		}

		columns.forEach((col, cIdx) => {
			if (col.key === 'no') {
				setCell(ws, rIdx, cIdx, makeCell(idx + 1, { ...baseCenterStyle, font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '334155' } } }, '0'));
				return;
			}
			if (col.key === 'nama') {
				setCell(
					ws,
					rIdx,
					cIdx,
					makeCell(s.nama_lengkap || '-', {
						font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F172A' } },
						fill: { fgColor: { rgb: rowFill } },
						alignment: { horizontal: 'left', vertical: 'center' },
						border: THIN_BORDER,
					})
				);
				return;
			}
			if (col.key === 'nis') {
				setCell(ws, rIdx, cIdx, makeCell(s.nis || '-', baseCenterStyle));
				return;
			}
			if (col.kind === 'task') {
				const rawScore = taskScoreLookup.get(col.taskId)?.get(String(s.siswa_id));
				const val =
					rawScore !== undefined && rawScore !== null
						? Number(rawScore)
						: countMissingAsZero
						? 0
						: '-';
				if (typeof val === 'number' && !Number.isNaN(val)) {
					colValuesForAvg[cIdx].push(val);
					setCell(ws, rIdx, cIdx, makeCell(val, baseCenterStyle, '0'));
				} else {
					setCell(ws, rIdx, cIdx, makeCell('-', { ...baseCenterStyle, font: { name: 'Calibri', sz: 10, color: { rgb: '94A3B8' } } }));
				}
				return;
			}
			if (col.kind === 'avg') {
				const avgVal = s[col.key];
				if (avgVal !== null && avgVal !== undefined && !Number.isNaN(Number(avgVal))) {
					const numAvg = Number(Number(avgVal).toFixed(1));
					colValuesForAvg[cIdx].push(numAvg);
					setCell(
						ws,
						rIdx,
						cIdx,
						makeCell(
							numAvg,
							{
								...baseCenterStyle,
								font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F172A' } },
								fill: { fgColor: { rgb: isEven ? 'F1F5F9' : 'F8FAFC' } },
							},
							'0.0'
						)
					);
				} else {
					setCell(ws, rIdx, cIdx, makeCell('-', { ...baseCenterStyle, font: { name: 'Calibri', sz: 10, color: { rgb: '94A3B8' } } }));
				}
				return;
			}
			if (col.key === 'poinPos') {
				const v = Number(s.poinPositif || 0);
				colValuesForAvg[cIdx].push(v);
				setCell(
					ws,
					rIdx,
					cIdx,
					makeCell(v, { ...baseCenterStyle, font: { name: 'Calibri', sz: 10, bold: v > 0, color: { rgb: v > 0 ? '047857' : '64748B' } } }, '0')
				);
				return;
			}
			if (col.key === 'poinNeg') {
				const v = Number(s.poinNegatif || 0);
				colValuesForAvg[cIdx].push(v);
				setCell(
					ws,
					rIdx,
					cIdx,
					makeCell(v, { ...baseCenterStyle, font: { name: 'Calibri', sz: 10, bold: v > 0, color: { rgb: v > 0 ? 'BE123C' : '64748B' } } }, '0')
				);
				return;
			}
			if (col.key === 'finalOrig') {
				const v = Number(s.finalOrig ?? 0);
				colValuesForAvg[cIdx].push(v);
				finalOrigValues.push(v);
				const passed = v >= kkm;
				setCell(
					ws,
					rIdx,
					cIdx,
					makeCell(
						v,
						{
							font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: passed ? '065F46' : '9F1239' } },
							fill: { fgColor: { rgb: passed ? 'D1FAE5' : 'FFE4E6' } },
							alignment: { horizontal: 'center', vertical: 'center' },
							border: THIN_BORDER,
						},
						'0'
					)
				);
				return;
			}
			if (col.key === 'finalConvert') {
				const fallbackVal = convertConfig.useConversion ? s.finalConvert : s.finalOrig;
				const rawConv =
					customConverts[s.siswa_id] !== undefined && customConverts[s.siswa_id] !== ''
						? Number(customConverts[s.siswa_id])
						: Number(fallbackVal ?? 0);
				colValuesForAvg[cIdx].push(rawConv);
				finalConvertValues.push(rawConv);
				const passed = rawConv >= kkm;
				setCell(
					ws,
					rIdx,
					cIdx,
					makeCell(
						rawConv,
						{
							font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: passed ? '4C1D95' : '9F1239' } },
							fill: { fgColor: { rgb: passed ? 'EDE9FE' : 'FFE4E6' } },
							alignment: { horizontal: 'center', vertical: 'center' },
							border: THIN_BORDER,
						},
						'0'
					)
				);
				return;
			}
			if (col.key === 'status') {
				const isSaved = s.rapor_nilai_kuantitatif !== null && s.rapor_nilai_kuantitatif !== undefined;
				const statusText = isSaved ? `Tersimpan (${s.rapor_nilai_kuantitatif})` : 'Belum Ada';
				setCell(ws, rIdx, cIdx, {
					v: statusText,
					t: 's',
					s: {
						font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: isSaved ? '047857' : 'B45309' } },
						fill: { fgColor: { rgb: isSaved ? 'ECFDF5' : 'FFFBEB' } },
						alignment: { horizontal: 'center', vertical: 'center' },
						border: THIN_BORDER,
					},
				});
			}
		});
	});

	// --- 4. Baris Ringkasan Statistik Kelas ---
	const summaryStartRow = dataStartRow + studentGrades.length;
	const avgRowIdx = summaryStartRow;
	const maxRowIdx = summaryStartRow + 1;
	const minRowIdx = summaryStartRow + 2;
	const kkmRowIdx = summaryStartRow + 3;

	rowsMeta[avgRowIdx] = { hpt: 21 };
	rowsMeta[maxRowIdx] = { hpt: 19 };
	rowsMeta[minRowIdx] = { hpt: 19 };
	rowsMeta[kkmRowIdx] = { hpt: 20 };

	const makeSummaryLabelStyle = (fillRgb, textRgb = '0F172A', border = THIN_BORDER) => ({
		font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: textRgb } },
		fill: { fgColor: { rgb: fillRgb } },
		alignment: { horizontal: 'right', vertical: 'center' },
		border,
	});

	// Rata-rata Kelas
	for (let c = 0; c <= lastColIdx; c++) {
		if (c < 3) {
			setCell(ws, avgRowIdx, c, makeCell(c === 0 ? 'RATA-RATA KELAS' : '', makeSummaryLabelStyle('E2E8F0', '0F172A', SUMMARY_BORDER)));
		} else {
			const vals = colValuesForAvg[c];
			if (vals && vals.length > 0) {
				const mean = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));
				setCell(
					ws,
					avgRowIdx,
					c,
					makeCell(
						mean,
						{
							font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F172A' } },
							fill: { fgColor: { rgb: 'E2E8F0' } },
							alignment: { horizontal: 'center', vertical: 'center' },
							border: SUMMARY_BORDER,
						},
						'0.0'
					)
				);
			} else {
				setCell(ws, avgRowIdx, c, makeCell('', makeSummaryLabelStyle('E2E8F0', '0F172A', SUMMARY_BORDER)));
			}
		}
	}
	merges.push({ s: { r: avgRowIdx, c: 0 }, e: { r: avgRowIdx, c: 2 } });

	// Nilai Tertinggi & Terendah
	const origColIdx = columns.findIndex((c) => c.key === 'finalOrig');
	const convColIdx = columns.findIndex((c) => c.key === 'finalConvert');

	const writeExtremeRow = (rIdx, label, fillRgb, textRgb, fn) => {
		for (let c = 0; c <= lastColIdx; c++) {
			if (c < 3) {
				setCell(ws, rIdx, c, makeCell(c === 0 ? label : '', makeSummaryLabelStyle(fillRgb, textRgb)));
			} else if (c === origColIdx && finalOrigValues.length > 0) {
				setCell(
					ws,
					rIdx,
					c,
					makeCell(fn(finalOrigValues), {
						font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: textRgb } },
						fill: { fgColor: { rgb: fillRgb } },
						alignment: { horizontal: 'center', vertical: 'center' },
						border: THIN_BORDER,
					}, '0')
				);
			} else if (c === convColIdx && finalConvertValues.length > 0) {
				setCell(
					ws,
					rIdx,
					c,
					makeCell(fn(finalConvertValues), {
						font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: textRgb } },
						fill: { fgColor: { rgb: fillRgb } },
						alignment: { horizontal: 'center', vertical: 'center' },
						border: THIN_BORDER,
					}, '0')
				);
			} else {
				setCell(ws, rIdx, c, makeCell('', makeSummaryLabelStyle(fillRgb, textRgb)));
			}
		}
		merges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx, c: 2 } });
	};

	writeExtremeRow(maxRowIdx, 'NILAI TERTINGGI', 'ECFDF5', '065F46', (arr) => Math.max(...arr));
	writeExtremeRow(minRowIdx, 'NILAI TERENDAH', 'FFF1F2', '9F1239', (arr) => Math.min(...arr));

	// Ketuntasan KKM
	const totalSiswa = studentGrades.length;
	const pctTuntas = totalSiswa > 0 ? Math.round((tuntasCount / totalSiswa) * 100) : 0;
	for (let c = 0; c <= lastColIdx; c++) {
		if (c < 3) {
			setCell(ws, kkmRowIdx, c, makeCell(c === 0 ? `KETUNTASAN (≥ ${kkm})` : '', makeSummaryLabelStyle('EFF6FF', '1E3A8A')));
		} else if (c === 3) {
			setCell(
				ws,
				kkmRowIdx,
				c,
				makeCell(`${tuntasCount} / ${totalSiswa} Siswa (${pctTuntas}%)`, {
					font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '1E3A8A' } },
					fill: { fgColor: { rgb: 'EFF6FF' } },
					alignment: { horizontal: 'center', vertical: 'center' },
					border: THIN_BORDER,
				})
			);
		} else {
			setCell(ws, kkmRowIdx, c, makeCell('', makeSummaryLabelStyle('EFF6FF', '1E3A8A')));
		}
	}
	merges.push({ s: { r: kkmRowIdx, c: 0 }, e: { r: kkmRowIdx, c: 2 } });
	if (lastColIdx >= 3) {
		merges.push({ s: { r: kkmRowIdx, c: 3 }, e: { r: kkmRowIdx, c: lastColIdx } });
	}

	ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: kkmRowIdx, c: lastColIdx } });
	ws['!merges'] = merges;
	ws['!rows'] = rowsMeta;
	ws['!cols'] = columns.map((c) => ({ wch: c.width || 16 }));
	ws['!views'] = [{ state: 'frozen', ySplit: headerRow2Idx + 1, xSplit: 2 }];

	// --- Sheet 2: Info Parameter & Konversi ---
	const wsInfo = {};
	const infoRows = [
		['INFORMASI PARAMETER REKAP & KONVERSI NILAI', ''],
		['Kelas', namaKelas],
		['Mata Pelajaran', namaMapel],
		['Periode', `Semester ${semester} (${tahunAjaran})`],
		['KKTP / KKM', kkm],
		['Metode Perhitungan', infoMethodText],
		['Pembagi Tugas Kosong', countMissingAsZero ? 'Tugas belum dikerjakan dihitung 0' : 'Hanya menghitung tugas yang sudah dinilai'],
		['Status Konversi Nilai', convertConfig.useConversion ? 'Aktif' : 'Tidak Aktif (Menggunakan Nilai Asli)'],
		...(convertConfig.useConversion
			? [
					['Rentang Nilai Aktual (Nc)', `${convertConfig.ncMin} – ${convertConfig.ncMax}`],
					['Rentang Target Rapor (Nh)', `${convertConfig.nhMin} – ${convertConfig.nhMax}`],
			  ]
			: []),
		['Jumlah Tugas Formatif / Sumatif / SAS', `${(assignments.harian || []).length} / ${(assignments.sumatif || []).length} / ${(assignments.uas || []).length}`],
		['Ketuntasan Kelas', `${tuntasCount} dari ${totalSiswa} siswa (${pctTuntas}%) mencapai KKM ≥ ${kkm}`],
	];

	infoRows.forEach((pair, rIdx) => {
		if (rIdx === 0) {
			setCell(wsInfo, 0, 0, makeCell(pair[0], titleStyle));
			setCell(wsInfo, 0, 1, makeCell('', titleStyle));
		} else {
			setCell(
				wsInfo,
				rIdx,
				0,
				makeCell(pair[0], {
					font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F172A' } },
					fill: { fgColor: { rgb: rIdx % 2 === 0 ? 'F8FAFC' : 'FFFFFF' } },
					border: THIN_BORDER,
					alignment: { horizontal: 'left', vertical: 'center' },
				})
			);
			setCell(
				wsInfo,
				rIdx,
				1,
				makeCell(pair[1], {
					font: { name: 'Calibri', sz: 10, color: { rgb: '1E293B' } },
					fill: { fgColor: { rgb: rIdx % 2 === 0 ? 'F8FAFC' : 'FFFFFF' } },
					border: THIN_BORDER,
					alignment: { horizontal: 'left', vertical: 'center' },
				})
			);
		}
	});
	wsInfo['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: infoRows.length - 1, c: 1 } });
	wsInfo['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
	wsInfo['!cols'] = [{ wch: 34 }, { wch: 52 }];
	wsInfo['!rows'] = infoRows.map((_, i) => ({ hpt: i === 0 ? 26 : 20 }));

	const wb = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(wb, ws, 'Rekap Nilai');
	XLSX.utils.book_append_sheet(wb, wsInfo, 'Info Konversi');
	return wb;
}
