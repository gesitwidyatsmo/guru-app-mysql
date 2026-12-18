/**
 * Helper utilitas untuk modul Tutorial Penggunaan Aplikasi.
 * Mendukung konversi link Google Drive (share/view/open/preview) menjadi URL embed `/preview`
 * agar video dapat diputar langsung di dalam aplikasi tanpa membebani Supabase Egress.
 */

export const TUTORIAL_CATEGORIES = [
	'Umum',
	'Absensi',
	'Jurnal KBM',
	'Penilaian & Rapor',
	'Wali Kelas',
	'Kurikulum & Admin',
];

export const TUTORIAL_TARGET_ROLES = [
	'Semua',
	'Guru',
	'Wali Kelas',
	'Admin',
	'Kurikulum',
];

export const TUTORIAL_TEMPLATES = [
	{
		id: 'penilaian-sas',
		nama: 'Input Penilaian (Formatif, Sumatif, SAS)',
		badge: 'Guru Mapel',
		kategori: 'Penilaian & Rapor',
		target_role: 'Guru',
		judul: 'Cara Input Penilaian (Formatif, Sumatif, & SAS)',
		deskripsi:
			'Panduan lengkap menginput nilai harian (Formatif), ulangan bab/STS (Sumatif), hingga nilai SAS melalui menu Penilaian.',
		langkah: [
			{
				judul: 'Buka Menu Penilaian',
				deskripsi: 'Login ke Guru App, lalu di halaman Beranda klik menu "Penilaian".',
			},
			{
				judul: 'Pilih Kelas & Mata Pelajaran',
				deskripsi:
					'Pada bagian atas halaman, pilih Kelas dan Mata Pelajaran yang Anda ampu.',
			},
			{
				judul: 'Pastikan Posisi di "Tugas Baru"',
				deskripsi:
					'Di panel Daftar Tugas sebelah kiri, pilih "Tugas Baru" untuk membuat penilaian baru (atau klik tugas lama jika ingin mengedit nilai sebelumnya).',
			},
			{
				judul: 'Pilih Metode Input Nilai',
				deskripsi:
					'Pilih "Nilai Langsung (0 - 100)" jika memasukkan nilai jadi, atau "Hitung dari Jumlah Benar" jika ingin konversi otomatis dari jumlah soal benar (atur Total Soal, Skala Target, dan Pembulatan).',
			},
			{
				judul: 'Isi Detail & Pilih Tipe Penilaian',
				deskripsi:
					'Isi Judul Tugas/Materi, lalu pilih Tipe: Formatif (tugas/harian), Sumatif (ulangan/STS), atau SAS (Sumatif Akhir Semester), serta tentukan Tanggal.',
			},
			{
				judul: 'Masukkan Nilai Siswa pada Tabel',
				deskripsi:
					'Isi angka nilai atau jumlah benar pada setiap baris siswa. Manfaatkan tombol bantu "Isi Semua Benar", "Isi Kosong = 0", atau "Kosongkan" bila diperlukan.',
			},
			{
				judul: 'Klik Simpan Semua Nilai',
				deskripsi:
					'Setelah seluruh nilai terisi, klik tombol "Simpan Semua Nilai" di bagian bawah lalu konfirmasi "Ya, Simpan".',
			},
		],
	},
	{
		id: 'erapor-guru-mapel',
		nama: 'Alur E-Rapor Guru Mapel',
		badge: 'E-Rapor',
		kategori: 'Penilaian & Rapor',
		target_role: 'Guru',
		judul: 'Alur Pengolahan E-Rapor untuk Guru Mata Pelajaran',
		deskripsi:
			'Urutan pengerjaan rapor untuk Guru Mapel mulai dari tarik rekap nilai, menyusun TP, hingga mengisi nilai kuantitatif dan kualitatif.',
		langkah: [
			{
				judul: 'Lengkapi Nilai di Menu Penilaian',
				deskripsi:
					'Pastikan nilai Formatif, Sumatif, dan SAS sudah diinput lengkap pada menu Penilaian.',
			},
			{
				judul: 'Rekap & Konversi Nilai (E-Rapor → Rekap Nilai)',
				deskripsi:
					'Buka menu E-Rapor → Rekap Nilai, tarik data dari menu Penilaian, atur bobot/konversi jika perlu, lalu simpan ke nilai akhir.',
			},
			{
				judul: 'Susun Tujuan Pembelajaran (E-Rapor → Tujuan Pembelajaran)',
				deskripsi:
					'Input daftar butir Tujuan Pembelajaran (TP) sesuai mata pelajaran dan tingkat kelas yang diajar.',
			},
			{
				judul: 'Cek Nilai Kuantitatif (E-Rapor → Nilai Kuantitatif)',
				deskripsi:
					'Periksa kembali atau input angka nilai akhir rapor (0–100) untuk setiap siswa, lalu simpan.',
			},
			{
				judul: 'Isi Nilai Kualitatif (E-Rapor → Nilai Kualitatif)',
				deskripsi:
					'Pilih tingkat ketercapaian tiap TP (skala 1–4) per siswa agar deskripsi capaian kompetensi rapor otomatis terbentuk.',
			},
		],
	},
	{
		id: 'erapor-wali-kelas',
		nama: 'Alur E-Rapor Wali Kelas',
		badge: 'Wali Kelas',
		kategori: 'Wali Kelas',
		target_role: 'Wali Kelas',
		judul: 'Panduan Wali Kelas: Cek Biodata hingga Cetak Rapor',
		deskripsi:
			'Langkah kerja Wali Kelas mulai dari memverifikasi biodata siswa, mengisi presensi semester, ekskul, cek leger, sampai mencetak rapor.',
		langkah: [
			{
				judul: 'Cek & Lengkapi Biodata Siswa',
				deskripsi:
					'Buka Hub Wali Kelas → CRUD Biodata Siswa. Pastikan nama lengkap, NIS/NISN, TTL, data orang tua/wali, serta kelas dan tanggal diterima sudah benar.',
			},
			{
				judul: 'Presensi Semester & Catatan Wali',
				deskripsi:
					'Buka E-Rapor → Presensi Semester. Tarik rekap Sakit/Izin/Alfa otomatis (atau sesuaikan manual) dan isi Catatan Wali Kelas.',
			},
			{
				judul: 'Lengkapi Ekstrakurikuler',
				deskripsi:
					'Buka E-Rapor → Ekstrakurikuler untuk mengecek dan melengkapi kegiatan ekskul (seperti Pramuka, dll.) beserta predikat dan keterangannya.',
			},
			{
				judul: 'Pantau Leger Nilai & Juara',
				deskripsi:
					'Buka E-Rapor → Leger Nilai untuk memastikan semua Guru Mapel sudah melengkapi nilainya, serta cek menu Juara & Piagam.',
			},
			{
				judul: 'Pratinjau & Cetak Rapor',
				deskripsi:
					'Buka E-Rapor → Cetak Rapor untuk memeriksa seluruh lembar (Cover, Identitas, Biodata, Nilai, hingga Tanda Tangan) lalu cetak atau simpan PDF.',
			},
		],
	},
	{
		id: 'absensi-jurnal',
		nama: 'Absensi Mapel & Jurnal KBM',
		badge: 'KBM Harian',
		kategori: 'Absensi',
		target_role: 'Guru',
		judul: 'Cara Mengisi Absensi Mapel & Jurnal Mengajar (KBM)',
		deskripsi:
			'Panduan harian guru saat memulai jam pelajaran untuk mencatat kehadiran siswa dan mengisi jurnal mengajar.',
		langkah: [
			{
				judul: 'Buka Menu Absensi dari Beranda atau Jadwal',
				deskripsi:
					'Login ke aplikasi lalu pilih jadwal mengajar hari ini atau klik menu Absensi.',
			},
			{
				judul: 'Pilih Kelas, Mapel, dan Status Kehadiran',
				deskripsi:
					'Semua siswa otomatis ditandai Hadir (H). Ubah hanya siswa yang Sakit (S), Izin (I), atau Alfa (A), lalu klik Simpan Presensi.',
			},
			{
				judul: 'Lanjutkan Mengisi Jurnal Mengajar',
				deskripsi:
					'Buka menu Jurnal, pilih kelas dan jam mengajar sesuai jadwal, tuliskan materi pokok yang diajarkan, lalu klik Simpan Jurnal.',
			},
		],
	},
	{
		id: 'kerangka-umum',
		nama: 'Kerangka Umum 4 Langkah',
		badge: 'Kosong Siap Edit',
		kategori: 'Umum',
		target_role: 'Semua',
		judul: 'Cara Menggunakan Menu [Nama Fitur]',
		deskripsi: 'Panduan singkat penggunaan menu [Nama Fitur] di Guru App.',
		langkah: [
			{
				judul: 'Buka Menu [Nama Menu]',
				deskripsi: 'Login ke aplikasi lalu klik menu [Nama Menu] pada halaman Beranda.',
			},
			{
				judul: 'Pilih Filter / Data Target',
				deskripsi: 'Tentukan pilihan kelas, mata pelajaran, atau tanggal yang sesuai.',
			},
			{
				judul: 'Isi atau Periksa Data',
				deskripsi: 'Lengkapi kolom isian yang tersedia dan pastikan tidak ada data yang terlewat.',
			},
			{
				judul: 'Simpan & Verifikasi',
				deskripsi: 'Klik tombol Simpan dan pastikan muncul notifikasi berhasil.',
			},
		],
	},
];

/**
 * Mencocokkan nilai template dengan daftar opsi yang tersedia (case-insensitive) agar tetap konsisten.
 * @param {string} preferred
 * @param {Array<string>} availableOptions
 * @param {string} fallback
 * @returns {string}
 */
function resolveMatchingOption(preferred, availableOptions = [], fallback = '') {
	const clean = String(preferred || '').trim();
	if (clean && Array.isArray(availableOptions)) {
		const matched = availableOptions.find(
			(opt) => String(opt || '').trim().toLowerCase() === clean.toLowerCase()
		);
		if (matched) return matched;
	}
	return clean || availableOptions[0] || fallback;
}

/**
 * Membangun state form tutorial dari template tanpa menghilangkan urutan, status publish, atau video yang sudah ada.
 * @param {object} template
 * @param {object} currentForm
 * @param {{ categories?: Array<string>, targetRoles?: Array<string> }} options
 * @returns {object}
 */
export function buildTutorialFormFromTemplate(
	template,
	currentForm = {},
	{ categories = TUTORIAL_CATEGORIES, targetRoles = TUTORIAL_TARGET_ROLES } = {}
) {
	if (!template || typeof template !== 'object') return currentForm;

	const steps = Array.isArray(template.langkah) && template.langkah.length > 0
		? template.langkah.map((step) => ({
				judul: String(step?.judul || '').trim(),
				deskripsi: String(step?.deskripsi || '').trim(),
		  }))
		: [{ judul: '', deskripsi: '' }];

	return {
		...currentForm,
		judul: String(template.judul || ''),
		kategori: resolveMatchingOption(template.kategori, categories, 'Umum'),
		target_role: resolveMatchingOption(template.target_role, targetRoles, 'Semua'),
		deskripsi: String(template.deskripsi || ''),
		langkah: steps,
	};
}

const LEADING_BULLET_REGEX = /^(?:(?:\d+\s*[.)\]])|(?:\d+\uFE0F?\u20E3)|[-*•▸►])\s*/u;

function stripLeadingBullet(text) {
	return String(text || '').trim().replace(LEADING_BULLET_REGEX, '').trim();
}

function splitTitleAndDescription(line) {
	const pipeIdx = line.indexOf('|');
	if (pipeIdx > 0) {
		const left = line.slice(0, pipeIdx).trim();
		const right = line.slice(pipeIdx + 1).trim();
		if (left) return { judul: left, deskripsi: right };
	}

	const colonIdx = line.indexOf(':');
	if (colonIdx > 0 && colonIdx <= 80) {
		const left = line.slice(0, colonIdx).trim();
		const right = line.slice(colonIdx + 1).trim();
		const isUrlPrefix = /^(?:https?|ftp)$/i.test(left);
		if (!isUrlPrefix && left && right) {
			return { judul: left, deskripsi: right };
		}
	}

	return null;
}

/**
 * Mengubah teks daftar langkah yang ditempel (copy-paste) menjadi array `{ judul, deskripsi }`.
 * Mendukung format:
 * - Satu baris per langkah (opsional pemisah `|` atau `:`), mis. `1. Buka Menu | Klik Penilaian`
 * - Multi-blok dipisahkan baris kosong (baris pertama = judul, baris berikutnya = deskripsi).
 * @param {string} rawText
 * @returns {Array<{ judul: string, deskripsi: string }>}
 */
export function parseBulkTutorialSteps(rawText) {
	const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
	if (!normalized) return [];

	const hasBlankLineSeparator = /\n\s*\n/.test(normalized);
	if (hasBlankLineSeparator) {
		const blocks = normalized
			.split(/\n\s*\n+/)
			.map((block) =>
				block
					.split('\n')
					.map((l) => l.trim())
					.filter(Boolean)
			)
			.filter((lines) => lines.length > 0);

		return blocks.map((lines) => {
			const firstClean = stripLeadingBullet(lines[0]);
			if (lines.length === 1) {
				const split = splitTitleAndDescription(firstClean);
				return split || { judul: firstClean, deskripsi: '' };
			}
			const restText = lines
				.slice(1)
				.map((l) => l.trim())
				.join('\n');
			return {
				judul: firstClean,
				deskripsi: restText,
			};
		});
	}

	return normalized
		.split('\n')
		.map((line) => stripLeadingBullet(line))
		.filter(Boolean)
		.map((cleanLine) => {
			const split = splitTitleAndDescription(cleanLine);
			return split || { judul: cleanLine, deskripsi: '' };
		});
}

function sortTutorialsForOrder(tutorials = []) {
	return [...tutorials].sort((a, b) => {
		const orderDiff = (Number(a?.urutan) || 0) - (Number(b?.urutan) || 0);
		if (orderDiff !== 0) return orderDiff;
		const timeA = a?.created_at ? new Date(a.created_at).getTime() : 0;
		const timeB = b?.created_at ? new Date(b.created_at).getTime() : 0;
		if (timeA !== timeB) return timeA - timeB;
		return String(a?.id || '').localeCompare(String(b?.id || ''));
	});
}

/**
 * Menormalkan ulang urutan seluruh tutorial menjadi 1..N dan hanya mengembalikan item yang berubah.
 * @param {Array<{ id: string|number, urutan?: number, created_at?: string }>} tutorials
 * @returns {Array<{ id: string|number, urutan: number }>}
 */
export function computeNormalizedTutorialOrder(tutorials = []) {
	const sorted = sortTutorialsForOrder(tutorials);
	const changedItems = [];
	sorted.forEach((item, idx) => {
		const nextUrutan = idx + 1;
		if (Number(item?.urutan) !== nextUrutan) {
			changedItems.push({ id: item.id, urutan: nextUrutan });
		}
	});
	return changedItems;
}

/**
 * Memindahkan posisi target tutorial ke `desiredUrutan` (1-based) dan menggeser tutorial lain
 * secara berurutan (1..N) sehingga tidak terjadi nomor urut ganda.
 * @param {Array<{ id: string|number, urutan?: number, created_at?: string }>} tutorials
 * @param {string|number} targetId
 * @param {number|string} desiredUrutan
 * @returns {{ finalTargetUrutan: number, changedItems: Array<{ id: string|number, urutan: number }> }}
 */
export function computeTutorialOrderUpdates(tutorials = [], targetId, desiredUrutan) {
	const sorted = sortTutorialsForOrder(tutorials);
	const targetItem = sorted.find((item) => String(item?.id) === String(targetId));
	if (!targetItem) {
		const fallback = Number.parseInt(desiredUrutan, 10);
		return {
			finalTargetUrutan: Number.isFinite(fallback) && fallback > 0 ? fallback : 1,
			changedItems: [],
		};
	}

	const others = sorted.filter((item) => String(item?.id) !== String(targetId));
	const parsed = Number.parseInt(desiredUrutan, 10);
	const clampedPos = Number.isFinite(parsed)
		? Math.max(1, Math.min(parsed, others.length + 1))
		: others.length + 1;

	const reordered = [...others];
	reordered.splice(clampedPos - 1, 0, targetItem);

	const changedItems = [];
	reordered.forEach((item, idx) => {
		const nextUrutan = idx + 1;
		if (Number(item?.urutan) !== nextUrutan) {
			changedItems.push({ id: item.id, urutan: nextUrutan });
		}
	});

	return {
		finalTargetUrutan: clampedPos,
		changedItems,
	};
}

/**
 * Membersihkan daftar opsi string (kategori / target peran): trim, hapus kosong & duplikat.
 * @param {Array} list
 * @param {Array<string>} fallback
 * @returns {Array<string>}
 */
export function sanitizeOptionList(list, fallback = []) {
	if (!Array.isArray(list)) return [...fallback];

	const seen = new Set();
	const result = [];
	for (const item of list) {
		const clean = String(item || '').trim();
		if (!clean) continue;
		const key = clean.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(clean);
	}

	return result.length > 0 ? result : [...fallback];
}

/**
 * Menggabungkan opsi tersimpan dengan nilai yang sedang dipakai agar nilai lama tidak hilang saat edit.
 * @param {Array<string>} configured
 * @param {string} currentValue
 * @returns {Array<string>}
 */
export function ensureOptionIncluded(configured = [], currentValue = '') {
	const base = sanitizeOptionList(configured, []);
	const cleanCurrent = String(currentValue || '').trim();
	if (!cleanCurrent) return base;

	const exists = base.some((item) => item.toLowerCase() === cleanCurrent.toLowerCase());
	return exists ? base : [...base, cleanCurrent];
}

/**
 * Mengekstrak Google Drive File ID dari berbagai format tautan Drive.
 * @param {string} rawUrl
 * @returns {string|null}
 */
export function extractGoogleDriveFileId(rawUrl) {
	const text = String(rawUrl || '').trim();
	if (!text) return null;

	// Format: https://drive.google.com/file/d/<ID>/view?... atau /preview atau /edit
	const filePathMatch = text.match(/drive\.google\.com\/(?:file\/d|open\?id=|uc\?export=[^&]+&id=)([a-zA-Z0-9_-]{10,})/i);
	if (filePathMatch?.[1]) return filePathMatch[1];

	// Format umum /d/<ID> pada domain google.com
	if (/google\.com/i.test(text)) {
		const pathMatch = text.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
		if (pathMatch?.[1]) return pathMatch[1];

		const queryMatch = text.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
		if (queryMatch?.[1]) return queryMatch[1];
	}

	return null;
}

/**
 * Mengekstrak YouTube Video ID jika pengguna menempelkan tautan YouTube sebagai alternatif.
 * @param {string} rawUrl
 * @returns {string|null}
 */
export function extractYouTubeVideoId(rawUrl) {
	const text = String(rawUrl || '').trim();
	if (!text) return null;

	const shortMatch = text.match(/(?:^|\/\/)(?:www\.)?youtu\.be\/([a-zA-Z0-9_-]{6,})/i);
	if (shortMatch?.[1]) return shortMatch[1];

	const watchMatch = text.match(
		/(?:youtube\.com|youtube-nocookie\.com)\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)([a-zA-Z0-9_-]{6,})/i
	);
	if (watchMatch?.[1]) return watchMatch[1];

	return null;
}

/**
 * Memformat durasi detik menjadi `MM:SS` atau `HH:MM:SS`.
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatVideoTime(totalSeconds) {
	const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
	const h = Math.floor(sec / 3600);
	const m = Math.floor((sec % 3600) / 60);
	const s = sec % 60;
	const pad = (n) => String(n).padStart(2, '0');
	return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Mengubah URL video mentah (Google Drive atau YouTube) menjadi informasi embed aman untuk iframe.
 * @param {string} rawUrl
 * @returns {{ provider: 'gdrive'|'youtube'|'none'|'invalid', fileId: string|null, embedUrl: string, openUrl: string, isValid: boolean }}
 */
export function getVideoEmbedInfo(rawUrl) {
	const trimmed = String(rawUrl || '').trim();
	if (!trimmed) {
		return { provider: 'none', fileId: null, embedUrl: '', openUrl: '', isValid: false };
	}

	const driveId = extractGoogleDriveFileId(trimmed);
	if (driveId) {
		return {
			provider: 'gdrive',
			fileId: driveId,
			embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
			openUrl: `https://drive.google.com/file/d/${driveId}/view?usp=sharing`,
			isValid: true,
		};
	}

	const ytId = extractYouTubeVideoId(trimmed);
	if (ytId) {
		return {
			provider: 'youtube',
			fileId: ytId,
			embedUrl: `https://www.youtube.com/embed/${ytId}?rel=0&modestbranding=1&playsinline=1&enablejsapi=1`,
			openUrl: `https://www.youtube.com/watch?v=${ytId}`,
			isValid: true,
		};
	}

	let safeOpenUrl = '';
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
			safeOpenUrl = parsed.toString();
		}
	} catch {
		safeOpenUrl = '';
	}

	return {
		provider: 'invalid',
		fileId: null,
		embedUrl: '',
		openUrl: safeOpenUrl,
		isValid: false,
	};
}

/**
 * Menormalkan array langkah tutorial menjadi bentuk seragam `{ judul, deskripsi }`.
 * @param {Array|string} rawLangkah
 * @returns {Array<{ judul: string, deskripsi: string }>}
 */
export function normalizeTutorialSteps(rawLangkah) {
	let list = rawLangkah;
	if (typeof list === 'string') {
		try {
			const parsed = JSON.parse(list);
			if (Array.isArray(parsed)) list = parsed;
		} catch {
			list = list
				.split('\n')
				.map((line) => line.trim())
				.filter(Boolean);
		}
	}

	if (!Array.isArray(list)) return [];

	return list
		.map((item) => {
			if (typeof item === 'string') {
				return { judul: '', deskripsi: item.trim() };
			}
			if (item && typeof item === 'object') {
				return {
					judul: String(item.judul || item.title || '').trim(),
					deskripsi: String(item.deskripsi || item.isi || item.description || '').trim(),
				};
			}
			return null;
		})
		.filter((step) => step && (step.judul || step.deskripsi));
}

/**
 * Menormalkan array pilihan video tutorial menjadi `{ judul, url, ...embedInfo }`.
 * @param {Array|string} rawVideos
 * @param {boolean} includeEmbedInfo
 */
export function normalizeTutorialVideos(rawVideos, includeEmbedInfo = false) {
	let list = rawVideos;
	if (typeof list === 'string') {
		try {
			const parsed = JSON.parse(list);
			list = Array.isArray(parsed) ? parsed : [];
		} catch {
			list = [];
		}
	}

	if (!Array.isArray(list)) return [];

	return list
		.map((item, idx) => {
			const url = typeof item === 'string' ? item.trim() : String(item?.url || '').trim();
			const judul =
				typeof item === 'object' && item !== null
					? String(item.judul || item.label || '').trim()
					: '';
			if (!url && !judul) return null;

			const base = {
				judul: judul || `Video Tutorial ${idx + 1}`,
				url,
			};

			return includeEmbedInfo ? { ...base, ...getVideoEmbedInfo(url) } : base;
		})
		.filter((v) => v && v.url);
}
