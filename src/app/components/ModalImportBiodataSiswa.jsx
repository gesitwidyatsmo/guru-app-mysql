'use client';

import { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx-js-style';
import Swal from 'sweetalert2';
import {
	X,
	Download,
	Upload,
	FileSpreadsheet,
	Check,
	AlertTriangle,
	UserPlus,
	RefreshCw,
	ChevronDown,
	ChevronUp,
	Info,
	Link2,
} from 'lucide-react';
import {
	BIODATA_FIELD_DEFINITIONS,
	autoMapExcelColumns,
	buildBiodataImportPreview,
	buildBiodataTemplateWorkbook,
	extractExcelSheetData,
	finalizeBiodataWorkbookBytes,
	triggerXlsxDownload,
} from '@/lib/siswaBiodataBulkUtils';

export default function ModalImportBiodataSiswa({
	isOpen,
	onClose,
	onSuccess,
	kelasNama = '',
	students = [],
}) {
	const [fileName, setFileName] = useState('');
	const [fileBuffer, setFileBuffer] = useState(null);
	const [sheetNames, setSheetNames] = useState([]);
	const [activeSheet, setActiveSheet] = useState('');
	const [headerRowNumber, setHeaderRowNumber] = useState(1);
	const [headers, setHeaders] = useState([]);
	const [rows, setRows] = useState([]);
	const [columnMap, setColumnMap] = useState({});

	const [onlyFillEmpty, setOnlyFillEmpty] = useState(false);
	const [treatDashAsClear, setTreatDashAsClear] = useState(true);
	const [manualMatches, setManualMatches] = useState({}); // { [rowNumber]: studentId }
	const [showMapper, setShowMapper] = useState(false);
	const [activePreviewTab, setActivePreviewTab] = useState('updates'); // 'updates' | 'new' | 'skipped'
	const [selectedNewRows, setSelectedNewRows] = useState(() => new Set());
	const [expandedStudentId, setExpandedStudentId] = useState(null);
	const [saving, setSaving] = useState(false);

	const activeClassStudents = useMemo(
		() => (Array.isArray(students) ? students.filter((s) => !s.status || s.status === 'Aktif') : []),
		[students]
	);

	useEffect(() => {
		if (!isOpen) {
			setFileName('');
			setFileBuffer(null);
			setSheetNames([]);
			setActiveSheet('');
			setHeaders([]);
			setRows([]);
			setColumnMap({});
			setOnlyFillEmpty(false);
			setTreatDashAsClear(true);
			setManualMatches({});
			setShowMapper(false);
			setActivePreviewTab('updates');
			setSelectedNewRows(new Set());
			setExpandedStudentId(null);
			setSaving(false);
		}
	}, [isOpen]);

	const loadSheetFromBuffer = (buffer, sheetName = '') => {
		const extracted = extractExcelSheetData(XLSX, buffer, sheetName);
		setSheetNames(extracted.sheetNames);
		setActiveSheet(extracted.activeSheet);
		setHeaderRowNumber(extracted.headerRowNumber || 1);
		setHeaders(extracted.headers);
		setRows(extracted.rows);
		setColumnMap(autoMapExcelColumns(extracted.headers));
		setManualMatches({});
		setSelectedNewRows(new Set());
		setExpandedStudentId(null);
	};

	const handleDownloadTemplate = () => {
		const targetList = activeClassStudents.length > 0 ? activeClassStudents : students;
		const wb = buildBiodataTemplateWorkbook(XLSX, {
			students: targetList,
			kelasNama,
			includeExtraBlankRows: 15,
		});
		const bytes = finalizeBiodataWorkbookBytes(XLSX, wb);
		const safeKelas = String(kelasNama || 'Rombel').replace(/[^a-zA-Z0-9_-]+/g, '_');
		triggerXlsxDownload(bytes, `Template_Biodata_${safeKelas}.xlsx`);
	};

	const handleFileChange = async (e) => {
		const file = e.target.files?.[0];
		if (!file) return;
		try {
			const buffer = await file.arrayBuffer();
			setFileName(file.name);
			setFileBuffer(buffer);
			loadSheetFromBuffer(buffer);
		} catch (err) {
			Swal.fire('Gagal Membaca File', err.message || 'File Excel/CSV tidak dapat dibaca.', 'error');
		}
	};

	const handleSheetChange = (nextSheet) => {
		if (!fileBuffer) return;
		loadSheetFromBuffer(fileBuffer, nextSheet);
	};

	const preview = useMemo(() => {
		if (rows.length === 0) {
			return {
				updates: [],
				newCandidates: [],
				skipped: [],
				warnings: [],
				matchedStudentIds: [],
				stats: {
					totalRows: 0,
					updateCount: 0,
					newCandidateCount: 0,
					unchangedCount: 0,
					skippedCount: 0,
					warningCount: 0,
				},
			};
		}
		return buildBiodataImportPreview({
			rows,
			columnMap,
			existingStudents: students,
			onlyFillEmpty,
			treatDashAsClear,
			manualMatches,
		});
	}, [rows, columnMap, students, onlyFillEmpty, treatDashAsClear, manualMatches]);

	const unmatchedStudentsForPairing = useMemo(() => {
		const matchedSet = new Set(preview.matchedStudentIds || []);
		return (Array.isArray(students) ? students : []).filter((s) => s?.id && !matchedSet.has(String(s.id)));
	}, [students, preview.matchedStudentIds]);

	const mappedFieldCount = useMemo(
		() => Object.values(columnMap).filter(Boolean).length,
		[columnMap]
	);

	const hasMatchIdentifier = useMemo(() => {
		const mapped = new Set(Object.values(columnMap).filter(Boolean));
		return mapped.has('id') || mapped.has('nik') || mapped.has('nisn') || mapped.has('nis') || mapped.has('nama_lengkap');
	}, [columnMap]);

	const handlePairManualStudent = (rowNumber, studentId) => {
		setManualMatches((prev) => {
			const next = { ...prev };
			if (!studentId) delete next[rowNumber];
			else next[rowNumber] = studentId;
			return next;
		});
		if (studentId) {
			setSelectedNewRows((prev) => {
				if (!prev.has(rowNumber)) return prev;
				const next = new Set(prev);
				next.delete(rowNumber);
				return next;
			});
		}
	};

	const toggleNewCandidate = (rowNumber) => {
		setSelectedNewRows((prev) => {
			const next = new Set(prev);
			if (next.has(rowNumber)) next.delete(rowNumber);
			else next.add(rowNumber);
			return next;
		});
	};

	const toggleAllNewCandidates = () => {
		if (selectedNewRows.size === preview.newCandidates.length) {
			setSelectedNewRows(new Set());
		} else {
			setSelectedNewRows(new Set(preview.newCandidates.map((c) => c.rowNumber)));
		}
	};

	const selectedCreates = useMemo(
		() => preview.newCandidates.filter((c) => selectedNewRows.has(c.rowNumber)),
		[preview.newCandidates, selectedNewRows]
	);

	const handleApplyImport = async () => {
		if (preview.updates.length === 0 && selectedCreates.length === 0) {
			Swal.fire('Info', 'Belum ada perubahan atau siswa baru yang dipilih untuk disimpan.', 'info');
			return;
		}

		try {
			setSaving(true);
			const res = await fetch('/api/siswa', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'bulk_biodata',
					kelas_target: kelasNama,
					updates: preview.updates.map((u) => ({ id: u.id, fields: u.fields })),
					creates: selectedCreates.map((c) => c.fields),
				}),
			});

			const data = await res.json();
			if (!res.ok || data.success !== true) {
				throw new Error(data.error || 'Gagal menyimpan pembaruan biodata massal.');
			}

			await Swal.fire({
				icon: 'success',
				title: 'Biodata Massal Tersimpan!',
				text: `${data.updated_count || 0} siswa diperbarui dan ${data.created_count || 0} siswa baru ditambahkan.`,
				confirmButtonColor: '#00A693',
			});

			if (onSuccess) await onSuccess(data);
			onClose();
		} catch (err) {
			Swal.fire('Gagal Menyimpan', err.message || 'Terjadi kesalahan saat menyimpan data.', 'error');
		} finally {
			setSaving(false);
		}
	};

	if (!isOpen) return null;

	return (
		<div className='fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4'>
			<div className='bg-white w-full max-w-5xl border-[4px] border-[#0D0D0D] shadow-[10px_10px_0px_0px_#0D0D0D] flex flex-col max-h-[92vh] overflow-hidden'>
				{/* Header */}
				<div className='px-5 py-4 bg-[#A3E635] border-b-[4px] border-[#0D0D0D] flex items-center justify-between gap-3'>
					<div className='flex items-center gap-2.5'>
						<FileSpreadsheet className='w-6 h-6 text-[#0D0D0D]' />
						<div>
							<h2 className='text-base sm:text-xl font-black text-[#0D0D0D] uppercase tracking-tight'>
								Template &amp; Update Biodata Massal Excel
							</h2>
							<p className='text-[11px] font-bold text-[#0D0D0D]/80'>
								Rombel {kelasNama || '-'} • Kolom ID Siswa Terkunci Otomatis • Mendukung Template, Dapodik, &amp; Laporan Anak
							</p>
						</div>
					</div>
					<button
						type='button'
						disabled={saving}
						onClick={onClose}
						className='w-9 h-9 bg-[#E8451A] text-white border-[2.5px] border-[#0D0D0D] flex items-center justify-center hover:-translate-y-0.5 transition-all disabled:opacity-50 cursor-pointer'>
						<X className='w-5 h-5' strokeWidth={3} />
					</button>
				</div>

				{/* Body */}
				<div className='flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FFF5F0] space-y-4 text-xs sm:text-sm'>
					{/* Langkah 1 & 2 */}
					<div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
						<div className='bg-white border-[3px] border-[#0D0D0D] p-4 shadow-[3px_3px_0_#000] flex flex-col justify-between gap-3'>
							<div>
								<span className='inline-block px-2 py-0.5 bg-[#F5C518] border border-black text-[10px] font-black uppercase mb-1.5'>
									Cara 1 • Template Terproteksi
								</span>
								<h3 className='font-black text-sm uppercase text-[#0D0D0D]'>
									Download Template Kelas (Pre-filled)
								</h3>
								<p className='text-xs font-medium text-gray-700 mt-1 leading-relaxed'>
									Berisi {activeClassStudents.length} siswa aktif lengkap dengan kategori warna, baris header beku, dan <b>kolom ID Siswa terkunci</b> agar edit Nama/NIS/NISN sekaligus tetap akurat.
								</p>
							</div>
							<button
								type='button'
								onClick={handleDownloadTemplate}
								className='w-full px-4 py-2.5 bg-[#F5C518] hover:bg-yellow-300 text-[#0D0D0D] font-black uppercase text-xs border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] flex items-center justify-center gap-2 cursor-pointer'>
								<Download className='w-4 h-4' />
								<span>Download Template {kelasNama} (.xlsx)</span>
							</button>
						</div>

						<div className='bg-white border-[3px] border-[#0D0D0D] p-4 shadow-[3px_3px_0_#000] flex flex-col justify-between gap-3'>
							<div>
								<span className='inline-block px-2 py-0.5 bg-[#FF90E8] border border-black text-[10px] font-black uppercase mb-1.5'>
									Cara 2 • Upload File Bebas
								</span>
								<h3 className='font-black text-sm uppercase text-[#0D0D0D]'>
									Upload Template / Dapodik / Laporan Anak
								</h3>
								<p className='text-xs font-medium text-gray-700 mt-1 leading-relaxed'>
									Mendukung <b>.xlsx / .xls / .csv</b>. Pencocokan otomatis via ID → NIK → NISN → NIS → Nama, plus <b>Pasangkan Manual</b> jika nama di file luar beda sedikit.
								</p>
							</div>
							<label className='w-full px-4 py-2.5 bg-cyan-200 hover:bg-cyan-300 text-[#0D0D0D] font-black uppercase text-xs border-[2.5px] border-[#0D0D0D] shadow-[2px_2px_0_#000] flex items-center justify-center gap-2 cursor-pointer text-center'>
								<Upload className='w-4 h-4 shrink-0' />
								<span className='truncate'>{fileName ? `Ganti File (${fileName})` : 'Pilih File Excel / CSV...'}</span>
								<input
									type='file'
									accept='.xlsx,.xls,.csv'
									onChange={handleFileChange}
									className='hidden'
								/>
							</label>
						</div>
					</div>

					{/* Opsi Aturan Sel Kosong & Tanda Strip */}
					<div className='bg-white border-[2.5px] border-[#0D0D0D] p-3.5 space-y-2.5'>
						<div className='flex flex-wrap items-center justify-between gap-2'>
							<span className='font-black text-xs uppercase flex items-center gap-1.5 text-[#0D0D0D]'>
								<Info className='w-4 h-4 text-teal-700' />
								Aturan Pengisian &amp; Pengosongan Data
							</span>
							{sheetNames.length > 1 && (
								<div className='flex items-center gap-2'>
									<span className='text-[11px] font-black uppercase text-gray-600'>Sheet:</span>
									<select
										value={activeSheet}
										onChange={(e) => handleSheetChange(e.target.value)}
										className='px-2 py-1 bg-[#FFF5F0] border-2 border-black text-xs font-bold'>
										{sheetNames.map((name) => (
											<option key={name} value={name}>
												{name}
											</option>
										))}
									</select>
								</div>
							)}
						</div>

						<div className='grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs'>
							<label className='flex items-start gap-2 p-2.5 bg-teal-50 border-2 border-black cursor-pointer'>
								<input
									type='checkbox'
									checked={onlyFillEmpty}
									onChange={(e) => setOnlyFillEmpty(e.target.checked)}
									className='mt-0.5 w-4 h-4 accent-teal-700'
								/>
								<span className='font-bold text-gray-900 leading-snug'>
									Hanya isi kolom yang masih kosong di aplikasi
									<span className='block text-[11px] font-medium text-gray-600'>
										Centang jika tidak ingin menimpa data biodata siswa yang sudah terisi sebelumnya.
									</span>
								</span>
							</label>

							<label className='flex items-start gap-2 p-2.5 bg-amber-50 border-2 border-black cursor-pointer'>
								<input
									type='checkbox'
									checked={treatDashAsClear}
									onChange={(e) => setTreatDashAsClear(e.target.checked)}
									className='mt-0.5 w-4 h-4 accent-amber-700'
								/>
								<span className='font-bold text-gray-900 leading-snug'>
									Tanda &quot;-&quot; atau &quot;[KOSONG]&quot; mengosongkan data lama
									<span className='block text-[11px] font-medium text-gray-600'>
										Sel benar-benar kosong di Excel tetap aman (diabaikan). Pakai &quot;-&quot; jika memang ingin menghapus isi lama (mis. Data Wali).
									</span>
								</span>
							</label>
						</div>
					</div>

					{/* Jika file sudah diupload */}
					{fileName && (
						<>
							{/* Panel Pemetaan Kolom */}
							<div className='bg-white border-[3px] border-[#0D0D0D] overflow-hidden'>
								<button
									type='button'
									onClick={() => setShowMapper((v) => !v)}
									className='w-full px-4 py-3 bg-gray-100 hover:bg-gray-200 flex items-center justify-between text-left border-b border-black/15 cursor-pointer'>
									<div>
										<span className='font-black text-xs uppercase text-[#0D0D0D]'>
											Pemetaan Kolom Excel ({mappedFieldCount} dari {headers.length} kolom terpetakan)
										</span>
										<span className='block text-[11px] font-medium text-gray-600'>
											Header terdeteksi di baris ke-{headerRowNumber} • Total {rows.length} baris data terbaca
										</span>
									</div>
									<span className='flex items-center gap-1 text-xs font-black uppercase'>
										{showMapper ? 'Tutup' : 'Sesuaikan Kolom'}
										{showMapper ? <ChevronUp className='w-4 h-4' /> : <ChevronDown className='w-4 h-4' />}
									</span>
								</button>

								{!hasMatchIdentifier && (
									<div className='p-3 bg-rose-100 border-b-2 border-black text-rose-900 text-xs font-bold flex items-center gap-2'>
										<AlertTriangle className='w-4 h-4 shrink-0' />
										<span>
											Belum ada kolom pengenal siswa yang terpetakan (ID Siswa / NIK / NISN / NIS / Nama Lengkap). Buka &quot;Sesuaikan Kolom&quot; dan petakan minimal salah satunya.
										</span>
									</div>
								)}

								{showMapper && (
									<div className='p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto bg-white'>
										{headers.map((h) => (
											<div key={h} className='p-2 bg-[#FFF5F0] border-2 border-black/80 space-y-1'>
												<p className='text-[11px] font-black text-gray-800 truncate' title={h}>
													Kolom Excel: {h}
												</p>
												<select
													value={columnMap[h] || ''}
													onChange={(e) =>
														setColumnMap((prev) => ({
															...prev,
															[h]: e.target.value,
														}))
													}
													className='w-full px-2 py-1 bg-white border border-black text-xs font-bold'>
													<option value=''>-- Abaikan Kolom Ini --</option>
													{BIODATA_FIELD_DEFINITIONS.map((def) => (
														<option key={def.key} value={def.key}>
															{def.label}
														</option>
													))}
												</select>
											</div>
										))}
									</div>
								)}
							</div>

							{/* Ringkasan Statistik Preview */}
							<div className='grid grid-cols-2 sm:grid-cols-5 gap-2.5'>
								<button
									type='button'
									onClick={() => setActivePreviewTab('updates')}
									className={`p-3 border-[2.5px] border-black text-left transition-all cursor-pointer ${
										activePreviewTab === 'updates' ? 'bg-[#A3E635] shadow-[3px_3px_0_#000]' : 'bg-white'
									}`}>
									<p className='text-[10px] font-black uppercase'>Siap Diperbarui</p>
									<p className='text-xl font-black'>{preview.stats.updateCount}</p>
								</button>

								<button
									type='button'
									onClick={() => setActivePreviewTab('new')}
									className={`p-3 border-[2.5px] border-black text-left transition-all cursor-pointer ${
										activePreviewTab === 'new' ? 'bg-[#F5C518] shadow-[3px_3px_0_#000]' : 'bg-white'
									}`}>
									<p className='text-[10px] font-black uppercase'>Belum Cocok / Baru</p>
									<p className='text-xl font-black'>{preview.stats.newCandidateCount}</p>
								</button>

								<div className='p-3 border-[2.5px] border-black bg-gray-100'>
									<p className='text-[10px] font-black uppercase text-gray-600'>Tidak Berubah</p>
									<p className='text-xl font-black text-gray-800'>{preview.stats.unchangedCount}</p>
								</div>

								<button
									type='button'
									onClick={() => setActivePreviewTab('skipped')}
									className={`p-3 border-[2.5px] border-black text-left transition-all cursor-pointer ${
										activePreviewTab === 'skipped' ? 'bg-rose-200 shadow-[3px_3px_0_#000]' : 'bg-white'
									}`}>
									<p className='text-[10px] font-black uppercase'>Dilewati / Ambigu</p>
									<p className='text-xl font-black'>{preview.stats.skippedCount}</p>
								</button>

								<button
									type='button'
									onClick={() => setActivePreviewTab('skipped')}
									className='p-3 border-[2.5px] border-black text-left bg-amber-50 cursor-pointer'>
									<p className='text-[10px] font-black uppercase text-amber-900'>Peringatan Format</p>
									<p className='text-xl font-black text-amber-900'>{preview.stats.warningCount}</p>
								</button>
							</div>

							{/* Konten Preview */}
							<div className='bg-white border-[3px] border-[#0D0D0D] overflow-hidden'>
								{activePreviewTab === 'updates' && (
									<div className='max-h-72 overflow-y-auto divide-y-2 divide-black/10'>
										{preview.updates.length === 0 ? (
											<div className='p-8 text-center text-gray-500 font-bold'>
												Tidak ada pembaruan biodata yang terdeteksi dari file ini.
											</div>
										) : (
											preview.updates.map((item) => {
												const isExpanded = expandedStudentId === item.id;
												return (
													<div key={`${item.id}-${item.rowNumber}`} className='p-3 hover:bg-yellow-50/60'>
														<div className='flex flex-wrap items-center justify-between gap-2'>
															<div>
																<span className='font-black text-sm text-[#0D0D0D]'>{item.nama_lengkap}</span>
																<span className='ml-2 px-2 py-0.5 bg-cyan-100 border border-black text-[10px] font-black uppercase'>
																	Cocok via {item.matchMethod}
																</span>
																{item.warnings.length > 0 && (
																	<span className='ml-2 px-2 py-0.5 bg-amber-200 border border-black text-[10px] font-black uppercase'>
																		⚠ {item.warnings.length} Peringatan
																	</span>
																)}
															</div>
															<div className='flex items-center gap-1.5'>
																{item.isManualMatch && (
																	<button
																		type='button'
																		onClick={() => handlePairManualStudent(item.rowNumber, '')}
																		className='px-2 py-1 bg-rose-100 hover:bg-rose-200 border border-black text-[10px] font-black uppercase cursor-pointer'>
																		Lepas Pasangan
																	</button>
																)}
																<button
																	type='button'
																	onClick={() => setExpandedStudentId(isExpanded ? null : item.id)}
																	className='px-2.5 py-1 bg-white border border-black text-[11px] font-black uppercase cursor-pointer'>
																	{isExpanded ? 'Tutup Detail' : `${item.changes.length} Kolom Berubah`}
																</button>
															</div>
														</div>

														{/* Ringkasan chip perubahan */}
														<div className='flex flex-wrap gap-1.5 mt-2'>
															{(isExpanded ? item.changes : item.changes.slice(0, 5)).map((ch) => (
																<span
																	key={ch.field}
																	className={`px-2 py-0.5 border border-black/50 text-[11px] font-bold ${
																		ch.isClear ? 'bg-rose-100 text-rose-900' : 'bg-emerald-50 text-emerald-950'
																	}`}>
																	<b>{ch.label}:</b> {ch.oldValue} → {ch.newValue}
																</span>
															))}
															{!isExpanded && item.changes.length > 5 && (
																<span className='px-2 py-0.5 bg-gray-100 text-[11px] font-black'>
																	+{item.changes.length - 5} kolom lagi
																</span>
															)}
														</div>
													</div>
												);
											})
										)}
									</div>
								)}

								{activePreviewTab === 'new' && (
									<div className='p-4 space-y-3 max-h-72 overflow-y-auto'>
										{preview.newCandidates.length === 0 ? (
											<p className='text-center text-gray-500 font-bold py-4'>
												Tidak ada baris siswa yang belum cocok atau siswa baru.
											</p>
										) : (
											<>
												<div className='p-3 bg-amber-100 border-2 border-black flex flex-wrap items-center justify-between gap-2'>
													<div className='text-xs font-bold text-amber-950'>
														<span className='font-black uppercase block'>Konfirmasi Siswa Baru atau Pasangkan ke Siswa Lama</span>
														Jika nama di Excel berbeda tipis dan NIS/NISN juga berubah, pilih siswa lama di dropdown <b>Pasangkan ke Siswa</b>. Centang hanya jika memang siswa baru.
													</div>
													<button
														type='button'
														onClick={toggleAllNewCandidates}
														className='px-3 py-1.5 bg-white border-2 border-black text-xs font-black uppercase cursor-pointer'>
														{selectedNewRows.size === preview.newCandidates.length ? 'Batal Pilih Semua' : 'Pilih Semua Baru'}
													</button>
												</div>

												<div className='divide-y border-2 border-black'>
													{preview.newCandidates.map((cand) => {
														const checked = selectedNewRows.has(cand.rowNumber);
														const suggestedIds = new Set((cand.suggestions || []).map((s) => String(s.id)));
														const otherStudents = unmatchedStudentsForPairing.filter(
															(s) => !suggestedIds.has(String(s.id))
														);
														const topSuggestion = cand.suggestions?.[0] || null;

														return (
															<div
																key={cand.rowNumber}
																className={`p-3 space-y-2 ${checked ? 'bg-lime-50' : 'bg-white'}`}>
																<div className='flex flex-wrap items-center justify-between gap-3'>
																	<label className='flex items-center gap-3 cursor-pointer'>
																		<input
																			type='checkbox'
																			checked={checked}
																			onChange={() => toggleNewCandidate(cand.rowNumber)}
																			className='w-4 h-4 accent-black'
																		/>
																		<div>
																			<p className='font-black text-sm text-[#0D0D0D]'>{cand.nama_lengkap}</p>
																			<p className='text-[11px] font-bold text-gray-600'>
																				Baris #{cand.rowNumber} • Absen: {cand.nomor_absen ?? '-'} • NIS: {cand.nis || '-'} • NISN: {cand.nisn || '-'} • {cand.jenis_kelamin}
																			</p>
																		</div>
																	</label>

																	<span className='px-2 py-0.5 bg-[#A3E635] border border-black text-[10px] font-black uppercase flex items-center gap-1'>
																		<UserPlus className='w-3 h-3' /> Baru
																	</span>
																</div>

																{/* Pasangkan manual ke siswa lama jika sebenarnya siswa eksisting */}
																<div className='pl-7 flex flex-col sm:flex-row sm:items-center gap-2'>
																	<span className='text-[11px] font-black uppercase text-gray-700 flex items-center gap-1 shrink-0'>
																		<Link2 className='w-3.5 h-3.5 text-teal-700' />
																		Atau Pasangkan ke Siswa Lama:
																	</span>
																	<select
																		aria-label={`Pasangkan ${cand.nama_lengkap}`}
																		value=''
																		onChange={(e) => handlePairManualStudent(cand.rowNumber, e.target.value)}
																		className='flex-1 px-2.5 py-1.5 bg-[#FFF5F0] border-2 border-black text-xs font-bold'>
																		<option value=''>
																			-- Biarkan Sebagai Siswa Baru --
																		</option>
																		{cand.suggestions?.length > 0 && (
																			<optgroup label='Saran Kemiripan Nama / Absen'>
																				{cand.suggestions.map((sg) => (
																					<option key={sg.id} value={sg.id}>
																						⭐ {sg.nama_lengkap} (Absen {sg.nomor_absen ?? '-'} • NIS {sg.nis || '-'})
																					</option>
																				))}
																			</optgroup>
																		)}
																		{otherStudents.length > 0 && (
																			<optgroup label='Siswa Lain di Rombel'>
																				{otherStudents.map((st) => (
																					<option key={st.id} value={st.id}>
																						{st.nama_lengkap} (Absen {st.nomor_absen ?? '-'} • NIS {st.nis || '-'})
																					</option>
																				))}
																			</optgroup>
																		)}
																	</select>
																	{topSuggestion && (
																		<button
																			type='button'
																			onClick={() => handlePairManualStudent(cand.rowNumber, topSuggestion.id)}
																			className='px-2.5 py-1.5 bg-cyan-200 hover:bg-cyan-300 border border-black text-[11px] font-black uppercase cursor-pointer shrink-0'>
																			Pasangkan ke {topSuggestion.nama_lengkap}
																		</button>
																	)}
																</div>
															</div>
														);
													})}
												</div>
											</>
										)}
									</div>
								)}

								{activePreviewTab === 'skipped' && (
									<div className='p-4 space-y-3 max-h-72 overflow-y-auto'>
										{preview.warnings.length > 0 && (
											<div className='space-y-1.5'>
												<h4 className='font-black text-xs uppercase text-amber-900'>Peringatan Format Data</h4>
												{preview.warnings.map((w, i) => (
													<div key={i} className='p-2.5 bg-amber-50 border border-amber-400 text-xs font-bold text-amber-950'>
														Baris #{w.rowNumber} ({w.nama}): {w.messages.join(' | ')}
													</div>
												))}
											</div>
										)}

										{preview.skipped.length > 0 && (
											<div className='space-y-2'>
												<h4 className='font-black text-xs uppercase text-rose-900'>Baris Dilewati / Ambigu</h4>
												{preview.skipped.map((sk) => (
													<div key={sk.rowNumber} className='p-2.5 bg-rose-50 border border-rose-400 text-xs font-bold text-rose-950 space-y-2'>
														<div>
															Baris #{sk.rowNumber} ({sk.nama}): {sk.reason}
														</div>
														{sk.canPairManually && (
															<div className='flex flex-wrap items-center gap-2'>
																<span className='text-[11px] font-black uppercase'>Pilih Siswa Tujuan:</span>
																<select
																	value=''
																	onChange={(e) => handlePairManualStudent(sk.rowNumber, e.target.value)}
																	className='px-2 py-1 bg-white border border-black text-xs font-bold'>
																	<option value=''>-- Pilih Siswa di Rombel --</option>
																	{(sk.suggestions?.length ? sk.suggestions : unmatchedStudentsForPairing).map((opt) => (
																		<option key={opt.id} value={opt.id}>
																			{opt.nama_lengkap} (Absen {opt.nomor_absen ?? '-'} • NIS {opt.nis || '-'})
																		</option>
																	))}
																</select>
															</div>
														)}
													</div>
												))}
											</div>
										)}

										{preview.warnings.length === 0 && preview.skipped.length === 0 && (
											<p className='text-center text-gray-500 font-bold py-4'>
												Tidak ada baris yang dilewati maupun peringatan format.
											</p>
										)}
									</div>
								)}
							</div>
						</>
					)}
				</div>

				{/* Footer */}
				<div className='px-5 py-4 bg-white border-t-[4px] border-[#0D0D0D] flex flex-wrap items-center justify-between gap-3'>
					<div className='text-xs font-bold text-gray-700'>
						{fileName ? (
							<span>
								Ringkasan eksekusi: <b>{preview.updates.length}</b> siswa diperbarui,{' '}
								<b>{selectedCreates.length}</b> siswa baru dikonfirmasi.
							</span>
						) : (
							<span>Download template atau upload file Excel/CSV untuk mulai.</span>
						)}
					</div>

					<div className='flex items-center gap-2.5'>
						<button
							type='button'
							disabled={saving}
							onClick={onClose}
							className='px-4 py-2.5 bg-white hover:bg-gray-100 border-[2.5px] border-[#0D0D0D] text-xs font-black uppercase cursor-pointer'>
							Batal
						</button>
						<button
							type='button'
							disabled={saving || (preview.updates.length === 0 && selectedCreates.length === 0)}
							onClick={handleApplyImport}
							className='px-5 py-2.5 bg-[#0D0D0D] hover:bg-gray-800 text-white border-[2.5px] border-[#0D0D0D] text-xs font-black uppercase shadow-[2px_2px_0_#000] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer'>
							{saving ? (
								<>
									<RefreshCw className='w-4 h-4 animate-spin' />
									<span>Menyimpan...</span>
								</>
							) : (
								<>
									<Check className='w-4 h-4' />
									<span>
										Terapkan ({preview.updates.length} Update
										{selectedCreates.length > 0 ? ` + ${selectedCreates.length} Baru` : ''})
									</span>
								</>
							)}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
