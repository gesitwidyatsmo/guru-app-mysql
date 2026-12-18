'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import {
	ArrowLeft,
	ArrowUpRight,
	Calculator,
	CheckCircle2,
	ChevronDown,
	Eraser,
	Globe,
	GraduationCap,
	Info,
	Lightbulb,
	Lock,
	Plus,
	Save,
	Search,
	Sparkles,
	Target,
	Trash2,
	X,
} from 'lucide-react';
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
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery, isViewingActive, isLoading: isAcademicLoading } = useAcademic();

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
		if (isAcademicLoading || !tahunAjar || !semester) return;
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
					setSelectedKelas((prev) => prev || (dataKelas[0].kelas || dataKelas[0].nama_kelas));
				}
				if (dataMapel && dataMapel.length > 0) {
					setSelectedMapel((prev) => prev || (dataMapel[0].mapel || dataMapel[0].nama_mapel));
				}
			} catch (err) {
				console.error(err);
			} finally {
				setLoading(false);
			}
		};
		fetchAll();
	}, [isAcademicLoading, tahunAjar, semester, buildPeriodeQuery]);

	const siswaKelasIni = useMemo(
		() => siswaList.filter((s) => s.kelas === selectedKelas),
		[siswaList, selectedKelas]
	);

	// --- 1b. Fetch Master KKTP & Status Kunci E-Rapor untuk periode aktif ---
	useEffect(() => {
		if (isAcademicLoading || !tahunAjar || !semester) return;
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
	}, [isAcademicLoading, tahunAjar, semester]);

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
		if (isAcademicLoading || !selectedKelas || !selectedMapel) return;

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
	}, [isAcademicLoading, selectedKelas, selectedMapel, tahunAjar, semester]);

	// --- 2b. Fetch Daftar Tugas saat Filter atau Data Berubah ---
	useEffect(() => {
		if (isAcademicLoading || !selectedKelas || !selectedMapel || !tahunAjar || !semester) return;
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
	}, [isAcademicLoading, selectedKelas, selectedMapel, tahunAjar, semester, refreshTrigger, siswaList.length, kktpMap, userRole, currentUserId]);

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
		if (!isValidScore(nilaiValue)) return 'bg-[#EDEAE2] text-[#18181B]';
		const n = Number(nilaiValue);
		if (n >= 90) return 'bg-[#52B788] text-[#18181B]';
		if (n >= 80) return 'bg-[#6C91BF] text-[#18181B]';
		if (n >= 70) return 'bg-[#F2CC8F] text-[#18181B]';
		if (n >= 60) return 'bg-[#E07A5F] text-[#18181B]';
		return 'bg-[#18181B] text-white';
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
		<div className='min-h-[100dvh] bg-[var(--background)] theme-calm-nordic pb-40 md:pb-28 font-sans'>
			{/* --- Header & Filters --- */}
			<header className='bg-white border-b-[3px] border-[#18181B]'>
				<div className='max-w-6xl mx-auto px-4 py-4 sm:py-5 flex flex-col gap-4'>
					<div className='flex flex-wrap items-center justify-between gap-3'>
						<div className='flex items-center gap-3 min-w-0'>
							<button
								type='button'
								onClick={() => router.back()}
								aria-label='Kembali'
								className='w-11 h-11 bg-[#F6F4EF] hover:bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center shrink-0 cursor-pointer text-[#18181B]'>
								<ArrowLeft className='w-5 h-5' strokeWidth={2.5} />
							</button>
							<div className='min-w-0'>
								<div className='flex flex-wrap items-center gap-2'>
									<h1 className='text-lg sm:text-2xl font-black text-[#18181B] tracking-tight'>
										Input Penilaian
									</h1>
									<AcademicPeriodChip align='left' />
								</div>
								<p className='text-xs font-bold text-[#18181B]/70 mt-0.5'>
									Kelola nilai tugas formatif, sumatif, dan ketuntasan siswa
								</p>
							</div>
						</div>

						{userRole !== 'Kepala Sekolah' && (
							<button
								type='button'
								onClick={() => setSelectedTugasId('')}
								className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] transition-all text-xs sm:text-sm font-black uppercase cursor-pointer shrink-0 ${
									!selectedTugasId
										? 'bg-[#52B788] text-[#18181B]'
										: 'bg-[#F2CC8F] hover:bg-[#52B788] text-[#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B]'
								}`}>
								<Plus className='w-4 h-4' strokeWidth={2.75} />
								<span>Penilaian Baru</span>
							</button>
						)}
					</div>

					{/* Filter Kelas & Mapel */}
					<div className='grid grid-cols-2 gap-3 bg-[#F6F4EF] border-2 border-[#18181B] rounded-2xl p-3 sm:p-3.5 shadow-[3px_3px_0px_0px_#18181B]'>
						<div>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
								Kelas
							</label>
							<div className='relative'>
								<select
									value={selectedKelas}
									onChange={(e) => setSelectedKelas(e.target.value)}
									className='neo-input !h-11 !py-2 !pr-9 appearance-none bg-white text-base sm:text-sm font-bold cursor-pointer w-full'>
									{kelasList.map((k) => (
										<option key={k.id} value={k.kelas || k.nama_kelas}>
											{k.kelas || k.nama_kelas}
										</option>
									))}
								</select>
								<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
							</div>
						</div>

						<div>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
								Mata Pelajaran
							</label>
							<div className='relative'>
								<select
									value={selectedMapel}
									onChange={(e) => setSelectedMapel(e.target.value)}
									className='neo-input !h-11 !py-2 !pr-9 appearance-none bg-white text-base sm:text-sm font-bold cursor-pointer w-full'>
									{mapelList.map((m) => (
										<option key={m.id} value={m.mapel || m.nama_mapel}>
											{m.mapel || m.nama_mapel}
										</option>
									))}
								</select>
								<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
							</div>
						</div>
					</div>
				</div>
			</header>

			<ArchiveBanner />

			<div className='max-w-6xl mx-auto px-4 pt-5 space-y-5'>
				{/* Banner Kunci E-Rapor */}
				{selectedClassLock.isLocked && (
					<div className='bg-[#FBF5E6] text-[#18181B] p-4 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] flex items-start sm:items-center gap-3'>
						<div className='w-10 h-10 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] flex items-center justify-center shrink-0'>
							<Lock className='w-5 h-5 text-[#18181B]' strokeWidth={2.5} />
						</div>
						<div>
							<div className='font-black text-xs sm:text-sm uppercase tracking-wider'>
								E-Rapor Kelas {selectedKelas} Terkunci ({selectedClassLock.lockedByName})
							</div>
							<div className='text-xs font-medium text-[#18181B]/80 mt-0.5'>
								Nilai rapor pada periode ini sudah dikunci. Perubahan nilai mentah di halaman ini tidak otomatis menimpa nilai E-Rapor yang terkunci.
							</div>
						</div>
					</div>
				)}

				{/* Banner Supervisi Kepsek */}
				{userRole === 'Kepala Sekolah' && (
					<div className='bg-[#6C91BF] text-[#18181B] p-4 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-center gap-3'>
							<div className='w-10 h-10 rounded-xl bg-white border-2 border-[#18181B] flex items-center justify-center shrink-0'>
								<GraduationCap className='w-5 h-5 text-[#18181B]' strokeWidth={2.5} />
							</div>
							<div>
								<div className='font-black text-xs sm:text-sm uppercase tracking-wider'>Mode Supervisi Eksekutif: Nilai Siswa</div>
								<div className='text-xs font-bold text-[#18181B]/85'>Memantau rekapitulasi penilaian dan capaian hasil belajar seluruh siswa (Hanya Lihat).</div>
							</div>
						</div>
						<span className='bg-white text-[#18181B] px-3 py-1 rounded-xl text-[11px] font-black uppercase border-2 border-[#18181B] w-fit shrink-0'>
							Read Only
						</span>
					</div>
				)}

				<div className='grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'>
					{/* SIDEBAR: Daftar Tugas */}
					<aside className='lg:col-span-4 space-y-4 lg:sticky lg:top-5'>
						<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] overflow-hidden'>
							<div className='bg-[#EDEAE2] px-4 py-3.5 border-b-2 border-[#18181B] flex items-center justify-between gap-2'>
								<h2 className='font-black text-[#18181B] text-sm sm:text-base uppercase tracking-tight'>
									Daftar Tugas
								</h2>
								<span className='px-2.5 py-0.5 rounded-lg bg-[#F2CC8F] border border-[#18181B] text-[11px] font-black text-[#18181B]'>
									{daftarTugas.length} Tugas
								</span>
							</div>

							<div className='p-3 space-y-2.5 max-h-[260px] lg:max-h-[560px] overflow-y-auto bg-[#F6F4EF]'>
								{/* Item "Tugas Baru" */}
								{userRole !== 'Kepala Sekolah' && (
									<button
										type='button'
										onClick={() => setSelectedTugasId('')}
										className={`w-full text-left p-3 rounded-xl cursor-pointer transition-all border-2 border-[#18181B] flex items-center justify-between gap-2 ${
											!selectedTugasId
												? 'bg-[#52B788] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]'
												: 'bg-white text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:bg-[#FBF5E6]'
										}`}>
										<div>
											<p className='font-black text-sm flex items-center gap-1.5'>
												<Plus className='w-4 h-4' strokeWidth={2.75} />
												<span>Tugas Baru</span>
											</p>
											<p className='text-[11px] font-bold text-[#18181B]/75 mt-0.5'>
												Input penilaian baru untuk kelas {selectedKelas}
											</p>
										</div>
										{!selectedTugasId && (
											<span className='px-2 py-0.5 rounded-md bg-white border border-[#18181B] text-[9px] font-black uppercase'>
												Aktif
											</span>
										)}
									</button>
								)}

								{/* List Tugas Existing */}
								{loadingTugas ? (
									<p className='text-center text-xs text-[#18181B]/75 font-black uppercase py-6 border-2 border-[#18181B] rounded-xl bg-white'>
										Memuat daftar tugas...
									</p>
								) : daftarTugas.length === 0 ? (
									<p className='text-center text-xs text-[#18181B]/70 font-bold py-6 border-2 border-dashed border-[#18181B]/30 rounded-xl bg-white/70'>
										Belum ada riwayat tugas untuk mapel ini
									</p>
								) : (
									daftarTugas.map((t) => {
										const isActiveTask = selectedTugasId === t.tugas_id;
										return (
											<button
												key={t.tugas_id}
												type='button'
												onClick={() => setSelectedTugasId(t.tugas_id)}
												className={`w-full text-left p-3 rounded-xl cursor-pointer transition-all border-2 border-[#18181B] ${
													isActiveTask
														? 'bg-[#F2CC8F] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]'
														: 'bg-white text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:bg-[#FBF5E6]'
												}`}>
												<div className='flex justify-between items-start gap-2 mb-1.5'>
													<p className='font-black text-xs sm:text-sm leading-snug line-clamp-2'>
														{t.judul}
													</p>
													<span className='text-[10px] shrink-0 bg-white border border-[#18181B] px-1.5 py-0.5 rounded-md font-mono font-black'>
														{new Date(t.tanggal).toLocaleDateString('id-ID', {
															day: '2-digit',
															month: 'short',
														})}
													</span>
												</div>

												<div className='flex flex-wrap items-center gap-1.5 mb-2'>
													<span className='text-[10px] font-black uppercase bg-[#52B788]/35 text-[#18181B] border border-[#18181B] px-1.5 py-0.5 rounded-md'>
														{t.type || 'Formatif'}
													</span>
													{t.isOnline && (
														<span className='text-[10px] font-black uppercase bg-[#6C91BF]/35 text-[#18181B] border border-[#18181B] px-1.5 py-0.5 rounded-md'>
															Online{t.pin ? ` • ${t.pin}` : ''}
														</span>
													)}
												</div>

												<div className='flex flex-wrap justify-between items-center gap-1.5'>
													<span className='text-[11px] font-black text-[#18181B] bg-[#F6F4EF] border border-[#18181B] px-2 py-0.5 rounded-md'>
														{t.jumlahSiswaMengumpulkan}/{t.totalSiswa} Siswa
													</span>
													<div className='flex flex-wrap items-center gap-1'>
														{t.belumDinilaiCount > 0 && (
															<span
																title={`${t.belumDinilaiCount} siswa aktif belum memiliki nilai`}
																className='text-[10px] font-black bg-[#FBF5E6] text-[#18181B] border border-[#18181B] px-1.5 py-0.5 rounded-md'>
																{t.belumDinilaiCount} Belum
															</span>
														)}
														{t.diBawahKkmCount > 0 && (
															<span
																title={`${t.diBawahKkmCount} siswa di bawah KKM (${t.kkm})`}
																className='text-[10px] font-black bg-[#E07A5F] text-[#18181B] border border-[#18181B] px-1.5 py-0.5 rounded-md'>
																{t.diBawahKkmCount} &lt; KKM
															</span>
														)}
													</div>
												</div>
											</button>
										);
									})
								)}
							</div>
						</div>
					</aside>

					{/* MAIN CONTENT: Form Input & Daftar Siswa */}
					<div className='lg:col-span-8 space-y-5'>
						{/* Info Tugas & Mode Penilaian Card */}
						<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] p-4 sm:p-5 space-y-4'>
							{/* Mode Penilaian Switcher */}
							<div className='p-3.5 sm:p-4 bg-[#F6F4EF] border-2 border-[#18181B] rounded-2xl'>
								<label className='block text-[10px] font-black text-[#18181B]/75 uppercase tracking-wider mb-2.5'>
									Metode Input Nilai
								</label>
								<div className='grid grid-cols-1 sm:grid-cols-2 gap-2.5'>
									<button
										type='button'
										onClick={() => setModePenilaian('langsung')}
										className={`py-2.5 px-4 min-h-[44px] font-black text-xs sm:text-sm uppercase tracking-wider border-2 border-[#18181B] rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
											modePenilaian === 'langsung'
												? 'bg-[#18181B] text-[#F2CC8F] shadow-[3px_3px_0px_0px_#F2CC8F]'
												: 'bg-white text-[#18181B] hover:bg-[#FBF5E6]'
										}`}>
										<Target className='w-4 h-4 shrink-0' strokeWidth={2.5} />
										<span>Nilai Langsung (0–100)</span>
									</button>
									<button
										type='button'
										onClick={() => setModePenilaian('jumlah_benar')}
										className={`py-2.5 px-4 min-h-[44px] font-black text-xs sm:text-sm uppercase tracking-wider border-2 border-[#18181B] rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
											modePenilaian === 'jumlah_benar'
												? 'bg-[#52B788] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B]'
												: 'bg-white text-[#18181B] hover:bg-[#EAF7F0]'
										}`}>
										<Calculator className='w-4 h-4 shrink-0' strokeWidth={2.5} />
										<span>Hitung Jumlah Benar</span>
									</button>
								</div>

								{/* Konfigurasi Mode Jumlah Benar */}
								{modePenilaian === 'jumlah_benar' && (
									<div className='mt-3.5 pt-3.5 border-t-2 border-[#18181B]/15 space-y-3.5'>
										<div className='grid grid-cols-1 sm:grid-cols-3 gap-3'>
											<div>
												<label className='block text-[10px] font-black text-[#18181B]/75 uppercase tracking-wider mb-1'>
													Total Soal / Skor Maks
												</label>
												<input
													type='number'
													min='1'
													max='500'
													value={totalSoal}
													onChange={(e) => handleTotalSoalChange(e.target.value)}
													onWheel={(e) => e.target.blur()}
													className='neo-input !h-11 !py-2 w-full font-black text-base text-center bg-white'
													placeholder='25'
												/>
											</div>
											<div>
												<label className='block text-[10px] font-black text-[#18181B]/75 uppercase tracking-wider mb-1'>
													Skala Target (1–100)
												</label>
												<input
													type='number'
													min='1'
													max='100'
													value={skalaMaks}
													onChange={(e) => handleSkalaMaksChange(e.target.value)}
													onWheel={(e) => e.target.blur()}
													className='neo-input !h-11 !py-2 w-full font-black text-base text-center bg-white'
													placeholder='100'
												/>
											</div>
											<div>
												<label className='block text-[10px] font-black text-[#18181B]/75 uppercase tracking-wider mb-1'>
													Format Pembulatan
												</label>
												<div className='relative'>
													<select
														value={pembulatan}
														onChange={(e) => handlePembulatanChange(e.target.value)}
														className='neo-input !h-11 !py-2 !pr-9 w-full appearance-none cursor-pointer font-bold text-base sm:text-sm bg-white'>
														<option value='decimal_1'>1 Desimal (87.5)</option>
														<option value='decimal_2'>2 Desimal (87.67)</option>
														<option value='round'>Bulat Utuh (88)</option>
													</select>
													<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
												</div>
											</div>
										</div>

										{/* Quick Presets */}
										<div className='flex flex-wrap items-center gap-1.5'>
											<span className='text-[10px] font-black uppercase text-[#18181B]/65 mr-1'>Preset Soal:</span>
											{[10, 15, 20, 25, 30, 40, 50].map((preset) => (
												<button
													key={preset}
													type='button'
													onClick={() => handleTotalSoalChange(preset)}
													className={`px-2.5 py-1 min-h-[32px] text-xs font-black rounded-lg border-2 border-[#18181B] transition-all cursor-pointer ${
														parseInt(totalSoal) === preset
															? 'bg-[#F2CC8F] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'
															: 'bg-white text-[#18181B] hover:bg-[#FBF5E6]'
													}`}>
													{preset} Soal
												</button>
											))}
										</div>

										<div className='text-xs font-bold text-[#18181B] bg-[#EAF7F0] p-2.5 rounded-xl border-2 border-[#18181B] flex items-center gap-2'>
											<Lightbulb className='w-4 h-4 shrink-0 text-[#2D7A58]' strokeWidth={2.5} />
											<span>
												Rumus: <b>(Jumlah Benar ÷ {totalSoal || 25}) × {skalaMaks || 100}</b>. Nilai otomatis tersimpan skala 0–100.
											</span>
										</div>
									</div>
								)}
							</div>

							{/* Metadata Judul, Tipe, Tanggal, Deskripsi */}
							<div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5'>
								<div className='lg:col-span-2'>
									<label className='block text-[10px] font-black text-[#18181B]/75 mb-1 uppercase tracking-wider'>
										Judul Tugas / Materi
									</label>
									<input
										type='text'
										value={judul}
										onChange={(e) => setJudul(e.target.value)}
										className={`neo-input !h-11 !py-2 w-full text-base sm:text-sm font-bold ${selectedTugasId ? 'bg-[#F6F4EF]' : 'bg-white'}`}
										placeholder='Contoh: UH Matematika Bab 1'
									/>
								</div>
								<div>
									<label className='block text-[10px] font-black text-[#18181B]/75 mb-1 uppercase tracking-wider'>
										Tipe
									</label>
									<div className='relative'>
										<select
											value={type}
											onChange={(e) => setType(e.target.value)}
											className={`neo-input !h-11 !py-2 !pr-9 w-full appearance-none cursor-pointer text-base sm:text-sm font-bold ${selectedTugasId ? 'bg-[#F6F4EF]' : 'bg-white'}`}>
											<option value='Formatif'>Formatif</option>
											<option value='Sumatif'>Sumatif</option>
											<option value='SAS'>SAS</option>
										</select>
										<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
									</div>
								</div>
								<div>
									<label className='block text-[10px] font-black text-[#18181B]/75 mb-1 uppercase tracking-wider'>
										Tanggal
									</label>
									<input
										type='date'
										value={tanggal}
										onChange={(e) => setTanggal(e.target.value)}
										className={`neo-input !h-11 !py-2 w-full text-base sm:text-sm font-bold ${selectedTugasId ? 'bg-[#F6F4EF]' : 'bg-white'}`}
									/>
								</div>
							</div>

							<div>
								<label className='block text-[10px] font-black text-[#18181B]/75 mb-1 uppercase tracking-wider'>
									Deskripsi (Opsional)
								</label>
								<textarea
									value={deskripsi}
									onChange={(e) => setDeskripsi(e.target.value)}
									rows={2}
									className={`neo-input w-full px-3.5 py-2.5 text-base sm:text-sm font-bold resize-none ${selectedTugasId ? 'bg-[#F6F4EF]' : 'bg-white'}`}
									placeholder='Catatan tambahan tentang tugas ini'
								/>
							</div>

							{selectedTugasId && userRole !== 'Kepala Sekolah' && (
								<div className='flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1'>
									<div className='bg-[#6C91BF]/20 text-[#18181B] font-bold px-3.5 py-2.5 rounded-xl border-2 border-[#18181B] text-xs sm:text-sm flex items-center gap-2.5 flex-1'>
										<Info className='w-5 h-5 shrink-0' strokeWidth={2.5} />
										<span>
											Mode Edit: Klik <b>Simpan Info</b> untuk perbarui data tugas, atau ketuk <b>Baris Siswa</b> untuk ubah nilai.
										</span>
									</div>
									<div className='flex items-center gap-2 shrink-0'>
										<button
											type='button'
											onClick={handleUpdateInfoTugas}
											disabled={saving}
											className='flex-1 sm:flex-none px-4 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50'>
											<Save className='w-4 h-4' strokeWidth={2.5} />
											<span>{saving ? 'Menyimpan...' : 'Simpan Info'}</span>
										</button>
										<button
											type='button'
											onClick={handleHapusTugas}
											disabled={saving}
											aria-label='Hapus tugas ini'
											title='Hapus tugas ini'
											className='px-3.5 py-2.5 min-h-[44px] bg-[#FBEAE4] hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] font-black text-xs uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50'>
											<Trash2 className='w-4 h-4' strokeWidth={2.5} />
											<span>Hapus</span>
										</button>
									</div>
								</div>
							)}

							{selectedTugasId && userRole === 'Kepala Sekolah' && (
								<div className='bg-[#6C91BF]/25 text-[#18181B] font-bold px-4 py-3 rounded-xl border-2 border-[#18181B] text-xs sm:text-sm flex items-center justify-between gap-2'>
									<div className='flex items-center gap-2'>
										<GraduationCap className='w-5 h-5 shrink-0' strokeWidth={2.5} />
										<span>Mode Supervisi: Memantau rincian nilai tugas siswa (Hanya Lihat).</span>
									</div>
									<span className='bg-white text-[#18181B] px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase border border-[#18181B]'>
										Read Only
									</span>
								</div>
							)}

							{selectedTugasId && isOnlineTaskId(selectedTugasId) && extractOnlineTaskPin(selectedTugasId) && (
								<div className='p-3 bg-[#6C91BF]/20 border-2 border-[#18181B] rounded-xl flex flex-wrap items-center justify-between gap-2'>
									<div className='text-xs font-black text-[#18181B] flex items-center gap-2'>
										<Globe className='w-4 h-4 shrink-0' strokeWidth={2.5} />
										<span>Tugas Online • PIN: {extractOnlineTaskPin(selectedTugasId)}</span>
									</div>
									<Link
										href={`/tugas/hasil/${extractOnlineTaskPin(selectedTugasId)}`}
										className='px-3 py-1.5 bg-white hover:bg-[#F2CC8F] text-[#18181B] text-xs font-black uppercase border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] inline-flex items-center gap-1 transition-all'>
										<span>Lihat Hasil Online</span>
										<ArrowUpRight className='w-3.5 h-3.5' strokeWidth={2.5} />
									</Link>
								</div>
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

						{/* Daftar Nilai Siswa */}
						<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] overflow-hidden'>
							<div className='p-3.5 sm:p-4 bg-[#EDEAE2] border-b-2 border-[#18181B] space-y-3'>
								<div className='relative'>
									<Search className='w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#18181B]/65 pointer-events-none' strokeWidth={2.5} />
									<input
										type='text'
										placeholder='Cari Nama atau NIS Siswa...'
										value={searchSiswa}
										onChange={(e) => setSearchSiswa(e.target.value)}
										className='w-full h-11 pl-10 pr-9 bg-white border-2 border-[#18181B] rounded-xl font-bold text-base sm:text-sm text-[#18181B] outline-none'
									/>
									{searchSiswa && (
										<button
											type='button'
											onClick={() => setSearchSiswa('')}
											aria-label='Hapus pencarian siswa'
											className='absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg hover:bg-[#EDEAE2] flex items-center justify-center text-[#18181B] cursor-pointer'>
											<X className='w-4 h-4' strokeWidth={2.5} />
										</button>
									)}
								</div>

								{/* Toolbar Cepat (Hanya di mode tugas baru) */}
								{!selectedTugasId && userRole !== 'Kepala Sekolah' && (
									<div className='flex flex-wrap items-center justify-between gap-2'>
										<div className='flex flex-wrap items-center gap-2'>
											{modePenilaian === 'jumlah_benar' && (
												<button
													type='button'
													onClick={handleSetAllMax}
													className='px-3 py-1.5 min-h-[36px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] font-black text-xs uppercase rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] transition-all inline-flex items-center gap-1.5 cursor-pointer'>
													<Sparkles className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>Semua Benar ({totalSoal})</span>
												</button>
											)}
											<button
												type='button'
												onClick={handleFillEmptyWithZero}
												className='px-3 py-1.5 min-h-[36px] bg-white hover:bg-[#F2CC8F] text-[#18181B] font-black text-xs uppercase rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] transition-all inline-flex items-center gap-1.5 cursor-pointer'>
												<CheckCircle2 className='w-3.5 h-3.5' strokeWidth={2.5} />
												<span>Isi Kosong = 0</span>
											</button>
											<button
												type='button'
												onClick={handleClearAll}
												className='px-3 py-1.5 min-h-[36px] bg-[#FBEAE4] hover:bg-[#E07A5F] text-[#18181B] font-black text-xs uppercase rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] transition-all inline-flex items-center gap-1.5 cursor-pointer'>
												<Eraser className='w-3.5 h-3.5' strokeWidth={2.5} />
												<span>Kosongkan</span>
											</button>
										</div>
										{modePenilaian === 'jumlah_benar' && (
											<span className='text-[11px] font-black text-[#18181B] bg-white px-2.5 py-1 rounded-lg border border-[#18181B]'>
												Maks: {totalSoal} Soal
											</span>
										)}
									</div>
								)}
							</div>

							{/* Header Tabel (Desktop Only) */}
							<div className='hidden md:grid grid-cols-12 gap-3 px-4 py-3 bg-[#18181B] text-white text-xs font-black uppercase tracking-wider'>
								<div className='col-span-1 text-center'>No</div>
								<div className={modePenilaian === 'jumlah_benar' ? 'col-span-4' : 'col-span-6'}>Nama Siswa</div>
								{modePenilaian === 'jumlah_benar' ? (
									<>
										<div className='col-span-3 text-center'>Benar (/{totalSoal})</div>
										<div className='col-span-2 text-center'>Nilai (100)</div>
									</>
								) : (
									<div className='col-span-3 text-center'>Nilai (0–100)</div>
								)}
								<div className='col-span-2 text-center'>Predikat</div>
							</div>

							<div className='divide-y-2 divide-[#18181B]/15 max-h-[600px] overflow-y-auto bg-white'>
								{filteredSiswa.length === 0 ? (
									<div className='p-8 text-center text-sm font-black text-[#18181B]/70'>
										Tidak ada siswa yang sesuai di kelas ini
									</div>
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
													if (isEditMode && studentIsActive && userRole !== 'Kepala Sekolah') {
														handleEditNilai(siswa.id, nilaiSiswa, benarSiswa);
													}
												}}
												className={`p-3.5 sm:px-4 transition-all flex flex-col gap-3 md:grid md:grid-cols-12 md:gap-3 md:items-center ${
													!studentIsActive
														? 'bg-[#EDEAE2]/60 opacity-65'
														: isEditMode
														? 'cursor-pointer hover:bg-[#FBF5E6] group'
														: 'hover:bg-[#F6F4EF]/70'
												}`}>
												{/* Nomor (Desktop) */}
												<div className='hidden md:flex md:col-span-1 justify-center'>
													<span className='w-7 h-7 rounded-lg bg-[#F2CC8F] border border-[#18181B] text-xs font-black text-[#18181B] flex items-center justify-center'>
														{idx + 1}
													</span>
												</div>

												{/* Identitas Siswa + Predikat Mobile */}
												<div className={`flex items-start justify-between gap-2.5 ${modePenilaian === 'jumlah_benar' ? 'md:col-span-4' : 'md:col-span-6'}`}>
													<div className='flex items-start gap-2.5 min-w-0'>
														<span className='md:hidden w-7 h-7 rounded-lg bg-[#F2CC8F] border border-[#18181B] text-xs font-black text-[#18181B] flex items-center justify-center shrink-0'>
															{idx + 1}
														</span>
														<div className='min-w-0'>
															<div className='flex flex-wrap items-center gap-1.5'>
																<p className='font-black text-[#18181B] text-sm sm:text-base leading-snug group-hover:underline'>
																	{siswa.nama_lengkap}
																</p>
																{!studentIsActive && (
																	<span className='px-1.5 py-0.5 rounded text-[10px] font-black bg-[#E07A5F] text-[#18181B] border border-[#18181B] uppercase'>
																		{siswa.status}
																	</span>
																)}
																{isNewStudentInTask && studentIsActive && (
																	<span className='px-1.5 py-0.5 rounded text-[10px] font-black bg-[#52B788] text-[#18181B] border border-[#18181B]'>
																		BARU
																	</span>
																)}
															</div>
															<p className='text-[11px] text-[#18181B]/65 font-mono font-bold mt-0.5'>
																NIS: {siswa.nis || '-'}
															</p>
														</div>
													</div>

													{/* Predikat Badge (Mobile Corner) */}
													<span className={`md:hidden w-8 h-8 rounded-xl border-2 border-[#18181B] font-black text-xs flex items-center justify-center shrink-0 ${
														isValidScore(nilaiSiswa) ? 'bg-[#6C91BF] text-[#18181B]' : 'bg-[#F6F4EF] text-[#18181B]/60'
													}`}>
														{getPredikat(nilaiSiswa)}
													</span>
												</div>

												{modePenilaian === 'jumlah_benar' ? (
													<div className='grid grid-cols-2 gap-2.5 md:contents'>
														{/* INPUT / VIEW JUMLAH BENAR */}
														<div className='md:col-span-3 flex flex-col md:flex-row md:items-center md:justify-center gap-1'>
															<span className='md:hidden text-[10px] font-black uppercase text-[#18181B]/65'>
																Benar (/{totalSoal})
															</span>
															{isEditMode ? (
																<div className='px-3 py-2 min-h-[40px] flex items-center justify-center bg-[#F6F4EF] border-2 border-[#18181B] rounded-xl font-black text-sm text-[#18181B]'>
																	{benarSiswa !== '' ? `${benarSiswa} / ${totalSoal}` : '-'}
																</div>
															) : (
																<div className='relative w-full md:max-w-[115px] flex items-center'>
																	<input
																		type='number'
																		min='0'
																		max={totalSoal}
																		disabled={!studentIsActive}
																		value={benarSiswa}
																		onChange={(e) => handleJumlahBenarChange(siswa.id, e.target.value)}
																		onWheel={(e) => e.target.blur()}
																		className='neo-input !h-11 !py-1.5 !pr-10 text-center text-base font-black w-full bg-white disabled:opacity-50 disabled:bg-[#EDEAE2] disabled:cursor-not-allowed'
																		placeholder='0'
																	/>
																	<span className='absolute right-2.5 text-[11px] font-bold text-[#18181B]/50 pointer-events-none'>/{totalSoal}</span>
																</div>
															)}
														</div>

														{/* NILAI TERKONVERSI */}
														<div className='md:col-span-2 flex flex-col md:flex-row md:justify-center gap-1'>
															<span className='md:hidden text-[10px] font-black uppercase text-[#18181B]/65'>
																Nilai (100)
															</span>
															<div
																className={`w-full md:w-16 h-11 md:h-10 flex items-center justify-center rounded-xl font-black border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] ${getNilaiColor(
																	nilaiSiswa,
																)}`}>
																{nilaiSiswa !== '' && Number(nilaiSiswa) >= 0 ? (
																	nilaiSiswa
																) : (
																	<span className='text-[10px] tracking-widest opacity-60'>-</span>
																)}
															</div>
														</div>
													</div>
												) : (
													/* MODE NILAI LANGSUNG (0-100) */
													<div className='md:col-span-3 flex flex-col md:flex-row md:justify-center gap-1'>
														<span className='md:hidden text-[10px] font-black uppercase text-[#18181B]/65'>
															Nilai (0–100)
														</span>
														{isEditMode ? (
															<div
																className={`w-full md:w-20 h-11 md:h-10 flex items-center justify-center rounded-xl font-black border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] transition-transform group-hover:-translate-y-0.5 ${getNilaiColor(
																	nilaiSiswa,
																)}`}>
																{isValidScore(nilaiSiswa) ? nilaiSiswa : <span className='text-[10px] tracking-widest text-[#B44A2D]'>KOSONG</span>}
															</div>
														) : (
															<input
																type='number'
																min='0'
																max='100'
																disabled={!studentIsActive}
																value={nilaiSiswa}
																onChange={(e) => handleNilaiChange(siswa.id, e.target.value)}
																onWheel={(e) => e.target.blur()}
																className='neo-input !h-11 !py-1.5 text-center text-base font-black w-full md:max-w-[110px] bg-white disabled:opacity-50 disabled:bg-[#EDEAE2] disabled:cursor-not-allowed'
																placeholder='0'
															/>
														)}
													</div>
												)}

												{/* Predikat (Desktop) */}
												<div className='hidden md:flex md:col-span-2 justify-center'>
													<span className={`w-9 h-9 rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] font-black text-sm flex items-center justify-center ${
														isValidScore(nilaiSiswa) ? 'bg-[#6C91BF] text-[#18181B]' : 'bg-[#F6F4EF] text-[#18181B]/60'
													}`}>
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
							<div className='neo-floating-bar bg-white'>
								<div className='max-w-6xl mx-auto flex items-center justify-between gap-3'>
									<div className='hidden sm:flex items-center gap-2 text-xs font-black text-[#18181B]'>
										<span className='px-2.5 py-1 rounded-lg bg-[#EDEAE2] border border-[#18181B]'>
											Ternilai {taskCompletionSummary?.gradedCount ?? 0}/{taskCompletionSummary?.activeTotal ?? 0}
										</span>
									</div>
									<button
										type='button'
										onClick={handleSimpanMassal}
										disabled={saving}
										className='w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none min-h-[44px] py-2.5 px-6 sm:px-8 text-xs sm:text-sm font-black uppercase tracking-wider cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed'>
										<Save className='w-4 h-4 shrink-0' strokeWidth={2.5} />
										<span>{saving ? 'Menyimpan...' : 'Simpan Semua Nilai'}</span>
									</button>
								</div>
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}


