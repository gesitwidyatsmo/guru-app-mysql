import crypto from 'crypto';
import { executeSql } from '@/lib/mysql';
import { TABLE_SCHEMA } from '@/lib/dbSchema';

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
	// Match ISO 8601 datetime like 2026-12-17T10:00:00.000Z or 2026-12-17T10:00:00+07:00
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(str)) {
		const d = new Date(str);
		if (!Number.isNaN(d.getTime())) {
			return d.toISOString().slice(0, 23).replace('T', ' ');
		}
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

function serializeValueForWrite(table, col, val) {
	if (val === undefined) return undefined;
	if (val === null) return null;
	const schema = TABLE_SCHEMA[table] || {};

	if (schema.booleans?.includes(col)) {
		if (typeof val === 'boolean') return val ? 1 : 0;
		if (typeof val === 'number') return val ? 1 : 0;
		const s = String(val).trim().toLowerCase();
		if (s === 'true' || s === '1') return 1;
		if (s === 'false' || s === '0') return 0;
		return val ? 1 : 0;
	}

	if (schema.jsonCols?.includes(col)) {
		if (typeof val === 'string') {
			try {
				JSON.parse(val);
				return val;
			} catch {
				return JSON.stringify(val);
			}
		}
		return JSON.stringify(val);
	}

	if (schema.dateCols?.includes(col)) {
		return toMysqlDate(val);
	}

	if (schema.dateTimeCols?.includes(col)) {
		return toMysqlDateTime(val);
	}

	if (val instanceof Date) {
		return toMysqlDateTime(val);
	}
	if (typeof val === 'boolean') {
		return val ? 1 : 0;
	}
	if (typeof val === 'object') {
		return JSON.stringify(val);
	}
	return val;
}

function serializeValueForFilter(table, col, val) {
	if (val === null || val === undefined) return val;
	const schema = TABLE_SCHEMA[table] || {};
	if (schema.booleans?.includes(col)) {
		if (typeof val === 'boolean') return val ? 1 : 0;
		const s = String(val).trim().toLowerCase();
		if (s === 'true' || s === '1') return 1;
		if (s === 'false' || s === '0') return 0;
	}
	if (schema.dateCols?.includes(col)) {
		return toMysqlDate(val);
	}
	if (schema.dateTimeCols?.includes(col) && typeof val === 'string' && val.includes('T')) {
		return toMysqlDateTime(val);
	}
	if (val instanceof Date) {
		return toMysqlDateTime(val);
	}
	if (typeof val === 'boolean') return val ? 1 : 0;
	return val;
}

function normalizeRowFromMysql(table, row) {
	if (!row || typeof row !== 'object') return row;
	const schema = TABLE_SCHEMA[table] || {};
	const out = { ...row };

	for (const col of schema.booleans || []) {
		if (col in out && out[col] !== null && out[col] !== undefined) {
			out[col] = Boolean(Number(out[col]));
		}
	}

	for (const col of schema.jsonCols || []) {
		if (col in out && typeof out[col] === 'string') {
			try {
				out[col] = JSON.parse(out[col]);
			} catch {
				// leave as string if not valid JSON
			}
		}
	}

	for (const col of schema.numberCols || []) {
		if (col in out && out[col] !== null && out[col] !== undefined && out[col] !== '') {
			const num = Number(out[col]);
			if (!Number.isNaN(num)) out[col] = num;
		}
	}

	for (const col of schema.dateCols || []) {
		if (col in out && out[col] !== null && out[col] !== undefined) {
			if (out[col] instanceof Date) {
				out[col] = out[col].toISOString().slice(0, 10);
			} else {
				out[col] = String(out[col]).slice(0, 10);
			}
		}
	}

	for (const col of schema.dateTimeCols || []) {
		if (col in out && out[col] !== null && out[col] !== undefined) {
			if (out[col] instanceof Date) {
				out[col] = out[col].toISOString();
			} else {
				const s = String(out[col]).trim();
				if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
					out[col] = s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
				}
			}
		}
	}

	return out;
}

function mapMysqlError(err) {
	if (!err) return null;
	const mysqlCode = err.code || '';
	let mappedCode = mysqlCode;

	if (mysqlCode === 'ER_DUP_ENTRY' || err.errno === 1062) {
		mappedCode = '23505';
	} else if (mysqlCode === 'ER_NO_SUCH_TABLE' || err.errno === 1146) {
		mappedCode = '42P01';
	} else if (mysqlCode === 'ER_BAD_FIELD_ERROR' || err.errno === 1054) {
		mappedCode = '42703';
	} else if (
		mysqlCode === 'ER_ROW_IS_REFERENCED_2' ||
		mysqlCode === 'ER_NO_REFERENCED_ROW_2' ||
		err.errno === 1451 ||
		err.errno === 1452
	) {
		mappedCode = '23503';
	}

	return {
		message: err.message || 'Database error',
		code: mappedCode,
		mysqlCode,
		details: err.sqlMessage || err.message || '',
	};
}

/**
 * Memecah string select dengan mempertimbangkan kurung bersarang.
 * Contoh: "*, users!fk(nama_lengkap), absensi_mapel_siswa(id, siswa(nama_lengkap))"
 */
function splitTopLevelCommas(str) {
	const parts = [];
	let current = '';
	let depth = 0;
	let inQuote = null;

	for (let i = 0; i < str.length; i++) {
		const ch = str[i];
		if (inQuote) {
			current += ch;
			if (ch === inQuote && str[i - 1] !== '\\') {
				inQuote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			inQuote = ch;
			current += ch;
			continue;
		}
		if (ch === '(') depth++;
		else if (ch === ')') depth = Math.max(0, depth - 1);

		if (ch === ',' && depth === 0) {
			if (current.trim()) parts.push(current.trim());
			current = '';
		} else {
			current += ch;
		}
	}
	if (current.trim()) parts.push(current.trim());
	return parts;
}

function parseSelectSpec(selectStr = '*') {
	const raw = String(selectStr || '*').trim();
	if (!raw) return { columns: ['*'], relations: [] };

	const tokens = splitTopLevelCommas(raw);
	const columns = [];
	const relations = [];

	for (const tok of tokens) {
		const parenIdx = tok.indexOf('(');
		if (parenIdx !== -1 && tok.endsWith(')')) {
			const header = tok.slice(0, parenIdx).trim();
			const innerSelect = tok.slice(parenIdx + 1, -1).trim();

			// Format header bisa: "users", "users!fk_name", "wali:id_wali_kelas", "mapel:mapel_id"
			let outputKey = header;
			let targetPart = header;
			const colonIdx = header.indexOf(':');
			if (colonIdx !== -1) {
				outputKey = header.slice(0, colonIdx).trim();
				targetPart = header.slice(colonIdx + 1).trim();
			}
			const bangIdx = targetPart.indexOf('!');
			const targetKey = bangIdx !== -1 ? targetPart.slice(0, bangIdx).trim() : targetPart;
			const inner = bangIdx !== -1
				? targetPart.slice(bangIdx + 1).split('!').some((s) => s.trim().toLowerCase() === 'inner')
				: false;
			if (colonIdx === -1) {
				outputKey = targetKey;
			}

			relations.push({
				outputKey,
				targetKey,
				inner,
				innerSelect: innerSelect || '*',
			});
		} else {
			// Regular column (bisa "col" atau "alias:col" atau "*")
			const cleanTok = tok.trim();
			if (cleanTok === '*') {
				columns.push('*');
			} else if (cleanTok.includes(':')) {
				const [alias, col] = cleanTok.split(':').map((s) => s.trim());
				columns.push({ col, alias });
			} else {
				columns.push(cleanTok);
			}
		}
	}

	if (columns.length === 0 && relations.length > 0) {
		// Tetap butuh foreign/local keys untuk join meskipun hanya relasi yang dipilih
	}

	return { columns, relations };
}

function parsePostgrestListValue(rawVal) {
	if (Array.isArray(rawVal)) return rawVal;
	let s = String(rawVal || '').trim();
	if (s.startsWith('(') && s.endsWith(')')) {
		s = s.slice(1, -1);
	}
	if (!s) return [];
	const items = [];
	let current = '';
	let inQuote = null;
	for (let i = 0; i < s.length; i++) {
		const ch = s[i];
		if (inQuote) {
			if (ch === inQuote && s[i - 1] !== '\\') {
				inQuote = null;
			} else {
				current += ch;
			}
		} else if (ch === '"' || ch === "'") {
			inQuote = ch;
		} else if (ch === ',') {
			items.push(current.trim());
			current = '';
		} else {
			current += ch;
		}
	}
	if (current.trim() !== '' || s.endsWith(',')) {
		items.push(current.trim());
	}
	return items.filter((v) => v !== '');
}

function parseOrExpression(table, expr) {
	const parts = splitTopLevelCommas(expr);
	const sqlParts = [];
	const params = [];

	for (const part of parts) {
		const trimmed = part.trim();
		if (!trimmed) continue;

		if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
			const inner = trimmed.slice(4, -1);
			const subParts = splitTopLevelCommas(inner);
			const andSql = [];
			for (const sp of subParts) {
				const built = buildSingleOrCondition(table, sp.trim());
				if (built) {
					andSql.push(built.sql);
					params.push(...built.params);
				}
			}
			if (andSql.length > 0) {
				sqlParts.push(`(${andSql.join(' AND ')})`);
			}
			continue;
		}

		if (trimmed.startsWith('or(') && trimmed.endsWith(')')) {
			const sub = parseOrExpression(table, trimmed.slice(3, -1));
			if (sub.sql) {
				sqlParts.push(`(${sub.sql})`);
				params.push(...sub.params);
			}
			continue;
		}

		const built = buildSingleOrCondition(table, trimmed);
		if (built) {
			sqlParts.push(built.sql);
			params.push(...built.params);
		}
	}

	return {
		sql: sqlParts.join(' OR '),
		params,
	};
}

function buildSingleOrCondition(table, token) {
	const firstDot = token.indexOf('.');
	if (firstDot === -1) return null;
	const secondDot = token.indexOf('.', firstDot + 1);
	if (secondDot === -1) return null;

	const col = token.slice(0, firstDot).trim();
	const op = token.slice(firstDot + 1, secondDot).trim().toLowerCase();
	const rawVal = token.slice(secondDot + 1);

	return buildOperatorCondition(table, col, op, rawVal);
}

function buildOperatorCondition(table, col, op, val, tableAlias = null) {
	if (!tableAlias && String(col).includes('.')) {
		const dotIdx = String(col).indexOf('.');
		const relKey = String(col).slice(0, dotIdx).trim();
		const relCol = String(col).slice(dotIdx + 1).trim();
		const relDef = TABLE_SCHEMA[table]?.relations?.[relKey];
		if (!relDef) {
			throw new Error(`Invalid SQL relation filter: ${table}.${col}`);
		}
		const innerCond = buildOperatorCondition(relDef.table, relCol, op, val, '__rel');
		return {
			sql: `EXISTS (SELECT 1 FROM ${qId(relDef.table)} AS \`__rel\` WHERE \`__rel\`.${qId(relDef.foreignKey)} = ${qId(table)}.${qId(relDef.localKey)} AND ${innerCond.sql})`,
			params: innerCond.params,
		};
	}

	const colSql = tableAlias ? `${qId(tableAlias)}.${qId(col)}` : qId(col);

	switch (op) {
		case 'eq': {
			if (val === null) return { sql: `${colSql} IS NULL`, params: [] };
			return { sql: `${colSql} = ?`, params: [serializeValueForFilter(table, col, val)] };
		}
		case 'neq': {
			if (val === null) return { sql: `${colSql} IS NOT NULL`, params: [] };
			return { sql: `${colSql} != ?`, params: [serializeValueForFilter(table, col, val)] };
		}
		case 'gt':
			return { sql: `${colSql} > ?`, params: [serializeValueForFilter(table, col, val)] };
		case 'gte':
			return { sql: `${colSql} >= ?`, params: [serializeValueForFilter(table, col, val)] };
		case 'lt':
			return { sql: `${colSql} < ?`, params: [serializeValueForFilter(table, col, val)] };
		case 'lte':
			return { sql: `${colSql} <= ?`, params: [serializeValueForFilter(table, col, val)] };
		case 'like':
			return { sql: `CAST(${colSql} AS CHAR) LIKE ?`, params: [String(val)] };
		case 'ilike':
			return { sql: `LOWER(CAST(${colSql} AS CHAR)) LIKE LOWER(?)`, params: [String(val)] };
		case 'is': {
			if (val === null || String(val).toLowerCase() === 'null') {
				return { sql: `${colSql} IS NULL`, params: [] };
			}
			const boolNum = val === true || String(val).toLowerCase() === 'true' || val === 1 ? 1 : 0;
			return { sql: `${colSql} = ?`, params: [boolNum] };
		}
		case 'in': {
			const list = parsePostgrestListValue(val).map((v) => serializeValueForFilter(table, col, v));
			if (list.length === 0) return { sql: '1 = 0', params: [] };
			const placeholders = list.map(() => '?').join(', ');
			return { sql: `${colSql} IN (${placeholders})`, params: list };
		}
		case 'contains': {
			const jsonStr = typeof val === 'string' ? val : JSON.stringify(val);
			return { sql: `JSON_CONTAINS(${colSql}, ?)`, params: [jsonStr] };
		}
		default:
			throw new Error(`Unsupported filter operator: ${op}`);
	}
}

class MysqlQueryBuilder {
	constructor(table) {
		this.table = assertSafeIdentifier(table);
		this.schema = TABLE_SCHEMA[this.table] || { primaryKey: 'id', relations: {} };
		this._action = 'select';
		this._selectStr = '*';
		this._selectOptions = {};
		this._hasSelect = false;
		this._filters = []; // Array of { sql, params }
		this._orders = []; // Array of { col, ascending, nullsFirst }
		this._limit = null;
		this._offset = null;
		this._singleMode = null; // 'single' | 'maybeSingle' | null
		this._payload = null;
		this._upsertOptions = {};
	}

	select(columns = '*', options = {}) {
		this._hasSelect = true;
		this._selectStr = columns || '*';
		if (options && typeof options === 'object') {
			this._selectOptions = options;
		}
		return this;
	}

	insert(payload) {
		this._action = 'insert';
		this._payload = payload;
		return this;
	}

	update(payload) {
		this._action = 'update';
		this._payload = payload;
		return this;
	}

	upsert(payload, options = {}) {
		this._action = 'upsert';
		this._payload = payload;
		this._upsertOptions = options || {};
		return this;
	}

	delete() {
		this._action = 'delete';
		return this;
	}

	eq(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'eq', val));
		return this;
	}

	neq(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'neq', val));
		return this;
	}

	gt(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'gt', val));
		return this;
	}

	gte(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'gte', val));
		return this;
	}

	lt(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'lt', val));
		return this;
	}

	lte(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'lte', val));
		return this;
	}

	like(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'like', val));
		return this;
	}

	ilike(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'ilike', val));
		return this;
	}

	is(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'is', val));
		return this;
	}

	in(col, vals) {
		this._filters.push(buildOperatorCondition(this.table, col, 'in', vals));
		return this;
	}

	contains(col, val) {
		this._filters.push(buildOperatorCondition(this.table, col, 'contains', val));
		return this;
	}

	filter(col, op, val) {
		const cleanOp = String(op || 'eq').toLowerCase();
		if (cleanOp.startsWith('not.')) {
			return this.not(col, cleanOp.slice(4), val);
		}
		this._filters.push(buildOperatorCondition(this.table, col, cleanOp, val));
		return this;
	}

	not(col, op, val) {
		const cleanOp = String(op || '').toLowerCase();
		if (String(col).includes('.')) {
			const cond = buildOperatorCondition(this.table, col, cleanOp, val);
			this._filters.push({ sql: `NOT (${cond.sql})`, params: cond.params });
			return this;
		}
		const colSql = qId(col);

		if (cleanOp === 'is' && (val === null || String(val).toLowerCase() === 'null')) {
			this._filters.push({ sql: `${colSql} IS NOT NULL`, params: [] });
			return this;
		}
		if (cleanOp === 'in') {
			const list = parsePostgrestListValue(val).map((v) => serializeValueForFilter(this.table, col, v));
			if (list.length === 0) {
				return this;
			}
			const placeholders = list.map(() => '?').join(', ');
			this._filters.push({ sql: `(${colSql} IS NULL OR ${colSql} NOT IN (${placeholders}))`, params: list });
			return this;
		}

		const cond = buildOperatorCondition(this.table, col, cleanOp, val);
		this._filters.push({ sql: `NOT (${cond.sql})`, params: cond.params });
		return this;
	}

	match(obj) {
		if (obj && typeof obj === 'object') {
			for (const [k, v] of Object.entries(obj)) {
				this.eq(k, v);
			}
		}
		return this;
	}

	or(expr) {
		const parsed = parseOrExpression(this.table, expr);
		if (parsed.sql) {
			this._filters.push({ sql: `(${parsed.sql})`, params: parsed.params });
		}
		return this;
	}

	order(col, { ascending = true, nullsFirst } = {}) {
		this._orders.push({ col, ascending, nullsFirst });
		return this;
	}

	limit(n) {
		const num = parseInt(n, 10);
		if (!Number.isNaN(num) && num >= 0) {
			this._limit = num;
		}
		return this;
	}

	range(from, to) {
		const start = Math.max(0, parseInt(from, 10) || 0);
		const end = Math.max(start, parseInt(to, 10) || start);
		this._offset = start;
		this._limit = end - start + 1;
		return this;
	}

	single() {
		this._singleMode = 'single';
		return this;
	}

	maybeSingle() {
		this._singleMode = 'maybeSingle';
		return this;
	}

	_buildWhereClause() {
		if (this._filters.length === 0) return { sql: '', params: [] };
		const parts = this._filters.map((f) => f.sql);
		const params = this._filters.flatMap((f) => f.params);
		return {
			sql: `WHERE ${parts.join(' AND ')}`,
			params,
		};
	}

	_buildOrderClause() {
		if (this._orders.length === 0) return '';
		const parts = this._orders.map(({ col, ascending, nullsFirst }) => {
			const c = qId(col);
			const dir = ascending ? 'ASC' : 'DESC';
			if (ascending && nullsFirst === false) {
				return `CASE WHEN ${c} IS NULL THEN 1 ELSE 0 END ASC, ${c} ASC`;
			}
			if (!ascending && nullsFirst === true) {
				return `CASE WHEN ${c} IS NULL THEN 0 ELSE 1 END ASC, ${c} DESC`;
			}
			return `${c} ${dir}`;
		});
		return `ORDER BY ${parts.join(', ')}`;
	}

	_buildLimitClause() {
		if (this._limit === null && this._offset === null) return '';
		const limitVal = this._limit !== null ? this._limit : 1000000;
		const offsetVal = this._offset !== null ? this._offset : 0;
		return offsetVal > 0 ? `LIMIT ${limitVal} OFFSET ${offsetVal}` : `LIMIT ${limitVal}`;
	}

	async _attachRelations(rows, relations) {
		if (!rows || rows.length === 0 || !relations || relations.length === 0) return rows;
		const tableRelations = this.schema.relations || {};

		for (const relSpec of relations) {
			const relDef = tableRelations[relSpec.targetKey];
			if (!relDef) {
				// Jika relasi tidak dikenal, tetap isi null agar tidak crash
				for (const row of rows) {
					row[relSpec.outputKey] = null;
				}
				continue;
			}

			const localValues = [...new Set(rows.map((r) => r[relDef.localKey]).filter((v) => v !== null && v !== undefined && v !== ''))];
			if (localValues.length === 0) {
				for (const row of rows) {
					row[relSpec.outputKey] = relDef.type === 'many' ? [] : null;
				}
				continue;
			}

			// Pastikan foreignKey ikut ter-select agar bisa dipetakan
			const innerParsed = parseSelectSpec(relSpec.innerSelect);
			let innerSelectStr = relSpec.innerSelect;
			const hasStar = innerParsed.columns.includes('*');
			const hasFk = innerParsed.columns.some(
				(c) => (typeof c === 'string' ? c === relDef.foreignKey : c.col === relDef.foreignKey)
			);
			const shouldStripFk = !hasStar && !hasFk;
			if (shouldStripFk) {
				innerSelectStr = `${relDef.foreignKey}, ${innerSelectStr}`;
			}

			const childBuilder = new MysqlQueryBuilder(relDef.table)
				.select(innerSelectStr)
				.in(relDef.foreignKey, localValues);

			const { data: childRows, error: childErr } = await childBuilder.execute();
			if (childErr) throw childErr;

			if (relDef.type === 'many') {
				const grouped = new Map();
				for (const cr of childRows || []) {
					const k = String(cr[relDef.foreignKey]);
					if (!grouped.has(k)) grouped.set(k, []);
					const cleanCr = { ...cr };
					if (shouldStripFk) delete cleanCr[relDef.foreignKey];
					grouped.get(k).push(cleanCr);
				}
				for (const row of rows) {
					const lv = row[relDef.localKey];
					row[relSpec.outputKey] = lv !== null && lv !== undefined ? grouped.get(String(lv)) || [] : [];
				}
			} else {
				const mapped = new Map();
				for (const cr of childRows || []) {
					const k = String(cr[relDef.foreignKey]);
					if (!mapped.has(k)) {
						const cleanCr = { ...cr };
						if (shouldStripFk) delete cleanCr[relDef.foreignKey];
						mapped.set(k, cleanCr);
					}
				}
				for (const row of rows) {
					const lv = row[relDef.localKey];
					row[relSpec.outputKey] = lv !== null && lv !== undefined ? mapped.get(String(lv)) || null : null;
				}
			}
		}

		let filteredRows = rows;
		const innerSpecs = relations.filter((r) => r.inner);
		if (innerSpecs.length > 0) {
			filteredRows = rows.filter((row) =>
				innerSpecs.every((r) => {
					const val = row[r.outputKey];
					if (Array.isArray(val)) return val.length > 0;
					return val !== null && val !== undefined;
				})
			);
		}

		return filteredRows;
	}

	async _executeSelect() {
		const { columns, relations } = parseSelectSpec(this._selectStr);
		const where = this._buildWhereClause();
		const order = this._buildOrderClause();
		const limit = this._buildLimitClause();

		let totalCount = null;
		if (this._selectOptions?.count === 'exact') {
			const countSql = `SELECT COUNT(*) AS total FROM ${qId(this.table)} ${where.sql}`;
			const { rows: countRows } = await executeSql(countSql, where.params);
			totalCount = Number(countRows?.[0]?.total || 0);
			if (this._selectOptions?.head) {
				return { data: null, error: null, count: totalCount };
			}
		}

		const hasStar = columns.includes('*');
		const tableRelations = this.schema.relations || {};
		const neededLocalKeys = new Set();
		const explicitCols = new Set();

		for (const c of columns) {
			if (typeof c === 'string' && c !== '*') explicitCols.add(c);
			else if (c && typeof c === 'object') explicitCols.add(c.col);
		}

		for (const rel of relations) {
			const relDef = tableRelations[rel.targetKey];
			if (relDef?.localKey && !hasStar && !explicitCols.has(relDef.localKey)) {
				neededLocalKeys.add(relDef.localKey);
			}
		}

		let selectListSql = '*';
		if (!hasStar) {
			const colExprs = [];
			for (const c of columns) {
				if (typeof c === 'string') {
					colExprs.push(qId(c));
				} else if (c && typeof c === 'object') {
					colExprs.push(`${qId(c.col)} AS ${qId(c.alias)}`);
				}
			}
			for (const lk of neededLocalKeys) {
				colExprs.push(qId(lk));
			}
			selectListSql = colExprs.length > 0 ? colExprs.join(', ') : '*';
		}

		const sql = `SELECT ${selectListSql} FROM ${qId(this.table)} ${where.sql} ${order} ${limit}`.trim();
		const { rows: rawRows } = await executeSql(sql, where.params);
		let normalized = (rawRows || []).map((r) => normalizeRowFromMysql(this.table, r));

		if (relations.length > 0) {
			normalized = await this._attachRelations(normalized, relations);
			for (const lk of neededLocalKeys) {
				for (const row of normalized) {
					delete row[lk];
				}
			}
		}

		if (this._singleMode === 'single') {
			if (normalized.length === 0) {
				return {
					data: null,
					error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
					count: totalCount,
				};
			}
			return { data: normalized[0], error: null, count: totalCount };
		}

		if (this._singleMode === 'maybeSingle') {
			return { data: normalized[0] || null, error: null, count: totalCount };
		}

		return { data: normalized, error: null, count: totalCount };
	}

	_prepareRowForInsert(rawRow) {
		const row = { ...rawRow };
		const pk = this.schema.primaryKey || 'id';
		if (this.schema.autoUuid && (row[pk] === undefined || row[pk] === null || row[pk] === '')) {
			row[pk] = crypto.randomUUID();
		}
		if (this.schema.autoIncrement && (row[pk] === undefined || row[pk] === null)) {
			delete row[pk];
		}
		const clean = {};
		for (const [k, v] of Object.entries(row)) {
			if (v !== undefined) {
				clean[assertSafeIdentifier(k)] = serializeValueForWrite(this.table, k, v);
			}
		}
		return clean;
	}

	async _executeInsert() {
		const rawList = Array.isArray(this._payload) ? this._payload : [this._payload];
		if (rawList.length === 0) {
			return { data: this._singleMode ? null : [], error: null, count: 0 };
		}

		const prepared = rawList.map((r) => this._prepareRowForInsert(r));
		const allCols = [...new Set(prepared.flatMap((r) => Object.keys(r)))];
		if (allCols.length === 0) {
			return { data: null, error: { message: 'Insert payload cannot be empty', code: '400' } };
		}

		const colListSql = allCols.map(qId).join(', ');
		const rowPlaceholders = `(${allCols.map(() => '?').join(', ')})`;
		const valuesPlaceholders = prepared.map(() => rowPlaceholders).join(', ');
		const params = [];
		for (const r of prepared) {
			for (const c of allCols) {
				params.push(c in r ? r[c] : null);
			}
		}

		const sql = `INSERT INTO ${qId(this.table)} (${colListSql}) VALUES ${valuesPlaceholders}`;
		const { rows: result } = await executeSql(sql, params);
		const affected = result?.affectedRows ?? prepared.length;

		if (!this._hasSelect) {
			return {
				data: null,
				error: null,
				count: this._selectOptions?.count === 'exact' ? affected : null,
			};
		}

		// Ambil kembali data yang baru di-insert jika .select() dipanggil
		const pk = this.schema.primaryKey || 'id';
		let fetched = [];
		if (this.schema.autoIncrement && result?.insertId) {
			const startId = Number(result.insertId);
			const ids = Array.from({ length: prepared.length }, (_, idx) => startId + idx);
			const res = await new MysqlQueryBuilder(this.table).select(this._selectStr).in(pk, ids).execute();
			fetched = res.data || [];
		} else {
			const pkValues = prepared.map((r) => r[pk]).filter((v) => v !== undefined && v !== null);
			if (pkValues.length > 0) {
				const res = await new MysqlQueryBuilder(this.table).select(this._selectStr).in(pk, pkValues).execute();
				fetched = res.data || [];
			} else {
				fetched = prepared.map((r) => normalizeRowFromMysql(this.table, r));
			}
		}

		if (this._singleMode === 'single' || this._singleMode === 'maybeSingle') {
			return { data: fetched[0] || null, error: null, count: fetched.length };
		}
		return { data: fetched, error: null, count: fetched.length };
	}

	async _executeUpsert() {
		const rawList = Array.isArray(this._payload) ? this._payload : [this._payload];
		if (rawList.length === 0) {
			return { data: this._singleMode ? null : [], error: null, count: 0 };
		}

		const prepared = rawList.map((r) => this._prepareRowForInsert(r));
		const allCols = [...new Set(prepared.flatMap((r) => Object.keys(r)))];
		if (allCols.length === 0) {
			return { data: null, error: { message: 'Upsert payload cannot be empty', code: '400' } };
		}

		const onConflictRaw = this._upsertOptions?.onConflict || this.schema.primaryKey || 'id';
		const conflictCols = new Set(
			String(onConflictRaw)
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean)
		);
		const ignoreDuplicates = Boolean(this._upsertOptions?.ignoreDuplicates);

		const colListSql = allCols.map(qId).join(', ');
		const rowPlaceholders = `(${allCols.map(() => '?').join(', ')})`;
		const valuesPlaceholders = prepared.map(() => rowPlaceholders).join(', ');
		const params = [];
		for (const r of prepared) {
			for (const c of allCols) {
				params.push(c in r ? r[c] : null);
			}
		}

		let sql;
		if (ignoreDuplicates) {
			sql = `INSERT IGNORE INTO ${qId(this.table)} (${colListSql}) VALUES ${valuesPlaceholders}`;
		} else {
			const updateCols = allCols.filter((c) => !conflictCols.has(c) && c !== 'created_at');
			const updateClause =
				updateCols.length > 0
					? updateCols.map((c) => `${qId(c)} = VALUES(${qId(c)})`).join(', ')
					: `${qId(allCols[0])} = VALUES(${qId(allCols[0])})`;
			sql = `INSERT INTO ${qId(this.table)} (${colListSql}) VALUES ${valuesPlaceholders} ON DUPLICATE KEY UPDATE ${updateClause}`;
		}

		const { rows: result } = await executeSql(sql, params);
		const countVal = this._upsertOptions?.count === 'exact' || this._selectOptions?.count === 'exact'
			? prepared.length
			: null;

		if (!this._hasSelect) {
			return { data: null, error: null, count: countVal };
		}

		const pk = this.schema.primaryKey || 'id';
		let fetched = [];
		const pkValues = prepared.map((r) => r[pk]).filter((v) => v !== undefined && v !== null);
		if (pkValues.length > 0) {
			const res = await new MysqlQueryBuilder(this.table).select(this._selectStr).in(pk, pkValues).execute();
			fetched = res.data || [];
		} else if (this.schema.autoIncrement && result?.insertId) {
			const res = await new MysqlQueryBuilder(this.table).select(this._selectStr).eq(pk, result.insertId).execute();
			fetched = res.data || [];
		} else {
			fetched = prepared.map((r) => normalizeRowFromMysql(this.table, r));
		}

		if (this._singleMode === 'single' || this._singleMode === 'maybeSingle') {
			return { data: fetched[0] || null, error: null, count: countVal ?? fetched.length };
		}
		return { data: fetched, error: null, count: countVal ?? fetched.length };
	}

	async _executeUpdate() {
		const updates = {};
		for (const [k, v] of Object.entries(this._payload || {})) {
			if (v !== undefined) {
				updates[assertSafeIdentifier(k)] = serializeValueForWrite(this.table, k, v);
			}
		}

		const updateCols = Object.keys(updates);
		if (updateCols.length === 0) {
			return { data: this._singleMode ? null : [], error: null };
		}

		const where = this._buildWhereClause();
		const pk = this.schema.primaryKey || 'id';

		// Ambil PK target sebelum update bila perlu dikembalikan oleh .select()
		let targetPks = null;
		if (this._hasSelect) {
			const preSql = `SELECT ${qId(pk)} FROM ${qId(this.table)} ${where.sql}`;
			const { rows: preRows } = await executeSql(preSql, where.params);
			targetPks = (preRows || []).map((r) => r[pk]);
			if (targetPks.length === 0) {
				if (this._singleMode === 'single') {
					return { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
				}
				return { data: this._singleMode === 'maybeSingle' ? null : [], error: null };
			}
		}

		const setSql = updateCols.map((c) => `${qId(c)} = ?`).join(', ');
		const setParams = updateCols.map((c) => updates[c]);
		const sql = `UPDATE ${qId(this.table)} SET ${setSql} ${where.sql}`.trim();
		await executeSql(sql, [...setParams, ...where.params]);

		if (!this._hasSelect) {
			return { data: null, error: null };
		}

		const res = await new MysqlQueryBuilder(this.table).select(this._selectStr).in(pk, targetPks).execute();
		const rows = res.data || [];
		if (this._singleMode === 'single') {
			if (rows.length === 0) {
				return { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
			}
			return { data: rows[0], error: null };
		}
		if (this._singleMode === 'maybeSingle') {
			return { data: rows[0] || null, error: null };
		}
		return { data: rows, error: null };
	}

	async _executeDelete() {
		const where = this._buildWhereClause();
		let deletedRows = null;

		if (this._hasSelect) {
			const preQuery = new MysqlQueryBuilder(this.table).select(this._selectStr);
			preQuery._filters = [...this._filters];
			preQuery._orders = [...this._orders];
			preQuery._limit = this._limit;
			preQuery._offset = this._offset;
			const preData = await preQuery.execute();
			if (preData.error) throw preData.error;
			deletedRows = preData.data || [];
		}

		const sql = `DELETE FROM ${qId(this.table)} ${where.sql}`.trim();
		await executeSql(sql, where.params);

		if (!this._hasSelect) {
			return { data: null, error: null };
		}
		if (this._singleMode === 'single') {
			return { data: deletedRows?.[0] || null, error: null };
		}
		if (this._singleMode === 'maybeSingle') {
			return { data: deletedRows?.[0] || null, error: null };
		}
		return { data: deletedRows || [], error: null };
	}

	async execute() {
		try {
			if (this._action === 'select') return await this._executeSelect();
			if (this._action === 'insert') return await this._executeInsert();
			if (this._action === 'upsert') return await this._executeUpsert();
			if (this._action === 'update') return await this._executeUpdate();
			if (this._action === 'delete') return await this._executeDelete();
			throw new Error(`Unsupported query action: ${this._action}`);
		} catch (err) {
			return {
				data: null,
				error: mapMysqlError(err),
				count: null,
			};
		}
	}

	then(resolve, reject) {
		return this.execute().then(resolve, reject);
	}
}

export function createDbClient() {
	return {
		from(table) {
			return new MysqlQueryBuilder(table);
		},
	};
}

export const dbAdmin = createDbClient();
