import {
	TUTORIAL_TEMPLATES,
	buildTutorialFormFromTemplate,
	computeNormalizedTutorialOrder,
	computeTutorialOrderUpdates,
	extractGoogleDriveFileId,
	extractYouTubeVideoId,
	formatVideoTime,
	getVideoEmbedInfo,
	normalizeTutorialSteps,
	normalizeTutorialVideos,
	parseBulkTutorialSteps,
	sanitizeOptionList,
	ensureOptionIncluded,
} from '../tutorialUtils';

describe('Unit Test: tutorialUtils', () => {
	describe('extractGoogleDriveFileId', () => {
		test('mengekstrak ID dari link share /view', () => {
			expect(
				extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=sharing')
			).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz12345');
		});

		test('mengekstrak ID dari link /preview dan /edit', () => {
			expect(
				extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/preview')
			).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz12345');
			expect(
				extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/edit')
			).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz12345');
		});

		test('mengekstrak ID dari format ?id= dan open?id=', () => {
			expect(
				extractGoogleDriveFileId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz12345')
			).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz12345');
			expect(
				extractGoogleDriveFileId('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz12345')
			).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz12345');
		});

		test('mengembalikan null untuk input kosong atau bukan Google Drive', () => {
			expect(extractGoogleDriveFileId('')).toBeNull();
			expect(extractGoogleDriveFileId('https://example.com/video.mp4')).toBeNull();
		});
	});

	describe('extractYouTubeVideoId', () => {
		test('mengekstrak ID dari link watch, youtu.be, shorts, live, dan nocookie', () => {
			expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
			expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=test')).toBe('dQw4w9WgXcQ');
			expect(extractYouTubeVideoId('https://www.youtube.com/shorts/AbCdEf12345')).toBe('AbCdEf12345');
			expect(extractYouTubeVideoId('https://www.youtube.com/live/ZyXwVu98765')).toBe('ZyXwVu98765');
			expect(extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		});
	});

	describe('formatVideoTime', () => {
		test('memformat detik ke MM:SS dan HH:MM:SS', () => {
			expect(formatVideoTime(0)).toBe('00:00');
			expect(formatVideoTime(75)).toBe('01:15');
			expect(formatVideoTime(3665)).toBe('1:01:05');
		});
	});

	describe('getVideoEmbedInfo', () => {
		test('mengonversi link Google Drive menjadi URL /preview yang valid', () => {
			const info = getVideoEmbedInfo('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=drive_link');
			expect(info.isValid).toBe(true);
			expect(info.provider).toBe('gdrive');
			expect(info.embedUrl).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/preview');
			expect(info.openUrl).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=sharing');
		});

		test('menandai URL tidak dikenali sebagai invalid tanpa embedUrl', () => {
			const info = getVideoEmbedInfo('https://example.com/file.mp4');
			expect(info.isValid).toBe(false);
			expect(info.provider).toBe('invalid');
			expect(info.embedUrl).toBe('');
		});
	});

	describe('normalizeTutorialSteps', () => {
		test('menormalkan array objek, string, maupun JSON string', () => {
			const fromObj = normalizeTutorialSteps([
				{ judul: 'Langkah 1', deskripsi: 'Buka menu' },
				{ judul: '', deskripsi: '' },
			]);
			expect(fromObj).toEqual([{ judul: 'Langkah 1', deskripsi: 'Buka menu' }]);

			const fromStr = normalizeTutorialSteps('Buka halaman\nKlik simpan');
			expect(fromStr).toEqual([
				{ judul: '', deskripsi: 'Buka halaman' },
				{ judul: '', deskripsi: 'Klik simpan' },
			]);
		});
	});

	describe('normalizeTutorialVideos', () => {
		test('menormalkan pilihan video dan memberi label default bila kosong', () => {
			const res = normalizeTutorialVideos([
				{ judul: 'Versi HP', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view' },
				{ judul: '', url: 'https://drive.google.com/open?id=9ZyXwVuTsRqPoNmLkJiHgFeDcBa54321' },
				{ judul: 'Kosong', url: '' },
			]);
			expect(res).toHaveLength(2);
			expect(res[0].judul).toBe('Versi HP');
			expect(res[1].judul).toBe('Video Tutorial 2');
		});
	});

	describe('sanitizeOptionList & ensureOptionIncluded', () => {
		test('membersihkan item kosong, spasi, dan duplikat case-insensitive', () => {
			expect(
				sanitizeOptionList([' Umum ', '', 'umum', 'Absensi', '  '], ['Fallback'])
			).toEqual(['Umum', 'Absensi']);
		});

		test('menggunakan fallback jika hasil kosong', () => {
			expect(sanitizeOptionList(['', '   '], ['Umum'])).toEqual(['Umum']);
		});

		test('memastikan nilai lama tetap muncul saat tidak ada di daftar konfigurasi', () => {
			expect(ensureOptionIncluded(['Umum', 'Absensi'], 'E-Rapor')).toEqual([
				'Umum',
				'Absensi',
				'E-Rapor',
			]);
			expect(ensureOptionIncluded(['Umum', 'Absensi'], 'absensi')).toEqual([
				'Umum',
				'Absensi',
			]);
		});
	});

	describe('TUTORIAL_TEMPLATES & buildTutorialFormFromTemplate', () => {
		test('menyediakan daftar template dengan langkah lengkap', () => {
			expect(TUTORIAL_TEMPLATES.length).toBeGreaterThanOrEqual(4);
			for (const tpl of TUTORIAL_TEMPLATES) {
				expect(tpl.id).toBeTruthy();
				expect(tpl.judul).toBeTruthy();
				expect(Array.isArray(tpl.langkah)).toBe(true);
				expect(tpl.langkah.length).toBeGreaterThan(0);
			}
		});

		test('menerapkan template ke form tanpa menghapus urutan, status publish, atau video yang ada', () => {
			const currentForm = {
				id: null,
				urutan: 7,
				is_published: false,
				videos: [{ judul: 'Video 1', url: 'https://youtu.be/dQw4w9WgXcQ' }],
			};
			const tpl = TUTORIAL_TEMPLATES.find((t) => t.id === 'penilaian-sas');
			const next = buildTutorialFormFromTemplate(tpl, currentForm, {
				categories: ['Umum', 'penilaian & rapor'],
				targetRoles: ['Semua', 'Guru'],
			});

			expect(next.judul).toBe(tpl.judul);
			expect(next.kategori).toBe('penilaian & rapor');
			expect(next.target_role).toBe('Guru');
			expect(next.urutan).toBe(7);
			expect(next.is_published).toBe(false);
			expect(next.videos).toEqual(currentForm.videos);
			expect(next.langkah).toHaveLength(tpl.langkah.length);
		});
	});

	describe('parseBulkTutorialSteps', () => {
		test('memparsing daftar bernomor dengan pemisah pipe (|) dan titik dua (:)', () => {
			const input = [
				'1. Buka Menu Penilaian | Klik menu Penilaian di Beranda',
				'2) Pilih Tipe: Pilih Formatif, Sumatif, atau SAS',
				'- Simpan Nilai | Klik tombol Simpan Semua Nilai',
			].join('\n');

			expect(parseBulkTutorialSteps(input)).toEqual([
				{ judul: 'Buka Menu Penilaian', deskripsi: 'Klik menu Penilaian di Beranda' },
				{ judul: 'Pilih Tipe', deskripsi: 'Pilih Formatif, Sumatif, atau SAS' },
				{ judul: 'Simpan Nilai', deskripsi: 'Klik tombol Simpan Semua Nilai' },
			]);
		});

		test('memparsing blok multi-baris yang dipisahkan baris kosong serta menjaga URL', () => {
			const input = [
				'1. Buka Tautan Aplikasi',
				'Akses https://example.com di browser',
				'Lalu login dengan akun guru.',
				'',
				'2. Pilih Metode Input',
				'Pilih Nilai Langsung atau Hitung dari Jumlah Benar.',
			].join('\n');

			expect(parseBulkTutorialSteps(input)).toEqual([
				{
					judul: 'Buka Tautan Aplikasi',
					deskripsi: 'Akses https://example.com di browser\nLalu login dengan akun guru.',
				},
				{
					judul: 'Pilih Metode Input',
					deskripsi: 'Pilih Nilai Langsung atau Hitung dari Jumlah Benar.',
				},
			]);
		});

		test('tidak memotong URL https:// sebagai pemisah judul', () => {
			expect(parseBulkTutorialSteps('1. https://drive.google.com/file/d/abc')).toEqual([
				{ judul: 'https://drive.google.com/file/d/abc', deskripsi: '' },
			]);
		});
	});

	describe('computeTutorialOrderUpdates & computeNormalizedTutorialOrder', () => {
		const sampleList = [
			{ id: 't1', urutan: 1, created_at: '2026-12-01T00:00:00Z' },
			{ id: 't2', urutan: 2, created_at: '2026-12-02T00:00:00Z' },
			{ id: 't3', urutan: 3, created_at: '2026-12-03T00:00:00Z' },
			{ id: 't4', urutan: 4, created_at: '2026-12-04T00:00:00Z' },
			{ id: 't5', urutan: 5, created_at: '2026-12-05T00:00:00Z' },
			{ id: 't6', urutan: 6, created_at: '2026-12-06T00:00:00Z' },
			{ id: 't7', urutan: 7, created_at: '2026-12-07T00:00:00Z' },
		];

		test('memindahkan no 7 ke no 4 dan menggeser no 4..6 menjadi 5..7 tanpa duplikat', () => {
			const result = computeTutorialOrderUpdates(sampleList, 't7', 4);
			expect(result.finalTargetUrutan).toBe(4);
			expect(result.changedItems).toEqual([
				{ id: 't7', urutan: 4 },
				{ id: 't4', urutan: 5 },
				{ id: 't5', urutan: 6 },
				{ id: 't6', urutan: 7 },
			]);
		});

		test('memindahkan no 2 ke no 5 dan menggeser no 3..5 menjadi 2..4', () => {
			const result = computeTutorialOrderUpdates(sampleList, 't2', 5);
			expect(result.finalTargetUrutan).toBe(5);
			expect(result.changedItems).toEqual([
				{ id: 't3', urutan: 2 },
				{ id: 't4', urutan: 3 },
				{ id: 't5', urutan: 4 },
				{ id: 't2', urutan: 5 },
			]);
		});

		test('menormalkan nomor ganda yang sudah terlanjur ada di database', () => {
			const duplicated = [
				{ id: 't1', urutan: 1, created_at: '2026-12-01T00:00:00Z' },
				{ id: 't4a', urutan: 4, created_at: '2026-12-04T00:00:00Z' },
				{ id: 't4b', urutan: 4, created_at: '2026-12-07T00:00:00Z' },
				{ id: 't5', urutan: 5, created_at: '2026-12-05T00:00:00Z' },
			];
			const result = computeTutorialOrderUpdates(duplicated, 't4b', 2);
			expect(result.finalTargetUrutan).toBe(2);
			expect(result.changedItems).toEqual([
				{ id: 't4b', urutan: 2 },
				{ id: 't4a', urutan: 3 },
				{ id: 't5', urutan: 4 },
			]);
		});

		test('membatasi nilai urutan di luar rentang (<= 0 atau > jumlah item)', () => {
			expect(computeTutorialOrderUpdates(sampleList, 't7', 0).finalTargetUrutan).toBe(1);
			expect(computeTutorialOrderUpdates(sampleList, 't1', 99).finalTargetUrutan).toBe(7);
		});

		test('computeNormalizedTutorialOrder merapikan celah urutan setelah penghapusan', () => {
			const withGap = [
				{ id: 't1', urutan: 1, created_at: '2026-12-01T00:00:00Z' },
				{ id: 't3', urutan: 3, created_at: '2026-12-03T00:00:00Z' },
				{ id: 't5', urutan: 5, created_at: '2026-12-05T00:00:00Z' },
			];
			expect(computeNormalizedTutorialOrder(withGap)).toEqual([
				{ id: 't3', urutan: 2 },
				{ id: 't5', urutan: 3 },
			]);
		});
	});
});
