import XLSXStyle from 'xlsx-js-style';
import * as XLSX from 'xlsx';
import { BACKUP_TABLES } from '@/lib/backupConfig';
import { convertRow, excelSerialToISO, fetchAllTableRows } from '@/lib/backupUtils';
import { buildBackupWorkbook, buildOverflowMap, OVERFLOW_SHEET, resolveOverflowInRow } from '@/lib/backupExcel';

describe('backupConfig & backupUtils', () => {
	test('BACKUP_TABLES mencakup seluruh 39 tabel aktif tanpa duplikasi nama atau sheet 31-karakter', () => {
		expect(BACKUP_TABLES.length).toBe(39);

		const names = BACKUP_TABLES.map((t) => t.name);
		expect(new Set(names).size).toBe(BACKUP_TABLES.length);

		const sheetNames = BACKUP_TABLES.map((t) => t.name.substring(0, 31));
		expect(new Set(sheetNames).size).toBe(BACKUP_TABLES.length);

		for (const table of BACKUP_TABLES) {
			expect(table.primaryKey || table.uniqueConflict).toBeTruthy();
			expect(table.orderBy).toBeTruthy();
		}
	});

	test('urutan tabel dan wave menghormati dependensi Foreign Key', () => {
		const idx = (name) => BACKUP_TABLES.findIndex((t) => t.name === name);
		const wave = (name) => BACKUP_TABLES.find((t) => t.name === name)?.wave;

		const edges = [
			['users', 'kelas'],
			['kelas', 'wali_kelas'],
			['tahun_ajar', 'wali_kelas'],
			['kelas', 'siswa'],
			['mapel', 'guru_kbm'],
			['mapel', 'kurikulum_kktp'],
			['nilai_tugas', 'nilai_siswa'],
			['absensi_harian', 'absensi_harian_siswa'],
			['absensi_mapel', 'absensi_mapel_siswa'],
			['tugas_online', 'pengumpulan_tugas'],
			['kesiswaan_penanganan_santri', 'kesiswaan_pemanggilan_ortu'],
			['mapel', 'rapor_tp'],
			['rapor_tp', 'rapor_nilai_tp'],
		];

		for (const [parent, child] of edges) {
			expect(idx(parent)).toBeLessThan(idx(child));
			expect(wave(parent)).toBeLessThan(wave(child));
		}
	});

	test('fetchAllTableRows mengambil seluruh halaman (>1000 baris) hingga habis', async () => {
		const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }));
		const page2 = Array.from({ length: 250 }, (_, i) => ({ id: 1001 + i }));

		const rangeMock = jest
			.fn()
			.mockResolvedValueOnce({ data: page1, error: null })
			.mockResolvedValueOnce({ data: page2, error: null });

		const orderMock = jest.fn(() => ({ range: rangeMock }));
		const selectMock = jest.fn(() => ({ order: orderMock }));
		const fromMock = jest.fn(() => ({ select: selectMock }));

		const result = await fetchAllTableRows({ from: fromMock }, 'absensi_mapel_siswa', 'id');

		expect(result.error).toBeNull();
		expect(result.data).toHaveLength(1250);
		expect(rangeMock).toHaveBeenNthCalledWith(1, 0, 999);
		expect(rangeMock).toHaveBeenNthCalledWith(2, 1000, 1999);
	});

	test('convertRow mengonversi tipe boolean, jsonb, number, dateOnly, timestamp, dan membuang serialIdCols', () => {
		const config = {
			serialIdCols: ['id'],
			booleans: ['is_master', 'is_aktif'],
			jsonbCols: ['tingkat', 'langkah'],
			numberCols: ['urutan', 'nilai'],
			dateOnlyCols: ['tanggal_lahir'],
			timestampCols: ['created_at'],
		};

		// Serial 46022 di Excel -> tanggal UTC valid
		const isoExpected = excelSerialToISO(46022);
		const dateOnlyExpected = isoExpected.slice(0, 10);

		const converted = convertRow(
			{
				id: 99,
				is_master: 'TRUE',
				is_aktif: 0,
				tingkat: '[7,8,9]',
				langkah: '[{"judul":"Langkah 1"}]',
				urutan: '3',
				nilai: '',
				tanggal_lahir: 46022,
				created_at: '2026-10-15T08:00:00.000Z',
				nama: 'Matematika',
			},
			config
		);

		expect(converted.id).toBeUndefined();
		expect(converted.is_master).toBe(true);
		expect(converted.is_aktif).toBe(false);
		expect(converted.tingkat).toEqual([7, 8, 9]);
		expect(converted.langkah).toEqual([{ judul: 'Langkah 1' }]);
		expect(converted.urutan).toBe(3);
		expect(converted.nilai).toBeNull();
		expect(converted.tanggal_lahir).toBe(dateOnlyExpected);
		expect(converted.created_at).toBe('2026-10-15T08:00:00.000Z');
		expect(converted.nama).toBe('Matematika');
	});

	test('convertRow mempertahankan string YYYY-MM-DD untuk dateOnlyCols tanpa geser zona waktu', () => {
		const converted = convertRow(
			{ tanggal: '2026-11-20' },
			{ dateOnlyCols: ['tanggal'] }
		);
		expect(converted.tanggal).toBe('2026-11-20');
	});

	test('buildBackupWorkbook & buildOverflowMap memecah sel >32.767 karakter dan memulihkannya secara utuh', () => {
		const bigPayload = { logoBase64: 'A'.repeat(400000), schoolName: 'SMP IT' };
		const wb = buildBackupWorkbook(XLSXStyle, [
			{
				name: 'app_settings',
				data: [{ key: 'kop_sekolah', value: bigPayload, updated_at: '2026-12-10T00:00:00.000Z' }],
			},
		]);

		expect(wb.SheetNames).toContain(OVERFLOW_SHEET);

		const buffer = XLSXStyle.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
		const parsedWb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
		const overflowMap = buildOverflowMap(XLSX, parsedWb);

		const rawRows = XLSX.utils.sheet_to_json(parsedWb.Sheets.app_settings, { defval: null });
		const resolved = resolveOverflowInRow(rawRows[0], overflowMap);
		const converted = convertRow(resolved, {
			jsonbCols: ['value'],
			timestampCols: ['updated_at'],
		});

		expect(converted.key).toBe('kop_sekolah');
		expect(converted.value).toEqual(bigPayload);
	});
});
