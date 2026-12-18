import {
	compareStudentRankingFair,
	computeNextTpCode,
	computeSemesterAttendanceCounts,
	computeStudentAggregate,
	computeTotalAndAverage,
	fetchAllQueryRows,
	fetchInChunks,
	fetchOperationalStudentIdsForKelasPeriod,
	fetchOperationalStudentsForKelasPeriod,
	fetchPeriodKbmAndJadwal,
	fetchScopedRaporTp,
	fetchStudentsForKelasPeriod,
	persistKuantitatifGrades,
	resolveEffectiveKktpRows,
	resolveSemesterDateRange,
} from '@/lib/eraporServerUtils';

describe('eraporServerUtils', () => {
	describe('resolveSemesterDateRange', () => {
		it('menggunakan tanggal_mulai dan tanggal_selesai dari baris tahun_ajar jika tersedia', () => {
			expect(
				resolveSemesterDateRange('2026/2027', 1, {
					tanggal_mulai: '2026-07-13',
					tanggal_selesai: '2026-12-19',
				})
			).toEqual({
				startDate: '2026-07-13',
				endDate: '2026-12-19',
			});
		});

		it('fallback ke rentang Jul-Des untuk Sem 1 dan Jan-Jun untuk Sem 2 dari tahun_ajaran', () => {
			expect(resolveSemesterDateRange('2025/2026', 1, null)).toEqual({
				startDate: '2025-07-01',
				endDate: '2025-12-31',
			});
			expect(resolveSemesterDateRange('2025/2026', 2, null)).toEqual({
				startDate: '2026-01-01',
				endDate: '2026-06-30',
			});
		});
	});

	describe('computeSemesterAttendanceCounts', () => {
		it('menyeragamkan ejaan Alfa/Alpa/ALPHA/a dan mengabaikan hari ketika siswa hadir minimal 1 JP', () => {
			const siswaList = [{ id: 's1' }, { id: 's2' }];
			const mapelSessions = [
				{
					// Senin: s1 hadir 2 JP meski alpa 2 JP -> tetap Hadir (tidak dihitung Alpa!)
					// s2 status 'ALPHA' seluruh 4 JP -> dihitung 1 hari alfa
					tanggal: '2026-08-03',
					jam_ke: '1-2',
					mapel: 'Matematika',
					absensi_mapel_siswa: [
						{ siswa_id: 's1', status: 'Hadir' },
						{ siswa_id: 's2', status: 'ALPHA' },
					],
				},
				{
					tanggal: '2026-08-03',
					jam_ke: '3-4',
					mapel: 'IPA',
					absensi_mapel_siswa: [
						{ siswa_id: 's1', status: 'Alpa' },
						{ siswa_id: 's2', status: 'a' },
					],
				},
				{
					// Selasa: s1 sakit, s2 izin
					tanggal: '2026-08-04',
					jam_ke: '1-3',
					mapel: 'Bahasa Indonesia',
					absensi_mapel_siswa: [
						{ siswa_id: 's1', status: 'S' },
						{ siswa_id: 's2', status: 'Izin' },
					],
				},
			];

			const counts = computeSemesterAttendanceCounts({
				siswaList,
				mapelSessions,
				harianSessions: [],
			});

			expect(counts.s1).toEqual({
				sakit: 1,
				izin: 0,
				alfa: 0,
				tanpa_keterangan: 0,
			});
			expect(counts.s2).toEqual({
				sakit: 0,
				izin: 1,
				alfa: 1,
				tanpa_keterangan: 1,
			});
		});

		it('menggunakan absensi_harian sebagai fallback jika tanggal belum ada di absensi_mapel', () => {
			const counts = computeSemesterAttendanceCounts({
				siswaList: [{ id: 's1' }],
				mapelSessions: [],
				harianSessions: [
					{
						tanggal: '2026-08-10', // Senin
						absensi_harian_siswa: [{ siswa_id: 's1', status: 'Alfa' }],
					},
					{
						tanggal: '2026-08-14', // Jumat -> libur sekolah, diabaikan
						absensi_harian_siswa: [{ siswa_id: 's1', status: 'Alpa' }],
					},
				],
			});

			expect(counts.s1.alfa).toBe(1);
			expect(counts.s1.tanpa_keterangan).toBe(1);
		});
	});

	describe('computeNextTpCode', () => {
		it('menghindari duplikasi kode TP saat TP sebelumnya ada yang dihapus', () => {
			expect(computeNextTpCode([])).toBe('TP 1');
			expect(computeNextTpCode([{ kode_tp: 'TP 1' }, { kode_tp: 'TP 3' }])).toBe('TP 4');
			expect(computeNextTpCode([{ kode_tp: 'TP-5' }])).toBe('TP 6');
		});
	});

	describe('computeTotalAndAverage', () => {
		it('menghitung total dan rata-rata 2 desimal secara konsisten untuk Leger dan Juara', () => {
			expect(computeTotalAndAverage([80, 90, 86])).toEqual({
				totalNilai: 256,
				rataRata: 85.33,
				count: 3,
			});
			expect(computeTotalAndAverage([null, '', undefined])).toEqual({
				totalNilai: 0,
				rataRata: 0,
				count: 0,
			});
		});
	});

	describe('computeStudentAggregate & compareStudentRankingFair', () => {
		it('memprioritaskan siswa dengan mapel lengkap di atas siswa nilai parsial meski rata-rata sementara lebih tinggi', () => {
			const fullStudent = computeStudentAggregate([90, 90, 90, 90], { expectedCount: 4 });
			const partialStudent = computeStudentAggregate([98, null, null, null], { expectedCount: 4 });

			expect(fullStudent.isNilaiLengkap).toBe(true);
			expect(partialStudent.isNilaiLengkap).toBe(false);
			expect(partialStudent.rataRata).toBe(98);
			expect(partialStudent.rataRataRanking).toBe(24.5);

			const ranked = [
				{
					nama_lengkap: 'Parsial',
					rata_rata: partialStudent.rataRata,
					rata_rata_ranking: partialStudent.rataRataRanking,
					total_nilai: partialStudent.totalNilai,
					is_nilai_lengkap: partialStudent.isNilaiLengkap,
				},
				{
					nama_lengkap: 'Lengkap',
					rata_rata: fullStudent.rataRata,
					rata_rata_ranking: fullStudent.rataRataRanking,
					total_nilai: fullStudent.totalNilai,
					is_nilai_lengkap: fullStudent.isNilaiLengkap,
				},
			].sort(compareStudentRankingFair);

			expect(ranked.map((s) => s.nama_lengkap)).toEqual(['Lengkap', 'Parsial']);
		});

		it('menghitung rata_rata_ranking berbasis expectedCount untuk perbandingan kelas yang berbeda kelengkapannya', () => {
			const oneSubjectClass = computeStudentAggregate([96], { expectedCount: 12 });
			const tenSubjectClass = computeStudentAggregate(Array(10).fill(90), { expectedCount: 12 });

			expect(oneSubjectClass.rataRataRanking).toBe(8);
			expect(tenSubjectClass.rataRataRanking).toBe(75);
			expect(
				compareStudentRankingFair(
					{ nama_lengkap: 'A', ...tenSubjectClass, rata_rata: tenSubjectClass.rataRata, rata_rata_ranking: tenSubjectClass.rataRataRanking, total_nilai: tenSubjectClass.totalNilai, is_nilai_lengkap: tenSubjectClass.isNilaiLengkap },
					{ nama_lengkap: 'B', ...oneSubjectClass, rata_rata: oneSubjectClass.rataRata, rata_rata_ranking: oneSubjectClass.rataRataRanking, total_nilai: oneSubjectClass.totalNilai, is_nilai_lengkap: oneSubjectClass.isNilaiLengkap }
				)
			).toBeLessThan(0);
		});
	});

	describe('persistKuantitatifGrades', () => {
		it('menghapus nilai kuantitatif dan narasi ekskul siswa yang dikosongkan sekaligus meng-upsert siswa valid', async () => {
			const deletedTables = [];
			const upserts = [];
			const mockSupa = {
				from: jest.fn((table) => {
					if (table === 'mapel') {
						return {
							select: jest.fn().mockReturnThis(),
							eq: jest.fn().mockReturnThis(),
							maybeSingle: jest.fn().mockResolvedValue({
								data: { id: 'MP-KHOT', mapel: 'KHOT', nama_resmi: 'Khat / Kaligrafi', kelompok: 'Ekskul' },
							}),
						};
					}
					if (table === 'rapor_ekstrakurikuler') {
						return {
							select: jest.fn().mockReturnThis(),
							in: jest.fn().mockReturnThis(),
							eq: jest.fn((col) =>
								col === 'tahun_ajaran'
									? Promise.resolve({ data: [{ id: 'row-del', siswa_id: 's-empty', nama_ekskul: 'Khat / Kaligrafi' }] })
									: {
											eq: jest.fn().mockResolvedValue({
												data: [{ id: 'row-del', siswa_id: 's-empty', nama_ekskul: 'Khat / Kaligrafi' }],
											}),
									  }
							),
							delete: jest.fn(() => ({
								in: jest.fn((col, ids) => {
									deletedTables.push({ table, col, ids });
									return Promise.resolve({ error: null });
								}),
							})),
							insert: jest.fn().mockResolvedValue({ error: null }),
							update: jest.fn(() => ({ eq: jest.fn().mockResolvedValue({ error: null }) })),
						};
					}
					return {
						delete: jest.fn(() => ({
							eq: jest.fn().mockReturnThis(),
							in: jest.fn((col, ids) => {
								deletedTables.push({ table, col, ids });
								return Promise.resolve({ error: null });
							}),
						})),
						upsert: jest.fn((rows) => {
							upserts.push({ table, rows });
							return Promise.resolve({ error: null });
						}),
					};
				}),
			};

			const res = await persistKuantitatifGrades(mockSupa, {
				kelasId: 'k1',
				mapelId: 'MP-KHOT',
				semester: 1,
				tahunAjaran: '2026/2027',
				grades: [
					{ siswa_id: 's-empty', nilai_akhir: '', deskripsi: '' },
					{ siswa_id: 's-ok', nilai_akhir: 90, deskripsi: 'Tulisan khat rapi sekali' },
				],
			});

			expect(res).toEqual({ upsertedCount: 1, deletedCount: 1 });
			expect(deletedTables).toEqual([
				{ table: 'rapor_nilai_kuantitatif', col: 'siswa_id', ids: ['s-empty'] },
				{ table: 'rapor_nilai_kualitatif', col: 'siswa_id', ids: ['s-empty'] },
				{ table: 'rapor_ekstrakurikuler', col: 'id', ids: ['row-del'] },
			]);
			expect(upserts).toEqual([
				{
					table: 'rapor_nilai_kuantitatif',
					rows: [expect.objectContaining({ siswa_id: 's-ok', nilai_akhir: 90 })],
				},
				{
					table: 'rapor_nilai_kualitatif',
					rows: [expect.objectContaining({ siswa_id: 's-ok', deskripsi_tertinggi: 'Tulisan khat rapi sekali', deskripsi_terendah: '' })],
				},
			]);
		});
	});

	describe('fetchPeriodKbmAndJadwal & fetchStudentsForKelasPeriod', () => {
		it('guru_kbm dan jadwal selalu berlaku lintas semester per tahun_ajar (hanya dibatasi tahun_ajar)', async () => {
			const makeChain = (responder) => {
				const st = { filters: [] };
				const chain = {
					select: () => chain,
					eq: (col, val) => {
						st.filters.push([col, val]);
						return chain;
					},
					in: (col, val) => {
						st.filters.push([col, val]);
						return chain;
					},
					order: () => chain,
					limit: () => chain,
					maybeSingle: async () => responder(st),
					then: (resolve, reject) => Promise.resolve(responder(st)).then(resolve, reject),
				};
				return chain;
			};

			const kbmDbRows = [
				{ id_user: 'g1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 1 },
				{ id_user: 'g1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 2 },
				{ id_user: 'g1', kelas: 'VIII.A', mapel: 'IPA', tahun_ajar: '2027/2028', semester: 1 },
			];
			const jadwalDbRows = [
				{ id: 'j1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 1 },
				{ id: 'j2', kelas: 'VIII.A', mapel: 'IPA', tahun_ajar: '2027/2028', semester: 1 },
			];

			const mockDb = {
				from: jest.fn((table) =>
					makeChain((st) => {
						if (table === 'tahun_ajar') {
							return { data: { nama: '2026/2027', semester: 2 } };
						}
						const semFilter = st.filters.find(([c]) => c === 'semester')?.[1];
						const taFilter = st.filters.find(([c]) => c === 'tahun_ajar')?.[1];
						if (table === 'guru_kbm') {
							expect(semFilter).toBeUndefined();
							return {
								data: kbmDbRows.filter((r) => !taFilter || r.tahun_ajar === taFilter),
								error: null,
							};
						}
						if (table === 'jadwal') {
							expect(semFilter).toBeUndefined();
							return {
								data: jadwalDbRows.filter((r) => !taFilter || r.tahun_ajar === taFilter),
								error: null,
							};
						}
						return { data: [], error: null };
					})
				),
			};

			const res = await fetchPeriodKbmAndJadwal(mockDb, {
				tahunAjar: '2026/2027',
				semester: 2,
				selectFields: 'id_user, kelas, mapel, tahun_ajar, semester',
			});

			expect(res.kbmRows).toEqual([{ id_user: 'g1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 1 }]);
			expect(res.jadwalRows).toEqual([{ id: 'j1', kelas: 'VII.A', mapel: 'MTK', tahun_ajar: '2026/2027', semester: 1 }]);
			expect(res.tahunAjar).toBe('2026/2027');
		});

		it('merekonstruksi daftar siswa arsip dari tabel rapor saat tahun ajaran berbeda dari periode aktif', async () => {
			const siswaQueries = [];
			const makeChain = (table) => {
				const st = { table, eqs: [], ins: [] };
				const chain = {
					select: () => chain,
					eq: (c, v) => {
						st.eqs.push([c, v]);
						return chain;
					},
					in: (c, v) => {
						st.ins.push([c, v]);
						return chain;
					},
					order: () => chain,
					maybeSingle: async () => ({ data: { nama: '2027/2028', semester: 1 } }),
					then: (resolve, reject) => {
						let out = { data: [], error: null };
						if (table === 'rapor_nilai_kuantitatif') {
							out = { data: [{ siswa_id: 's-arch-1' }], error: null };
						} else if (table === 'siswa') {
							siswaQueries.push(st);
							out = { data: [{ id: 's-arch-1', nama_lengkap: 'Alumni VII.A' }], error: null };
						}
						return Promise.resolve(out).then(resolve, reject);
					},
				};
				return chain;
			};

			const mockDb = { from: jest.fn((t) => makeChain(t)) };
			const res = await fetchStudentsForKelasPeriod(mockDb, {
				kelasId: 'k-7a',
				kelasNama: 'VII.A',
				tahunAjaran: '2026/2027',
				semester: 2,
			});

			expect(res.isArchive).toBe(true);
			expect(res.data).toEqual([{ id: 's-arch-1', nama_lengkap: 'Alumni VII.A' }]);
			expect(siswaQueries[0].ins).toContainEqual(['id', ['s-arch-1']]);
		});
	});

	describe('fetchScopedRaporTp', () => {
		it('mengisolasi hasil rapor_tp ketat berdasarkan ownerUserId dan fallback jika kolom id_user belum ada', async () => {
			const queries = [];
			const rows = [
				{ id: 'tp-a1', mapel_id: 'MP-IPS', tingkat: 9, id_user: 'guru-a', deskripsi: 'TP A' },
				{ id: 'tp-b1', mapel_id: 'MP-IPS', tingkat: 9, id_user: 'guru-b', deskripsi: 'TP B' },
				{ id: 'tp-null', mapel_id: 'MP-IPS', tingkat: 9, id_user: null, deskripsi: 'TP Legacy' },
			];

			const makeDb = (missingIdUser = false) => ({
				from: jest.fn(() => {
					const st = { cols: '', eqs: [], ins: [] };
					const chain = {
						select: (cols) => {
							st.cols = cols;
							return chain;
						},
						eq: (c, v) => {
							st.eqs.push([c, v]);
							return chain;
						},
						in: (c, v) => {
							st.ins.push([c, v]);
							return chain;
						},
						order: () => chain,
						then: (resolve, reject) => {
							queries.push(st);
							if (missingIdUser && (st.cols.includes('id_user') || st.eqs.some(([c]) => c === 'id_user'))) {
								return Promise.resolve({
									data: null,
									error: { code: '42703', message: 'column rapor_tp.id_user does not exist' },
								}).then(resolve, reject);
							}
							let out = [...rows];
							st.eqs.forEach(([c, v]) => {
								out = out.filter((r) => r[c] === v);
							});
							return Promise.resolve({ data: out, error: null }).then(resolve, reject);
						},
					};
					return chain;
				}),
			});

			const scopedB = await fetchScopedRaporTp(makeDb(false), {
				selectCols: 'id, deskripsi, id_user',
				fallbackSelectCols: 'id, deskripsi',
				mapelId: 'MP-IPS',
				tingkat: 9,
				ownerUserId: 'guru-b',
			});
			expect(scopedB.error).toBeNull();
			expect(scopedB.usedMissingIdUserFallback).toBe(false);
			expect(scopedB.data.map((r) => r.id)).toEqual(['tp-b1']);

			const allAdmin = await fetchScopedRaporTp(makeDb(false), {
				selectCols: 'id, deskripsi, id_user',
				mapelId: 'MP-IPS',
				tingkat: 9,
				ownerUserId: null,
			});
			expect(allAdmin.data.map((r) => r.id)).toEqual(['tp-a1', 'tp-b1', 'tp-null']);

			const fallbackRes = await fetchScopedRaporTp(makeDb(true), {
				selectCols: 'id, deskripsi, id_user',
				fallbackSelectCols: 'id, deskripsi',
				mapelId: 'MP-IPS',
				tingkat: 9,
				ownerUserId: 'guru-b',
			});
			expect(fallbackRes.usedMissingIdUserFallback).toBe(true);
			expect(fallbackRes.data).toHaveLength(3);
			expect(queries[queries.length - 1].cols).toBe('id, deskripsi');
		});
	});

	describe('fetchAllQueryRows & fetchInChunks', () => {
		it('mengambil seluruh halaman ketika total baris melebihi batas 1000 baris PostgREST', async () => {
			const totalRows = 2350;
			const dataset = Array.from({ length: totalRows }, (_, i) => ({ id: i + 1 }));
			const rangesRequested = [];

			const buildQuery = () => ({
				range: jest.fn(async (from, to) => {
					rangesRequested.push([from, to]);
					return { data: dataset.slice(from, to + 1), error: null };
				}),
			});

			const res = await fetchAllQueryRows(buildQuery);
			expect(res.error).toBeNull();
			expect(res.data).toHaveLength(totalRows);
			expect(rangesRequested).toEqual([
				[0, 999],
				[1000, 1999],
				[2000, 2999],
			]);
		});

		it('memecah query .in() via fetchInChunks untuk menghindari batas ukuran chunk', async () => {
			const ids = Array.from({ length: 450 }, (_, i) => `S-${i + 1}`);
			const chunksSeen = [];

			const res = await fetchInChunks(
				(chunk) => {
					chunksSeen.push(chunk.length);
					return {
						range: jest.fn(async (from, to) => ({
							data: chunk.map((id) => ({ id })).slice(from, to + 1),
							error: null,
						})),
					};
				},
				ids,
				{ chunkSize: 200 }
			);

			expect(res.error).toBeNull();
			expect(res.data).toHaveLength(450);
			expect(chunksSeen).toEqual([200, 200, 50]);
		});
	});

	describe('resolveEffectiveKktpRows', () => {
		it('mewarisi KKTP dari semester dan tahun ajar sebelumnya bila periode aktif belum diset, serta memprioritaskan override periode berjalan', () => {
			const rows = [
				{ id: 1, mapel_id: 'MP-MTK', tingkat_kelas: 'VII', nilai_kktp: 72, tahun_ajar_id: '2025/2026', semester: 1, updated_at: '2025-07-15T00:00:00Z' },
				{ id: 2, mapel_id: 'MP-MTK', tingkat_kelas: 'VII', nilai_kktp: 78, tahun_ajar_id: '2026/2027', semester: 1, updated_at: '2026-07-15T00:00:00Z' },
				{ id: 3, mapel_id: 'MP-IPA', tingkat_kelas: '7', nilai_kktp: 76, tahun_ajar_id: '2025/2026', semester: 2, updated_at: '2026-01-10T00:00:00Z' },
				{ id: 4, mapel_id: 'MP-IPA', tingkat_kelas: 'VII', nilai_kktp: 80, tahun_ajar_id: '2027/2028', semester: 2, updated_at: '2028-01-10T00:00:00Z' },
			];

			// Di Sem 2 TA 2026/2027 (belum ada entri khusus Sem 2): MTK mewarisi Sem 1 TA 2026/2027 (78), IPA mewarisi data terbaru (80 / atau TA sebelumnya)
			const sem2 = resolveEffectiveKktpRows(rows, { tahunAjar: '2026/2027', semester: 2 });
			const mtkSem2 = sem2.find((r) => r.mapel_id === 'MP-MTK');
			expect(mtkSem2.nilai_kktp).toBe(78);

			// Di Sem 1 TA 2027/2028: MTK mewarisi TA 2026/2027 (78), IPA punya entry TA 2027/2028 Sem 2 (80)
			const taBaru = resolveEffectiveKktpRows(rows, { tahunAjar: '2027/2028', semester: 1 });
			expect(taBaru.find((r) => r.mapel_id === 'MP-MTK').nilai_kktp).toBe(78);
			expect(taBaru.find((r) => r.mapel_id === 'MP-IPA').nilai_kktp).toBe(80);
		});
	});

	describe('fetchOperationalStudentIdsForKelasPeriod & fetchOperationalStudentsForKelasPeriod', () => {
		const buildChain = (responder) => {
			const st = { filters: [], orderCols: [] };
			const chain = {
				select: (cols) => {
					st.cols = cols;
					return chain;
				},
				eq: (col, val) => {
					st.filters.push(['eq', col, val]);
					return chain;
				},
				ilike: (col, val) => {
					st.filters.push(['ilike', col, val]);
					return chain;
				},
				in: (col, val) => {
					st.filters.push(['in', col, val]);
					return chain;
				},
				order: (col) => {
					st.orderCols.push(col);
					return chain;
				},
				range: async () => responder(st),
				maybeSingle: async () => responder(st),
				then: (resolve, reject) => Promise.resolve(responder(st)).then(resolve, reject),
			};
			return chain;
		};

		it('merekonstruksi siswa historis dari aktivitas tugas, absensi, dan rapor saat melihat tahun ajaran arsip', async () => {
			const mockDb = {
				from: jest.fn((table) =>
					buildChain((st) => {
						if (table === 'tahun_ajar') {
							return { data: { nama: '2026/2027', semester: 1 }, error: null };
						}
						if (table === 'kelas') {
							return { data: { id: 'KLS-7A' }, error: null };
						}
						if (table === 'nilai_tugas') {
							return { data: [{ tugas_id: 'TUG-OLD-1' }], error: null };
						}
						if (table === 'nilai_siswa') {
							return { data: [{ siswa_id: 'S-PROMOTED' }], error: null };
						}
						if (table === 'absensi_mapel') {
							return { data: [{ sesi_id: 'SM-OLD-1' }], error: null };
						}
						if (table === 'absensi_mapel_siswa') {
							return { data: [{ siswa_id: 'S-ALUMNI' }], error: null };
						}
						if (table === 'absensi_harian') {
							return { data: [], error: null };
						}
						if (table === 'rapor_nilai_kuantitatif' || table === 'rapor_ketidakhadiran') {
							return { data: [], error: null };
						}
						if (table === 'siswa') {
							const inFilter = st.filters.find(([op, c]) => op === 'in' && c === 'id')?.[2];
							const allSiswa = [
								{ id: 'S-PROMOTED', nis: '1001', nama_lengkap: 'Ahmad Naik Kelas', kelas: 'VIII A', status: 'Aktif' },
								{ id: 'S-ALUMNI', nis: '1002', nama_lengkap: 'Budi Lulusan', kelas: 'Lulus', status: 'Lulus' },
								{ id: 'S-NEW', nis: '2001', nama_lengkap: 'Siswa Baru 7A', kelas: 'VII A', status: 'Aktif' },
							];
							if (inFilter) {
								return { data: allSiswa.filter((s) => inFilter.includes(s.id)), error: null };
							}
							return { data: allSiswa.filter((s) => s.kelas === 'VII A' && s.status === 'Aktif'), error: null };
						}
						return { data: [], error: null };
					})
				),
			};

			const idInfo = await fetchOperationalStudentIdsForKelasPeriod(mockDb, {
				kelasNama: 'VII A',
				tahunAjar: '2025/2026',
			});
			expect(idInfo.isArchive).toBe(true);
			expect(idInfo.studentIds.sort()).toEqual(['S-ALUMNI', 'S-PROMOTED']);

			const archiveRes = await fetchOperationalStudentsForKelasPeriod(mockDb, {
				kelasNama: 'VII A',
				tahunAjar: '2025/2026',
			});
			expect(archiveRes.isArchive).toBe(true);
			expect(archiveRes.data.map((s) => s.id).sort()).toEqual(['S-ALUMNI', 'S-PROMOTED']);

			const activeRes = await fetchOperationalStudentsForKelasPeriod(mockDb, {
				kelasNama: 'VII A',
				tahunAjar: '2026/2027',
			});
			expect(activeRes.isArchive).toBe(false);
			expect(activeRes.data.map((s) => s.id)).toEqual(['S-NEW']);
		});
	});
});
