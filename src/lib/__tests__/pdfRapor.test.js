jest.mock('jspdf', () => ({
	jsPDF: jest.fn(),
}));

jest.mock('jspdf-autotable', () => jest.fn((doc, opts) => {
	const rowCount = Array.isArray(opts?.body) ? opts.body.length : 1;
	doc.lastAutoTable = { finalY: (opts?.startY || 50) + rowCount * 10 + 8 };
}));

import {
	renderRaporPdfDoc,
	resolveRaporFilename,
	selectPdfClosingFitStep,
	selectPdfGradeFitStep,
} from '@/lib/pdfRapor';

function createMockJsPdfDoc() {
	const textCalls = [];
	const addPageCalls = [];
	const doc = {
		textCalls,
		addPageCalls,
		internal: {
			pageSize: {
				getWidth: () => 216,
				getHeight: () => 300,
			},
		},
		lastAutoTable: { finalY: 50 },
		setFont: jest.fn(),
		setFontSize: jest.fn((fs) => {
			doc._fontSize = fs;
		}),
		setLineHeightFactor: jest.fn(),
		setTextColor: jest.fn(),
		setDrawColor: jest.fn(),
		setFillColor: jest.fn(),
		setLineWidth: jest.fn(),
		text: jest.fn((txt, x, y) => {
			textCalls.push({ text: String(txt), x, y });
		}),
		line: jest.fn(),
		rect: jest.fn(),
		roundedRect: jest.fn(),
		addImage: jest.fn(),
		addPage: jest.fn((format, orientation) => {
			addPageCalls.push({ format, orientation });
		}),
		getTextWidth: jest.fn((str) => String(str || '').length * 2),
		splitTextToSize: jest.fn((str, maxW) => {
			const s = String(str || '');
			const fs = doc._fontSize || 9.5;
			const charsPerLine = Math.max(10, Math.floor((maxW / (fs * 0.21))));
			const paragraphs = s.split(/\r?\n/);
			const out = [];
			paragraphs.forEach((p) => {
				if (!p) {
					out.push('');
					return;
				}
				for (let i = 0; i < p.length; i += charsPerLine) {
					out.push(p.slice(i, i + charsPerLine));
				}
			});
			return out.length > 0 ? out : [''];
		}),
		save: jest.fn(),
		output: jest.fn(() => new Blob(['pdf'], { type: 'application/pdf' })),
	};
	return doc;
}

function makeStudentBundle(overrides = {}) {
	return {
		siswa: {
			id: 'SIS-1',
			nama_lengkap: 'Ahmad Siswa',
			nis: '1001',
			nisn: '001001',
			kelas: 'VII.A',
			tempat_lahir: 'Rengat',
			tanggal_lahir: '2013-05-14',
			jenis_kelamin: 'L',
			...(overrides.siswa || {}),
		},
		kelas: {
			nama_kelas: 'VII.A',
			fase: 'D',
			wali_nama: 'Budi Wali, S.Pd',
			wali_nip: '198901012020121001',
			...(overrides.kelas || {}),
		},
		mapel_scores:
			overrides.mapel_scores ||
			Array.from({ length: 12 }, (_, idx) => ({
				id: `MP-${idx + 1}`,
				nama_mapel: `Mata Pelajaran ${idx + 1}`,
				nilai: 85,
				capaian: 'Menunjukkan penguasaan yang baik dalam memahami materi dasar.',
			})),
		ekstrakurikuler: overrides.ekstrakurikuler || [
			{
				nama_kegiatan: 'Pramuka',
				predikat: 'Baik',
				keterangan: 'Aktif mengikuti latihan mingguan.',
			},
		],
		ketidakhadiran: overrides.ketidakhadiran || {
			sakit: 1,
			izin: 0,
			tanpa_keterangan: 0,
			catatan_wali_kelas: 'Pertahankan semangat belajar.',
		},
		pleno_keputusan: overrides.pleno_keputusan || null,
	};
}

describe('pdfRapor helpers', () => {
	describe('resolveRaporFilename', () => {
		it('membentuk nama file unik untuk 1 siswa dan nama kelas untuk cetak massal', () => {
			const single = resolveRaporFilename({
				bundles: [makeStudentBundle()],
				activeSheet: 'semua',
				semester: 1,
				tahunAjaran: '2026/2027',
			});
			expect(single).toBe('ERapor_Ahmad_Siswa_VII_A_Semester_1_2026-2027.pdf');

			const batch = resolveRaporFilename({
				bundles: [makeStudentBundle(), makeStudentBundle({ siswa: { id: 'SIS-2', nama_lengkap: 'Budi' } })],
				activeSheet: 'nilai',
				semester: 2,
				tahunAjaran: '2026/2027',
			});
			expect(batch).toBe('Lembar_Nilai_ERapor_Kelas_VII_A_Semester_2_2026-2027.pdf');
		});
	});

	describe('selectPdfGradeFitStep', () => {
		it('membagikan sisa ruang kosong halaman hingga maks 2.95mm/padding sel (identik FitGradeSheet) dan mengecilkan font saat sangat padat', () => {
			const doc = createMockJsPdfDoc();
			const shortSubjects = Array.from({ length: 6 }, (_, i) => ({
				nama_mapel: `Mapel ${i + 1}`,
				capaian: 'Menunjukkan penguasaan yang baik dalam konsep dasar.',
			}));
			const shortFit = selectPdfGradeFitStep(doc, shortSubjects, 210);
			expect(shortFit.stepIndex).toBe(0);
			expect(shortFit.step.fs).toBe(9.5);
			expect(shortFit.padY).toBeGreaterThan(2.5);
			expect(shortFit.padY).toBeLessThanOrEqual(4.3);

			const mediumSubjects = Array.from({ length: 6 }, (_, i) => ({
				nama_mapel: `Mata Pelajaran ${i + 1}`,
				capaian:
					'Menunjukkan penguasaan yang sangat baik dalam menganalisis teks bacaan, menyusun argumen logis, serta menyelesaikan soal pemecahan masalah secara mandiri.\nPerlu peningkatan dalam mempresentasikan hasil proyek kelompok secara runtut.',
			}));
			const mediumFit = selectPdfGradeFitStep(doc, mediumSubjects, 210);
			expect(mediumFit.stepIndex).toBe(0);
			expect(mediumFit.padY).toBeGreaterThan(1.32);
			expect(mediumFit.padY).toBeLessThanOrEqual(4.3);

			const denseSubjects = Array.from({ length: 6 }, (_, i) => ({
				nama_mapel: `Mata Pelajaran Panjang Sekali ${i + 1}`,
				capaian: 'A '.repeat(350),
			}));
			const denseFit = selectPdfGradeFitStep(doc, denseSubjects, 145);
			expect(denseFit.stepIndex).toBeGreaterThan(0);
			expect(denseFit.step.fs).toBeLessThan(9.5);
		});
	});

	describe('renderRaporPdfDoc', () => {
		const sekolah = {
			nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
			alamat: 'Jl. Perintis Desa Kuala Gading',
			nama_kepsek: 'Mujib Kodar, S.Pd.I',
			nip_kepsek: '-',
		};

		it('merender 6 lembar 216mm x 300mm untuk 12 mapel pada mode semua (Cover, Sekolah, Biodata, Nilai 1, Nilai 2, Penutup)', () => {
			const doc = createMockJsPdfDoc();
			const count = renderRaporPdfDoc(doc, {
				bundles: [makeStudentBundle()],
				sekolah,
				semester: 1,
				semesterLabel: '1 (Ganjil)',
				tahunAjaran: '2026/2027',
				tempatRapor: 'Kuala Gading',
				tanggalRapor: '20 Desember 2026',
				activeSheet: 'semua',
			});

			expect(count).toBe(6);
			expect(doc.addPageCalls).toHaveLength(5);
			expect(doc.addPageCalls[0]).toEqual({ format: [216, 300], orientation: 'portrait' });
		});

		it('menampilkan judul LAPORAN HASIL BELAJAR (RAPOR) hanya 1 kali pada Lembar Nilai 1', () => {
			const doc = createMockJsPdfDoc();
			const count = renderRaporPdfDoc(doc, {
				bundles: [makeStudentBundle()],
				sekolah,
				semester: 1,
				activeSheet: 'nilai',
			});

			expect(count).toBe(2);
			expect(doc.addPageCalls).toHaveLength(1);
			const titleCalls = doc.textCalls.filter((c) => c.text === 'LAPORAN HASIL BELAJAR (RAPOR)');
			expect(titleCalls).toHaveLength(1);
		});

		it('merender blok Keputusan Pleno pada Semester 2 di lembar penutup', () => {
			const doc = createMockJsPdfDoc();
			const count = renderRaporPdfDoc(doc, {
				bundles: [
					makeStudentBundle({
						pleno_keputusan: { keputusan: 'Naik ke kelas VIII', catatan: 'Pertahankan prestasi' },
					}),
				],
				sekolah,
				semester: 2,
				semesterLabel: '2 (Genap)',
				activeSheet: 'ekskul',
			});

			expect(count).toBe(1);
			const texts = doc.textCalls.map((c) => c.text);
			expect(texts).toContain('KEPUTUSAN :');
			expect(texts.some((t) => t.includes('Naik ke kelas VIII'))).toBe(true);
		});

		it('meletakkan TTD Kepala Sekolah di lembar penutup tepat di bawah baris NIP Wali Kelas tanpa bertabrakan', () => {
			const doc = createMockJsPdfDoc();
			const count = renderRaporPdfDoc(doc, {
				bundles: [makeStudentBundle()],
				sekolah,
				semester: 1,
				activeSheet: 'ekskul',
			});

			expect(count).toBe(1);
			const waliNipCall = doc.textCalls.find((c) => c.text.includes('NIP. 198901012020121001'));
			const mengetahuiCalls = doc.textCalls.filter((c) => c.text === 'Mengetahui,');
			expect(waliNipCall).toBeDefined();
			expect(mengetahuiCalls).toHaveLength(2);
			const kepsekMengetahui = mengetahuiCalls[1];
			expect(kepsekMengetahui.y).toBeGreaterThan(waliNipCall.y);
		});

		it('meletakkan kotak Foto 3x4 dan TTD Kepsek di biodata tepat di bawah baris ke-17 tanpa mendorong ke y >= 224', () => {
			const doc = createMockJsPdfDoc();
			const count = renderRaporPdfDoc(doc, {
				bundles: [makeStudentBundle()],
				sekolah,
				semester: 1,
				activeSheet: 'biodata',
			});

			expect(count).toBe(1);
			const rectCall = doc.rect.mock.calls.find((c) => c[2] === 30 && c[3] === 40);
			expect(rectCall).toBeDefined();
			expect(rectCall[1]).toBeLessThan(200);
		});

		it('menampilkan nama peserta didik KAPITAL SEMUA di Cover dan Title Case di Identitas serta Header Nilai', () => {
			const doc = createMockJsPdfDoc();
			renderRaporPdfDoc(doc, {
				bundles: [makeStudentBundle({ siswa: { nama_lengkap: 'AHMAD FAUZAN BIN SALIM' } })],
				sekolah,
				semester: 1,
				semesterLabel: '1 (Ganjil)',
				tahunAjaran: '2026/2027',
				activeSheet: 'semua',
			});

			const texts = doc.textCalls.map((c) => c.text);
			expect(texts).toContain('AHMAD FAUZAN BIN SALIM');
			expect(texts).toContain('Ahmad Fauzan bin Salim');
		});

		it('memformat biodata PDF sesuai aturan: Sekolah Asal KAPITAL SEMUA dan field biodata lain Title Case', () => {
			const doc = createMockJsPdfDoc();
			renderRaporPdfDoc(doc, {
				bundles: [
					makeStudentBundle({
						siswa: {
							nama_lengkap: 'AHMAD FAUZAN BIN SALIM',
							tempat_lahir: 'INDRAGIRI HULU',
							tanggal_lahir: '2013-05-14',
							agama: 'ISLAM',
							status_dalam_keluarga: 'ANAK KANDUNG',
							alamat: 'JL. PERINTIS RT 02 RW 01 DS. KUALA GADING',
							sekolah_asal: 'sd negeri 01 kuala gading',
							diterima_di_kelas: 'vii.a',
							diterima_pada_tanggal: '2026-07-13',
							nama_ayah: 'H. ABDULLAH, S.PD.I',
							nama_ibu: 'SITI AMINAH',
							pekerjaan_ayah: 'PNS',
							pekerjaan_ibu: 'IBU RUMAH TANGGA',
							nama_wali: 'HASAN BIN ALI',
							pekerjaan_wali: 'WIRASWASTA',
						},
					}),
				],
				sekolah,
				semester: 1,
				tempatRapor: 'KUALA GADING',
				activeSheet: 'biodata',
			});

			const texts = doc.textCalls.map((c) => c.text);
			expect(texts).toContain('SD NEGERI 01 KUALA GADING');
			expect(texts).toContain('VII.A');
			expect(texts).toContain('Indragiri Hulu, 14 Mei 2013');
			expect(texts).toContain('Jl. Perintis RT 02 RW 01 Ds. Kuala Gading');
			expect(texts).toContain('H. Abdullah, S.Pd.I');
			expect(texts).toContain('Siti Aminah');
			expect(texts).toContain('PNS');
			expect(texts).toContain('Ibu Rumah Tangga');
			expect(texts).toContain('Hasan bin Ali');
			expect(texts).toContain('Wiraswasta');
			expect(texts).toContain('Kuala Gading, 13 Juli 2026');
		});

		it('mengecilkan font Lembar Penutup PDF secara bertahap ketika ekskul (termasuk KKA) + catatan + pleno padat', () => {
			const doc = createMockJsPdfDoc();
			const lightFit = selectPdfClosingFitStep(doc, makeStudentBundle(), 42, {
				semester: 1,
				autoFit: true,
			});
			expect(lightFit.stepIndex).toBe(0);
			expect(lightFit.step.fs).toBe(9.5);
			expect(lightFit.extraEkskulPadY).toBeGreaterThan(0);
			expect(lightFit.extraCatatanH).toBeGreaterThan(0);
			expect(lightFit.extraGapMm).toBeGreaterThan(0);

			const heavyBundle = makeStudentBundle({
				ekstrakurikuler: [
					{ nama_kegiatan: 'Pramuka', predikat: 'Sangat Baik', keterangan: 'Sangat aktif berpartisipasi dalam seluruh agenda latihan kepramukaan mingguan, penjelajahan alam, tali-temali, serta memimpin regu dengan disiplin tinggi.' },
					{ nama_kegiatan: 'Aswaja', predikat: 'Baik', keterangan: 'Aktif dan tertib mengikuti kegiatan keaswajaan, kajian kitab kuning dasar, serta pembiasaan amaliah keagamaan warga Nahdliyin secara istiqomah.' },
					{ nama_kegiatan: 'Khot', predikat: 'Sangat Baik', keterangan: 'Mampu menulis kaidah kaligrafi khat naskhi dan tulisan Arab dengan sangat rapi, proporsional, bersih, serta penuh ketekunan pada setiap tugas praktik.' },
					{ nama_kegiatan: 'Koding dan Kecerdasan Artifisial (KKA)', predikat: 'Sangat Baik', keterangan: 'Menunjukkan penguasaan sangat baik dalam berpikir komputasional, menyusun logika pemrograman dasar (koding), serta memahami prinsip dan etika pemanfaatan kecerdasan artifisial secara kreatif dan bertanggung jawab.' },
					{ nama_kegiatan: "Tahfidz Al-Qur'an", predikat: 'Baik', keterangan: 'Disiplin menambah ziyadah hafalan harian dan memutqinkan hafalan Al-Qur\'an secara tartil sesuai kaidah tajwid bersama pembimbing halaqah.' },
					{ nama_kegiatan: 'Hadrah & Seni Islami', predikat: 'Baik', keterangan: 'Terampil membawakan lantunan shalawat dan memainkan alat musik hadrah dengan kompak pada berbagai kegiatan hari besar Islam di pesantren.' },
					{ nama_kegiatan: 'Palang Merah Remaja (PMR)', predikat: 'Baik', keterangan: 'Cekatan, berempati tinggi, dan aktif dalam pelatihan pertolongan pertama dasar serta menjaga kebersihan lingkungan sekolah bersama tim UKS.' },
					{ nama_kegiatan: 'Futsal & Olahraga', predikat: 'Sangat Baik', keterangan: 'Memiliki sportivitas tinggi, fisik tangguh, disiplin latihan rutin sore hari, dan mampu membangun kerjasama tim yang solid saat pertandingan.' },
				],
				ketidakhadiran: {
					sakit: 1,
					izin: 1,
					tanpa_keterangan: 0,
					catatan_wali_kelas:
						'Ananda menunjukkan perkembangan akademik dan akhlak yang sangat konsisten sepanjang semester genap. Terus pertahankan semangat belajar, kedisiplinan dalam melaksanakan ibadah berjamaah, ketekunan mengikuti kegiatan ekstrakurikuler pesantren, serta kemampuan bekerja sama dengan teman di kelas maupun di asrama agar prestasi di jenjang berikutnya semakin meningkat.',
				},
				pleno_keputusan: {
					keputusan: 'Naik ke kelas VIII',
					catatan: 'Pertahankan prestasi akademik, kedisiplinan ibadah, dan keaktifan di kegiatan pesantren.',
				},
			});

			const heavyFit = selectPdfClosingFitStep(doc, heavyBundle, 42, {
				semester: 2,
				autoFit: true,
			});
			expect(heavyFit.stepIndex).toBeGreaterThan(0);
			expect(heavyFit.step.fs).toBeLessThan(9.5);
			expect(heavyFit.step.fs).toBeGreaterThanOrEqual(7.5);

			const pageCount = renderRaporPdfDoc(doc, {
				bundles: [heavyBundle],
				sekolah,
				semester: 2,
				activeSheet: 'ekskul',
			});
			expect(pageCount).toBe(1);
			expect(heavyFit.extraEkskulPadY).toBe(0);
			expect(heavyFit.extraCatatanH).toBe(0);

			// Kasus seperti screenshot: 4 ekskul (Pramuka kosong, Aswaja, Khot, KKA) + Catatan kosong Sem 1
			const screenshotCase = makeStudentBundle({
				ekstrakurikuler: [
					{ nama_kegiatan: 'Pramuka', predikat: '-', keterangan: '-' },
					{ nama_kegiatan: 'Aswaja', predikat: 'Sangat Baik', keterangan: 'Menunjukkan keaktifan dan pemahaman yang lebih dalam memahami Mabadi Khaira Ummah, Khittah NU, dan Amaliyah Shalat NU.' },
					{ nama_kegiatan: 'Khot', predikat: 'Baik', keterangan: 'Mampu menulis kaidah khot kaligrafi dengan baik, rapi, dan tekun.' },
					{ nama_kegiatan: 'Koding dan Kecerdasan Artifisial (KKA)', predikat: 'Baik', keterangan: 'Mampu menerapkan konsep berpikir komputasional, menulis langkah algoritmik dan koding sederhana dengan baik, serta memanfaatkan perangkat kecerdasan artifisial secara bijak dan efektif.' },
				],
				ketidakhadiran: { sakit: 3, izin: 3, tanpa_keterangan: 2, catatan_wali_kelas: '' },
			});
			const screenshotFit = selectPdfClosingFitStep(doc, screenshotCase, 42, {
				semester: 1,
				autoFit: true,
			});
			expect(screenshotFit.stepIndex).toBe(0);
			expect(screenshotFit.step.fs).toBe(9.5);
			expect(screenshotFit.extraEkskulPadY).toBeGreaterThan(1);
			expect(screenshotFit.extraCatatanH).toBeCloseTo(screenshotFit.extraEkskulPadY * 2, 1);

			// Kasus mepet (borderline): pas di 9.5pt dengan sisa ruang tipis — tidak boleh over-stretch
			const borderlineCase = makeStudentBundle({
				ekstrakurikuler: [
					{ nama_kegiatan: 'Pramuka', predikat: 'Sangat Baik', keterangan: 'Sangat aktif mengikuti kegiatan kepramukaan mingguan dan perkemahan regu dengan penuh tanggung jawab.' },
					{ nama_kegiatan: 'Aswaja', predikat: 'Baik', keterangan: 'Aktif mengikuti kegiatan keaswajaan dan amaliah keagamaan warga Nahdliyin secara tertib dan istiqomah.' },
					{ nama_kegiatan: 'Khot', predikat: 'Baik', keterangan: 'Mampu menulis kaidah khat kaligrafi naskhi dengan baik, rapi, bersih, dan tekun pada latihan rutin.' },
					{ nama_kegiatan: 'Koding dan Kecerdasan Artifisial (KKA)', predikat: 'Sangat Baik', keterangan: 'Menunjukkan penguasaan sangat baik dalam berpikir komputasional, menyusun logika pemrograman dasar (koding), serta memahami prinsip dan etika pemanfaatan kecerdasan artifisial secara kreatif dan bertanggung jawab.' },
					{ nama_kegiatan: "Tahfidz Al-Qur'an", predikat: 'Baik', keterangan: 'Disiplin menambah ziyadah hafalan harian dan memutqinkan hafalan secara tartil bersama pembimbing.' },
					{ nama_kegiatan: 'Hadrah & Seni Islami', predikat: 'Baik', keterangan: 'Terampil membawakan lantunan shalawat dan memainkan alat musik hadrah dengan kompak bersama tim.' },
				],
				ketidakhadiran: {
					sakit: 1,
					izin: 0,
					tanpa_keterangan: 0,
					catatan_wali_kelas: 'Ananda menunjukkan perkembangan akademik serta kedisiplinan yang baik di kelas dan asrama.',
				},
				pleno_keputusan: { keputusan: 'Naik ke kelas VIII', catatan: '' },
			});
			const borderFit = selectPdfClosingFitStep(doc, borderlineCase, 42, {
				semester: 2,
				autoFit: true,
			});
			expect(borderFit.fits).toBe(true);
			expect(borderFit.extraEkskulPadY).toBeLessThanOrEqual(5.9);
			expect(borderFit.extraCatatanH).toBeLessThanOrEqual(20);
		});

		it('mendukung mode kompensasi A4 (210x297mm) dengan menggeser titik tengah ke 108mm untuk kertas fisik 216x300mm', () => {
			const doc = createMockJsPdfDoc();
			const count = renderRaporPdfDoc(doc, {
				bundles: [makeStudentBundle()],
				sekolah,
				semester: 1,
				semesterLabel: '1 (Ganjil)',
				tahunAjaran: '2026/2027',
				tempatRapor: 'Kuala Gading',
				tanggalRapor: '20 Desember 2026',
				activeSheet: 'semua',
				paperMode: 'a4_216',
			});

			expect(count).toBe(6);
			expect(doc.addPageCalls[0]).toEqual({ format: [210, 297], orientation: 'portrait' });

			const coverTitle = doc.textCalls.find((c) => c.text === 'RAPOR');
			expect(coverTitle?.x).toBe(108);
			expect(coverTitle?.y).toBe(27.5);

			const raporHeading = doc.textCalls.find((c) => c.text === 'LAPORAN HASIL BELAJAR (RAPOR)');
			expect(raporHeading?.x).toBe(108);
		});
	});
});
