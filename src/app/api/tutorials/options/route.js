import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getERaporAuth } from '@/lib/eraporAuth';
import {
	TUTORIAL_CATEGORIES,
	TUTORIAL_TARGET_ROLES,
	sanitizeOptionList,
} from '@/lib/tutorialUtils';

const TUTORIAL_MANAGER_ROLES = new Set(['Admin', 'Superadmin', 'Kurikulum']);
const SETTINGS_KEY = 'tutorial_options';

function buildDefaultOptions() {
	return {
		categories: [...TUTORIAL_CATEGORIES],
		target_roles: [...TUTORIAL_TARGET_ROLES],
	};
}

function normalizeOptionsValue(val) {
	if (!val || typeof val !== 'object') return buildDefaultOptions();
	return {
		categories: sanitizeOptionList(val.categories, TUTORIAL_CATEGORIES),
		target_roles: sanitizeOptionList(val.target_roles, TUTORIAL_TARGET_ROLES),
	};
}

export async function GET(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}

		const { data, error } = await supabaseAdmin
			.from('app_settings')
			.select('value')
			.eq('key', SETTINGS_KEY)
			.maybeSingle();

		if (error) {
			if (error.code === '42P01' || error.message?.includes('does not exist')) {
				return NextResponse.json({ options: buildDefaultOptions(), fallback: true }, { status: 200 });
			}
			throw error;
		}

		return NextResponse.json(
			{ options: normalizeOptionsValue(data?.value) },
			{ status: 200 }
		);
	} catch (error) {
		console.error('GET /api/tutorials/options error:', error);
		return NextResponse.json(
			{ error: error?.message || 'Gagal memuat opsi kategori dan target peran.' },
			{ status: 500 }
		);
	}
}

export async function PUT(req) {
	try {
		const auth = await getERaporAuth(req, supabaseAdmin);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Harap login terlebih dahulu.' }, { status: 401 });
		}
		if (!TUTORIAL_MANAGER_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Admin atau Kurikulum yang dapat mengubah kategori & target peran.' },
				{ status: 403 }
			);
		}

		const body = await req.json();
		const categories = sanitizeOptionList(body?.categories, []);
		const target_roles = sanitizeOptionList(body?.target_roles, []);

		if (categories.length === 0) {
			return NextResponse.json({ error: 'Minimal harus ada 1 pilihan kategori.' }, { status: 400 });
		}
		if (target_roles.length === 0) {
			return NextResponse.json({ error: 'Minimal harus ada 1 pilihan target peran.' }, { status: 400 });
		}

		const value = { categories, target_roles };

		const { error } = await supabaseAdmin
			.from('app_settings')
			.upsert(
				{
					key: SETTINGS_KEY,
					value,
					updated_at: new Date().toISOString(),
				},
				{ onConflict: 'key' }
			);

		if (error) throw error;

		return NextResponse.json({ success: true, options: value }, { status: 200 });
	} catch (error) {
		console.error('PUT /api/tutorials/options error:', error);
		return NextResponse.json(
			{ error: error?.message || 'Gagal menyimpan opsi kategori dan target peran.' },
			{ status: 500 }
		);
	}
}
