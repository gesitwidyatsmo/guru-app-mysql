import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import {
	TUTORIAL_CATEGORIES,
	TUTORIAL_TARGET_ROLES,
	computeTutorialOrderUpdates,
	getVideoEmbedInfo,
	normalizeTutorialSteps,
	normalizeTutorialVideos,
	sanitizeOptionList,
} from '@/lib/tutorialUtils';

const TUTORIAL_MANAGER_ROLES = new Set(['Admin', 'Superadmin', 'Kurikulum']);

function isMissingTableError(error) {
	const code = String(error?.code || '');
	const msg = String(error?.message || '').toLowerCase();
	return (
		code === '42P01' ||
		code === 'PGRST205' ||
		(msg.includes('tutorials') && (msg.includes('does not exist') || msg.includes('schema cache')))
	);
}

function formatTutorialRow(row) {
	return {
		...row,
		langkah: normalizeTutorialSteps(row.langkah),
		videos: normalizeTutorialVideos(row.videos, false),
	};
}

export async function GET(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}

		const { searchParams } = new URL(req.url);
		const wantAll = searchParams.get('all') === 'true';
		const canManage = TUTORIAL_MANAGER_ROLES.has(auth.role);
		const includeUnpublished = wantAll && canManage;

		let query = supabaseAdmin
			.from('tutorials')
			.select('*')
			.order('urutan', { ascending: true })
			.order('created_at', { ascending: true });

		if (!includeUnpublished) {
			query = query.eq('is_published', true);
		}

		const [{ data, error }, { data: optRow }] = await Promise.all([
			query,
			supabaseAdmin
				.from('app_settings')
				.select('value')
				.eq('key', 'tutorial_options')
				.maybeSingle(),
		]);

		const options = {
			categories: sanitizeOptionList(optRow?.value?.categories, TUTORIAL_CATEGORIES),
			target_roles: sanitizeOptionList(optRow?.value?.target_roles, TUTORIAL_TARGET_ROLES),
		};

		if (error) {
			if (isMissingTableError(error)) {
				return NextResponse.json(
					{
						tutorials: [],
						options,
						tableReady: false,
						message: 'Tabel tutorials belum dibuat di database. Jalankan file migrasi 20261204_add_tutorials_table.sql di Supabase SQL Editor.',
					},
					{ status: 200 }
				);
			}
			throw error;
		}

		return NextResponse.json(
			{
				tutorials: (data || []).map(formatTutorialRow),
				options,
				tableReady: true,
			},
			{ status: 200 }
		);
	} catch (error) {
		console.error('GET /api/tutorials error:', error);
		return NextResponse.json(
			{ error: error?.message || 'Gagal memuat daftar tutorial.' },
			{ status: 500 }
		);
	}
}

export async function POST(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}
		if (!TUTORIAL_MANAGER_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Admin atau Kurikulum yang dapat menambah tutorial.' },
				{ status: 403 }
			);
		}

		const body = await req.json();
		const judul = String(body?.judul || '').trim();
		if (!judul) {
			return NextResponse.json({ error: 'Judul tutorial wajib diisi.' }, { status: 400 });
		}

		const kategori = String(body?.kategori || 'Umum').trim() || 'Umum';
		const target_role = String(body?.target_role || 'Semua').trim() || 'Semua';
		const deskripsi = String(body?.deskripsi || '').trim();
		const langkah = normalizeTutorialSteps(body?.langkah);
		const videos = normalizeTutorialVideos(body?.videos, false);

		for (let i = 0; i < videos.length; i += 1) {
			const embedInfo = getVideoEmbedInfo(videos[i].url);
			if (!embedInfo.isValid) {
				return NextResponse.json(
					{
						error: `Link video ke-${i + 1} ("${videos[i].judul}") tidak dikenali. Gunakan link Google Drive atau YouTube yang valid.`,
					},
					{ status: 400 }
				);
			}
		}

		const parsedUrutan = Number.parseInt(body?.urutan, 10);
		const desiredUrutan = Number.isFinite(parsedUrutan) && parsedUrutan > 0 ? parsedUrutan : null;
		const is_published = body?.is_published !== false;

		const { data: existingRows, error: existingError } = await supabaseAdmin
			.from('tutorials')
			.select('id, urutan, created_at')
			.order('urutan', { ascending: true })
			.order('created_at', { ascending: true });

		if (existingError) {
			if (isMissingTableError(existingError)) {
				return NextResponse.json(
					{ error: 'Tabel tutorials belum dibuat. Jalankan migrasi SQL terlebih dahulu.' },
					{ status: 503 }
				);
			}
			throw existingError;
		}

		const safeExisting = Array.isArray(existingRows) ? existingRows : [];
		const initialUrutan = safeExisting.length + 1;

		const { data, error } = await supabaseAdmin
			.from('tutorials')
			.insert([
				{
					judul,
					kategori,
					target_role,
					deskripsi,
					langkah,
					videos,
					urutan: initialUrutan,
					is_published,
					created_by: auth.userId,
				},
			])
			.select('*')
			.single();

		if (error) {
			if (isMissingTableError(error)) {
				return NextResponse.json(
					{ error: 'Tabel tutorials belum dibuat. Jalankan migrasi SQL terlebih dahulu.' },
					{ status: 503 }
				);
			}
			throw error;
		}

		const { finalTargetUrutan, changedItems } = computeTutorialOrderUpdates(
			[...safeExisting, { id: data.id, urutan: data.urutan, created_at: data.created_at }],
			data.id,
			desiredUrutan ?? initialUrutan
		);

		if (changedItems.length > 0) {
			const reorderResults = await Promise.all(
				changedItems.map((item) =>
					supabaseAdmin
						.from('tutorials')
						.update({ urutan: item.urutan })
						.eq('id', item.id)
				)
			);
			const reorderErr = reorderResults.find((r) => r.error)?.error;
			if (reorderErr) throw reorderErr;
		}

		return NextResponse.json(
			{ tutorial: formatTutorialRow({ ...data, urutan: finalTargetUrutan }) },
			{ status: 201 }
		);
	} catch (error) {
		console.error('POST /api/tutorials error:', error);
		return NextResponse.json(
			{ error: error?.message || 'Gagal menyimpan tutorial baru.' },
			{ status: 500 }
		);
	}
}
