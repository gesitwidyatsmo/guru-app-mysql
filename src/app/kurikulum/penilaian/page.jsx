'use client';

import { useState, useEffect, useMemo } from 'react';
import Loader from '@/app/components/loading';
import { createClient } from '@/utils/supabase/client';
import { useAcademic } from '@/context/AcademicContext';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DEFAULT_PROFIL_SEKOLAH, drawKopSuratPDF } from '@/lib/pdfKopSurat';
import AcademicPeriodChip from '@/app/components/AcademicPeriodChip';
import {
	buildCategorizedAssignments,
	buildTaskCompletionSummary,
	calculateStudentGradesList,
	getActiveGradedScoreRows,
	getStandardCategoryLabel,
	getTaskDisplayTitle,
	isNonAcademicTask,
	isOnlineTaskId,
	isValidScore,
	resolveTaskKkm,
} from '@/lib/penilaianUtils';
import { DEFAULT_KKTP_BY_TINGKAT, extractTingkatRoman } from '@/utils/erapor';

export default function KurikulumPenilaianPage() {
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, isLoading: isAcademicLoading } = useAcademic();
	const [tasks, setTasks] = useState([]);
	const [kelasList, setKelasList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [siswaList, setSiswaList] = useState([]);
	const [kktpList, setKktpList] = useState([]);
	const [schoolProfile, setSchoolProfile] = useState(DEFAULT_PROFIL_SEKOLAH);
	const [loading, setLoading] = useState(true);

	const [activeTab, setActiveTab] = useState('tugas'); // 'tugas' | 'leger'
	const [filterKelas, setFilterKelas] = useState('');
	const [filterMapel, setFilterMapel] = useState('Semua');
	const [filterKategori, setFilterKategori] = useState('Semua');
	const [filterSumber, setFilterSumber] = useState('Semua');
	const [filterKetuntasan, setFilterKetuntasan] = useState('Semua');
	const [searchQuery, setSearchQuery] = useState('');
	const [boyongAudit, setBoyongAudit] = useState({ open: false, loading: false, cleaning: false, items: [], zeroScoreRows: 0 });

	useEffect(() => {
		if (isAcademicLoading || !tahunAjar || !semester) return;
		const fetchPenilaianData = async () => {
			try {
				setLoading(true);
				const supabase = createClient();

				const [resTasks, resKelas, resMapel, resSiswa, resProfil, resKktp] = await Promise.all([
					supabase
						.from('nilai_tugas')
						.select('*, users!nilai_tugas_guru_id_fkey(nama_lengkap, username), nilai_siswa(id, nilai, siswa_id, nama_siswa)')
						.eq('tahun_ajar', tahunAjar)
						.eq('semester', semester)
						.order('tanggal', { ascending: false }),
					supabase.from('kelas').select('id, nama_kelas').order('nama_kelas', { ascending: true }),
					supabase.from('mapel').select('id, mapel').order('mapel', { ascending: true }),
					supabase.from('siswa').select('id, nama_lengkap, nis, kelas, status').eq('status', 'Aktif').order('nama_lengkap', { ascending: true }),
					fetch('/api/settings?key=profil_sekolah').catch(() => ({ ok: false })),
					fetch(`/api/kktp?tahun_ajar=${encodeURIComponent(tahunAjar)}&semester=${semester}`).catch(() => ({ ok: false })),
				]);

				setTasks(resTasks.data || []);
				const kData = resKelas.data || [];
				setKelasList(kData);
				if (kData.length > 0) {
					setFilterKelas((prev) => prev || kData[0].nama_kelas);
				}
				setMapelList(resMapel.data || []);
				setSiswaList(resSiswa.data || []);

				if (resProfil && resProfil.ok) {
					const pData = await resProfil.json();
					if (pData?.value && typeof pData.value === 'object') {
						setSchoolProfile({ ...DEFAULT_PROFIL_SEKOLAH, ...pData.value });
					}
				}
				if (resKktp && resKktp.ok) {
					const kktpData = await resKktp.json();
					setKktpList(Array.isArray(kktpData) ? kktpData : []);
				}
			} catch (err) {
				console.error('Gagal memuat rekap nilai:', err);
				Swal.fire('Terjadi Kesalahan', 'Gagal memuat data penilaian.', 'error');
			} finally {
				setLoading(false);
			}
		};

		fetchPenilaianData();
	}, [isAcademicLoading, tahunAjar, semester]);

	// Peta KKTP dinamis berdasarkan mapel + tingkat kelas
	const kktpMap = useMemo(() => {
		const map = {};
		kktpList.forEach((item) => {
			const tingkat = String(item.tingkat_kelas || '').toUpperCase().trim();
			const val = Number(item.nilai_kktp);
			if (!tingkat || Number.isNaN(val)) return;
			if (item.mapel?.mapel) {
				map[`${String(item.mapel.mapel).toLowerCase().trim()}_${tingkat}`] = val;
			}
			if (item.mapel_id) {
				map[`${String(item.mapel_id).toLowerCase().trim()}_${tingkat}`] = val;
			}
		});
		return map;
	}, [kktpList]);

	const activeTingkat = useMemo(() => extractTingkatRoman(filterKelas || ''), [filterKelas]);
	const defaultKelasKKTP = DEFAULT_KKTP_BY_TINGKAT[activeTingkat] || 75;

	const getMapelKKTP = (mapelObj) => {
		const byName = mapelObj?.mapel ? kktpMap[`${String(mapelObj.mapel).toLowerCase().trim()}_${activeTingkat}`] : undefined;
		const byId = mapelObj?.id ? kktpMap[`${String(mapelObj.id).toLowerCase().trim()}_${activeTingkat}`] : undefined;
		return byId ?? byName ?? defaultKelasKKTP;
	};

	const activeStudentsByKelas = useMemo(() => {
		const map = new Map();
		siswaList.forEach((s) => {
			if (!s?.kelas) return;
			if (!map.has(s.kelas)) map.set(s.kelas, []);
			map.get(s.kelas).push(s);
		});
		return map;
	}, [siswaList]);

	// Ringkasan siswa ternilai, belum dinilai, dan di bawah KKM untuk setiap tugas
	const taskSummaryById = useMemo(() => {
		const map = new Map();
		tasks.forEach((t) => {
			const activeStudents = activeStudentsByKelas.get(t.kelas) || [];
			const taskKkm = resolveTaskKkm({ kelas: t.kelas, mapel: t.mapel, kktpMap });
			const summary = buildTaskCompletionSummary({
				activeStudents: activeStudents.length > 0 || siswaList.length > 0 ? activeStudents : [],
				scores: t.nilai_siswa || [],
				kkm: taskKkm,
			});
			map.set(String(t.tugas_id || t.id), summary);
		});
		return map;
	}, [tasks, activeStudentsByKelas, kktpMap, siswaList.length]);

	// Filter tasks list
	const filteredTasks = useMemo(() => {
		return tasks.filter((t) => {
			const matchKelas = !filterKelas || filterKelas === 'Semua' || t.kelas === filterKelas;
			const matchMapel = filterMapel === 'Semua' || t.mapel === filterMapel;
			const stdKat = getStandardCategoryLabel(t);
			const matchKat = filterKategori === 'Semua' || stdKat === filterKategori;
			const isOnline = isOnlineTaskId(t.tugas_id);
			const matchSumber =
				filterSumber === 'Semua' ||
				(filterSumber === 'Online' && isOnline) ||
				(filterSumber === 'Manual' && !isOnline);
			const summary = taskSummaryById.get(String(t.tugas_id || t.id));
			const matchKetuntasan =
				filterKetuntasan === 'Semua' ||
				(filterKetuntasan === 'BelumLengkap' && summary && summary.unscoredCount > 0) ||
				(filterKetuntasan === 'DiBawahKKM' && summary && summary.belowKkmCount > 0);

			const q = searchQuery.toLowerCase();
			const title = getTaskDisplayTitle(t, '').toLowerCase();
			const matchQuery =
				!q ||
				title.includes(q) ||
				t.deskripsi?.toLowerCase().includes(q) ||
				t.kategori?.toLowerCase().includes(q) ||
				t.mapel?.toLowerCase().includes(q) ||
				t.users?.nama_lengkap?.toLowerCase().includes(q);
			return matchKelas && matchMapel && matchKat && matchSumber && matchKetuntasan && matchQuery;
		});
	}, [tasks, filterKelas, filterMapel, filterKategori, filterSumber, filterKetuntasan, searchQuery, taskSummaryById]);

	const handleOpenBoyongAudit = async () => {
		setBoyongAudit((prev) => ({ ...prev, open: true, loading: true }));
		try {
			const params = new URLSearchParams();
			if (tahunAjar) params.set('tahun_ajar', tahunAjar);
			if (semester) params.set('semester', String(semester));
			if (filterKelas && filterKelas !== 'Semua') params.set('kelas', filterKelas);
			const res = await fetch(`/api/penilaian/cleanup-boyong?${params.toString()}`, { cache: 'no-store' });
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Gagal memuat audit siswa boyong');
			setBoyongAudit({
				open: true,
				loading: false,
				cleaning: false,
				items: data.items || [],
				zeroScoreRows: data.zeroScoreRows || 0,
			});
		} catch (err) {
			setBoyongAudit((prev) => ({ ...prev, loading: false }));
			Swal.fire('Gagal Audit', err.message, 'error');
		}
	};

	const handleCleanBoyongRows = async (onlyZero = true) => {
		const targetItems = onlyZero ? boyongAudit.items.filter((i) => i.nilai === 0) : boyongAudit.items;
		if (targetItems.length === 0) return;
		const conf = await Swal.fire({
			title: `Bersihkan ${targetItems.length} Entri Nilai Boyong?`,
			text: onlyZero
				? 'Hanya entri nilai 0 milik siswa berstatus Boyong/Non-Aktif yang akan dihapus dari tugas.'
				: 'Seluruh entri nilai siswa berstatus Boyong/Non-Aktif pada daftar ini akan dihapus dari tugas.',
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#E8451A',
			confirmButtonText: 'Ya, Bersihkan',
			cancelButtonText: 'Batal',
		});
		if (!conf.isConfirmed) return;

		setBoyongAudit((prev) => ({ ...prev, cleaning: true }));
		try {
			const res = await fetch('/api/penilaian/cleanup-boyong', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ids: targetItems.map((i) => i.id) }),
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Gagal membersihkan data');
			const deletedSet = new Set(targetItems.map((i) => i.id));
			setTasks((prev) =>
				prev.map((t) => ({
					...t,
					nilai_siswa: (t.nilai_siswa || []).filter((ns) => !deletedSet.has(ns.id)),
				}))
			);
			const remaining = boyongAudit.items.filter((i) => !deletedSet.has(i.id));
			setBoyongAudit((prev) => ({
				...prev,
				cleaning: false,
				items: remaining,
				zeroScoreRows: remaining.filter((i) => i.nilai === 0).length,
			}));
			Swal.fire('Berhasil!', data.message || `${targetItems.length} entri dibersihkan.`, 'success');
		} catch (err) {
			setBoyongAudit((prev) => ({ ...prev, cleaning: false }));
			Swal.fire('Gagal', err.message, 'error');
		}
	};

	// Leger Nilai Data Generation (Aturan Dua Tingkat: Tingkat 1 kosong=0 + Tingkat 2 bobot Formatif/Sumatif/SAS)
	const legerData = useMemo(() => {
		if (!filterKelas || filterKelas === 'Semua') return [];
		const siswaInKelas = siswaList.filter((s) => s.kelas === filterKelas);
		if (siswaInKelas.length === 0) return [];

		const activeStudentIds = siswaInKelas.map((s) => s.id);
		const scoresByStudentAndMapel = new Map();

		mapelList.forEach((m) => {
			const relevantTasks = tasks.filter(
				(t) => t.kelas === filterKelas && t.mapel === m.mapel && !isNonAcademicTask(t)
			);
			if (relevantTasks.length === 0) return;

			const relevantScores = [];
			relevantTasks.forEach((t) => {
				(t.nilai_siswa || []).forEach((ns) => {
					if (ns?.siswa_id !== undefined && ns?.siswa_id !== null) {
						relevantScores.push({
							tugas_id: t.tugas_id,
							siswa_id: String(ns.siswa_id),
							nilai: ns.nilai,
						});
					}
				});
			});

			const assignments = buildCategorizedAssignments(relevantTasks, relevantScores, { activeStudentIds });
			const calculated = calculateStudentGradesList({
				siswaList: siswaInKelas.map((s) => ({ siswa_id: s.id })),
				assignments,
				bobot: { harian: 50, sumatif: 25, uas: 25 },
				calcMethod: 'persentase',
				convertConfig: { useConversion: false },
				countMissingAsZero: true,
			});

			const mapelScoreMap = new Map();
			calculated.forEach((res) => {
				mapelScoreMap.set(String(res.siswa_id), Math.round(res.finalOrig));
			});
			scoresByStudentAndMapel.set(m.mapel, mapelScoreMap);
		});

		return siswaInKelas.map((siswa, idx) => {
			const nilaiPerMapel = {};
			let totalNilai = 0;
			let mapelCount = 0;

			mapelList.forEach((m) => {
				const mapelScoreMap = scoresByStudentAndMapel.get(m.mapel);
				if (!mapelScoreMap) {
					nilaiPerMapel[m.mapel] = '-';
					return;
				}
				const avg = mapelScoreMap.get(String(siswa.id)) ?? 0;
				nilaiPerMapel[m.mapel] = avg;
				totalNilai += avg;
				mapelCount += 1;
			});

			const rataRata = mapelCount > 0 ? (totalNilai / mapelCount).toFixed(1) : '-';

			return {
				no: idx + 1,
				nama: siswa.nama_lengkap,
				nis: siswa.nis || '-',
				nilaiPerMapel,
				rataRata,
			};
		});
	}, [filterKelas, siswaList, mapelList, tasks]);

	// Ekspor Leger ke Excel
	const exportLegerExcel = () => {
		try {
			const exportRows = legerData.map((row) => {
				const res = {
					No: row.no,
					NIS: row.nis,
					'Nama Siswa': row.nama,
				};
				mapelList.forEach((m) => {
					res[m.mapel] = row.nilaiPerMapel[m.mapel];
				});
				res['Rata-Rata'] = row.rataRata;
				return res;
			});

			const ws = XLSX.utils.json_to_sheet(exportRows);
			const wb = XLSX.utils.book_new();
			XLSX.utils.book_append_sheet(wb, ws, `Leger_${filterKelas}`);
			const taLabel = (tahunAjar || tahunAjarAktif || '2026-2027').replace(/\//g, '-');
			XLSX.writeFile(wb, `Leger_Nilai_${filterKelas}_${taLabel}.xlsx`);

			Swal.fire('Berhasil!', 'Leger nilai berhasil diekspor ke Excel.', 'success');
		} catch (err) {
			Swal.fire('Gagal Ekspor', err.message, 'error');
		}
	};

	// Ekspor Leger ke PDF
	const exportLegerPDF = () => {
		try {
			const doc = new jsPDF('landscape');
			drawKopSuratPDF(doc, schoolProfile);

			doc.setFont('helvetica', 'bold');
			doc.setFontSize(13);
			doc.text(`LEGER NILAI HASIL BELAJAR SISWA - KELAS ${filterKelas.toUpperCase()}`, 148, 48, { align: 'center' });

			doc.setFont('helvetica', 'normal');
			doc.setFontSize(10);
			doc.text(`Tahun Ajaran: ${tahunAjar || tahunAjarAktif || '2026/2027'} | Semester: ${semester || semesterAktif || '1'} | Acuan KKTP Standar: ${defaultKelasKKTP}`, 148, 54, { align: 'center' });

			const head = [['No', 'NIS', 'Nama Siswa', ...mapelList.map((m) => m.mapel), 'Rata2']];
			const body = legerData.map((row) => [
				row.no,
				row.nis,
				row.nama,
				...mapelList.map((m) => row.nilaiPerMapel[m.mapel]),
				row.rataRata,
			]);

			autoTable(doc, {
				startY: 60,
				head,
				body,
				theme: 'grid',
				headStyles: { fillColor: [245, 158, 11], textColor: [0, 0, 0], fontStyle: 'bold' },
				styles: { fontSize: 7, cellPadding: 1.5 },
			});

			doc.save(`Leger_Nilai_${filterKelas}_PDF.pdf`);
			Swal.fire('Berhasil!', 'Leger nilai PDF berhasil diunduh.', 'success');
		} catch (err) {
			Swal.fire('Gagal Ekspor', err.message, 'error');
		}
	};

	if (loading) return <Loader text='Memuat Rekapitulasi & Leger Nilai...' />;

	return (
		<div className='space-y-6'>
			{/* HEADER */}
			<div className='bg-amber-300 border-3 border-black rounded-2xl p-6 shadow-[5px_5px_0px_0px_#0D0D0D] flex flex-col md:flex-row md:items-center justify-between gap-4'>
				<div>
					<div className='flex items-center gap-2 mb-1'>
						<span className='px-2 py-0.5 bg-black text-amber-300 text-[10px] font-black uppercase rounded'>
							Supervisi & Evaluasi
						</span>
					</div>
					<h1 className='text-2xl sm:text-3xl font-black text-black tracking-tight flex items-center gap-2'>
						<span>📊</span> Rekapitulasi & Leger Nilai
					</h1>
					<p className='text-xs sm:text-sm font-bold text-black/80 mt-1 max-w-2xl'>
						Pemeriksaan kepatuhan setor nilai guru, capaian ketuntasan belajar (KKTP), dan penerbitan matriks Leger Nilai kelas.
					</p>
				</div>
				<div className='flex items-center gap-3 shrink-0'>
					<AcademicPeriodChip />
				</div>
			</div>

			{/* TAB SWITCHER */}
			<div className='bg-white border-3 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col sm:flex-row items-center justify-between gap-4'>
				<div className='bg-[#FEF08A] p-1 border-2 border-black rounded-xl flex items-center shadow-[2px_2px_0px_0px_#0D0D0D] w-full sm:w-auto'>
					<button
						onClick={() => setActiveTab('tugas')}
						className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-black uppercase transition-all ${
							activeTab === 'tugas' ? 'bg-black text-white' : 'text-black hover:bg-yellow-200'
						}`}>
						📝 Monitoring Entri Nilai Guru
					</button>
					<button
						onClick={() => setActiveTab('leger')}
						className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-black uppercase transition-all ${
							activeTab === 'leger' ? 'bg-black text-white' : 'text-black hover:bg-yellow-200'
						}`}>
						📑 Matriks Leger Nilai Rombel
					</button>
				</div>

				<div className='flex items-center gap-2 w-full sm:w-auto'>
					<label className='text-xs font-black uppercase shrink-0'>Pilih Rombel:</label>
					<select
						value={filterKelas}
						onChange={(e) => setFilterKelas(e.target.value)}
						className='px-3.5 py-2 border-2 border-black rounded-xl text-xs font-bold bg-[#FFFDF0] focus:outline-none'>
						{activeTab === 'tugas' && <option value='Semua'>Semua Kelas</option>}
						{kelasList.map((k) => (
							<option key={k.id} value={k.nama_kelas}>
								{k.nama_kelas}
							</option>
						))}
					</select>
				</div>
			</div>

			{/* TAB 1: MONITORING TUGAS & ENTRI NILAI GURU */}
			{activeTab === 'tugas' && (
				<div className='space-y-4'>
					<div className='bg-white border-3 border-black rounded-2xl p-5 shadow-[4px_4px_0px_0px_#0D0D0D] space-y-4'>
						<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-black pb-3'>
							<h2 className='text-base sm:text-lg font-black flex items-center gap-2'>
								<span>📋</span> Daftar Penilaian & Tugas Masuk ({filteredTasks.length})
							</h2>
							<button
								type='button'
								onClick={handleOpenBoyongAudit}
								className='px-3 py-1.5 bg-[#FEF08A] hover:bg-[#F5C518] border-2 border-black rounded-xl text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer self-start sm:self-auto'>
								🧹 Audit Nilai Siswa Boyong
							</button>
						</div>

						{/* Bar Filter Monitoring */}
						<div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 bg-[#FFFDF0] p-3 border-2 border-black rounded-xl'>
							<input
								type='text'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								placeholder='Cari judul, guru, mapel...'
								className='px-3 py-2 border-2 border-black rounded-lg text-xs font-bold bg-white focus:outline-none'
							/>
							<select
								value={filterMapel}
								onChange={(e) => setFilterMapel(e.target.value)}
								className='px-3 py-2 border-2 border-black rounded-lg text-xs font-bold bg-white cursor-pointer focus:outline-none'>
								<option value='Semua'>Semua Mapel</option>
								{mapelList.map((m) => (
									<option key={m.id || m.mapel} value={m.mapel}>
										{m.mapel}
									</option>
								))}
							</select>
							<select
								value={filterKategori}
								onChange={(e) => setFilterKategori(e.target.value)}
								className='px-3 py-2 border-2 border-black rounded-lg text-xs font-bold bg-white cursor-pointer focus:outline-none'>
								<option value='Semua'>Semua Kategori</option>
								<option value='Formatif'>Formatif</option>
								<option value='Sumatif'>Sumatif</option>
								<option value='SAS'>SAS</option>
							</select>
							<select
								value={filterSumber}
								onChange={(e) => setFilterSumber(e.target.value)}
								className='px-3 py-2 border-2 border-black rounded-lg text-xs font-bold bg-white cursor-pointer focus:outline-none'>
								<option value='Semua'>Manual &amp; Online</option>
								<option value='Manual'>Tugas Manual</option>
								<option value='Online'>Tugas Online</option>
							</select>
							<select
								value={filterKetuntasan}
								onChange={(e) => setFilterKetuntasan(e.target.value)}
								className='px-3 py-2 border-2 border-black rounded-lg text-xs font-bold bg-white cursor-pointer focus:outline-none'>
								<option value='Semua'>Semua Status</option>
								<option value='BelumLengkap'>Ada Siswa Belum Dinilai</option>
								<option value='DiBawahKKM'>Ada Nilai &lt; KKM</option>
							</select>
						</div>

						{/* Panel Audit Nilai Siswa Boyong / Non-Aktif */}
						{boyongAudit.open && (
							<div className='border-2 border-black rounded-xl bg-rose-50/70 p-4 space-y-3'>
								<div className='flex flex-wrap items-center justify-between gap-2'>
									<div>
										<h3 className='text-sm font-black text-black uppercase'>
											Audit Nilai Siswa Boyong / Non-Aktif ({boyongAudit.items.length} Entri)
										</h3>
										<p className='text-[11px] font-bold text-gray-700'>
											Menemukan {boyongAudit.zeroScoreRows} entri bernilai 0 milik siswa berstatus selain Aktif pada periode ini.
										</p>
									</div>
									<div className='flex flex-wrap items-center gap-2'>
										{boyongAudit.zeroScoreRows > 0 && (
											<button
												type='button'
												disabled={boyongAudit.cleaning}
												onClick={() => handleCleanBoyongRows(true)}
												className='px-3 py-1.5 bg-[#E8451A] text-white border-2 border-black rounded-lg text-xs font-black cursor-pointer disabled:opacity-50'>
												Hapus Nilai 0 Boyong ({boyongAudit.zeroScoreRows})
											</button>
										)}
										{boyongAudit.items.length > 0 && (
											<button
												type='button'
												disabled={boyongAudit.cleaning}
												onClick={() => handleCleanBoyongRows(false)}
												className='px-3 py-1.5 bg-white hover:bg-rose-200 text-rose-900 border-2 border-black rounded-lg text-xs font-black cursor-pointer disabled:opacity-50'>
												Bersihkan Semua ({boyongAudit.items.length})
											</button>
										)}
										<button
											type='button'
											onClick={() => setBoyongAudit((prev) => ({ ...prev, open: false }))}
											className='px-2.5 py-1.5 bg-black text-white rounded-lg text-xs font-black cursor-pointer'>
											Tutup
										</button>
									</div>
								</div>

								{boyongAudit.loading ? (
									<p className='text-xs font-bold text-gray-600'>Memeriksa database...</p>
								) : boyongAudit.items.length === 0 ? (
									<p className='text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-500 rounded-lg px-3 py-2'>
										✓ Bersih! Tidak ada entri nilai tersisa untuk siswa boyong/non-aktif.
									</p>
								) : (
									<div className='max-h-48 overflow-y-auto border-2 border-black rounded-lg bg-white divide-y divide-gray-200 text-xs'>
										{boyongAudit.items.map((item) => (
											<div key={item.id} className='px-3 py-2 flex flex-wrap items-center justify-between gap-2'>
												<div>
													<span className='font-black text-black'>{item.nama_siswa}</span>
													<span className='ml-1.5 px-1.5 py-0.5 bg-rose-200 border border-black rounded text-[10px] font-black uppercase'>
														{item.status_siswa}
													</span>
													<span className='text-gray-600 font-bold ml-2'>
														{item.kelas} • {item.mapel} • {item.judul_tugas}
													</span>
												</div>
												<span className='font-mono font-black px-2 py-0.5 bg-amber-100 border border-black rounded'>
													Nilai: {item.nilai ?? '-'}
												</span>
											</div>
										))}
									</div>
								)}
							</div>
						)}

						<div className='overflow-x-auto'>
							<table className='w-full text-left border-collapse'>
								<thead>
									<tr className='border-b-2 border-black bg-amber-100 text-[11px] font-black uppercase text-black'>
										<th className='py-3 px-3'>Tanggal</th>
										<th className='py-3 px-3'>Judul Penilaian</th>
										<th className='py-3 px-3'>Kelas / Mapel</th>
										<th className='py-3 px-3'>Guru Pengampu</th>
										<th className='py-3 px-3'>Siswa &amp; Ketuntasan</th>
										<th className='py-3 px-3'>Rata-Rata / KKM</th>
									</tr>
								</thead>
								<tbody className='divide-y-2 divide-gray-100 text-xs font-bold'>
									{filteredTasks.length === 0 ? (
										<tr>
											<td colSpan={6} className='text-center py-8 text-gray-500'>
												Belum ada penilaian yang tercatat untuk filter ini.
											</td>
										</tr>
									) : (
										filteredTasks.map((t, idx) => {
											const activeClassIds = siswaList
												.filter((s) => s.kelas === t.kelas)
												.map((s) => String(s.id));
											const hasSiswaMaster = siswaList.length > 0;
											const uniqueActiveScores = getActiveGradedScoreRows(
												t.nilai_siswa || [],
												hasSiswaMaster ? activeClassIds : null
											);
											const scoredCount = uniqueActiveScores.length;
											const activeTotal = activeClassIds.length;
											const totalScores = uniqueActiveScores.reduce((acc, curr) => acc + Number(curr.nilai), 0);
											const avgScore = scoredCount > 0 ? (totalScores / scoredCount).toFixed(1) : '-';
											const isOnline = isOnlineTaskId(t.tugas_id);
											const taskTitle = getTaskDisplayTitle(t, '-');
											const taskSummary = taskSummaryById.get(String(t.tugas_id || t.id));
											const taskKkm = taskSummary?.kkm ?? resolveTaskKkm({ kelas: t.kelas, mapel: t.mapel, kktpMap });

											return (
												<tr key={t.tugas_id || t.id || idx} className='hover:bg-amber-50/60 transition-colors'>
													<td className='py-3 px-3 font-mono font-bold'>{t.tanggal}</td>
													<td className='py-3 px-3'>
														<div className='flex flex-wrap items-center gap-1.5'>
															<span className='font-black text-black'>{taskTitle}</span>
															{isOnline && (
																<span className='px-1.5 py-0.5 bg-blue-100 border border-blue-400 rounded text-[10px] font-black text-blue-900 uppercase'>
																	Online
																</span>
															)}
														</div>
														<span className='text-[10px] text-gray-500 uppercase font-mono block'>
															{getStandardCategoryLabel(t)}{!isOnline && t.deskripsi ? ` • ${t.deskripsi}` : ''}
														</span>
													</td>
													<td className='py-3 px-3'>
														<span className='px-2 py-0.5 bg-sky-100 border border-sky-400 rounded text-sky-950 font-black inline-block mr-1'>
															{t.kelas}
														</span>
														<span className='px-2 py-0.5 bg-amber-100 border border-amber-400 rounded text-amber-950 font-black inline-block'>
															{t.mapel}
														</span>
													</td>
													<td className='py-3 px-3 font-black text-black'>
														{t.users?.nama_lengkap || 'Guru'}
													</td>
													<td className='py-3 px-3'>
														<div className='flex flex-wrap items-center gap-1'>
															<span className='px-2.5 py-0.5 bg-yellow-200 border border-black rounded-lg text-xs font-black'>
																{hasSiswaMaster ? `${scoredCount}/${activeTotal} Siswa` : `${scoredCount} Siswa`}
															</span>
															{hasSiswaMaster && taskSummary?.unscoredCount > 0 && (
																<span className='px-2 py-0.5 bg-amber-100 border border-amber-500 rounded-lg text-[10px] font-black text-amber-950'>
																	{taskSummary.unscoredCount} Belum
																</span>
															)}
															{taskSummary?.belowKkmCount > 0 && (
																<span className='px-2 py-0.5 bg-rose-100 border border-rose-500 rounded-lg text-[10px] font-black text-rose-900'>
																	{taskSummary.belowKkmCount} &lt; KKM
																</span>
															)}
														</div>
													</td>
													<td className='py-3 px-3'>
														<div className='flex items-center gap-1.5'>
															<span className={`px-2.5 py-1 rounded-lg border text-xs font-black ${avgScore !== '-' && Number(avgScore) >= taskKkm ? 'bg-emerald-200 border-emerald-500 text-emerald-950' : 'bg-rose-200 border-rose-500 text-rose-950'}`}>
																{avgScore}
															</span>
															<span className='text-[10px] font-mono text-gray-600'>KKM {taskKkm}</span>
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

			{/* TAB 2: MATRIKS LEGER NILAI ROMBEL */}
			{activeTab === 'leger' && (
				<div className='space-y-4'>
					<div className='bg-white border-3 border-black rounded-2xl p-5 shadow-[4px_4px_0px_0px_#0D0D0D] space-y-4'>
						<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-black pb-3'>
							<div>
								<h2 className='text-base sm:text-lg font-black flex items-center gap-2'>
									<span>📑</span> Leger Nilai Kelas {filterKelas} ({legerData.length} Santri/Siswa)
								</h2>
								<p className='text-xs font-bold text-gray-500 mt-0.5'>
									Kompilasi nilai akhir seluruh mata pelajaran dalam satu rombongan belajar.
								</p>
							</div>

							<div className='flex items-center gap-2'>
								<button
									onClick={exportLegerExcel}
									className='px-3.5 py-2 bg-emerald-300 hover:bg-emerald-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
									📊 Ekspor Excel
								</button>
								<button
									onClick={exportLegerPDF}
									className='px-3.5 py-2 bg-rose-400 hover:bg-rose-500 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
									📄 Ekspor PDF
								</button>
							</div>
						</div>

						<div className='overflow-x-auto'>
							<table className='w-full text-left border-collapse'>
								<thead>
									<tr className='border-b-2 border-black bg-amber-100 text-[10px] font-black uppercase text-black'>
										<th className='py-3 px-2.5'>No</th>
										<th className='py-3 px-2.5'>NIS</th>
										<th className='py-3 px-2.5 min-w-[160px]'>Nama Siswa</th>
										{mapelList.map((m, mIdx) => (
											<th key={m.id || m.mapel || mIdx} className='py-3 px-2 text-center'>
												{m.mapel}
											</th>
										))}
										<th className='py-3 px-3 text-center bg-yellow-200 border-l-2 border-black'>
											Rata2
										</th>
									</tr>
								</thead>
								<tbody className='divide-y-2 divide-gray-100 text-xs font-bold'>
									{legerData.length === 0 ? (
										<tr>
											<td colSpan={mapelList.length + 4} className='text-center py-8 text-gray-500'>
												Tidak ada data siswa aktif di kelas {filterKelas}.
											</td>
										</tr>
									) : (
										legerData.map((row, rIdx) => (
											<tr key={row.nis || row.nama || rIdx} className='hover:bg-amber-50/60 transition-colors'>
												<td className='py-2.5 px-2.5 font-mono'>{row.no}</td>
												<td className='py-2.5 px-2.5 font-mono text-gray-500 text-[11px]'>{row.nis}</td>
												<td className='py-2.5 px-2.5 font-black text-black'>{row.nama}</td>
												{mapelList.map((m, mIdx) => {
													const score = row.nilaiPerMapel[m.mapel];
													const mapelKktp = getMapelKKTP(m);
													const isBelow = score !== '-' && Number(score) < mapelKktp;
													return (
														<td
															key={m.id || m.mapel || mIdx}
															title={score !== '-' ? `KKTP ${m.mapel}: ${mapelKktp}` : undefined}
															className={`py-2.5 px-2 text-center font-mono ${
																isBelow ? 'text-rose-600 font-black bg-rose-50' : 'text-gray-800'
															}`}>
															{score}
														</td>
													);
												})}
												<td className='py-2.5 px-3 text-center font-black bg-yellow-100 border-l-2 border-black'>
													{row.rataRata}
												</td>
											</tr>
										))
									)}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
