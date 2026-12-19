'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import {
	AlertTriangle,
	ArrowLeft,
	ArrowUpRight,
	BookOpen,
	Briefcase,
	Calendar,
	Check,
	CheckCircle2,
	ChevronDown,
	ClipboardList,
	Clock,
	Eye,
	FileText,
	Flag,
	FlaskConical,
	GraduationCap,
	HelpCircle,
	Lightbulb,
	LocateFixed,
	MapPin,
	MessageSquare,
	Mic,
	Pencil,
	Plus,
	Presentation,
	RotateCcw,
	Save,
	School,
	Search,
	ShieldAlert,
	ShieldCheck,
	Sparkles,
	Target,
	Timer,
	Trash2,
	X,
} from 'lucide-react';
import Loader from '../components/loading';
import { createClient } from '@/utils/supabase/client';
import { useAcademic } from '@/context/AcademicContext';
import AcademicPeriodChip, { ArchiveBanner } from '@/app/components/AcademicPeriodChip';
import { useGeolocation } from '@/hooks/useGeolocation';
import { haversine, formatDistance, isWithinGeofence } from '@/lib/haversine';
import { getTodayDateString, syncServerClockFromResponse, getServerAwareNow, formatJournalDateBadge } from '@/lib/dateUtils';
import { JOURNAL_DRAFT_STORAGE_KEY, isMeaningfulJurnalDraft, evaluateSavedJurnalDraft } from '@/lib/jurnalDraftUtils';
import {
	getTimeWIB,
	calculateDurationMinutes,
	determineKBMStatus,
	getKBMStatusBadge,
	formatDurationString,
	getExpectedScheduleTimes,
	resolveJamMulaiPresensi,
} from '@/lib/kbmRealtimeUtils';
import { findConflictingSession, checkJamOverlap, normalizeJamKe, PRESET_JAM_PELAJARAN } from '@/lib/absensiUtils';
import { getJadwalHariIni, getAllMergedJadwal, matchOptionCaseInsensitive } from '@/lib/jadwalUtils';
import { DEFAULT_PROFIL_SEKOLAH, fetchSchoolProfile } from '@/lib/pdfKopSurat';
import ModalPilihJadwal from '../components/ModalPilihJadwal';

export default function JurnalPage() {
	const router = useRouter();
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery, isLoading: isAcademicLoading } = useAcademic();

	// --- STATE MANAGEMENT ---
	const [journals, setJournals] = useState([]);
	const [loading, setLoading] = useState(true);
	const [filterKelas, setFilterKelas] = useState('Semua');
	const [filterTanggal, setFilterTanggal] = useState('');
	const [searchQuery, setSearchQuery] = useState('');

	const [userRole, setUserRole] = useState('');
	const [userId, setUserId] = useState('');
	const [userName, setUserName] = useState('');
	const [schoolProfile, setSchoolProfile] = useState(DEFAULT_PROFIL_SEKOLAH);
	const [adminWaNumber, setAdminWaNumber] = useState('082131028161');
	const [adminWaName, setAdminWaName] = useState('Admin');

	// Geolocation & Geofencing State
	const { getPosition, loading: gpsLoading } = useGeolocation();
	const [geofenceSettings, setGeofenceSettings] = useState(null);
	const [userLocationStatus, setUserLocationStatus] = useState(null);

	// State Form Modal
	const [isModalOpen, setIsModalOpen] = useState(false);
	const [isEditing, setIsEditing] = useState(false);
	const [saving, setSaving] = useState(false);
	const [restoredFromDraft, setRestoredFromDraft] = useState(false);
	const lastKnownTodayRef = useRef(getTodayDateString());
	const modalStateRef = useRef({ isModalOpen: false, isEditing: false });
	modalStateRef.current = { isModalOpen, isEditing };
	const didAutoOpenQueryRef = useRef(false);
	const didAutoPromptJadwalRef = useRef(false);
	const [isJadwalPopupOpen, setIsJadwalPopupOpen] = useState(false);
	const [hideAutoJadwalPopup, setHideAutoJadwalPopup] = useState(false);
	const [userJadwalList, setUserJadwalList] = useState([]);

	// State Deteksi Konflik Jam Mengajar (Tingkat Kelas - Opsi 1)
	const [existingJournalsToday, setExistingJournalsToday] = useState([]);
	const [loadingConflictCheck, setLoadingConflictCheck] = useState(false);

	// State Kehadiran KBM Real-Time
	const [matchedAbsensi, setMatchedAbsensi] = useState(null);
	const [checkingAbsensi, setCheckingAbsensi] = useState(false);
	const [currentTimeStr, setCurrentTimeStr] = useState(() => getTimeWIB(getServerAwareNow()));

	// Data Master
	const [kelasList, setKelasList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [guruAssignments, setGuruAssignments] = useState([]);

	const METODE_OPTIONS = [
		{ name: 'Ceramah', icon: Mic },
		{ name: 'Diskusi', icon: MessageSquare },
		{ name: 'Praktikum', icon: FlaskConical },
		{ name: 'Presentasi', icon: Presentation },
		{ name: 'Tanya Jawab', icon: HelpCircle },
		{ name: 'Penugasan', icon: ClipboardList },
	];

	// Factory Form Data (selalu mengevaluasi getTodayDateString() secara dinamis)
	const createInitialForm = (todayOverride = null) => ({
		id: '',
		tanggal: todayOverride || getTodayDateString(),
		jam_ke: '',
		pertemuan_ke: '', // Field Baru
		kelas: '',
		mapel: '',
		metode: 'Ceramah',
		materi: '',
		kegiatan: '',
		hambatan: '',
		solusi: '',
		dokumentasi: null,
		tuntas: false,
		jam_mulai: '',
		jam_selesai: '',
		durasi_menit: 0,
		sesi_absensi_id: '',
		status_kehadiran: 'Normal',
		tipe_agenda: 'reguler', // 'reguler' | 'tugas_luar' | 'kegiatan_sekolah'
		is_tugas_luar: false,
		is_kegiatan_sekolah: false,
	});
	const [formData, setFormData] = useState(() => createInitialForm());

	const handleToggleMetode = (methodName) => {
		setFormData((prev) => {
			const current = (prev.metode || '')
				.split(',')
				.map((m) => m.trim())
				.filter(Boolean);
			const next = current.includes(methodName)
				? current.filter((m) => m !== methodName)
				: [...current, methodName];
			return {
				...prev,
				metode: next.join(', '),
			};
		});
	};

	// --- 1. FETCH DATA ---
	useEffect(() => {
		if (isAcademicLoading || !tahunAjar || !semester) return;
		const fetchData = async () => {
			try {
				const supabase = createClient();
				let currentUserId = '';
				let currentUserRole = '';
				let currentUserName = '';

				// 1. Ambil identitas melalui endpoint server /api/auth/me (stabil & membaca cookie server)
				try {
					const authRes = await fetch('/api/auth/me', { credentials: 'include' });
					syncServerClockFromResponse(authRes);
					const syncedToday = getTodayDateString();
					lastKnownTodayRef.current = syncedToday;
					setFormData((prev) => (prev.id || modalStateRef.current.isModalOpen ? prev : { ...prev, tanggal: syncedToday }));
					if (authRes.ok) {
						const authData = await authRes.json();
						if (authData?.user) {
							currentUserId = authData.user.id || '';
							currentUserRole = authData.user.role || '';
							currentUserName = authData.user.nama_lengkap || '';
						}
					}
				} catch (authErr) {
					console.warn('Gagal fetch /api/auth/me:', authErr);
				}

				// 2. Fallback langsung ke Supabase auth client jika /api/auth/me belum berhasil
				if (!currentUserId) {
					try {
						const { data: { user } } = await supabase.auth.getUser();
						if (user) {
							const { data: profile } = await supabase.from('users').select('id_user, role, nama_lengkap').eq('id_user', user.id).single();
							if (profile) {
								currentUserId = profile.id_user || '';
								currentUserRole = profile.role || '';
								currentUserName = profile.nama_lengkap || '';
							}
						}
					} catch (supErr) {
						console.warn('Gagal fetch supabase auth:', supErr);
					}
				}

				// 3. Fallback terakhir ke localStorage jika tersedia
				if (!currentUserId && typeof window !== 'undefined') {
					currentUserId = localStorage.getItem('user_id') || '';
					currentUserRole = localStorage.getItem('user_role') || '';
					currentUserName = localStorage.getItem('user_name') || '';
				}

				if (currentUserId) setUserId(currentUserId);
				if (currentUserRole) setUserRole(currentUserRole);
				if (currentUserName) setUserName(currentUserName);

				fetchSchoolProfile().then((p) => { if (p) setSchoolProfile(p); }).catch(() => {});
				fetch('/api/settings?key=wa_admin_jurnal', { credentials: 'include' })
					.then((r) => (r.ok ? r.json() : null))
					.then((d) => {
						if (d?.value?.no_wa) {
							setAdminWaNumber(d.value.no_wa);
							if (d.value.nama_kontak) setAdminWaName(d.value.nama_kontak);
						} else if (typeof d?.value === 'string' && d.value.trim()) {
							setAdminWaNumber(d.value.trim());
						}
					})
					.catch(() => {});
				
				const { data: kelasData } = await supabase.from('kelas').select('*').order('nama_kelas', { ascending: true });
				setKelasList(kelasData || []);
				
				const { data: mapelData } = await supabase.from('mapel').select('*').order('mapel', { ascending: true });
				setMapelList(mapelData || []);

				// Ambil data penugasan kelas dan mata pelajaran guru (dari KBM & Jadwal)
				if (currentUserRole === 'Guru' && currentUserId) {
					const [kbmRes, jadwalRes] = await Promise.all([
						supabase.from('guru_kbm').select('kelas, mapel, tahun_ajar, semester').eq('id_user', currentUserId),
						supabase.from('jadwal').select('kelas, mapel, tahun_ajar, semester').eq('id_user', currentUserId),
					]);

					const rawAssignments = [
						...(kbmRes.data || []),
						...(jadwalRes.data || []),
					];

					const seen = new Set();
					const userAssignments = rawAssignments
						.filter((item) => item.kelas && item.mapel)
						.map((item) => ({
							...item,
							kelas: item.kelas.trim(),
							mapel: item.mapel.trim(),
						}))
						.filter((item) => {
							const key = `${item.kelas}-${item.mapel}-${item.tahun_ajar || ''}-${item.semester || ''}`;
							if (seen.has(key)) return false;
							seen.add(key);
							return true;
						});

					setGuruAssignments(userAssignments);
				}

				const fetchedJournals = await refreshJurnal(currentUserId, currentUserRole);

				// Ambil jadwal mengajar user untuk popup pilih jadwal otomatis
				let loadedJadwal = [];
				if (currentUserId && currentUserRole !== 'Kepala Sekolah') {
					try {
						const jadwalRes = await fetch(
							`/api/jadwal?tahun_ajar=${encodeURIComponent(tahunAjar)}&id_user=${encodeURIComponent(currentUserId)}`,
							{ credentials: 'include', cache: 'no-store' }
						);
						if (jadwalRes.ok) {
							const jadwalJson = await jadwalRes.json();
							if (Array.isArray(jadwalJson)) {
								loadedJadwal = jadwalJson;
								setUserJadwalList(jadwalJson);
							}
						}
					} catch (jadwalErr) {
						console.warn('Gagal memuat jadwal mengajar:', jadwalErr);
					}
				}

				// Ambil pengaturan geofence sekolah
				try {
					const geoRes = await fetch('/api/settings?key=geofence');
					if (geoRes.ok) {
						const geoData = await geoRes.json();
						if (geoData?.value) {
							setGeofenceSettings(geoData.value);
						}
					}
				} catch (geoErr) {
					console.warn('Gagal memuat pengaturan geofence:', geoErr);
				}

				// Auto-open modal from query params
				const searchParams = new URLSearchParams(window.location.search);
				if (!didAutoOpenQueryRef.current && searchParams.get('action') === 'new') {
					didAutoOpenQueryRef.current = true;
					didAutoPromptJadwalRef.current = true;
					const qMapel = searchParams.get('mapel') || '';
					const qKelas = searchParams.get('kelas') || '';
					const qJam = searchParams.get('jam_ke') || '';
					const todayNow = getTodayDateString();

					const existingCount = fetchedJournals.filter((j) => j.kelas === qKelas && j.mapel === qMapel).length;
					const suggestion = existingCount + 1;

					setRestoredFromDraft(false);
					setFormData({
						...createInitialForm(todayNow),
						mapel: qMapel,
						kelas: qKelas,
						jam_ke: qJam,
						pertemuan_ke: suggestion.toString(),
					});
					setIsModalOpen(true);
				} else if (!didAutoPromptJadwalRef.current && currentUserRole !== 'Kepala Sekolah') {
					const hideKey = `hide_auto_jadwal_popup_jurnal_${currentUserId}`;
					const isHidden = typeof window !== 'undefined' && localStorage.getItem(hideKey) === '1';
					setHideAutoJadwalPopup(isHidden);
					const todayNow = getTodayDateString();
					const todayJadwal = getJadwalHariIni(loadedJadwal, todayNow);
					if (!isHidden && todayJadwal.length > 0) {
						didAutoPromptJadwalRef.current = true;
						setIsJadwalPopupOpen(true);
					}
				}
			} catch (err) {
				console.error(err);
			} finally {
				setLoading(false);
			}
		};
		fetchData();
	}, [isAcademicLoading, tahunAjar, semester]);

	// Re-fetch jurnal & cek pergantian hari otomatis saat tab/PWA kembali aktif atau melewati tengah malam
	useEffect(() => {
		let lastFocusRefreshAt = Date.now();
		const checkDateRolloverAndRefresh = () => {
			const nowToday = getTodayDateString();
			const dateRolledOver = nowToday !== lastKnownTodayRef.current;
			if (dateRolledOver) {
				lastKnownTodayRef.current = nowToday;
				if (!modalStateRef.current.isModalOpen && !modalStateRef.current.isEditing) {
					setFormData((prev) => ({ ...prev, tanggal: nowToday }));
				}
			}
			if (userId && userRole && (dateRolledOver || Date.now() - lastFocusRefreshAt > 60000)) {
				lastFocusRefreshAt = Date.now();
				refreshJurnal(userId, userRole);
			}
		};

		if (!isAcademicLoading && userId && userRole && tahunAjar && semester) {
			refreshJurnal(userId, userRole);
		}

		const handleVisibility = () => {
			if (document.visibilityState === 'visible') {
				checkDateRolloverAndRefresh();
			}
		};

		window.addEventListener('focus', checkDateRolloverAndRefresh);
		document.addEventListener('visibilitychange', handleVisibility);
		return () => {
			window.removeEventListener('focus', checkDateRolloverAndRefresh);
			document.removeEventListener('visibilitychange', handleVisibility);
		};
	}, [isAcademicLoading, userId, userRole, tahunAjar, semester]);

	const refreshJurnal = async (uid = userId, role = userRole) => {
		if (!tahunAjar || !semester) return [];
		try {
			const supabase = createClient();
			let query = supabase.from('jurnal').select('*').order('tanggal', { ascending: false })
				.eq('tahun_ajar', tahunAjar)
				.eq('semester', semester);
			if (role === 'Guru' && uid) {
				query = query.eq('guru_id', uid);
			}
			const { data, error } = await query;
			if (!error) {
				setJournals(data || []);
				return data || [];
			}
		} catch (error) {
			console.error('Gagal memuat jurnal:', error);
		}
		return [];
	};

	// --- RENOMOR ULANG PERTEMUAN BERDASARKAN TANGGAL ---
	// Fungsi ini memastikan pertemuan_ke selalu mengikuti urutan tanggal (ascending).
	// Dipanggil setiap kali ada tambah/ubah/hapus jurnal.
	const renumberPertemuan = async (kelas, mapel) => {
		try {
			const supabase = createClient();

			// Ambil semua jurnal untuk kelas+mapel ini, urutkan berdasarkan tanggal ASC, lalu jam_ke ASC
			const { data: allJurnal, error } = await supabase
				.from('jurnal')
				.select('id, tanggal, jam_ke, pertemuan_ke')
				.eq('kelas', kelas)
				.eq('mapel', mapel)
				.eq('guru_id', userId)
				.order('tanggal', { ascending: true })
				.order('jam_ke', { ascending: true });

			if (error || !allJurnal || allJurnal.length === 0) return;

			let currentPertemuan = 1;
			let prevTanggal = null;
			const updates = [];

			allJurnal.forEach((j) => {
				if (prevTanggal !== null && j.tanggal !== prevTanggal) {
					currentPertemuan++;
				}
				const expectedPertemuan = String(currentPertemuan);
				
				if (String(j.pertemuan_ke) !== expectedPertemuan) {
					updates.push({ id: j.id, pertemuan_ke: expectedPertemuan });
				}
				prevTanggal = j.tanggal;
			});

			if (updates.length === 0) return;

			await Promise.all(
				updates.map((u) =>
					fetch('/api/jurnal', {
						method: 'PUT',
						headers: { 'Content-Type': 'application/json' },
						credentials: 'include',
						body: JSON.stringify({ id: u.id, pertemuan_ke: u.pertemuan_ke }),
					})
				)
			);
		} catch (err) {
			console.error('Gagal renumber pertemuan:', err);
		}
	};

	// --- AUTO-SAVE DRAFT JURNAL BARU ---
	// Hanya simpan ke localStorage jika guru sudah mengisi konten nyata (mencegah draft kosong mengunci tanggal lama)
	useEffect(() => {
		if (isModalOpen && !isEditing) {
			if (isMeaningfulJurnalDraft(formData)) {
				localStorage.setItem(JOURNAL_DRAFT_STORAGE_KEY, JSON.stringify(formData));
			} else {
				localStorage.removeItem(JOURNAL_DRAFT_STORAGE_KEY);
			}
		}
	}, [formData, isModalOpen, isEditing]);

	// --- CLOCK TIMER UNTUK WAKTU KBM REAL-TIME ---
	useEffect(() => {
		if (!isModalOpen) return;
		setCurrentTimeStr(getTimeWIB(getServerAwareNow()));
		const timer = setInterval(() => {
			setCurrentTimeStr(getTimeWIB(getServerAwareNow()));
		}, 10000);
		return () => clearInterval(timer);
	}, [isModalOpen]);

	// --- AUTO-LOOKUP PRESENSI SISWA (JAM MULAI KBM) ---
	useEffect(() => {
		if (!isModalOpen || isEditing || !formData.kelas || !formData.mapel || !formData.tanggal) {
			if (!isEditing) setMatchedAbsensi(null);
			return;
		}

		let isCancelled = false;
		const checkAbsensi = async () => {
			setCheckingAbsensi(true);
			try {
				const supabase = createClient();
				let query = supabase
					.from('absensi_mapel')
					.select('sesi_id, created_at, jam_ke, tanggal, waktu_absen')
					.eq('kelas', formData.kelas)
					.eq('mapel', formData.mapel)
					.eq('tanggal', formData.tanggal);

				if (userId) query = query.eq('guru_id', userId);

				let { data, error } = await query.order('created_at', { ascending: false });
				if (error && (error.code === 'PGRST204' || error.code === '42703' || String(error.message || '').includes('waktu_absen'))) {
					// Fallback jika waktu_absen belum dimigrasi di database
					let fallbackQuery = supabase
						.from('absensi_mapel')
						.select('sesi_id, created_at, jam_ke, tanggal')
						.eq('kelas', formData.kelas)
						.eq('mapel', formData.mapel)
						.eq('tanggal', formData.tanggal);
					if (userId) fallbackQuery = fallbackQuery.eq('guru_id', userId);
					const fallbackRes = await fallbackQuery.order('created_at', { ascending: false });
					data = fallbackRes.data;
					error = fallbackRes.error;
				}

				if (!isCancelled && !error && data && data.length > 0) {
					let chosen = null;
					if (formData.jam_ke) {
						// 1. Prioritaskan exact match jam_ke
						chosen = data.find((s) => String(s.jam_ke).trim() === String(formData.jam_ke).trim());
						// 2. Jika tidak exact, cari sesi yang overlap jamnya (misal '1-2' dengan '1')
						if (!chosen) {
							chosen = data.find((s) => checkJamOverlap(s.jam_ke, formData.jam_ke).isOverlap);
						}
					} else {
						// Jika jam_ke form belum ditentukan, ambil sesi terbaru hari ini
						chosen = data[0];
					}

					if (chosen) {
						const jamMulaiWIB = resolveJamMulaiPresensi(chosen);
						setMatchedAbsensi({
							sesi_id: chosen.sesi_id,
							created_at: chosen.created_at,
							waktu_absen: chosen.waktu_absen || null,
							jam_mulai: jamMulaiWIB,
							jam_ke: chosen.jam_ke,
						});
					} else {
						setMatchedAbsensi(null);
					}
				} else if (!isCancelled) {
					setMatchedAbsensi(null);
				}
			} catch (err) {
				console.warn('Gagal cek presensi siswa:', err);
			} finally {
				if (!isCancelled) setCheckingAbsensi(false);
			}
		};

		checkAbsensi();

		return () => {
			isCancelled = true;
		};
	}, [isModalOpen, isEditing, formData.kelas, formData.mapel, formData.tanggal, formData.jam_ke, userId]);

	// Fetch seluruh jurnal pada kelas & tanggal terpilih untuk deteksi bentrok jam (Tingkat Kelas - Opsi 1)
	useEffect(() => {
		if (!isModalOpen || !formData.kelas || !formData.tanggal) {
			setExistingJournalsToday([]);
			return;
		}

		let isCancelled = false;
		const fetchConflictJournals = async () => {
			setLoadingConflictCheck(true);
			try {
				const params = new URLSearchParams({
					check_conflict: 'true',
					kelas: formData.kelas,
					tanggal: formData.tanggal,
				});
				const res = await fetch(`/api/jurnal?${params.toString()}`);
				syncServerClockFromResponse(res);
				if (res.ok) {
					const data = await res.json();
					if (!isCancelled) {
						setExistingJournalsToday(Array.isArray(data) ? data : []);
					}
				} else if (!isCancelled) {
					setExistingJournalsToday([]);
				}
			} catch (err) {
				console.warn('Gagal memuat jurnal kelas hari ini untuk cek bentrok:', err);
				if (!isCancelled) setExistingJournalsToday([]);
			} finally {
				if (!isCancelled) setLoadingConflictCheck(false);
			}
		};

		fetchConflictJournals();

		return () => {
			isCancelled = true;
		};
	}, [isModalOpen, formData.kelas, formData.tanggal]);

	// Deteksi konflik tumpang tindih jam pelajaran secara real-time (Tingkat Kelas - Opsi 1)
	const currentJamConflict = useMemo(() => {
		if (!formData.jam_ke || !formData.jam_ke.trim() || existingJournalsToday.length === 0) return null;
		return findConflictingSession(existingJournalsToday, formData.jam_ke, isEditing ? formData.id : null);
	}, [formData.jam_ke, existingJournalsToday, isEditing, formData.id]);

	// --- LOGIC AUTO-SUGGEST PERTEMUAN ---
	const calculateMeeting = (cls, mpl) => {
		// Hanya jalankan jika mode tambah baru (bukan edit)
		if (isEditing || !cls || !mpl) return;

		// Hitung jumlah jurnal yang sudah ada untuk kelas & mapel ini
		const existingCount = journals.filter((j) => j.kelas === cls && j.mapel === mpl).length;

		// Saran = Jumlah data + 1
		const suggestion = existingCount + 1;

		setFormData((prev) => ({
			...prev,
			pertemuan_ke: suggestion.toString(),
		}));
	};

	// --- FILTER PENUGASAN GURU (KBM & JADWAL) ---
	const teacherAssignments = useMemo(() => {
		if (userRole !== 'Guru' || guruAssignments.length === 0) return [];

		// Filter berdasarkan tahun ajar (guru_kbm & jadwal berlaku sama untuk Sem 1 & 2)
		const periodeFiltered = guruAssignments.filter(
			(a) => !a.tahun_ajar || a.tahun_ajar === tahunAjar
		);

		return periodeFiltered.length > 0 ? periodeFiltered : guruAssignments;
	}, [userRole, guruAssignments, tahunAjar]);

	// Daftar kelas untuk form modal (khusus kelas yang diajar guru bersangkutan)
	const formKelasList = useMemo(() => {
		if (userRole === 'Guru' && teacherAssignments.length > 0) {
			let relevant = teacherAssignments;
			if (formData.mapel) {
				const byMapel = teacherAssignments.filter((a) => a.mapel === formData.mapel);
				if (byMapel.length > 0) relevant = byMapel;
			}
			const classNames = [...new Set(relevant.map((a) => a.kelas).filter(Boolean))].sort((a, b) =>
				a.localeCompare(b, undefined, { numeric: true })
			);

			// Pastikan nilai kelas yang tersimpan (misal saat edit) tetap ada di opsi
			if (formData.kelas && !classNames.includes(formData.kelas)) {
				classNames.push(formData.kelas);
			}

			return classNames.map((nama) => {
				const found = kelasList.find((k) => (k.kelas || k.nama_kelas) === nama);
				return found || { id: nama, nama_kelas: nama, kelas: nama };
			});
		}
		return kelasList;
	}, [userRole, teacherAssignments, formData.mapel, formData.kelas, kelasList]);

	// Daftar mata pelajaran untuk form modal (khusus mapel yang diajar guru bersangkutan)
	const formMapelList = useMemo(() => {
		if (userRole === 'Guru' && teacherAssignments.length > 0) {
			let relevant = teacherAssignments;
			if (formData.kelas) {
				const byKelas = teacherAssignments.filter((a) => a.kelas === formData.kelas);
				if (byKelas.length > 0) relevant = byKelas;
			}
			const mapelNames = [...new Set(relevant.map((a) => a.mapel).filter(Boolean))].sort((a, b) =>
				a.localeCompare(b)
			);

			// Pastikan nilai mapel yang tersimpan (misal saat edit) tetap ada di opsi
			if (formData.mapel && !mapelNames.includes(formData.mapel)) {
				mapelNames.push(formData.mapel);
			}

			return mapelNames.map((nama) => {
				const found = mapelList.find((m) => (m.mapel || m.nama_mapel) === nama);
				return found || { id: nama, mapel: nama, nama_mapel: nama };
			});
		}
		return mapelList;
	}, [userRole, teacherAssignments, formData.kelas, formData.mapel, mapelList]);

	// Daftar kelas untuk filter halaman utama
	const pageFilterKelasList = useMemo(() => {
		if (userRole === 'Guru' && teacherAssignments.length > 0) {
			const classNames = [...new Set(teacherAssignments.map((a) => a.kelas).filter(Boolean))].sort((a, b) =>
				a.localeCompare(b, undefined, { numeric: true })
			);
			return classNames.map((nama) => {
				const found = kelasList.find((k) => (k.kelas || k.nama_kelas) === nama);
				return found || { id: nama, nama_kelas: nama, kelas: nama };
			});
		}
		return kelasList;
	}, [userRole, teacherAssignments, kelasList]);

	// Handler perubahan kelas dengan auto-select mapel jika kelas tersebut hanya memiliki 1 mapel ajar
	const handleKelasChange = (val) => {
		let nextMapel = formData.mapel;
		if (userRole === 'Guru' && teacherAssignments.length > 0 && val) {
			const mapelsForClass = [...new Set(teacherAssignments.filter((a) => a.kelas === val).map((a) => a.mapel).filter(Boolean))];
			if (mapelsForClass.length === 1) {
				nextMapel = mapelsForClass[0];
			} else if (nextMapel && !mapelsForClass.includes(nextMapel)) {
				nextMapel = '';
			}
		}
		setFormData((prev) => ({ ...prev, kelas: val, mapel: nextMapel }));
		calculateMeeting(val, nextMapel);
	};

	// Handler perubahan mapel dengan auto-select kelas jika mapel tersebut hanya diajar di 1 kelas
	const handleMapelChange = (val) => {
		let nextKelas = formData.kelas;
		if (userRole === 'Guru' && teacherAssignments.length > 0 && val) {
			const classesForMapel = [...new Set(teacherAssignments.filter((a) => a.mapel === val).map((a) => a.kelas).filter(Boolean))];
			if (classesForMapel.length === 1) {
				nextKelas = classesForMapel[0];
			} else if (nextKelas && !classesForMapel.includes(nextKelas)) {
				nextKelas = '';
			}
		}
		setFormData((prev) => ({ ...prev, mapel: val, kelas: nextKelas }));
		calculateMeeting(nextKelas, val);
	};

	// --- HANDLERS ---
	const escapeHtml = (str) =>
		String(str || '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');

	const buildFreshCreateForm = (targetDate = getTodayDateString()) => {
		let defaultMapel = '';
		let defaultKelas = '';
		if (userRole === 'Guru' && teacherAssignments.length > 0) {
			const uniqueMapels = [...new Set(teacherAssignments.map((a) => a.mapel).filter(Boolean))];
			const uniqueClasses = [...new Set(teacherAssignments.map((a) => a.kelas).filter(Boolean))];
			if (uniqueMapels.length === 1) defaultMapel = uniqueMapels[0];
			if (uniqueClasses.length === 1) defaultKelas = uniqueClasses[0];
		}
		let suggestedPertemuan = '';
		if (defaultKelas && defaultMapel) {
			const existingCount = journals.filter((j) => j.kelas === defaultKelas && j.mapel === defaultMapel).length;
			suggestedPertemuan = String(existingCount + 1);
		}
		return {
			...createInitialForm(targetDate),
			kelas: defaultKelas,
			mapel: defaultMapel,
			pertemuan_ke: suggestedPertemuan,
		};
	};

	const handleDiscardDraftAndReset = () => {
		const todayStr = getTodayDateString();
		lastKnownTodayRef.current = todayStr;
		localStorage.removeItem(JOURNAL_DRAFT_STORAGE_KEY);
		setRestoredFromDraft(false);
		setFormData(buildFreshCreateForm(todayStr));
	};

	const jadwalHariIni = useMemo(
		() => getJadwalHariIni(userJadwalList, getTodayDateString()),
		[userJadwalList]
	);
	const allMergedJadwal = useMemo(() => getAllMergedJadwal(userJadwalList), [userJadwalList]);

	const saveHideAutoJadwalPref = (dontShowAgain) => {
		const isHidden = Boolean(dontShowAgain);
		setHideAutoJadwalPopup(isHidden);
		if (typeof window !== 'undefined' && userId) {
			const hideKey = `hide_auto_jadwal_popup_jurnal_${userId}`;
			if (isHidden) {
				localStorage.setItem(hideKey, '1');
			} else {
				localStorage.removeItem(hideKey);
			}
		}
	};

	const handleSelectJadwal = (jadwalItem, existingJournal = null, dontShowAgain = false) => {
		saveHideAutoJadwalPref(dontShowAgain);
		setIsJadwalPopupOpen(false);
		if (existingJournal) {
			handleOpenModal(existingJournal);
			return;
		}
		const todayNow = getTodayDateString();
		lastKnownTodayRef.current = todayNow;

		const resolvedKelas = matchOptionCaseInsensitive(kelasList, jadwalItem.kelas, ['kelas', 'nama_kelas']) || jadwalItem.kelas || '';
		const resolvedMapel = matchOptionCaseInsensitive(mapelList, jadwalItem.mapel, ['mapel', 'nama_mapel']) || jadwalItem.mapel || '';
		const resolvedJam = normalizeJamKe(jadwalItem.jam_ke) || jadwalItem.jam_ke || '';

		const existingCount = journals.filter(
			(j) =>
				String(j.kelas || '').trim().toLowerCase() === String(resolvedKelas).trim().toLowerCase() &&
				String(j.mapel || '').trim().toLowerCase() === String(resolvedMapel).trim().toLowerCase()
		).length;

		setUserLocationStatus(null);
		setIsEditing(false);
		setRestoredFromDraft(false);
		setMatchedAbsensi(null);
		setFormData({
			...createInitialForm(todayNow),
			kelas: resolvedKelas,
			mapel: resolvedMapel,
			jam_ke: resolvedJam,
			tanggal: todayNow,
			pertemuan_ke: String(existingCount + 1),
		});
		setIsModalOpen(true);
	};

	const handleOpenModal = async (journal = null) => {
		setUserLocationStatus(null);
		if (journal) {
			// Mode Edit
			setIsEditing(true);
			setRestoredFromDraft(false);
			const isTL =
				journal.status_kehadiran === 'Tugas Luar' ||
				String(journal.kegiatan || '').includes('[Tugas Luar');

			const isKS =
				journal.status_kehadiran === 'Kegiatan Sekolah' ||
				String(journal.status_kehadiran || '').toLowerCase().includes('hari santri') ||
				String(journal.kegiatan || '').includes('[Kegiatan Sekolah');

			setFormData({
				...createInitialForm(journal.tanggal || getTodayDateString()),
				...journal,
				metode: journal.metode || 'Ceramah',
				jam_mulai: journal.jam_mulai || '',
				jam_selesai: journal.jam_selesai || '',
				durasi_menit: journal.durasi_menit || 0,
				sesi_absensi_id: journal.sesi_absensi_id || '',
				status_kehadiran: isKS ? 'Kegiatan Sekolah' : (isTL ? 'Tugas Luar' : (journal.status_kehadiran || 'Normal')),
				tipe_agenda: isKS ? 'kegiatan_sekolah' : (isTL ? 'tugas_luar' : 'reguler'),
				is_tugas_luar: isTL,
				is_kegiatan_sekolah: isKS,
			});
			if (journal.jam_mulai) {
				setMatchedAbsensi({
					sesi_id: journal.sesi_absensi_id || '',
					jam_mulai: journal.jam_mulai.slice(0, 5),
					jam_ke: journal.jam_ke,
				});
			} else {
				setMatchedAbsensi(null);
			}
		} else {
			// Mode Tambah Baru — selalu hitung tanggal hari ini terbaru saat tombol diklik
			const todayStr = getTodayDateString();
			lastKnownTodayRef.current = todayStr;
			setIsEditing(false);
			setMatchedAbsensi(null);

			const evalDraft = evaluateSavedJurnalDraft(localStorage.getItem(JOURNAL_DRAFT_STORAGE_KEY), todayStr);

			if (evalDraft.status === 'empty_discarded') {
				localStorage.removeItem(JOURNAL_DRAFT_STORAGE_KEY);
				setRestoredFromDraft(false);
				setFormData(buildFreshCreateForm(todayStr));
			} else if (evalDraft.status === 'same_day' && evalDraft.draft) {
				setRestoredFromDraft(true);
				setFormData({
					...createInitialForm(todayStr),
					...evalDraft.draft,
					tanggal: todayStr,
				});
			} else if (evalDraft.status === 'stale_date' && evalDraft.draft) {
				const oldDraft = evalDraft.draft;
				const previewMateri = oldDraft.materi ? escapeHtml(String(oldDraft.materi).slice(0, 80)) : '(Belum diisi)';
				const choice = await Swal.fire({
					title: 'Ditemukan Draft Dari Hari Lain',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Anda memiliki draft jurnal yang belum tersimpan dari tanggal <b>${escapeHtml(oldDraft.tanggal)}</b>:</p>
							<div class="p-3 bg-amber-50 border-2 border-[#0D0D0D] text-xs space-y-1">
								<div><b>Kelas / Mapel:</b> ${escapeHtml(oldDraft.kelas || '-')} • ${escapeHtml(oldDraft.mapel || '-')}</div>
								<div><b>Materi:</b> ${previewMateri}</div>
							</div>
							<p class="text-xs text-gray-600">Pilih tindakan yang Anda inginkan:</p>
						</div>
					`,
					icon: 'question',
					showDenyButton: true,
					showCancelButton: true,
					confirmButtonText: `🆕 Buat Baru (${todayStr})`,
					denyButtonText: `📝 Pakai Draft (Ubah ke ${todayStr})`,
					cancelButtonText: `Pertahankan Tgl ${oldDraft.tanggal}`,
					confirmButtonColor: '#00A693',
					denyButtonColor: '#F5C518',
					cancelButtonColor: '#6B7280',
					customClass: {
						denyButton: 'text-[#0D0D0D] font-black',
					},
				});

				if (choice.isConfirmed) {
					localStorage.removeItem(JOURNAL_DRAFT_STORAGE_KEY);
					setRestoredFromDraft(false);
					setFormData(buildFreshCreateForm(todayStr));
				} else if (choice.isDenied) {
					setRestoredFromDraft(true);
					setFormData({
						...createInitialForm(todayStr),
						...oldDraft,
						tanggal: todayStr,
					});
				} else if (choice.dismiss === Swal.DismissReason.cancel) {
					setRestoredFromDraft(true);
					setFormData({
						...createInitialForm(todayStr),
						...oldDraft,
					});
				} else {
					return;
				}
			} else {
				setRestoredFromDraft(false);
				setFormData(buildFreshCreateForm(todayStr));
			}
		}
		setIsModalOpen(true);
	};

	const handleDelete = async (id) => {
		const targetJurnal = journals.find((j) => j.id === id);
		const result = await Swal.fire({
			title: 'Hapus Jurnal?',
			text: 'Data yang dihapus tidak bisa dikembalikan.',
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#EF4444',
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			preConfirm: async () => {
				try {
					const res = await fetch(`/api/jurnal?id=${encodeURIComponent(id)}`, {
						method: 'DELETE',
						credentials: 'include',
					});
					if (!res.ok) {
						const resData = await res.json().catch(() => ({}));
						throw new Error(resData.error || 'Gagal menghapus jurnal (akses ditolak atau data tidak ditemukan).');
					}
					if (targetJurnal) {
						await renumberPertemuan(targetJurnal.kelas, targetJurnal.mapel);
					}
					return true;
				} catch (err) {
					Swal.showValidationMessage(err.message || 'Terjadi kesalahan saat menghapus.');
					return false;
				}
			},
		});

		if (result.isConfirmed) {
			await refreshJurnal();
			Swal.fire({
				icon: 'success',
				title: 'Terhapus!',
				text: 'Jurnal berhasil dihapus.',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	// 1-Klik Pengesahan Mandiri Jurnal Bebas oleh Guru
	const handleClaimFreed = async (journalId, mapel = '') => {
		const result = await Swal.fire({
			title: 'Sahkan Jurnal Anda?',
			text: `Slot jam untuk KBM ${mapel || ''} telah bebas dari bentrok (diselesaikan mandiri). Sahkan sekarang agar hak Bisaroh Anda aktif?`,
			icon: 'question',
			showCancelButton: true,
			confirmButtonText: '✅ Ya, Sahkan Sekarang',
			cancelButtonText: 'Batal',
			confirmButtonColor: '#00E599',
			cancelButtonColor: '#0D0D0D',
			customClass: {
				confirmButton: 'text-[#0D0D0D] font-black border-[3px] border-[#0D0D0D]',
				cancelButton: 'text-white font-bold border-[2px] border-[#0D0D0D]',
			},
		});

		if (!result.isConfirmed) return;

		try {
			setSaving(true);
			const res = await fetch('/api/jurnal/claim-freed', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({ id: journalId }),
			});

			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Gagal mengesahkan jurnal.');

			await Swal.fire({
				title: 'Alhamdulillah Berhasil!',
				text: data.message || 'Jurnal KBM berhasil disahkan dan hak Bisaroh telah aktif.',
				icon: 'success',
				confirmButtonColor: '#00E599',
				customClass: {
					confirmButton: 'text-[#0D0D0D] font-black border-[3px] border-[#0D0D0D]',
				},
			});

			await refreshJurnal();
		} catch (err) {
			console.error('Error claiming freed journal:', err);
			Swal.fire({
				title: 'Gagal Mengesahkan',
				text: err.message,
				icon: 'error',
				confirmButtonColor: '#E8451A',
			});
		} finally {
			setSaving(false);
		}
	};

	const handleSubmit = async (e) => {
		e.preventDefault();

		// Pencegahan Double Submit Instan
		if (saving) return;
		if (!String(formData.metode || '').trim()) {
			await Swal.fire({
				icon: 'warning',
				title: 'Metode Pembelajaran Kosong',
				text: 'Silakan pilih atau ketik minimal satu metode pembelajaran.',
			});
			return;
		}
		setSaving(true);

		const normalizedJamKe = normalizeJamKe(formData.jam_ke);
		if (normalizedJamKe && normalizedJamKe !== formData.jam_ke) {
			formData.jam_ke = normalizedJamKe;
		}

		try {
			// Pengecekan offline
			if (typeof window !== 'undefined' && !window.navigator.onLine) {
				await Swal.fire({
					icon: 'info',
					title: 'Anda Sedang Offline',
					text: 'Internet terputus. Data Anda sudah otomatis tersimpan sebagai draft di perangkat ini. Silakan tekan "Simpan Jurnal" kembali saat koneksi internet sudah aktif.',
					confirmButtonColor: '#E8451A',
				});
				return;
			}

			// Pengecekan Geofencing (Hanya jika diaktifkan oleh admin, user bukan Admin, BUKAN Tugas Luar / Kegiatan Sekolah, dan BUKAN guru yang dikecualikan)
			const isExempted = Boolean(
				userId &&
				Array.isArray(geofenceSettings?.exempted_teachers) &&
				geofenceSettings.exempted_teachers.some((id) => String(id) === String(userId))
			);

			if (geofenceSettings?.enabled && userRole !== 'Admin' && !formData.is_tugas_luar && !formData.is_kegiatan_sekolah && !isExempted) {
				try {
					const coords = await getPosition();
					const check = isWithinGeofence(coords.lat, coords.lng, geofenceSettings.lat, geofenceSettings.lng, geofenceSettings.radius, coords.accuracy);
					setUserLocationStatus({ ...check, checked: true, userLat: coords.lat, userLng: coords.lng, accuracy: coords.accuracy });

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
										<p class="text-xs text-gray-500 mt-0.5">Akurasi GPS perangkat: ±${Math.round(coords.accuracy || 0)} meter</p>
									</div>
									<p class="text-xs text-gray-600 font-medium">Jurnal mengajar reguler hanya dapat disimpan saat Anda berada di lingkungan sekolah. Jika Anda sedang bertugas di luar sekolah atau mengikuti agenda khusus, pilih opsi agenda yang sesuai.</p>
								</div>
							`,
							confirmButtonColor: '#E8451A',
							confirmButtonText: 'Tutup',
						});
						return;
					}
				} catch (gpsErr) {
					setUserLocationStatus({ isInside: false, error: gpsErr.message, checked: true });
					await Swal.fire({
						icon: 'warning',
						title: 'Akses Lokasi Wajib',
						html: `
							<div class="text-left text-sm space-y-2">
								<p>Sekolah mewajibkan verifikasi lokasi untuk mengisi jurnal harian.</p>
								<p class="text-xs text-red-600 font-bold">${gpsErr.message || 'Gagal membaca GPS'}</p>
								<p class="text-xs text-gray-600">Pastikan GPS aktif dan izin lokasi telah diberikan di pengaturan browser perangkat Anda.</p>
							</div>
						`,
						confirmButtonColor: '#E8451A',
						confirmButtonText: 'Mengerti',
					});
					return;
				}
			} else if (formData.is_tugas_luar || formData.is_kegiatan_sekolah || isExempted) {
				// Jika Tugas Luar, Kegiatan Sekolah, atau Dispensasi GPS: rekam koordinat GPS aktual jika tersedia tanpa memblokir radius
				try {
					const coords = await getPosition();
					if (coords?.lat && coords?.lng) {
						setUserLocationStatus({ isInside: true, distance: 0, checked: true, userLat: coords.lat, userLng: coords.lng, accuracy: coords.accuracy });
					}
				} catch {
					// Jangan memblokir jika GPS gagal saat tugas luar / dispensasi
				}
			}

			// Validasi Bentrok Jam Mengajar (Tingkat Kelas - Opsi 1)
			let saveAsDraftConflict = false;
			let conflictTargetSession = null;

			try {
				const checkRes = await fetch(
					`/api/jurnal?check_conflict=true&kelas=${encodeURIComponent(formData.kelas)}&tanggal=${encodeURIComponent(formData.tanggal)}`
				);
				const latestJournals = checkRes.ok ? await checkRes.json() : existingJournalsToday;
				const conflict = findConflictingSession(latestJournals || [], formData.jam_ke, isEditing ? formData.id : null) || currentJamConflict;

				if (conflict) {
					const guruExisting = conflict.session.users?.nama_lengkap || 'Guru lain';
					const mapelExisting = conflict.session.mapel || 'Mapel lain';
					const conflictDetail = conflict.conflicts?.length > 0 ? ` (Jam ke-${conflict.conflicts.join(', ')})` : '';

					const confirmPrompt = await Swal.fire({
						title: 'Konflik Jam Mengajar!',
						html: `
							<div class="text-left text-sm space-y-3">
								<p>Jam <b>ke-${formData.jam_ke}</b> bertabrakan dengan jadwal <b>${mapelExisting}</b> oleh <b>${guruExisting}</b> (Jam <b>${conflict.session.jam_ke}</b>)${conflictDetail} pada kelas <b>${formData.kelas}</b> tanggal <b>${formData.tanggal}</b>.</p>
								<div class="p-3 bg-amber-50 border-2 border-[#0D0D0D] text-xs space-y-1.5">
									<p class="font-bold text-[#0D0D0D]">💡 Ketikan materi & kegiatan Anda tidak akan hilang!</p>
									<p class="text-gray-700">Jika Anda yakin jadwal Anda yang benar, simpan sebagai <b>Antrean Verifikasi</b> agar Admin dapat menyesuaikan jam dan mengesahkannya.</p>
								</div>
							</div>
						`,
						icon: 'warning',
						showCancelButton: true,
						confirmButtonText: '💾 Simpan Antrean & Lapor WA',
						cancelButtonText: '✏️ Ganti Jam',
						confirmButtonColor: '#00E599',
						cancelButtonColor: '#0D0D0D',
						customClass: {
							confirmButton: 'text-[#0D0D0D] font-black border-[3px] border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D]',
							cancelButton: 'text-white font-bold border-[3px] border-[#0D0D0D]',
						},
					});

					if (!confirmPrompt.isConfirmed) {
						return;
					}

					saveAsDraftConflict = true;
					conflictTargetSession = conflict.session;
				}
			} catch (checkErr) {
				console.warn('Gagal cek bentrok jurnal pra-submit:', checkErr);
			}

			const supabase = createClient();
			
			if (isEditing) {
				const id = formData.id;
				if (!id) throw new Error('ID Jurnal tidak ditemukan untuk diperbarui');

				const cleanUpdates = {
					tanggal: formData.tanggal,
					jam_ke: formData.jam_ke || '',
					pertemuan_ke: formData.pertemuan_ke || '',
					kelas: formData.kelas,
					mapel: formData.mapel,
					materi: formData.materi,
					kegiatan: formData.kegiatan || '',
					hambatan: formData.hambatan || '',
					solusi: formData.solusi || '',
					tuntas: !!formData.tuntas,
				};
				cleanUpdates.metode = String(formData.metode || '').trim();

				// Pastikan nilai kolom realtime valid (bukan string kosong "" ke kolom TIME!)
				if (formData.jam_mulai && String(formData.jam_mulai).trim() !== '') {
					cleanUpdates.jam_mulai = String(formData.jam_mulai).trim().slice(0, 8);
				} else {
					cleanUpdates.jam_mulai = null;
				}

				if (formData.jam_selesai && String(formData.jam_selesai).trim() !== '') {
					cleanUpdates.jam_selesai = String(formData.jam_selesai).trim().slice(0, 8);
				} else {
					cleanUpdates.jam_selesai = null;
				}

				if (formData.durasi_menit !== undefined && formData.durasi_menit !== '' && !isNaN(Number(formData.durasi_menit))) {
					cleanUpdates.durasi_menit = Number(formData.durasi_menit);
				} else {
					cleanUpdates.durasi_menit = 0;
				}

				if (formData.sesi_absensi_id && String(formData.sesi_absensi_id).trim() !== '') {
					cleanUpdates.sesi_absensi_id = String(formData.sesi_absensi_id).trim();
				} else {
					cleanUpdates.sesi_absensi_id = null;
				}

				if (saveAsDraftConflict) {
					cleanUpdates.status_verifikasi = 'draft_bentrok';
					cleanUpdates.status_kehadiran = 'Draft Bentrok';
					cleanUpdates.konflik_dengan_id = conflictTargetSession?.id || null;
					cleanUpdates.catatan_admin = `Draft antrean bentrok dengan KBM ID ${conflictTargetSession?.id || '-'}`;
				} else {
					// Jika sebelumnya adalah draft bentrok dan sekarang disimpan tanpa bentrok:
					// Otomatis naikkan ke disetujui & hapus relasi konflik
					if (
						formData.status_verifikasi === 'draft_bentrok' ||
						String(formData.status_kehadiran || '').toLowerCase().includes('draft bentrok')
					) {
						cleanUpdates.status_verifikasi = 'disetujui';
						cleanUpdates.konflik_dengan_id = null;
						cleanUpdates.catatan_admin = `Disahkan mandiri oleh guru pada ${new Date().toLocaleString('id-ID')} (Data KBM diperbarui dan diverifikasi bebas bentrok).`;
					}

					if (formData.is_kegiatan_sekolah) {
						cleanUpdates.status_kehadiran = 'Kegiatan Sekolah';
						if (!cleanUpdates.kegiatan?.includes('[Kegiatan Sekolah')) {
							cleanUpdates.kegiatan = `[Kegiatan Sekolah] ${cleanUpdates.kegiatan || ''}`.trim();
						}
					} else if (formData.is_tugas_luar) {
						cleanUpdates.status_kehadiran = 'Tugas Luar';
						if (!cleanUpdates.kegiatan?.includes('[Tugas Luar')) {
							cleanUpdates.kegiatan = `[Tugas Luar / Dinas Sekolah] ${cleanUpdates.kegiatan || ''}`.trim();
						}
					} else if (cleanUpdates.jam_mulai && cleanUpdates.jam_selesai) {
						cleanUpdates.status_kehadiran = determineKBMStatus({
							jamMulai: cleanUpdates.jam_mulai,
							jamSelesai: cleanUpdates.jam_selesai,
							durasiMenit: cleanUpdates.durasi_menit,
							tanggal: cleanUpdates.tanggal,
							jamKe: cleanUpdates.jam_ke,
							skipSusulanCheck: !formData.status_kehadiran?.includes('Susulan'),
						});
					} else if (
						formData.status_kehadiran &&
						String(formData.status_kehadiran).trim() !== '' &&
						!String(formData.status_kehadiran).toLowerCase().includes('draft bentrok')
					) {
						cleanUpdates.status_kehadiran = String(formData.status_kehadiran).trim();
					} else {
						cleanUpdates.status_kehadiran = 'Normal';
					}
				}
				
				const res = await fetch('/api/jurnal', {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					credentials: 'include',
					body: JSON.stringify({
						id,
						...cleanUpdates,
						is_tugas_luar: formData.is_tugas_luar,
						is_kegiatan_sekolah: formData.is_kegiatan_sekolah,
						tipe_agenda: formData.tipe_agenda,
						user_lat: userLocationStatus?.userLat,
						user_lng: userLocationStatus?.userLng,
						user_accuracy: userLocationStatus?.accuracy,
						save_as_draft: saveAsDraftConflict,
						conflict_ref_id: conflictTargetSession?.id,
					}),
				});

				if (!res.ok) {
					const resData = await res.json().catch(() => ({}));
					throw new Error(resData.error || `HTTP ${res.status}`);
				}
			} else {
				const newId = Math.random().toString(36).substring(2, 11);
				const finalJamMulai = matchedAbsensi?.jam_mulai || formData.jam_mulai || null;
				const finalJamSelesai = getTimeWIB(new Date());
				const finalDurasi = calculateDurationMinutes(finalJamMulai, finalJamSelesai);
				const isTL = !!formData.is_tugas_luar;
				const isKS = !!formData.is_kegiatan_sekolah;
				let finalKegiatan = formData.kegiatan || '';
				if (isKS && !finalKegiatan.includes('[Kegiatan Sekolah')) {
					finalKegiatan = `[Kegiatan Sekolah] ${finalKegiatan}`.trim();
				} else if (isTL && !finalKegiatan.includes('[Tugas Luar')) {
					finalKegiatan = `[Tugas Luar / Dinas Sekolah] ${finalKegiatan}`.trim();
				}

				const computedStatus = isKS
					? 'Kegiatan Sekolah'
					: isTL
					? 'Tugas Luar'
					: determineKBMStatus({
							jamMulai: finalJamMulai,
							jamSelesai: finalJamSelesai,
							durasiMenit: finalDurasi,
							tanggal: formData.tanggal,
							jamKe: formData.jam_ke,
					  });
				const finalStatus = saveAsDraftConflict
					? 'Draft Bentrok'
					: computedStatus || (isTL ? 'Tugas Luar' : 'Normal');

				const insertData = {
					id: newId,
					guru_id: userId || null,
					tanggal: formData.tanggal,
					jam_ke: formData.jam_ke || '',
					pertemuan_ke: formData.pertemuan_ke || '',
					kelas: formData.kelas,
					mapel: formData.mapel,
					metode: String(formData.metode || '').trim(),
					materi: formData.materi,
					kegiatan: finalKegiatan,
					hambatan: formData.hambatan || '',
					solusi: formData.solusi || '',
					tuntas: !!formData.tuntas,
					tahun_ajar: tahunAjarAktif,
					semester: semesterAktif,
					jam_mulai: finalJamMulai && String(finalJamMulai).trim() !== '' ? String(finalJamMulai).trim().slice(0, 8) : null,
					jam_selesai: finalJamSelesai && String(finalJamSelesai).trim() !== '' ? String(finalJamSelesai).trim().slice(0, 8) : null,
					durasi_menit: finalDurasi || 0,
					sesi_absensi_id: matchedAbsensi?.sesi_id || null,
					status_kehadiran: finalStatus,
				};

				if (saveAsDraftConflict) {
					insertData.status_verifikasi = 'draft_bentrok';
					insertData.konflik_dengan_id = conflictTargetSession?.id || null;
					insertData.catatan_admin = `Draft antrean bentrok dengan KBM ID ${conflictTargetSession?.id || '-'}`;
				}

				const res = await fetch('/api/jurnal', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					credentials: 'include',
					body: JSON.stringify({
						...insertData,
						is_tugas_luar: formData.is_tugas_luar,
						is_kegiatan_sekolah: formData.is_kegiatan_sekolah,
						tipe_agenda: formData.tipe_agenda,
						user_lat: userLocationStatus?.userLat,
						user_lng: userLocationStatus?.userLng,
						user_accuracy: userLocationStatus?.accuracy,
						save_as_draft: saveAsDraftConflict,
						conflict_ref_id: conflictTargetSession?.id,
					}),
				});
				if (!res.ok) {
					const resData = await res.json().catch(() => ({}));
					throw new Error(resData.error || `HTTP ${res.status}`);
				}
			}

			// Bersihkan draft jika mode tambah baru berhasil
			if (!isEditing) {
				localStorage.removeItem(JOURNAL_DRAFT_STORAGE_KEY);
				setRestoredFromDraft(false);
			}

			// Renomor ulang pertemuan berdasarkan tanggal (urutan kronologis)
			await renumberPertemuan(formData.kelas, formData.mapel);

			if (saveAsDraftConflict) {
				setIsModalOpen(false);
				await refreshJurnal();
				const guruLawan = conflictTargetSession?.users?.nama_lengkap || 'Guru lain';
				const mapelLawan = conflictTargetSession?.mapel || 'Mapel lain';
				const jamLawan = conflictTargetSession?.jam_ke || '-';

				// Gunakan nomor WA aduan yang diatur oleh admin (dengan fallback ke profil sekolah)
				let targetPhone = adminWaNumber || schoolProfile?.telepon || '082131028161';
				let targetContact = adminWaName || 'Admin';

				try {
					const waRes = await fetch('/api/settings?key=wa_admin_jurnal', { credentials: 'include' });
					if (waRes.ok) {
						const waData = await waRes.json();
						if (waData?.value?.no_wa) {
							targetPhone = waData.value.no_wa;
							if (waData.value.nama_kontak) targetContact = waData.value.nama_kontak;
						} else if (typeof waData?.value === 'string' && waData.value.trim()) {
							targetPhone = waData.value.trim();
						}
					}
				} catch (e) {
					console.warn('Gagal muat pengaturan WA:', e);
				}

				const cleanPhone = String(targetPhone).replace(/^0/, '62').replace(/\D/g, '');
				const waMsg = `Assalamu'alaikum ${targetContact}, saya (${userName || 'Guru'}) baru saja menyimpan jurnal KBM ${formData.mapel} di kelas ${formData.kelas} Jam ke-${formData.jam_ke} tanggal ${formData.tanggal} sebagai Antrean Bentrok. Di sistem terhalang KBM ${mapelLawan} (${guruLawan} - Jam ${jamLawan}). Mohon bantuannya untuk disesuaikan dan disahkan di sistem. Terima kasih!`;
				const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waMsg)}`;

				const waPrompt = await Swal.fire({
					icon: 'info',
					title: 'Tersimpan Sebagai Antrean!',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Jurnal KBM Anda berhasil disimpan sebagai <b>Antrean Verifikasi</b>.</p>
							<div class="p-3 bg-amber-50 border-2 border-[#0D0D0D] text-xs space-y-1">
								<p class="font-bold text-amber-900">⏳ Menunggu Pengesahan Admin</p>
								<p class="text-gray-700">Ketikan materi aman di sistem. Hak Bisaroh akan otomatis masuk ke rekap begitu Admin menyesuaikan jam KBM.</p>
							</div>
							<p class="text-xs text-gray-600 mt-2">
								Ingin segera mengabari <b>${targetContact} (${targetPhone})</b> sekarang lewat WhatsApp?
							</p>
						</div>
					`,
					showCancelButton: true,
					confirmButtonText: '📲 Kirim WhatsApp ke Admin',
					cancelButtonText: 'Selesai (Nanti Saja)',
					confirmButtonColor: '#25D366',
					cancelButtonColor: '#0D0D0D',
				});

				if (waPrompt.isConfirmed) {
					window.open(waUrl, '_blank');
				}
			} else {
				setIsModalOpen(false);
				await refreshJurnal();
				await Swal.fire({
					icon: 'success',
					title: 'Berhasil!',
					text: `Jurnal berhasil ${isEditing ? 'diperbarui' : 'disimpan'}`,
					timer: 2000,
					showConfirmButton: false,
					timerProgressBar: true,
				});
			}
		} catch (err) {
			console.error('Error simpan jurnal:', err);
			const isNetworkErr =
				err?.name === 'TypeError' &&
				String(err?.message || '').toLowerCase().includes('fetch');

			Swal.fire({
				icon: 'error',
				title: 'Gagal Menyimpan Jurnal',
				text: isNetworkErr
					? 'Koneksi ke server database (Supabase) terputus atau timeout. Pastikan koneksi internet stabil lalu coba tekan "Simpan Jurnal" kembali.'
					: err?.message || 'Gagal menyimpan data jurnal.',
				confirmButtonColor: '#E8451A',
			});
		} finally {
			setSaving(false);
		}
	};

	const filteredJournals = journals.filter((j) => {
		const matchKelas = filterKelas === 'Semua' || j.kelas === filterKelas;
		const matchTanggal = !filterTanggal || j.tanggal === filterTanggal;
		const matchSearch =
			searchQuery === '' ||
			[j.materi, j.kegiatan, j.mapel, j.kelas, j.hambatan, j.solusi]
				.filter(Boolean)
				.some((field) => field.toString().toLowerCase().includes(searchQuery.toLowerCase()));
		return matchKelas && matchTanggal && matchSearch;
	});

	// Jurnal berstatus antrean draft yang slotnya sudah bebas mandiri
	const freedDraftJournals = useMemo(() => {
		return (journals || []).filter(
			(j) =>
				(j.status_verifikasi === 'draft_bentrok' || String(j.status_kehadiran || '').toLowerCase().includes('draft bentrok')) &&
				j.slot_is_free
		);
	}, [journals]);

	if (loading) {
		return <Loader />;
	}

	const todayStr = getTodayDateString();
	const hasActiveFilters = Boolean(searchQuery || filterKelas !== 'Semua' || filterTanggal);

	return (
		<div className='min-h-[100dvh] bg-[var(--background)] theme-calm-nordic pb-12 font-sans'>
			{/* --- Header & Integrated Filter --- */}
			<header className='bg-white border-b-[3px] border-[#18181B]'>
				<div className='max-w-5xl mx-auto px-4 py-4 sm:py-5 flex flex-col gap-4'>
					{/* Top Bar: Back + Title + Period + Primary CTA */}
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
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
										Jurnal Guru
									</h1>
									<AcademicPeriodChip align='left' />
								</div>
								<div className='flex flex-wrap items-center gap-1.5 mt-1'>
									<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#EDEAE2] text-[#18181B]'>
										{journals.length} Total Catatan
									</span>
									<span className='text-xs font-bold text-[#18181B]/70'>
										Catatan aktivitas pembelajaran harian
									</span>
								</div>
							</div>
						</div>

						{userRole !== 'Kepala Sekolah' && (
							<div className='flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0'>
								{allMergedJadwal.length > 0 && (
									<button
										type='button'
										onClick={() => setIsJadwalPopupOpen(true)}
										className='w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[44px] bg-[#F2CC8F] hover:bg-[#e7bd79] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs sm:text-sm font-black uppercase tracking-wider cursor-pointer shrink-0'>
										<Calendar className='w-4 h-4' strokeWidth={2.5} />
										<span>Pilih Jadwal{jadwalHariIni.length > 0 ? ` (${jadwalHariIni.length})` : ''}</span>
									</button>
								)}
								<button
									type='button'
									onClick={() => handleOpenModal()}
									className='w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs sm:text-sm font-black uppercase tracking-wider cursor-pointer shrink-0'>
									<Plus className='w-4 h-4' strokeWidth={2.75} />
									<span>Buat Jurnal Baru</span>
								</button>
							</div>
						)}
					</div>

					{/* Search & Filter Container */}
					<div className='bg-[#F6F4EF] border-2 border-[#18181B] rounded-2xl p-3 sm:p-4 shadow-[3px_3px_0px_0px_#18181B] space-y-3'>
						<div className='grid grid-cols-1 md:grid-cols-12 gap-2.5'>
							{/* Search Input */}
							<div className='relative md:col-span-6'>
								<Search className='w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#18181B]/65 pointer-events-none' strokeWidth={2.5} />
								<input
									type='text'
									placeholder='Cari materi, mapel, kelas, atau kegiatan...'
									value={searchQuery}
									onChange={(e) => setSearchQuery(e.target.value)}
									className='w-full h-11 pl-10 pr-9 bg-white border-2 border-[#18181B] rounded-xl font-bold text-base sm:text-sm text-[#18181B] placeholder:text-[#18181B]/45 outline-none focus:shadow-[2px_2px_0px_0px_#18181B] transition-all'
								/>
								{searchQuery && (
									<button
										type='button'
										onClick={() => setSearchQuery('')}
										title='Hapus kata kunci'
										aria-label='Hapus kata kunci'
										className='absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-[#18181B] hover:bg-[#EDEAE2] rounded-lg cursor-pointer'>
										<X className='w-4 h-4' strokeWidth={2.5} />
									</button>
								)}
							</div>

							{/* Filter Tanggal */}
							<div className='md:col-span-3'>
								<input
									type='date'
									value={filterTanggal}
									onChange={(e) => setFilterTanggal(e.target.value)}
									aria-label='Filter Tanggal'
									className='neo-input !h-11 !py-2 bg-white text-base sm:text-sm font-bold cursor-pointer w-full'
								/>
							</div>

							{/* Filter Kelas */}
							<div className='relative md:col-span-3'>
								<select
									value={filterKelas}
									onChange={(e) => setFilterKelas(e.target.value)}
									aria-label='Filter Kelas'
									className='neo-input !h-11 !py-2 !pr-9 appearance-none bg-white text-base sm:text-sm font-bold cursor-pointer w-full'>
									<option value='Semua'>Semua Kelas</option>
									{pageFilterKelasList.map((k) => (
										<option key={k.id || (k.kelas || k.nama_kelas)} value={k.kelas || k.nama_kelas}>
											{k.kelas || k.nama_kelas}
										</option>
									))}
								</select>
								<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
							</div>
						</div>

						{/* Quick Presets & Status */}
						<div className='flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t-2 border-[#18181B]/10'>
							<div className='flex items-center gap-2 flex-wrap'>
								<span className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/65'>
									Filter Cepat:
								</span>
								<button
									type='button'
									onClick={() => setFilterTanggal(filterTanggal === todayStr ? '' : todayStr)}
									className={`px-3 py-1.5 min-h-[34px] border-2 border-[#18181B] rounded-xl text-[11px] font-black uppercase transition-all shadow-[2px_2px_0px_0px_#18181B] inline-flex items-center gap-1.5 cursor-pointer ${
										filterTanggal === todayStr
											? 'bg-[#18181B] text-white'
											: 'bg-white text-[#18181B] hover:bg-[#F2CC8F]'
									}`}>
									<Calendar className='w-3.5 h-3.5' strokeWidth={2.5} />
									<span>Hari Ini</span>
									{filterTanggal === todayStr && <Check className='w-3.5 h-3.5' strokeWidth={3} />}
								</button>
								{filterTanggal && (
									<button
										type='button'
										onClick={() => setFilterTanggal('')}
										className='px-2.5 py-1.5 min-h-[34px] bg-white hover:bg-[#FBEAE4] text-[#B44A2D] border-2 border-[#18181B] rounded-xl text-[11px] font-black uppercase cursor-pointer'>
										Semua Tanggal
									</button>
								)}
							</div>

							<div className='flex items-center gap-2'>
								<span className='bg-white px-3 py-1 rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] font-black text-[11px] text-[#18181B]'>
									{filteredJournals.length} Jurnal
								</span>
								{hasActiveFilters && (
									<button
										type='button'
										onClick={() => {
											setSearchQuery('');
											setFilterKelas('Semua');
											setFilterTanggal('');
										}}
										className='px-3 py-1.5 min-h-[34px] bg-[#E07A5F] hover:bg-[#d3674b] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] font-black text-[11px] uppercase inline-flex items-center gap-1 cursor-pointer'>
										<RotateCcw className='w-3 h-3' strokeWidth={2.5} />
										<span>Reset</span>
									</button>
								)}
							</div>
						</div>
					</div>
				</div>
			</header>

			<ArchiveBanner />

			<div className='max-w-5xl mx-auto px-4 pt-5 space-y-5'>
				{/* Banner Mode Kepsek */}
				{userRole === 'Kepala Sekolah' && (
					<div className='bg-[#6C91BF] text-[#18181B] p-4 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-center gap-3'>
							<div className='w-10 h-10 rounded-xl bg-white border-2 border-[#18181B] flex items-center justify-center shrink-0'>
								<GraduationCap className='w-5 h-5 text-[#18181B]' strokeWidth={2.5} />
							</div>
							<div>
								<div className='font-black text-xs sm:text-sm uppercase tracking-wider'>Supervisi Jurnal Mengajar Guru</div>
								<div className='text-xs font-bold text-[#18181B]/85'>Menampilkan seluruh histori jurnal mengajar harian guru secara lengkap (Mode Baca).</div>
							</div>
						</div>
						<span className='bg-white text-[#18181B] px-3 py-1 rounded-xl text-[11px] font-black uppercase border-2 border-[#18181B] w-fit shrink-0'>
							Read Only
						</span>
					</div>
				)}

				{/* Banner Pengesahan Mandiri Jurnal Bebas */}
				{freedDraftJournals.length > 0 && (
					<div className='border-2 border-[#18181B] bg-[#EAF7F0] rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_0px_#18181B] flex flex-col md:flex-row md:items-center justify-between gap-4'>
						<div className='flex items-start gap-3'>
							<div className='w-11 h-11 rounded-xl bg-[#52B788] border-2 border-[#18181B] flex items-center justify-center shrink-0 text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
								<Sparkles className='w-5 h-5' strokeWidth={2.5} />
							</div>
							<div className='space-y-1'>
								<div className='flex flex-wrap items-center gap-2'>
									<span className='px-2 py-0.5 rounded-md bg-[#18181B] text-white font-black text-[10px] uppercase tracking-wider'>
										Selesai Mandiri
									</span>
									<h3 className='font-black text-xs sm:text-sm text-[#18181B]'>
										Jadwal Bentrok Sudah Bebas ({freedDraftJournals.length} KBM Siap Disahkan)
									</h3>
								</div>
								<p className='text-xs font-medium text-[#18181B]/80 max-w-2xl leading-relaxed'>
									Slot jadwal yang sebelumnya bertabrakan kini sudah kosong. Segera sahkan jurnal agar tercatat aktif pada rekap dan hak bisyaroh.
								</p>
							</div>
						</div>
						<div className='shrink-0'>
							<button
								type='button'
								onClick={() => handleClaimFreed(freedDraftJournals[0].id, freedDraftJournals[0].mapel)}
								className='w-full md:w-auto px-4 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] font-black text-xs uppercase tracking-wider border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] transition-all cursor-pointer inline-flex items-center justify-center gap-2'>
								<CheckCircle2 className='w-4 h-4 shrink-0' strokeWidth={2.5} />
								<span>Sahkan ({freedDraftJournals[0].mapel} • Jam {freedDraftJournals[0].jam_ke})</span>
							</button>
						</div>
					</div>
				)}

				{/* Empty State */}
				{filteredJournals.length === 0 ? (
					<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] p-8 sm:p-12 text-center flex flex-col items-center justify-center'>
						<div className='w-16 h-16 bg-[#F2CC8F] border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] flex items-center justify-center mb-4 text-[#18181B]'>
							<BookOpen className='w-8 h-8' strokeWidth={2.5} />
						</div>
						<h3 className='text-lg sm:text-xl font-black text-[#18181B]'>
							{hasActiveFilters ? 'Tidak Ada Jurnal yang Cocok' : 'Belum Ada Catatan Jurnal'}
						</h3>
						<p className='text-xs sm:text-sm font-medium text-[#18181B]/75 max-w-md mt-1.5'>
							{hasActiveFilters
								? 'Coba ubah kata kunci pencarian, tanggal, atau pilihan kelas di filter atas.'
								: 'Catat aktivitas pembelajaran harian Anda untuk mendokumentasikan KBM di kelas.'}
						</p>
						{!hasActiveFilters && userRole !== 'Kepala Sekolah' && (
							<button
								type='button'
								onClick={() => handleOpenModal()}
								className='mt-5 inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] font-black text-xs sm:text-sm uppercase cursor-pointer transition-all'>
								<Plus className='w-4 h-4' strokeWidth={2.75} />
								<span>Buat Jurnal Pertama</span>
							</button>
						)}
					</div>
				) : (
					<div className='space-y-4'>
						{filteredJournals.map((journal) => {
							const isDraftBentrok =
								journal.status_verifikasi === 'draft_bentrok' ||
								String(journal.status_kehadiran || '').toLowerCase().includes('draft bentrok');
							const slotIsFree = journal.slot_is_free;
							const dateBadge = formatJournalDateBadge(journal.tanggal);
							const statusColor = isDraftBentrok
								? slotIsFree
									? 'bg-[#52B788]'
									: 'bg-[#F2CC8F]'
								: journal.tuntas
								? 'bg-[#52B788]'
								: 'bg-[#E07A5F]';

							return (
								<article
									key={journal.id}
									className={`bg-white rounded-2xl border-2 border-[#18181B] shadow-[4px_4px_0px_0px_#18181B] overflow-hidden transition-all ${
										isDraftBentrok && slotIsFree ? 'ring-2 ring-[#52B788] ring-offset-2' : ''
									}`}>
									{/* Top Status Accent Strip */}
									<div className={`h-2 w-full border-b-2 border-[#18181B] ${statusColor}`} />

									<div className='p-4 sm:p-5 space-y-4'>
										{/* Banner Khusus Antrean Draft Bentrok */}
										{isDraftBentrok && (
											<div
												className={`p-3.5 border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
													slotIsFree ? 'bg-[#EAF7F0]' : 'bg-[#FBF5E6]'
												}`}>
												<div className='space-y-1 text-xs'>
													<div className='flex items-center gap-2 flex-wrap'>
														<span
															className={`px-2 py-0.5 rounded-md font-black text-[10px] uppercase border border-[#18181B] inline-flex items-center gap-1 ${
																slotIsFree ? 'bg-[#52B788] text-[#18181B]' : 'bg-[#F2CC8F] text-[#18181B]'
															}`}>
															{slotIsFree ? <CheckCircle2 className='w-3 h-3' strokeWidth={2.5} /> : <Clock className='w-3 h-3' strokeWidth={2.5} />}
															<span>{slotIsFree ? 'Slot Jam Sudah Bebas' : 'Antrean Draft Bentrok'}</span>
														</span>
														<span className='font-black text-[#18181B] text-[11px] uppercase'>
															{slotIsFree ? 'Selesai Mandiri Antar Guru' : 'Menunggu Koordinasi / Admin'}
														</span>
													</div>
													<p className='font-medium text-[#18181B]/85 leading-relaxed'>
														{slotIsFree
															? `Tidak ada KBM lain di Jam ke-${journal.jam_ke}. Klik Sahkan Jurnal agar tercatat aktif.`
															: journal.active_overlap
															? `Masih bertabrakan dengan KBM ${journal.active_overlap.mapel} (${journal.active_overlap.users?.nama_lengkap || 'Guru lain'} - Jam ${journal.active_overlap.jam_ke}).`
															: 'Menunggu penyesuaian jam atau persetujuan resolusi oleh Admin.'}
													</p>
												</div>
												<div className='shrink-0'>
													{slotIsFree ? (
														<button
															type='button'
															onClick={() => handleClaimFreed(journal.id, journal.mapel)}
															className='w-full sm:w-auto px-3.5 py-2 min-h-[40px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] font-black text-xs uppercase border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap'>
															<CheckCircle2 className='w-3.5 h-3.5' strokeWidth={2.5} />
															<span>Sahkan Jurnal</span>
														</button>
													) : (
														<button
															type='button'
															onClick={() => handleOpenModal(journal)}
															className='w-full sm:w-auto px-3.5 py-2 min-h-[40px] bg-white hover:bg-[#F2CC8F] text-[#18181B] font-black text-xs uppercase border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap'>
															<Pencil className='w-3.5 h-3.5' strokeWidth={2.5} />
															<span>Sesuaikan Jam</span>
														</button>
													)}
												</div>
											</div>
										)}

										{/* Card Header: Date Badge + Mapel/Kelas + Action Buttons */}
										<div className='flex flex-col sm:flex-row sm:items-start justify-between gap-3'>
											<div className='flex items-start gap-3.5 min-w-0'>
												{/* Date Badge */}
												<div className='bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] p-2 min-w-[62px] text-center shrink-0'>
													<span className='text-2xl font-black text-[#18181B] block leading-none'>
														{dateBadge.day}
													</span>
													<span className='text-[10px] font-black text-[#18181B] uppercase tracking-wider mt-1 block bg-white border border-[#18181B] rounded px-1 py-0.5'>
														{dateBadge.monthShort}
													</span>
												</div>

												{/* Info Kelas, Mapel & Meta */}
												<div className='min-w-0 flex-1'>
													<div className='flex flex-wrap items-center gap-2'>
														<span className='px-2.5 py-1 rounded-lg bg-[#EDEAE2] border-2 border-[#18181B] text-xs font-black text-[#18181B] uppercase'>
															{journal.kelas}
														</span>
														<h2 className='text-base sm:text-lg font-black text-[#18181B] leading-snug break-words'>
															{journal.mapel}
														</h2>
													</div>

													<div className='flex flex-wrap items-center gap-1.5 mt-2 text-[11px] font-bold text-[#18181B]'>
														<span className='inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F6F4EF] border border-[#18181B] font-black'>
															<Clock className='w-3.5 h-3.5' strokeWidth={2.5} />
															<span>Jam ke-{journal.jam_ke}</span>
														</span>

														{journal.jam_mulai && journal.jam_selesai && (
															<span className='inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F6F4EF] border border-[#18181B]'>
																<Timer className='w-3.5 h-3.5' strokeWidth={2.5} />
																<span>
																	{journal.jam_mulai.slice(0, 5)}–{journal.jam_selesai.slice(0, 5)} ({formatDurationString(journal.durasi_menit || calculateDurationMinutes(journal.jam_mulai, journal.jam_selesai))})
																</span>
															</span>
														)}

														{journal.status_kehadiran && journal.status_kehadiran !== 'Normal' && (() => {
															const badge = getKBMStatusBadge(journal.status_kehadiran);
															return (
																<span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${badge.border} ${badge.bg} ${badge.text} text-[10px] font-black uppercase`}>
																	<span>{badge.icon}</span>
																	<span>{badge.label}</span>
																</span>
															);
														})()}

														{(userRole === 'Admin' || userRole === 'Kepala Sekolah') && (
															<span className='px-2.5 py-1 rounded-lg bg-[#18181B] text-white text-[10px] font-black uppercase'>
																ID Guru: {journal.guru_id || 'UNKNOWN'}
															</span>
														)}
													</div>
												</div>
											</div>

											{/* Action Buttons */}
											{userRole !== 'Kepala Sekolah' ? (
												<div className='flex items-center gap-2 shrink-0 self-end sm:self-start'>
													<button
														type='button'
														onClick={() => handleOpenModal(journal)}
														aria-label='Edit jurnal'
														title='Edit jurnal'
														className='w-11 h-11 rounded-xl bg-[#F6F4EF] hover:bg-[#6C91BF] text-[#18181B] border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center cursor-pointer'>
														<Pencil className='w-4 h-4' strokeWidth={2.5} />
													</button>
													<button
														type='button'
														onClick={() => handleDelete(journal.id)}
														aria-label='Hapus jurnal'
														title='Hapus jurnal'
														className='w-11 h-11 rounded-xl bg-[#FBEAE4] hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center cursor-pointer'>
														<Trash2 className='w-4 h-4' strokeWidth={2.5} />
													</button>
												</div>
											) : (
												<span className='px-3 py-1.5 rounded-xl bg-[#EDEAE2] border-2 border-[#18181B] text-[11px] font-black uppercase text-[#18181B] inline-flex items-center gap-1.5 shrink-0 self-start'>
													<Eye className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>Pantau</span>
												</span>
											)}
										</div>

										{/* Metadata Chips Row */}
										<div className='flex flex-wrap items-center gap-2'>
											{journal.pertemuan_ke && (
												<span className='px-3 py-1 rounded-lg bg-white border-2 border-[#18181B] text-[11px] font-black uppercase text-[#18181B]'>
													Pertemuan {journal.pertemuan_ke}
												</span>
											)}
											{journal.metode && (
												<span className='px-3 py-1 rounded-lg bg-[#EDEAE2] border-2 border-[#18181B] text-[11px] font-black text-[#18181B] inline-flex items-center gap-1.5'>
													<Target className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>{journal.metode}</span>
												</span>
											)}
											{journal.tuntas ? (
												<span className='px-3 py-1 rounded-lg bg-[#52B788] border-2 border-[#18181B] text-[11px] font-black uppercase text-[#18181B] inline-flex items-center gap-1'>
													<CheckCircle2 className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>Tuntas</span>
												</span>
											) : (
												<span className='px-3 py-1 rounded-lg bg-[#E07A5F] border-2 border-[#18181B] text-[11px] font-black uppercase text-[#18181B]'>
													Belum Tuntas
												</span>
											)}
										</div>

										{/* Materi, Kegiatan & Evaluasi */}
										<div className='border-t-2 border-dashed border-[#18181B]/25 pt-4 space-y-3'>
											<div className='bg-[#F6F4EF] border-2 border-[#18181B] rounded-xl p-3.5 sm:p-4'>
												<div className='flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#18181B]/65 mb-1.5'>
													<FileText className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>Materi Pokok</span>
												</div>
												<p className='text-sm sm:text-base font-black text-[#18181B] leading-relaxed'>
													{journal.materi}
												</p>
											</div>

											<div className='grid grid-cols-1 md:grid-cols-2 gap-3'>
												<div className='bg-white border-2 border-[#18181B] rounded-xl p-3.5 sm:p-4'>
													<div className='flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#18181B]/65 mb-1.5'>
														<Target className='w-3.5 h-3.5' strokeWidth={2.5} />
														<span>Kegiatan Pembelajaran</span>
													</div>
													<p className='text-xs sm:text-sm font-bold text-[#18181B] leading-relaxed'>
														{journal.kegiatan || '-'}
													</p>
												</div>

												<div className='bg-[#EDEAE2]/60 border-2 border-[#18181B] rounded-xl p-3.5 sm:p-4'>
													<div className='flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#18181B]/65 mb-1.5'>
														<Lightbulb className='w-3.5 h-3.5' strokeWidth={2.5} />
														<span>Evaluasi &amp; Tindak Lanjut</span>
													</div>
													<p className='text-xs sm:text-sm font-bold text-[#18181B] leading-relaxed'>
														{journal.hambatan ? `Hambatan: ${journal.hambatan}` : 'Tidak ada hambatan.'}
													</p>
													{journal.solusi && (
														<p className='text-xs sm:text-sm font-bold text-[#18181B] mt-2 pt-2 border-t border-dashed border-[#18181B]/30 inline-flex items-start gap-1.5'>
															<Check className='w-4 h-4 shrink-0 mt-0.5 text-[#2D7A58]' strokeWidth={2.5} />
															<span>Solusi: {journal.solusi}</span>
														</p>
													)}
												</div>
											</div>
										</div>
									</div>
								</article>
							);
						})}
					</div>
				)}
			</div>

			{/* MODAL FORM */}
			{isModalOpen && (
				<div className='fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#18181B]/60 backdrop-blur-sm'>
					<div className='bg-white w-full max-w-2xl border-2 border-[#18181B] rounded-2xl shadow-[6px_6px_0px_0px_#18181B] max-h-[92dvh] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex flex-col'>
						<form onSubmit={handleSubmit} className='flex flex-col'>
							<div className='sticky top-0 bg-[#EDEAE2] px-4 sm:px-6 py-4 border-b-2 border-[#18181B] flex justify-between items-center z-10'>
								<div>
									<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/65'>
										Formulir Dokumentasi KBM
									</p>
									<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight'>
										{isEditing ? 'Edit Jurnal Guru' : 'Buat Jurnal Baru'}
									</h2>
								</div>
								<button
									type='button'
									onClick={() => setIsModalOpen(false)}
									aria-label='Tutup formulir'
									className='w-11 h-11 flex items-center justify-center bg-white hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-colors cursor-pointer'>
									<X className='w-5 h-5' strokeWidth={2.5} />
								</button>
							</div>

							<div className='p-4 sm:p-6 space-y-5 bg-[#F6F4EF]'>
								{!isEditing && allMergedJadwal.length > 0 && (
									<div className='p-3 bg-[#EAF7F0] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] flex flex-wrap items-center justify-between gap-2 text-xs'>
										<span className='font-bold text-[#18181B] inline-flex items-center gap-1.5'>
											<Calendar className='w-4 h-4 shrink-0 text-[#2D7A58]' strokeWidth={2.5} />
											<span>Ingin mengisi kelas, mapel, dan jam sesuai jadwal mengajar?</span>
										</span>
										<button
											type='button'
											onClick={() => {
												setIsModalOpen(false);
												setIsJadwalPopupOpen(true);
											}}
											className='px-3 py-1.5 bg-[#F2CC8F] hover:bg-[#e7bd79] border-2 border-[#18181B] rounded-lg font-black uppercase text-[11px] text-[#18181B] cursor-pointer'>
											Pilih dari Jadwal
										</button>
									</div>
								)}
								{!isEditing && restoredFromDraft && (
									<div className='p-3.5 bg-[#FBF5E6] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] flex flex-wrap items-center justify-between gap-2 text-xs'>
										<span className='font-bold text-[#18181B] inline-flex items-center gap-1.5'>
											<FileText className='w-4 h-4 shrink-0' strokeWidth={2.5} />
											<span>Draft ketikan dari sesi sebelumnya otomatis dipulihkan.</span>
										</span>
										<button
											type='button'
											onClick={handleDiscardDraftAndReset}
											className='px-3 py-1.5 bg-white hover:bg-[#FBEAE4] border-2 border-[#18181B] rounded-lg font-black uppercase text-[11px] text-[#18181B] cursor-pointer'>
											Buang Draft &amp; Reset
										</button>
									</div>
								)}

								{/* Card Pilihan Tipe Agenda / Format Kegiatan */}
								<div className='p-4 bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] space-y-3'>
									<div className='flex items-center justify-between flex-wrap gap-2'>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider'>
											Tipe Agenda / Format Kegiatan
										</label>
										{(formData.is_tugas_luar || formData.is_kegiatan_sekolah) && (
											<span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-md border border-[#18181B] text-[#18181B] ${
												formData.is_kegiatan_sekolah ? 'bg-[#EDEAE2]' : 'bg-[#6C91BF]/35'
											}`}>
												Dispensasi Presensi Siswa
											</span>
										)}
									</div>

									<div className='grid grid-cols-1 sm:grid-cols-3 gap-2.5'>
										{/* 1. Reguler */}
										<button
											type='button'
											onClick={() => {
												setFormData((prev) => ({
													...prev,
													tipe_agenda: 'reguler',
													is_tugas_luar: false,
													is_kegiatan_sekolah: false,
													status_kehadiran: 'Normal',
												}));
											}}
											className={`p-3 border-2 rounded-xl text-left transition-all flex flex-col justify-between gap-2 cursor-pointer ${
												!formData.is_tugas_luar && !formData.is_kegiatan_sekolah
													? 'bg-[#F2CC8F] border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]'
													: 'bg-[#F6F4EF] border-[#18181B]/35 hover:border-[#18181B] hover:bg-white'
											}`}>
											<div className='flex items-center justify-between'>
												<div className='w-8 h-8 rounded-lg bg-white border-2 border-[#18181B] flex items-center justify-center text-[#18181B]'>
													<School className='w-4 h-4' strokeWidth={2.5} />
												</div>
												{!formData.is_tugas_luar && !formData.is_kegiatan_sekolah && (
													<Check className='w-4 h-4 text-[#18181B]' strokeWidth={3} />
												)}
											</div>
											<div>
												<div className='text-xs font-black uppercase tracking-tight text-[#18181B]'>
													KBM di Kelas
												</div>
												<div className='text-[11px] font-medium text-[#18181B]/75 leading-snug mt-0.5'>
													Tatap muka reguler, wajib presensi siswa
												</div>
											</div>
										</button>

										{/* 2. Tugas Luar */}
										<button
											type='button'
											onClick={() => {
												setFormData((prev) => ({
													...prev,
													tipe_agenda: 'tugas_luar',
													is_tugas_luar: true,
													is_kegiatan_sekolah: false,
													status_kehadiran: 'Tugas Luar',
													metode: prev.metode === 'Ceramah' ? 'Penugasan' : prev.metode,
												}));
											}}
											className={`p-3 border-2 rounded-xl text-left transition-all flex flex-col justify-between gap-2 cursor-pointer ${
												formData.is_tugas_luar
													? 'bg-[#6C91BF]/35 border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]'
													: 'bg-[#F6F4EF] border-[#18181B]/35 hover:border-[#18181B] hover:bg-white'
											}`}>
											<div className='flex items-center justify-between'>
												<div className='w-8 h-8 rounded-lg bg-white border-2 border-[#18181B] flex items-center justify-center text-[#18181B]'>
													<Briefcase className='w-4 h-4' strokeWidth={2.5} />
												</div>
												{formData.is_tugas_luar && (
													<Check className='w-4 h-4 text-[#18181B]' strokeWidth={3} />
												)}
											</div>
											<div>
												<div className='text-xs font-black uppercase tracking-tight text-[#18181B]'>
													Tugas Luar / Dinas
												</div>
												<div className='text-[11px] font-medium text-[#18181B]/75 leading-snug mt-0.5'>
													Rapat dinas, workshop, lomba santri
												</div>
											</div>
										</button>

										{/* 3. Kegiatan Sekolah */}
										<button
											type='button'
											onClick={() => {
												setFormData((prev) => ({
													...prev,
													tipe_agenda: 'kegiatan_sekolah',
													is_tugas_luar: false,
													is_kegiatan_sekolah: true,
													status_kehadiran: 'Kegiatan Sekolah',
												}));
											}}
											className={`p-3 border-2 rounded-xl text-left transition-all flex flex-col justify-between gap-2 cursor-pointer ${
												formData.is_kegiatan_sekolah
													? 'bg-[#EDEAE2] border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]'
													: 'bg-[#F6F4EF] border-[#18181B]/35 hover:border-[#18181B] hover:bg-white'
											}`}>
											<div className='flex items-center justify-between'>
												<div className='w-8 h-8 rounded-lg bg-white border-2 border-[#18181B] flex items-center justify-center text-[#18181B]'>
													<Flag className='w-4 h-4' strokeWidth={2.5} />
												</div>
												{formData.is_kegiatan_sekolah && (
													<Check className='w-4 h-4 text-[#18181B]' strokeWidth={3} />
												)}
											</div>
											<div>
												<div className='text-xs font-black uppercase tracking-tight text-[#18181B]'>
													Kegiatan Sekolah
												</div>
												<div className='text-[11px] font-medium text-[#18181B]/75 leading-snug mt-0.5'>
													Hari Santri, Upacara, Event PHBI/PHBN
												</div>
											</div>
										</button>
									</div>
								</div>

								{/* Baris 1: Kelas & Mapel (Pemicu Hitung Pertemuan) */}
								<div className='grid grid-cols-1 md:grid-cols-2 gap-3.5'>
									<div>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>
											Kelas
											{userRole === 'Guru' && teacherAssignments.length > 0 && (
												<span className='text-[10px] text-[#2D7A58] font-bold ml-1.5 lowercase tracking-normal'>(sesuai jadwal ajar)</span>
											)}
										</label>
										<div className='relative'>
											<select
												required
												value={formData.kelas}
												onChange={(e) => handleKelasChange(e.target.value)}
												className='neo-input !h-11 !py-2 !pr-9 appearance-none w-full bg-white text-base sm:text-sm font-bold cursor-pointer'>
												<option value=''>Pilih Kelas</option>
												{formKelasList.map((k) => (
													<option key={k.id || (k.kelas || k.nama_kelas)} value={k.kelas || k.nama_kelas}>
														{k.kelas || k.nama_kelas}
													</option>
												))}
											</select>
											<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
										</div>
									</div>
									<div>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>
											Mata Pelajaran
											{userRole === 'Guru' && teacherAssignments.length > 0 && (
												<span className='text-[10px] text-[#2D7A58] font-bold ml-1.5 lowercase tracking-normal'>(sesuai jadwal ajar)</span>
											)}
										</label>
										<div className='relative'>
											<select
												required
												value={formData.mapel}
												onChange={(e) => handleMapelChange(e.target.value)}
												className='neo-input !h-11 !py-2 !pr-9 appearance-none w-full bg-white text-base sm:text-sm font-bold cursor-pointer'>
												<option value=''>Pilih Mapel</option>
												{formMapelList.map((m) => (
													<option key={m.id || (m.mapel || m.nama_mapel)} value={m.mapel || m.nama_mapel}>
														{m.mapel || m.nama_mapel}
													</option>
												))}
											</select>
											<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
										</div>
									</div>
								</div>

								{/* Baris 2: Tanggal, Jam, Pertemuan */}
								<div className='grid grid-cols-1 sm:grid-cols-3 gap-3.5'>
									<div>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>Tanggal</label>
										<input
											type='date'
											required
											value={formData.tanggal}
											onChange={(e) => setFormData({ ...formData, tanggal: e.target.value })}
											className={`neo-input !h-11 !py-2 w-full text-base sm:text-sm font-bold cursor-pointer ${
												!isEditing && formData.tanggal && formData.tanggal !== getTodayDateString()
													? '!border-[#E07A5F] bg-[#FBEAE4]'
													: 'bg-white'
											}`}
										/>
										{!isEditing && formData.tanggal && formData.tanggal !== getTodayDateString() && (
											<div className='mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-[#B44A2D]'>
												<span className='inline-flex items-center gap-1'>
													<AlertTriangle className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>Bukan hari ini</span>
												</span>
												<button
													type='button'
													onClick={() => setFormData((prev) => ({ ...prev, tanggal: getTodayDateString() }))}
													className='px-2 py-0.5 bg-[#52B788] text-[#18181B] border border-[#18181B] rounded-md font-black uppercase text-[10px] cursor-pointer'>
													Set Hari Ini
												</button>
											</div>
										)}
									</div>
									<div>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>
											Jam Ke- {loadingConflictCheck && <span className='text-[10px] text-[#18181B]/60 lowercase animate-pulse font-normal'>(cek...)</span>}
										</label>
										<input
											type='text'
											required
											placeholder='Contoh: 1-2'
											value={formData.jam_ke}
											onChange={(e) => setFormData({ ...formData, jam_ke: e.target.value })}
											onBlur={() => setFormData((prev) => ({ ...prev, jam_ke: normalizeJamKe(prev.jam_ke) }))}
											className={`neo-input !h-11 !py-2 w-full text-base sm:text-sm font-bold ${
												currentJamConflict ? '!border-[#E07A5F] bg-[#FBEAE4] text-[#B44A2D]' : 'bg-white text-[#18181B]'
											}`}
										/>
										{currentJamConflict && (
											<div className='flex items-center gap-1 mt-1.5 text-[11px] font-black text-[#B44A2D]'>
												<AlertTriangle className='w-3.5 h-3.5 shrink-0' strokeWidth={2.5} />
												<span>Bentrok ({currentJamConflict.conflicts?.length > 0 ? `Jam ${currentJamConflict.conflicts.join(', ')}` : currentJamConflict.session.jam_ke})</span>
											</div>
										)}
									</div>
									<div>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>
											Pertemuan <span className='text-[10px] text-[#B44A2D]'>(Auto)</span>
										</label>
										<input
											type='text'
											placeholder='Auto'
											value={formData.pertemuan_ke}
											onChange={(e) => setFormData({ ...formData, pertemuan_ke: e.target.value })}
											className='neo-input !h-11 !py-2 w-full bg-[#EDEAE2] focus:bg-white text-base sm:text-sm font-black'
										/>
									</div>

									{/* BANNER KONFLIK JAM MENGAJAR */}
									{currentJamConflict && (
										<div className='col-span-1 sm:col-span-3 border-2 border-[#18181B] bg-[#FBEAE4] rounded-2xl p-3.5 sm:p-4 shadow-[3px_3px_0px_0px_#18181B] mt-1'>
											<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
												<div className='flex items-start gap-2.5 sm:gap-3'>
													<div className='w-9 h-9 rounded-xl bg-[#E07A5F] border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0 mt-0.5'>
														<AlertTriangle className='w-4 h-4' strokeWidth={2.5} />
													</div>
													<div className='space-y-1 text-xs'>
														<div className='flex flex-wrap items-center gap-2'>
															<span className='font-black text-[#18181B] text-xs sm:text-sm uppercase'>
																Konflik Jam Mengajar Terdeteksi
															</span>
															<span className='px-2 py-0.5 rounded-md bg-[#E07A5F] text-[#18181B] font-black text-[10px] uppercase border border-[#18181B]'>
																Jam ke-{formData.jam_ke}
															</span>
														</div>
														<p className='text-[#18181B]/85 leading-relaxed font-medium'>
															Jam ke-<b>{formData.jam_ke}</b> di kelas <b>{formData.kelas}</b> sudah terisi KBM{' '}
															<b>{currentJamConflict.session.mapel}</b> ({currentJamConflict.session.users?.nama_lengkap || 'Guru lain'} - Jam {currentJamConflict.session.jam_ke}).
														</p>
														<div className='flex items-center gap-1.5 pt-0.5 text-[11px] font-bold text-[#18181B]'>
															<Check className='w-4 h-4 text-[#2D7A58] shrink-0' strokeWidth={3} />
															<span>Ketikan Anda aman. Anda tetap dapat menyimpan antrean ini dan melaporkannya ke Admin via WhatsApp.</span>
														</div>
													</div>
												</div>
												<div className='shrink-0'>
													<span className='inline-block px-3 py-1 rounded-lg bg-[#52B788] text-[#18181B] font-black text-[11px] uppercase border-2 border-[#18181B]'>
														Antrean Diizinkan
													</span>
												</div>
											</div>
										</div>
									)}
								</div>

								{/* Waktu KBM Real-Time Card */}
								<div className='bg-white p-4 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] space-y-3'>
									<div className='flex items-center justify-between border-b-2 border-dashed border-[#18181B]/20 pb-2.5'>
										<div className='flex items-center gap-2'>
											<Clock className='w-4 h-4 text-[#18181B]' strokeWidth={2.5} />
											<span className='text-xs font-black uppercase tracking-wider text-[#18181B]'>Kehadiran KBM Real-Time</span>
										</div>
										<span className='text-[10px] font-black uppercase bg-[#18181B] text-white px-2 py-0.5 rounded-md'>Server Timestamp</span>
									</div>

									<div className='grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1'>
										{/* Jam Mulai */}
										<div className='bg-[#F6F4EF] p-3 rounded-xl border-2 border-[#18181B]'>
											<div className='text-[10px] font-black text-[#18181B]/65 uppercase flex items-center gap-1 mb-1'>
												<CheckCircle2 className='w-3.5 h-3.5 text-[#2D7A58]' strokeWidth={2.5} />
												<span>Mulai (Presensi)</span>
											</div>
											<div className='font-black text-sm text-[#18181B]'>
												{checkingAbsensi ? (
													<span className='text-xs text-[#18181B]/60 animate-pulse'>Memeriksa...</span>
												) : (matchedAbsensi?.jam_mulai || (isEditing && formData.jam_mulai)) ? (
													<span className='text-[#2D7A58] font-black'>{matchedAbsensi?.jam_mulai || formData.jam_mulai?.slice(0, 5)} WIB</span>
												) : (
													<span className='text-xs text-[#B44A2D] font-bold'>Belum Tercatat</span>
												)}
											</div>
										</div>

										{/* Jam Selesai */}
										<div className='bg-[#F6F4EF] p-3 rounded-xl border-2 border-[#18181B]'>
											<div className='text-[10px] font-black text-[#18181B]/65 uppercase flex items-center gap-1 mb-1'>
												<Flag className='w-3.5 h-3.5 text-[#18181B]' strokeWidth={2.5} />
												<span>Selesai (Simpan)</span>
											</div>
											<div className='font-black text-sm text-[#18181B]'>
												{isEditing && formData.jam_selesai ? (
													<span>{formData.jam_selesai?.slice(0, 5)} WIB</span>
												) : (
													<span>
														{currentTimeStr} WIB <span className='text-[10px] font-bold text-[#18181B]/60'>(Sekarang)</span>
													</span>
												)}
											</div>
										</div>

										{/* Estimasi Durasi */}
										<div className='bg-[#F6F4EF] p-3 rounded-xl border-2 border-[#18181B]'>
											<div className='text-[10px] font-black text-[#18181B]/65 uppercase flex items-center gap-1 mb-1'>
												<Timer className='w-3.5 h-3.5 text-[#18181B]' strokeWidth={2.5} />
												<span>Durasi KBM</span>
											</div>
											<div className='font-black text-sm text-[#18181B]'>
												{(() => {
													const start = matchedAbsensi?.jam_mulai || (isEditing && formData.jam_mulai) || null;
													const end = (isEditing && formData.jam_selesai) || currentTimeStr;
													if (!start) return <span className='text-xs text-[#18181B]/50'>-</span>;
													const dur = calculateDurationMinutes(start, end);
													return <span className={dur < 20 ? 'text-[#B44A2D]' : 'text-[#2D7A58]'}>{formatDurationString(dur, false)}</span>;
												})()}
											</div>
										</div>
									</div>

									{/* Status Audit & Jadwal Benchmark Real-Time */}
									{(() => {
										const start = matchedAbsensi?.jam_mulai || (isEditing && formData.jam_mulai) || null;
										const end = (isEditing && formData.jam_selesai) || currentTimeStr;
										const dur = calculateDurationMinutes(start, end);
										const liveStatus = formData.is_kegiatan_sekolah
											? 'Kegiatan Sekolah'
											: formData.is_tugas_luar
											? 'Tugas Luar'
											: determineKBMStatus({
													jamMulai: start,
													jamSelesai: end,
													durasiMenit: dur,
													tanggal: formData.tanggal,
													jamKe: formData.jam_ke,
													skipSusulanCheck: isEditing && !formData.status_kehadiran?.includes('Susulan'),
											  });
										const badge = getKBMStatusBadge(liveStatus);
										const sched = getExpectedScheduleTimes(formData.jam_ke, formData.tanggal);

										return (
											<div className={`p-3 rounded-xl border-2 ${badge.border} ${badge.bg} flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs`}>
												<div className='flex items-center gap-2'>
													<span className='font-bold text-[#18181B]/75'>Status Audit KBM:</span>
													<span className={`font-black ${badge.text} flex items-center gap-1.5`}>
														<span>{badge.icon}</span>
														<span>{badge.label}</span>
													</span>
												</div>
												{sched && (
													<div className='text-[11px] font-semibold text-[#18181B]/75'>
														Jadwal ({sched.isAhadSenin ? 'Ahad / Senin' : 'Reguler'}): <span className='font-black text-[#18181B]'>{sched.start} - {sched.end} WIB</span>
													</div>
												)}
											</div>
										);
									})()}

									{/* Notifikasi Presensi / Dispensasi */}
									{formData.is_kegiatan_sekolah ? (
										<div className='bg-[#EDEAE2] border-2 border-[#18181B] rounded-xl p-3 text-xs text-[#18181B] flex items-center gap-2.5'>
											<Flag className='w-4 h-4 shrink-0' strokeWidth={2.5} />
											<span className='font-bold leading-snug'>
												Dispensasi Presensi Siswa: Anda sedang mendampingi agenda Kegiatan Sekolah. Presensi mata pelajaran dibebaskan.
											</span>
										</div>
									) : formData.is_tugas_luar ? (
										<div className='bg-[#6C91BF]/20 border-2 border-[#18181B] rounded-xl p-3 text-xs text-[#18181B] flex items-center gap-2.5'>
											<Briefcase className='w-4 h-4 shrink-0' strokeWidth={2.5} />
											<span className='font-bold leading-snug'>
												Dispensasi Presensi Siswa: Anda sedang bertugas di luar sekolah. Presensi kehadiran siswa tidak wajib diisi.
											</span>
										</div>
									) : !isEditing && !checkingAbsensi && !matchedAbsensi && formData.kelas && formData.mapel && (
										<div className='bg-[#FBF5E6] border-2 border-[#18181B] rounded-xl p-3 text-xs text-[#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5'>
											<div className='flex items-center gap-2'>
												<Lightbulb className='w-4 h-4 shrink-0' strokeWidth={2.5} />
												<span className='font-bold'>Presensi siswa untuk kelas &amp; mapel ini belum tersimpan hari ini.</span>
											</div>
											<button
												type='button'
												onClick={() => {
													const url = `/absensi?kelas=${encodeURIComponent(formData.kelas || '')}&mapel=${encodeURIComponent(formData.mapel || '')}&jam_ke=${encodeURIComponent(formData.jam_ke || '')}&tanggal=${encodeURIComponent(formData.tanggal || '')}`;
													window.open(url, '_blank');
												}}
												className='bg-[#18181B] hover:bg-[#F2CC8F] text-white hover:text-[#18181B] px-3 py-2 min-h-[38px] rounded-xl font-black text-[11px] uppercase tracking-wider border-2 border-[#18181B] transition-colors shrink-0 inline-flex items-center justify-center gap-1 cursor-pointer'>
												<span>Buka Presensi Siswa</span>
												<ArrowUpRight className='w-3.5 h-3.5' strokeWidth={2.5} />
											</button>
										</div>
									)}
								</div>

								{/* Materi */}
								<div>
									<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>
										Materi Pembelajaran
									</label>
									<textarea
										rows='2'
										required
										placeholder='Apa materi yang diajarkan?'
										value={formData.materi}
										onChange={(e) => setFormData({ ...formData, materi: e.target.value })}
										className='neo-input w-full px-3.5 py-2.5 bg-white text-base sm:text-sm font-bold resize-none'
									/>
								</div>

								{/* Metode Pembelajaran */}
								<div>
									<div className='flex flex-wrap items-center justify-between gap-1 mb-2'>
										<label className='text-xs font-black text-[#18181B] uppercase tracking-wider inline-flex items-center gap-1.5'>
											<Target className='w-3.5 h-3.5' strokeWidth={2.5} />
											<span>Metode Pembelajaran</span>
										</label>
										<span className='text-[10px] text-[#18181B]/65 font-bold'>
											Klik chip untuk memilih satu / kombinasi
										</span>
									</div>
									<div className='flex flex-wrap gap-2 mb-2.5'>
										{METODE_OPTIONS.map((m) => {
											const MetodeIcon = m.icon;
											const selectedList = (formData.metode || '')
												.split(',')
												.map((s) => s.trim())
												.filter(Boolean);
											const isSelected = selectedList.includes(m.name);
											return (
												<button
													key={m.name}
													type='button'
													onClick={() => handleToggleMetode(m.name)}
													className={`px-3 py-1.5 min-h-[36px] border-2 border-[#18181B] rounded-xl text-xs font-black transition-all cursor-pointer inline-flex items-center gap-1.5 ${
														isSelected
															? 'bg-[#F2CC8F] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] -translate-y-0.5'
															: 'bg-white text-[#18181B]/80 hover:bg-[#FBF5E6]'
													}`}>
													<MetodeIcon className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>{m.name}</span>
													{isSelected && <Check className='w-3.5 h-3.5' strokeWidth={3} />}
												</button>
											);
										})}
									</div>
									<input
										type='text'
										required
										value={formData.metode || ''}
										onChange={(e) => setFormData({ ...formData, metode: e.target.value })}
										placeholder='Pilih chip di atas atau ketik metode kustom...'
										className='neo-input w-full !h-11 !py-2 bg-white text-base sm:text-sm font-bold'
									/>
								</div>

								{/* Detail Kegiatan */}
								<div className='space-y-3.5'>
									<div>
										<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>Kegiatan Pembelajaran</label>
										<textarea
											rows='3'
											placeholder='Deskripsi singkat aktivitas siswa...'
											value={formData.kegiatan}
											onChange={(e) => setFormData({ ...formData, kegiatan: e.target.value })}
											className='neo-input w-full px-3.5 py-2.5 bg-white text-base sm:text-sm font-bold resize-none'
										/>
									</div>

									<div className='grid grid-cols-1 md:grid-cols-2 gap-3.5'>
										<div>
											<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>Hambatan / Masalah</label>
											<textarea
												rows='2'
												placeholder='Kendala yang dihadapi...'
												value={formData.hambatan}
												onChange={(e) => setFormData({ ...formData, hambatan: e.target.value })}
												className='neo-input w-full px-3.5 py-2.5 bg-white text-base sm:text-sm font-bold resize-none'
											/>
										</div>
										<div>
											<label className='block text-xs font-black text-[#18181B] uppercase tracking-wider mb-1.5'>Solusi / Tindak Lanjut</label>
											<textarea
												rows='2'
												placeholder='Solusi yang dilakukan...'
												value={formData.solusi}
												onChange={(e) => setFormData({ ...formData, solusi: e.target.value })}
												className='neo-input w-full px-3.5 py-2.5 bg-white text-base sm:text-sm font-bold resize-none'
											/>
										</div>
									</div>
								</div>

								{/* Status Checkbox */}
								<div className='bg-white p-4 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3'>
									<div>
										<p className='font-black text-xs sm:text-sm text-[#18181B] uppercase tracking-wider'>Status Pembelajaran</p>
										<p className='text-xs text-[#18181B]/70 font-medium mt-0.5'>Apakah tujuan pembelajaran tercapai?</p>
									</div>
									<label className='relative inline-flex items-center cursor-pointer'>
										<input
											type='checkbox'
											checked={formData.tuntas}
											onChange={(e) => setFormData({ ...formData, tuntas: e.target.checked })}
											className='sr-only peer'
										/>
										<div className="w-14 h-8 bg-[#EDEAE2] border-2 border-[#18181B] rounded-full shadow-[2px_2px_0px_0px_#18181B] peer-focus:outline-none peer peer-checked:after:translate-x-[24px] after:content-[''] after:absolute after:top-[5px] after:left-[5px] after:bg-[#18181B] after:border after:border-[#18181B] after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#52B788] peer-checked:after:bg-white"></div>
										<span className='ml-3 text-xs sm:text-sm font-black text-[#18181B] uppercase tracking-wider min-w-[105px]'>
											{formData.tuntas ? 'Tuntas' : 'Belum Tuntas'}
										</span>
									</label>
								</div>

								{/* Geofence Status Badge */}
								{geofenceSettings?.enabled && (() => {
									const isCurrentTeacherExempted = Boolean(
										userId &&
										Array.isArray(geofenceSettings?.exempted_teachers) &&
										geofenceSettings.exempted_teachers.some((id) => String(id) === String(userId))
									);

									const GeoIcon = formData.is_kegiatan_sekolah
										? Flag
										: formData.is_tugas_luar
										? Briefcase
										: isCurrentTeacherExempted
										? ShieldCheck
										: !userLocationStatus?.checked
										? MapPin
										: userLocationStatus?.isInside
										? CheckCircle2
										: ShieldAlert;

									const geoCardClass = formData.is_kegiatan_sekolah
										? 'bg-[#EDEAE2]'
										: formData.is_tugas_luar
										? 'bg-[#6C91BF]/20'
										: isCurrentTeacherExempted
										? 'bg-[#EAF7F0]'
										: !userLocationStatus?.checked
										? 'bg-[#FBF5E6]'
										: userLocationStatus?.isInside
										? 'bg-[#EAF7F0]'
										: 'bg-[#FBEAE4]';

									return (
										<div className={`p-3.5 sm:p-4 border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[#18181B] ${geoCardClass}`}>
											<div className='flex items-start sm:items-center gap-3'>
												<div className='w-10 h-10 rounded-xl bg-white border-2 border-[#18181B] flex items-center justify-center shrink-0'>
													<GeoIcon className='w-5 h-5 text-[#18181B]' strokeWidth={2.5} />
												</div>
												<div>
													<p className='text-xs font-black uppercase tracking-wider'>
														{formData.is_kegiatan_sekolah
															? 'Mode Kegiatan Sekolah: Radius Dibebaskan'
															: formData.is_tugas_luar
															? 'Mode Tugas Luar: Radius Dibebaskan'
															: isCurrentTeacherExempted
															? 'Dispensasi GPS Aktif'
															: !userLocationStatus?.checked
															? `Validasi Lokasi: ${geofenceSettings.nama_lokasi || 'Area Sekolah'}`
															: userLocationStatus?.isInside
															? `Lokasi Terverifikasi (${formatDistance(userLocationStatus.distance)})`
															: `Di Luar Area Sekolah (${formatDistance(userLocationStatus.distance || 0)})`}
													</p>
													<p className='text-[11px] font-medium text-[#18181B]/75 mt-0.5'>
														{formData.is_kegiatan_sekolah
															? 'Agenda resmi kegiatan sekolah aktif. Radius geofence dinonaktifkan.'
															: formData.is_tugas_luar
															? 'Koordinat posisi GPS tetap dicatat untuk keperluan verifikasi laporan dinas.'
															: isCurrentTeacherExempted
															? 'Akun Anda memiliki izin pengecualian geofencing dari Administrator.'
															: !userLocationStatus?.checked
															? `Wajib berada dalam radius ${geofenceSettings.radius}m dari sekolah. Lokasi diverifikasi saat menyimpan.`
															: userLocationStatus?.isInside
															? `Posisi Anda memenuhi batas radius izin (${geofenceSettings.radius}m).`
															: `Posisi Anda melebihi batas radius izin (${geofenceSettings.radius}m).`}
													</p>
												</div>
											</div>
											{!formData.is_tugas_luar && !formData.is_kegiatan_sekolah && (!userLocationStatus?.isInside || isCurrentTeacherExempted) && (
												<button
													type='button'
													onClick={async () => {
														try {
															const c = await getPosition();
															const chk = isWithinGeofence(c.lat, c.lng, geofenceSettings.lat, geofenceSettings.lng, geofenceSettings.radius, c.accuracy);
															setUserLocationStatus({ ...chk, checked: true, userLat: c.lat, userLng: c.lng, accuracy: c.accuracy });
														} catch (e) {
															Swal.fire({
																icon: isCurrentTeacherExempted ? 'info' : 'warning',
																title: isCurrentTeacherExempted ? 'GPS Tidak Terbaca (Dispensasi Aktif)' : 'GPS Gagal',
																text: isCurrentTeacherExempted
																	? 'Sinyal GPS tidak terbaca, namun jurnal tetap dapat disimpan karena akun Anda memiliki dispensasi.'
																	: (e.message || 'Gagal membaca GPS perangkat Anda.'),
																confirmButtonColor: isCurrentTeacherExempted ? '#52B788' : '#E07A5F',
															});
														}
													}}
													disabled={gpsLoading}
													className='w-full sm:w-auto px-3.5 py-2 min-h-[40px] bg-white hover:bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl text-xs font-black uppercase shadow-[2px_2px_0px_0px_#18181B] transition-colors shrink-0 inline-flex items-center justify-center gap-1.5 cursor-pointer'>
													<LocateFixed className='w-3.5 h-3.5' strokeWidth={2.5} />
													<span>{gpsLoading ? 'Mengecek...' : userLocationStatus?.checked ? 'Cek Ulang GPS' : isCurrentTeacherExempted ? 'Tes Sinyal GPS' : 'Cek Posisi GPS'}</span>
												</button>
											)}
										</div>
									);
								})()}
							</div>

							<div className='sticky bottom-0 bg-white px-4 sm:px-6 py-3.5 border-t-2 border-[#18181B] flex flex-col-reverse sm:flex-row justify-end items-stretch sm:items-center gap-2.5'>
								<button
									type='button'
									onClick={() => setIsModalOpen(false)}
									className='w-full sm:w-auto px-5 py-2.5 min-h-[44px] bg-[#F6F4EF] hover:bg-[#EDEAE2] text-[#18181B] font-black border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-all uppercase tracking-wider text-xs sm:text-sm text-center cursor-pointer'>
									Batal
								</button>
								<button
									type='submit'
									disabled={saving}
									className={`w-full sm:w-auto px-6 py-2.5 min-h-[44px] font-black border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer ${
										currentJamConflict
											? 'bg-[#F2CC8F] text-[#18181B] hover:bg-[#e7bd79]'
											: 'bg-[#52B788] text-[#18181B] hover:bg-[#419e73]'
									}`}>
									{saving ? (
										<span>Menyimpan...</span>
									) : currentJamConflict ? (
										<>
											<Save className='w-4 h-4' strokeWidth={2.5} />
											<span>Simpan Antrean &amp; Lapor WA</span>
										</>
									) : (
										<>
											<Save className='w-4 h-4' strokeWidth={2.5} />
											<span>Simpan Jurnal</span>
										</>
									)}
								</button>
							</div>
						</form>
					</div>
				</div>
			)}

			<ModalPilihJadwal
				isOpen={isJadwalPopupOpen}
				onClose={(dontShowAgain = false) => {
					saveHideAutoJadwalPref(dontShowAgain);
					setIsJadwalPopupOpen(false);
				}}
				onSelectJadwal={handleSelectJadwal}
				mode='jurnal'
				todayDateStr={todayStr}
				jadwalHariIni={jadwalHariIni}
				allJadwal={allMergedJadwal}
				existingRecords={journals}
				initialDontShowAgain={hideAutoJadwalPopup}
			/>
		</div>
	);
}
