import {
	buildERaporExportFilename,
	buildRaporSimulationBundle,
	computeBalancedRowHeightPx,
	estimateClosingBlockHeightMm,
	estimateFitStep,
	estimateSubjectRowHeightMm,
	RAPOR_CLOSING_FIT_STEPS,
	RAPOR_FIT_STEPS,
	selectClosingFitStep,
	formatBiodataAddressTitleCase,
	formatBiodataJobTitleCase,
	formatBiodataTextTitleCase,
	formatBirthPlaceDate,
	formatGenderIndo,
	formatKelasDiterimaUppercase,
	formatPersonNameTitleCase,
	formatSekolahAsalUppercase,
	formatStudentNameTitleCase,
	formatStudentPhone,
	formatStudentWali,
	getDefaultSheetByKelas,
	getTingkatKelas,
	paginateRaporSubjects,
	RAPOR_PAPER_MODES,
	resolveRaporCoverMinistry,
	resolveRaporPageGeometry,
	formatCssPaddingMm,
	resolveStudentBiodataDisplay,
} from '@/lib/eraporPrintUtils';

describe('eraporPrintUtils', () => {
	describe('biodata formatters', () => {
		it('memformat jenis kelamin dengan aman tanpa menganggap kosong sebagai Perempuan', () => {
			expect(formatGenderIndo('L')).toBe('Laki-laki');
			expect(formatGenderIndo('laki-laki')).toBe('Laki-laki');
			expect(formatGenderIndo('P')).toBe('Perempuan');
			expect(formatGenderIndo('Perempuan')).toBe('Perempuan');
			expect(formatGenderIndo('')).toBe('-');
			expect(formatGenderIndo(null)).toBe('-');
		});

		it('memformat tempat dan tanggal lahir tanpa koma menggantung', () => {
			expect(formatBirthPlaceDate('Indragiri Hulu', '12 Mei 2012')).toBe('Indragiri Hulu, 12 Mei 2012');
			expect(formatBirthPlaceDate('Indragiri Hulu', '')).toBe('Indragiri Hulu');
			expect(formatBirthPlaceDate('', '12 Mei 2012')).toBe('12 Mei 2012');
			expect(formatBirthPlaceDate('', '')).toBe('-');
		});

		it('memprioritaskan no_hp & nama_wali terbaru di atas kolom legacy telepon_siswa & wali_siswa', () => {
			expect(formatStudentPhone({ no_hp: '08123456789' })).toBe('08123456789');
			expect(formatStudentPhone({ telepon_siswa: '0822000', no_hp: '0811999' })).toBe('0811999');
			expect(formatStudentPhone({ telepon_siswa: '0822000', no_hp: '' })).toBe('0822000');
			expect(formatStudentPhone({})).toBe('-');

			expect(formatStudentWali({ nama_wali: 'Bapak Ahmad' })).toBe('Bapak Ahmad');
			expect(formatStudentWali({ wali_siswa: 'Ibu Siti', nama_wali: 'Bapak Ahmad' })).toBe('Bapak Ahmad');
			expect(formatStudentWali({ wali_siswa: 'Ibu Siti', nama_wali: '' })).toBe('Ibu Siti');
			expect(formatStudentWali({})).toBe('-');
		});

		it('memformat nama peserta didik ke Title Case EYD dan menjaga partikel bin/binti', () => {
			expect(formatStudentNameTitleCase('AHMAD FAUZAN PRATAMA')).toBe('Ahmad Fauzan Pratama');
			expect(formatStudentNameTitleCase('siti fatimah binti salim')).toBe('Siti Fatimah binti Salim');
			expect(formatStudentNameTitleCase('AHMAD BIN ABDULLAH')).toBe('Ahmad bin Abdullah');
			expect(formatStudentNameTitleCase("MA'RUF AL-FARISI")).toBe("Ma'ruf Al-Farisi");
			expect(formatStudentNameTitleCase('M. RIZKY')).toBe('M. Rizky');
			expect(formatStudentNameTitleCase('')).toBe('-');
			expect(formatStudentNameTitleCase(null)).toBe('-');
		});

		it('memformat nama orang tua/wali, gelar akademik, tempat lahir, alamat, pekerjaan, dan Sekolah Asal Opsi B', () => {
			expect(formatPersonNameTitleCase('H. ABDULLAH BIN HASAN')).toBe('H. Abdullah bin Hasan');
			expect(formatPersonNameTitleCase('SITI AMINAH, S.PD.I')).toBe('Siti Aminah, S.Pd.I');
			expect(formatPersonNameTitleCase('BUDI SANTOSO, M.PD.')).toBe('Budi Santoso, M.Pd.');
			expect(formatPersonNameTitleCase('HENDRA WIJAYA, SE')).toBe('Hendra Wijaya, SE');

			expect(formatBiodataTextTitleCase('INDRAGIRI HULU')).toBe('Indragiri Hulu');
			expect(formatBiodataTextTitleCase('ANAK KANDUNG')).toBe('Anak Kandung');

			expect(
				formatBiodataAddressTitleCase('JL. PERINTIS RT 02/RW 01 DS. KUALA GADING KEC. BATANG CENAKU')
			).toBe('Jl. Perintis RT 02/RW 01 Ds. Kuala Gading Kec. Batang Cenaku');
			expect(formatBiodataAddressTitleCase('BLOK III D/A BAPAK AHMAD DAN IBU SITI')).toBe(
				'Blok III d/a Bapak Ahmad dan Ibu Siti'
			);

			expect(formatBiodataJobTitleCase('PNS')).toBe('PNS');
			expect(formatBiodataJobTitleCase('PENSIUNAN TNI / POLRI')).toBe('Pensiunan TNI / POLRI');
			expect(formatBiodataJobTitleCase('IBU RUMAH TANGGA')).toBe('Ibu Rumah Tangga');
			expect(formatBiodataJobTitleCase('PEDAGANG DAN PETANI')).toBe('Pedagang dan Petani');

			expect(formatSekolahAsalUppercase('sd negeri 01 kuala gading')).toBe('SD NEGERI 01 KUALA GADING');
			expect(formatSekolahAsalUppercase('MI Al-Ishlah')).toBe('MI AL-ISHLAH');
			expect(formatKelasDiterimaUppercase('vii.a')).toBe('VII.A');

			const resolved = resolveStudentBiodataDisplay({
				nama_lengkap: 'AHMAD FAUZAN BIN SALIM',
				nis: '1001',
				nisn: '001001',
				tempat_lahir: 'INDRAGIRI HULU',
				tanggal_lahir: '2013-05-14',
				jenis_kelamin: 'L',
				agama: 'ISLAM',
				status_dalam_keluarga: 'ANAK KANDUNG',
				anak_ke: '1',
				alamat: 'JL. PERINTIS RT 02 RW 01, KUALA GADING',
				no_hp: '08123456',
				sekolah_asal: 'sd negeri 01 kuala gading',
				diterima_di_kelas: 'vii.a',
				diterima_pada_tanggal: '2026-07-13',
				nama_ayah: 'ABDULLAH, S.AG.',
				nama_ibu: 'SITI AMINAH',
				pekerjaan_ayah: 'PNS',
				pekerjaan_ibu: 'IBU RUMAH TANGGA',
				nama_wali: 'H. HASAN BIN ALI',
				alamat_wali: 'GG. II RT 01 RW 03',
				pekerjaan_wali: 'WIRASWASTA',
			});

			expect(resolved).toMatchObject({
				namaLengkap: 'Ahmad Fauzan bin Salim',
				ttl: 'Indragiri Hulu, 14 Mei 2013',
				jenisKelamin: 'Laki-laki',
				agama: 'Islam',
				statusDalamKeluarga: 'Anak Kandung',
				alamat: 'Jl. Perintis RT 02 RW 01, Kuala Gading',
				sekolahAsal: 'SD NEGERI 01 KUALA GADING',
				diterimaDiKelas: 'VII.A',
				diterimaPadaTanggal: '13 Juli 2026',
				namaAyah: 'Abdullah, S.Ag.',
				namaIbu: 'Siti Aminah',
				alamatOrangTua: 'Jl. Perintis RT 02 RW 01, Kuala Gading',
				pekerjaanAyah: 'PNS',
				pekerjaanIbu: 'Ibu Rumah Tangga',
				namaWali: 'H. Hasan bin Ali',
				alamatWali: 'Gg. II RT 01 RW 03',
				pekerjaanWali: 'Wiraswasta',
			});
		});

		it('mendeteksi tingkat kelas & default sheet dengan benar', () => {
			expect(getTingkatKelas('VII A')).toBe(7);
			expect(getTingkatKelas('VIII B')).toBe(8);
			expect(getTingkatKelas('IX A')).toBe(9);
			expect(getDefaultSheetByKelas('IX A')).toBe('9A');
			expect(getDefaultSheetByKelas('VIII B')).toBe('7B_8A');
		});
	});

	describe('paginateRaporSubjects & computeBalancedRowHeightPx', () => {
		const makeMapel = (idx, capaianLen = 60) => ({
			id: `MP-${idx}`,
			nama_mapel: `Mata Pelajaran Ke-${idx}`,
			nilai: 85,
			capaian: 'A'.repeat(capaianLen),
		});

		it('selalu membagi 12 mapel menjadi maksimal 6 mapel per halaman dan memisah lembar penutup', () => {
			const mapels = Array.from({ length: 12 }, (_, i) => makeMapel(i + 1, 90));
			const res = paginateRaporSubjects(mapels, {
				closingContext: {
					ekskuls: [{ nama_kegiatan: 'Pramuka', keterangan: 'Baik' }],
					catatan: 'Terus tingkatkan semangat belajar.',
					semester: 2,
				},
			});

			expect(res.subjectPages).toHaveLength(2);
			expect(res.subjectPages[0].items).toHaveLength(6);
			expect(res.subjectPages[0].startNumber).toBe(1);
			expect(res.subjectPages[1].items).toHaveLength(6);
			expect(res.subjectPages[1].startNumber).toBe(7);
			expect(res.splitClosingToNewPage).toBe(true);
		});

		it('membagi 13 mapel menjadi halaman berisi 6, 6, dan 1 mapel secara berurutan', () => {
			const mapels = Array.from({ length: 13 }, (_, i) => makeMapel(i + 1, 40));
			const res = paginateRaporSubjects(mapels, {
				closingContext: { ekskuls: [], catatan: '-', semester: 1 },
			});

			expect(res.subjectPages.map((p) => p.items.length)).toEqual([6, 6, 1]);
			expect(res.subjectPages.map((p) => p.startNumber)).toEqual([1, 7, 13]);
		});

		it('tetap 6 mapel per lembar walau deskripsi ekstrem (kepadatan ditangani auto-fit font) dan memisah penutup', () => {
			const heavyMapels = Array.from({ length: 12 }, (_, i) => makeMapel(i + 1, 520));
			const res = paginateRaporSubjects(heavyMapels, {
				closingContext: { ekskuls: [], catatan: '', semester: 1 },
			});

			expect(res.subjectPages.map((p) => p.items.length)).toEqual([6, 6]);
			expect(res.splitClosingToNewPage).toBe(true);
			const flattenedIds = res.subjectPages.flatMap((p) => p.items.map((x) => x.id));
			expect(flattenedIds).toHaveLength(12);
		});

		it('estimateFitStep memilih font lebih kecil untuk deskripsi padat dan tetap muat di tahap terakhir', () => {
			const six = (len) => Array.from({ length: 6 }, (_, i) => makeMapel(i + 1, len));
			expect(estimateFitStep(six(100), 186)).toBe(0);
			const mid = estimateFitStep(six(520), 186);
			expect(mid).toBeGreaterThan(0);
			expect(mid).toBeLessThan(RAPOR_FIT_STEPS.length);
			expect(estimateFitStep(six(3000), 186)).toBe(RAPOR_FIT_STEPS.length - 1);
			expect(estimateSubjectRowHeightMm(makeMapel(1, 520), 5)).toBeLessThan(
				estimateSubjectRowHeightMm(makeMapel(1, 520), 0)
			);
		});

		it('menyatukan blok penutup di halaman nilai terakhir bila <= 3 mapel dan ruang cukup', () => {
			const fewMapels = Array.from({ length: 3 }, (_, i) => makeMapel(i + 1, 40));
			const res = paginateRaporSubjects(fewMapels, {
				firstPageBudgetMm: 210,
				closingContext: {
					ekskuls: [{ nama_kegiatan: 'Pramuka', keterangan: 'Aktif' }],
					catatan: '-',
					semester: 1,
				},
			});

			expect(res.subjectPages).toHaveLength(1);
			expect(res.splitClosingToNewPage).toBe(false);
		});

		it('menghitung tinggi baris proporsional aman dan menonaktifkannya saat padat atau compact', () => {
			const sixShort = Array.from({ length: 6 }, (_, i) => makeMapel(i + 1, 40));
			expect(computeBalancedRowHeightPx(sixShort)).toBe(82);
			expect(computeBalancedRowHeightPx(sixShort, { compact: true })).toBeNull();

			const sixHeavy = Array.from({ length: 6 }, (_, i) => makeMapel(i + 1, 260));
			expect(computeBalancedRowHeightPx(sixHeavy)).toBeNull();
		});

		it('memilih tahap auto-fit Lembar Penutup sesuai kepadatan ekskul, catatan, dan pleno', () => {
			const light = selectClosingFitStep(
				{
					ekskuls: [{ nama_kegiatan: 'Pramuka', predikat: 'Baik', keterangan: 'Aktif latihan mingguan.' }],
					catatan: 'Belajar dengan baik.',
					semester: 1,
				},
				242
			);
			expect(light.stepIndex).toBe(0);
			expect(light.step.fs).toBe(9.5);
			expect(light.fits).toBe(true);

			const heavy = selectClosingFitStep(
				{
					ekskuls: [
						{ nama_kegiatan: 'Pramuka', predikat: 'Sangat Baik', keterangan: 'Sangat aktif mengikuti kegiatan kepramukaan mingguan dan perkemahan regu.' },
						{ nama_kegiatan: 'Aswaja', predikat: 'Baik', keterangan: 'Aktif dan tertib mengikuti kegiatan keaswajaan dan amaliah keagamaan warga Nahdliyin.' },
						{ nama_kegiatan: 'Khot', predikat: 'Sangat Baik', keterangan: 'Mampu menulis kaidah kaligrafi khat naskhi dan tulisan Arab dengan sangat rapi dan indah.' },
						{ nama_kegiatan: 'Koding dan Kecerdasan Artifisial (KKA)', predikat: 'Sangat Baik', keterangan: 'Menunjukkan penguasaan sangat baik dalam berpikir komputasional, menyusun logika pemrograman dasar (koding), serta memahami prinsip dan etika pemanfaatan kecerdasan artifisial secara kreatif dan bertanggung jawab.' },
						{ nama_kegiatan: "Tahfidz Al-Qur'an", predikat: 'Baik', keterangan: 'Disiplin menambah ziyadah dan memutqinkan hafalan Al-Qur\'an secara tartil bersama pembimbing.' },
						{ nama_kegiatan: 'Hadrah & Seni Islami', predikat: 'Baik', keterangan: 'Terampil membawakan lantunan shalawat dan seni hadrah dengan kompak pada kegiatan pesantren.' },
					],
					catatan: 'Ananda menunjukkan perkembangan akademik serta akhlak yang sangat konsisten sepanjang tahun ajaran. Pertahankan semangat belajar, kedisiplinan ibadah berjamaah, serta keaktifan di berbagai kegiatan sekolah.',
					semester: 2,
					hasPleno: true,
				},
				242
			);
			expect(heavy.stepIndex).toBeGreaterThan(0);
			expect(heavy.stepIndex).toBeLessThan(RAPOR_CLOSING_FIT_STEPS.length);
			expect(heavy.step.fs).toBeLessThan(9.5);
			expect(estimateClosingBlockHeightMm({ ekskuls: [], catatan: '-', semester: 1 })).toBeGreaterThan(100);
		});
	});

	describe('resolveRaporCoverMinistry', () => {
		it('fallback ke Kementerian Pendidikan Dasar dan Menengah bila profil diisi nama yayasan atau kosong', () => {
			expect(resolveRaporCoverMinistry('YAYASAN AL-ISHLAH KUALA GADING')).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');
			expect(resolveRaporCoverMinistry('Dinas Pendidikan Kabupaten Indragiri Hulu')).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');
			expect(resolveRaporCoverMinistry('')).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');
			expect(resolveRaporCoverMinistry(null)).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');
		});

		it('mempertahankan nilai bila memang nama kementerian resmi', () => {
			expect(resolveRaporCoverMinistry('Kementerian Agama Republik Indonesia')).toBe('KEMENTERIAN AGAMA REPUBLIK INDONESIA');
			expect(resolveRaporCoverMinistry('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH')).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');
		});

		it('menggunakan field terpisah kementerian_rapor dari objek profil sekolah tanpa mencampurnya dengan yayasan', () => {
			expect(
				resolveRaporCoverMinistry({
					kementerian: 'YAYASAN AL-ISHLAH KUALA GADING',
					kementerian_rapor: 'Kementerian Pendidikan Dasar dan Menengah',
				})
			).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');

			expect(
				resolveRaporCoverMinistry({
					kementerian: 'YAYASAN AL-ISHLAH KUALA GADING',
					kementerian_rapor: 'Kementerian Agama RI',
				})
			).toBe('KEMENTERIAN AGAMA RI');

			expect(
				resolveRaporCoverMinistry({
					kementerian: 'YAYASAN AL-ISHLAH KUALA GADING',
					kementerian_rapor: '',
				})
			).toBe('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH');
		});
	});

	describe('buildRaporSimulationBundle', () => {
		it('menghasilkan 5 skenario siswa simulasi tanpa menyentuh database termasuk kasus deskripsi ekstrem', () => {
			const bundle = buildRaporSimulationBundle({
				tahunAjaran: '2026/2027',
				semester: 2,
				baseSekolah: { nama_sekolah: 'SMP TEST', tempat_rapor: 'Rengat' },
			});

			expect(bundle.is_simulation).toBe(true);
			expect(bundle.students).toHaveLength(5);
			expect(bundle.sekolah.nama_sekolah).toBe('SMP TEST');
			expect(bundle.sekolah.tempat_rapor).toBe('Rengat');

			// Skenario 3 harus memiliki 13 mapel dengan deskripsi panjang > 400 karakter, maks 500 karakter, tanpa Catatan Tambahan Guru
			const sim3 = bundle.students[2];
			expect(sim3.mapel_scores).toHaveLength(13);
			expect(sim3.mapel_scores[0].capaian.length).toBeGreaterThan(400);
			bundle.students.forEach((student) => {
				student.mapel_scores.forEach((subject) => {
					expect(subject.capaian.length).toBeLessThanOrEqual(500);
					expect(subject.capaian).not.toContain('Catatan Tambahan Guru');
				});
			});
			const paginated = paginateRaporSubjects(sim3.mapel_scores, {
				closingContext: {
					ekskuls: sim3.ekstrakurikuler,
					catatan: sim3.ketidakhadiran.catatan_wali_kelas,
					semester: 2,
				},
			});
			expect(paginated.subjectPages.length).toBeGreaterThanOrEqual(3);
			expect(paginated.splitClosingToNewPage).toBe(true);
		});
	});

	describe('buildERaporExportFilename', () => {
		it('membentuk nama file seragam untuk Rekap Nilai, Leger, Presensi, dan Piagam', () => {
			expect(
				buildERaporExportFilename({
					prefix: 'Rekap_Nilai',
					kelas: 'VII.A',
					mapel: 'Bahasa Indonesia',
					semester: 1,
					tahunAjaran: '2026/2027',
					ext: 'xlsx',
				})
			).toBe('Rekap_Nilai_VII_A_Bahasa_Indonesia_Semester_1_2026-2027.xlsx');

			expect(
				buildERaporExportFilename({
					prefix: 'Rekap_Presensi',
					kelas: 'VIII.B',
					semester: 2,
					tahunAjaran: '2026/2027',
					ext: 'pdf',
				})
			).toBe('Rekap_Presensi_VIII_B_Semester_2_2026-2027.pdf');

			expect(
				buildERaporExportFilename({
					prefix: 'Piagam_Juara_1',
					kelas: 'IX.A',
					siswa: 'Ahmad Siswa',
					semester: 1,
					tahunAjaran: '2026/2027',
					ext: 'pdf',
				})
			).toBe('Piagam_Juara_1_IX_A_Ahmad_Siswa_Semester_1_2026-2027.pdf');
		});
	});

	describe('resolveRaporPageGeometry', () => {
		it('mengembalikan dimensi 216x300mm simetris pada mode bawaan', () => {
			const geo = resolveRaporPageGeometry();
			expect(geo.isA4Compensation).toBe(false);
			expect(geo.pageWidthMm).toBe(216);
			expect(geo.pageHeightMm).toBe(300);
			expect(formatCssPaddingMm(geo.stdPad)).toBe('11mm 13mm');
			expect(formatCssPaddingMm(geo.fixedPrintPad)).toBe('9mm 11mm 10mm 11mm');
		});

		it('menggeser konten +3mm kanan & +1.5mm bawah pada mode kompensasi A4 agar tepat di tengah kertas fisik 216x300mm', () => {
			const geo = resolveRaporPageGeometry({ paperMode: RAPOR_PAPER_MODES.A4_ON_216X300 });
			expect(geo.isA4Compensation).toBe(true);
			expect(geo.pageWidthMm).toBe(210);
			expect(geo.pageHeightMm).toBe(297);
			expect(geo.fixedPrintPad).toEqual({ top: 10.5, right: 8, bottom: 8.5, left: 14 });
			expect(geo.stdPad).toEqual({ top: 12.5, right: 10, bottom: 9.5, left: 16 });
			// Verifikasi titik tengah fisik di atas kertas 216mm:
			// left = 14mm, right inside A4 = 8mm, sisa kertas kanan = 6mm => physical right = 14mm
			const contentWidth = geo.pageWidthMm - geo.fixedPrintPad.left - geo.fixedPrintPad.right;
			expect(geo.fixedPrintPad.left + contentWidth / 2).toBe(108);
		});
	});
});
