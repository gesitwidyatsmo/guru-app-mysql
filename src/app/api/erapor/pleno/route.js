import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { konversiPoinKeSikap } from '@/lib/poinUtils';
import { checkClassLock, DEFAULT_KKTP_BY_TINGKAT, extractTingkat, extractTingkatRoman } from '@/utils/erapor';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, requireERaporRole, requireERaporWriteAccess, verifyWaliKelasAccess } from '@/lib/eraporAuth';
import { fetchPeriodKbmAndJadwal, fetchStudentsForKelasPeriod, resolveActiveAcademicPeriod, validateStudentIdsBelongToKelas } from '@/lib/eraporServerUtils';

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const kelasId = searchParams.get('kelas_id');
		const reqTa = searchParams.get('tahun_ajaran');
		const activePeriod = !reqTa ? await resolveActiveAcademicPeriod(supabase) : null;
		const tahunAjaran = reqTa || activePeriod?.tahunAjar || '2026/2027';

		if (!kelasId) {
			return NextResponse.json({ error: 'kelas_id wajib disertakan' }, { status: 400 });
		}

		// 1. Ambil data Kelas & cek otorisasi Wali Kelas / Privileged
		const { data: klsData, error: klsErr } = await supabase
			.from('kelas')
			.select('id, nama_kelas, id_wali_kelas, wali_kelas')
			.eq('id', kelasId)
			.single();

		if (klsErr || !klsData) {
			return NextResponse.json({ error: 'Data kelas tidak ditemukan' }, { status: 404 });
		}

		const hasAccess = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId,
			kelasRow: klsData,
			tahunAjar: tahunAjaran || '',
		});
		if (!hasAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Anda tidak memiliki hak akses pleno kenaikan kelas untuk rombel ini.' },
				{ status: 403 }
			);
		}

		const { data: siswaList, error: sErr } = await fetchStudentsForKelasPeriod(supabase, {
			kelasId,
			kelasNama: klsData.nama_kelas,
			tahunAjaran,
			semester: 2,
			extraSemesters: [1],
			columns: ['id', 'nama_lengkap', 'nis', 'nisn', 'kelas'],
		});

		if (sErr || !siswaList) {
			return NextResponse.json({ error: 'Data siswa tidak ditemukan' }, { status: 404 });
		}

		const siswaIds = siswaList.map((s) => s.id);
		const tingkatNum = extractTingkat(klsData.nama_kelas);
		const tingkatKelas = extractTingkatRoman(klsData.nama_kelas);
		const tingkatCandidates = [...new Set([tingkatKelas, String(tingkatNum)])];
		const defaultKKTP = DEFAULT_KKTP_BY_TINGKAT[tingkatKelas] || 75;

		// 2. Ambil Nilai Sem 1 & 2, Presensi, Mapel, KKTP, Jadwal/KBM, Pleno DB & app_settings
		const [
			nk1Res,
			nk2Res,
			abs1Res,
			abs2Res,
			mapelRes,
			kktpRes,
			jadwalKlsRes,
			plenoTableRes,
			savedPlenoRes,
			raporSetRes,
		] = await Promise.all([
			siswaIds.length > 0
				? supabase.from('rapor_nilai_kuantitatif').select('*').in('siswa_id', siswaIds).eq('semester', 1).eq('tahun_ajaran', tahunAjaran)
				: { data: [] },
			siswaIds.length > 0
				? supabase.from('rapor_nilai_kuantitatif').select('*').in('siswa_id', siswaIds).eq('semester', 2).eq('tahun_ajaran', tahunAjaran)
				: { data: [] },
			siswaIds.length > 0
				? supabase.from('rapor_ketidakhadiran').select('*').in('siswa_id', siswaIds).eq('semester', 1).eq('tahun_ajaran', tahunAjaran)
				: { data: [] },
			siswaIds.length > 0
				? supabase.from('rapor_ketidakhadiran').select('*').in('siswa_id', siswaIds).eq('semester', 2).eq('tahun_ajaran', tahunAjaran)
				: { data: [] },
			supabase.from('mapel').select('id, mapel, nama_resmi, kelompok').neq('kelompok', 'Ekskul').not('id', 'in', '("MP-ASW","MP-KHOT")'),
			supabase.from('kurikulum_kktp').select('mapel_id, nilai_kktp, tahun_ajar_id, semester, updated_at').in('tingkat_kelas', tingkatCandidates),
			fetchPeriodKbmAndJadwal(supabase, {
				tahunAjar: tahunAjaran,
				semesters: [1, 2],
				kelas: klsData.nama_kelas,
				selectFields: 'mapel, tahun_ajar, semester',
			}),
			siswaIds.length > 0
				? supabase.from('rapor_pleno_kenaikan').select('*').in('siswa_id', siswaIds).eq('tahun_ajaran', tahunAjaran)
				: { data: [] },
			supabase.from('app_settings').select('value').eq('key', `rapor_pleno_${tahunAjaran}_${kelasId}`).maybeSingle(),
			supabase.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle(),
		]);

		const nk1 = nk1Res.data || [];
		const nk2 = nk2Res.data || [];
		const abs1 = abs1Res.data || [];
		const abs2 = abs2Res.data || [];
		const allMapels = mapelRes.data || [];

		const classMapelNames = new Set([
			...(jadwalKlsRes.jadwalRows || []).map((j) => j.mapel).filter(Boolean),
			...(jadwalKlsRes.kbmRows || []).map((k) => k.mapel).filter(Boolean),
		]);
		const gradedIds = new Set([...nk1.map((n) => n.mapel_id), ...nk2.map((n) => n.mapel_id)].filter(Boolean));

		const mapelList = allMapels.filter((m) => {
			if (classMapelNames.size === 0) return true;
			return classMapelNames.has(m.mapel) || classMapelNames.has(m.nama_resmi) || gradedIds.has(m.id);
		});
		const expectedMapelCount = mapelList.length > 0 ? mapelList.length : allMapels.length;

		// Gabungkan keputusan tersimpan: prioritaskan tabel rapor_pleno_kenaikan lalu app_settings
		const savedPlenoMap = { ...(savedPlenoRes?.data?.value || {}) };
		(plenoTableRes?.data || []).forEach((row) => {
			savedPlenoMap[row.siswa_id] = {
				keputusan: row.keputusan_pleno,
				catatan: row.catatan_pleno || '',
			};
		});

		const kktpByMapel = {};
		const kktpRows = [...(kktpRes.data || [])].sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
		kktpRows.forEach((row) => {
			if (!row.mapel_id || row.nilai_kktp === null || isNaN(Number(row.nilai_kktp))) return;
			if (row.tahun_ajar_id === tahunAjaran) {
				if (kktpByMapel[row.mapel_id] === undefined || row.semester === 2) {
					kktpByMapel[row.mapel_id] = Number(row.nilai_kktp);
				}
			} else if (kktpByMapel[row.mapel_id] === undefined) {
				kktpByMapel[row.mapel_id] = Number(row.nilai_kktp);
			}
		});

		// 3. Ambil Akumulasi Poin Pelanggaran / Prestasi Siswa KHUSUS periode tahun ajaran ini
		const poinPerSiswa = {};
		if (siswaIds.length > 0) {
			const { data: poinRows } = await supabase
				.from('poin')
				.select('siswa_id, tipe, poin')
				.in('siswa_id', siswaIds)
				.eq('tahun_ajar', tahunAjaran);

			(poinRows || []).forEach((p) => {
				if (!poinPerSiswa[p.siswa_id]) poinPerSiswa[p.siswa_id] = 0;
				const val = parseInt(p.poin || 0, 10);
				if (!Number.isNaN(val)) {
					poinPerSiswa[p.siswa_id] += p.tipe === 'positif' ? val : -val;
				}
			});
		}

		const batasMaksAlpa = Number(raporSetRes?.data?.value?.batas_maks_alpa) || 20;

		// 4. Evaluasi 4 Kriteria Resmi untuk Setiap Siswa
		const evaluasiList = siswaList.map((siswa) => {
			const sNk1 = nk1.filter((n) => n.siswa_id === siswa.id);
			const sNk2 = nk2.filter((n) => n.siswa_id === siswa.id);
			const sAbs1 = abs1.find((a) => a.siswa_id === siswa.id) || {};
			const sAbs2 = abs2.find((a) => a.siswa_id === siswa.id) || {};

			// Kriteria 1: Nilai tidak tuntas <= 2
			let mapelTidakTuntas = 0;
			const rincianTidakTuntas = [];
			const sem1MapelIds = new Set(sNk1.map((n) => n.mapel_id));
			const sem2MapelIds = new Set(sNk2.map((n) => n.mapel_id));

			mapelList.forEach((m) => {
				const val1 = sNk1.find((n) => n.mapel_id === m.id)?.nilai_akhir;
				const val2 = sNk2.find((n) => n.mapel_id === m.id)?.nilai_akhir;

				let rataRata = null;
				if (val1 !== undefined && val2 !== undefined) {
					rataRata = Math.round((Number(val1) + Number(val2)) / 2);
				} else if (val2 !== undefined) {
					rataRata = Number(val2);
				} else if (val1 !== undefined) {
					rataRata = Number(val1);
				}

				const mapelKktp = kktpByMapel[m.id] ?? defaultKKTP;
				if (rataRata !== null && rataRata < mapelKktp) {
					mapelTidakTuntas++;
					rincianTidakTuntas.push(`${m.nama_resmi || m.mapel} (${rataRata} < ${mapelKktp})`);
				}
			});

			const passKriteria1 = mapelTidakTuntas <= 2;

			// Kriteria 2: Alpa <= batasMaksAlpa (default 20 hari / ~10% hari efektif tahunan)
			const totalAlpa = (sAbs1.tanpa_keterangan ?? sAbs1.alpa ?? 0) + (sAbs2.tanpa_keterangan ?? sAbs2.alpa ?? 0);
			const passKriteria2 = totalAlpa <= batasMaksAlpa;

			// Kriteria 3: Perilaku / Sikap Minimal B
			const netPoin = poinPerSiswa[siswa.id] ?? 0;
			const konversi = konversiPoinKeSikap(netPoin);
			let sikapFinal = konversi.predikat;
			if (netPoin >= -49 && (sikapFinal === 'C' || sikapFinal === 'D')) {
				sikapFinal = 'B';
			}
			const passKriteria3 = sikapFinal === 'A' || sikapFinal === 'B';

			// Kriteria 4: Menyelesaikan seluruh program pembelajaran semester 1 & 2 (seluruh mapel intrakurikuler terisi)
			const sem1Count = mapelList.filter((m) => sem1MapelIds.has(m.id)).length;
			const sem2Count = mapelList.filter((m) => sem2MapelIds.has(m.id)).length;
			const passKriteria4 =
				expectedMapelCount > 0 && sem1Count >= expectedMapelCount && sem2Count >= expectedMapelCount;

			const allPassed = passKriteria1 && passKriteria2 && passKriteria3 && passKriteria4;
			const alasanGagal = [];
			if (!passKriteria1) alasanGagal.push(`${mapelTidakTuntas} mapel di bawah KKTP: ${rincianTidakTuntas.join(', ')}`);
			if (!passKriteria2) alasanGagal.push(`Alpa melebihi ${batasMaksAlpa} hari (${totalAlpa} hari)`);
			if (!passKriteria3) alasanGagal.push(`Predikat sikap ${sikapFinal} (di bawah B)`);
			if (!passKriteria4) {
				alasanGagal.push(`Kelengkapan mapel: Sem 1 (${sem1Count}/${expectedMapelCount}), Sem 2 (${sem2Count}/${expectedMapelCount})`);
			}

			const tingkatNormalized = extractTingkatRoman(String(klsData.tingkat || klsData.nama_kelas || '')) || tingkatKelas;
			const defaultNextClass =
				tingkatNormalized === 'VII'
					? 'Naik ke Kelas VIII'
					: tingkatNormalized === 'VIII'
					? 'Naik ke Kelas IX'
					: tingkatNormalized === 'X'
					? 'Naik ke Kelas XI'
					: tingkatNormalized === 'XI'
					? 'Naik ke Kelas XII'
					: 'Lulus dari Satuan Pendidikan';
			const savedDecision = savedPlenoMap[siswa.id] || {};

			return {
				siswa_id: siswa.id,
				nama_lengkap: siswa.nama_lengkap,
				nis: siswa.nis || '-',
				nisn: siswa.nisn || '-',
				kriteria: {
					k1_mapel_tuntas: { pass: passKriteria1, tidak_tuntas_count: mapelTidakTuntas, rincian: rincianTidakTuntas },
					k2_alpa: { pass: passKriteria2, total_alpa: totalAlpa, batas_maks: batasMaksAlpa },
					k3_sikap: { pass: passKriteria3, predikat: sikapFinal, net_poin: netPoin },
					k4_kelengkapan: {
						pass: passKriteria4,
						sem1_count: sem1Count,
						sem2_count: sem2Count,
						expected_count: expectedMapelCount,
					},
				},
				status_rekomendasi: allPassed ? 'Memenuhi Syarat Kenaikan' : 'Perlu Pembahasan Pleno',
				alasan_sistem: alasanGagal,
				keputusan_pleno: savedDecision.keputusan || (allPassed ? defaultNextClass : `Tinggal di Kelas ${klsData.nama_kelas}`),
				catatan_pleno: savedDecision.catatan || '',
				default_next_class: defaultNextClass,
			};
		});

		return NextResponse.json({
			kelas: klsData,
			tahun_ajaran: tahunAjaran,
			expected_mapel_count: expectedMapelCount,
			total_siswa: evaluasiList.length,
			memenuhi_syarat_count: evaluasiList.filter((e) => e.status_rekomendasi === 'Memenuhi Syarat Kenaikan').length,
			perlu_pembahasan_count: evaluasiList.filter((e) => e.status_rekomendasi !== 'Memenuhi Syarat Kenaikan').length,
			evaluasi: evaluasiList,
		});
	} catch (error) {
		console.error('Error GET erapor pleno:', error);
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
		const { kelas_id, tahun_ajaran, decisions, evaluations = {} } = body;

		if (!kelas_id || !tahun_ajaran || !decisions) {
			return NextResponse.json({ error: 'kelas_id, tahun_ajaran, dan decisions wajib diisi' }, { status: 400 });
		}

		// Validasi ketat: hanya Admin/Kurikulum/Superadmin ATAU Wali Kelas rombel terkait (Kepsek read-only)
		const hasAccess = await verifyWaliKelasAccess(supabase, {
			userId: auth.userId,
			role: auth.role,
			userName: auth.userName,
			kelasId: kelas_id,
			forWrite: true,
		});
		if (!hasAccess) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Anda bukan Wali Kelas rombel ini atau Administrator.' },
				{ status: 403 }
			);
		}

		// Proteksi kunci rombel / kunci global pada Pleno Kenaikan Kelas
		const semNum = parseInt(body.semester, 10) || 2;
		const lockInfo = await checkClassLock(supabase, {
			kelasId: kelas_id,
			tahunAjaran: tahun_ajaran,
			semester: semNum,
		});
		if (lockInfo.isLocked && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{
					error: `Akses Ditolak: Rombel ini telah dikunci (${lockInfo.lockedByName}). Keputusan pleno kenaikan kelas tidak dapat diubah lagi.`,
				},
				{ status: 403 }
			);
		}

		// Validasi keanggotaan siswa agar tidak dapat menimpa keputusan pleno siswa kelas lain
		const decisionStudentIds = Object.keys(decisions || {});
		const membership = await validateStudentIdsBelongToKelas(supabase, {
			kelasId: kelas_id,
			tahunAjaran: tahun_ajaran,
			semester: semNum,
			extraSemesters: [1],
			studentIds: decisionStudentIds,
		});
		if (!membership.valid) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Terdapat siswa yang bukan merupakan anggota rombel ini.' },
				{ status: 403 }
			);
		}

		const key = `rapor_pleno_${tahun_ajaran}_${kelas_id}`;
		await supabase.from('app_settings').upsert(
			{
				key,
				value: decisions,
				updated_at: new Date().toISOString(),
			},
			{ onConflict: 'key' }
		);

		try {
			const rows = Object.entries(decisions).map(([siswaId, d]) => {
				const meta = evaluations[siswaId] || d || {};
				const rec = meta.status_rekomendasi || (d.status_rekomendasi_sistem) || null;
				const alasan = Array.isArray(meta.alasan_sistem) ? meta.alasan_sistem.join('; ') : meta.alasan_sistem || '';
				const sikap = meta.sikap_ki1 || meta.kriteria?.k3_sikap?.predikat || 'B';
				return {
					siswa_id: siswaId,
					tahun_ajaran,
					status_rekomendasi_sistem: rec
						? String(rec).includes('Memenuhi')
							? 'Memenuhi Syarat'
							: 'Perlu Pembahasan'
						: null,
					alasan_sistem: alasan,
					sikap_ki1: sikap,
					sikap_ki2: meta.sikap_ki2 || sikap,
					keputusan_pleno: d.keputusan,
					catatan_pleno: d.catatan || '',
					diputuskan_oleh: auth.userId,
					updated_at: new Date().toISOString(),
				};
			});

			if (rows.length > 0) {
				await supabase.from('rapor_pleno_kenaikan').upsert(rows, { onConflict: 'siswa_id,tahun_ajaran' });
			}
		} catch (e) {
			console.warn('rapor_pleno_kenaikan upsert warning:', e.message);
		}

		return NextResponse.json({ success: true, count: Object.keys(decisions).length });
	} catch (error) {
		console.error('Error POST erapor pleno:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
