jest.mock('next/server', () => {
	class MockNextResponse {
		constructor(body = null, init = {}) {
			this.body = body;
			this.status = init.status || 200;
			this.headers = new Headers(init.headers || {});
		}
		async json() {
			return this.body;
		}
		static json(body, init = {}) {
			return new MockNextResponse(body, init);
		}
	}
	return { NextResponse: MockNextResponse };
});

import { PATCH } from '@/app/api/siswa/route';
import { getERaporAuth, requireSiswaClassWriteAccess } from '@/lib/eraporAuth';
import { supabaseAdmin } from '@/utils/supabase/admin';

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: jest.fn(),
	},
}));

jest.mock('@/lib/eraporAuth', () => ({
	PRIVILEGED_ROLES: new Set(['Admin', 'Kurikulum', 'Kepala Sekolah', 'Superadmin']),
	getERaporAuth: jest.fn(),
	getWaliClassesForUser: jest.fn(),
	requireSiswaClassWriteAccess: jest.fn(),
}));

describe('PATCH /api/siswa bulk_biodata & bulk_uniform', () => {
	const makeReq = (body) => ({
		url: 'http://localhost:3000/api/siswa',
		method: 'PATCH',
		headers: new Headers({ 'Content-Type': 'application/json' }),
		json: async () => body,
	});

	beforeEach(() => {
		jest.clearAllMocks();
		getERaporAuth.mockResolvedValue({ userId: 'USR-1', role: 'Guru', userName: 'Wali VII.A' });
		requireSiswaClassWriteAccess.mockResolvedValue(null);
	});

	it('updates valid class students, mirrors legacy fields, and inserts confirmed new students in bulk_biodata', async () => {
		const updatePayloads = [];
		const insertPayloads = [];

		supabaseAdmin.from.mockImplementation((table) => {
			if (table !== 'siswa') throw new Error(`Unexpected table ${table}`);
			return {
				select: () => ({
					eq: async () => ({
						data: [
							{ id: 'SIS-1', kelas: 'VII.A' },
							{ id: 'SIS-2', kelas: 'VII.A' },
						],
						error: null,
					}),
				}),
				update: (payload) => {
					updatePayloads.push(payload);
					return {
						eq: (col, val) => ({
							select: async () => ({
								data: [{ id: val, ...payload }],
								error: null,
							}),
						}),
					};
				},
				insert: (payload) => {
					insertPayloads.push(payload);
					return {
						select: async () => ({
							data: [payload],
							error: null,
						}),
					};
				},
			};
		});

		const req = makeReq({
			action: 'bulk_biodata',
			kelas_target: 'VII.A',
			updates: [
				{
					id: 'SIS-1',
					fields: {
						no_hp: '081234567890',
						nama_wali: null,
						tanggal_lahir: '14/05/2012',
					},
				},
			],
			creates: [
				{
					nama_lengkap: 'SISWA BARU',
					jenis_kelamin: 'Perempuan',
					no_hp: '089999999',
				},
			],
		});

		const res = await PATCH(req);
		const json = await res.json();

		expect(res.status).toBe(200);
		expect(json.success).toBe(true);
		expect(json.updated_count).toBe(1);
		expect(json.created_count).toBe(1);

		expect(updatePayloads[0]).toEqual({
			no_hp: '081234567890',
			telepon_siswa: '081234567890',
			nama_wali: null,
			wali_siswa: null,
			tanggal_lahir: '2012-05-14',
		});

		expect(insertPayloads[0]).toMatchObject({
			kelas: 'VII.A',
			nama_lengkap: 'SISWA BARU',
			jenis_kelamin: 'Perempuan',
			status: 'Aktif',
			no_hp: '089999999',
			telepon_siswa: '089999999',
		});
	});

	it('rejects IDOR attempts when an update ID does not belong to kelas_target', async () => {
		supabaseAdmin.from.mockImplementation(() => ({
			select: () => ({
				eq: async () => ({
					data: [{ id: 'SIS-1', kelas: 'VII.A' }],
					error: null,
				}),
			}),
		}));

		const req = makeReq({
			action: 'bulk_biodata',
			kelas_target: 'VII.A',
			updates: [{ id: 'SIS-OTHER-CLASS', fields: { agama: 'Islam' } }],
		});

		const res = await PATCH(req);
		const json = await res.json();

		expect(res.status).toBe(403);
		expect(json.error).toContain('tidak ditemukan pada rombel VII.A');
	});

	it('applies uniform values and clears selected fields in bulk_uniform', async () => {
		const updateCalls = [];
		supabaseAdmin.from.mockImplementation(() => ({
			select: () => ({
				eq: () => ({
					in: async () => ({
						data: [
							{ id: 'SIS-1', kelas: 'VII.A', jenis_tinggal: '', nama_wali: 'PAK LAMA' },
							{ id: 'SIS-2', kelas: 'VII.A', jenis_tinggal: 'Kost', nama_wali: '' },
						],
						error: null,
					}),
				}),
			}),
			update: (payload) => {
				updateCalls.push(payload);
				return {
					eq: (col, val) => ({
						select: async () => ({
							data: [{ id: val, ...payload }],
							error: null,
						}),
					}),
				};
			},
		}));

		const req = makeReq({
			action: 'bulk_uniform',
			kelas_target: 'VII.A',
			siswa_ids: ['SIS-1', 'SIS-2'],
			field_values: { jenis_tinggal: 'Asrama' },
			clear_fields: ['nama_wali'],
			overwrite_existing: false,
		});

		const res = await PATCH(req);
		const json = await res.json();

		expect(res.status).toBe(200);
		expect(json.success).toBe(true);
		expect(json.updated_count).toBe(1);
		expect(json.skipped_count).toBe(1);
		expect(updateCalls[0]).toEqual({
			jenis_tinggal: 'Asrama',
			nama_wali: null,
			wali_siswa: null,
		});
	});
});
