const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });

const TABLES = [
	'rapor_tp',
	'rapor_nilai_kuantitatif',
	'rapor_nilai_tp',
	'rapor_nilai_kualitatif',
	'rapor_ekstrakurikuler',
	'rapor_ketidakhadiran',
	'rapor_pengaturan',
	'rapor_status_kelas',
	'rapor_pleno_kenaikan',
	'master_ekstrakurikuler',
	'master_template_catatan',
];

async function checkTables() {
	const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
	const conn = url
		? await mysql.createConnection(url)
		: await mysql.createConnection({
				host: process.env.MYSQL_HOST || '127.0.0.1',
				port: parseInt(process.env.MYSQL_PORT || '3306', 10),
				user: process.env.MYSQL_USER || 'root',
				password: process.env.MYSQL_PASSWORD || '',
				database: process.env.MYSQL_DATABASE || 'guru_app',
			});

	try {
		console.log('--- Pemeriksaan Tabel ERapor di MySQL ---');
		let allReady = true;
		for (const table of TABLES) {
			try {
				await conn.query(`SELECT 1 FROM \`${table}\` LIMIT 1`);
				console.log(`✅ Tabel '${table}': Siap`);
			} catch (err) {
				console.log(`❌ Tabel '${table}': ${err.message}`);
				allReady = false;
			}
		}

		if (!allReady) {
			console.log('\n⚠️  Harap jalankan file skema sql/mysql_schema.sql di MySQL.');
		} else {
			console.log('\n🎉 Seluruh tabel ERapor siap digunakan!');
		}
	} finally {
		await conn.end();
	}
}

checkTables().catch((err) => {
	console.error('Error koneksi MySQL:', err.message);
	process.exit(1);
});
