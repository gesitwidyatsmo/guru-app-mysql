import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getTaskDisplayTitle, isValidScore } from '@/lib/penilaianUtils';

/**
 * Audit & pembersihan entri nilai_siswa milik siswa berstatus non-aktif (Boyong/Keluar/Lulus)
 * agar tidak mengotori rekap nilai atau tugas yang berjalan.
 */
async function resolveAuth(request) {
	let role = request.headers.get('x-user-role');
	let userId = request.headers.get('x-user-id');
	if (!role || !userId) {
		const supabase = await createClient();
		const { data: { user } } = await supabase.auth.getUser();
		if (user) {
			const db = supabaseAdmin || supabase;
			const { data: profile } = await db
				.from('users')
				.select('role, id_user')
				.eq('id_user', user.id)
				.maybeSingle();
			if (profile) {
				role = role || profile.role;
				userId = userId || profile.id_user;
			}
		}
	}
	return { role, userId };
}

export async function GET(request) {
	try {
		const { role } = await resolveAuth(request);
		if (role !== 'Admin' && role !== 'Kurikulum') {
			return NextResponse.json({ error: 'Akses Ditolak (Khusus Admin & Kurikulum)' }, { status: 403 });
		}

		const { searchParams } = new URL(request.url);
		const tahunAjar = searchParams.get('tahun_ajar');
		const semester = searchParams.get('semester');
		const kelas = searchParams.get('kelas');

		const db = supabaseAdmin || (await createClient());

		// Ambil seluruh siswa non-aktif (Boyong, Pindah, Keluar, Lulus, Non-Aktif)
		let siswaQuery = db
			.from('siswa')
			.select('id, nis, nama_lengkap, kelas, status')
			.neq('status', 'Aktif');
		if (kelas && kelas !== 'Semua') {
			siswaQuery = siswaQuery.eq('kelas', kelas);
		}
		const { data: nonActiveStudents, error: siswaErr } = await siswaQuery;
		if (siswaErr) throw siswaErr;

		if (!nonActiveStudents || nonActiveStudents.length === 0) {
			return NextResponse.json({ items: [], totalRows: 0, zeroScoreRows: 0 });
		}

		const studentById = new Map(nonActiveStudents.map((s) => [String(s.id), s]));
		const nonActiveIds = nonActiveStudents.map((s) => s.id);

		let scoreQuery = db
			.from('nilai_siswa')
			.select(`
				id,
				tugas_id,
				siswa_id,
				nama_siswa,
				nilai,
				nilai_tugas!inner (
					tugas_id,
					kategori,
					deskripsi,
					type,
					kelas,
					mapel,
					tanggal,
					tahun_ajar,
					semester
				)
			`)
			.in('siswa_id', nonActiveIds);

		if (tahunAjar) scoreQuery = scoreQuery.eq('nilai_tugas.tahun_ajar', tahunAjar);
		if (semester) {
			const semNum = parseInt(semester, 10);
			if (!Number.isNaN(semNum)) scoreQuery = scoreQuery.eq('nilai_tugas.semester', semNum);
		}
		if (kelas && kelas !== 'Semua') {
			scoreQuery = scoreQuery.eq('nilai_tugas.kelas', kelas);
		}

		const { data: rows, error: scoreErr } = await scoreQuery;
		if (scoreErr) throw scoreErr;

		const items = (rows || []).map((r) => {
			const stu = studentById.get(String(r.siswa_id));
			return {
				id: r.id,
				tugas_id: r.tugas_id,
				siswa_id: r.siswa_id,
				nama_siswa: stu?.nama_lengkap || r.nama_siswa,
				nis: stu?.nis || '-',
				status_siswa: stu?.status || 'Non-Aktif',
				kelas: r.nilai_tugas?.kelas || stu?.kelas || '-',
				mapel: r.nilai_tugas?.mapel || '-',
				judul_tugas: getTaskDisplayTitle(r.nilai_tugas),
				tanggal: r.nilai_tugas?.tanggal || '',
				nilai: isValidScore(r.nilai) ? Number(r.nilai) : null,
			};
		});

		const zeroScoreRows = items.filter((item) => item.nilai === 0).length;

		return NextResponse.json({
			items,
			totalRows: items.length,
			zeroScoreRows,
		});
	} catch (error) {
		console.error('GET cleanup-boyong error:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function DELETE(request) {
	try {
		const { role } = await resolveAuth(request);
		if (role !== 'Admin' && role !== 'Kurikulum') {
			return NextResponse.json({ error: 'Akses Ditolak (Khusus Admin & Kurikulum)' }, { status: 403 });
		}

		const body = await request.json().catch(() => ({}));
		const { ids = [] } = body;

		if (!Array.isArray(ids) || ids.length === 0) {
			return NextResponse.json({ error: 'Daftar ID nilai yang akan dibersihkan wajib diisi' }, { status: 400 });
		}

		const db = supabaseAdmin || (await createClient());

		// Pastikan hanya menghapus nilai milik siswa berstatus != 'Aktif'
		const { data: candidateRows, error: fetchErr } = await db
			.from('nilai_siswa')
			.select('id, siswa_id')
			.in('id', ids);
		if (fetchErr) throw fetchErr;

		const candidateStudentIds = [...new Set((candidateRows || []).map((r) => r.siswa_id).filter(Boolean))];
		if (candidateStudentIds.length === 0) {
			return NextResponse.json({ success: true, deletedCount: 0 });
		}

		const { data: nonActiveCheck, error: stuErr } = await db
			.from('siswa')
			.select('id, status')
			.in('id', candidateStudentIds)
			.neq('status', 'Aktif');
		if (stuErr) throw stuErr;

		const safeStudentIdSet = new Set((nonActiveCheck || []).map((s) => String(s.id)));
		const safeRowIds = (candidateRows || [])
			.filter((r) => safeStudentIdSet.has(String(r.siswa_id)))
			.map((r) => r.id);

		if (safeRowIds.length === 0) {
			return NextResponse.json({ success: true, deletedCount: 0 });
		}

		const { error: delErr } = await db.from('nilai_siswa').delete().in('id', safeRowIds);
		if (delErr) throw delErr;

		return NextResponse.json({
			success: true,
			deletedCount: safeRowIds.length,
			message: `${safeRowIds.length} entri nilai siswa non-aktif berhasil dibersihkan`,
		});
	} catch (error) {
		console.error('DELETE cleanup-boyong error:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
