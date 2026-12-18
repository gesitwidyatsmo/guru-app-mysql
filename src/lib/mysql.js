import mysql from 'mysql2/promise';

const globalForMysql = globalThis;

function getMysqlConfig() {
	if (process.env.MYSQL_URL || process.env.DATABASE_URL) {
		const urlStr = process.env.MYSQL_URL || process.env.DATABASE_URL;
		return {
			uri: urlStr,
			waitForConnections: true,
			connectionLimit: parseInt(process.env.MYSQL_POOL_LIMIT || '10', 10),
			queueLimit: 0,
			charset: 'utf8mb4',
			dateStrings: true,
		};
	}

	const host = process.env.MYSQL_HOST || '127.0.0.1';
	const port = parseInt(process.env.MYSQL_PORT || '3306', 10);
	const user = process.env.MYSQL_USER || 'root';
	const password = process.env.MYSQL_PASSWORD || '';
	const database = process.env.MYSQL_DATABASE || 'guru_app';
	const useSsl = process.env.MYSQL_SSL === 'true' || process.env.MYSQL_SSL === '1';

	const config = {
		host,
		port,
		user,
		password,
		database,
		waitForConnections: true,
		connectionLimit: parseInt(process.env.MYSQL_POOL_LIMIT || '10', 10),
		queueLimit: 0,
		charset: 'utf8mb4',
		dateStrings: true,
	};

	if (useSsl) {
		config.ssl = {
			rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false',
		};
	}

	return config;
}

export function isMysqlConfigured() {
	return Boolean(
		process.env.MYSQL_URL ||
		process.env.DATABASE_URL ||
		(process.env.MYSQL_HOST && process.env.MYSQL_DATABASE)
	);
}

export function getMysqlPool() {
	if (!globalForMysql.__guruAppMysqlPool) {
		const config = getMysqlConfig();
		if (config.uri) {
			globalForMysql.__guruAppMysqlPool = mysql.createPool(config.uri);
		} else {
			globalForMysql.__guruAppMysqlPool = mysql.createPool(config);
		}
	}
	return globalForMysql.__guruAppMysqlPool;
}

export async function executeSql(sql, params = []) {
	const pool = getMysqlPool();
	const [rows, fields] = await pool.query(sql, params);
	return { rows, fields };
}
