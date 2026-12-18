import { BACKUP_TABLES } from '@/lib/backupConfig';
import { buildBackupWorkbook, buildOverflowMap, resolveOverflowInRow } from '@/lib/backupExcel';

const FETCH_PAGE_LIMIT = 1000;
const TABLE_CONCURRENCY = 3;
const RESTORE_BATCH_SIZE = 500;

function getWibDateString() {
	const now = new Date();
	const pad = (n) => String(n).padStart(2, '0');
	const wibDate = new Date(now.getTime() + 7 * 60 * 60 * 1000);
	return `${wibDate.getUTCFullYear()}-${pad(wibDate.getUTCMonth() + 1)}-${pad(wibDate.getUTCDate())}`;
}

async function fetchTableInChunks(tableConfig, onChunk) {
	const allRows = [];
	let offset = 0;
	let totalCount = null;
	let warning = null;

	while (true) {
		const params = new URLSearchParams({
			table: tableConfig.name,
			offset: String(offset),
			limit: String(FETCH_PAGE_LIMIT),
		});
		const response = await fetch(`/api/backup?${params.toString()}`);

		if (response.status === 401) {
			throw new Error('Sesi tidak valid. Harap login ulang.');
		}
		if (response.status === 403) {
			throw new Error('Akses ditolak. Hanya Admin yang dapat melakukan backup.');
		}
		if (!response.ok) {
			const errData = await response.json().catch(() => ({}));
			throw new Error(errData.error || `Gagal mengambil tabel ${tableConfig.name}.`);
		}

		const payload = await response.json();
		if (payload.warning) warning = payload.warning;
		if (offset === 0 && typeof payload.totalCount === 'number') {
			totalCount = payload.totalCount;
		}

		const batch = Array.isArray(payload.rows) ? payload.rows : [];
		allRows.push(...batch);
		onChunk?.(batch.length, allRows.length, totalCount);

		if (!payload.hasMore || batch.length === 0) {
			break;
		}
		offset += batch.length;
	}

	return { name: tableConfig.name, data: allRows, warning };
}

/**
 * Mengunduh backup seluruh tabel secara bertahap (chunked JSON) lalu menyusun file .xlsx di browser.
 * Menghindari batas payload 4.5 MB dan timeout serverless function di Vercel.
 */
export async function downloadExcelBackup({ onProgress } = {}) {
	let completedTables = 0;
	let totalRowsFetched = 0;
	const resultsByName = new Map();
	const warnings = [];

	onProgress?.({
		phase: 'fetching',
		completedTables: 0,
		totalTables: BACKUP_TABLES.length,
		currentTable: BACKUP_TABLES[0]?.label || '',
		totalRowsFetched: 0,
	});

	for (let i = 0; i < BACKUP_TABLES.length; i += TABLE_CONCURRENCY) {
		const chunk = BACKUP_TABLES.slice(i, i + TABLE_CONCURRENCY);
		await Promise.all(
			chunk.map(async (tableConfig) => {
				const res = await fetchTableInChunks(tableConfig, (delta) => {
					totalRowsFetched += delta;
					onProgress?.({
						phase: 'fetching',
						completedTables,
						totalTables: BACKUP_TABLES.length,
						currentTable: tableConfig.label,
						totalRowsFetched,
					});
				});
				completedTables += 1;
				resultsByName.set(res.name, res);
				if (res.warning) {
					warnings.push(`${res.name}: ${res.warning}`);
				}
				onProgress?.({
					phase: 'fetching',
					completedTables,
					totalTables: BACKUP_TABLES.length,
					currentTable: tableConfig.label,
					totalRowsFetched,
				});
			})
		);
	}

	onProgress?.({
		phase: 'building',
		completedTables: BACKUP_TABLES.length,
		totalTables: BACKUP_TABLES.length,
		currentTable: 'Menyusun file Excel (.xlsx)...',
		totalRowsFetched,
	});

	const XLSXStyleModule = await import('xlsx-js-style');
	const XLSXStyle = XLSXStyleModule.default || XLSXStyleModule;

	const orderedResults = BACKUP_TABLES.map((t) => resultsByName.get(t.name) || { name: t.name, data: [] });
	const workbook = buildBackupWorkbook(XLSXStyle, orderedResults);
	const excelArray = XLSXStyle.write(workbook, {
		type: 'array',
		bookType: 'xlsx',
		compression: true,
	});

	const filename = `backup_guru-app_${getWibDateString()}.xlsx`;
	const blob = new Blob([excelArray], {
		type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	});

	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	document.body.removeChild(a);
	URL.revokeObjectURL(url);

	return {
		filename,
		totalRows: totalRowsFetched,
		fileSizeBytes: blob.size,
		warnings,
	};
}

/**
 * Mem-parse file .xlsx di browser lalu mengirim batch 500 baris per request ke /api/backup/restore
 * sesuai urutan wave dependensi Foreign Key.
 */
export async function restoreExcelBackup(file, { onProgress } = {}) {
	onProgress?.({
		completedTables: 0,
		totalTables: BACKUP_TABLES.length,
		tableName: 'Membaca file Excel...',
		rowsProcessed: 0,
	});

	const XLSX = await import('xlsx');
	const arrayBuffer = await file.arrayBuffer();
	const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
	const overflowMap = buildOverflowMap(XLSX, workbook);

	const reportByTable = new Map();
	const waves = [...new Set(BACKUP_TABLES.map((t) => t.wave || 1))].sort((a, b) => a - b);
	let completedTables = 0;
	let rowsProcessed = 0;

	for (const wave of waves) {
		const tablesInWave = BACKUP_TABLES.filter((t) => (t.wave || 1) === wave);

		for (let i = 0; i < tablesInWave.length; i += TABLE_CONCURRENCY) {
			const chunk = tablesInWave.slice(i, i + TABLE_CONCURRENCY);
			await Promise.all(
				chunk.map(async (config) => {
					const { name, label } = config;
					const sheetName = workbook.SheetNames.includes(name)
						? name
						: workbook.SheetNames.includes(name.substring(0, 31))
							? name.substring(0, 31)
							: null;

					if (!sheetName) {
						completedTables += 1;
						reportByTable.set(name, {
							table: name,
							status: 'skipped',
							message: 'Sheet tidak ditemukan di file backup',
							count: 0,
						});
						return;
					}

					const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: null });
					const filteredRows = (rawRows || []).filter(
						(row) => !(Object.keys(row).length === 1 && Object.values(row)[0] === '(Tidak ada data)')
					);

					if (filteredRows.length === 0) {
						completedTables += 1;
						reportByTable.set(name, {
							table: name,
							status: 'skipped',
							message: 'Tidak ada data untuk di-restore',
							count: 0,
						});
						return;
					}

					let totalInserted = 0;
					const errors = [];

					for (let b = 0; b < filteredRows.length; b += RESTORE_BATCH_SIZE) {
						const batch = filteredRows
							.slice(b, b + RESTORE_BATCH_SIZE)
							.map((row) => resolveOverflowInRow(row, overflowMap));

						onProgress?.({
							completedTables,
							totalTables: BACKUP_TABLES.length,
							tableName: `${label} (${Math.min(b + batch.length, filteredRows.length)}/${filteredRows.length})`,
							rowsProcessed,
						});

						const response = await fetch('/api/backup/restore', {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({ table: name, rows: batch }),
						});

						if (response.status === 401) throw new Error('Sesi tidak valid. Harap login ulang.');
						if (response.status === 403) throw new Error('Akses ditolak. Hanya Admin yang dapat melakukan restore.');

						const result = await response.json().catch(() => ({}));
						if (!response.ok) {
							errors.push(result.error || `HTTP ${response.status}`);
						} else if (result.error) {
							errors.push(result.error);
						} else {
							const inserted = result.count ?? batch.length;
							totalInserted += inserted;
							rowsProcessed += inserted;
						}
					}

					completedTables += 1;
					const status = errors.length === 0 ? 'success' : totalInserted > 0 ? 'partial' : 'error';
					reportByTable.set(name, {
						table: name,
						status,
						count: totalInserted,
						errors: errors.length > 0 ? errors : undefined,
					});

					onProgress?.({
						completedTables,
						totalTables: BACKUP_TABLES.length,
						tableName: label,
						rowsProcessed,
					});
				})
			);
		}
	}

	return BACKUP_TABLES.map((t) => reportByTable.get(t.name));
}
