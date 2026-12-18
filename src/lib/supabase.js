import { dbAdmin } from '@/lib/db';
import { uploadToR2 } from '@/lib/r2';

export const supabase = dbAdmin;

/**
 * Mengunggah file ke Cloudflare R2 (kompatibel dengan signature uploadFileToSupabase sebelumnya).
 * @param {string} bucketName - Nama prefix/folder logis di R2 (mis. 'tugas-siswa', 'catatan-foto', 'public-files')
 * @param {string} filePath - Path relatif file di dalam prefix (mis. 'PIN123/1_siswa_tugas.pdf')
 * @param {Buffer|ArrayBuffer|File|Blob} fileBuffer - Data file yang akan diunggah
 * @param {string} contentType - MIME type file
 * @returns {Promise<string>} - URL publik file di Cloudflare R2
 */
export const uploadFileToR2 = async (bucketName, filePath, fileBuffer, contentType) => {
	const { url } = await uploadToR2(bucketName, filePath, fileBuffer, contentType);
	return url;
};

export const uploadFileToSupabase = uploadFileToR2;
