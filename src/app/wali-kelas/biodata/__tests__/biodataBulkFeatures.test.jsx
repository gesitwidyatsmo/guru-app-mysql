import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import * as XLSX from 'xlsx';
import WaliKelasBiodataPage from '@/app/wali-kelas/biodata/page';
import ModalImportBiodataSiswa from '@/app/components/ModalImportBiodataSiswa';
import ModalMassalBiodataSeragam from '@/app/components/ModalMassalBiodataSeragam';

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
	fire: jest.fn(() => Promise.resolve({ isConfirmed: true })),
}));

describe('WaliKelasBiodata bulk edit, template import & uniform fill', () => {
	const students = [
		{
			id: 'SIS-1',
			nomor_absen: 1,
			nis: '1001',
			nisn: '0011223344',
			nama_lengkap: 'AHMAD FAUZAN',
			kelas: 'VII.A',
			jenis_kelamin: 'Laki-laki',
			status: 'Aktif',
			no_hp: '0811111111',
			nama_wali: 'PAK SALAH',
		},
		{
			id: 'SIS-2',
			nomor_absen: 2,
			nis: '1002',
			nisn: '0099887766',
			nama_lengkap: 'BUDI SANTOSO',
			kelas: 'VII.A',
			jenis_kelamin: 'Laki-laki',
			status: 'Aktif',
			no_hp: '',
			nama_wali: '',
		},
	];

	const hubPayload = {
		isWaliKelas: true,
		userRole: 'Guru',
		kelas: { id: 'KLS-7A', nama_kelas: 'VII.A', wali_kelas: 'Ust. Ahmad' },
		siswaList: students,
		allSiswa: students,
	};

	beforeEach(() => {
		jest.clearAllMocks();
		global.fetch = jest.fn();
	});

	it('supports spreadsheet mode with multi-row Excel paste and bulk save', async () => {
		global.fetch
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				json: async () => hubPayload,
			})
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				json: async () => ({
					success: true,
					updated_count: 2,
					updated_rows: [
						{ ...students[0], nis: '2001', nisn: '0000000001' },
						{ ...students[1], nis: '2002', nisn: '0000000002' },
					],
				}),
			})
			.mockResolvedValueOnce({
				ok: true,
				status: 200,
				json: async () => hubPayload,
			});

		render(<WaliKelasBiodataPage />);

		await waitFor(() => {
			expect(screen.getByText('AHMAD FAUZAN')).toBeInTheDocument();
		});

		// Pastikan tidak ada tombol hapus permanen di baris tabel biodata wali kelas
		expect(screen.queryByTitle('Hapus Siswa Salah Input')).not.toBeInTheDocument();

		// Aktifkan Mode Edit Cepat
		fireEvent.click(screen.getByText(/Mode Edit Cepat \(Spreadsheet\)/i));

		// Kolom 2 di spreadsheetFields adalah 'nis' (0: nomor_absen, 1: nama_lengkap, 2: nis)
		const firstNisInput = document.querySelector('[data-ss-cell="0-2"]');
		expect(firstNisInput).toBeInTheDocument();

		// Paste 2 baris x 2 kolom (NIS & NISN) dari Excel
		fireEvent.paste(firstNisInput, {
			clipboardData: {
				getData: () => '2001\t0000000001\n2002\t0000000002\n',
			},
		});

		await waitFor(() => {
			expect(screen.getByText(/Simpan Perubahan \(2\)/i)).toBeInTheDocument();
		});

		fireEvent.click(screen.getByText(/Simpan Perubahan \(2\)/i));

		await waitFor(() => {
			expect(mockSwalSuccess).toHaveBeenCalledWith(
				'Tersimpan!',
				'2 biodata siswa berhasil diperbarui sekaligus.',
				2000
			);
		});

		const patchCall = global.fetch.mock.calls[1];
		expect(patchCall[0]).toBe('/api/siswa');
		expect(patchCall[1].method).toBe('PATCH');
		const sentBody = JSON.parse(patchCall[1].body);
		expect(sentBody).toEqual({
			action: 'bulk_biodata',
			kelas_target: 'VII.A',
			updates: [
				{ id: 'SIS-1', fields: { nis: '2001', nisn: '0000000001' } },
				{ id: 'SIS-2', fields: { nis: '2002', nisn: '0000000002' } },
			],
			creates: [],
		});
	});

	it('requires explicit confirmation before adding new students detected in Excel import', async () => {
		const aoa = [
			['ID Siswa', 'Nama Lengkap', 'Alamat Jalan', 'Nama Wali'],
			['SIS-1', 'AHMAD FAUZAN', 'JL. BARU NO 5', '-'],
			['', 'SISWA BARU KONFIRMASI', 'JL. HARAPAN', ''],
		];
		const ws = XLSX.utils.aoa_to_sheet(aoa);
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, ws, 'Template_Biodata');
		const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
		const fakeFile = new File([buf], 'biodata.xlsx', {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		});
		fakeFile.arrayBuffer = async () => buf;

		global.fetch.mockResolvedValueOnce({
			ok: true,
			status: 200,
			json: async () => ({
				success: true,
				updated_count: 1,
				created_count: 1,
			}),
		});

		const onSuccess = jest.fn();
		const { container } = render(
			<ModalImportBiodataSiswa
				isOpen={true}
				onClose={jest.fn()}
				onSuccess={onSuccess}
				kelasNama='VII.A'
				students={students}
			/>
		);

		const fileInput = container.querySelector('input[type="file"]');
		fireEvent.change(fileInput, { target: { files: [fakeFile] } });

		await waitFor(() => {
			expect(screen.getByText(/Terapkan \(1 Update\)/i)).toBeInTheDocument();
		});

		// Pindah ke tab Belum Cocok / Baru dan centang konfirmasi
		fireEvent.click(screen.getByText(/Belum Cocok \/ Baru/i));
		const newCheckbox = screen.getByText('SISWA BARU KONFIRMASI').closest('label').querySelector('input[type="checkbox"]');
		expect(newCheckbox.checked).toBe(false);
		fireEvent.click(newCheckbox);

		const submitBtn = screen.getByText(/Terapkan \(1 Update \+ 1 Baru\)/i);
		fireEvent.click(submitBtn);

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		const body = JSON.parse(global.fetch.mock.calls[0][1].body);
		expect(body.action).toBe('bulk_biodata');
		expect(body.updates).toEqual([
			{ id: 'SIS-1', fields: { alamat: 'JL. BARU NO 5', nama_wali: null } },
		]);
		expect(body.creates).toHaveLength(1);
		expect(body.creates[0].nama_lengkap).toBe('SISWA BARU KONFIRMASI');
	});

	it('supports clearing all wali columns in ModalMassalBiodataSeragam', async () => {
		global.fetch.mockResolvedValueOnce({
			ok: true,
			status: 200,
			json: async () => ({ success: true, updated_count: 1, skipped_count: 1 }),
		});

		render(
			<ModalMassalBiodataSeragam
				isOpen={true}
				onClose={jest.fn()}
				onSuccess={jest.fn()}
				kelasNama='VII.A'
				students={students}
				selectedStudentIds={['SIS-1']}
			/>
		);

		fireEvent.click(screen.getByText(/Kosongkan Kolom Massal/i));
		fireEvent.click(screen.getByText(/\+ Pilih Semua Kolom Data Wali/i));
		fireEvent.click(screen.getByText(/Terapkan ke 1 Siswa/i));

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		const body = JSON.parse(global.fetch.mock.calls[0][1].body);
		expect(body).toEqual({
			action: 'bulk_uniform',
			kelas_target: 'VII.A',
			siswa_ids: ['SIS-1'],
			field_values: {},
			clear_fields: ['nama_wali', 'pendidikan_wali', 'pekerjaan_wali', 'alamat_wali', 'telepon_wali'],
			overwrite_existing: false,
		});
	});

	it('allows pairing a slightly renamed student with changed NIS/NISN to an existing student in ModalImportBiodataSiswa', async () => {
		const aoa = [
			['Nama Lengkap', 'NIS', 'NISN'],
			['ACHMAD FAUZAN', '8801', '0088001122'],
		];
		const ws = XLSX.utils.aoa_to_sheet(aoa);
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, ws, 'Laporan');
		const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
		const fakeFile = new File([buf], 'laporan_anak.xlsx', {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		});
		fakeFile.arrayBuffer = async () => buf;

		global.fetch.mockResolvedValueOnce({
			ok: true,
			status: 200,
			json: async () => ({
				success: true,
				updated_count: 1,
				created_count: 0,
			}),
		});

		const { container } = render(
			<ModalImportBiodataSiswa
				isOpen={true}
				onClose={jest.fn()}
				onSuccess={jest.fn()}
				kelasNama='VII.A'
				students={students}
			/>
		);

		fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [fakeFile] } });

		await waitFor(() => {
			expect(screen.getByText(/Belum Cocok \/ Baru/i)).toBeInTheDocument();
		});

		fireEvent.click(screen.getByText(/Belum Cocok \/ Baru/i));

		await waitFor(() => {
			expect(screen.getByText(/Pasangkan ke AHMAD FAUZAN/i)).toBeInTheDocument();
		});

		fireEvent.click(screen.getByText(/Pasangkan ke AHMAD FAUZAN/i));

		await waitFor(() => {
			expect(screen.getByText(/Terapkan \(1 Update\)/i)).toBeInTheDocument();
		});

		fireEvent.click(screen.getByText(/Terapkan \(1 Update\)/i));

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		const sentBody = JSON.parse(global.fetch.mock.calls[0][1].body);
		expect(sentBody.updates).toEqual([
			{
				id: 'SIS-1',
				fields: {
					nama_lengkap: 'ACHMAD FAUZAN',
					nis: '8801',
					nisn: '0088001122',
				},
			},
		]);
		expect(sentBody.creates).toEqual([]);
	});
});
