import { render, screen, waitFor, act } from '@testing-library/react';
import { AcademicProvider, useAcademic } from '@/context/AcademicContext';

const mockUsePathname = jest.fn(() => '/');
jest.mock('next/navigation', () => ({
	usePathname: () => mockUsePathname(),
}));

function TestConsumer() {
	const {
		tahunAjar,
		semester,
		tahunAjarAktif,
		semesterAktif,
		isViewingActive,
		isLoading,
		buildPeriodeQuery,
		setPeriode,
		resetKeAktif,
		refreshDaftar,
	} = useAcademic();

	return (
		<div>
			<div data-testid='loading'>{String(isLoading)}</div>
			<div data-testid='tahunAjar'>{tahunAjar}</div>
			<div data-testid='semester'>{String(semester)}</div>
			<div data-testid='tahunAjarAktif'>{tahunAjarAktif}</div>
			<div data-testid='semesterAktif'>{String(semesterAktif)}</div>
			<div data-testid='isViewingActive'>{String(isViewingActive)}</div>
			<div data-testid='query'>{buildPeriodeQuery()}</div>
			<button onClick={() => setPeriode('2025/2026', 1)}>pick-archive</button>
			<button onClick={resetKeAktif}>reset-active</button>
			<button onClick={refreshDaftar}>refresh-daftar</button>
		</div>
	);
}

describe('AcademicContext period initialization, localStorage validation, and auth recovery', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		localStorage.clear();
		mockUsePathname.mockReturnValue('/');
	});

	test('does not expose hardcoded 2026/2027 before API resolves and sets DB active period', async () => {
		let resolveAktif;
		global.fetch = jest.fn((url) => {
			if (url === '/api/tahun-ajar/aktif') {
				return new Promise((resolve) => {
					resolveAktif = () =>
						resolve({
							ok: true,
							status: 200,
							json: async () => ({ nama: '2025/2026', semester: 2, is_aktif: true }),
						});
				});
			}
			return Promise.resolve({
				ok: true,
				status: 200,
				json: async () => [
					{ id: 'TA-2025-S2', nama: '2025/2026', semester: 2, is_aktif: true },
				],
			});
		});

		render(
			<AcademicProvider>
				<TestConsumer />
			</AcademicProvider>
		);

		expect(screen.getByTestId('loading').textContent).toBe('true');
		expect(screen.getByTestId('tahunAjar').textContent).toBe('');
		expect(screen.getByTestId('query').textContent).toBe('');

		await act(async () => {
			resolveAktif();
		});

		await waitFor(() => {
			expect(screen.getByTestId('loading').textContent).toBe('false');
		});
		expect(screen.getByTestId('tahunAjar').textContent).toBe('2025/2026');
		expect(screen.getByTestId('semester').textContent).toBe('2');
		expect(screen.getByTestId('query').textContent).toBe('tahun_ajar=2025%2F2026&semester=2');
	});

	test('discards stale localStorage period when DB active period changed or legacy snapshot missing', async () => {
		localStorage.setItem(
			'guruapp_academic_period',
			JSON.stringify({ tahunAjar: '2025/2026', semester: 1, activeSnapshot: '2025/2026::2' })
		);

		global.fetch = jest.fn(async (url) => ({
			ok: true,
			status: 200,
			json: async () =>
				url.includes('aktif')
					? { nama: '2026/2027', semester: 1, is_aktif: true }
					: [
							{ id: 'TA-2026-S1', nama: '2026/2027', semester: 1, is_aktif: true },
							{ id: 'TA-2025-S1', nama: '2025/2026', semester: 1, is_aktif: false },
					  ],
		}));

		render(
			<AcademicProvider>
				<TestConsumer />
			</AcademicProvider>
		);

		await waitFor(() => {
			expect(screen.getByTestId('loading').textContent).toBe('false');
		});
		expect(screen.getByTestId('tahunAjar').textContent).toBe('2026/2027');
		expect(screen.getByTestId('semester').textContent).toBe('1');
		expect(localStorage.getItem('guruapp_academic_period')).toBeNull();
	});

	test('preserves valid archive choice for current activeSnapshot and clears localStorage on resetKeAktif', async () => {
		localStorage.setItem(
			'guruapp_academic_period',
			JSON.stringify({ tahunAjar: '2025/2026', semester: 1, activeSnapshot: '2026/2027::2' })
		);

		global.fetch = jest.fn(async (url) => ({
			ok: true,
			status: 200,
			json: async () =>
				url.includes('aktif')
					? { nama: '2026/2027', semester: 2, is_aktif: true }
					: [
							{ id: 'TA-2026-S2', nama: '2026/2027', semester: 2, is_aktif: true },
							{ id: 'TA-2025-S1', nama: '2025/2026', semester: 1, is_aktif: false },
					  ],
		}));

		render(
			<AcademicProvider>
				<TestConsumer />
			</AcademicProvider>
		);

		await waitFor(() => {
			expect(screen.getByTestId('loading').textContent).toBe('false');
		});
		expect(screen.getByTestId('tahunAjar').textContent).toBe('2025/2026');
		expect(screen.getByTestId('semester').textContent).toBe('1');
		expect(screen.getByTestId('isViewingActive').textContent).toBe('false');

		act(() => {
			screen.getByText('reset-active').click();
		});

		expect(screen.getByTestId('tahunAjar').textContent).toBe('2026/2027');
		expect(screen.getByTestId('semester').textContent).toBe('2');
		expect(screen.getByTestId('isViewingActive').textContent).toBe('true');
		expect(localStorage.getItem('guruapp_academic_period')).toBeNull();
	});

	test('reloads period after login event when initially on /login (or after 401)', async () => {
		mockUsePathname.mockReturnValue('/login');
		let authenticated = false;

		global.fetch = jest.fn(async (url) => {
			if (!authenticated) {
				return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) };
			}
			return {
				ok: true,
				status: 200,
				json: async () =>
					url.includes('aktif')
						? { nama: '2027/2028', semester: 2, is_aktif: true }
						: [{ id: 'TA-2027-S2', nama: '2027/2028', semester: 2, is_aktif: true }],
			};
		});

		const { rerender } = render(
			<AcademicProvider>
				<TestConsumer />
			</AcademicProvider>
		);

		expect(screen.getByTestId('loading').textContent).toBe('false');
		expect(global.fetch).not.toHaveBeenCalled();

		authenticated = true;
		mockUsePathname.mockReturnValue('/');
		await act(async () => {
			window.dispatchEvent(new Event('guruapp:auth-changed'));
		});
		rerender(
			<AcademicProvider>
				<TestConsumer />
			</AcademicProvider>
		);

		await waitFor(() => {
			expect(screen.getByTestId('loading').textContent).toBe('false');
		});
		expect(screen.getByTestId('tahunAjar').textContent).toBe('2027/2028');
		expect(screen.getByTestId('semester').textContent).toBe('2');
	});

	test('refreshDaftar syncs viewing period when Admin activates a new period', async () => {
		let currentActive = { nama: '2026/2027', semester: 1, is_aktif: true };
		global.fetch = jest.fn(async (url) => ({
			ok: true,
			status: 200,
			json: async () =>
				url.includes('aktif')
					? currentActive
					: [
							{ id: 'TA-2026-S1', nama: '2026/2027', semester: 1, is_aktif: currentActive.semester === 1 },
							{ id: 'TA-2026-S2', nama: '2026/2027', semester: 2, is_aktif: currentActive.semester === 2 },
					  ],
		}));

		render(
			<AcademicProvider>
				<TestConsumer />
			</AcademicProvider>
		);

		await waitFor(() => {
			expect(screen.getByTestId('loading').textContent).toBe('false');
		});
		expect(screen.getByTestId('semester').textContent).toBe('1');

		currentActive = { nama: '2026/2027', semester: 2, is_aktif: true };
		await act(async () => {
			screen.getByText('refresh-daftar').click();
		});

		await waitFor(() => {
			expect(screen.getByTestId('semesterAktif').textContent).toBe('2');
		});
		expect(screen.getByTestId('semester').textContent).toBe('2');
	});
});
