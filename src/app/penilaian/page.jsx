'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import Loader from '../components/loading';
import { createClient } from '@/utils/supabase/client';
import { useAcademic } from '@/context/AcademicContext';
import AcademicPeriodChip, { ArchiveBanner } from '@/app/components/AcademicPeriodChip';
import TaskCompletionPanel from '@/app/components/TaskCompletionPanel';
import { getTodayDateString } from '@/lib/dateUtils';
import {
	buildKktpLookup,
	buildTaskCompletionSummary,
	calcNilaiFromBenar as calcNilaiFromBenarUtil,
	clampScore,
	extractOnlineTaskPin,
	getTaskDisplayTitle,
	isOnlineTaskId,
	isValidScore,
	resolveTaskKkm,
} from '@/lib/penilaianUtils';
import {
	fetchTaskSidebarListFromApi,
	fetchTaskDetailFromApi,
	createTugasViaApi,
	updateTugasViaApi,
	patchStudentGradeViaApi,
	deleteTugasById,
	resolveClientUserContext,
	syncOnlineTaskParent,
} from '@/lib/penilaianClient';

export default function PenilaianPage() {
	const router = useRouter();
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery, isViewingActive } = useAcademic();

	// State Data Master
	const [kelasList, setKelasList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [siswaList, setSiswaList] = useState([]);
	const [kktpList, setKktpList] = useState([]);
	const [eraporLockInfo, setEraporLockInfo] = useState({ isLockedGlobal: false, locks: {} });

	// State Filter & Form
	const [userRole, setUserRole] = useState('');
	const [currentUserId, setCurrentUserId] = useState('');
	const [selectedKelas, setSelectedKelas] = useState('');
	const [selectedMapel, setSelectedMapel] = useState('');
	const [judul, setJudul] = useState('');
	const [type, setType] = useState('Formatif');
	const [deskripsi, setDeskripsi] = useState('');
	const [tanggal, setTanggal] = useState(() => getTodayDateString());
	const [nilai, setNilai] = useState({}); // Object {siswa_id: nilai}
	const [jumlahBenar, setJumlahBenar] = useState({}); // Object {siswa_id: jumlah_benar}
	const [modePenilaian, setModePenilaian] = useState('langsung'); // 'langsung' | 'jumlah_benar'
	const [totalSoal, setTotalSoal] = useState(25);
	const [skalaMaks, setSkalaMaks] = useState(100);
	const [pembulatan, setPembulatan] = useState('decimal_1'); // 'round' | 'decimal_1' | 'decimal_2'
	const [searchSiswa, setSearchSiswa] = useState('');

	// State UI
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	// State Daftar Tugas (Side/Top Menu)
	const [daftarTugas, setDaftarTugas] = useState([]);
	const [selectedTugasId, setSelectedTugasId] = useState('');
	const [loadingTugas, setLoadingTugas] = useState(false);
	const [initialSiswaIds, setInitialSiswaIds] = useState([]);
	const [refreshTrigger, setRefreshTrigger] = useState(0);

	// --- 1. Fetch Data Awal (Kelas, Mapel, Siswa, User) secara paralel ---
	useEffect(() => {
		const fetchAll = async () => {
			try {
				const supabase = createClient();
				const [userCtx, dataKelas, dataMapel, dataSiswa] = await Promise.all([
					resolveClientUserContext(supabase).catch(() => ({ role: '', userId: '' })),
					fetch('/api/kelas?all=false', { cache: 'no-store' }).then(res => res.json()),
					fetch(`/api/mapel?all=false&${buildPeriodeQuery()}`, { cache: 'no-store' }).then(res => res.json()),
					fetch('/api/siswa', { cache: 'no-store' }).then(res => res.json())
				]);

				if (userCtx?.role) setUserRole(userCtx.role);
				if (userCtx?.userId) setCurrentUserId(userCtx.userId);

				setKelasList(dataKelas || []);
				setMapelList(dataMapel || []);
				setSiswaList(dataSiswa || []);

				if (dataKelas && dataKelas.length > 0) {
					setSelectedKelas(dataKelas[0].kelas || dataKelas[0].nama_kelas);
				}
				if (dataMapel && dataMapel.length > 0) {
					setSelectedMapel(dataMapel[0].mapel || dataMapel[0].nama_mapel);
				}
			} catch (err) {
				console.error(err);
			} finally {
				setLoading(false);
			}
		};
		fetchAll();
	}, []);

	const siswaKelasIni = useMemo(
		() => siswaList.filter((s) => s.kelas === selectedKelas),
		[siswaList, selectedKelas]
	);

	// --- 1b. Fetch Master KKTP & Status Kunci E-Rapor untuk periode aktif ---
	useEffect(() => {
		if (!tahunAjar || !semester) return;
		let cancelled = false;
		const fetchMeta = async () => {
			try {
				const [resKktp, resLock] = await Promise.all([
					fetch(`/api/kktp?tahun_ajar=${encodeURIComponent(tahunAjar)}&semester=${semester}`, { cache: 'no-store' }).catch(() => null),
					fetch(`/api/erapor/lock-kelas?tahun_ajaran=${encodeURIComponent(tahunAjar)}&semester=${semester}`, { cache: 'no-store' }).catch(() => null),
				]);
				if (!cancelled && resKktp?.ok) {
					const kData = await resKktp.json();
					setKktpList(Array.isArray(kData) ? kData : []);
				}
				if (!cancelled && resLock?.ok) {
					const lData = await resLock.json();
					setEraporLockInfo({
						isLockedGlobal: Boolean(lData?.is_locked_global),
						locks: lData?.locks || {},
					});
				}
			} catch (e) {
				console.warn('Gagal memuat metadata KKTP / kunci e-rapor:', e);
			}
		};
		fetchMeta();
		return () => {
			cancelled = true;
		};
	}, [tahunAjar, semester]);

	const kktpMap = useMemo(() => buildKktpLookup(kktpList), [kktpList]);
	const activeKkm = useMemo(
		() => resolveTaskKkm({ kelas: selectedKelas, mapel: selectedMapel, kktpMap }),
		[selectedKelas, selectedMapel, kktpMap]
	);
	const activeSiswaKelasIni = useMemo(
		() => siswaKelasIni.filter((s) => !s.status || s.status === 'Aktif'),
		[siswaKelasIni]
	);
	const taskCompletionSummary = useMemo(
		() =>
			buildTaskCompletionSummary({
				activeStudents: activeSiswaKelasIni,
				scores: nilai,
				kkm: activeKkm,
			}),
		[activeSiswaKelasIni, nilai, activeKkm]
	);
	const selectedClassLock = useMemo(() => {
		const kelasObj = kelasList.find((k) => (k.kelas || k.nama_kelas) === selectedKelas);
		const kelasLock = kelasObj?.id ? eraporLockInfo.locks?.[kelasObj.id] : null;
		const isLocked = Boolean(eraporLockInfo.isLockedGlobal || kelasLock?.is_locked_wali);
		return {
			isLocked,
			lockedByName: eraporLockInfo.isLockedGlobal
				? 'Global Admin/Kurikulum'
				: (kelasLock?.locked_by_name || 'Wali Kelas'),
		};
	}, [kelasList, selectedKelas, eraporLockInfo]);

	// --- 2a. Reset ke mode "Tugas Baru" hanya saat Filter Kelas/Mapel/Periode Berubah ---
	useEffect(() => {
		if (!selectedKelas || !selectedMapel) return;

		setSelectedTugasId('');
		setJudul('');
		setType('Formatif');
		setDeskripsi('');
		setNilai({});
		setJumlahBenar({});
		setModePenilaian('langsung');
		setTotalSoal(25);
		setSkalaMaks(100);
		setPembulatan('decimal_1');
		setInitialSiswaIds([]);
		setTanggal(getTodayDateString());
		setSearchSiswa('');
	}, [selectedKelas, selectedMapel, tahunAjar, semester]);

	// --- 2b. Fetch Daftar Tugas saat Filter atau Data Berubah ---
	useEffect(() => {
		if (!selectedKelas || !selectedMapel) return;
		let cancelled = false;

		const fetchTugas = async () => {
			try {
				setLoadingTugas(true);
				const mappedTugas = await fetchTaskSidebarListFromApi({
					kelas: selectedKelas,
					mapel: selectedMapel,
					tahunAjar,
					semester,
					siswaList,
					kktpMap,
					onAuthResolved: ({ role, userId }) => {
						if (cancelled) return;
						if (role && !userRole) setUserRole(role);
						if (userId && !currentUserId) setCurrentUserId(userId);
					},
				});

				if (!cancelled) setDaftarTugas(mappedTugas);
			} catch (err) {
				console.error('Error fetching tugas:', err);
			} finally {
				if (!cancelled) setLoadingTugas(false);
			}
		};
		let lastFocusAt = Date.now();
		fetchTugas();
		const handleFocus = () => {
			if (!Swal.isVisible() && Date.now() - lastFocusAt > 60000) {
				lastFocusAt = Date.now();
				fetchTugas();
			}
		};
		window.addEventListener('focus', handleFocus);
		return () => {
			cancelled = true;
			window.removeEventListener('focus', handleFocus);
		};
	}, [selectedKelas, selectedMapel, tahunAjar, semester, refreshTrigger, siswaList.length, kktpMap, userRole, currentUserId]);

	// --- 3. Load Nilai Detail saat Tugas Dipilih ---
	useEffect(() => {
		if (!selectedTugasId) {
			// Mode "Tugas Baru" -> Reset Form
			setJudul('');
			setType('Formatif');
			setDeskripsi('');
			setNilai({});
			setJumlahBenar({});
			setModePenilaian('langsung');
			setTotalSoal(25);
			setSkalaMaks(100);
			setPembulatan('decimal_1');
			setInitialSiswaIds([]);
			setTanggal(getTodayDateString());
			return;
		}

		let cancelled = false;
		const loadNilaiTugas = async () => {
			try {
				const { header: headerData, scores: siswaData } = await fetchTaskDetailFromApi(selectedTugasId);
				if (cancelled) return;
				if (headerData) {
					const isOnline = isOnlineTaskId(headerData.tugas_id || selectedTugasId);
					setJudul(getTaskDisplayTitle(headerData));
					setType(headerData.type || 'Formatif');
					setDeskripsi(isOnline ? '' : (headerData.deskripsi || ''));
					setTanggal(headerData.tanggal);
					setModePenilaian(headerData.mode_penilaian || 'langsung');
					setTotalSoal(headerData.total_soal || 25);
					setSkalaMaks(headerData.skala_maks || 100);
					setPembulatan(headerData.pembulatan || 'decimal_1');
				}

				if (siswaData) {
					const existingIds = siswaData.map((item) => item.siswa_id);
					setInitialSiswaIds(existingIds);

					const nilaiMap = {};
					const benarMap = {};
					siswaData.forEach((item) => {
						nilaiMap[item.siswa_id] = item.nilai !== null ? String(item.nilai) : '';
						benarMap[item.siswa_id] = item.jumlah_benar !== null && item.jumlah_benar !== undefined ? String(item.jumlah_benar) : '';
					});
					setNilai(nilaiMap);
					setJumlahBenar(benarMap);
				}
			} catch (err) {
				console.error('Error loading nilai tugas:', err);
			}
		};
		loadNilaiTugas();
		return () => {
			cancelled = true;
		};
	}, [selectedTugasId]);

	// --- Helper Functions ---

	const escapeHtml = (val) =>
		String(val ?? '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');

	const isStudentActive = (s) => !s?.status || s.status === 'Aktif';

	const getSiswaById = (siswaId) => {
		return siswaList.find((s) => s.id === siswaId);
	};

	const getNilaiColor = (nilaiValue) => {
		if (!isValidScore(nilaiValue)) return 'bg-[#E8E8E8] text-[#0D0D0D]';
		const n = Number(nilaiValue);
		if (n >= 90) return 'bg-[#00A693] text-white';
		if (n >= 80) return 'bg-[#2F80ED] text-white';
		if (n >= 70) return 'bg-[#F5C518] text-[#0D0D0D]';
		if (n >= 60) return 'bg-[#E8451A] text-white';
		return 'bg-[#0D0D0D] text-white';
	};

	const getPredikat = (nilaiValue) => {
		if (!isValidScore(nilaiValue)) return '-';
		const n = Number(nilaiValue);
		if (n >= 90) return 'A';
		if (n >= 80) return 'B';
		if (n >= 70) return 'C';
		if (n >= 60) return 'D';
		return 'E';
	};

	// Kalkulasi Nilai dari Jumlah Benar (delegate ke helper terpusat)
	const calcNilaiFromBenar = (benar, total = totalSoal, skala = skalaMaks, roundType = pembulatan) => {
		return calcNilaiFromBenarUtil(benar, total, skala, roundType);
	};

	// Handle input manual (Mode Langsung)
	const handleNilaiChange = (siswaId, value) => {
		if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
			setNilai((prev) => ({
				...prev,
				[siswaId]: value,
			}));
		}
	};

	// Handle input jumlah benar (Mode Jumlah Benar)
	const handleJumlahBenarChange = (siswaId, value) => {
		const max = parseFloat(totalSoal) || 100;
		if (value === '') {
			setJumlahBenar((prev) => ({ ...prev, [siswaId]: '' }));
			setNilai((prev) => ({ ...prev, [siswaId]: '' }));
			return;
		}
		let num = parseFloat(value);
		if (num < 0) num = 0;
		if (num > max) num = max;
		const clampedStr = String(num);
		setJumlahBenar((prev) => ({ ...prev, [siswaId]: clampedStr }));
		const calculated = calcNilaiFromBenar(clampedStr, totalSoal, skalaMaks, pembulatan);
		setNilai((prev) => ({ ...prev, [siswaId]: String(calculated) }));
	};

	// Recalculate saat konfigurasi Total Soal / Skala / Pembulatan berubah
	const recalculateLiveScores = (nextTotal = totalSoal, nextSkala = skalaMaks, nextPembulatan = pembulatan) => {
		if (modePenilaian !== 'jumlah_benar') return;
		const t = Math.max(1, parseFloat(nextTotal) || 100);
		const updatedNilai = {};
		const updatedBenar = {};
		Object.keys(jumlahBenar).forEach((id) => {
			const b = jumlahBenar[id];
			if (isValidScore(b)) {
				const clamped = Math.min(Math.max(parseFloat(b) || 0, 0), t);
				updatedBenar[id] = String(clamped);
				updatedNilai[id] = String(calcNilaiFromBenar(clamped, t, nextSkala, nextPembulatan));
			}
		});
		setJumlahBenar((prev) => ({ ...prev, ...updatedBenar }));
		setNilai((prev) => ({ ...prev, ...updatedNilai }));
	};

	const handleTotalSoalChange = (newTotal) => {
		setTotalSoal(newTotal);
		recalculateLiveScores(newTotal, skalaMaks, pembulatan);
	};

	const handleSkalaMaksChange = (newSkala) => {
		setSkalaMaks(newSkala);
		recalculateLiveScores(totalSoal, newSkala, pembulatan);
	};

	const handlePembulatanChange = (newPembulatan) => {
		setPembulatan(newPembulatan);
		recalculateLiveScores(totalSoal, skalaMaks, newPembulatan);
	};

	// Aksi Cepat Eksplisit: Tandai siswa aktif yang masih kosong dengan nilai 0
	const handleFillEmptyWithZero = () => {
		const activeStudents = siswaKelasIni.filter(isStudentActive);
		const nextNilai = { ...nilai };
		const nextBenar = { ...jumlahBenar };
		let filledCount = 0;

		activeStudents.forEach((s) => {
			if (modePenilaian === 'jumlah_benar') {
				if (!isValidScore(nextBenar[s.id])) {
					nextBenar[s.id] = '0';
					nextNilai[s.id] = '0';
					filledCount++;
				}
			} else if (!isValidScore(nextNilai[s.id])) {
				nextNilai[s.id] = '0';
				filledCount++;
			}
		});

		setJumlahBenar(nextBenar);
		setNilai(nextNilai);

		Swal.mixin({
			toast: true,
			position: 'top-end',
			showConfirmButton: false,
			timer: 2000,
			timerProgressBar: true,
		}).fire({
			icon: filledCount > 0 ? 'success' : 'info',
			title: filledCount > 0 ? `${filledCount} siswa kosong diisi nilai 0` : 'Semua siswa aktif sudah memiliki nilai',
		});
	};

	// Quick Actions (Set All Max & Clear)
	const handleSetAllMax = () => {
		const newBenar = {};
		const newNilai = {};
		const max = parseFloat(totalSoal) || 25;
		const calculated = calcNilaiFromBenar(max, totalSoal, skalaMaks, pembulatan);
		filteredSiswa.forEach((s) => {
			if (isStudentActive(s)) {
				newBenar[s.id] = String(max);
				newNilai[s.id] = String(calculated);
			}
		});
		setJumlahBenar((prev) => ({ ...prev, ...newBenar }));
		setNilai((prev) => ({ ...prev, ...newNilai }));

		const Toast = Swal.mixin({
			toast: true,
			position: 'top-end',
			showConfirmButton: false,
			timer: 2000,
			timerProgressBar: true,
		});
		Toast.fire({
			icon: 'success',
			title: `Semua siswa diisi ${max} Benar (Nilai ${calculated})`,
		});
	};

	const handleClearAll = () => {
		setNilai({});
		setJumlahBenar({});
	};

	// Refresh data setelah edit
	const refreshCurrentTugasData = async (tugasId) => {
		setRefreshTrigger(prev => prev + 1);
		if (!tugasId) return;
		try {
			const { scores: siswaData } = await fetchTaskDetailFromApi(tugasId);
			if (siswaData) {
				const existingIds = siswaData.map((item) => item.siswa_id);
				setInitialSiswaIds(existingIds);

				const nilaiMap = {};
				const benarMap = {};
				siswaData.forEach((item) => {
					nilaiMap[item.siswa_id] = item.nilai !== null ? String(item.nilai) : '';
					benarMap[item.siswa_id] = item.jumlah_benar !== null && item.jumlah_benar !== undefined ? String(item.jumlah_benar) : '';
				});
				setNilai(nilaiMap);
				setJumlahBenar(benarMap);
			}
		} catch (err) {
			console.error('Error refreshing current tugas data:', err);
		}
	};

	// --- 4. Logic Simpan & Update ---

	// Simpan Massal (Hanya untuk Mode Tugas Baru)
	const handleSimpanMassal = async () => {
		if (userRole === 'Kepala Sekolah') {
			Swal.fire('Akses Ditolak', 'Kepala Sekolah hanya memiliki hak akses pantau (read-only).', 'warning');
			return;
		}
		if (!isViewingActive) {
			Swal.fire({
				icon: 'warning',
				title: 'Mode Arsip',
				text: 'Anda sedang melihat periode lampau. Pindah ke periode aktif terlebih dahulu untuk membuat penilaian baru.',
			});
			return;
		}
		if (!judul.trim()) {
			Swal.fire({
				icon: 'error',
				title: 'Judul Kosong',
				text: 'Masukkan judul tugas/penilaian',
				confirmButtonColor: '#4F46E5',
			});
			return;
		}

		// Ambil seluruh siswa aktif kelas (termasuk jika guru sedang mengetik di kotak pencarian)
		const activeStudents = siswaKelasIni.filter(isStudentActive);
		const filledEntries = [];
		activeStudents.forEach((s) => {
			if (modePenilaian === 'jumlah_benar') {
				const b = jumlahBenar[s.id];
				if (isValidScore(b)) {
					const score = calcNilaiFromBenar(b, totalSoal, skalaMaks, pembulatan);
					filledEntries.push({
						siswa_id: s.id,
						nilai: Number(score),
						jumlah_benar: parseFloat(b),
					});
				}
			} else {
				const n = nilai[s.id];
				if (isValidScore(n)) {
					filledEntries.push({
						siswa_id: s.id,
						nilai: clampScore(Number(n), 0, 100),
						jumlah_benar: null,
					});
				}
			}
		});

		const terisi = filledEntries.length;
		const kosongCount = Math.max(0, activeStudents.length - terisi);

		if (terisi === 0) {
			Swal.fire({
				icon: 'warning',
				title: 'Tidak Ada Nilai',
				text: 'Masukkan minimal 1 nilai (atau 0) untuk siswa aktif',
				confirmButtonColor: '#4F46E5',
			});
			return;
		}

		if (!navigator.onLine) {
			await Swal.fire({
				icon: 'warning',
				title: 'Koneksi Terputus',
				text: 'Anda sedang offline. Silakan hubungkan kembali internet Anda sebelum menyimpan penilaian agar data tidak hilang.',
			});
			return;
		}

		const safeTotalSoal = Math.max(1, parseInt(totalSoal) || 100);
		const safeSkalaMaks = clampScore(parseInt(skalaMaks) || 100, 1, 100);

		const payload = {
			judul,
			type,
			deskripsi,
			kelas: selectedKelas,
			mapel: selectedMapel,
			tanggal,
			mode_penilaian: modePenilaian,
			total_soal: safeTotalSoal,
			skala_maks: safeSkalaMaks,
			pembulatan,
			nilai: filledEntries,
		};

		setSaving(true);
		const confirmMsg = kosongCount > 0
			? `Menyimpan nilai untuk ${terisi} siswa (${kosongCount} siswa aktif belum diisi dan dibiarkan Belum Dinilai).`
			: `Menyimpan nilai untuk seluruh ${terisi} siswa aktif (${modePenilaian === 'jumlah_benar' ? 'Mode Jumlah Benar' : 'Mode Nilai Langsung'}).`;

		const { value: createdTugasId } = await Swal.fire({
			title: 'Simpan Nilai Baru?',
			text: confirmMsg,
			icon: 'question',
			showCancelButton: true,
			confirmButtonColor: '#4F46E5',
			cancelButtonColor: '#6B7280',
			confirmButtonText: 'Ya, Simpan',
			cancelButtonText: 'Batal',
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			preConfirm: async () => {
				try {
					const tugasId = `TGS-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
					const res = await createTugasViaApi({
						tugasId,
						judul: judul.trim(),
						type,
						deskripsi,
						kelas: selectedKelas,
						mapel: selectedMapel,
						tanggal,
						tahun_ajar: tahunAjarAktif,
						semester: semesterAktif,
						mode_penilaian: modePenilaian,
						total_soal: payload.total_soal,
						skala_maks: payload.skala_maks,
						pembulatan,
						nilai: payload.nilai,
					});
					return res?.tugasId || tugasId;
				} catch (err) {
					Swal.showValidationMessage(err.message || 'Gagal menyimpan nilai');
					return false;
				}
			}
		});

		setSaving(false);
		if (createdTugasId) {
			setSelectedTugasId(createdTugasId);
			setRefreshTrigger(prev => prev + 1);
			await Swal.fire({
				icon: 'success',
				title: 'Berhasil!',
				text: 'Tugas baru berhasil dibuat dan disimpan.',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	// Edit Nilai Per Siswa (Popup) - Mode Tugas Lama
	const handleEditNilai = async (siswaId, currentNilai, currentBenar) => {
		if (userRole === 'Kepala Sekolah') return;
		const siswa = getSiswaById(siswaId);
		if (!siswa) return;

		const isJumlahBenarMode = modePenilaian === 'jumlah_benar';
		const curBenar = isValidScore(currentBenar) ? currentBenar : '';
		const curNilai = isValidScore(currentNilai) ? String(currentNilai) : '';
		const safeSkala = clampScore(parseFloat(skalaMaks) || 100, 1, 100);
		const fallbackBenar = curNilai !== '' ? Math.round((parseFloat(curNilai) / safeSkala) * (parseFloat(totalSoal) || 25)) : '';

		const { value: resultData } = await Swal.fire({
			title: `<h3 class="text-2xl font-black text-[#0D0D0D] uppercase tracking-tight">Edit Nilai</h3>`,
			html: `
        <div class="text-left bg-[#FFF5F0] p-4 mb-6 border-4 border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D]">
          <p class="text-xs font-bold text-[#0D0D0D] mb-1 uppercase tracking-wider">Siswa</p>
          <p class="font-black text-[#0D0D0D] text-lg leading-tight mb-2">${escapeHtml(siswa.nama_lengkap)}</p>
          <p class="text-[10px] font-bold font-mono text-[#0D0D0D] bg-white border-2 border-[#0D0D0D] inline-block px-2 py-0.5 shadow-[2px_2px_0px_0px_#0D0D0D]">NIS: ${escapeHtml(siswa.nis || '-')}</p>
        </div>
        ${isJumlahBenarMode ? `
        <div class="mb-4 text-left">
          <div class="flex justify-between items-center mb-2">
            <label class="block text-sm font-black text-[#0D0D0D] uppercase tracking-widest">Jumlah Benar (Maks: ${totalSoal})</label>
            <span class="text-xs font-black bg-[#F5C518] px-2 py-0.5 border-2 border-[#0D0D0D] shadow-[1px_1px_0px_0px_#0D0D0D]">Total ${totalSoal} Soal</span>
          </div>
          <input 
            id="swal-input-benar" 
            type="number" 
            class="w-full px-4 py-3 border-4 border-[#0D0D0D] bg-white text-3xl text-center font-black text-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] outline-none focus:bg-[#A3E635] transition-colors"
            min="0" 
            max="${totalSoal}" 
            value="${curBenar !== '' ? curBenar : fallbackBenar}"
            placeholder="0"
          >
          <div class="mt-4 p-3 bg-[#E8E8E8] border-2 border-[#0D0D0D] flex items-center justify-between shadow-[2px_2px_0px_0px_#0D0D0D]">
            <span class="text-xs font-black uppercase tracking-wider text-[#0D0D0D]">Nilai Terkonversi:</span>
            <span id="swal-preview-nilai" class="text-2xl font-black text-[#00A693]">${curNilai !== '' ? curNilai : '0'}</span>
          </div>
        </div>
        ` : `
        <div class="mb-2 text-left">
          <label class="block text-sm font-black text-[#0D0D0D] mb-2 uppercase tracking-widest">Input Nilai (0 - 100)</label>
          <input 
            id="swal-input-nilai" 
            type="number" 
            class="w-full px-4 py-3 border-4 border-[#0D0D0D] bg-white text-3xl text-center font-black text-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] outline-none focus:bg-[#F5C518] transition-colors"
            min="0" 
            max="100" 
            value="${curNilai}"
            placeholder="Kosongkan untuk menghapus"
          >
        </div>
        `}
      `,
			showCancelButton: true,
			confirmButtonText: 'SIMPAN',
			cancelButtonText: 'BATAL',
			buttonsStyling: false,
			customClass: {
				popup: 'border-4 border-[#0D0D0D] rounded-none shadow-[8px_8px_0px_0px_#0D0D0D] bg-white',
				title: 'pt-4',
				confirmButton: 'bg-[#00A693] text-white font-black px-6 py-3 mx-2 border-4 border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-x-0 active:translate-y-0 active:shadow-[0px_0px_0px_0px_#0D0D0D] transition-all uppercase disabled:opacity-50',
				cancelButton: 'bg-[#E8451A] text-white font-black px-6 py-3 mx-2 border-4 border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-x-0 active:translate-y-0 active:shadow-[0px_0px_0px_0px_#0D0D0D] transition-all uppercase disabled:opacity-50',
			},
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			didOpen: () => {
				if (isJumlahBenarMode) {
					const inputBenar = document.getElementById('swal-input-benar');
					const previewEl = document.getElementById('swal-preview-nilai');
					const updatePreview = () => {
						const val = inputBenar.value;
						const score = calcNilaiFromBenar(val, totalSoal, skalaMaks, pembulatan);
						if (previewEl) previewEl.textContent = score !== '' ? score : '0';
					};
					inputBenar.addEventListener('input', updatePreview);
				}
			},
			focusConfirm: false,
			preConfirm: async () => {
				let finalScore = null;
				let jumlahBenar = null;
				let isDelete = false;

				if (isJumlahBenarMode) {
					const val = document.getElementById('swal-input-benar').value;
					const max = parseFloat(totalSoal) || 100;
					if (val.trim() === '') {
						isDelete = true;
					} else {
						if (isNaN(parseFloat(val)) || parseFloat(val) < 0 || parseFloat(val) > max) {
							Swal.showValidationMessage(`Masukkan jumlah benar valid (0 - ${max})`);
							return false;
						}
						finalScore = Number(calcNilaiFromBenar(val, totalSoal, skalaMaks, pembulatan));
						jumlahBenar = parseFloat(val);
					}
				} else {
					const val = document.getElementById('swal-input-nilai').value;
					if (val.trim() === '') {
						isDelete = true;
					} else {
						if (isNaN(parseFloat(val)) || parseFloat(val) < 0 || parseFloat(val) > 100) {
							Swal.showValidationMessage('Masukkan nilai valid (0-100)');
							return false;
						}
						finalScore = parseFloat(val);
					}
				}

				try {
					const res = await patchStudentGradeViaApi({
						tugasId: selectedTugasId,
						siswaId,
						nilai: finalScore,
						jumlah_benar: jumlahBenar,
						isDelete,
					});

					return {
						finalScore: res?.finalScore ?? finalScore,
						jumlahBenar: res?.jumlahBenar ?? jumlahBenar,
						isDelete: Boolean(res?.isDelete),
					};
				} catch (err) {
					Swal.showValidationMessage(err.message || 'Gagal menyimpan nilai');
					return false;
				}
			},
		});

		if (resultData) {
			await refreshCurrentTugasData(selectedTugasId);
			await Swal.fire({
				icon: 'success',
				title: resultData.isDelete ? 'Nilai Dihapus' : 'Tersimpan',
				text: resultData.isDelete
					? `Nilai ${siswa.nama_lengkap} berhasil dikosongkan`
					: `Nilai ${siswa.nama_lengkap} diupdate menjadi ${resultData.finalScore}`,
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	// Hapus Tugas
	const handleHapusTugas = async () => {
		if (!selectedTugasId) return;

		const result = await Swal.fire({
			title: 'Hapus Tugas?',
			html: `
				<div class="text-left">
					<p class="text-gray-700 mb-2">Anda akan menghapus tugas:</p>
					<div class="bg-red-50 p-3 rounded-lg border border-red-200">
						<p class="font-bold text-red-700">${escapeHtml(judul)}</p>
						<p class="text-sm text-red-600 mt-1">${escapeHtml(selectedKelas)} - ${escapeHtml(selectedMapel)}</p>
					</div>
					<p class="text-sm text-gray-500 mt-3">⚠️ Semua nilai siswa untuk tugas ini akan dihapus permanen!</p>
				</div>
			`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#EF4444',
			cancelButtonColor: '#6B7280',
			confirmButtonText: 'Ya, Hapus!',
			cancelButtonText: 'Batal',
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			preConfirm: async () => {
				try {
					await deleteTugasById(selectedTugasId);
					return true;
				} catch (err) {
					Swal.showValidationMessage(err.message || 'Gagal menghapus tugas');
					return false;
				}
			}
		});

		if (result.isConfirmed) {
			setSelectedTugasId('');
			setRefreshTrigger(prev => prev + 1);
			setJudul('');
			setType('Formatif');
			setDeskripsi('');
			setNilai({});
			setJumlahBenar({});
			setModePenilaian('langsung');
			setTotalSoal(25);
			setSkalaMaks(100);

			setPembulatan('decimal_1');
			setInitialSiswaIds([]);
			setTanggal(getTodayDateString());

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil Dihapus!',
				text: `Data nilai berhasil dihapus`,
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	// Update Judul / Tanggal / Konfigurasi (Mode Edit)
	const handleUpdateInfoTugas = async () => {
		if (userRole === 'Kepala Sekolah') return;
		if (!selectedTugasId) return;
		if (!judul.trim()) {
			Swal.fire('Error', 'Judul tidak boleh kosong', 'error');
			return;
		}

		setSaving(true);
		try {
			const safeTotalSoal = Math.max(1, parseInt(totalSoal) || 100);
			const safeSkalaMaks = clampScore(parseInt(skalaMaks) || 100, 1, 100);
			const isOnline = isOnlineTaskId(selectedTugasId);

			await updateTugasViaApi({
				tugasId: selectedTugasId,
				judul: judul.trim(),
				type,
				deskripsi,
				kelas: selectedKelas,
				mapel: selectedMapel,
				tanggal,
				mode_penilaian: modePenilaian,
				total_soal: safeTotalSoal,
				skala_maks: safeSkalaMaks,
				pembulatan,
			});

			if (isOnline) {
				await syncOnlineTaskParent({
					tugasId: selectedTugasId,
					judul: judul.trim(),
					type,
					kategori: type || 'Formatif',
				});
			}

			if (modePenilaian === 'jumlah_benar') {
				await refreshCurrentTugasData(selectedTugasId);
			}

			const Toast = Swal.mixin({
				toast: true,
				position: 'top-end',
				showConfirmButton: false,
				timer: 3000,
				timerProgressBar: true,
			});
			Toast.fire({
				icon: 'success',
				title: 'Informasi tugas diperbarui',
			});

			// Refresh sidebar sesuai periode aktif yang sedang dibuka
			const mappedTugas = await fetchTaskSidebarListFromApi({
				kelas: selectedKelas,
				mapel: selectedMapel,
				tahunAjar,
				semester,
				siswaList,
				kktpMap,
			});
			setDaftarTugas(mappedTugas);
		} catch (err) {
			console.error(err);
			Swal.fire('Error', err.message || 'Terjadi kesalahan saat menyimpan', 'error');
		} finally {
			setSaving(false);
		}
	};

	// --- Filter manual Data Siswa ---
	const filteredSiswa = siswaKelasIni.filter((s) => (s.nama_lengkap?.toLowerCase() || '').includes(searchSiswa.toLowerCase()) || (s.nis?.toLowerCase() || '').includes(searchSiswa.toLowerCase()));

	// --- 5. Render UI ---

	if (loading) {
		return <Loader />;
	}

	return (
		<div className='min-h-screen bg-[var(--background)] pb-32'>
			{/* Header Gradient */}
			<div className='bg-[#F5C518] border-b-4 border-[#0D0D0D] pb-12 pt-8 px-4 sm:px-8 shadow-[0px_4px_0px_0px_rgba(0,0,0,0.05)]'>
				<div className='max-w-6xl mx-auto'>
					<div className='flex flex-wrap items-center justify-between gap-3 mb-6'>
						<div className='flex items-center gap-3 sm:gap-4 min-w-0'>
							<button
								onClick={() => router.back()}
								className='neo-btn-outline bg-white flex items-center justify-center p-2 rounded-xl text-[#0D0D0D] shrink-0'>
								<svg
									className='w-6 h-6'
									fill='none'
									stroke='currentColor'
									viewBox='0 0 24 24'
									strokeWidth={3}>
									<path
										strokeLinecap='round'
										strokeLinejoin='round'
										d='M15 19l-7-7 7-7'
									/>
								</svg>
							</button>
							<h1 className='text-2xl sm:text-3xl font-black text-[#0D0D0D] uppercase tracking-tight truncate'>Input Penilaian</h1>
						</div>
						<div className='shrink-0 ml-auto sm:ml-0'>
							<AcademicPeriodChip align='right' />
						</div>
					</div>

					{/* Filter Section */}
					<div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
						<div className='neo-card bg-white p-4'>
							<label className='font-bold text-[#0D0D0D] text-sm mb-2 block uppercase tracking-tight'>Kelas</label>
							<div className='relative'>
								<select
									value={selectedKelas}
									onChange={(e) => setSelectedKelas(e.target.value)}
									className='neo-input appearance-none bg-white pr-10 cursor-pointer w-full'>
									{kelasList.map((k) => (
										<option
											key={k.id}
											value={k.kelas || k.nama_kelas}>
											{k.kelas || k.nama_kelas}
										</option>
									))}
								</select>
								<div className='absolute inset-y-0 right-4 flex items-center pointer-events-none font-bold text-[#0D0D0D]'>▼</div>
							</div>
						</div>
						<div className='neo-card bg-white p-4'>
							<label className='font-bold text-[#0D0D0D] text-sm mb-2 block uppercase tracking-tight'>Mata Pelajaran</label>
							<div className='relative'>
								<select
									value={selectedMapel}
									onChange={(e) => setSelectedMapel(e.target.value)}
									className='neo-input appearance-none bg-white pr-10 cursor-pointer w-full'>
									{mapelList.map((m) => (
										<option
											key={m.id}
											value={m.mapel || m.nama_mapel}>
											{m.mapel || m.nama_mapel}
										</option>
									))}
								</select>
								<div className='absolute inset-y-0 right-4 flex items-center pointer-events-none font-bold text-[#0D0D0D]'>▼</div>
							</div>
						</div>
					</div>
				</div>
			</div>

			<ArchiveBanner />
			{selectedClassLock.isLocked && (
				<div className='max-w-6xl mx-auto px-4 sm:px-8 mt-6 relative z-10'>
					<div className='bg-[#F5C518] text-[#0D0D0D] p-4 border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-center gap-3'>
							<span className='text-2xl'>🔒</span>
							<div>
								<div className='font-black text-sm uppercase tracking-wider'>
									Perhatian: E-Rapor Kelas {selectedKelas} Terkunci ({selectedClassLock.lockedByName})
								</div>
								<div className='text-xs font-bold'>
									Nilai rapor pada periode ini sudah dikunci. Perubahan nilai mentah di halaman ini tidak otomatis menimpa nilai E-Rapor yang terkunci.
								</div>
							</div>
						</div>
					</div>
				</div>
			)}
			{userRole === 'Kepala Sekolah' && (
				<div className='max-w-6xl mx-auto px-4 sm:px-8 mt-6 relative z-10'>
					<div className='bg-[#6366F1] text-white p-4 border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-center gap-3'>
							<span className='text-2xl'>🎓</span>
							<div>
								<div className='font-black text-sm uppercase tracking-wider'>Mode Supervisi Eksekutif: Nilai Siswa</div>
								<div className='text-xs font-bold opacity-90'>Memantau rekapitulasi penilaian dan capaian hasil belajar seluruh siswa (Hanya Lihat).</div>
							</div>
						</div>
						<span className='bg-white text-[#0D0D0D] px-3 py-1 text-xs font-black uppercase border-[2px] border-[#0D0D0D] w-fit'>
							Read Only
						</span>
					</div>
				</div>
			)}

			<div className='max-w-6xl mx-auto px-4 sm:px-8 -mt-6 relative z-10'>
				<div className='grid grid-cols-1 lg:grid-cols-4 gap-6'>
					{/* SIDEBAR: Daftar Tugas */}
					<div className='lg:col-span-1 space-y-4'>
						<div className='neo-card bg-white p-4 h-fit'>
							<div className='flex items-center justify-between mb-4 border-b-2 border-[#0D0D0D] pb-2'>
								<h2 className='font-black text-[#0D0D0D] uppercase tracking-tight text-lg'>Daftar Tugas</h2>
							</div>

							<div className='space-y-3 max-h-[540px] overflow-y-auto pr-2 custom-scrollbar'>
								{/* Item "Tugas Baru" */}
								{userRole !== 'Kepala Sekolah' && (
								<div
									onClick={() => setSelectedTugasId('')}
									className={`p-3 rounded-xl cursor-pointer transition-all border-2 border-[#0D0D0D] ${
										!selectedTugasId ? 'bg-[#00A693] text-white shadow-[2px_2px_0px_0px_#0D0D0D] translate-y-0' : 'bg-white text-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-[1px] hover:-translate-x-[1px] hover:shadow-[4px_4px_0px_0px_#0D0D0D]'
									}`}>
									<p className='font-bold text-sm'>📝 Tugas Baru</p>
									<p className={`text-xs mt-1 font-bold ${!selectedTugasId ? 'text-white' : 'text-gray-500'}`}>Buat penilaian baru</p>
								</div>
								)}

								{/* List Tugas Existing */}
								{loadingTugas ? (
									<p className='text-center text-xs text-[#0D0D0D] font-bold py-4 border-2 border-[#0D0D0D] rounded-xl bg-white'>Memuat...</p>
								) : daftarTugas.length === 0 ? (
									<p className='text-center text-xs text-[#0D0D0D] font-bold py-4 border-2 border-[#0D0D0D] rounded-xl bg-white'>Belum ada riwayat tugas</p>
								) : (
									daftarTugas.map((t) => (
										<div
											key={t.tugas_id}
											onClick={() => setSelectedTugasId(t.tugas_id)}
											className={`p-3 rounded-xl cursor-pointer transition-all border-2 border-[#0D0D0D] group ${
												selectedTugasId === t.tugas_id ? 'bg-[#F5C518] text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D]' : 'bg-white text-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-[1px] hover:-translate-x-[1px] hover:shadow-[4px_4px_0px_0px_#0D0D0D]'
											}`}>
											<div className='flex justify-between items-start gap-2 mb-1'>
												<p className='font-bold text-sm line-clamp-1'>{t.judul}</p>
												<span className='text-[10px] shrink-0 bg-white border-2 border-[#0D0D0D] px-1.5 py-0.5 rounded font-mono font-bold shadow-[1px_1px_0px_0px_#0D0D0D]'>
													{new Date(t.tanggal).toLocaleDateString('id-ID', {
														day: '2-digit',
														month: 'short',
													})}
												</span>
											</div>
											<div className='flex flex-wrap items-center gap-1.5 mb-2'>
												<span className='text-[10px] font-black uppercase bg-[#00A693] text-white border border-[#0D0D0D] px-1.5 py-0.5 rounded'>
													{t.type || 'Formatif'}
												</span>
												{t.isOnline && (
													<span className='text-[10px] font-black uppercase bg-[#2F80ED] text-white border border-[#0D0D0D] px-1.5 py-0.5 rounded'>
														Online{t.pin ? ` • ${t.pin}` : ''}
													</span>
												)}
											</div>
											<div className='flex flex-wrap justify-between items-center gap-1.5 mt-2'>
												<span className='text-xs font-bold text-[#0D0D0D] bg-white border-2 border-[#0D0D0D] px-2 py-0.5 rounded-md shadow-[1px_1px_0px_0px_#0D0D0D]'>
													{t.jumlahSiswaMengumpulkan}/{t.totalSiswa} Siswa
												</span>
												<div className='flex flex-wrap items-center gap-1'>
													{t.belumDinilaiCount > 0 && (
														<span
															title={`${t.belumDinilaiCount} siswa aktif belum memiliki nilai`}
															className='text-[10px] font-black bg-[#FEF08A] text-[#0D0D0D] border border-[#0D0D0D] px-1.5 py-0.5 rounded'>
															{t.belumDinilaiCount} Belum
														</span>
													)}
													{t.diBawahKkmCount > 0 && (
														<span
															title={`${t.diBawahKkmCount} siswa di bawah KKM (${t.kkm})`}
															className='text-[10px] font-black bg-[#E8451A] text-white border border-[#0D0D0D] px-1.5 py-0.5 rounded'>
															{t.diBawahKkmCount} &lt; KKM
														</span>
													)}
													{selectedTugasId === t.tugas_id && <span className='w-3 h-3 rounded-full border-2 border-[#0D0D0D] bg-[#E8451A] animate-pulse shadow-[1px_1px_0px_0px_#0D0D0D]'></span>}
												</div>
											</div>
										</div>
									))
								)}
							</div>
						</div>
					</div>

					{/* MAIN CONTENT: Form Input / Table */}
					<div className='lg:col-span-3 space-y-6'>
						{/* Info Tugas Card */}
						<div className='neo-card bg-white p-6'>
							{/* Mode Penilaian Switcher */}
							<div className='mb-6 p-4 bg-[#FFF5F0] border-4 border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D]'>
								<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-widest mb-3'>
									Pilih Metode Input Nilai
								</label>
								<div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
									<button
										type='button'
										onClick={() => setModePenilaian('langsung')}
										className={`py-3 px-4 font-black text-sm uppercase tracking-wider border-3 border-[#0D0D0D] transition-all flex items-center justify-center gap-2 ${
											modePenilaian === 'langsung'
												? 'bg-[#0D0D0D] text-white shadow-[3px_3px_0px_0px_#F5C518] -translate-y-0.5'
												: 'bg-white text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:bg-[#F5C518]'
										}`}>
										<span>🎯</span>
										<span>Nilai Langsung (0 - 100)</span>
									</button>
									<button
										type='button'
										onClick={() => setModePenilaian('jumlah_benar')}
										className={`py-3 px-4 font-black text-sm uppercase tracking-wider border-3 border-[#0D0D0D] transition-all flex items-center justify-center gap-2 ${
											modePenilaian === 'jumlah_benar'
												? 'bg-[#00A693] text-white shadow-[3px_3px_0px_0px_#0D0D0D] -translate-y-0.5'
												: 'bg-white text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:bg-[#A3E635]'
										}`}>
										<span>⭐</span>
										<span>Hitung dari Jumlah Benar</span>
									</button>
								</div>

								{/* Konfigurasi Mode Jumlah Benar */}
								{modePenilaian === 'jumlah_benar' && (
									<div className='mt-4 pt-4 border-t-2 border-[#0D0D0D] space-y-4'>
										<div className='grid grid-cols-1 sm:grid-cols-3 gap-4'>
											<div>
												<label className='block text-[11px] font-black text-[#0D0D0D] uppercase tracking-tight mb-1'>
													Total Soal / Skor Maksimal
												</label>
												<input
													type='number'
													min='1'
													max='500'
													value={totalSoal}
													onChange={(e) => handleTotalSoalChange(e.target.value)}
													onWheel={(e) => e.target.blur()}
													className='neo-input w-full font-black text-lg text-center bg-white'
													placeholder='25'
												/>
											</div>
											<div>
												<label className='block text-[11px] font-black text-[#0D0D0D] uppercase tracking-tight mb-1'>
													Skala Target Nilai (1–100)
												</label>
												<input
													type='number'
													min='1'
													max='100'
													value={skalaMaks}
													onChange={(e) => handleSkalaMaksChange(e.target.value)}
													onWheel={(e) => e.target.blur()}
													className='neo-input w-full font-black text-lg text-center bg-white'
													placeholder='100'
												/>
											</div>
											<div>
												<label className='block text-[11px] font-black text-[#0D0D0D] uppercase tracking-tight mb-1'>
													Format Pembulatan
												</label>
												<div className='relative'>
													<select
														value={pembulatan}
														onChange={(e) => handlePembulatanChange(e.target.value)}
														className='neo-input w-full appearance-none pr-8 cursor-pointer font-bold text-sm bg-white'>
														<option value='decimal_1'>1 Desimal (cth: 87.5)</option>
														<option value='decimal_2'>2 Desimal (cth: 87.67)</option>
														<option value='round'>Bulat Utuh (cth: 88)</option>
													</select>
													<div className='absolute inset-y-0 right-3 flex items-center pointer-events-none font-bold text-[#0D0D0D]'>▼</div>
												</div>
											</div>
										</div>

										{/* Quick Presets */}
										<div className='flex flex-wrap items-center gap-2'>
											<span className='text-xs font-black uppercase text-gray-600 mr-1'>Preset Soal:</span>
											{[10, 15, 20, 25, 30, 40, 50].map((preset) => (
												<button
													key={preset}
													type='button'
													onClick={() => handleTotalSoalChange(preset)}
													className={`px-3 py-1 text-xs font-black border-2 border-[#0D0D0D] transition-all ${
														parseInt(totalSoal) === preset
															? 'bg-[#F5C518] text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] -translate-y-0.5'
															: 'bg-white text-[#0D0D0D] shadow-[1px_1px_0px_0px_#0D0D0D] hover:bg-gray-100'
													}`}>
													{preset} Soal
												</button>
											))}
										</div>

										<div className='text-xs font-bold text-[#0D0D0D] bg-[#A3E635] p-2 border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] flex items-center gap-2'>
											<span>💡</span>
											<span>
												Rumus: <b>(Jumlah Benar ÷ {totalSoal || 25}) × {skalaMaks || 100}</b>. Nilai otomatis dihitung dan disimpan skala 0–100.
											</span>
										</div>
									</div>
								)}
							</div>

							<div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4'>
								<div className='lg:col-span-2'>
									<label className='block text-sm font-bold text-[#0D0D0D] mb-1 uppercase tracking-tight'>Judul Tugas / Materi</label>
									<input
										type='text'
										value={judul}
										onChange={(e) => setJudul(e.target.value)}
										className={`neo-input w-full ${selectedTugasId ? 'bg-[#FFF5F0]' : 'bg-white'}`}
										placeholder='Contoh: UH Matematika Bab 1'
									/>
								</div>
								<div>
									<label className='block text-sm font-bold text-[#0D0D0D] mb-1 uppercase tracking-tight'>Tipe</label>
									<div className='relative'>
										<select
											value={type}
											onChange={(e) => setType(e.target.value)}
											className={`neo-input w-full appearance-none pr-10 cursor-pointer ${selectedTugasId ? 'bg-[#FFF5F0]' : 'bg-white'}`}>
											<option value='Formatif'>Formatif</option>
											<option value='Sumatif'>Sumatif</option>
											<option value='SAS'>SAS</option>
										</select>
										<div className='absolute inset-y-0 right-4 flex items-center pointer-events-none font-bold text-[#0D0D0D]'>▼</div>
									</div>
								</div>
								<div>
									<label className='block text-sm font-bold text-[#0D0D0D] mb-1 uppercase tracking-tight'>Tanggal</label>
									<input
										type='date'
										value={tanggal}
										onChange={(e) => setTanggal(e.target.value)}
										className={`neo-input w-full ${selectedTugasId ? 'bg-[#FFF5F0]' : 'bg-white'}`}
									/>
								</div>
							</div>

							<div className='mb-4'>
								<label className='block text-sm font-bold text-[#0D0D0D] mb-1 uppercase tracking-tight'>Deskripsi (Opsional)</label>
								<textarea
									value={deskripsi}
									onChange={(e) => setDeskripsi(e.target.value)}
									rows={2}
									className={`neo-input w-full resize-none ${selectedTugasId ? 'bg-[#FFF5F0]' : 'bg-white'}`}
									placeholder='Catatan tambahan tentang tugas ini'
								/>
							</div>

							{selectedTugasId && userRole !== 'Kepala Sekolah' && (
								<div className='flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mt-2'>
									<div className='bg-[#2F80ED] text-white font-bold px-4 py-3 rounded-xl border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] text-sm flex items-center gap-2 flex-auto'>
										<svg
											className='w-6 h-6 flex-shrink-0'
											fill='none'
											stroke='currentColor'
											viewBox='0 0 24 24'
											strokeWidth={3}>
											<path
												strokeLinecap='round'
												strokeLinejoin='round'
												d='M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z'
											/>
										</svg>
										<span>
											Sedang mengedit. Klik <b>Simpan Perubahan</b> untuk update info/mode tugas, atau klik <b>Baris Siswa</b> untuk edit nilai.
										</span>
									</div>
									<button
										onClick={handleUpdateInfoTugas}
										disabled={saving}
										className='flex-shrink-0 w-full sm:w-auto neo-btn-primary bg-[#0D0D0D] text-white px-6 py-3 uppercase tracking-wider flex items-center justify-center gap-2'>
										{saving ? 'Menyimpan...' : 'Simpan Perubahan'}
									</button>
								</div>
							)}
							
							{selectedTugasId && userRole === 'Kepala Sekolah' && (
								<div className='bg-[#6366F1] text-white font-bold px-4 py-3 border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] text-sm flex items-center justify-between gap-2 mt-4'>
									<div className='flex items-center gap-2'>
										<span className='text-lg'>🎓</span>
										<span>Mode Supervisi: Memantau rincian nilai tugas siswa (Hanya Lihat).</span>
									</div>
									<span className='bg-white text-[#0D0D0D] px-2.5 py-0.5 text-xs font-black uppercase border border-black'>
										Read Only
									</span>
								</div>
							)}
							{selectedTugasId && isOnlineTaskId(selectedTugasId) && extractOnlineTaskPin(selectedTugasId) && (
								<div className='mt-4 p-3 bg-[#DBEAFE] border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] flex flex-wrap items-center justify-between gap-2'>
									<div className='text-xs font-black text-[#0D0D0D] flex items-center gap-2'>
										<span>🌐</span>
										<span>Tugas Online • PIN: {extractOnlineTaskPin(selectedTugasId)}</span>
									</div>
									<Link
										href={`/tugas/hasil/${extractOnlineTaskPin(selectedTugasId)}`}
										className='px-3 py-1 bg-[#2F80ED] text-white text-xs font-black uppercase border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 transition-all'>
										Lihat Hasil Online ↗
									</Link>
								</div>
							)}

							{selectedTugasId && userRole !== 'Kepala Sekolah' && (
								<button
									onClick={handleHapusTugas}
									disabled={saving}
									className='w-full neo-btn-outline bg-[#E8451A] text-white hover:bg-white hover:text-[#E8451A] uppercase tracking-wider flex items-center justify-center gap-2 mt-4'>
									<svg
										className='w-5 h-5'
										fill='none'
										stroke='currentColor'
										viewBox='0 0 24 24'
										strokeWidth={3}>
										<path
											strokeLinecap='round'
											strokeLinejoin='round'
											d='M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16'
										/>
									</svg>
									Hapus Tugas Ini
								</button>
							)}
						</div>

						{/* Panel Siswa Belum Dinilai & Di Bawah KKM */}
						<TaskCompletionPanel
							key={selectedTugasId || `${selectedKelas}-${selectedMapel}-new`}
							summary={taskCompletionSummary}
							taskTitle={judul || (selectedTugasId ? 'Tugas Terpilih' : 'Input Tugas Baru')}
							readOnly={userRole === 'Kepala Sekolah'}
							onFillEmptyZero={!selectedTugasId ? handleFillEmptyWithZero : null}
							onSelectStudent={(student) => {
								if (selectedTugasId && userRole !== 'Kepala Sekolah') {
									handleEditNilai(student.id, nilai[student.id] || '', jumlahBenar[student.id] !== undefined ? jumlahBenar[student.id] : '');
								} else {
									setSearchSiswa(student.nama_lengkap);
								}
							}}
						/>

						{/* Tabel Siswa */}
						<div className='neo-card p-0 overflow-hidden bg-white'>
							<div className='p-4 bg-[#F5C518] border-b-4 border-[#0D0D0D] space-y-3'>
								<div className='relative'>
									<div className='absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none'>
										<svg
											className='h-5 w-5 text-[#0D0D0D]'
											fill='none'
											viewBox='0 0 24 24'
											stroke='currentColor'
											strokeWidth={3}>
											<path
												strokeLinecap='round'
												strokeLinejoin='round'
												d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z'
											/>
										</svg>
									</div>
									<input
										type='text'
										placeholder='Cari Nama atau NIS Siswa...'
										value={searchSiswa}
										onChange={(e) => setSearchSiswa(e.target.value)}
										className='neo-input neo-input-with-icon bg-white w-full'
									/>
								</div>

								{/* Toolbar Cepat (Hanya di mode tugas baru) */}
								{!selectedTugasId && userRole !== 'Kepala Sekolah' && (
									<div className='flex flex-wrap items-center justify-between gap-2 pt-1'>
										<div className='flex flex-wrap items-center gap-2'>
											{modePenilaian === 'jumlah_benar' && (
												<button
													type='button'
													onClick={handleSetAllMax}
													className='px-3 py-1.5 bg-[#00A693] text-white font-black text-xs uppercase tracking-wider border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_#0D0D0D] transition-all flex items-center gap-1.5'>
													<span>✨</span>
													<span>Isi Semua Benar ({totalSoal})</span>
												</button>
											)}
											<button
												type='button'
												onClick={handleFillEmptyWithZero}
												className='px-3 py-1.5 bg-white text-[#0D0D0D] font-black text-xs uppercase tracking-wider border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_#0D0D0D] transition-all'>
												0️⃣ Isi Kosong = 0
											</button>
											<button
												type='button'
												onClick={handleClearAll}
												className='px-3 py-1.5 bg-white text-[#E8451A] font-black text-xs uppercase tracking-wider border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_#0D0D0D] transition-all'>
												🧹 Kosongkan
											</button>
										</div>
										{modePenilaian === 'jumlah_benar' && (
											<span className='text-xs font-black text-[#0D0D0D] bg-white px-2 py-1 border-2 border-[#0D0D0D] shadow-[1px_1px_0px_0px_#0D0D0D]'>
												Maks: {totalSoal} Soal
											</span>
										)}
									</div>
								)}
							</div>

							{/* Header Tabel */}
							<div className='grid grid-cols-12 gap-3 p-4 bg-[#0D0D0D] text-white border-b-4 border-[#0D0D0D] text-sm font-bold uppercase tracking-wider'>
								<div className='col-span-1 text-center'>No</div>
								<div className={modePenilaian === 'jumlah_benar' ? 'col-span-4 sm:col-span-4' : 'col-span-5 sm:col-span-6'}>Nama Siswa</div>
								{modePenilaian === 'jumlah_benar' ? (
									<>
										<div className='col-span-3 sm:col-span-3 text-center'>Benar (/{totalSoal})</div>
										<div className='col-span-2 sm:col-span-2 text-center'>Nilai (100)</div>
									</>
								) : (
									<div className='col-span-4 sm:col-span-3 text-center'>Nilai (0-100)</div>
								)}
								<div className='col-span-2 text-center'>
									<span className='block md:hidden'>Ket.</span>
									<span className='hidden md:block'>Predikat</span>
								</div>
							</div>

							<div className='divide-y-2 divide-[#0D0D0D] max-h-[600px] overflow-y-auto bg-white'>
								{filteredSiswa.length === 0 ? (
									<div className='p-8 text-center text-[#0D0D0D] font-bold'>Tidak ada siswa di kelas ini</div>
								) : (
									filteredSiswa.map((siswa, idx) => {
										const nilaiSiswa = nilai[siswa.id] || '';
										const benarSiswa = jumlahBenar[siswa.id] !== undefined ? jumlahBenar[siswa.id] : '';
										const isEditMode = !!selectedTugasId;
										const isNewStudentInTask = isEditMode && !initialSiswaIds.includes(siswa.id);

										const studentIsActive = isStudentActive(siswa);

										return (
											<div
												key={siswa.id}
												onClick={() => {
													if (isEditMode && studentIsActive && userRole !== 'Kepala Sekolah') handleEditNilai(siswa.id, nilaiSiswa, benarSiswa);
												}}
												className={`grid grid-cols-12 gap-3 p-3.5 items-center transition-all ${
													!studentIsActive
														? 'bg-gray-100 opacity-60'
														: isEditMode
														? 'cursor-pointer hover:bg-[#F5C518] group'
														: 'hover:bg-[#FFF5F0]'
												}`}>
												<div className='col-span-1 text-center text-[#0D0D0D] font-black'>{idx + 1}</div>
												<div className={modePenilaian === 'jumlah_benar' ? 'col-span-4 sm:col-span-4' : 'col-span-5 sm:col-span-6'}>
													<div className='flex items-center gap-2'>
														<p className='font-bold text-[#0D0D0D] text-base group-hover:underline transition-colors'>{siswa.nama_lengkap}</p>
														{!studentIsActive && (
															<span className='px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#E8451A] text-white border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] uppercase'>
																{siswa.status}
															</span>
														)}
														{isNewStudentInTask && studentIsActive && (
															<span className='px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#00A693] text-white border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D]'>BARU</span>
														)}
													</div>
													<p className='text-xs text-gray-600 font-mono font-bold mt-0.5'>{siswa.nis || '-'}</p>
												</div>

												{modePenilaian === 'jumlah_benar' ? (
													<>
														{/* INPUT / VIEW JUMLAH BENAR */}
														<div className='col-span-3 sm:col-span-3 flex items-center justify-center gap-1'>
															{isEditMode ? (
																<div className='px-3 py-1.5 bg-white border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] font-black text-sm text-[#0D0D0D]'>
																	{benarSiswa !== '' ? `${benarSiswa} / ${totalSoal}` : '-'}
																</div>
															) : (
																<div className='relative w-full max-w-[110px] flex items-center'>
																	<input
																		type='number'
																		min='0'
																		max={totalSoal}
																		disabled={!studentIsActive}
																		value={benarSiswa}
																		onChange={(e) => handleJumlahBenarChange(siswa.id, e.target.value)}
																		onWheel={(e) => e.target.blur()}
																		className='neo-input text-center text-lg font-black w-full px-2 py-1.5 bg-white disabled:opacity-50 disabled:bg-gray-200 disabled:cursor-not-allowed'
																		placeholder='0'
																	/>
																	<span className='absolute right-2 text-xs font-bold text-gray-400 pointer-events-none'>/{totalSoal}</span>
																</div>
															)}
														</div>

														{/* NILAI TERKONVERSI */}
														<div className='col-span-2 sm:col-span-2 flex justify-center'>
															<div
																className={`w-16 h-10 flex items-center justify-center rounded-xl font-black border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] ${getNilaiColor(
																	nilaiSiswa,
																)}`}>
																{nilaiSiswa !== '' && Number(nilaiSiswa) >= 0 ? (
																	nilaiSiswa
																) : (
																	<span className='text-[10px] tracking-widest text-gray-500'>-</span>
																)}
															</div>
														</div>
													</>
												) : (
													/* MODE NILAI LANGSUNG (0-100) */
													<div className='col-span-4 sm:col-span-3 flex justify-center'>
														{isEditMode ? (
															// --- VIEW MODE (Badge) ---
															<div
																className={`w-16 h-10 flex items-center justify-center rounded-xl font-black border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] transform transition-transform group-hover:-translate-y-1 group-hover:shadow-[4px_4px_0px_0px_#0D0D0D] ${getNilaiColor(
																	nilaiSiswa,
																)}`}>
																{isValidScore(nilaiSiswa) ? nilaiSiswa : <span className="text-[10px] tracking-widest text-[#E8451A]">KOSONG</span>}
															</div>
														) : (
															// --- INPUT MODE (Form) ---
															<input
																type='number'
																min='0'
																max='100'
																disabled={!studentIsActive}
																value={nilaiSiswa}
																onChange={(e) => handleNilaiChange(siswa.id, e.target.value)}
																onWheel={(e) => e.target.blur()}
																className='neo-input text-center text-lg font-black w-full px-2 py-2 disabled:opacity-50 disabled:bg-gray-200 disabled:cursor-not-allowed'
																placeholder='0'
															/>
														)}
													</div>
												)}

												{/* Predikat */}
												<div className='col-span-2 text-center'>
													<span className={`inline-block w-8 h-8 leading-7 border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] rounded-full font-black text-sm ${isValidScore(nilaiSiswa) ? 'bg-[#2F80ED] text-white' : 'bg-white text-[#0D0D0D]'}`}>
														{getPredikat(nilaiSiswa)}
													</span>
												</div>
											</div>
										);
									})
								)}
							</div>
						</div>

						{/* Floating Action Button / Save Button */}
						{!selectedTugasId && userRole !== 'Kepala Sekolah' && (
							<div className='fixed bottom-0 left-0 right-0 p-4 bg-[#FFF5F0] border-t-4 border-[#0D0D0D] z-30 flex justify-end shadow-[0px_-4px_0px_0px_rgba(0,0,0,0.05)]'>
								<button
									onClick={handleSimpanMassal}
									disabled={saving}
									className='w-full md:w-auto neo-btn-primary bg-[#0D0D0D] text-white py-3 px-10 text-lg uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed'>
									{saving ? (
										<>
											<svg
												className='animate-spin h-6 w-6 text-white'
												xmlns='http://www.w3.org/2000/svg'
												fill='none'
												viewBox='0 0 24 24'>
												<circle
													className='opacity-25'
													cx='12'
													cy='12'
													r='10'
													stroke='currentColor'
													strokeWidth='4'></circle>
												<path
													className='opacity-75'
													fill='currentColor'
													d='M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z'></path>
											</svg>
											Menyimpan...
										</>
									) : (
										<>
											<svg
												className='w-6 h-6'
												fill='none'
												stroke='currentColor'
												viewBox='0 0 24 24'
												strokeWidth={3}>
												<path
													strokeLinecap='round'
													strokeLinejoin='round'
													d='M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4'
												/>
											</svg>
											Simpan Semua Nilai
										</>
									)}
								</button>
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}


