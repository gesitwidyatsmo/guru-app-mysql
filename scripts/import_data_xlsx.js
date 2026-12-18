/**
 * SCRIPT IMPORT DATA EXCEL BACKUP (.xlsx) KE MYSQL (GURUAPP)
 *
 * Membaca file backup Excel resmi (default: sql/data.xlsx), merekonstruksi
 * sel panjang dari sheet `_overflow_chunks`, lalu mengimpor seluruh tabel
 * secara bertahap (batch upsert) sesuai urutan wave dependensi Foreign Key.
 *
 * Penggunaan:
 *   node scripts/import_data_xlsx.js
 *   node scripts/import_data_xlsx.js --file sql/data.xlsx --password guruapp123 --batch 500
 *   node scripts/import_data_xlsx.js --dry-run
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');

const { BACKUP_TABLES } = require('../src/lib/backupConfig.js');
const { buildOverflowMap, resolveOverflowInRow } = require('../src/lib/backupExcel.js');
const { convertRow } = require('../src/lib/backupUtils.js');
const { TABLE_SCHEMA } = require('../src/lib/dbSchema.js');

require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });
if (!process.env.MYSQL_HOST && !process.env.MYSQL_URL && !process.env.DATABASE_URL) {
	require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
}

function parseArgs() {
	const args = process.argv.slice(2);
	const params = {};
	for (let i = 0; i < args.length; i++) {
		if (args[i].startsWith('--')) {
			const key = args[i].replace(/^--/, '');
			const next = args[i + 1];
			if (next && !next.startsWith('--')) {
				params[key] = next;
				i++;
			} else {
				params[key] = true;
			}
		}
	}
	return params;
}

function assertSafeIdentifier(name) {
	const clean = String(name || '').trim();
	if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean)) {
		throw new Error(`Invalid SQL identifier: ${name}`);
	}
	return clean;
}

function qId(name) {
	return `\`${assertSafeIdentifier(name)}\``;
}

function toMysqlDateTime(val) {
	if (val === null || val === undefined || val === '') return null;
	if (val instanceof Date) {
		if (Number.isNaN(val.getTime())) return null;
		return val.toISOString().slice(0, 23).replace('T', ' ');
	}
	const str = String(val).trim();
	if (!str) return null;
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(str)) {
		const d = new Date(str);
		if (!Number.isNaN(d.getTime())) {
			return d.toISOString().slice(0, 23).replace('T', ' ');
		}
	}
	if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)) {
		return str.slice(0, 23);
	}
	const parsed = new Date(str);
	if (!Number.isNaN(parsed.getTime())) {
		return parsed.toISOString().slice(0, 23).replace('T', ' ');
	}
	return str;
}

function toMysqlDate(val) {
	if (val === null || val === undefined || val === '') return null;
	if (val instanceof Date) {
		if (Number.isNaN(val.getTime())) return null;
		return val.toISOString().slice(0, 10);
	}
	const str = String(val).trim();
	if (!str) return null;
	return str.slice(0, 10);
}

function buildMergedConfig(config) {
	const schema = TABLE_SCHEMA[config.name] || {};
	const isAutoIncrement = Boolean(schema.autoIncrement);

	// Jangan buang kolom `id` untuk tabel non-AUTO_INCREMENT (seperti UUID CHAR(36) pada tabel rapor)
	const serialIdCols = isAutoIncrement ? (config.serialIdCols || []) : [];

	const timestampCols = Array.from(
		new Set([
			...(config.timestampCols || config.dateCols || []),
			...(schema.dateTimeCols || []),
		])
	);
	const dateOnlyCols = Array.from(
		new Set([
			...(config.dateOnlyCols || []),
			...(schema.dateCols || []),
		])
	);
	const booleans = Array.from(
		new Set([
			...(config.booleans || []),
			...(schema.booleans || []),
		])
	);
	const jsonbCols = Array.from(
		new Set([
			...(config.jsonbCols || []),
			...(schema.jsonCols || []),
		])
	);
	const numberCols = Array.from(
		new Set([
			...(config.numberCols || []),
			...(schema.numberCols || []),
		])
	);

	return {
		...config,
		serialIdCols,
		timestampCols,
		dateOnlyCols,
		booleans,
		jsonbCols,
		numberCols,
		_schema: schema,
	};
}

function serializeRowForMysql(convertedRow, mergedConfig) {
	const schema = mergedConfig._schema || {};
	const pk = schema.primaryKey || 'id';
	const out = {};

	for (const [col, val] of Object.entries(convertedRow)) {
		const safeCol = assertSafeIdentifier(col);
		if (val === undefined || val === null) {
			out[safeCol] = null;
			continue;
		}
		if (mergedConfig.booleans.includes(col)) {
			out[safeCol] = val ? 1 : 0;
			continue;
		}
		if (mergedConfig.jsonbCols.includes(col)) {
			out[safeCol] = typeof val === 'string' ? val : JSON.stringify(val);
			continue;
		}
		if (mergedConfig.dateOnlyCols.includes(col)) {
			out[safeCol] = toMysqlDate(val);
			continue;
		}
		if (mergedConfig.timestampCols.includes(col)) {
			out[safeCol] = toMysqlDateTime(val);
			continue;
		}
		if (val instanceof Date) {
			out[safeCol] = toMysqlDateTime(val);
			continue;
		}
		if (typeof val === 'boolean') {
			out[safeCol] = val ? 1 : 0;
			continue;
		}
		if (typeof val === 'object') {
			out[safeCol] = JSON.stringify(val);
			continue;
		}
		out[safeCol] = val;
	}

	if (schema.autoUuid && (!out[pk] || out[pk] === '')) {
		out[pk] = crypto.randomUUID();
	}

	return out;
}

async function createConnection() {
	const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
	if (url) {
		return mysql.createConnection(url);
	}

	const config = {
		host: process.env.MYSQL_HOST || '127.0.0.1',
		port: parseInt(process.env.MYSQL_PORT || '3306', 10),
		user: process.env.MYSQL_USER || 'root',
		password: process.env.MYSQL_PASSWORD || '',
		database: process.env.MYSQL_DATABASE || 'guru_app',
		charset: 'utf8mb4',
		dateStrings: true,
	};

	if (process.env.MYSQL_SSL === 'true' || process.env.MYSQL_SSL === '1') {
		config.ssl = {
			rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false',
		};
	}

	return mysql.createConnection(config);
}

async function upsertBatchMysql(conn, tableName, rows, config) {
	if (!rows || rows.length === 0) return 0;

	const allCols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
	const colListSql = allCols.map(qId).join(', ');
	const rowPlaceholders = `(${allCols.map(() => '?').join(', ')})`;
	const valuesPlaceholders = rows.map(() => rowPlaceholders).join(', ');

	const params = [];
	for (const r of rows) {
		for (const c of allCols) {
			params.push(c in r ? r[c] : null);
		}
	}

	const conflictSet = new Set(
		String(config.primaryKey || config.uniqueConflict || 'id')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean)
	);
	conflictSet.add('id');
	conflictSet.add('created_at');

	const updateParts = allCols
		.filter((c) => !conflictSet.has(c))
		.map((c) => {
			if (tableName === 'users' && c === 'password_hash') {
				return `${qId(c)} = COALESCE(${qId(c)}, VALUES(${qId(c)}))`;
			}
			return `${qId(c)} = VALUES(${qId(c)})`;
		});

	const updateClause =
		updateParts.length > 0
			? updateParts.join(', ')
			: `${qId(allCols[0])} = VALUES(${qId(allCols[0])})`;

	const sql = `INSERT INTO ${qId(tableName)} (${colListSql}) VALUES ${valuesPlaceholders} ON DUPLICATE KEY UPDATE ${updateClause}`;
	await conn.query(sql, params);
	return rows.length;
}

async function main() {
	const args = parseArgs();
	const filePath = path.resolve(process.cwd(), String(args.file || 'sql/data.xlsx'));
	const defaultPassword = String(args.password || 'guruapp123');
	const batchSize = Math.max(1, parseInt(String(args.batch || '500'), 10) || 500);
	const dryRun = Boolean(args['dry-run']);

	if (!fs.existsSync(filePath)) {
		console.error(`❌ File tidak ditemukan: ${filePath}`);
		process.exit(1);
	}

	console.log('=================================================================');
	console.log('📥 IMPORT DATA EXCEL KE MYSQL (GURUAPP)');
	console.log('File       :', filePath);
	console.log('Database   :', process.env.MYSQL_DATABASE || 'guru_app', '@', process.env.MYSQL_HOST || '127.0.0.1');
	console.log('Batch Size :', batchSize);
	console.log('Mode       :', dryRun ? 'DRY RUN (simulasi tanpa menulis ke DB)' : 'WRITE TO MYSQL');
	console.log('=================================================================\n');

	const t0 = Date.now();
	console.log('📖 Membaca workbook Excel...');
	const workbook = XLSX.readFile(filePath, { cellDates: false });
	const overflowMap = buildOverflowMap(XLSX, workbook);
	console.log(`✅ Workbook terbaca (${workbook.SheetNames.length} sheet, ${overflowMap.size} overflow ref) dalam ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);

	const conn = dryRun ? null : await createConnection();
	let totalImported = 0;
	const failedTables = [];

	try {
		const waves = [...new Set(BACKUP_TABLES.map((t) => t.wave || 1))].sort((a, b) => a - b);

		for (const wave of waves) {
			const tablesInWave = BACKUP_TABLES.filter((t) => (t.wave || 1) === wave);

			for (const baseConfig of tablesInWave) {
				const tableName = baseConfig.name;
				const sheetName = workbook.SheetNames.includes(tableName)
					? tableName
					: workbook.SheetNames.includes(tableName.substring(0, 31))
						? tableName.substring(0, 31)
						: null;

				if (!sheetName) {
					console.log(`⏭️  [Wave ${wave}] ${tableName.padEnd(28)} -> sheet tidak ada`);
					continue;
				}

				const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: null });
				const filteredRows = (rawRows || []).filter(
					(row) => !(Object.keys(row).length === 1 && Object.values(row)[0] === '(Tidak ada data)')
				);

				if (filteredRows.length === 0) {
					console.log(`—  [Wave ${wave}] ${tableName.padEnd(28)} -> kosong (0 baris)`);
					continue;
				}

				const mergedConfig = buildMergedConfig(baseConfig);
				const preparedRows = [];

				for (const rawRow of filteredRows) {
					const resolved = resolveOverflowInRow(rawRow, overflowMap);
					const converted = convertRow(resolved, mergedConfig);
					const serialized = serializeRowForMysql(converted, mergedConfig);

					if (tableName === 'users' && !serialized.password_hash) {
						serialized.password_hash = await bcrypt.hash(defaultPassword, 10);
					}

					preparedRows.push(serialized);
				}

				if (dryRun) {
					totalImported += preparedRows.length;
					console.log(`🧪 [Wave ${wave}] ${tableName.padEnd(28)} -> ${preparedRows.length} baris valid (dry-run)`);
					continue;
				}

				let insertedForTable = 0;
				try {
					for (let i = 0; i < preparedRows.length; i += batchSize) {
						const batch = preparedRows.slice(i, i + batchSize);
						await upsertBatchMysql(conn, tableName, batch, mergedConfig);
						insertedForTable += batch.length;
					}
					totalImported += insertedForTable;
					console.log(`✅ [Wave ${wave}] ${tableName.padEnd(28)} -> ${insertedForTable} baris berhasil`);
				} catch (err) {
					failedTables.push({ table: tableName, error: err.message });
					console.error(`❌ [Wave ${wave}] ${tableName.padEnd(28)} -> GAGAL: ${err.message}`);
				}
			}
		}
	} finally {
		if (conn) {
			await conn.end();
		}
	}

	const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
	console.log('\n=================================================================');
	console.log(`🏁 Selesai dalam ${elapsed}s | Total diproses: ${totalImported.toLocaleString('id-ID')} baris`);
	if (failedTables.length > 0) {
		console.error(`⚠️  Terdapat ${failedTables.length} tabel gagal:`, failedTables);
		process.exit(1);
	}
	console.log('🔐 Akun users tanpa password_hash telah diisi password awal.');
	console.log('=================================================================');
}

main().catch((err) => {
	console.error('❌ Fatal Error:', err);
	process.exit(1);
});
