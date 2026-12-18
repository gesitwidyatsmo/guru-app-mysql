import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, requireERaporRole, requireERaporWriteAccess } from '@/lib/eraporAuth';
import { normalizeKkaConfig } from '@/lib/eraporEkskulUtils';

export const dynamic = 'force-dynamic';

const KKA_SETTINGS_KEY = 'rapor_kka_config';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { data, error } = await supabase
			.from('app_settings')
			.select('value')
			.eq('key', KKA_SETTINGS_KEY)
			.maybeSingle();

		if (error) throw error;

		return NextResponse.json(normalizeKkaConfig(data?.value));
	} catch (error) {
		console.error('Error GET /api/erapor/kka-config:', error);
		return NextResponse.json({ error: error.message || 'Gagal memuat konfigurasi KKA.' }, { status: 500 });
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth, EDIT_PRIVILEGED_ROLES);
		if (authError) return authError;

		const body = await request.json();
		const normalized = normalizeKkaConfig(body);

		// Validasi urutan ambang batas nilai agar tidak tumpang tindih
		const sbRule = normalized.rules.find((r) => r.key === 'sangat_baik');
		const bRule = normalized.rules.find((r) => r.key === 'baik');
		const cRule = normalized.rules.find((r) => r.key === 'cukup');
		if (
			sbRule &&
			bRule &&
			cRule &&
			(sbRule.min_score <= bRule.min_score || bRule.min_score <= cRule.min_score || cRule.min_score <= 0)
		) {
			return NextResponse.json(
				{
					error:
						'Batas minimum nilai harus berurutan menurun: Sangat Baik > Baik > Cukup > 0.',
				},
				{ status: 400 }
			);
		}

		const { error } = await supabase.from('app_settings').upsert(
			{
				key: KKA_SETTINGS_KEY,
				value: normalized,
				updated_at: new Date().toISOString(),
			},
			{ onConflict: 'key' }
		);
		if (error) throw error;

		return NextResponse.json({
			success: true,
			config: normalized,
			message: 'Konfigurasi ekstrakurikuler KKA berhasil disimpan.',
		});
	} catch (error) {
		console.error('Error POST /api/erapor/kka-config:', error);
		return NextResponse.json({ error: error.message || 'Gagal menyimpan konfigurasi KKA.' }, { status: 500 });
	}
}
