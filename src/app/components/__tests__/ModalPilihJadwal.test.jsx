import { render, screen, fireEvent } from '@testing-library/react';
import ModalPilihJadwal from '@/app/components/ModalPilihJadwal';

describe('ModalPilihJadwal Component', () => {
	const todayStr = '2026-12-18'; // Jumat
	const jadwalHariIni = [
		{
			id: 'j1',
			hari: "Jum'at",
			kelas: 'IX.A',
			mapel: 'Bahasa Indonesia',
			jam_ke: '1-2',
			jam_mulai: '07:15',
			jam_selesai: '08:35',
		},
		{
			id: 'j2',
			hari: "Jum'at",
			kelas: 'IX.B',
			mapel: 'Bahasa Indonesia',
			jam_ke: '3-4',
			jam_mulai: '08:35',
			jam_selesai: '09:55',
		},
		{
			id: 'j3',
			hari: "Jum'at",
			kelas: 'VIII.A',
			mapel: 'Bahasa Indonesia',
			jam_ke: '5-6',
			jam_mulai: '10:15',
			jam_selesai: '11:35',
		},
	];

	const allJadwal = [
		...jadwalHariIni,
		{
			id: 'j4',
			hari: 'Senin',
			kelas: 'VII.A',
			mapel: 'Bahasa Indonesia',
			jam_ke: '1-2',
			jam_mulai: '07:15',
			jam_selesai: '08:35',
		},
	];

	it('tidak merender apa-apa saat isOpen false', () => {
		const { container } = render(
			<ModalPilihJadwal
				isOpen={false}
				onClose={jest.fn()}
				onSelectJadwal={jest.fn()}
				jadwalHariIni={jadwalHariIni}
				allJadwal={allJadwal}
			/>
		);
		expect(container.firstChild).toBeNull();
	});

	it('menampilkan 3 jadwal hari ini pada mode jurnal beserta status sudah/belum diisi dan memanggil onSelectJadwal saat diklik', () => {
		const onSelectJadwal = jest.fn();
		const journals = [
			{ id: 'jur1', tanggal: todayStr, kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_ke: '1-2' },
		];

		render(
			<ModalPilihJadwal
				isOpen={true}
				onClose={jest.fn()}
				onSelectJadwal={onSelectJadwal}
				mode='jurnal'
				todayDateStr={todayStr}
				jadwalHariIni={jadwalHariIni}
				allJadwal={allJadwal}
				existingRecords={journals}
			/>
		);

		expect(screen.getByText(/Pilih Jadwal Mengajar \(Jurnal\)/i)).toBeInTheDocument();
		expect(screen.getByText(/3 Jadwal Hari Ini/i)).toBeInTheDocument();
		expect(screen.getByText(/Kelas IX\.A/i)).toBeInTheDocument();
		expect(screen.getByText(/Kelas IX\.B/i)).toBeInTheDocument();
		expect(screen.getByText(/Kelas VIII\.A/i)).toBeInTheDocument();
		expect(screen.getByText(/^Sudah Diisi$/i)).toBeInTheDocument();
		expect(screen.getAllByText(/^Belum Diisi$/i)).toHaveLength(2);

		fireEvent.click(screen.getByText(/Kelas IX\.B/i));
		expect(onSelectJadwal).toHaveBeenCalledTimes(1);
		expect(onSelectJadwal.mock.calls[0][0].kelas).toBe('IX.B');
		expect(onSelectJadwal.mock.calls[0][0].jam_ke).toBe('3-4');
		expect(onSelectJadwal.mock.calls[0][1]).toBeNull();
	});

	it('menampilkan ringkasan H/S/I/A pada mode absensi dan dapat berpindah ke tab Semua Hari', () => {
		const onSelectJadwal = jest.fn();
		const absensiSessions = [
			{
				id: 's1',
				tanggal: todayStr,
				kelas: 'IX.A',
				mapel: 'Bahasa Indonesia',
				jam_ke: '1-2',
				summary: { hadir: 25, sakit: 1, izin: 2, alfa: 0 },
			},
		];

		render(
			<ModalPilihJadwal
				isOpen={true}
				onClose={jest.fn()}
				onSelectJadwal={onSelectJadwal}
				mode='absensi'
				todayDateStr={todayStr}
				jadwalHariIni={jadwalHariIni}
				allJadwal={allJadwal}
				existingRecords={absensiSessions}
			/>
		);

		expect(screen.getByText(/Sudah Diabsen/i)).toBeInTheDocument();
		expect(screen.getByText('H:25')).toBeInTheDocument();
		expect(screen.getByText('I:2')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: /Semua Hari \(4\)/i }));
		expect(screen.getByText(/Kelas VII\.A/i)).toBeInTheDocument();
	});

	it('mengirim nilai ceklis Jangan tampilkan otomatis lagi ketika ditutup atau memilih jadwal', () => {
		const onClose = jest.fn();
		const onSelectJadwal = jest.fn();

		render(
			<ModalPilihJadwal
				isOpen={true}
				onClose={onClose}
				onSelectJadwal={onSelectJadwal}
				mode='jurnal'
				todayDateStr={todayStr}
				jadwalHariIni={jadwalHariIni}
				allJadwal={allJadwal}
				existingRecords={[]}
			/>
		);

		const checkbox = screen.getByLabelText(/Jangan tampilkan otomatis lagi/i);
		fireEvent.click(checkbox);
		expect(checkbox).toBeChecked();

		fireEvent.click(screen.getByRole('button', { name: /Input Manual \/ Tutup/i }));
		expect(onClose).toHaveBeenCalledWith(true);
	});
});
