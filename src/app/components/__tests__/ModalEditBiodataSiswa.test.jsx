import { render, screen, fireEvent } from '@testing-library/react';
import ModalEditBiodataSiswa from '@/app/components/ModalEditBiodataSiswa';
import ModalMassalDiterimaSiswa from '@/app/components/ModalMassalDiterimaSiswa';

jest.mock('sweetalert2', () => ({
	fire: jest.fn(),
}));

describe('Biodata Modals Regression Tests', () => {
	it('allows typing nama_lengkap in ModalEditBiodataSiswa when kelasList prop is omitted (create mode)', () => {
		render(
			<ModalEditBiodataSiswa
				isOpen={true}
				onClose={jest.fn()}
				onSubmit={jest.fn()}
				defaultKelas='VII.A'
				isCreate={true}
			/>
		);

		const namaInput = screen.getByPlaceholderText('Nama lengkap sesuai dokumen rapor');
		fireEvent.change(namaInput, { target: { value: 'Ahmad Fauzan' } });
		expect(namaInput.value).toBe('Ahmad Fauzan');

		const absenInput = screen.getByPlaceholderText('Urutan di kelas');
		fireEvent.change(absenInput, { target: { value: '5' } });
		expect(absenInput.value).toBe('5');
		expect(namaInput.value).toBe('Ahmad Fauzan');
	});

	it('falls back to legacy telepon_siswa and wali_siswa when editing', () => {
		render(
			<ModalEditBiodataSiswa
				isOpen={true}
				onClose={jest.fn()}
				onSubmit={jest.fn()}
				defaultKelas='VII.A'
				isCreate={false}
				initialData={{
					id: 'SIS-1',
					nama_lengkap: 'Budi Santoso',
					kelas: 'VII.A',
					no_hp: null,
					telepon_siswa: '08123456789',
					nama_wali: null,
					wali_siswa: 'Pak Joko',
				}}
			/>
		);

		fireEvent.click(screen.getByText(/Alamat & Kontak/i));
		expect(screen.getByPlaceholderText('08xxxxxxxxxx').value).toBe('08123456789');

		fireEvent.click(screen.getByText(/Orang Tua \/ Wali/i));
		expect(screen.getByDisplayValue('Pak Joko')).toBeInTheDocument();
	});

	it('preserves non-preset jenis_tinggal values like Pesantren when editing', () => {
		const onSubmit = jest.fn();
		render(
			<ModalEditBiodataSiswa
				isOpen={true}
				onClose={jest.fn()}
				onSubmit={onSubmit}
				defaultKelas='VII.A'
				isCreate={false}
				initialData={{
					id: 'SIS-2',
					nama_lengkap: 'Ahmad Zaki',
					kelas: 'VII.A',
					jenis_tinggal: 'Pesantren',
				}}
			/>
		);

		fireEvent.click(screen.getByText(/Alamat & Kontak/i));
		expect(screen.getByDisplayValue('Pesantren')).toBeInTheDocument();

		fireEvent.click(screen.getByText(/Simpan Perubahan/i));
		expect(onSubmit).toHaveBeenCalledWith(
			expect.objectContaining({
				id: 'SIS-2',
				jenis_tinggal: 'Pesantren',
			}),
			false
		);
	});

	it('allows typing diterima_di_kelas in ModalMassalDiterimaSiswa when kelasList prop is omitted', () => {
		render(
			<ModalMassalDiterimaSiswa
				isOpen={true}
				onClose={jest.fn()}
				onSuccess={jest.fn()}
				defaultKelas='VIII.A'
				students={[]}
				lockKelas={true}
			/>
		);

		const kelasInput = screen.getByPlaceholderText('Contoh: VII.A');
		fireEvent.change(kelasInput, { target: { value: 'VII.A' } });
		expect(kelasInput.value).toBe('VII.A');
	});
});
