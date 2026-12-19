import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import { resolveActiveAcademicPeriod } from '@/lib/eraporServerUtils';
import { computeJadwalFingerprint, computeJadwalSummary } from '@/lib/jadwalUtils';

export const dynamic = 'force-dynamic';

const getVerifyKey = (userId) => `jadwal_verify_${String(userId).trim()}`;

async function fetchUserJadwalAndMeta(db, userId, tahunAjarParam = '') {
	let tahunAjar = String(tahunAjarParam || '').trim();
	if (!tahunAjar) {
		const active = await resolveActiveAcademicPeriod(db);
		tahunAjar = active.tahunAjar;
	}

	let query = db.from('jadwal').select('*').eq('id_user', userId);
	if (tahunAjar) {
		query = query.eq('tahun_ajar', tahunAjar);
	}
	const { data: jadwalRows, error } = await query;
	if (error) throw error;

	const rows = Array.isArray(jadwalRows) ? jadwalRows : [];
	const currentFingerprint = computeJadwalFingerprint(rows);
	const summary = computeJadwalSummary(rows);

	return {
		tahunAjar,
		rows,
		currentFingerprint,
		summary: {
			totalHari: summary.totalHari,
			totalSesi: summary.totalSesi,
			totalJP: summary.totalJP,
		},
	};
}

export async function GET(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}

		const { searchParams } = new URL(req.url);
		const tahunAjarParam = searchParams.get('tahun_ajar') || searchParams.get('tahun_ajaran') || '';

		const { tahunAjar, currentFingerprint, summary } = await fetchUserJadwalAndMeta(db, auth.userId, tahunAjarParam);
		const key = getVerifyKey(auth.userId);

		const { data: settingRow, error: settingErr } = await db
			.from('app_settings')
			.select('value')
			.eq('key', key)
			.maybeSingle();

		if (settingErr && !(settingErr.code === '42P01' || String(settingErr.message || '').includes('does not exist'))) {
			throw settingErr;
		}

		const savedMap = settingRow?.value && typeof settingRow.value === 'object' ? settingRow.value : {};
		const record = savedMap[tahunAjar] || null;
		const isVerified = Boolean(record?.verified === true && record?.fingerprint === currentFingerprint);
		const isDismissedForever = Boolean(record?.dismissed_forever);

		return NextResponse.json(
			{
				verified: isVerified,
				dismissedForever: isDismissedForever,
				needsVerification: !isVerified && !isDismissedForever,
				tahunAjar,
				currentFingerprint,
				summary,
				verification: record,
			},
			{ headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
		);
	} catch (error) {
		console.error('GET /api/jadwal/verify error:', error);
		return NextResponse.json({ error: 'Gagal memeriksa status verifikasi jadwal.' }, { status: 500 });
	}
}

export async function POST(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}

		const body = await req.json().catch(() => ({}));
		const tahunAjarParam = body?.tahun_ajar || body?.tahun_ajaran || '';
		const action = body?.action === 'dismiss_forever' ? 'dismiss_forever' : 'confirm';
		const dismissForeverFlag = body?.dismissForever;
		const { tahunAjar, currentFingerprint, summary } = await fetchUserJadwalAndMeta(db, auth.userId, tahunAjarParam);
		const key = getVerifyKey(auth.userId);

		const { data: existingRow, error: readErr } = await db
			.from('app_settings')
			.select('value')
			.eq('key', key)
			.maybeSingle();

		if (readErr && (readErr.code === '42P01' || String(readErr.message || '').includes('does not exist'))) {
			return NextResponse.json({
				success: true,
				verified: action === 'confirm',
				dismissedForever: action === 'dismiss_forever' || Boolean(dismissForeverFlag),
				tahunAjar,
				currentFingerprint,
				summary,
				_fallback: true,
			});
		}
		if (readErr) throw readErr;

		const prevMap = existingRow?.value && typeof existingRow.value === 'object' ? existingRow.value : {};
		const prevRecord = prevMap[tahunAjar] && typeof prevMap[tahunAjar] === 'object' ? prevMap[tahunAjar] : {};

		const verificationRecord =
			action === 'dismiss_forever'
				? {
						...prevRecord,
						verified: Boolean(prevRecord.verified && prevRecord.fingerprint === currentFingerprint),
						dismissed_forever: dismissForeverFlag !== undefined ? Boolean(dismissForeverFlag) : true,
						dismissed_at: new Date().toISOString(),
						user_name: auth.userName || prevRecord.user_name || '',
				  }
				: {
						verified: true,
						verified_at: new Date().toISOString(),
						fingerprint: currentFingerprint,
						total_hari: summary.totalHari,
						total_sesi: summary.totalSesi,
						total_jp: summary.totalJP,
						dismissed_forever:
							dismissForeverFlag !== undefined
								? Boolean(dismissForeverFlag)
								: Boolean(prevRecord.dismissed_forever),
						user_name: auth.userName || '',
				  };

		const nextMap = {
			...prevMap,
			[tahunAjar]: verificationRecord,
		};

		const { error: upsertErr } = await db
			.from('app_settings')
			.upsert(
				{
					key,
					value: nextMap,
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'key' }
			);

		if (upsertErr) throw upsertErr;

		return NextResponse.json({
			success: true,
			verified: Boolean(verificationRecord.verified),
			dismissedForever: Boolean(verificationRecord.dismissed_forever),
			tahunAjar,
			currentFingerprint,
			summary,
			verification: verificationRecord,
		});
	} catch (error) {
		console.error('POST /api/jadwal/verify error:', error);
		return NextResponse.json({ error: 'Gagal menyimpan konfirmasi jadwal.' }, { status: 500 });
	}
}
