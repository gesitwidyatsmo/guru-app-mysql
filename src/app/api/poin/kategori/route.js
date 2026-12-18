import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getVerifiedApiAuth } from '@/lib/apiAuth';
import {
	DEFAULT_POIN_KATEGORI_POSITIF,
	DEFAULT_POIN_KATEGORI_NEGATIF,
	DEFAULT_POIN_BADGES,
} from '@/lib/poinKategoriDefaults';

export const dynamic = 'force-dynamic';

function mapKategoriRow(row, includeTingkat = false) {
	const base = {
		id: String(row.id),
		kategori_kode: row.kategori_kode,
		kategori: row.kategori,
		aktivitas: row.aktivitas,
		bobot_default: parseInt(row.bobot_default ?? 0, 10) || 0,
		deskripsi: row.deskripsi || '',
		icon: row.icon || '',
	};
	if (includeTingkat) {
		base.tingkat = row.tingkat || 'Ringan';
	}
	return base;
}

function mapBadgeRow(row) {
	return {
		id: String(row.id),
		badge_kode: row.badge_kode,
		badge_nama: row.badge_nama,
		badge_emoji: row.badge_emoji || '',
		kategori: row.kategori,
		deskripsi: row.deskripsi || '',
		syarat: row.syarat || '',
	};
}

// =====================
// GET - Ambil Kategori Poin (Positif & Negatif) & Badge dari MySQL
// =====================
export async function GET(req) {
	try {
		const auth = await getVerifiedApiAuth(req);
		if (!auth?.userId) {
			return NextResponse.json(
				{ error: 'Unauthorized: Sesi login tidak valid atau telah berakhir.' },
				{ status: 401 }
			);
		}

		const { searchParams } = new URL(req.url);
		const tipe = searchParams.get('tipe'); // 'positif' atau 'negatif'

		let positif = [];
		let negatif = [];
		let badges = [];

		try {
			const [{ data: katRows, error: katErr }, { data: badgeRows, error: badgeErr }] = await Promise.all([
				supabaseAdmin
					.from('poin_kategori')
					.select('id, tipe, kategori_kode, kategori, aktivitas, bobot_default, tingkat, deskripsi, icon, urutan')
					.eq('is_active', true)
					.order('urutan', { ascending: true })
					.order('id', { ascending: true }),
				supabaseAdmin
					.from('poin_badges')
					.select('id, badge_kode, badge_nama, badge_emoji, kategori, deskripsi, syarat, urutan')
					.eq('is_active', true)
					.order('urutan', { ascending: true })
					.order('id', { ascending: true }),
			]);

			if (!katErr && Array.isArray(katRows) && katRows.length > 0) {
				for (const row of katRows) {
					if (row.tipe === 'positif') {
						positif.push(mapKategoriRow(row, false));
					} else if (row.tipe === 'negatif') {
						negatif.push(mapKategoriRow(row, true));
					}
				}
			}

			if (!badgeErr && Array.isArray(badgeRows) && badgeRows.length > 0) {
				badges = badgeRows.map(mapBadgeRow);
			}
		} catch (dbErr) {
			console.warn('Fallback ke default kategori poin karena tabel MySQL belum siap:', dbErr?.message || dbErr);
		}

		if (positif.length === 0) positif = DEFAULT_POIN_KATEGORI_POSITIF;
		if (negatif.length === 0) negatif = DEFAULT_POIN_KATEGORI_NEGATIF;
		if (badges.length === 0) badges = DEFAULT_POIN_BADGES;

		if (tipe === 'positif') {
			return NextResponse.json(positif);
		}
		if (tipe === 'negatif') {
			return NextResponse.json(negatif);
		}

		return NextResponse.json({ positif, negatif, badges });
	} catch (error) {
		console.error('❌ Error GET kategori poin:', error);
		return NextResponse.json({ error: 'Gagal mengambil data kategori' }, { status: 500 });
	}
}
