'use client';

import { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Loader from '@/app/components/loading';
import Swal from 'sweetalert2';
import { swalProcess, swalSuccess, swalError } from '@/lib/swal';
import * as XLSX from 'xlsx-js-style';
import {
	ArrowLeft,
	Search,
	UserPlus,
	Download,
	Edit3,
	MessageCircle,
	RefreshCw,
	SlidersHorizontal,
	Eye,
	CalendarCheck2,
	ArrowUpDown,
	FileSpreadsheet,
	Layers,
	Table2,
	Save,
	RotateCcw,
} from 'lucide-react';
import ModalEditBiodataSiswa from '@/app/components/ModalEditBiodataSiswa';
import ModalMassalDiterimaSiswa from '@/app/components/ModalMassalDiterimaSiswa';
import ModalImportBiodataSiswa from '@/app/components/ModalImportBiodataSiswa';
import ModalMassalBiodataSeragam from '@/app/components/ModalMassalBiodataSeragam';
import {
	BIODATA_FIELD_MAP,
	buildBiodataTemplateWorkbook,
	finalizeBiodataWorkbookBytes,
	getStudentFieldDisplayValue,
	normalizeFieldCellValue,
	parseClipboardGrid,
	triggerXlsxDownload,
} from '@/lib/siswaBiodataBulkUtils';

const getPhone = (s) => s?.no_hp || s?.telepon_siswa || '';
const getWaliName = (s) => s?.nama_wali || s?.wali_siswa || '';
const sortSiswaByAbsenAndName = (list = []) =>
	[...list].sort((a, b) => {
		const absA = a?.nomor_absen ?? Number.POSITIVE_INFINITY;
		const absB = b?.nomor_absen ?? Number.POSITIVE_INFINITY;
		if (absA !== absB) return absA - absB;
		return String(a?.nama_lengkap || '').localeCompare(String(b?.nama_lengkap || ''), 'id');
	});

function WaliKelasBiodataContent() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const requestedKelasId = searchParams.get('id_kelas') || '';

	const [dataHub, setDataHub] = useState(null);
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);

	// Filter states
	const [searchQuery, setSearchQuery] = useState('');
	const [filterStatus, setFilterStatus] = useState('Aktif');
	const [filterGender, setFilterGender] = useState('all');
	const [viewMode, setViewMode] = useState('semua'); // 'semua' | 'identitas' | 'alamat' | 'ortu'

	// Modal CRUD states
	const [isModalOpen, setIsModalOpen] = useState(false);
	const [isCreateMode, setIsCreateMode] = useState(false);
	const [selectedSiswa, setSelectedSiswa] = useState(null);
	const [isMassalDiterimaOpen, setIsMassalDiterimaOpen] = useState(false);
	const [isImportModalOpen, setIsImportModalOpen] = useState(false);
	const [isMassalSeragamOpen, setIsMassalSeragamOpen] = useState(false);

	// Multi-select & Mode Edit Cepat (Spreadsheet)
	const [selectedIds, setSelectedIds] = useState(() => new Set());
	const [isSpreadsheetMode, setIsSpreadsheetMode] = useState(false);
	const [dirtyEdits, setDirtyEdits] = useState({}); // { [siswaId]: { [fieldKey]: rawInputString } }
	const [savingSpreadsheet, setSavingSpreadsheet] = useState(false);

	const fetchHubData = useCallback(
		async ({ silent = false } = {}) => {
			try {
				setRefreshing(true);
				const params = new URLSearchParams({
					scope: 'biodata',
					_t: String(Date.now()),
				});
				if (requestedKelasId) {
					params.set('id_kelas', requestedKelasId);
				}
				const url = `/api/wali-kelas/my-class?${params.toString()}`;
				const res = await fetch(url, {
					cache: 'no-store',
					headers: { 'Cache-Control': 'no-cache' },
				});
				if (!res.ok) {
					if (res.status === 401) {
						router.replace('/login');
						return false;
					}
					throw new Error('Gagal memuat data rombel wali kelas.');
				}
				const data = await res.json();
				setDataHub(data);
				return true;
			} catch (err) {
				console.error('Error load wali kelas data:', err);
				if (!silent) {
					Swal.fire({
						icon: 'error',
						title: 'Gagal Memuat Data',
						text: err.message || 'Terjadi kesalahan sistem',
					});
				}
				return false;
			} finally {
				setLoading(false);
				setRefreshing(false);
			}
		},
		[router, requestedKelasId]
	);

	useEffect(() => {
		fetchHubData();
	}, [fetchHubData]);

	const kelas = dataHub?.kelas;
	const isWaliKelas = Boolean(dataHub?.isWaliKelas);
	const isReadOnly = dataHub?.userRole === 'Kepala Sekolah';

	const allStudents = useMemo(() => {
		return dataHub?.allSiswa || dataHub?.siswaList || [];
	}, [dataHub]);

	const activeStudents = useMemo(() => {
		return allStudents.filter((s) => s.status === 'Aktif');
	}, [allStudents]);

	// Filtered students list
	const filteredSiswa = useMemo(() => {
		const q = searchQuery.toLowerCase().trim();
		return allStudents.filter((s) => {
			const matchSearch =
				!q ||
				(s.nama_lengkap || '').toLowerCase().includes(q) ||
				(s.nis && String(s.nis).toLowerCase().includes(q)) ||
				(s.nisn && String(s.nisn).toLowerCase().includes(q)) ||
				(s.nik && String(s.nik).toLowerCase().includes(q)) ||
				(s.nama_ayah && String(s.nama_ayah).toLowerCase().includes(q)) ||
				(s.nama_ibu && String(s.nama_ibu).toLowerCase().includes(q)) ||
				(s.alamat && String(s.alamat).toLowerCase().includes(q));

			const matchStatus = filterStatus === 'all' || s.status === filterStatus;
			const matchGender = filterGender === 'all' || s.jenis_kelamin === filterGender;

			return matchSearch && matchStatus && matchGender;
		});
	}, [allStudents, searchQuery, filterStatus, filterGender]);

	const showIdentitas = viewMode === 'semua' || viewMode === 'identitas';
	const showAlamat = viewMode === 'semua' || viewMode === 'alamat';
	const showOrtu = viewMode === 'semua' || viewMode === 'ortu';

	const spreadsheetFields = useMemo(() => {
		const keys = [
			'nomor_absen',
			'nama_lengkap',
			'nis',
			'nisn',
			'jenis_kelamin',
			'status',
			...(showIdentitas
				? [
						'nik',
						'tempat_lahir',
						'tanggal_lahir',
						'agama',
						'status_dalam_keluarga',
						'anak_ke',
						'jumlah_saudara',
						'sekolah_asal',
						'diterima_di_kelas',
						'diterima_pada_tanggal',
					]
				: []),
			...(showAlamat
				? ['alamat', 'rt', 'rw', 'dusun', 'kelurahan', 'kecamatan', 'kode_pos', 'jenis_tinggal']
				: []),
			...(showOrtu
				? [
						'no_hp',
						'nama_ayah',
						'pendidikan_ayah',
						'pekerjaan_ayah',
						'nama_ibu',
						'pendidikan_ibu',
						'pekerjaan_ibu',
						'alamat_orang_tua',
						'telepon_orang_tua',
						'nama_wali',
						'pendidikan_wali',
						'pekerjaan_wali',
						'alamat_wali',
						'telepon_wali',
					]
				: []),
		];
		return keys.map((k) => BIODATA_FIELD_MAP.get(k)).filter(Boolean);
	}, [showIdentitas, showAlamat, showOrtu]);

	const totalColumns = isSpreadsheetMode
		? 1 + spreadsheetFields.length
		: (isReadOnly ? 0 : 1) + 8 + (showIdentitas ? 9 : 0) + (showAlamat ? 7 : 0) + (showOrtu ? 14 : 0);

	const dirtyStudentCount = useMemo(() => Object.keys(dirtyEdits).length, [dirtyEdits]);

	const toggleSelectStudent = (id) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const toggleSelectAllFiltered = () => {
		if (filteredSiswa.length === 0) return;
		const allSelected = filteredSiswa.every((s) => selectedIds.has(s.id));
		if (allSelected) {
			setSelectedIds((prev) => {
				const next = new Set(prev);
				filteredSiswa.forEach((s) => next.delete(s.id));
				return next;
			});
		} else {
			setSelectedIds((prev) => {
				const next = new Set(prev);
				filteredSiswa.forEach((s) => next.add(s.id));
				return next;
			});
		}
	};

	const getCellDraftValue = (siswa, fieldKey) => {
		const edited = dirtyEdits[siswa.id];
		if (edited && Object.prototype.hasOwnProperty.call(edited, fieldKey)) {
			return edited[fieldKey];
		}
		return getStudentFieldDisplayValue(siswa, fieldKey);
	};

	const setCellDraftValue = (siswa, fieldKey, nextValue) => {
		const original = getStudentFieldDisplayValue(siswa, fieldKey);
		setDirtyEdits((prev) => {
			const currentRow = { ...(prev[siswa.id] || {}) };
			if (String(nextValue) === String(original)) {
				delete currentRow[fieldKey];
			} else {
				currentRow[fieldKey] = nextValue;
			}
			const next = { ...prev };
			if (Object.keys(currentRow).length === 0) {
				delete next[siswa.id];
			} else {
				next[siswa.id] = currentRow;
			}
			return next;
		});
	};

	const handleSpreadsheetPaste = (e, startRowIdx, startColIdx) => {
		const rawText = e.clipboardData?.getData('text');
		const grid = parseClipboardGrid(rawText);
		if (grid.length === 0) return;
		// Biarkan paste biasa jika hanya 1 sel tanpa tab/newline (mis. edit di dalam satu input)
		if (grid.length === 1 && grid[0].length <= 1) return;

		e.preventDefault();
		setDirtyEdits((prev) => {
			const next = { ...prev };
			for (let rOffset = 0; rOffset < grid.length; rOffset++) {
				const targetStudent = filteredSiswa[startRowIdx + rOffset];
				if (!targetStudent) break;
				const rowEdits = { ...(next[targetStudent.id] || {}) };

				for (let cOffset = 0; cOffset < grid[rOffset].length; cOffset++) {
					const targetField = spreadsheetFields[startColIdx + cOffset];
					if (!targetField) break;

					const rawCell = grid[rOffset][cOffset];
					const trimmed = String(rawCell ?? '').trim();
					let nextVal = trimmed;
					if (trimmed === '-') {
						nextVal = targetField.required ? getStudentFieldDisplayValue(targetStudent, targetField.key) : '';
					} else if (trimmed !== '') {
						const parsed = normalizeFieldCellValue(targetField.key, trimmed, { treatDashAsClear: false });
						if (!parsed.skip && parsed.value !== undefined && parsed.value !== null) {
							nextVal = String(parsed.value);
						}
					}

					const original = getStudentFieldDisplayValue(targetStudent, targetField.key);
					if (nextVal === original) {
						delete rowEdits[targetField.key];
					} else {
						rowEdits[targetField.key] = nextVal;
					}
				}

				if (Object.keys(rowEdits).length === 0) {
					delete next[targetStudent.id];
				} else {
					next[targetStudent.id] = rowEdits;
				}
			}
			return next;
		});
	};

	const handleSpreadsheetKeyDown = (e, rowIdx, colIdx) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			const nextEl = document.querySelector(`[data-ss-cell="${rowIdx + 1}-${colIdx}"]`);
			if (nextEl) nextEl.focus();
		}
	};

	const handleToggleSpreadsheetMode = async () => {
		if (isSpreadsheetMode && dirtyStudentCount > 0) {
			const res = await Swal.fire({
				title: 'Keluar dari Mode Edit Cepat?',
				text: `Masih ada ${dirtyStudentCount} siswa dengan perubahan belum disimpan. Perubahan akan dibatalkan jika keluar.`,
				icon: 'warning',
				showCancelButton: true,
				confirmButtonText: 'Keluar & Batalkan',
				cancelButtonText: 'Lanjut Edit',
				confirmButtonColor: '#E8451A',
			});
			if (!res.isConfirmed) return;
			setDirtyEdits({});
		}
		setIsSpreadsheetMode((v) => !v);
	};

	const handleSaveSpreadsheet = async () => {
		if (dirtyStudentCount === 0) return;

		const updates = [];
		for (const [studentId, changedFields] of Object.entries(dirtyEdits)) {
			const student = allStudents.find((s) => String(s.id) === String(studentId));
			if (!student) continue;
			const payloadFields = {};
			for (const [key, val] of Object.entries(changedFields)) {
				const def = BIODATA_FIELD_MAP.get(key);
				if (!def) continue;
				const trimmed = String(val ?? '').trim();
				if (trimmed === '') {
					if (def.required) {
						Swal.fire('Validasi', `Nama Lengkap untuk ${student.nama_lengkap} tidak boleh dikosongkan.`, 'warning');
						return;
					}
					payloadFields[key] = null;
				} else {
					const parsed = normalizeFieldCellValue(key, trimmed, { treatDashAsClear: false });
					if (parsed.skip) {
						Swal.fire('Format Tidak Valid', parsed.warning || `Periksa isian ${def.label} pada ${student.nama_lengkap}.`, 'warning');
						return;
					}
					payloadFields[key] = parsed.value;
				}
			}
			if (Object.keys(payloadFields).length > 0) {
				updates.push({ id: studentId, fields: payloadFields });
			}
		}

		if (updates.length === 0) {
			setDirtyEdits({});
			return;
		}

		try {
			setSavingSpreadsheet(true);
			swalProcess('Menyimpan Perubahan Massal...', `Memperbarui ${updates.length} siswa...`);
			const res = await fetch('/api/siswa', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'bulk_biodata',
					kelas_target: kelas?.nama_kelas || '',
					updates,
					creates: [],
				}),
			});
			const data = await res.json();
			if (!res.ok || data.success !== true) {
				throw new Error(data.error || 'Gagal menyimpan perubahan spreadsheet.');
			}

			if (Array.isArray(data.updated_rows) && data.updated_rows.length > 0) {
				const updatedMap = new Map(data.updated_rows.map((r) => [String(r.id), r]));
				setDataHub((prev) => {
					if (!prev) return prev;
					const currentAll = Array.isArray(prev.allSiswa) ? prev.allSiswa : prev.siswaList || [];
					const nextAll = sortSiswaByAbsenAndName(
						currentAll.map((s) => (updatedMap.has(String(s.id)) ? { ...s, ...updatedMap.get(String(s.id)) } : s))
					);
					return {
						...prev,
						allSiswa: nextAll,
						siswaList: nextAll.filter((s) => s.status === 'Aktif'),
					};
				});
			}

			setDirtyEdits({});
			await fetchHubData({ silent: true });
			swalSuccess('Tersimpan!', `${data.updated_count || updates.length} biodata siswa berhasil diperbarui sekaligus.`, 2000);
		} catch (err) {
			swalError('Gagal Menyimpan', err.message);
		} finally {
			setSavingSpreadsheet(false);
		}
	};

	const handleBulkDataSuccess = async (data) => {
		if (data) {
			const updatedMap = new Map((data.updated_rows || []).map((r) => [String(r.id), r]));
			const createdRows = Array.isArray(data.created_rows) ? data.created_rows : [];
			if (updatedMap.size > 0 || createdRows.length > 0) {
				setDataHub((prev) => {
					if (!prev) return prev;
					const currentAll = Array.isArray(prev.allSiswa) ? prev.allSiswa : prev.siswaList || [];
					const merged = currentAll.map((s) =>
						updatedMap.has(String(s.id)) ? { ...s, ...updatedMap.get(String(s.id)) } : s
					);
					const nextAll = sortSiswaByAbsenAndName([...merged, ...createdRows]);
					return {
						...prev,
						allSiswa: nextAll,
						siswaList: nextAll.filter((s) => s.status === 'Aktif'),
					};
				});
			}
		}
		setSelectedIds(new Set());
		await fetchHubData({ silent: true });
	};

	// Handler: Open Create Modal
	const handleOpenCreate = () => {
		if (isReadOnly) return;
		setSelectedSiswa(null);
		setIsCreateMode(true);
		setIsModalOpen(true);
	};

	// Handler: Open Edit Modal
	const handleOpenEdit = (siswa) => {
		if (isReadOnly) return;
		setSelectedSiswa(siswa);
		setIsCreateMode(false);
		setIsModalOpen(true);
	};

	// Handler: Submit Create / Edit / Status Update
	const handleSubmitBiodata = async (payload, isCreate, customSuccessMsg = '') => {
		try {
			swalProcess('Menyimpan Data...', 'Mohon tunggu, sedang menghubungi server...');
			const url = '/api/siswa';
			const method = isCreate ? 'POST' : 'PUT';

			const res = await fetch(url, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});

			const rawText = await res.text();
			let json = {};
			try {
				json = rawText ? JSON.parse(rawText) : {};
			} catch {
				json = {};
			}

			if (!res.ok || json.success !== true) {
				throw new Error(json.error || `Gagal menyimpan biodata siswa (HTTP ${res.status}).`);
			}

			const savedRow = json.data && typeof json.data === 'object' ? json.data : payload;
			if (savedRow) {
				setDataHub((prev) => {
					if (!prev) return prev;
					const currentAll = Array.isArray(prev.allSiswa)
						? prev.allSiswa
						: Array.isArray(prev.siswaList)
							? prev.siswaList
							: [];
					const targetKelasNama = prev.kelas?.nama_kelas || '';
					let nextAll;
					if (isCreate) {
						const exists = savedRow.id && currentAll.some((s) => String(s.id) === String(savedRow.id));
						nextAll = exists
							? currentAll.map((s) => (String(s.id) === String(savedRow.id) ? { ...s, ...savedRow } : s))
							: [...currentAll, savedRow];
					} else {
						nextAll = currentAll
							.map((s) => (String(s.id) === String(savedRow.id) ? { ...s, ...savedRow } : s))
							.filter((s) => !targetKelasNama || !s.kelas || s.kelas === targetKelasNama);
					}
					const sortedAll = sortSiswaByAbsenAndName(nextAll);
					return {
						...prev,
						allSiswa: sortedAll,
						siswaList: sortedAll.filter((s) => s.status === 'Aktif'),
					};
				});
			}

			setIsModalOpen(false);
			setSelectedSiswa(null);
			await fetchHubData({ silent: true });
			swalSuccess(
				'Berhasil!',
				customSuccessMsg || (isCreate ? 'Siswa baru berhasil ditambahkan ke rombel.' : 'Biodata siswa berhasil diperbarui.'),
				2000
			);
		} catch (err) {
			swalError('Gagal Menyimpan', err.message);
		}
	};

	// Handler: Quick Ubah Status (hanya kirim id & status agar kolom lain termasuk legacy tidak tertimpa)
	const handleUbahStatus = async (siswa) => {
		if (isReadOnly) return;
		const { value: statusPilihan } = await Swal.fire({
			title: 'UBAH STATUS SISWA',
			html: `Perbarui status akademik untuk <b>${siswa.nama_lengkap}</b>:`,
			input: 'select',
			inputOptions: {
				Aktif: '🟢 AKTIF (Mengikuti KBM)',
				Pindah: '🚚 PINDAH / MUTASI KELUAR',
				Lulus: '🎓 LULUS',
				Boyong: '📦 BOYONG',
				'Salah Kelas': '⚠️ SALAH KELAS',
				'Non-Aktif': '⚪ NON-AKTIF / BERHENTI',
			},
			inputValue: siswa.status || 'Aktif',
			showCancelButton: true,
			confirmButtonText: 'Simpan Status',
			cancelButtonText: 'Batal',
			confirmButtonColor: '#00A693',
			cancelButtonColor: '#0D0D0D',
		});

		if (statusPilihan && statusPilihan !== siswa.status) {
			await handleSubmitBiodata(
				{ id: siswa.id, status: statusPilihan },
				false,
				`Status ${siswa.nama_lengkap} diperbarui menjadi ${statusPilihan}.`
			);
		}
	};

	// Handler: Export Excel Biodata Lengkap Rombel (termasuk ID Siswa terkunci agar aman di-upload balik)
	const handleExportExcel = () => {
		if (filteredSiswa.length === 0) {
			Swal.fire('Info', 'Tidak ada data siswa untuk diekspor.', 'info');
			return;
		}

		const safeSheetName = `Biodata ${kelas?.nama_kelas || 'Siswa'}`.slice(0, 31);
		const workbook = buildBiodataTemplateWorkbook(XLSX, {
			students: filteredSiswa,
			kelasNama: kelas?.nama_kelas || '',
			includeExtraBlankRows: 0,
			sheetName: safeSheetName,
		});
		const bytes = finalizeBiodataWorkbookBytes(XLSX, workbook);

		const fileName = `Biodata_Siswa_${kelas?.nama_kelas || 'Rombel'}_${new Date().toISOString().substring(0, 10)}.xlsx`;
		triggerXlsxDownload(bytes, fileName);

		Swal.fire({
			icon: 'success',
			title: 'Export Berhasil!',
			text: `File Excel berhasil diunduh (${fileName})`,
			timer: 2000,
			showConfirmButton: false,
		});
	};

	if (loading) return <Loader />;

	if (!isWaliKelas || !kelas) {
		return (
			<div className='min-h-screen bg-[#FFF5F0] flex items-center justify-center p-4 font-sans'>
				<div className='max-w-md w-full neo-card bg-white text-center p-8 border-[3px] border-black shadow-[6px_6px_0_#000]'>
					<span className='text-5xl block mb-3'>🎓</span>
					<h2 className='text-2xl font-black uppercase text-black mb-2'>Bukan Wali Kelas</h2>
					<p className='text-sm font-bold text-gray-700 mb-6'>
						Fitur manajemen dan CRUD biodata siswa ini khusus diperuntukkan bagi Wali Kelas dari rombel aktif.
					</p>
					<Link href='/wali-kelas' className='neo-btn-primary bg-yellow-300 text-black font-black uppercase text-sm'>
						Kembali ke Hub
					</Link>
				</div>
			</div>
		);
	}

	return (
		<div className='min-h-screen bg-[#FFF5F0] pb-24 font-sans'>
			{/* HEADER NAVIGASI */}
			<div className='bg-[#F5C518] border-b-[4px] border-[#0D0D0D] p-4 sm:p-6'>
				<div className='max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4'>
					<div className='flex items-center gap-3'>
						<Link
							href='/wali-kelas?tab=akademik'
							className='w-10 h-10 bg-white border-[2.5px] border-[#0D0D0D] flex items-center justify-center shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all'>
							<ArrowLeft className='w-5 h-5 text-black' strokeWidth={2.5} />
						</Link>
						<div>
							<div className='flex items-center gap-2 flex-wrap'>
								<span className='px-2.5 py-0.5 bg-[#0D0D0D] text-white text-[11px] font-black uppercase tracking-wider'>
									Wali Kelas Hub
								</span>
								<span className='text-xs font-bold text-[#0D0D0D] uppercase'>
									Rombel {kelas.nama_kelas}
								</span>
								{isReadOnly && (
									<span className='px-2 py-0.5 bg-white text-black border border-black text-[10px] font-black uppercase'>
										Mode Monitoring (Hanya-Baca)
									</span>
								)}
							</div>
							<h1 className='text-xl sm:text-2xl md:text-3xl font-black text-[#0D0D0D] uppercase tracking-tight mt-0.5'>
								Manajemen & CRUD Biodata Siswa Sekaligus
							</h1>
						</div>
					</div>

					<div className='flex flex-wrap items-center gap-2.5'>
						{!isReadOnly && (
							<>
								<Link
									href={`/wali-kelas/urutan?kelas=${encodeURIComponent(kelas.nama_kelas)}`}
									className='px-3.5 py-2.5 bg-cyan-300 text-black font-black text-xs sm:text-sm uppercase tracking-wider border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-1.5'>
									<ArrowUpDown className='w-4 h-4' />
									<span>Atur No. Absen</span>
								</Link>
								<button
									onClick={() => setIsImportModalOpen(true)}
									className='px-3.5 py-2.5 bg-[#A3E635] text-black font-black text-xs sm:text-sm uppercase tracking-wider border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-1.5 cursor-pointer'>
									<FileSpreadsheet className='w-4 h-4' />
									<span>Template &amp; Import Excel</span>
								</button>
								<button
									onClick={() => setIsMassalSeragamOpen(true)}
									className='px-3.5 py-2.5 bg-[#FF90E8] text-black font-black text-xs sm:text-sm uppercase tracking-wider border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-1.5 cursor-pointer'>
									<Layers className='w-4 h-4' />
									<span>
										Isi Seragam / Kosongkan{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
									</span>
								</button>
								<button
									onClick={() => setIsMassalDiterimaOpen(true)}
									className='px-3.5 py-2.5 bg-emerald-300 text-black font-black text-xs sm:text-sm uppercase tracking-wider border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-1.5 cursor-pointer'>
									<CalendarCheck2 className='w-4 h-4' />
									<span>Isi Massal Diterima</span>
								</button>
							</>
						)}
						<button
							onClick={handleExportExcel}
							className='px-3.5 py-2.5 bg-white text-black font-black text-xs sm:text-sm uppercase tracking-wider border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-1.5 cursor-pointer'>
							<Download className='w-4 h-4' />
							<span>Download Excel</span>
						</button>
						{!isReadOnly && (
							<button
								onClick={handleOpenCreate}
								className='px-4 py-2.5 bg-lime-200 text-black font-black text-xs sm:text-sm uppercase tracking-wider border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-1.5 cursor-pointer'>
								<UserPlus className='w-4 h-4' />
								<span>Tambah Siswa</span>
							</button>
						)}
					</div>
				</div>
			</div>

			{/* CONTENT CONTAINER */}
			<div className='max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6'>
				{/* STATS & QUICK INFO CARDS */}
				<div className='grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4'>
					<div className='bg-emerald-50 p-4 border-[3px] border-[#0D0D0D] shadow-[3px_3px_0_#000]'>
						<p className='text-[11px] font-black uppercase text-emerald-900 tracking-wider'>Siswa Aktif Rombel</p>
						<p className='text-2xl sm:text-3xl font-black text-emerald-950 mt-0.5'>{activeStudents.length}</p>
					</div>
					<div className='bg-blue-50 p-4 border-[3px] border-[#0D0D0D] shadow-[3px_3px_0_#000]'>
						<p className='text-[11px] font-black uppercase text-blue-900 tracking-wider'>Laki-Laki (Aktif)</p>
						<p className='text-2xl sm:text-3xl font-black text-blue-950 mt-0.5'>
							{activeStudents.filter((s) => s.jenis_kelamin === 'Laki-laki').length}
						</p>
					</div>
					<div className='bg-pink-50 p-4 border-[3px] border-[#0D0D0D] shadow-[3px_3px_0_#000]'>
						<p className='text-[11px] font-black uppercase text-pink-900 tracking-wider'>Perempuan (Aktif)</p>
						<p className='text-2xl sm:text-3xl font-black text-pink-950 mt-0.5'>
							{activeStudents.filter((s) => s.jenis_kelamin === 'Perempuan').length}
						</p>
					</div>
					<div className='bg-white p-4 border-[3px] border-[#0D0D0D] shadow-[3px_3px_0_#000]'>
						<p className='text-[11px] font-black uppercase text-gray-500 tracking-wider'>Total Data Tercatat</p>
						<p className='text-2xl sm:text-3xl font-black text-[#0D0D0D] mt-0.5'>{allStudents.length}</p>
						{allStudents.length > activeStudents.length && (
							<p className='text-[10px] font-bold text-gray-500 mt-0.5'>
								+{allStudents.length - activeStudents.length} mutasi / non-aktif
							</p>
						)}
					</div>
				</div>

				{/* TOOLBAR CONTROLS */}
				<div className='bg-white p-5 border-[3px] border-[#0D0D0D] shadow-[4px_4px_0_#000] space-y-4'>
					<div className='flex flex-col lg:flex-row lg:items-center justify-between gap-4'>
						{/* Mode Tampilan Kolom */}
						<div className='flex items-center gap-1.5 flex-wrap'>
							<span className='text-xs font-black uppercase text-gray-500 mr-1 flex items-center gap-1'>
								<SlidersHorizontal className='w-3.5 h-3.5' /> Tampilan:
							</span>
							{[
								{ id: 'semua', label: '🌐 Semua Kolom' },
								{ id: 'identitas', label: '📌 Identitas Pokok' },
								{ id: 'alamat', label: '📍 Alamat & Domisili' },
								{ id: 'ortu', label: '👨‍👩‍👧 Orang Tua & Kontak' },
							].map((m) => (
								<button
									key={m.id}
									onClick={() => setViewMode(m.id)}
									className={`px-3 py-1.5 text-xs font-black uppercase tracking-wider border-[2px] border-[#0D0D0D] transition-all cursor-pointer ${
										viewMode === m.id
											? 'bg-[#FF90E8] text-[#0D0D0D] shadow-[2px_2px_0_#000]'
											: 'bg-gray-100 hover:bg-gray-200 text-gray-700'
									}`}>
									{m.label}
								</button>
							))}
						</div>

						{/* Mode Edit Cepat & Refresh */}
						<div className='flex flex-wrap items-center gap-2 self-start lg:self-auto'>
							{!isReadOnly && (
								<button
									type='button'
									onClick={handleToggleSpreadsheetMode}
									className={`px-3 py-1.5 text-xs font-black uppercase border-[2px] border-black flex items-center gap-1.5 cursor-pointer transition-all ${
										isSpreadsheetMode
											? 'bg-[#0D0D0D] text-[#A3E635] shadow-[2px_2px_0_#000]'
											: 'bg-cyan-200 hover:bg-cyan-300 text-black'
									}`}>
									<Table2 className='w-3.5 h-3.5' />
									<span>{isSpreadsheetMode ? 'Keluar Mode Edit Cepat' : 'Mode Edit Cepat (Spreadsheet)'}</span>
								</button>
							)}
							<button
								onClick={() => fetchHubData()}
								disabled={refreshing}
								className='px-3 py-1.5 bg-yellow-100 hover:bg-yellow-200 text-black text-xs font-black uppercase border-[2px] border-black flex items-center gap-1.5 cursor-pointer'>
								<RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
								<span>Refresh</span>
							</button>
						</div>
					</div>

					{isSpreadsheetMode && (
						<div className='p-3.5 bg-cyan-50 border-[2.5px] border-[#0D0D0D] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
							<div className='text-xs font-bold text-cyan-950 space-y-0.5'>
								<p className='font-black uppercase flex items-center gap-1.5'>
									<Table2 className='w-4 h-4' />
									<span>Mode Edit Cepat (Spreadsheet) Aktif</span>
								</p>
								<p className='font-medium'>
									Ketik langsung di sel, tekan <b>Enter</b> untuk turun ke siswa berikutnya, atau <b>Copy dari Excel &amp; Paste (Ctrl+V)</b> di sel tujuan. Mengosongkan isi sel akan menghapus nilai lama menjadi kosong.
								</p>
							</div>
							<div className='flex items-center gap-2 shrink-0'>
								{dirtyStudentCount > 0 && (
									<button
										type='button'
										disabled={savingSpreadsheet}
										onClick={() => setDirtyEdits({})}
										className='px-3 py-2 bg-white hover:bg-gray-100 border-2 border-black text-xs font-black uppercase flex items-center gap-1 cursor-pointer'>
										<RotateCcw className='w-3.5 h-3.5' />
										<span>Batalkan ({dirtyStudentCount})</span>
									</button>
								)}
								<button
									type='button'
									disabled={savingSpreadsheet || dirtyStudentCount === 0}
									onClick={handleSaveSpreadsheet}
									className='px-4 py-2 bg-[#A3E635] hover:bg-lime-300 border-2 border-black text-xs font-black uppercase shadow-[2px_2px_0_#000] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer'>
									<Save className='w-3.5 h-3.5' />
									<span>{savingSpreadsheet ? 'Menyimpan...' : `Simpan Perubahan (${dirtyStudentCount})`}</span>
								</button>
							</div>
						</div>
					)}

					{/* Search & Filters */}
					<div className='grid grid-cols-1 sm:grid-cols-12 gap-3 pt-3 border-t-2 border-black/10'>
						<div className='sm:col-span-6 relative'>
							<Search className='w-4 h-4 absolute left-3 top-3 text-gray-500' />
							<input
								type='text'
								placeholder='Cari nama, NIS, NISN, NIK, alamat, atau orang tua...'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								className='w-full pl-9 pr-3 py-2 bg-[#FFF5F0] border-[2.5px] border-[#0D0D0D] text-xs sm:text-sm font-bold text-black focus:outline-none focus:bg-white'
							/>
						</div>

						<div className='sm:col-span-3'>
							<select
								value={filterStatus}
								onChange={(e) => setFilterStatus(e.target.value)}
								className='w-full px-3 py-2 bg-[#FFF5F0] border-[2.5px] border-[#0D0D0D] text-xs sm:text-sm font-bold text-black uppercase cursor-pointer'>
								<option value='all'>Semua Status</option>
								<option value='Aktif'>🟢 Aktif</option>
								<option value='Lulus'>🎓 Lulus</option>
								<option value='Pindah'>🚚 Pindah</option>
								<option value='Boyong'>📦 Boyong</option>
								<option value='Salah Kelas'>⚠️ Salah Kelas</option>
								<option value='Non-Aktif'>⚪ Non-Aktif</option>
							</select>
						</div>

						<div className='sm:col-span-3'>
							<select
								value={filterGender}
								onChange={(e) => setFilterGender(e.target.value)}
								className='w-full px-3 py-2 bg-[#FFF5F0] border-[2.5px] border-[#0D0D0D] text-xs sm:text-sm font-bold text-black uppercase cursor-pointer'>
								<option value='all'>Semua Gender</option>
								<option value='Laki-laki'>👦 Laki-laki</option>
								<option value='Perempuan'>👧 Perempuan</option>
							</select>
						</div>
					</div>

					<div className='flex items-center justify-between text-xs font-bold text-gray-600'>
						<span>
							Menampilkan <b>{filteredSiswa.length}</b> dari {allStudents.length} siswa
						</span>
						{(searchQuery || filterStatus !== 'Aktif' || filterGender !== 'all') && (
							<button
								onClick={() => {
									setSearchQuery('');
									setFilterStatus('Aktif');
									setFilterGender('all');
								}}
								className='text-xs font-black text-rose-600 hover:underline cursor-pointer'>
								✕ Reset Filter
							</button>
						)}
					</div>
				</div>

				{/* TABEL BIODATA LENGKAP SEKILAS & SEKALIGUS */}
				<div className='bg-white border-[3px] border-[#0D0D0D] shadow-[5px_5px_0_#000] overflow-hidden'>
					<div className='overflow-x-auto max-h-[68vh]'>
						<table className='w-full text-left border-collapse text-xs whitespace-nowrap'>
							<thead className='bg-[#F5C518] text-[#0D0D0D] border-b-[3px] border-[#0D0D0D] sticky top-0 z-10 font-black uppercase tracking-wider text-[11px] shadow-sm'>
								{isSpreadsheetMode ? (
									<tr>
										<th className='p-2.5 border-r-2 border-[#0D0D0D] text-center w-10'>No</th>
										{spreadsheetFields.map((field) => (
											<th
												key={field.key}
												className={`p-2.5 border-r-2 border-[#0D0D0D] ${
													field.key === 'nama_lengkap'
														? 'min-w-[190px] bg-yellow-300 sticky left-0 z-20'
														: field.key === 'nomor_absen' || field.key === 'anak_ke' || field.key === 'jumlah_saudara'
														? 'w-20 text-center'
														: 'min-w-[130px]'
												}`}>
												{field.label}
											</th>
										))}
									</tr>
								) : (
									<tr>
										{!isReadOnly && (
											<th className='p-3 border-r-2 border-[#0D0D0D] text-center w-10'>
												<input
													type='checkbox'
													title='Pilih semua siswa tampil'
													checked={
														filteredSiswa.length > 0 &&
														filteredSiswa.every((s) => selectedIds.has(s.id))
													}
													onChange={toggleSelectAllFiltered}
													className='w-4 h-4 accent-black cursor-pointer'
												/>
											</th>
										)}
										<th className='p-3 border-r-2 border-[#0D0D0D] text-center w-10'>No</th>
										<th className='p-3 border-r-2 border-[#0D0D0D] text-center w-16'>Absen</th>
										<th className='p-3 border-r-2 border-[#0D0D0D] text-center w-36'>Aksi Cepat</th>
										<th className='p-3 border-r-2 border-[#0D0D0D]'>Nama Lengkap</th>
										<th className='p-3 border-r-2 border-[#0D0D0D]'>NIS</th>
										<th className='p-3 border-r-2 border-[#0D0D0D]'>NISN</th>
										<th className='p-3 border-r-2 border-[#0D0D0D] text-center'>L/P</th>
										<th className='p-3 border-r-2 border-[#0D0D0D] text-center'>Status</th>

										{showIdentitas && (
											<>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>NIK</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Tempat, Tgl Lahir</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Agama</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Status Keluarga</th>
												<th className='p-3 border-r-2 border-[#0D0D0D] text-center'>Anak Ke</th>
												<th className='p-3 border-r-2 border-[#0D0D0D] text-center'>Saudara</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Sekolah Asal (SD/MI)</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Diterima Kelas</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Tgl Diterima</th>
											</>
										)}

										{showAlamat && (
											<>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Alamat</th>
												<th className='p-3 border-r-2 border-[#0D0D0D] text-center'>RT/RW</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Dusun</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Kelurahan/Desa</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Kecamatan</th>
												<th className='p-3 border-r-2 border-[#0D0D0D] text-center'>Kode Pos</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Jenis Tinggal</th>
											</>
										)}

										{showOrtu && (
											<>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>No. HP / WA</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Nama Ayah</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Pendidikan Ayah</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Pekerjaan Ayah</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Nama Ibu</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Pendidikan Ibu</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Pekerjaan Ibu</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Alamat Orang Tua</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Telp Orang Tua</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Nama Wali</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Pendidikan Wali</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Pekerjaan Wali</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Alamat Wali</th>
												<th className='p-3 border-r-2 border-[#0D0D0D]'>Telp Wali</th>
											</>
										)}
									</tr>
								)}
							</thead>

							<tbody className='divide-y-2 divide-black/10 bg-white font-bold'>
								{filteredSiswa.length === 0 ? (
									<tr>
										<td colSpan={totalColumns} className='p-12 text-center'>
											<span className='text-4xl block mb-2'>🎒</span>
											<p className='font-black text-sm text-black'>Tidak ada siswa yang sesuai filter</p>
											<p className='text-xs text-gray-500 mt-1'>Coba sesuaikan pencarian atau pilih Semua Status.</p>
										</td>
									</tr>
								) : isSpreadsheetMode ? (
									filteredSiswa.map((siswa, rowIdx) => {
										const rowDirty = dirtyEdits[siswa.id] || {};
										return (
											<tr key={siswa.id} className='hover:bg-yellow-50/40'>
												<td className='p-2 border-r border-black/15 text-center font-black text-gray-600'>
													{rowIdx + 1}
												</td>
												{spreadsheetFields.map((field, colIdx) => {
													const isDirty = Object.prototype.hasOwnProperty.call(rowDirty, field.key);
													const val = getCellDraftValue(siswa, field.key);
													const isNameCol = field.key === 'nama_lengkap';
													const cellClass = `w-full px-2 py-1.5 text-xs font-bold border border-black/30 focus:outline-none focus:border-black focus:ring-2 focus:ring-cyan-400 ${
														isDirty ? 'bg-yellow-100 border-amber-600 ring-1 ring-amber-500' : 'bg-white'
													} ${field.key === 'nomor_absen' || field.key === 'anak_ke' || field.key === 'jumlah_saudara' ? 'w-20 text-center font-mono' : ''} ${
														isNameCol ? 'min-w-[180px] font-black' : field.textCell ? 'font-mono min-w-[130px]' : 'min-w-[130px]'
													}`;

													return (
														<td
															key={field.key}
															className={`p-1 ${
																isNameCol
																	? 'border-r-2 border-[#0D0D0D] bg-yellow-50 sticky left-0 z-10'
																	: 'border-r border-black/10'
															}`}>
															{field.options ? (
																<select
																	data-ss-cell={`${rowIdx}-${colIdx}`}
																	value={val}
																	onChange={(e) => setCellDraftValue(siswa, field.key, e.target.value)}
																	onPaste={(e) => handleSpreadsheetPaste(e, rowIdx, colIdx)}
																	className={cellClass}>
																	{field.options.map((opt) => (
																		<option key={opt} value={opt}>
																			{opt}
																		</option>
																	))}
																	{val && !field.options.includes(val) && (
																		<option value={val}>{val}</option>
																	)}
																</select>
															) : field.type === 'date' ? (
																<input
																	type='date'
																	data-ss-cell={`${rowIdx}-${colIdx}`}
																	value={val}
																	onChange={(e) => setCellDraftValue(siswa, field.key, e.target.value)}
																	onPaste={(e) => handleSpreadsheetPaste(e, rowIdx, colIdx)}
																	onKeyDown={(e) => handleSpreadsheetKeyDown(e, rowIdx, colIdx)}
																	className={cellClass}
																/>
															) : field.type === 'int' ? (
																<input
																	type='number'
																	data-ss-cell={`${rowIdx}-${colIdx}`}
																	value={val}
																	onChange={(e) => setCellDraftValue(siswa, field.key, e.target.value)}
																	onPaste={(e) => handleSpreadsheetPaste(e, rowIdx, colIdx)}
																	onKeyDown={(e) => handleSpreadsheetKeyDown(e, rowIdx, colIdx)}
																	className={cellClass}
																/>
															) : (
																<input
																	type='text'
																	data-ss-cell={`${rowIdx}-${colIdx}`}
																	value={val}
																	onChange={(e) => setCellDraftValue(siswa, field.key, e.target.value)}
																	onPaste={(e) => handleSpreadsheetPaste(e, rowIdx, colIdx)}
																	onKeyDown={(e) => handleSpreadsheetKeyDown(e, rowIdx, colIdx)}
																	className={cellClass}
																/>
															)}
														</td>
													);
												})}
											</tr>
										);
									})
								) : (
									filteredSiswa.map((siswa, idx) => {
										const phoneRaw = getPhone(siswa);
										const cleanWa = String(phoneRaw || '').replace(/[^0-9]/g, '');
										const waNumber = cleanWa ? (cleanWa.startsWith('0') ? '62' + cleanWa.slice(1) : cleanWa.startsWith('62') ? cleanWa : '62' + cleanWa) : null;

										return (
											<tr key={siswa.id} className='hover:bg-yellow-50/70 transition-colors'>
												{!isReadOnly && (
													<td className='p-3 border-r border-black/10 text-center'>
														<input
															type='checkbox'
															aria-label={`Pilih ${siswa.nama_lengkap}`}
															checked={selectedIds.has(siswa.id)}
															onChange={() => toggleSelectStudent(siswa.id)}
															className='w-4 h-4 accent-black cursor-pointer'
														/>
													</td>
												)}
												<td className='p-3 border-r border-black/10 text-center font-black text-gray-600'>
													{idx + 1}
												</td>

												<td className='p-3 border-r border-black/10 text-center font-mono font-black text-black'>
													{siswa.nomor_absen ?? '-'}
												</td>

												{/* AKSI CRUD BARIS */}
												<td className='p-2.5 border-r border-black/10 text-center'>
													<div className='inline-flex items-center gap-1.5'>
														{!isReadOnly && (
															<>
																<button
																	onClick={() => handleOpenEdit(siswa)}
																	title='Edit Biodata Lengkap'
																	className='p-1.5 bg-yellow-300 hover:bg-yellow-400 border border-black rounded shadow-[1px_1px_0_#000] text-black cursor-pointer'>
																	<Edit3 className='w-3.5 h-3.5' />
																</button>

																<button
																	onClick={() => handleUbahStatus(siswa)}
																	title='Ubah Status / Mutasi'
																	className='px-1.5 py-1 bg-cyan-200 hover:bg-cyan-300 border border-black rounded text-[10px] font-black shadow-[1px_1px_0_#000] text-black cursor-pointer'>
																	Status
																</button>
															</>
														)}

														{waNumber && (
															<a
																href={`https://wa.me/${waNumber}`}
																target='_blank'
																rel='noopener noreferrer'
																title='Chat WhatsApp Ortu'
																className='p-1.5 bg-emerald-400 hover:bg-emerald-500 text-white border border-black rounded shadow-[1px_1px_0_#000]'>
																<MessageCircle className='w-3.5 h-3.5' />
															</a>
														)}

														<Link
															href={`/siswa/${siswa.id}`}
															title='Buka Profil Detail Siswa'
															className='p-1.5 bg-white hover:bg-gray-100 border border-black rounded shadow-[1px_1px_0_#000] text-black'>
															<Eye className='w-3.5 h-3.5' />
														</Link>
													</div>
												</td>

												{/* NAMA LENGKAP */}
												<td className='p-3 border-r border-black/10 font-black text-black'>
													<div className='flex items-center gap-2'>
														<span className='w-6 h-6 rounded-full bg-yellow-200 border border-black flex items-center justify-center text-[10px] shrink-0 font-black'>
															{siswa.nama_lengkap?.charAt(0) || 'S'}
														</span>
														<span>{siswa.nama_lengkap}</span>
													</div>
												</td>

												{/* NIS & NISN */}
												<td className='p-3 border-r border-black/10 font-mono text-gray-700'>
													{siswa.nis || '-'}
												</td>
												<td className='p-3 border-r border-black/10 font-mono text-gray-700'>
													{siswa.nisn || '-'}
												</td>

												{/* GENDER */}
												<td className='p-3 border-r border-black/10 text-center'>
													<span
														className={`px-2 py-0.5 rounded text-[10px] font-black border border-black ${
															siswa.jenis_kelamin === 'Laki-laki'
																? 'bg-blue-100 text-blue-900'
																: 'bg-pink-100 text-pink-900'
														}`}>
														{siswa.jenis_kelamin === 'Laki-laki' ? 'L' : 'P'}
													</span>
												</td>

												{/* STATUS */}
												<td className='p-3 border-r border-black/10 text-center'>
													<span
														className={`px-2 py-0.5 rounded text-[10px] font-black border border-black ${
															siswa.status === 'Aktif'
																? 'bg-emerald-200 text-emerald-950'
																: siswa.status === 'Lulus'
																? 'bg-purple-200 text-purple-950'
																: 'bg-gray-200 text-gray-800'
														}`}>
														{siswa.status}
													</span>
												</td>

												{/* IDENTITAS POKOK */}
												{showIdentitas && (
													<>
														<td className='p-3 border-r border-black/10 font-mono text-gray-600'>
															{siswa.nik || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-800'>
															{siswa.tempat_lahir || '-'}
															{siswa.tanggal_lahir ? `, ${String(siswa.tanggal_lahir).substring(0, 10)}` : ''}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-800'>
															{siswa.agama || 'Islam'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.status_dalam_keluarga || 'Anak Kandung'}
														</td>
														<td className='p-3 border-r border-black/10 text-center'>
															{siswa.anak_ke || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-center'>
															{siswa.jumlah_saudara !== null && siswa.jumlah_saudara !== undefined
																? siswa.jumlah_saudara
																: '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.sekolah_asal || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.diterima_di_kelas || '-'}
														</td>
														<td className='p-3 border-r border-black/10 font-mono text-gray-700'>
															{siswa.diterima_pada_tanggal ? String(siswa.diterima_pada_tanggal).substring(0, 10) : '-'}
														</td>
													</>
												)}

												{/* ALAMAT & DOMISILI */}
												{showAlamat && (
													<>
														<td className='p-3 border-r border-black/10 max-w-xs truncate' title={siswa.alamat || ''}>
															{siswa.alamat || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-center'>
															{siswa.rt || '-'}/{siswa.rw || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.dusun || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.kelurahan || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.kecamatan || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-center font-mono'>
															{siswa.kode_pos || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.jenis_tinggal || 'Bersama orang tua'}
														</td>
													</>
												)}

												{/* ORANG TUA & KONTAK */}
												{showOrtu && (
													<>
														<td className='p-3 border-r border-black/10 font-mono'>
															{phoneRaw || '-'}
														</td>
														<td className='p-3 border-r border-black/10 font-bold text-gray-900'>
															{siswa.nama_ayah || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-600'>
															{siswa.pendidikan_ayah || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.pekerjaan_ayah || '-'}
														</td>
														<td className='p-3 border-r border-black/10 font-bold text-gray-900'>
															{siswa.nama_ibu || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-600'>
															{siswa.pendidikan_ibu || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.pekerjaan_ibu || 'Ibu Rumah Tangga'}
														</td>
														<td className='p-3 border-r border-black/10 max-w-xs truncate' title={siswa.alamat_orang_tua || ''}>
															{siswa.alamat_orang_tua || '-'}
														</td>
														<td className='p-3 border-r border-black/10 font-mono'>
															{siswa.telepon_orang_tua || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-800'>
															{getWaliName(siswa) || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-600'>
															{siswa.pendidikan_wali || '-'}
														</td>
														<td className='p-3 border-r border-black/10 text-gray-700'>
															{siswa.pekerjaan_wali || '-'}
														</td>
														<td className='p-3 border-r border-black/10 max-w-xs truncate' title={siswa.alamat_wali || ''}>
															{siswa.alamat_wali || '-'}
														</td>
														<td className='p-3 border-r border-black/10 font-mono'>
															{siswa.telepon_wali || '-'}
														</td>
													</>
												)}
											</tr>
										);
									})
								)}
							</tbody>
						</table>
					</div>
				</div>

				{/* MODAL EDIT / TAMBAH BIODATA SISWA */}
				<ModalEditBiodataSiswa
					isOpen={isModalOpen}
					onClose={() => setIsModalOpen(false)}
					onSubmit={handleSubmitBiodata}
					initialData={selectedSiswa}
					defaultKelas={kelas?.nama_kelas || ''}
					isCreate={isCreateMode}
				/>

				{/* MODAL ISI MASSAL DATA DITERIMA */}
				<ModalMassalDiterimaSiswa
					isOpen={isMassalDiterimaOpen}
					onClose={() => setIsMassalDiterimaOpen(false)}
					onSuccess={() => fetchHubData()}
					defaultKelas={kelas?.nama_kelas || ''}
					students={allStudents}
					lockKelas={true}
				/>

				{/* MODAL TEMPLATE & IMPORT EXCEL BIODATA MASSAL */}
				<ModalImportBiodataSiswa
					isOpen={isImportModalOpen}
					onClose={() => setIsImportModalOpen(false)}
					onSuccess={handleBulkDataSuccess}
					kelasNama={kelas?.nama_kelas || ''}
					students={allStudents}
				/>

				{/* MODAL ISI MASSAL SERAGAM & KOSONGKAN KOLOM */}
				<ModalMassalBiodataSeragam
					isOpen={isMassalSeragamOpen}
					onClose={() => setIsMassalSeragamOpen(false)}
					onSuccess={handleBulkDataSuccess}
					kelasNama={kelas?.nama_kelas || ''}
					students={allStudents}
					selectedStudentIds={Array.from(selectedIds)}
				/>

				{/* FLOATING BAR SAAT ADA PERUBAHAN DI MODE SPREADSHEET */}
				{isSpreadsheetMode && dirtyStudentCount > 0 && (
					<div className='fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] sm:w-auto justify-between sm:justify-center rounded-2xl bg-[#18181B] text-white px-4 sm:px-5 py-3 border-2 border-[#A3E635] shadow-[4px_4px_0_#000] flex items-center gap-3 flex-wrap'>
						<span className='text-xs font-black uppercase'>
							{dirtyStudentCount} Siswa Belum Disimpan
						</span>
						<button
							type='button'
							disabled={savingSpreadsheet}
							onClick={() => setDirtyEdits({})}
							className='px-3 py-1.5 bg-white text-black text-xs font-black uppercase border border-black cursor-pointer'>
							Batalkan
						</button>
						<button
							type='button'
							disabled={savingSpreadsheet}
							onClick={handleSaveSpreadsheet}
							className='px-4 py-1.5 bg-[#A3E635] text-black text-xs font-black uppercase border border-black flex items-center gap-1.5 cursor-pointer'>
							<Save className='w-3.5 h-3.5' />
							<span>{savingSpreadsheet ? 'Menyimpan...' : 'Simpan Semua'}</span>
						</button>
					</div>
				)}
			</div>
		</div>
	);
}

export default function WaliKelasBiodataPage() {
	return (
		<Suspense fallback={<Loader />}>
			<WaliKelasBiodataContent />
		</Suspense>
	);
}
