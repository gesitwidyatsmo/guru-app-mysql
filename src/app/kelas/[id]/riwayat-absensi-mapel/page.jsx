'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams } from 'next/navigation';
import Swal from 'sweetalert2';
import { swalProcess } from '@/lib/swal';
import Loader from '../../../components/loading';
import SectionHeader from '../../../components/SectionHeader';
import { createClient } from '@/utils/supabase/client';
import { getTimeWIB } from '@/lib/kbmRealtimeUtils';
import { useAcademic } from '@/context/AcademicContext';

export default function RiwayatAbsensiMapelPage() {
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery, isLoading: isAcademicLoading } = useAcademic();
	const activeTahunAjar = tahunAjar || tahunAjarAktif || '';
	const activeSemester = semester || semesterAktif || 1;
	const params = useParams();
	const id = params.id;

	// State Data Master
	const [kelasDetail, setKelasDetail] = useState(null);
	const [namaKelas, setNamaKelas] = useState('');
	const [siswaList, setSiswaList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [selectedMapel, setSelectedMapel] = useState('');

	// State Daftar Sesi (Sidebar)
	const [daftarSesi, setDaftarSesi] = useState([]); // Array obyek {tanggal, jam_ke}
	const [selectedTanggal, setSelectedTanggal] = useState('');
	const [selectedJamKe, setSelectedJamKe] = useState('');
	const [loadingSesi, setLoadingSesi] = useState(false);
	const [searchSesi, setSearchSesi] = useState('');

	// State Form Detail
	const [tanggalEdit, setTanggalEdit] = useState('');
	const [jamKeEdit, setJamKeEdit] = useState('');
	const [absensiMap, setAbsensiMap] = useState({}); // {siswa_id: { status, keterangan }}
	const [searchSiswa, setSearchSiswa] = useState('');

	// State UI
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	// --- 1. Fetch Data Awal (Kelas, Siswa, Mapel) ---
	useEffect(() => {
		const fetchInitial = async () => {
			if (!id || isAcademicLoading) return;
			try {
				const supabase = createClient();
				const { data: dataKelas } = await supabase.from('kelas').select('*').eq('id', id).single();
				
				if (dataKelas) {
					setKelasDetail(dataKelas);
					setNamaKelas(dataKelas.nama_kelas);

					const { data: dataSiswa } = await supabase.from('siswa').select('*').eq('status', 'Aktif').eq('kelas', dataKelas.nama_kelas);
					setSiswaList(dataSiswa || []);
				}

				const dataMapel = await fetch(`/api/mapel?all=false&${buildPeriodeQuery()}`, { cache: 'no-store' }).then(res => res.json());
				setMapelList(dataMapel || []);
			} catch (err) {
				console.error(err);
				Swal.fire('Error', 'Gagal memuat data awal', 'error');
			} finally {
				setLoading(false);
			}
		};
		fetchInitial();
	}, [id, buildPeriodeQuery, isAcademicLoading]);

	// --- 2. Fetch Daftar Sesi Absensi ketika Mapel dipilih ---
	const fetchRiwayatSesi = useCallback(async () => {
		if (!namaKelas || !selectedMapel) {
			setDaftarSesi([]);
			setSelectedTanggal('');
			setSelectedJamKe('');
			return;
		}

		try {
			setLoadingSesi(true);
			const supabase = createClient();
			let sesiQ = supabase.from('absensi_mapel').select('tanggal, jam_ke, created_at').eq('kelas', namaKelas).eq('mapel', selectedMapel);
			if (activeTahunAjar) sesiQ = sesiQ.eq('tahun_ajar', activeTahunAjar);
			if (activeSemester) sesiQ = sesiQ.eq('semester', Number(activeSemester));
			const { data } = await sesiQ;
			
			if (data) {
				const sesiMap = new Map();
				data.forEach((item) => {
					const tgl = typeof item.tanggal === 'string' ? item.tanggal.slice(0, 10) : item.tanggal;
					const jam = item.jam_ke || '-';
					const key = `${tgl}|${jam}`;
					if (tgl) {
						sesiMap.set(key, { tanggal: tgl, jam_ke: jam, created_at: item.created_at });
					}
				});

				const sesiArray = Array.from(sesiMap.values()).sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
				setDaftarSesi(sesiArray);
			}
		} catch (err) {
			console.error('Error fetching sesi:', err);
		} finally {
			setLoadingSesi(false);
		}
	}, [namaKelas, selectedMapel, activeTahunAjar, activeSemester]);

	useEffect(() => {
		fetchRiwayatSesi();
		window.addEventListener('focus', fetchRiwayatSesi);
		// Reset selected jika ganti mapel
		setSelectedTanggal('');
		setSelectedJamKe('');
		return () => window.removeEventListener('focus', fetchRiwayatSesi);
	}, [fetchRiwayatSesi]);

	const filteredSesi = useMemo(() => {
		if (!searchSesi.trim()) return daftarSesi;
		const q = searchSesi.toLowerCase().trim();
		return daftarSesi.filter((item) => {
			const formatted = new Date(item.tanggal).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).toLowerCase();
			const jamStr = String(item.jam_ke || '').toLowerCase();
			return item.tanggal.toLowerCase().includes(q) || formatted.includes(q) || jamStr.includes(q);
		});
	}, [daftarSesi, searchSesi]);

	const filteredSiswa = useMemo(() => {
		if (!searchSiswa.trim()) return siswaList;
		const q = searchSiswa.toLowerCase().trim();
		return siswaList.filter((s) =>
			(s.nama_lengkap && s.nama_lengkap.toLowerCase().includes(q)) ||
			(s.nis && String(s.nis).toLowerCase().includes(q))
		);
	}, [siswaList, searchSiswa]);

	// --- 3. Load Detail Sesi ketika sesi dipilih ---
	useEffect(() => {
		if (!selectedTanggal || !selectedJamKe || !selectedMapel) {
			setTanggalEdit('');
			setJamKeEdit('');
			setAbsensiMap({});
			return;
		}

		const loadSesiDetail = async () => {
			try {
				const supabase = createClient();
				let sesiDetailQ = supabase.from('absensi_mapel').select('sesi_id').eq('kelas', namaKelas).eq('mapel', selectedMapel).eq('tanggal', selectedTanggal).eq('jam_ke', selectedJamKe);
				if (activeTahunAjar) sesiDetailQ = sesiDetailQ.eq('tahun_ajar', activeTahunAjar);
				if (activeSemester) sesiDetailQ = sesiDetailQ.eq('semester', Number(activeSemester));
				const { data: sesi } = await sesiDetailQ.single();
				if (sesi) {
					const { data: details } = await supabase.from('absensi_mapel_siswa').select('siswa_id, status, keterangan').eq('sesi_id', sesi.sesi_id);
					setTanggalEdit(selectedTanggal);
					setJamKeEdit(selectedJamKe);

					const map = {};
					(details || []).forEach((item) => {
						map[item.siswa_id] = {
							status: item.status,
							keterangan: item.keterangan || '',
						};
					});
					setAbsensiMap(map);
				}
			} catch (err) {
				console.error('Error loading detail:', err);
			}
		};

		loadSesiDetail();
	}, [selectedTanggal, selectedJamKe, namaKelas, selectedMapel, activeTahunAjar, activeSemester]);

	// --- 4. Handler Input Perubahan ---
	const handleStatusChange = (siswaId, val) => {
		setAbsensiMap((prev) => ({
			...prev,
			[siswaId]: {
				...prev[siswaId],
				status: val,
			},
		}));
	};

	const handleKeteranganChange = (siswaId, val) => {
		setAbsensiMap((prev) => ({
			...prev,
			[siswaId]: {
				...prev[siswaId],
				keterangan: val,
			},
		}));
	};

	// --- 5. Simpan Perubahan (Bulk Update) ---
	const handleSimpan = async () => {
		if (!selectedTanggal || !selectedJamKe) return;

		setSaving(true);
		swalProcess('Sedang Menyimpan...', 'Mohon tunggu, sedang menyimpan perubahan riwayat absensi...');

		try {
			const supabase = createClient();
			
			const { data: existingSesi, error: findErr } = await supabase.from('absensi_mapel').select('sesi_id').eq('kelas', namaKelas).eq('mapel', selectedMapel).eq('tanggal', selectedTanggal).eq('jam_ke', selectedJamKe).maybeSingle();
			if (findErr) throw findErr;
			if (!existingSesi) throw new Error('Sesi tidak ditemukan');

			let sesiId = existingSesi.sesi_id;

			if (selectedTanggal !== tanggalEdit || selectedJamKe !== jamKeEdit) {
				// Check if new combo already exists
				const { data: checkNew } = await supabase.from('absensi_mapel').select('sesi_id').eq('kelas', namaKelas).eq('mapel', selectedMapel).eq('tanggal', tanggalEdit).eq('jam_ke', jamKeEdit).maybeSingle();
				if (checkNew) {
					throw new Error('Sesi untuk tanggal dan jam tersebut sudah ada');
				}
				const { data: updatedSesi, error: updErr } = await supabase.from('absensi_mapel').update({ tanggal: tanggalEdit, jam_ke: jamKeEdit }).eq('sesi_id', sesiId).select();
				if (updErr) throw updErr;
				if (!updatedSesi || updatedSesi.length === 0) {
					throw new Error('Gagal memperbarui sesi absensi (akses ditolak atau sesi tidak ditemukan).');
				}
			}

			const { error: delErr } = await supabase.from('absensi_mapel_siswa').delete().eq('sesi_id', sesiId);
			if (delErr) throw delErr;
			
			const absensiList = Object.keys(absensiMap).map((siswaId) => ({
				sesi_id: sesiId,
				siswa_id: siswaId,
				status: absensiMap[siswaId].status,
				keterangan: absensiMap[siswaId].keterangan || '',
			}));
			
			if (absensiList.length > 0) {
				const { error: insErr } = await supabase.from('absensi_mapel_siswa').insert(absensiList);
				if (insErr) throw insErr;
			}

			await fetchRiwayatSesi();
			if (tanggalEdit !== selectedTanggal || jamKeEdit !== selectedJamKe) {
				setSelectedTanggal(tanggalEdit);
				setSelectedJamKe(jamKeEdit);
			}

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil',
				text: 'Perubahan riwayat absensi mapel disimpan',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		} catch (error) {
			console.error(error);
			Swal.fire('Error', error.message, 'error');
		} finally {
			setSaving(false);
		}
	};

	// --- 6. Hapus Sesi ---
	const handleHapusSesi = async () => {
		if (!selectedTanggal || !selectedJamKe) return;

		const resConfirm = await Swal.fire({
			title: 'Hapus Sesi Absensi Mapel?',
			text: `Sesi Absen (${selectedTanggal}, Jam ${selectedJamKe}) akan dihapus secara permanen beserta data seluruh siswa!`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#EF4444',
			cancelButtonColor: '#6B7280',
			confirmButtonText: 'Ya, Hapus!',
			cancelButtonText: 'Batal',
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			preConfirm: async () => {
				try {
					const res = await fetch(
						`/api/absensi-mapel?kelas=${encodeURIComponent(namaKelas)}&mapel=${encodeURIComponent(selectedMapel)}&tanggal=${encodeURIComponent(selectedTanggal)}&jam_ke=${encodeURIComponent(selectedJamKe)}`,
						{ method: 'DELETE', credentials: 'include' }
					);
					if (!res.ok) {
						const errData = await res.json().catch(() => ({}));
						throw new Error(errData.error || 'Gagal menghapus sesi absensi (akses ditolak).');
					}
					return true;
				} catch (err) {
					Swal.showValidationMessage(err.message || 'Gagal menghapus sesi absen mapel');
					return false;
				}
			},
		});

		if (resConfirm.isConfirmed) {
			setSelectedTanggal('');
			setSelectedJamKe('');
			await fetchRiwayatSesi();
			await Swal.fire({
				icon: 'success',
				title: 'Terhapus!',
				text: 'Sesi absensi mapel berhasil dihapus.',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	if (loading) return <Loader />;

	return (
		<main className='min-h-screen bg-[#FFF5F0] pb-20'>
			<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8'>
				<SectionHeader
					title={'Kelola Riwayat Absensi Mapel'}
					leftIcon={
						<svg
							xmlns='http://www.w3.org/2000/svg'
							fill='none'
							viewBox='0 0 24 24'
							strokeWidth='2'
							stroke='currentColor'
							className='w-6 h-6 text-purple-600'>
							<path
								strokeLinecap='round'
								strokeLinejoin='round'
								d='M15 19l-7-7 7-7'
							/>
						</svg>
					}
					onLeftClick={() => window.history.back()}
				/>

				{/* Filter Mapel */}
				<div className='mt-6 bg-[#F5C518] p-6 border-[4px] border-black shadow-[8px_8px_0px_0px_#0D0D0D] flex flex-col sm:flex-row items-center gap-4'>
					<label className='font-black text-black w-full sm:w-auto shrink-0 uppercase tracking-wider'>Pilih Mata Pelajaran :</label>
					<select
						required
						value={selectedMapel}
						onChange={(e) => setSelectedMapel(e.target.value)}
						className='w-full sm:w-64 px-4 py-3 bg-white border-[3px] border-black rounded-none focus:ring-0 focus:outline-none transition-all font-black text-black cursor-pointer hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[4px_4px_0px_0px_#0D0D0D]'>
						<option
							value=''
							disabled>
							-- Klik untuk Memilih --
						</option>
						{mapelList.map((m) => (
							<option
								key={m.id || m.mapel}
								value={m.mapel}>
								{m.mapel}
							</option>
						))}
					</select>
				</div>

				{selectedMapel && (
					<div className='mt-6 flex flex-col lg:flex-row gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500'>
						{/* SIDEBAR: Daftar Sesi */}
						<div className='w-full lg:w-[320px] shrink-0'>
							<div className='bg-white shadow-[6px_6px_0px_0px_#0D0D0D] border-[4px] border-black flex flex-col h-[300px] lg:h-[calc(100vh-140px)] overflow-hidden lg:sticky top-[80px]'>
								<div className='p-5 border-b-[4px] border-black bg-[#C4F0EB] flex-shrink-0'>
									<h2 className='text-2xl font-black text-black break-words uppercase'>{namaKelas}</h2>
									<div className='text-sm text-black font-bold mt-1.5 flex items-center gap-1.5 flex-wrap'>
										<div className='w-3 h-3 border-2 border-black bg-black'></div>
										<span className='uppercase'>{selectedMapel}</span>
									</div>
									{/* Search Sesi */}
									<div className='relative mt-3'>
										<input
											type='text'
											placeholder='Cari sesi (tanggal/jam)...'
											value={searchSesi}
											onChange={(e) => setSearchSesi(e.target.value)}
											className='w-full pl-8 pr-7 py-2 bg-white border-[3px] border-black font-bold text-xs outline-none'
										/>
										<svg className='w-3.5 h-3.5 absolute left-2.5 top-3 text-black' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
											<path strokeLinecap='round' strokeLinejoin='round' strokeWidth={3} d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z' />
										</svg>
										{searchSesi && (
											<button onClick={() => setSearchSesi('')} className='absolute right-2 top-2 text-black font-black text-xs'>✕</button>
										)}
									</div>
								</div>

								<div className='flex-1 overflow-y-auto p-4 space-y-3 bg-[#FFF5F0]'>
									{loadingSesi ? (
										<div className='py-8 text-center text-sm font-bold text-black uppercase'>Memuat daftar sesi...</div>
									) : daftarSesi.length === 0 ? (
										<div className='py-8 text-center flex flex-col items-center justify-center text-black'>
											<svg
												className='w-12 h-12 mb-3 text-black'
												fill='none'
												viewBox='0 0 24 24'
												stroke='currentColor'>
												<path
													strokeLinecap='round'
													strokeLinejoin='round'
													strokeWidth={2}
													d='M12 6v6m0 0v6m0-6h6m-6 0H6'
												/>
											</svg>
											<p className='text-sm font-black uppercase'>Belum ada riwayat terekam.</p>
										</div>
									) : filteredSesi.length === 0 ? (
										<div className='py-8 text-center text-xs font-bold text-black uppercase'>
											Tidak ada sesi &quot;{searchSesi}&quot;
										</div>
									) : (
										filteredSesi.map((item, idx) => {
											const isSelected = selectedTanggal === item.tanggal && selectedJamKe === item.jam_ke;
											return (
												<button
													key={idx}
													onClick={() => {
														setSelectedTanggal(item.tanggal);
														setSelectedJamKe(item.jam_ke);
													}}
													className={`w-full text-left p-4 border-[3px] border-black transition-transform duration-200 ${
														isSelected ? 'bg-[#2F80ED] text-white shadow-[4px_4px_0px_0px_#0D0D0D] -translate-y-1 -translate-x-1' : 'bg-white text-black hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[4px_4px_0px_0px_#0D0D0D]'
													}`}>
													<div className='flex items-start justify-between'>
														<div className='flex items-center gap-3'>
															<div className={`w-10 h-10 border-[3px] border-black flex items-center justify-center ${isSelected ? 'bg-white text-[#2F80ED]' : 'bg-[#E2D4F0] text-black'}`}>
																<svg
																	className='w-6 h-6'
																	fill='none'
																	stroke='currentColor'
																	viewBox='0 0 24 24'>
																	<path
																		strokeLinecap='round'
																		strokeLinejoin='round'
																		strokeWidth={3}
																		d='M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z'
																	/>
																</svg>
															</div>
															<div>
																<div className={`font-black text-lg ${isSelected ? 'text-white' : 'text-black'}`}>
																	{new Date(item.tanggal).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
																</div>
																<div className={`text-xs mt-0.5 font-bold uppercase tracking-widest flex items-center gap-1.5 flex-wrap ${isSelected ? 'text-white/90' : 'text-gray-700'}`}>
																	<span>Jam Ke- {item.jam_ke}</span>
																	{item.created_at && (
																		<span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border font-bold ${isSelected ? 'border-white bg-white/20 text-white' : 'border-black bg-yellow-100 text-black'}`}>
																			🕒 {getTimeWIB(item.created_at)} WIB
																		</span>
																	)}
																</div>
															</div>
														</div>
													</div>
												</button>
											);
										})
									)}
								</div>
							</div>
						</div>

						{/* KONTEN UTAMA: Form Edit Detail Sesi */}
						<div className='flex-1'>
							{!selectedTanggal ? (
								<div className='bg-white border-[4px] border-black shadow-[6px_6px_0px_0px_#0D0D0D] h-[calc(100vh-140px)] flex flex-col items-center justify-center text-center p-8'>
									<div className='w-24 h-24 bg-[#E2D4F0] border-[4px] border-black flex items-center justify-center mb-6 shadow-[4px_4px_0px_0px_#0D0D0D]'>
										<svg
											className='w-12 h-12 text-black'
											fill='none'
											stroke='currentColor'
											viewBox='0 0 24 24'>
											<path
												strokeLinecap='round'
												strokeLinejoin='round'
												strokeWidth={2}
												d='M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2'
											/>
										</svg>
									</div>
									<h3 className='text-2xl font-black text-black mb-2 uppercase'>Pilih Sesi Rekaman</h3>
									<p className='text-black font-bold max-w-sm'>Pilih absensi dari daftar di sebelah kiri untuk melihat, mengedit kehadiran, mengganti tanggal, atau menghapus sesi secara permanen.</p>
								</div>
							) : (
								<div className='bg-white border-[4px] border-black shadow-[6px_6px_0px_0px_#0D0D0D] overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300'>
									{/* Header Form Detail */}
									<div className='border-b-[4px] border-black bg-[#FFE8DC] p-6 sm:p-8 relative'>
										<div className='flex flex-col xl:flex-row xl:items-start justify-between gap-6'>
											<div className='flex-1 max-w-2xl'>
												<h3 className='text-2xl font-black text-black mb-4 uppercase'>Pengaturan Data Sesi Kemarin</h3>
												<div className='flex flex-col sm:flex-row gap-4'>
													<div className='flex-1'>
														<label className='block text-sm font-black text-black uppercase tracking-wider mb-1.5'>Ubah Tanggal Sesi</label>
														<input
															type='date'
															value={tanggalEdit}
															onChange={(e) => setTanggalEdit(e.target.value)}
															className='w-full px-4 py-2.5 bg-white border-[3px] border-black rounded-none focus:outline-none focus:shadow-[4px_4px_0px_0px_#0D0D0D] transition-all font-bold text-black'
														/>
													</div>
													<div className='flex-1'>
														<label className='block text-sm font-black text-black uppercase tracking-wider mb-1.5'>Ubah Jam Ke</label>
														<input
															type='text'
															placeholder='Contoh: 1-2'
															value={jamKeEdit}
															onChange={(e) => setJamKeEdit(e.target.value)}
															className='w-full px-4 py-2.5 bg-white border-[3px] border-black rounded-none focus:outline-none focus:shadow-[4px_4px_0px_0px_#0D0D0D] transition-all font-bold text-black'
														/>
													</div>
												</div>
											</div>

											{/* Tampilan Action Buttons */}
											<div className='flex gap-3 sm:flex-row xl:flex-col sm:min-w-[160px] pt-2 xl:pt-0'>
												<button
													onClick={handleSimpan}
													disabled={saving}
													className='flex-1 xl:flex-none flex items-center justify-center gap-2 px-6 py-3 bg-[#2F80ED] text-white border-[3px] border-black font-black uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[4px_4px_0px_0px_#0D0D0D]'>
													{saving ? (
														<div className='w-5 h-5 border-[3px] border-white/30 border-t-white rounded-none animate-spin'></div>
													) : (
														<>
															<svg
																className='w-6 h-6'
																fill='none'
																stroke='currentColor'
																viewBox='0 0 24 24'>
																<path
																	strokeLinecap='round'
																	strokeLinejoin='round'
																	strokeWidth={3}
																	d='M5 13l4 4L19 7'
																/>
															</svg>
															<span>Simpan</span>
														</>
													)}
												</button>

												<button
													onClick={handleHapusSesi}
													disabled={saving}
													className='flex-1 xl:flex-none flex items-center justify-center gap-2 px-6 py-3 bg-[#E8451A] text-white border-[3px] border-black font-black uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[4px_4px_0px_0px_#0D0D0D]'>
													<svg
														className='w-6 h-6'
														fill='none'
														stroke='currentColor'
														viewBox='0 0 24 24'>
														<path
															strokeLinecap='round'
															strokeLinejoin='round'
															strokeWidth={3}
															d='M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16'
														/>
													</svg>
													<span>Hapus</span>
												</button>
											</div>
										</div>
									</div>

									{/* Daftar Siswa dan Absensinya */}
									<div className='p-4 sm:p-6 lg:p-8 bg-white'>
										<div className='bg-white border-[4px] border-black overflow-hidden'>
											{siswaList.length === 0 ? (
												<div className='p-8 text-center text-black font-black uppercase'>Tidak ada siswa di kelas ini.</div>
											) : (
												<>
													{/* Search Siswa Toolbar */}
													<div className='p-4 bg-[#FFE8DC] border-b-[4px] border-black flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
														<div className='relative flex-1 max-w-md'>
															<input
																type='text'
																placeholder='Cari nama atau NIS siswa...'
																value={searchSiswa}
																onChange={(e) => setSearchSiswa(e.target.value)}
																className='w-full pl-9 pr-8 py-2 bg-white border-[3px] border-black font-bold text-xs outline-none focus:shadow-[3px_3px_0px_0px_#0D0D0D]'
															/>
															<svg className='w-4 h-4 absolute left-2.5 top-2.5 text-black' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
																<path strokeLinecap='round' strokeLinejoin='round' strokeWidth={3} d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z' />
															</svg>
															{searchSiswa && (
																<button onClick={() => setSearchSiswa('')} className='absolute right-2 top-2 text-black font-black text-xs'>✕</button>
															)}
														</div>
														<div className='text-xs font-black uppercase text-black bg-white border-[2px] border-black px-3 py-1.5 shadow-[2px_2px_0px_0px_#0D0D0D]'>
															{searchSiswa.trim() ? `Menampilkan ${filteredSiswa.length} dari ${siswaList.length} siswa` : `Total ${siswaList.length} siswa`}
														</div>
													</div>

													{filteredSiswa.length === 0 ? (
														<div className='p-8 text-center text-black font-black uppercase text-sm'>
															Tidak ada siswa yang cocok dengan &quot;{searchSiswa}&quot;
														</div>
													) : (
														<div className='overflow-x-auto'>
															<table className='w-full min-w-[500px]'>
																<thead>
																	<tr className='bg-[#C4F0EB] border-b-[4px] border-black'>
																		<th className='px-4 sm:px-6 py-4 text-left text-sm font-black text-black uppercase tracking-wider w-[40%] border-r-[4px] border-black'>Data Siswa</th>
																		<th className='px-4 sm:px-6 py-4 text-left text-sm font-black text-black uppercase tracking-wider'>Kehadiran & Keterangan</th>
																	</tr>
																</thead>
																<tbody className='divide-y-[4px] divide-black'>
																	{filteredSiswa.map((siswa, idx) => {
																		const currentVal = absensiMap[siswa.id] || { status: 'Hadir', keterangan: '' };

																		return (
																			<tr
																				key={siswa.id}
																				className='hover:bg-gray-100 transition-colors group'>
																				{/* Info Siswa */}
																				<td className='px-4 sm:px-6 py-4 align-top border-r-[4px] border-black'>
																					<div className='flex items-center gap-4'>
																						<div className='w-10 h-10 border-[3px] border-black bg-[#E2D4F0] text-black flex items-center justify-center font-black shadow-[2px_2px_0px_0px_#0D0D0D] flex-shrink-0'>
																							{idx + 1}
																						</div>
																						<div>
																							<p className='font-black text-black text-lg group-hover:text-[#2F80ED] transition-colors'>{siswa.nama_lengkap}</p>
																							<p className='text-xs font-bold text-gray-600 mt-0.5 uppercase tracking-widest'>NIS: {siswa.nis || '-'}</p>
																						</div>
																					</div>
																				</td>

																				{/* Edit Absensi UI */}
																				<td className='px-4 sm:px-6 py-4'>
																					<div className='flex flex-wrap gap-3 mb-3'>
																						{[
																							{ val: 'Hadir', label: 'Hadir', activeBg: 'bg-[#00A693]', activeText: 'text-white' },
																							{ val: 'Izin', label: 'Izin', activeBg: 'bg-[#2F80ED]', activeText: 'text-white' },
																							{ val: 'Sakit', label: 'Sakit', activeBg: 'bg-[#F5C518]', activeText: 'text-black' },
																							{ val: 'Alpa', label: 'Alpa', activeBg: 'bg-[#E8451A]', activeText: 'text-white' },
																						].map((opt) => {
																							const isSelected = currentVal.status === opt.val || (opt.val === 'Alpa' && currentVal.status === 'Alpha');
																							return (
																								<label
																									key={opt.val}
																									className={`relative flex items-center justify-center px-4 py-2 border-[3px] border-black font-black uppercase cursor-pointer transition-transform duration-200 ${
																										isSelected ? `${opt.activeBg} ${opt.activeText} shadow-[4px_4px_0px_0px_#0D0D0D] -translate-y-1 -translate-x-1` : 'bg-white text-black hover:bg-gray-50 hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[4px_4px_0px_0px_#0D0D0D]'
																									}`}>
																									<input
																										type='radio'
																										name={`status-${siswa.id}`}
																										value={opt.val}
																										checked={isSelected}
																										onChange={(e) => handleStatusChange(siswa.id, e.target.value)}
																										className='sr-only'
																									/>
																									<span>{opt.label}</span>
																								</label>
																							);
																						})}
																					</div>

																					{/* Input Keterangan */}
																					<input
																						type='text'
																						placeholder='Keterangan (Opsional / Alasan Sakit)'
																						value={currentVal.keterangan || ''}
																						onChange={(e) => handleKeteranganChange(siswa.id, e.target.value)}
																						className='w-full mt-2 text-sm font-bold text-black px-4 py-3 bg-white border-[3px] border-black rounded-none focus:outline-none focus:shadow-[4px_4px_0px_0px_#0D0D0D] transition-all'
																					/>
																				</td>
																			</tr>
																		);
																	})}
																</tbody>
															</table>
														</div>
													)}
												</>
											)}
										</div>
									</div>
								</div>
							)}
						</div>
					</div>
				)}
			</div>
		</main>
	);
}
