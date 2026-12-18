import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { extractTingkat } from '@/utils/erapor';
import { getFaseForTingkat } from '@/lib/jenjangUtils';
import { resolveRaporCoverMinistry } from '@/lib/eraporPrintUtils';
import { resolveTitimangsaForPeriod } from '@/lib/raporTitimangsaUtils';
import { fetchPeriodKbmAndJadwal, fetchStudentsForKelasPeriod } from '@/lib/eraporServerUtils';
import { getCachedProfilSekolah } from '@/lib/schoolBranding';
import {
	getERaporAuth,
	requireERaporRole,
	verifyWaliKelasAccess,
} from '@/lib/eraporAuth';
import {
	convertInformatikaScoreToKka,
	convertMapelScoreToEkskul,
	getDefaultNarasiEkskul,
	getOfficialEkskulName,
	isEkskulApplicableForTingkat,
	isInformatikaMapel,
	isKkaEkskul,
	isMatchingEkskulMapel,
	normalizeKkaConfig,
	sortEkskulList,
} from '@/lib/eraporEkskulUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const siswaId = searchParams.get('siswa_id');
		const kelasId = searchParams.get('kelas_id');
		const semester = parseInt(searchParams.get('semester') || '1', 10);
		let tahunAjaran = searchParams.get('tahun_ajaran');

		if (!siswaId && !kelasId) {
			return NextResponse.json({ error: 'siswa_id atau kelas_id wajib disertakan' }, { status: 400 });
		}

		// Validasi Wali Kelas jika role Guru
		let requestedKelasRow = null;
		if (kelasId) {
			const { data: kls } = await supabase
				.from('kelas')
				.select('id, nama_kelas, id_wali_kelas, wali_kelas')
				.eq('id', kelasId)
				.maybeSingle();
			if (!kls) {
				return NextResponse.json({ error: 'Data kelas tidak ditemukan' }, { status: 404 });
			}
			requestedKelasRow = kls;
			const hasAccess = await verifyWaliKelasAccess(supabase, {
				userId: auth.userId,
				role: auth.role,
				userName: auth.userName,
				kelasId: kls.id,
				kelasRow: kls,
				tahunAjar: tahunAjaran || '',
			});
			if (!hasAccess) {
				return NextResponse.json(
					{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat mencetak rapor rombel ini.' },
					{ status: 403 }
				);
			}
		} else if (siswaId) {
			const { data: sData } = await supabase.from('siswa').select('id, kelas').eq('id', siswaId).maybeSingle();
			if (!sData) {
				return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
			}
			const { data: kls } = await supabase
				.from('kelas')
				.select('id, nama_kelas, id_wali_kelas, wali_kelas')
				.eq('nama_kelas', sData.kelas)
				.maybeSingle();
			const hasAccess = await verifyWaliKelasAccess(supabase, {
				userId: auth.userId,
				role: auth.role,
				userName: auth.userName,
				kelasId: kls?.id || null,
				kelasRow: kls || null,
				tahunAjar: tahunAjaran || '',
			});
			if (!hasAccess) {
				return NextResponse.json(
					{ error: 'Akses Ditolak: Hanya Wali Kelas atau Administrator yang dapat mencetak rapor siswa ini.' },
					{ status: 403 }
				);
			}
		}

		// Pastikan tahunAjaran tersedia meskipun query param kosong
		let activeTaRow = null;
		if (!tahunAjaran) {
			const { data } = await supabase
				.from('tahun_ajar')
				.select('nama, semester, tanggal_selesai')
				.eq('is_aktif', true)
				.maybeSingle();
			activeTaRow = data;
			tahunAjaran = activeTaRow?.nama || '2026/2027';
		}

		// 1. Ambil Profil Sekolah (via server cache 5 menit) & pengaturan rapor
		const [profil, raporPengaturanRow, extraSettingsRow, kkaSettingsRow] = await Promise.all([
			getCachedProfilSekolah(supabase),
			supabase.from('rapor_pengaturan').select('*').limit(1).maybeSingle(),
			supabase.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle(),
			supabase.from('app_settings').select('value').eq('key', 'rapor_kka_config').maybeSingle(),
		]);

		const setRapor = raporPengaturanRow.data || {};
		const extraSet = extraSettingsRow.data?.value || {};
		const kkaConfig = normalizeKkaConfig(kkaSettingsRow.data?.value);

		const namaSekolah = profil.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH';
		const alamatSekolah =
			profil.alamat ||
			setRapor.alamat_sekolah ||
			extraSet.alamat_sekolah ||
			'Sekretariat Jl. Perintis Desa Kuala Gading, Batang Cenaku, Indragiri Hulu, Riau Kode Pos 29355';
		const periodeMap = extraSet?.periode_map && typeof extraSet.periode_map === 'object' ? extraSet.periode_map : {};
		let taRow =
			activeTaRow && activeTaRow.nama === tahunAjaran && Number(activeTaRow.semester) === Number(semester)
				? activeTaRow
				: null;

		const prelimTitimangsa = resolveTitimangsaForPeriod({
			tahunAjaran,
			semester,
			periodeMap,
			setRapor,
			extraSet,
			profil,
			taRow,
		});

		if (prelimTitimangsa.source === 'fallback' && !taRow && tahunAjaran) {
			const { data } = await supabase
				.from('tahun_ajar')
				.select('tanggal_selesai, nama, semester')
				.eq('nama', tahunAjaran)
				.eq('semester', semester)
				.maybeSingle();
			taRow = data || null;
		}

		const resolvedTitimangsa =
			taRow && prelimTitimangsa.source === 'fallback'
				? resolveTitimangsaForPeriod({
						tahunAjaran,
						semester,
						periodeMap,
						setRapor,
						extraSet,
						profil,
						taRow,
				  })
				: prelimTitimangsa;

		const kepsekNama = resolvedTitimangsa.namaKepsek || 'Mujib Kodar, S.Pd,I';
		const kepsekNip = resolvedTitimangsa.nipKepsek || '-';
		const tempatRapor = resolvedTitimangsa.tempatRapor || 'Kuala Gading';
		const tanggalRapor = resolvedTitimangsa.tanggalRapor;
		const isTitimangsaOfficial = resolvedTitimangsa.isTitimangsaOfficial;

		// 2. Ambil Siswa yang diminta (mendukung periode aktif maupun arsip kelas historis)
		let siswaList = [];
		if (siswaId) {
			const { data, error: siswaErr } = await supabase
				.from('siswa')
				.select('*')
				.eq('id', siswaId);
			if (siswaErr) throw siswaErr;
			siswaList = data || [];
		} else if (requestedKelasRow) {
			const { data, error: siswaErr } = await fetchStudentsForKelasPeriod(supabase, {
				kelasId,
				kelasNama: requestedKelasRow.nama_kelas,
				tahunAjaran,
				semester,
				columns: ['*'],
				optionalColumns: [],
				orderByAbsen: true,
			});
			if (siswaErr) throw siswaErr;
			siswaList = data || [];
		}

		if (!siswaList || siswaList.length === 0) {
			return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
		}

		// 3. Ambil data Kelas & Wali Kelas
		const kelasNames = [
			...new Set(
				[requestedKelasRow?.nama_kelas, ...siswaList.map((s) => s.kelas)].filter(Boolean)
			),
		];
		const { data: kelasList } = await supabase
			.from('kelas')
			.select('*, wali:id_wali_kelas(id_user, nama_lengkap, nip)')
			.in('nama_kelas', kelasNames);

		const kelasMap = {};
		(kelasList || []).forEach((k) => {
			kelasMap[k.nama_kelas] = k;
		});

		// 4. Ambil Daftar Mata Pelajaran Intrakurikuler (Kelompok A & B, mengecualikan Ekskul)
		const [{ data: mapelList }, { data: ekskulMapels }] = await Promise.all([
			supabase
				.from('mapel')
				.select('id, mapel, nama_resmi, kelompok, urutan')
				.neq('kelompok', 'Ekskul')
				.not('id', 'in', '("MP-ASW","MP-KHOT")')
				.order('kelompok', { ascending: true })
				.order('urutan', { ascending: true })
				.order('mapel', { ascending: true }),
			supabase
				.from('mapel')
				.select('id, mapel, nama_resmi, kelompok, tingkat')
				.or('kelompok.eq.Ekskul,id.in.("MP-ASW","MP-KHOT")'),
		]);

		const informatikaMapelIds = (mapelList || [])
			.filter((m) => isInformatikaMapel(m.id, m))
			.map((m) => m.id);

		const siswaIds = siswaList.map((s) => s.id);
		const kelasIds = (kelasList || []).map((k) => k.id).filter(Boolean);
		const plenoKeys = kelasIds.map((id) => `rapor_pleno_${tahunAjaran}_${id}`);

		// 5. Ambil Seluruh Data Nilai Kuantitatif, Kualitatif, Ekskul, Presensi (& Pleno jika Sem 2)
		const [nkRes, nklRes, eksRes, absRes, plenoTableRes, plenoSettingsRes] = await Promise.all([
			supabase
				.from('rapor_nilai_kuantitatif')
				.select('*')
				.in('siswa_id', siswaIds)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran),
			supabase
				.from('rapor_nilai_kualitatif')
				.select('*')
				.in('siswa_id', siswaIds)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran),
			supabase
				.from('rapor_ekstrakurikuler')
				.select('*')
				.in('siswa_id', siswaIds)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran),
			supabase
				.from('rapor_ketidakhadiran')
				.select('*')
				.in('siswa_id', siswaIds)
				.eq('semester', semester)
				.eq('tahun_ajaran', tahunAjaran),
			semester === 2 && siswaIds.length > 0
				? Promise.resolve(
						supabase
							.from('rapor_pleno_kenaikan')
							.select('siswa_id, keputusan_pleno, catatan_pleno')
							.in('siswa_id', siswaIds)
							.eq('tahun_ajaran', tahunAjaran)
				  ).catch(() => ({ data: [] }))
				: Promise.resolve({ data: [] }),
			semester === 2 && plenoKeys.length > 0
				? supabase.from('app_settings').select('key, value').in('key', plenoKeys)
				: Promise.resolve({ data: [] }),
		]);

		const plenoMap = {};
		if (semester === 2) {
			(plenoSettingsRes?.data || []).forEach((settingItem) => {
				const val = settingItem?.value;
				if (val && typeof val === 'object') {
					Object.entries(val).forEach(([sid, entry]) => {
						if (entry && (entry.keputusan || entry.keputusan_pleno)) {
							plenoMap[sid] = {
								keputusan: entry.keputusan || entry.keputusan_pleno,
								catatan: entry.catatan || entry.catatan_pleno || '',
							};
						}
					});
				}
			});
			(plenoTableRes?.data || []).forEach((row) => {
				if (row?.siswa_id && row.keputusan_pleno) {
					plenoMap[row.siswa_id] = {
						keputusan: row.keputusan_pleno,
						catatan: row.catatan_pleno || '',
					};
				}
			});
		}

		const prioritizeRequestedKelas = (rows = []) => {
			if (!kelasId) return rows;
			return [...rows].sort((a, b) => {
				const aMatch = a?.kelas_id === kelasId ? 1 : 0;
				const bMatch = b?.kelas_id === kelasId ? 1 : 0;
				return aMatch - bMatch;
			});
		};

		const nkData = prioritizeRequestedKelas(nkRes.data || []);
		const nklData = prioritizeRequestedKelas(nklRes.data || []);
		const rawEksData = eksRes.data || [];
		const absData = prioritizeRequestedKelas(absRes.data || []);

		// Map Nilai Kuantitatif: { [siswa_id]: { [mapel_id]: nilai_akhir } }
		const kuantitatifMap = {};
		nkData.forEach((row) => {
			if (!kuantitatifMap[row.siswa_id]) kuantitatifMap[row.siswa_id] = {};
			kuantitatifMap[row.siswa_id][row.mapel_id] = row.nilai_akhir;
		});

		// Map Nilai Kualitatif: { [siswa_id]: { [mapel_id]: { deskripsi_tertinggi, deskripsi_terendah } } }
		const kualitatifMap = {};
		nklData.forEach((row) => {
			if (!kualitatifMap[row.siswa_id]) kualitatifMap[row.siswa_id] = {};
			kualitatifMap[row.siswa_id][row.mapel_id] = {
				deskripsi_tertinggi: row.deskripsi_tertinggi || '',
				deskripsi_terendah: row.deskripsi_terendah || '',
			};
		});

		// Map Ekskul: prioritaskan kelas_id yang diminta bila siswa memiliki riwayat mutasi di semester sama
		const eksBySiswaMatchKelas = new Set(
			kelasId ? rawEksData.filter((r) => r.kelas_id === kelasId).map((r) => r.siswa_id) : []
		);
		const eksData = kelasId
			? rawEksData.filter((r) => !eksBySiswaMatchKelas.has(r.siswa_id) || r.kelas_id === kelasId)
			: rawEksData;

		const ekskulMap = {};
		eksData.forEach((row) => {
			if (!ekskulMap[row.siswa_id]) ekskulMap[row.siswa_id] = [];
			const rawName = (row.nama_ekskul || row.nama_kegiatan || '').trim();
			const eName = rawName ? getOfficialEkskulName(rawName) : '-';
			const item = {
				nama_ekskul: eName,
				nama_kegiatan: eName,
				predikat: row.predikat || '-',
				keterangan: row.keterangan || '-',
			};
			const dupIdx = ekskulMap[row.siswa_id].findIndex(
				(x) => (x.nama_ekskul || '').toLowerCase() === eName.toLowerCase()
			);
			if (dupIdx === -1) {
				ekskulMap[row.siswa_id].push(item);
			} else {
				const prev = ekskulMap[row.siswa_id][dupIdx];
				const itemHasVal = item.predikat !== '-' || item.keterangan !== '-';
				const prevHasVal = prev.predikat !== '-' || prev.keterangan !== '-';
				if (rawName === eName || (itemHasVal && !prevHasVal)) {
					ekskulMap[row.siswa_id][dupIdx] = item;
				}
			}
		});

		// Map Presensi: { [siswa_id]: { sakit, izin, tanpa_keterangan, alpa, catatan_wali_kelas, catatan } }
		const absensiMap = {};
		absData.forEach((row) => {
			const s = row.sakit || 0;
			const i = row.izin || 0;
			const a = row.tanpa_keterangan ?? row.alpa ?? 0;
			const c = row.catatan_wali_kelas || row.catatan || '';
			absensiMap[row.siswa_id] = {
				sakit: s,
				izin: i,
				tanpa_keterangan: a,
				alpa: a,
				catatan_wali_kelas: c,
				catatan: c,
			};
		});

		// Ambil data jadwal & KBM sesuai tahun ajaran dan semester agar mapel aktif per kelas tidak bocor lintas periode
		const { jadwalRows: jadwalKlsData, kbmRows: kbmKlsData } = await fetchPeriodKbmAndJadwal(supabase, {
			tahunAjar: tahunAjaran,
			semester,
			kelasList: kelasNames,
			selectFields: 'kelas, mapel, tahun_ajar, semester',
		});

		const classMapelMap = {};
		kelasNames.forEach((kName) => {
			classMapelMap[kName] = new Set([
				...jadwalKlsData.filter((j) => j.kelas === kName).map((j) => j.mapel).filter(Boolean),
				...kbmKlsData.filter((k) => k.kelas === kName).map((k) => k.mapel).filter(Boolean),
			]);
		});

		// 6. Bundel Data Siswa Lengkap yang kompatibel dengan komponen cetak
		const students = siswaList.map((siswa) => {
			const effectiveKelasNama = requestedKelasRow?.nama_kelas || siswa.kelas;
			const kelasInfo = kelasMap[effectiveKelasNama] || {};
			const sNilaiKuantitatif = kuantitatifMap[siswa.id] || {};
			const sNilaiKualitatif = kualitatifMap[siswa.id] || {};

			const waliNama = kelasInfo.wali?.nama_lengkap || kelasInfo.wali_kelas || 'Wali Kelas';
			const waliNip = kelasInfo.wali?.nip || '-';

			const activeClassMapels = classMapelMap[effectiveKelasNama] || new Set();
			const classSpecificMapels = (mapelList || []).filter((m) => {
				if (m.id === 'MP-ASW' || m.id === 'MP-KHOT' || m.kelompok === 'Ekskul') return false;
				if (activeClassMapels.size === 0) return true;
				return (
					activeClassMapels.has(m.mapel) ||
					activeClassMapels.has(m.nama_resmi) ||
					sNilaiKuantitatif[m.id] !== undefined ||
					sNilaiKualitatif[m.id] !== undefined
				);
			});

			// Struktur tabel nilai per mapel
			const mapelScores = classSpecificMapels.map((m, idx) => {
				const nKuan = sNilaiKuantitatif[m.id];
				const nKual = sNilaiKualitatif[m.id] || {};

				let capaian = '-';
				if (nKual.deskripsi_tertinggi && nKual.deskripsi_terendah) {
					capaian = `${nKual.deskripsi_tertinggi}\n${nKual.deskripsi_terendah}`;
				} else if (nKual.deskripsi_tertinggi) {
					capaian = nKual.deskripsi_tertinggi;
				} else if (nKual.deskripsi_terendah) {
					capaian = nKual.deskripsi_terendah;
				}

				return {
					id: m.id,
					mapel_id: m.id,
					no: idx + 1,
					nama: m.nama_resmi || m.mapel,
					nama_mapel: m.nama_resmi || m.mapel,
					kelompok: m.kelompok || 'A',
					nilai: nKuan !== undefined ? nKuan : '-',
					nilai_akhir: nKuan !== undefined ? nKuan : '-',
					capaian,
					capaian_tertinggi: nKual.deskripsi_tertinggi || '-',
					capaian_terendah: nKual.deskripsi_terendah || '-',
				};
			});

			const studentPleno = semester === 2 ? (plenoMap[siswa.id] || null) : null;

			return {
				siswa: {
					...siswa,
					id: siswa.id,
					nama_lengkap: siswa.nama_lengkap,
					nis: siswa.nis || '-',
					nisn: siswa.nisn || '-',
					kelas: effectiveKelasNama,
					no_hp: siswa.no_hp || siswa.telepon_siswa || '',
					telepon_siswa: siswa.no_hp || siswa.telepon_siswa || '',
					nama_wali: siswa.nama_wali || siswa.wali_siswa || '',
					wali_siswa: siswa.nama_wali || siswa.wali_siswa || '',
				},
				kelas: {
					nama_kelas: effectiveKelasNama,
					fase: getFaseForTingkat(effectiveKelasNama),
					wali_nama: waliNama,
					wali_nip: waliNip,
				},
				mapel_scores: mapelScores,
				ekstrakurikuler: (() => {
					const tingkatSiswa = extractTingkat(effectiveKelasNama);
					const userEkskuls = [...(ekskulMap[siswa.id] || [])].filter((e) => {
						const eName = e.nama_ekskul || e.nama_kegiatan || '';
						if (isKkaEkskul(eName, kkaConfig)) return false;
						return isEkskulApplicableForTingkat(eName, tingkatSiswa);
					});

					// Sinkronkan otomatis dari seluruh mapel berkategori Ekskul (Opsi A)
					(ekskulMapels || []).forEach((em) => {
						if (!isEkskulApplicableForTingkat(em, tingkatSiswa)) return;
						const emName = getOfficialEkskulName(em.id, em);

						const existingIdx = userEkskuls.findIndex((e) => {
							const name = e.nama_ekskul || e.nama_kegiatan || '';
							return isMatchingEkskulMapel(name, em);
						});

						const numScore = sNilaiKuantitatif[em.id];
						const existingItem = existingIdx !== -1 ? userEkskuls[existingIdx] : null;
						const existingPred = (existingItem?.predikat || '').trim();
						const existingKet = (existingItem?.keterangan || '').trim();
						const kualDesc = (sNilaiKualitatif[em.id]?.deskripsi_tertinggi || '').trim();
						const hasScore = numScore !== undefined && numScore !== null && numScore !== '' && !isNaN(numScore);
						const targetPred = hasScore ? convertMapelScoreToEkskul(em.id, numScore, '').predikat : '';
						const defaultExistingPredKet = existingPred
							? (getDefaultNarasiEkskul(em.id, existingPred) || '').trim()
							: '';
						const usableExistingKet =
							existingKet &&
							existingKet !== '-' &&
							(!existingPred ||
								existingPred === targetPred ||
								(defaultExistingPredKet && existingKet !== defaultExistingPredKet))
								? existingKet
								: '';
						const descText = kualDesc || usableExistingKet;
						const syncedItem = hasScore
							? {
									...convertMapelScoreToEkskul(em.id, numScore, descText),
									nama_ekskul: emName,
									nama_kegiatan: emName,
							  }
							: {
									nama_ekskul: emName,
									nama_kegiatan: emName,
									predikat: '-',
									keterangan: '-',
									nilai_angka: null,
							  };

						if (existingIdx !== -1) {
							// Selalu utamakan nilai & narasi murni dari Guru Mapel
							userEkskuls[existingIdx] = {
								...userEkskuls[existingIdx],
								nama_ekskul: emName,
								nama_kegiatan: emName,
								predikat: syncedItem.predikat,
								keterangan: syncedItem.keterangan,
								nilai_angka: syncedItem.nilai_angka,
							};
						} else {
							userEkskuls.push(syncedItem);
						}
					});

					// Sinkronkan otomatis Ekskul KKA (Koding & Kecerdasan Artifisial) dari nilai mapel Informatika
					if (
						kkaConfig.enabled &&
						isEkskulApplicableForTingkat(kkaConfig.nama_ekskul, tingkatSiswa, kkaConfig.tingkat)
					) {
						let infScore = null;
						for (const infId of informatikaMapelIds) {
							const rawVal = sNilaiKuantitatif[infId];
							if (rawVal !== undefined && rawVal !== null && rawVal !== '' && !Number.isNaN(parseFloat(rawVal))) {
								infScore = rawVal;
								break;
							}
						}
						userEkskuls.push(convertInformatikaScoreToKka(infScore, kkaConfig));
					}

					const hasPramuka = userEkskuls.some((e) =>
						(e.nama_ekskul || e.nama_kegiatan || '').toLowerCase().includes('pramuka')
					);
					if (!hasPramuka) {
						userEkskuls.unshift({
							nama_ekskul: 'Pramuka',
							nama_kegiatan: 'Pramuka',
							predikat: '-',
							keterangan: '-',
						});
					}
					return sortEkskulList(userEkskuls);
				})(),
				ketidakhadiran: absensiMap[siswa.id] || {
					sakit: 0,
					izin: 0,
					tanpa_keterangan: 0,
					alpa: 0,
					catatan_wali_kelas: '',
					catatan: '',
				},
				pleno_keputusan: studentPleno,
				// Alias untuk fleksibilitas pemanggilan:
				identitas_siswa: {
					...siswa,
					id: siswa.id,
					nama: siswa.nama_lengkap,
					nis: siswa.nis || '-',
					nisn: siswa.nisn || '-',
					no_hp: siswa.no_hp || siswa.telepon_siswa || '',
					telepon_siswa: siswa.no_hp || siswa.telepon_siswa || '',
					nama_wali: siswa.nama_wali || siswa.wali_siswa || '',
					wali_siswa: siswa.nama_wali || siswa.wali_siswa || '',
					kelas: effectiveKelasNama,
					fase: 'D',
					semester,
					tahun_ajaran: tahunAjaran,
					pleno_keputusan: studentPleno,
				},
				nilai_akademik: mapelScores,
			};
		});

		return NextResponse.json(
			{
				total_siswa: students.length,
				students,
				data: students,
				sekolah: {
					nama_sekolah: namaSekolah,
					npsn: profil.npsn || '69953165',
					nis_nss_nds: profil.nis_nss_nds || setRapor.nis_nss_nds || '-',
					alamat: alamatSekolah,
					kelurahan_desa: profil.kelurahan_desa || 'Kuala Gading',
					kecamatan: profil.kecamatan || 'Batang Cenaku',
					kota_kabupaten: profil.kota_kabupaten || 'Indragiri Hulu',
					provinsi: profil.provinsi || 'Riau',
					website: profil.website || 'www.tebuireng4.com',
					email: profil.email || 'tebuireng4_alishlah@yahoo.com',
					telepon: profil.telepon || '082131028161',
					kementerian: resolveRaporCoverMinistry(profil),
					kementerian_rapor: resolveRaporCoverMinistry(profil),
					yayasan: profil.kementerian || '',
					tempat_rapor: tempatRapor,
					tanggal_rapor: tanggalRapor,
					is_titimangsa_official: isTitimangsaOfficial,
					nama_kepsek: kepsekNama,
					kepsek: kepsekNama,
					nip_kepsek: kepsekNip,
					logo_kiri: profil.logo_kiri || '',
					logo_kanan: profil.logo_kanan || '',
				},
				semester_label: semester === 1 ? '1 (Ganjil)' : '2 (Genap)',
			},
			{
				headers: {
					'Cache-Control': 'no-store, no-cache, must-revalidate',
				},
			}
		);
	} catch (error) {
		console.error('Error GET rapor_cetak:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
