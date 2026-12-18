'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Swal from 'sweetalert2';
import {
	Printer,
	Lock,
	Unlock,
	ShieldCheck,
	Calendar,
	UserCheck,
	Award,
	BookOpen,
	FileText,
	CheckCircle2,
	AlertTriangle,
	Users,
	Save,
	RefreshCw,
	Plus,
	Trash2,
	Check,
	X,
	Sparkles,
	Trophy,
	Crown,
	Download,
	FileSpreadsheet,
	Search,
	Filter,
} from 'lucide-react';
import Loader from '@/app/components/loading';
import AcademicPeriodChip, { ArchiveBanner } from '@/app/components/AcademicPeriodChip';
import { useAcademic } from '@/context/AcademicContext';
import {
	DEFAULT_KKA_CONFIG,
	convertInformatikaScoreToKka,
	normalizeKkaConfig,
	normalizeTingkatArray,
} from '@/lib/eraporEkskulUtils';
import { generateSinglePiagamPDF, generateBatchPiagamPDF } from '@/lib/pdfPiagam';
import { printSinglePiagamBrowser, printBatchPiagamBrowser } from '@/lib/printPiagamBrowser';
import { fetchSchoolProfile, DEFAULT_PROFIL_SEKOLAH } from '@/lib/pdfKopSurat';
import { getJenjangConfig, parseTingkatNumber } from '@/lib/jenjangUtils';
import { resolveTitimangsaForPeriod } from '@/lib/raporTitimangsaUtils';
import { buildERaporExportFilename } from '@/lib/eraporPrintUtils';
import TitimangsaRaporSection from '@/components/erapor/TitimangsaRaporSection';
import { useTitimangsaSettings } from '@/hooks/useTitimangsaSettings';
import * as XLSX from 'xlsx';

export default function KurikulumRaporManagementPage() {
	const { tahunAjar, semester: academicSemester, isLoading: isAcademicLoading } = useAcademic();
	const tahunAjaran = tahunAjar || '2026/2027';
	const semester = academicSemester || 1;

	const [activeTab, setActiveTab] = useState('titimangsa'); // 'titimangsa' | 'locking' | 'ekskul_catatan' | 'pleno' | 'juara_piagam'
	const [loading, setLoading] = useState(true);
	const [notification, setNotification] = useState(null);
	const [currentUserRole, setCurrentUserRole] = useState('');
	const isReadOnlyKepsek = currentUserRole === 'Kepala Sekolah';

	const showToast = useCallback((msg, type = 'success') => {
		setNotification({ msg, type });
		setTimeout(() => setNotification(null), 4000);
	}, []);

	// 1. Data Titimangsa & Profil Sekolah (Hook bersama dengan /kepsek/titimangsa)
	const {
		settings,
		setSettings,
		isLockedGlobal,
		setIsLockedGlobal,
		periodeList,
		tahunAjarOptions,
		editingPeriodeKey,
		saving,
		setSaving,
		unifiedForm,
		setUnifiedForm,
		refreshSettings,
		handleSelectPeriode,
		handleSaveUnified,
		handleDeletePeriode,
	} = useTitimangsaSettings({
		tahunAjaran,
		semester,
		showToast,
	});

	// 2. Data Monitoring & Kunci Rombel + Profil Sekolah
	const [profilSekolah, setProfilSekolah] = useState(DEFAULT_PROFIL_SEKOLAH);
	const [kelasList, setKelasList] = useState([]);
	const [lockMap, setLockMap] = useState({});

	const jenjangConfig = useMemo(
		() =>
			getJenjangConfig({
				rawProfil: profilSekolah?._has_db_profile
					? { jenjang: profilSekolah._raw_jenjang, nama_sekolah: profilSekolah.nama_sekolah }
					: null,
				profil: profilSekolah,
				kelasList,
			}),
		[profilSekolah, kelasList]
	);
	const tingkatNums = jenjangConfig.tingkats;
	const tingkatRomans = jenjangConfig.romans;

	// 3. Master Ekskul & Template Catatan
	const [ekskulList, setEkskulList] = useState([]);
	const [newEkskul, setNewEkskul] = useState({ nama_ekskul: '', kategori: 'Pilihan', deskripsi_standar: '', tingkat: [7, 8, 9] });
	useEffect(() => {
		setNewEkskul((prev) => {
			const cur = Array.isArray(prev.tingkat) ? prev.tingkat : [];
			const isSame = cur.length === tingkatNums.length && cur.every((v, idx) => v === tingkatNums[idx]);
			const isDefaultOther =
				(cur.length === 3 && cur[0] === 7 && cur[1] === 8 && cur[2] === 9) ||
				(cur.length === 3 && cur[0] === 10 && cur[1] === 11 && cur[2] === 12);
			if (isSame || (!isDefaultOther && cur.length > 0)) return prev;
			return { ...prev, tingkat: [...tingkatNums] };
		});
	}, [tingkatNums]);
	const [templateList, setTemplateList] = useState([]);
	const [newTemplate, setNewTemplate] = useState({ kategori: 'Motivasi & Pendampingan', judul: '', isi_catatan: '' });
	const [isSavingTemplate, setIsSavingTemplate] = useState(false);
	const [subTabEkskulCatatan, setSubTabEkskulCatatan] = useState('ekskul');
	const [kkaConfig, setKkaConfig] = useState(() => normalizeKkaConfig(DEFAULT_KKA_CONFIG));
	const [savingKka, setSavingKka] = useState(false);
	const [kkaPreviewScore, setKkaPreviewScore] = useState('88');

	// 4. Data Pleno Kenaikan Kelas
	const [selectedPlenoKelasId, setSelectedPlenoKelasId] = useState('');
	const [plenoData, setPlenoData] = useState(null);
	const [plenoDecisions, setPlenoDecisions] = useState({});
	const [loadingPleno, setLoadingPleno] = useState(false);

	// 5. Data Juara & Piagam Penghargaan
	const [juaraData, setJuaraData] = useState(null);
	const [loadingJuara, setLoadingJuara] = useState(false);
	const [juaraSubTab, setJuaraSubTab] = useState('kelas'); // 'kelas' | 'umum'
	const [selectedJuaraKelas, setSelectedJuaraKelas] = useState('');
	const [selectedJuaraTingkat, setSelectedJuaraTingkat] = useState('sekolah'); // 'sekolah' | 'VII' | 'VIII' | 'IX'
	const [juaraSearchQuery, setJuaraSearchQuery] = useState('');

	const fetchJuaraData = useCallback(async () => {
		if (isAcademicLoading || !tahunAjaran || !semester) return;
		try {
			setLoadingJuara(true);
			const res = await fetch(`/api/erapor/juara?tahun_ajaran=${encodeURIComponent(tahunAjaran)}&semester=${semester}`);
			if (res.ok) {
				const jData = await res.json();
				setJuaraData(jData);
				if (jData?.kelas_list?.length > 0 && !selectedJuaraKelas) {
					setSelectedJuaraKelas(jData.kelas_list[0].nama_kelas);
				}
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal memuat data juara kelas & umum.', 'error');
			}
		} catch (err) {
			console.error('Error load data juara kurikulum:', err);
			showToast('Gagal memuat data juara kelas & umum.', 'error');
		} finally {
			setLoadingJuara(false);
		}
	}, [isAcademicLoading, tahunAjaran, semester, selectedJuaraKelas]);

	useEffect(() => {
		if (activeTab === 'juara_piagam') {
			fetchJuaraData();
		}
	}, [activeTab, fetchJuaraData]);

	const resolvedPiagamMeta = useMemo(() => {
		return resolveTitimangsaForPeriod({
			tahunAjaran,
			semester,
			periodeMap: settings?.periode_map || {},
			setRapor: settings || {},
			profil: profilSekolah || {},
		});
	}, [tahunAjaran, semester, settings, profilSekolah]);

	const piagamSchoolProfile = useMemo(
		() => ({
			...DEFAULT_PROFIL_SEKOLAH,
			...profilSekolah,
			...settings,
			tempat_rapor: resolvedPiagamMeta.tempatRapor || settings?.tempat_rapor || 'Kuala Gading',
			nama_kepsek: resolvedPiagamMeta.namaKepsek || settings?.nama_kepsek || profilSekolah?.nama_kepsek || '',
			nip_kepsek: resolvedPiagamMeta.nipKepsek || settings?.nip_kepsek || profilSekolah?.nip_kepsek || '-',
		}),
		[profilSekolah, settings, resolvedPiagamMeta]
	);

	// Cetak Piagam Single (PDF atau Print Browser Full-Bleed)
	const handleCetakPiagamSingle = (siswa, defaultLabel, mode = 'pdf') => {
		try {
			const label = defaultLabel || siswa.juara_label || `PERINGKAT KE-${siswa.rank_kelas || 1} KELAS ${siswa.kelas}`;
			const payload = {
				siswa,
				juaraLabel: label,
				kategori: 'Hasil Belajar Akademik',
				kelas: siswa.kelas,
				tahunAjaran,
				semester,
				schoolProfile: piagamSchoolProfile,
				tanggalPiagam: resolvedPiagamMeta.tanggalRapor,
				waliKelasName: siswa.wali_kelas,
				waliKelasNip: siswa.nip_wali,
				wakaKurikulumName: settings.nama_waka_kurikulum || '',
				wakaKurikulumNip: settings.nip_waka_kurikulum || '',
				rataRata: siswa.rata_rata,
				totalNilai: siswa.total_nilai,
			};
			if (mode === 'browser') {
				printSinglePiagamBrowser(payload);
				return;
			}
			generateSinglePiagamPDF(payload);
			if (showToast) showToast(`Piagam untuk ${siswa.nama_lengkap} berhasil diunduh!`);
		} catch (err) {
			if (showToast) showToast('Gagal cetak piagam: ' + err.message, 'error');
		}
	};

	// Cetak Piagam Top 3 Kelas Terpilih
	const handleCetakPiagamTop3Kelas = (mode = 'pdf') => {
		if (!selectedJuaraKelas || selectedJuaraKelas === 'ALL') {
			if (showToast) {
				showToast('Pilih satu rombel kelas terlebih dahulu, atau gunakan tombol "Cetak Semua Juara Kelas (Batch)".', 'error');
			}
			return;
		}
		const classStudents = (juaraData?.juara_kelas_map?.[selectedJuaraKelas] || []).slice(0, 3);
		if (classStudents.length === 0) {
			if (showToast) showToast('Belum ada data nilai di kelas ini', 'error');
			return;
		}

		try {
			const items = classStudents.map((s) => ({
				siswa: s,
				juaraLabel: s.juara_label || `JUARA KELAS ${selectedJuaraKelas}`,
				kelas: selectedJuaraKelas,
				waliKelasName: s.wali_kelas,
				waliKelasNip: s.nip_wali,
				rataRata: s.rata_rata,
				totalNilai: s.total_nilai,
			}));
			const commonData = {
				schoolProfile: piagamSchoolProfile,
				tahunAjaran,
				semester,
				tanggalPiagam: resolvedPiagamMeta.tanggalRapor,
				batchTitle: `Piagam_Juara_Top3_Kelas_${selectedJuaraKelas}`,
			};

			if (mode === 'browser') {
				printBatchPiagamBrowser(items, commonData);
				return;
			}

			generateBatchPiagamPDF(items, commonData);
			if (showToast) showToast(`Piagam Juara Top 3 Kelas ${selectedJuaraKelas} berhasil dibuat!`);
		} catch (err) {
			if (showToast) showToast('Gagal cetak batch: ' + err.message, 'error');
		}
	};

	// Cetak Semua Juara 1, 2, 3 Seluruh Rombel Sekolah
	const handleCetakSemuaJuaraKelas = (mode = 'pdf') => {
		const allTopItems = [];
		const kMap = juaraData?.juara_kelas_map || {};
		Object.keys(kMap).forEach((klsNama) => {
			const top3 = (kMap[klsNama] || []).slice(0, 3);
			top3.forEach((s) => {
				allTopItems.push({
					siswa: s,
					juaraLabel: s.juara_label || `JUARA KELAS ${klsNama}`,
					kelas: klsNama,
					waliKelasName: s.wali_kelas,
					waliKelasNip: s.nip_wali,
					rataRata: s.rata_rata,
					totalNilai: s.total_nilai,
				});
			});
		});

		if (allTopItems.length === 0) {
			if (showToast) showToast('Belum ada data juara kelas', 'error');
			return;
		}

		try {
			const commonData = {
				schoolProfile: piagamSchoolProfile,
				tahunAjaran,
				semester,
				tanggalPiagam: resolvedPiagamMeta.tanggalRapor,
				batchTitle: `Piagam_Semua_Juara_Kelas_${tahunAjaran.replace('/', '-')}`,
			};
			if (mode === 'browser') {
				printBatchPiagamBrowser(allTopItems, commonData);
				return;
			}
			generateBatchPiagamPDF(allTopItems, commonData);
			if (showToast) showToast(`Sebanyak ${allTopItems.length} piagam juara kelas berhasil digenerate!`);
		} catch (err) {
			if (showToast) showToast('Gagal cetak massal: ' + err.message, 'error');
		}
	};

	const getJuaraUmumListByTingkat = useCallback((jUmumObj, tingkatKey) => {
		if (!jUmumObj) return [];
		if (tingkatKey === 'sekolah') return jUmumObj.sekolah || [];
		const num = parseTingkatNumber(tingkatKey);
		if (num && Array.isArray(jUmumObj[`tingkat_${num}`])) {
			return jUmumObj[`tingkat_${num}`];
		}
		return [];
	}, []);

	// Cetak Piagam Juara Umum / Paralel Tingkat
	const handleCetakPiagamJuaraUmum = (mode = 'pdf') => {
		const jUmum = juaraData?.juara_umum || {};
		const listToPrint = getJuaraUmumListByTingkat(jUmum, selectedJuaraTingkat).slice(0, 3);

		if (listToPrint.length === 0) {
			if (showToast) showToast('Belum ada data juara untuk kategori ini', 'error');
			return;
		}

		try {
			const isSekolah = selectedJuaraTingkat === 'sekolah';
			const labelKategori = isSekolah ? 'SEKOLAH' : `TINGKAT ${selectedJuaraTingkat}`;
			const prefixKategori = isSekolah ? 'JUARA UMUM' : 'JUARA PARALEL';
			const titleKategori = isSekolah ? 'Juara Umum Sekolah' : `Juara Paralel Tingkat ${selectedJuaraTingkat}`;
			const items = listToPrint.map((s) => ({
				siswa: s,
				juaraLabel: s.juara_label || `${prefixKategori} ${labelKategori}`,
				kelas: s.kelas,
				waliKelasName: s.wali_kelas,
				waliKelasNip: s.nip_wali,
				wakaKurikulumName: settings.nama_waka_kurikulum || '',
				wakaKurikulumNip: settings.nip_waka_kurikulum || '',
				rataRata: s.rata_rata,
				totalNilai: s.total_nilai,
			}));
			const commonData = {
				schoolProfile: piagamSchoolProfile,
				tahunAjaran,
				semester,
				tanggalPiagam: resolvedPiagamMeta.tanggalRapor,
				batchTitle: `Piagam_${titleKategori.replace(/\s+/g, '_')}`,
			};

			if (mode === 'browser') {
				printBatchPiagamBrowser(items, commonData);
				return;
			}

			generateBatchPiagamPDF(items, commonData);
			if (showToast) showToast(`Piagam ${titleKategori} berhasil dibuat!`);
		} catch (err) {
			if (showToast) showToast('Gagal cetak piagam juara: ' + err.message, 'error');
		}
	};

	const juaraKelasMap = juaraData?.juara_kelas_map || {};
	const juaraUmum = juaraData?.juara_umum || {};
	const kelasListJuara = juaraData?.kelas_list || [];

	const currentJuaraClassStudents = useMemo(() => {
		if (selectedJuaraKelas === 'ALL') {
			const all = [];
			Object.keys(juaraKelasMap).forEach((k) => {
				const top3 = (juaraKelasMap[k] || []).slice(0, 3);
				all.push(...top3);
			});
			if (!juaraSearchQuery.trim()) return all;
			const q = juaraSearchQuery.toLowerCase();
			return all.filter(
				(s) =>
					s.nama_lengkap?.toLowerCase().includes(q) ||
					s.nis?.includes(q) ||
					s.kelas?.toLowerCase().includes(q)
			);
		}

		if (!selectedJuaraKelas || !juaraKelasMap[selectedJuaraKelas]) return [];
		const list = (juaraKelasMap[selectedJuaraKelas] || []).slice(0, 3);
		if (!juaraSearchQuery.trim()) return list;
		const q = juaraSearchQuery.toLowerCase();
		return list.filter((s) => s.nama_lengkap?.toLowerCase().includes(q) || s.nis?.includes(q));
	}, [selectedJuaraKelas, juaraKelasMap, juaraSearchQuery]);

	const top3JuaraKelas = useMemo(() => {
		if (!selectedJuaraKelas || selectedJuaraKelas === 'ALL' || !juaraKelasMap[selectedJuaraKelas]) return [];
		return (juaraKelasMap[selectedJuaraKelas] || []).slice(0, 3);
	}, [selectedJuaraKelas, juaraKelasMap]);

	const currentJuaraUmumList = useMemo(() => {
		let list = getJuaraUmumListByTingkat(juaraUmum, selectedJuaraTingkat).slice(0, 3);

		if (!juaraSearchQuery.trim()) return list;
		const q = juaraSearchQuery.toLowerCase();
		return list.filter((s) => s.nama_lengkap?.toLowerCase().includes(q) || s.kelas?.toLowerCase().includes(q));
	}, [selectedJuaraTingkat, juaraUmum, juaraSearchQuery, getJuaraUmumListByTingkat]);

	const top3JuaraUmum = useMemo(() => {
		return currentJuaraUmumList.slice(0, 3);
	}, [currentJuaraUmumList]);

	const handleExportJuaraExcel = () => {
		if (!juaraData) {
			showToast('Data juara belum siap diekspor', 'error');
			return;
		}

		try {
			const wb = XLSX.utils.book_new();

			// 1. Sheet Juara 1-3 Setiap Rombel
			const rowsKelas = [];
			const kMap = juaraData.juara_kelas_map || {};
			Object.keys(kMap).forEach((kls) => {
				(kMap[kls] || []).slice(0, 3).forEach((s) => {
					rowsKelas.push({
						Kelas: s.kelas,
						Peringkat: `Juara ${s.rank_kelas}`,
						NIS: s.nis || '-',
						NISN: s.nisn || '-',
						'Nama Lengkap': s.nama_lengkap,
						'Total Nilai': s.total_nilai,
						'Rata-Rata': s.rata_rata,
						Predikat: s.juara_label,
						'Wali Kelas': s.wali_kelas || '-',
					});
				});
			});
			const wsKelas = XLSX.utils.json_to_sheet(rowsKelas);
			XLSX.utils.book_append_sheet(wb, wsKelas, 'Juara 1-3 Tiap Rombel');

			// 2. Sheet Juara Umum (1-3 Besar)
			const rowsUmum = [];
			(juaraData.juara_umum?.sekolah || []).slice(0, 3).forEach((s, idx) => {
				rowsUmum.push({
					Peringkat: `Juara Umum ${idx + 1}`,
					Kelas: s.kelas,
					NIS: s.nis || '-',
					'Nama Lengkap': s.nama_lengkap,
					'Total Nilai': s.total_nilai,
					'Rata-Rata': s.rata_rata,
					Predikat: s.juara_label,
				});
			});
			const wsUmum = XLSX.utils.json_to_sheet(rowsUmum);
			XLSX.utils.book_append_sheet(wb, wsUmum, 'Juara Umum Top 3');

			const filename = buildERaporExportFilename({
				prefix: 'Rekap_Juara_Top3',
				semester,
				tahunAjaran,
				ext: 'xlsx',
			});
			XLSX.writeFile(wb, filename);
			showToast('Rekapitulasi Juara 1-3 Rapor berhasil diekspor ke Excel!');
		} catch (err) {
			showToast('Gagal ekspor excel: ' + err.message, 'error');
		}
	};

	// Fetch Master Awal
	const fetchInitialData = useCallback(async () => {
		try {
			setLoading(true);
			const [resKelas, resEkskul, resTemplate, resKka, resAuth, pProfile] = await Promise.all([
				fetch('/api/kelas'),
				fetch('/api/erapor/master-ekskul'),
				fetch('/api/erapor/template-catatan'),
				fetch('/api/erapor/kka-config').catch(() => null),
				fetch('/api/auth/me').catch(() => null),
				fetchSchoolProfile().catch(() => DEFAULT_PROFIL_SEKOLAH),
			]);
			if (pProfile) {
				setProfilSekolah(pProfile);
			}

			if (resAuth && resAuth.ok) {
				const authData = await resAuth.json().catch(() => null);
				if (authData?.user?.role) {
					setCurrentUserRole(authData.user.role);
				}
			}

			await refreshSettings();

			let kList = [];
			if (resKelas.ok) {
				kList = (await resKelas.json()) || [];
				setKelasList(kList);
				if (kList.length > 0) setSelectedPlenoKelasId((prev) => prev || kList[0].id);
			}

			if (resEkskul.ok) {
				setEkskulList(await resEkskul.json());
			}

			if (resTemplate.ok) {
				setTemplateList(await resTemplate.json());
			}

			if (resKka && resKka.ok) {
				const kkaJson = await resKka.json().catch(() => null);
				if (kkaJson) setKkaConfig(normalizeKkaConfig(kkaJson));
			}
		} catch (err) {
			console.error('Error fetching kurikulum rapor data:', err);
			showToast('Gagal memuat pengaturan rapor', 'error');
		} finally {
			setLoading(false);
		}
	}, [refreshSettings, showToast]);

	const fetchLocksByPeriode = useCallback(async () => {
		if (isAcademicLoading || !tahunAjaran || !semester) return;
		try {
			const resLocks = await fetch(`/api/erapor/lock-kelas?tahun_ajaran=${encodeURIComponent(tahunAjaran)}&semester=${semester}`);
			if (resLocks.ok) {
				const lJson = await resLocks.json();
				setLockMap(lJson.locks || {});
				if (lJson.is_locked_global !== undefined) {
					setIsLockedGlobal(Boolean(lJson.is_locked_global));
				}
			} else {
				const errJson = await resLocks.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal memuat status kunci rombel.', 'error');
			}
		} catch (err) {
			console.error('Error fetching lock status:', err);
			showToast('Gagal memuat status kunci rombel.', 'error');
		}
	}, [isAcademicLoading, tahunAjaran, semester, setIsLockedGlobal, showToast]);

	useEffect(() => {
		fetchLocksByPeriode();
	}, [fetchLocksByPeriode]);

	useEffect(() => {
		fetchInitialData();
	}, [fetchInitialData]);

	// Toggle Global Master Lock
	const handleToggleGlobalLock = async () => {
		const nextState = !isLockedGlobal;
		const confirmMsg = nextState
			? 'KUNCI SELURUH E-RAPOR: Semua guru mapel dan wali kelas tidak akan bisa lagi mengubah nilai / catatan rapor. Lanjutkan?'
			: 'BUKA KUNCI GLOBAL: Mengizinkan kembali wali kelas untuk mengelola kunci kelas binaannya. Lanjutkan?';

		const confirmRes = await Swal.fire({
			title: nextState ? 'Kunci Seluruh E-Rapor?' : 'Buka Kunci Global?',
			text: confirmMsg,
			icon: nextState ? 'warning' : 'question',
			showCancelButton: true,
			confirmButtonText: nextState ? 'Ya, Kunci Global' : 'Ya, Buka Kunci',
			cancelButtonText: 'Batal',
			confirmButtonColor: nextState ? '#e11d48' : '#10b981',
		});
		if (!confirmRes.isConfirmed) return;

		try {
			setSaving(true);
			const res = await fetch('/api/erapor/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					...settings,
					is_locked_global: nextState,
				}),
			});

			if (res.ok) {
				setIsLockedGlobal(nextState);
				setSettings((prev) => ({ ...prev, is_locked_global: nextState }));
				showToast(nextState ? 'E-Rapor berhasil dikunci secara global!' : 'Kunci global berhasil dibuka!');
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal memperbarui status kunci global', 'error');
			}
		} catch (err) {
			showToast('Gagal memperbarui status kunci global', 'error');
		} finally {
			setSaving(false);
		}
	};

	// Toggle Kunci Kelas (Level 1)
	const handleToggleClassLock = async (kelasId, currentLockState) => {
		const nextState = !currentLockState;
		try {
			const res = await fetch('/api/erapor/lock-kelas', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas_id: kelasId,
					tahun_ajaran: tahunAjaran,
					semester,
					lock: nextState,
					catatan: nextState ? 'Dikunci via Manajemen Kurikulum' : 'Dibuka via Manajemen Kurikulum',
				}),
			});

			if (res.ok) {
				const data = await res.json();
				setLockMap((prev) => ({
					...prev,
					[kelasId]: {
						is_locked_wali: nextState,
						locked_at_wali: data.locked_at_wali,
						locked_by_name: data.locked_by_name || 'Kurikulum',
					},
				}));
				showToast(nextState ? 'Nilai rombel berhasil dikunci!' : 'Kunci rombel berhasil dibuka!');
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal mengubah status kunci kelas', 'error');
			}
		} catch (err) {
			showToast('Gagal mengubah status kunci kelas', 'error');
		}
	};

	// Master Ekskul Handlers
	const handleAddEkskul = async () => {
		if (!newEkskul.nama_ekskul.trim()) {
			showToast('Nama ekstrakurikuler wajib diisi', 'error');
			return;
		}

		const chosenTingkat =
			Array.isArray(newEkskul.tingkat) && newEkskul.tingkat.length > 0
				? newEkskul.tingkat
				: [...tingkatNums];

		const updated = [
			...ekskulList,
			{
				id: Date.now(),
				nama_ekskul: newEkskul.nama_ekskul.trim(),
				kategori: newEkskul.kategori,
				deskripsi_standar: newEkskul.deskripsi_standar.trim() || 'Aktif dan tertib mengikuti kegiatan ekstrakurikuler.',
				tingkat: chosenTingkat,
				urutan: ekskulList.length + 1,
				is_aktif: true,
			},
		];

		try {
			const res = await fetch('/api/erapor/master-ekskul', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(updated),
			});

			if (res.ok) {
				const json = await res.json();
				setEkskulList(Array.isArray(json?.list) ? json.list : updated);
				setNewEkskul({ nama_ekskul: '', kategori: 'Pilihan', deskripsi_standar: '', tingkat: [...tingkatNums] });
				showToast('Ekstrakurikuler berhasil ditambahkan!');
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal menyimpan ekskul baru', 'error');
			}
		} catch (err) {
			showToast('Gagal menyimpan ekskul baru', 'error');
		}
	};

	const handleToggleEkskulTingkat = async (id, targetTingkat) => {
		const targetNum = parseInt(targetTingkat, 10);
		const previousList = ekskulList;
		const updated = ekskulList.map((e) => {
			if (e.id !== id) return e;
			const currentList = normalizeTingkatArray(e.tingkat, e.nama_ekskul, jenjangConfig.jenjang);
			const isIncluded = currentList.includes(targetNum);
			let nextList = isIncluded
				? currentList.filter((x) => x !== targetNum)
				: [...currentList, targetNum].sort((a, b) => a - b);

			// Minimal harus ada 1 jenjang aktif
			if (nextList.length === 0) {
				nextList = [targetNum];
			}
			return { ...e, tingkat: nextList };
		});

		// Optimistic update: langsung ubah UI seketika tanpa jeda
		setEkskulList(updated);

		try {
			const res = await fetch('/api/erapor/master-ekskul', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(updated),
			});
			if (!res.ok) throw new Error('Gagal menyimpan');
			const json = await res.json().catch(() => ({}));
			if (Array.isArray(json?.list)) setEkskulList(json.list);
			showToast('Kombinasi jenjang kelas berhasil disimpan!');
		} catch (err) {
			setEkskulList(previousList);
			showToast('Gagal memperbarui jenjang ekskul', 'error');
		}
	};

	const handleDeleteEkskul = async (id, nama_ekskul = 'ekstrakurikuler ini') => {
		const result = await Swal.fire({
			title: 'Hapus Ekstrakurikuler?',
			text: `Kegiatan "${nama_ekskul}" akan dihapus dari daftar master resmi sekolah.`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#e11d48',
			cancelButtonColor: '#6b7280',
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
		});

		if (!result.isConfirmed) return;

		// Tampilkan popup loading seketika saat proses penghapusan berjalan
		Swal.fire({
			title: 'Menghapus Ekstrakurikuler...',
			text: `Sedang memproses penghapusan "${nama_ekskul}"...`,
			allowOutsideClick: false,
			allowEscapeKey: false,
			showConfirmButton: false,
			didOpen: () => {
				Swal.showLoading();
			},
		});

		const updated = ekskulList.filter((e) => e.id !== id);
		try {
			const res = await fetch('/api/erapor/master-ekskul', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(updated),
			});
			if (res.ok) {
				const json = await res.json().catch(() => ({}));
				setEkskulList(Array.isArray(json?.list) ? json.list : updated);
				Swal.fire({
					icon: 'success',
					title: 'Terhapus',
					text: `Ekstrakurikuler "${nama_ekskul}" berhasil dihapus.`,
					timer: 1500,
					showConfirmButton: false,
				});
			} else {
				const errJson = await res.json().catch(() => ({}));
				throw new Error(errJson.error || 'Gagal menghapus');
			}
		} catch (err) {
			Swal.fire({
				icon: 'error',
				title: 'Gagal',
				text: err.message || 'Gagal menghapus ekstrakurikuler',
			});
		}
	};

	// Master Template Catatan Handlers
	const handleAddTemplate = async () => {
		if (isSavingTemplate) return;
		const judulTrim = newTemplate.judul.trim();
		const isiTrim = newTemplate.isi_catatan.trim();
		if (!judulTrim || !isiTrim) {
			showToast('Judul dan isi catatan wajib diisi', 'error');
			return;
		}

		const isDuplicate = templateList.some(
			(t) =>
				(String(t.kategori || '').trim().toLowerCase() === String(newTemplate.kategori || '').trim().toLowerCase() &&
					String(t.judul || '').trim().toLowerCase() === judulTrim.toLowerCase()) ||
				String(t.isi_catatan || '').trim().toLowerCase() === isiTrim.toLowerCase()
		);
		if (isDuplicate) {
			showToast('Template dengan kategori & judul atau isi catatan yang sama sudah ada', 'error');
			return;
		}

		const updated = [
			...templateList,
			{
				id: Date.now(),
				kategori: newTemplate.kategori,
				judul: judulTrim,
				isi_catatan: isiTrim,
				urutan: templateList.length + 1,
				is_aktif: true,
			},
		];

		setIsSavingTemplate(true);
		try {
			const res = await fetch('/api/erapor/template-catatan', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(updated),
			});
			if (res.ok) {
				const json = await res.json().catch(() => ({}));
				setTemplateList(Array.isArray(json?.list) ? json.list : updated);
				setNewTemplate({ kategori: 'Motivasi & Pendampingan', judul: '', isi_catatan: '' });
				showToast('Template catatan berhasil ditambahkan!');
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal menyimpan template catatan', 'error');
			}
		} catch (err) {
			showToast('Gagal menyimpan template catatan', 'error');
		} finally {
			setIsSavingTemplate(false);
		}
	};

	const handleDeleteTemplate = async (id, judul = 'template ini') => {
		const result = await Swal.fire({
			title: 'Hapus Template Catatan?',
			text: `Template "${judul}" akan dihapus dari bank preset wali kelas.`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#e11d48',
			cancelButtonColor: '#6b7280',
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
		});

		if (!result.isConfirmed) return;

		// Tampilkan popup loading seketika saat proses penghapusan berjalan
		Swal.fire({
			title: 'Menghapus Template...',
			text: `Sedang memproses penghapusan "${judul}"...`,
			allowOutsideClick: false,
			allowEscapeKey: false,
			showConfirmButton: false,
			didOpen: () => {
				Swal.showLoading();
			},
		});

		const updated = templateList.filter((t) => t.id !== id);
		try {
			const res = await fetch('/api/erapor/template-catatan', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(updated),
			});
			if (res.ok) {
				const json = await res.json().catch(() => ({}));
				setTemplateList(Array.isArray(json?.list) ? json.list : updated);
				Swal.fire({
					icon: 'success',
					title: 'Terhapus',
					text: `Template "${judul}" berhasil dihapus.`,
					timer: 1500,
					showConfirmButton: false,
				});
			} else {
				const errJson = await res.json().catch(() => ({}));
				throw new Error(errJson.error || 'Gagal menghapus');
			}
		} catch (err) {
			Swal.fire({
				icon: 'error',
				title: 'Gagal',
				text: err.message || 'Gagal menghapus template catatan',
			});
		}
	};

	// Pengaturan Ekskul KKA (Otomatis dari Nilai Informatika)
	const handleSaveKkaConfig = async () => {
		if (isReadOnlyKepsek || savingKka) return;
		try {
			setSavingKka(true);
			const res = await fetch('/api/erapor/kka-config', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(kkaConfig),
			});
			const json = await res.json().catch(() => ({}));
			if (!res.ok) {
				showToast(json.error || 'Gagal menyimpan konfigurasi KKA', 'error');
				return;
			}
			if (json.config) setKkaConfig(normalizeKkaConfig(json.config));
			showToast('Konfigurasi Ekskul KKA berhasil disimpan!');
		} catch (err) {
			showToast('Gagal menyimpan konfigurasi KKA: ' + err.message, 'error');
		} finally {
			setSavingKka(false);
		}
	};

	const handleResetKkaDefault = () => {
		if (isReadOnlyKepsek) return;
		setKkaConfig(normalizeKkaConfig(DEFAULT_KKA_CONFIG));
		showToast('Template & skala KKA dikembalikan ke default SMP. Klik Simpan untuk menerapkan.');
	};

	const handleToggleKkaTingkat = (targetTingkat) => {
		if (isReadOnlyKepsek) return;
		const num = parseInt(targetTingkat, 10);
		setKkaConfig((prev) => {
			const cur = Array.isArray(prev.tingkat) ? prev.tingkat : [];
			const next = cur.includes(num)
				? cur.filter((x) => x !== num)
				: [...cur, num].sort((a, b) => a - b);
			return { ...prev, tingkat: next };
		});
	};

	const handleUpdateKkaRule = (ruleKey, field, value) => {
		if (isReadOnlyKepsek) return;
		setKkaConfig((prev) => ({
			...prev,
			rules: (prev.rules || []).map((r) => {
				if (r.key !== ruleKey) return r;
				if (field === 'min_score') {
					const parsed = value === '' ? 0 : Math.max(0, Math.min(100, parseInt(value, 10) || 0));
					return { ...r, min_score: parsed };
				}
				return { ...r, [field]: value };
			}),
		}));
	};

	// Fetch Data Pleno Kenaikan Kelas
	const fetchPlenoData = useCallback(async () => {
		if (isAcademicLoading || !selectedPlenoKelasId || !tahunAjaran) return;
		try {
			setLoadingPleno(true);
			const res = await fetch(`/api/erapor/pleno?kelas_id=${selectedPlenoKelasId}&tahun_ajaran=${encodeURIComponent(tahunAjaran)}`);
			if (res.ok) {
				const json = await res.json();
				setPlenoData(json);
				const initialDecisions = {};
				(json.evaluasi || []).forEach((e) => {
					initialDecisions[e.siswa_id] = {
						keputusan: e.keputusan_pleno || e.default_next_class,
						catatan: e.catatan_pleno || '',
					};
				});
				setPlenoDecisions(initialDecisions);
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal memuat data pleno kelas', 'error');
			}
		} catch (err) {
			console.error('Error fetching pleno data:', err);
			showToast('Gagal memuat data pleno kelas', 'error');
		} finally {
			setLoadingPleno(false);
		}
	}, [isAcademicLoading, selectedPlenoKelasId, tahunAjaran]);

	useEffect(() => {
		if (activeTab === 'pleno') {
			fetchPlenoData();
		}
	}, [activeTab, fetchPlenoData]);

	const handleSavePlenoDecisions = async () => {
		try {
			setSaving(true);
			const evaluations = {};
			(plenoData?.evaluasi || []).forEach((e) => {
				evaluations[e.siswa_id] = e;
			});
			const res = await fetch('/api/erapor/pleno', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas_id: selectedPlenoKelasId,
					tahun_ajaran: tahunAjaran,
					decisions: plenoDecisions,
					evaluations,
				}),
			});

			if (res.ok) {
				showToast('Keputusan pleno kenaikan kelas berhasil disimpan!');
				await fetchPlenoData();
			} else {
				const errJson = await res.json().catch(() => ({}));
				showToast(errJson.error || 'Gagal menyimpan keputusan pleno', 'error');
			}
		} catch (err) {
			showToast('Terjadi kesalahan jaringan', 'error');
		} finally {
			setSaving(false);
		}
	};

	if (loading) {
		return (
			<div className='p-16 text-center bg-white border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
				<Loader />
				<p className='text-sm font-black text-black'>Memuat data Manajemen E-Rapor...</p>
			</div>
		);
	}

	return (
		<div className='space-y-6'>
			<ArchiveBanner />
			{isReadOnlyKepsek && (
				<div className='p-4 bg-indigo-50 border-3 border-indigo-500 rounded-2xl shadow-[3px_3px_0px_0px_#6366f1] flex items-center gap-3 text-indigo-950'>
					<div className='w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 border-2 border-black shadow-[2px_2px_0px_0px_#000]'>
						<ShieldCheck className='w-5 h-5' />
					</div>
					<div>
						<div className='text-xs sm:text-sm font-black'>
							MODE KEPALA SEKOLAH: KELOLA TITIMANGSA &amp; SUPERVISI E-RAPOR
						</div>
						<p className='text-xs text-indigo-900 font-medium mt-0.5'>
							Anda memiliki hak kelola penuh pada <strong>Tab Titimangsa &amp; Pejabat</strong> (termasuk jadwal multi-Tahun Ajaran). Untuk Tab Kunci Nilai, Master Ekskul &amp; Catatan, serta Pleno Kenaikan Kelas tetap bersifat <strong>Hanya Baca (Supervisi)</strong>.
						</p>
					</div>
				</div>
			)}
			{/* Toast Notifikasi */}
			{notification && (
				<div
					className={`fixed bottom-6 right-6 z-50 px-5 py-3 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] text-xs font-black flex items-center gap-2 ${
						notification.type === 'error' ? 'bg-rose-200 text-rose-900' : 'bg-emerald-200 text-emerald-900'
					}`}>
					{notification.type === 'error' ? <AlertTriangle className='w-4 h-4' /> : <Check className='w-4 h-4' />}
					<span>{notification.msg}</span>
				</div>
			)}

			{/* Banner Header Kurikulum E-Rapor */}
			<div className='p-6 bg-gradient-to-r from-yellow-300 via-amber-200 to-rose-200 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4'>
				<div className='space-y-1.5'>
					<span className='px-3 py-1 bg-black text-white rounded-lg text-[10px] font-black uppercase tracking-wider'>
						Pusat Kontrol Akademik
					</span>
					<h1 className='text-2xl font-black text-black flex items-center gap-2.5'>
						<ShieldCheck className='w-7 h-7 text-black' />
						<span>Manajemen & Pengesahan E-Rapor</span>
					</h1>
					<p className='text-xs sm:text-sm font-medium text-gray-800'>
						Atur titimangsa, kendalikan kunci nilai 2-tingkat, master ekstrakurikuler, bank catatan, dan pleno kenaikan kelas.
					</p>
				</div>

				<div className='flex items-center gap-2.5 flex-wrap'>
					<Link
						href='/kurikulum/rapor/cetak'
						className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2.5px_2.5px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all flex items-center gap-2 cursor-pointer'
						title='Pratinjau / Cetak Dokumen Rapor Seluruh Rombel'>
						<Printer className='w-4 h-4' />
						<span>Pratinjau / Cetak Rapor Rombel</span>
					</Link>
					<AcademicPeriodChip />
				</div>
			</div>

			{/* Navigasi Tab Menu Kurikulum */}
			<div className='flex flex-wrap gap-2.5 bg-white p-2 border-3 border-black rounded-2xl shadow-[3px_3px_0px_0px_#000]'>
				<button
					onClick={() => setActiveTab('titimangsa')}
					className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
						activeTab === 'titimangsa'
							? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
							: 'text-gray-700 hover:bg-gray-100'
					}`}>
					<Calendar className='w-4 h-4' />
					<span>Titimangsa & Pejabat</span>
				</button>

				<button
					onClick={() => setActiveTab('locking')}
					className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
						activeTab === 'locking'
							? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
							: 'text-gray-700 hover:bg-gray-100'
					}`}>
					<Lock className='w-4 h-4' />
					<span>Kunci Nilai 2-Tingkat</span>
					{isLockedGlobal && (
						<span className='px-2 py-0.5 bg-rose-500 text-white text-[10px] rounded-full font-black animate-pulse'>
							Locked
						</span>
					)}
				</button>

				<button
					onClick={() => setActiveTab('ekskul_catatan')}
					className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
						activeTab === 'ekskul_catatan'
							? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
							: 'text-gray-700 hover:bg-gray-100'
					}`}>
					<Award className='w-4 h-4' />
					<span>Master Ekskul & Catatan</span>
				</button>

				<button
					onClick={() => setActiveTab('pleno')}
					className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
						activeTab === 'pleno'
							? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
							: 'text-gray-700 hover:bg-gray-100'
					}`}>
					<Users className='w-4 h-4' />
					<span>Pleno Kenaikan Kelas</span>
					<span className='px-2 py-0.5 bg-blue-500 text-white text-[10px] rounded-full font-black'>
						Sem 2
					</span>
				</button>

				<button
					onClick={() => setActiveTab('juara_piagam')}
					className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
						activeTab === 'juara_piagam'
							? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
							: 'text-gray-700 hover:bg-gray-100'
					}`}>
					<Trophy className='w-4 h-4 text-amber-700' />
					<span>Juara & Piagam</span>
					<span className='px-2 py-0.5 bg-amber-500 text-white text-[10px] rounded-full font-black'>
						Piagam
					</span>
				</button>
			</div>

			{/* ========================================================================= */}
			{/* TAB 1: TITIMANGSA & PEJABAT PENANDATANGAN                                  */}
			{/* ========================================================================= */}
			{activeTab === 'titimangsa' && (
				<TitimangsaRaporSection
					settings={settings}
					tahunAjaran={tahunAjaran}
					semester={semester}
					isKepsek={isReadOnlyKepsek}
					saving={saving}
					periodeList={periodeList}
					tahunAjarOptions={tahunAjarOptions}
					editingPeriodeKey={editingPeriodeKey}
					unifiedForm={unifiedForm}
					setUnifiedForm={setUnifiedForm}
					onSelectPeriode={handleSelectPeriode}
					onSaveUnified={handleSaveUnified}
					onDeletePeriode={handleDeletePeriode}
					sekolahHref={isReadOnlyKepsek ? '/kepsek/sekolah' : '/admin/sekolah'}
					cetakHref={isReadOnlyKepsek ? '/kepsek/rapor/cetak' : '/kurikulum/rapor/cetak'}
				/>
			)}

			{/* ========================================================================= */}
			{/* TAB 2: SISTEM KUNCI NILAI 2-TINGKAT                                      */}
			{/* ========================================================================= */}
			{activeTab === 'locking' && (
				<div className='space-y-6'>
					{/* Card Global Master Lock (Level 2) */}
					<div
						className={`p-6 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
							isLockedGlobal ? 'bg-rose-100' : 'bg-emerald-50'
						}`}>
						<div className='space-y-1.5'>
							<div className='flex items-center gap-2'>
								{isLockedGlobal ? (
									<Lock className='w-6 h-6 text-rose-600' />
								) : (
									<Unlock className='w-6 h-6 text-emerald-600' />
								)}
								<h3 className='text-lg font-black text-black'>
									Kunci Global E-Rapor (Level 2 — Kurikulum)
								</h3>
							</div>
							<p className='text-xs text-gray-700 max-w-2xl leading-relaxed'>
								{isLockedGlobal ? (
									<span className='font-bold text-rose-800'>
										E-Rapor sedang TERKUNCI TOTAL. Seluruh guru mapel dan wali kelas berstatus read-only (tidak dapat mengubah nilai dan catatan).
									</span>
								) : (
									<span>
										E-Rapor terbuka normal. Wali kelas dapat mengunci kelasnya masing-masing (Level 1) setelah verifikasi leger.
									</span>
								)}
							</p>
						</div>

						<button
							onClick={handleToggleGlobalLock}
							disabled={saving || isReadOnlyKepsek}
							title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : undefined}
							className={`px-5 py-2.5 rounded-xl border-2 border-black shadow-[3px_3px_0px_#000] font-black text-xs sm:text-sm cursor-pointer transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
								isLockedGlobal
									? 'bg-emerald-300 hover:bg-emerald-400 text-black'
									: 'bg-rose-400 hover:bg-rose-500 text-white'
							}`}>
							{isLockedGlobal ? <Unlock className='w-4 h-4' /> : <Lock className='w-4 h-4' />}
							<span>{isLockedGlobal ? 'Buka Kunci Global' : 'Kunci Seluruh E-Rapor'}</span>
						</button>
					</div>

					{/* Tabel Monitoring Kunci Rombel oleh Wali Kelas (Level 1) */}
					<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
						<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b-2 border-black pb-3'>
							<div>
								<h3 className='text-base sm:text-lg font-black text-black'>
									Status Kunci Nilai Rombel (Level 1 — Wali Kelas)
								</h3>
								<p className='text-xs text-gray-600'>
									Kelas yang terkunci oleh wali kelas menandakan nilai sudah difinalisasi dan tidak dapat diedit guru mapel.
								</p>
							</div>
							<button
								onClick={fetchInitialData}
								className='px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border-2 border-black rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer'>
								<RefreshCw className='w-3.5 h-3.5' />
								<span>Segarkan Status</span>
							</button>
						</div>

						<div className='overflow-x-auto'>
							<table className='w-full border-collapse text-xs sm:text-sm'>
								<thead>
									<tr className='bg-gray-100 border-b-2 border-black text-left'>
										<th className='p-3 font-black text-center w-12'>No</th>
										<th className='p-3 font-black w-32'>Kelas</th>
										<th className='p-3 font-black'>Wali Kelas</th>
										<th className='p-3 font-black text-center w-48'>Status Kunci Rombel</th>
										<th className='p-3 font-black text-center w-36'>Aksi Kurikulum</th>
									</tr>
								</thead>
								<tbody>
									{kelasList.map((k, idx) => {
										const lockInfo = lockMap[k.id];
										const isWaliLocked = Boolean(lockInfo?.is_locked_wali);
										const isLocked = Boolean(isWaliLocked || isLockedGlobal);
										const lockedByLabel = isWaliLocked
											? lockInfo?.locked_by_name || 'Wali Kelas'
											: 'Kurikulum (Global)';

										return (
											<tr key={k.id} className='border-b border-gray-200 hover:bg-gray-50'>
												<td className='p-3 text-center font-bold'>{idx + 1}</td>
												<td className='p-3 font-black'>{k.nama_kelas}</td>
												<td className='p-3 font-semibold text-gray-800'>
													{k.wali_kelas || k.wali?.nama_lengkap || 'Belum Ditugaskan'}
												</td>
												<td className='p-3 text-center'>
													{isLocked ? (
														<span className='inline-flex items-center gap-1.5 px-3 py-1 bg-amber-100 text-amber-900 border-2 border-amber-400 rounded-xl text-xs font-black shadow-[1px_1px_0px_#000]'>
															<Lock className='w-3 h-3 text-amber-700' />
															<span>Terkunci ({lockedByLabel})</span>
														</span>
													) : (
														<span className='inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-100 text-emerald-900 border-2 border-emerald-400 rounded-xl text-xs font-black'>
															<Unlock className='w-3 h-3 text-emerald-700' />
															<span>Terbuka (Input Aktif)</span>
														</span>
													)}
												</td>
												<td className='p-3 text-center'>
													<button
														onClick={() => handleToggleClassLock(k.id, isWaliLocked)}
														disabled={isReadOnlyKepsek}
														title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : undefined}
														className={`px-3 py-1.5 rounded-lg border-2 border-black text-xs font-bold shadow-[2px_2px_0px_#000] cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
															isWaliLocked
																? 'bg-rose-100 hover:bg-rose-200 text-rose-800'
																: 'bg-yellow-200 hover:bg-yellow-300 text-black'
														}`}>
														{isWaliLocked ? 'Buka Kunci' : 'Kunci Rombel'}
													</button>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}

			{/* ========================================================================= */}
			{/* TAB 3: MASTER EKSTRAKURIKULER & BANK TEMPLATE CATATAN                     */}
			{/* ========================================================================= */}
			{activeTab === 'ekskul_catatan' && (
				<div className='space-y-6'>
					<div className='flex flex-wrap gap-2 border-b-2 border-black pb-2'>
						<button
							onClick={() => setSubTabEkskulCatatan('ekskul')}
							className={`px-4 py-2 rounded-xl text-xs font-black border-2 border-black cursor-pointer transition-all ${
								subTabEkskulCatatan === 'ekskul'
									? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
									: 'bg-gray-100 hover:bg-white'
							}`}>
							🏆 Master Ekstrakurikuler ({ekskulList.length})
						</button>
						<button
							onClick={() => setSubTabEkskulCatatan('kka')}
							className={`px-4 py-2 rounded-xl text-xs font-black border-2 border-black cursor-pointer transition-all ${
								subTabEkskulCatatan === 'kka'
									? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
									: 'bg-gray-100 hover:bg-white'
							}`}>
							🤖 Ekskul KKA (Informatika)
						</button>
						<button
							onClick={() => setSubTabEkskulCatatan('catatan')}
							className={`px-4 py-2 rounded-xl text-xs font-black border-2 border-black cursor-pointer transition-all ${
								subTabEkskulCatatan === 'catatan'
									? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
									: 'bg-gray-100 hover:bg-white'
							}`}>
							📝 Bank Template Catatan Wali Kelas ({templateList.length})
						</button>
					</div>

					{/* SUBTAB A: MASTER EKSTRAKURIKULER */}
					{subTabEkskulCatatan === 'ekskul' && (
						<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-6'>
							<div className='space-y-1'>
								<div className='flex items-center gap-2'>
									<h3 className='text-lg font-black text-black'>Daftar Ekstrakurikuler Pilihan & Pramuka Wajib</h3>
									<span className='px-2.5 py-0.5 bg-yellow-200 border border-black rounded-lg text-xs font-black'>
										{ekskulList.length} Kegiatan
									</span>
								</div>
								<p className='text-xs text-gray-600'>
									Katalog kegiatan ekstrakurikuler non-mapel yang dapat dipilih dan diikuti siswa di halaman Wali Kelas.
								</p>
							</div>

							<div className='p-3.5 bg-purple-50 border-2 border-purple-300 rounded-2xl flex items-start sm:items-center gap-3 text-xs text-purple-950'>
								<span className='text-xl shrink-0'>💡</span>
								<div className='leading-relaxed'>
									<strong>Pemisahan Manajemen:</strong> Halaman ini khusus mengelola <strong>Pramuka (Wajib)</strong> dan <strong>Ekstrakurikuler Pilihan</strong> (Futsal, Hadrah, PMR, Seni, dll). Adapun mata pelajaran muatan pesantren (<strong>Aswaja &amp; Khot</strong>) kini dikelola terpusat langsung di menu <strong>Kurikulum &gt; Master Mapel</strong> lengkap dengan tombol urutan dan checkbox jenjang kelasnya.
								</div>
							</div>

							{/* Form Tambah Ekskul */}
							<div className='p-4 bg-gray-50 border-2 border-black rounded-2xl flex flex-wrap gap-3 items-end'>
								<div className='flex-1 min-w-[200px]'>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>
										Nama Kegiatan Ekstrakurikuler
									</label>
									<input
										type='text'
										value={newEkskul.nama_ekskul}
										onChange={(e) => setNewEkskul({ ...newEkskul, nama_ekskul: e.target.value })}
										placeholder="Contoh: Tahfidz Al-Qur'an"
										className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold'
									/>
								</div>

								<div className='w-40'>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>
										Kategori
									</label>
									<select
										value={newEkskul.kategori}
										onChange={(e) => setNewEkskul({ ...newEkskul, kategori: e.target.value })}
										className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold cursor-pointer'>
										<option value='Wajib'>Wajib (Pramuka)</option>
										<option value='Pilihan'>Pilihan</option>
									</select>
								</div>

								<div className='w-full sm:w-auto'>
									<div className='flex items-center justify-between gap-2 mb-1.5'>
										<label className='block text-[10px] font-black uppercase text-gray-600'>
											Target Jenjang Kelas:
										</label>
										<button
											type='button'
											onClick={() => setNewEkskul({ ...newEkskul, tingkat: [...tingkatNums] })}
											className='text-[10px] font-black text-blue-600 hover:underline cursor-pointer'>
											Pilih Semua ({tingkatNums.join(', ')})
										</button>
									</div>
									<div className='flex items-center gap-1.5 flex-wrap'>
										{tingkatNums.map((t) => {
											const currentList = Array.isArray(newEkskul.tingkat) ? newEkskul.tingkat : [...tingkatNums];
											const isChecked = currentList.includes(t);
											return (
												<label
													key={t}
													className={`px-3 py-1.5 rounded-xl border-2 border-black text-xs font-black cursor-pointer flex items-center gap-1.5 transition-all select-none ${
														isChecked
															? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
															: 'bg-white text-gray-400 hover:bg-gray-100'
													}`}>
													<input
														type='checkbox'
														checked={isChecked}
														onChange={(e) => {
															let next = e.target.checked
																? [...currentList, t].sort((a, b) => a - b)
																: currentList.filter((x) => x !== t);
															if (next.length === 0) next = [t]; // minimal 1 jenjang
															setNewEkskul({ ...newEkskul, tingkat: next });
														}}
														className='w-3.5 h-3.5 accent-black rounded cursor-pointer'
													/>
													<span>Kelas {t}</span>
												</label>
											);
										})}
									</div>
								</div>

								<div className='flex-1 min-w-[250px]'>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>
										Deskripsi Standar Rapor
									</label>
									<input
										type='text'
										value={newEkskul.deskripsi_standar}
										onChange={(e) => setNewEkskul({ ...newEkskul, deskripsi_standar: e.target.value })}
										placeholder='Keterangan capaian standar...'
										className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold'
									/>
								</div>

								<button
									onClick={handleAddEkskul}
									disabled={isReadOnlyKepsek}
									title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : undefined}
									className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
									<Plus className='w-4 h-4' />
									<span>Tambah</span>
								</button>
							</div>

							{/* Tabel Ekskul */}
							<div className='overflow-x-auto'>
								<table className='w-full border-collapse text-xs sm:text-sm'>
									<thead>
										<tr className='bg-gray-100 border-b-2 border-black text-left'>
											<th className='p-3 text-center w-12'>No</th>
											<th className='p-3 w-56'>Nama Ekstrakurikuler</th>
											<th className='p-3 w-32 text-center'>Kategori</th>
											<th className='p-3 w-56 text-center'>Target Jenjang (Centang Kelas)</th>
											<th className='p-3'>Deskripsi Standar</th>
											<th className='p-3 text-center w-20'>Aksi</th>
										</tr>
									</thead>
									<tbody>
										{ekskulList.map((e, idx) => (
											<tr key={e.id || idx} className='border-b border-gray-200 hover:bg-gray-50'>
												<td className='p-3 text-center font-bold'>{idx + 1}</td>
												<td className='p-3 font-black text-black'>{e.nama_ekskul}</td>
												<td className='p-3 text-center'>
													<span
														className={`px-2.5 py-1 rounded-lg text-[10px] font-black border ${
															e.kategori === 'Wajib'
																? 'bg-blue-100 text-blue-800 border-blue-400'
																: e.kategori === 'Wajib Pondok'
																? 'bg-emerald-100 text-emerald-800 border-emerald-400'
																: 'bg-gray-100 text-gray-800 border-gray-400'
														}`}>
														{e.kategori}
													</span>
												</td>
												<td className='p-3 text-center'>
													<div className='inline-flex items-center gap-1.5 p-1 bg-gray-50 border-2 border-black/20 rounded-xl shadow-[1px_1px_0px_#000]'>
														{tingkatNums.map((t, tIdx) => {
															const activeTingkat = normalizeTingkatArray(e.tingkat, e.nama_ekskul, jenjangConfig.jenjang);
															const isChecked = activeTingkat.includes(t);
															return (
																<button
																	key={t}
																	type='button'
																	onClick={() => handleToggleEkskulTingkat(e.id, t)}
																	disabled={isReadOnlyKepsek}
																	className={`px-2 py-1 rounded-lg text-[11px] font-black border-2 border-black transition-all flex items-center gap-1 cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed ${
																		isChecked
																			? tIdx === 2
																				? 'bg-indigo-300 text-indigo-950 shadow-[1px_1px_0px_#000]'
																				: tIdx === 1
																				? 'bg-purple-300 text-purple-950 shadow-[1px_1px_0px_#000]'
																				: 'bg-amber-300 text-amber-950 shadow-[1px_1px_0px_#000]'
																			: 'bg-white text-gray-400 hover:bg-gray-100 border-gray-300 opacity-60'
																	}`}
																	title={isChecked ? `Kelas ${t} Aktif (Klik untuk nonaktifkan)` : `Kelas ${t} Nonaktif (Klik untuk aktifkan)`}>
																	<span className={`text-[10px] ${isChecked ? 'font-black' : 'text-gray-400'}`}>
																		{isChecked ? '✓' : '✗'}
																	</span>
																	<span>Kls {t}</span>
																</button>
															);
														})}
													</div>
													<div className='mt-1 text-[10px] font-bold text-gray-600'>
														{(() => {
															const activeTingkat = normalizeTingkatArray(e.tingkat, e.nama_ekskul, jenjangConfig.jenjang);
															if (activeTingkat.length === tingkatNums.length) return `Semua Kelas (${tingkatNums.join(', ')})`;
															if (activeTingkat.length === 0) return 'Belum Diatur';
															return `Kelas ${activeTingkat.join(' & ')}`;
														})()}
													</div>
												</td>
												<td className='p-3 text-gray-700'>{e.deskripsi_standar || '-'}</td>
												<td className='p-3 text-center'>
													<button
														onClick={() => handleDeleteEkskul(e.id, e.nama_ekskul)}
														disabled={isReadOnlyKepsek}
														className='p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
														title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : 'Hapus Ekstrakurikuler'}>
														<Trash2 className='w-4 h-4' />
													</button>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</div>
					)}

					{/* SUBTAB B: BANK TEMPLATE CATATAN WALI KELAS */}
					{subTabEkskulCatatan === 'catatan' && (
						<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-6'>
							<div className='space-y-1'>
								<h3 className='text-lg font-black text-black'>Bank Preset Catatan Wali Kelas</h3>
								<p className='text-xs text-gray-600'>
									Preset kalimat pembinaan karakter yang dapat dipilih langsung oleh wali kelas saat mengisi rapor.
								</p>
							</div>

							{/* Form Tambah Template */}
							<div className='p-4 bg-gray-50 border-2 border-black rounded-2xl space-y-3'>
								<div className='grid grid-cols-1 sm:grid-cols-3 gap-3'>
									<div>
										<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>Kategori</label>
										<select
											value={newTemplate.kategori}
											onChange={(e) => setNewTemplate({ ...newTemplate, kategori: e.target.value })}
											className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold cursor-pointer'>
											<option value='Spiritual & Akhlak'>Spiritual &amp; Akhlak</option>
											<option value='Prestasi & Akademik'>Prestasi &amp; Akademik</option>
											<option value='Kemandirian & Kedisiplinan'>Kemandirian &amp; Kedisiplinan</option>
											<option value='Sosial & Gotong Royong'>Sosial &amp; Gotong Royong</option>
											<option value='Motivasi & Pendampingan'>Motivasi &amp; Pendampingan</option>
											<option value='Kenaikan & Kelulusan'>Kenaikan &amp; Kelulusan</option>
										</select>
									</div>
									<div className='sm:col-span-2'>
										<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>Judul / Label</label>
										<input
											type='text'
											value={newTemplate.judul}
											onChange={(e) => setNewTemplate({ ...newTemplate, judul: e.target.value })}
											placeholder='Contoh: Dorongan Belajar Tekun'
											className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold'
										/>
									</div>
								</div>
								<div>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>Isi Catatan Karakter</label>
									<textarea
										rows='2'
										value={newTemplate.isi_catatan}
										onChange={(e) => setNewTemplate({ ...newTemplate, isi_catatan: e.target.value })}
										placeholder='Tuliskan narasi motivasi atau catatan evaluasi siswa...'
										className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold'
									/>
								</div>
								<div className='flex justify-end'>
									<button
										onClick={handleAddTemplate}
										disabled={isReadOnlyKepsek || isSavingTemplate}
										title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : undefined}
										className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
										<Plus className='w-4 h-4' />
										<span>{isSavingTemplate ? 'Menyimpan...' : 'Tambah Preset Catatan'}</span>
									</button>
								</div>
							</div>

							{/* Daftar Template Catatan */}
							<div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
								{templateList.map((t, idx) => (
									<div
										key={t.id || idx}
										className='p-4 bg-white border-2 border-black rounded-2xl shadow-[2px_2px_0px_#000] space-y-2 relative'>
										<div className='flex items-center justify-between'>
											<span
												className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
													t.kategori?.includes('Prestasi')
														? 'bg-emerald-100 text-emerald-800 border-emerald-400'
														: t.kategori?.includes('Spiritual')
														? 'bg-blue-100 text-blue-800 border-blue-400'
														: t.kategori?.includes('Kedisiplinan') || t.kategori?.includes('Kemandirian')
														? 'bg-amber-100 text-amber-800 border-amber-400'
														: t.kategori?.includes('Sosial')
														? 'bg-teal-100 text-teal-800 border-teal-400'
														: t.kategori?.includes('Kenaikan')
														? 'bg-indigo-100 text-indigo-800 border-indigo-400'
														: 'bg-purple-100 text-purple-800 border-purple-400'
												}`}>
												{t.kategori}
											</span>
											<button
												onClick={() => handleDeleteTemplate(t.id, t.judul)}
												disabled={isReadOnlyKepsek}
												className='text-gray-400 hover:text-rose-600 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
												title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : 'Hapus Template Catatan'}>
												<Trash2 className='w-3.5 h-3.5' />
											</button>
										</div>
										<h4 className='text-xs font-black text-black'>{t.judul}</h4>
										<p className='text-xs text-gray-700 leading-relaxed italic'>&ldquo;{t.isi_catatan}&rdquo;</p>
									</div>
								))}
							</div>
						</div>
					)}

					{/* SUBTAB C: PENGATURAN EKSKUL KKA (DARI NILAI INFORMATIKA) */}
					{subTabEkskulCatatan === 'kka' && (
						<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-6'>
							<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-black pb-4'>
								<div className='space-y-1'>
									<div className='flex items-center gap-2 flex-wrap'>
										<h3 className='text-lg font-black text-black'>
											Koding dan Kecerdasan Artifisial (KKA) — Otomatis dari Informatika
										</h3>
										<span
											className={`px-2.5 py-0.5 border border-black rounded-lg text-[11px] font-black ${
												kkaConfig.enabled ? 'bg-emerald-200 text-emerald-950' : 'bg-gray-200 text-gray-700'
											}`}>
											{kkaConfig.enabled ? 'Aktif di E-Rapor' : 'Nonaktif'}
										</span>
									</div>
									<p className='text-xs text-gray-600'>
										Atur skala konversi nilai angka mapel <strong>Informatika</strong> menjadi predikat dan deskripsi capaian ekstrakurikuler KKA SMP (Kelas 7, 8, dan 9).
									</p>
								</div>

								<div className='flex items-center gap-2 flex-wrap'>
									<button
										type='button'
										onClick={handleResetKkaDefault}
										disabled={isReadOnlyKepsek || savingKka}
										className='px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-black border-2 border-black rounded-xl text-xs font-black cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
										Reset Default SMP
									</button>
									<button
										type='button'
										onClick={handleSaveKkaConfig}
										disabled={isReadOnlyKepsek || savingKka}
										className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
										<Save className='w-4 h-4' />
										<span>{savingKka ? 'Menyimpan...' : 'Simpan Pengaturan KKA'}</span>
									</button>
								</div>
							</div>

							{/* Pengaturan Umum KKA */}
							<div className='grid grid-cols-1 md:grid-cols-12 gap-4 p-4 bg-gray-50 border-2 border-black rounded-2xl'>
								<div className='md:col-span-5'>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1'>
										Nama Ekstrakurikuler di Rapor
									</label>
									<input
										type='text'
										disabled={isReadOnlyKepsek}
										value={kkaConfig.nama_ekskul}
										onChange={(e) => setKkaConfig((prev) => ({ ...prev, nama_ekskul: e.target.value }))}
										placeholder='Koding dan Kecerdasan Artifisial (KKA)'
										className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-bold disabled:opacity-60'
									/>
								</div>

								<div className='md:col-span-4'>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1.5'>
										Berlaku untuk Jenjang Kelas
									</label>
									<div className='flex items-center gap-2 flex-wrap'>
										{[7, 8, 9].map((t) => {
											const isChecked = (kkaConfig.tingkat || []).includes(t);
											return (
												<label
													key={t}
													className={`px-3 py-1.5 rounded-xl border-2 border-black text-xs font-black cursor-pointer flex items-center gap-1.5 select-none transition-all ${
														isChecked
															? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
															: 'bg-white text-gray-400 hover:bg-gray-100'
													}`}>
													<input
														type='checkbox'
														disabled={isReadOnlyKepsek}
														checked={isChecked}
														onChange={() => handleToggleKkaTingkat(t)}
														className='w-3.5 h-3.5 accent-black rounded cursor-pointer'
													/>
													<span>Kelas {t}</span>
												</label>
											);
										})}
									</div>
								</div>

								<div className='md:col-span-3 flex flex-col justify-between'>
									<label className='block text-[10px] font-black uppercase text-gray-600 mb-1.5'>
										Status Sinkronisasi
									</label>
									<button
										type='button'
										disabled={isReadOnlyKepsek}
										onClick={() => setKkaConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
										className={`px-3 py-2 rounded-xl border-2 border-black text-xs font-black cursor-pointer transition-all shadow-[2px_2px_0px_#000] disabled:opacity-50 disabled:cursor-not-allowed ${
											kkaConfig.enabled ? 'bg-emerald-300 text-black' : 'bg-gray-200 text-gray-700'
										}`}>
										{kkaConfig.enabled ? '✓ Aktif (Sinkron Otomatis)' : '✗ Nonaktif'}
									</button>
								</div>
							</div>

							{/* Tabel Skala Konversi & Deskripsi Rapor */}
							<div className='space-y-3'>
								<div className='flex items-center justify-between'>
									<h4 className='text-sm font-black text-black'>
										Skala Konversi Nilai Informatika &amp; Deskripsi Capaian Rapor
									</h4>
									<span className='text-[11px] font-bold text-gray-500'>
										Dievaluasi berurutan dari batas tertinggi ke terendah
									</span>
								</div>

								<div className='space-y-3'>
									{(kkaConfig.rules || []).map((rule, rIdx) => {
										const isLowest = rule.key === 'kurang';
										const prevRule = rIdx > 0 ? kkaConfig.rules[rIdx - 1] : null;
										const upperBound = prevRule ? Math.max(0, Number(prevRule.min_score) - 1) : 100;
										const rangeText = isLowest
											? `< ${kkaConfig.rules[rIdx - 1]?.min_score ?? 60}`
											: `${rule.min_score} – ${upperBound}`;

										return (
											<div
												key={rule.key}
												className='p-4 bg-gray-50 border-2 border-black rounded-2xl grid grid-cols-1 md:grid-cols-12 gap-3 items-start'>
												<div className='md:col-span-2 space-y-1'>
													<label className='block text-[10px] font-black uppercase text-gray-600'>
														Batas Min (≥)
													</label>
													<input
														type='number'
														min='0'
														max='100'
														disabled={isReadOnlyKepsek || isLowest}
														value={rule.min_score}
														onChange={(e) => handleUpdateKkaRule(rule.key, 'min_score', e.target.value)}
														className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-black disabled:bg-gray-100 disabled:text-gray-500'
													/>
													<span className='inline-block text-[10px] font-bold text-indigo-700'>
														Rentang: {rangeText}
													</span>
												</div>

												<div className='md:col-span-3 space-y-1'>
													<label className='block text-[10px] font-black uppercase text-gray-600'>
														Predikat Rapor
													</label>
													<input
														type='text'
														disabled={isReadOnlyKepsek}
														value={rule.predikat}
														onChange={(e) => handleUpdateKkaRule(rule.key, 'predikat', e.target.value)}
														placeholder='Sangat Baik / A'
														className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-black disabled:opacity-60'
													/>
												</div>

												<div className='md:col-span-7 space-y-1'>
													<label className='block text-[10px] font-black uppercase text-gray-600'>
														Deskripsi Capaian KKA (Tercetak di E-Rapor)
													</label>
													<textarea
														rows='2'
														disabled={isReadOnlyKepsek}
														value={rule.deskripsi}
														onChange={(e) => handleUpdateKkaRule(rule.key, 'deskripsi', e.target.value)}
														className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-medium leading-relaxed disabled:opacity-60'
													/>
												</div>
											</div>
										);
									})}
								</div>
							</div>

							{/* Simulasi Live */}
							<div className='p-4 bg-purple-50 border-2 border-black rounded-2xl flex flex-col sm:flex-row sm:items-center gap-4'>
								<div className='sm:w-48 shrink-0 space-y-1'>
									<label className='block text-[10px] font-black uppercase text-purple-900'>
										Uji Nilai Informatika
									</label>
									<input
										type='number'
										min='0'
										max='100'
										value={kkaPreviewScore}
										onChange={(e) => setKkaPreviewScore(e.target.value)}
										placeholder='0 - 100'
										className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-black'
									/>
								</div>
								<div className='flex-1 text-xs space-y-1'>
									{(() => {
										const preview = convertInformatikaScoreToKka(kkaPreviewScore, kkaConfig);
										return (
											<>
												<div className='flex items-center gap-2 flex-wrap'>
													<span className='font-black text-purple-950'>Hasil di E-Rapor:</span>
													<span className='px-2.5 py-0.5 bg-yellow-300 border border-black rounded-lg font-black text-[11px]'>
														{preview.nama_ekskul}
													</span>
													<span className='px-2.5 py-0.5 bg-emerald-200 border border-black rounded-lg font-black text-[11px]'>
														Predikat: {preview.predikat}
													</span>
												</div>
												<p className='text-gray-800 italic leading-relaxed'>&ldquo;{preview.keterangan}&rdquo;</p>
											</>
										);
									})()}
								</div>
							</div>
						</div>
					)}
				</div>
			)}

			{/* ========================================================================= */}
			{/* TAB 4: PLENO KENAIKAN KELAS (4 KRITERIA RESMI KURIKULUM)                   */}
			{/* ========================================================================= */}
			{activeTab === 'pleno' && (
				<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-6'>
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-black pb-4'>
						<div>
							<h3 className='text-lg font-black text-black flex items-center gap-2'>
								<Users className='w-5 h-5 text-black' />
								<span>Evaluasi & Pleno Kenaikan Kelas (Semester Genap)</span>
							</h3>
							<p className='text-xs text-gray-600'>
								Evaluasi otomatis 4 kriteria resmi Kurikulum SMP IT Tebuireng 4 Al-Ishlah sebelum keputusan final pleno.
							</p>
						</div>

						{/* Filter Kelas */}
						<div className='flex items-center gap-2'>
							<span className='text-xs font-black uppercase text-gray-600'>Pilih Rombel:</span>
							<select
								value={selectedPlenoKelasId}
								onChange={(e) => setSelectedPlenoKelasId(e.target.value)}
								className='px-3 py-1.5 bg-gray-50 border-2 border-black rounded-xl text-xs font-bold cursor-pointer'>
								{kelasList.map((k) => (
									<option key={k.id} value={k.id}>
										{k.nama_kelas}
									</option>
								))}
							</select>
						</div>
					</div>

					{Number(semester) !== 2 && (
						<div className='p-4 bg-amber-100 border-2 border-black rounded-2xl flex items-start gap-3 shadow-[2px_2px_0px_#000]'>
							<AlertTriangle className='w-5 h-5 text-amber-800 shrink-0 mt-0.5' />
							<div className='text-xs text-amber-950 leading-relaxed'>
								<strong className='block font-black'>Saat Ini Periode Aktif Adalah Semester 1 (Ganjil)</strong>
								Penetapan kelulusan dan kenaikan kelas resmi berlaku pada <strong>Semester 2 (Genap)</strong>. Keputusan pleno yang disimpan sekarang tetap dapat ditinjau ulang saat rapat pleno akhir tahun ajaran.
							</div>
						</div>
					)}

					{/* 4 Panduan Kriteria Resmi */}
					<div className='grid grid-cols-1 sm:grid-cols-4 gap-3 bg-gray-50 p-4 border-2 border-black rounded-2xl text-xs'>
						<div className='space-y-1'>
							<span className='font-black text-blue-700 block'>Kriteria 1 (KKTP)</span>
							<p className='text-[11px] text-gray-700 leading-snug'>
								Tidak memiliki lebih dari <strong>2 nilai rata-rata mapel</strong> yang tidak tuntas.
							</p>
						</div>
						<div className='space-y-1'>
							<span className='font-black text-amber-700 block'>Kriteria 2 (Presensi)</span>
							<p className='text-[11px] text-gray-700 leading-snug'>
								Ketidakhadiran (Alpa) tidak melebihi <strong>10% total jam belajar</strong> (~20 hari).
							</p>
						</div>
						<div className='space-y-1'>
							<span className='font-black text-emerald-700 block'>Kriteria 3 (Sikap)</span>
							<p className='text-[11px] text-gray-700 leading-snug'>
								Minimal memiliki perilaku baik (<strong>KI-1 & KI-2 minimal predikat B</strong> dari sistem poin).
							</p>
						</div>
						<div className='space-y-1'>
							<span className='font-black text-purple-700 block'>Kriteria 4 (Tuntas)</span>
							<p className='text-[11px] text-gray-700 leading-snug'>
								Menyelesaikan seluruh program pembelajaran di <strong>Semester 1 dan 2</strong>.
							</p>
						</div>
					</div>

					{/* Ringkasan Statistik Kelas */}
					{plenoData && (
						<div className='flex flex-wrap gap-3 items-center justify-between text-xs font-bold'>
							<div className='flex items-center gap-2'>
								<span className='px-3 py-1 bg-emerald-100 text-emerald-800 border-2 border-emerald-400 rounded-xl'>
									Lolos Kriteria: {plenoData.memenuhi_syarat_count} Siswa
								</span>
								<span className='px-3 py-1 bg-amber-100 text-amber-800 border-2 border-amber-400 rounded-xl'>
									Perlu Pembahasan Pleno: {plenoData.perlu_pembahasan_count} Siswa
								</span>
							</div>

							<button
								onClick={handleSavePlenoDecisions}
								disabled={saving || isReadOnlyKepsek}
								title={isReadOnlyKepsek ? 'Mode Supervisi Kepala Sekolah (Hanya Baca)' : undefined}
								className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl font-black text-xs shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
								<Save className='w-4 h-4' />
								<span>{saving ? 'Menyimpan...' : 'Simpan Seluruh Keputusan Pleno'}</span>
							</button>
						</div>
					)}

					{/* Tabel Siswa & Evaluasi Kriteria Pleno */}
					{loadingPleno ? (
						<div className='p-8 text-center'>
							<Loader />
							<p className='text-xs font-bold text-gray-600 mt-2'>Mengevaluasi 4 kriteria santri...</p>
						</div>
					) : !plenoData?.evaluasi || plenoData.evaluasi.length === 0 ? (
						<div className='p-8 text-center text-gray-500 font-bold text-xs'>
							Tidak ada data santri aktif pada rombel ini.
						</div>
					) : (
						<div className='overflow-x-auto'>
							<table className='w-full border-collapse text-xs'>
								<thead>
									<tr className='bg-gray-100 border-b-2 border-black text-left'>
										<th className='p-2.5 text-center w-10'>No</th>
										<th className='p-2.5 w-48'>Nama Santri</th>
										<th className='p-2.5 text-center w-24'>K1 (KKTP)</th>
										<th className='p-2.5 text-center w-24'>K2 (Alpa)</th>
										<th className='p-2.5 text-center w-24'>K3 (Sikap)</th>
										<th className='p-2.5 text-center w-24'>K4 (Tuntas)</th>
										<th className='p-2.5 text-center w-40'>Rekomendasi Sistem</th>
										<th className='p-2.5 text-center w-52'>Keputusan Pleno Final</th>
									</tr>
								</thead>
								<tbody>
									{plenoData.evaluasi.map((item, idx) => {
										const isPass = item.status_rekomendasi === 'Memenuhi Syarat Kenaikan';
										const currentDecision = plenoDecisions[item.siswa_id]?.keputusan || item.default_next_class;

										return (
											<tr key={item.siswa_id} className='border-b border-gray-200 hover:bg-gray-50'>
												<td className='p-2.5 text-center font-bold'>{idx + 1}</td>
												<td className='p-2.5'>
													<span className='font-black text-black block'>{item.nama_lengkap}</span>
													<span className='text-[10px] text-gray-500'>{item.nis} / {item.nisn}</span>
												</td>
												{/* K1: Mapel KKTP */}
												<td className='p-2.5 text-center'>
													{item.kriteria.k1_mapel_tuntas.pass ? (
														<span className='text-emerald-700 font-bold'>
															{item.kriteria.k1_mapel_tuntas.tidak_tuntas_count === 0 ? 'Tuntas' : `${item.kriteria.k1_mapel_tuntas.tidak_tuntas_count} Bawah KKTP`}
														</span>
													) : (
														<span className='text-rose-600 font-bold'>
															{item.kriteria.k1_mapel_tuntas.tidak_tuntas_count} Bawah KKTP
														</span>
													)}
												</td>
												{/* K2: Alpa */}
												<td className='p-2.5 text-center'>
													<span className={item.kriteria.k2_alpa.pass ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
														{item.kriteria.k2_alpa.total_alpa} Hari
													</span>
												</td>
												{/* K3: Sikap */}
												<td className='p-2.5 text-center'>
													<span className={`px-2 py-0.5 rounded text-[10px] font-black border ${
														item.kriteria.k3_sikap.predikat === 'A' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
														item.kriteria.k3_sikap.predikat === 'B' ? 'bg-blue-100 text-blue-800 border-blue-300' :
														'bg-rose-100 text-rose-800 border-rose-300'
													}`}>
														Predikat {item.kriteria.k3_sikap.predikat}
													</span>
												</td>
												{/* K4: Kelengkapan */}
												<td className='p-2.5 text-center'>
													{item.kriteria.k4_kelengkapan.pass ? (
														<span className='text-emerald-700 font-bold'>Lengkap</span>
													) : (
														<span className='text-amber-600 font-bold'>Belum Lengkap</span>
													)}
												</td>
												{/* Rekomendasi */}
												<td className='p-2.5 text-center'>
													{isPass ? (
														<span className='inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-800 border border-emerald-400 rounded-lg text-[10px] font-black'>
															<Check className='w-3 h-3 text-emerald-700' />
															<span>Memenuhi Syarat</span>
														</span>
													) : (
														<span
															title={item.alasan_sistem?.join('; ')}
															className='inline-flex items-center gap-1 px-2.5 py-1 bg-amber-100 text-amber-800 border border-amber-400 rounded-lg text-[10px] font-black cursor-help'>
															<AlertTriangle className='w-3 h-3 text-amber-700' />
															<span>Bahas Pleno</span>
														</span>
													)}
												</td>
												{/* Form Keputusan Pleno */}
												<td className='p-2.5 text-center'>
													<select
														value={currentDecision}
														disabled={isReadOnlyKepsek}
														onChange={(e) => {
															setPlenoDecisions({
																...plenoDecisions,
																[item.siswa_id]: {
																	...plenoDecisions[item.siswa_id],
																	keputusan: e.target.value,
																},
															});
														}}
														className='px-2.5 py-1 bg-white border-2 border-black rounded-lg text-xs font-bold cursor-pointer disabled:bg-gray-100 disabled:cursor-not-allowed'>
														{(() => {
															const rawTingkat = String(plenoData?.kelas?.tingkat || plenoData?.kelas?.nama_kelas || '').trim();
															const parsedTingkat = parseTingkatNumber(rawTingkat);
															const isKelasAkhir = parsedTingkat === 9 || parsedTingkat === 12;
															const tinggalOption = `Tinggal di Kelas ${plenoData.kelas.nama_kelas}`;
															const plenoOptions = [];
															if (item.default_next_class) plenoOptions.push(item.default_next_class);
															if (!plenoOptions.includes(tinggalOption)) plenoOptions.push(tinggalOption);
															if (isKelasAkhir && !plenoOptions.includes('Lulus dari Satuan Pendidikan')) {
																plenoOptions.push('Lulus dari Satuan Pendidikan');
															}
															if (currentDecision && !plenoOptions.includes(currentDecision)) {
																plenoOptions.push(currentDecision);
															}
															return plenoOptions.map((opt) => (
																<option key={opt} value={opt}>
																	{opt}
																</option>
															));
														})()}
													</select>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					)}
				</div>
			)}

			{/* ========================================================================= */}
			{/* TAB 5: JUARA KELAS, JUARA UMUM & CETAK PIAGAM                             */}
			{/* ========================================================================= */}
			{activeTab === 'juara_piagam' && (
				<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-6'>
					{/* Header Tab Juara & Piagam */}
					<div className='bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-100 border-2 border-black rounded-2xl p-5 shadow-[3px_3px_0px_0px_#000] flex flex-col md:flex-row items-start md:items-center justify-between gap-4'>
						<div>
							<div className='inline-flex items-center gap-2 px-3 py-1 bg-black text-amber-300 rounded-full text-xs font-black uppercase shadow-[2px_2px_0px_0px_#000] mb-2'>
								<Trophy className='w-4 h-4' />
								<span>Prestasi Belajar & Piagam Penghargaan</span>
							</div>
							<h2 className='text-xl sm:text-2xl font-black text-black tracking-tight'>
								Juara Kelas & Juara Umum (E-Rapor)
							</h2>
							<p className='text-xs text-gray-700 font-medium mt-1 max-w-2xl'>
								Pemeringkatan resmi hasil belajar akademik santri / siswa, podium prestasi, serta fasilitas pencetakan piagam penghargaan berbingkai emas resmi sekolah.
							</p>
						</div>

						<div className='flex items-center gap-2 shrink-0 flex-wrap'>
							<span className='px-3 py-2 bg-white border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000]'>
								TA {tahunAjaran} • Sem {semester}
							</span>
							<button
								onClick={fetchJuaraData}
								disabled={loadingJuara}
								className='p-2 bg-white hover:bg-gray-100 border-2 border-black rounded-xl text-black shadow-[2px_2px_0px_#000] cursor-pointer transition-all'
								title='Segarkan Data'>
								<RefreshCw className={`w-4 h-4 ${loadingJuara ? 'animate-spin' : ''}`} />
							</button>
							<button
								onClick={handleExportJuaraExcel}
								className='px-3.5 py-2 bg-emerald-300 hover:bg-emerald-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 transition-all cursor-pointer'>
								<FileSpreadsheet className='w-4 h-4' />
								<span>Ekspor Excel</span>
							</button>
						</div>
					</div>

					{/* Sub Tab Switcher & Quick Actions */}
					<div className='flex flex-wrap items-center justify-between gap-3 bg-gray-50 p-2 border-2 border-black rounded-2xl'>
						<div className='flex items-center gap-2'>
							<button
								onClick={() => setJuaraSubTab('kelas')}
								className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
									juaraSubTab === 'kelas'
										? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
										: 'text-gray-700 hover:bg-gray-200'
								}`}>
								<Award className='w-4 h-4' />
								<span>Juara Kelas (Per Rombel)</span>
							</button>

							<button
								onClick={() => setJuaraSubTab('umum')}
								className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-2 cursor-pointer ${
									juaraSubTab === 'umum'
										? 'bg-yellow-300 text-black border-2 border-black shadow-[2px_2px_0px_#000]'
										: 'text-gray-700 hover:bg-gray-200'
								}`}>
								<Crown className='w-4 h-4 text-amber-700' />
								<span>Juara Paralel & Umum</span>
								<span className='px-2 py-0.5 bg-amber-500 text-white text-[10px] rounded-full font-black'>
									Grand
								</span>
							</button>
						</div>

						{/* Quick Actions Cetak Piagam Massal */}
						<div className='flex items-center gap-2 flex-wrap'>
							{juaraSubTab === 'kelas' ? (
								<>
									<button
										onClick={() => handleCetakPiagamTop3Kelas('browser')}
										disabled={!selectedJuaraKelas || selectedJuaraKelas === 'ALL' || top3JuaraKelas.length === 0}
										title={
											selectedJuaraKelas === 'ALL'
												? 'Pilih rombel spesifik terlebih dahulu, atau gunakan tombol "Print Semua (Browser)"'
												: 'Print Browser Full A4 Landscape (Margin 0mm) untuk Top 3 kelas terpilih'
										}
										className='px-3 py-1.5 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
										<Printer className='w-3.5 h-3.5' />
										<span>
											{selectedJuaraKelas === 'ALL' || !selectedJuaraKelas
												? 'Print Browser Top 3'
												: `Print Full Juara 1-3 (${selectedJuaraKelas})`}
										</span>
									</button>
									<button
										onClick={() => handleCetakPiagamTop3Kelas('pdf')}
										disabled={!selectedJuaraKelas || selectedJuaraKelas === 'ALL' || top3JuaraKelas.length === 0}
										title='Unduh PDF Top 3 kelas terpilih'
										className='px-3 py-1.5 bg-amber-300 hover:bg-amber-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
										<Download className='w-3.5 h-3.5' />
										<span>PDF Top 3</span>
									</button>
									<button
										onClick={() => handleCetakSemuaJuaraKelas('browser')}
										className='px-3 py-1.5 bg-cyan-300 hover:bg-cyan-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer'>
										<Printer className='w-3.5 h-3.5' />
										<span>Print Semua (Browser)</span>
									</button>
									<button
										onClick={() => handleCetakSemuaJuaraKelas('pdf')}
										className='px-3 py-1.5 bg-rose-300 hover:bg-rose-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer'>
										<Download className='w-3.5 h-3.5' />
										<span>PDF Semua</span>
									</button>
								</>
							) : (
								<>
									<button
										onClick={() => handleCetakPiagamJuaraUmum('browser')}
										className='px-3 py-1.5 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer'>
										<Printer className='w-3.5 h-3.5' />
										<span>
											{selectedJuaraTingkat === 'sekolah'
												? 'Print Juara Umum (Full)'
												: `Print Paralel ${selectedJuaraTingkat} (Full)`}
										</span>
									</button>
									<button
										onClick={() => handleCetakPiagamJuaraUmum('pdf')}
										className='px-3 py-1.5 bg-amber-400 hover:bg-amber-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer'>
										<Crown className='w-3.5 h-3.5' />
										<span>
											{selectedJuaraTingkat === 'sekolah'
												? 'PDF Juara Umum Top 3'
												: `PDF Paralel ${selectedJuaraTingkat} Top 3`}
										</span>
									</button>
								</>
							)}
						</div>
					</div>

					{loadingJuara ? (
						<div className='py-12'>
							<Loader text='Memuat data rekapitulasi juara & piagam...' />
						</div>
					) : (
						<>
							{/* ================================================================= */}
							{/* SUB TAB A: JUARA KELAS (PER ROMBEL)                               */}
							{/* ================================================================= */}
							{juaraSubTab === 'kelas' && (
								<div className='space-y-6'>
									{/* Toolbar Pemilihan Rombel Kelas & Pencarian */}
									<div className='bg-gray-50 border-2 border-black rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3'>
										<div className='flex flex-wrap items-center gap-3 flex-1'>
											<div className='flex items-center gap-2'>
												<span className='text-xs font-black uppercase text-gray-700 flex items-center gap-1.5'>
													<Filter className='w-4 h-4' />
													<span>Pilih Rombel:</span>
												</span>
												<select
													value={selectedJuaraKelas}
													onChange={(e) => setSelectedJuaraKelas(e.target.value)}
													className='px-3 py-2 bg-yellow-100 border-2 border-black rounded-xl text-xs font-black cursor-pointer shadow-[2px_2px_0px_#000] focus:outline-none'>
													<option value='ALL'>★ Rekap Semua Rombel (Juara 1-3)</option>
													{kelasListJuara.map((k) => (
														<option key={k.id || k.nama_kelas} value={k.nama_kelas}>
															Kelas {k.nama_kelas} (Juara 1-3)
														</option>
													))}
												</select>
											</div>

											<div className='relative flex-1 min-w-[200px]'>
												<input
													type='text'
													value={juaraSearchQuery}
													onChange={(e) => setJuaraSearchQuery(e.target.value)}
													placeholder='Cari nama atau NIS santri...'
													className='w-full pl-8 pr-3 py-2 border-2 border-black rounded-xl text-xs font-bold shadow-[2px_2px_0px_#000] focus:outline-none bg-white'
												/>
												<Search className='w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400' />
											</div>
										</div>

										<div className='text-xs font-bold text-gray-600 shrink-0'>
											Total: <span className='font-black text-black'>{currentJuaraClassStudents.length} Santri Juara (1–3)</span>
										</div>
									</div>

									{/* PODIUM TOP 3 JUARA KELAS */}
									{selectedJuaraKelas === 'ALL' ? (
										<div className='bg-gradient-to-r from-amber-100 to-yellow-100 border-2 border-black rounded-2xl p-4 shadow-[3px_3px_0px_#000] flex items-center gap-3'>
											<Trophy className='w-6 h-6 text-amber-600 shrink-0' />
											<p className='text-xs font-bold text-gray-800'>
												Menampilkan rekapitulasi peringkat <span className='font-black text-black'>Juara I, II, dan III (Top 3)</span> dari setiap rombel kelas di sekolah. Pilih rombel tertentu pada filter dropdown untuk melihat podium visual per kelas.
											</p>
										</div>
									) : (
										<div className='grid grid-cols-1 md:grid-cols-3 gap-4 items-end'>
											{/* Juara 2 (Perak) */}
											<div className='order-2 md:order-1 bg-gradient-to-b from-slate-100 to-slate-200 border-3 border-black rounded-3xl p-5 shadow-[4px_4px_0px_#000] text-center space-y-3 relative overflow-hidden'>
												<div className='w-12 h-12 mx-auto rounded-full bg-slate-300 border-2 border-black flex items-center justify-center text-2xl font-black shadow-[2px_2px_0px_#000]'>
													🥈
												</div>
												<span className='inline-block px-3 py-0.5 bg-slate-800 text-white rounded-full text-[10px] font-black uppercase tracking-wider'>
													Juara II Kelas
												</span>
												<div>
													<h3 className='text-base font-black text-black line-clamp-1'>
														{top3JuaraKelas[1]?.nama_lengkap || 'Belum Ada Data'}
													</h3>
													<p className='text-[11px] font-mono font-bold text-gray-600'>NIS: {top3JuaraKelas[1]?.nis || '-'}</p>
												</div>
												<div className='p-2.5 bg-white border-2 border-black rounded-xl shadow-[2px_2px_0px_#000]'>
													<p className='text-xs font-black text-slate-900'>Rata-Rata: {top3JuaraKelas[1]?.rata_rata || '0.00'}</p>
													<p className='text-[10px] font-bold text-gray-500'>Total: {top3JuaraKelas[1]?.total_nilai || 0}</p>
												</div>
												{top3JuaraKelas[1] && (
													<div className='flex items-center gap-2'>
														<button
															onClick={() => handleCetakPiagamSingle(top3JuaraKelas[1], `JUARA II KELAS ${selectedJuaraKelas}`, 'browser')}
															className='flex-1 py-2 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-all'>
															<Printer className='w-3.5 h-3.5' />
															<span>Print (Full)</span>
														</button>
														<button
															onClick={() => handleCetakPiagamSingle(top3JuaraKelas[1], `JUARA II KELAS ${selectedJuaraKelas}`, 'pdf')}
															className='px-3 py-2 bg-slate-300 hover:bg-slate-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1 cursor-pointer transition-all'>
															<Download className='w-3.5 h-3.5' />
															<span>PDF</span>
														</button>
													</div>
												)}
											</div>

											{/* Juara 1 (Emas - Center Big) */}
											<div className='order-1 md:order-2 bg-gradient-to-b from-amber-200 via-yellow-300 to-amber-200 border-3 border-black rounded-3xl p-6 shadow-[6px_6px_0px_#000] text-center space-y-3 relative overflow-hidden -translate-y-2'>
												<div className='w-16 h-16 mx-auto rounded-full bg-yellow-400 border-2 border-black flex items-center justify-center text-3xl font-black shadow-[3px_3px_0px_#000]'>
													🥇
												</div>
												<span className='inline-block px-4 py-1 bg-amber-950 text-yellow-300 rounded-full text-xs font-black uppercase tracking-wider shadow-[2px_2px_0px_#000]'>
													★ JUARA I KELAS ★
												</span>
												<div>
													<h3 className='text-lg font-black text-black line-clamp-1'>
														{top3JuaraKelas[0]?.nama_lengkap || 'Belum Ada Data'}
													</h3>
													<p className='text-xs font-mono font-bold text-amber-900'>NIS: {top3JuaraKelas[0]?.nis || '-'}</p>
												</div>
												<div className='p-3 bg-white border-2 border-black rounded-xl shadow-[2px_2px_0px_#000]'>
													<p className='text-sm font-black text-amber-950'>Rata-Rata: {top3JuaraKelas[0]?.rata_rata || '0.00'}</p>
													<p className='text-[11px] font-bold text-gray-600'>Total Nilai: {top3JuaraKelas[0]?.total_nilai || 0}</p>
												</div>
												{top3JuaraKelas[0] && (
													<div className='flex items-center gap-2'>
														<button
															onClick={() => handleCetakPiagamSingle(top3JuaraKelas[0], `JUARA I KELAS ${selectedJuaraKelas}`, 'browser')}
															className='flex-1 py-2.5 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[3px_3px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-all'>
															<Printer className='w-4 h-4' />
															<span>Print (Full)</span>
														</button>
														<button
															onClick={() => handleCetakPiagamSingle(top3JuaraKelas[0], `JUARA I KELAS ${selectedJuaraKelas}`, 'pdf')}
															className='px-3 py-2.5 bg-yellow-400 hover:bg-yellow-500 border-2 border-black rounded-xl text-xs font-black shadow-[3px_3px_0px_#000] flex items-center justify-center gap-1 cursor-pointer transition-all'>
															<Download className='w-4 h-4' />
															<span>PDF</span>
														</button>
													</div>
												)}
											</div>

											{/* Juara 3 (Perunggu) */}
											<div className='order-3 md:order-3 bg-gradient-to-b from-amber-100 to-amber-200 border-3 border-black rounded-3xl p-5 shadow-[4px_4px_0px_#000] text-center space-y-3 relative overflow-hidden'>
												<div className='w-12 h-12 mx-auto rounded-full bg-amber-300 border-2 border-black flex items-center justify-center text-2xl font-black shadow-[2px_2px_0px_#000]'>
													🥉
												</div>
												<span className='inline-block px-3 py-0.5 bg-amber-900 text-white rounded-full text-[10px] font-black uppercase tracking-wider'>
													Juara III Kelas
												</span>
												<div>
													<h3 className='text-base font-black text-black line-clamp-1'>
														{top3JuaraKelas[2]?.nama_lengkap || 'Belum Ada Data'}
													</h3>
													<p className='text-[11px] font-mono font-bold text-gray-600'>NIS: {top3JuaraKelas[2]?.nis || '-'}</p>
												</div>
												<div className='p-2.5 bg-white border-2 border-black rounded-xl shadow-[2px_2px_0px_#000]'>
													<p className='text-xs font-black text-amber-950'>Rata-Rata: {top3JuaraKelas[2]?.rata_rata || '0.00'}</p>
													<p className='text-[10px] font-bold text-gray-500'>Total: {top3JuaraKelas[2]?.total_nilai || 0}</p>
												</div>
												{top3JuaraKelas[2] && (
													<div className='flex items-center gap-2'>
														<button
															onClick={() => handleCetakPiagamSingle(top3JuaraKelas[2], `JUARA III KELAS ${selectedJuaraKelas}`, 'browser')}
															className='flex-1 py-2 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer transition-all'>
															<Printer className='w-3.5 h-3.5' />
															<span>Print (Full)</span>
														</button>
														<button
															onClick={() => handleCetakPiagamSingle(top3JuaraKelas[2], `JUARA III KELAS ${selectedJuaraKelas}`, 'pdf')}
															className='px-3 py-2 bg-amber-300 hover:bg-amber-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1 cursor-pointer transition-all'>
															<Download className='w-3.5 h-3.5' />
															<span>PDF</span>
														</button>
													</div>
												)}
											</div>
										</div>
									)}

									{/* Tabel Peringkat Lengkap Rombel */}
									<div className='bg-white border-2 border-black rounded-2xl shadow-[3px_3px_0px_0px_#000] overflow-hidden'>
										<div className='p-4 border-b-2 border-black bg-yellow-200 flex items-center justify-between'>
											<h3 className='text-sm font-black text-black uppercase flex items-center gap-2'>
												<Award className='w-4 h-4' />
												<span>
													{selectedJuaraKelas === 'ALL'
														? 'Rekapitulasi Juara I, II, dan III Seluruh Rombel'
														: `Daftar Juara I, II, dan III (Top 3) — Kelas ${selectedJuaraKelas}`}
												</span>
											</h3>
											{selectedJuaraKelas !== 'ALL' && (
												<span className='text-xs font-bold text-gray-700'>
													Wali Kelas: {top3JuaraKelas[0]?.wali_kelas || 'Belum Terploting'}
												</span>
											)}
										</div>

										<div className='overflow-x-auto'>
											<table className='w-full text-left border-collapse text-xs'>
												<thead>
													<tr className='border-b-2 border-black bg-gray-50 font-black uppercase text-[11px] text-gray-700'>
														<th className='py-3 px-4 text-center w-16'>Rank</th>
														{selectedJuaraKelas === 'ALL' && <th className='py-3 px-4 text-center'>Rombel</th>}
														<th className='py-3 px-4'>NIS</th>
														<th className='py-3 px-4'>Nama Lengkap Santri / Siswa</th>
														<th className='py-3 px-4 text-center'>Total Nilai</th>
														<th className='py-3 px-4 text-center'>Rata-Rata</th>
														<th className='py-3 px-4 text-center'>Predikat Prestasi</th>
														<th className='py-3 px-4 text-right'>Aksi Piagam</th>
													</tr>
												</thead>
												<tbody className='divide-y-2 divide-gray-100 font-bold'>
													{currentJuaraClassStudents.length === 0 ? (
														<tr>
															<td colSpan={selectedJuaraKelas === 'ALL' ? 8 : 7} className='text-center py-8 text-gray-500'>
																Belum ada data nilai yang diinput untuk kategori ini.
															</td>
														</tr>
													) : (
														currentJuaraClassStudents.map((item) => {
															const isTop3 = item.rank_kelas <= 3;
															const badgeColor =
																item.rank_kelas === 1
																	? 'bg-amber-300 border-amber-600 text-amber-950 font-black'
																	: item.rank_kelas === 2
																	? 'bg-slate-200 border-slate-400 text-slate-900 font-black'
																	: item.rank_kelas === 3
																	? 'bg-amber-100 border-amber-500 text-amber-900 font-black'
																	: 'bg-gray-100 border-gray-300 text-gray-700';

															return (
																<tr
																	key={`${item.id}-${item.kelas}`}
																	className={`hover:bg-yellow-50/60 transition-colors ${
																		isTop3 ? 'bg-yellow-50/30 font-bold' : ''
																	}`}>
																	<td className='py-3 px-4 text-center'>
																		<span
																			className={`inline-flex items-center justify-center w-7 h-7 rounded-full border-2 border-black font-black text-xs shadow-[1px_1px_0px_#000] ${
																				item.rank_kelas === 1
																					? 'bg-yellow-400 text-black'
																					: item.rank_kelas === 2
																					? 'bg-slate-300 text-black'
																					: item.rank_kelas === 3
																					? 'bg-amber-300 text-black'
																					: 'bg-white text-gray-700'
																			}`}>
																			{item.rank_kelas}
																		</span>
																	</td>
																	{selectedJuaraKelas === 'ALL' && (
																		<td className='py-3 px-4 text-center'>
																			<span className='px-2.5 py-0.5 bg-black text-yellow-300 rounded font-black text-xs'>
																				{item.kelas}
																			</span>
																		</td>
																	)}
																	<td className='py-3 px-4 font-mono text-gray-600'>{item.nis || '-'}</td>
																	<td className='py-3 px-4 text-black font-black'>
																		<div className='flex items-center gap-2'>
																			<span>{item.nama_lengkap}</span>
																			{item.rank_kelas === 1 && <span title='Juara 1'>👑</span>}
																		</div>
																	</td>
																	<td className='py-3 px-4 text-center font-mono'>{item.total_nilai}</td>
																	<td className='py-3 px-4 text-center'>
																		<span className='px-2.5 py-1 bg-white border-2 border-black rounded-lg font-black font-mono shadow-[1px_1px_0px_#000]'>
																			{item.rata_rata}
																		</span>
																	</td>
																	<td className='py-3 px-4 text-center'>
																		<span className={`px-2.5 py-0.5 rounded-full text-[10px] border ${badgeColor}`}>
																			{item.juara_label}
																		</span>
																	</td>
																	<td className='py-3 px-4 text-right'>
																		<div className='inline-flex items-center gap-1.5'>
																			<button
																				onClick={() => handleCetakPiagamSingle(item, undefined, 'browser')}
																				className='px-2.5 py-1 bg-emerald-300 hover:bg-emerald-400 border border-black rounded-lg text-xs font-black shadow-[1px_1px_0px_#000] inline-flex items-center gap-1 cursor-pointer'>
																				<Printer className='w-3 h-3' />
																				<span>Print</span>
																			</button>
																			<button
																				onClick={() => handleCetakPiagamSingle(item, undefined, 'pdf')}
																				className='px-2.5 py-1 bg-yellow-300 hover:bg-yellow-400 border border-black rounded-lg text-xs font-black shadow-[1px_1px_0px_#000] inline-flex items-center gap-1 cursor-pointer'>
																				<Download className='w-3 h-3' />
																				<span>PDF</span>
																			</button>
																		</div>
																	</td>
																</tr>
															);
														})
													)}
												</tbody>
											</table>
										</div>
									</div>
								</div>
							)}

							{/* ================================================================= */}
							{/* SUB TAB B: JUARA UMUM (TINGKAT & KESELURUHAN SEKOLAH)             */}
							{/* ================================================================= */}
							{juaraSubTab === 'umum' && (
								<div className='space-y-6'>
									{/* Toolbar Filter Tingkat Juara Umum */}
									<div className='bg-gray-50 border-2 border-black rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3'>
										<div className='flex flex-wrap items-center gap-2.5'>
											<span className='text-xs font-black uppercase text-gray-700 flex items-center gap-1.5'>
												<Crown className='w-4 h-4 text-amber-600' />
												<span>Kategori:</span>
											</span>
											<button
												onClick={() => setSelectedJuaraTingkat('sekolah')}
												className={`px-3 py-1.5 rounded-xl text-xs font-black border-2 border-black transition-all cursor-pointer ${
													selectedJuaraTingkat === 'sekolah'
														? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
														: 'bg-white hover:bg-gray-100'
												}`}>
												★ Juara Umum Sekolah
											</button>
											{tingkatRomans.map((roman) => (
												<button
													key={roman}
													onClick={() => setSelectedJuaraTingkat(roman)}
													className={`px-3 py-1.5 rounded-xl text-xs font-black border-2 border-black transition-all cursor-pointer ${
														selectedJuaraTingkat === roman
															? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
															: 'bg-white hover:bg-gray-100'
													}`}>
													Paralel Tingkat {roman}
												</button>
											))}
										</div>

										<div className='relative min-w-[200px]'>
											<input
												type='text'
												value={juaraSearchQuery}
												onChange={(e) => setJuaraSearchQuery(e.target.value)}
												placeholder='Cari nama atau kelas...'
												className='w-full pl-8 pr-3 py-1.5 border-2 border-black rounded-xl text-xs font-bold shadow-[2px_2px_0px_#000] focus:outline-none bg-white'
											/>
											<Search className='w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400' />
										</div>
									</div>

									{/* PODIUM TOP 3 JUARA UMUM */}
									<div className='grid grid-cols-1 md:grid-cols-3 gap-4 items-end'>
										{/* Juara Umum 2 */}
										<div className='order-2 md:order-1 bg-gradient-to-b from-slate-100 to-slate-200 border-3 border-black rounded-3xl p-5 shadow-[4px_4px_0px_#000] text-center space-y-3'>
											<div className='w-12 h-12 mx-auto rounded-full bg-slate-300 border-2 border-black flex items-center justify-center text-2xl font-black shadow-[2px_2px_0px_#000]'>
												🥈
											</div>
											<span className='inline-block px-3 py-0.5 bg-slate-800 text-white rounded-full text-[10px] font-black uppercase tracking-wider'>
												{selectedJuaraTingkat === 'sekolah' ? 'Juara Umum II' : 'Juara Paralel II'}
											</span>
											<div>
												<h3 className='text-base font-black text-black line-clamp-1'>
													{top3JuaraUmum[1]?.nama_lengkap || 'Belum Ada Data'}
												</h3>
												<p className='text-[11px] font-bold text-gray-600'>Kelas {top3JuaraUmum[1]?.kelas || '-'}</p>
											</div>
											<div className='p-2.5 bg-white border-2 border-black rounded-xl shadow-[2px_2px_0px_#000]'>
												<p className='text-xs font-black text-slate-900'>Rata-Rata: {top3JuaraUmum[1]?.rata_rata || '0.00'}</p>
												<p className='text-[10px] font-bold text-gray-500'>Total: {top3JuaraUmum[1]?.total_nilai || 0}</p>
											</div>
											{top3JuaraUmum[1] && (
												<div className='flex items-center gap-2'>
													<button
														onClick={() =>
															handleCetakPiagamSingle(
																top3JuaraUmum[1],
																selectedJuaraTingkat === 'sekolah' ? 'JUARA UMUM II SEKOLAH' : `JUARA PARALEL II TINGKAT ${selectedJuaraTingkat}`,
																'browser'
															)
														}
														className='flex-1 py-2 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer'>
														<Printer className='w-3.5 h-3.5' />
														<span>Print (Full)</span>
													</button>
													<button
														onClick={() =>
															handleCetakPiagamSingle(
																top3JuaraUmum[1],
																selectedJuaraTingkat === 'sekolah' ? 'JUARA UMUM II SEKOLAH' : `JUARA PARALEL II TINGKAT ${selectedJuaraTingkat}`,
																'pdf'
															)
														}
														className='px-3 py-2 bg-slate-300 hover:bg-slate-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1 cursor-pointer'>
														<Download className='w-3.5 h-3.5' />
														<span>PDF</span>
													</button>
												</div>
											)}
										</div>

										{/* Juara Umum 1 */}
										<div className='order-1 md:order-2 bg-gradient-to-b from-amber-200 via-yellow-300 to-amber-200 border-3 border-black rounded-3xl p-6 shadow-[6px_6px_0px_#000] text-center space-y-3 -translate-y-2'>
											<div className='w-16 h-16 mx-auto rounded-full bg-yellow-400 border-2 border-black flex items-center justify-center text-3xl font-black shadow-[3px_3px_0px_#000]'>
												👑
											</div>
											<span className='inline-block px-4 py-1 bg-amber-950 text-yellow-300 rounded-full text-xs font-black uppercase tracking-wider shadow-[2px_2px_0px_#000]'>
												{selectedJuaraTingkat === 'sekolah' ? '★ JUARA UMUM I ★' : '★ JUARA PARALEL I ★'}
											</span>
											<div>
												<h3 className='text-lg font-black text-black line-clamp-1'>
													{top3JuaraUmum[0]?.nama_lengkap || 'Belum Ada Data'}
												</h3>
												<p className='text-xs font-bold text-amber-950'>Rombel Kelas {top3JuaraUmum[0]?.kelas || '-'}</p>
											</div>
											<div className='p-3 bg-white border-2 border-black rounded-xl shadow-[2px_2px_0px_#000]'>
												<p className='text-sm font-black text-amber-950'>Rata-Rata: {top3JuaraUmum[0]?.rata_rata || '0.00'}</p>
												<p className='text-[11px] font-bold text-gray-600'>Total Nilai: {top3JuaraUmum[0]?.total_nilai || 0}</p>
											</div>
											{top3JuaraUmum[0] && (
												<div className='flex items-center gap-2'>
													<button
														onClick={() =>
															handleCetakPiagamSingle(
																top3JuaraUmum[0],
																selectedJuaraTingkat === 'sekolah' ? 'JUARA UMUM I SEKOLAH' : `JUARA PARALEL I TINGKAT ${selectedJuaraTingkat}`,
																'browser'
															)
														}
														className='flex-1 py-2.5 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[3px_3px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer'>
														<Printer className='w-4 h-4' />
														<span>Print (Full)</span>
													</button>
													<button
														onClick={() =>
															handleCetakPiagamSingle(
																top3JuaraUmum[0],
																selectedJuaraTingkat === 'sekolah' ? 'JUARA UMUM I SEKOLAH' : `JUARA PARALEL I TINGKAT ${selectedJuaraTingkat}`,
																'pdf'
															)
														}
														className='px-3 py-2.5 bg-yellow-400 hover:bg-yellow-500 border-2 border-black rounded-xl text-xs font-black shadow-[3px_3px_0px_#000] flex items-center justify-center gap-1 cursor-pointer'>
														<Download className='w-4 h-4' />
														<span>PDF</span>
													</button>
												</div>
											)}
										</div>

										{/* Juara Umum 3 */}
										<div className='order-3 md:order-3 bg-gradient-to-b from-amber-100 to-amber-200 border-3 border-black rounded-3xl p-5 shadow-[4px_4px_0px_#000] text-center space-y-3'>
											<div className='w-12 h-12 mx-auto rounded-full bg-amber-300 border-2 border-black flex items-center justify-center text-2xl font-black shadow-[2px_2px_0px_#000]'>
												🥉
											</div>
											<span className='inline-block px-3 py-0.5 bg-amber-900 text-white rounded-full text-[10px] font-black uppercase tracking-wider'>
												{selectedJuaraTingkat === 'sekolah' ? 'Juara Umum III' : 'Juara Paralel III'}
											</span>
											<div>
												<h3 className='text-base font-black text-black line-clamp-1'>
													{top3JuaraUmum[2]?.nama_lengkap || 'Belum Ada Data'}
												</h3>
												<p className='text-[11px] font-bold text-gray-600'>Kelas {top3JuaraUmum[2]?.kelas || '-'}</p>
											</div>
											<div className='p-2.5 bg-white border-2 border-black rounded-xl shadow-[2px_2px_0px_#000]'>
												<p className='text-xs font-black text-amber-950'>Rata-Rata: {top3JuaraUmum[2]?.rata_rata || '0.00'}</p>
												<p className='text-[10px] font-bold text-gray-500'>Total: {top3JuaraUmum[2]?.total_nilai || 0}</p>
											</div>
											{top3JuaraUmum[2] && (
												<div className='flex items-center gap-2'>
													<button
														onClick={() =>
															handleCetakPiagamSingle(
																top3JuaraUmum[2],
																selectedJuaraTingkat === 'sekolah' ? 'JUARA UMUM III SEKOLAH' : `JUARA PARALEL III TINGKAT ${selectedJuaraTingkat}`,
																'browser'
															)
														}
														className='flex-1 py-2 bg-emerald-400 hover:bg-emerald-500 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer'>
														<Printer className='w-3.5 h-3.5' />
														<span>Print (Full)</span>
													</button>
													<button
														onClick={() =>
															handleCetakPiagamSingle(
																top3JuaraUmum[2],
																selectedJuaraTingkat === 'sekolah' ? 'JUARA UMUM III SEKOLAH' : `JUARA PARALEL III TINGKAT ${selectedJuaraTingkat}`,
																'pdf'
															)
														}
														className='px-3 py-2 bg-amber-300 hover:bg-amber-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] flex items-center justify-center gap-1 cursor-pointer'>
														<Download className='w-3.5 h-3.5' />
														<span>PDF</span>
													</button>
												</div>
											)}
										</div>
									</div>

									{/* Tabel Top Leaderboard Juara Umum */}
									<div className='bg-white border-2 border-black rounded-2xl shadow-[3px_3px_0px_0px_#000] overflow-hidden'>
										<div className='p-4 border-b-2 border-black bg-yellow-200 flex items-center justify-between'>
											<h3 className='text-sm font-black text-black uppercase flex items-center gap-2'>
												<Crown className='w-4 h-4 text-amber-700' />
												<span>
													{selectedJuaraTingkat === 'sekolah'
														? 'Juara Umum I, II, dan III (Top 3) — Seluruh Sekolah'
														: `Juara Paralel I, II, dan III (Top 3) — Tingkat ${selectedJuaraTingkat}`}
												</span>
											</h3>
										</div>

										<div className='overflow-x-auto'>
											<table className='w-full text-left border-collapse text-xs'>
												<thead>
													<tr className='border-b-2 border-black bg-gray-50 font-black uppercase text-[11px] text-gray-700'>
														<th className='py-3 px-4 text-center w-16'>Rank</th>
														<th className='py-3 px-4'>NIS</th>
														<th className='py-3 px-4'>Nama Lengkap Santri / Siswa</th>
														<th className='py-3 px-4 text-center'>Asal Kelas</th>
														<th className='py-3 px-4 text-center'>Total Nilai</th>
														<th className='py-3 px-4 text-center'>Rata-Rata</th>
														<th className='py-3 px-4 text-center'>Predikat Prestasi</th>
														<th className='py-3 px-4 text-right'>Aksi Piagam</th>
													</tr>
												</thead>
												<tbody className='divide-y-2 divide-gray-100 font-bold'>
													{currentJuaraUmumList.length === 0 ? (
														<tr>
															<td colSpan={8} className='text-center py-8 text-gray-500'>
																Tidak ada data untuk kategori tingkat ini.
															</td>
														</tr>
													) : (
														currentJuaraUmumList.map((item, idx) => {
															const rankNum = idx + 1;
															return (
																<tr key={item.id} className='hover:bg-yellow-50/60 transition-colors'>
																	<td className='py-3 px-4 text-center'>
																		<span
																			className={`inline-flex items-center justify-center w-7 h-7 rounded-full border-2 border-black font-black text-xs shadow-[1px_1px_0px_#000] ${
																				rankNum === 1
																					? 'bg-yellow-400 text-black'
																					: rankNum === 2
																					? 'bg-slate-300 text-black'
																					: rankNum === 3
																					? 'bg-amber-300 text-black'
																					: 'bg-white text-gray-700'
																			}`}>
																			{rankNum}
																		</span>
																	</td>
																	<td className='py-3 px-4 font-mono text-gray-600'>{item.nis || '-'}</td>
																	<td className='py-3 px-4 text-black font-black'>{item.nama_lengkap}</td>
																	<td className='py-3 px-4 text-center'>
																		<span className='px-2.5 py-0.5 bg-black text-yellow-300 rounded font-black text-xs'>
																			{item.kelas}
																		</span>
																	</td>
																	<td className='py-3 px-4 text-center font-mono'>{item.total_nilai}</td>
																	<td className='py-3 px-4 text-center'>
																		<span className='px-2.5 py-1 bg-white border-2 border-black rounded-lg font-black font-mono shadow-[1px_1px_0px_#000]'>
																			{item.rata_rata}
																		</span>
																	</td>
																	<td className='py-3 px-4 text-center'>
																		<span className='px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 border border-amber-400 text-amber-950'>
																			{item.juara_label}
																		</span>
																	</td>
																	<td className='py-3 px-4 text-right'>
																		<div className='inline-flex items-center gap-1.5'>
																			<button
																				onClick={() => handleCetakPiagamSingle(item, item.juara_label, 'browser')}
																				className='px-2.5 py-1 bg-emerald-300 hover:bg-emerald-400 border border-black rounded-lg text-xs font-black shadow-[1px_1px_0px_#000] inline-flex items-center gap-1 cursor-pointer'>
																				<Printer className='w-3 h-3' />
																				<span>Print</span>
																			</button>
																			<button
																				onClick={() => handleCetakPiagamSingle(item, item.juara_label, 'pdf')}
																				className='px-2.5 py-1 bg-yellow-300 hover:bg-yellow-400 border border-black rounded-lg text-xs font-black shadow-[1px_1px_0px_#000] inline-flex items-center gap-1 cursor-pointer'>
																				<Download className='w-3 h-3' />
																				<span>PDF</span>
																			</button>
																		</div>
																	</td>
																</tr>
															);
														})
													)}
												</tbody>
											</table>
										</div>
									</div>
								</div>
							)}
						</>
					)}
				</div>
			)}
		</div>
	);
}
