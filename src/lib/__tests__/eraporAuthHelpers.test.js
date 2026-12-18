jest.mock('next/server', () => ({
	NextResponse: {
		json: (body, init = {}) => ({
			status: init.status || 200,
			body,
		}),
	},
}));

jest.mock('next/headers', () => ({
	cookies: jest.fn(async () => ({
		get: jest.fn(() => undefined),
		getAll: jest.fn(() => []),
	})),
}));

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: null,
}));

jest.mock('@/lib/sessionToken', () => ({
	SESSION_TOKEN_COOKIE: 'auth_session_token',
	verifySessionToken: jest.fn(async () => null),
}));

import {
	getWaliClassesForUser,
	matchesWaliNameStrict,
	requireERaporRole,
	requireERaporWriteAccess,
	requireSiswaClassWriteAccess,
	resolveWaliKelasName,
	verifyTeacherMapelKelasAccess,
	verifyWaliKelasAccess,
	verifyWaliKelasByNameAccess,
} from '@/lib/eraporAuth';

describe('eraporAuth helpers', () => {
	describe('matchesWaliNameStrict', () => {
		it('mencocokkan nama lengkap wali secara ketat dan menolak kecocokan substring parsial', () => {
			expect(matchesWaliNameStrict('Adi Putra', 'Adi')).toBe(false);
			expect(matchesWaliNameStrict('Adi Putra', 'Adi Putra')).toBe(true);
			expect(matchesWaliNameStrict('Ustadz Adi Hidayat, S.Pd', 'Ustadz Adi')).toBe(false);
			expect(matchesWaliNameStrict('Ustadz Adi, S.Pd', 'Ustadz Adi')).toBe(true);
			expect(matchesWaliNameStrict('Budi Santoso, Siti Aminah', 'Siti Aminah')).toBe(true);
			expect(matchesWaliNameStrict('Budi Santoso', 'budi santoso')).toBe(true);
		});
	});

	describe('requireERaporRole', () => {
		it('menolak sesi tanpa userId atau role dengan 401', () => {
			expect(requireERaporRole({ userId: null, role: null }).status).toBe(401);
		});

		it('menolak role yang tidak memiliki izin dengan 403', () => {
			expect(requireERaporRole({ userId: 'u1', role: 'Siswa' }).status).toBe(403);
			expect(requireERaporRole({ userId: 'u1', role: 'Guru' })).toBeNull();
			expect(requireERaporRole({ userId: 'u1', role: 'Kepala Sekolah' })).toBeNull();
		});
	});

	describe('requireERaporWriteAccess', () => {
		it('menolak operasi tulis untuk Kepala Sekolah (403) namun mengizinkan Guru dan Kurikulum', () => {
			expect(requireERaporWriteAccess({ userId: 'k1', role: 'Kepala Sekolah' }).status).toBe(403);
			expect(requireERaporWriteAccess({ userId: 'u1', role: 'Guru' })).toBeNull();
			expect(requireERaporWriteAccess({ userId: 'u2', role: 'Kurikulum' })).toBeNull();
		});
	});

	describe('verifyWaliKelasAccess', () => {
		it('mengizinkan role privileged untuk baca, tetapi menolak Kepala Sekolah saat forWrite=true', async () => {
			const mockSupa = { from: jest.fn() };
			await expect(
				verifyWaliKelasAccess(mockSupa, { userId: 'u1', role: 'Kurikulum', kelasId: 'k1' })
			).resolves.toBe(true);
			await expect(
				verifyWaliKelasAccess(mockSupa, { userId: 'k1', role: 'Kepala Sekolah', kelasId: 'k1' })
			).resolves.toBe(true);
			await expect(
				verifyWaliKelasAccess(mockSupa, { userId: 'k1', role: 'Kepala Sekolah', kelasId: 'k1', forWrite: true })
			).resolves.toBe(false);
			await expect(
				verifyWaliKelasAccess(mockSupa, { userId: 'u1', role: 'Kurikulum', kelasId: 'k1', forWrite: true })
			).resolves.toBe(true);
			expect(mockSupa.from).not.toHaveBeenCalled();
		});

		it('memvalidasi wali kelas via kolom id_wali_kelas atau wali_kelas strict match', async () => {
			const mockSupa = {
				from: jest.fn(() => ({
					select: jest.fn().mockReturnThis(),
					eq: jest.fn().mockReturnThis(),
					maybeSingle: jest.fn().mockResolvedValue({ data: null }),
				})),
			};

			await expect(
				verifyWaliKelasAccess(mockSupa, {
					userId: 'u-wali',
					role: 'Guru',
					userName: 'Adi',
					kelasId: 'k1',
					kelasRow: { id: 'k1', id_wali_kelas: 'other-id', wali_kelas: 'Adi Putra' },
				})
			).resolves.toBe(false);

			await expect(
				verifyWaliKelasAccess(mockSupa, {
					userId: 'u-wali',
					role: 'Guru',
					userName: 'Adi',
					kelasId: 'k1',
					kelasRow: { id: 'k1', id_wali_kelas: 'u-wali', wali_kelas: 'Adi Putra' },
				})
			).resolves.toBe(true);
		});
	});

	describe('verifyTeacherMapelKelasAccess', () => {
		it('memeriksa penugasan guru melalui guru_kbm atau jadwal', async () => {
			const makeChain = (rows) => ({
				select: jest.fn().mockReturnThis(),
				eq: jest.fn().mockReturnThis(),
				in: jest.fn().mockReturnThis(),
				limit: jest.fn().mockResolvedValue({ data: rows }),
			});

			const mockSupaDenied = {
				from: jest.fn(() => makeChain([])),
			};
			await expect(
				verifyTeacherMapelKelasAccess(mockSupaDenied, {
					userId: 'g1',
					role: 'Guru',
					kelasNama: 'VII A',
					mapelNames: ['Matematika'],
				})
			).resolves.toBe(false);

			const mockSupaAllowed = {
				from: jest.fn((tbl) => makeChain(tbl === 'guru_kbm' ? [{ id_kbm: 'kbm-1' }] : [])),
			};
			await expect(
				verifyTeacherMapelKelasAccess(mockSupaAllowed, {
					userId: 'g1',
					role: 'Guru',
					kelasNama: 'VII A',
					mapelNames: ['Matematika'],
				})
			).resolves.toBe(true);

			await expect(
				verifyTeacherMapelKelasAccess(mockSupaAllowed, {
					userId: 'w1',
					role: 'Wali Kelas',
					kelasNama: 'VII A',
					mapelNames: ['Matematika'],
				})
			).resolves.toBe(true);
		});
	});

	describe('verifyWaliKelasByNameAccess & requireSiswaClassWriteAccess', () => {
		const buildClassLookupSupa = (kelasRow) => ({
			from: jest.fn((tbl) => {
				if (tbl === 'kelas') {
					return {
						select: jest.fn().mockReturnThis(),
						ilike: jest.fn().mockReturnThis(),
						maybeSingle: jest.fn().mockResolvedValue({ data: kelasRow }),
					};
				}
				return {
					select: jest.fn().mockReturnThis(),
					eq: jest.fn().mockReturnThis(),
					maybeSingle: jest.fn().mockResolvedValue({ data: null }),
				};
			}),
		});

		it('mengizinkan role Wali Kelas & Guru pada rombel binaan sendiri dan menolak rombel lain', async () => {
			const supa = buildClassLookupSupa({ id: 'k1', nama_kelas: 'VII A', id_wali_kelas: 'u-wali', wali_kelas: 'Ust. Budi' });

			await expect(
				verifyWaliKelasByNameAccess(supa, {
					userId: 'u-wali',
					role: 'Wali Kelas',
					kelasNama: 'VII A',
					forWrite: true,
				})
			).resolves.toBe(true);

			await expect(
				verifyWaliKelasByNameAccess(supa, {
					userId: 'u-other',
					role: 'Wali Kelas',
					kelasNama: 'VII A',
					forWrite: true,
				})
			).resolves.toBe(false);
		});

		it('menegakkan 401/403 untuk role tidak berhak & Kepala Sekolah pada requireSiswaClassWriteAccess', async () => {
			const supa = buildClassLookupSupa({ id: 'k1', nama_kelas: 'VII A', id_wali_kelas: 'u-wali', wali_kelas: 'Ust. Budi' });

			const unauth = await requireSiswaClassWriteAccess(supa, { userId: null, role: null }, 'VII A');
			expect(unauth.status).toBe(401);

			const kepsek = await requireSiswaClassWriteAccess(supa, { userId: 'k1', role: 'Kepala Sekolah' }, 'VII A');
			expect(kepsek.status).toBe(403);

			const kesiswaanDenied = await requireSiswaClassWriteAccess(supa, { userId: 'ks1', role: 'Kesiswaan' }, 'VII A', { allowKesiswaan: false });
			expect(kesiswaanDenied.status).toBe(403);

			const kesiswaanAllowed = await requireSiswaClassWriteAccess(supa, { userId: 'ks1', role: 'Kesiswaan' }, 'VII A', { allowKesiswaan: true });
			expect(kesiswaanAllowed).toBeNull();

			const waliAllowed = await requireSiswaClassWriteAccess(supa, { userId: 'u-wali', role: 'Wali Kelas' }, 'VII A');
			expect(waliAllowed).toBeNull();

			const waliDenied = await requireSiswaClassWriteAccess(supa, { userId: 'u-lain', role: 'Guru' }, 'VII A');
			expect(waliDenied.status).toBe(403);
		});
	});

	describe('resolveWaliKelasName & getWaliClassesForUser', () => {
		it('memprioritaskan users.nama_lengkap dibanding cache teks kelas.wali_kelas yang basi', () => {
			expect(
				resolveWaliKelasName({
					id: 'KLS-1',
					id_wali_kelas: 'u-baru',
					wali_kelas: 'Guru Lama',
					users: { nama_lengkap: 'Guru Baru' },
				})
			).toBe('Guru Baru');
		});

		it('mengabaikan relasi wali_kelas / teks nama yang basi ketika kelas.id_wali_kelas sudah pindah ke guru lain', async () => {
			const makeChain = (rows) => {
				const chain = {
					select: jest.fn(() => chain),
					eq: jest.fn(() => chain),
					ilike: jest.fn(() => chain),
					maybeSingle: jest.fn(async () => ({ data: rows })),
					then: (resolve, reject) => Promise.resolve({ data: rows }).then(resolve, reject),
				};
				return chain;
			};

			const supaOldTeacher = {
				from: jest.fn((tbl) => {
					if (tbl === 'wali_kelas') {
						return makeChain([
							{
								id_kelas: 'KLS-1',
								kelas: {
									id: 'KLS-1',
									nama_kelas: 'VII A',
									id_wali_kelas: 'u-baru',
									wali_kelas: 'Guru Lama',
									users: { nama_lengkap: 'Guru Baru' },
								},
							},
						]);
					}
					if (tbl === 'kelas') {
						return {
							select: jest.fn(() => ({
								eq: jest.fn(async () => ({ data: [] })),
								ilike: jest.fn(async () => ({
									data: [
										{
											id: 'KLS-1',
											nama_kelas: 'VII A',
											id_wali_kelas: 'u-baru',
											wali_kelas: 'Guru Lama',
											users: { nama_lengkap: 'Guru Baru' },
										},
									],
								})),
							})),
						};
					}
					return makeChain(null);
				}),
			};

			const oldClasses = await getWaliClassesForUser(supaOldTeacher, {
				userId: 'u-lama',
				userName: 'Guru Lama',
			});
			expect(oldClasses).toEqual([]);

			const supaNewTeacher = {
				from: jest.fn((tbl) => {
					if (tbl === 'wali_kelas') return makeChain([]);
					if (tbl === 'kelas') {
						return {
							select: jest.fn(() => ({
								eq: jest.fn(async () => ({
									data: [
										{
											id: 'KLS-1',
											nama_kelas: 'VII A',
											id_wali_kelas: 'u-baru',
											wali_kelas: 'Guru Lama',
											users: { nama_lengkap: 'Guru Baru' },
										},
									],
								})),
								ilike: jest.fn(async () => ({ data: [] })),
							})),
						};
					}
					return makeChain(null);
				}),
			};

			const newClasses = await getWaliClassesForUser(supaNewTeacher, {
				userId: 'u-baru',
				userName: 'Guru Baru',
			});
			expect(newClasses).toEqual([
				{
					id: 'KLS-1',
					nama_kelas: 'VII A',
					id_wali_kelas: 'u-baru',
					wali_kelas: 'Guru Baru',
				},
			]);
		});

		it('mengizinkan mantan Wali Kelas membaca data tahun ajar arsip berdasar riwayat wali_kelas tanpa membuka akses tulis atau tahun aktif', async () => {
			const archiveHistoryRows = [
				{
					id: 'WK-OLD-1',
					user_id: 'u-lama',
					id_kelas: 'KLS-1',
					tahun_ajar_id: 'TA-2025',
					kelas: {
						id: 'KLS-1',
						nama_kelas: 'VII A',
						id_wali_kelas: 'u-baru',
						wali_kelas: 'Guru Baru',
						users: { nama_lengkap: 'Guru Baru' },
					},
				},
			];

			const makeFilterChain = (resolver) => {
				const filters = [];
				const chain = {
					select: jest.fn(() => chain),
					eq: jest.fn((c, v) => {
						filters.push(['eq', c, v]);
						return chain;
					}),
					ilike: jest.fn((c, v) => {
						filters.push(['ilike', c, v]);
						return chain;
					}),
					in: jest.fn((c, v) => {
						filters.push(['in', c, v]);
						return chain;
					}),
					limit: jest.fn(() => chain),
					maybeSingle: jest.fn(async () => resolver(filters)),
					then: (resolve, reject) => Promise.resolve(resolver(filters)).then(resolve, reject),
				};
				return chain;
			};

			const supa = {
				from: jest.fn((tbl) =>
					makeFilterChain((filters) => {
						const findVal = (col) => filters.find(([, c]) => c === col)?.[2];
						if (tbl === 'tahun_ajar') {
							const nama = findVal('nama');
							if (nama === '2025/2026') {
								return { data: [{ id: 'TA-2025', nama: '2025/2026', is_aktif: false }] };
							}
							return { data: [{ id: 'TA-2026', nama: '2026/2027', is_aktif: true }] };
						}
						if (tbl === 'wali_kelas') {
							const taIn = findVal('tahun_ajar_id');
							const uid = findVal('user_id');
							const cid = findVal('id_kelas');
							if (Array.isArray(taIn)) {
								const filtered = archiveHistoryRows.filter(
									(r) =>
										taIn.includes(r.tahun_ajar_id) &&
										(!uid || r.user_id === uid) &&
										(!cid || r.id_kelas === cid)
								);
								return { data: filtered };
							}
							return { data: [] };
						}
						if (tbl === 'kelas') {
							const singleId = findVal('id');
							const kls = {
								id: 'KLS-1',
								nama_kelas: 'VII A',
								id_wali_kelas: 'u-baru',
								wali_kelas: 'Guru Baru',
								users: { nama_lengkap: 'Guru Baru' },
							};
							if (singleId) return { data: kls };
							return { data: findVal('id_wali_kelas') === 'u-baru' ? [kls] : [] };
						}
						return { data: null };
					})
				),
			};

			const oldTeacherArchiveClasses = await getWaliClassesForUser(supa, {
				userId: 'u-lama',
				userName: 'Guru Lama',
				tahunAjar: '2025/2026',
			});
			expect(oldTeacherArchiveClasses).toHaveLength(1);
			expect(oldTeacherArchiveClasses[0].id).toBe('KLS-1');

			const oldTeacherActiveClasses = await getWaliClassesForUser(supa, {
				userId: 'u-lama',
				userName: 'Guru Lama',
				tahunAjar: '2026/2027',
			});
			expect(oldTeacherActiveClasses).toEqual([]);

			await expect(
				verifyWaliKelasAccess(supa, {
					userId: 'u-lama',
					role: 'Wali Kelas',
					kelasId: 'KLS-1',
					tahunAjar: '2025/2026',
					forWrite: false,
				})
			).resolves.toBe(true);

			await expect(
				verifyWaliKelasAccess(supa, {
					userId: 'u-baru',
					role: 'Wali Kelas',
					kelasId: 'KLS-1',
					tahunAjar: '2025/2026',
					forWrite: false,
				})
			).resolves.toBe(false);

			await expect(
				verifyWaliKelasAccess(supa, {
					userId: 'u-lama',
					role: 'Wali Kelas',
					kelasId: 'KLS-1',
					tahunAjar: '2025/2026',
					forWrite: true,
				})
			).resolves.toBe(false);
		});
	});
});
