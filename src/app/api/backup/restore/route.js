import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import * as XLSX from 'xlsx';
import { BACKUP_TABLES } from '@/lib/backupConfig';
import { convertRow } from '@/lib/backupUtils';
import { buildOverflowMap, resolveOverflowInRow } from '@/lib/backupExcel';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RESTORE_CONCURRENCY = 5;
const BATCH_SIZE = 500;

async function upsertTableBatch(config, rawBatch, overflowMap) {
	const convertedRows = rawBatch.map((row) =>
		convertRow(resolveOverflowInRow(row, overflowMap), config)
	);
	const onConflict = config.primaryKey || config.uniqueConflict;

	const { error: upsertError, count } = await supabaseAdmin
		.from(config.name)
		.upsert(convertedRows, {
			onConflict,
			ignoreDuplicates: false,
			count: 'exact',
		});

	return {
		error: upsertError ? upsertError.message : null,
		count: upsertError ? 0 : (count ?? convertedRows.length),
	};
}

async function restoreSingleTable(workbook, config, overflowMap) {
	const { name } = config;

	const sheetName = workbook.SheetNames.includes(name)
		? name
		: workbook.SheetNames.includes(name.substring(0, 31))
			? name.substring(0, 31)
			: null;

	if (!sheetName) {
		return { table: name, status: 'skipped', message: 'Sheet tidak ditemukan di file backup', count: 0 };
	}

	const worksheet = workbook.Sheets[sheetName];
	const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: null });

	if (!rawRows || rawRows.length === 0) {
		return { table: name, status: 'skipped', message: 'Sheet kosong', count: 0 };
	}

	const filteredRows = rawRows.filter(
		(row) => !(Object.keys(row).length === 1 && Object.values(row)[0] === '(Tidak ada data)')
	);

	if (filteredRows.length === 0) {
		return { table: name, status: 'skipped', message: 'Tidak ada data untuk di-restore', count: 0 };
	}

	let totalInserted = 0;
	const errors = [];

	for (let i = 0; i < filteredRows.length; i += BATCH_SIZE) {
		const batch = filteredRows.slice(i, i + BATCH_SIZE);
		const res = await upsertTableBatch(config, batch, overflowMap);
		if (res.error) {
			errors.push(res.error);
			console.error(`Restore error [${name}] batch ${i}:`, res.error);
		} else {
			totalInserted += res.count;
		}
	}

	const status = errors.length === 0 ? 'success' : totalInserted > 0 ? 'partial' : 'error';

	return {
		table: name,
		status,
		count: totalInserted,
		errors: errors.length > 0 ? errors : undefined,
	};
}

// ============================================================
// POST /api/backup/restore
// ============================================================
export async function POST(request) {
	try {
		// 1. Validasi sesi & role Admin
		const supabase = await createClient();
		const {
			data: { user },
			error: authError,
		} = await supabase.auth.getUser();

		if (authError || !user) {
			return NextResponse.json({ error: 'Unauthorized: Sesi tidak valid.' }, { status: 401 });
		}

		const { data: userProfile, error: profileError } = await supabase
			.from('users')
			.select('role')
			.eq('id_user', user.id)
			.single();

		if (profileError || !userProfile || userProfile.role !== 'Admin') {
			return NextResponse.json({ error: 'Forbidden: Hanya Admin yang dapat melakukan restore.' }, { status: 403 });
		}

		// 2A. Mode Chunked JSON Batch (digunakan oleh UI agar bebas batas upload 4.5MB & timeout Vercel)
		const contentType = request.headers?.get?.('content-type') || '';
		if (contentType.includes('application/json')) {
			const body = await request.json();
			const tableName = body?.table;
			const rows = body?.rows;

			const config = BACKUP_TABLES.find((t) => t.name === tableName);
			if (!config) {
				return NextResponse.json({ error: `Tabel "${tableName}" tidak terdaftar.` }, { status: 400 });
			}
			if (!Array.isArray(rows) || rows.length === 0) {
				return NextResponse.json({ error: 'Data rows harus berupa array tidak kosong.' }, { status: 400 });
			}
			if (rows.length > BATCH_SIZE) {
				return NextResponse.json({ error: `Maksimal ${BATCH_SIZE} baris per batch.` }, { status: 400 });
			}

			const res = await upsertTableBatch(config, rows, null);
			return NextResponse.json({
				success: !res.error,
				table: config.name,
				count: res.count,
				error: res.error || undefined,
			});
		}

		// 2B. Mode Upload File Excel Langsung (multipart/form-data)
		const formData = await request.formData();
		const file = formData.get('file');

		if (!file) {
			return NextResponse.json({ error: 'File tidak ditemukan. Harap upload file Excel (.xlsx).' }, { status: 400 });
		}

		const filename = file.name || '';
		if (!filename.endsWith('.xlsx') && !filename.endsWith('.xls')) {
			return NextResponse.json({ error: 'Format file tidak valid. Harap upload file .xlsx dari hasil backup.' }, { status: 400 });
		}

		const arrayBuffer = await file.arrayBuffer();
		const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: 'buffer', cellDates: false });
		const overflowMap = buildOverflowMap(XLSX, workbook);

		const reportByTable = new Map();
		const waves = [...new Set(BACKUP_TABLES.map((t) => t.wave || 1))].sort((a, b) => a - b);

		for (const wave of waves) {
			const tablesInWave = BACKUP_TABLES.filter((t) => (t.wave || 1) === wave);
			for (let i = 0; i < tablesInWave.length; i += RESTORE_CONCURRENCY) {
				const chunk = tablesInWave.slice(i, i + RESTORE_CONCURRENCY);
				const chunkResults = await Promise.all(
					chunk.map((config) => restoreSingleTable(workbook, config, overflowMap))
				);
				for (const res of chunkResults) {
					reportByTable.set(res.table, res);
				}
			}
		}

		const report = BACKUP_TABLES.map((t) => reportByTable.get(t.name));

		return NextResponse.json({
			success: true,
			message: 'Restore selesai diproses.',
			report,
		});
	} catch (error) {
		console.error('❌ Error API Restore:', error);
		return NextResponse.json(
			{ error: 'Gagal melakukan restore database', details: error.message },
			{ status: 500 }
		);
	}
}
