import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import NilaiKualitatifPage from '@/app/erapor/nilai-kualitatif/page';

jest.mock('next/link', () => {
	return function MockLink({ children, href, ...props }) {
		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	};
});

jest.mock('sweetalert2', () => ({
	__esModule: true,
	default: {
		fire: jest.fn(() => Promise.resolve({ isConfirmed: true })),
	},
}));

jest.mock('@/app/components/loading', () => {
	return function MockLoader() {
		return <div data-testid='loader'>Loading...</div>;
	};
});

const mockUseAcademic = jest.fn();
jest.mock('@/context/AcademicContext', () => ({
	useAcademic: () => mockUseAcademic(),
}));

const mockUseERaporAuth = jest.fn();
jest.mock('@/app/erapor/ERaporLayoutClient', () => ({
	useERaporAuth: () => mockUseERaporAuth(),
}));

describe('NilaiKualitatifPage - Sinkronisasi Narasi dari TP Terbaru', () => {
	let fetchMock;

	beforeEach(() => {
		jest.clearAllMocks();
		mockUseAcademic.mockReturnValue({ tahunAjar: '2026/2027', semester: 1 });
		mockUseERaporAuth.mockReturnValue({ userRole: 'Guru' });

		fetchMock = jest.fn(async (url, options = {}) => {
			if (url.startsWith('/api/mapel')) {
				return {
					ok: true,
					json: async () => [{ id: 'm1', mapel: 'Matematika', kelompok: 'Umum', kelas_list: ['VII A'] }],
				};
			}
			if (url.startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'k1', nama_kelas: 'VII A', kelas: 'VII A' }],
				};
			}
			if (url.startsWith('/api/erapor/nilai-kualitatif') && (!options.method || options.method === 'GET')) {
				return {
					ok: true,
					json: async () => ({
						kelas: { id: 'k1', nama_kelas: 'VII A' },
						mapel: { id: 'm1', mapel: 'Matematika' },
						tingkat: 7,
						kkm: 75,
						is_locked: false,
						is_locked_global: false,
						tujuan_pembelajaran: [
							{ id: 'tp1', kode_tp: 'TP 1', deskripsi: 'memahami operasi hitung aljabar baru' },
						],
						students: [
							{
								siswa_id: 's1',
								nis: '1001',
								nama_lengkap: 'Andi Pratama',
								nilai_kuantitatif: 88,
								tp_scores: { tp1: 4 },
								deskripsi_tertinggi: 'Menunjukkan penguasaan yang sangat baik dalam memahami konsep aljabar lama.',
								deskripsi_terendah: '',
							},
						],
					}),
				};
			}
			if (url === '/api/erapor/nilai-kualitatif' && options.method === 'POST') {
				return {
					ok: true,
					json: async () => ({ success: true }),
				};
			}
			return { ok: false, json: async () => ({ error: 'Not found' }) };
		});
		global.fetch = fetchMock;
	});

	it('menampilkan banner perbedaan TP dan menyinkronkan narasi ke TP terbaru saat tombol diklik', async () => {
		render(<NilaiKualitatifPage />);

		await waitFor(() => {
			expect(screen.getByTestId('out-of-sync-tp-banner')).toBeInTheDocument();
		});

		expect(screen.getByText(/Berbeda dari TP \/ rubrik terbaru/i)).toBeInTheDocument();

		const syncBtn = screen.getByTestId('sync-tp-narasi-btn');
		fireEvent.click(syncBtn);

		await waitFor(() => {
			const postCalls = fetchMock.mock.calls.filter(
				([url, opts]) => url === '/api/erapor/nilai-kualitatif' && opts?.method === 'POST'
			);
			expect(postCalls).toHaveLength(1);
			const body = JSON.parse(postCalls[0][1].body);
			expect(body.payload).toEqual([
				{
					siswa_id: 's1',
					tp_scores: { tp1: 4 },
					deskripsi_tertinggi: 'Menunjukkan penguasaan yang sangat baik dalam memahami operasi hitung aljabar baru.',
					deskripsi_terendah: '',
				},
			]);
		});
	});
});
