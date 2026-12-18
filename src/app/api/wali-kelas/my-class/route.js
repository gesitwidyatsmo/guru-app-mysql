import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getTodayDateString } from '@/lib/dateUtils';
import { normStatus, evaluateDailyAttendance, calculateHariAlfa, isJumatOrLibur } from '@/lib/absensiUtils';
import { getERaporAuth, getWaliClassesForUser, resolveWaliKelasName } from '@/lib/eraporAuth';
import { fetchSiswaSafe } from '@/utils/erapor';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
	'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export async function GET(req) {
	try {
		const { searchParams } = new URL(req.url);
		const requestedKelasId = searchParams.get('id_kelas');
		const scope = searchParams.get('scope') || 'full';

		// Ambil identitas user secara aman dari token tertandatangani / Supabase Auth
		const { userId, role: userRole, userName } = await getERaporAuth(req, supabaseAdmin);

		if (!userId) {
			return NextResponse.json({ error: 'Belum terautentikasi' }, { status: 401, headers: NO_STORE_HEADERS });
		}

		// Ambil tahun ajar aktif & kelas binaan secara paralel
		const canPreviewRequestedClass = Boolean(
			requestedKelasId && ['Admin', 'Kepala Sekolah', 'Kurikulum', 'Superadmin'].includes(userRole)
		);

		const [activeTARes, initialKelasRes] = await Promise.all([
			supabaseAdmin
				.from('tahun_ajar')
				.select('id, nama, semester, is_aktif')
				.eq('is_aktif', true)
				.maybeSingle(),
			canPreviewRequestedClass
				? supabaseAdmin
						.from('kelas')
						.select('id, nama_kelas, wali_kelas, id_wali_kelas, users!kelas_id_wali_kelas_fkey(nama_lengkap)')
						.eq('id', requestedKelasId)
						.maybeSingle()
				: getWaliClassesForUser(supabaseAdmin, { userId, userName }),
		]);

		const activeTA = activeTARes?.data || null;
		let targetKelas = canPreviewRequestedClass
			? initialKelasRes?.data || null
			: (initialKelasRes || [])[0] || null;

		// Jika preview kelas tidak ditemukan, fallback ke daftar kelas wali milik user
		if (!targetKelas && canPreviewRequestedClass && userId) {
			const waliClasses = await getWaliClassesForUser(supabaseAdmin, { userId, userName });
			targetKelas = waliClasses[0] || null;
		}

		// Jika bukan wali kelas aktif
		if (!targetKelas) {
			return NextResponse.json(
				{
					isWaliKelas: false,
					message: 'User tidak memiliki rombel kelas binaan aktif.',
					kelas: null,
				},
				{ headers: NO_STORE_HEADERS }
			);
		}

		const namaKelas = targetKelas.nama_kelas;

		// 3. Ambil seluruh siswa di kelas binaan ini beserta biodata lengkap (urut nomor_absen lalu nama_lengkap)
		const { data: siswaRaw, error: siswaErr } = await fetchSiswaSafe(supabaseAdmin, {
			kelasNama: namaKelas,
			status: null,
			columns: ['*'],
			orderByAbsen: true,
		});
		if (siswaErr) throw siswaErr;

		const siswaList = (siswaRaw || []).filter((s) => s.status === 'Aktif');
		const totalSiswa = siswaList.length;
		const totalLaki = siswaList.filter((s) => s.jenis_kelamin === 'Laki-laki').length;
		const totalPerempuan = siswaList.filter((s) => s.jenis_kelamin === 'Perempuan').length;
		const siswaIds = siswaList.map((s) => s.id);

		const resolvedWaliKelasName =
			resolveWaliKelasName(targetKelas) ||
			(targetKelas.id_wali_kelas === userId ? userName : '') ||
			'Belum ditentukan';

		// Mode ringan khusus halaman CRUD Biodata (tanpa beban query absensi/poin harian)
		if (scope === 'biodata') {
			return NextResponse.json(
				{
					isWaliKelas: true,
					userRole,
					kelas: {
						id: targetKelas.id,
						nama_kelas: targetKelas.nama_kelas,
						wali_kelas: resolvedWaliKelasName,
						id_wali_kelas: targetKelas.id_wali_kelas,
					},
					tahunAjar: activeTA || { nama: '2026/2027', semester: 1 },
					stats: {
						totalSiswa,
						lakiLaki: totalLaki,
						perempuan: totalPerempuan,
					},
					siswaList,
					allSiswa: siswaRaw || [],
				},
				{ headers: NO_STORE_HEADERS }
			);
		}

		// 4. AMBIL STATUS ABSENSI HARI INI (HARIAN & MAPEL) + POIN SECARA PARALEL
		const todayStr = getTodayDateString();

		const buildPoinPromise = () => {
			if (siswaIds.length === 0) return Promise.resolve({ data: [] });
			let poinQuery = supabaseAdmin
				.from('poin')
				.select('id, siswa_id, tipe, poin, aktifitas, tanggal, keterangan, created_at')
				.in('siswa_id', siswaIds)
				.order('tanggal', { ascending: false });

			// Filter per periode akademik aktif agar tidak akumulasi lintas tahun ajar
			if (activeTA?.nama) poinQuery = poinQuery.eq('tahun_ajar', activeTA.nama);
			if (activeTA?.semester) poinQuery = poinQuery.eq('semester', activeTA.semester);
			return poinQuery;
		};

		const [sesiHarianRes, sesiMapelRes, poinRes] = await Promise.all([
			// 4A. Ambil sesi resmi absensi_harian jika sudah pernah disimpan
			supabaseAdmin
				.from('absensi_harian')
				.select('sesi_id, tanggal, kelas')
				.eq('kelas', namaKelas)
				.eq('tanggal', todayStr)
				.maybeSingle(),
			// 4B. Ambil semua sesi absensi_mapel hari ini untuk kelas ini (Live Feed dari Guru Mapel)
			supabaseAdmin
				.from('absensi_mapel')
				.select(`
					sesi_id,
					guru_id,
					tanggal,
					jam_ke,
					kelas,
					mapel,
					users!absensi_mapel_guru_id_fkey(nama_lengkap),
					absensi_mapel_siswa (
						siswa_id,
						status,
						keterangan
					)
				`)
				.eq('kelas', namaKelas)
				.eq('tanggal', todayStr)
				.order('jam_ke', { ascending: true }),
			// 5. Ambil data poin perilaku kelas (difilter per periode aktif)
			buildPoinPromise(),
		]);

		const sesiHarianResmi = sesiHarianRes?.data || null;
		const sesiMapelTodayRaw = sesiMapelRes?.data || [];
		const poinRows = poinRes?.data || [];

		let officialDetails = [];
		if (sesiHarianResmi) {
			const { data: harianRows } = await supabaseAdmin
				.from('absensi_harian_siswa')
				.select('siswa_id, status, keterangan')
				.eq('sesi_id', sesiHarianResmi.sesi_id);
			officialDetails = harianRows || [];
		}

		const sesiMapelToday = (sesiMapelTodayRaw || []).map((s) => ({
			sesi_id: s.sesi_id,
			guru_id: s.guru_id,
			guru_nama: s.users?.nama_lengkap || 'Guru Pengajar',
			jam_ke: s.jam_ke,
			mapel: s.mapel,
			totalSiswaAbsen: (s.absensi_mapel_siswa || []).length,
			siswaDetails: s.absensi_mapel_siswa || [],
		}));

		// 4C. ALGORITMA CERDAS: MINIMAL HADIR 1 JP TETAP HADIR HARI ITU & DETEKSI BOLOS PARSIAL
		const siswaMapelBreakdown = [];
		const siswaBolosList = [];

		let autoHadir = 0;
		let autoSakit = 0;
		let autoIzin = 0;
		let autoAlfa = 0;

		siswaList.forEach((siswa) => {
			const sessions = [];

			sesiMapelToday.forEach((sesi) => {
				const rec = sesi.siswaDetails.find((d) => String(d.siswa_id) === String(siswa.id));
				if (rec) {
					sessions.push({
						jam_ke: sesi.jam_ke,
						mapel: sesi.mapel,
						guru: sesi.guru_nama,
						status: rec.status,
						keterangan: rec.keterangan || '',
					});
				}
			});

			const evalResult = evaluateDailyAttendance(sessions);
			const {
				recommendedStatus,
				recommendedKeterangan,
				isBolosParsial,
				hCount,
				sCount,
				iCount,
				aCount,
				totalJpHadir,
				totalJpAlfa,
				totalJpRecorded,
			} = evalResult;

			// Agregat hitungan
			if (recommendedStatus === 'Hadir') autoHadir++;
			else if (recommendedStatus === 'Sakit') autoSakit++;
			else if (recommendedStatus === 'Izin') autoIzin++;
			else if (recommendedStatus === 'Alfa') autoAlfa++;

			// Deteksi radar bolos / anomali
			if (isBolosParsial) {
				siswaBolosList.push({
					siswa_id: siswa.id,
					nama_lengkap: siswa.nama_lengkap,
					nis: siswa.nis,
					totalRecorded: totalJpRecorded,
					hCount,
					aCount,
					totalJpHadir,
					totalJpAlfa,
					tipeKasus: 'bolos_parsial',
					judulKasus: 'Membolos Jam Tertentu (Bolos Parsial)',
					keterangan: recommendedKeterangan,
					sessions,
				});
			}

			// Masukkan ke breakdown siswa
			siswaMapelBreakdown.push({
				siswa_id: siswa.id,
				nama_lengkap: siswa.nama_lengkap,
				nis: siswa.nis,
				jenis_kelamin: siswa.jenis_kelamin,
				totalRecorded: totalJpRecorded,
				hCount,
				sCount,
				iCount,
				aCount,
				totalJpHadir,
				totalJpAlfa,
				recommendedStatus,
				recommendedKeterangan,
				isBolosParsial,
				sessions,
			});
		});

		// 4D. Tentukan Statistik Akhir Hari Ini (Otomatis Sah 100% dari KBM Guru Mapel)
		const isJumat = isJumatOrLibur(todayStr);
		const hasMapelData = sesiMapelToday.length > 0;
		const hasOfficial = Boolean(sesiHarianResmi && officialDetails.length > 0);

		let finalHadir = 0;
		let finalSakit = 0;
		let finalIzin = 0;
		let finalAlfa = 0;

		if (hasMapelData) {
			finalHadir = autoHadir;
			finalSakit = autoSakit;
			finalIzin = autoIzin;
			finalAlfa = autoAlfa;
		} else if (hasOfficial) {
			officialDetails.forEach((r) => {
				const st = normStatus(r.status);
				if (st === 'hadir') finalHadir++;
				else if (st === 'sakit') finalSakit++;
				else if (st === 'izin') finalIzin++;
				else if (st === 'alfa') finalAlfa++;
			});
		}

		const finalBelum = Math.max(0, totalSiswa - (finalHadir + finalSakit + finalIzin + finalAlfa));
		const finalPctHadir = totalSiswa > 0 ? Math.round((finalHadir / totalSiswa) * 100) : 0;

		const absensiHariIniStats = {
			isJumat,
			recorded: hasMapelData || hasOfficial,
			isSah: hasMapelData || hasOfficial,
			source: hasMapelData ? 'auto_mapel' : hasOfficial ? 'official' : 'none',
			tanggal: todayStr,
			hadir: finalHadir,
			sakit: finalSakit,
			izin: finalIzin,
			alfa: finalAlfa,
			belum: finalBelum,
			persentaseHadir: finalPctHadir,
			totalSesiMapel: sesiMapelToday.length,
			sesiMapelToday: sesiMapelToday.map((s) => ({
				jam_ke: s.jam_ke,
				mapel: s.mapel,
				guru: s.guru_nama,
			})),
			details: siswaMapelBreakdown.map((s) => ({
				siswa_id: s.siswa_id,
				status: s.recommendedStatus,
				keterangan: s.recommendedKeterangan,
			})),
		};

		// 5. Olah data poin perilaku kelas (sudah diambil secara paralel di atas)
		let poinStats = {
			totalPositif: 0,
			totalNegatif: 0,
			totalLog: 0,
			recentLogs: [],
		};

		let siswaPerhatian = [];

		if (siswaIds.length > 0 && poinRows && poinRows.length > 0) {
			let pos = 0;
			let neg = 0;
			const siswaPoinMap = {};

			poinRows.forEach((p) => {
				const val = Math.abs(parseInt(p.poin || '0', 10));
				if (String(p.tipe || '').toLowerCase() === 'positif') {
					pos += val;
					siswaPoinMap[p.siswa_id] = (siswaPoinMap[p.siswa_id] || 0) + val;
				} else {
					neg += val;
					siswaPoinMap[p.siswa_id] = (siswaPoinMap[p.siswa_id] || 0) - val;
				}
			});

			poinStats = {
				totalPositif: pos,
				totalNegatif: neg,
				totalLog: poinRows.length,
				recentLogs: poinRows.slice(0, 10).map((p) => {
					const s = siswaList.find((sw) => String(sw.id) === String(p.siswa_id));
					return {
						...p,
						nama_siswa: s?.nama_lengkap || 'Siswa',
					};
				}),
			};

			// Radar perhatian: Siswa dengan poin minus paling besar
			const minusStudents = siswaList
				.map((s) => ({
					id: s.id,
					nama_lengkap: s.nama_lengkap,
					nis: s.nis,
					skorPoin: siswaPoinMap[s.id] || 0,
				}))
				.filter((s) => s.skorPoin < 0)
				.sort((a, b) => a.skorPoin - b.skorPoin);

			siswaPerhatian = minusStudents.slice(0, 5);
		}

		return NextResponse.json(
			{
				isWaliKelas: true,
				userRole,
				kelas: {
					id: targetKelas.id,
					nama_kelas: targetKelas.nama_kelas,
					wali_kelas: resolvedWaliKelasName,
					id_wali_kelas: targetKelas.id_wali_kelas,
				},
				tahunAjar: activeTA || { nama: '2026/2027', semester: 1 },
				stats: {
					totalSiswa,
					lakiLaki: totalLaki,
					perempuan: totalPerempuan,
					absensiHariIni: absensiHariIniStats,
					poin: poinStats,
				},
				siswaList,
				allSiswa: siswaRaw || [],
				siswaPerhatian,
				siswaBolosList,
				siswaMapelBreakdown,
			},
			{ headers: NO_STORE_HEADERS }
		);
	} catch (error) {
		console.error('Error GET /api/wali-kelas/my-class:', error);
		return NextResponse.json(
			{ error: 'Gagal memuat data rombel kelas binaan: ' + error.message },
			{ status: 500 }
		);
	}
}
