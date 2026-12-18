import {
	getTodayDateString,
	syncServerClock,
	syncServerClockFromResponse,
	resetServerClockOffset,
	formatJournalDateBadge,
} from '@/lib/dateUtils';
import {
	isMeaningfulJurnalDraft,
	isDraftFromDifferentDate,
	evaluateSavedJurnalDraft,
} from '@/lib/jurnalDraftUtils';

describe('Unit Test: Sinkronisasi Tanggal Jurnal & Validasi Draft', () => {
	afterEach(() => {
		resetServerClockOffset();
		jest.restoreAllMocks();
	});

	describe('dateUtils: getTodayDateString & Server Clock Sync', () => {
		it('harus mengembalikan tanggal WIB (Asia/Jakarta) pada batas pergantian hari UTC vs WIB', () => {
			// 2026-11-29 18:30:00 UTC == 2026-11-30 01:30:00 WIB
			const earlyMorningWIB = new Date('2026-11-29T18:30:00.000Z');
			expect(getTodayDateString(earlyMorningWIB)).toBe('2026-11-30');
		});

		it('harus mengoreksi tanggal jika jam perangkat client tertinggal 1 hari dibanding server', () => {
			// Simulasi jam perangkat client masih 2026-11-29 10:00 WIB (03:00 UTC)
			const clientFakeNowMs = new Date('2026-11-29T03:00:00.000Z').getTime();
			jest.spyOn(Date, 'now').mockReturnValue(clientFakeNowMs);

			expect(getTodayDateString()).toBe('2026-11-29');

			// Server mengirim header waktu aktual: 2026-11-30 10:00 WIB (03:00 UTC)
			syncServerClockFromResponse({
				headers: {
					get: (name) => (name.toLowerCase() === 'x-server-time' ? '2026-11-30T03:00:00.000Z' : null),
				},
			});

			expect(getTodayDateString()).toBe('2026-11-30');
		});

		it('mengabaikan selisih jaringan kecil (<= 60 detik)', () => {
			const baseNowMs = new Date('2026-11-30T05:00:00.000Z').getTime();
			jest.spyOn(Date, 'now').mockReturnValue(baseNowMs);

			syncServerClock(new Date(baseNowMs + 15000).toISOString());
			expect(getTodayDateString()).toBe('2026-11-30');
		});

		it('formatJournalDateBadge harus menjaga tanggal YYYY-MM-DD tidak bergeser mundur', () => {
			const badge = formatJournalDateBadge('2026-11-30');
			expect(badge.day).toBe(30);
			expect(badge.monthShort).toBeTruthy();
		});
	});

	describe('jurnalDraftUtils: Penanganan Draft localStorage Lintas Hari', () => {
		it('harus menganggap draft yang hanya memiliki kelas/mapel default sebagai draft kosong', () => {
			expect(
				isMeaningfulJurnalDraft({
					tanggal: '2026-11-29',
					kelas: 'VII A',
					mapel: 'Matematika',
					materi: '',
					kegiatan: '',
					hambatan: '',
					solusi: '',
					jam_ke: '',
				})
			).toBe(false);
		});

		it('harus menganggap draft yang memiliki materi/kegiatan/jam_ke sebagai draft bermakna', () => {
			expect(
				isMeaningfulJurnalDraft({
					tanggal: '2026-11-29',
					materi: 'Aljabar Linear',
				})
			).toBe(true);
			expect(
				isMeaningfulJurnalDraft({
					tanggal: '2026-11-29',
					jam_ke: '1-2',
				})
			).toBe(true);
		});

		it('harus membuang draft kosong dari kemarin agar tidak mengunci tanggal lama', () => {
			const rawEmptyDraft = JSON.stringify({
				tanggal: '2026-11-29',
				kelas: 'VII A',
				mapel: 'Matematika',
				materi: '   ',
				kegiatan: '',
			});
			const result = evaluateSavedJurnalDraft(rawEmptyDraft, '2026-11-30');
			expect(result.status).toBe('empty_discarded');
			expect(result.draft).toBeNull();
		});

		it('harus mendeteksi status stale_date jika draft berisi ketikan berasal dari tanggal kemarin', () => {
			const rawOldDraft = JSON.stringify({
				tanggal: '2026-11-29',
				kelas: 'VII A',
				mapel: 'Matematika',
				materi: 'Persamaan Kuadrat',
			});
			expect(isDraftFromDifferentDate(JSON.parse(rawOldDraft), '2026-11-30')).toBe(true);

			const result = evaluateSavedJurnalDraft(rawOldDraft, '2026-11-30');
			expect(result.status).toBe('stale_date');
			expect(result.draft.tanggal).toBe('2026-11-29');
			expect(result.draft.materi).toBe('Persamaan Kuadrat');
		});

		it('harus mengembalikan status same_day jika draft berasal dari hari ini', () => {
			const rawTodayDraft = JSON.stringify({
				tanggal: '2026-11-30',
				kelas: 'VII A',
				mapel: 'Matematika',
				materi: 'Latihan Soal',
			});
			const result = evaluateSavedJurnalDraft(rawTodayDraft, '2026-11-30');
			expect(result.status).toBe('same_day');
			expect(result.draft.tanggal).toBe('2026-11-30');
		});

		it('harus menangani JSON rusak dengan aman sebagai empty_discarded', () => {
			const result = evaluateSavedJurnalDraft('{broken-json', '2026-11-30');
			expect(result.status).toBe('empty_discarded');
			expect(result.draft).toBeNull();
		});
	});
});
