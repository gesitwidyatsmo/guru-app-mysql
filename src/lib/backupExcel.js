export const OVERFLOW_SHEET = '_overflow_chunks';
export const OVERFLOW_PREFIX = '__OVERFLOW_REF__:';
export const EXCEL_CELL_LIMIT = 32000;
export const OVERFLOW_CHUNK_SIZE = 30000;

/**
 * Menyusun workbook Excel (.xlsx) dari daftar hasil fetch tabel.
 * String yang melebihi batas sel Excel (32.767 karakter) otomatis dipecah ke sheet `_overflow_chunks`
 * agar penulisan Excel tidak pernah gagal dan dapat direkonstruksi utuh saat restore.
 */
export function buildBackupWorkbook(XLSXLib, tableDataList) {
	const workbook = XLSXLib.utils.book_new();
	const overflowRows = [];

	const headerStyle = {
		font: { bold: true, color: { rgb: 'FFFFFF' } },
		fill: { patternType: 'solid', fgColor: { rgb: '1E3A8A' } },
		alignment: { horizontal: 'center', vertical: 'center' },
		border: {
			bottom: { style: 'thin', color: { rgb: 'FFFFFF' } },
		},
	};

	for (const { name, data } of tableDataList) {
		let worksheet;

		if (!data || data.length === 0) {
			worksheet = XLSXLib.utils.aoa_to_sheet([['(Tidak ada data)']]);
		} else {
			const sanitizedData = data.map((row, rowIdx) => {
				const newRow = {};
				for (const [key, val] of Object.entries(row)) {
					let outVal = val;
					if (val !== null && (typeof val === 'object' || Array.isArray(val))) {
						outVal = JSON.stringify(val);
					}
					if (typeof outVal === 'string' && outVal.length > EXCEL_CELL_LIMIT) {
						const ref = `${OVERFLOW_PREFIX}${name}:${rowIdx}:${key}`;
						for (let offset = 0; offset < outVal.length; offset += OVERFLOW_CHUNK_SIZE) {
							overflowRows.push({
								ref,
								chunk_index: Math.floor(offset / OVERFLOW_CHUNK_SIZE),
								chunk_data: outVal.slice(offset, offset + OVERFLOW_CHUNK_SIZE),
							});
						}
						outVal = ref;
					}
					newRow[key] = outVal;
				}
				return newRow;
			});

			worksheet = XLSXLib.utils.json_to_sheet(sanitizedData);

			const headers = Object.keys(data[0]);
			headers.forEach((_, colIdx) => {
				const cellAddr = XLSXLib.utils.encode_cell({ r: 0, c: colIdx });
				if (worksheet[cellAddr]) {
					worksheet[cellAddr].s = headerStyle;
				}
			});

			const colWidths = headers.map((h) => {
				let maxLen = h.length;
				for (let i = 0; i < sanitizedData.length; i++) {
					const len = String(sanitizedData[i][h] ?? '').length;
					if (len > maxLen) maxLen = len;
					if (maxLen >= 58) break;
				}
				return { wch: Math.min(maxLen + 2, 60) };
			});
			worksheet['!cols'] = colWidths;
		}

		const sheetName = name.substring(0, 31);
		XLSXLib.utils.book_append_sheet(workbook, worksheet, sheetName);
	}

	if (overflowRows.length > 0) {
		const overflowSheet = XLSXLib.utils.json_to_sheet(overflowRows);
		XLSXLib.utils.book_append_sheet(workbook, overflowSheet, OVERFLOW_SHEET);
	}

	return workbook;
}

/**
 * Membaca sheet `_overflow_chunks` dari workbook restore dan menggabungkannya kembali ke Map<ref, fullString>.
 */
export function buildOverflowMap(XLSXLib, workbook) {
	const overflowMap = new Map();
	if (!workbook?.SheetNames?.includes(OVERFLOW_SHEET)) {
		return overflowMap;
	}

	const sheet = workbook.Sheets[OVERFLOW_SHEET];
	const rows = XLSXLib.utils.sheet_to_json(sheet, { defval: '' });
	const grouped = new Map();

	for (const row of rows) {
		const ref = row.ref;
		if (!ref) continue;
		if (!grouped.has(ref)) {
			grouped.set(ref, []);
		}
		grouped.get(ref).push({
			index: Number(row.chunk_index) || 0,
			data: String(row.chunk_data ?? ''),
		});
	}

	for (const [ref, chunks] of grouped.entries()) {
		chunks.sort((a, b) => a.index - b.index);
		overflowMap.set(ref, chunks.map((c) => c.data).join(''));
	}

	return overflowMap;
}

/**
 * Mengembalikan nilai sel yang merujuk ke `_overflow_chunks` menjadi string aslinya.
 */
export function resolveOverflowInRow(row, overflowMap) {
	if (!overflowMap || overflowMap.size === 0) {
		return row;
	}

	let changed = false;
	const resolved = {};
	for (const [key, val] of Object.entries(row)) {
		if (typeof val === 'string' && val.startsWith(OVERFLOW_PREFIX) && overflowMap.has(val)) {
			resolved[key] = overflowMap.get(val);
			changed = true;
		} else {
			resolved[key] = val;
		}
	}
	return changed ? resolved : row;
}
