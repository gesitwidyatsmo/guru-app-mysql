'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { usePathname } from 'next/navigation';

const AcademicContext = createContext(null);

const STORAGE_KEY = 'guruapp_academic_period';
const AUTH_CHANGED_EVENT = 'guruapp:auth-changed';
const LOGOUT_EVENT = 'guruapp:logout';
const PUBLIC_NO_ACADEMIC_PREFIXES = ['/login', '/offline', '/pemeliharaan', '/soal', '/berkas'];

function readValidatedStoredPeriod(aktifNama, aktifSem, list = []) {
	if (typeof window === 'undefined') return null;
	const saved = localStorage.getItem(STORAGE_KEY);
	if (!saved) return null;

	try {
		const parsed = JSON.parse(saved);
		const savedTa = String(parsed?.tahunAjar || '').trim();
		const savedSem = Number(parsed?.semester);
		const expectedSnapshot = `${aktifNama}::${aktifSem}`;

		// Wajib punya activeSnapshot yang cocok dengan periode aktif DB saat ini.
		// Jika Admin/Kurikulum sudah mengganti tahun ajar/semester aktif di DB,
		// preferensi lama di localStorage otomatis dibersihkan agar tidak terkunci di data lama.
		if (!savedTa || !Number.isFinite(savedSem) || parsed?.activeSnapshot !== expectedSnapshot) {
			localStorage.removeItem(STORAGE_KEY);
			return null;
		}

		// Validasi terhadap daftar periode di DB jika tersedia
		if (Array.isArray(list) && list.length > 0) {
			const exists = list.some(
				(item) => String(item.nama || '').trim() === savedTa && Number(item.semester) === savedSem
			);
			if (!exists) {
				localStorage.removeItem(STORAGE_KEY);
				return null;
			}
		}

		return { tahunAjar: savedTa, semester: savedSem };
	} catch {
		localStorage.removeItem(STORAGE_KEY);
		return null;
	}
}

function persistPeriodSelection(nextTa, nextSem, aktifTa, aktifSem) {
	if (typeof window === 'undefined') return;
	const cleanNextTa = String(nextTa || '').trim();
	const cleanAktifTa = String(aktifTa || '').trim();
	const semNum = Number(nextSem);
	const aktifSemNum = Number(aktifSem);

	// Saat user memilih/kembali ke periode aktif sistem, hapus override localStorage
	// agar selalu mengikuti perubahan periode aktif dari server.
	if (!cleanNextTa || !Number.isFinite(semNum) || (cleanAktifTa && cleanNextTa === cleanAktifTa && semNum === aktifSemNum)) {
		localStorage.removeItem(STORAGE_KEY);
		return;
	}

	localStorage.setItem(
		STORAGE_KEY,
		JSON.stringify({
			tahunAjar: cleanNextTa,
			semester: semNum,
			activeSnapshot: cleanAktifTa && Number.isFinite(aktifSemNum) ? `${cleanAktifTa}::${aktifSemNum}` : '',
		})
	);
}

export function AcademicProvider({ children }) {
	const pathname = usePathname();
	const isPublicNoAcademicPath = Boolean(
		pathname && PUBLIC_NO_ACADEMIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
	);

	// Periode yang sedang DILIHAT user (kosong hingga data server dimuat agar tidak mengirim default palsu)
	const [tahunAjar, setTahunAjarState] = useState('');
	const [semester, setSemesterState] = useState(null);

	// Periode yang AKTIF di sistem (dari DB)
	const [tahunAjarAktif, setTahunAjarAktif] = useState('');
	const [semesterAktif, setSemesterAktif] = useState(null);

	// List semua periode
	const [daftarTahunAjar, setDaftarTahunAjar] = useState([]);
	const [isLoading, setIsLoading] = useState(() => !isPublicNoAcademicPath);

	const hasLoadedFromApiRef = useRef(false);
	const hasLoadErrorRef = useRef(false);
	const loadSeqRef = useRef(0);
	const activePeriodRef = useRef({ tahunAjar: '', semester: null });
	const viewingPeriodRef = useRef({ tahunAjar: '', semester: null });

	// Apakah sedang melihat periode aktif
	const isViewingActive = Boolean(
		tahunAjar &&
		tahunAjarAktif &&
		tahunAjar === tahunAjarAktif &&
		Number(semester) === Number(semesterAktif)
	);

	// Load data awal dari server (DB)
	const loadAcademicData = useCallback(async () => {
		const seq = ++loadSeqRef.current;
		try {
			hasLoadErrorRef.current = false;
			setIsLoading(true);

			// Fetch periode aktif + list semua periode secara paralel
			const [resAktif, resList] = await Promise.all([
				fetch('/api/tahun-ajar/aktif', { cache: 'no-store' }),
				fetch('/api/tahun-ajar', { cache: 'no-store' }),
			]);

			if (seq !== loadSeqRef.current) return;

			// Jika belum terautentikasi (mis. masih di halaman login / sesi berakhir),
			// jangan kunci ke fallback hardcoded — tunggu login/navigasi berikutnya.
			if (resAktif.status === 401 || resAktif.status === 403) {
				hasLoadedFromApiRef.current = false;
				return;
			}

			if (resAktif.ok) {
				const aktif = await resAktif.json();
				const list = resList?.ok ? await resList.json() : [];

				if (seq !== loadSeqRef.current) return;

				const aktifNama = String(aktif?.nama || '2026/2027').trim();
				const aktifSem = Number(aktif?.semester) || 1;

				activePeriodRef.current = { tahunAjar: aktifNama, semester: aktifSem };
				setTahunAjarAktif(aktifNama);
				setSemesterAktif(aktifSem);

				if (resList?.ok) {
					setDaftarTahunAjar(Array.isArray(list) ? list : []);
				}

				const restored = readValidatedStoredPeriod(aktifNama, aktifSem, list);
				const nextTa = restored ? restored.tahunAjar : aktifNama;
				const nextSem = restored ? restored.semester : aktifSem;

				viewingPeriodRef.current = { tahunAjar: nextTa, semester: nextSem };
				setTahunAjarState(nextTa);
				setSemesterState(nextSem);
				hasLoadedFromApiRef.current = true;
			} else {
				throw new Error(`HTTP ${resAktif.status}`);
			}
		} catch (err) {
			if (seq !== loadSeqRef.current) return;
			console.error('AcademicContext: Gagal load data:', err);
			hasLoadErrorRef.current = true;
			// Fallback hanya jika belum ada periode valid sama sekali
			if (!activePeriodRef.current.tahunAjar) {
				activePeriodRef.current = { tahunAjar: '2026/2027', semester: 1 };
				viewingPeriodRef.current = { tahunAjar: '2026/2027', semester: 1 };
				setTahunAjarAktif('2026/2027');
				setSemesterAktif(1);
				setTahunAjarState('2026/2027');
				setSemesterState(1);
			}
		} finally {
			if (seq === loadSeqRef.current) {
				setIsLoading(false);
			}
		}
	}, []);

	// Muat ulang otomatis saat memasuki halaman terautentikasi jika sebelumnya belum pernah sukses dari API
	useEffect(() => {
		if (isPublicNoAcademicPath) {
			setIsLoading(false);
			return;
		}
		if (!hasLoadedFromApiRef.current) {
			loadAcademicData();
		}
	}, [isPublicNoAcademicPath, pathname, loadAcademicData]);

	// Sinkronkan ketika user login atau logout via navigasi client-side (SPA)
	useEffect(() => {
		if (typeof window === 'undefined') return undefined;

		const handleAuthChanged = () => {
			hasLoadedFromApiRef.current = false;
			hasLoadErrorRef.current = false;
			loadAcademicData();
		};

		const handleLogout = () => {
			loadSeqRef.current += 1;
			hasLoadedFromApiRef.current = false;
			hasLoadErrorRef.current = false;
			activePeriodRef.current = { tahunAjar: '', semester: null };
			viewingPeriodRef.current = { tahunAjar: '', semester: null };
			setTahunAjarAktif('');
			setSemesterAktif(null);
			setTahunAjarState('');
			setSemesterState(null);
			setDaftarTahunAjar([]);
			localStorage.removeItem(STORAGE_KEY);
			setIsLoading(false);
		};

		window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
		window.addEventListener(LOGOUT_EVENT, handleLogout);
		return () => {
			window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
			window.removeEventListener(LOGOUT_EVENT, handleLogout);
		};
	}, [loadAcademicData]);

	// Setter yang sekaligus simpan/validasi ke localStorage
	const setTahunAjar = useCallback((val) => {
		const nextTa = String(val || '').trim();
		const nextSem = viewingPeriodRef.current.semester ?? activePeriodRef.current.semester ?? 1;
		viewingPeriodRef.current = { tahunAjar: nextTa, semester: nextSem };
		setTahunAjarState(nextTa);
		persistPeriodSelection(nextTa, nextSem, activePeriodRef.current.tahunAjar, activePeriodRef.current.semester);
	}, []);

	const setSemester = useCallback((val) => {
		const nextSem = Number(val);
		const nextTa = viewingPeriodRef.current.tahunAjar || activePeriodRef.current.tahunAjar;
		viewingPeriodRef.current = { tahunAjar: nextTa, semester: nextSem };
		setSemesterState(nextSem);
		persistPeriodSelection(nextTa, nextSem, activePeriodRef.current.tahunAjar, activePeriodRef.current.semester);
	}, []);

	// Helper: set sekaligus (tahunAjar + semester bersamaan)
	const setPeriode = useCallback((newTahunAjar, newSemester) => {
		const sem = Number(newSemester);
		const ta = String(newTahunAjar || '').trim();
		viewingPeriodRef.current = { tahunAjar: ta, semester: sem };
		setTahunAjarState(ta);
		setSemesterState(sem);
		persistPeriodSelection(ta, sem, activePeriodRef.current.tahunAjar, activePeriodRef.current.semester);
	}, []);

	// Helper: reset ke periode aktif
	const resetKeAktif = useCallback(() => {
		const aktifTa = activePeriodRef.current.tahunAjar || tahunAjarAktif;
		const aktifSem = activePeriodRef.current.semester ?? semesterAktif;
		if (aktifTa && aktifSem) {
			setPeriode(aktifTa, aktifSem);
		}
	}, [tahunAjarAktif, semesterAktif, setPeriode]);

	// Helper: build query string untuk fetch
	const buildPeriodeQuery = useCallback(() => {
		if (!tahunAjar || !semester) return '';
		return `tahun_ajar=${encodeURIComponent(tahunAjar)}&semester=${semester}`;
	}, [tahunAjar, semester]);

	// Refresh daftar tahun ajar (dipanggil setelah Admin/Kurikulum buat baru atau ganti periode aktif)
	const refreshDaftar = useCallback(async () => {
		try {
			const [resAktif, resList] = await Promise.all([
				fetch('/api/tahun-ajar/aktif', { cache: 'no-store' }),
				fetch('/api/tahun-ajar', { cache: 'no-store' }),
			]);
			if (resAktif.ok) {
				const aktif = await resAktif.json();
				const aktifNama = String(aktif?.nama || '').trim();
				const aktifSem = Number(aktif?.semester) || 1;
				const prevAktif = activePeriodRef.current;
				const prevView = viewingPeriodRef.current;
				const wasViewingActive =
					!prevView.tahunAjar ||
					(prevView.tahunAjar === prevAktif.tahunAjar && Number(prevView.semester) === Number(prevAktif.semester));
				const activeChanged = aktifNama !== prevAktif.tahunAjar || aktifSem !== Number(prevAktif.semester);

				activePeriodRef.current = { tahunAjar: aktifNama, semester: aktifSem };
				setTahunAjarAktif(aktifNama);
				setSemesterAktif(aktifSem);
				hasLoadedFromApiRef.current = true;

				if (activeChanged || wasViewingActive) {
					viewingPeriodRef.current = { tahunAjar: aktifNama, semester: aktifSem };
					setTahunAjarState(aktifNama);
					setSemesterState(aktifSem);
					if (typeof window !== 'undefined') {
						localStorage.removeItem(STORAGE_KEY);
					}
				}
			}
			if (resList.ok) {
				const list = await resList.json();
				setDaftarTahunAjar(Array.isArray(list) ? list : []);
			}
		} catch (err) {
			console.error('refreshDaftar error:', err);
		}
	}, []);

	// Pastikan isLoading bernilai true seketika saat berpindah dari /login ke halaman terautentikasi
	// bahkan sebelum useEffect selesai berjalan pada render frame pertama.
	const effectiveIsLoading = isLoading || (!isPublicNoAcademicPath && !hasLoadedFromApiRef.current && !hasLoadErrorRef.current);

	const value = {
		// Periode yang sedang dilihat
		tahunAjar,
		semester,
		setTahunAjar,
		setSemester,
		setPeriode,
		resetKeAktif,
		buildPeriodeQuery,

		// Periode aktif di sistem
		tahunAjarAktif,
		semesterAktif,
		isViewingActive,

		// List semua periode
		daftarTahunAjar,
		refreshDaftar,

		// Loading state
		isLoading: effectiveIsLoading,
	};

	return (
		<AcademicContext.Provider value={value}>
			{children}
		</AcademicContext.Provider>
	);
}

// Hook untuk dipakai di semua halaman
export function useAcademic() {
	const ctx = useContext(AcademicContext);
	if (!ctx) {
		throw new Error('useAcademic harus dipakai di dalam AcademicProvider');
	}
	return ctx;
}
