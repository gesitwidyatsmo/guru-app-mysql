/**
 * SCRIPT BUAT ADMIN BARU GURUAPP (MYSQL)
 *
 * Penggunaan:
 * 1. Mode Interaktif (ditanya satu per satu):
 *    npm run db:create-admin
 *
 * 2. Mode Langsung (Command Line Arguments):
 *    node scripts/create_admin.js --username admin2 --password password123 --nama "Admin Cadangan" --nip "19800101"
 */

const path = require('path');
const readline = require('readline');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });
if (!process.env.MYSQL_HOST && !process.env.MYSQL_URL && !process.env.DATABASE_URL) {
	require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
}

function generateUID() {
	return 'UID-' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase();
}

function parseArgs() {
	const args = process.argv.slice(2);
	const params = {};
	for (let i = 0; i < args.length; i++) {
		if (args[i].startsWith('--')) {
			const key = args[i].replace(/^--/, '');
			const val = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
			params[key] = val;
		}
	}
	return params;
}

function promptQuestion(rl, question, defaultValue = '') {
	return new Promise((resolve) => {
		const promptText = defaultValue ? `${question} [${defaultValue}]: ` : `${question}: `;
		rl.question(promptText, (answer) => {
			resolve(answer.trim() || defaultValue);
		});
	});
}

async function createConnection() {
	const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
	if (url) return mysql.createConnection(url);

	const config = {
		host: process.env.MYSQL_HOST || '127.0.0.1',
		port: parseInt(process.env.MYSQL_PORT || '3306', 10),
		user: process.env.MYSQL_USER || 'root',
		password: process.env.MYSQL_PASSWORD || '',
		database: process.env.MYSQL_DATABASE || 'guru_app',
		charset: 'utf8mb4',
	};
	if (process.env.MYSQL_SSL === 'true' || process.env.MYSQL_SSL === '1') {
		config.ssl = {
			rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false',
		};
	}
	return mysql.createConnection(config);
}

async function main() {
	const cliArgs = parseArgs();
	let username = cliArgs.username;
	let password = cliArgs.password;
	let namaLengkap = cliArgs.nama || cliArgs.name;
	let nip = cliArgs.nip || null;

	if (!username || !password || !namaLengkap) {
		const rl = readline.createInterface({
			input: process.stdin,
			output: process.stdout,
		});

		console.log('=================================================================');
		console.log('🛠️  PEMBUATAN AKUN ADMIN BARU (GURUAPP - MYSQL)');
		console.log('Target Database:', process.env.MYSQL_DATABASE || 'guru_app', '@', process.env.MYSQL_HOST || '127.0.0.1');
		console.log('=================================================================\n');

		if (!username) {
			while (!username) {
				username = await promptQuestion(rl, 'Masukkan Username login (tanpa spasi)');
				username = username.toLowerCase().replace(/\s+/g, '');
				if (!username) console.log('❌ Username tidak boleh kosong!');
			}
		}

		if (!password) {
			while (!password) {
				password = await promptQuestion(rl, 'Masukkan Password (minimal 6 karakter)');
				if (!password || password.length < 6) {
					console.log('❌ Password minimal 6 karakter!');
					password = '';
				}
			}
		}

		if (!namaLengkap) {
			while (!namaLengkap) {
				namaLengkap = await promptQuestion(rl, 'Masukkan Nama Lengkap Admin');
				if (!namaLengkap) console.log('❌ Nama lengkap tidak boleh kosong!');
			}
		}

		if (nip === null || nip === undefined) {
			const inputNip = await promptQuestion(rl, 'Masukkan NIP (opsional, tekan Enter untuk lewati)');
			nip = inputNip ? inputNip.trim() : null;
		}

		rl.close();
	}

	username = String(username).toLowerCase().trim().replace(/\s+/g, '');
	const conn = await createConnection();

	try {
		console.log('\nSedang memproses pendaftaran ke MySQL...');

		const [existingRows] = await conn.query('SELECT id_user FROM `users` WHERE `username` = ? LIMIT 1', [username]);
		if (existingRows.length > 0) {
			console.error(`❌ Gagal: Username "${username}" sudah digunakan pengguna lain.`);
			process.exit(1);
		}

		const newUserId = generateUID();
		const passwordHash = await bcrypt.hash(String(password), 10);

		await conn.query(
			'INSERT INTO `users` (`id_user`, `auth_id`, `username`, `password_hash`, `nama_lengkap`, `role`, `nip`) VALUES (?, ?, ?, ?, ?, ?, ?)',
			[newUserId, newUserId, username, passwordHash, namaLengkap, 'Admin', nip || null]
		);

		console.log('\n=================================================================');
		console.log('✔ SUKSES! AKUN ADMIN BARU BERHASIL DIBUAT');
		console.log('=================================================================');
		console.log('Username     :', username);
		console.log('Nama Lengkap :', namaLengkap);
		console.log('Role         : Admin');
		if (nip) console.log('NIP          :', nip);
		console.log('ID User      :', newUserId);
		console.log('=================================================================');
		console.log('Anda sekarang bisa login di aplikasi menggunakan:');
		console.log(`Username: ${username}`);
		console.log(`Password: ${password}`);
		console.log('=================================================================\n');
	} finally {
		await conn.end();
	}
}

main().catch((err) => {
	console.error('Terjadi error fatal:', err);
	process.exit(1);
});
