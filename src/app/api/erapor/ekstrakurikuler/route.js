import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { checkClassLock, extractTingkat, fetchSiswaSafe } from '@/utils/erapor';
import {
	convertInformatikaScoreToKka,
	getDefaultNarasiEkskul,
	getOfficialEkskulName,
	getPredikatFromNilai,
	isEkskulApplicableForTingkat,
	isEkskulMapel,
	isInformatikaMapel,
	isKkaEkskul,
	isMatchingEkskulMapel,
	normalizeKkaConfig,
	sortEkskulList,
} from '@/lib/eraporEkskulUtils';
import {
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	requireERaporRole,
	requireERaporWriteAccess,
	verifyWaliKelasAccess,
} from '@/lib/eraporAuth';
import { validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const kelasId = searchParams.get('kelas_id');
		const semester = parseInt(searchParams.get('semester') || '1', 10);
		const tahunAjaran = searchParams.get('tahun_ajaran');

		if (!kelasId) {
			return NextResponse.json({ error: 'kelas_id wajib disertakan' }, { status: 400 });
		}

		const { data: kelasData, error: kelasErr } = await supabase
			.from('kelas')
			.select('id, nama_kelas, id_wali_kelas, wali_kelas')
			.eq('id', kelasId)
			.single();
		if (kelasErr) throw kelasErr;

		// Validasi Wali Kelas / Privileged
		const hasAccess = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId,
			kelasRow: kelasData,
			tahunAjar: tahunAjaran || '',
		});
		if (!hasAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat mengakses data ekstrakurikuler rombel ini.' },
				{ status: 403 }
			);
		}

		const { data: siswaList, error: siswaErr } = await fetchSiswaSafe(supabase, {
			kelasNama: kelasData.nama_kelas,
			columns: ['id', 'nis', 'nisn', 'nama_lengkap'],
		});
		if (siswaErr) throw siswaErr;

		const siswaIds = (siswaList || []).map((s) => s.id);

		// Ambil seluruh mapel untuk mendeteksi Mapel Ekskul (Aswaja/Khot) & Mapel Informatika (sumber KKA), plus config KKA
		const [{ data: allMapels }, { data: kkaSettingRow }] = await Promise.all([
			supabase.from('mapel').select('id, mapel, nama_resmi, kelompok, tingkat'),
			supabase.from('app_settings').select('value').eq('key', 'rapor_kka_config').maybeSingle(),
		]);

		const kkaConfig = normalizeKkaConfig(kkaSettingRow?.value);
		const ekskulMapels = (allMapels || []).filter(
			(m) => m.kelompok === 'Ekskul' || m.id === 'MP-ASW' || m.id === 'MP-KHOT'
		);
		const informatikaMapels = (allMapels || []).filter((m) => isInformatikaMapel(m.id, m));
		const informatikaMapelIds = informatikaMapels.map((m) => m.id);

		const ekskulMapelIds = ekskulMapels.map((m) => m.id);
		const baseEkskulIds = ekskulMapelIds.length > 0 ? ekskulMapelIds : ['MP-ASW', 'MP-KHOT'];
		const targetMapelIds = [...new Set([...baseEkskulIds, ...informatikaMapelIds])];

		let existingEkskul = [];
		let kuantitatifScores = [];
		let kualitatifScores = [];

		if (tahunAjaran && siswaIds.length > 0) {
			const [ekskulRes, kuantRes, kualRes] = await Promise.all([
				supabase
					.from('rapor_ekstrakurikuler')
					.select('*')
					.eq('kelas_id', kelasId)
					.eq('semester', semester)
					.eq('tahun_ajaran', tahunAjaran),
				supabase
					.from('rapor_nilai_kuantitatif')
					.select('siswa_id, mapel_id, nilai_akhir')
					.in('siswa_id', siswaIds)
					.in('mapel_id', targetMapelIds)
					.eq('semester', semester)
					.eq('tahun_ajaran', tahunAjaran),
				supabase
					.from('rapor_nilai_kualitatif')
					.select('siswa_id, mapel_id, deskripsi_tertinggi')
					.in('siswa_id', siswaIds)
					.in('mapel_id', targetMapelIds)
					.eq('semester', semester)
					.eq('tahun_ajaran', tahunAjaran),
			]);

			existingEkskul = ekskulRes.data || [];
			kuantitatifScores = kuantRes.data || [];
			kualitatifScores = kualRes.data || [];
		}

		// Buat dictionary nilai kuantitatif & kualitatif per siswa:
		const mapelScoreMap = {};
		kuantitatifScores.forEach((row) => {
			if (!mapelScoreMap[row.siswa_id]) mapelScoreMap[row.siswa_id] = {};
			mapelScoreMap[row.siswa_id][row.mapel_id] = { nilai_akhir: row.nilai_akhir };
		});
		kualitatifScores.forEach((row) => {
			if (!mapelScoreMap[row.siswa_id]) mapelScoreMap[row.siswa_id] = {};
			if (!mapelScoreMap[row.siswa_id][row.mapel_id]) {
				mapelScoreMap[row.siswa_id][row.mapel_id] = {};
			}
			mapelScoreMap[row.siswa_id][row.mapel_id].deskripsi = row.deskripsi_tertinggi;
		});

		const tingkatKelas = extractTingkat(kelasData.nama_kelas);

		// Map ekskul per siswa (bisa lebih dari satu per siswa)
		const ekskulMap = {};
		(siswaList || []).forEach((s) => {
			const studentEkskuls = [];
			existingEkskul
				.filter((e) => e.siswa_id === s.id)
				.filter((e) => {
					const eName = e.nama_ekskul || e.nama_kegiatan || '';
					if (isKkaEkskul(eName, kkaConfig)) return false;
					return isEkskulApplicableForTingkat(eName, tingkatKelas);
				})
				.forEach((e) => {
					const rawName = (e.nama_ekskul || e.nama_kegiatan || '').trim();
					const officialName = rawName ? getOfficialEkskulName(rawName) : '';
					const mapped = {
						id: e.id,
						nama_ekskul: officialName,
						nama_kegiatan: officialName,
						predikat: e.predikat || '',
						keterangan: e.keterangan || '',
						is_auto_synced: false,
						is_mapel_ekskul: isEkskulMapel(rawName),
					};
					const dupIdx = studentEkskuls.findIndex(
						(x) => (x.nama_ekskul || '').toLowerCase() === officialName.toLowerCase()
					);
					if (dupIdx === -1) {
						studentEkskuls.push(mapped);
					} else if (rawName === officialName || (mapped.predikat && !studentEkskuls[dupIdx].predikat)) {
						studentEkskuls[dupIdx] = mapped;
					}
				});

			// 1. Sinkronisasi otomatis dari seluruh mapel berkategori Ekskul / Ciri Khas (Opsi A)
			(ekskulMapels || []).forEach((em) => {
				if (!isEkskulApplicableForTingkat(em, tingkatKelas)) return;
				const emName = getOfficialEkskulName(em.id, em);

				const existingIdx = studentEkskuls.findIndex((e) => {
					const name = e.nama_ekskul || e.nama_kegiatan || '';
					return isMatchingEkskulMapel(name, em);
				});

				const scoreObj = mapelScoreMap[s.id]?.[em.id];
				const hasScore =
					scoreObj &&
					scoreObj.nilai_akhir !== undefined &&
					scoreObj.nilai_akhir !== null &&
					scoreObj.nilai_akhir !== '';
				const numScore = hasScore ? parseFloat(scoreObj.nilai_akhir) : null;
				const pred = hasScore ? getPredikatFromNilai(numScore) : '';
				const descText = hasScore
					? (scoreObj?.deskripsi && scoreObj.deskripsi.trim()) ||
					  (existingIdx !== -1 && studentEkskuls[existingIdx].keterangan ? studentEkskuls[existingIdx].keterangan : '')
					: '';

				const mapelItem = {
					id: existingIdx !== -1 ? studentEkskuls[existingIdx].id : undefined,
					nama_ekskul: emName,
					nama_kegiatan: emName,
					predikat: pred,
					keterangan: descText,
					nilai_angka: numScore,
					is_auto_synced: true,
					is_mapel_ekskul: true,
					is_graded_by_guru: hasScore,
				};

				if (existingIdx !== -1) {
					studentEkskuls[existingIdx] = mapelItem;
				} else {
					studentEkskuls.push(mapelItem);
				}
			});

			// 1b. Sinkronisasi otomatis Ekskul KKA dari nilai mapel Informatika
			if (
				kkaConfig.enabled &&
				isEkskulApplicableForTingkat(kkaConfig.nama_ekskul, tingkatKelas, kkaConfig.tingkat)
			) {
				let infScore = null;
				for (const infId of informatikaMapelIds) {
					const scoreObj = mapelScoreMap[s.id]?.[infId];
					if (
						scoreObj &&
						scoreObj.nilai_akhir !== undefined &&
						scoreObj.nilai_akhir !== null &&
						scoreObj.nilai_akhir !== ''
					) {
						infScore = scoreObj.nilai_akhir;
						break;
					}
				}
				const kkaConverted = convertInformatikaScoreToKka(infScore, kkaConfig);
				studentEkskuls.push({
					nama_ekskul: kkaConverted.nama_ekskul,
					nama_kegiatan: kkaConverted.nama_kegiatan,
					predikat: kkaConverted.is_graded ? kkaConverted.predikat : '',
					keterangan: kkaConverted.is_graded ? kkaConverted.keterangan : '',
					nilai_angka: kkaConverted.nilai_angka,
					is_auto_synced: true,
					is_mapel_ekskul: true,
					is_kka_auto: true,
					is_graded_by_guru: kkaConverted.is_graded,
				});
			}

			// 2. Tambahkan Pramuka sebagai ekskul wajib jika belum ada
			const hasPramuka = studentEkskuls.some((e) =>
				(e.nama_ekskul || e.nama_kegiatan || '').toLowerCase().includes('pramuka')
			);
			if (!hasPramuka) {
				studentEkskuls.unshift({
					nama_ekskul: 'Pramuka',
					nama_kegiatan: 'Pramuka',
					predikat: '',
					keterangan: '',
					is_auto_synced: false,
					is_mapel_ekskul: false,
				});
			}

			ekskulMap[s.id] = sortEkskulList(studentEkskuls);
		});

		const result = (siswaList || []).map((s) => ({
			siswa_id: s.id,
			nis: s.nis,
			nisn: s.nisn,
			nama_lengkap: s.nama_lengkap,
			kegiatan: ekskulMap[s.id] || [],
			ekskul_list: ekskulMap[s.id] || [], // kompatibilitas ganda
		}));

		const lockInfo = await checkClassLock(supabase, { kelasId, tahunAjaran, semester });

		return NextResponse.json({
			kelas: kelasData,
			semester,
			tahun_ajaran: tahunAjaran,
			is_locked: lockInfo.isLocked,
			is_locked_global: lockInfo.isGlobal,
			locked_by_name: lockInfo.lockedByName,
			students: result,
		});
	} catch (error) {
		console.error('Error GET rapor_ekstrakurikuler:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const body = await request.json();
		const kelas_id = body.kelas_id;
		const semester = body.semester;
		const tahun_ajaran = body.tahun_ajaran;
		const payload = body.payload || body.data_ekskul || [];

		if (!kelas_id || !tahun_ajaran || !Array.isArray(payload)) {
			return NextResponse.json({ error: 'Data payload tidak lengkap' }, { status: 400 });
		}

		// Validasi Wali Kelas / Privileged
		const { data: kelasData } = await supabase
			.from('kelas')
			.select('id, nama_kelas, id_wali_kelas, wali_kelas')
			.eq('id', kelas_id)
			.maybeSingle();

		if (!kelasData) {
			return NextResponse.json({ error: 'Kelas tidak ditemukan' }, { status: 404 });
		}

		const hasAccess = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId: kelas_id,
			kelasRow: kelasData,
			forWrite: true,
		});
		if (!hasAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat menyimpan nilai ekstrakurikuler.' },
				{ status: 403 }
			);
		}

		// Proteksi kunci rombel / kunci global
		const lockInfo = await checkClassLock(supabase, {
			kelasId: kelas_id,
			tahunAjaran: tahun_ajaran,
			semester,
		});
		if (lockInfo.isLocked && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{
					error: `Akses Ditolak: Rombel ini telah dikunci (${lockInfo.lockedByName}). Data ekstrakurikuler tidak dapat diubah lagi.`,
				},
				{ status: 403 }
			);
		}

		const semNum = parseInt(semester, 10) || 1;
		const payloadSiswaIds = [...new Set(payload.map((p) => p?.siswa_id).filter(Boolean))];

		// Validasi keanggotaan siswa agar tidak dapat menghapus/menimpa ekskul siswa kelas lain
		const membership = await validateStudentIdsBelongToKelas(supabase, {
			kelasId: kelas_id,
			kelasNama: kelasData.nama_kelas,
			tahunAjaran: tahun_ajaran,
			semester: semNum,
			studentIds: payloadSiswaIds,
		});
		if (!membership.valid) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Terdapat siswa yang bukan merupakan anggota rombel ini.' },
				{ status: 403 }
			);
		}

		// Ambil data mapel ekskul dan konfigurasi KKA
		const [{ data: ekskulMapels }, { data: kkaSettingRow }] = await Promise.all([
			supabase
				.from('mapel')
				.select('id, mapel, nama_resmi, kelompok, tingkat')
				.or('kelompok.eq.Ekskul,id.in.("MP-ASW","MP-KHOT")'),
			supabase
				.from('app_settings')
				.select('value')
				.eq('key', 'rapor_kka_config')
				.maybeSingle(),
		]);
		const kkaConfig = normalizeKkaConfig(kkaSettingRow?.value);

		const targetMapelIds = (ekskulMapels || []).map((m) => m.id);
		const mapelScoreMap = {};
		if (targetMapelIds.length > 0) {
			const [kuantRes, kualRes] = await Promise.all([
				supabase
					.from('rapor_nilai_kuantitatif')
					.select('siswa_id, mapel_id, nilai_akhir')
					.eq('kelas_id', kelas_id)
					.in('mapel_id', targetMapelIds)
					.eq('semester', parseInt(semester, 10) || 1)
					.eq('tahun_ajaran', tahun_ajaran),
				supabase
					.from('rapor_nilai_kualitatif')
					.select('siswa_id, mapel_id, deskripsi_tertinggi')
					.eq('kelas_id', kelas_id)
					.in('mapel_id', targetMapelIds)
					.eq('semester', parseInt(semester, 10) || 1)
					.eq('tahun_ajaran', tahun_ajaran),
			]);

			(kuantRes.data || []).forEach((row) => {
				if (!mapelScoreMap[row.siswa_id]) mapelScoreMap[row.siswa_id] = {};
				mapelScoreMap[row.siswa_id][row.mapel_id] = { nilai_akhir: row.nilai_akhir };
			});
			(kualRes.data || []).forEach((row) => {
				if (!mapelScoreMap[row.siswa_id]) mapelScoreMap[row.siswa_id] = {};
				if (!mapelScoreMap[row.siswa_id][row.mapel_id]) mapelScoreMap[row.siswa_id][row.mapel_id] = {};
				mapelScoreMap[row.siswa_id][row.mapel_id].deskripsi = row.deskripsi_tertinggi;
			});
		}

		// Kumpulkan & deduplikasi baris baru SEBELUM menyentuh database (mencegah kehilangan data bila insert/upsert gagal)
		const dedupedRowsMap = new Map();
		payload.forEach((item) => {
			const { siswa_id } = item;
			if (!siswa_id) return;
			const list = item.kegiatan || item.ekskul_list || [];
			list.forEach((k) => {
				const nama = (k.nama_kegiatan || k.nama_ekskul || '').trim();
				if (!nama) return;
				// KKA dikelola otomatis dari nilai Informatika & pengaturan Kurikulum, tidak disimpan manual oleh Wali Kelas
				if (isKkaEkskul(nama, kkaConfig)) return;

				let predikat = (k.predikat || '').trim();
				let keterangan = (k.keterangan || '').trim();

				// Proteksi 1: Jika Mapel Ekskul (Aswaja, Khot), kunci nilai & narasi sesuai catatan Guru Mapel
				const matchedMapel = (ekskulMapels || []).find(
					(em) => isMatchingEkskulMapel(nama, em)
				);

				if (matchedMapel) {
					const scoreObj = mapelScoreMap[siswa_id]?.[matchedMapel.id];
					if (scoreObj && scoreObj.nilai_akhir !== undefined && scoreObj.nilai_akhir !== null && scoreObj.nilai_akhir !== '') {
						predikat = getPredikatFromNilai(scoreObj.nilai_akhir);
						keterangan = (scoreObj.deskripsi && scoreObj.deskripsi.trim()) || getDefaultNarasiEkskul(matchedMapel.id, predikat) || '-';
					} else {
						// Jika Guru Mapel belum mengisi nilai, jangan simpan nilai/deskripsi palsu
						predikat = '';
						keterangan = '';
					}
				} else {
					// Untuk Ekskul Pilihan / Pramuka, Wali Kelas mengisi sendiri predikat & deskripsi capaian tanpa template otomatis
					if (predikat && predikat !== '-') {
						if (keterangan === '-') {
							keterangan = '';
						}
					} else {
						// Belum dinilai oleh Wali Kelas
						predikat = '';
						keterangan = '';
					}
				}

				const cleanPredikat = String(predikat || '').trim();
				const cleanKeterangan = String(keterangan || '').trim();
				if (!cleanPredikat && !cleanKeterangan) {
					return;
				}

				const finalNamaEkskul = matchedMapel
					? getOfficialEkskulName(matchedMapel.id, matchedMapel)
					: getOfficialEkskulName(nama);
				const dedupeKey = `${siswa_id}::${finalNamaEkskul.toLowerCase()}`;
				dedupedRowsMap.set(dedupeKey, {
					siswa_id,
					kelas_id,
					semester: semNum,
					tahun_ajaran,
					nama_ekskul: finalNamaEkskul,
					predikat: cleanPredikat,
					keterangan: cleanKeterangan,
					updated_at: new Date().toISOString(),
				});
			});
		});

		const rowsToInsert = Array.from(dedupedRowsMap.values());

		// Ambil baris eksisting untuk kelas ini / siswa valid di payload agar sinkronisasi aman (upsert dulu, lalu hapus sisanya)
		const [{ data: existingClassRows }, { data: existingStudentRows }] = await Promise.all([
			supabase
				.from('rapor_ekstrakurikuler')
				.select('id, siswa_id, nama_ekskul')
				.eq('kelas_id', kelas_id)
				.eq('semester', semNum)
				.eq('tahun_ajaran', tahun_ajaran),
			payloadSiswaIds.length > 0
				? supabase
						.from('rapor_ekstrakurikuler')
						.select('id, siswa_id, nama_ekskul')
						.in('siswa_id', payloadSiswaIds)
						.eq('semester', semNum)
						.eq('tahun_ajaran', tahun_ajaran)
				: Promise.resolve({ data: [] }),
		]);

		let savedCount = 0;
		if (rowsToInsert.length > 0) {
			const { data, error: upsertErr } = await supabase
				.from('rapor_ekstrakurikuler')
				.upsert(rowsToInsert, { onConflict: 'siswa_id,nama_ekskul,semester,tahun_ajaran' })
				.select();
			if (upsertErr) throw upsertErr;
			savedCount = data?.length || rowsToInsert.length;
		}

		// Hapus hanya baris lama yang memang tidak ada lagi pada payload terbaru
		const desiredKeySet = new Set(
			rowsToInsert.map((r) => `${r.siswa_id}::${String(r.nama_ekskul || '').toLowerCase()}`)
		);
		const existingById = new Map();
		[...(existingClassRows || []), ...(existingStudentRows || [])].forEach((row) => {
			if (row?.id) existingById.set(row.id, row);
		});
		const staleIdsToDelete = [];
		existingById.forEach((row) => {
			const key = `${row.siswa_id}::${String(row.nama_ekskul || '').toLowerCase()}`;
			if (!desiredKeySet.has(key)) {
				staleIdsToDelete.push(row.id);
			}
		});
		if (staleIdsToDelete.length > 0) {
			const { error: delErr } = await supabase
				.from('rapor_ekstrakurikuler')
				.delete()
				.in('id', staleIdsToDelete);
			if (delErr) throw delErr;
		}

		if (rowsToInsert.length > 0) {
			return NextResponse.json({
				success: true,
				count: savedCount,
				message: 'Nilai ekstrakurikuler berhasil disimpan',
			});
		}

		return NextResponse.json({ success: true, message: 'Data ekstrakurikuler telah diperbarui (kosong)' });
	} catch (error) {
		console.error('Error POST rapor_ekstrakurikuler:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
