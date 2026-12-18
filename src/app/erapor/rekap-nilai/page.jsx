'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx-js-style';
import {
	FileSpreadsheet,
	Download,
	Save,
	Loader2,
	Search,
	Info,
	Sliders,
	ArrowRight,
	TrendingUp,
	CheckCircle2,
	RotateCcw,
	HelpCircle,
	Users,
	AlertCircle,
	AlertTriangle,
	ChevronDown,
	ChevronUp,
	ExternalLink,
	ListChecks,
	Eye,
	EyeOff,
	Lock,
	Pencil,
	Trash2,
	X,
} from 'lucide-react';
import Loader from '@/app/components/loading';
import { useAcademic } from '@/context/AcademicContext';
import { useERaporAuth } from '@/app/erapor/ERaporLayoutClient';
import {
	buildCategorizedAssignments,
	buildTaskScoreLookup,
	calculateStudentGradesList,
	clampScore,
} from '@/lib/penilaianUtils';
import { buildERaporExportFilename } from '@/lib/eraporPrintUtils';
import { buildRekapNilaiWorkbook } from '@/lib/excelRekapNilai';

const TASK_CATEGORY_META = {
	harian: { label: 'Formatif', badgeClass: 'bg-[#00A693] text-white' },
	sumatif: { label: 'Sumatif', badgeClass: 'bg-[#2F80ED] text-white' },
	uas: { label: 'SAS', badgeClass: 'bg-[#E8451A] text-white' },
};

const REKAP_CATEGORY_COLUMNS = [
	{
		key: 'harian',
		title: 'Formatif',
		excelLabel: 'Formatif (Harian)',
		excelPrefix: 'Formatif',
		bobotKey: 'harian',
		thClass: 'bg-teal-200/80',
		subThClass: 'bg-teal-100/90',
		subAvgThClass: 'bg-teal-200/90',
		tdClass: 'bg-teal-50/20',
		avgTdClass: 'bg-teal-50/50',
	},
	{
		key: 'sumatif',
		title: 'Sumatif',
		excelLabel: 'Sumatif (Bab/STS)',
		excelPrefix: 'Sumatif',
		bobotKey: 'sumatif',
		thClass: 'bg-blue-200/80',
		subThClass: 'bg-blue-100/90',
		subAvgThClass: 'bg-blue-200/90',
		tdClass: 'bg-blue-50/20',
		avgTdClass: 'bg-blue-50/50',
	},
	{
		key: 'uas',
		title: 'SAS',
		excelLabel: 'SAS (Akhir Semester)',
		excelPrefix: 'SAS',
		bobotKey: 'uas',
		thClass: 'bg-rose-200/80',
		subThClass: 'bg-rose-100/90',
		subAvgThClass: 'bg-rose-200/90',
		tdClass: 'bg-rose-50/20',
		avgTdClass: 'bg-rose-50/50',
	},
];

const escapeHtml = (str) =>
	String(str ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');

// Komponen Tooltip Edukatif untuk Penjelasan Parameter Konversi Nilai
function CardInfoTooltip({ title, description, side = 'right' }) {
	const [isOpen, setIsOpen] = useState(false);

	return (
		<div className='relative inline-flex items-center'>
			<button
				type='button'
				onClick={() => setIsOpen((prev) => !prev)}
				onMouseEnter={() => setIsOpen(true)}
				onMouseLeave={() => setIsOpen(false)}
				className='p-1 text-gray-400 hover:text-black focus:outline-none transition-colors cursor-pointer rounded-full hover:bg-gray-200/60'
				aria-label={`Informasi ${title}`}
				title={`Informasi ${title}`}>
				<HelpCircle className='w-3.5 h-3.5' />
			</button>

			{isOpen && (
				<div
					onMouseEnter={() => setIsOpen(true)}
					onMouseLeave={() => setIsOpen(false)}
					className={`absolute z-50 w-60 sm:w-64 p-3 bg-neutral-900 text-white rounded-xl shadow-[3px_3px_0px_0px_#00A693] border-2 border-black text-left pointer-events-auto transition-all ${
						side === 'left'
							? 'left-0 top-7 origin-top-left'
							: 'right-0 top-7 origin-top-right'
					}`}>
					<div className='flex items-center gap-1.5 text-amber-300 font-black text-[11px] uppercase tracking-wider mb-1'>
						<Info className='w-3.5 h-3.5 shrink-0 text-amber-300' />
						<span>{title}</span>
					</div>
					<p className='text-gray-200 font-medium text-[11px] leading-relaxed'>
						{description}
					</p>
				</div>
			)}
		</div>
	);
}

export default function RekapNilaiPage() {
	const { userRole } = useERaporAuth();
	const { tahunAjar, semester: academicSemester, isLoading: isAcademicLoading } = useAcademic();
	const tahunAjaran = tahunAjar || '2026/2027';
	const semester = academicSemester || 1;
	const isAdminOrKurikulum = ['Admin', 'Kurikulum', 'Superadmin'].includes(userRole);
	const isReadOnlyKepsek = userRole === 'Kepala Sekolah';

	const [allKelasList, setAllKelasList] = useState([]);
	const [kelasList, setKelasList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [selectedKelasId, setSelectedKelasId] = useState('');
	const [selectedMapelId, setSelectedMapelId] = useState('');

	// Data Nilai & Siswa
	const [students, setStudents] = useState([]);
	const [tugasList, setTugasList] = useState([]);
	const [nilaiList, setNilaiList] = useState([]);
	const [countMissingAsZero, setCountMissingAsZero] = useState(true);
	const [kkm, setKkm] = useState(75);
	const [kkmSource, setKkmSource] = useState('Standar Sekolah');

	// State UI
	const [loading, setLoading] = useState(true);
	const [loadingKelas, setLoadingKelas] = useState(false);
	const [saving, setSaving] = useState(false);
	const [clearingRapor, setClearingRapor] = useState(false);
	const [deletingStudentId, setDeletingStudentId] = useState(null);
	const [editingStudent, setEditingStudent] = useState(null);
	const [editRaporValue, setEditRaporValue] = useState('');
	const [savingSingleEdit, setSavingSingleEdit] = useState(false);
	const [searchQuery, setSearchQuery] = useState('');
	const [expandedIncompleteKey, setExpandedIncompleteKey] = useState('');
	const [showTaskDetails, setShowTaskDetails] = useState(false);
	const [dismissedDiffNote, setDismissedDiffNote] = useState(false);
	const [lockStatus, setLockStatus] = useState({ isLocked: false, lockedByName: '', isGlobal: false });
	const isWriteLocked = isReadOnlyKepsek || (lockStatus.isLocked && !isAdminOrKurikulum);
	const isBusy = saving || clearingRapor || deletingStudentId !== null || savingSingleEdit;

	// State Bobot Nilai
	const [calcMethod, setCalcMethod] = useState('persentase'); // 'persentase' | 'sederhana'
	const [bobot, setBobot] = useState({
		harian: 50,
		sumatif: 25,
		uas: 25,
	});

	// State Konversi Nilai
	const [convertConfig, setConvertConfig] = useState({
		useConversion: false,
		ncMin: 0,
		ncMax: 100,
		nhMin: 75,
		nhMax: 95,
	});

	// State Override Nilai Konversi Manual per Siswa { [siswaId]: number | '' }
	const [customConverts, setCustomConverts] = useState({});

	// Handler helper untuk input parameter konversi (bisa kosong saat edit & otomatis hilangkan leading zero)
	const handleConvertConfigChange = (field, rawValue) => {
		if (rawValue === '') {
			setConvertConfig((prev) => ({ ...prev, [field]: '' }));
			return;
		}
		let clean = String(rawValue);
		if (clean.length > 1 && clean.startsWith('0') && !clean.startsWith('0.')) {
			clean = clean.replace(/^0+/, '');
		}
		const parsed = parseFloat(clean);
		setConvertConfig((prev) => ({
			...prev,
			[field]: isNaN(parsed) ? '' : parsed,
		}));
	};

	const handleConvertConfigBlur = (field, fallbackVal = 0) => {
		setConvertConfig((prev) => {
			if (prev[field] === '' || prev[field] === null || prev[field] === undefined) {
				return { ...prev, [field]: fallbackVal };
			}
			return prev;
		});
	};

	// --- 1. Fetch Master Mapel & Kelas (sinkron dengan periode aktif / arsip) ---
	useEffect(() => {
		if (isAcademicLoading || !tahunAjaran || !semester) return;
		let cancelled = false;
		async function fetchMaster() {
			try {
				const periodeQs = `tahun_ajaran=${encodeURIComponent(tahunAjaran)}&semester=${semester}`;
				const [resMapel, resKelas] = await Promise.all([
					fetch(`/api/mapel?only_kbm=true&${periodeQs}`),
					fetch(`/api/kelas?only_kbm=true&${periodeQs}`),
				]);
				if (cancelled) return;

				let initialMapel = [];
				let initialKelas = [];

				if (resMapel.ok) {
					initialMapel = (await resMapel.json()) || [];
					setMapelList(initialMapel);
				}
				if (resKelas.ok) {
					initialKelas = (await resKelas.json()) || [];
					setAllKelasList(initialKelas);
				}

				// Check URL search params for deep linking from dashboard
				let targetMapelId = '';
				let targetKelasId = '';
				if (typeof window !== 'undefined') {
					const params = new URLSearchParams(window.location.search);
					targetMapelId = params.get('mapel_id') || '';
					targetKelasId = params.get('kelas_id') || '';
				}

				const activeMapelId = targetMapelId && initialMapel.some((m) => m.id === targetMapelId)
					? targetMapelId
					: initialMapel[0]?.id || '';
				setSelectedMapelId((prev) => (prev && initialMapel.some((m) => m.id === prev) ? prev : activeMapelId));

				const activeMapelObj = initialMapel.find((m) => m.id === activeMapelId);
				let initialFilteredKelas = initialKelas;
				if (activeMapelObj?.kelas_list && activeMapelObj.kelas_list.length > 0) {
					const matched = initialKelas.filter((k) =>
						activeMapelObj.kelas_list.includes(k.kelas || k.nama_kelas)
					);
					if (matched.length > 0) initialFilteredKelas = matched;
				}
				setKelasList(initialFilteredKelas);

				setSelectedKelasId((prev) => {
					if (prev && initialFilteredKelas.some((k) => k.id === prev)) return prev;
					if (targetKelasId && initialFilteredKelas.some((k) => k.id === targetKelasId)) return targetKelasId;
					return initialFilteredKelas[0]?.id || '';
				});
			} catch (err) {
				console.error('Error fetching master data:', err);
			} finally {
				if (!cancelled) setLoading(false);
			}
		}
		fetchMaster();
		return () => {
			cancelled = true;
		};
	}, [isAcademicLoading, tahunAjaran, semester]);

	// --- 2. Handler pergantian mapel secara sinkron & instan ---
	const handleMapelChange = useCallback((newMapelId) => {
		setSelectedMapelId(newMapelId);
		const targetMapel = mapelList.find((m) => m.id === newMapelId);
		let filtered = allKelasList;
		if (targetMapel?.kelas_list && targetMapel.kelas_list.length > 0) {
			const matched = allKelasList.filter((k) =>
				targetMapel.kelas_list.includes(k.kelas || k.nama_kelas)
			);
			if (matched.length > 0) filtered = matched;
		}
		setKelasList(filtered);

		// Otomatis pilih kelas pertama dari rombel mapel baru jika kelas lama tidak relevan
		setSelectedKelasId((prev) => {
			const isStillValid = filtered.some((k) => k.id === prev);
			return isStillValid ? prev : (filtered[0]?.id || '');
		});
	}, [mapelList, allKelasList]);

	// --- 3. Fetch Rekapitulasi Data Nilai ---
	const fetchRekapData = useCallback(async () => {
		if (isAcademicLoading || !selectedKelasId || !selectedMapelId || !tahunAjaran || !semester) {
			setStudents([]);
			setNilaiList([]);
			return;
		}

		// Safety Guard: Cegah pengiriman request jika kombinasi mapel & kelas belum sinkron
		const currentMapel = mapelList.find((m) => m.id === selectedMapelId);
		if (currentMapel?.kelas_list && currentMapel.kelas_list.length > 0) {
			const currentKelas = allKelasList.find((k) => k.id === selectedKelasId);
			const namaKls = currentKelas?.kelas || currentKelas?.nama_kelas;
			if (namaKls && !currentMapel.kelas_list.includes(namaKls)) {
				return; // Tahan request hingga transisi selesai
			}
		}

		try {
			setLoading(true);
			const url = `/api/erapor/rekap-nilai?kelas_id=${selectedKelasId}&mapel_id=${selectedMapelId}&semester=${semester}&tahun_ajaran=${encodeURIComponent(tahunAjaran)}`;
			const res = await fetch(url, { cache: 'no-store' });
			if (res.ok) {
				const json = await res.json();
				setStudents(json.students || []);
				setTugasList(json.tugas_list || []);
				setNilaiList(json.nilai_list || []);
				setCustomConverts({});
				setEditingStudent(null);
				setEditRaporValue('');
				setDismissedDiffNote(false);
				setLockStatus({
					isLocked: Boolean(json.is_locked),
					isGlobal: Boolean(json.is_locked_global),
					lockedByName: json.locked_by_name || '',
				});
				if (json.kkm) {
					setKkm(json.kkm);
				}
				if (json.kkm_source) setKkmSource(json.kkm_source);
			} else {
				const errJson = await res.json().catch(() => ({}));
				Swal.fire({
					icon: 'warning',
					title: 'Perhatian',
					text: errJson.error || 'Gagal memuat rekap nilai.',
				});
				setStudents([]);
				setNilaiList([]);
				setLockStatus({ isLocked: false, lockedByName: '', isGlobal: false });
			}
		} catch (err) {
			console.error('Error fetching rekap data:', err);
		} finally {
			setLoading(false);
		}
	}, [isAcademicLoading, selectedKelasId, selectedMapelId, semester, tahunAjaran, mapelList, allKelasList]);

	useEffect(() => {
		fetchRekapData();
	}, [fetchRekapData]);

	// --- 4. Kategorisasi Tugas & Pengelompokan Skor (Aturan Dua Tingkat via helper terpusat) ---
	const assignments = useMemo(() => {
		return buildCategorizedAssignments(tugasList, nilaiList, {
			activeStudentIds: students.map((s) => s.siswa_id),
		});
	}, [tugasList, nilaiList, students]);

	const taskScoreLookup = useMemo(() => {
		return buildTaskScoreLookup(assignments.all);
	}, [assignments.all]);

	// --- 5. Perhitungan Nilai Siswa (Formatif, Sumatif, SAS, Akhir, & Konversi) ---
	const studentGrades = useMemo(() => {
		return calculateStudentGradesList({
			siswaList: students,
			assignments,
			bobot,
			calcMethod,
			convertConfig,
			countMissingAsZero,
		});
	}, [students, assignments, bobot, convertConfig, calcMethod, countMissingAsZero]);

	// --- 6. Statistik Aktual Min & Max (hanya dari siswa yang memiliki minimal 1 nilai masuk) ---
	const actualStats = useMemo(() => {
		if (!studentGrades || studentGrades.length === 0) return { min: 0, max: 100 };
		const scores = studentGrades
			.filter((s) => s.hasAnyScore)
			.map((s) => s.finalOrig)
			.filter((sc) => !isNaN(sc));
		if (scores.length === 0) return { min: 0, max: 100 };

		const min = Math.min(...scores);
		const max = Math.max(...scores);

		return {
			min: Number.isFinite(min) ? parseFloat(min.toFixed(1)) : 0,
			max: Number.isFinite(max) ? parseFloat(max.toFixed(1)) : 100,
		};
	}, [studentGrades]);

	// Preset Rentang Aktual untuk Konversi
	const applyActualRangePreset = () => {
		setConvertConfig((prev) => ({
			...prev,
			useConversion: true,
			ncMin: actualStats.min,
			ncMax: actualStats.max,
			nhMin: kkm || 75,
			nhMax: 95,
		}));
	};

	const belowKkmCount = useMemo(
		() => studentGrades.filter((s) => s.hasAnyScore && s.finalOrig < kkm).length,
		[studentGrades, kkm]
	);

	// Katrol Adil 1-Klik: naikkan batas bawah aktual ke KKM dan geser seluruh kelas secara proporsional
	const applyFairKkmBoost = () => {
		const targetKkm = Number(kkm) || 75;
		const minActual = actualStats.min;
		const maxActual = actualStats.max;
		const gap = Math.max(0, targetKkm - minActual);
		const fairNhMax = Math.min(98, Math.max(targetKkm + 8, Math.round(Math.max(maxActual, targetKkm) + Math.min(8, gap))));
		setConvertConfig((prev) => ({
			...prev,
			useConversion: true,
			ncMin: minActual,
			ncMax: maxActual,
			nhMin: targetKkm,
			nhMax: fairNhMax,
		}));
	};

	// Deteksi "salip peringkat" akibat edit manual sepihak
	const rankInversionMap = useMemo(() => {
		const map = new Map();
		const scored = studentGrades.filter((s) => s.hasAnyScore);
		const getEffective = (s) => {
			const baseVal = convertConfig.useConversion ? s.finalConvert : s.finalOrig;
			const raw = customConverts[s.siswa_id];
			return raw !== undefined && raw !== '' ? Math.round(Number(raw)) : Math.round(baseVal);
		};

		scored.forEach((s) => {
			const raw = customConverts[s.siswa_id];
			if (raw === undefined || raw === '') return;
			const eff = getEffective(s);
			const overtaken = scored.find(
				(other) =>
					other.siswa_id !== s.siswa_id &&
					other.finalOrig > s.finalOrig + 0.5 &&
					eff > getEffective(other)
			);
			if (overtaken) {
				map.set(s.siswa_id, overtaken);
			}
		});
		return map;
	}, [studentGrades, customConverts, convertConfig.useConversion]);

	// Otomatis sinkronkan Rentang Aktual ke konfigurasi konversi ketika kelas/mapel atau mode pembagi berubah
	const lastSyncedClassMapel = useRef('');
	useEffect(() => {
		const key = `${selectedKelasId}_${selectedMapelId}_${countMissingAsZero}`;
		if (studentGrades.length > 0 && actualStats.min !== undefined && lastSyncedClassMapel.current !== key) {
			lastSyncedClassMapel.current = key;
			setConvertConfig((prev) => ({
				...prev,
				ncMin: actualStats.min,
				ncMax: actualStats.max,
				nhMin: kkm || prev.nhMin || 75,
				nhMax: prev.nhMax || 95,
			}));
		}
	}, [selectedKelasId, selectedMapelId, countMissingAsZero, studentGrades.length, actualStats.min, actualStats.max, kkm]);

	// --- 7. Download Excel (XLSX) ---
	const handleDownloadExcel = () => {
		if (!studentGrades || studentGrades.length === 0) {
			Swal.fire('Info', 'Tidak ada data untuk diunduh.', 'info');
			return;
		}

		const currentKelas = kelasList.find((k) => k.id === selectedKelasId);
		const currentMapel = mapelList.find((m) => m.id === selectedMapelId);
		const namaKelas = currentKelas?.kelas || currentKelas?.nama_kelas || 'Kelas';
		const namaMapel = currentMapel?.mapel || 'Mapel';

		const categoryColumnsMeta = [];
		REKAP_CATEGORY_COLUMNS.forEach((cat) => {
			const usedCatTaskHeaders = new Set(['Rata-rata']);
			(assignments[cat.key] || []).forEach((task, tIdx) => {
				const baseHeader = String(task.title || `Tugas ${tIdx + 1}`).trim() || `Tugas ${tIdx + 1}`;
				let header = baseHeader;
				let counter = 2;
				while (usedCatTaskHeaders.has(header)) {
					header = `${baseHeader} (${counter})`;
					counter += 1;
				}
				usedCatTaskHeaders.add(header);
				categoryColumnsMeta.push({
					kind: 'task',
					catKey: cat.key,
					catTitle: cat.title,
					taskId: String(task.id),
					header,
					width: Math.min(28, Math.max(13, header.length + 3)),
				});
			});

			categoryColumnsMeta.push({
				kind: 'avg',
				catKey: cat.key,
				catTitle: cat.title,
				key: cat.key,
				header: cat.excelLabel,
				width: 16,
			});
		});

		const wb = buildRekapNilaiWorkbook({
			studentGrades,
			categoryColumnsMeta,
			assignments,
			taskScoreLookup,
			countMissingAsZero,
			customConverts,
			convertConfig,
			calcMethod,
			bobot,
			kkm,
			namaKelas,
			namaMapel,
			semester,
			tahunAjaran,
		});

		const fileName = buildERaporExportFilename({
			prefix: 'Rekap_Nilai',
			kelas: namaKelas,
			mapel: namaMapel,
			semester,
			tahunAjaran,
			ext: 'xlsx',
		});
		XLSX.writeFile(wb, fileName);
	};

	// --- 8. Terapkan ke Nilai Kuantitatif Rapor (Sync to Database) ---
	const handleApplyToKuantitatif = async () => {
		if (calcMethod === 'persentase' && totalBobot !== 100) {
			Swal.fire('Total Bobot Tidak Valid', `Total persentase bobot saat ini adalah ${totalBobot}%. Atur agar berjumlah tepat 100% terlebih dahulu.`, 'warning');
			return;
		}
		if (!selectedKelasId || !selectedMapelId) {
			Swal.fire('Peringatan', 'Pilih kelas dan mata pelajaran terlebih dahulu', 'warning');
			return;
		}

		if (studentGrades.length === 0) {
			Swal.fire('Peringatan', 'Tidak ada data siswa untuk disinkronkan', 'warning');
			return;
		}

		if (!studentGrades.some((s) => s.hasAnyTask)) {
			Swal.fire(
				'Belum Ada Penilaian',
				'Belum ada tugas harian, sumatif, atau SAS/PAS pada mata pelajaran ini untuk disinkronkan ke rapor.',
				'warning'
			);
			return;
		}

		const candidatesToSave = studentGrades.filter((s) => {
			const hasManualOverride =
				customConverts[s.siswa_id] !== undefined &&
				customConverts[s.siswa_id] !== '';
			return s.hasAnyScore || hasManualOverride;
		});

		if (candidatesToSave.length === 0) {
			Swal.fire(
				'Belum Ada Nilai Siswa',
				'Belum ada satu pun siswa yang memiliki nilai masuk pada tugas/ujian mata pelajaran ini.',
				'warning'
			);
			return;
		}

		const skippedCount = studentGrades.length - candidatesToSave.length;
		const hasManualEdits = Object.values(customConverts).some((v) => v !== undefined && v !== '');
		const nilaiYangDigunakan = convertConfig.useConversion
			? 'Nilai Konversi'
			: hasManualEdits
			? 'Nilai Akhir (Dengan Penyesuaian Manual)'
			: 'Nilai Akhir (Asli)';

		const confirmResult = await Swal.fire({
			title: 'Terapkan ke Nilai Kuantitatif?',
			html: `
				<div class="text-left text-xs space-y-2 text-gray-700">
					<p>Hasil perhitungan nilai akan langsung disimpan ke modul <b>Nilai Kuantitatif E-Rapor</b> untuk siswa yang telah memiliki nilai masuk.</p>
					<div class="p-2.5 bg-yellow-50 border-2 border-black rounded-lg">
						<div>• Nilai yang diterapkan: <b class="text-black uppercase underline">${nilaiYangDigunakan}</b></div>
						<div>• Siswa Disinkronkan: <b class="text-black">${candidatesToSave.length} dari ${studentGrades.length} Siswa</b></div>
						${skippedCount > 0 ? `<div class="text-amber-700">• Dilewati (belum ada nilai): <b>${skippedCount} Siswa</b></div>` : ''}
						<div>• Acuan KKM: <b class="text-black">${kkm}</b></div>
					</div>
					${
						rankInversionMap.size > 0
							? `<div class="p-2 bg-amber-100 border border-amber-500 rounded-lg text-[11px] text-amber-950 font-semibold">⚠ Perhatian: Terdapat <b>${rankInversionMap.size} siswa</b> dengan edit manual yang nilainya melampaui siswa bernilai asli lebih tinggi. Pertimbangkan tombol <b>Katrol Adil ke KKM</b> agar peringkat tetap proporsional.</div>`
							: ''
					}
					<p class="text-[11px] text-gray-500 italic">Nilai yang tersimpan dapat Anda tinjau dan edit kembali pada menu Nilai Kuantitatif.</p>
				</div>
			`,
			icon: 'question',
			showCancelButton: true,
			confirmButtonText: 'Ya, Terapkan Sekarang',
			cancelButtonText: 'Batal',
			didOpen: () => {
				const confirmBtn = Swal.getConfirmButton();
				if (confirmBtn) {
					confirmBtn.style.setProperty('background-color', '#F5C518', 'important');
					confirmBtn.style.setProperty('color', '#000000', 'important');
					confirmBtn.style.setProperty('border', '2px solid #000000', 'important');
					confirmBtn.style.setProperty('font-weight', '900', 'important');
					confirmBtn.style.setProperty('box-shadow', '4px 4px 0px 0px #000000', 'important');
					confirmBtn.onmouseenter = () => {
						confirmBtn.style.setProperty('background-color', '#e5b515', 'important');
					};
					confirmBtn.onmouseleave = () => {
						confirmBtn.style.setProperty('background-color', '#F5C518', 'important');
					};
				}
				const cancelBtn = Swal.getCancelButton();
				if (cancelBtn) {
					cancelBtn.style.setProperty('background-color', '#F3F4F6', 'important');
					cancelBtn.style.setProperty('color', '#000000', 'important');
					cancelBtn.style.setProperty('border', '2px solid #000000', 'important');
					cancelBtn.style.setProperty('font-weight', '800', 'important');
					cancelBtn.style.setProperty('box-shadow', '4px 4px 0px 0px #000000', 'important');
					cancelBtn.onmouseenter = () => {
						cancelBtn.style.setProperty('background-color', '#E5E7EB', 'important');
					};
					cancelBtn.onmouseleave = () => {
						cancelBtn.style.setProperty('background-color', '#F3F4F6', 'important');
					};
				}
			},
		});

		if (!confirmResult.isConfirmed) return;

		try {
			setSaving(true);
			const gradesPayload = candidatesToSave.map((s) => {
				const baseVal = convertConfig.useConversion ? s.finalConvert : s.finalOrig;
				const finalVal =
					customConverts[s.siswa_id] !== undefined && customConverts[s.siswa_id] !== ''
						? Number(customConverts[s.siswa_id])
						: baseVal;

				return {
					siswa_id: s.siswa_id,
					nilai_akhir: Math.round(finalVal),
				};
			});

			const res = await fetch('/api/erapor/rekap-nilai', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas_id: selectedKelasId,
					mapel_id: selectedMapelId,
					semester,
					tahun_ajaran: tahunAjaran,
					grades: gradesPayload,
				}),
			});

			const json = await res.json();
			if (!res.ok) throw new Error(json.error || 'Gagal menerapkan nilai ke rapor');

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil Diterapkan!',
				text: `${json.updated_count ?? candidatesToSave.length} nilai siswa telah berhasil disimpan ke modul Nilai Kuantitatif Rapor.`,
				confirmButtonColor: '#00A693',
			});

			// Refresh data rekap agar badge status tersinkron terupdate
			fetchRekapData();
		} catch (err) {
			console.error('Error applying grades to kuantitatif:', err);
			Swal.fire({
				icon: 'error',
				title: 'Gagal Menerapkan',
				text: err.message,
			});
		} finally {
			setSaving(false);
		}
	};

	// Filter Search Siswa
	const filteredStudents = useMemo(() => {
		if (!searchQuery.trim()) return studentGrades;
		const q = searchQuery.toLowerCase();
		return studentGrades.filter(
			(s) => s.nama_lengkap.toLowerCase().includes(q) || (s.nis && s.nis.includes(q))
		);
	}, [studentGrades, searchQuery]);

	const savedRaporCount = useMemo(
		() =>
			studentGrades.filter(
				(s) => s.rapor_nilai_kuantitatif !== null && s.rapor_nilai_kuantitatif !== undefined
			).length,
		[studentGrades]
	);

	// --- 9. Hapus / Bersihkan Nilai Rapor Tersimpan (Per Baris atau Sekaligus) ---
	const handleClearRaporGrades = async (targetStudent = null) => {
		if (!selectedKelasId || !selectedMapelId || isWriteLocked || isBusy) return;

		const isSingle = Boolean(targetStudent?.siswa_id);
		if (isSingle) {
			if (
				targetStudent.rapor_nilai_kuantitatif === null ||
				targetStudent.rapor_nilai_kuantitatif === undefined
			) {
				return;
			}
		} else if (savedRaporCount === 0) {
			Swal.fire('Info', 'Belum ada nilai rekap yang tersimpan di rapor untuk kelas & mapel ini.', 'info');
			return;
		}

		const currentKelas = kelasList.find((k) => k.id === selectedKelasId);
		const currentMapel = mapelList.find((m) => m.id === selectedMapelId);
		const namaKelas = escapeHtml(currentKelas?.kelas || currentKelas?.nama_kelas || 'Kelas terpilih');
		const namaMapel = escapeHtml(currentMapel?.mapel || 'Mapel terpilih');

		const confirmResult = await Swal.fire({
			title: isSingle ? 'Hapus Nilai Rapor Siswa?' : 'Bersihkan Semua Nilai Rapor?',
			html: isSingle
				? `
					<div class="text-left text-xs space-y-2 text-gray-700">
						<p>Nilai rapor tersimpan untuk siswa berikut akan dihapus dari modul <b>Nilai Kuantitatif E-Rapor</b>:</p>
						<div class="p-2.5 bg-rose-50 border-2 border-black rounded-lg">
							<div>• Siswa: <b class="text-black">${escapeHtml(targetStudent.nama_lengkap)}</b></div>
							<div>• Mapel / Kelas: <b class="text-black">${namaMapel} (${namaKelas})</b></div>
							<div>• Nilai Rapor Tersimpan: <b class="text-rose-700">${escapeHtml(targetStudent.rapor_nilai_kuantitatif)}</b></div>
						</div>
						<p class="text-[11px] text-gray-500 italic">Nilai tugas harian, sumatif, dan SAS asli tetap aman dan dapat diterapkan kembali kapan saja.</p>
					</div>
				`
				: `
					<div class="text-left text-xs space-y-2 text-gray-700">
						<p>Seluruh nilai yang sudah masuk ke <b>Nilai Kuantitatif E-Rapor</b> untuk kelas &amp; mapel ini akan dihapus:</p>
						<div class="p-2.5 bg-rose-50 border-2 border-black rounded-lg">
							<div>• Mapel / Kelas: <b class="text-black">${namaMapel} (${namaKelas})</b></div>
							<div>• Nilai Rapor Dihapus: <b class="text-rose-700">${savedRaporCount} Siswa</b></div>
						</div>
						<p class="text-[11px] text-gray-500 italic">Nilai tugas harian, sumatif, dan SAS asli tetap aman dan dapat diterapkan kembali kapan saja.</p>
					</div>
				`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#e11d48',
			cancelButtonColor: '#6b7280',
			confirmButtonText: isSingle ? 'Ya, Hapus Nilai' : 'Ya, Bersihkan Semua',
			cancelButtonText: 'Batal',
		});

		if (!confirmResult.isConfirmed) return;

		try {
			if (isSingle) {
				setDeletingStudentId(targetStudent.siswa_id);
			} else {
				setClearingRapor(true);
			}

			const res = await fetch('/api/erapor/rekap-nilai', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas_id: selectedKelasId,
					mapel_id: selectedMapelId,
					semester,
					tahun_ajaran: tahunAjaran,
					...(isSingle ? { siswa_ids: [targetStudent.siswa_id] } : { clear_all: true }),
				}),
			});

			const json = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(json.error || 'Gagal membersihkan nilai rapor');

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil Dibersihkan!',
				text: json.message || 'Nilai rapor kuantitatif berhasil dihapus.',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});

			await fetchRekapData();
		} catch (err) {
			console.error('Error clearing rapor grades:', err);
			Swal.fire({
				icon: 'error',
				title: 'Gagal Membersihkan',
				text: err.message,
			});
		} finally {
			setClearingRapor(false);
			setDeletingStudentId(null);
		}
	};

	// --- 10. Edit Langsung Nilai Rapor Tersimpan (Per Baris / 1 Siswa) ---
	const handleOpenEditRaporModal = (targetStudent, currentRekapVal) => {
		if (!selectedKelasId || !selectedMapelId || isWriteLocked || isBusy) return;
		if (
			targetStudent?.rapor_nilai_kuantitatif === null ||
			targetStudent?.rapor_nilai_kuantitatif === undefined
		) {
			return;
		}
		setEditingStudent({
			siswa_id: targetStudent.siswa_id,
			nama_lengkap: targetStudent.nama_lengkap,
			nis: targetStudent.nis,
			nisn: targetStudent.nisn,
			savedVal: targetStudent.rapor_nilai_kuantitatif,
			rekapVal: Number.isFinite(Number(currentRekapVal)) ? Math.round(Number(currentRekapVal)) : null,
		});
		setEditRaporValue(String(targetStudent.rapor_nilai_kuantitatif));
	};

	const handleCloseEditRaporModal = () => {
		if (savingSingleEdit) return;
		setEditingStudent(null);
		setEditRaporValue('');
	};

	const handleEditRaporInputChange = (rawInput) => {
		let raw = String(rawInput ?? '');
		if (raw === '') {
			setEditRaporValue('');
			return;
		}
		if (raw.length > 1 && raw.startsWith('0') && !raw.startsWith('0.')) {
			raw = raw.replace(/^0+/, '');
		}
		const parsed = parseFloat(raw);
		if (Number.isNaN(parsed)) {
			setEditRaporValue('');
			return;
		}
		setEditRaporValue(String(clampScore(parsed, 0, 100)));
	};

	const handleSaveSingleRaporEdit = async (e) => {
		e?.preventDefault();
		if (!editingStudent || !selectedKelasId || !selectedMapelId || isWriteLocked || savingSingleEdit) return;

		const parsed = Number(editRaporValue);
		if (editRaporValue === '' || !Number.isFinite(parsed)) {
			Swal.fire('Nilai Tidak Valid', 'Masukkan angka nilai rapor antara 0 hingga 100.', 'warning');
			return;
		}

		const finalScore = clampScore(parsed, 0, 100);

		try {
			setSavingSingleEdit(true);
			const res = await fetch('/api/erapor/rekap-nilai', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas_id: selectedKelasId,
					mapel_id: selectedMapelId,
					semester,
					tahun_ajaran: tahunAjaran,
					grades: [
						{
							siswa_id: editingStudent.siswa_id,
							nilai_akhir: finalScore,
						},
					],
				}),
			});

			const json = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(json.error || 'Gagal memperbarui nilai rapor siswa');

			const editedName = editingStudent.nama_lengkap;
			setEditingStudent(null);
			setEditRaporValue('');

			await Swal.fire({
				icon: 'success',
				title: 'Nilai Rapor Diperbarui!',
				text: `Nilai rapor ${editedName} berhasil disimpan menjadi ${finalScore}.`,
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});

			await fetchRekapData();
		} catch (err) {
			console.error('Error updating single rapor grade:', err);
			Swal.fire({
				icon: 'error',
				title: 'Gagal Memperbarui',
				text: err.message,
			});
		} finally {
			setSavingSingleEdit(false);
		}
	};

	const totalBobot = bobot.harian + bobot.sumatif + bobot.uas;

	return (
		<div className='space-y-6'>
			{/* Page Header */}
			<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000]'>
				<div className='space-y-1'>
					<h2 className='text-xl sm:text-2xl font-black text-black flex items-center gap-2'>
						<FileSpreadsheet className='w-6 h-6 text-[#00A693]' />
						<span>Rekap & Konversi Nilai Mapel</span>
					</h2>
					<p className='text-xs sm:text-sm font-medium text-gray-600'>
						Agregasi nilai tugas harian (Formatif, Sumatif, SAS), integrasi poin perilaku, serta simulasi konversi nilai akhir menuju E-Rapor.
					</p>
				</div>
				<div className='flex items-center justify-end w-full sm:w-auto'>
					<Link
						href='/erapor/nilai-kuantitatif'
						className='px-4 py-2.5 bg-white hover:bg-yellow-100 text-black font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[2.5px_2.5px_0px_0px_#000] hover:translate-x-[0.5px] hover:translate-y-[0.5px] flex items-center gap-1.5 transition-all'
						title='Buka halaman Nilai Kuantitatif'>
						<span>Nilai Kuantitatif</span>
						<ArrowRight className='w-4 h-4' />
					</Link>
				</div>
			</div>

			{isReadOnlyKepsek && (
				<div className='p-4 bg-indigo-50 border-3 border-indigo-500 rounded-2xl shadow-[3px_3px_0px_0px_#6366f1] flex items-center gap-3 text-xs sm:text-sm font-bold text-indigo-950'>
					<Lock className='w-5 h-5 text-indigo-700 shrink-0' />
					<span>
						MODE SUPERVISI KEPALA SEKOLAH (HANYA BACA): Anda dapat memeriksa rekap dan simulasi nilai kelas, namun tombol penerapan ke E-Rapor dinonaktifkan.
					</span>
				</div>
			)}

			{lockStatus.isLocked && (
				<div className='p-4 bg-rose-100 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] flex items-center gap-3 text-xs sm:text-sm font-black text-rose-950'>
					<Lock className='w-5 h-5 text-rose-700 shrink-0' />
					<span>
						{isAdminOrKurikulum
							? `Rombel ini sedang dikunci (${lockStatus.lockedByName || 'Wali Kelas / Kurikulum'}) untuk Guru Mapel, namun peran Anda tetap dapat menerapkan perbaikan nilai rapor.`
							: `Rombel ini sedang dikunci (${lockStatus.lockedByName || 'Wali Kelas / Kurikulum'}). Simulasi rekap tetap dapat dilihat, namun perubahan nilai rapor tidak dapat diterapkan.`}
					</span>
				</div>
			)}

			{loading ? (
				<div className='p-16 text-center bg-white border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
					<Loader />
					<p className='text-sm font-black text-black'>Merekap tugas harian dan data nilai siswa...</p>
					<p className='text-xs font-bold text-gray-500'>Mengkonsolidasikan Formatif, Sumatif, SAS, poin siswa, dan acuan KKTP</p>
				</div>
			) : (
				<>
					{/* Filter Bar */}
					<div className='p-3.5 sm:p-5 bg-white border-2 border-black rounded-2xl shadow-[3px_3px_0px_0px_#000] space-y-3'>
						{/* Baris 1: Mapel, Kelas & Info Periode */}
						<div className='grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2.5 sm:gap-3'>
							{/* Dropdown Mapel */}
							<div className='flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0'>
								<span className='text-[11px] sm:text-xs font-black uppercase text-gray-600 shrink-0'>Mapel:</span>
								{mapelList.length === 0 ? (
									<span className='text-xs font-bold text-rose-600 bg-rose-50 px-2.5 py-1.5 border border-black rounded-xl'>
										Tidak ada mapel ajar
									</span>
								) : (
									<select
										value={selectedMapelId}
										onChange={(e) => handleMapelChange(e.target.value)}
										className='w-full sm:w-auto sm:max-w-xs px-3 py-2 sm:py-1.5 bg-gray-50 border-2 border-black rounded-xl text-xs font-bold cursor-pointer truncate'>
										{mapelList.map((m) => (
											<option key={m.id} value={m.id}>
												{m.mapel}
											</option>
										))}
									</select>
								)}
							</div>

							{/* Dropdown Kelas */}
							<div className='flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0'>
								<span className='text-[11px] sm:text-xs font-black uppercase text-gray-600 shrink-0'>Kelas:</span>
								{loadingKelas ? (
									<span className='text-xs font-bold text-gray-500'>Memuat kelas...</span>
								) : kelasList.length === 0 ? (
									<span className='text-xs font-bold text-rose-600 bg-rose-50 px-2.5 py-1.5 border border-black rounded-xl'>
										Tidak ada rombel untuk mapel ini
									</span>
								) : (
									<select
										value={selectedKelasId}
										onChange={(e) => setSelectedKelasId(e.target.value)}
										className='w-full sm:w-auto px-3 py-2 sm:py-1.5 bg-gray-50 border-2 border-black rounded-xl text-xs font-bold cursor-pointer'>
										{kelasList.map((k) => (
											<option key={k.id} value={k.id}>
												{k.kelas || k.nama_kelas}
											</option>
										))}
									</select>
								)}
							</div>

							<div className='sm:col-span-2 lg:ml-auto'>
								<span className='inline-flex w-full sm:w-auto items-center justify-center px-3 py-1.5 bg-gray-100 text-black border border-black rounded-xl text-xs font-black'>
									Semester {semester} • {tahunAjaran} • KKM: {kkm}
								</span>
							</div>
						</div>

						{/* Baris 2: Opsi Tampilan & Pencarian Siswa */}
						<div className='pt-3 border-t border-black/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5'>
							<div className='grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto'>
								<label
									className='inline-flex items-center justify-center sm:justify-start gap-2 px-2.5 sm:px-3 py-2 sm:py-1.5 bg-amber-50 border-2 border-black rounded-xl text-[11px] font-black cursor-pointer select-none shadow-[1.5px_1.5px_0px_#000]'
									title='Jika aktif, tugas kelas yang belum dikerjakan siswa dihitung 0 dalam pembagi rata-rata kategori'>
									<input
										type='checkbox'
										checked={countMissingAsZero}
										onChange={(e) => setCountMissingAsZero(e.target.checked)}
										className='accent-black w-3.5 h-3.5 shrink-0 cursor-pointer'
									/>
									<span className='truncate'>Tugas Kosong = 0</span>
								</label>
								<label
									data-testid='toggle-task-details-checkbox'
									className={`inline-flex items-center justify-center sm:justify-start gap-2 px-2.5 sm:px-3 py-2 sm:py-1.5 border-2 border-black rounded-xl text-[11px] font-black cursor-pointer select-none shadow-[1.5px_1.5px_0px_#000] transition-colors ${
										showTaskDetails
											? 'bg-[#BAE6FD] text-black'
											: 'bg-gray-50 hover:bg-gray-100 text-black'
									}`}
									title='Tampilkan rincian nilai setiap tugas (Tugas 1, Tugas 2, Sumatif, SAS) sebelum kolom rata-ratanya'>
									<input
										type='checkbox'
										checked={showTaskDetails}
										onChange={(e) => setShowTaskDetails(e.target.checked)}
										className='accent-black w-3.5 h-3.5 shrink-0 cursor-pointer'
									/>
									<span className='truncate'>Rincian Tugas ({assignments.all?.length || 0})</span>
								</label>
							</div>
							<div className='relative w-full sm:w-64'>
								<Search className='w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400' />
								<input
									type='text'
									placeholder='Cari nama siswa...'
									value={searchQuery}
									onChange={(e) => setSearchQuery(e.target.value)}
									className='w-full pl-9 pr-3 py-2 sm:py-1.5 bg-gray-50 border-2 border-black rounded-xl text-xs font-bold placeholder-gray-400 focus:outline-none focus:bg-yellow-50'
								/>
							</div>
						</div>
					</div>

					{/* Peringatan Tugas Belum Terisi Penuh */}
					{assignments.incompleteTasks && assignments.incompleteTasks.length > 0 && (() => {
						const incompleteTasks = assignments.incompleteTasks;
						const currentIncompleteKey = `${selectedKelasId}_${selectedMapelId}`;
						const isAllIncompleteShown = expandedIncompleteKey === currentIncompleteKey;
						const visibleTasks = isAllIncompleteShown ? incompleteTasks : incompleteTasks.slice(0, 4);
						const totalMissingEntries = incompleteTasks.reduce((sum, t) => sum + (t.missingCount || 0), 0);

						return (
							<div
								role='alert'
								data-testid='incomplete-tasks-banner'
								className='border-3 border-black rounded-2xl shadow-[5px_5px_0px_0px_#000] overflow-hidden bg-[#FEF08A]'>
								{/* Header strip kontras tinggi */}
								<div className='bg-black text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b-3 border-black'>
									<div className='flex items-center gap-3'>
										<span className='w-8 h-8 rounded-xl bg-[#FB923C] text-black border-2 border-white flex items-center justify-center shrink-0 shadow-[2px_2px_0px_#FACC15]'>
											<AlertTriangle className='w-5 h-5 stroke-[2.5]' />
										</span>
										<div>
											<p className='text-xs sm:text-sm font-black uppercase tracking-wide text-[#FACC15]'>
												Perhatian: {incompleteTasks.length} Tugas Belum Terisi Penuh
											</p>
											<p className='text-[11px] font-bold text-gray-200'>
												Total {totalMissingEntries} entri nilai siswa belum diinput pada mapel ini
											</p>
										</div>
									</div>

									<span
										className={`px-3 py-1 rounded-lg text-[11px] font-black border ${
											countMissingAsZero
												? 'bg-rose-600 text-white border-rose-300'
												: 'bg-sky-400 text-black border-white'
										}`}>
										{countMissingAsZero
											? 'Aturan Aktif: Kosong = 0'
											: 'Mode Preview: Kosong Diabaikan'}
									</span>
								</div>

								{/* Isi daftar tugas belum lengkap */}
								<div className='p-4 sm:p-5 space-y-3'>
									<p className='text-xs sm:text-sm font-bold text-black leading-relaxed'>
										{countMissingAsZero
											? 'Siswa yang belum memiliki nilai pada tugas berikut otomatis dihitung 0 dalam pembagi rata-rata kategori.'
											: 'Mode preview aktif: sementara hanya menghitung tugas yang sudah memiliki nilai siswa.'}{' '}
										<span className='font-black underline decoration-2 decoration-rose-600'>
											Segera lengkapi nilai sebelum menerapkan ke E-Rapor.
										</span>
									</p>

									<div className='grid grid-cols-1 md:grid-cols-2 gap-2.5'>
										{visibleTasks.map((t, idx) => {
											const meta = TASK_CATEGORY_META[t.category] || TASK_CATEGORY_META.harian;
											const pct = t.totalStudents > 0 ? Math.round((t.filledCount / t.totalStudents) * 100) : 0;
											const actionHref =
												t.filledCount > 0 && t.tugas_id
													? `/kelas/${selectedKelasId}/nilai/${encodeURIComponent(t.tugas_id)}/edit`
													: `/kelas/${selectedKelasId}/riwayat-nilai`;

											return (
												<div
													key={t.tugas_id || `${t.title}-${idx}`}
													className='bg-white border-2 border-black rounded-xl p-3 shadow-[2.5px_2.5px_0px_0px_#000] flex items-center justify-between gap-3'>
													<div className='min-w-0 flex-1 space-y-1.5'>
														<div className='flex items-center gap-1.5 min-w-0'>
															<span className={`px-1.5 py-0.5 rounded border border-black text-[10px] font-black uppercase shrink-0 ${meta.badgeClass}`}>
																{meta.label}
															</span>
															<p className='font-black text-xs text-black truncate' title={t.title}>
																{t.title}
															</p>
														</div>
														<div className='flex flex-wrap items-center gap-2'>
															<div className='w-20 h-2 bg-gray-200 border border-black rounded-full overflow-hidden shrink-0'>
																<div
																	className='h-full bg-amber-400'
																	style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
																/>
															</div>
															<span className='text-[11px] font-black text-black'>
																{t.filledCount}/{t.totalStudents} siswa
															</span>
															<span className='px-1.5 py-0.5 bg-rose-600 text-white rounded text-[10px] font-black'>
																{t.missingCount} kosong
															</span>
														</div>
													</div>

													{selectedKelasId && (
														<Link
															href={actionHref}
															className='px-2.5 py-1.5 bg-[#FDE047] hover:bg-amber-400 text-black font-black text-[11px] border-2 border-black rounded-lg shadow-[1.5px_1.5px_0px_#000] inline-flex items-center gap-1 shrink-0 transition-all'>
															<span>Lengkapi</span>
															<ExternalLink className='w-3 h-3' />
														</Link>
													)}
												</div>
											);
										})}
									</div>

									{incompleteTasks.length > 4 && (
										<div className='pt-1 flex justify-end'>
											<button
												type='button'
												onClick={() =>
													setExpandedIncompleteKey((prev) =>
														prev === currentIncompleteKey ? '' : currentIncompleteKey
													)
												}
												className='inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-gray-100 text-black font-black text-xs border-2 border-black rounded-xl shadow-[2px_2px_0px_#000] cursor-pointer transition-all'>
												{isAllIncompleteShown ? (
													<>
														<span>Tampilkan lebih ringkas</span>
														<ChevronUp className='w-3.5 h-3.5' />
													</>
												) : (
													<>
														<span>Lihat semua ({incompleteTasks.length} tugas)</span>
														<ChevronDown className='w-3.5 h-3.5' />
													</>
												)}
											</button>
										</div>
									)}
								</div>
							</div>
						);
					})()}

					{/* Pengaturan Bobot & Konversi Nilai Grid */}
					<div className='grid grid-cols-1 lg:grid-cols-12 gap-5'>
						{/* Card 1: Pengaturan Bobot Penilaian (5 Cols) */}
						<div className='lg:col-span-5 bg-white p-5 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
							<div className='flex items-center justify-between border-b-2 border-black pb-3'>
								<div className='flex items-center gap-2'>
									<Sliders className='w-5 h-5 text-amber-500' />
									<h3 className='font-black text-black text-sm uppercase'>Pengaturan Formula Nilai</h3>
								</div>
								<div className='flex border-2 border-black rounded-lg overflow-hidden text-xs font-black'>
									<button
										type='button'
										onClick={() => setCalcMethod('persentase')}
										className={`px-2.5 py-1 transition-colors ${
											calcMethod === 'persentase'
												? 'bg-black text-white'
												: 'bg-white text-black hover:bg-gray-100'
										}`}>
										Bobot %
									</button>
									<button
										type='button'
										onClick={() => setCalcMethod('sederhana')}
										className={`px-2.5 py-1 border-l-2 border-black transition-colors ${
											calcMethod === 'sederhana'
												? 'bg-black text-white'
												: 'bg-white text-black hover:bg-gray-100'
										}`}>
										Rata-Rata
									</button>
								</div>
							</div>

							{calcMethod === 'persentase' ? (
								<div className='space-y-3.5'>
									{/* Formatif */}
									<div className='p-3 bg-teal-50 border-2 border-black rounded-xl space-y-1.5'>
										<div className='flex justify-between items-center text-xs font-black'>
											<div>
												<span className='uppercase text-teal-900'>Formatif</span>
												<span className='text-[10px] text-gray-500 font-bold block'>
													Tugas harian & kuis ({assignments.harian.length} tugas)
												</span>
											</div>
											<span className='px-2 py-0.5 bg-[#00A693] text-white rounded border border-black text-xs'>
												{bobot.harian}%
											</span>
										</div>
										<input
											type='range'
											min='0'
											max='100'
											value={bobot.harian}
											onChange={(e) => setBobot({ ...bobot, harian: parseInt(e.target.value, 10) || 0 })}
											className='w-full accent-black cursor-pointer'
										/>
									</div>

									{/* Sumatif */}
									<div className='p-3 bg-blue-50 border-2 border-black rounded-xl space-y-1.5'>
										<div className='flex justify-between items-center text-xs font-black'>
											<div>
												<span className='uppercase text-blue-900'>Sumatif</span>
												<span className='text-[10px] text-gray-500 font-bold block'>
													Ulangan lingkup materi / STS ({assignments.sumatif.length} tugas)
												</span>
											</div>
											<span className='px-2 py-0.5 bg-[#2F80ED] text-white rounded border border-black text-xs'>
												{bobot.sumatif}%
											</span>
										</div>
										<input
											type='range'
											min='0'
											max='100'
											value={bobot.sumatif}
											onChange={(e) => setBobot({ ...bobot, sumatif: parseInt(e.target.value, 10) || 0 })}
											className='w-full accent-black cursor-pointer'
										/>
									</div>

									{/* SAS */}
									<div className='p-3 bg-rose-50 border-2 border-black rounded-xl space-y-1.5'>
										<div className='flex justify-between items-center text-xs font-black'>
											<div>
												<span className='uppercase text-rose-900'>SAS</span>
												<span className='text-[10px] text-gray-500 font-bold block'>
													Sumatif Akhir Semester / PAS ({assignments.uas.length} tugas)
												</span>
											</div>
											<span className='px-2 py-0.5 bg-[#E8451A] text-white rounded border border-black text-xs'>
												{bobot.uas}%
											</span>
										</div>
										<input
											type='range'
											min='0'
											max='100'
											value={bobot.uas}
											onChange={(e) => setBobot({ ...bobot, uas: parseInt(e.target.value, 10) || 0 })}
											className='w-full accent-black cursor-pointer'
										/>
									</div>

									{totalBobot !== 100 && (
										<div className='p-2 bg-rose-100 border-2 border-rose-600 rounded-xl text-center text-xs font-black text-rose-900'>
											Total bobot saat ini {totalBobot}%. Wajib 100%!
										</div>
									)}
								</div>
							) : (
								<div className='p-5 bg-gray-50 border-2 border-dashed border-gray-300 rounded-xl text-center space-y-1'>
									<p className='text-xs font-black text-black'>Mode Rata-Rata Sederhana Aktif</p>
									<p className='text-[11px] text-gray-500'>
										Seluruh kategori tugas harian, sumatif, dan SAS dinilai dengan bobot setara secara langsung.
									</p>
								</div>
							)}
						</div>

						{/* Card 2: Fitur Konversi Nilai (7 Cols) */}
						<div className='lg:col-span-7 bg-white p-5 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
							<div className='flex items-center justify-between border-b-2 border-black pb-3'>
								<div className='flex items-center gap-2'>
									<TrendingUp className='w-5 h-5 text-[#00A693]' />
									<div>
										<h3 className='font-black text-black text-sm uppercase'>Fitur Konversi Nilai Rapor</h3>
										<p className='text-[11px] text-gray-500 font-medium'>
											Penyesuaian linier skor capaian siswa ke skala rentang target sekolah
										</p>
									</div>
								</div>
								<button
									type='button'
									onClick={() => {
										setConvertConfig((prev) => {
											const nextActive = !prev.useConversion;
											return {
												...prev,
												useConversion: nextActive,
												...(nextActive
													? {
															ncMin: actualStats.min,
															ncMax: actualStats.max,
															nhMin: kkm || 75,
															nhMax: 95,
													  }
													: {}),
											};
										});
									}}
									className={`px-3 py-1 font-black text-xs uppercase rounded-lg border-2 border-black transition-all cursor-pointer ${
										convertConfig.useConversion
											? 'bg-[#00A693] text-white shadow-[2px_2px_0px_#000]'
											: 'bg-gray-100 text-gray-600 hover:bg-gray-200'
									}`}>
									{convertConfig.useConversion ? 'KONVERSI AKTIF' : 'NONAKTIF'}
								</button>
							</div>

							<div className='flex flex-wrap items-center justify-between gap-2 p-2.5 bg-yellow-50 border-2 border-black rounded-xl text-xs font-bold text-gray-800'>
								<div className='flex items-center gap-2 flex-wrap'>
									<span>
										Rentang Nilai Aktual: <span className='font-black text-black'>{actualStats.min}</span> s/d{' '}
										<span className='font-black text-black'>{actualStats.max}</span>
									</span>
									{belowKkmCount > 0 && (
										<span className='px-1.5 py-0.5 bg-rose-100 text-rose-800 border border-rose-500 rounded text-[10px] font-black'>
											{belowKkmCount} siswa &lt; KKM ({kkm})
										</span>
									)}
									{convertConfig.useConversion &&
										Number(convertConfig.ncMin) === Number(actualStats.min) &&
										Number(convertConfig.ncMax) === Number(actualStats.max) && (
											<span className='px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-600 rounded text-[10px] font-black'>
												Aktif (Default)
											</span>
										)}
								</div>
								<div className='flex flex-wrap items-center gap-1.5'>
									{belowKkmCount > 0 && (
										<button
											type='button'
											onClick={applyFairKkmBoost}
											className='px-2.5 py-1 bg-emerald-300 hover:bg-emerald-400 text-black border border-black rounded-lg text-[11px] font-black shadow-[1px_1px_0px_#000] cursor-pointer'
											title='Naikkan siswa di bawah KKM hingga minimal KKM sambil menggeser seluruh siswa lain secara proporsional agar peringkat tetap adil'>
											Katrol Adil ke KKM (1-Klik)
										</button>
									)}
									<button
										type='button'
										onClick={applyActualRangePreset}
										className='px-2.5 py-1 bg-white hover:bg-yellow-200 text-black border border-black rounded-lg text-[11px] font-black shadow-[1px_1px_0px_#000] cursor-pointer'>
										Gunakan Rentang Aktual
									</button>
								</div>
							</div>

							{convertConfig.useConversion ? (
								<div className='space-y-3.5'>
									<div className='grid grid-cols-2 gap-3'>
										{/* Card 1: Min Capaian (Nc Min) */}
										<div className='p-3 bg-gray-50 border-2 border-black rounded-xl space-y-1 relative'>
											<div className='flex items-center justify-between gap-1'>
												<label className='block text-[11px] font-black uppercase text-gray-700'>
													Min Capaian (Nc Min)
												</label>
												<CardInfoTooltip
													title='Min Capaian (Nc Min)'
													description='Nilai capaian mentah terendah siswa di kelas ini. Nilai siswa yang setara dengan batas ini akan otomatis dikonversi menjadi Target Min (KKM/75).'
													side='right'
												/>
											</div>
											<input
												type='number'
												value={convertConfig.ncMin}
												onChange={(e) => handleConvertConfigChange('ncMin', e.target.value)}
												onBlur={() => handleConvertConfigBlur('ncMin', actualStats.min)}
												onFocus={(e) => e.target.select()}
												className='w-full p-1.5 bg-white border-2 border-black rounded-lg text-xs font-black text-black focus:outline-none focus:bg-yellow-50'
											/>
											<span className='text-[10px] text-gray-500'>Batas bawah nilai aktual</span>
										</div>

										{/* Card 2: Max Capaian (Nc Max) */}
										<div className='p-3 bg-gray-50 border-2 border-black rounded-xl space-y-1 relative'>
											<div className='flex items-center justify-between gap-1'>
												<label className='block text-[11px] font-black uppercase text-gray-700'>
													Max Capaian (Nc Max)
												</label>
												<CardInfoTooltip
													title='Max Capaian (Nc Max)'
													description='Nilai capaian mentah tertinggi siswa di kelas ini. Siswa dengan nilai capaian ini akan memperoleh nilai Target Max (misal 95) di rapor.'
													side='right'
												/>
											</div>
											<input
												type='number'
												value={convertConfig.ncMax}
												onChange={(e) => handleConvertConfigChange('ncMax', e.target.value)}
												onBlur={() => handleConvertConfigBlur('ncMax', actualStats.max)}
												onFocus={(e) => e.target.select()}
												className='w-full p-1.5 bg-white border-2 border-black rounded-lg text-xs font-black text-black focus:outline-none focus:bg-yellow-50'
											/>
											<span className='text-[10px] text-gray-500'>Batas atas nilai aktual</span>
										</div>
									</div>

									<div className='grid grid-cols-2 gap-3'>
										{/* Card 3: Target Min (Nh Min / KKM) */}
										<div className='p-3 bg-emerald-50 border-2 border-black rounded-xl space-y-1 relative'>
											<div className='flex items-center justify-between gap-1'>
												<label className='block text-[11px] font-black uppercase text-emerald-950'>
													Target Min (Nh Min / KKM)
												</label>
												<div className='flex items-center gap-1.5 shrink-0'>
													{convertConfig.nhMin !== kkm && (
														<button
															type='button'
															onClick={() => setConvertConfig((prev) => ({ ...prev, nhMin: kkm }))}
															className='text-[10px] font-black text-emerald-800 underline hover:text-black cursor-pointer'
															title='Kembalikan ke nilai KKM'>
															Samakan KKM
														</button>
													)}
													<CardInfoTooltip
														title='Target Min (Nh Min / KKM)'
														description='Batas nilai ketuntasan minimal di rapor (KKM / KKTP). Nilai asli siswa pada batas Nc Min akan diangkat tepat ke angka ini (misal 75) agar tuntas.'
														side='right'
													/>
												</div>
											</div>
											<input
												type='number'
												value={convertConfig.nhMin}
												onChange={(e) => handleConvertConfigChange('nhMin', e.target.value)}
												onBlur={() => handleConvertConfigBlur('nhMin', kkm || 75)}
												onFocus={(e) => e.target.select()}
												className='w-full p-1.5 bg-white border-2 border-black rounded-lg text-xs font-black text-black focus:outline-none focus:bg-yellow-50'
											/>
											<span className='text-[10px] text-emerald-800 font-bold block'>
												Otomatis tersinkron KKM: <strong>{kkm}</strong> ({kkmSource})
											</span>
										</div>

										{/* Card 4: Target Max (Nh Max) */}
										<div className='p-3 bg-emerald-50 border-2 border-black rounded-xl space-y-1 relative'>
											<div className='flex items-center justify-between gap-1'>
												<label className='block text-[11px] font-black uppercase text-emerald-950'>
													Target Max (Nh Max)
												</label>
												<CardInfoTooltip
													title='Target Max (Nh Max)'
													description='Batas nilai tertinggi yang ingin diberikan di rapor (maks. 100, standar 95). Menjadi patokan nilai puncak capaian bagi siswa terbaik di kelas.'
													side='right'
												/>
											</div>
											<input
												type='number'
												value={convertConfig.nhMax}
												onChange={(e) => handleConvertConfigChange('nhMax', e.target.value)}
												onBlur={() => handleConvertConfigBlur('nhMax', 95)}
												onFocus={(e) => e.target.select()}
												className='w-full p-1.5 bg-white border-2 border-black rounded-lg text-xs font-black text-black focus:outline-none focus:bg-yellow-50'
											/>
											<span className='text-[10px] text-emerald-800 font-bold'>
												Nilai tertinggi rapor (maks. 100)
											</span>
										</div>
									</div>

									<div className='p-2.5 bg-blue-50 border border-blue-300 rounded-xl text-[11px] text-blue-900 font-medium leading-relaxed flex items-start gap-2'>
										<Info className='w-4 h-4 shrink-0 text-blue-700 mt-0.5' />
										<span>
											<strong>Formula Konversi:</strong>{' '}
											<code className='bg-white px-1.5 py-0.5 border border-blue-400 rounded text-[10px] font-mono'>
												Nh Min + ((Nilai - Nc Min) / (Nc Max - Nc Min)) × (Nh Max - Nh Min)
											</code>
										</span>
									</div>

									{Object.keys(customConverts).length > 0 && (
										<div className='flex items-center justify-between p-2.5 bg-amber-50 border-2 border-amber-400 rounded-xl text-xs font-bold text-amber-950'>
											<span>
												Terdapat <strong>{Object.keys(customConverts).length} siswa</strong> yang nilai konversinya diedit manual.
											</span>
											<button
												type='button'
												onClick={() => setCustomConverts({})}
												className='px-2.5 py-1 bg-white hover:bg-amber-100 text-black border border-black rounded-lg text-[10px] font-black cursor-pointer shadow-[1px_1px_0px_#000]'>
												Reset Semua ke Formula
											</button>
										</div>
									)}
								</div>
							) : (
								<div className='p-6 bg-gray-50 border-2 border-dashed border-gray-300 rounded-xl text-center space-y-2'>
									<p className='text-xs font-black text-black'>Fitur Konversi Sedang Nonaktif</p>
									<p className='text-[11px] text-gray-500 max-w-md mx-auto'>
										Nilai akhir yang digunakan untuk E-Rapor adalah nilai asli hasil kalkulasi rata-rata atau bobot tugas harian apa adanya.
									</p>
									<button
										type='button'
										onClick={() => {
											setConvertConfig((prev) => ({
												...prev,
												useConversion: true,
												ncMin: actualStats.min,
												ncMax: actualStats.max,
												nhMin: kkm || 75,
												nhMax: 95,
											}));
										}}
										className='px-3 py-1.5 bg-yellow-300 hover:bg-yellow-400 text-black font-black text-xs border-2 border-black rounded-xl shadow-[2px_2px_0px_#000] cursor-pointer'>
										Aktifkan Konversi Nilai
									</button>
								</div>
							)}
						</div>
					</div>

					{/* Tabel Rekapitulasi & Hasil Nilai */}
					{kelasList.length === 0 ? (
						<div className='p-12 bg-white border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] text-center space-y-2'>
							<Users className='w-10 h-10 mx-auto text-gray-400' />
							<h3 className='text-base font-black text-black'>Belum Ada Penugasan Kelas Ajar</h3>
							<p className='text-xs text-gray-500 max-w-md mx-auto'>
								Akun Anda belum terhubung dengan rombel jadwal KBM mana pun.
							</p>
						</div>
					) : mapelList.length === 0 ? (
						<div className='p-12 bg-white border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] text-center space-y-2'>
							<AlertCircle className='w-10 h-10 mx-auto text-amber-500' />
							<h3 className='text-base font-black text-black'>Tidak Ada Mata Pelajaran Diampu</h3>
							<p className='text-xs text-gray-500 max-w-md mx-auto'>
								Anda tidak memiliki mata pelajaran yang diajar pada kelas yang dipilih.
							</p>
						</div>
					) : (
						(() => {
						const hasTaskSubRow = showTaskDetails && (assignments.all?.length || 0) > 0;
						const categoryColCount = hasTaskSubRow
							? REKAP_CATEGORY_COLUMNS.reduce((acc, cat) => {
									const len = (assignments[cat.key] || []).length;
									return acc + (len > 0 ? len + 1 : 1);
							  }, 0)
							: REKAP_CATEGORY_COLUMNS.length;
						const totalTableCols = 2 + categoryColCount + 3 + 1 + 1;

						const diffCount = studentGrades.filter((s) => {
							const isSavedInRapor = s.rapor_nilai_kuantitatif !== null && s.rapor_nilai_kuantitatif !== undefined;
							if (!isSavedInRapor) return false;
							const baseVal = convertConfig.useConversion ? s.finalConvert : s.finalOrig;
							const finalToUse =
								customConverts[s.siswa_id] !== undefined && customConverts[s.siswa_id] !== ''
									? Number(customConverts[s.siswa_id])
									: baseVal;
							return Math.round(s.rapor_nilai_kuantitatif) !== Math.round(finalToUse);
						}).length;

						return (
							<div className='bg-white border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] overflow-hidden'>
								{/* Toolbar Tabel & Aksi Terapkan Nilai */}
								<div className='px-4 py-3 bg-gray-50 border-b-2 border-black flex flex-col lg:flex-row lg:items-center justify-between gap-3'>
									<div className='flex flex-wrap items-center gap-2 text-xs font-black text-black'>
										<ListChecks className='w-4 h-4 text-[#00A693]' />
										<span>Rekap Nilai Siswa ({filteredStudents.length} siswa)</span>
										<span className='px-2 py-0.5 bg-emerald-50 border border-emerald-400 text-emerald-900 rounded-md text-[10px] font-black'>
											{savedRaporCount}/{studentGrades.length} Tersimpan
										</span>
										{diffCount > 0 && (
											<button
												type='button'
												onClick={() => setDismissedDiffNote((prev) => !prev)}
												className='px-2 py-0.5 bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-900 rounded-md text-[10px] font-black cursor-pointer transition-colors'
												title={
													dismissedDiffNote
														? 'Klik untuk menampilkan catatan penjelasan'
														: 'Klik untuk menyembunyikan catatan penjelasan'
												}>
												{diffCount} Berbeda dengan Rekap
											</button>
										)}
										{hasTaskSubRow && (
											<span className='px-2 py-0.5 bg-white border border-black rounded-md text-[10px] font-bold text-gray-700'>
												{countMissingAsZero
													? '0* = belum dinilai (dihitung 0 pada pembagi)'
													: '- = belum dinilai (tidak masuk pembagi)'}
											</span>
										)}
									</div>
									<div className='flex flex-wrap items-center gap-2'>
										<button
											type='button'
											data-testid='toggle-task-details-btn'
											onClick={() => setShowTaskDetails((prev) => !prev)}
											disabled={(assignments.all?.length || 0) === 0}
											className={`inline-flex items-center gap-1.5 px-3 py-1.5 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all ${
												showTaskDetails
													? 'bg-[#BAE6FD] hover:bg-sky-300 text-black'
													: 'bg-white hover:bg-gray-100 text-black'
											}`}
											title='Tampilkan atau sembunyikan nilai satuan per tugas di bawah judul Formatif, Sumatif, dan SAS'>
											{showTaskDetails ? <EyeOff className='w-3.5 h-3.5' /> : <Eye className='w-3.5 h-3.5' />}
											<span>
												{showTaskDetails
													? `Sembunyikan Tugas (${assignments.all?.length || 0})`
													: `Lihat Semua Tugas (${assignments.all?.length || 0})`}
											</span>
										</button>

										<button
											type='button'
											onClick={handleDownloadExcel}
											disabled={loading || students.length === 0}
											className='inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#A3E635] hover:bg-[#86efac] text-black font-black text-xs rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_#000] hover:translate-x-[0.5px] hover:translate-y-[0.5px] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer'
											title='Unduh rekap nilai ke format Excel'>
											<Download className='w-3.5 h-3.5 text-black' />
											<span>Download Excel</span>
										</button>

										{!isReadOnlyKepsek && (
											<button
												type='button'
												data-testid='clear-all-rapor-btn'
												onClick={() => handleClearRaporGrades(null)}
												disabled={isBusy || loading || savedRaporCount === 0 || isWriteLocked}
												className='inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-200 text-rose-900 font-black text-xs rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_#000] hover:translate-x-[0.5px] hover:translate-y-[0.5px] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer'
												title={
													isWriteLocked
														? `Rombel dikunci oleh ${lockStatus.lockedByName || 'Wali Kelas/Kurikulum'}`
														: savedRaporCount === 0
														? 'Belum ada nilai yang tersimpan di rapor untuk dibersihkan'
														: `Hapus ${savedRaporCount} nilai yang sudah masuk ke rapor`
												}>
												{clearingRapor ? <Loader2 className='w-3.5 h-3.5 animate-spin' /> : <Trash2 className='w-3.5 h-3.5 text-rose-700' />}
												<span>
													{clearingRapor
														? 'Membersihkan...'
														: `Bersihkan${savedRaporCount > 0 ? ` (${savedRaporCount})` : ''}`}
												</span>
											</button>
										)}

										<button
											type='button'
											onClick={handleApplyToKuantitatif}
											disabled={isBusy || loading || students.length === 0 || isWriteLocked}
											className='inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-yellow-300 hover:bg-yellow-400 text-black font-black text-xs rounded-xl border-2 border-black shadow-[2.5px_2.5px_0px_0px_#000] hover:translate-x-[0.5px] hover:translate-y-[0.5px] disabled:opacity-60 disabled:cursor-not-allowed transition-all cursor-pointer'
											title={
												isReadOnlyKepsek
													? 'Mode Supervisi Kepala Sekolah (Hanya Baca)'
													: isWriteLocked
													? `Rombel dikunci oleh ${lockStatus.lockedByName || 'Wali Kelas/Kurikulum'}`
													: 'Simpan hasil rekap/konversi ke modul Nilai Kuantitatif Rapor'
											}>
											{isWriteLocked ? <Lock className='w-3.5 h-3.5' /> : saving ? <Loader2 className='w-3.5 h-3.5 animate-spin' /> : <Save className='w-3.5 h-3.5' />}
											<span>
												{isReadOnlyKepsek
													? 'Mode Supervisi'
													: isWriteLocked
													? 'Rombel Terkunci'
													: saving
													? 'Menerapkan...'
													: 'Terapkan ke Nilai Rapor'}
											</span>
										</button>
									</div>
								</div>

								{diffCount > 0 && !dismissedDiffNote && (
									<div
										role='status'
										className='px-4 py-2.5 bg-amber-50 border-b-2 border-black flex items-start justify-between gap-3 text-[11px] text-amber-950 leading-relaxed'>
										<div className='flex items-start gap-2'>
											<Info className='w-4 h-4 shrink-0 text-amber-700 mt-0.5' />
											<p>
												<strong className='font-black'>Catatan:</strong> Ada{' '}
												<strong>{diffCount} siswa</strong> yang nilai{' '}
												<strong>Tersimpan</strong>-nya berbeda dengan hitungan{' '}
												<strong>Nilai Rapor</strong> (bisa karena diubah langsung di menu{' '}
												<em>Nilai Kuantitatif</em>, atau ada pembaruan nilai/konversi di rekap).{' '}
												<strong>Biarkan saja</strong> jika nilai Tersimpan memang yang dipakai di
												rapor, atau klik <strong>Terapkan ke Nilai Rapor</strong> untuk menimpanya
												dengan hitungan terbaru.
											</p>
										</div>
										<button
											type='button'
											onClick={() => setDismissedDiffNote(true)}
											className='p-1 rounded-lg hover:bg-amber-200/80 text-amber-900 transition-colors cursor-pointer shrink-0'
											title='Tutup catatan ini'
											aria-label='Tutup catatan perbedaan nilai'>
											<X className='w-3.5 h-3.5' />
										</button>
									</div>
								)}

								<div className='overflow-x-auto'>
									<table
										data-testid='rekap-nilai-table'
										className={`w-full text-left border-collapse ${hasTaskSubRow ? 'min-w-[1050px]' : 'min-w-[850px]'}`}>
										<thead>
											<tr className='bg-yellow-300 border-b-2 border-black text-xs font-black uppercase text-black'>
												<th
													rowSpan={hasTaskSubRow ? 2 : 1}
													className={`p-3.5 w-12 min-w-[48px] text-center border-r-2 border-black ${
														hasTaskSubRow ? 'md:sticky md:left-0 md:z-20 bg-yellow-300' : ''
													}`}>
													No
												</th>
												<th
													rowSpan={hasTaskSubRow ? 2 : 1}
													className={`p-3.5 w-44 min-w-[176px] border-r-2 border-black ${
														hasTaskSubRow ? 'md:sticky md:left-12 md:z-20 bg-yellow-300' : ''
													}`}>
													Nama Siswa
												</th>
												{REKAP_CATEGORY_COLUMNS.map((cat) => {
													const catTasks = assignments[cat.key] || [];
													const isExpandedGroup = hasTaskSubRow && catTasks.length > 0;
													return (
														<th
															key={cat.key}
															colSpan={isExpandedGroup ? catTasks.length + 1 : 1}
															rowSpan={hasTaskSubRow && !isExpandedGroup ? 2 : 1}
															className={`p-3 text-center border-r-2 border-black ${cat.thClass}`}>
															{cat.title}
															<span className='block text-[10px] font-normal normal-case text-gray-700'>
																{calcMethod === 'persentase' ? `${bobot[cat.bobotKey]}%` : 'Rata-rata'}
																{isExpandedGroup ? ` • ${catTasks.length} tugas` : ''}
															</span>
														</th>
													);
												})}
												<th
													rowSpan={hasTaskSubRow ? 2 : 1}
													className='p-3 w-16 text-center border-r-2 border-black'
													title='Total Poin Karakter Positif'>
													Pt (+)
												</th>
												<th
													rowSpan={hasTaskSubRow ? 2 : 1}
													className='p-3 w-16 text-center border-r-2 border-black'
													title='Total Poin Karakter Negatif'>
													Pt (-)
												</th>
												<th
													rowSpan={hasTaskSubRow ? 2 : 1}
													className='p-3 text-center border-r-2 border-black bg-amber-200'>
													Nilai Akhir (Asli)
												</th>
												<th
													rowSpan={hasTaskSubRow ? 2 : 1}
													className={`p-3 text-center border-r-2 border-black ${
														convertConfig.useConversion ? 'bg-emerald-300' : 'bg-sky-200'
													}`}>
													<div>{convertConfig.useConversion ? 'Nilai Konversi' : 'Nilai Rapor'}</div>
													<span className='block text-[9px] font-normal normal-case text-black/80'>
														{convertConfig.useConversion ? '(Dapat diedit manual)' : '(Otomatis / Edit Manual)'}
													</span>
												</th>
												<th rowSpan={hasTaskSubRow ? 2 : 1} className='p-3 text-center'>
													Status Rapor Kuantitatif
												</th>
											</tr>

											{hasTaskSubRow && (
												<tr className='border-b-2 border-black text-[11px] font-black text-black'>
													{REKAP_CATEGORY_COLUMNS.map((cat) => {
														const catTasks = assignments[cat.key] || [];
														if (catTasks.length === 0) return null;
														return [
															...catTasks.map((t, tIdx) => (
																<th
																	key={t.id || `${cat.key}-${tIdx}`}
																	title={`${t.title || 'Tugas'}${t.date ? ` (${t.date})` : ''}`}
																	className={`px-2 py-2 text-center border-r border-black/40 min-w-[78px] max-w-[125px] ${cat.subThClass}`}>
																	<div className='line-clamp-2 leading-tight font-extrabold'>
																		{t.title || `Tugas ${tIdx + 1}`}
																	</div>
																	{t.date && (
																		<span className='block text-[9px] font-medium text-gray-600 mt-0.5'>
																			{t.date}
																		</span>
																	)}
																</th>
															)),
															<th
																key={`${cat.key}-avg`}
																className={`px-2.5 py-2 text-center border-r-2 border-black min-w-[68px] uppercase text-[10px] ${cat.subAvgThClass}`}>
																Rata-rata
															</th>,
														];
													})}
												</tr>
											)}
										</thead>
										<tbody className='divide-y divide-black/20 text-xs font-medium'>
											{filteredStudents.length === 0 ? (
												<tr>
													<td
														colSpan={totalTableCols}
														className='p-8 text-center text-gray-500 font-bold'>
														Tidak ada data siswa yang cocok dengan pencarian.
													</td>
												</tr>
											) : (
												filteredStudents.map((s, idx) => {
													const baseVal = convertConfig.useConversion ? s.finalConvert : s.finalOrig;
													const hasCustomVal =
														customConverts[s.siswa_id] !== undefined && customConverts[s.siswa_id] !== '';
													const convertedVal = hasCustomVal
														? Number(customConverts[s.siswa_id])
														: baseVal;
													const finalToUse = convertedVal;
													const isSavedInRapor = s.rapor_nilai_kuantitatif !== null && s.rapor_nilai_kuantitatif !== undefined;
													const isDiffFromSaved = isSavedInRapor && Math.round(s.rapor_nilai_kuantitatif) !== Math.round(finalToUse);
													const isManualEdited = customConverts[s.siswa_id] !== undefined;
													const manualDelta = hasCustomVal ? Math.round(Number(customConverts[s.siswa_id])) - Math.round(baseVal) : 0;
													const overtakenStudent = rankInversionMap.get(s.siswa_id);

													return (
														<tr key={s.siswa_id} className='group hover:bg-yellow-50/40 transition-colors'>
															<td
																className={`p-3 text-center font-black border-r-2 border-black/30 ${
																	hasTaskSubRow ? 'md:sticky md:left-0 md:z-10 bg-white group-hover:bg-yellow-50' : ''
																}`}>
																{idx + 1}
															</td>
															<td
																className={`p-3 font-black text-black border-r-2 border-black/30 ${
																	hasTaskSubRow ? 'md:sticky md:left-12 md:z-10 bg-white group-hover:bg-yellow-50' : ''
																}`}>
																<div>{s.nama_lengkap}</div>
																<div className='text-[10px] font-mono text-gray-500'>
																	{s.nis || s.nisn || '-'}
																</div>
															</td>
															{REKAP_CATEGORY_COLUMNS.map((cat) => {
																const catTasks = assignments[cat.key] || [];
																const avgVal = s[cat.key];
																const avgNode = (
																	<td
																		key={`${cat.key}-avg-${s.siswa_id}`}
																		className={`p-3 text-center border-r-2 border-black/30 ${
																			hasTaskSubRow && catTasks.length > 0 ? `font-black ${cat.avgTdClass}` : `font-bold ${cat.tdClass}`
																		}`}>
																		{avgVal !== null && avgVal !== undefined ? (
																			avgVal.toFixed(1)
																		) : (
																			<span className='text-gray-400'>-</span>
																		)}
																	</td>
																);

																if (!hasTaskSubRow || catTasks.length === 0) {
																	return avgNode;
																}

																return [
																	...catTasks.map((t, tIdx) => {
																		const rawScore = taskScoreLookup.get(String(t.id))?.get(String(s.siswa_id));
																		const hasScore = rawScore !== undefined && rawScore !== null;
																		return (
																			<td
																				key={`${t.id || `${cat.key}-${tIdx}`}-${s.siswa_id}`}
																				className={`px-2 py-2.5 text-center border-r border-black/20 ${cat.tdClass}`}>
																				{hasScore ? (
																					<span className={rawScore < kkm ? 'font-black text-rose-700' : 'font-bold text-black'}>
																						{rawScore}
																					</span>
																				) : countMissingAsZero ? (
																					<span
																						className='inline-block px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black'
																						title='Belum dinilai — otomatis dihitung 0 pada pembagi kategori'>
																						0*
																					</span>
																				) : (
																					<span
																						className='text-gray-400 font-bold'
																						title='Belum dinilai — mode preview (tidak masuk pembagi)'>
																						-
																					</span>
																				)}
																			</td>
																		);
																	}),
																	avgNode,
																];
															})}
														<td className='p-3 text-center border-r-2 border-black/30'>
															{s.poinPositif > 0 ? (
																<span className='inline-block px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-400 rounded font-black text-[10px]'>
																	+{s.poinPositif}
																</span>
															) : (
																<span className='text-gray-400 font-bold'>-</span>
															)}
														</td>
														<td className='p-3 text-center border-r-2 border-black/30'>
															{s.poinNegatif > 0 ? (
																<span className='inline-block px-1.5 py-0.5 bg-rose-100 text-rose-800 border border-rose-400 rounded font-black text-[10px]'>
																	-{s.poinNegatif}
																</span>
															) : (
																<span className='text-gray-400 font-bold'>-</span>
															)}
														</td>
														<td className='p-3 text-center font-black border-r-2 border-black/30 bg-amber-50/40'>
															<span
																className={`inline-block px-2.5 py-1 rounded-lg border border-black shadow-[1px_1px_0px_#000] text-xs font-black ${
																	s.finalOrig >= kkm
																		? 'bg-white text-black'
																		: 'bg-rose-100 text-rose-900 border-rose-900'
																}`}>
																{s.finalOrig.toFixed(1)}
															</span>
														</td>
														<td className='p-2 text-center font-black border-r-2 border-black/30 bg-emerald-50/40'>
															<div className='flex flex-col items-center justify-center gap-1'>
																<div className='flex items-center justify-center gap-1'>
																	<input
																		type='number'
																		min='0'
																		max='100'
																		step='1'
																		value={
																			customConverts[s.siswa_id] !== undefined
																				? customConverts[s.siswa_id]
																				: Math.round(baseVal)
																		}
																		onChange={(e) => {
																			let raw = e.target.value;
																			if (raw.length > 1 && raw.startsWith('0') && !raw.startsWith('0.')) {
																				raw = raw.replace(/^0+/, '');
																			}
																			const val = raw === '' ? '' : clampScore(parseFloat(raw), 0, 100);
																			setCustomConverts((prev) => ({
																				...prev,
																				[s.siswa_id]: raw === '' || isNaN(val) ? '' : val,
																			}));
																		}}
																		onFocus={(e) => e.target.select()}
																		className={`w-16 px-1.5 py-1 text-center font-black text-xs rounded-lg border-2 border-black shadow-[1.5px_1.5px_0px_#000] focus:outline-none focus:bg-yellow-100 ${
																			isManualEdited
																				? 'bg-amber-100 text-amber-950 border-amber-600 ring-2 ring-amber-400'
																				: convertedVal >= kkm
																				? 'bg-emerald-100 text-emerald-950'
																				: 'bg-rose-100 text-rose-950'
																		}`}
																		title={
																			isManualEdited
																				? 'Nilai ini telah diedit manual (Klik ↺ untuk reset ke nilai otomatis)'
																				: 'Ketik langsung angka untuk mengedit nilai siswa ini'
																		}
																	/>
																	{isManualEdited && (
																		<button
																			type='button'
																			onClick={() => {
																				setCustomConverts((prev) => {
																					const copy = { ...prev };
																					delete copy[s.siswa_id];
																					return copy;
																				});
																			}}
																			className='w-5 h-5 flex items-center justify-center text-[10px] font-black text-rose-700 bg-white hover:bg-rose-100 border border-black rounded shadow-[0.5px_0.5px_0px_#000] cursor-pointer shrink-0'
																			title='Kembalikan ke nilai otomatis'>
																			↺
																		</button>
																	)}
																</div>
																{isManualEdited && manualDelta !== 0 && (
																	<span
																		className={`px-1.5 py-0.5 rounded text-[9px] font-black border ${
																			manualDelta > 0
																				? 'bg-amber-100 text-amber-900 border-amber-400'
																				: 'bg-rose-100 text-rose-900 border-rose-400'
																		}`}>
																		{manualDelta > 0 ? `+${manualDelta}` : manualDelta} Manual
																	</span>
																)}
																{overtakenStudent && (
																	<span
																		className='inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-black bg-rose-100 text-rose-900 border border-rose-500'
																		title={`Nilai manual ini melampaui ${overtakenStudent.nama_lengkap} (nilai asli ${overtakenStudent.finalOrig.toFixed(1)})`}>
																		<AlertTriangle className='w-2.5 h-2.5 shrink-0' />
																		<span>Salip peringkat</span>
																	</span>
																)}
															</div>
														</td>
														<td className='p-3 text-center'>
															{isSavedInRapor ? (
																<div className='flex flex-col items-center justify-center gap-0.5'>
																	<div className='inline-flex items-center gap-1'>
																		<span className='inline-flex items-center gap-1 px-2.5 py-0.5 bg-emerald-100 text-emerald-900 border border-emerald-400 rounded-lg text-[10px] font-black'>
																			<CheckCircle2 className='w-3 h-3 text-emerald-600' />
																			<span>Tersimpan: {s.rapor_nilai_kuantitatif}</span>
																		</span>
																		{!isWriteLocked && (
																			<>
																				<button
																					type='button'
																					data-testid={`edit-rapor-row-${s.siswa_id}`}
																					onClick={() => handleOpenEditRaporModal(s, finalToUse)}
																					disabled={isBusy}
																					className='p-1 rounded-lg bg-amber-50 hover:bg-amber-200 text-amber-800 border border-amber-400 hover:border-black transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
																					title={`Edit langsung nilai rapor tersimpan untuk ${s.nama_lengkap}`}
																					aria-label={`Edit nilai rapor ${s.nama_lengkap}`}>
																					<Pencil className='w-3 h-3' />
																				</button>
																				<button
																					type='button'
																					data-testid={`delete-rapor-row-${s.siswa_id}`}
																					onClick={() => handleClearRaporGrades(s)}
																					disabled={isBusy}
																					className='p-1 rounded-lg bg-rose-50 hover:bg-rose-200 text-rose-700 border border-rose-400 hover:border-black transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
																					title={`Hapus nilai rapor tersimpan untuk ${s.nama_lengkap}`}
																					aria-label={`Hapus nilai rapor ${s.nama_lengkap}`}>
																					{deletingStudentId === s.siswa_id ? (
																						<Loader2 className='w-3 h-3 animate-spin' />
																					) : (
																						<Trash2 className='w-3 h-3' />
																					)}
																				</button>
																			</>
																		)}
																	</div>
																	{isDiffFromSaved && (
																		<span
																			className='text-[9px] text-amber-700 font-bold cursor-help'
																			title={`Nilai tersimpan di Rapor (${s.rapor_nilai_kuantitatif}) berbeda dengan hitungan Rekap saat ini (${Math.round(finalToUse)}). Abaikan jika memang diubah langsung di menu Nilai Kuantitatif, atau klik 'Terapkan ke Nilai Rapor' untuk menyamakan.`}>
																			(Beda dgn hitungan rekap)
																		</span>
																	)}
																</div>
															) : (
																<span className='inline-block px-2 py-0.5 bg-gray-100 text-gray-500 border border-dashed border-gray-300 rounded text-[10px] font-bold'>
																	Belum Tersimpan
																</span>
															)}
														</td>
													</tr>
												);
											})
										)}
									</tbody>
								</table>
							</div>
						</div>
						);
						})()
					)}
				</>
			)}

			{/* Modal Edit Langsung Nilai Tersimpan di Rapor (Per Siswa) */}
			{editingStudent && (() => {
				const currentKelas = kelasList.find((k) => k.id === selectedKelasId);
				const currentMapel = mapelList.find((m) => m.id === selectedMapelId);
				const namaKelas = currentKelas?.kelas || currentKelas?.nama_kelas || '-';
				const namaMapel = currentMapel?.mapel || '-';
				const parsedVal = Number(editRaporValue);
				const isValidInput = editRaporValue !== '' && Number.isFinite(parsedVal);
				const isTuntas = isValidInput && parsedVal >= kkm;

				return (
					<div
						className='fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4'
						data-testid='edit-rapor-modal'
						role='dialog'
						aria-modal='true'
						aria-labelledby='edit-rapor-modal-title'
						onKeyDown={(e) => {
							if (e.key === 'Escape') handleCloseEditRaporModal();
						}}
						onClick={(e) => {
							if (e.target === e.currentTarget) handleCloseEditRaporModal();
						}}>
						<form
							onSubmit={handleSaveSingleRaporEdit}
							className='bg-white border-4 border-black rounded-2xl p-5 sm:p-6 w-full max-w-md shadow-[8px_8px_0px_0px_#000] space-y-4'>
							<div className='flex items-start justify-between gap-3 border-b-2 border-black pb-3'>
								<div>
									<h3
										id='edit-rapor-modal-title'
										className='text-sm sm:text-base font-black text-black flex items-center gap-2'>
										<Pencil className='w-4 h-4 text-amber-600 shrink-0' />
										<span>Edit Langsung Nilai Tersimpan di Rapor</span>
									</h3>
									<p className='text-[11px] font-bold text-gray-600 mt-0.5'>
										{namaMapel} • Kelas {namaKelas}
									</p>
								</div>
								<button
									type='button'
									onClick={handleCloseEditRaporModal}
									disabled={savingSingleEdit}
									className='p-1 rounded-lg hover:bg-rose-100 text-black hover:text-rose-700 transition-colors cursor-pointer disabled:opacity-50'
									aria-label='Tutup modal edit nilai rapor'>
									<X className='w-4 h-4' />
								</button>
							</div>

							<div className='p-3 bg-yellow-50 border-2 border-black rounded-xl text-xs space-y-1'>
								<div className='font-black text-black text-sm'>{editingStudent.nama_lengkap}</div>
								<div className='text-[11px] font-mono text-gray-600'>
									NIS/NISN: {editingStudent.nis || editingStudent.nisn || '-'}
								</div>
								<div className='pt-1.5 mt-1.5 border-t border-black/15 flex flex-wrap items-center gap-2 text-[11px] font-bold'>
									<span className='px-2 py-0.5 bg-emerald-100 text-emerald-900 border border-emerald-400 rounded-md'>
										Tersimpan: <strong>{editingStudent.savedVal}</strong>
									</span>
									{editingStudent.rekapVal !== null && (
										<span className='px-2 py-0.5 bg-sky-100 text-sky-900 border border-sky-400 rounded-md'>
											Hitungan Rekap: <strong>{editingStudent.rekapVal}</strong>
										</span>
									)}
									<span className='px-2 py-0.5 bg-white text-gray-800 border border-black/30 rounded-md'>
										KKM: <strong>{kkm}</strong>
									</span>
								</div>
							</div>

							<div className='space-y-2'>
								<div className='flex items-center justify-between gap-2'>
									<label
										htmlFor='edit-rapor-single-input'
										className='block text-xs font-black uppercase text-gray-800'>
										Nilai Akhir Rapor (0–100)
									</label>
									{editingStudent.rekapVal !== null &&
										Number(editRaporValue) !== editingStudent.rekapVal && (
											<button
												type='button'
												onClick={() => setEditRaporValue(String(editingStudent.rekapVal))}
												className='text-[11px] font-black text-sky-800 bg-sky-100 hover:bg-sky-200 px-2 py-0.5 rounded-lg border border-sky-500 cursor-pointer transition-colors'>
												Samakan ke Rekap ({editingStudent.rekapVal})
											</button>
										)}
								</div>
								<input
									id='edit-rapor-single-input'
									data-testid='edit-rapor-input'
									type='number'
									min='0'
									max='100'
									step='1'
									autoFocus
									value={editRaporValue}
									disabled={savingSingleEdit}
									onChange={(e) => handleEditRaporInputChange(e.target.value)}
									onFocus={(e) => e.target.select()}
									className={`w-full px-3 py-2.5 text-center text-lg font-black rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_#000] focus:outline-none ${
										!isValidInput
											? 'bg-white text-gray-400'
											: isTuntas
											? 'bg-emerald-50 text-emerald-950 focus:bg-emerald-100'
											: 'bg-rose-50 text-rose-950 focus:bg-rose-100'
									}`}
								/>
								<div className='flex items-center justify-between text-[11px] font-bold'>
									{isValidInput ? (
										<span className={isTuntas ? 'text-emerald-700' : 'text-rose-700'}>
											{isTuntas
												? `✓ Tuntas (≥ KKM ${kkm})`
												: `⚠ Belum Tuntas (< KKM ${kkm})`}
										</span>
									) : (
										<span className='text-rose-600'>Masukkan angka 0–100</span>
									)}
								</div>
								<p className='text-[11px] text-gray-500 font-medium leading-relaxed'>
									Hanya memperbarui nilai rapor siswa ini di modul <strong>Nilai Kuantitatif</strong> tanpa menimpa nilai siswa lainnya.
								</p>
							</div>

							<div className='flex items-center justify-end gap-2 pt-2 border-t-2 border-black/15'>
								<button
									type='button'
									onClick={handleCloseEditRaporModal}
									disabled={savingSingleEdit}
									className='px-4 py-2 bg-gray-100 hover:bg-gray-200 text-black font-black text-xs rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_#000] cursor-pointer disabled:opacity-50'>
									Batal
								</button>
								<button
									type='submit'
									data-testid='edit-rapor-save-btn'
									disabled={savingSingleEdit || !isValidInput}
									className='inline-flex items-center gap-1.5 px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black font-black text-xs rounded-xl border-2 border-black shadow-[2.5px_2.5px_0px_0px_#000] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'>
									{savingSingleEdit ? (
										<Loader2 className='w-3.5 h-3.5 animate-spin' />
									) : (
										<Save className='w-3.5 h-3.5' />
									)}
									<span>{savingSingleEdit ? 'Menyimpan...' : 'Simpan Nilai Rapor'}</span>
								</button>
							</div>
						</form>
					</div>
				);
			})()}
		</div>
	);
}
