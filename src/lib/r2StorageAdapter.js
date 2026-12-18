import {
	buildR2Key,
	deleteFromR2,
	downloadFromR2,
	getR2PublicUrl,
	headR2Object,
	listR2Objects,
	uploadToR2,
} from '@/lib/r2';

/**
 * Adapter storage kompatibel pola Supabase Storage (`storage.from(bucket)`),
 * seluruh operasi diarahkan ke Cloudflare R2 menggunakan prefix `<bucket>/<path>`.
 */
export function createR2StorageAdapter() {
	return {
		async listBuckets() {
			return { data: [{ name: 'public-files' }, { name: 'tugas-siswa' }, { name: 'catatan-foto' }], error: null };
		},
		async createBucket() {
			return { data: { name: 'r2-bucket' }, error: null };
		},
		from(bucketName) {
			return {
				async upload(filePath, fileData, options = {}) {
					try {
						const key = buildR2Key(bucketName, filePath);
						if (options?.upsert === false) {
							const head = await headR2Object(key).catch(() => ({ exists: false }));
							if (head.exists) {
								return {
									data: null,
									error: { message: 'The resource already exists' },
								};
							}
						}
						await uploadToR2(bucketName, filePath, fileData, options?.contentType || fileData?.type || 'application/octet-stream');
						return { data: { path: filePath, fullPath: key }, error: null };
					} catch (err) {
						return { data: null, error: { message: err.message || 'R2 upload error' } };
					}
				},
				async download(filePath) {
					try {
						const key = buildR2Key(bucketName, filePath);
						const { buffer, contentType } = await downloadFromR2(key);
						const blob = new Blob([buffer], { type: contentType });
						return { data: blob, error: null };
					} catch (err) {
						return { data: null, error: { message: err.message || 'R2 download error' } };
					}
				},
				async remove(paths) {
					try {
						const list = Array.isArray(paths) ? paths : [paths];
						const keys = list.map((p) => buildR2Key(bucketName, p));
						await deleteFromR2(keys);
						return { data: keys.map((name) => ({ name })), error: null };
					} catch (err) {
						return { data: null, error: { message: err.message || 'R2 delete error' } };
					}
				},
				async list(prefix = '', options = {}) {
					try {
						const combinedPrefix = prefix ? buildR2Key(bucketName, prefix) : bucketName;
						const items = await listR2Objects(combinedPrefix, options?.limit || 1000);
						const mapped = items.map((item) => ({
							id: item.key,
							name: item.name,
							created_at: item.lastModified,
							updated_at: item.lastModified,
							metadata: {
								size: item.size,
								mimetype: 'application/octet-stream',
							},
						}));
						if (options?.sortBy?.column === 'created_at') {
							const asc = options?.sortBy?.order === 'asc';
							mapped.sort((a, b) => {
								const tA = new Date(a.created_at || 0).getTime();
								const tB = new Date(b.created_at || 0).getTime();
								return asc ? tA - tB : tB - tA;
							});
						}
						return { data: mapped, error: null };
					} catch (err) {
						return { data: null, error: { message: err.message || 'R2 list error' } };
					}
				},
				getPublicUrl(filePath) {
					const key = buildR2Key(bucketName, filePath);
					return { data: { publicUrl: getR2PublicUrl(key) } };
				},
			};
		},
	};
}
