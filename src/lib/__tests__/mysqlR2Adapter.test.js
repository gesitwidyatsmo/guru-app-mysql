jest.mock('@/lib/mysql', () => ({
	executeSql: jest.fn(),
}));

const mockSend = jest.fn();
jest.mock('@aws-sdk/client-s3', () => {
	return {
		S3Client: jest.fn(() => ({ send: (...args) => mockSend(...args) })),
		PutObjectCommand: jest.fn((input) => ({ type: 'PutObject', input })),
		GetObjectCommand: jest.fn((input) => ({ type: 'GetObject', input })),
		DeleteObjectCommand: jest.fn((input) => ({ type: 'DeleteObject', input })),
		ListObjectsV2Command: jest.fn((input) => ({ type: 'ListObjectsV2', input })),
		HeadObjectCommand: jest.fn((input) => ({ type: 'HeadObject', input })),
	};
});

import { executeSql } from '@/lib/mysql';
import { createDbClient } from '@/lib/db';
import { buildR2Key, extractR2KeyFromUrl, getR2PublicUrl, uploadToR2 } from '@/lib/r2';

describe('MySQL Query Adapter (src/lib/db.js)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('membangun query SELECT dengan filter eq, or, range, dan normalisasi tipe data', async () => {
		executeSql.mockResolvedValueOnce({
			rows: [
				{
					id: 'j1',
					guru_id: 'u1',
					tanggal: '2026-12-17',
					tuntas: 1,
					semester: 1,
					durasi_menit: '45',
				},
			],
		});

		const db = createDbClient();
		const { data, error } = await db
			.from('jurnal')
			.select('id, guru_id, tanggal, tuntas, semester, durasi_menit')
			.eq('kelas', 'VII A')
			.or('status_verifikasi.eq.draft_bentrok,status_kehadiran.ilike.%Draft Bentrok%')
			.order('tanggal', { ascending: false })
			.range(0, 9);

		expect(error).toBeNull();
		expect(executeSql).toHaveBeenCalledTimes(1);
		const [sql, params] = executeSql.mock.calls[0];
		expect(sql).toContain('FROM `jurnal`');
		expect(sql).toContain('`kelas` = ?');
		expect(sql).toContain('LOWER(CAST(`status_kehadiran` AS CHAR)) LIKE LOWER(?)');
		expect(sql).toContain('ORDER BY `tanggal` DESC');
		expect(sql).toContain('LIMIT 10');
		expect(params).toEqual(['VII A', 'draft_bentrok', '%Draft Bentrok%']);
		expect(data[0].tuntas).toBe(true);
		expect(data[0].durasi_menit).toBe(45);
	});

	test('mendukung nested relation select dan alias wali:id_wali_kelas', async () => {
		executeSql
			.mockResolvedValueOnce({
				rows: [{ id: 'k1', nama_kelas: 'VII A', id_wali_kelas: 'u1', wali_kelas: 'Ahmad' }],
			})
			.mockResolvedValueOnce({
				rows: [{ id_user: 'u1', nama_lengkap: 'Ahmad Fauzi', nip: '1985' }],
			});

		const db = createDbClient();
		const { data, error } = await db
			.from('kelas')
			.select('*, wali:id_wali_kelas(id_user, nama_lengkap, nip)')
			.eq('id', 'k1')
			.single();

		expect(error).toBeNull();
		expect(data.wali).toEqual({ id_user: 'u1', nama_lengkap: 'Ahmad Fauzi', nip: '1985' });
	});

	test('mendukung not(col, in, ...) dengan format PostgREST string', async () => {
		executeSql.mockResolvedValueOnce({ rows: [] });
		const db = createDbClient();
		await db.from('mapel').select('id, mapel').not('id', 'in', '("MP-ASW","MP-KHOT")');

		const [sql, params] = executeSql.mock.calls[0];
		expect(sql).toContain('NOT IN (?, ?)');
		expect(params).toEqual(['MP-ASW', 'MP-KHOT']);
	});

	test('memetakan ER_DUP_ENTRY menjadi code 23505', async () => {
		const dupErr = new Error('Duplicate entry');
		dupErr.code = 'ER_DUP_ENTRY';
		dupErr.errno = 1062;
		executeSql.mockRejectedValueOnce(dupErr);

		const db = createDbClient();
		const { data, error } = await db.from('mapel').insert({ id: 'MP-1', mapel: 'Matematika' });
		expect(data).toBeNull();
		expect(error.code).toBe('23505');
	});

	test('mendukung upsert dengan ON DUPLICATE KEY UPDATE', async () => {
		executeSql.mockResolvedValueOnce({ rows: { affectedRows: 1 } });
		const db = createDbClient();
		const { error } = await db
			.from('app_settings')
			.upsert({ key: 'maintenance', value: { enabled: true } }, { onConflict: 'key' });

		expect(error).toBeNull();
		const [sql, params] = executeSql.mock.calls[0];
		expect(sql).toContain('INSERT INTO `app_settings`');
		expect(sql).toContain('ON DUPLICATE KEY UPDATE');
		expect(params[0]).toBe('maintenance');
		expect(params[1]).toBe('{"enabled":true}');
	});

	test('mendukung delete().eq(...).select() tanpa error execute dan meneruskan filter ke pre-select', async () => {
		executeSql
			.mockResolvedValueOnce({ rows: [{ id: 'j1', guru_id: 'u1' }] })
			.mockResolvedValueOnce({ rows: { affectedRows: 1 } });

		const db = createDbClient();
		const { data, error } = await db.from('jurnal').delete().eq('id', 'j1').select();

		expect(error).toBeNull();
		expect(data).toEqual([{ id: 'j1', guru_id: 'u1' }]);
		expect(executeSql).toHaveBeenCalledTimes(2);
		expect(executeSql.mock.calls[0][0]).toContain('SELECT * FROM `jurnal` WHERE `id` = ?');
		expect(executeSql.mock.calls[0][1]).toEqual(['j1']);
		expect(executeSql.mock.calls[1][0]).toContain('DELETE FROM `jurnal` WHERE `id` = ?');
		expect(executeSql.mock.calls[1][1]).toEqual(['j1']);
	});

	test('mendukung filter kolom relasi bertitik (table.kolom) dan !inner join', async () => {
		executeSql
			.mockResolvedValueOnce({
				rows: [{ id: 'p1', siswa_id: 's1', poin: 10 }],
			})
			.mockResolvedValueOnce({
				rows: [{ id: 's1', kelas: 'VII.A' }],
			});

		const db = createDbClient();
		const { data, error } = await db
			.from('poin')
			.select('id, siswa_id, poin, siswa!inner(kelas)')
			.eq('siswa.kelas', 'VII.A');

		expect(error).toBeNull();
		expect(data).toEqual([{ id: 'p1', siswa_id: 's1', poin: 10, siswa: { kelas: 'VII.A' } }]);
		const [sql, params] = executeSql.mock.calls[0];
		expect(sql).toContain('EXISTS (SELECT 1 FROM `siswa` AS `__rel` WHERE `__rel`.`id` = `poin`.`siswa_id` AND `__rel`.`kelas` = ?)');
		expect(params).toEqual(['VII.A']);
	});
});

describe('Cloudflare R2 Helper (src/lib/r2.js)', () => {
	const oldEnv = process.env;

	beforeEach(() => {
		jest.clearAllMocks();
		process.env = {
			...oldEnv,
			R2_ACCOUNT_ID: 'acc-123',
			R2_ACCESS_KEY_ID: 'key-123',
			R2_SECRET_ACCESS_KEY: 'sec-123',
			R2_BUCKET_NAME: 'guru-app',
			R2_PUBLIC_URL: 'https://cdn.sekolah.sch.id',
		};
	});

	afterAll(() => {
		process.env = oldEnv;
	});

	test('buildR2Key dan getR2PublicUrl membentuk key dan URL dengan benar', () => {
		const key = buildR2Key('tugas-siswa', 'PIN123/file tugas.pdf');
		expect(key).toBe('tugas-siswa/PIN123/file tugas.pdf');
		expect(getR2PublicUrl(key)).toBe('https://cdn.sekolah.sch.id/tugas-siswa/PIN123/file%20tugas.pdf');
	});

	test('extractR2KeyFromUrl mengekstrak key dari URL CDN maupun proxy', () => {
		expect(extractR2KeyFromUrl('https://cdn.sekolah.sch.id/catatan-foto/u1/123.png', 'catatan-foto')).toBe(
			'catatan-foto/u1/123.png'
		);
		expect(extractR2KeyFromUrl('/api/storage/file?key=catatan-foto%2Fu1%2F123.png')).toBe(
			'catatan-foto/u1/123.png'
		);
	});

	test('uploadToR2 mengirim PutObjectCommand dan mengembalikan public URL', async () => {
		mockSend.mockResolvedValueOnce({});
		const res = await uploadToR2('public-files', '123_modul.pdf', Buffer.from('abc'), 'application/pdf');
		expect(mockSend).toHaveBeenCalledTimes(1);
		expect(mockSend.mock.calls[0][0].input).toMatchObject({
			Bucket: 'guru-app',
			Key: 'public-files/123_modul.pdf',
			ContentType: 'application/pdf',
		});
		expect(res).toEqual({
			key: 'public-files/123_modul.pdf',
			url: 'https://cdn.sekolah.sch.id/public-files/123_modul.pdf',
		});
	});
});
