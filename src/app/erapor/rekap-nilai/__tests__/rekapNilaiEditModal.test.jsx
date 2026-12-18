import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RekapNilaiPage from '@/app/erapor/rekap-nilai/page';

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

jest.mock('xlsx-js-style', () => ({
	writeFile: jest.fn(),
}));

jest.mock('@/app/components/loading', () => {
	return function MockLoader() {
		return <div data-testid='loader'>Loading...</div>;
	};
});

jest.mock('@/lib/excelRekapNilai', () => ({
	buildRekapNilaiWorkbook: jest.fn(() => ({})),
}));

const mockUseAcademic = jest.fn();
jest.mock('@/context/AcademicContext', () => ({
	useAcademic: () => mockUseAcademic(),
}));

const mockUseERaporAuth = jest.fn();
jest.mock('@/app/erapor/ERaporLayoutClient', () => ({
	useERaporAuth: () => mockUseERaporAuth(),
}));

describe('RekapNilaiPage - Edit Langsung Nilai Tersimpan Rapor', () => {
	let fetchMock;

	const makeRekapPayload = ({ isLocked = false, savedScore = 82 } = {}) => ({
		kelas: { id: 'k1', nama_kelas: 'VII A' },
		mapel: { id: 'm1', mapel: 'Matematika' },
		semester: 1,
		tahun_ajaran: '2026/2027',
		kkm: 75,
		kkm_source: 'Standar Sekolah',
		is_locked: isLocked,
		is_locked_global: false,
		locked_by_name: isLocked ? 'Wali Kelas' : '',
		tugas_list: [
			{
				tugas_id: 't1',
				kategori: 'Harian',
				type: 'nilai',
				deskripsi: 'UH 1',
				tanggal: '2026-08-10',
			},
		],
		nilai_list: [
			{
				tugas_id: 't1',
				siswa_id: 's1',
				nilai: 90,
				kategori: 'Harian',
				type: 'nilai',
				deskripsi: 'UH 1',
				tanggal: '2026-08-10',
			},
			{
				tugas_id: 't1',
				siswa_id: 's2',
				nilai: 78,
				kategori: 'Harian',
				type: 'nilai',
				deskripsi: 'UH 1',
				tanggal: '2026-08-10',
			},
		],
		students: [
			{
				siswa_id: 's1',
				nis: '1001',
				nama_lengkap: 'Andi Pratama',
				jenis_kelamin: 'L',
				poinPositif: 0,
				poinNegatif: 0,
				rapor_nilai_kuantitatif: savedScore,
			},
			{
				siswa_id: 's2',
				nis: '1002',
				nama_lengkap: 'Budi Santoso',
				jenis_kelamin: 'L',
				poinPositif: 0,
				poinNegatif: 0,
				rapor_nilai_kuantitatif: null,
			},
		],
	});

	beforeEach(() => {
		jest.clearAllMocks();
		mockUseAcademic.mockReturnValue({ tahunAjar: '2026/2027', semester: 1 });
		mockUseERaporAuth.mockReturnValue({ userRole: 'Guru' });

		fetchMock = jest.fn(async (url, options = {}) => {
			if (url.startsWith('/api/mapel')) {
				return {
					ok: true,
					json: async () => [{ id: 'm1', mapel: 'Matematika', kelas_list: ['VII A'] }],
				};
			}
			if (url.startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'k1', nama_kelas: 'VII A', kelas: 'VII A' }],
				};
			}
			if (url.startsWith('/api/erapor/rekap-nilai') && (!options.method || options.method === 'GET')) {
				return {
					ok: true,
					json: async () => makeRekapPayload(),
				};
			}
			if (url === '/api/erapor/rekap-nilai' && options.method === 'POST') {
				return {
					ok: true,
					json: async () => ({ success: true, updated_count: 1 }),
				};
			}
			return { ok: false, json: async () => ({ error: 'Not found' }) };
		});
		global.fetch = fetchMock;
	});

	it('menampilkan tombol edit di samping tombol delete hanya untuk siswa yang sudah tersimpan', async () => {
		render(<RekapNilaiPage />);

		await waitFor(() => {
			expect(screen.getByText('Andi Pratama')).toBeInTheDocument();
		});

		expect(screen.getByTestId('edit-rapor-row-s1')).toBeInTheDocument();
		expect(screen.getByTestId('delete-rapor-row-s1')).toBeInTheDocument();
		expect(screen.queryByTestId('edit-rapor-row-s2')).not.toBeInTheDocument();
		expect(screen.queryByTestId('delete-rapor-row-s2')).not.toBeInTheDocument();
	});

	it('menyembunyikan tombol edit saat mode baca Kepala Sekolah atau rombel terkunci', async () => {
		mockUseERaporAuth.mockReturnValue({ userRole: 'Kepala Sekolah' });
		render(<RekapNilaiPage />);

		await waitFor(() => {
			expect(screen.getByText('Andi Pratama')).toBeInTheDocument();
		});

		expect(screen.queryByTestId('edit-rapor-row-s1')).not.toBeInTheDocument();
		expect(screen.queryByTestId('delete-rapor-row-s1')).not.toBeInTheDocument();
	});

	it('membuka modal edit, mendukung tombol Samakan ke Rekap, dan menyimpan 1 siswa via POST', async () => {
		render(<RekapNilaiPage />);

		await waitFor(() => {
			expect(screen.getByTestId('edit-rapor-row-s1')).toBeInTheDocument();
		});

		fireEvent.click(screen.getByTestId('edit-rapor-row-s1'));

		expect(screen.getByTestId('edit-rapor-modal')).toBeInTheDocument();
		expect(screen.getByText('Edit Langsung Nilai Tersimpan di Rapor')).toBeInTheDocument();

		const input = screen.getByTestId('edit-rapor-input');
		expect(input).toHaveValue(82);

		// Uji tombol Samakan ke Rekap (nilai hitung rekap Andi adalah 90)
		fireEvent.click(screen.getByRole('button', { name: /Samakan ke Rekap \(90\)/i }));
		expect(input).toHaveValue(90);

		// Ubah nilai manual menjadi 88 lalu simpan
		fireEvent.change(input, { target: { value: '88' } });
		expect(input).toHaveValue(88);

		fireEvent.click(screen.getByTestId('edit-rapor-save-btn'));

		await waitFor(() => {
			const postCalls = fetchMock.mock.calls.filter(
				([url, opts]) => url === '/api/erapor/rekap-nilai' && opts?.method === 'POST'
			);
			expect(postCalls).toHaveLength(1);
			const body = JSON.parse(postCalls[0][1].body);
			expect(body).toEqual({
				kelas_id: 'k1',
				mapel_id: 'm1',
				semester: 1,
				tahun_ajaran: '2026/2027',
				grades: [{ siswa_id: 's1', nilai_akhir: 88 }],
			});
		});

		await waitFor(() => {
			expect(screen.queryByTestId('edit-rapor-modal')).not.toBeInTheDocument();
		});
	});
});
