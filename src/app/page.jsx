'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Loader from './components/loading';
import Swal from 'sweetalert2';
import { useLogout } from '@/hooks/useLogout';
import StatistikCards from './components/dashboard/StatistikCards';
import QuickActions from './components/dashboard/QuickActions';
import MenuUtama from './components/dashboard/MenuUtama';
import Leaderboard from './components/dashboard/Leaderboard';
import JadwalWidget from './components/dashboard/JadwalWidget';
import ModalVerifikasiJadwal from './components/ModalVerifikasiJadwal';
import NotificationBell from './components/dashboard/NotificationBell';
import DashboardCharts from './components/dashboard/DashboardCharts';
import AcademicPeriodChip, { ArchiveBanner } from './components/AcademicPeriodChip';
import { useAcademic } from '@/context/AcademicContext';
import { getTodayDateString } from '@/lib/dateUtils';
import { computeJadwalFingerprint } from '@/lib/jadwalUtils';
import { AlertTriangle, ArrowRight, Award, CheckCircle2, ClipboardCheck, LogOut, Search, Settings, Star, Users } from 'lucide-react';

export default function Home() {
	const { tahunAjar, tahunAjarAktif, buildPeriodeQuery, isLoading: isAcademicLoading } = useAcademic();
	const activeTahunAjar = tahunAjar || tahunAjarAktif || '';
	const [stat, setStat] = useState({
		siswa: 0,
		mapel: 0,
		kelas: 0,
		jurnal: 0,
	});

	const [userId, setUserId] = useState('');
	const [userRole, setUserRole] = useState(null);
	const [userName, setUserName] = useState('');
	const [waliKelasData, setWaliKelasData] = useState(null);

	const [allUserJadwal, setAllUserJadwal] = useState([]);
	const [jadwalHariIni, setJadwalHariIni] = useState([]);
	const [jurnalHariIni, setJurnalHariIni] = useState([]);
	const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
	const [isJadwalVerified, setIsJadwalVerified] = useState(true);
	const [isVerifyHiddenForever, setIsVerifyHiddenForever] = useState(false);
	const [confirmingJadwal, setConfirmingJadwal] = useState(false);
	const didPromptVerifyRef = useRef(false);
	const [leaderboard, setLeaderboard] = useState({
		topPositif: [],
		topNegatif: [],
	});
	const [loading, setLoading] = useState(true);

	const [searchQuery, setSearchQuery] = useState('');
	const [allSiswa, setAllSiswa] = useState([]);
	const [isSearchOpen, setIsSearchOpen] = useState(false);
	const searchRef = useRef(null);

	const router = useRouter();
	const { handleLogout } = useLogout();

	// Nama hari dalam Bahasa Indonesia
	const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
	const hariIni = namaHari[new Date().getDay()];

	useEffect(() => {
		function handleClickOutside(event) {
			if (searchRef.current && !searchRef.current.contains(event.target)) {
				setIsSearchOpen(false);
			}
		}
		document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, []);

	// FETCH DATA STATISTIK DAN JADWAL
	useEffect(() => {
		if (isAcademicLoading) return;
		const periodeQuery = buildPeriodeQuery();

		const fetchData = async () => {
			try {
				const [resSiswa, resMapel, resKelas, resJadwal, resJurnal, resPoin, resAuth, resWali, resVerify] = await Promise.all([
					fetch(`/api/siswa?${periodeQuery}`, { cache: 'no-store' }),
					fetch('/api/mapel', { cache: 'no-store' }),
					fetch(`/api/kelas?${periodeQuery}`, { cache: 'no-store' }),
					fetch(`/api/jadwal?${periodeQuery}`, { cache: 'no-store' }),
					fetch(`/api/jurnal?${periodeQuery}`, { cache: 'no-store' }),
					fetch(`/api/poin?${periodeQuery}`, { cache: 'no-store' }),
					fetch('/api/auth/me', { cache: 'no-store' }),
					fetch('/api/wali-kelas/my-class', { cache: 'no-store' }),
					fetch(`/api/jadwal/verify${activeTahunAjar ? `?tahun_ajar=${encodeURIComponent(activeTahunAjar)}` : ''}`, { cache: 'no-store' }),
				]);

				const dataSiswa = resSiswa.ok ? await resSiswa.json() : [];
				const dataMapel = resMapel.ok ? await resMapel.json() : [];
				const dataKelas = resKelas.ok ? await resKelas.json() : [];
				const dataJadwal = resJadwal.ok ? await resJadwal.json() : [];
				const dataJurnal = resJurnal.ok ? await resJurnal.json() : [];
				const dataPoin = resPoin.ok ? await resPoin.json() : [];
				const dataVerify = resVerify.ok ? await resVerify.json() : null;

				if (resWali?.ok) {
					const dataWali = await resWali.json();
					if (dataWali?.isWaliKelas) {
						setWaliKelasData(dataWali);
					}
				}

				let currentUserId = '';
				let currentUserRole = '';
				if (resAuth.ok) {
					const dataAuth = await resAuth.json();
					const role = dataAuth.user.role;
					currentUserId = dataAuth.user.id || '';
					currentUserRole = role || '';
					setUserId(currentUserId);
					setUserRole(role);
					setUserName(dataAuth.user.nama_lengkap);

					if (role === 'Kepala Sekolah') {
						router.replace('/kepsek');
						return;
					} else if (role === 'Bendahara') {
						router.replace('/bendahara');
						return;
					} else if (role === 'Kesiswaan') {
						router.replace('/kesiswaan');
						return;
					} else if (role === 'Kurikulum') {
						router.replace('/kurikulum');
						return;
					} else if (role === 'Keamanan' || role === 'Keamanan Putra' || role === 'Keamanan Putri') {
						router.replace('/keamanan');
						return;
					} else if (role === 'Admin') {
						router.replace('/admin');
						return;
					}
				}

				const siswaAktif = dataSiswa.filter((siswa) => siswa.status === 'Aktif');
				setAllSiswa(siswaAktif);

				// Filter jadwal hari ini (toleran terhadap Minggu / Ahad)
				const isSameHari = (h1, h2) => {
					const s1 = String(h1 || '').trim().toLowerCase();
					const s2 = String(h2 || '').trim().toLowerCase();
					return s1 === s2 || ((s1 === 'minggu' || s1 === 'ahad') && (s2 === 'minggu' || s2 === 'ahad'));
				};
				const jadwalFiltered = dataJadwal
					.filter((jadwal) => isSameHari(jadwal.hari, hariIni))
					.sort((a, b) => {
						const [hA, mA] = a.jam_mulai.split(':').map(Number);
						const [hB, mB] = b.jam_mulai.split(':').map(Number);
						return hA * 60 + mA - (hB * 60 + mB);
					});

				setStat({
					siswa: siswaAktif.length,
					mapel: dataMapel.length,
					kelas: dataKelas.length,
					jurnal: dataJurnal.length,
				});

				// Kalkulasi Poin Leaderboard
				const poinMap = {};
				dataPoin.forEach((p) => {
					if (!poinMap[p.siswa_id]) poinMap[p.siswa_id] = { positif: 0, negatif: 0 };
					if (p.tipe === 'positif') poinMap[p.siswa_id].positif += p.poin || 0;
					else if (p.tipe === 'negatif') poinMap[p.siswa_id].negatif += p.poin || 0;
				});

				const siswaWithPoin = siswaAktif.map((s) => ({
					...s,
					poinPositif: poinMap[s.id]?.positif || 0,
					poinNegatif: poinMap[s.id]?.negatif || 0,
				}));

				const topPositif = [...siswaWithPoin]
					.sort((a, b) => b.poinPositif - a.poinPositif)
					.filter((s) => s.poinPositif > 0)
					.slice(0, 5);
				const topNegatif = [...siswaWithPoin]
					.sort((a, b) => b.poinNegatif - a.poinNegatif)
					.filter((s) => s.poinNegatif > 0)
					.slice(0, 5);

				const todayStr = getTodayDateString();
				const jurnalToday = (dataJurnal || []).filter((j) => j.tanggal === todayStr);
				setJurnalHariIni(jurnalToday);

				setLeaderboard({ topPositif, topNegatif });
				setAllUserJadwal(Array.isArray(dataJadwal) ? dataJadwal : []);
				setJadwalHariIni(jadwalFiltered);

				// Cek apakah guru perlu memverifikasi jadwal mengajarnya saat awal masuk
				const resolvedTa = dataVerify?.tahunAjar || activeTahunAjar;
				if (currentUserId && (currentUserRole === 'Guru' || currentUserRole === 'Wali Kelas')) {
					const fp = dataVerify?.currentFingerprint || computeJadwalFingerprint(dataJadwal);
					const localKey = `jadwal_verify_${currentUserId}_${resolvedTa}`;
					const hideKey = `jadwal_verify_hide_${currentUserId}_${resolvedTa}`;
					const dismissKey = `jadwal_verify_dismissed_${currentUserId}_${resolvedTa}`;
					const localVerified = typeof window !== 'undefined' && localStorage.getItem(localKey) === fp;
					const localHidden = typeof window !== 'undefined' && localStorage.getItem(hideKey) === '1';
					const verifiedFlag = Boolean(dataVerify?.verified || localVerified);
					const hiddenFlag = Boolean(dataVerify?.dismissedForever || localHidden);
					setIsJadwalVerified(verifiedFlag);
					setIsVerifyHiddenForever(hiddenFlag);

					const dismissedSession = typeof window !== 'undefined' && sessionStorage.getItem(dismissKey) === '1';
					if (!verifiedFlag && !hiddenFlag && !dismissedSession && !didPromptVerifyRef.current) {
						didPromptVerifyRef.current = true;
						setIsVerifyModalOpen(true);
					}
				}
			} catch (error) {
				console.error('Gagal mengambil data:', error);
			} finally {
				setLoading(false);
			}
		};

		fetchData();
	}, [hariIni, router, buildPeriodeQuery, isAcademicLoading, activeTahunAjar]);

	const syncHideVerifyPreference = async (dontShowAgain, actionType = 'dismiss_forever') => {
		const hideKey = userId && activeTahunAjar ? `jadwal_verify_hide_${userId}_${activeTahunAjar}` : '';
		if (typeof window !== 'undefined' && hideKey) {
			if (dontShowAgain) {
				localStorage.setItem(hideKey, '1');
			} else {
				localStorage.removeItem(hideKey);
			}
		}
		setIsVerifyHiddenForever(Boolean(dontShowAgain));
		if (actionType === 'dismiss_forever') {
			try {
				await fetch('/api/jadwal/verify', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						tahun_ajar: activeTahunAjar,
						action: 'dismiss_forever',
						dismissForever: Boolean(dontShowAgain),
					}),
				});
			} catch {
				// Abaikan jika gagal sinkron pasif
			}
		}
	};

	const handleConfirmJadwal = async (dontShowAgain = false) => {
		setConfirmingJadwal(true);
		try {
			const res = await fetch('/api/jadwal/verify', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					tahun_ajar: activeTahunAjar,
					dismissForever: Boolean(dontShowAgain),
				}),
			});
			const data = res.ok ? await res.json() : null;
			const fp = data?.currentFingerprint || computeJadwalFingerprint(allUserJadwal);
			const ta = data?.tahunAjar || activeTahunAjar;
			if (typeof window !== 'undefined' && userId && ta) {
				localStorage.setItem(`jadwal_verify_${userId}_${ta}`, fp);
				sessionStorage.removeItem(`jadwal_verify_dismissed_${userId}_${ta}`);
				if (dontShowAgain) {
					localStorage.setItem(`jadwal_verify_hide_${userId}_${ta}`, '1');
				} else {
					localStorage.removeItem(`jadwal_verify_hide_${userId}_${ta}`);
				}
			}
			setIsJadwalVerified(true);
			setIsVerifyHiddenForever(Boolean(dontShowAgain));
			setIsVerifyModalOpen(false);
			Swal.mixin({
				toast: true,
				position: 'top-end',
				showConfirmButton: false,
				timer: 2800,
				timerProgressBar: true,
			}).fire({
				icon: 'success',
				title: 'Jadwal terkonfirmasi benar! Siap untuk KBM & rekap penggajian.',
			});
		} catch (err) {
			console.error('Gagal konfirmasi jadwal:', err);
			Swal.fire('Gagal', 'Tidak dapat menyimpan konfirmasi jadwal. Coba lagi.', 'error');
		} finally {
			setConfirmingJadwal(false);
		}
	};

	const handleEditJadwalFromPopup = async (dontShowAgain = false) => {
		if (dontShowAgain || isVerifyHiddenForever) {
			await syncHideVerifyPreference(dontShowAgain, 'dismiss_forever');
		}
		setIsVerifyModalOpen(false);
		router.push('/jadwal?verify=1');
	};

	const handleCloseVerifyPopup = async (dontShowAgain = false) => {
		if (typeof window !== 'undefined' && userId && activeTahunAjar) {
			sessionStorage.setItem(`jadwal_verify_dismissed_${userId}_${activeTahunAjar}`, '1');
		}
		setIsVerifyModalOpen(false);
		if (dontShowAgain || isVerifyHiddenForever) {
			await syncHideVerifyPreference(dontShowAgain, 'dismiss_forever');
		}
	};

	// Quick Actions (Menu Utama - Sering dipakai)
	const quickActions = useMemo(
		() => [
			{
				label: 'Absensi',
				icon: (
					<svg
						className='w-8 h-8'
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							strokeWidth={2}
							d='M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4'
						/>
					</svg>
				),
				route: '/absensi',
				color: 'neo-card-teal',
				description: 'Input absensi harian',
			},
			{
				label: 'Penilaian',
				icon: (
					<svg
						className='w-8 h-8'
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							strokeWidth={2}
							d='M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z'
						/>
					</svg>
				),
				route: '/penilaian',
				color: 'neo-card-blue',
				description: 'Input nilai siswa',
			},
			{
				label: 'Jurnal',
				icon: (
					<svg
						className='w-8 h-8'
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							strokeWidth={2}
							d='M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z'
						/>
					</svg>
				),
				route: '/jurnal',
				color: 'neo-card-yellow',
				description: 'Catatan KBM harian',
			},
			{
				label: 'Laporan',
				icon: (
					<svg
						className='w-8 h-8'
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							strokeWidth={2}
							d='M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z'
						/>
					</svg>
				),
				route: '/laporan',
				color: 'neo-card-orange',
				description: 'Rekap & statistik',
			},
			{
				label: 'Poin',
				icon: (
					<svg
						className='w-8 h-8'
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							strokeWidth={2}
							d='M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z'
						/>
					</svg>
				),
				route: '/poin',
				color: 'neo-card-peach',
				description: 'Catat poin siswa',
			},
		],
		[],
	);

	// Menu Reguler (Master Data)
	const menuItems = [
		{
			label: 'Kelas',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4'
					/>
				</svg>
			),
			route: '/kelas',
			color: 'neo-card-orange',
		},
		{
			label: 'Siswa',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z'
					/>
				</svg>
			),
			route: '/siswa',
			color: 'neo-card-yellow',
		},
		{
			label: 'Mapel',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253'
					/>
				</svg>
			),
			route: '/mapel',
			color: 'neo-card-teal',
		},
		{
			label: 'Jadwal',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z'
					/>
				</svg>
			),
			route: '/jadwal',
			color: 'neo-card-blue',
		},
		{
			label: 'Grup',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z'
					/>
				</svg>
			),
			route: '/grup',
			color: 'neo-card-orange',
		},
		{
			label: 'Profil Ajar',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z'
					/>
				</svg>
			),
			route: '/profil',
			color: 'neo-card-yellow',
		},
		{
			label: 'Tugas Online',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01'
					/>
				</svg>
			),
			route: '/tugas',
			color: 'neo-card-blue',
		},
		{
			label: 'Berkas',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z'
					/>
				</svg>
			),
			route: '/berkas',
			color: 'neo-card-teal',
		},
		{
			label: 'Game',
			icon: (
				<svg
					xmlns='http://www.w3.org/2000/svg'
					fill='none'
					viewBox='0 0 24 24'
					strokeWidth='1.5'
					stroke='currentColor'
					className='size-7'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						d='M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959v0a.64.64 0 0 1-.657.643 48.39 48.39 0 0 1-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 0 1-.658.663v0c-.355 0-.676-.186-.959-.401a1.647 1.647 0 0 0-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401v0c.31 0 .555.26.532.57a48.039 48.039 0 0 1-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 0 0 .657-.643v0c0-.355-.186-.676-.401-.959a1.647 1.647 0 0 1-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959v0c0 .333.277.599.61.58a48.1 48.1 0 0 0 5.427-.63 48.05 48.05 0 0 0 .582-4.717.532.532 0 0 0-.533-.57v0c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401v0a.656.656 0 0 0 .658-.663 48.422 48.422 0 0 0-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 0 1-.61-.58v0Z'
					/>
				</svg>
			),
			route: '/game',
			color: 'neo-card-orange',
		},
		{
			label: 'E-Rapor',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253'
					/>
				</svg>
			),
			route: '/erapor',
			color: 'neo-card-yellow',
		},
		{
			label: 'Tutorial',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z'
					/>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M21 12a9 9 0 11-18 0 9 9 0 0118 0z'
					/>
				</svg>
			),
			route: '/tutorial',
			color: 'neo-card-teal',
		},
		{
			label: 'Gaji/Bisyaroh',
			description: 'Informasi gaji & bisyaroh guru',
			icon: (
				<svg
					className='w-7 h-7'
					fill='none'
					stroke='currentColor'
					viewBox='0 0 24 24'>
					<path
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeWidth={2}
						d='M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z'
					/>
				</svg>
			),
			route: '/bisyaroh',
			color: 'neo-card-blue',
		},
	];

	// Filter menu reguler (Sembunyikan Master Data konfidensial dari Guru)
	const baseFiltered = menuItems.filter((item) => {
		if (userRole === 'Guru' && [''].includes(item.label)) {
			return false;
		}
		if (userRole === 'Admin' && ['Jadwal', 'Profil Ajar'].includes(item.label)) {
			return false;
		}
		return true;
	});

	const filteredMenuItems = useMemo(() => {
		if (waliKelasData?.isWaliKelas) {
			return [
				{
					label: `Wali Kelas (${waliKelasData.kelas.nama_kelas})`,
					icon: (
						<svg
							className='w-7 h-7'
							fill='none'
							stroke='currentColor'
							viewBox='0 0 24 24'>
							<path
								strokeLinecap='round'
								strokeLinejoin='round'
								strokeWidth={2}
								d='M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253'
							/>
						</svg>
					),
					route: '/wali-kelas',
					color: 'neo-card-yellow',
				},
				...baseFiltered,
			];
		}
		return baseFiltered;
	}, [waliKelasData, baseFiltered]);

	const searchResults = useMemo(() => {
		if (!searchQuery.trim()) return { menus: [], siswa: [] };
		const q = searchQuery.toLowerCase();

		const menus = [...quickActions, ...filteredMenuItems].filter((m) => m.label.toLowerCase().includes(q) || (m.description && m.description.toLowerCase().includes(q)));
		const siswa = allSiswa.filter((s) => s.nama_lengkap.toLowerCase().includes(q) || (s.nis && s.nis.toLowerCase().includes(q))).slice(0, 5);

		return { menus, siswa };
	}, [searchQuery, allSiswa, filteredMenuItems, quickActions]);

	if (loading) {
		return <Loader />;
	}

	return (
		<main className='min-h-screen bg-[var(--background)] theme-calm-nordic'>
			<ArchiveBanner />
			<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8'>
				{/* Header */}
				<div className='mb-6 sm:mb-8 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4'>
					<div className='min-w-0'>
						<p className='text-sm sm:text-base font-extrabold text-[#18181B]/75 tracking-tight'>
							Selamat Datang,
						</p>
						<div className='flex flex-wrap items-center gap-2 mt-1.5 mb-3'>
							{userName ? (
								<h1 className='bg-[#F2CC8F] border-2 border-[#18181B] px-3 py-1 rounded-xl shadow-[3px_3px_0px_0px_#18181B] text-lg sm:text-2xl md:text-3xl font-black text-[#18181B] leading-snug'>
									{userName}
								</h1>
							) : (
								<h1 className='text-2xl sm:text-3xl font-black text-[#18181B]'>Dasbor Guru</h1>
							)}
							{userRole === 'Kepala Sekolah' && (
								<span className='text-xs font-black uppercase px-2.5 py-1 bg-[#6C91BF] text-[#18181B] border-2 border-[#18181B] rounded-lg shadow-[2px_2px_0px_0px_#18181B]'>
									Kepala Sekolah
								</span>
							)}
							{userRole === 'Admin' && (
								<span className='text-xs font-black uppercase px-2.5 py-1 bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-lg shadow-[2px_2px_0px_0px_#18181B]'>
									Admin
								</span>
							)}
						</div>
						<div className='flex flex-wrap items-center gap-2'>
							<p className='text-[#18181B] font-bold border-2 border-[#18181B] bg-white inline-flex items-center px-3 min-h-[34px] sm:min-h-[38px] rounded-lg shadow-[2px_2px_0px_0px_#18181B] text-xs sm:text-sm'>
								{new Date().toLocaleDateString('id-ID', {
									weekday: 'long',
									year: 'numeric',
									month: 'long',
									day: 'numeric',
								})}
							</p>
							{/* Periode Chip di mobile: berdampingan rapi dengan tanggal penanda waktu */}
							<div className='md:hidden'>
								<AcademicPeriodChip align='left' />
							</div>
						</div>
					</div>

					<div
						className='flex items-center justify-end gap-2 sm:gap-2.5 w-full md:w-auto relative'
						ref={searchRef}>
						{/* Periode Chip di desktop: tetap berada di toolbar kanan */}
						<div className='hidden md:block'>
							<AcademicPeriodChip align='right' />
						</div>

						<div className='relative flex-1 md:flex-none md:w-64 min-w-0'>
							<div className='absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#18181B]/70'>
								<Search className='w-4 h-4' strokeWidth={2.5} />
							</div>
							<input
								type='text'
								placeholder='Cari menu atau siswa...'
								className='neo-input neo-input-with-icon !h-11 !py-2 !pl-9 !pr-3 text-base font-bold placeholder:text-sm placeholder:text-gray-400 placeholder:font-medium'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								onFocus={() => setIsSearchOpen(true)}
							/>

							{/* Search Results Dropdown */}
							{isSearchOpen && searchQuery.trim() !== '' && (
								<div className='absolute top-full left-0 md:left-auto md:right-0 mt-2 w-full md:w-80 bg-white border-2 border-[#18181B] rounded-2xl shadow-[5px_5px_0px_0px_#18181B] overflow-hidden z-50 max-h-[60vh] overflow-y-auto'>
									{searchResults.menus.length > 0 && (
										<div>
											<div className='text-xs font-extrabold text-[#18181B] uppercase tracking-wider px-3 py-2 border-b-2 border-[#18181B] bg-[#F2CC8F]'>Menu &amp; Aksi</div>
											{searchResults.menus.map((menu, i) => (
												<Link
													key={`menu-${i}`}
													href={menu.route}
													className='flex items-center gap-3 px-3 py-3 hover:bg-[#F6F4EF] border-b-2 border-[#18181B] last:border-b-0 transition-colors'
													onClick={() => setIsSearchOpen(false)}>
													<div className='w-8 h-8 rounded-lg flex items-center justify-center bg-[#18181B] text-white shrink-0'>{menu.icon}</div>
													<div className='min-w-0'>
														<div className='text-sm font-bold text-[#18181B] truncate'>{menu.label}</div>
														{menu.description && <div className='text-xs text-gray-600 font-medium truncate'>{menu.description}</div>}
													</div>
												</Link>
											))}
										</div>
									)}

									{searchResults.siswa.length > 0 && (
										<div>
											<div className='text-xs font-extrabold text-[#18181B] uppercase tracking-wider px-3 py-2 border-y-2 border-[#18181B] bg-[#F2CC8F]'>Siswa Aktif</div>
											{searchResults.siswa.map((siswa) => (
												<Link
													key={siswa.id}
													href={`/siswa/${siswa.id}`}
													className='flex items-center justify-between gap-2 px-3 py-3 hover:bg-[#F6F4EF] border-b-2 border-[#18181B] last:border-b-0 transition-colors'
													onClick={() => setIsSearchOpen(false)}>
													<div className='min-w-0'>
														<div className='text-sm font-bold text-[#18181B] truncate'>{siswa.nama_lengkap}</div>
														<div className='text-xs text-gray-600 font-medium truncate'>
															{siswa.nis} • {siswa.kelas}
														</div>
													</div>
													<div className='text-xs font-bold px-2.5 py-1 rounded-lg bg-[#18181B] text-white shrink-0'>Lihat</div>
												</Link>
											))}
										</div>
									)}

									{searchResults.menus.length === 0 && searchResults.siswa.length === 0 && (
										<div className='p-4 text-center text-sm font-bold text-[#18181B] bg-[#F6F4EF]'>Tidak ada hasil ditemukan untuk &ldquo;{searchQuery}&rdquo;</div>
									)}
								</div>
							)}
						</div>

						<NotificationBell />

						{(userRole === 'Admin' || userRole === 'Kepala Sekolah' || userRole === 'Bendahara') && (
							<Link
								href={userRole === 'Kepala Sekolah' ? '/kepsek' : userRole === 'Bendahara' ? '/bendahara' : '/admin'}
								title={userRole === 'Kepala Sekolah' ? 'Portal Monitoring Kepala Sekolah' : userRole === 'Bendahara' ? 'Portal Keuangan & Bisaroh' : 'Portal Admin'}
								className={`w-11 h-11 shrink-0 rounded-xl border-2 border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none flex items-center justify-center transition-all text-[#18181B] ${userRole === 'Kepala Sekolah' ? 'bg-[#6C91BF]' : userRole === 'Bendahara' ? 'bg-[#52B788]' : 'bg-[#F2CC8F]'}`}>
								{userRole === 'Kepala Sekolah' ? (
									<span className='text-lg'>🎓</span>
								) : userRole === 'Bendahara' ? (
									<span className='text-lg'>💼</span>
								) : (
									<svg
										className='w-5 h-5'
										fill='none'
										stroke='currentColor'
										viewBox='0 0 24 24'
										strokeWidth='2.5'>
										<path
											strokeLinecap='round'
											strokeLinejoin='round'
											d='M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4'
										/>
									</svg>
								)}
							</Link>
						)}

						<button
							type='button'
							onClick={handleLogout}
							title='Keluar Akun'
							aria-label='Keluar Akun'
							className='w-11 h-11 shrink-0 rounded-xl bg-white border-2 border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] hover:bg-[#E07A5F] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none flex items-center justify-center transition-all text-[#18181B] cursor-pointer'>
							<LogOut className='w-5 h-5' strokeWidth={2.5} />
						</button>
						<Link
							href='/pengaturan'
							title='Pengaturan'
							aria-label='Pengaturan'
							className='w-11 h-11 shrink-0 rounded-xl bg-white border-2 border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] hover:bg-[#F2CC8F] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none flex items-center justify-center transition-all text-[#18181B] group'>
							<Settings className='w-5 h-5 group-hover:rotate-45 transition-transform duration-300' strokeWidth={2.5} />
						</Link>
					</div>
				</div>

				{/* Card Khusus: Wali Kelas Rombel Binaan */}
				{waliKelasData?.isWaliKelas && (() => {
					const wkStats = waliKelasData.stats || {};
					const absenToday = wkStats.absensiHariIni || {};
					const poinStats = wkStats.poin || {};
					const perhatianCount = waliKelasData.siswaPerhatian?.length || 0;
					const bolosCount = waliKelasData.siswaBolosList?.length || 0;

					return (
						<section className='mb-8 bg-[#F6F4EF] border-[3px] border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] md:shadow-[6px_6px_0px_0px_#18181B] overflow-hidden'>
							{/* Top Header Band */}
							<div className='bg-[#F2CC8F] border-b-[3px] border-[#18181B] px-4 py-3.5 sm:px-6 sm:py-4 flex flex-col md:flex-row md:items-center justify-between gap-3'>
								<div className='flex items-center gap-3.5 min-w-0'>
									<div className='w-11 h-11 sm:w-12 sm:h-12 bg-white border-2 border-[#18181B] rounded-xl flex items-center justify-center text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] shrink-0'>
										<Star className='w-5 h-5 sm:w-6 sm:h-6 fill-[#F2CC8F]' strokeWidth={2.5} />
									</div>
									<div className='min-w-0'>
										<div className='flex flex-wrap items-center gap-1.5 mb-1'>
											<span className='inline-block px-2 py-0.5 bg-[#18181B] text-[#F2CC8F] text-[10px] font-black uppercase tracking-wider rounded-md'>
												Wali Kelas Aktif
											</span>
											<span className='inline-block px-2 py-0.5 bg-white text-[#18181B] text-[10px] font-black uppercase tracking-wider rounded-md border border-[#18181B]'>
												{waliKelasData.tahunAjar?.nama ? `TA ${waliKelasData.tahunAjar.nama}` : 'Rombel Binaan'}
											</span>
										</div>
										<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight leading-tight truncate'>
											Kelas Binaan: {waliKelasData.kelas.nama_kelas}
										</h2>
									</div>
								</div>

								{/* CTA Desktop */}
								<div className='hidden md:flex items-center gap-2.5 shrink-0'>
									<Link
										href='/wali-kelas'
										className='inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-[#18181B] text-white hover:bg-[#E07A5F] hover:text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-sm font-black uppercase tracking-wide whitespace-nowrap'>
										<span>Hub Wali Kelas</span>
										<ArrowRight className='w-4 h-4 shrink-0' strokeWidth={2.5} />
									</Link>
									<Link
										href='/wali-kelas?tab=presensi'
										className='inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] bg-white text-[#18181B] hover:bg-[#EDEAE2] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-sm font-black whitespace-nowrap'>
										Presensi
									</Link>
								</div>
							</div>

							{/* Body Metrics */}
							<div className='p-4 sm:p-5 md:p-6 space-y-3.5'>
								<div className='grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4'>
									{/* Stat 1: Siswa Binaan */}
									<div className='bg-white border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] p-3 sm:p-4 flex flex-col justify-between gap-2.5'>
										<div className='flex items-center justify-between gap-2'>
											<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
												Siswa
											</span>
											<div className='w-7 h-7 rounded-lg bg-[#6C91BF] border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shadow-[2px_2px_0px_0px_#18181B] shrink-0'>
												<Users className='w-3.5 h-3.5' strokeWidth={2.5} />
											</div>
										</div>
										<div>
											<p className='text-2xl sm:text-3xl font-black text-[#18181B] leading-none font-mono'>
												{wkStats.totalSiswa || 0}
												<span className='text-xs font-sans font-bold text-[#18181B]/70 ml-1'>Siswa</span>
											</p>
											<div className='flex flex-wrap items-center gap-1.5 mt-2'>
												<span className='px-1.5 py-0.5 bg-[#EDEAE2] border border-[#18181B] rounded text-[10px] font-extrabold text-[#18181B]'>
													{wkStats.lakiLaki || 0} L
												</span>
												<span className='px-1.5 py-0.5 bg-[#EDEAE2] border border-[#18181B] rounded text-[10px] font-extrabold text-[#18181B]'>
													{wkStats.perempuan || 0} P
												</span>
											</div>
										</div>
									</div>

									{/* Stat 2: Perilaku & Poin */}
									<div className='bg-white border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] p-3 sm:p-4 flex flex-col justify-between gap-2.5'>
										<div className='flex items-center justify-between gap-2'>
											<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
												Poin Kelas
											</span>
											<div className='w-7 h-7 rounded-lg bg-[#E07A5F] border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shadow-[2px_2px_0px_0px_#18181B] shrink-0'>
												<Award className='w-3.5 h-3.5' strokeWidth={2.5} />
											</div>
										</div>
										<div>
											<div className='flex flex-wrap items-center gap-1.5 font-mono'>
												<span className='px-2 py-0.5 rounded-md bg-[#52B788] text-[#18181B] border border-[#18181B] text-xs sm:text-sm font-black'>
													+{poinStats.totalPositif || 0}
												</span>
												<span className='px-2 py-0.5 rounded-md bg-[#E07A5F] text-[#18181B] border border-[#18181B] text-xs sm:text-sm font-black'>
													-{poinStats.totalNegatif || 0}
												</span>
											</div>
											<p className={`text-[11px] sm:text-xs font-extrabold mt-2 ${perhatianCount > 0 || bolosCount > 0 ? 'text-[#B44A2D]' : 'text-[#2D7A58]'}`}>
												{perhatianCount > 0
													? `${perhatianCount} perlu perhatian`
													: bolosCount > 0
														? `${bolosCount} indikasi bolos`
														: 'Kondisi kelas aman'}
											</p>
										</div>
									</div>

									{/* Stat 3: Presensi Hari Ini */}
									<div className={`col-span-2 sm:col-span-1 border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] p-3 sm:p-4 flex flex-col justify-between gap-2.5 ${absenToday.recorded || absenToday.isJumat ? 'bg-white' : 'bg-[#EDEAE2]'}`}>
										<div className='flex items-center justify-between gap-2'>
											<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
												Presensi Hari Ini
											</span>
											<div className={`w-7 h-7 rounded-lg border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shadow-[2px_2px_0px_0px_#18181B] shrink-0 ${absenToday.recorded ? 'bg-[#52B788]' : absenToday.isJumat ? 'bg-[#F2CC8F]' : 'bg-[#E07A5F]'}`}>
												<ClipboardCheck className='w-3.5 h-3.5' strokeWidth={2.5} />
											</div>
										</div>
										<div>
											{absenToday.isJumat ? (
												<>
													<p className='text-sm sm:text-base font-black text-[#18181B]'>
														Hari Libur (Jumat)
													</p>
													<p className='text-[11px] font-bold text-[#18181B]/70 mt-1'>
														Tidak ada KBM reguler
													</p>
												</>
											) : absenToday.recorded ? (
												<div className='space-y-2'>
													<div className='flex items-center justify-between gap-2'>
														<span className='inline-flex items-center gap-1 text-sm sm:text-base font-black text-[#2D7A58]'>
															<CheckCircle2 className='w-4 h-4 shrink-0' strokeWidth={2.5} />
															{absenToday.persentaseHadir ?? 0}% Hadir
														</span>
														<span className='text-[11px] font-extrabold text-[#18181B]/70 font-mono'>
															{absenToday.hadir || 0}/{wkStats.totalSiswa || 0}
														</span>
													</div>
													{/* Progress Bar Neobrutalist */}
													<div className='w-full h-2.5 bg-[#F6F4EF] border-2 border-[#18181B] rounded-full overflow-hidden'>
														<div
															className='h-full bg-[#52B788]'
															style={{ width: `${Math.min(100, Math.max(0, absenToday.persentaseHadir ?? 0))}%` }}
														/>
													</div>
													<div className='flex items-center justify-between gap-1 text-[10px] sm:text-[11px] font-extrabold text-[#18181B]/80 font-mono'>
														<span>S:{absenToday.sakit || 0}</span>
														<span>I:{absenToday.izin || 0}</span>
														<span className={absenToday.alfa > 0 ? 'text-[#B44A2D]' : ''}>
															A:{absenToday.alfa || 0}
														</span>
													</div>
												</div>
											) : (
												<div>
													<p className='inline-flex items-center gap-1.5 text-xs sm:text-sm font-black text-[#B44A2D]'>
														<AlertTriangle className='w-4 h-4 shrink-0' strokeWidth={2.5} />
														<span>Belum dicatat hari ini</span>
													</p>
													<p className='text-[11px] font-bold text-[#18181B]/75 mt-1'>
														Ketuk tombol Presensi untuk mulai rekap.
													</p>
												</div>
											)}
										</div>
									</div>
								</div>

								{/* CTA Mobile */}
								<div className='flex md:hidden items-center gap-2.5 pt-0.5'>
									<Link
										href='/wali-kelas'
										className='flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-[#18181B] text-white hover:bg-[#E07A5F] hover:text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs font-black uppercase tracking-wide whitespace-nowrap'>
										<span>Hub Wali Kelas</span>
										<ArrowRight className='w-4 h-4 shrink-0' strokeWidth={2.5} />
									</Link>
									<Link
										href='/wali-kelas?tab=presensi'
										className='inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] bg-white text-[#18181B] hover:bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs font-black whitespace-nowrap'>
										Presensi
									</Link>
								</div>
							</div>
						</section>
					);
				})()}

				{/* Statistik Cards */}
				<StatistikCards stat={stat} />

				{/* Quick Actions */}
				<QuickActions quickActions={quickActions} />

				{/* Menu Utama */}
				<MenuUtama filteredMenuItems={filteredMenuItems} />

				{/* Visualisasi Data / Chart */}
				<DashboardCharts />

				{/* Leaderboard Poin Siswa */}
				<Leaderboard leaderboard={leaderboard} />

				{/* Jadwal Hari Ini */}
				<JadwalWidget
					jadwalHariIni={jadwalHariIni}
					hariIni={hariIni}
					jurnalHariIni={jurnalHariIni}
					isJadwalVerified={isJadwalVerified}
					onOpenVerifyModal={() => setIsVerifyModalOpen(true)}
				/>
			</div>

			<ModalVerifikasiJadwal
				isOpen={isVerifyModalOpen}
				onClose={handleCloseVerifyPopup}
				onConfirm={handleConfirmJadwal}
				onEdit={handleEditJadwalFromPopup}
				confirming={confirmingJadwal}
				jadwalList={allUserJadwal}
				tahunAjar={activeTahunAjar}
				userName={userName}
				isVerified={isJadwalVerified}
				initialDontShowAgain={isVerifyHiddenForever}
			/>
		</main>
	);
}
