'use client';

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import Swal from 'sweetalert2';
import { swalProcess } from '@/lib/swal';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fetchSchoolProfile, drawKopSuratPDF, DEFAULT_PROFIL_SEKOLAH } from '@/lib/pdfKopSurat';
import Loader from '../components/loading';
import {
	AlertTriangle,
	ArrowLeft,
	ArrowUpRight,
	Ban,
	Calendar,
	CheckCircle2,
	ChevronDown,
	Clock,
	Eye,
	FileText,
	GraduationCap,
	History,
	Info,
	MapPin,
	Pencil,
	Plus,
	RotateCcw,
	Save,
	Scissors,
	Search,
	ShieldCheck,
	Trash2,
	X,
	Zap,
} from 'lucide-react';
import { useAcademic } from '@/context/AcademicContext';
import AcademicPeriodChip, { ArchiveBanner } from '@/app/components/AcademicPeriodChip';
import { getTodayDateString, syncServerClockFromResponse, isSameHari } from '@/lib/dateUtils';
import { normStatus, calculateAttendanceSummary, findConflictingSession, checkJamOverlap, parseJamPelajaran, normalizeJamKe, PRESET_JAM_PELAJARAN } from '@/lib/absensiUtils';
import { getJadwalHariIni, getAllMergedJadwal, matchOptionCaseInsensitive } from '@/lib/jadwalUtils';
import { useGeolocation } from '@/hooks/useGeolocation';
import { isWithinGeofence, formatDistance } from '@/lib/haversine';
import GeofenceStatusCard from '@/app/components/GeofenceStatusCard';
import { getTimeWIB, getDayNameID } from '@/lib/kbmRealtimeUtils';
import ModalSplitSesi from '@/app/components/ModalSplitSesi';
import ModalPilihJadwal from '@/app/components/ModalPilihJadwal';

export default function AbsensiMapelPage() {
	const router = useRouter();
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery, isLoading: isAcademicLoading } = useAcademic();

	// --- State UI ---
	const [kelasList, setKelasList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [statusList, setStatusList] = useState([]);
	const [siswaList, setSiswaList] = useState([]);
	const [userRole, setUserRole] = useState('');
	const [currentUserId, setCurrentUserId] = useState('');

	// Geolocation & Geofencing State
	const { getPosition, loading: gpsLoading } = useGeolocation();
	const [geofenceSettings, setGeofenceSettings] = useState(null);
	const [locationStatus, setLocationStatus] = useState(null);

	// --- Filter State ---
	const [selectedKelas, setSelectedKelas] = useState('');
	const [selectedMapel, setSelectedMapel] = useState('');
	const [tanggal, setTanggal] = useState(() => getTodayDateString());
	const lastAutoDateRef = useRef(tanggal);
	const tanggalRef = useRef(tanggal);
	tanggalRef.current = tanggal;
	const [jamKe, setJamKe] = useState('');
	const [searchQuery, setSearchQuery] = useState('');

	// --- Data State ---
	const [absensi, setAbsensi] = useState({});
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	const [existingId, setExistingId] = useState(null);
	const [sesiHariIni, setSesiHariIni] = useState([]);
	const [sesiKelasHariIni, setSesiKelasHariIni] = useState([]);
	const [loadingSesiHariIni, setLoadingSesiHariIni] = useState(false);

	// Surat Izin Pos Keamanan
	const [suratKeamananHariIni, setSuratKeamananHariIni] = useState([]);
	const [loadingSuratKeamanan, setLoadingSuratKeamanan] = useState(false);
	const [previousAbsensiBeforeSurat, setPreviousAbsensiBeforeSurat] = useState(null);

	// Modal Pecah Sesi 1-Klik
	const [isSplitModalOpen, setIsSplitModalOpen] = useState(false);

	// Modal Pilih Jadwal Mengajar
	const [userJadwalList, setUserJadwalList] = useState([]);
	const [todayAbsensiAllSessions, setTodayAbsensiAllSessions] = useState([]);
	const [isJadwalPopupOpen, setIsJadwalPopupOpen] = useState(false);
	const [hideAutoJadwalPopup, setHideAutoJadwalPopup] = useState(false);
	const didAutoPromptJadwalRef = useRef(false);

	// MODE: 'input' (Form Input), 'edit' (Form Edit), 'rekap' (Tampilan Tabel Hasil)
	const [mode, setMode] = useState('input');

	// Helper status colors (Nordic Calm Neobrutalism)
	const getStatusClasses = (warna, active) => {
		const base = 'min-h-[44px] px-3 py-2 rounded-xl font-black text-sm transition-all border-2 border-[#18181B] flex items-center justify-center cursor-pointer';
		if (active) {
			const activeStyle = 'translate-x-[1px] translate-y-[1px] shadow-none';
			switch (warna) {
				case 'green': return `${base} bg-[#52B788] text-[#18181B] ${activeStyle}`;
				case 'yellow': return `${base} bg-[#F2CC8F] text-[#18181B] ${activeStyle}`;
				case 'blue': return `${base} bg-[#6C91BF] text-[#18181B] ${activeStyle}`;
				case 'red': return `${base} bg-[#E07A5F] text-[#18181B] ${activeStyle}`;
				default: return `${base} bg-[#18181B] text-white ${activeStyle}`;
			}
		}
		return `${base} bg-white text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:bg-[#F6F4EF] hover:-translate-y-[1px] hover:-translate-x-[1px] hover:shadow-[3px_3px_0px_0px_#18181B]`;
	};

	// Helper Badge untuk Tabel Rekap
	const getBadgeRekap = (status) => {
		const s = statusList.find((sl) => sl.label === status);
		const warna = s ? s.warna : 'gray';

		const style = 'px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wide border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] inline-block';
		switch (warna) {
			case 'green': return <span className={`${style} bg-[#52B788] text-[#18181B]`}>Hadir</span>;
			case 'yellow': return <span className={`${style} bg-[#F2CC8F] text-[#18181B]`}>Sakit</span>;
			case 'blue': return <span className={`${style} bg-[#6C91BF] text-[#18181B]`}>Izin</span>;
			case 'red': return <span className={`${style} bg-[#E07A5F] text-[#18181B]`}>Alpha</span>;
			default: return <span className={`${style} bg-[#EDEAE2] text-[#18181B]`}>{status}</span>;
		}
	};

	// 1. Fetch Master Data
	useEffect(() => {
		if (isAcademicLoading || !tahunAjar || !semester) return;
		const fetchAll = async () => {
			try {
				const supabase = createClient();
				let resolvedUserId = '';
				let resolvedUserRole = '';

				try {
					const authRes = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
					syncServerClockFromResponse(authRes);
					if (authRes.ok) {
						const authData = await authRes.json();
						if (authData?.user) {
							resolvedUserId = authData.user.id || '';
							resolvedUserRole = authData.user.role || '';
						}
					}
				} catch (authErr) {
					console.warn('Gagal fetch /api/auth/me:', authErr);
				}

				if (!resolvedUserId) {
					const { data: { user } } = await supabase.auth.getUser();
					if (user) {
						const { data: profile } = await supabase.from('users').select('id_user, role').eq('id_user', user.id).single();
						if (profile) {
							resolvedUserId = profile.id_user || '';
							resolvedUserRole = profile.role || '';
						}
					}
				}

				if (!resolvedUserId && typeof window !== 'undefined') {
					resolvedUserId = localStorage.getItem('user_id') || '';
					resolvedUserRole = localStorage.getItem('user_role') || '';
				}

				if (resolvedUserRole) setUserRole(resolvedUserRole);
				if (resolvedUserId) setCurrentUserId(resolvedUserId);

				const [resKelas, resMapel, resStatus, resSiswa, resPoin] = await Promise.all([
					fetch('/api/kelas', { cache: 'no-store' }),
					fetch('/api/mapel', { cache: 'no-store' }),
					fetch('/api/status-absensi', { cache: 'no-store' }),
					fetch('/api/siswa', { cache: 'no-store' }),
					fetch(`/api/poin?${buildPeriodeQuery()}`, { cache: 'no-store' }),
				]);
				syncServerClockFromResponse(resKelas);
				const syncedToday = getTodayDateString();
				if (syncedToday !== lastAutoDateRef.current) {
					if (tanggalRef.current === lastAutoDateRef.current) {
						setTanggal(syncedToday);
					}
					lastAutoDateRef.current = syncedToday;
				}
				const dataKelas = resKelas.ok ? await resKelas.json() : [];
				const dataMapel = resMapel.ok ? await resMapel.json() : [];
				const dataStatus = resStatus.ok ? await resStatus.json() : [];
				const dataSiswa = resSiswa.ok ? await resSiswa.json() : [];
				const dataPoin = resPoin.ok ? await resPoin.json() : [];

				const poinMap = {};
				dataPoin.forEach((p) => {
					if (!poinMap[p.siswa_id]) poinMap[p.siswa_id] = { positif: 0, negatif: 0 };
					if (p.tipe === 'positif') poinMap[p.siswa_id].positif += p.poin || 0;
					if (p.tipe === 'negatif') poinMap[p.siswa_id].negatif += p.poin || 0;
				});

				const siswaDataUpdated = dataSiswa.map((s) => ({
					...s,
					poinPositif: poinMap[s.id]?.positif || 0,
					poinNegatif: poinMap[s.id]?.negatif || 0,
				}));

				setKelasList(dataKelas);
				setMapelList(dataMapel);
				setStatusList(dataStatus);
				setSiswaList(siswaDataUpdated);

				// Cek query params (misal dari tombol "Buka Presensi Siswa" di halaman Jurnal)
				const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
				const qKelas = searchParams?.get('kelas') || '';
				const qMapel = searchParams?.get('mapel') || '';
				const qJam = searchParams?.get('jam_ke') || '';
				const qTanggal = searchParams?.get('tanggal') || '';
				const hasQueryPreset = Boolean(qKelas || qMapel || qJam);

				if (qTanggal) setTanggal(qTanggal);
				if (qKelas) {
					setSelectedKelas(matchOptionCaseInsensitive(dataKelas, qKelas, ['kelas', 'nama_kelas']) || qKelas);
				} else if (dataKelas.length > 0) {
					setSelectedKelas((prev) => prev || (dataKelas[0].kelas || dataKelas[0].nama_kelas));
				}

				if (qMapel) {
					setSelectedMapel(matchOptionCaseInsensitive(dataMapel, qMapel, ['mapel', 'nama_mapel']) || qMapel);
				} else if (dataMapel.length > 0) {
					setSelectedMapel((prev) => prev || (dataMapel[0].mapel || dataMapel[0].nama_mapel));
				}

				if (qJam) {
					setJamKe(normalizeJamKe(qJam) || qJam);
				}

				// Ambil jadwal user & sesi absensi hari ini untuk popup pilih jadwal otomatis
				if (resolvedUserId && resolvedUserRole !== 'Kepala Sekolah') {
					try {
						const [resJadwal, resTodaySessions] = await Promise.all([
							fetch(
								`/api/jadwal?tahun_ajar=${encodeURIComponent(tahunAjar)}&id_user=${encodeURIComponent(resolvedUserId)}`,
								{ credentials: 'include', cache: 'no-store' }
							),
							fetch(
								`/api/absensi-mapel?cross_check=true&tanggal=${encodeURIComponent(syncedToday)}&${buildPeriodeQuery()}`,
								{ credentials: 'include', cache: 'no-store' }
							),
						]);

						const jadwalData = resJadwal.ok ? await resJadwal.json() : [];
						const todaySessionsData = resTodaySessions.ok ? await resTodaySessions.json() : [];

						if (Array.isArray(jadwalData)) {
							setUserJadwalList(jadwalData);
							const hideKey = `hide_auto_jadwal_popup_absensi_${resolvedUserId}`;
							const isHidden = typeof window !== 'undefined' && localStorage.getItem(hideKey) === '1';
							setHideAutoJadwalPopup(isHidden);
							if (!hasQueryPreset && !isHidden && !didAutoPromptJadwalRef.current) {
								const todayJadwal = getJadwalHariIni(jadwalData, syncedToday);
								if (todayJadwal.length > 0) {
									didAutoPromptJadwalRef.current = true;
									setIsJadwalPopupOpen(true);
								}
							} else if (hasQueryPreset) {
								didAutoPromptJadwalRef.current = true;
							}
						}
						if (Array.isArray(todaySessionsData)) {
							setTodayAbsensiAllSessions(todaySessionsData);
						}
					} catch (jadwalErr) {
						console.warn('Gagal memuat jadwal mengajar:', jadwalErr);
					}
				}

				// Ambil konfigurasi geofence sekolah
				try {
					const geoRes = await fetch('/api/settings?key=geofence');
					if (geoRes.ok) {
						const geoData = await geoRes.json();
						if (geoData?.value) setGeofenceSettings(geoData.value);
					}
				} catch (geoErr) {
					console.warn('Gagal memuat pengaturan geofence:', geoErr);
				}
			} catch (err) {
				console.error(err);
			} finally {
				setLoading(false);
			}
		};
		fetchAll();
	}, [isAcademicLoading, tahunAjar, semester, buildPeriodeQuery]);

	const siswaKelasIni = useMemo(() => siswaList.filter((s) => String(s.kelas).trim() === String(selectedKelas).trim()), [siswaList, selectedKelas]);

	const filteredSiswa = useMemo(() => {
		if (!searchQuery.trim()) return siswaKelasIni;
		const q = searchQuery.toLowerCase().trim();
		return siswaKelasIni.filter((s) =>
			(s.nama_lengkap && s.nama_lengkap.toLowerCase().includes(q)) ||
			(s.nis && String(s.nis).toLowerCase().includes(q))
		);
	}, [siswaKelasIni, searchQuery]);

	// Deteksi konflik tumpang tindih jam pelajaran secara real-time (termasuk lintas mapel)
	const currentJamConflict = useMemo(() => {
		if (!jamKe || !jamKe.trim() || sesiKelasHariIni.length === 0) return null;
		const conflict = findConflictingSession(sesiKelasHariIni, jamKe, existingId);
		if (!conflict) return null;

		const isOtherMapel = String(conflict.session.mapel || '').trim().toLowerCase() !== String(selectedMapel || '').trim().toLowerCase();
		return {
			...conflict,
			isOtherMapel,
		};
	}, [jamKe, sesiKelasHariIni, existingId, selectedMapel]);

	// Cek apakah ada santri di kelas ini yang status/keterangannya sedang diterapkan dari surat izin satpam
	const isAnyLetterApplied = useMemo(() => {
		return siswaKelasIni.some((s) => {
			const ket = absensi[s.id]?.keterangan || '';
			return ket.startsWith('[Surat Satpam:');
		});
	}, [siswaKelasIni, absensi]);

	// Ringkasan live jumlah H/S/I/A pada form absensi
	const liveSummary = useMemo(() => {
		let h = 0;
		let s = 0;
		let i = 0;
		let a = 0;
		siswaKelasIni.forEach((siswa) => {
			const st = normStatus(absensi[siswa.id]?.status || 'Hadir');
			if (st === 'hadir') h++;
			else if (st === 'sakit') s++;
			else if (st === 'izin') i++;
			else if (st === 'alfa') a++;
		});
		return { h, s, i, a };
	}, [siswaKelasIni, absensi]);

	// 2. Fetch Riwayat Seluruh Sesi pada Tanggal Terpilih (Sesi Hari Ini)
	const fetchSesiHariIni = useCallback(async () => {
		if (isAcademicLoading || !selectedKelas || !selectedMapel || !tanggal) {
			setSesiHariIni([]);
			return;
		}

		try {
			setLoadingSesiHariIni(true);
			const params = new URLSearchParams({
				kelas: selectedKelas,
				mapel: selectedMapel,
				tanggal: tanggal,
			});
			const [resMapel, resAll] = await Promise.all([
				fetch(`/api/absensi-mapel?${params.toString()}&${buildPeriodeQuery()}`, { cache: 'no-store' }),
				fetch(`/api/absensi-mapel?kelas=${encodeURIComponent(selectedKelas)}&tanggal=${encodeURIComponent(tanggal)}&all_mapel=true`, { cache: 'no-store' }),
			]);

			if (resMapel.ok) {
				const data = await resMapel.json();
				setSesiHariIni(Array.isArray(data) ? data : []);
			} else {
				setSesiHariIni([]);
			}

			if (resAll.ok) {
				const allData = await resAll.json();
				setSesiKelasHariIni(Array.isArray(allData) ? allData : []);
			} else {
				setSesiKelasHariIni([]);
			}
		} catch (err) {
			console.error('Error fetching sesi hari ini:', err);
			setSesiHariIni([]);
			setSesiKelasHariIni([]);
		} finally {
			setLoadingSesiHariIni(false);
		}
	}, [isAcademicLoading, selectedKelas, selectedMapel, tanggal, buildPeriodeQuery]);

	useEffect(() => {
		let lastFocusRefreshAt = Date.now();
		fetchSesiHariIni();
		const handleFocusOrVisible = () => {
			const nowToday = getTodayDateString();
			const dateRolledOver = nowToday !== lastAutoDateRef.current;
			if (dateRolledOver) {
				if (tanggalRef.current === lastAutoDateRef.current) {
					setTanggal(nowToday);
				}
				lastAutoDateRef.current = nowToday;
			}
			if (dateRolledOver || Date.now() - lastFocusRefreshAt > 60000) {
				lastFocusRefreshAt = Date.now();
				fetchSesiHariIni();
			}
		};
		const handleVisibility = () => {
			if (document.visibilityState === 'visible') handleFocusOrVisible();
		};
		window.addEventListener('focus', handleFocusOrVisible);
		document.addEventListener('visibilitychange', handleVisibility);
		return () => {
			window.removeEventListener('focus', handleFocusOrVisible);
			document.removeEventListener('visibilitychange', handleVisibility);
		};
	}, [fetchSesiHariIni]);

	// Fetch Riwayat Surat Izin dari Pos Keamanan untuk kelas & tanggal ini
	const fetchSuratKeamanan = useCallback(async () => {
		if (!selectedKelas || !tanggal) {
			setSuratKeamananHariIni([]);
			return;
		}

		try {
			setLoadingSuratKeamanan(true);
			const params = new URLSearchParams({
				kelas: selectedKelas,
				tanggal: tanggal,
				status_surat: 'aktif',
			});
			const res = await fetch(`/api/keamanan/surat?${params.toString()}`);
			if (res.ok) {
				const json = await res.json();
				setSuratKeamananHariIni(Array.isArray(json.data) ? json.data : []);
			} else {
				setSuratKeamananHariIni([]);
			}
		} catch (err) {
			console.error('Error fetching surat keamanan:', err);
			setSuratKeamananHariIni([]);
		} finally {
			setLoadingSuratKeamanan(false);
		}
	}, [selectedKelas, tanggal]);

	useEffect(() => {
		let lastSuratFocusAt = Date.now();
		fetchSuratKeamanan();
		const handleFocus = () => {
			if (Date.now() - lastSuratFocusAt > 60000) {
				lastSuratFocusAt = Date.now();
				fetchSuratKeamanan();
			}
		};
		window.addEventListener('focus', handleFocus);
		return () => window.removeEventListener('focus', handleFocus);
	}, [fetchSuratKeamanan]);

	// Helper: Cek apakah surat keamanan berlaku untuk jam KBM tertentu
	const isLetterMatchingJam = useCallback((letter, targetJam) => {
		if (!letter) return false;
		if (letter.berlaku_seharian) return true;
		if (!targetJam) return true;

		const sessionHours = parseJamPelajaran(targetJam);
		if (sessionHours.length === 0) return true;

		const startH = letter.jam_ke_mulai ? parseInt(letter.jam_ke_mulai, 10) : null;
		const endH = letter.jam_ke_selesai ? parseInt(letter.jam_ke_selesai, 10) : startH;

		if (startH === null) return true;
		return sessionHours.some((h) => h >= startH && h <= (endH || startH));
	}, []);

	const getLetterTargetStatus = useCallback((letter) => {
		if (!letter) return 'Hadir';
		if (letter.tipe_surat === 'izin_uks') return 'Sakit';
		if (letter.status_absensi) return letter.status_absensi;
		if (letter.tipe_surat === 'pulang_cepat') {
			return String(letter.alasan || '').toLowerCase().includes('sakit') ? 'Sakit' : 'Izin';
		}
		if (letter.tipe_surat === 'tidak_masuk') {
			return String(letter.alasan || '').toLowerCase().includes('sakit') ? 'Sakit' : 'Izin';
		}
		return 'Izin';
	}, []);

	// 3. Fungsi Muat Detail Absensi Jam Tertentu
	const muatDetailSesi = useCallback(async (targetJam) => {
		if (!selectedKelas || !selectedMapel || !tanggal || !targetJam || siswaKelasIni.length === 0) {
			return;
		}

		try {
			const params = new URLSearchParams({
				kelas: selectedKelas,
				mapel: selectedMapel,
				tanggal: tanggal,
				jam_ke: targetJam,
			});
			const res = await fetch(`/api/absensi-mapel?${params.toString()}&${buildPeriodeQuery()}`, { cache: 'no-store' });

			if (res.ok) {
				const data = await res.json();

				if (data && data.length > 0) {
					// Load existing data
					const loadedAbsensi = {};
					data.forEach((item) => {
						loadedAbsensi[item.siswa_id] = {
							status: item.status,
							keterangan: item.keterangan || '',
						};
					});
					setAbsensi(loadedAbsensi);
					setMode('rekap');
					if (data[0]?.id_row) setExistingId(data[0].id_row);
				} else {
					// Cek Draft Lokal terlebih dahulu (Offline PWA feature)
					const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${targetJam}`;
					const savedDraft = typeof window !== 'undefined' ? localStorage.getItem(draftKey) : null;

					if (savedDraft) {
						setAbsensi(JSON.parse(savedDraft));
						setMode('input');
						setExistingId(null);
					} else {
						// Data baru: Terapkan otomatis surat izin satpam jika ada yang cocok dengan jam ini!
						const newAbsensi = {};
						siswaKelasIni.forEach((s) => {
							const matchingLetter = suratKeamananHariIni.find(
								(surat) => String(surat.siswa_id).trim() === String(s.id).trim() && isLetterMatchingJam(surat, targetJam)
							);

							if (matchingLetter) {
								const targetStatus = getLetterTargetStatus(matchingLetter);
								newAbsensi[s.id] = {
									status: targetStatus,
									keterangan: `[Surat Satpam: ${matchingLetter.nomor_surat}] ${matchingLetter.alasan}`,
								};
							} else {
								newAbsensi[s.id] = { status: statusList[0]?.label || 'Hadir', keterangan: '' };
							}
						});
						setAbsensi(newAbsensi);
						setMode('input');
						setExistingId(null);
					}
				}
			}
		} catch (err) {
			console.error('Error checking absensi:', err);
		}
	}, [selectedKelas, selectedMapel, tanggal, siswaKelasIni, statusList, suratKeamananHariIni, isLetterMatchingJam, getLetterTargetStatus, buildPeriodeQuery]);

	// Trigger cek detail absensi setiap jamKe diubah
	useEffect(() => {
		if (jamKe && jamKe.trim()) {
			muatDetailSesi(jamKe);
		}
	}, [jamKe, muatDetailSesi]);

	// Handler memilih sesi dari kartu riwayat hari ini
	const handlePilihSesi = (sesi) => {
		setJamKe(sesi.jam_ke);
		muatDetailSesi(sesi.jam_ke);
	};

	// Handler sukses pecah sesi 1-klik
	const handleSplitSuccess = async (result) => {
		await fetchSesiHariIni();
		if (result.sesi_2_jam) {
			setJamKe(result.sesi_2_jam);
			muatDetailSesi(result.sesi_2_jam);
		}
	};

	// Handler mulai input jam baru (reset form ke input mode fresh)
	const handleTambahSesiBaru = () => {
		setJamKe('');
		setExistingId(null);
		setMode('input');
		setPreviousAbsensiBeforeSurat(null);
		const init = {};
		siswaKelasIni.forEach((s) => {
			const matchingLetter = suratKeamananHariIni.find(
				(surat) => String(surat.siswa_id).trim() === String(s.id).trim() && isLetterMatchingJam(surat, '')
			);
			if (matchingLetter) {
				const targetStatus = getLetterTargetStatus(matchingLetter);
				init[s.id] = {
					status: targetStatus,
					keterangan: `[Surat Satpam: ${matchingLetter.nomor_surat}] ${matchingLetter.alasan}`,
				};
			} else {
				init[s.id] = { status: statusList[0]?.label || 'Hadir', keterangan: '' };
			}
		});
		setAbsensi(init);
	};

	// Handler terapkan seluruh surat keamanan yang cocok ke form
	const handleTerapkanSuratKeamanan = () => {
		if (suratKeamananHariIni.length === 0) return;
		let appliedCount = 0;
		setAbsensi((prev) => {
			setPreviousAbsensiBeforeSurat(JSON.parse(JSON.stringify(prev)));
			const updated = { ...prev };
			siswaKelasIni.forEach((s) => {
				const matchingLetter = suratKeamananHariIni.find(
					(surat) => String(surat.siswa_id).trim() === String(s.id).trim() && isLetterMatchingJam(surat, jamKe)
				);
				if (matchingLetter) {
					const targetStatus = getLetterTargetStatus(matchingLetter);
					updated[s.id] = {
						status: targetStatus,
						keterangan: `[Surat Satpam: ${matchingLetter.nomor_surat}] ${matchingLetter.alasan}`,
					};
					appliedCount++;
				}
			});
			if (selectedKelas && selectedMapel && tanggal && jamKe) {
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${jamKe}`;
				localStorage.setItem(draftKey, JSON.stringify(updated));
			}
			return updated;
		});

		Swal.fire({
			icon: 'success',
			title: 'Surat Keamanan Diterapkan!',
			text: `${appliedCount || suratKeamananHariIni.length} siswa disesuaikan dengan surat izin pos keamanan.`,
			timer: 1500,
			showConfirmButton: false,
		});
	};

	// Handler batalkan penerapan surat keamanan secara global (kembalikan ke Hadir / semula)
	const handleBatalTerapkanSuratKeamanan = () => {
		if (suratKeamananHariIni.length === 0) return;
		let revertedCount = 0;
		setAbsensi((prev) => {
			const updated = { ...prev };
			siswaKelasIni.forEach((s) => {
				const hasSurat = suratKeamananHariIni.some(
					(surat) => String(surat.siswa_id).trim() === String(s.id).trim()
				);
				const currentKet = updated[s.id]?.keterangan || '';
				const isAppliedFromSurat = currentKet.startsWith('[Surat Satpam:') || hasSurat;

				if (isAppliedFromSurat) {
					const prevData = previousAbsensiBeforeSurat?.[s.id];
					const fallbackStatus =
						prevData?.status && !prevData?.keterangan?.startsWith('[Surat Satpam:')
							? prevData.status
							: statusList[0]?.label || 'Hadir';
					const fallbackKet =
						prevData?.keterangan && !prevData?.keterangan?.startsWith('[Surat Satpam:')
							? prevData.keterangan
							: '';

					updated[s.id] = {
						status: fallbackStatus,
						keterangan: fallbackKet,
					};
					revertedCount++;
				}
			});

			if (selectedKelas && selectedMapel && tanggal && jamKe) {
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${jamKe}`;
				localStorage.setItem(draftKey, JSON.stringify(updated));
			}
			return updated;
		});

		Swal.fire({
			icon: 'info',
			title: 'Penerapan Dibatalkan',
			text: `${revertedCount} siswa dikembalikan ke status Hadir & catatan surat dibersihkan.`,
			timer: 1500,
			showConfirmButton: false,
		});
	};

	// Handler terapkan surat keamanan untuk 1 siswa spesifik
	const handleTerapkanSiswaTunggal = (siswaId, surat) => {
		if (!surat) return;
		const targetStatus = getLetterTargetStatus(surat);
		setAbsensi((prev) => {
			if (!previousAbsensiBeforeSurat?.[siswaId]) {
				setPreviousAbsensiBeforeSurat((old) => ({
					...(old || {}),
					[siswaId]: prev[siswaId] || { status: statusList[0]?.label || 'Hadir', keterangan: '' },
				}));
			}
			const updated = {
				...prev,
				[siswaId]: {
					status: targetStatus,
					keterangan: `[Surat Satpam: ${surat.nomor_surat}] ${surat.alasan}`,
				},
			};
			if (selectedKelas && selectedMapel && tanggal && jamKe) {
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${jamKe}`;
				localStorage.setItem(draftKey, JSON.stringify(updated));
			}
			return updated;
		});
	};

	// Handler batalkan surat keamanan untuk 1 siswa spesifik
	const handleBatalSiswaTunggal = (siswaId) => {
		setAbsensi((prev) => {
			const prevData = previousAbsensiBeforeSurat?.[siswaId];
			const fallbackStatus =
				prevData?.status && !prevData?.keterangan?.startsWith('[Surat Satpam:')
					? prevData.status
					: statusList[0]?.label || 'Hadir';
			const fallbackKet =
				prevData?.keterangan && !prevData?.keterangan?.startsWith('[Surat Satpam:')
					? prevData.keterangan
					: '';

			const updated = {
				...prev,
				[siswaId]: {
					status: fallbackStatus,
					keterangan: fallbackKet,
				},
			};
			if (selectedKelas && selectedMapel && tanggal && jamKe) {
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${jamKe}`;
				localStorage.setItem(draftKey, JSON.stringify(updated));
			}
			return updated;
		});
	};

	const handleStatusChange = (siswaId, labelStatus) => {
		setAbsensi((prev) => {
			const updated = {
				...prev,
				[siswaId]: { ...(prev[siswaId] || { keterangan: '' }), status: labelStatus },
			};
			// Simpan draft lokal
			if (selectedKelas && selectedMapel && tanggal && jamKe) {
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${jamKe}`;
				localStorage.setItem(draftKey, JSON.stringify(updated));
			}
			return updated;
		});
	};

	const handleKeteranganChange = (siswaId, value) => {
		setAbsensi((prev) => {
			const updated = {
				...prev,
				[siswaId]: { ...(prev[siswaId] || { status: statusList[0]?.label || '' }), keterangan: value },
			};
			// Simpan draft lokal
			if (selectedKelas && selectedMapel && tanggal && jamKe) {
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${jamKe}`;
				localStorage.setItem(draftKey, JSON.stringify(updated));
			}
			return updated;
		});
	};

	const handleSimpan = async () => {
		// Pengecekan offline
		if (typeof window !== 'undefined' && !window.navigator.onLine) {
			Swal.fire({
				icon: 'info',
				title: 'Anda Sedang Offline',
				text: 'Pekerjaan Anda otomatis tersimpan sebagai draft di perangkat ini. Silakan tekan "Simpan" kembali saat internet terhubung.',
				confirmButtonColor: '#E8451A',
			});
			return;
		}

		let currentJamKe = jamKe ? normalizeJamKe(jamKe.trim()) : '';
		if (currentJamKe && currentJamKe !== jamKe) setJamKe(currentJamKe);

		if (!currentJamKe) {
			const { value: inputJamKe } = await Swal.fire({
				title: 'Jam Belum Diisi',
				text: 'Masukkan Jam Ke (misal: 1-2) untuk menyimpan.',
				input: 'text',
				inputPlaceholder: 'Contoh: 1-2',
				showCancelButton: true,
				confirmButtonColor: '#4F46E5',
				cancelButtonColor: '#6B7280',
				confirmButtonText: 'Lanjutkan',
				cancelButtonText: 'Batal',
				inputValidator: (value) => {
					if (!value || value.trim() === '') {
						return 'Jam Ke wajib diisi!';
					}
				}
			});

			if (inputJamKe) {
				currentJamKe = normalizeJamKe(inputJamKe.trim());
				setJamKe(currentJamKe);
			} else {
				return;
			}
		}

		const hasAbsensiData = siswaKelasIni.some((s) => absensi[s.id]);
		if (!hasAbsensiData) {
			Swal.fire('Error', 'Belum ada data absensi siswa', 'error');
			return;
		}

		if (siswaKelasIni.length === 0) return;

		// Cek apakah sesi dengan jam tersebut memiliki konflik tumpang tindih dengan sesi lain
		const conflict = findConflictingSession(sesiKelasHariIni, currentJamKe, existingId);

		let targetSesiId = existingId;

		if (conflict) {
			const isOtherMapel = String(conflict.session.mapel || '').trim().toLowerCase() !== String(selectedMapel || '').trim().toLowerCase();
			if (isOtherMapel) {
				const conflictTeacher = conflict.session.nama_guru || conflict.session.users?.nama_lengkap || 'Guru lain';
				await Swal.fire({
					title: 'Bentrok Jadwal Pelajaran!',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Jam <b>ke-${currentJamKe}</b> di kelas <b>${selectedKelas}</b> bertabrakan dengan mata pelajaran <b>${conflict.session.mapel}</b> oleh <b>${conflictTeacher}</b> (Jam <b>${conflict.session.jam_ke}</b>) pada tanggal <b>${tanggal}</b>.</p>
							<div class="p-3 bg-red-50 border-2 border-[#0D0D0D] rounded-xl text-xs">
								<p class="font-bold text-[#E8451A]">Jam yang bertabrakan: Jam ke-${conflict.conflicts?.length > 0 ? conflict.conflicts.join(', ') : conflict.session.jam_ke}</p>
								<p class="text-gray-600 mt-1">Satu rombel kelas tidak boleh memiliki kegiatan KBM ganda di jam pelajaran yang sama.</p>
							</div>
							<p class="text-xs text-gray-700 mt-2">Silakan periksa kembali jadwal mengajar Anda dan masukkan jam yang sesuai.</p>
						</div>
					`,
					icon: 'error',
					confirmButtonText: 'Periksa Kembali Jam',
					confirmButtonColor: '#E8451A',
				});
				return;
			}

			if (conflict.overlapType === 'overlap') {
				// Bertabrakan / tumpang tindih sebagian dengan sesi mapel sendiri (misal: input Jam 1 padahal sudah ada Jam 1-3)
				const alertResult = await Swal.fire({
					title: 'Konflik Jam Pelajaran!',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Jam <b>ke-${currentJamKe}</b> bertabrakan dengan sesi <b>Jam ${conflict.session.jam_ke}</b> yang sudah tersimpan untuk kelas <b>${selectedKelas}</b> (${selectedMapel}) pada tanggal <b>${tanggal}</b>.</p>
							<div class="p-3 bg-red-50 border-2 border-[#0D0D0D] rounded-xl text-xs">
								<p class="font-bold text-[#E8451A]">Jam yang bertabrakan: Jam ke-${conflict.conflicts.join(', ')}</p>
								<p class="text-gray-600 mt-1">Satu jam pelajaran tidak boleh diabsen ganda dalam sesi terpisah.</p>
							</div>
							<p class="text-xs text-gray-700 mt-2">Untuk mengubah absensi pada jam tersebut, silakan buka sesi <b>Jam ${conflict.session.jam_ke}</b> atau masukkan jam pelajaran lain yang belum terdata.</p>
						</div>
					`,
					icon: 'error',
					showCancelButton: true,
					confirmButtonText: `Buka Sesi Jam ${conflict.session.jam_ke}`,
					cancelButtonText: 'Kembali & Ganti Jam',
					confirmButtonColor: '#2F80ED',
					cancelButtonColor: '#6B7280',
				});

				if (alertResult.isConfirmed) {
					handlePilihSesi(conflict.session);
				}
				return;
			}
		}

		if (conflict && !conflict.isOtherMapel && conflict.overlapType === 'exact' && (!existingId || mode === 'input')) {
			const existingSession = conflict.session;
			// Sesi dengan jam yang sama persis sudah ada di database! Tampilkan peringatan detail
			const alertResult = await Swal.fire({
				title: `Jam ke-${currentJamKe} Sudah Ada!`,
				html: `
					<div class="text-left text-sm space-y-2">
						<p>Data absensi <b>${selectedMapel}</b> kelas <b>${selectedKelas}</b> untuk <b>Jam ke-${currentJamKe}</b> pada tanggal <b>${tanggal}</b> sudah pernah tersimpan.</p>
						<div class="p-3 bg-amber-50 border-2 border-[#0D0D0D] rounded-xl text-xs font-mono">
							<b>Data Tersimpan Sebelumnya:</b><br/>
							🟢 Hadir: ${existingSession.summary?.hadir ?? 0} &nbsp;|&nbsp;
							🟡 Sakit: ${existingSession.summary?.sakit ?? 0} &nbsp;|&nbsp;
							🔵 Izin: ${existingSession.summary?.izin ?? 0} &nbsp;|&nbsp;
							🔴 Alfa: ${existingSession.summary?.alfa ?? 0}
						</div>
						<p class="font-bold text-[#E8451A] mt-2">Apakah Anda ingin MENIMPA data jam yang sudah ada tersebut, atau BATAL dan melihat data tersimpan?</p>
					</div>
				`,
				icon: 'warning',
				showCancelButton: true,
				showDenyButton: true,
				confirmButtonText: 'Ya, Timpa Data Lama',
				denyButtonText: 'Batal & Lihat Data Lama',
				cancelButtonText: 'Batal',
				confirmButtonColor: '#E8451A',
				denyButtonColor: '#2F80ED',
				cancelButtonColor: '#6B7280',
			});

			if (alertResult.isDenied) {
				// Pengguna ingin melihat data yang tersimpan
				handlePilihSesi(existingSession);
				return;
			}

			if (!alertResult.isConfirmed) {
				// Pengguna membatalkan
				return;
			}

			// Pengguna mengkonfirmasi untuk menimpa data yang sudah ada
			targetSesiId = existingSession.id;
			setExistingId(targetSesiId);
		}

		setSaving(true);
		swalProcess('Sedang Menyimpan...', 'Mohon tunggu, sedang memverifikasi lokasi & menyimpan data absensi...');

		// Pengecekan Geofencing jika diaktifkan untuk absensi, bukan Admin, dan tidak memiliki dispensasi khusus
		let userCoords = null;
		const isExempted = Boolean(
			currentUserId &&
			Array.isArray(geofenceSettings?.exempted_teachers) &&
			geofenceSettings.exempted_teachers.some((id) => String(id) === String(currentUserId))
		);

		if (geofenceSettings?.enabled && (geofenceSettings.berlaku_untuk || []).includes('absensi') && userRole !== 'Admin' && !isExempted) {
			try {
				if (locationStatus?.checked && locationStatus?.isInside && locationStatus?.userLat) {
					userCoords = { lat: locationStatus.userLat, lng: locationStatus.userLng, accuracy: locationStatus.accuracy };
				} else {
					userCoords = await getPosition();
					const check = isWithinGeofence(userCoords.lat, userCoords.lng, geofenceSettings.lat, geofenceSettings.lng, geofenceSettings.radius, userCoords.accuracy);
					setLocationStatus({ ...check, checked: true, userLat: userCoords.lat, userLng: userCoords.lng, accuracy: userCoords.accuracy });

					if (!check.isInside) {
						await Swal.fire({
							icon: 'error',
							title: 'Di Luar Area Sekolah',
							html: `
								<div class="text-left text-sm space-y-2">
									<p>Sistem mendeteksi posisi Anda saat ini di luar area <b>${geofenceSettings.nama_lokasi || 'Sekolah'}</b>.</p>
									<div class="bg-red-50 p-3 rounded border border-red-200">
										<p class="text-xs text-gray-700">Jarak Anda ke sekolah: <b class="text-red-600 text-sm">${formatDistance(check.distance)}</b></p>
										<p class="text-xs text-gray-500 mt-1">Radius maksimum yang diizinkan: <b>${geofenceSettings.radius} meter</b></p>
										<p class="text-xs text-gray-500 mt-0.5">Akurasi GPS perangkat: ±${Math.round(userCoords.accuracy || 0)} meter</p>
									</div>
									<p class="text-xs text-gray-600 font-medium">Pengisian absensi hanya dapat dilakukan dari lingkungan sekolah.</p>
								</div>
							`,
							confirmButtonColor: '#E8451A',
							confirmButtonText: 'Tutup',
						});
						setSaving(false);
						return;
					}
				}
			} catch (gpsErr) {
				await Swal.fire({
					icon: 'warning',
					title: 'Akses Lokasi Wajib',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Sekolah mewajibkan verifikasi lokasi GPS untuk mengisi absensi siswa.</p>
							<p class="text-xs text-red-600 font-bold">${gpsErr.message || 'Gagal membaca GPS'}</p>
							<p class="text-xs text-gray-600">Pastikan GPS aktif dan izin lokasi telah diberikan di browser perangkat Anda.</p>
						</div>
					`,
					confirmButtonColor: '#E8451A',
					confirmButtonText: 'Mengerti',
				});
				setSaving(false);
				return;
			}
		} else if (isExempted) {
			// Guru memiliki dispensasi GPS: coba catat koordinat jika tersedia secara pasif tanpa memblokir jika gagal
			try {
				if (locationStatus?.userLat) {
					userCoords = { lat: locationStatus.userLat, lng: locationStatus.userLng, accuracy: locationStatus.accuracy };
				} else {
					userCoords = await getPosition();
				}
			} catch {
				// Abaikan jika GPS gagal atau sensor bermasalah
			}
		}

		const dataToSave = siswaKelasIni.map((s) => ({
			siswa_id: s.id,
			status: absensi[s.id]?.status || 'Hadir',
			keterangan: absensi[s.id]?.keterangan || '',
		}));

		const payload = {
			id: targetSesiId,
			tanggal,
			kelas: selectedKelas,
			mapel: selectedMapel,
			jam_ke: currentJamKe,
			data: dataToSave,
			tahun_ajar: tahunAjarAktif,
			semester: semesterAktif,
			user_lat: userCoords?.lat,
			user_lng: userCoords?.lng,
			user_accuracy: userCoords?.accuracy,
			client_time: getTimeWIB(new Date()),
		};

		try {
			const res = await fetch('/api/absensi-mapel', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});

			if (res.ok) {
				const responseData = await res.json();
				
				// Bersihkan draft lokal karena sudah tersimpan di server
				const draftKey = `draft_absensi_${selectedKelas}_${selectedMapel}_${tanggal}_${currentJamKe}`;
				if (typeof window !== 'undefined') localStorage.removeItem(draftKey);

				// Pindah ke mode Rekap
				setMode('rekap');
				if (responseData.id) setExistingId(responseData.id);

				// Refresh daftar sesi hari ini agar badge & list langsung terupdate
				await fetchSesiHariIni();
				fetchTodayAbsensiAllSessions();

				await Swal.fire({
					icon: 'success',
					title: 'Berhasil!',
					text: 'Data absensi mapel tersimpan.',
					timer: 2000,
					showConfirmButton: false,
					timerProgressBar: true,
				});
			} else {
				const errJson = await res.json().catch(() => ({}));
				throw new Error(errJson.error || 'Gagal menyimpan');
			}
		} catch (error) {
			console.error(error);
			Swal.fire('Gagal Menyimpan', error.message || 'Gagal menyimpan data', 'error');
		} finally {
			setSaving(false);
		}
	};

	const handleHapus = async () => {
		const result = await Swal.fire({
			title: 'Hapus Absensi?',
			text: `Yakin ingin menghapus data absensi ${selectedMapel} kelas ${selectedKelas} jam ke-${jamKe}?`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#EF4444',
			cancelButtonColor: '#6B7280',
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			preConfirm: async () => {
				try {
					const params = new URLSearchParams({
						kelas: selectedKelas,
						mapel: selectedMapel,
						tanggal: tanggal,
						jam_ke: jamKe,
					});
					const res = await fetch(`/api/absensi-mapel?${params.toString()}`, {
						method: 'DELETE',
					});

					if (!res.ok) {
						const errJson = await res.json().catch(() => ({}));
						throw new Error(errJson.error || 'Gagal menghapus data');
					}
					return true;
				} catch (err) {
					Swal.showValidationMessage(err.message || 'Gagal menghapus data absensi');
					return false;
				}
			},
		});

		if (result.isConfirmed) {
			// Reset data
			const init = {};
			siswaKelasIni.forEach((s) => {
				init[s.id] = { status: statusList[0]?.label || 'Hadir', keterangan: '' };
			});
			setAbsensi(init);
			setExistingId(null);
			setMode('input');
			// Refresh riwayat sesi hari ini
			await fetchSesiHariIni();
			fetchTodayAbsensiAllSessions();

			await Swal.fire({
				icon: 'success',
				title: 'Terhapus!',
				text: 'Data absensi telah dihapus.',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	const handleExportPDF = async () => {
		if (siswaKelasIni.length === 0) {
			Swal.fire('Info', 'Tidak ada data siswa untuk dicetak ke PDF', 'info');
			return;
		}

		try {
			const prof = await fetchSchoolProfile().catch(() => DEFAULT_PROFIL_SEKOLAH);
			const doc = new jsPDF({ orientation: 'portrait' });
			const endKop = drawKopSuratPDF(doc, prof);

			doc.setFont('helvetica', 'bold');
			doc.setFontSize(12);
			doc.setTextColor(15, 23, 42);
			doc.text(
				'PRESENSI KEHADIRAN SISWA PER KBM',
				doc.internal.pageSize.getWidth() / 2,
				endKop + 4,
				{ align: 'center' }
			);

			const matchingSesi = (sesiHariIni || []).find((s) => String(s.jam_ke).trim() === String(jamKe).trim());
			const jamWaktuStr = matchingSesi?.created_at ? `   •   Waktu: ${getTimeWIB(matchingSesi.created_at)} WIB` : '';

			doc.setFont('helvetica', 'normal');
			doc.setFontSize(8.5);
			doc.setTextColor(71, 85, 105);
			doc.text(
				`Kelas: ${selectedKelas}   •   Mapel: ${selectedMapel}   •   Tanggal: ${tanggal} (Jam ke-${jamKe || '-'})${jamWaktuStr}`,
				doc.internal.pageSize.getWidth() / 2,
				endKop + 9,
				{ align: 'center' }
			);

			let h = 0, s = 0, i = 0, a = 0;
			const tableBody = siswaKelasIni.map((siswa, idx) => {
				const statusRaw = absensi[siswa.id]?.status || absensi[siswa.id] || 'Hadir';
				const statusClean = normStatus(statusRaw);
				if (statusClean === 'hadir') h++;
				else if (statusClean === 'sakit') s++;
				else if (statusClean === 'izin') i++;
				else if (statusClean === 'alfa') a++;

				return [
					idx + 1,
					siswa.nis || siswa.nisn || '-',
					siswa.nama_lengkap,
					siswa.jenis_kelamin || '-',
					statusClean.toUpperCase(),
					absensi[siswa.id]?.keterangan || '-',
				];
			});

			tableBody.push([
				{
					content: `RINGKASAN: Hadir: ${h}  |  Sakit: ${s}  |  Izin: ${i}  |  Alfa: ${a} (Total: ${siswaKelasIni.length} Siswa)`,
					colSpan: 6,
					styles: { halign: 'center', fontStyle: 'bold', fillColor: [248, 247, 240] },
				},
			]);

			autoTable(doc, {
				startY: endKop + 13,
				head: [
					[
						{ content: 'No', styles: { halign: 'center' } },
						{ content: 'NIS / NISN', styles: { halign: 'center' } },
						{ content: 'Nama Siswa', styles: { halign: 'left' } },
						{ content: 'L/P', styles: { halign: 'center' } },
						{ content: 'Status Presensi', styles: { halign: 'center' } },
						{ content: 'Keterangan', styles: { halign: 'left' } },
					],
				],
				body: tableBody,
				theme: 'grid',
				headStyles: {
					fillColor: [245, 197, 24],
					textColor: [0, 0, 0],
					fontStyle: 'bold',
					fontSize: 8,
				},
				bodyStyles: {
					fontSize: 8,
					textColor: [15, 23, 42],
				},
				columnStyles: {
					0: { halign: 'center', cellWidth: 10 },
					1: { halign: 'center', cellWidth: 26 },
					2: { cellWidth: 45 },
					3: { halign: 'center', cellWidth: 14 },
					4: { halign: 'center', cellWidth: 30, fontStyle: 'bold' },
					5: { cellWidth: 'auto' },
				},
			});

			const finalY = (doc.lastAutoTable?.finalY || endKop + 60) + 8;
			const pageWidth = doc.internal.pageSize.getWidth();
			const pageHeight = doc.internal.pageSize.getHeight();

			let signY = finalY;
			if (signY + 36 > pageHeight) {
				doc.addPage();
				signY = 20;
			}

			const todayFormatted = new Intl.DateTimeFormat('id-ID', {
				day: 'numeric',
				month: 'long',
				year: 'numeric',
			}).format(new Date());

			doc.setFontSize(8.5);
			doc.setFont('helvetica', 'normal');
			doc.setTextColor(0, 0, 0);

			doc.text(`Batang Cenaku, ${todayFormatted}`, pageWidth - 70, signY);
			doc.text('Guru Pengampu Mapel,', pageWidth - 70, signY + 4.5);
			doc.setFont('helvetica', 'bold');
			doc.text('( .......................................... )', pageWidth - 70, signY + 24);

			doc.save(`Presensi_${selectedKelas}_${selectedMapel}_${tanggal}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '_'));
		} catch (err) {
			console.error('Gagal cetak PDF presensi mapel:', err);
			Swal.fire('Gagal', 'Terjadi kesalahan saat mencetak PDF: ' + err.message, 'error');
		}
	};

	const todayDateStr = getTodayDateString();
	const jadwalHariIni = useMemo(() => getJadwalHariIni(userJadwalList, todayDateStr), [userJadwalList, todayDateStr]);
	const allMergedJadwal = useMemo(() => getAllMergedJadwal(userJadwalList), [userJadwalList]);

	const kelasOptions = useMemo(() => {
		if (!selectedKelas) return kelasList;
		const exists = kelasList.some((k) => String(k.kelas || k.nama_kelas).trim() === String(selectedKelas).trim());
		return exists ? kelasList : [{ id: `jadwal-${selectedKelas}`, kelas: selectedKelas, nama_kelas: selectedKelas }, ...kelasList];
	}, [kelasList, selectedKelas]);

	const mapelOptions = useMemo(() => {
		if (!selectedMapel) return mapelList;
		const exists = mapelList.some((m) => String(m.mapel || m.nama_mapel).trim() === String(selectedMapel).trim());
		return exists ? mapelList : [{ id: `jadwal-${selectedMapel}`, mapel: selectedMapel, nama_mapel: selectedMapel }, ...mapelList];
	}, [mapelList, selectedMapel]);

	const fetchTodayAbsensiAllSessions = useCallback(async () => {
		if (isAcademicLoading || !currentUserId || userRole === 'Kepala Sekolah') return;
		try {
			const res = await fetch(
				`/api/absensi-mapel?cross_check=true&tanggal=${encodeURIComponent(getTodayDateString())}&${buildPeriodeQuery()}`,
				{ credentials: 'include', cache: 'no-store' }
			);
			if (res.ok) {
				const data = await res.json();
				if (Array.isArray(data)) setTodayAbsensiAllSessions(data);
			}
		} catch {
			// Abaikan jika gagal refresh pasif
		}
	}, [isAcademicLoading, currentUserId, userRole, buildPeriodeQuery]);

	const saveHideAutoJadwalPref = (dontShowAgain) => {
		const isHidden = Boolean(dontShowAgain);
		setHideAutoJadwalPopup(isHidden);
		if (typeof window !== 'undefined' && currentUserId) {
			const hideKey = `hide_auto_jadwal_popup_absensi_${currentUserId}`;
			if (isHidden) {
				localStorage.setItem(hideKey, '1');
			} else {
				localStorage.removeItem(hideKey);
			}
		}
	};

	const handleSelectJadwal = (jadwalItem, _existingMatch = null, dontShowAgain = false) => {
		saveHideAutoJadwalPref(dontShowAgain);
		setIsJadwalPopupOpen(false);
		const todayNow = getTodayDateString();
		const resolvedKelas = matchOptionCaseInsensitive(kelasList, jadwalItem.kelas, ['kelas', 'nama_kelas']) || jadwalItem.kelas || '';
		const resolvedMapel = matchOptionCaseInsensitive(mapelList, jadwalItem.mapel, ['mapel', 'nama_mapel']) || jadwalItem.mapel || '';
		const resolvedJam = normalizeJamKe(jadwalItem.jam_ke) || jadwalItem.jam_ke || '';
		const isTodaySchedule = isSameHari(jadwalItem.hari, getDayNameID(todayNow));

		setSelectedKelas(resolvedKelas);
		setSelectedMapel(resolvedMapel);
		if (isTodaySchedule) {
			setTanggal(todayNow);
		}
		setExistingId(null);
		setMode('input');
		setPreviousAbsensiBeforeSurat(null);
		setJamKe(resolvedJam);
	};

	const goToRiwayat = () => {
		const kelasObj = kelasList.find(k => k.kelas === selectedKelas || k.nama_kelas === selectedKelas);
		if (kelasObj && kelasObj.id) {
			router.push(`/kelas/${kelasObj.id}/riwayat-absensi-mapel`);
		} else {
			Swal.fire('Info', 'Gagal menemukan ID Kelas untuk melihat riwayat', 'info');
		}
	};

	if (loading) {
		return <Loader />;
	}

	return (
		<div className='min-h-[100dvh] bg-[var(--background)] theme-calm-nordic pb-40 md:pb-28 font-sans'>
			{/* --- Header & Filters --- */}
			<header className='bg-white border-b-[3px] border-[#18181B]'>
				<div className='max-w-5xl mx-auto px-4 py-4 sm:py-5 flex flex-col gap-4'>
					{/* Top Bar: Back + Title + Period + Rekap */}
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
										Absensi Mapel
									</h1>
									<AcademicPeriodChip align='left' />
								</div>
								<div className='flex flex-wrap items-center gap-1.5 mt-1.5'>
									{mode === 'rekap' ? (
										<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#6C91BF] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
											Data Tersimpan (Rekap)
										</span>
									) : mode === 'edit' ? (
										<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#F2CC8F] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
											Mode Edit
										</span>
									) : (
										<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#52B788] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
											Input Baru
										</span>
									)}

									{geofenceSettings?.enabled && (geofenceSettings.berlaku_untuk || []).includes('absensi') && (
										currentUserId && Array.isArray(geofenceSettings?.exempted_teachers) && geofenceSettings.exempted_teachers.some((id) => String(id) === String(currentUserId)) ? (
											<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#EDEAE2] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] inline-flex items-center gap-1'>
												<ShieldCheck className='w-3 h-3 text-[#2D7A58]' strokeWidth={2.5} />
												<span>Dispensasi GPS</span>
											</span>
										) : (
											<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#52B788]/25 text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] inline-flex items-center gap-1'>
												<MapPin className='w-3 h-3 text-[#2D7A58]' strokeWidth={2.5} />
												<span>Geofence ({geofenceSettings.radius}m)</span>
											</span>
										)
									)}
								</div>
							</div>
						</div>

						<div className='flex flex-wrap items-center gap-2 shrink-0'>
							{userRole !== 'Kepala Sekolah' && allMergedJadwal.length > 0 && (
								<button
									type='button'
									onClick={() => {
										fetchTodayAbsensiAllSessions();
										setIsJadwalPopupOpen(true);
									}}
									className='inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs sm:text-sm font-black cursor-pointer shrink-0'>
									<Clock className='w-4 h-4 shrink-0' strokeWidth={2.5} />
									<span>Pilih Jadwal{jadwalHariIni.length > 0 ? ` (${jadwalHariIni.length})` : ''}</span>
								</button>
							)}
							<button
								type='button'
								onClick={() => router.push('/laporan')}
								className='inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] bg-[#F2CC8F] hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs sm:text-sm font-black cursor-pointer shrink-0'>
								<Calendar className='w-4 h-4 shrink-0' strokeWidth={2.5} />
								<span>Rekap Bulanan</span>
							</button>
						</div>
					</div>

					{/* Geofence Status Card Banner */}
					<GeofenceStatusCard
						geofenceSettings={geofenceSettings}
						moduleName='absensi'
						userRole={userRole}
						isExempted={Boolean(currentUserId && Array.isArray(geofenceSettings?.exempted_teachers) && geofenceSettings.exempted_teachers.some((id) => String(id) === String(currentUserId)))}
						locationStatus={locationStatus}
						setLocationStatus={setLocationStatus}
					/>

					{/* Filter Grid dengan Label Jelas */}
					<div className='grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#F6F4EF] border-2 border-[#18181B] rounded-2xl p-3 sm:p-3.5 shadow-[3px_3px_0px_0px_#18181B]'>
						{/* Kelas */}
						<div>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
								Kelas
							</label>
							<div className='relative'>
								<select
									value={selectedKelas}
									onChange={(e) => setSelectedKelas(e.target.value)}
									disabled={mode === 'edit'}
									className='neo-input !h-11 !py-2 !pr-9 appearance-none bg-white text-base sm:text-sm font-bold cursor-pointer disabled:bg-[#EDEAE2] disabled:cursor-not-allowed'>
									{kelasOptions.map((k) => (
										<option
											key={k.id}
											value={k.kelas || k.nama_kelas}>
											{k.kelas || k.nama_kelas}
										</option>
									))}
								</select>
								<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
							</div>
						</div>

						{/* Mapel */}
						<div>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
								Mata Pelajaran
							</label>
							<div className='relative'>
								<select
									value={selectedMapel}
									onChange={(e) => setSelectedMapel(e.target.value)}
									disabled={mode === 'edit'}
									className='neo-input !h-11 !py-2 !pr-9 appearance-none bg-white text-base sm:text-sm font-bold cursor-pointer disabled:bg-[#EDEAE2] disabled:cursor-not-allowed'>
									{mapelOptions.map((m) => (
										<option
											key={m.id}
											value={m.mapel || m.nama_mapel}>
											{m.mapel || m.nama_mapel}
										</option>
									))}
								</select>
								<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
							</div>
						</div>

						{/* Tanggal */}
						<div>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
								Tanggal
							</label>
							<input
								type='date'
								value={tanggal}
								onChange={(e) => setTanggal(e.target.value)}
								disabled={mode === 'edit'}
								className='neo-input !h-11 !py-2 bg-white text-base sm:text-sm font-bold disabled:bg-[#EDEAE2] disabled:cursor-not-allowed'
							/>
						</div>

						{/* Jam Ke */}
						<div>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
								Jam Ke { !jamKe && <span className='text-[#B44A2D]'>*</span> }
							</label>
							<input
								type='text'
								placeholder='Mis: 1-2'
								value={jamKe}
								onChange={(e) => setJamKe(e.target.value)}
								onBlur={() => setJamKe((prev) => normalizeJamKe(prev))}
								disabled={mode === 'edit'}
								className={`neo-input !h-11 !py-2 text-center w-full text-base sm:text-sm font-bold disabled:bg-[#EDEAE2] disabled:cursor-not-allowed ${
									!jamKe ? '!border-[#E07A5F] bg-[#FBEAE4]' : 'bg-white'
								}`}
							/>
						</div>
					</div>

					{/* Banner Surat Izin Pos Keamanan */}
					{suratKeamananHariIni.length > 0 && (
						<div className='p-3.5 bg-[#EDEAE2] border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] space-y-2.5'>
							<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b-2 border-[#18181B]/15'>
								<div className='flex items-center gap-2.5'>
									<div className='w-9 h-9 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] flex items-center justify-center text-[#18181B] shrink-0'>
										<ShieldCheck className='w-5 h-5' strokeWidth={2.5} />
									</div>
									<div>
										<h4 className='font-black text-xs uppercase text-[#18181B] tracking-tight flex items-center gap-1.5 flex-wrap'>
											<span>Surat Izin Pos Keamanan</span>
											<span className='bg-[#E07A5F] text-[#18181B] px-1.5 py-0.5 rounded-md border border-[#18181B] text-[10px]'>
												{suratKeamananHariIni.length} Siswa
											</span>
										</h4>
										<p className='text-[11px] font-bold text-[#18181B]/75'>
											Diterbitkan di pos gerbang untuk <b>{selectedKelas}</b> pada tanggal ini.
										</p>
									</div>
								</div>
								{mode !== 'rekap' && userRole !== 'Kepala Sekolah' && (
									<div className='flex items-center gap-2 flex-wrap shrink-0'>
										<button
											type='button'
											onClick={handleTerapkanSuratKeamanan}
											className='px-3 py-1.5 min-h-[36px] bg-[#52B788] hover:bg-[#3fa374] text-[#18181B] rounded-xl border-2 border-[#18181B] text-[11px] font-black uppercase shadow-[2px_2px_0px_0px_#18181B] transition-all shrink-0 inline-flex items-center gap-1.5 cursor-pointer'
											title='Terapkan seluruh surat izin pos keamanan ke form absensi'>
											<Zap className='w-3.5 h-3.5' strokeWidth={2.5} />
											<span>Terapkan ke Form</span>
										</button>
										{isAnyLetterApplied && (
											<button
												type='button'
												onClick={handleBatalTerapkanSuratKeamanan}
												className='px-3 py-1.5 min-h-[36px] bg-white hover:bg-[#FBEAE4] text-[#B44A2D] rounded-xl border-2 border-[#18181B] text-[11px] font-black uppercase shadow-[2px_2px_0px_0px_#18181B] transition-all shrink-0 inline-flex items-center gap-1.5 cursor-pointer'
												title='Batalkan penerapan seluruh surat izin satpam dan kembalikan ke Hadir'>
												<RotateCcw className='w-3.5 h-3.5' strokeWidth={2.5} />
												<span>Batal Terapkan</span>
											</button>
										)}
									</div>
								)}
							</div>

							<div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5'>
								{suratKeamananHariIni.map((surat) => {
									const isMatchingThisJam = isLetterMatchingJam(surat, jamKe);
									return (
										<div
											key={surat.id}
											className={`bg-white p-3 rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] text-xs space-y-1 transition-all ${
												isMatchingThisJam ? 'ring-2 ring-[#52B788]' : ''
											}`}>
											<div className='flex items-center justify-between gap-1'>
												<span className='font-black text-[#18181B] line-clamp-1'>{surat.nama_siswa}</span>
												<span className='px-1.5 py-0.5 rounded-md text-[10px] font-black uppercase bg-[#F2CC8F] border border-[#18181B] shrink-0'>
													{surat.status_absensi || 'Izin'}
												</span>
											</div>
											<p className='text-[11px] text-[#18181B]/80 font-bold'>
												<span>
													{surat.tipe_surat === 'terlambat' ? 'Terlambat' : surat.tipe_surat === 'izin_keluar' ? 'Keluar' : surat.tipe_surat === 'pulang_cepat' ? 'Pulang Cepat' : surat.tipe_surat === 'izin_uks' ? 'Di UKS' : 'Titip Izin'}:
												</span>{' '}
												<span className='font-medium italic'>{surat.alasan}</span>
											</p>
											<div className='flex items-center justify-between text-[10px] text-[#18181B]/65 font-mono pt-1 border-t border-[#18181B]/10'>
												<span>{surat.berlaku_seharian ? (surat.tanggal_selesai && surat.tanggal_selesai !== surat.tanggal ? `s/d ${surat.tanggal_selesai}` : 'Seharian') : `Jam ${surat.jam_ke_mulai || '1'}-${surat.jam_ke_selesai || '1'}`}</span>
												{isMatchingThisJam ? (
													<span className='text-[#2D7A58] font-sans font-black'>Cocok Jam Ini</span>
												) : (
													<span>{surat.nomor_surat}</span>
												)}
											</div>
										</div>
									);
								})}
							</div>
						</div>
					)}

					{/* Indikator Jam Tersimpan & Konflik Tumpang Tindih */}
					{jamKe && currentJamConflict?.isOtherMapel && (
						<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FBEAE4] border-2 border-[#E07A5F] rounded-xl text-xs font-bold text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
							<div className='flex items-center gap-2'>
								<Ban className='w-4 h-4 text-[#B44A2D] shrink-0' strokeWidth={2.5} />
								<span>
									<b className='text-[#B44A2D]'>Bentrok Jam Pelajaran:</b> Jam ke-<b>{jamKe}</b> bertabrakan dengan mapel <b>{currentJamConflict.session.mapel}</b> ({currentJamConflict.session.nama_guru || currentJamConflict.session.users?.nama_lengkap || 'Guru lain'}) pada <b>Jam {currentJamConflict.session.jam_ke}</b>{currentJamConflict.conflicts?.length > 0 ? ` (Jam ke-${currentJamConflict.conflicts.join(', ')})` : ''}.
								</span>
							</div>
						</div>
					)}

					{jamKe && !currentJamConflict?.isOtherMapel && currentJamConflict?.overlapType === 'overlap' && (
						<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FBEAE4] border-2 border-[#E07A5F] rounded-xl text-xs font-bold text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
							<div className='flex items-center gap-2'>
								<AlertTriangle className='w-4 h-4 text-[#B44A2D] shrink-0' strokeWidth={2.5} />
								<span>
									<b className='text-[#B44A2D]'>Konflik Jam:</b> Jam ke-<b>{jamKe}</b> bertabrakan dengan sesi <b>Jam {currentJamConflict.session.jam_ke}</b> (Jam ke-{currentJamConflict.conflicts.join(', ')}).
								</span>
							</div>
							<button
								type='button'
								onClick={() => handlePilihSesi(currentJamConflict.session)}
								className='px-3 py-1.5 bg-white border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] rounded-lg text-[11px] font-black uppercase text-[#18181B] hover:bg-[#F2CC8F] transition-all shrink-0 cursor-pointer text-center'>
								Buka Sesi Jam {currentJamConflict.session.jam_ke} →
							</button>
						</div>
					)}

					{jamKe && !currentJamConflict?.isOtherMapel && currentJamConflict?.overlapType === 'exact' && (
						<div className='flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#52B788]/20 border-2 border-[#18181B] rounded-xl text-xs font-bold text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
							<div className='flex items-center gap-2'>
								<CheckCircle2 className='w-4 h-4 text-[#2D7A58] shrink-0' strokeWidth={2.5} />
								<span>Sesi <b>Jam {jamKe}</b> sudah pernah tersimpan pada tanggal ini.</span>
							</div>
							<span className='text-[10px] uppercase font-black px-2 py-0.5 rounded-md bg-[#52B788] text-[#18181B] border border-[#18181B] shrink-0'>
								Tersimpan
							</span>
						</div>
					)}
				</div>
			</header>

			{/* Archive Banner */}
			<ArchiveBanner />
			{userRole === 'Kepala Sekolah' && (
				<div className='max-w-5xl mx-auto px-4 mt-4'>
					<div className='bg-[#6C91BF] text-[#18181B] p-4 border-[3px] border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-center gap-3'>
							<div className='w-10 h-10 bg-white border-2 border-[#18181B] rounded-xl flex items-center justify-center shrink-0'>
								<GraduationCap className='w-5 h-5 text-[#18181B]' strokeWidth={2.5} />
							</div>
							<div>
								<div className='font-black text-sm uppercase tracking-wider'>Mode Supervisi Presensi Siswa</div>
								<div className='text-xs font-bold opacity-85'>Menampilkan rekapitulasi kehadiran mata pelajaran seluruh kelas (Hanya Lihat).</div>
							</div>
						</div>
						<span className='bg-white text-[#18181B] px-3 py-1 rounded-lg text-xs font-black uppercase border-2 border-[#18181B] w-fit'>
							Read Only
						</span>
					</div>
				</div>
			)}

			{/* --- PANEL RIWAYAT SESI HARI INI / TANGGAL INI --- */}
			<div className='max-w-5xl mx-auto px-4 mt-4'>
				<div className='bg-white border-2 border-[#18181B] rounded-2xl p-4 shadow-[4px_4px_0px_0px_#18181B]'>
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b-2 border-[#18181B]/15'>
						<div className='flex items-center flex-wrap gap-2'>
							<div className='w-7 h-7 rounded-lg bg-[#F2CC8F] border-2 border-[#18181B] flex items-center justify-center shrink-0'>
								<Clock className='w-4 h-4 text-[#18181B]' strokeWidth={2.5} />
							</div>
							<h3 className='font-black text-sm uppercase text-[#18181B]'>
								Riwayat Sesi ({new Date(tanggal + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })})
							</h3>
							<span className='text-xs font-extrabold px-2.5 py-0.5 rounded-lg border-2 border-[#18181B] bg-[#F6F4EF] text-[#18181B]'>
								{selectedKelas} • {selectedMapel}
							</span>
						</div>
						<div className='flex items-center gap-2.5 flex-wrap'>
							{sesiHariIni.length > 0 ? (
								<span className='text-xs font-black uppercase tracking-wider bg-[#52B788] text-[#18181B] px-2.5 py-1 rounded-lg border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
									{sesiHariIni.length} Sesi Terdata
								</span>
							) : (
								<span className='text-xs font-bold bg-[#EDEAE2] text-[#18181B] px-2.5 py-1 rounded-lg border border-[#18181B]'>
									0 Sesi Terdata
								</span>
							)}
							<button
								type='button'
								onClick={goToRiwayat}
								className='text-xs font-extrabold text-[#18181B] hover:text-[#6C91BF] hover:underline inline-flex items-center gap-1 transition-colors cursor-pointer'>
								<span>Riwayat Lengkap</span>
								<ArrowUpRight className='w-3.5 h-3.5' strokeWidth={2.5} />
							</button>
						</div>
					</div>

					{/* Isi Sesi Hari Ini */}
					{loadingSesiHariIni ? (
						<div className='py-4 text-center text-xs font-bold text-[#18181B]/60 animate-pulse'>
							Memeriksa sesi absensi tersimpan...
						</div>
					) : sesiHariIni.length > 0 ? (
						<div className='mt-3 space-y-2.5'>
							<p className='text-xs font-bold text-[#18181B]/75'>
								Sesi yang sudah diinput pada tanggal ini (klik untuk melihat atau mengedit):
							</p>
							<div className='flex flex-wrap items-center gap-2.5'>
								{sesiHariIni.map((sesi) => {
									const isCurrent = jamKe === sesi.jam_ke;
									return (
										<button
											key={sesi.id}
											type='button'
											onClick={() => handlePilihSesi(sesi)}
											className={`flex items-center flex-wrap gap-2 px-3.5 py-2 min-h-[40px] rounded-xl border-2 border-[#18181B] text-xs font-bold transition-all cursor-pointer ${
												isCurrent
													? 'bg-[#6C91BF] text-[#18181B] shadow-none translate-x-[1px] translate-y-[1px]'
													: 'bg-[#F6F4EF] hover:bg-[#F2CC8F] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] hover:-translate-y-0.5'
											}`}>
											<span className='font-black inline-flex items-center gap-1'>
												<Clock className='w-3.5 h-3.5' strokeWidth={2.5} />
												Jam {sesi.jam_ke}
											</span>
											{sesi.created_at && (
												<span className='text-[10px] font-mono text-[#18181B] bg-[#F2CC8F] px-1.5 py-0.5 rounded border border-[#18181B] font-bold'>
													{getTimeWIB(sesi.created_at)} WIB
												</span>
											)}
											<span className='px-1.5 py-0.5 rounded bg-white text-[#18181B] border border-[#18181B] text-[10px] font-mono font-bold'>
												H:{sesi.summary?.hadir ?? 0} S:{sesi.summary?.sakit ?? 0} I:{sesi.summary?.izin ?? 0} A:{sesi.summary?.alfa ?? 0}
											</span>
											{isCurrent && (
												<span className='text-[10px] font-black uppercase tracking-wider bg-white text-[#18181B] border border-[#18181B] px-1.5 py-0.5 rounded'>
													Aktif
												</span>
											)}
										</button>
									);
								})}

								{/* Tombol Input Sesi Baru */}
								{(jamKe || mode === 'rekap') && (
									<button
										type='button'
										onClick={handleTambahSesiBaru}
										className='inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border-2 border-dashed border-[#18181B] bg-white hover:bg-[#52B788] text-xs font-black text-[#18181B] transition-all shadow-[2px_2px_0px_0px_#18181B] cursor-pointer'>
										<Plus className='w-3.5 h-3.5' strokeWidth={2.5} />
										<span>Input Jam Baru</span>
									</button>
								)}
							</div>
						</div>
					) : (
						<div className='mt-3 flex items-center justify-between flex-wrap gap-2 text-xs font-bold text-[#18181B]/80 bg-[#F6F4EF] p-3 rounded-xl border-2 border-dashed border-[#18181B]/35'>
							<span className='flex items-center gap-2'>
								<Info className='w-4 h-4 text-[#6C91BF] shrink-0' strokeWidth={2.5} />
								<span>Belum ada absensi <b>{selectedMapel}</b> untuk kelas <b>{selectedKelas}</b> pada tanggal ini. Siap untuk input baru.</span>
							</span>
							<span className='text-[11px] text-[#18181B]/70 font-medium'>
								Isi kolom <b>Jam Ke (mis: 1-2)</b> sebelum menyimpan absensi.
							</span>
						</div>
					)}
				</div>
			</div>

			{/* --- MAIN CONTENT --- */}
			<div className='max-w-5xl mx-auto px-4 py-5 sm:py-6'>
				{/* 1. STATE KOSONG */}
				{siswaKelasIni.length === 0 ? (
					<div className='flex flex-col items-center justify-center py-16 text-center'>
						<div className='w-16 h-16 bg-[#F2CC8F] border-[3px] border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] flex items-center justify-center mb-4'>
							<GraduationCap className='w-8 h-8 text-[#18181B]' strokeWidth={2.5} />
						</div>
						<p className='text-[#18181B] font-black text-lg border-2 border-[#18181B] px-6 py-3 rounded-xl bg-white shadow-[4px_4px_0px_0px_#18181B]'>
							Tidak ada siswa di kelas ini
						</p>
					</div>
				) : (
					<>
						{/* Search & Live Summary Toolbar */}
						<div className='mb-5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white p-3 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B]'>
							<div className='relative flex-1'>
								<div className='absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#18181B]/60'>
									<Search className='w-4 h-4' strokeWidth={2.5} />
								</div>
								<input
									type='text'
									placeholder='Cari nama atau NIS siswa...'
									value={searchQuery}
									onChange={(e) => setSearchQuery(e.target.value)}
									className='w-full pl-9 pr-9 py-2 bg-transparent text-[#18181B] font-bold text-base sm:text-sm outline-none placeholder:text-gray-400'
								/>
								{searchQuery && (
									<button
										type='button'
										onClick={() => setSearchQuery('')}
										className='absolute inset-y-0 right-0 pr-3 flex items-center text-[#18181B]/60 hover:text-[#18181B] cursor-pointer'
										aria-label='Hapus pencarian'
										title='Hapus pencarian'>
										<X className='w-4 h-4' strokeWidth={2.5} />
									</button>
								)}
							</div>

							{/* Live Count Summary Pills */}
							<div className='flex flex-wrap items-center justify-between md:justify-end gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-[#18181B]/10'>
								<div className='flex items-center gap-1.5 font-mono text-xs font-black'>
									<span className='px-2 py-1 rounded-lg bg-[#52B788] text-[#18181B] border border-[#18181B]'>H:{liveSummary.h}</span>
									<span className='px-2 py-1 rounded-lg bg-[#F2CC8F] text-[#18181B] border border-[#18181B]'>S:{liveSummary.s}</span>
									<span className='px-2 py-1 rounded-lg bg-[#6C91BF] text-[#18181B] border border-[#18181B]'>I:{liveSummary.i}</span>
									<span className='px-2 py-1 rounded-lg bg-[#E07A5F] text-[#18181B] border border-[#18181B]'>A:{liveSummary.a}</span>
								</div>
								<div className='text-xs font-extrabold text-[#18181B] bg-[#F6F4EF] border-2 border-[#18181B] px-3 py-1 rounded-xl shrink-0'>
									{searchQuery.trim() ? (
										<span>{filteredSiswa.length}/{siswaKelasIni.length} Siswa</span>
									) : (
										<span>Total: {siswaKelasIni.length}</span>
									)}
								</div>
							</div>
						</div>

						{filteredSiswa.length === 0 ? (
							<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] p-8 text-center my-4'>
								<div className='w-12 h-12 mx-auto mb-3 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] flex items-center justify-center'>
									<Search className='w-6 h-6 text-[#18181B]' strokeWidth={2.5} />
								</div>
								<p className='font-bold text-[#18181B] text-base'>Tidak ada siswa yang cocok dengan &quot;{searchQuery}&quot;</p>
								<button
									type='button'
									onClick={() => setSearchQuery('')}
									className='mt-3 inline-flex items-center px-4 py-2 bg-[#F2CC8F] hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] text-xs font-black cursor-pointer'>
									Reset Pencarian
								</button>
							</div>
						) : mode === 'rekap' ? (
							/* 2. MODE REKAPITULASI (Tabel Read Only) */
							<div className='bg-white border-[3px] border-[#18181B] rounded-2xl shadow-[6px_6px_0px_0px_#18181B] overflow-hidden'>
								<div className='px-4 sm:px-6 py-4 sm:py-5 border-b-[3px] border-[#18181B] flex flex-col sm:flex-row justify-between sm:items-center items-start gap-4 bg-[#F2CC8F]'>
									<div>
										<h2 className='font-black text-[#18181B] text-lg sm:text-xl uppercase tracking-tight'>Rekapitulasi Kehadiran</h2>
										<p className='text-xs sm:text-sm font-bold text-[#18181B]/85 flex items-center gap-2 flex-wrap mt-0.5'>
											<span>{selectedKelas} • {selectedMapel} • Jam ke-{jamKe}</span>
											{(() => {
												const matchingSesi = (sesiHariIni || []).find((s) => String(s.jam_ke).trim() === String(jamKe).trim());
												if (matchingSesi?.created_at) {
													return (
														<span className='bg-white px-2 py-0.5 rounded-md border-2 border-[#18181B] text-xs font-black inline-flex items-center gap-1 shadow-[2px_2px_0px_0px_#18181B]'>
															<Clock className='w-3 h-3' strokeWidth={2.5} />
															{getTimeWIB(matchingSesi.created_at)} WIB
														</span>
													);
												}
												return null;
											})()}
										</p>
									</div>
									<div className='flex flex-wrap gap-2'>
										<button
											type='button'
											onClick={handleExportPDF}
											className='inline-flex items-center gap-1.5 bg-white text-[#18181B] hover:bg-[#EDEAE2] border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] py-2 px-3 min-h-[40px] rounded-xl font-black text-xs sm:text-sm cursor-pointer transition-all'
											title='Cetak / Unduh presensi KBM ini ke format PDF'>
											<FileText className='w-4 h-4' strokeWidth={2.5} />
											<span>Cetak PDF</span>
										</button>
										{userRole !== 'Kepala Sekolah' && (
											<button
												type='button'
												onClick={handleHapus}
												className='inline-flex items-center gap-1.5 bg-[#E07A5F] text-[#18181B] hover:bg-white border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] py-2 px-3 min-h-[40px] rounded-xl font-black text-xs sm:text-sm cursor-pointer transition-all'>
												<Trash2 className='w-4 h-4' strokeWidth={2.5} />
												<span className='hidden sm:inline'>Hapus</span>
											</button>
										)}
										<button
											type='button'
											onClick={goToRiwayat}
											className='inline-flex items-center gap-1.5 bg-[#6C91BF] text-[#18181B] hover:bg-white border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] py-2 px-3 min-h-[40px] rounded-xl font-black text-xs sm:text-sm cursor-pointer transition-all'>
											<History className='w-4 h-4' strokeWidth={2.5} />
											<span className='hidden sm:inline'>Riwayat</span>
										</button>
										{userRole !== 'Kepala Sekolah' && parseJamPelajaran(jamKe).length > 1 && (
											<button
												type='button'
												onClick={() => setIsSplitModalOpen(true)}
												className='inline-flex items-center gap-1.5 bg-[#EDEAE2] text-[#18181B] hover:bg-white border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] py-2 px-3 min-h-[40px] rounded-xl font-black text-xs sm:text-sm cursor-pointer transition-all'
												title='Pecah sesi multi-jam ini jika ada siswa yang keluar/bolos di tengah jam pelajaran'>
												<Scissors className='w-4 h-4' strokeWidth={2.5} />
												<span className='hidden sm:inline'>Pecah Sesi</span>
											</button>
										)}
										{userRole !== 'Kepala Sekolah' ? (
											<button
												type='button'
												onClick={() => setMode('edit')}
												className='inline-flex items-center gap-1.5 bg-[#52B788] text-[#18181B] hover:bg-white border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] py-2 px-3.5 min-h-[40px] rounded-xl font-black text-xs sm:text-sm cursor-pointer transition-all'>
												<Pencil className='w-4 h-4' strokeWidth={2.5} />
												<span>Edit</span>
											</button>
										) : (
											<span className='bg-white text-[#18181B] inline-flex items-center gap-1.5 border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] py-1.5 px-3 rounded-xl font-black text-xs uppercase'>
												<Eye className='w-3.5 h-3.5' strokeWidth={2.5} />
												<span>Pantau</span>
											</span>
										)}
									</div>
								</div>

								<div className='overflow-x-auto'>
									<table className='w-full'>
										<thead className='bg-[#18181B] text-white text-xs uppercase tracking-wider font-bold border-b-2 border-[#18181B]'>
											<tr>
												<th className='px-4 sm:px-6 py-3.5 text-left w-14 border-r border-white/15'>No</th>
												<th className='px-4 sm:px-6 py-3.5 text-left border-r border-white/15'>Nama Siswa</th>
												<th className='px-4 sm:px-6 py-3.5 text-center w-32 border-r border-white/15'>Status</th>
												<th className='px-4 sm:px-6 py-3.5 text-left w-1/3'>Keterangan</th>
											</tr>
										</thead>
										<tbody className='divide-y-2 divide-[#18181B]/15 bg-white'>
											{filteredSiswa.map((siswa, idx) => {
												const status = absensi[siswa.id]?.status || '-';
												const ket = absensi[siswa.id]?.keterangan || '-';
												return (
													<tr
														key={siswa.id}
														className='hover:bg-[#F6F4EF] transition-colors'>
														<td className='px-4 sm:px-6 py-3.5 font-bold text-[#18181B] font-mono border-r border-[#18181B]/15'>{idx + 1}</td>
														<td className='px-4 sm:px-6 py-3.5 border-r border-[#18181B]/15'>
															<p className='font-bold text-[#18181B] text-sm sm:text-base'>
																{siswa.nama_lengkap}
																{siswa.status !== 'Aktif' && (
																	<span className='ml-2 text-[10px] font-black uppercase tracking-wider text-[#18181B] bg-[#E07A5F] px-2 py-0.5 rounded-md border border-[#18181B]'>
																		{siswa.status}
																	</span>
																)}
															</p>
															<p className='text-xs text-[#18181B]/65 font-mono font-bold mt-0.5'>{siswa.nis}</p>
															{suratKeamananHariIni.some((s) => String(s.siswa_id).trim() === String(siswa.id).trim()) && (
																<span className='inline-flex items-center gap-1 text-[10px] font-black uppercase text-[#18181B] bg-[#F2CC8F] px-1.5 py-0.5 rounded border border-[#18181B] mt-1'>
																	<ShieldCheck className='w-3 h-3' strokeWidth={2.5} />
																	Ada Surat Satpam
																</span>
															)}
														</td>
														<td className='px-4 sm:px-6 py-3.5 text-center border-r border-[#18181B]/15'>{getBadgeRekap(status)}</td>
														<td className='px-4 sm:px-6 py-3.5 text-xs sm:text-sm font-semibold text-[#18181B]'>{ket !== '-' ? ket : <span className='text-gray-400 italic'>Tidak ada keterangan</span>}</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							</div>
						) : (
							/* 3. MODE INPUT / EDIT (Card UI) */
							<div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4'>
								{filteredSiswa.map((siswa, idx) => {
									const currentStatus = absensi[siswa.id]?.status || 'Hadir';
									const siswaLetter = suratKeamananHariIni.find(
										(surat) => String(surat.siswa_id).trim() === String(siswa.id).trim()
									);

									return (
										<div
											key={siswa.id}
											className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] p-4 flex flex-col justify-between gap-3'>
											{/* Card Header: Nomor + Nama + Poin (Tanpa Overlap) */}
											<div className='flex items-start justify-between gap-2.5'>
												<div className='flex items-start gap-2.5 min-w-0'>
													<span className='w-8 h-8 rounded-lg bg-[#F2CC8F] border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] text-xs font-black text-[#18181B] font-mono flex items-center justify-center shrink-0 mt-0.5'>
														{idx + 1}
													</span>
													<div className='min-w-0'>
														<h3 className='font-extrabold text-[#18181B] text-sm sm:text-base leading-snug'>
															{siswa.nama_lengkap}
															{siswa.status !== 'Aktif' && (
																<span className='ml-1.5 inline-flex items-center text-[10px] font-black uppercase tracking-wider text-[#18181B] bg-[#E07A5F] px-1.5 py-0.5 rounded border border-[#18181B] align-middle'>
																	{siswa.status}
																</span>
															)}
														</h3>
														<p className='text-xs text-[#18181B]/65 font-mono font-bold mt-0.5'>{siswa.nis || '-'}</p>
													</div>
												</div>

												{(siswa.poinPositif > 0 || siswa.poinNegatif > 0) && (
													<div className='flex flex-col sm:flex-row gap-1 shrink-0'>
														{siswa.poinPositif > 0 && (
															<span
																className='text-[10px] font-black font-mono text-[#18181B] bg-[#52B788] border border-[#18181B] px-1.5 py-0.5 rounded-md'
																title='Poin Positif'>
																+{siswa.poinPositif}
															</span>
														)}
														{siswa.poinNegatif > 0 && (
															<span
																className='text-[10px] font-black font-mono text-[#18181B] bg-[#E07A5F] border border-[#18181B] px-1.5 py-0.5 rounded-md'
																title='Poin Pelanggaran'>
																-{siswa.poinNegatif}
															</span>
														)}
													</div>
												)}
											</div>

											{/* Indikator Surat Satpam Aktif di Kartu Siswa */}
											{siswaLetter && (
												<div className='flex flex-col gap-1.5 px-3 py-2 rounded-xl bg-[#EDEAE2] border-2 border-[#18181B] text-[#18181B] text-xs font-bold'>
													<div className='flex items-center justify-between gap-1.5 overflow-hidden'>
														<div className='flex items-center gap-1.5 overflow-hidden min-w-0'>
															<ShieldCheck className='w-3.5 h-3.5 shrink-0 text-[#B44A2D]' strokeWidth={2.5} />
															<span className='font-black uppercase text-[10px] truncate'>
																Surat ({siswaLetter.tipe_surat === 'terlambat' ? 'Terlambat' : siswaLetter.tipe_surat === 'izin_keluar' ? 'Keluar' : siswaLetter.tipe_surat === 'pulang_cepat' ? 'Pulang Cepat' : siswaLetter.tipe_surat === 'izin_uks' ? 'Di UKS' : 'Titip Izin'})
															</span>
														</div>
														<span className='px-1.5 py-0.5 rounded bg-white text-[#18181B] text-[10px] font-mono font-bold border border-[#18181B] shrink-0'>
															{siswaLetter.berlaku_seharian ? (siswaLetter.tanggal_selesai && siswaLetter.tanggal_selesai !== siswaLetter.tanggal ? `s/d ${siswaLetter.tanggal_selesai}` : 'Seharian') : `Jam ${siswaLetter.jam_ke_mulai || '1'}-${siswaLetter.jam_ke_selesai || '1'}`}
														</span>
													</div>
													<p className='text-[11px] font-medium italic text-[#18181B]/80 line-clamp-2'>
														&ldquo;{siswaLetter.alasan}&rdquo;
													</p>
													{mode !== 'rekap' && userRole !== 'Kepala Sekolah' && (
														<div className='flex items-center justify-between pt-1.5 border-t border-[#18181B]/15 text-[10px]'>
															<span className='font-bold'>
																{(absensi[siswa.id]?.keterangan || '').startsWith('[Surat Satpam:') ? (
																	<span className='text-[#2D7A58] font-black inline-flex items-center gap-1'>
																		<CheckCircle2 className='w-3 h-3' strokeWidth={2.5} />
																		Diterapkan
																	</span>
																) : (
																	<span className='text-[#18181B]/60 italic'>Belum diterapkan</span>
																)}
															</span>
															{(absensi[siswa.id]?.keterangan || '').startsWith('[Surat Satpam:') ? (
																<button
																	type='button'
																	onClick={() => handleBatalSiswaTunggal(siswa.id)}
																	className='px-2 py-0.5 bg-white hover:bg-[#FBEAE4] text-[#B44A2D] border border-[#18181B] rounded text-[10px] font-black uppercase shadow-[1px_1px_0px_0px_#18181B] transition-all cursor-pointer inline-flex items-center gap-1'
																	title='Batalkan penerapan izin satpam untuk siswa ini'>
																	<RotateCcw className='w-2.5 h-2.5' strokeWidth={2.5} />
																	<span>Batal</span>
																</button>
															) : (
																<button
																	type='button'
																	onClick={() => handleTerapkanSiswaTunggal(siswa.id, siswaLetter)}
																	className='px-2 py-0.5 bg-[#52B788] hover:bg-[#3fa374] text-[#18181B] border border-[#18181B] rounded text-[10px] font-black uppercase shadow-[1px_1px_0px_0px_#18181B] transition-all cursor-pointer inline-flex items-center gap-1'
																	title='Terapkan izin satpam khusus siswa ini'>
																	<Zap className='w-2.5 h-2.5' strokeWidth={2.5} />
																	<span>Terapkan</span>
																</button>
															)}
														</div>
													)}
												</div>
											)}

											{/* Tombol Status H / S / I / A */}
											<div className='grid grid-cols-4 gap-2'>
												{statusList.map((st) => {
													const isActive = currentStatus === st.label;
													return (
														<button
															key={st.id}
															type='button'
															onClick={() => handleStatusChange(siswa.id, st.label)}
															disabled={siswa.status !== 'Aktif' || userRole === 'Kepala Sekolah'}
															className={`${getStatusClasses(st.warna, isActive)} ${siswa.status !== 'Aktif' ? 'opacity-50 cursor-not-allowed grayscale' : ''}`}>
															{st.kode || st.label.substring(0, 1)}
														</button>
													);
												})}
											</div>

											<div className='relative'>
												<input
													type='text'
													placeholder='Catatan / keterangan...'
													value={absensi[siswa.id]?.keterangan || ''}
													onChange={(e) => handleKeteranganChange(siswa.id, e.target.value)}
													disabled={siswa.status !== 'Aktif' || userRole === 'Kepala Sekolah'}
													className='neo-input !py-2 text-base sm:text-sm disabled:opacity-50 disabled:bg-[#EDEAE2] disabled:cursor-not-allowed'
												/>
											</div>
										</div>
									);
								})}
							</div>
						)}
					</>
				)}
			</div>

			{/* --- Floating Save Bar (Hanya Muncul di Mode Input/Edit) --- */}
			{siswaKelasIni.length > 0 && mode !== 'rekap' && userRole !== 'Kepala Sekolah' && (
				<div className='neo-floating-bar bg-white'>
					<div className='max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5'>
						<div className='flex items-center gap-2 flex-wrap'>
							<div className='hidden sm:flex items-center gap-1.5 font-mono text-xs font-black'>
								<span className='px-2 py-1 rounded-lg bg-[#52B788] text-[#18181B] border border-[#18181B]'>H:{liveSummary.h}</span>
								<span className='px-2 py-1 rounded-lg bg-[#F2CC8F] text-[#18181B] border border-[#18181B]'>S:{liveSummary.s}</span>
								<span className='px-2 py-1 rounded-lg bg-[#6C91BF] text-[#18181B] border border-[#18181B]'>I:{liveSummary.i}</span>
								<span className='px-2 py-1 rounded-lg bg-[#E07A5F] text-[#18181B] border border-[#18181B]'>A:{liveSummary.a}</span>
							</div>
							{mode === 'edit' && parseJamPelajaran(jamKe).length > 1 && (
								<button
									type='button'
									onClick={() => setIsSplitModalOpen(true)}
									className='inline-flex items-center gap-1.5 bg-[#F2CC8F] hover:bg-[#EDEAE2] text-[#18181B] py-2.5 px-3.5 min-h-[44px] rounded-xl text-xs font-black uppercase border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] cursor-pointer transition-all'>
									<Scissors className='w-3.5 h-3.5' strokeWidth={2.5} />
									<span>Pecah Sesi ({jamKe})</span>
								</button>
							)}
						</div>
						<button
							type='button'
							onClick={handleSimpan}
							disabled={saving}
							className='flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 bg-[#18181B] text-white hover:bg-[#52B788] hover:text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none min-h-[44px] py-2.5 px-8 text-sm sm:text-base font-black uppercase tracking-wider cursor-pointer transition-all disabled:opacity-60'>
							<Save className='w-4 h-4' strokeWidth={2.5} />
							<span>{saving ? 'Menyimpan...' : 'Simpan Absensi'}</span>
						</button>
					</div>
				</div>
			)}

			{/* Modal Pecah Sesi 1-Klik */}
			<ModalSplitSesi
				isOpen={isSplitModalOpen}
				onClose={() => setIsSplitModalOpen(false)}
				jamKe={jamKe}
				selectedKelas={selectedKelas}
				selectedMapel={selectedMapel}
				tanggal={tanggal}
				siswaList={siswaKelasIni}
				absensi={absensi}
				userCoords={locationStatus?.userLat ? { lat: locationStatus.userLat, lng: locationStatus.userLng } : null}
				tahunAjar={tahunAjar}
				semester={semester}
				onSuccess={handleSplitSuccess}
			/>

			<ModalPilihJadwal
				isOpen={isJadwalPopupOpen}
				onClose={(dontShowAgain = false) => {
					saveHideAutoJadwalPref(dontShowAgain);
					setIsJadwalPopupOpen(false);
				}}
				onSelectJadwal={handleSelectJadwal}
				mode='absensi'
				todayDateStr={todayDateStr}
				jadwalHariIni={jadwalHariIni}
				allJadwal={allMergedJadwal}
				existingRecords={todayAbsensiAllSessions}
				initialDontShowAgain={hideAutoJadwalPopup}
			/>
		</div>
	);
}
