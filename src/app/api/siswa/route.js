import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
	buildMassalDiterimaUpdates,
	normalizeDateInput,
} from '@/lib/siswaDiterimaUtils';
import {
	buildBulkUniformUpdates,
	sanitizeBiodataFieldsForDb,
	UNIFORM_ALLOWED_FIELDS,
} from '@/lib/siswaBiodataBulkUtils';
import { parseBulkSiswaImportFormData } from '@/lib/siswaImportUtils';
import {
	getERaporAuth,
	getWaliClassesForUser,
	PRIVILEGED_ROLES,
	requireSiswaClassWriteAccess,
} from '@/lib/eraporAuth';
import { fetchPeriodKbmAndJadwal, isMissingColumnError } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
	'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const SISWA_FULL_READ_ROLES = new Set([
	...PRIVILEGED_ROLES,
	'Kesiswaan',
	'Keamanan',
	'Keamanan Putra',
	'Keamanan Putri',
]);

async function mutateSiswaWithLegacyMirror(db, mode, payload, id = null, rawBody = null) {
	const mirrored = { ...payload };
	if ('no_hp' in mirrored && (mirrored.no_hp !== null || !rawBody?.telepon_siswa)) {
		mirrored.telepon_siswa = mirrored.no_hp;
	}
	if ('nama_wali' in mirrored && (mirrored.nama_wali !== null || !rawBody?.wali_siswa)) {
		mirrored.wali_siswa = mirrored.nama_wali;
	}

	const runMutation = (dataToSave) => {
		const baseQuery =
			mode === 'insert'
				? db.from('siswa').insert(dataToSave)
				: db.from('siswa').update(dataToSave).eq('id', id);
		return typeof baseQuery?.select === 'function' ? baseQuery.select('*') : baseQuery;
	};

	let { data, error } = await runMutation(mirrored);
	if (
		isMissingColumnError(error) &&
		('telepon_siswa' in mirrored || 'wali_siswa' in mirrored)
	) {
		const { telepon_siswa: _t, wali_siswa: _w, ...withoutLegacy } = mirrored;
		const retry = await runMutation(withoutLegacy);
		data = retry.data;
		error = retry.error;
	}
	return {
		data: Array.isArray(data) ? data : data ? [data] : null,
		error,
	};
}

// --- METHOD GET (Ambil Data) ---
export async function GET(req) {
	try {
		const { searchParams } = new URL(req.url);
		const kelas = searchParams.get('kelas');
		const status = searchParams.get('status');
		const genderParam = searchParams.get('gender') || searchParams.get('jenis_kelamin');
		const tahunAjarParam = searchParams.get('tahun_ajaran') || searchParams.get('tahun_ajar') || '';
		const semesterParam = searchParams.get('semester') ? parseInt(searchParams.get('semester'), 10) : null;

		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		const isAuthenticated = Boolean(auth?.userId && auth?.role);
		const role = auth?.role || null;
		const userId = auth?.userId || null;

		let allowedClasses = null;

		if (!isAuthenticated) {
			// Akses publik tanpa login hanya untuk dropdown nama siswa per kelas di portal /soal
			if (!kelas) {
				return NextResponse.json([]);
			}
		} else if ((role === 'Guru' || role === 'Wali Kelas') && userId) {
			const [periodData, waliClasses] = await Promise.all([
				fetchPeriodKbmAndJadwal(db, {
					tahunAjar: tahunAjarParam,
					semester: semesterParam,
					userId,
					selectFields: 'kelas, tahun_ajar, semester',
				}),
				getWaliClassesForUser(db, { userId, userName: auth.userName, tahunAjar: tahunAjarParam }),
			]);

			const kbmClasses = periodData.kbmRows.map((r) => r.kelas).filter(Boolean);
			const jdwClasses = periodData.jadwalRows.map((r) => r.kelas).filter(Boolean);
			const waliClassNames = (waliClasses || []).map((r) => r.nama_kelas).filter(Boolean);
			allowedClasses = [...new Set([...kbmClasses, ...jdwClasses, ...waliClassNames])];
		} else if (!SISWA_FULL_READ_ROLES.has(role)) {
			allowedClasses = [];
		}

		const selectColumns = isAuthenticated ? '*' : 'id, nama_lengkap, kelas, status, nomor_absen';

		const buildQuery = (includeAbsenOrder = true) => {
			let q = db.from('siswa').select(selectColumns);
			if (allowedClasses !== null) {
				if (allowedClasses.length === 0) return null;
				q = q.in('kelas', allowedClasses);
			}
			if (kelas) q = q.eq('kelas', kelas);
			if (status) q = q.eq('status', status);

			if (isAuthenticated) {
				// Filter gender otomatis berbasis role Keamanan atau parameter
				if (role === 'Keamanan Putra') {
					q = q.eq('jenis_kelamin', 'Laki-laki');
				} else if (role === 'Keamanan Putri') {
					q = q.eq('jenis_kelamin', 'Perempuan');
				} else if (genderParam && genderParam !== 'all') {
					q = q.eq('jenis_kelamin', genderParam);
				}
			}

			if (includeAbsenOrder) {
				return q.order('nomor_absen', { ascending: true, nullsFirst: false }).order('nama_lengkap', { ascending: true });
			}
			return q.order('nama_lengkap', { ascending: true });
		};

		let query = buildQuery(true);
		if (query === null) return NextResponse.json([]);

		let { data: siswaList, error } = await query;
		// Fallback jika kolom nomor_absen belum dimigrasikan di database
		if (error && (error.code === '42703' || error.message?.includes('nomor_absen'))) {
			if (!isAuthenticated) {
				const { data: fallbackMinimal, error: fbErr } = await db
					.from('siswa')
					.select('id, nama_lengkap, kelas, status')
					.eq('kelas', kelas)
					.order('nama_lengkap', { ascending: true });
				if (fbErr) throw fbErr;
				return NextResponse.json(fallbackMinimal || []);
			}
			const fallbackQuery = buildQuery(false);
			const fallbackRes = await fallbackQuery;
			if (fallbackRes.error) throw fallbackRes.error;
			siswaList = fallbackRes.data;
		} else if (error) {
			throw error;
		}

		return NextResponse.json(siswaList || [], { headers: NO_STORE_HEADERS });
	} catch (error) {
		console.error('GET Siswa Error:', error);
		return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
	}
}

// --- METHOD POST (Tambah Data Baru - Manual & Bulk) ---
export async function POST(request) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}

		const contentType = request.headers.get('content-type') || '';

		// === CASE 1: INPUT MANUAL (JSON) ===
		if (contentType.includes('application/json')) {
			const body = await request.json();
			const { nis, nama_lengkap, kelas, jenis_kelamin, status } = body;

			if (!nama_lengkap || !kelas) {
				return NextResponse.json({ error: 'Nama Lengkap dan Kelas wajib diisi' }, { status: 400 });
			}

			const writeErr = await requireSiswaClassWriteAccess(db, auth, kelas, {
				allowKesiswaan: true,
				forbiddenMessage:
					'Akses Ditolak: Hanya Admin, Kurikulum, Kesiswaan, atau Wali Kelas rombel terkait yang boleh menambah siswa.',
			});
			if (writeErr) return writeErr;

			const uniqueId = 'SIS-' + Date.now() + Math.floor(Math.random() * 100);
			const newStudent = {
				id: uniqueId,
				nis: nis || null,
				nama_lengkap: String(nama_lengkap).trim(),
				kelas: String(kelas).trim(),
				jenis_kelamin: jenis_kelamin || 'Laki-laki',
				status: status || 'Aktif',
			};

			const biodataFields = [
				'nomor_absen', 'nisn', 'nik', 'tempat_lahir', 'tanggal_lahir', 'agama', 'status_dalam_keluarga',
				'anak_ke', 'jumlah_saudara', 'sekolah_asal', 'diterima_di_kelas', 'diterima_pada_tanggal',
				'alamat', 'rt', 'rw', 'dusun', 'kelurahan', 'kecamatan', 'kode_pos', 'jenis_tinggal',
				'no_hp', 'nama_ayah', 'pendidikan_ayah', 'pekerjaan_ayah',
				'nama_ibu', 'pendidikan_ibu', 'pekerjaan_ibu',
				'alamat_orang_tua', 'telepon_orang_tua',
				'nama_wali', 'pendidikan_wali', 'pekerjaan_wali', 'alamat_wali', 'telepon_wali'
			];

			biodataFields.forEach((field) => {
				if (body[field] !== undefined && body[field] !== '') {
					if (field === 'diterima_pada_tanggal' || field === 'tanggal_lahir') {
						const normalizedDate = normalizeDateInput(body[field]);
						if (normalizedDate) newStudent[field] = normalizedDate;
					} else {
						newStudent[field] = typeof body[field] === 'string' ? body[field].trim() : body[field];
					}
				}
			});

			const { data: insertedRows, error } = await mutateSiswaWithLegacyMirror(db, 'insert', newStudent);

			if (error) throw error;
			const createdStudent = insertedRows?.[0] || newStudent;
			return NextResponse.json(
				{ success: true, message: 'Berhasil menambah siswa baru', data: createdStudent },
				{ headers: NO_STORE_HEADERS }
			);
		}

		// === CASE 2: BULK IMPORT (FormData) ===
		const formData = await request.formData();
		const parsed = await parseBulkSiswaImportFormData(formData);
		if (parsed.error) {
			return NextResponse.json({ error: parsed.error }, { status: parsed.status || 400 });
		}

		const writeErr = await requireSiswaClassWriteAccess(db, auth, parsed.kelasTarget, {
			allowKesiswaan: true,
			forbiddenMessage:
				'Akses Ditolak: Hanya Admin, Kurikulum, Kesiswaan, atau Wali Kelas rombel tujuan yang boleh mengimpor siswa.',
		});
		if (writeErr) return writeErr;

		const { error } = await db.from('siswa').insert(parsed.studentsToInsert);
		if (error) throw error;

		return NextResponse.json({ success: true, message: 'Import berhasil', total: parsed.studentsToInsert.length });
	} catch (error) {
		console.error('POST Error:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

// --- METHOD PUT (Update Data) ---
export async function PUT(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}

		const body = await req.json();
		const { id } = body;

		if (!id) return NextResponse.json({ error: 'ID tidak ditemukan' }, { status: 400 });

		// Ambil data siswa yang akan diperbarui
		const { data: targetSiswa, error: siswaErr } = await db
			.from('siswa')
			.select('id, nama_lengkap, kelas')
			.eq('id', id)
			.single();

		if (siswaErr || !targetSiswa) {
			return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
		}

		const writeErr = await requireSiswaClassWriteAccess(db, auth, targetSiswa.kelas, {
			allowKesiswaan: false,
			forbiddenMessage:
				'Akses Ditolak: Hak akses mutasi dan edit data siswa hanya bisa digunakan oleh Admin, Kurikulum, atau Wali Kelas yang bersangkutan.',
		});
		if (writeErr) return writeErr;

		// Jika kelas tujuan diubah, pastikan pengguna juga punya akses ke kelas tujuan
		if (body.kelas !== undefined && String(body.kelas || '').trim() !== String(targetSiswa.kelas || '').trim()) {
			const destKelas = String(body.kelas || '').trim();
			if (!destKelas) {
				return NextResponse.json({ error: 'Kelas tujuan tidak boleh kosong' }, { status: 400 });
			}
			const destWriteErr = await requireSiswaClassWriteAccess(db, auth, destKelas, {
				allowKesiswaan: false,
				forbiddenMessage:
					'Akses Ditolak: Anda tidak memiliki izin memindahkan siswa ke kelas tujuan tersebut.',
			});
			if (destWriteErr) return destWriteErr;
		}

		const updates = {};
		const allowedFields = [
			'nomor_absen', 'nis', 'nisn', 'nik', 'nama_lengkap', 'kelas', 'jenis_kelamin', 'status',
			'tempat_lahir', 'tanggal_lahir', 'agama', 'status_dalam_keluarga', 'anak_ke', 'jumlah_saudara', 'sekolah_asal',
			'diterima_di_kelas', 'diterima_pada_tanggal',
			'alamat', 'rt', 'rw', 'dusun', 'kelurahan', 'kecamatan', 'kode_pos', 'jenis_tinggal',
			'no_hp', 'nama_ayah', 'pendidikan_ayah', 'pekerjaan_ayah',
			'nama_ibu', 'pendidikan_ibu', 'pekerjaan_ibu',
			'alamat_orang_tua', 'telepon_orang_tua',
			'nama_wali', 'pendidikan_wali', 'pekerjaan_wali', 'alamat_wali', 'telepon_wali'
		];

		allowedFields.forEach((field) => {
			if (body[field] !== undefined) {
				if (field === 'diterima_pada_tanggal' || field === 'tanggal_lahir') {
					updates[field] = normalizeDateInput(body[field]);
				} else if (body[field] === '') {
					updates[field] = null;
				} else {
					updates[field] = typeof body[field] === 'string' ? body[field].trim() : body[field];
				}
			}
		});

		const { data: updatedRows, error } = await mutateSiswaWithLegacyMirror(db, 'update', updates, id, body);
		if (error) throw error;
		if (Array.isArray(updatedRows) && updatedRows.length === 0) {
			return NextResponse.json(
				{ error: 'Perubahan biodata gagal diterapkan ke database (tidak ada baris siswa yang diperbarui).' },
				{ status: 500, headers: NO_STORE_HEADERS }
			);
		}
		const updatedStudent = updatedRows?.[0] || { ...targetSiswa, ...updates, id };

		return NextResponse.json(
			{ success: true, message: 'Data berhasil diperbarui', data: updatedStudent },
			{ headers: NO_STORE_HEADERS }
		);
	} catch (error) {
		console.error('PUT Error:', error);
		return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
	}
}

// --- METHOD PATCH (Isi Massal Data Diterima, Bulk Biodata, & Isi Massal Seragam) ---
export async function PATCH(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}

		const body = await req.json();
		const { action, kelas_target, siswa_ids } = body;

		if (!['bulk_diterima', 'bulk_biodata', 'bulk_uniform'].includes(action)) {
			return NextResponse.json({ error: 'Action PATCH tidak dikenali' }, { status: 400 });
		}

		if (action === 'bulk_biodata') {
			const targetKelas = String(kelas_target || '').trim();
			if (!targetKelas) {
				return NextResponse.json({ error: 'Target kelas wajib disertakan' }, { status: 400 });
			}

			const writeErr = await requireSiswaClassWriteAccess(db, auth, targetKelas, {
				allowKesiswaan: false,
				forbiddenMessage:
					'Akses Ditolak: Pembaruan massal biodata siswa hanya untuk Admin, Kurikulum, atau Wali Kelas rombel.',
			});
			if (writeErr) return writeErr;

			const rawUpdates = Array.isArray(body.updates) ? body.updates : [];
			const rawCreates = Array.isArray(body.creates) ? body.creates : [];
			if (rawUpdates.length === 0 && rawCreates.length === 0) {
				return NextResponse.json({ error: 'Tidak ada data perubahan atau siswa baru yang dikirim.' }, { status: 400 });
			}

			// Validasi bahwa seluruh ID yang akan diperbarui benar-benar berada di kelas_target
			const { data: classStudents, error: classErr } = await db
				.from('siswa')
				.select('id, kelas')
				.eq('kelas', targetKelas);
			if (classErr) throw classErr;

			const validClassIds = new Set((classStudents || []).map((s) => String(s.id)));
			const sanitizedUpdates = [];

			for (const item of rawUpdates) {
				const studentId = String(item?.id || '').trim();
				if (!studentId || !validClassIds.has(studentId)) {
					return NextResponse.json(
						{ error: `Siswa dengan ID "${studentId || '-'}" tidak ditemukan pada rombel ${targetKelas}.` },
						{ status: 403 }
					);
				}
				const fields = sanitizeBiodataFieldsForDb(item?.fields || {});
				if (Object.keys(fields).length > 0) {
					sanitizedUpdates.push({ id: studentId, fields, rawBody: item?.fields || {} });
				}
			}

			const updatedRows = [];
			const CHUNK_SIZE = 15;
			for (let i = 0; i < sanitizedUpdates.length; i += CHUNK_SIZE) {
				const chunk = sanitizedUpdates.slice(i, i + CHUNK_SIZE);
				const results = await Promise.all(
					chunk.map(async (item) => {
						const { data: rows, error: updErr } = await mutateSiswaWithLegacyMirror(
							db,
							'update',
							item.fields,
							item.id,
							item.rawBody
						);
						if (updErr) throw updErr;
						return rows?.[0] || { id: item.id, ...item.fields };
					})
				);
				updatedRows.push(...results);
			}

			const createdRows = [];
			for (const item of rawCreates) {
				const cleanFields = sanitizeBiodataFieldsForDb(item || {});
				const namaLengkap = String(cleanFields.nama_lengkap || '').trim();
				if (!namaLengkap) continue;

				const uniqueId =
					'SIS-' + Date.now() + Math.floor(Math.random() * 10000) + Math.random().toString(36).substring(2, 6);
				const newStudent = {
					id: uniqueId,
					kelas: targetKelas,
					jenis_kelamin: cleanFields.jenis_kelamin || 'Laki-laki',
					status: cleanFields.status || 'Aktif',
					...cleanFields,
					nama_lengkap: namaLengkap,
				};

				const { data: inserted, error: insErr } = await mutateSiswaWithLegacyMirror(
					db,
					'insert',
					newStudent,
					null,
					item || {}
				);
				if (insErr) throw insErr;
				createdRows.push(inserted?.[0] || newStudent);
			}

			return NextResponse.json(
				{
					success: true,
					message: `Berhasil memperbarui ${updatedRows.length} siswa dan menambahkan ${createdRows.length} siswa baru.`,
					updated_count: updatedRows.length,
					created_count: createdRows.length,
					updated_rows: updatedRows,
					created_rows: createdRows,
				},
				{ headers: NO_STORE_HEADERS }
			);
		}

		if (action === 'bulk_uniform') {
			const targetKelas = String(kelas_target || '').trim();
			if (!targetKelas) {
				return NextResponse.json({ error: 'Target kelas wajib disertakan' }, { status: 400 });
			}

			const writeErr = await requireSiswaClassWriteAccess(db, auth, targetKelas, {
				allowKesiswaan: false,
				forbiddenMessage:
					'Akses Ditolak: Pengisian massal biodata hanya untuk Admin, Kurikulum, atau Wali Kelas rombel.',
			});
			if (writeErr) return writeErr;

			const fieldValues = body.field_values && typeof body.field_values === 'object' ? body.field_values : {};
			const clearFields = Array.isArray(body.clear_fields) ? body.clear_fields : [];
			const overwriteExisting = Boolean(body.overwrite_existing);

			const allowedUniformKeys = new Set(UNIFORM_ALLOWED_FIELDS.map((f) => f.key));
			const hasAnyInput =
				Object.entries(fieldValues).some(([k, v]) => allowedUniformKeys.has(k) && String(v ?? '').trim() !== '') ||
				clearFields.some((k) => allowedUniformKeys.has(k));

			if (!hasAnyInput) {
				return NextResponse.json(
					{ error: 'Pilih minimal satu kolom untuk diisi nilai seragam atau dikosongkan.' },
					{ status: 400 }
				);
			}

			let query = db
				.from('siswa')
				.select('*')
				.eq('kelas', targetKelas);

			if (Array.isArray(siswa_ids) && siswa_ids.length > 0) {
				query = query.in('id', siswa_ids);
			} else {
				query = query.eq('status', 'Aktif');
			}

			const { data: targetStudents, error: fetchErr } = await query;
			if (fetchErr) throw fetchErr;

			const { toUpdate, skippedCount } = buildBulkUniformUpdates(targetStudents || [], {
				fieldValues,
				clearFields,
				overwriteExisting,
			});

			const updatedRows = [];
			const CHUNK_SIZE = 15;
			for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
				const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
				const results = await Promise.all(
					chunk.map(async (item) => {
						const { data: rows, error: updErr } = await mutateSiswaWithLegacyMirror(
							db,
							'update',
							item.updates,
							item.id,
							item.updates
						);
						if (updErr) throw updErr;
						return rows?.[0] || { id: item.id, ...item.updates };
					})
				);
				updatedRows.push(...results);
			}

			return NextResponse.json(
				{
					success: true,
					message: `Berhasil memperbarui ${updatedRows.length} siswa (${skippedCount} dilewati).`,
					updated_count: updatedRows.length,
					skipped_count: skippedCount,
					total_checked: (targetStudents || []).length,
					updated_rows: updatedRows,
				},
				{ headers: NO_STORE_HEADERS }
			);
		}

		// === EXISTING: action === 'bulk_diterima' ===
		const {
			diterima_di_kelas,
			diterima_pada_tanggal,
			overwrite_existing = false,
		} = body;

		if (!kelas_target && (!Array.isArray(siswa_ids) || siswa_ids.length === 0)) {
			return NextResponse.json({ error: 'Target kelas atau daftar siswa wajib disertakan' }, { status: 400 });
		}

		const targetKelasVal = String(diterima_di_kelas || '').trim();
		const targetTanggalVal = normalizeDateInput(diterima_pada_tanggal);
		if (!targetKelasVal && !targetTanggalVal) {
			return NextResponse.json(
				{ error: 'Isi minimal salah satu antara Diterima di Kelas atau Tanggal Diterima' },
				{ status: 400 }
			);
		}

		const writeErr = await requireSiswaClassWriteAccess(db, auth, kelas_target, {
			allowKesiswaan: false,
			forbiddenMessage:
				'Akses Ditolak: Fitur pengisian massal data diterima siswa hanya untuk Admin, Kurikulum, atau Wali Kelas rombel.',
		});
		if (writeErr) return writeErr;

		let query = db
			.from('siswa')
			.select('id, kelas, status, diterima_di_kelas, diterima_pada_tanggal');

		if (kelas_target) {
			query = query.eq('kelas', String(kelas_target).trim()).eq('status', 'Aktif');
		}
		if (Array.isArray(siswa_ids) && siswa_ids.length > 0) {
			query = query.in('id', siswa_ids);
		}

		const { data: targetStudents, error: fetchErr } = await query;
		if (fetchErr) throw fetchErr;

		const { toUpdate, skippedCount } = buildMassalDiterimaUpdates(targetStudents || [], {
			diterima_di_kelas: targetKelasVal,
			diterima_pada_tanggal: targetTanggalVal,
			overwriteExisting: Boolean(overwrite_existing),
		});

		const CHUNK_SIZE = 15;
		for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
			const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
			await Promise.all(
				chunk.map(async (item) => {
					const { error: updErr } = await db
						.from('siswa')
						.update(item.updates)
						.eq('id', item.id);
					if (updErr) throw updErr;
				})
			);
		}

		return NextResponse.json({
			success: true,
			message: `Berhasil memperbarui data diterima ${toUpdate.length} siswa.`,
			updated_count: toUpdate.length,
			skipped_count: skippedCount,
			total_checked: (targetStudents || []).length,
		});
	} catch (error) {
		console.error('PATCH Siswa Error:', error);
		return NextResponse.json({ error: error.message || 'Gagal memperbarui data massal siswa' }, { status: 500 });
	}
}

// --- METHOD DELETE (Hapus Data) ---
export async function DELETE(req) {
	try {
		const db = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(req, db);
		if (!auth?.userId || !auth?.role) {
			return NextResponse.json({ error: 'Unauthorized: Sesi login tidak valid.' }, { status: 401 });
		}

		const { searchParams } = new URL(req.url);
		const id = searchParams.get('id');

		if (!id) return NextResponse.json({ error: 'ID diperlukan' }, { status: 400 });

		// Ambil data siswa yang akan dihapus
		const { data: targetSiswa, error: siswaErr } = await db
			.from('siswa')
			.select('id, nama_lengkap, kelas')
			.eq('id', id)
			.single();

		if (siswaErr || !targetSiswa) {
			return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
		}

		const writeErr = await requireSiswaClassWriteAccess(db, auth, targetSiswa.kelas, {
			allowKesiswaan: false,
			forbiddenMessage:
				'Akses Ditolak: Hak akses hapus siswa hanya bisa digunakan oleh Admin, Kurikulum, atau Wali Kelas yang bersangkutan.',
		});
		if (writeErr) return writeErr;

		// Cek apakah siswa memiliki riwayat akademik masa lalu (nilai, absensi, poin)
		const [resNilai, resAbsenH, resAbsenM, resPoin] = await Promise.all([
			supabaseAdmin.from('nilai_siswa').select('id', { count: 'exact', head: true }).eq('siswa_id', id),
			supabaseAdmin.from('absensi_harian_siswa').select('id', { count: 'exact', head: true }).eq('siswa_id', id),
			supabaseAdmin.from('absensi_mapel_siswa').select('id', { count: 'exact', head: true }).eq('siswa_id', id),
			supabaseAdmin.from('poin').select('id', { count: 'exact', head: true }).eq('siswa_id', id),
		]);

		const totalRecords = (resNilai.count || 0) + (resAbsenH.count || 0) + (resAbsenM.count || 0) + (resPoin.count || 0);

		if (totalRecords > 0) {
			return NextResponse.json({
				error: 'Siswa ini memiliki riwayat akademik (nilai/absensi/poin) pada periode sebelumnya. Untuk menjaga keutuhan data arsip dan rapor sekolah, ubah status siswa menjadi "Pindah", "Lulus", atau "Non-Aktif" alih-alih menghapusnya.',
				hasHistory: true,
				totalRecords,
			}, { status: 400 });
		}

		const { error } = await supabaseAdmin.from('siswa').delete().eq('id', id);
		
		if (error) throw error;

		return NextResponse.json({ success: true, message: 'Siswa berhasil dihapus' });
	} catch (error) {
		console.error('DELETE Error:', error);
		return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
	}
}
