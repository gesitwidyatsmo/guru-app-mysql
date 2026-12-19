import {
	formatSlotsToJamKe,
	mergeConsecutiveJadwal,
	getJadwalHariIni,
	getAllMergedJadwal,
	matchOptionCaseInsensitive,
	findFilledJurnalForJadwal,
	findSavedAbsensiForJadwal,
	computeJadwalSummary,
	computeJadwalFingerprint,
} from '@/lib/jadwalUtils';

describe('Unit Test: jadwalUtils (Jadwal Mengajar & Penggabungan Sesi)', () => {
	describe('formatSlotsToJamKe', () => {
		it('mengubah array slot menjadi format rentang atau tunggal', () => {
			expect(formatSlotsToJamKe([1, 2])).toBe('1-2');
			expect(formatSlotsToJamKe([3])).toBe('3');
			expect(formatSlotsToJamKe([6, 4, 5])).toBe('4-6');
			expect(formatSlotsToJamKe([])).toBe('');
		});
	});

	describe('mergeConsecutiveJadwal', () => {
		it('menggabungkan jam berurutan untuk hari, kelas, dan mapel yang sama (misal Jam 1 + Jam 2 -> Jam 1-2)', () => {
			const raw = [
				{ id: '2', hari: 'Senin', jam_ke: '2', jam_mulai: '07:55', jam_selesai: '08:35', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
				{ id: '1', hari: 'Senin', jam_ke: '1', jam_mulai: '07:15', jam_selesai: '07:55', kelas: 'ix.a', mapel: 'Bahasa Indonesia' },
				{ id: '3', hari: 'Senin', jam_ke: '3-4', jam_mulai: '08:35', jam_selesai: '10:15', kelas: 'IX.B', mapel: 'Bahasa Indonesia' },
				{ id: '4', hari: 'Senin', jam_ke: '5', jam_mulai: '10:15', jam_selesai: '10:55', kelas: 'VIII.A', mapel: 'Bahasa Indonesia' },
			];

			const result = mergeConsecutiveJadwal(raw);
			expect(result).toHaveLength(3);
			expect(result[0]).toMatchObject({
				kelas: 'ix.a',
				mapel: 'Bahasa Indonesia',
				jam_ke: '1-2',
				jam_mulai: '07:15',
				jam_selesai: '08:35',
				sourceIds: ['1', '2'],
			});
			expect(result[1].jam_ke).toBe('3-4');
			expect(result[2].jam_ke).toBe('5');
		});

		it('tidak menggabungkan jam yang tidak berurutan walaupun kelas dan mapel sama di hari yang sama', () => {
			const raw = [
				{ id: '1', hari: 'Selasa', jam_ke: '1-2', jam_mulai: '07:15', jam_selesai: '08:35', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
				{ id: '2', hari: 'Selasa', jam_ke: '7-8', jam_mulai: '11:35', jam_selesai: '12:55', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
			];

			const result = mergeConsecutiveJadwal(raw);
			expect(result).toHaveLength(2);
			expect(result[0].jam_ke).toBe('1-2');
			expect(result[1].jam_ke).toBe('7-8');
		});
	});

	describe('getJadwalHariIni & getAllMergedJadwal', () => {
		it('menyaring jadwal sesuai hari pada tanggal target (toleran ejaan Jumat / Jum\'at dan Minggu / Ahad)', () => {
			const all = [
				{ id: 'a', hari: 'Jumat', jam_ke: '1', jam_mulai: '07:15', jam_selesai: '07:55', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
				{ id: 'b', hari: "Jum'at", jam_ke: '2', jam_mulai: '07:55', jam_selesai: '08:35', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
				{ id: 'c', hari: 'Ahad', jam_ke: '3-4', jam_mulai: '08:35', jam_selesai: '10:15', kelas: 'VII.B', mapel: 'Bahasa Indonesia' },
				{ id: 'd', hari: 'Senin', jam_ke: '1-2', jam_mulai: '07:15', jam_selesai: '08:35', kelas: 'VIII.A', mapel: 'Matematika' },
			];

			// 2026-12-18 adalah hari Jumat
			const fridayList = getJadwalHariIni(all, '2026-12-18');
			expect(fridayList).toHaveLength(1);
			expect(fridayList[0].jam_ke).toBe('1-2');
			expect(fridayList[0].kelas).toBe('IX.A');

			// 2026-12-20 adalah hari Minggu / Ahad
			const sundayList = getJadwalHariIni(all, '2026-12-20');
			expect(sundayList).toHaveLength(1);
			expect(sundayList[0].kelas).toBe('VII.B');

			expect(getAllMergedJadwal(all)).toHaveLength(3);
		});
	});

	describe('matchOptionCaseInsensitive', () => {
		it('mencocokkan opsi kelas/mapel secara case-insensitive', () => {
			const kelasOpts = [{ id: 1, nama_kelas: 'IX.A' }, { id: 2, nama_kelas: 'VIII.B' }];
			expect(matchOptionCaseInsensitive(kelasOpts, 'ix.a', ['kelas', 'nama_kelas'])).toBe('IX.A');
			expect(matchOptionCaseInsensitive(kelasOpts, 'VII.C', ['kelas', 'nama_kelas'])).toBe('VII.C');
		});
	});

	describe('findFilledJurnalForJadwal & findSavedAbsensiForJadwal', () => {
		it('mendeteksi jurnal & absensi yang sudah diisi untuk jadwal hari ini', () => {
			const jadwalItem = { kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_ke: '1-2' };
			const journals = [
				{ id: 'j1', tanggal: '2026-12-18', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_ke: '1-2' },
				{ id: 'j2', tanggal: '2026-12-17', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_ke: '3-4' },
			];
			const absensiSessions = [
				{ id: 's1', tanggal: '2026-12-18', kelas: 'ix.a', mapel: 'bahasa indonesia', jam_ke: '1', summary: { hadir: 28, sakit: 1, izin: 0, alfa: 0 } },
			];

			expect(findFilledJurnalForJadwal(jadwalItem, journals, '2026-12-18')?.id).toBe('j1');
			expect(findFilledJurnalForJadwal(jadwalItem, journals, '2026-12-19')).toBeNull();
			expect(findSavedAbsensiForJadwal(jadwalItem, absensiSessions, '2026-12-18')?.id).toBe('s1');
		});
	});

	describe('computeJadwalSummary & computeJadwalFingerprint', () => {
		it('menghitung total hari, total sesi, dan total JP mingguan dengan akurat', () => {
			const raw = [
				{ id: '1', hari: 'Senin', jam_ke: '1', jam_mulai: '07:15', jam_selesai: '07:55', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
				{ id: '2', hari: 'Senin', jam_ke: '2', jam_mulai: '07:55', jam_selesai: '08:35', kelas: 'IX.A', mapel: 'Bahasa Indonesia' },
				{ id: '3', hari: 'Selasa', jam_ke: '3-5', jam_mulai: '08:35', jam_selesai: '10:55', kelas: 'VIII.B', mapel: 'Bahasa Indonesia' },
			];
			const summary = computeJadwalSummary(raw);
			expect(summary.totalHari).toBe(2);
			expect(summary.totalSesi).toBe(2);
			expect(summary.totalJP).toBe(5);
		});

		it('menghasilkan fingerprint deterministik tidak bergantung urutan dan berubah jika jadwal berubah', () => {
			const listA = [
				{ hari: 'Senin', jam_ke: '1', kelas: 'IX.A', mapel: 'Bahasa Indonesia', jam_mulai: '07:15', jam_selesai: '07:55' },
				{ hari: 'Selasa', jam_ke: '2', kelas: 'IX.B', mapel: 'Bahasa Indonesia', jam_mulai: '07:55', jam_selesai: '08:35' },
			];
			const listB = [listA[1], listA[0]];
			const listChanged = [
				listA[0],
				{ hari: 'Selasa', jam_ke: '3', kelas: 'IX.B', mapel: 'Bahasa Indonesia', jam_mulai: '08:35', jam_selesai: '09:15' },
			];

			expect(computeJadwalFingerprint(listA)).toBe(computeJadwalFingerprint(listB));
			expect(computeJadwalFingerprint(listA)).not.toBe(computeJadwalFingerprint(listChanged));
			expect(computeJadwalFingerprint([])).toBe('empty');
		});
	});
});
