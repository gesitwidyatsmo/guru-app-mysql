import {
	S3Client,
	PutObjectCommand,
	GetObjectCommand,
	DeleteObjectCommand,
	ListObjectsV2Command,
	HeadObjectCommand,
} from '@aws-sdk/client-s3';

const globalForR2 = globalThis;

function normalizeBaseUrl(url) {
	return String(url || '').trim().replace(/\/+$/, '');
}

export function getR2Config() {
	const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
	const endpoint =
		normalizeBaseUrl(process.env.R2_ENDPOINT) ||
		(accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
	const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
	const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
	const bucket = (process.env.R2_BUCKET_NAME || 'guru-app').trim();
	const publicUrl = normalizeBaseUrl(process.env.R2_PUBLIC_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_URL);

	return {
		accountId,
		endpoint,
		accessKeyId,
		secretAccessKey,
		bucket,
		publicUrl,
	};
}

export function isR2Configured() {
	const cfg = getR2Config();
	return Boolean(cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey && cfg.bucket);
}

export function getR2Client() {
	if (!globalForR2.__guruAppR2Client) {
		const cfg = getR2Config();
		if (!cfg.endpoint || !cfg.accessKeyId || !cfg.secretAccessKey) {
			throw new Error(
				'Cloudflare R2 belum dikonfigurasi. Set R2_ACCOUNT_ID (atau R2_ENDPOINT), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, dan R2_BUCKET_NAME di .env.local.'
			);
		}
		globalForR2.__guruAppR2Client = new S3Client({
			region: 'auto',
			endpoint: cfg.endpoint,
			credentials: {
				accessKeyId: cfg.accessKeyId,
				secretAccessKey: cfg.secretAccessKey,
			},
		});
	}
	return globalForR2.__guruAppR2Client;
}

/**
 * Menggabungkan folder/bucket logis (seperti 'public-files', 'tugas-siswa', 'catatan-foto')
 * dengan path file menjadi object key R2 yang rapi tanpa double slash.
 */
export function buildR2Key(prefix, filePath) {
	const cleanPrefix = String(prefix || '').replace(/^\/+|\/+$/g, '');
	const cleanPath = String(filePath || '').replace(/^\/+/, '');
	if (!cleanPrefix) return cleanPath;
	if (cleanPath.startsWith(`${cleanPrefix}/`)) return cleanPath;
	return `${cleanPrefix}/${cleanPath}`;
}

/**
 * Menghasilkan URL publik Cloudflare R2 jika R2_PUBLIC_URL dikonfigurasi,
 * atau fallback ke proxy endpoint Next.js (/api/storage/file?key=...).
 */
export function getR2PublicUrl(key) {
	const cleanKey = String(key || '').replace(/^\/+/, '');
	const { publicUrl } = getR2Config();
	if (publicUrl) {
		const encodedPath = cleanKey
			.split('/')
			.map((seg) => encodeURIComponent(seg))
			.join('/');
		return `${publicUrl}/${encodedPath}`;
	}
	return `/api/storage/file?key=${encodeURIComponent(cleanKey)}`;
}

/**
 * Mengekstrak object key R2 dari URL publik R2 maupun URL proxy /api/storage/file.
 */
export function extractR2KeyFromUrl(urlStr, fallbackPrefix = '') {
	if (!urlStr || typeof urlStr !== 'string') return '';
	try {
		if (urlStr.startsWith('/api/storage/file')) {
			const u = new URL(urlStr, 'http://localhost');
			return u.searchParams.get('key') || '';
		}
		const u = new URL(urlStr);
		const { publicUrl } = getR2Config();
		if (publicUrl) {
			const pubObj = new URL(publicUrl);
			const pubPath = pubObj.pathname.replace(/\/+$/, '');
			let pathName = decodeURIComponent(u.pathname);
			if (pubPath && pathName.startsWith(pubPath)) {
				pathName = pathName.slice(pubPath.length);
			}
			return pathName.replace(/^\/+/, '');
		}
		const cleanPath = decodeURIComponent(u.pathname).replace(/^\/+/, '');
		if (fallbackPrefix) {
			const idx = cleanPath.indexOf(`${fallbackPrefix}/`);
			if (idx !== -1) return cleanPath.slice(idx);
		}
		return cleanPath;
	} catch {
		return '';
	}
}

async function toBuffer(fileOrBuffer) {
	if (Buffer.isBuffer(fileOrBuffer)) return fileOrBuffer;
	if (fileOrBuffer instanceof Uint8Array) return Buffer.from(fileOrBuffer);
	if (fileOrBuffer instanceof ArrayBuffer) return Buffer.from(fileOrBuffer);
	if (fileOrBuffer && typeof fileOrBuffer.arrayBuffer === 'function') {
		const ab = await fileOrBuffer.arrayBuffer();
		return Buffer.from(ab);
	}
	if (typeof fileOrBuffer === 'string') return Buffer.from(fileOrBuffer, 'utf8');
	throw new Error('Format data file untuk upload ke R2 tidak valid.');
}

/**
 * Upload buffer / File / Uint8Array ke Cloudflare R2.
 * Mengembalikan { key, url }.
 */
export async function uploadToR2(prefix, filePath, fileData, contentType = 'application/octet-stream') {
	const client = getR2Client();
	const { bucket } = getR2Config();
	const key = buildR2Key(prefix, filePath);
	const body = await toBuffer(fileData);

	await client.send(
		new PutObjectCommand({
			Bucket: bucket,
			Key: key,
			Body: body,
			ContentType: contentType || 'application/octet-stream',
		})
	);

	return {
		key,
		url: getR2PublicUrl(key),
	};
}

/**
 * Unduh objek dari Cloudflare R2 sebagai Buffer + metadata.
 */
export async function downloadFromR2(key) {
	const client = getR2Client();
	const { bucket } = getR2Config();
	const cleanKey = String(key || '').replace(/^\/+/, '');

	const res = await client.send(
		new GetObjectCommand({
			Bucket: bucket,
			Key: cleanKey,
		})
	);

	const chunks = [];
	for await (const chunk of res.Body) {
		chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
	}
	const buffer = Buffer.concat(chunks);

	return {
		buffer,
		contentType: res.ContentType || 'application/octet-stream',
		contentLength: res.ContentLength || buffer.length,
		lastModified: res.LastModified ? res.LastModified.toISOString() : null,
	};
}

/**
 * Hapus satu atau lebih objek dari Cloudflare R2.
 */
export async function deleteFromR2(keyOrKeys) {
	const client = getR2Client();
	const { bucket } = getR2Config();
	const keys = (Array.isArray(keyOrKeys) ? keyOrKeys : [keyOrKeys])
		.map((k) => String(k || '').replace(/^\/+/, ''))
		.filter(Boolean);

	await Promise.all(
		keys.map((Key) =>
			client.send(
				new DeleteObjectCommand({
					Bucket: bucket,
					Key,
				})
			)
		)
	);
	return true;
}

/**
 * Cek apakah objek ada di Cloudflare R2.
 */
export async function headR2Object(key) {
	const client = getR2Client();
	const { bucket } = getR2Config();
	try {
		const res = await client.send(
			new HeadObjectCommand({
				Bucket: bucket,
				Key: String(key || '').replace(/^\/+/, ''),
			})
		);
		return {
			exists: true,
			contentType: res.ContentType || 'application/octet-stream',
			contentLength: res.ContentLength || 0,
			lastModified: res.LastModified ? res.LastModified.toISOString() : null,
		};
	} catch (err) {
		if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
			return { exists: false };
		}
		throw err;
	}
}

/**
 * List objek di Cloudflare R2 dengan prefix tertentu.
 */
export async function listR2Objects(prefix = '', maxKeys = 1000) {
	const client = getR2Client();
	const { bucket } = getR2Config();
	const cleanPrefix = prefix ? `${String(prefix).replace(/^\/+|\/+$/g, '')}/` : '';

	const items = [];
	let continuationToken;
	do {
		const res = await client.send(
			new ListObjectsV2Command({
				Bucket: bucket,
				Prefix: cleanPrefix || undefined,
				MaxKeys: Math.min(1000, maxKeys - items.length),
				ContinuationToken: continuationToken,
			})
		);
		for (const obj of res.Contents || []) {
			if (!obj.Key || obj.Key.endsWith('/')) continue;
			const relativeName = cleanPrefix && obj.Key.startsWith(cleanPrefix)
				? obj.Key.slice(cleanPrefix.length)
				: obj.Key;
			items.push({
				key: obj.Key,
				name: relativeName,
				size: obj.Size || 0,
				lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
			});
		}
		continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
	} while (continuationToken && items.length < maxKeys);

	return items;
}
