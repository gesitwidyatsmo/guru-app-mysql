jest.mock('next/server', () => {
	class MockNextResponse {
		constructor(body, init = {}) {
			this.body = body;
			this.status = init.status || 200;
			this.headers = new Map(Object.entries(init.headers || {}));
		}
		static json(body, init = {}) {
			return {
				status: init.status || 200,
				body,
			};
		}
	}
	return { NextResponse: MockNextResponse };
});

jest.mock('@/utils/supabase/server', () => ({
	createClient: jest.fn(),
}));

jest.mock('@/utils/supabase/admin', () => ({
	supabaseAdmin: {
		from: jest.fn(),
	},
}));

import * as XLSX from 'xlsx';
import { GET } from '@/app/api/backup/route';
import { POST } from '@/app/api/backup/restore/route';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { BACKUP_TABLES } from '@/lib/backupConfig';

function mockAdminSession(role = 'Admin') {
	createClient.mockResolvedValue({
		auth: {
			getUser: jest.fn().mockResolvedValue({
				data: { user: { id: 'auth-admin-1' } },
				error: null,
			}),
		},
		from: jest.fn(() => ({
			select: jest.fn(() => ({
				eq: jest.fn(() => ({
					single: jest.fn().mockResolvedValue({
						data: { role },
						error: null,
					}),
				})),
			})),
		})),
	});
}

describe('API /api/backup & /api/backup/restore', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	test('GET /api/backup menolak user non-Admin dengan status 403', async () => {
		mockAdminSession('Guru');
		const res = await GET();
		expect(res.status).toBe(403);
	});

	test('GET /api/backup mengekspor seluruh 39 sheet tabel termasuk tabel baru (E-Rapor, Kesiswaan, Keamanan, Tutorials)', async () => {
		mockAdminSession('Admin');

		const sampleData = {
			users: [{ id_user: 'USR-1', username: 'admin', nama_lengkap: 'Admin', role: 'Admin' }],
			mapel: [{ id: 'MP-1', mapel: 'IPA', tingkat: [7, 8, 9], urutan: 5 }],
			tutorials: [{ id: 'tut-1', judul: 'Panduan', langkah: [{ judul: 'Step 1' }], videos: [], is_published: true, urutan: 1 }],
			rapor_tp: [{ id: 'tp-1', mapel_id: 'MP-1', deskripsi: 'TP 1', tingkat: 7 }],
		};

		supabaseAdmin.from.mockImplementation((tableName) => ({
			select: jest.fn(() => ({
				order: jest.fn(() => ({
					range: jest.fn().mockResolvedValue({
						data: sampleData[tableName] || [],
						error: null,
					}),
				})),
			})),
		}));

		const res = await GET();
		expect(res.status).toBe(200);

		const wb = XLSX.read(res.body, { type: 'buffer' });
		expect(wb.SheetNames).toHaveLength(BACKUP_TABLES.length);
		expect(wb.SheetNames).toContain('rapor_tp');
		expect(wb.SheetNames).toContain('tutorials');
		expect(wb.SheetNames).toContain('keamanan_surat_izin');
		expect(wb.SheetNames).toContain('kesiswaan_penanganan_santri');
	});

	test('POST /api/backup/restore memulihkan sheet baru dan mengonversi JSONB/boolean/number dengan benar', async () => {
		mockAdminSession('Admin');

		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			wb,
			XLSX.utils.json_to_sheet([{ id: 'MP-1', mapel: 'IPA', tingkat: '[7,8,9]', urutan: '5' }]),
			'mapel'
		);
		XLSX.utils.book_append_sheet(
			wb,
			XLSX.utils.json_to_sheet([
				{
					id: 'tut-1',
					judul: 'Panduan',
					langkah: '[{"judul":"Step 1"}]',
					videos: '[]',
					is_published: 'TRUE',
					urutan: '1',
				},
			]),
			'tutorials'
		);
		XLSX.utils.book_append_sheet(
			wb,
			XLSX.utils.json_to_sheet([
				{
					id: 12,
					id_kelas: 'KLS-1',
					tahun_ajaran: '2026/2027',
					semester: '1',
					is_locked_wali: 'TRUE',
					is_printed_complete: 'FALSE',
				},
			]),
			'rapor_status_kelas'
		);

		const xlsxBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
		const arrayBuf = xlsxBuffer.buffer.slice(
			xlsxBuffer.byteOffset,
			xlsxBuffer.byteOffset + xlsxBuffer.byteLength
		);

		const upsertedCalls = [];
		supabaseAdmin.from.mockImplementation((tableName) => ({
			upsert: jest.fn(async (batch, opts) => {
				upsertedCalls.push({ tableName, batch, opts });
				return { error: null, count: batch.length };
			}),
		}));

		const mockReq = {
			formData: async () => ({
				get: () => ({
					name: 'backup_test.xlsx',
					arrayBuffer: async () => arrayBuf,
				}),
			}),
		};

		const res = await POST(mockReq);
		if (res.status !== 200) {
			throw new Error(`Expected 200 but got ${res.status}: ${JSON.stringify(res.body)}`);
		}
		expect(res.status).toBe(200);
		expect(res.body.success).toBe(true);

		const mapelCall = upsertedCalls.find((c) => c.tableName === 'mapel');
		expect(mapelCall.batch[0].tingkat).toEqual([7, 8, 9]);
		expect(mapelCall.batch[0].urutan).toBe(5);
		expect(mapelCall.opts.onConflict).toBe('id');

		const tutCall = upsertedCalls.find((c) => c.tableName === 'tutorials');
		expect(tutCall.batch[0].langkah).toEqual([{ judul: 'Step 1' }]);
		expect(tutCall.batch[0].is_published).toBe(true);

		const statusKelasCall = upsertedCalls.find((c) => c.tableName === 'rapor_status_kelas');
		expect(statusKelasCall.batch[0].id).toBeUndefined();
		expect(statusKelasCall.batch[0].is_locked_wali).toBe(true);
		expect(statusKelasCall.batch[0].is_printed_complete).toBe(false);
		expect(statusKelasCall.opts.onConflict).toBe('id_kelas,tahun_ajaran,semester');
	});

	test('GET /api/backup?table=app_settings mendukung mode chunked per tabel & menangani sel >32.767 karakter via direct mode', async () => {
		mockAdminSession('Admin');

		const bigRow = { key: 'kop', value: { data: 'X'.repeat(80000) }, updated_at: '2026-12-10T00:00:00.000Z' };
		supabaseAdmin.from.mockImplementation(() => ({
			select: jest.fn(() => ({
				order: jest.fn(() => ({
					range: jest.fn().mockResolvedValue({
						data: [bigRow],
						count: 1,
						error: null,
					}),
				})),
			})),
		}));

		const chunkRes = await GET({ url: 'http://localhost/api/backup?table=app_settings&offset=0&limit=1000' });
		expect(chunkRes.status).toBe(200);
		expect(chunkRes.body.table).toBe('app_settings');
		expect(chunkRes.body.rows).toHaveLength(1);
		expect(chunkRes.body.totalCount).toBe(1);
		expect(chunkRes.body.hasMore).toBe(false);

		const directRes = await GET();
		expect(directRes.status).toBe(200);
	});

	test('POST /api/backup/restore mendukung mode JSON batch chunked per tabel', async () => {
		mockAdminSession('Admin');

		const upsertedCalls = [];
		supabaseAdmin.from.mockImplementation((tableName) => ({
			upsert: jest.fn(async (batch, opts) => {
				upsertedCalls.push({ tableName, batch, opts });
				return { error: null, count: batch.length };
			}),
		}));

		const res = await POST({
			headers: new Map([['content-type', 'application/json']]),
			json: async () => ({
				table: 'app_settings',
				rows: [{ key: 'kop', value: JSON.stringify({ data: 'Z'.repeat(50000) }), updated_at: '2026-12-10T00:00:00.000Z' }],
			}),
		});

		expect(res.status).toBe(200);
		expect(res.body.success).toBe(true);
		expect(res.body.count).toBe(1);
		expect(upsertedCalls[0].batch[0].value).toEqual({ data: 'Z'.repeat(50000) });
	});
});
