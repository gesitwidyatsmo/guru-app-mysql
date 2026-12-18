'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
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
import { DEFAULT_PROFIL_SEKOLAH, fetchSchoolProfile } from '@/lib/pdfKopSurat';

export default function JurnalPage() {
	const router = useRouter();
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery } = useAcademic();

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
		{ name: 'Ceramah', icon: '🗣️' },
		{ name: 'Diskusi', icon: '💬' },
		{ name: 'Praktikum', icon: '🔬' },
		{ name: 'Presentasi', icon: '📊' },
		{ name: 'Tanya Jawab', icon: '❓' },
		{ name: 'Penugasan', icon: '📝' },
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
		const current = (formData.metode || '')
			.split(',')
			.map((m) => m.trim())
			.filter(Boolean);
		let next;
		if (current.includes(methodName)) {
			next = current.filter((m) => m !== methodName);
		} else {
			next = [...current, methodName];
		}
		setFormData((prev) => ({
			...prev,
			metode: next.join(', ') || 'Ceramah',
		}));
	};

	// --- 1. FETCH DATA ---
	useEffect(() => {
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
				if (searchParams.get('action') === 'new') {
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
				}
			} catch (err) {
				console.error(err);
			} finally {
				setLoading(false);
			}
		};
		fetchData();
	}, []);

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

		if (userId && userRole) {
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
	}, [userId, userRole, tahunAjar, semester]);

	const refreshJurnal = async (uid = userId, role = userRole) => {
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

		// Filter berdasarkan tahun ajar & semester aktif terlebih dahulu
		const periodeFiltered = guruAssignments.filter(
			(a) => (!a.tahun_ajar || a.tahun_ajar === tahunAjar) &&
			       (!a.semester || Number(a.semester) === Number(semester))
		);

		return periodeFiltered.length > 0 ? periodeFiltered : guruAssignments;
	}, [userRole, guruAssignments, tahunAjar, semester]);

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
				if (formData.metode) cleanUpdates.metode = formData.metode;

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
					metode: formData.metode || 'Ceramah',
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

	return (
		<div className='min-h-screen bg-[#FFF5F0] bg-[url("data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9IiMwMDAwMDAiIGZpbGwtb3BhY2l0eT0iMC4xIi8+PC9zdmc+")] pb-20'>
			{/* Header Brutalist */}
			<div className='bg-[#E8451A] border-b-[4px] border-[#0D0D0D] pb-16 pt-10 px-4 sm:px-8 relative overflow-hidden'>
                {/* Decorative Elements */}
                <div className='absolute top-4 right-10 w-24 h-24 bg-[#F5C518] border-[4px] border-[#0D0D0D] rounded-full shadow-[4px_4px_0px_0px_#0D0D0D] rotate-12 hidden md:block'></div>
                <div className='absolute bottom-8 left-1/4 w-12 h-12 bg-[#00A693] border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] -rotate-12 hidden md:block'></div>

				<div className='max-w-5xl mx-auto relative z-10'>
					<div className='flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8'>
						<div className='flex flex-wrap items-center justify-between sm:justify-start gap-4'>
							<div className='flex items-center gap-3 sm:gap-4'>
								<button
									onClick={() => router.back()}
									className='p-2.5 sm:p-3 bg-white border-[3px] sm:border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] sm:shadow-[6px_6px_0px_0px_#0D0D0D] text-[#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[8px_8px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all rounded-none shrink-0'>
									<svg className='w-6 h-6 sm:w-8 sm:h-8' fill='none' stroke='currentColor' strokeWidth={4} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M15 19l-7-7 7-7'/></svg>
								</button>
								<div>
									<h1 className='text-3xl sm:text-4xl md:text-5xl font-black text-white uppercase tracking-widest drop-shadow-[4px_4px_0px_#0D0D0D] mb-1 sm:mb-2'>Jurnal Guru</h1>
									<p className='text-white font-black tracking-widest uppercase bg-[#0D0D0D] inline-block px-3 py-1 border-[2px] border-white text-xs sm:text-sm'>Catat aktivitas harian</p>
								</div>
							</div>
							<div className='shrink-0 ml-auto sm:ml-2'>
								<AcademicPeriodChip align='right' />
							</div>
						</div>
                        {userRole !== 'Kepala Sekolah' && (
                        <button
                            onClick={() => handleOpenModal()}
                            className='w-full md:w-auto bg-[#00A693] text-white px-6 sm:px-8 py-3.5 sm:py-4 font-black shadow-[6px_6px_0px_0px_#0D0D0D] border-[4px] border-[#0D0D0D] flex items-center justify-center gap-3 whitespace-nowrap uppercase tracking-widest hover:-translate-y-2 hover:-translate-x-2 hover:shadow-[10px_10px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all rounded-none text-base sm:text-lg'>
                            <svg className='w-6 h-6 sm:w-7 sm:h-7' fill='none' stroke='currentColor' viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' strokeWidth={4} d='M12 4v16m8-8H4'/></svg>
                            BUAT JURNAL BARU
                        </button>
                        )}
					</div>
				</div>
			</div>
			<ArchiveBanner />

			{userRole === 'Kepala Sekolah' && (
				<div className='max-w-5xl mx-auto px-4 sm:px-8 mt-6 relative z-20'>
					<div className='bg-[#6366F1] text-white p-4 border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-center gap-3'>
							<span className='text-2xl'>🎓</span>
							<div>
								<div className='font-black text-sm uppercase tracking-wider'>Supervisi Jurnal Mengajar Guru</div>
								<div className='text-xs font-bold opacity-90'>Menampilkan seluruh histori jurnal mengajar harian guru secara lengkap (Mode Baca).</div>
							</div>
						</div>
						<span className='bg-white text-[#0D0D0D] px-3 py-1 text-xs font-black uppercase border-[2px] border-[#0D0D0D] w-fit'>
							Read Only
						</span>
					</div>
				</div>
			)}

			{/* Search & Filter Bar (Overlapping) */}
            <div className='max-w-5xl mx-auto px-4 sm:px-8 -mt-8 relative z-20 mb-12'>
                <div className='bg-[#F5C518] p-5 border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D] space-y-3'>
                    <div className='flex flex-col md:flex-row gap-3 w-full'>
                        {/* Search Input */}
                        <div className='relative group flex-1'>
                            <div className='absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none'>
                                <svg className='w-6 h-6 text-[#0D0D0D]' fill='none' stroke='currentColor' viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' strokeWidth='4' d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z'></path></svg>
                            </div>
                            <input
                                type='text'
                                placeholder='CARI JURNAL...'
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className='neo-input w-full !pl-14 pr-10 py-3.5 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] outline-none rounded-none text-base'
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    title='Hapus kata kunci'
                                    className='absolute right-3 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-gray-400 hover:text-black font-black text-xs bg-gray-100 rounded-full cursor-pointer'>
                                    ✕
                                </button>
                            )}
                        </div>

                        {/* Filter Tanggal Harian */}
                        <div className='relative w-full md:w-56'>
                            <input
                                type='date'
                                value={filterTanggal}
                                onChange={(e) => setFilterTanggal(e.target.value)}
                                className='neo-input w-full px-3 py-3.5 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black shadow-[4px_4px_0px_0px_#0D0D0D] outline-none rounded-none text-sm cursor-pointer'
                            />
                        </div>

                        {/* Filter Kelas */}
                        <div className='relative w-full md:w-60'>
                            <select
                                value={filterKelas}
                                onChange={(e) => setFilterKelas(e.target.value)}
                                className='neo-input w-full pl-3 pr-10 py-3.5 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] outline-none appearance-none cursor-pointer rounded-none uppercase text-sm'>
                                <option value='Semua'>📂 SEMUA KELAS</option>
                                {pageFilterKelasList.map((k) => (
                                    <option key={k.id || (k.kelas || k.nama_kelas)} value={k.kelas || k.nama_kelas}>🏫 {k.kelas || k.nama_kelas}</option>
                                ))}
                            </select>
                            <div className='absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-[#0D0D0D] font-black text-xl'>▼</div>
                        </div>
                    </div>

                    {/* Quick Presets & Status */}
                    <div className='flex flex-wrap items-center justify-between gap-2 pt-2 border-t-[2px] border-[#0D0D0D]/20 text-xs font-black'>
                        <div className='flex items-center gap-2'>
                            <span className='uppercase text-[11px] text-[#0D0D0D]'>Filter Harian:</span>
                            <button
                                type='button'
                                onClick={() => {
                                    const today = getTodayDateString();
                                    setFilterTanggal(filterTanggal === today ? '' : today);
                                }}
                                className={`px-3 py-1 border-[2px] border-[#0D0D0D] rounded-none uppercase transition-all shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer ${
                                    filterTanggal === getTodayDateString()
                                        ? 'bg-[#0D0D0D] text-white'
                                        : 'bg-white text-[#0D0D0D] hover:bg-yellow-100'
                                }`}>
                                {filterTanggal === getTodayDateString() ? '✓ HARI INI' : 'HARI INI'}
                            </button>
                            {filterTanggal && (
                                <button
                                    type='button'
                                    onClick={() => setFilterTanggal('')}
                                    className='px-2 py-1 bg-white hover:bg-rose-100 text-rose-800 border-[2px] border-[#0D0D0D] rounded-none uppercase text-[10px] cursor-pointer'>
                                    Semua Tanggal
                                </button>
                            )}
                        </div>

                        <div className='flex items-center gap-2'>
                            <span className='bg-white px-3 py-1 border-[2px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] uppercase text-[11px]'>
                                {filteredJournals.length} JURNAL
                            </span>
                            {(searchQuery || filterKelas !== 'Semua' || filterTanggal) && (
                                <button
                                    type='button'
                                    onClick={() => {
                                        setSearchQuery('');
                                        setFilterKelas('Semua');
                                        setFilterTanggal('');
                                    }}
                                    className='bg-[#E8451A] text-white px-3 py-1 border-[2px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] uppercase text-[11px] hover:bg-[#d03a12] cursor-pointer'>
                                    ↺ RESET
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>

			{/* Timeline Content */}
			<div className='max-w-5xl mx-auto px-4 sm:px-8 relative z-10 space-y-8'>
				{/* BANNER REKOMENDASI PENGESAHAN MANDIRI JURNAL BEBAS */}
				{freedDraftJournals.length > 0 && (
					<div className='border-[4px] border-[#0D0D0D] bg-[#00E599] p-4 sm:p-5 shadow-[6px_6px_0px_0px_#0D0D0D] flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in duration-200'>
						<div className='flex items-start gap-3.5'>
							<span className='text-3xl sm:text-4xl'>🎉</span>
							<div className='space-y-1'>
								<div className='flex flex-wrap items-center gap-2'>
									<span className='px-2.5 py-0.5 bg-[#0D0D0D] text-white font-black text-xs uppercase tracking-wider'>
										SELESAI MANDIRI
									</span>
									<h3 className='font-black text-sm sm:text-base text-[#0D0D0D] uppercase tracking-wide'>
										Jadwal Bentrok Anda Sudah Bebas ({freedDraftJournals.length} KBM Siap Disahkan)
									</h3>
								</div>
								<p className='text-xs font-bold text-[#0D0D0D] max-w-2xl leading-relaxed'>
									Jadwal KBM yang sebelumnya bertabrakan kini telah kosong karena guru rekan telah menyesuaikan jam mengajarnya. Anda dapat langsung mengesahkan sekarang agar hak Bisaroh Anda aktif.
								</p>
							</div>
						</div>
						<div className='shrink-0 self-start md:self-center'>
							<button
								type='button'
								onClick={() => handleClaimFreed(freedDraftJournals[0].id, freedDraftJournals[0].mapel)}
								className='px-5 py-3 bg-white text-[#0D0D0D] font-black text-xs uppercase tracking-wider border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-y-0 transition-all cursor-pointer whitespace-nowrap'
							>
								✅ Sahkan Sekarang ({freedDraftJournals[0].mapel} - Jam {freedDraftJournals[0].jam_ke})
							</button>
						</div>
					</div>
				)}

				{filteredJournals.length === 0 ? (
					<div className='bg-white shadow-[8px_8px_0px_0px_#0D0D0D] border-[4px] border-[#0D0D0D] p-16 text-center flex flex-col items-center justify-center relative overflow-hidden'>
						<div className='absolute -top-10 -right-10 w-40 h-40 bg-[#F5C518] rounded-full border-[4px] border-[#0D0D0D] opacity-50'></div>
						<div className='absolute -bottom-10 -left-10 w-40 h-40 bg-[#00A693] border-[4px] border-[#0D0D0D] rotate-45 opacity-50'></div>
						
						<div className='w-28 h-28 bg-[#FFF5F0] border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] flex items-center justify-center mx-auto mb-8 relative z-10 transform -rotate-3 hover:rotate-0 transition-transform'>
							<svg className='w-16 h-16 text-[#E8451A]' fill='none' stroke='currentColor' strokeWidth={4} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253'/></svg>
						</div>
						<h3 className='text-3xl sm:text-4xl font-black text-[#0D0D0D] mb-4 uppercase tracking-widest relative z-10'>BELUM ADA JURNAL</h3>
						<p className='text-[#0D0D0D] font-bold text-lg relative z-10 bg-[#F5C518] px-4 py-2 border-[3px] border-[#0D0D0D]'>Silakan buat jurnal baru untuk mencatat kegiatan hari ini.</p>
					</div>
				) : (
					<div className='space-y-12'>
						{filteredJournals.map((journal) => {
							const isDraftBentrok =
								journal.status_verifikasi === 'draft_bentrok' ||
								String(journal.status_kehadiran || '').toLowerCase().includes('draft bentrok');
							const slotIsFree = journal.slot_is_free;

							return (
							<div
								key={journal.id}
								className={`bg-white rounded-none border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D] hover:-translate-y-2 hover:-translate-x-2 hover:shadow-[12px_12px_0px_0px_#0D0D0D] transition-all relative group ${
									isDraftBentrok && slotIsFree ? 'ring-4 ring-[#00E599]' : ''
								}`}>
								
								{/* Status Strip */}
								<div
									className={`absolute left-0 top-0 bottom-0 w-4 border-r-[4px] border-[#0D0D0D] ${
										isDraftBentrok
											? slotIsFree
												? 'bg-[#00E599]'
												: 'bg-[#F5C518]'
											: journal.tuntas
											? 'bg-[#00A693]'
											: 'bg-[#E8451A]'
									}`}></div>

								<div className='pl-6 sm:pl-8 py-6 pr-6'>
									{/* BANNER NOTIFIKASI KHUSUS JURNAL ANTREAN DRAFT BENTROK */}
									{isDraftBentrok && (
										<div
											className={`mb-6 p-4 border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
												slotIsFree ? 'bg-emerald-100' : 'bg-amber-100'
											}`}
										>
											<div className='space-y-1 text-xs'>
												<div className='flex items-center gap-2'>
													<span
														className={`px-2 py-0.5 font-black text-[10px] uppercase border border-[#0D0D0D] ${
															slotIsFree
																? 'bg-[#00E599] text-[#0D0D0D]'
																: 'bg-[#F5C518] text-[#0D0D0D]'
														}`}
													>
														{slotIsFree ? '🟢 Slot Jam Sudah Bebas!' : '⏳ Antrean Draft Bentrok'}
													</span>
													<span className='font-black text-[#0D0D0D] text-[11px] uppercase'>
														{slotIsFree
															? 'Selesai Mandiri Antar Guru'
															: 'Menunggu Koordinasi / Admin'}
													</span>
												</div>
												<p className={`font-bold ${slotIsFree ? 'text-emerald-950' : 'text-amber-950'}`}>
													{slotIsFree
														? `Tidak ada KBM lain di Jam ke-${journal.jam_ke}. Klik Sahkan Jurnal agar hak Bisaroh Anda segera aktif.`
														: journal.active_overlap
														? `Masih bertabrakan dengan KBM ${journal.active_overlap.mapel} (${journal.active_overlap.users?.nama_lengkap || 'Guru lain'} - Jam ${journal.active_overlap.jam_ke}). Silakan koordinasi atau tunggu verifikasi Admin.`
														: 'Menunggu penyesuaian jam atau persetujuan resolusi oleh Admin.'}
												</p>
											</div>
											<div className='shrink-0 self-start sm:self-center'>
												{slotIsFree ? (
													<button
														type='button'
														onClick={() => handleClaimFreed(journal.id, journal.mapel)}
														className='px-4 py-2 bg-[#00E599] text-[#0D0D0D] font-black text-xs uppercase tracking-wider border-[3px] border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer whitespace-nowrap'
													>
														✅ Sahkan Jurnal Sekarang
													</button>
												) : (
													<button
														type='button'
														onClick={() => handleOpenModal(journal)}
														className='px-3.5 py-2 bg-white text-[#0D0D0D] font-black text-xs uppercase tracking-wider border-[2px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 transition-all cursor-pointer whitespace-nowrap'
													>
														✏️ Sesuaikan Jam
													</button>
												)}
											</div>
										</div>
									)}
									<div className='flex flex-col lg:flex-row justify-between items-start gap-6 mb-8'>
										<div className='flex flex-col sm:flex-row items-start sm:items-center gap-6'>
											{/* Date Badge (Offset/Popping out slightly) */}
											{(() => {
												const dateBadge = formatJournalDateBadge(journal.tanggal);
												return (
													<div className='bg-[#F5C518] border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] p-3 min-w-[90px] text-center transform -rotate-3 hover:rotate-0 transition-all'>
														<span className='text-4xl font-black text-[#0D0D0D] block leading-none'>{dateBadge.day}</span>
														<span className='text-xs font-black text-[#0D0D0D] uppercase tracking-widest mt-1 block bg-white border-2 border-[#0D0D0D] py-1'>{dateBadge.monthShort}</span>
													</div>
												);
											})()}

											{/* Info Utama */}
											<div>
												<div className='text-xl sm:text-2xl font-black text-[#0D0D0D] uppercase tracking-widest flex items-center gap-3 flex-wrap'>
													<span className='bg-white px-3 py-1 border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D]'>{journal.kelas}</span>
													<span className='bg-white px-3 py-1 border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D]'>{journal.mapel}</span>
												</div>
												<div className='text-xs font-bold text-[#0D0D0D] flex flex-wrap items-center gap-3 mt-4'>
													<span className='flex items-center gap-2 bg-white px-3 py-1.5 border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] uppercase font-black'>
														<svg className='w-5 h-5 text-[#E8451A]' fill='none' stroke='currentColor' strokeWidth={4} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z'></path></svg>
														JAM KE-{journal.jam_ke}
													</span>
													{journal.jam_mulai && journal.jam_selesai && (
														<span className='flex items-center gap-1.5 bg-[#FFF5F0] px-3 py-1.5 border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] text-xs font-black text-[#0D0D0D]'>
															<span>🕒</span> {journal.jam_mulai.slice(0, 5)} - {journal.jam_selesai.slice(0, 5)} ({formatDurationString(journal.durasi_menit || calculateDurationMinutes(journal.jam_mulai, journal.jam_selesai))})
														</span>
													)}
													{journal.status_kehadiran && journal.status_kehadiran !== 'Normal' && (
														(() => {
															const badge = getKBMStatusBadge(journal.status_kehadiran);
															return (
																<span className={`flex items-center gap-1 px-2.5 py-1.5 border-[2px] ${badge.border} ${badge.bg} ${badge.text} text-[11px] font-black uppercase tracking-wider shadow-[2px_2px_0px_0px_#0D0D0D]`}>
																	<span>{badge.icon}</span> {badge.label}
																</span>
															);
														})()
													)}
													{(userRole === 'Admin' || userRole === 'Kepala Sekolah') && <span className='text-[10px] font-black uppercase text-white bg-[#0D0D0D] px-3 py-1.5 border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D]'>ID Guru: {journal.guru_id || 'UNKNOWN'}</span>}
												</div>
											</div>
										</div>

										{/* Action Buttons */}
										{userRole !== 'Kepala Sekolah' ? (
											<div className='flex gap-3 shrink-0 self-start sm:self-auto'>
												<button
													onClick={() => handleOpenModal(journal)}
													className='p-3 bg-[#2F80ED] text-white border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all'
													title='Edit'>
													<svg className='w-6 h-6' fill='none' stroke='currentColor' strokeWidth={3} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z'/></svg>
												</button>
												<button
													onClick={() => handleDelete(journal.id)}
													className='p-3 bg-[#E8451A] text-white border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all'
													title='Hapus'>
													<svg className='w-6 h-6' fill='none' stroke='currentColor' strokeWidth={3} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16'/></svg>
												</button>
											</div>
										) : (
											<span className='px-3 py-1.5 bg-white border-[3px] border-[#0D0D0D] text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] text-[#6366F1] flex items-center gap-1.5 shrink-0 self-start sm:self-auto'>
												👁️ Pantau
											</span>
										)}
									</div>

									<div className='flex flex-wrap gap-3 mb-8'>
										{/* Badge Pertemuan */}
										{journal.pertemuan_ke && <span className='px-4 py-2 bg-white text-[#0D0D0D] text-xs font-black uppercase tracking-widest border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] transform rotate-1'>PERTEMUAN {journal.pertemuan_ke}</span>}

										{/* Badge Metode Pembelajaran */}
										{journal.metode && (
											<span className='px-4 py-2 bg-purple-100 text-purple-950 text-xs font-black uppercase tracking-widest border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center gap-1.5'>
												<span>🎯</span> {journal.metode}
											</span>
										)}

										{journal.tuntas ? (
											<span className='px-4 py-2 bg-[#00A693] text-white text-xs font-black uppercase tracking-widest border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] transform -rotate-1'>TUNTAS</span>
										) : (
											<span className='px-4 py-2 bg-[#E8451A] text-white text-xs font-black uppercase tracking-widest border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] transform -rotate-1'>BELUM TUNTAS</span>
										)}
									</div>

									<div className='border-t-[4px] border-dashed border-[#0D0D0D] pt-8'>
										<div className='mb-8'>
											<h4 className='text-xs font-black text-white uppercase tracking-widest mb-3 bg-[#0D0D0D] inline-block px-4 py-2 transform -skew-x-6'>📝 MATERI POKOK</h4>
											<p className='text-[#0D0D0D] font-bold text-xl leading-relaxed bg-[#FFF5F0] border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] p-5'>{journal.materi}</p>
										</div>

										<div className='grid grid-cols-1 md:grid-cols-2 gap-8'>
											<div className='bg-white p-6 border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] relative'>
												<div className='absolute -top-5 -right-5 text-4xl transform rotate-12 bg-[#F5C518] rounded-full border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] w-12 h-12 flex items-center justify-center'>🎯</div>
												<h4 className='text-[10px] font-black text-white uppercase tracking-widest mb-4 bg-[#0D0D0D] px-3 py-1.5 inline-block'>KEGIATAN</h4>
												<p className='text-base text-[#0D0D0D] font-bold'>{journal.kegiatan || '-'}</p>
											</div>
											<div className='bg-[#FFF5F0] p-6 border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] relative mt-4 md:mt-0'>
												<div className='absolute -top-5 -right-5 text-4xl transform -rotate-12 bg-[#E8451A] rounded-full border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] w-12 h-12 flex items-center justify-center'>💡</div>
												<div className='mb-3'>
													<h4 className='text-[10px] font-black text-white uppercase tracking-widest bg-[#0D0D0D] px-3 py-1.5 inline-block'>EVALUASI / CATATAN</h4>
												</div>
												<p className='text-sm text-[#0D0D0D] font-bold mt-2'>{journal.hambatan ? `Hambatan: ${journal.hambatan}` : 'Tidak ada hambatan.'}</p>
												{journal.solusi && (
													<p className='text-sm text-[#0D0D0D] font-bold mt-3 pt-3 border-t-[3px] border-dashed border-[#0D0D0D]'>✅ Solusi: {journal.solusi}</p>
												)}
											</div>
										</div>
									</div>
								</div>
							</div>
						);
					})}
					</div>
				)}
			</div>

			{/* MODAL FORM */}
			{isModalOpen && (
				<div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0D0D]/60 backdrop-blur-sm'>
					<div className='bg-white w-full max-w-2xl border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D] max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in duration-200 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] rounded-none'>
						<form onSubmit={handleSubmit}>
							<div className='sticky top-0 bg-[#F5C518] px-8 py-5 border-b-[4px] border-[#0D0D0D] flex justify-between items-center z-10'>
								<h2 className='text-2xl font-black text-[#0D0D0D] uppercase tracking-widest'>{isEditing ? 'EDIT JURNAL' : 'JURNAL BARU'}</h2>
								<button
									type='button'
									onClick={() => setIsModalOpen(false)}
									className='w-10 h-10 flex items-center justify-center bg-white border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:bg-[#E8451A] hover:text-white transition-colors rounded-none'>
									<svg className='w-6 h-6' fill='none' stroke='currentColor' strokeWidth={3} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M6 18L18 6M6 6l12 12'/></svg>
								</button>
							</div>

							<div className='p-8 space-y-6 bg-[#FFF5F0]'>
								{!isEditing && restoredFromDraft && (
									<div className='p-3 bg-amber-100 border-[3px] border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] flex flex-wrap items-center justify-between gap-2 text-xs'>
										<span className='font-bold text-[#0D0D0D]'>
											📝 Draft ketikan dari sesi sebelumnya otomatis dipulihkan.
										</span>
										<button
											type='button'
											onClick={handleDiscardDraftAndReset}
											className='px-3 py-1 bg-white border-[2px] border-[#0D0D0D] font-black uppercase text-[11px] hover:bg-rose-100 cursor-pointer'
										>
											Buang Draft & Reset
										</button>
									</div>
								)}
								{/* Card Pilihan Tipe Agenda / Format Kegiatan */}
								<div className='p-4 bg-white border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] space-y-3'>
									<div className='flex items-center justify-between flex-wrap gap-2'>
										<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-wider'>
											Tipe Agenda / Format Kegiatan
										</label>
										{(formData.is_tugas_luar || formData.is_kegiatan_sekolah) && (
											<span className={`text-[10px] font-black uppercase px-2 py-0.5 border border-[#0D0D0D] ${
												formData.is_kegiatan_sekolah ? 'bg-purple-600 text-white' : 'bg-[#2F80ED] text-white'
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
											className={`p-3 border-[3px] text-left transition-all rounded-none flex flex-col justify-between gap-1.5 cursor-pointer ${
												!formData.is_tugas_luar && !formData.is_kegiatan_sekolah
													? 'bg-[#F5C518] border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] translate-x-[-1px] translate-y-[-1px]'
													: 'bg-white border-[#0D0D0D]/40 hover:border-[#0D0D0D] hover:bg-gray-50'
											}`}>
											<div className='flex items-center justify-between'>
												<span className='text-xl'>🏫</span>
												{!formData.is_tugas_luar && !formData.is_kegiatan_sekolah && (
													<span className='w-2.5 h-2.5 bg-[#0D0D0D] rounded-full'></span>
												)}
											</div>
											<div>
												<div className='text-xs font-black uppercase tracking-tight text-[#0D0D0D]'>
													KBM di Kelas
												</div>
												<div className='text-[10px] font-medium text-gray-700 leading-tight mt-0.5'>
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
											className={`p-3 border-[3px] text-left transition-all rounded-none flex flex-col justify-between gap-1.5 cursor-pointer ${
												formData.is_tugas_luar
													? 'bg-[#EBF5FF] border-[#2F80ED] shadow-[3px_3px_0px_0px_#2F80ED] translate-x-[-1px] translate-y-[-1px]'
													: 'bg-white border-[#0D0D0D]/40 hover:border-[#0D0D0D] hover:bg-gray-50'
											}`}>
											<div className='flex items-center justify-between'>
												<span className='text-xl'>✈️</span>
												{formData.is_tugas_luar && (
													<span className='w-2.5 h-2.5 bg-[#2F80ED] rounded-full'></span>
												)}
											</div>
											<div>
												<div className='text-xs font-black uppercase tracking-tight text-[#0D0D0D]'>
													Tugas Luar / Dinas
												</div>
												<div className='text-[10px] font-medium text-gray-700 leading-tight mt-0.5'>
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
											className={`p-3 border-[3px] text-left transition-all rounded-none flex flex-col justify-between gap-1.5 cursor-pointer ${
												formData.is_kegiatan_sekolah
													? 'bg-[#F3E8FF] border-purple-600 shadow-[3px_3px_0px_0px_#9333EA] translate-x-[-1px] translate-y-[-1px]'
													: 'bg-white border-[#0D0D0D]/40 hover:border-[#0D0D0D] hover:bg-gray-50'
											}`}>
											<div className='flex items-center justify-between'>
												<span className='text-xl'>🎪</span>
												{formData.is_kegiatan_sekolah && (
													<span className='w-2.5 h-2.5 bg-purple-600 rounded-full'></span>
												)}
											</div>
											<div>
												<div className='text-xs font-black uppercase tracking-tight text-[#0D0D0D]'>
													Kegiatan Sekolah
												</div>
												<div className='text-[10px] font-medium text-gray-700 leading-tight mt-0.5'>
													Hari Santri, Upacara, Event PHBI/PHBN
												</div>
											</div>
										</button>
									</div>
								</div>

								{/* Baris 1: Kelas & Mapel (Pemicu Hitung Pertemuan) */}
								<div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
									<div>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>
											Kelas
											{userRole === 'Guru' && teacherAssignments.length > 0 && (
												<span className='text-[10px] text-[#00A693] font-bold ml-1.5 lowercase tracking-normal'>(sesuai jadwal ajar)</span>
											)}
										</label>
										<div className='relative'>
											<select
												required
												value={formData.kelas}
												onChange={(e) => handleKelasChange(e.target.value)}
												className='neo-input appearance-none w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none uppercase cursor-pointer'>
												<option value=''>PILIH KELAS</option>
												{formKelasList.map((k) => (
													<option key={k.id || (k.kelas || k.nama_kelas)} value={k.kelas || k.nama_kelas}>{k.kelas || k.nama_kelas}</option>
												))}
											</select>
											<div className='absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-[#0D0D0D] font-bold'>▼</div>
										</div>
									</div>
									<div>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>
											Mata Pelajaran
											{userRole === 'Guru' && teacherAssignments.length > 0 && (
												<span className='text-[10px] text-[#00A693] font-bold ml-1.5 lowercase tracking-normal'>(sesuai jadwal ajar)</span>
											)}
										</label>
										<div className='relative'>
											<select
												required
												value={formData.mapel}
												onChange={(e) => handleMapelChange(e.target.value)}
												className='neo-input appearance-none w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none uppercase cursor-pointer'>
												<option value=''>PILIH MAPEL</option>
												{formMapelList.map((m) => (
													<option key={m.id || (m.mapel || m.nama_mapel)} value={m.mapel || m.nama_mapel}>{m.mapel || m.nama_mapel}</option>
												))}
											</select>
											<div className='absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-[#0D0D0D] font-bold'>▼</div>
										</div>
									</div>
								</div>

								{/* Baris 2: Tanggal, Jam, Pertemuan */}
								<div className='grid grid-cols-1 md:grid-cols-3 gap-4'>
									<div>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>Tanggal</label>
										<input
											type='date'
											required
											value={formData.tanggal}
											onChange={(e) => setFormData({ ...formData, tanggal: e.target.value })}
											className={`neo-input w-full px-4 py-3 bg-white border-[3px] ${
												!isEditing && formData.tanggal && formData.tanggal !== getTodayDateString()
													? 'border-[#E8451A] bg-amber-50'
													: 'border-[#0D0D0D]'
											} text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none cursor-pointer`}
										/>
										{!isEditing && formData.tanggal && formData.tanggal !== getTodayDateString() && (
											<div className='mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-[#E8451A]'>
												<span>⚠️ Bukan tanggal hari ini</span>
												<button
													type='button'
													onClick={() => setFormData((prev) => ({ ...prev, tanggal: getTodayDateString() }))}
													className='px-2 py-0.5 bg-[#00E599] text-[#0D0D0D] border border-[#0D0D0D] font-black uppercase text-[10px] cursor-pointer hover:bg-emerald-300'
												>
													Set Hari Ini
												</button>
											</div>
										)}
									</div>
									<div>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>
											Jam Ke- {loadingConflictCheck && <span className='text-[10px] text-gray-500 lowercase animate-pulse font-normal'>(cek...)</span>}
										</label>
										<input
											type='text'
											required
											placeholder='Contoh: 1-2'
											value={formData.jam_ke}
											onChange={(e) => setFormData({ ...formData, jam_ke: e.target.value })}
											onBlur={() => setFormData((prev) => ({ ...prev, jam_ke: normalizeJamKe(prev.jam_ke) }))}
											className={`neo-input w-full px-4 py-3 bg-white border-[3px] ${currentJamConflict ? 'border-[#E8451A] bg-rose-50 text-[#E8451A]' : 'border-[#0D0D0D] text-[#0D0D0D]'} font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none`}
										/>
										{currentJamConflict && (
											<div className='flex items-center gap-1 mt-1.5 text-[11px] font-black text-[#E8451A] uppercase tracking-wider'>
												<span>⚠️</span>
												<span>Bentrok ({currentJamConflict.conflicts?.length > 0 ? `Jam ${currentJamConflict.conflicts.join(', ')}` : currentJamConflict.session.jam_ke})</span>
											</div>
										)}
									</div>
									<div>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>
											Pertemuan <span className='text-[10px] text-[#E8451A]'>(Auto)</span>
										</label>
										<input
											type='text'
											placeholder='Auto'
											value={formData.pertemuan_ke}
											onChange={(e) => setFormData({ ...formData, pertemuan_ke: e.target.value })}
											className='neo-input w-full px-4 py-3 bg-[#E8E8E8] border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-white outline-none rounded-none'
										/>
									</div>

									{/* BANNER KONFLIK JAM MENGAJAR (Full-Width Responsive Span 3 Kolom) */}
									{currentJamConflict && (
										<div className='col-span-1 md:col-span-3 border-[3px] border-[#0D0D0D] bg-[#FFF8E7] p-3.5 sm:p-4 shadow-[4px_4px_0px_0px_#E8451A] animate-in fade-in duration-200 mt-1'>
											<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
												<div className='flex items-start gap-2.5 sm:gap-3'>
													<div className='p-1.5 sm:p-2 bg-[#E8451A] border-[2px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] text-white shrink-0 mt-0.5'>
														<svg className='w-4 h-4 sm:w-5 sm:h-5' fill='none' stroke='currentColor' viewBox='0 0 24 24' strokeWidth='2.5'>
															<path strokeLinecap='round' strokeLinejoin='round' d='M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z' />
														</svg>
													</div>
													<div className='space-y-1 text-xs'>
														<div className='flex flex-wrap items-center gap-2'>
															<span className='font-black text-[#0D0D0D] text-xs sm:text-sm uppercase tracking-wide'>
																Konflik Jam Mengajar Terdeteksi!
															</span>
															<span className='px-2 py-0.5 bg-[#E8451A] text-white font-black text-[10px] uppercase border border-[#0D0D0D]'>
																Jam ke-{formData.jam_ke}
															</span>
														</div>
														<p className='text-gray-800 leading-relaxed font-medium'>
															Jam ke-<b>{formData.jam_ke}</b> di kelas <b>{formData.kelas}</b> sudah terisi KBM{' '}
															<b className='text-[#0D0D0D]'>{currentJamConflict.session.mapel}</b> ({currentJamConflict.session.users?.nama_lengkap || 'Guru lain'} - Jam {currentJamConflict.session.jam_ke}).
														</p>
														<div className='flex items-center gap-1.5 pt-1 text-[11px] font-bold text-[#0D0D0D]'>
															<span className='text-emerald-700 font-black text-sm'>✓</span>
															<span>
																Ketikan Anda aman. Anda tetap dapat menyimpan antrean ini dan melaporkannya ke Admin via WhatsApp.
															</span>
														</div>
													</div>
												</div>
												<div className='shrink-0 self-start sm:self-center'>
													<span className='inline-block px-3 py-1 bg-[#00E599] text-[#0D0D0D] font-black text-[11px] uppercase border-[2px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D]'>
														Antrean Diizinkan
													</span>
												</div>
											</div>
										</div>
									)}
								</div>

								{/* Waktu KBM Real-Time Card */}
								<div className='bg-white p-4 border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] space-y-3'>
									<div className='flex items-center justify-between border-b-[2px] border-dashed border-[#0D0D0D] pb-2'>
										<div className='flex items-center gap-2'>
											<span className='text-base'>⏱️</span>
											<span className='text-xs font-black uppercase tracking-wider text-[#0D0D0D]'>Kehadiran KBM Real-Time</span>
										</div>
										<span className='text-[10px] font-black uppercase bg-[#0D0D0D] text-white px-2 py-0.5'>Server Timestamp</span>
									</div>

									<div className='grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1'>
										{/* Jam Mulai */}
										<div className='bg-[#FFF5F0] p-2.5 border-[2px] border-[#0D0D0D]'>
											<div className='text-[10px] font-black text-gray-600 uppercase flex items-center gap-1 mb-1'>
												<span>🟢</span> Mulai (Presensi Siswa)
											</div>
											<div className='font-black text-sm text-[#0D0D0D]'>
												{checkingAbsensi ? (
													<span className='text-xs text-gray-500 animate-pulse'>Memeriksa...</span>
												) : (matchedAbsensi?.jam_mulai || (isEditing && formData.jam_mulai)) ? (
													<span className='text-[#00A693] font-black'>{matchedAbsensi?.jam_mulai || formData.jam_mulai?.slice(0, 5)} WIB</span>
												) : (
													<span className='text-xs text-red-600 font-bold'>Belum Tercatat</span>
												)}
											</div>
										</div>

										{/* Jam Selesai */}
										<div className='bg-[#FFF5F0] p-2.5 border-[2px] border-[#0D0D0D]'>
											<div className='text-[10px] font-black text-gray-600 uppercase flex items-center gap-1 mb-1'>
												<span>🏁</span> Selesai (Simpan Jurnal)
											</div>
											<div className='font-black text-sm text-[#0D0D0D]'>
												{isEditing && formData.jam_selesai ? (
													<span>{formData.jam_selesai?.slice(0, 5)} WIB</span>
												) : (
													<span className='text-[#2F80ED]'>{currentTimeStr} WIB <span className='text-[9px] font-bold text-gray-500'>(Sekarang)</span></span>
												)}
											</div>
										</div>

										{/* Estimasi Durasi */}
										<div className='bg-[#FFF5F0] p-2.5 border-[2px] border-[#0D0D0D]'>
											<div className='text-[10px] font-black text-gray-600 uppercase flex items-center gap-1 mb-1'>
												<span>⏳</span> Durasi KBM
											</div>
											<div className='font-black text-sm text-[#0D0D0D]'>
												{(() => {
													const start = matchedAbsensi?.jam_mulai || (isEditing && formData.jam_mulai) || null;
													const end = (isEditing && formData.jam_selesai) || currentTimeStr;
													if (!start) return <span className='text-xs text-gray-500'>-</span>;
													const dur = calculateDurationMinutes(start, end);
													return <span className={dur < 20 ? 'text-[#E8451A]' : 'text-[#00A693]'}>{formatDurationString(dur, false)}</span>;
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
											<div className={`p-2.5 border-[2px] ${badge.border} ${badge.bg} flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs`}>
												<div className='flex items-center gap-2'>
													<span className='font-bold text-gray-700'>Status Audit KBM:</span>
													<span className={`font-black ${badge.text} flex items-center gap-1.5`}>
														<span>{badge.icon}</span> {badge.label}
													</span>
												</div>
												{sched && (
													<div className='text-[11px] font-semibold text-gray-600'>
														Alokasi Jadwal ({sched.isAhadSenin ? 'Ahad / Senin' : 'Reguler'}): <span className='font-bold text-[#0D0D0D]'>{sched.start} - {sched.end} WIB</span>
													</div>
												)}
											</div>
										);
									})()}

									{/* Notifikasi Presensi Siswa Belum Diisi / Info Tugas Luar / Kegiatan Sekolah */}
									{formData.is_kegiatan_sekolah ? (
										<div className='bg-purple-50 border-[2px] border-purple-500 p-2.5 text-xs text-purple-950 flex items-center gap-2'>
											<span className='text-base'>🎪</span>
											<span className='font-bold leading-tight'>
												Dispensasi Presensi Siswa: Anda sedang mengikuti / mendampingi agenda Kegiatan Sekolah (Hari Santri, Event, Upacara, dll). Presensi mata pelajaran dibebaskan.
											</span>
										</div>
									) : formData.is_tugas_luar ? (
										<div className='bg-blue-50 border-[2px] border-blue-500 p-2.5 text-xs text-blue-950 flex items-center gap-2'>
											<span className='text-base'>✈️</span>
											<span className='font-bold leading-tight'>
												Dispensasi Presensi Siswa: Anda sedang bertugas di luar sekolah. Presensi kehadiran siswa di kelas tidak wajib diisi.
											</span>
										</div>
									) : !isEditing && !checkingAbsensi && !matchedAbsensi && formData.kelas && formData.mapel && (
										<div className='bg-amber-50 border-[2px] border-[#F5C518] p-2.5 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2'>
											<div className='flex items-center gap-2'>
												<span className='text-base'>💡</span>
												<span>Presensi siswa untuk kelas & mapel ini belum tersimpan hari ini.</span>
											</div>
											<button
												type='button'
												onClick={() => {
													const url = `/absensi?kelas=${encodeURIComponent(formData.kelas || '')}&mapel=${encodeURIComponent(formData.mapel || '')}&jam_ke=${encodeURIComponent(formData.jam_ke || '')}&tanggal=${encodeURIComponent(formData.tanggal || '')}`;
													window.open(url, '_blank');
												}}
												className='bg-[#0D0D0D] text-white px-3 py-1 font-black text-[11px] uppercase tracking-wider border-[2px] border-[#0D0D0D] hover:bg-[#F5C518] hover:text-[#0D0D0D] transition-colors shrink-0 text-center cursor-pointer'>
												Buka Presensi Siswa ↗
											</button>
										</div>
									)}
								</div>

								{/* Materi */}
								<div>
									<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>Materi Pembelajaran</label>
									<textarea
										rows='2'
										required
										placeholder='Apa materi yang diajarkan?'
										value={formData.materi}
										onChange={(e) => setFormData({ ...formData, materi: e.target.value })}
										className='neo-input w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none resize-none'></textarea>
								</div>

								{/* Metode Pembelajaran */}
								<div>
									<div className='flex items-center justify-between mb-2'>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest'>
											🎯 Metode Pembelajaran
										</label>
										<span className='text-[10px] text-gray-500 font-bold'>
											(Klik chip untuk memilih satu / kombinasi)
										</span>
									</div>
									<div className='flex flex-wrap gap-2 mb-2.5'>
										{METODE_OPTIONS.map((m) => {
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
													className={`px-3 py-1.5 border-[2px] border-[#0D0D0D] text-xs font-black uppercase transition-all cursor-pointer flex items-center gap-1.5 ${
														isSelected
															? 'bg-[#F5C518] text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] -translate-y-0.5'
															: 'bg-white text-gray-700 hover:bg-yellow-100 shadow-[1px_1px_0px_0px_#0D0D0D]'
													}`}>
													<span>{m.icon}</span>
													<span>{m.name}</span>
													{isSelected && <span className='text-xs font-black'>✓</span>}
												</button>
											);
										})}
									</div>
									<input
										type='text'
										value={formData.metode || ''}
										onChange={(e) => setFormData({ ...formData, metode: e.target.value })}
										placeholder='Pilih chip di atas atau ketik metode kustom...'
										className='neo-input w-full px-4 py-2.5 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none text-xs sm:text-sm'
									/>
								</div>

								{/* Detail Kegiatan */}
								<div className='space-y-4'>
									<div>
										<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>Kegiatan Pembelajaran</label>
										<textarea
											rows='3'
											placeholder='Deskripsi singkat aktivitas siswa...'
											value={formData.kegiatan}
											onChange={(e) => setFormData({ ...formData, kegiatan: e.target.value })}
											className='neo-input w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none resize-none'></textarea>
									</div>

									<div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
										<div>
											<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>Hambatan / Masalah</label>
											<textarea
												rows='2'
												placeholder='Kendala yang dihadapi...'
												value={formData.hambatan}
												onChange={(e) => setFormData({ ...formData, hambatan: e.target.value })}
												className='neo-input w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none resize-none'></textarea>
										</div>
										<div>
											<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-widest mb-2'>Solusi / Tindak Lanjut</label>
											<textarea
												rows='2'
												placeholder='Solusi yang dilakukan...'
												value={formData.solusi}
												onChange={(e) => setFormData({ ...formData, solusi: e.target.value })}
												className='neo-input w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-bold shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] focus:bg-[#F5C518] outline-none rounded-none resize-none'></textarea>
										</div>
									</div>
								</div>

								{/* Status Checkbox */}
								<div className='bg-white p-4 border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4'>
									<div>
										<p className='font-black text-[#0D0D0D] uppercase tracking-widest'>Status Pembelajaran</p>
										<p className='text-xs text-[#0D0D0D] font-bold mt-1'>Apakah tujuan pembelajaran tercapai?</p>
									</div>
									<label className='relative inline-flex items-center cursor-pointer'>
										<input
											type='checkbox'
											checked={formData.tuntas}
											onChange={(e) => setFormData({ ...formData, tuntas: e.target.checked })}
											className='sr-only peer'
										/>
										<div className="w-16 h-8 bg-white border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] peer-focus:outline-none rounded-none peer peer-checked:after:translate-x-[26px] peer-checked:after:border-[#0D0D0D] after:content-[''] after:absolute after:top-[4px] after:left-[4px] after:bg-[#0D0D0D] after:border-[#0D0D0D] after:border after:rounded-none after:h-6 after:w-6 after:transition-all peer-checked:bg-[#00A693] peer-checked:after:bg-white"></div>
										<span className='ml-4 text-sm font-black text-[#0D0D0D] uppercase tracking-widest min-w-[120px]'>{formData.tuntas ? 'TUNTAS' : 'BELUM TUNTAS'}</span>
									</label>
								</div>

								{/* Geofence Status Badge */}
								{geofenceSettings?.enabled && (() => {
									const isCurrentTeacherExempted = Boolean(
										userId &&
										Array.isArray(geofenceSettings?.exempted_teachers) &&
										geofenceSettings.exempted_teachers.some((id) => String(id) === String(userId))
									);

									return (
										<div className={`p-4 border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
											formData.is_kegiatan_sekolah
												? 'bg-purple-100 text-purple-950 border-purple-600'
												: formData.is_tugas_luar
												? 'bg-blue-100 text-blue-950 border-blue-600'
												: isCurrentTeacherExempted
												? 'bg-teal-50 text-teal-950 border-teal-600'
												: !userLocationStatus?.checked
												? 'bg-yellow-100 text-[#0D0D0D]'
												: userLocationStatus?.isInside
												? 'bg-emerald-100 text-emerald-950'
												: 'bg-rose-100 text-rose-950'
										}`}>
											<div className='flex items-center gap-3'>
												<span className='text-2xl'>
													{formData.is_kegiatan_sekolah
														? '🎪'
														: formData.is_tugas_luar
														? '✈️'
														: isCurrentTeacherExempted
														? '🛡️'
														: !userLocationStatus?.checked
														? '📍'
														: userLocationStatus?.isInside
														? '✅'
														: '🚫'}
												</span>
												<div>
													<p className='text-xs font-black uppercase tracking-wider'>
														{formData.is_kegiatan_sekolah
															? 'Mode Kegiatan Sekolah: Batasan Radius Sekolah Dibebaskan'
															: formData.is_tugas_luar
															? 'Mode Tugas Luar: Batasan Radius Sekolah Dibebaskan'
															: isCurrentTeacherExempted
															? 'Dispensasi GPS Aktif: Batasan Radius Sekolah Dibebaskan'
															: !userLocationStatus?.checked
															? `Validasi Lokasi: ${geofenceSettings.nama_lokasi || 'Area Sekolah'}`
															: userLocationStatus?.isInside
															? `Lokasi Terverifikasi (${formatDistance(userLocationStatus.distance)})`
															: `Di Luar Area Sekolah (${formatDistance(userLocationStatus.distance || 0)})`}
													</p>
													<p className='text-[11px] font-medium opacity-85'>
														{formData.is_kegiatan_sekolah
															? 'Anda sedang mengikuti agenda resmi kegiatan sekolah (Hari Santri / Pawai / Upacara / Event). Radius geofence dinonaktifkan.'
															: formData.is_tugas_luar
															? 'Anda sedang berdinas di luar sekolah. Koordinat posisi GPS Anda tetap dicatat untuk keperluan verifikasi laporan dinas.'
															: isCurrentTeacherExempted
															? 'Akun Anda memiliki izin pengecualian geofencing dari Administrator. Anda dapat menyimpan jurnal tanpa dibatasi jarak radius sekolah.'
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
																confirmButtonColor: isCurrentTeacherExempted ? '#00A693' : '#E8451A',
															});
														}
													}}
													disabled={gpsLoading}
													className='px-3 py-1.5 bg-white border-2 border-black text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] hover:bg-yellow-300 transition-colors shrink-0'>
													{gpsLoading ? 'Mengecek...' : userLocationStatus?.checked ? 'Cek Ulang GPS' : isCurrentTeacherExempted ? 'Tes Sinyal GPS (Opsional)' : 'Cek Posisi GPS'}
												</button>
											)}
										</div>
									);
								})()}
							</div>

							<div className='sticky bottom-0 bg-[#F5C518] px-4 sm:px-8 py-3.5 sm:py-4 border-t-[4px] border-[#0D0D0D] flex flex-col-reverse sm:flex-row justify-end items-stretch sm:items-center gap-2.5 sm:gap-4'>
								<button
									type='button'
									onClick={() => setIsModalOpen(false)}
									className='neo-btn-outline w-full sm:w-auto bg-white text-[#0D0D0D] px-6 py-3 font-black shadow-[4px_4px_0px_0px_#0D0D0D] border-[3px] border-[#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all rounded-none uppercase tracking-widest text-xs sm:text-sm text-center'>
									BATAL
								</button>
								<button
									type='submit'
									disabled={saving}
									className={`neo-btn-primary w-full sm:w-auto px-6 sm:px-8 py-3.5 font-black shadow-[4px_4px_0px_0px_#0D0D0D] border-[3px] border-[#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all rounded-none uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm flex items-center justify-center gap-2 ${
										currentJamConflict
											? 'bg-[#00E599] text-[#0D0D0D] hover:bg-[#00c784]'
											: 'bg-[#0D0D0D] text-white hover:bg-[#E8451A]'
									}`}>
									{saving ? (
										'MENYIMPAN...'
									) : currentJamConflict ? (
										<>
											<span className='text-base'>💾</span>
											<span>SIMPAN ANTREAN &amp; LAPOR WA</span>
										</>
									) : (
										'SIMPAN JURNAL'
									)}
								</button>
							</div>
						</form>
					</div>
				</div>
			)}
		</div>
	);
}
