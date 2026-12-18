import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WaliKelasBiodataPage from '@/app/wali-kelas/biodata/page';

const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace };
const mockSearchParams = new URLSearchParams('');
jest.mock('next/navigation', () => ({
	useRouter: () => mockRouter,
	useSearchParams: () => mockSearchParams,
}));

jest.mock('@/app/components/loading', () => function MockLoader() {
	return <div data-testid='loader'>Loading...</div>;
});

const mockSwalProcess = jest.fn();
const mockSwalSuccess = jest.fn();
const mockSwalError = jest.fn();
jest.mock('@/lib/swal', () => ({
	swalProcess: (...args) => mockSwalProcess(...args),
	swalSuccess: (...args) => mockSwalSuccess(...args),
	swalError: (...args) => mockSwalError(...args),
}));

jest.mock('sweetalert2', () => ({
	fire: jest.fn(),
}));

describe('WaliKelasBiodataPage sync & cache-busting', () => {
	const initialHubPayload = {
		isWaliKelas: true,
		userRole: 'Guru',
		kelas: { id: 'KLS-VII-A', nama_kelas: 'VII.A', wali_kelas: 'Ust. Ahmad' },
		siswaList: [
			{
				id: 'SIS-0001',
				nomor_absen: 1,
				nis: '1001',
				nama_lengkap: 'ABID AQILA',
				kelas: 'VII.A',
				jenis_kelamin: 'Laki-laki',
				status: 'Aktif',
				tempat_lahir: 'LANGKAT',
			},
		],
		allSiswa: [
			{
				id: 'SIS-0001',
				nomor_absen: 1,
				nis: '1001',
				nama_lengkap: 'ABID AQILA',
				kelas: 'VII.A',
				jenis_kelamin: 'Laki-laki',
				status: 'Aktif',
				tempat_lahir: 'LANGKAT',
			},
		],
	};

	beforeEach(() => {
		jest.clearAllMocks();
		global.fetch = jest.fn();
	});

	it('updates the table immediately from PUT /api/siswa response and refetches with scope=biodata & cache-buster', async () => {
		const updatedStudent = {
			...initialHubPayload.allSiswa[0],
			nama_lengkap: 'ABID AQILA PRANAJA',
			tempat_lahir: 'PEKANBARU',
		};

		global.fetch
			// 1. Initial load
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				json: async () => initialHubPayload,
			})
			// 2. PUT /api/siswa
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				text: async () => JSON.stringify({ success: true, message: 'Data berhasil diperbarui', data: updatedStudent }),
			})
			// 3. Follow-up refresh fails transiently -> local updated data must stay visible
			.mockRejectedValueOnce(new Error('Network timeout'));

		render(<WaliKelasBiodataPage />);

		await waitFor(() => {
			expect(screen.getByText('ABID AQILA')).toBeInTheDocument();
		});

		// Verify initial load used lightweight scope=biodata and cache-buster _t
		const firstCallUrl = global.fetch.mock.calls[0][0];
		expect(firstCallUrl).toContain('/api/wali-kelas/my-class?');
		expect(firstCallUrl).toContain('scope=biodata');
		expect(firstCallUrl).toContain('_t=');

		// Open edit modal
		fireEvent.click(screen.getByTitle('Edit Biodata Lengkap'));
		const namaInput = screen.getByPlaceholderText('Nama lengkap sesuai dokumen rapor');
		fireEvent.change(namaInput, { target: { value: 'ABID AQILA PRANAJA' } });

		// Switch to Kelahiran tab & update tempat_lahir
		fireEvent.click(screen.getByText(/Kelahiran & Asal/i));
		const tempatLahirInput = screen.getByPlaceholderText('Kota / Kabupaten');
		fireEvent.change(tempatLahirInput, { target: { value: 'PEKANBARU' } });

		// Submit
		fireEvent.click(screen.getByText(/Simpan Perubahan/i));

		await waitFor(() => {
			expect(mockSwalSuccess).toHaveBeenCalledWith(
				'Berhasil!',
				'Biodata siswa berhasil diperbarui.',
				2000
			);
		});

		// Table displays updated data immediately even though follow-up fetch failed
		expect(screen.getByText('ABID AQILA PRANAJA')).toBeInTheDocument();
		expect(screen.getByText('PEKANBARU')).toBeInTheDocument();

		// Follow-up refetch also used scope=biodata + fresh _t
		const thirdCallUrl = global.fetch.mock.calls[2][0];
		expect(thirdCallUrl).toContain('scope=biodata');
		expect(thirdCallUrl).toContain('_t=');
	});

	it('shows error instead of fake success when PUT returns 200 without success=true', async () => {
		global.fetch
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				json: async () => initialHubPayload,
			})
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				text: async () => '<html>redirected login</html>',
			});

		render(<WaliKelasBiodataPage />);

		await waitFor(() => {
			expect(screen.getByText('ABID AQILA')).toBeInTheDocument();
		});

		fireEvent.click(screen.getByTitle('Edit Biodata Lengkap'));
		fireEvent.click(screen.getByText(/Simpan Perubahan/i));

		await waitFor(() => {
			expect(mockSwalError).toHaveBeenCalled();
		});
		expect(mockSwalSuccess).not.toHaveBeenCalled();
	});
});
