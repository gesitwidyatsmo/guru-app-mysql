import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import {
	computeNormalizedTutorialOrder,
	computeTutorialOrderUpdates,
	getVideoEmbedInfo,
	normalizeTutorialSteps,
	normalizeTutorialVideos,
} from '@/lib/tutorialUtils';

const TUTORIAL_MANAGER_ROLES = new Set(['Admin', 'Superadmin', 'Kurikulum']);

function formatTutorialRow(row) {
	return {
		...row,
		langkah: normalizeTutorialSteps(row.langkah),
		videos: normalizeTutorialVideos(row.videos, false),
	};
}

async function handleUpdate(req, context) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}
		if (!TUTORIAL_MANAGER_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Admin atau Kurikulum yang dapat mengubah tutorial.' },
				{ status: 403 }
			);
		}

		const { id } = await context.params;
		if (!id) {
			return NextResponse.json({ error: 'ID tutorial tidak valid.' }, { status: 400 });
		}

		const body = await req.json();
		const updates = {};

		if (body.judul !== undefined) {
			const cleanJudul = String(body.judul || '').trim();
			if (!cleanJudul) {
				return NextResponse.json({ error: 'Judul tutorial tidak boleh kosong.' }, { status: 400 });
			}
			updates.judul = cleanJudul;
		}

		if (body.kategori !== undefined) {
			updates.kategori = String(body.kategori || 'Umum').trim() || 'Umum';
		}

		if (body.target_role !== undefined) {
			updates.target_role = String(body.target_role || 'Semua').trim() || 'Semua';
		}

		if (body.deskripsi !== undefined) {
			updates.deskripsi = String(body.deskripsi || '').trim();
		}

		if (body.langkah !== undefined) {
			updates.langkah = normalizeTutorialSteps(body.langkah);
		}

		if (body.videos !== undefined) {
			const videos = normalizeTutorialVideos(body.videos, false);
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
			updates.videos = videos;
		}

		let otherOrderUpdates = [];

		if (body.urutan !== undefined) {
			const { data: allRows, error: fetchAllError } = await supabaseAdmin
				.from('tutorials')
				.select('id, urutan, created_at')
				.order('urutan', { ascending: true })
				.order('created_at', { ascending: true });

			if (fetchAllError) throw fetchAllError;

			const existsInRows = (allRows || []).some((row) => String(row.id) === String(id));
			if (!existsInRows) {
				return NextResponse.json({ error: 'Tutorial tidak ditemukan.' }, { status: 404 });
			}

			const { finalTargetUrutan, changedItems } = computeTutorialOrderUpdates(
				allRows || [],
				id,
				body.urutan
			);
			updates.urutan = finalTargetUrutan;
			otherOrderUpdates = changedItems.filter((item) => String(item.id) !== String(id));
		}

		if (body.is_published !== undefined) {
			updates.is_published = Boolean(body.is_published);
		}

		if (Object.keys(updates).length === 0) {
			return NextResponse.json({ error: 'Tidak ada data yang diperbarui.' }, { status: 400 });
		}

		const { data, error } = await supabaseAdmin
			.from('tutorials')
			.update(updates)
			.eq('id', id)
			.select('*')
			.maybeSingle();

		if (error) throw error;
		if (!data) {
			return NextResponse.json({ error: 'Tutorial tidak ditemukan.' }, { status: 404 });
		}

		if (otherOrderUpdates.length > 0) {
			const reorderResults = await Promise.all(
				otherOrderUpdates.map((item) =>
					supabaseAdmin
						.from('tutorials')
						.update({ urutan: item.urutan })
						.eq('id', item.id)
				)
			);
			const reorderErr = reorderResults.find((r) => r.error)?.error;
			if (reorderErr) throw reorderErr;
		}

		return NextResponse.json({ tutorial: formatTutorialRow(data) }, { status: 200 });
	} catch (error) {
		console.error('PATCH /api/tutorials/[id] error:', error);
		return NextResponse.json(
			{ error: error?.message || 'Gagal memperbarui tutorial.' },
			{ status: 500 }
		);
	}
}

export async function PATCH(req, context) {
	return handleUpdate(req, context);
}

export async function PUT(req, context) {
	return handleUpdate(req, context);
}

export async function DELETE(req, context) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}
		if (!TUTORIAL_MANAGER_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Admin atau Kurikulum yang dapat menghapus tutorial.' },
				{ status: 403 }
			);
		}

		const { id } = await context.params;
		if (!id) {
			return NextResponse.json({ error: 'ID tutorial tidak valid.' }, { status: 400 });
		}

		const { data, error } = await supabaseAdmin
			.from('tutorials')
			.delete()
			.eq('id', id)
			.select('id')
			.maybeSingle();

		if (error) throw error;
		if (!data) {
			return NextResponse.json({ error: 'Tutorial tidak ditemukan.' }, { status: 404 });
		}

		const { data: remainingRows, error: remainingError } = await supabaseAdmin
			.from('tutorials')
			.select('id, urutan, created_at')
			.order('urutan', { ascending: true })
			.order('created_at', { ascending: true });

		if (remainingError) throw remainingError;

		const normalizeUpdates = computeNormalizedTutorialOrder(remainingRows || []);
		if (normalizeUpdates.length > 0) {
			const reorderResults = await Promise.all(
				normalizeUpdates.map((item) =>
					supabaseAdmin
						.from('tutorials')
						.update({ urutan: item.urutan })
						.eq('id', item.id)
				)
			);
			const reorderErr = reorderResults.find((r) => r.error)?.error;
			if (reorderErr) throw reorderErr;
		}

		return NextResponse.json({ success: true, id: data.id }, { status: 200 });
	} catch (error) {
		console.error('DELETE /api/tutorials/[id] error:', error);
		return NextResponse.json(
			{ error: error?.message || 'Gagal menghapus tutorial.' },
			{ status: 500 }
		);
	}
}
