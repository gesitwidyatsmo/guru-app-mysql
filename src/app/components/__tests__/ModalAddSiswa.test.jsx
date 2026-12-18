import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ModalAddSiswa } from '@/app/components/ModalAddSiswa';
import { AcademicProvider } from '@/context/AcademicContext';

jest.mock('xlsx-js-style', () => ({}));

const mockSwalProcess = jest.fn();
const mockSwalSuccess = jest.fn();
const mockSwalError = jest.fn();

jest.mock('@/lib/swal', () => ({
	swalProcess: (...args) => mockSwalProcess(...args),
	swalSuccess: (...args) => mockSwalSuccess(...args),
	swalError: (...args) => mockSwalError(...args),
}));

jest.mock('sweetalert2', () => ({
	close: jest.fn(),
	fire: jest.fn(),
}));

describe('ModalAddSiswa & AcademicContext regression guards', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('ModalAddSiswa bulk import shows swalError and does NOT call swalSuccess when API fails', async () => {
		global.fetch = jest.fn(async () => ({
			ok: false,
			status: 400,
			json: async () => ({ error: 'Format Excel tidak valid' }),
		}));

		const onClose = jest.fn();
		const onRefresh = jest.fn();

		const { container } = render(
			<ModalAddSiswa
				isOpen={true}
				onClose={onClose}
				currentKelas='VII A'
				onRefresh={onRefresh}
			/>
		);

		fireEvent.click(screen.getByText(/Import Excel/i));
		const fileInput = container.querySelector('input[type="file"]');
		const mockFile = new File(['dummy'], 'siswa.xlsx', {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		});
		fireEvent.change(fileInput, { target: { files: [mockFile] } });

		const form = fileInput.closest('form');
		fireEvent.submit(form);

		await waitFor(() => {
			expect(mockSwalError).toHaveBeenCalledWith('Gagal Import', 'Format Excel tidak valid');
		});
		expect(mockSwalSuccess).not.toHaveBeenCalled();
		expect(onRefresh).not.toHaveBeenCalled();
	});

	test('AcademicContext fetches tahun-ajar endpoints with cache: no-store', async () => {
		global.fetch = jest.fn(async (url) => ({
			ok: true,
			json: async () => (url.includes('aktif') ? { nama: '2026/2027', semester: 1 } : []),
		}));

		render(
			<AcademicProvider>
				<div>Child</div>
			</AcademicProvider>
		);

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith('/api/tahun-ajar/aktif', { cache: 'no-store' });
			expect(global.fetch).toHaveBeenCalledWith('/api/tahun-ajar', { cache: 'no-store' });
		});
	});
});
