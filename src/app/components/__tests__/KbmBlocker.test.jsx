import { render, waitFor } from '@testing-library/react';
import KbmBlocker from '../KbmBlocker';

const mockPush = jest.fn();
let mockPathname = '/wali-kelas';

jest.mock('next/navigation', () => ({
	usePathname: () => mockPathname,
	useRouter: () => ({ push: mockPush }),
}));

describe('KbmBlocker', () => {
	const originalFetch = global.fetch;

	afterEach(() => {
		global.fetch = originalFetch;
		mockPathname = '/wali-kelas';
		jest.restoreAllMocks();
	});

	it('tidak memanggil fetch saat berada di halaman yang diizinkan (/login)', async () => {
		mockPathname = '/login';
		global.fetch = jest.fn();

		const { container } = render(<KbmBlocker />);
		expect(container.firstChild).toBeNull();
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it('tidak memanggil console.error saat fetch mengalami Failed to fetch', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
		const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
		global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

		const { container } = render(<KbmBlocker />);

		await waitFor(() => {
			expect(consoleWarnSpy).toHaveBeenCalled();
		});

		expect(consoleErrorSpy).not.toHaveBeenCalled();
		expect(container.firstChild).toBeNull();
	});
});
