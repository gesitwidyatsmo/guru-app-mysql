import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RaporPrintWorkspace from '@/components/erapor/RaporPrintWorkspace';

jest.mock('@/context/AcademicContext', () => ({
	useAcademic: () => ({
		tahunAjar: '2026/2027',
		semester: 1,
	}),
}));

jest.mock('@/app/components/AcademicPeriodChip', () => {
	const MockChip = () => <div data-testid='academic-chip' />;
	return {
		__esModule: true,
		default: MockChip,
		ArchiveBanner: () => <div data-testid='archive-banner' />,
	};
});

jest.mock('@/app/components/loading', () => {
	return function MockLoader() {
		return <div data-testid='loader'>Loading...</div>;
	};
});

describe('RaporPrintWorkspace', () => {
	const originalFetch = global.fetch;

	afterEach(() => {
		global.fetch = originalFetch;
		jest.clearAllMocks();
	});

	it('merender lembar cetak 216mm x 300mm meskipun nilai dan capaian siswa masih kosong (-)', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: {
							nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
							tempat_rapor: 'Kuala Gading',
							tanggal_rapor: '20 Desember 2026',
							is_titimangsa_official: true,
							nama_kepsek: 'Kepala Sekolah',
							nip_kepsek: '-',
						},
						students: [
							{
								siswa: {
									id: 'SIS-1',
									nama_lengkap: 'Ahmad Siswa',
									nis: '1001',
									nisn: '001001',
									kelas: 'VII.A',
								},
								kelas: {
									nama_kelas: 'VII.A',
									fase: 'D',
									wali_nama: 'Budi Wali',
									wali_nip: '-',
								},
								mapel_scores: Array.from({ length: 12 }, (_, idx) => ({
									id: `MP-${idx + 1}`,
									nama_mapel: `Mata Pelajaran ${idx + 1}`,
									nilai: '-',
									capaian: '-',
								})),
								ekstrakurikuler: [
									{
										nama_kegiatan: 'Pramuka',
										predikat: '-',
										keterangan: '-',
									},
								],
								ketidakhadiran: {
									sakit: 0,
									izin: 0,
									tanpa_keterangan: 0,
									catatan_wali_kelas: '',
								},
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		const { container } = render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getAllByText('LAPORAN HASIL BELAJAR (RAPOR)')).toHaveLength(1);
		});

		const firstGradeSheet = container.querySelector('.rapor-sheet-fixed');
		expect(firstGradeSheet).toBeInTheDocument();
		const identitasLabel = screen.getAllByText('Alamat Sekolah')[0];
		const raporTitle = screen.getByText('LAPORAN HASIL BELAJAR (RAPOR)');
		const tableHeader = screen.getAllByText('Mata Pelajaran')[0];
		expect(
			identitasLabel.compareDocumentPosition(raporTitle) & Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();
		expect(
			raporTitle.compareDocumentPosition(tableHeader) & Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();

		expect(screen.queryByText('Belum Ada Data Siswa untuk Dicetak')).not.toBeInTheDocument();
		expect(container.querySelector('#rapor-print-container')).toBeInTheDocument();
		// Cover + Sekolah + Biodata + Nilai Hal 1 (1-6) + Nilai Hal 2 (7-12) + Penutup = 6 lembar 216x300mm
		expect(container.querySelectorAll('.rapor-sheet').length).toBe(6);
		expect(screen.getByText('Mata Pelajaran 1')).toBeInTheDocument();
		expect(screen.getByText('Mata Pelajaran 12')).toBeInTheDocument();
		expect(screen.getByText(/Akhir Lembar Nilai 1 \(Mapel 1–6\)/)).toBeInTheDocument();
		expect(screen.getByText(/Akhir Lembar Nilai 2 \(Mapel 7–12\)/)).toBeInTheDocument();
		const styleTag = container.querySelector('style');
		expect(styleTag?.textContent).toContain('width: 216mm');
		expect(styleTag?.textContent).toContain('height: 300mm');
		expect(styleTag?.textContent).toContain('size: 216mm 300mm');
		expect(styleTag?.textContent).toContain('--background: transparent !important');
		expect(styleTag?.textContent).toContain('body > div');
		expect(styleTag?.textContent).toContain('margin: 0mm');
		expect(styleTag?.textContent).not.toContain('height: 278mm !important');
		expect(styleTag?.textContent).toContain('.rapor-fixed-spacer');
		expect(styleTag?.textContent).toContain('display: none !important');
		expect(styleTag?.textContent).toContain('height: auto !important');
		expect(screen.queryByRole('button', { name: /Simulasi Tata Letak/i })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Cetak \/ Buka PDF/i })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Unduh PDF/i })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: /Print Browser/i })).toBeInTheDocument();
	});

	it('menampilkan pesan error API saat /api/erapor/cetak gagal alih-alih pesan kosong', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: false,
					json: async () => ({ error: 'Data siswa tidak ditemukan' }),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		render(<RaporPrintWorkspace mode='wali' />);

		await waitFor(() => {
			expect(screen.getByText('Gagal Memuat Data Cetak Rapor')).toBeInTheDocument();
		});

		expect(screen.getByText('Data siswa tidak ditemukan')).toBeInTheDocument();
		expect(screen.queryByText('Belum Ada Data Siswa untuk Dicetak')).not.toBeInTheDocument();
	});

	it('hanya menampilkan Belum Ada Data Siswa untuk Dicetak jika bundle sukses namun daftar siswa kosong', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 0,
						students: [],
						sekolah: {},
					}),
				};
			}
			return { ok: false, json: async () => ({}) };
		});

		render(<RaporPrintWorkspace mode='wali' />);

		await waitFor(() => {
			expect(screen.getByText('Belum Ada Data Siswa untuk Dicetak')).toBeInTheDocument();
		});
	});

	it('menampilkan Kementerian Pendidikan Dasar dan Menengah di Cover Rapor meski profil sekolah berisi nama yayasan', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: {
							nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
							kementerian: 'YAYASAN AL-ISHLAH KUALA GADING',
						},
						students: [
							{
								siswa: { id: 'SIS-1', nama_lengkap: 'Ahmad Siswa', nis: '1001', nisn: '001001', kelas: 'VII.A' },
								kelas: { nama_kelas: 'VII.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getByText('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH')).toBeInTheDocument();
		});
		expect(screen.getByText('REPUBLIK INDONESIA')).toBeInTheDocument();
		expect(screen.queryByText('YAYASAN AL-ISHLAH KUALA GADING')).not.toBeInTheDocument();
	});

	it('menggunakan field terpisah kementerian_rapor jika tersedia pada data sekolah', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: {
							nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
							yayasan: 'YAYASAN AL-ISHLAH KUALA GADING',
							kementerian: 'YAYASAN AL-ISHLAH KUALA GADING',
							kementerian_rapor: 'Kementerian Agama Republik Indonesia',
						},
						students: [
							{
								siswa: { id: 'SIS-1', nama_lengkap: 'Ahmad Siswa', nis: '1001', nisn: '001001', kelas: 'VII.A' },
								kelas: { nama_kelas: 'VII.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getByText('KEMENTERIAN AGAMA REPUBLIK INDONESIA')).toBeInTheDocument();
		});
		expect(screen.getByText('REPUBLIK INDONESIA')).toBeInTheDocument();
	});

	it('menampilkan tanda "-" bila diterima_di_kelas dan diterima_pada_tanggal kosong, serta menampilkan nilai siswa pindahan bila terisi', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-IX-A', nama_kelas: 'IX.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 2,
						semester_label: '1 (Ganjil)',
						sekolah: {
							nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
							tempat_rapor: 'Kuala Gading',
							tanggal_rapor: '20 Desember 2026',
							nama_kepsek: 'Kepala Sekolah',
							nip_kepsek: '-',
						},
						students: [
							{
								siswa: {
									id: 'SIS-EMPTY',
									nama_lengkap: 'Siswa Belum Diisi',
									nis: '1001',
									nisn: '001001',
									kelas: 'IX.A',
									diterima_di_kelas: null,
									diterima_pada_tanggal: null,
								},
								kelas: { nama_kelas: 'IX.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
							{
								siswa: {
									id: 'SIS-PINDAH',
									nama_lengkap: 'Siswa Pindahan',
									nis: '1002',
									nisn: '001002',
									kelas: 'IX.A',
									diterima_di_kelas: 'VIII.B',
									diterima_pada_tanggal: '2026-01-05',
								},
								kelas: { nama_kelas: 'IX.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getAllByText('Siswa Belum Diisi').length).toBeGreaterThan(0);
		});
		expect(document.title).toBe('E-Rapor Siswa Belum Diisi - IX.A - Semester 1 (2026-2027)');

		// Pilih semua siswa agar siswa ke-2 (pindahan) ikut dirender
		const siswaSelect = screen.getByDisplayValue(/Siswa Belum Diisi/);
		fireEvent.change(siswaSelect, { target: { value: 'ALL' } });

		// Siswa pindahan menampilkan kelas & tanggal diterima khususnya
		await waitFor(() => {
			expect(screen.getAllByText('VIII.B').length).toBeGreaterThan(0);
		});
		expect(document.title).toBe('E-Rapor Kelas IX.A - Semester 1 (2026-2027)');
		expect(screen.getAllByText('5 Januari 2026').length).toBeGreaterThan(0);
		// TTD Kepsek biodata untuk siswa kosong dan pindahan
		expect(screen.getAllByText('Kuala Gading, -').length).toBeGreaterThan(0);
		expect(screen.getAllByText('Kuala Gading, 5 Januari 2026').length).toBeGreaterThan(0);
	});

	it('dapat mengaktifkan Mode Simulasi Tata Letak via parameter URL tanpa data database dan berganti skenario deskripsi panjang', async () => {
		window.history.pushState({}, '', '?simulasi=1');
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return { ok: true, json: async () => [] };
			}
			return { ok: false, json: async () => ({}) };
		});

		const { container } = render(<RaporPrintWorkspace mode='wali' />);

		await waitFor(() => {
			expect(
				screen.getByText(/Mode Simulasi Tata Letak \(Data Dummy di Memori/i)
			).toBeInTheDocument();
		});

		// Default skenario 3 (13 mapel sangat panjang) dirender sebagai lembar nilai terpaginasi
		expect(screen.getByText('VII.SIMULASI (Dummy Memori)')).toBeInTheDocument();
		expect(container.querySelectorAll('.rapor-sheet').length).toBeGreaterThanOrEqual(3);
		expect(screen.getByText('Pendidikan Agama dan Budi Pekerti')).toBeInTheDocument();

		// Pindah ke skenario 1 (Pas, 10 mapel)
		fireEvent.click(screen.getByRole('button', { name: /1\. Pas \(10 Mapel\)/i }));
		await waitFor(() => {
			expect(container.querySelectorAll('.rapor-sheet').length).toBe(2);
		});

		// Keluar simulasi kembali ke tampilan asli
		fireEvent.click(screen.getByRole('button', { name: /Kembali ke Data Asli/i }));
		await waitFor(() => {
			expect(screen.getByText('Bukan Wali Kelas')).toBeInTheDocument();
		});
		window.history.pushState({}, '', '/');
	});

	it('menjaga Cover tetap uppercase sementara Identitas Peserta Didik dan Header Nilai memakai Title Case', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: { nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH' },
						students: [
							{
								siswa: {
									id: 'SIS-1',
									nama_lengkap: 'AHMAD FAUZAN BIN SALIM',
									nis: '1001',
									nisn: '001001',
									kelas: 'VII.A',
									tempat_lahir: 'INDRAGIRI HULU',
									tanggal_lahir: '2013-05-14',
									sekolah_asal: 'sdn 01 kuala gading',
									diterima_di_kelas: 'vii.a',
									nama_ayah: 'ABDULLAH, S.PD.',
									pekerjaan_ayah: 'PNS',
									pekerjaan_ibu: 'IBU RUMAH TANGGA',
								},
								kelas: { nama_kelas: 'VII.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [
									{ id: 'MP-1', nama_mapel: 'Matematika', nilai: 90, capaian: 'Baik' },
								],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getByText('AHMAD FAUZAN BIN SALIM')).toBeInTheDocument();
		});

		const coverNameEl = screen.getByText('AHMAD FAUZAN BIN SALIM');
		expect(coverNameEl).toHaveClass('uppercase');

		const titleCaseEls = screen.getAllByText('Ahmad Fauzan bin Salim');
		expect(titleCaseEls.length).toBeGreaterThanOrEqual(2);
		titleCaseEls.forEach((el) => {
			expect(el).not.toHaveClass('uppercase');
		});

		expect(screen.getByText('SDN 01 KUALA GADING')).toBeInTheDocument();
		expect(screen.getByText('Indragiri Hulu, 14 Mei 2013')).toBeInTheDocument();
		expect(screen.getByText('Abdullah, S.Pd.')).toBeInTheDocument();
		expect(screen.getByText('PNS')).toBeInTheDocument();
		expect(screen.getByText('Ibu Rumah Tangga')).toBeInTheDocument();
	});

	it('mengaktifkan Mode Kompensasi A4 (210x297mm) dengan geser tengah +3mm kanan & +1.5mm bawah serta menyimpannya ke localStorage', async () => {
		window.localStorage.clear();
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: { nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH' },
						students: [
							{
								siswa: { id: 'SIS-1', nama_lengkap: 'Ahmad Siswa', nis: '1001', nisn: '001001', kelas: 'VII.A' },
								kelas: { nama_kelas: 'VII.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [{ id: 'MP-1', nama_mapel: 'Matematika', nilai: 90, capaian: 'Baik' }],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		const { container } = render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getByRole('button', { name: /Printer Hanya Ada A4/i })).toBeInTheDocument();
		});

		fireEvent.click(screen.getByRole('button', { name: /Printer Hanya Ada A4/i }));

		await waitFor(() => {
			expect(screen.getByText(/Kompensasi Cetak A4 Aktif/i)).toBeInTheDocument();
		});

		const styleTag = container.querySelector('style');
		expect(styleTag?.textContent).toContain('width: 210mm');
		expect(styleTag?.textContent).toContain('height: 297mm');
		expect(styleTag?.textContent).toContain('size: 210mm 297mm');
		expect(styleTag?.textContent).toContain('10.5mm 8mm 8.5mm 14mm !important');
		expect(window.localStorage.getItem('erapor_print_paper_mode')).toBe('a4_216');

		// Ubah geser kanan +0.5 mm -> +3.5 mm
		fireEvent.click(screen.getByRole('button', { name: 'Tambah geser kanan' }));
		expect(screen.getByText('+3.5 mm')).toBeInTheDocument();
		expect(styleTag?.textContent).toContain('10.5mm 7.5mm 8.5mm 14.5mm !important');
		expect(window.localStorage.getItem('erapor_print_a4_offset_x')).toBe('3.5');

		// Reset kembali ke default +3 mm / +1.5 mm
		fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
		expect(styleTag?.textContent).toContain('10.5mm 8mm 8.5mm 14mm !important');
	});

	it('menampilkan modal tutorial Print Browser saat tombol Print Browser diklik lalu memanggil window.print setelah dikonfirmasi', async () => {
		window.localStorage.clear();
		const printSpy = jest.spyOn(window, 'print').mockImplementation(() => {});

		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: { nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH' },
						students: [
							{
								siswa: { id: 'SIS-1', nama_lengkap: 'Ahmad Siswa', nis: '1001', nisn: '001001', kelas: 'VII.A' },
								kelas: { nama_kelas: 'VII.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: [{ id: 'MP-1', nama_mapel: 'Matematika', nilai: 90, capaian: 'Baik' }],
								ekstrakurikuler: [],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getByRole('button', { name: /Print Browser/i })).not.toBeDisabled();
		});

		// Klik Print Browser -> modal panduan muncul, window.print belum dipanggil
		fireEvent.click(screen.getByRole('button', { name: /Print Browser/i }));
		expect(printSpy).not.toHaveBeenCalled();

		const dialog = screen.getByRole('dialog');
		expect(dialog).toBeInTheDocument();
		expect(within(dialog).getByText(/Panduan Pengaturan Print Browser/i)).toBeInTheDocument();
		expect(within(dialog).getAllByText(/More settings/i).length).toBeGreaterThan(0);
		expect(within(dialog).getAllByText(/Two-sided/i).length).toBeGreaterThan(0);
		expect(within(dialog).getAllByText(/Headers and footers/i).length).toBeGreaterThan(0);
		expect(within(dialog).getByText(/Tes Cetak 1 Lembar Terlebih Dahulu/i)).toBeInTheDocument();
		expect(within(dialog).getByText(/\+3 s\.d\. \+3\.5 mm/i)).toBeInTheDocument();

		// Guru dapat mengaktifkan Mode A4 langsung dari dalam modal panduan
		fireEvent.click(screen.getByRole('button', { name: /Aktifkan Mode A4/i }));
		expect(window.localStorage.getItem('erapor_print_paper_mode')).toBe('a4_216');
		expect(screen.getByText(/Mode A4 Aktif/i)).toBeInTheDocument();

		// Centang "Jangan tampilkan panduan ini lagi" & lanjut print
		fireEvent.click(screen.getByLabelText(/Jangan tampilkan panduan ini lagi/i));
		fireEvent.click(screen.getByRole('button', { name: /Mengerti & Lanjut Print/i }));

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(printSpy).toHaveBeenCalledTimes(1);
		expect(window.localStorage.getItem('erapor_skip_print_tutorial')).toBe('1');

		// Klik Print Browser berikutnya langsung cetak tanpa modal
		fireEvent.click(screen.getByRole('button', { name: /Print Browser/i }));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(printSpy).toHaveBeenCalledTimes(2);

		// Tombol ? tetap bisa membuka ulang panduan kapan saja
		fireEvent.click(screen.getByRole('button', { name: /Panduan Pengaturan Cetak/i }));
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		printSpy.mockRestore();
	});

	it('merender seluruh baris deskripsi ekstrakurikuler dengan ukuran font seragam tanpa mengecilkan baris > 140 karakter', async () => {
		global.fetch = jest.fn(async (url) => {
			if (String(url).startsWith('/api/kelas')) {
				return {
					ok: true,
					json: async () => [{ id: 'KLS-VII-A', nama_kelas: 'VII.A' }],
				};
			}
			if (String(url).startsWith('/api/erapor/cetak')) {
				return {
					ok: true,
					json: async () => ({
						total_siswa: 1,
						semester_label: '1 (Ganjil)',
						sekolah: { nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH' },
						students: [
							{
								siswa: { id: 'SIS-1', nama_lengkap: 'Ahmad Siswa', nis: '1001', nisn: '001001', kelas: 'VII.A' },
								kelas: { nama_kelas: 'VII.A', fase: 'D', wali_nama: 'Budi Wali', wali_nip: '-' },
								mapel_scores: Array.from({ length: 12 }, (_, idx) => ({
									id: `MP-${idx + 1}`,
									nama_mapel: `Mapel ${idx + 1}`,
									nilai: 85,
									capaian: 'Baik',
								})),
								ekstrakurikuler: [
									{
										nama_kegiatan: 'Pramuka',
										predikat: 'Baik',
										keterangan: 'Aktif berlatih.',
									},
									{
										nama_kegiatan: 'Koding dan Kecerdasan Artifisial (KKA)',
										predikat: 'Sangat Baik',
										keterangan: 'A '.repeat(90).trim(),
									},
								],
								ketidakhadiran: { sakit: 0, izin: 0, tanpa_keterangan: 0, catatan_wali_kelas: '' },
							},
						],
					}),
				};
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		});

		const { container } = render(<RaporPrintWorkspace mode='kurikulum' />);

		await waitFor(() => {
			expect(screen.getByText('Koding dan Kecerdasan Artifisial (KKA)')).toBeInTheDocument();
		});

		const ekskulCells = container.querySelectorAll('.rapor-closing-ekskul-table tbody td');
		expect(ekskulCells.length).toBe(6);
		ekskulCells.forEach((cell) => {
			expect(cell.style.fontSize).toBe('');
		});
	});
});
