/**
 * SCRIPT RESET DATA MYSQL (KECUALI USERS)
 * Menghapus seluruh isi tabel master & transaksional di database MySQL,
 * TETAP MEMPERTAHANKAN tabel users.
 */

const path = require('path');
const readline = require('readline');
const mysql = require('mysql2/promise');

require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });
if (!process.env.MYSQL_HOST && !process.env.MYSQL_URL && !process.env.DATABASE_URL) {
	require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
}

const TABLES_TO_CLEAR = [
	'absensi_mapel_siswa',
	'absensi_mapel',
	'absensi_harian_siswa',
	'absensi_harian',
	'nilai_siswa',
	'nilai_tugas',
	'pengumpulan_tugas',
	'tugas_online',
	'poin',
	'kesiswaan_pemanggilan_ortu',
	'kesiswaan_penanganan_santri',
	'kesiswaan_sanksi',
	'kesiswaan_prestasi',
	'ekskul_anggota',
	'ekskul',
	'keamanan_surat_izin',
	'kurikulum_kktp',
	'rapor_nilai_tp',
	'rapor_tp',
	'rapor_nilai_kuantitatif',
	'rapor_nilai_kualitatif',
	'rapor_ekstrakurikuler',
	'rapor_ketidakhadiran',
	'rapor_status_kelas',
	'rapor_pleno_kenaikan',
	'rapor_pengaturan',
	'master_ekstrakurikuler',
	'master_template_catatan',
	'grup',
	'jurnal',
	'jadwal',
	'guru_kbm',
	'wali_kelas',
	'siswa',
	'kelas',
	'mapel',
	'catatan',
	'notifikasi',
	'tutorials',
	'game_sessions',
	'game_questions',
	'game_packages',
	'tahun_ajar',
	'app_settings',
];

async function createConnection() {
	const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
	if (url) return mysql.createConnection(url);
	return mysql.createConnection({
		host: process.env.MYSQL_HOST || '127.0.0.1',
		port: parseInt(process.env.MYSQL_PORT || '3306', 10),
		user: process.env.MYSQL_USER || 'root',
		password: process.env.MYSQL_PASSWORD || '',
		database: process.env.MYSQL_DATABASE || 'guru_app',
		charset: 'utf8mb4',
	});
}

async function confirmAction() {
	const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
	return new Promise((resolve) => {
		console.log('=================================================================');
		console.log('⚠️  PERINGATAN: OPERASI INI AKAN MENGHAPUS SEMUA ISI TABEL MYSQL');
		console.log('Target DB   :', process.env.MYSQL_DATABASE || 'guru_app');
		console.log('Tabel Aman  : users (TIDAK AKAN DIHAPUS)');
		console.log(`Tabel Hapus : ${TABLES_TO_CLEAR.length} tabel`);
		console.log('=================================================================');
		rl.question('Apakah Anda yakin ingin melanjutkan? Ketik "Y" lalu tekan Enter: ', (answer) => {
			rl.close();
			resolve(answer.trim().toUpperCase() === 'Y');
		});
	});
}

async function run() {
	const confirmed = await confirmAction();
	if (!confirmed) {
		console.log('Operasi dibatalkan oleh pengguna.');
		process.exit(0);
	}

	const conn = await createConnection();
	try {
		console.log('\nMemulai proses pembersihan tabel...');
		await conn.query('SET FOREIGN_KEY_CHECKS = 0');
		for (const table of TABLES_TO_CLEAR) {
			process.stdout.write(`Mengosongkan tabel ${table}... `);
			try {
				await conn.query(`TRUNCATE TABLE \`${table}\``);
				console.log('[SUKSES]');
			} catch (err) {
				console.log(`[LEWATI/GAGAL: ${err.message}]`);
			}
		}
		await conn.query('SET FOREIGN_KEY_CHECKS = 1');
		console.log('\n✔ Selesai!');
	} finally {
		await conn.end();
	}
}

run().catch((err) => {
	console.error('Error:', err);
	process.exit(1);
});
