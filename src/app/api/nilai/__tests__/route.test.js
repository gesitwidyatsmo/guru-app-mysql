jest.mock('next/server', () => ({
	NextResponse: {
		json: (body, init = {}) => ({
			status: init.status || 200,
			body,
		}),
	},
}));

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: null,
}));

jest.mock('@/lib/eraporAuth', () => {
	const { NextResponse } = require('next/server');
	return {
		ACADEMIC_ROLES: new Set(['Guru', 'Wali Kelas', 'Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']),
		EDIT_PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Superadmin']),
		PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']),
		getERaporAuth: jest.fn(),
		requireERaporRole: jest.fn((auth) =>
			auth?.userId ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
		),
		requireERaporWriteAccess: jest.fn((auth) => {
			if (!auth?.userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
			if (auth.role === 'Kepala Sekolah') {
				return NextResponse.json({ error: 'Read-only' }, { status: 403 });
			}
			return null;
		}),
	};
});

import { DELETE, GET, PATCH, POST, PUT } from '@/app/api/nilai/route';
import { createClient } from '@/utils/supabase/server';
import { getERaporAuth } from '@/lib/eraporAuth';

function makeDbMock({
	hasPermission = true,
	existingTugas = null,
	tugasList = [],
	siswaList = [],
	nilaiSiswaRows = [],
	singleSiswa = null,
	existingNilaiRow = null,
} = {}) {
	const calls = {
		insertedTugas: [],
		insertedNilai: [],
		updatedTugas: [],
		updatedNilai: [],
		upsertedNilai: [],
		deletedNilai: [],
		deletedTugas: [],
	};

	const db = {
		calls,
		from: jest.fn((table) => {
			const state = { filters: {}, isDelete: false, isUpdate: false, updatePayload: null };
			const chain = {
				select: jest.fn(() => chain),
				eq: jest.fn((col, val) => {
					state.filters[col] = val;
					return chain;
				}),
				in: jest.fn((col, vals) => {
					state.filters[`in_${col}`] = vals;
					return chain;
				}),
				not: jest.fn(() => chain),
				ilike: jest.fn(() => chain),
				limit: jest.fn(() => {
					if (table === 'guru_kbm') {
						return Promise.resolve({ data: hasPermission ? [{ id_kbm: 'KBM-1' }] : [], error: null });
					}
					if (table === 'jadwal') {
						return Promise.resolve({ data: [], error: null });
					}
					return Promise.resolve({ data: [], error: null });
				}),
				single: jest.fn(() => {
					if (table === 'nilai_tugas') {
						return Promise.resolve({
							data: existingTugas,
							error: existingTugas ? null : { message: 'Not found' },
						});
					}
					return Promise.resolve({ data: null, error: null });
				}),
				maybeSingle: jest.fn(() => {
					if (table === 'nilai_tugas') {
						return Promise.resolve({ data: existingTugas, error: null });
					}
					if (table === 'siswa') {
						return Promise.resolve({ data: singleSiswa, error: null });
					}
					if (table === 'nilai_siswa') {
						return Promise.resolve({ data: existingNilaiRow, error: null });
					}
					return Promise.resolve({ data: null, error: null });
				}),
				insert: jest.fn((payload) => {
					if (table === 'nilai_tugas') calls.insertedTugas.push(payload);
					if (table === 'nilai_siswa') calls.insertedNilai.push(payload);
					return Promise.resolve({ error: null });
				}),
				update: jest.fn((payload) => {
					state.isUpdate = true;
					state.updatePayload = payload;
					if (table === 'nilai_tugas') calls.updatedTugas.push(payload);
					if (table === 'nilai_siswa') calls.updatedNilai.push(payload);
					return chain;
				}),
				upsert: jest.fn((payload) => {
					if (table === 'nilai_siswa') calls.upsertedNilai.push(payload);
					return Promise.resolve({ error: null });
				}),
				delete: jest.fn(() => {
					state.isDelete = true;
					return chain;
				}),
				then: (resolve, reject) => {
					if (state.isDelete) {
						if (table === 'nilai_siswa') calls.deletedNilai.push(state.filters);
						if (table === 'nilai_tugas') calls.deletedTugas.push(state.filters);
						return Promise.resolve({ error: null }).then(resolve, reject);
					}
					if (state.isUpdate) {
						return Promise.resolve({ error: null }).then(resolve, reject);
					}
					if (table === 'nilai_tugas') {
						return Promise.resolve({ data: tugasList, error: null }).then(resolve, reject);
					}
					if (table === 'siswa') {
						return Promise.resolve({ data: siswaList, error: null }).then(resolve, reject);
					}
					if (table === 'nilai_siswa') {
						return Promise.resolve({ data: nilaiSiswaRows, error: null }).then(resolve, reject);
					}
					return Promise.resolve({ data: [], error: null }).then(resolve, reject);
				},
			};
			return chain;
		}),
	};

	return db;
}

describe('/api/nilai route', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('POST menyimpan header nilai_tugas dan nilai_siswa aktif lewat server tanpa bergantung pada RLS client', async () => {
		const db = makeDbMock({
			hasPermission: true,
			siswaList: [
				{ id: 'S1', nama_lengkap: 'Dafa winanda', status: 'Aktif', kelas: 'X-1' },
				{ id: 'S2', nama_lengkap: 'Siswa Boyong', status: 'Boyong', kelas: 'X-1' },
			],
		});
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'UID-GURU-1', role: 'Guru', userName: 'Guru A' });

		const req = {
			json: async () => ({
				tugasId: 'TGS-TEST-1',
				judul: 'UH 1',
				type: 'Formatif',
				kelas: 'X-1',
				mapel: 'Matematika',
				tanggal: '2026-12-04',
				tahun_ajar: '2026/2027',
				semester: 1,
				mode_penilaian: 'langsung',
				nilai: [
					{ siswa_id: 'S1', nilai: 88, jumlah_benar: null },
					{ siswa_id: 'S2', nilai: 70, jumlah_benar: null },
				],
			}),
		};

		const res = await POST(req);
		expect(res.status).toBe(201);
		expect(res.body).toMatchObject({ success: true, tugasId: 'TGS-TEST-1', count: 1 });
		expect(db.calls.insertedTugas[0]).toMatchObject({
			tugas_id: 'TGS-TEST-1',
			guru_id: 'UID-GURU-1',
			kelas: 'X-1',
			mapel: 'Matematika',
		});
		expect(db.calls.insertedNilai[0]).toEqual([
			{
				tugas_id: 'TGS-TEST-1',
				siswa_id: 'S1',
				nama_siswa: 'Dafa winanda',
				nilai: 88,
				jumlah_benar: null,
			},
		]);
	});

	it('POST menolak guru yang tidak mengajar kelas/mapel tersebut (403)', async () => {
		const db = makeDbMock({ hasPermission: false });
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'UID-GURU-1', role: 'Guru' });

		const req = {
			json: async () => ({
				judul: 'UH 1',
				kelas: 'X-2',
				mapel: 'Fisika',
				tanggal: '2026-12-04',
				nilai: [{ siswa_id: 'S1', nilai: 80 }],
			}),
		};

		const res = await POST(req);
		expect(res.status).toBe(403);
		expect(db.calls.insertedTugas).toHaveLength(0);
	});

	it('GET mode=tasks dan mode=detail mengembalikan data tugas beserta auth context', async () => {
		const db = makeDbMock({
			tugasList: [{ tugas_id: 'TGS-1', kategori: 'UH 1', kelas: 'X-1', mapel: 'Matematika', guru_id: 'UID-GURU-1' }],
			existingTugas: { tugas_id: 'TGS-1', kategori: 'UH 1', kelas: 'X-1', mapel: 'Matematika', guru_id: 'UID-GURU-1' },
			nilaiSiswaRows: [{ id: 10, tugas_id: 'TGS-1', siswa_id: 'S1', nama_siswa: 'Dafa', nilai: 90, jumlah_benar: null }],
		});
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'UID-GURU-1', role: 'Guru' });

		const listRes = await GET({ url: 'http://localhost/api/nilai?mode=tasks&kelas=X-1&mapel=Matematika' });
		expect(listRes.status).toBe(200);
		expect(listRes.body.tasks).toHaveLength(1);
		expect(listRes.body.scores).toHaveLength(1);
		expect(listRes.body.auth).toEqual({ role: 'Guru', userId: 'UID-GURU-1' });

		const detailRes = await GET({ url: 'http://localhost/api/nilai?mode=detail&tugasId=TGS-1' });
		expect(detailRes.status).toBe(200);
		expect(detailRes.body.header.tugas_id).toBe('TGS-1');
		expect(detailRes.body.scores).toHaveLength(1);
	});

	it('PATCH menyunting, menambah, dan menghapus nilai satu siswa dengan validasi aktif', async () => {
		const db = makeDbMock({
			hasPermission: true,
			existingTugas: {
				tugas_id: 'TGS-1',
				guru_id: 'UID-GURU-1',
				kelas: 'X-1',
				mapel: 'Matematika',
				mode_penilaian: 'jumlah_benar',
				total_soal: 25,
				skala_maks: 100,
				pembulatan: 'round',
			},
			singleSiswa: { id: 'S1', nama_lengkap: 'Dafa winanda', status: 'Aktif', kelas: 'X-1' },
			existingNilaiRow: { id: 99 },
		});
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'UID-GURU-1', role: 'Guru' });

		const updRes = await PATCH({
			json: async () => ({ tugasId: 'TGS-1', siswaId: 'S1', jumlah_benar: 20, isDelete: false }),
		});
		expect(updRes.status).toBe(200);
		expect(updRes.body).toEqual({ success: true, isDelete: false, finalScore: 80, jumlahBenar: 20 });
		expect(db.calls.updatedNilai[0]).toEqual({ nilai: 80, jumlah_benar: 20 });

		const delRes = await PATCH({
			json: async () => ({ tugasId: 'TGS-1', siswaId: 'S1', isDelete: true }),
		});
		expect(delRes.status).toBe(200);
		expect(delRes.body).toEqual({ success: true, isDelete: true });
		expect(db.calls.deletedNilai[0]).toEqual({ tugas_id: 'TGS-1', siswa_id: 'S1' });
	});

	it('PUT tanpa array nilai pada mode jumlah_benar menghitung ulang skor siswa yang sudah ada', async () => {
		const db = makeDbMock({
			hasPermission: true,
			existingTugas: {
				tugas_id: 'TGS-1',
				guru_id: 'UID-GURU-1',
				kelas: 'X-1',
				mapel: 'Matematika',
				mode_penilaian: 'jumlah_benar',
				total_soal: 25,
				skala_maks: 100,
				pembulatan: 'round',
			},
			nilaiSiswaRows: [{ id: 1, tugas_id: 'TGS-1', siswa_id: 'S1', nama_siswa: 'Dafa', jumlah_benar: 20 }],
		});
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'UID-GURU-1', role: 'Guru' });

		const res = await PUT({
			json: async () => ({
				tugasId: 'TGS-1',
				judul: 'UH 1 Revisi',
				tanggal: '2026-12-04',
				mode_penilaian: 'jumlah_benar',
				total_soal: 40,
				skala_maks: 100,
				pembulatan: 'round',
			}),
		});

		expect(res.status).toBe(200);
		expect(res.body.updatedCount).toBe(1);
		expect(db.calls.upsertedNilai[0][0].nilai).toBe(50);
	});

	it('DELETE menolak akun Kepala Sekolah yang bersifat read-only', async () => {
		const db = makeDbMock();
		createClient.mockResolvedValue(db);
		getERaporAuth.mockResolvedValue({ userId: 'UID-KS-1', role: 'Kepala Sekolah' });

		const res = await DELETE({ url: 'http://localhost/api/nilai?tugasId=TGS-1' });
		expect(res.status).toBe(403);
	});
});
