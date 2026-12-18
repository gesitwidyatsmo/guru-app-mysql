import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import XLSXStyle from 'xlsx-js-style';
import { BACKUP_TABLES } from '@/lib/backupConfig';
import { fetchAllTableRows } from '@/lib/backupUtils';
import { buildBackupWorkbook } from '@/lib/backupExcel';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const FETCH_CONCURRENCY = 5;

export async function GET(request) {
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
			return NextResponse.json({ error: 'Forbidden: Hanya Admin yang dapat melakukan backup.' }, { status: 403 });
		}

		// Mode Chunked Per-Tabel (digunakan oleh UI agar bebas batas payload 4.5MB & timeout Vercel)
		const searchParams = request?.url ? new URL(request.url).searchParams : null;
		const requestedTable = searchParams?.get('table');

		if (requestedTable) {
			const config = BACKUP_TABLES.find((t) => t.name === requestedTable);
			if (!config) {
				return NextResponse.json({ error: `Tabel "${requestedTable}" tidak terdaftar.` }, { status: 400 });
			}

			const offset = Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0);
			const limit = Math.min(2000, Math.max(1, parseInt(searchParams.get('limit') || '1000', 10) || 1000));

			let query = supabaseAdmin
				.from(config.name)
				.select('*', offset === 0 ? { count: 'exact' } : undefined);

			if (config.orderBy) {
				query = query.order(config.orderBy, { ascending: true });
			}
			query = query.range(offset, offset + limit - 1);

			const { data, error, count } = await query;

			if (error) {
				console.warn(`Backup warning: Gagal fetch tabel "${config.name}":`, error.message);
				return NextResponse.json({
					table: config.name,
					rows: [],
					totalCount: 0,
					hasMore: false,
					warning: error.message,
				});
			}

			const rows = data || [];
			return NextResponse.json({
				table: config.name,
				rows,
				totalCount: offset === 0 ? (count ?? rows.length) : undefined,
				hasMore: rows.length === limit,
			});
		}

		// Mode Lengkap Langsung (fallback / CLI download langsung)
		const fetchResults = [];
		for (let i = 0; i < BACKUP_TABLES.length; i += FETCH_CONCURRENCY) {
			const chunk = BACKUP_TABLES.slice(i, i + FETCH_CONCURRENCY);
			const chunkResults = await Promise.all(
				chunk.map(async ({ name, orderBy }) => {
					const { data, error } = await fetchAllTableRows(supabaseAdmin, name, orderBy);
					if (error) {
						console.error(`Backup warning: Gagal fetch tabel "${name}":`, error.message);
						return { name, data: [] };
					}
					return { name, data };
				})
			);
			fetchResults.push(...chunkResults);
		}

		const workbook = buildBackupWorkbook(XLSXStyle, fetchResults);
		const excelBuffer = XLSXStyle.write(workbook, {
			type: 'buffer',
			bookType: 'xlsx',
			compression: true,
		});

		const now = new Date();
		const pad = (n) => String(n).padStart(2, '0');
		const wibOffset = 7 * 60;
		const wibDate = new Date(now.getTime() + wibOffset * 60 * 1000);
		const dateStr = `${wibDate.getUTCFullYear()}-${pad(wibDate.getUTCMonth() + 1)}-${pad(wibDate.getUTCDate())}`;
		const filename = `backup_guru-app_${dateStr}.xlsx`;

		return new NextResponse(Buffer.from(excelBuffer), {
			status: 200,
			headers: {
				'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
				'Content-Disposition': `attachment; filename="${filename}"`,
				'Content-Length': excelBuffer.length.toString(),
			},
		});
	} catch (error) {
		console.error('❌ Error API Backup:', error);
		return NextResponse.json(
			{ error: 'Gagal melakukan backup database', details: error.message },
			{ status: 500 }
		);
	}
}
