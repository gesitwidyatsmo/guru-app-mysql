import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';

const getAuthData = (request) => {
	const role = request.headers.get('x-user-role');
	const id = request.headers.get('x-user-id');
	const name = request.headers.get('x-user-name');
	if (!role || !id) return null;
	return { role, id, name: decodeURIComponent(name || '') };
};

export async function GET(request) {
	const auth = getAuthData(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	try {
		const { searchParams } = new URL(request.url);
		const id = searchParams.get('id');
		const summary = searchParams.get('summary') === '1' || searchParams.get('summary') === 'true';

		const supabase = await createClient();

		if (id) {
			const { data: task, error } = await supabase.from('tugas_online').select('*').eq('id', id).single();
			
			if (error || !task) return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });
			
			const parsedSoal = typeof task.soal === 'string' ? JSON.parse(task.soal) : task.soal;

			return NextResponse.json({
				id: task.id,
				pin: task.pin,
				judul: task.judul,
				mapel: task.mapel,
				materi: task.materi,
				tipe_soal: task.tipe_soal,
				soal: typeof task.soal === 'string' ? task.soal : JSON.stringify(task.soal),
				kategori: parsedSoal?.kategori || 'Formatif',
				type: parsedSoal?.type || 'Tugas Online',
				createdAt: task.created_at,
				createdBy: task.created_by,
			});
		}

		// List tasks (gunakan ?summary=1 pada dashboard agar tidak menarik blob JSON 'soal' yang besar)
		const selectCols = summary ? 'id, pin, judul, mapel, materi, tipe_soal, created_at, created_by' : '*';
		const { data: tasks, error } = await supabase.from('tugas_online').select(selectCols).order('created_at', { ascending: false });
		if (error) throw error;

		const formattedTasks = (tasks || []).map(task => {
			if (summary) {
				return {
					id: task.id,
					pin: task.pin,
					judul: task.judul,
					mapel: task.mapel,
					materi: task.materi,
					tipe_soal: task.tipe_soal,
					createdAt: task.created_at,
					createdBy: task.created_by,
				};
			}
			const parsedSoal = typeof task.soal === 'string' ? JSON.parse(task.soal) : task.soal;
			return {
				id: task.id,
				pin: task.pin,
				judul: task.judul,
				mapel: task.mapel,
				materi: task.materi,
				tipe_soal: task.tipe_soal,
				soal: typeof task.soal === 'string' ? task.soal : JSON.stringify(task.soal),
				kategori: parsedSoal?.kategori || 'Formatif',
				type: parsedSoal?.type || 'Tugas Online',
				createdAt: task.created_at,
				createdBy: task.created_by,
			};
		});

		return NextResponse.json(formattedTasks);
	} catch (error) {
		console.error('API Error:', error);
		return NextResponse.json({ error: 'Gagal mengambil data tugas' }, { status: 500 });
	}
}

export async function POST(request) {
	const auth = getAuthData(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	try {
		const body = await request.json();
		const { judul, mapel, materi, tipe_soal, kategori, type, soal } = body;

		if (!judul || !tipe_soal || !soal) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		const pin = Math.random().toString(36).substring(2, 8).toUpperCase();
		const newId = Date.now().toString();

		const supabase = await createClient();

		const finalSoal = typeof soal === 'object' && soal !== null ? { ...soal, kategori: kategori || 'Formatif', type: type || 'Tugas Online' } : soal;

		const { error } = await supabase.from('tugas_online').insert({
			id: newId,
			pin: pin,
			judul: judul,
			mapel: mapel || '',
			materi: materi || '',
			tipe_soal: tipe_soal,
			soal: finalSoal,
			created_by: auth.name || auth.id,
		});

		if (error) throw error;

		return NextResponse.json({ message: 'Tugas berhasil dibuat', pin }, { status: 201 });
	} catch (error) {
		console.error('API Error POST:', error);
		return NextResponse.json({ error: 'Gagal membuat tugas' }, { status: 500 });
	}
}

export async function DELETE(request) {
	const auth = getAuthData(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	try {
		const { searchParams } = new URL(request.url);
		const id = searchParams.get('id');

		if (!id) return NextResponse.json({ error: 'ID tidak ditemukan' }, { status: 400 });

		const supabase = await createClient();

		const { data: rowToDelete, error: fetchError } = await supabase
			.from('tugas_online')
			.select('id, pin, created_by')
			.eq('id', id)
			.single();
		if (fetchError || !rowToDelete) return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });

		const isPrivileged = auth.role === 'Admin' || auth.role === 'Kurikulum';
		const isOwner =
			rowToDelete.created_by &&
			(rowToDelete.created_by === auth.id || rowToDelete.created_by === auth.name);
		if (!isPrivileged && !isOwner) {
			return NextResponse.json({ error: 'Forbidden: Anda tidak berhak menghapus tugas ini' }, { status: 403 });
		}

		// Bersihkan data nilai tersinkronisasi dan pengumpulan terkait PIN ini
		if (rowToDelete.pin) {
			const pinUpper = String(rowToDelete.pin).toUpperCase();
			await supabaseAdmin.from('nilai_siswa').delete().like('tugas_id', `TGS-ONLINE-${pinUpper}-%`);
			await supabaseAdmin.from('nilai_tugas').delete().like('tugas_id', `TGS-ONLINE-${pinUpper}-%`);
			await supabaseAdmin.from('pengumpulan_tugas').delete().eq('pin', pinUpper);
		}

		const { error: deleteError } = await supabaseAdmin.from('tugas_online').delete().eq('id', id);
		if (deleteError) throw deleteError;

		return NextResponse.json({ message: 'Tugas berhasil dihapus' }, { status: 200 });
	} catch (error) {
		console.error('API Error DELETE:', error);
		return NextResponse.json({ error: 'Gagal menghapus tugas' }, { status: 500 });
	}
}

export async function PUT(request) {
	const auth = getAuthData(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	try {
		const body = await request.json();
		const { id, judul, mapel, materi, tipe_soal, kategori, type, soal } = body;

		if (!id || !judul || !tipe_soal || !soal) {
			return NextResponse.json({ error: 'Data tidak lengkap' }, { status: 400 });
		}

		const supabase = await createClient();

		const { data: rowToUpdate, error: fetchError } = await supabase
			.from('tugas_online')
			.select('id, pin, soal, created_by')
			.eq('id', id)
			.single();
		if (fetchError || !rowToUpdate) return NextResponse.json({ error: 'Tugas tidak ditemukan' }, { status: 404 });

		const isPrivileged = auth.role === 'Admin' || auth.role === 'Kurikulum';
		const isOwner =
			rowToUpdate.created_by &&
			(rowToUpdate.created_by === auth.id || rowToUpdate.created_by === auth.name);
		if (!isPrivileged && !isOwner) {
			return NextResponse.json({ error: 'Forbidden: Anda tidak berhak mengubah tugas ini' }, { status: 403 });
		}

		let existingParsedSoal = null;
		try {
			existingParsedSoal = typeof rowToUpdate.soal === 'string' ? JSON.parse(rowToUpdate.soal) : rowToUpdate.soal;
		} catch (e) {}

		const preservedKategori = kategori || existingParsedSoal?.kategori || 'Formatif';
		const preservedType = type || existingParsedSoal?.type || 'Tugas Online';
		const finalSoal = typeof soal === 'object' && soal !== null
			? { ...soal, kategori: preservedKategori, type: preservedType }
			: soal;

		const updates = {
			judul: judul,
			mapel: mapel || '',
			materi: materi || '',
			tipe_soal: tipe_soal,
			soal: finalSoal,
		};

		const { error: updateError } = await supabaseAdmin.from('tugas_online').update(updates).eq('id', id);
		if (updateError) throw updateError;

		// Sinkronkan perubahan judul/mapel/kategori ke header nilai_tugas terkait
		if (rowToUpdate.pin) {
			const pinUpper = String(rowToUpdate.pin).toUpperCase();
			await supabaseAdmin
				.from('nilai_tugas')
				.update({
					deskripsi: judul,
					mapel: mapel || '',
					kategori: preservedKategori,
					type: preservedType,
				})
				.like('tugas_id', `TGS-ONLINE-${pinUpper}-%`);
		}

		return NextResponse.json({ message: 'Tugas berhasil diperbarui' }, { status: 200 });
	} catch (error) {
		console.error('API Error PUT:', error);
		return NextResponse.json({ error: 'Gagal memperbarui tugas' }, { status: 500 });
	}
}

export async function PATCH(request) {
	const auth = getAuthData(request);
	if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

	try {
		const body = await request.json();
		const { pin: rawPin, tugasId, judul, type, kategori } = body;

		let pin = rawPin ? String(rawPin).trim().toUpperCase() : '';
		if (!pin && tugasId) {
			const match = String(tugasId).trim().match(/^TGS-ONLINE-([^-]+)/i);
			if (match) pin = match[1].toUpperCase();
		}
		if (!pin) {
			return NextResponse.json({ error: 'PIN Tugas Online tidak valid' }, { status: 400 });
		}

		const db = supabaseAdmin || (await createClient());
		const { data: rowToUpdate, error: fetchError } = await db
			.from('tugas_online')
			.select('id, pin, judul, soal, created_by')
			.eq('pin', pin)
			.maybeSingle();

		if (fetchError || !rowToUpdate) {
			return NextResponse.json({ error: 'Tugas online induk tidak ditemukan' }, { status: 404 });
		}

		const isPrivileged = auth.role === 'Admin' || auth.role === 'Kurikulum';
		let isOwner = Boolean(
			rowToUpdate.created_by &&
				(rowToUpdate.created_by === auth.id || rowToUpdate.created_by === auth.name)
		);
		if (!isPrivileged && !isOwner && rowToUpdate.created_by && !rowToUpdate.created_by.startsWith('UID-')) {
			const { data: ownerRow } = await db
				.from('users')
				.select('id_user')
				.eq('nama_lengkap', rowToUpdate.created_by)
				.maybeSingle();
			if (ownerRow?.id_user === auth.id) isOwner = true;
		}
		if (!isPrivileged && !isOwner) {
			return NextResponse.json({ error: 'Forbidden: Anda tidak berhak mengubah tugas online ini' }, { status: 403 });
		}

		let parsedSoal = null;
		try {
			parsedSoal = typeof rowToUpdate.soal === 'string' ? JSON.parse(rowToUpdate.soal) : rowToUpdate.soal;
		} catch (e) {}

		const nextKategori = kategori || type || parsedSoal?.kategori || 'Formatif';
		const nextType = type || parsedSoal?.type || nextKategori;
		const nextJudul = judul ? String(judul).trim() : rowToUpdate.judul;

		const updatedSoal =
			parsedSoal && typeof parsedSoal === 'object'
				? { ...parsedSoal, kategori: nextKategori, type: nextType }
				: rowToUpdate.soal;

		const { error: updErr } = await db
			.from('tugas_online')
			.update({
				judul: nextJudul,
				soal: updatedSoal,
			})
			.eq('id', rowToUpdate.id);
		if (updErr) throw updErr;

		// Sinkronkan perubahan ke seluruh header kelas ber-PIN sama di nilai_tugas
		await db
			.from('nilai_tugas')
			.update({
				deskripsi: nextJudul,
				kategori: nextKategori,
				type: nextType,
			})
			.like('tugas_id', `TGS-ONLINE-${pin}-%`);

		return NextResponse.json({ success: true, message: 'Tugas online tersinkron' }, { status: 200 });
	} catch (error) {
		console.error('API Error PATCH:', error);
		return NextResponse.json({ error: 'Gagal menyinkronkan tugas online' }, { status: 500 });
	}
}
