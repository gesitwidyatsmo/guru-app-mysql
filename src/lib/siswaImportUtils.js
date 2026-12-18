import * as XLSX from 'xlsx';
import { normalizeDateInput, parseDiterimaFromExcelRow } from '@/lib/siswaDiterimaUtils';

/**
 * Mem-parsing FormData unggahan Excel impor massal siswa menjadi array baris siap insert ke tabel `siswa`.
 * @param {FormData} formData
 * @returns {Promise<{ studentsToInsert?: Array<Object>, error?: string, status?: number }>}
 */
export async function parseBulkSiswaImportFormData(formData) {
	const file = formData.get('file');
	const kelasTarget = String(formData.get('kelas_target') || '').trim();
	const diterimaDiKelasDefault = String(formData.get('diterima_di_kelas_default') || '').trim();
	const diterimaPadaTanggalDefault = normalizeDateInput(formData.get('diterima_pada_tanggal_default'));

	if (!file) return { error: 'Tidak ada file yang diunggah', status: 400 };
	if (!kelasTarget) return { error: 'Data kelas tujuan hilang', status: 400 };

	const arrayBuffer = await file.arrayBuffer();
	const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: 'buffer' });
	const sheetName = workbook.SheetNames[0];

	let jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { range: 3 });
	if (jsonData.length === 0) {
		jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
	}

	if (jsonData.length === 0) {
		return { error: 'File Excel kosong', status: 400 };
	}

	const studentsToInsert = jsonData
		.map((row) => {
			const { diterima_di_kelas, diterima_pada_tanggal } = parseDiterimaFromExcelRow(row, {
				diterima_di_kelas: diterimaDiKelasDefault,
				diterima_pada_tanggal: diterimaPadaTanggalDefault,
			});
			return {
				id: 'SIS-' + Date.now() + Math.floor(Math.random() * 10000) + Math.random().toString(36).substring(7),
				nis: String(row['NIS'] || row['nis'] || ''),
				nama_lengkap: row['Nama Lengkap'] || row['nama_lengkap'] || row['Nama'] || '',
				kelas: kelasTarget,
				jenis_kelamin: row['Jenis Kelamin'] || row['jenis_kelamin'] || 'Laki-laki',
				status: 'Aktif',
				...(diterima_di_kelas ? { diterima_di_kelas } : {}),
				...(diterima_pada_tanggal ? { diterima_pada_tanggal } : {}),
			};
		})
		.filter((s) => s.nama_lengkap);

	if (studentsToInsert.length === 0) {
		return { error: 'Data tidak valid. Pastikan kolom "Nama Lengkap" terisi.', status: 400 };
	}

	return { studentsToInsert, kelasTarget };
}
