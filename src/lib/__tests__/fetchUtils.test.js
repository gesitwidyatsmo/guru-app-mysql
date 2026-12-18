import { fetchWithRetry, isAbortError } from '../fetchUtils';

describe('fetchUtils', () => {
	const originalFetch = global.fetch;

	afterEach(() => {
		global.fetch = originalFetch;
		jest.restoreAllMocks();
	});

	it('isAbortError mengidentifikasi AbortError dengan benar', () => {
		const abortErr = new Error('The user aborted a request.');
		abortErr.name = 'AbortError';
		expect(isAbortError(abortErr)).toBe(true);
		expect(isAbortError(new TypeError('Failed to fetch'))).toBe(false);
		expect(isAbortError(null)).toBe(false);
	});

	it('fetchWithRetry melakukan retry saat gagal jaringan sementara lalu berhasil', async () => {
		const mockResponse = { ok: true, status: 200 };
		global.fetch = jest
			.fn()
			.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			.mockResolvedValueOnce(mockResponse);

		const res = await fetchWithRetry('/api/test', {}, { retries: 1, retryDelayMs: 1 });
		expect(res).toBe(mockResponse);
		expect(global.fetch).toHaveBeenCalledTimes(2);
	});

	it('fetchWithRetry tidak mengulang request yang dibatalkan AbortController', async () => {
		const controller = new AbortController();
		const abortErr = new Error('Aborted');
		abortErr.name = 'AbortError';
		global.fetch = jest.fn().mockRejectedValue(abortErr);
		controller.abort();

		await expect(
			fetchWithRetry('/api/test', { signal: controller.signal }, { retries: 2, retryDelayMs: 1 })
		).rejects.toThrow('Aborted');
		expect(global.fetch).toHaveBeenCalledTimes(1);
	});
});
