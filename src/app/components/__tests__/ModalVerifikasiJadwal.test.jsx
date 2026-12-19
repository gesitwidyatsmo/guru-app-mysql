import { render, screen, fireEvent } from '@testing-library/react';
import ModalVerifikasiJadwal from '@/app/components/ModalVerifikasiJadwal';

describe('ModalVerifikasiJadwal Component', () => {
	const sampleJadwal = [
		{ id: '1', hari: 'Senin', jam_ke: '1', jam_mulai: '07:15', jam_selesai: '07:55', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
		{ id: '2', hari: 'Senin', jam_ke: '2', jam_mulai: '07:55', jam_selesai: '08:35', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
		{ id: '3', hari: 'Selasa', jam_ke: '3-4', jam_mulai: '08:35', jam_selesai: '09:55', kelas: 'VIII.B', mapel: 'Bahasa Indonesia' },
	];

	it('tidak merender apa-apa saat isOpen false', () => {
		const { container } = render(
			<ModalVerifikasiJadwal isOpen={false} onClose={jest.fn()} onConfirm={jest.fn()} onEdit={jest.fn()} jadwalList={sampleJadwal} />
		);
		expect(container.firstChild).toBeNull();
	});

	it('menampilkan ringkasan hari, sesi, dan total JP serta memicu onConfirm atau onEdit', () => {
		const onConfirm = jest.fn();
		const onEdit = jest.fn();

		render(
			<ModalVerifikasiJadwal
				isOpen={true}
				onClose={jest.fn()}
				onConfirm={onConfirm}
				onEdit={onEdit}
				jadwalList={sampleJadwal}
				tahunAjar='2026/2027'
				userName='Bu Siti'
			/>
		);

		expect(screen.getByText(/Konfirmasi Jadwal Mengajar, Bu Siti/i)).toBeInTheDocument();
		expect(screen.getByText('2 Hari')).toBeInTheDocument();
		expect(screen.getByText('2 Sesi')).toBeInTheDocument();
		expect(screen.getByText('4 JP')).toBeInTheDocument();
		expect(screen.getByText('Jam 1-2')).toBeInTheDocument();
		expect(screen.getByText('IX.A')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: /Sudah Benar \(Oke\)/i }));
		expect(onConfirm).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole('button', { name: /Salah, Edit \/ Ubah/i }));
		expect(onEdit).toHaveBeenCalledTimes(1);
	});

	it('mengirim status ceklis Jangan tampilkan popup ini lagi saat diklik', () => {
		const onClose = jest.fn();
		const onConfirm = jest.fn();

		render(
			<ModalVerifikasiJadwal
				isOpen={true}
				onClose={onClose}
				onConfirm={onConfirm}
				onEdit={jest.fn()}
				jadwalList={sampleJadwal}
				tahunAjar='2026/2027'
			/>
		);

		const checkbox = screen.getByLabelText(/Jangan tampilkan popup ini lagi saat masuk/i);
		expect(checkbox).not.toBeChecked();
		fireEvent.click(checkbox);
		expect(checkbox).toBeChecked();

		fireEvent.click(screen.getByRole('button', { name: /Sudah Benar \(Oke\)/i }));
		expect(onConfirm).toHaveBeenCalledWith(true);
	});

	it('menampilkan pesan jadwal kosong ketika belum ada jadwal', () => {
		render(
			<ModalVerifikasiJadwal
				isOpen={true}
				onClose={jest.fn()}
				onConfirm={jest.fn()}
				onEdit={jest.fn()}
				jadwalList={[]}
				tahunAjar='2026/2027'
			/>
		);

		expect(screen.getByText(/Jadwal Mengajar Masih Kosong/i)).toBeInTheDocument();
	});
});
