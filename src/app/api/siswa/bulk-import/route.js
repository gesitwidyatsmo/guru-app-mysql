import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { createClient } from '@/utils/supabase/server';
import { getERaporAuth, requireERaporRole, READ_ONLY_ERAPOR_ROLES, requireSiswaClassWriteAccess, SISWA_WRITE_PRIVILEGED_ROLES } from '@/lib/eraporAuth';
import { parseBulkSiswaImportFormData } from '@/lib/siswaImportUtils';

const ALLOWED_BULK_IMPORT_ROLES = new Set([...SISWA_WRITE_PRIVILEGED_ROLES, 'Guru', 'Wali Kelas']);

// --- METHOD POST (Tambah Data Bulk) ---
export async function POST(request) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, db);
		const authErr = requireERaporRole(auth, ALLOWED_BULK_IMPORT_ROLES);
		if (authErr) return authErr;

		if (READ_ONLY_ERAPOR_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Kepala Sekolah bersifat hanya-baca.' },
				{ status: 403 }
			);
		}

		const formData = await request.formData();
		const parsed = await parseBulkSiswaImportFormData(formData);
		if (parsed.error) {
			return NextResponse.json({ error: parsed.error }, { status: parsed.status || 400 });
		}

		const classWriteErr = await requireSiswaClassWriteAccess(db, auth, parsed.kelasTarget, {
			allowKesiswaan: true,
			forbiddenMessage:
				'Akses Ditolak: Impor massal siswa hanya untuk Admin, Kurikulum, Kesiswaan, atau Wali Kelas rombel tujuan.',
		});
		if (classWriteErr) return classWriteErr;

		const { error } = await db.from('siswa').insert(parsed.studentsToInsert);
		if (error) throw error;

		return NextResponse.json({
			success: true,
			message: 'Berhasil import data',
			total_uploaded: parsed.studentsToInsert.length,
		});
	} catch (error) {
		console.error('API Error:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
