import { calculateStudentGradesList } from '@/lib/penilaianUtils';

describe('penilaianConversionGuard', () => {
	const assignments = {
		harian: [{ id: 't1', scores: [{ siswa_id: 's1', nilai: 80 }] }],
		sumatif: [],
		uas: [],
	};

	it('menjaga siswa tanpa nilai tugas tetap memiliki hasAnyScore=false dan finalConvert=0 meski konversi nhMin=75 aktif', () => {
		const res = calculateStudentGradesList({
			siswaList: [
				{ siswa_id: 's1', nama_lengkap: 'Siswa Aktif' },
				{ siswa_id: 's2', nama_lengkap: 'Siswa Pindahan Belum Ada Nilai' },
			],
			assignments,
			bobot: { harian: 100, sumatif: 0, uas: 0 },
			calcMethod: 'persentase',
			convertConfig: {
				useConversion: true,
				ncMin: 0,
				ncMax: 100,
				nhMin: 75,
				nhMax: 95,
			},
			countMissingAsZero: true,
		});

		const s1 = res.find((r) => r.siswa_id === 's1');
		const s2 = res.find((r) => r.siswa_id === 's2');

		expect(s1.hasAnyTask).toBe(true);
		expect(s1.hasAnyScore).toBe(true);
		expect(s1.finalOrig).toBe(80);
		expect(s1.finalConvert).toBe(91);

		expect(s2.hasAnyTask).toBe(true);
		expect(s2.hasAnyScore).toBe(false);
		expect(s2.finalOrig).toBe(0);
		expect(s2.finalConvert).toBe(0);
	});

	it('mengenali hasAnyTask=false jika belum ada tugas sama sekali di kelas tersebut', () => {
		const res = calculateStudentGradesList({
			siswaList: [{ siswa_id: 's1', nama_lengkap: 'Siswa A' }],
			assignments: { harian: [], sumatif: [], uas: [] },
			convertConfig: { useConversion: true, ncMin: 0, ncMax: 100, nhMin: 75, nhMax: 95 },
		});

		expect(res[0].hasAnyTask).toBe(false);
		expect(res[0].hasAnyScore).toBe(false);
		expect(res[0].finalConvert).toBe(0);
	});
});
