'use client';

import { useState, useEffect, useMemo } from 'react';
import Loader from '@/app/components/loading';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DEFAULT_PROFIL_SEKOLAH, drawKopSuratPDF, fetchSchoolProfile } from '@/lib/pdfKopSurat';
import { getJenjangConfig, normalizeKktpTingkatKey } from '@/lib/jenjangUtils';
import { useAcademic } from '@/context/AcademicContext';
import { useKurikulumAuth } from '../KurikulumLayoutClient';
import AcademicPeriodChip from '@/app/components/AcademicPeriodChip';

export const MAPEL_DISPLAY_NAMES = {
	'MP-PABP': 'PAPB (Pendidikan Agama & Budi Pekerti)',
	'MP-PKN': 'PKN (Pendidikan Kewarganegaraan)',
	'MP-BINDO': 'BAHASA INDONESIA',
	'MP-BING': 'BAHASA INGGRIS',
	'MP-MTK': 'MATEMATIKA',
	'MP-IPA': 'IPA (Ilmu Pengetahuan Alam)',
	'MP-IPS': 'IPS (Ilmu Pengetahuan Sosial)',
	'MP-SBK': 'SENI BUDAYA',
	'MP-PJOK': 'PENJASKES (PJOK)',
	'MP-PRAKARYA': 'PRAKARYA',
	'MP-TIK': 'INFORMATIKA (TIK)',
	'MP-BMR': 'BUDAYA MELAYU RIAU (BMR)',
	'MP-KHOT': 'KHOT',
	'MP-BMK': 'BMK',
	'MP-ASW': 'ASWAJA',
};

export default function KurikulumMapelPage() {
	const { role } = useKurikulumAuth();
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, isLoading: isAcademicLoading } = useAcademic();
	const activeTahunAjar = tahunAjar || tahunAjarAktif || '2026/2027';
	const activeSemester = semester || semesterAktif || 1;

	const [mapelList, setMapelList] = useState([]);
	const [kktpList, setKktpList] = useState([]);
	const [kelasList, setKelasList] = useState([]);
	const [schoolProfile, setSchoolProfile] = useState(DEFAULT_PROFIL_SEKOLAH);
	const [loading, setLoading] = useState(true);
	const [searchQuery, setSearchQuery] = useState('');

	// Modal Edit KKTP per Mapel
	const [isKktpModalOpen, setIsKktpModalOpen] = useState(false);
	const [selectedMapelForKktp, setSelectedMapelForKktp] = useState(null);
	const [kktpFormData, setKktpFormData] = useState({});
	const [isSavingKktp, setIsSavingKktp] = useState(false);

	// Modal Tambah / Edit Nama Mapel
	const [isMapelModalOpen, setIsMapelModalOpen] = useState(false);
	const [isEditMapelMode, setIsEditMapelMode] = useState(false);
	const [editMapelId, setEditMapelId] = useState(null);
	const [mapelFormData, setMapelFormData] = useState({
		mapel: '',
		nama_resmi: '',
		kelompok: 'A',
		urutan: 1,
		tingkat: [7, 8, 9],
	});
	const [isSavingMapel, setIsSavingMapel] = useState(false);

	const fetchAllData = async () => {
		try {
			setLoading(true);
			const [resMapel, resKktp, resKelas, prof] = await Promise.all([
				fetch('/api/mapel?all=true', { cache: 'no-store' }),
				fetch(`/api/kktp?tahun_ajar=${encodeURIComponent(activeTahunAjar)}&semester=${activeSemester}`, { cache: 'no-store' }),
				fetch('/api/kelas?all=true', { cache: 'no-store' }).catch(() => ({ ok: false })),
				fetchSchoolProfile().catch(() => DEFAULT_PROFIL_SEKOLAH),
			]);

			if (!resMapel.ok) throw new Error('Gagal memuat mata pelajaran.');
			const mapelData = await resMapel.json();
			const kktpData = resKktp.ok ? await resKktp.json() : [];
			const kelasData = resKelas?.ok ? await resKelas.json() : [];

			setMapelList(mapelData || []);
			setKktpList(kktpData || []);
			setKelasList(Array.isArray(kelasData) ? kelasData : []);
			if (prof) setSchoolProfile(prof);
		} catch (err) {
			console.error('Fetch mapel/kktp error:', err);
			Swal.fire('Terjadi Kesalahan', err.message, 'error');
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		if (!isAcademicLoading) {
			fetchAllData();
		}
	}, [activeTahunAjar, activeSemester, isAcademicLoading]);

	// Konfigurasi jenjang otomatis (SMP: 7,8,9 / VII,VIII,IX | SMA: 10,11,12 / X,XI,XII)
	const jenjangConfig = useMemo(
		() =>
			getJenjangConfig({
				rawProfil: schoolProfile?._has_db_profile
					? { jenjang: schoolProfile._raw_jenjang, nama_sekolah: schoolProfile.nama_sekolah }
					: null,
				profil: schoolProfile,
				kelasList,
				mapelList,
			}),
		[schoolProfile, kelasList, mapelList]
	);
	const tingkatNums = jenjangConfig.tingkats;
	const tingkatRomans = jenjangConfig.romans;
	const schoolNameDisplay = schoolProfile?.nama_sekolah || `${jenjangConfig.jenjang} IT TEBUIRENG 4 AL-ISHLAH`;

	// Peta KKTP berdasarkan Mapel ID dan Tingkat Kelas (normalisasi '10' -> 'X', '7' -> 'VII', dst)
	const kktpMatrix = useMemo(() => {
		const map = {};
		kktpList.forEach((item) => {
			if (!map[item.mapel_id]) {
				map[item.mapel_id] = {};
			}
			const romanKey = normalizeKktpTingkatKey(item.tingkat_kelas);
			const displayVal = item.keterangan || (item.nilai_kktp != null ? String(item.nilai_kktp) : '-');
			map[item.mapel_id][romanKey] = {
				raw: item.nilai_kktp,
				display: displayVal,
			};
		});
		return map;
	}, [kktpList]);

	// Filter Mapel (Diurutkan berdasarkan kolom urutan)
	const filteredMapel = useMemo(() => {
		const q = searchQuery.toLowerCase().trim();
		return mapelList
			.filter((m) => {
				const fullName = (MAPEL_DISPLAY_NAMES[m.id] || m.mapel).toLowerCase();
				return fullName.includes(q) || m.mapel.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
			})
			.sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0));
	}, [mapelList, searchQuery]);

	// Statistik Rata-rata KKTP per Tingkat Kelas
	const kktpAverages = useMemo(() => {
		const buckets = Object.fromEntries(tingkatRomans.map((r) => [r, []]));

		mapelList.forEach((m) => {
			const kktp = kktpMatrix[m.id];
			if (kktp) {
				tingkatRomans.forEach((r) => {
					const val = parseFloat(kktp[r]?.display);
					if (!isNaN(val)) buckets[r].push(val);
				});
			}
		});

		const avg = (arr) => (arr.length ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : '-');
		const byRoman = Object.fromEntries(tingkatRomans.map((r) => [r, avg(buckets[r])]));
		return {
			byRoman,
			totalMapel: mapelList.length,
		};
	}, [mapelList, kktpMatrix, tingkatRomans]);

	// Buka Modal Edit KKTP
	const handleOpenEditKktp = (mapelItem) => {
		setSelectedMapelForKktp(mapelItem);
		const current = kktpMatrix[mapelItem.id] || {};
		const defaultVals = ['70', '72', '75'];
		const nextForm = {};
		tingkatRomans.forEach((roman, idx) => {
			nextForm[roman] = current[roman]?.display || defaultVals[idx] || '75';
		});
		setKktpFormData(nextForm);
		setIsKktpModalOpen(true);
	};

	// Buka Modal Tambah Mapel
	const handleOpenAddMapel = () => {
		setIsEditMapelMode(false);
		setEditMapelId(null);
		const nextUrutan = mapelList.length > 0
			? Math.max(...mapelList.map((m) => Number(m.urutan) || 0)) + 1
			: 1;
		setMapelFormData({
			mapel: '',
			nama_resmi: '',
			kelompok: 'A',
			urutan: nextUrutan,
			tingkat: [...tingkatNums],
		});
		setIsMapelModalOpen(true);
	};

	// Buka Modal Edit Nama Mapel
	const handleOpenEditMapel = (mapelItem) => {
		setIsEditMapelMode(true);
		setEditMapelId(mapelItem.id);
		setMapelFormData({
			mapel: mapelItem.mapel || '',
			nama_resmi: mapelItem.nama_resmi || mapelItem.mapel || '',
			kelompok: mapelItem.kelompok || 'A',
			urutan: mapelItem.urutan != null ? Number(mapelItem.urutan) : 1,
			tingkat: Array.isArray(mapelItem.tingkat) && mapelItem.tingkat.length > 0
				? mapelItem.tingkat
				: [...tingkatNums],
		});
		setIsMapelModalOpen(true);
	};

	// Pindah urutan mapel (Naik / Turun)
	const handleMoveMapel = async (currentIndex, direction) => {
		const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
		if (targetIndex < 0 || targetIndex >= filteredMapel.length) return;

		const newList = [...filteredMapel];
		const temp = newList[currentIndex];
		newList[currentIndex] = newList[targetIndex];
		newList[targetIndex] = temp;

		// Hitung ulang urutan 1..N
		const itemsToSave = newList.map((m, idx) => ({
			id: m.id,
			urutan: idx + 1,
		}));

		// Optimistic UI update
		const idMap = Object.fromEntries(itemsToSave.map((it) => [it.id, it.urutan]));
		setMapelList((prev) =>
			[...prev]
				.map((m) => ({
					...m,
					urutan: idMap[m.id] !== undefined ? idMap[m.id] : m.urutan,
				}))
				.sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0))
		);

		try {
			const res = await fetch('/api/mapel', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reorder: true, items: itemsToSave }),
			});
			if (!res.ok) {
				const errData = await res.json();
				throw new Error(errData.error || 'Gagal menyimpan urutan mapel.');
			}
		} catch (err) {
			console.error('Reorder mapel error:', err);
			fetchAllData();
		}
	};

	// Quick Toggle Jenjang Kelas pada Baris Tabel
	const handleToggleTingkat = async (mapelItem, gradeNum) => {
		const currentTingkat = Array.isArray(mapelItem.tingkat) ? mapelItem.tingkat : [...tingkatNums];
		let newTingkat = currentTingkat.includes(gradeNum)
			? currentTingkat.filter((n) => n !== gradeNum)
			: [...currentTingkat, gradeNum].sort((a, b) => a - b);

		if (newTingkat.length === 0) {
			Swal.fire('Peringatan', 'Minimal harus memilih satu jenjang kelas!', 'warning');
			return;
		}

		// Optimistic UI update
		setMapelList((prev) =>
			prev.map((m) => (m.id === mapelItem.id ? { ...m, tingkat: newTingkat } : m))
		);

		try {
			const res = await fetch('/api/mapel', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					id: mapelItem.id,
					mapel: mapelItem.mapel,
					tingkat: newTingkat,
				}),
			});
			if (!res.ok) throw new Error('Gagal memperbarui jenjang kelas');
		} catch (err) {
			console.error('Toggle tingkat error:', err);
			fetchAllData();
		}
	};

	// Simpan Nilai KKTP ke Database
	const handleSaveKktp = async (e) => {
		e.preventDefault();
		if (!selectedMapelForKktp) return;

		try {
			setIsSavingKktp(true);

			const payload = tingkatRomans.map((roman) => {
				const rawVal = String(kktpFormData[roman] ?? '').trim();
				return {
					mapel_id: selectedMapelForKktp.id,
					tingkat_kelas: roman,
					nilai_kktp: !isNaN(parseFloat(rawVal)) ? parseFloat(rawVal) : null,
					keterangan: rawVal,
					tahun_ajar_id: activeTahunAjar,
					semester: parseInt(activeSemester, 10) || 1,
				};
			});

			const res = await fetch('/api/kktp', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});

			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Gagal menyimpan nilai KKTP.');

			Swal.fire({
				title: 'Berhasil!',
				text: `Standar KKTP untuk ${selectedMapelForKktp.mapel} berhasil diperbarui.`,
				icon: 'success',
				confirmButtonColor: '#F59E0B',
			});

			setIsKktpModalOpen(false);
			fetchAllData();
		} catch (err) {
			console.error('Save KKTP error:', err);
			Swal.fire('Gagal Menyimpan', err.message, 'error');
		} finally {
			setIsSavingKktp(false);
		}
	};

	// Submit Mapel Baru / Edit Nama Mapel
	const handleSaveMapel = async (e) => {
		e.preventDefault();
		if (!mapelFormData.mapel.trim()) {
			Swal.fire('Peringatan', 'Nama mata pelajaran tidak boleh kosong!', 'warning');
			return;
		}

		try {
			setIsSavingMapel(true);
			const method = isEditMapelMode ? 'PUT' : 'POST';
			const payload = isEditMapelMode
				? {
						id: editMapelId,
						mapel: mapelFormData.mapel.trim(),
						nama_resmi: (mapelFormData.nama_resmi || mapelFormData.mapel).trim(),
						kelompok: mapelFormData.kelompok || 'A',
						urutan: parseInt(mapelFormData.urutan, 10) || 1,
						tingkat: mapelFormData.tingkat || [...tingkatNums],
				  }
				: {
						mapel: mapelFormData.mapel.trim(),
						nama_resmi: (mapelFormData.nama_resmi || mapelFormData.mapel).trim(),
						kelompok: mapelFormData.kelompok || 'A',
						urutan: parseInt(mapelFormData.urutan, 10) || (mapelList.length + 1),
						tingkat: mapelFormData.tingkat || [...tingkatNums],
				  };

			const res = await fetch('/api/mapel', {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'Gagal menyimpan data mapel.');

			Swal.fire(
				'Berhasil!',
				isEditMapelMode ? 'Data mata pelajaran diperbarui.' : 'Mata pelajaran berhasil ditambahkan.',
				'success'
			);
			setIsMapelModalOpen(false);
			fetchAllData();
		} catch (err) {
			Swal.fire('Gagal', err.message, 'error');
		} finally {
			setIsSavingMapel(false);
		}
	};

	// Hapus Mapel
	const handleDeleteMapel = async (id, namaMapel) => {
		const result = await Swal.fire({
			title: 'Hapus Mata Pelajaran?',
			html: `Apakah Anda yakin ingin menghapus <b>${namaMapel}</b>?<br/><span class="text-xs text-gray-500 font-bold mt-1 inline-block">Standar nilai KKTP terkait mapel ini juga akan dibersihkan.</span>`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#E11D48',
			cancelButtonColor: '#4B5563',
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
		});

		if (result.isConfirmed) {
			try {
				Swal.fire({
					title: 'Menghapus...',
					text: 'Sedang memproses penghapusan mata pelajaran',
					allowOutsideClick: false,
					didOpen: () => Swal.showLoading(),
				});

				const res = await fetch('/api/mapel', {
					method: 'DELETE',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ id }),
				});
				const data = await res.json();
				if (!res.ok) throw new Error(data.error || 'Gagal menghapus mata pelajaran.');

				await Swal.fire({
					title: 'Berhasil Dihapus!',
					text: data.message || `Mata pelajaran ${namaMapel} berhasil dihapus dari kurikulum.`,
					icon: 'success',
					confirmButtonColor: '#000000',
				});
				fetchAllData();
			} catch (err) {
				Swal.fire({
					title: 'Gagal Menghapus',
					text: err.message,
					icon: 'error',
					confirmButtonColor: '#000000',
				});
			}
		}
	};

	// ---------------------------------------------------------------------------
	// FITUR EKSPOR EXCEL MATRIKS KKTP
	// ---------------------------------------------------------------------------
	const handleExportExcel = () => {
		try {
			if (filteredMapel.length === 0) {
				Swal.fire('Data Kosong', 'Tidak ada data mata pelajaran untuk diekspor.', 'info');
				return;
			}

			const exportRows = filteredMapel.map((m, idx) => {
				const kktp = kktpMatrix[m.id] || {};
				const rowObj = {
					NO: idx + 1,
					'MATA PELAJARAN': MAPEL_DISPLAY_NAMES[m.id] || m.mapel,
				};
				tingkatRomans.forEach((r) => {
					rowObj[`KBM KELAS ${r}`] = kktp[r]?.display || '-';
				});
				rowObj['KODE MAPEL'] = m.id;
				return rowObj;
			});

			const ws = XLSX.utils.json_to_sheet(exportRows);
			ws['!cols'] = [{ wch: 6 }, { wch: 38 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 14 }];

			const wb = XLSX.utils.book_new();
			XLSX.utils.book_append_sheet(wb, ws, 'Standar_KKTP_KBM');

			const fileName = `Standar_KKTP_KBM_${(tahunAjarAktif || '2026-2027').replace('/', '-')}.xlsx`;
			XLSX.writeFile(wb, fileName);

			Swal.fire('Berhasil!', `Data KKTP (${filteredMapel.length} mapel) berhasil diekspor ke Excel.`, 'success');
		} catch (err) {
			console.error('Export Excel error:', err);
			Swal.fire('Gagal Ekspor', err.message, 'error');
		}
	};

	// ---------------------------------------------------------------------------
	// FITUR EKSPOR PDF RESMI (KOP SURAT & MATRIKS DOKUMEN KKTP)
	// ---------------------------------------------------------------------------
	const handleExportPDF = () => {
		try {
			if (filteredMapel.length === 0) {
				Swal.fire('Data Kosong', 'Tidak ada data mata pelajaran untuk diekspor.', 'info');
				return;
			}

			const doc = new jsPDF('portrait');
			drawKopSuratPDF(doc, schoolProfile);

			doc.setFont('helvetica', 'bold');
			doc.setFontSize(12);
			doc.text('STANDAR KRITERIA KETERCAPAIAN TUJUAN PEMBELAJARAN (KKTP)', 105, 48, { align: 'center' });
			doc.text(`KETUNTASAN BELAJAR MINIMAL (KBM) TINGKAT KELAS ${tingkatRomans.join(', ')}`, 105, 53.5, { align: 'center' });

			doc.setFont('helvetica', 'normal');
			doc.setFontSize(8.5);
			doc.text(
				`Tahun Ajaran: ${activeTahunAjar} | Semester: ${activeSemester} | Satuan Pendidikan: ${schoolNameDisplay}`,
				105,
				59,
				{ align: 'center' }
			);

			const tableRows = filteredMapel.map((m, idx) => {
				const kktp = kktpMatrix[m.id] || {};
				return [
					idx + 1,
					MAPEL_DISPLAY_NAMES[m.id] || m.mapel,
					...tingkatRomans.map((r) => kktp[r]?.display || '-'),
				];
			});

			autoTable(doc, {
				startY: 64,
				head: [
					[
						{ content: 'NO', rowSpan: 2, styles: { valign: 'middle', halign: 'center' } },
						{ content: 'MATA PELAJARAN', rowSpan: 2, styles: { valign: 'middle', halign: 'left' } },
						{ content: 'KBM / AMBANG BATAS KKTP', colSpan: tingkatRomans.length, styles: { halign: 'center' } },
					],
					tingkatRomans.map((r) => ({ content: `KELAS ${r}`, styles: { halign: 'center' } })),
				],
				body: tableRows,
				theme: 'grid',
				headStyles: { fillColor: [245, 158, 11], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8.5 },
				styles: { fontSize: 8, cellPadding: 2 },
				columnStyles: {
					0: { halign: 'center', cellWidth: 10 },
					1: { cellWidth: 85 },
					2: { halign: 'center', cellWidth: 28 },
					3: { halign: 'center', cellWidth: 28 },
					4: { halign: 'center', cellWidth: 28 },
				},
			});

			// Pengesahan Tanda Tangan di Bawah Dokumen
			const finalY = doc.lastAutoTable?.finalY || 140;
			const pageHeight = doc.internal.pageSize.getHeight();
			if (finalY + 38 < pageHeight) {
				doc.setFontSize(8.5);
				doc.text(`Mengetahui,`, 25, finalY + 12);
				doc.text(`Kepala Sekolah`, 25, finalY + 17);
				doc.text(`( ......................................... )`, 25, finalY + 34);

				const kota = schoolProfile?.kota || 'Kuala Gading';
				doc.text(`Ditetapkan di: ${kota}`, 135, finalY + 12);
				doc.text(`Waka Kurikulum`, 135, finalY + 17);
				doc.text(`( ......................................... )`, 135, finalY + 34);
			}

			const fileName = `Standar_KKTP_KBM_${(tahunAjarAktif || '2026-2027').replace('/', '-')}.pdf`;
			doc.save(fileName);
			Swal.fire('Berhasil!', `Dokumen matriks KKTP PDF berhasil diunduh.`, 'success');
		} catch (err) {
			console.error('Export PDF error:', err);
			Swal.fire('Gagal Export PDF', err.message, 'error');
		}
	};

	if (loading) return <Loader text='Memuat Standar KKTP & Mata Pelajaran...' />;

	return (
		<div className='space-y-6'>
			{/* HEADER BANNER */}
			<div className='bg-amber-300 border-3 border-black rounded-2xl p-6 shadow-[5px_5px_0px_0px_#0D0D0D] flex flex-col lg:flex-row lg:items-center justify-between gap-5'>
				<div>
					<div className='flex items-center gap-2 mb-1.5'>
						<span className='px-2.5 py-0.5 bg-black text-amber-300 text-[10px] font-black uppercase rounded tracking-wider'>
							Pengorganisasian KBM
						</span>
					</div>
					<h1 className='text-2xl sm:text-3xl font-black text-black tracking-tight flex items-center gap-2.5'>
						<span>📚</span> Standar KKTP & Master Mapel
					</h1>
					<p className='text-xs sm:text-sm font-bold text-black/80 mt-1 max-w-2xl leading-relaxed'>
						Katalog mata pelajaran resmi serta ambang batas Kriteria Ketercapaian Tujuan Pembelajaran (KKTP / KBM)
						berjenjang untuk Kelas {tingkatRomans[0]}, Kelas {tingkatRomans[1]}, dan Kelas {tingkatRomans[2]}.
					</p>
				</div>
				<div className='flex flex-wrap items-center gap-2.5 shrink-0'>
					<AcademicPeriodChip />
					<button
						onClick={handleOpenAddMapel}
						className='px-4 sm:px-5 py-2.5 bg-black text-white hover:bg-neutral-800 font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[3px_3px_0px_0px_#FFFFFF] flex items-center gap-2 transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer'>
						<span>➕</span> Tambah Mapel
					</button>
				</div>
			</div>

			{/* HIGHLIGHT STAT CARDS */}
			<div className='grid grid-cols-2 lg:grid-cols-4 gap-4'>
				<div className='bg-white border-2 border-black rounded-xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D]'>
					<p className='text-xs font-black uppercase text-gray-600'>Total Mapel</p>
					<p className='text-2xl sm:text-3xl font-black text-black mt-0.5'>{kktpAverages.totalMapel}</p>
					<p className='text-[10px] font-bold text-amber-700 mt-1'>Mata Pelajaran KBM</p>
				</div>
				{tingkatRomans.map((roman, idx) => {
					const accentClass = idx === 0 ? 'text-sky-700' : idx === 1 ? 'text-emerald-700' : 'text-purple-700';
					return (
						<div key={roman} className='bg-white border-2 border-black rounded-xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D]'>
							<p className='text-xs font-black uppercase text-gray-600'>Rata-rata KBM Kelas {roman}</p>
							<p className='text-2xl sm:text-3xl font-black text-black mt-0.5'>
								{kktpAverages.byRoman[roman] ?? '-'}
							</p>
							<p className={`text-[10px] font-bold ${accentClass} mt-1`}>Standar Ketuntasan Tingkat {roman}</p>
						</div>
					);
				})}
			</div>

			{/* SEARCH & ACTION TOOLBAR */}
			<div className='bg-white border-3 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3'>
				{/* Search Field */}
				<div className='relative flex-1 max-w-md'>
					<span className='absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-500 text-sm'>
						🔍
					</span>
					<input
						type='text'
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						placeholder='Cari nama mata pelajaran atau kode...'
						className='w-full pl-9 pr-8 py-2.5 border-2 border-black rounded-xl text-xs sm:text-sm font-bold bg-[#FFFDF0] focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:text-gray-400'
					/>
					{searchQuery && (
						<button
							onClick={() => setSearchQuery('')}
							className='absolute inset-y-0 right-0 pr-3 flex items-center text-xs font-bold text-gray-400 hover:text-black cursor-pointer'>
							✕
						</button>
					)}
				</div>

				{/* Table Actions: Export Excel & PDF */}
				<div className='flex items-center gap-2 justify-end shrink-0'>
					<button
						onClick={handleExportExcel}
						className='px-3.5 sm:px-4 py-2.5 bg-emerald-200 hover:bg-emerald-300 text-emerald-950 font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_#0D0D0D] flex items-center gap-1.5 transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer'>
						<span>📊</span> Ekspor Excel
					</button>
					<button
						onClick={handleExportPDF}
						className='px-3.5 sm:px-4 py-2.5 bg-rose-200 hover:bg-rose-300 text-rose-950 font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_#0D0D0D] flex items-center gap-1.5 transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer'>
						<span>📄</span> Ekspor PDF
					</button>
				</div>
			</div>

			{/* TABEL MATRIKS STANDAR KKTP / KBM */}
			<div className='bg-white border-3 border-black rounded-2xl p-5 shadow-[4px_4px_0px_0px_#0D0D0D] space-y-4'>
				<div className='flex items-center justify-between border-b-2 border-black pb-3'>
					<div>
						<h2 className='text-base sm:text-lg font-black flex items-center gap-2'>
							<span>📋</span> Matriks Ambang Batas KBM ({filteredMapel.length} Mata Pelajaran)
						</h2>
						<p className='text-xs font-bold text-gray-500 mt-0.5'>
							Kriteria Ketercapaian Tujuan Pembelajaran (KKTP) per jenjang kelas TA {activeTahunAjar}
						</p>
					</div>
					<span className='text-xs font-black px-2.5 py-1 bg-yellow-200 border border-black rounded-lg'>
						Semester {activeSemester}
					</span>
				</div>

				<div className='overflow-x-auto'>
					<table className='w-full text-left border-collapse'>
						<thead>
							{/* Header Tingkat 1 */}
							<tr className='border-b-2 border-black bg-amber-100 text-[11px] font-black uppercase text-black'>
								<th rowSpan={2} className='py-3 px-2 text-center border-r-2 border-black w-24'>
									URUTAN
								</th>
								<th rowSpan={2} className='py-3 px-4 border-r-2 border-black'>
									MATA PELAJARAN & JENJANG KELAS
								</th>
								<th colSpan={tingkatRomans.length} className='py-2 px-3 text-center border-r-2 border-black bg-amber-200'>
									KBM / STANDAR KKTP
								</th>
								<th rowSpan={2} className='py-3 px-3 text-center w-64'>
									AKSI
								</th>
							</tr>
							{/* Header Tingkat 2 */}
							<tr className='border-b-2 border-black bg-amber-200/90 text-[11px] font-black uppercase text-black text-center'>
								{tingkatRomans.map((roman, idx) => (
									<th
										key={roman}
										className={`py-2 px-3 ${
											idx === tingkatRomans.length - 1 ? 'border-r-2 border-black' : 'border-r border-black'
										} w-28`}>
										KELAS {roman}
									</th>
								))}
							</tr>
						</thead>
						<tbody className='divide-y-2 divide-gray-100 text-xs font-bold'>
							{filteredMapel.length === 0 ? (
								<tr>
									<td colSpan={3 + tingkatRomans.length} className='text-center py-8 text-gray-500'>
										Tidak ada mata pelajaran yang cocok dengan pencarian.
									</td>
								</tr>
							) : (
								filteredMapel.map((item, idx) => {
									const kktp = kktpMatrix[item.id] || {};

									const renderBadge = (val) => {
										if (val === 'Ekstra') {
											return (
												<span className='px-2.5 py-0.5 bg-sky-100 border border-sky-400 rounded-lg text-sky-950 font-black text-xs'>
													Ekstra
												</span>
											);
										}
										if (val === 'TIDAK ADA' || val === 'Tidak Ada') {
											return (
												<span className='px-2 py-0.5 bg-gray-100 border border-gray-300 rounded text-gray-500 font-bold text-[11px]'>
													TIDAK ADA
												</span>
											);
										}
										if (!isNaN(parseFloat(val))) {
											return (
												<span className='px-3 py-1 bg-emerald-100 border border-emerald-400 rounded-lg text-emerald-950 font-black text-xs font-mono shadow-[1px_1px_0px_0px_#0D0D0D]'>
													{val}
												</span>
											);
										}
										return <span className='text-gray-400 font-mono'>-</span>;
									};

									return (
										<tr key={item.id} className='hover:bg-amber-50/60 transition-colors'>
											<td className='py-3 px-2 text-center font-mono font-bold border-r border-gray-200'>
												<div className='flex items-center justify-center gap-1.5'>
													<span className='w-7 h-7 rounded-lg bg-amber-200 border-2 border-black font-black text-xs flex items-center justify-center shadow-[1px_1px_0px_#000]'>
														{item.urutan != null ? item.urutan : idx + 1}
													</span>
													<div className='flex flex-col gap-0.5'>
														<button
															type='button'
															onClick={() => handleMoveMapel(idx, 'up')}
															disabled={idx === 0}
															title='Naikkan urutan mapel'
															className='w-5 h-4 bg-gray-100 hover:bg-amber-300 border border-black rounded text-[9px] flex items-center justify-center disabled:opacity-30 disabled:hover:bg-gray-100 cursor-pointer transition-all active:translate-y-0.5'>
															▲
														</button>
														<button
															type='button'
															onClick={() => handleMoveMapel(idx, 'down')}
															disabled={idx === filteredMapel.length - 1}
															title='Turunkan urutan mapel'
															className='w-5 h-4 bg-gray-100 hover:bg-amber-300 border border-black rounded text-[9px] flex items-center justify-center disabled:opacity-30 disabled:hover:bg-gray-100 cursor-pointer transition-all active:translate-y-0.5'>
															▼
														</button>
													</div>
												</div>
											</td>
											<td className='py-3 px-4 border-r border-gray-200'>
												<div>
													<div className='flex flex-wrap items-center gap-1.5'>
														<span className='font-black text-black text-sm block'>
															{MAPEL_DISPLAY_NAMES[item.id] || item.mapel}
														</span>
														{item.kelompok === 'Ekskul' ? (
															<span className='px-2 py-0.5 bg-purple-100 text-purple-900 border border-purple-400 rounded-md text-[10px] font-black uppercase tracking-tight'>
																⭐ Ciri Khas / Ekskul (Lbr 3)
															</span>
														) : item.kelompok === 'B' ? (
															<span className='px-2 py-0.5 bg-emerald-100 text-emerald-900 border border-emerald-400 rounded-md text-[10px] font-black uppercase tracking-tight'>
																Mulok (B)
															</span>
														) : (
															<span className='px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 rounded-md text-[10px] font-black uppercase tracking-tight'>
																Intrakurikuler (A)
															</span>
														)}
													</div>
													<div className='flex items-center gap-2 mt-0.5'>
														<span className='text-[10px] font-mono text-gray-500'>Kode: {item.id}</span>
														{item.nama_resmi && item.nama_resmi !== item.mapel && (
															<span className='text-[10px] text-gray-600 font-medium italic truncate max-w-xs' title={item.nama_resmi}>
																• Rapor: {item.nama_resmi}
															</span>
														)}
													</div>

													{/* Checkbox / Toggle Jenjang Kelas */}
													<div className='flex items-center gap-1 mt-2'>
														<span className='text-[10px] font-black uppercase text-gray-500 mr-1'>
															Jenjang:
														</span>
														{tingkatNums.map((g) => {
															const curT = Array.isArray(item.tingkat) ? item.tingkat : [...tingkatNums];
															const isChecked = curT.includes(g);
															return (
																<button
																	key={g}
																	type='button'
																	onClick={() => handleToggleTingkat(item, g)}
																	title={`Klik untuk ${isChecked ? 'nonaktifkan' : 'aktifkan'} Kelas ${g}`}
																	className={`px-2 py-0.5 rounded text-[10px] font-black border transition-all cursor-pointer ${
																		isChecked
																			? 'bg-amber-300 border-black text-black shadow-[1px_1px_0px_#000]'
																			: 'bg-gray-100 border-gray-300 text-gray-400 hover:bg-gray-200'
																	}`}>
																	{isChecked ? `✓ Kls ${g}` : `Kls ${g}`}
																</button>
															);
														})}
													</div>
												</div>
											</td>
											{tingkatRomans.map((roman, rIdx) => (
												<td
													key={roman}
													className={`py-3 px-3 text-center ${
														rIdx === tingkatRomans.length - 1 ? 'border-r-2 border-black' : 'border-r border-gray-200'
													}`}>
													{renderBadge(kktp[roman]?.display || '-')}
												</td>
											))}
											<td className='py-3 px-3 text-center'>
												<div className='flex items-center justify-center gap-1.5'>
													<button
														type='button'
														onClick={() => handleOpenEditKktp(item)}
														title={`Atur Nilai Ambang Batas KKTP (Kelas ${tingkatRomans.join(', ')})`}
														className='px-2.5 py-1.5 bg-amber-300 hover:bg-amber-400 text-black border-2 border-black rounded-lg font-black text-xs shadow-[1.5px_1.5px_0px_0px_#0D0D0D] transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer flex items-center gap-1'>
														<span>📐</span>
														<span>KKTP</span>
													</button>
													<button
														type='button'
														onClick={() => handleOpenEditMapel(item)}
														title='Ubah Nama Mata Pelajaran'
														className='px-2.5 py-1.5 bg-sky-200 hover:bg-sky-300 text-sky-950 border-2 border-black rounded-lg font-black text-xs shadow-[1.5px_1.5px_0px_0px_#0D0D0D] transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer flex items-center gap-1'>
														<span>✏️</span>
														<span>Edit</span>
													</button>
													<button
														type='button'
														onClick={() => handleDeleteMapel(item.id, item.mapel)}
														title='Hapus Mata Pelajaran dari Kurikulum'
														className='px-2.5 py-1.5 bg-rose-200 hover:bg-rose-300 text-rose-950 border-2 border-black rounded-lg font-black text-xs shadow-[1.5px_1.5px_0px_0px_#0D0D0D] transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer flex items-center gap-1'>
														<span>🗑️</span>
														<span>Hapus</span>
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

			{/* MODAL EDIT KKTP BERJENJANG (KELAS VII, VIII, IX) */}
			{isKktpModalOpen && selectedMapelForKktp && (
				<div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs'>
					<div className='bg-white border-3 border-black rounded-2xl w-full max-w-md shadow-[6px_6px_0px_0px_#0D0D0D] p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150'>
						<div className='flex items-center justify-between border-b-2 border-black pb-3'>
							<div>
								<h3 className='text-lg font-black flex items-center gap-2'>
									<span>📐</span> Atur Nilai KKTP / KBM
								</h3>
								<p className='text-xs font-bold text-gray-600 mt-0.5'>
									{MAPEL_DISPLAY_NAMES[selectedMapelForKktp.id] || selectedMapelForKktp.mapel}
								</p>
							</div>
							<button
								onClick={() => setIsKktpModalOpen(false)}
								className='p-1 border-2 border-black rounded-lg hover:bg-gray-100 text-xs font-black cursor-pointer'>
								✕
							</button>
						</div>

						<form onSubmit={handleSaveKktp} className='space-y-4'>
							<p className='text-xs font-medium text-gray-600'>
								Tentukan angka ambang batas ketuntasan (misal: 70, 75) atau ketik <b>Ekstra</b> / <b>TIDAK ADA</b> bila
								mata pelajaran berstatus non-reguler pada jenjang tersebut.
							</p>

							<div className='space-y-3 bg-[#FFFDF0] p-4 border-2 border-black rounded-xl'>
								{tingkatRomans.map((roman, idx) => {
									const placeholders = ['70', '72', '75'];
									const ph = placeholders[idx] || '75';
									return (
										<div key={roman} className='flex items-center justify-between gap-3'>
											<label className='text-xs font-black uppercase text-black w-28 shrink-0'>
												Kelas {roman}:
											</label>
											<div className='flex items-center gap-1.5 flex-1'>
												<input
													type='text'
													value={kktpFormData[roman] ?? ''}
													onChange={(e) => setKktpFormData({ ...kktpFormData, [roman]: e.target.value })}
													required
													placeholder={`${ph} / Ekstra / TIDAK ADA`}
													className='w-full px-3 py-1.5 border-2 border-black rounded-lg font-bold text-xs bg-white text-center'
												/>
												<button
													type='button'
													onClick={() => setKktpFormData({ ...kktpFormData, [roman]: 'Ekstra' })}
													className='px-2 py-1 text-[10px] font-black border border-black rounded bg-sky-100 hover:bg-sky-200 cursor-pointer'>
													Ekstra
												</button>
												<button
													type='button'
													onClick={() => setKktpFormData({ ...kktpFormData, [roman]: 'TIDAK ADA' })}
													className='px-2 py-1 text-[10px] font-black border border-black rounded bg-gray-100 hover:bg-gray-200 cursor-pointer'>
													N/A
												</button>
											</div>
										</div>
									);
								})}
							</div>

							<div className='pt-3 border-t-2 border-black flex items-center justify-end gap-2.5'>
								<button
									type='button'
									onClick={() => setIsKktpModalOpen(false)}
									className='px-4 py-2 border-2 border-black rounded-xl font-black text-xs hover:bg-gray-100 cursor-pointer'>
									Batal
								</button>
								<button
									type='submit'
									disabled={isSavingKktp}
									className='px-5 py-2 bg-amber-400 hover:bg-amber-500 text-black border-2 border-black rounded-xl font-black text-xs shadow-[3px_3px_0px_0px_#0D0D0D] transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer'>
									{isSavingKktp ? 'Menyimpan...' : 'Simpan Nilai KKTP'}
								</button>
							</div>
						</form>
					</div>
				</div>
			)}

			{/* MODAL TAMBAH / EDIT NAMA MAPEL */}
			{isMapelModalOpen && (
				<div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs'>
					<div className='bg-white border-3 border-black rounded-2xl w-full max-w-md shadow-[6px_6px_0px_0px_#0D0D0D] p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150'>
						<div className='flex items-center justify-between border-b-2 border-black pb-3'>
							<h3 className='text-lg font-black flex items-center gap-2'>
								<span>{isEditMapelMode ? '✏️' : '➕'}</span>{' '}
								{isEditMapelMode ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran Baru'}
							</h3>
							<button
								onClick={() => setIsMapelModalOpen(false)}
								className='p-1 border-2 border-black rounded-lg hover:bg-gray-100 text-xs font-black cursor-pointer'>
								✕
							</button>
						</div>

						<form onSubmit={handleSaveMapel} className='space-y-4'>
							<div>
								<label className='block text-xs font-black uppercase text-black mb-1.5'>
									Nama Singkat Mata Pelajaran <span className='text-rose-600'>*</span>
								</label>
								<input
									type='text'
									value={mapelFormData.mapel}
									onChange={(e) => setMapelFormData({ ...mapelFormData, mapel: e.target.value })}
									required
									placeholder='Contoh: Aswaja, Fiqih, IPA, Robotika...'
									className='w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-bold text-xs sm:text-sm bg-[#FFFDF0]'
								/>
							</div>

							<div>
								<label className='block text-xs font-black uppercase text-black mb-1.5'>
									Nama Lengkap Resmi (Untuk Cetak Rapor)
								</label>
								<input
									type='text'
									value={mapelFormData.nama_resmi}
									onChange={(e) => setMapelFormData({ ...mapelFormData, nama_resmi: e.target.value })}
									placeholder='Contoh: Aswaja (Ke-NU-an), Ilmu Pengetahuan Alam...'
									className='w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-bold text-xs sm:text-sm bg-[#FFFDF0]'
								/>
								<p className='text-[10px] font-bold text-gray-500 mt-1'>
									*Jika dikosongkan, nama resmi rapor akan otomatis mengikuti nama mapel di atas.
								</p>
							</div>

							<div className='grid grid-cols-2 gap-3'>
								<div>
									<label className='block text-xs font-black uppercase text-black mb-1.5'>
										Urutan Tampil / Rapor <span className='text-rose-600'>*</span>
									</label>
									<input
										type='number'
										min={1}
										value={mapelFormData.urutan}
										onChange={(e) => setMapelFormData({ ...mapelFormData, urutan: e.target.value })}
										required
										className='w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-bold text-xs sm:text-sm bg-[#FFFDF0]'
									/>
								</div>
								<div>
									<label className='block text-xs font-black uppercase text-black mb-1.5'>
										Kategori / Kelompok <span className='text-rose-600'>*</span>
									</label>
									<select
										value={mapelFormData.kelompok}
										onChange={(e) => setMapelFormData({ ...mapelFormData, kelompok: e.target.value })}
										className='w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-black text-xs sm:text-sm bg-white cursor-pointer'>
										<option value='A'>Kelompok A (Umum - Lbr 1/2)</option>
										<option value='B'>Kelompok B (Mulok - Lbr 1/2)</option>
										<option value='Ekskul'>⭐ Ciri Khas Pesantren (Lbr 3)</option>
									</select>
								</div>
							</div>

							<div>
								<div className='flex items-center justify-between mb-1.5'>
									<label className='block text-xs font-black uppercase text-black'>
										Target Jenjang Kelas yang Mengikuti <span className='text-rose-600'>*</span>
									</label>
									<button
										type='button'
										onClick={() => setMapelFormData({ ...mapelFormData, tingkat: [...tingkatNums] })}
										className='text-[10px] font-black text-amber-700 underline hover:text-black cursor-pointer'>
										Pilih Semua ({tingkatNums.join(', ')})
									</button>
								</div>
								<div className='flex items-center gap-2 p-2 bg-gray-50 border-2 border-black rounded-xl'>
									{tingkatNums.map((g) => {
										const isChecked = (mapelFormData.tingkat || []).includes(g);
										return (
											<label
												key={g}
												className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border-2 border-black font-black text-xs cursor-pointer select-none transition-all ${
													isChecked
														? 'bg-amber-300 shadow-[2px_2px_0px_#000]'
														: 'bg-white opacity-60 hover:opacity-100'
												}`}>
												<input
													type='checkbox'
													className='hidden'
													checked={isChecked}
													onChange={(e) => {
														const cur = mapelFormData.tingkat || [];
														const next = e.target.checked
															? [...cur, g].sort((a, b) => a - b)
															: cur.filter((n) => n !== g);
														if (next.length === 0) {
															Swal.fire('Peringatan', 'Minimal harus memilih 1 jenjang kelas!', 'warning');
															return;
														}
														setMapelFormData({ ...mapelFormData, tingkat: next });
													}}
												/>
												<span>{isChecked ? '✓' : '○'}</span>
												<span>Kelas {g}</span>
											</label>
										);
									})}
								</div>
								<p className='text-[10px] font-bold text-gray-500 mt-1'>
									*Centang kelas mana saja yang mendapatkan mata pelajaran ini.
								</p>
							</div>

							<div className='pt-3 border-t-2 border-black flex items-center justify-end gap-2.5'>
								<button
									type='button'
									onClick={() => setIsMapelModalOpen(false)}
									className='px-4 py-2 border-2 border-black rounded-xl font-black text-xs hover:bg-gray-100 cursor-pointer'>
									Batal
								</button>
								<button
									type='submit'
									disabled={isSavingMapel}
									className='px-5 py-2 bg-amber-400 hover:bg-amber-500 text-black border-2 border-black rounded-xl font-black text-xs shadow-[3px_3px_0px_0px_#0D0D0D] transition-all active:translate-x-0.5 active:translate-y-0.5 cursor-pointer'>
									{isSavingMapel ? 'Menyimpan...' : isEditMapelMode ? 'Simpan Perubahan' : 'Tambah Mapel'}
								</button>
							</div>
						</form>
					</div>
				</div>
			)}
		</div>
	);
}
