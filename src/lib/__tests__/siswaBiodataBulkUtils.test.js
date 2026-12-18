import * as XLSX from 'xlsx-js-style';
import {
	autoMapExcelColumns,
	buildBiodataImportPreview,
	buildBiodataTemplateWorkbook,
	buildBulkUniformUpdates,
	computeNameSimilarity,
	extractExcelSheetData,
	finalizeBiodataWorkbookBytes,
	parseClipboardGrid,
	sanitizeBiodataFieldsForDb,
} from '@/lib/siswaBiodataBulkUtils';

describe('siswaBiodataBulkUtils', () => {
	const existingStudents = [
		{
			id: 'SIS-1',
			nomor_absen: 1,
			nis: '1001',
			nisn: '0012345678',
			nik: '3515012345678901',
			nama_lengkap: 'AHMAD FAUZAN',
			jenis_kelamin: 'Laki-laki',
			status: 'Aktif',
			no_hp: '081234567890',
			nama_wali: 'PAK SALAH INPUT',
			alamat_wali: 'JL. LAMA',
		},
		{
			id: 'SIS-2',
			nomor_absen: 2,
			nis: '1002',
			nisn: '0098765432',
			nama_lengkap: 'BUDI SANTOSO',
			jenis_kelamin: 'Laki-laki',
			status: 'Aktif',
			alamat: 'JL. MELATI NO 1',
		},
		{
			id: 'SIS-3',
			nomor_absen: 3,
			nis: '1003',
			nama_lengkap: 'SITI AMINAH',
			jenis_kelamin: 'Perempuan',
			status: 'Aktif',
		},
		{
			id: 'SIS-4',
			nomor_absen: 4,
			nis: '1004',
			nama_lengkap: 'SITI AMINAH',
			jenis_kelamin: 'Perempuan',
			status: 'Aktif',
		},
	];

	it('generates styled template Excel with locked ID column, frozen header, and preserves leading zeros + 16-digit NIK on roundtrip', () => {
		const wb = buildBiodataTemplateWorkbook(XLSX, {
			students: existingStudents.slice(0, 2),
			kelasNama: 'VII.A',
			includeExtraBlankRows: 5,
		});
		expect(wb.SheetNames).toEqual(['Template_Biodata', 'Panduan']);

		const buf = finalizeBiodataWorkbookBytes(XLSX, wb);
		const cfb = XLSX.CFB.read(buf, { type: 'array' });
		const stylesXml = Buffer.from(XLSX.CFB.find(cfb, '/xl/styles.xml').content).toString('utf8');
		const sheet1Xml = Buffer.from(XLSX.CFB.find(cfb, '/xl/worksheets/sheet1.xml').content).toString('utf8');

		expect(sheet1Xml).toContain('<sheetProtection sheet="1"');
		expect(sheet1Xml).toContain('ySplit="1"');
		expect(sheet1Xml).toContain('state="frozen"');
		expect(stylesXml).toContain('<protection locked="0"/>');

		const extracted = extractExcelSheetData(XLSX, buf);
		expect(extracted.headers).toContain('ID Siswa');
		expect(extracted.headers).toContain('NIK');
		// 5 baris kosong ekstra di template harus diabaikan saat extract
		expect(extracted.rows).toHaveLength(2);
		expect(extracted.rows[0]['ID Siswa']).toBe('SIS-1');
		expect(extracted.rows[0]['NIK']).toBe('3515012345678901');
		expect(extracted.rows[0]['No HP / WA']).toBe('081234567890');
	});

	it('matches by NIK when Nama, NIS, and NISN all change, and suggests + pairs similar names manually', () => {
		expect(computeNameSimilarity('ACHMAD FAUZAN', 'AHMAD FAUZAN')).toBeGreaterThan(0.8);

		const columnMap = {
			'Nama Lengkap': 'nama_lengkap',
			NIK: 'nik',
			NIS: 'nis',
			NISN: 'nisn',
		};

		const rows = [
			// Baris 1 tanpa ID, Nama + NIS + NISN berubah semua, tapi NIK sama -> cocok via NIK!
			{
				__rowNumber: 2,
				'Nama Lengkap': 'AHMAD FAUZAN S.',
				NIK: '3515012345678901',
				NIS: '9991',
				NISN: '0099999991',
			},
			// Baris 2 tanpa ID & NIK, Nama beda dikit ("BUDI SANTOSA") + NIS/NISN berubah -> masuk newCandidates dengan saran BUDI SANTOSO
			{
				__rowNumber: 3,
				'Nama Lengkap': 'BUDI SANTOSA',
				NIS: '9992',
				NISN: '0099999992',
			},
		];

		const initialPreview = buildBiodataImportPreview({
			rows,
			columnMap,
			existingStudents,
		});

		expect(initialPreview.updates).toHaveLength(1);
		expect(initialPreview.updates[0].id).toBe('SIS-1');
		expect(initialPreview.updates[0].matchMethod).toBe('NIK');
		expect(initialPreview.updates[0].fields).toEqual({
			nama_lengkap: 'AHMAD FAUZAN S.',
			nis: '9991',
			nisn: '0099999991',
		});

		expect(initialPreview.newCandidates).toHaveLength(1);
		expect(initialPreview.newCandidates[0].suggestions[0].id).toBe('SIS-2');

		// Setelah user pasangkan baris 3 ke SIS-2 secara manual
		const pairedPreview = buildBiodataImportPreview({
			rows,
			columnMap,
			existingStudents,
			manualMatches: { 3: 'SIS-2' },
		});

		expect(pairedPreview.newCandidates).toHaveLength(0);
		expect(pairedPreview.updates).toHaveLength(2);
		expect(pairedPreview.updates[1]).toMatchObject({
			id: 'SIS-2',
			matchMethod: 'Dipasangkan Manual',
			fields: {
				nama_lengkap: 'BUDI SANTOSA',
				nis: '9992',
				nisn: '0099999992',
			},
		});
	});

	it('detects Dapodik-style header rows even with kop/title rows at the top and auto-maps aliases', () => {
		const aoa = [
			['DAFTAR PESERTA DIDIK SMP'],
			['KELAS VII.A'],
			[],
			['Nama Peserta Didik', 'JK', 'NIPD', 'Tgl Lahir', 'HP', 'Nama Ayah Kandung', 'Kolom Asing'],
			['BUDI SANTOSO', 'L', '1002', '14/05/2012', "'081999888777", 'H. SUHARTO', 'ABC'],
		];
		const ws = XLSX.utils.aoa_to_sheet(aoa);
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, ws, 'Dapodik');
		const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });

		const extracted = extractExcelSheetData(XLSX, buf);
		expect(extracted.headerRowNumber).toBe(4);
		expect(extracted.rows).toHaveLength(1);

		const mapped = autoMapExcelColumns(extracted.headers);
		expect(mapped['Nama Peserta Didik']).toBe('nama_lengkap');
		expect(mapped['JK']).toBe('jenis_kelamin');
		expect(mapped['NIPD']).toBe('nis');
		expect(mapped['Tgl Lahir']).toBe('tanggal_lahir');
		expect(mapped['HP']).toBe('no_hp');
		expect(mapped['Nama Ayah Kandung']).toBe('nama_ayah');
		expect(mapped['Kolom Asing']).toBe('');
	});

	it('matches students, protects empty cells, clears fields with "-", flags E+ corruption, and isolates new candidates', () => {
		const columnMap = {
			'ID Siswa': 'id',
			'Nama Lengkap': 'nama_lengkap',
			NISN: 'nisn',
			NIK: 'nik',
			'Alamat Jalan': 'alamat',
			'Nama Wali': 'nama_wali',
			'Alamat Wali': 'alamat_wali',
		};

		const rows = [
			// Baris 1: cocok via ID, kosongkan alamat & hapus wali pakai "-" & "[KOSONG]", ada blank cell pada alamat jalan -> jangan timpa
			{
				__rowNumber: 2,
				'ID Siswa': 'SIS-1',
				'Nama Lengkap': 'AHMAD FAUZAN',
				'Alamat Jalan': '',
				'Nama Wali': '-',
				'Alamat Wali': '[KOSONG]',
			},
			// Baris 2: cocok via Nama Lengkap, NIK rusak format ilmiah E+ -> warning, alamat diisi baru
			{
				__rowNumber: 3,
				'Nama Lengkap': 'budi santoso',
				NIK: '3.51501E+15',
				'Alamat Jalan': 'JL. MAWAR NO 9',
			},
			// Baris 3: nama kembar SITI AMINAH tanpa ID/NISN/NIS -> dilewati/ambigu
			{
				__rowNumber: 4,
				'Nama Lengkap': 'SITI AMINAH',
				'Alamat Jalan': 'JL. ANGGREK',
			},
			// Baris 4: siswa baru belum ada di kelas -> masuk newCandidates (butuh konfirmasi)
			{
				__rowNumber: 5,
				'Nama Lengkap': 'ZAINAL ABIDIN',
				NISN: '0055566677',
				'Alamat Jalan': 'JL. BARU',
			},
		];

		const preview = buildBiodataImportPreview({
			rows,
			columnMap,
			existingStudents,
			onlyFillEmpty: false,
			treatDashAsClear: true,
		});

		expect(preview.updates).toHaveLength(2);
		expect(preview.updates[0].id).toBe('SIS-1');
		expect(preview.updates[0].fields).toEqual({
			nama_wali: null,
			alamat_wali: null,
		});
		expect(preview.updates[1].id).toBe('SIS-2');
		expect(preview.updates[1].matchMethod).toBe('Nama Lengkap');
		expect(preview.updates[1].fields.alamat).toBe('JL. MAWAR NO 9');
		expect(preview.warnings).toHaveLength(1);
		expect(preview.warnings[0].messages[0]).toContain('format ilmiah Excel');

		expect(preview.skipped).toHaveLength(1);
		expect(preview.skipped[0].reason).toContain('bernama sama');

		expect(preview.newCandidates).toHaveLength(1);
		expect(preview.newCandidates[0].nama_lengkap).toBe('ZAINAL ABIDIN');

		// Cek mode onlyFillEmpty: alamat JL. MELATI NO 1 milik SIS-2 tidak tertimpa
		const fillEmptyPreview = buildBiodataImportPreview({
			rows: [rows[1]],
			columnMap,
			existingStudents,
			onlyFillEmpty: true,
			treatDashAsClear: true,
		});
		expect(fillEmptyPreview.updates[0].fields.alamat).toBeUndefined();
	});

	it('builds uniform updates and mass clear updates cleanly', () => {
		const res = buildBulkUniformUpdates(existingStudents.slice(0, 2), {
			fieldValues: { jenis_tinggal: 'Asrama', alamat: 'JL. PESANTREN' },
			clearFields: ['nama_wali', 'alamat_wali'],
			overwriteExisting: false,
		});

		expect(res.toUpdate).toEqual([
			{
				id: 'SIS-1',
				updates: {
					jenis_tinggal: 'Asrama',
					alamat: 'JL. PESANTREN',
					nama_wali: null,
					alamat_wali: null,
				},
			},
			{
				id: 'SIS-2',
				updates: {
					jenis_tinggal: 'Asrama',
					// alamat SIS-2 sudah terisi 'JL. MELATI NO 1', terlindungi saat overwriteExisting = false
				},
			},
		]);
	});

	it('sanitizes fields for DB and parses Excel clipboard grid', () => {
		expect(
			sanitizeBiodataFieldsForDb({
				id: 'HIJACK',
				kelas: 'IX.Z',
				nama_lengkap: '  Ahmad  ',
				anak_ke: '2',
				tanggal_lahir: '14/05/2012',
				nama_wali: null,
			})
		).toEqual({
			nama_lengkap: 'Ahmad',
			anak_ke: 2,
			tanggal_lahir: '2012-05-14',
			nama_wali: null,
		});

		expect(parseClipboardGrid('08111\tBudi\r\n08222\tAni\r\n')).toEqual([
			['08111', 'Budi'],
			['08222', 'Ani'],
		]);
	});
});
