/**
 * Memeriksa apakah error berasal dari pembatalan request (AbortController / navigasi).
 * @param {unknown} err
 * @returns {boolean}
 */
export function isAbortError(err) {
	return Boolean(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'));
}

/**
 * Menjalankan fetch dengan retry otomatis untuk error jaringan sementara
 * (mis. dev server restart / koneksi terputus sesaat), kecuali jika dibatalkan atau offline.
 * @param {string} url
 * @param {RequestInit} [options]
 * @param {{ retries?: number, retryDelayMs?: number }} [retryConfig]
 * @returns {Promise<Response>}
 */
export async function fetchWithRetry(url, options = {}, { retries = 1, retryDelayMs = 400 } = {}) {
	let lastError;
	for (let attempt = 0; attempt <= retries; attempt++) {
		try {
			return await fetch(url, options);
		} catch (err) {
			lastError = err;
			if (isAbortError(err) || options?.signal?.aborted) {
				throw err;
			}
			if (typeof navigator !== 'undefined' && navigator.onLine === false) {
				throw err;
			}
			if (attempt < retries) {
				await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
			}
		}
	}
	throw lastError;
}
