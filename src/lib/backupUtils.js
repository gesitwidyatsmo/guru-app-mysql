const PAGE_SIZE = 1000;

/**
 * Mengambil seluruh baris dari tabel Supabase secara berhalaman (mengatasi limit default 1000 baris PostgREST).
 */
export async function fetchAllTableRows(client, tableName, orderBy) {
	const allRows = [];
	let from = 0;

	while (true) {
		let query = client.from(tableName).select('*');
		if (orderBy) {
			query = query.order(orderBy, { ascending: true });
		}
		query = query.range(from, from + PAGE_SIZE - 1);

		const { data, error } = await query;
		if (error) {
			return { data: [], error };
		}

		const batch = data || [];
		allRows.push(...batch);

		if (batch.length < PAGE_SIZE) {
			break;
		}
		from += PAGE_SIZE;
	}

	return { data: allRows, error: null };
}

/**
 * Konversi Excel serial date ke ISO 8601 UTC string secara deterministik.
 */
export function excelSerialToISO(serial) {
	const EXCEL_EPOCH = new Date(Date.UTC(1900, 0, 0));
	const msPerDay = 86400000;
	const correctedSerial = serial >= 60 ? serial - 1 : serial;
	const date = new Date(EXCEL_EPOCH.getTime() + correctedSerial * msPerDay);
	return date.toISOString();
}

/**
 * Konversi satu baris data hasil parse Excel ke tipe kolom PostgreSQL/Supabase yang sesuai.
 */
export function convertRow(row, config) {
	const result = {};
	const serialIdCols = config.serialIdCols || [];
	const booleans = config.booleans || [];
	const jsonbCols = config.jsonbCols || [];
	const numberCols = config.numberCols || [];
	const dateOnlyCols = config.dateOnlyCols || [];
	const timestampCols = config.timestampCols || config.dateCols || [];

	for (const [key, rawVal] of Object.entries(row)) {
		if (serialIdCols.includes(key)) {
			continue;
		}

		const val = rawVal;

		if (val === undefined || val === null || val === '') {
			result[key] = null;
			continue;
		}

		if (booleans.includes(key)) {
			if (val === true || val === 'TRUE' || val === 'true' || val === 1 || val === '1') {
				result[key] = true;
			} else if (val === false || val === 'FALSE' || val === 'false' || val === 0 || val === '0') {
				result[key] = false;
			} else {
				result[key] = null;
			}
			continue;
		}

		if (jsonbCols.includes(key)) {
			if (typeof val === 'string') {
				try {
					result[key] = JSON.parse(val);
				} catch {
					result[key] = val;
				}
			} else {
				result[key] = val;
			}
			continue;
		}

		if (numberCols.includes(key)) {
			const num = Number(val);
			result[key] = Number.isNaN(num) ? null : num;
			continue;
		}

		if (dateOnlyCols.includes(key)) {
			if (typeof val === 'number') {
				try {
					result[key] = excelSerialToISO(val).slice(0, 10);
				} catch {
					result[key] = null;
				}
			} else if (typeof val === 'string' && val.trim() !== '') {
				const trimmed = val.trim();
				if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
					result[key] = trimmed;
				} else {
					const d = new Date(trimmed);
					result[key] = Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
				}
			} else {
				result[key] = null;
			}
			continue;
		}

		if (timestampCols.includes(key)) {
			if (typeof val === 'number') {
				try {
					result[key] = excelSerialToISO(val);
				} catch {
					result[key] = null;
				}
			} else if (typeof val === 'string' && val.trim() !== '') {
				const d = new Date(val.trim());
				result[key] = Number.isNaN(d.getTime()) ? null : d.toISOString();
			} else {
				result[key] = null;
			}
			continue;
		}

		result[key] = val;
	}

	return result;
}
