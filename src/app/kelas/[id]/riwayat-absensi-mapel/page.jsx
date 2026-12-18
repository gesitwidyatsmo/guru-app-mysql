'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import { swalProcess } from '@/lib/swal';
import {
	ArrowLeft,
	Calendar,
	ChevronDown,
	Clock,
	FileText,
	History,
	Save,
	Search,
	Trash2,
	Users,
	X,
} from 'lucide-react';
import Loader from '../../../components/loading';
import { createClient } from '@/utils/supabase/client';
import { getTimeWIB } from '@/lib/kbmRealtimeUtils';
import { useAcademic } from '@/context/AcademicContext';
import AcademicPeriodChip from '@/app/components/AcademicPeriodChip';
import { normStatus } from '@/lib/absensiUtils';

export default function RiwayatAbsensiMapelPage() {
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, buildPeriodeQuery, isLoading: isAcademicLoading } = useAcademic();
	const activeTahunAjar = tahunAjar || tahunAjarAktif || '';
	const activeSemester = semester || semesterAktif || 1;
	const params = useParams();
	const router = useRouter();
	const id = params.id;
	const detailSectionRef = useRef(null);

	// State Data Master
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

	const liveSummary = useMemo(() => {
		let h = 0, s = 0, i = 0, a = 0;
		siswaList.forEach((siswa) => {
			const st = normStatus(absensiMap[siswa.id]?.status || 'Hadir');
			if (st === 'hadir') h++;
			else if (st === 'sakit') s++;
			else if (st === 'izin') i++;
			else if (st === 'alfa') a++;
		});
		return { h, s, i, a };
	}, [siswaList, absensiMap]);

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

	const handleSelectSession = (item) => {
		setSelectedTanggal(item.tanggal);
		setSelectedJamKe(item.jam_ke);
		if (typeof window !== 'undefined' && window.innerWidth < 1024) {
			setTimeout(() => {
				detailSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
			}, 100);
		}
	};

	const STATUS_OPTIONS = [
		{ val: 'Hadir', label: 'Hadir', activeBg: 'bg-[#52B788]', chipBg: 'bg-[#52B788]/25' },
		{ val: 'Izin', label: 'Izin', activeBg: 'bg-[#6C91BF]', chipBg: 'bg-[#6C91BF]/25' },
		{ val: 'Sakit', label: 'Sakit', activeBg: 'bg-[#F2CC8F]', chipBg: 'bg-[#F2CC8F]/50' },
		{ val: 'Alpa', label: 'Alpa', activeBg: 'bg-[#E07A5F]', chipBg: 'bg-[#E07A5F]/25' },
	];

	return (
		<main className='min-h-[100dvh] bg-[var(--background)] theme-calm-nordic pb-40 md:pb-28 font-sans'>
			{/* --- Header & Pemilih Mapel --- */}
			<header className='bg-white border-b-[3px] border-[#18181B]'>
				<div className='max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-5 flex flex-col gap-4'>
					{/* Top Bar: Back + Title + Period */}
					<div className='flex flex-wrap items-center justify-between gap-3'>
						<div className='flex items-center gap-3 min-w-0'>
							<button
								type='button'
								onClick={() => router.back()}
								aria-label='Kembali'
								className='w-11 h-11 bg-[#F6F4EF] hover:bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-center shrink-0 cursor-pointer text-[#18181B]'>
								<ArrowLeft className='w-5 h-5' strokeWidth={2.5} />
							</button>
							<div className='min-w-0'>
								<div className='flex flex-wrap items-center gap-2'>
									<h1 className='text-lg sm:text-2xl font-black text-[#18181B] tracking-tight'>
										Riwayat Absensi Mapel
									</h1>
									<AcademicPeriodChip align='left' />
								</div>
								<div className='flex flex-wrap items-center gap-1.5 mt-1.5'>
									{namaKelas && (
										<span className='px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#F2CC8F] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B]'>
											Kelas {namaKelas}
										</span>
									)}
									<span className='px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border-2 border-[#18181B] bg-[#EDEAE2] text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] inline-flex items-center gap-1'>
										<Users className='w-3 h-3' strokeWidth={2.5} />
										<span>{siswaList.length} Siswa</span>
									</span>
								</div>
							</div>
						</div>
					</div>

					{/* Filter Mapel */}
					<div className='bg-[#F6F4EF] border-2 border-[#18181B] rounded-2xl p-3.5 sm:p-4 shadow-[3px_3px_0px_0px_#18181B] flex flex-col sm:flex-row sm:items-end justify-between gap-3'>
						<div className='flex-1 max-w-md'>
							<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1.5'>
								Pilih Mata Pelajaran
							</label>
							<div className='relative'>
								<select
									required
									value={selectedMapel}
									onChange={(e) => setSelectedMapel(e.target.value)}
									className='neo-input !h-11 !py-2 !pr-9 appearance-none bg-white text-base sm:text-sm font-bold cursor-pointer w-full'>
									<option value='' disabled>
										-- Pilih Mata Pelajaran --
									</option>
									{mapelList.map((m) => (
										<option key={m.id || m.mapel} value={m.mapel}>
											{m.mapel}
										</option>
									))}
								</select>
								<ChevronDown className='w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#18181B]' strokeWidth={2.5} />
							</div>
						</div>

						{selectedMapel && (
							<div className='flex items-center gap-2 flex-wrap'>
								<span className='px-3 py-2 rounded-xl bg-white border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] text-xs font-black text-[#18181B] inline-flex items-center gap-1.5'>
									<History className='w-4 h-4' strokeWidth={2.5} />
									<span>{loadingSesi ? 'Memuat sesi...' : `${daftarSesi.length} Sesi Terekam`}</span>
								</span>
							</div>
						)}
					</div>
				</div>
			</header>

			<div className='max-w-7xl mx-auto px-4 sm:px-6 pt-5'>
				{!selectedMapel ? (
					/* Empty State Sebelum Pilih Mapel + Quick-Pick Chips */
					<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] p-6 sm:p-10 text-center'>
						<div className='w-16 h-16 mx-auto rounded-2xl bg-[#F2CC8F] border-2 border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] flex items-center justify-center mb-4 text-[#18181B]'>
							<History className='w-8 h-8' strokeWidth={2.5} />
						</div>
						<h2 className='text-lg sm:text-xl font-black text-[#18181B]'>
							Pilih Mata Pelajaran Terlebih Dahulu
						</h2>
						<p className='text-xs sm:text-sm font-medium text-[#18181B]/75 max-w-md mx-auto mt-1.5'>
							Pilih mata pelajaran melalui dropdown di atas atau klik langsung salah satu mapel di bawah untuk membuka riwayat sesi kelas {namaKelas || 'ini'}.
						</p>

						{mapelList.length > 0 && (
							<div className='mt-6 max-w-2xl mx-auto'>
								<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/60 mb-2.5'>
									Akses Cepat Mata Pelajaran
								</p>
								<div className='flex flex-wrap items-center justify-center gap-2'>
									{mapelList.map((m) => (
										<button
											key={m.id || m.mapel}
											type='button'
											onClick={() => setSelectedMapel(m.mapel)}
											className='px-3.5 py-2 min-h-[40px] bg-[#F6F4EF] hover:bg-[#F2CC8F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs font-black cursor-pointer'>
											{m.mapel}
										</button>
									))}
								</div>
							</div>
						)}
					</div>
				) : (
					<div className='flex flex-col lg:flex-row gap-5 items-start'>
						{/* SIDEBAR: Daftar Sesi */}
						<aside className='w-full lg:w-[330px] shrink-0 lg:sticky lg:top-6'>
							<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] overflow-hidden flex flex-col max-h-[340px] lg:max-h-[calc(100dvh-48px)]'>
								<div className='p-4 border-b-2 border-[#18181B] bg-[#EDEAE2] shrink-0'>
									<div className='flex items-center justify-between gap-2'>
										<div className='min-w-0'>
											<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/65'>
												Daftar Sesi • {namaKelas}
											</p>
											<h2 className='text-base font-black text-[#18181B] truncate'>
												{selectedMapel}
											</h2>
										</div>
										<span className='px-2.5 py-1 rounded-lg bg-[#F2CC8F] border-2 border-[#18181B] text-[11px] font-black text-[#18181B] shrink-0'>
											{daftarSesi.length} Sesi
										</span>
									</div>

									{/* Search Sesi */}
									<div className='relative mt-3'>
										<Search className='w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#18181B]/65 pointer-events-none' strokeWidth={2.5} />
										<input
											type='text'
											placeholder='Cari tanggal atau jam ke...'
											value={searchSesi}
											onChange={(e) => setSearchSesi(e.target.value)}
											className='w-full h-10 pl-9 pr-8 bg-white border-2 border-[#18181B] rounded-xl font-bold text-base sm:text-xs text-[#18181B] outline-none focus:shadow-[2px_2px_0px_0px_#18181B] transition-all'
										/>
										{searchSesi && (
											<button
												type='button'
												onClick={() => setSearchSesi('')}
												aria-label='Hapus pencarian sesi'
												className='absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md hover:bg-[#EDEAE2] flex items-center justify-center text-[#18181B] cursor-pointer'>
												<X className='w-3.5 h-3.5' strokeWidth={2.5} />
											</button>
										)}
									</div>
								</div>

								<div className='flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F6F4EF]'>
									{loadingSesi ? (
										<div className='py-8 text-center text-xs font-black text-[#18181B]/70 uppercase tracking-wider'>
											Memuat daftar sesi...
										</div>
									) : daftarSesi.length === 0 ? (
										<div className='py-8 px-4 text-center flex flex-col items-center justify-center text-[#18181B]'>
											<div className='w-12 h-12 rounded-xl bg-white border-2 border-[#18181B] flex items-center justify-center mb-2.5'>
												<Calendar className='w-6 h-6 text-[#18181B]/70' strokeWidth={2.5} />
											</div>
											<p className='text-xs font-black uppercase'>Belum ada riwayat terekam</p>
											<p className='text-[11px] font-medium text-[#18181B]/70 mt-1'>
												Sesi absensi yang disimpan untuk mapel ini akan muncul di sini.
											</p>
										</div>
									) : filteredSesi.length === 0 ? (
										<div className='py-8 text-center text-xs font-bold text-[#18181B]/75'>
											Tidak ada sesi yang cocok dengan &quot;{searchSesi}&quot;
										</div>
									) : (
										filteredSesi.map((item, idx) => {
											const isSelected = selectedTanggal === item.tanggal && selectedJamKe === item.jam_ke;
											return (
												<button
													key={`${item.tanggal}-${item.jam_ke}-${idx}`}
													type='button'
													onClick={() => handleSelectSession(item)}
													className={`w-full text-left p-3 rounded-xl border-2 border-[#18181B] transition-all cursor-pointer ${
														isSelected
															? 'bg-[#6C91BF] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]'
															: 'bg-white text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:bg-[#FBF5E6] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0px_0px_#18181B]'
													}`}>
													<div className='flex items-center gap-3'>
														<div className={`w-10 h-10 rounded-xl border-2 border-[#18181B] flex items-center justify-center shrink-0 ${isSelected ? 'bg-white text-[#18181B]' : 'bg-[#F2CC8F] text-[#18181B]'}`}>
															<Calendar className='w-5 h-5' strokeWidth={2.5} />
														</div>
														<div className='min-w-0 flex-1'>
															<div className='flex items-center justify-between gap-2'>
																<span className='font-black text-sm text-[#18181B] truncate'>
																	{new Date(item.tanggal).toLocaleDateString('id-ID', {
																		weekday: 'short',
																		day: 'numeric',
																		month: 'short',
																		year: 'numeric',
																	})}
																</span>
																{isSelected && (
																	<span className='px-1.5 py-0.5 rounded bg-white border border-[#18181B] text-[9px] font-black uppercase text-[#18181B] shrink-0'>
																		Aktif
																	</span>
																)}
															</div>
															<div className='text-[11px] mt-1 font-bold flex items-center gap-1.5 flex-wrap text-[#18181B]/85'>
																<span className={`px-2 py-0.5 rounded-md border border-[#18181B] font-black text-[10px] ${isSelected ? 'bg-white/90' : 'bg-[#EDEAE2]'}`}>
																	Jam Ke-{item.jam_ke}
																</span>
																{item.created_at && (
																	<span className={`px-2 py-0.5 rounded-md border border-[#18181B] font-bold text-[10px] inline-flex items-center gap-1 ${isSelected ? 'bg-white/80' : 'bg-[#FBF5E6]'}`}>
																		<Clock className='w-3 h-3' strokeWidth={2.5} />
																		<span>{getTimeWIB(item.created_at)} WIB</span>
																	</span>
																)}
															</div>
														</div>
													</div>
												</button>
											);
										})
									)}
								</div>
							</div>
						</aside>

						{/* KONTEN UTAMA: Editor Detail Sesi */}
						<section ref={detailSectionRef} className='flex-1 min-w-0 w-full scroll-mt-4'>
							{!selectedTanggal ? (
								<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] p-8 sm:p-12 lg:min-h-[420px] flex flex-col items-center justify-center text-center'>
									<div className='w-16 h-16 rounded-2xl bg-[#EDEAE2] border-2 border-[#18181B] shadow-[3px_3px_0px_0px_#18181B] flex items-center justify-center mb-4 text-[#18181B]'>
										<FileText className='w-8 h-8' strokeWidth={2.5} />
									</div>
									<h3 className='text-lg sm:text-xl font-black text-[#18181B]'>
										Pilih Sesi Rekaman
									</h3>
									<p className='text-xs sm:text-sm font-medium text-[#18181B]/75 max-w-sm mt-1.5'>
										Pilih salah satu tanggal sesi di daftar sesi untuk melihat, mengubah status kehadiran siswa, mengganti tanggal/jam, atau menghapus sesi.
									</p>
								</div>
							) : (
								<div className='space-y-4'>
									{/* Header Metadata Sesi + Tombol Aksi */}
									<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[4px_4px_0px_0px_#18181B] overflow-hidden'>
										<div className='border-b-2 border-[#18181B] bg-[#EDEAE2] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
											<div>
												<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/65'>
													Detail & Edit Sesi • Kelas {namaKelas}
												</p>
												<h3 className='text-base sm:text-lg font-black text-[#18181B] mt-0.5'>
													{selectedMapel}
												</h3>
											</div>

											<div className='flex items-center gap-2.5 flex-wrap'>
												<button
													type='button'
													onClick={handleSimpan}
													disabled={saving}
													className='flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none font-black text-xs sm:text-sm uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'>
													<Save className='w-4 h-4' strokeWidth={2.5} />
													<span>{saving ? 'Menyimpan...' : 'Simpan'}</span>
												</button>

												<button
													type='button'
													onClick={handleHapusSesi}
													disabled={saving}
													className='flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-[#E07A5F] hover:bg-[#d3674b] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none font-black text-xs sm:text-sm uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'>
													<Trash2 className='w-4 h-4' strokeWidth={2.5} />
													<span>Hapus Sesi</span>
												</button>
											</div>
										</div>

										<div className='p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 bg-white'>
											<div>
												<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
													Ubah Tanggal Sesi
												</label>
												<input
													type='date'
													value={tanggalEdit}
													onChange={(e) => setTanggalEdit(e.target.value)}
													className='neo-input !h-11 !py-2 bg-[#F6F4EF] focus:bg-white text-base sm:text-sm font-bold w-full'
												/>
											</div>
											<div>
												<label className='block text-[10px] font-black uppercase tracking-wider text-[#18181B]/75 mb-1'>
													Ubah Jam Ke
												</label>
												<input
													type='text'
													placeholder='Contoh: 1-2'
													value={jamKeEdit}
													onChange={(e) => setJamKeEdit(e.target.value)}
													className='neo-input !h-11 !py-2 bg-[#F6F4EF] focus:bg-white text-base sm:text-sm font-bold w-full'
												/>
											</div>
										</div>
									</div>

									{/* Toolbar Search Siswa + Live Summary */}
									{siswaList.length === 0 ? (
										<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] p-8 text-center text-sm font-black text-[#18181B] uppercase'>
											Tidak ada siswa di kelas ini.
										</div>
									) : (
										<>
											<div className='bg-white border-2 border-[#18181B] rounded-2xl p-3.5 shadow-[3px_3px_0px_0px_#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
												<div className='relative flex-1'>
													<Search className='w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#18181B]/65 pointer-events-none' strokeWidth={2.5} />
													<input
														type='text'
														placeholder='Cari nama atau NIS siswa...'
														value={searchSiswa}
														onChange={(e) => setSearchSiswa(e.target.value)}
														className='w-full h-11 pl-9 pr-9 bg-[#F6F4EF] focus:bg-white border-2 border-[#18181B] rounded-xl font-bold text-base sm:text-sm text-[#18181B] outline-none transition-all'
													/>
													{searchSiswa && (
														<button
															type='button'
															onClick={() => setSearchSiswa('')}
															aria-label='Hapus pencarian siswa'
															className='absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg hover:bg-[#EDEAE2] flex items-center justify-center text-[#18181B] cursor-pointer'>
															<X className='w-4 h-4' strokeWidth={2.5} />
														</button>
													)}
												</div>

												<div className='flex items-center justify-between sm:justify-end gap-2 flex-wrap'>
													<div className='flex items-center gap-1.5 text-[11px] font-black'>
														<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#52B788]/30 text-[#18181B]'>
															H: {liveSummary.h}
														</span>
														<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#F2CC8F]/60 text-[#18181B]'>
															S: {liveSummary.s}
														</span>
														<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#6C91BF]/30 text-[#18181B]'>
															I: {liveSummary.i}
														</span>
														<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#E07A5F]/35 text-[#18181B]'>
															A: {liveSummary.a}
														</span>
													</div>
													<span className='px-2.5 py-1 rounded-lg border-2 border-[#18181B] bg-[#EDEAE2] text-[11px] font-black text-[#18181B]'>
														{searchSiswa.trim() ? `${filteredSiswa.length}/${siswaList.length}` : `${siswaList.length} Siswa`}
													</span>
												</div>
											</div>

											{/* Daftar Kartu Siswa (Responsif, Bebas Horizontal Scroll) */}
											{filteredSiswa.length === 0 ? (
												<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] p-8 text-center text-sm font-black text-[#18181B]'>
													Tidak ada siswa yang cocok dengan &quot;{searchSiswa}&quot;
												</div>
											) : (
												<div className='space-y-3'>
													{filteredSiswa.map((siswa, idx) => {
														const currentVal = absensiMap[siswa.id] || { status: 'Hadir', keterangan: '' };
														const currentNorm = normStatus(currentVal.status);
														const activeOpt = STATUS_OPTIONS.find((o) => normStatus(o.val) === currentNorm) || STATUS_OPTIONS[0];

														return (
															<div
																key={siswa.id}
																className='bg-white border-2 border-[#18181B] rounded-2xl p-3.5 sm:p-4 shadow-[3px_3px_0px_0px_#18181B] transition-colors'>
																{/* Header Kartu Siswa */}
																<div className='flex items-start justify-between gap-2.5 mb-3'>
																	<div className='flex items-start gap-2.5 min-w-0'>
																		<div className='w-8 h-8 rounded-lg border-2 border-[#18181B] bg-[#F2CC8F] text-[#18181B] flex items-center justify-center font-black text-xs shrink-0 shadow-[2px_2px_0px_0px_#18181B]'>
																			{idx + 1}
																		</div>
																		<div className='min-w-0'>
																			<p className='font-black text-sm sm:text-base text-[#18181B] leading-snug break-words'>
																				{siswa.nama_lengkap}
																			</p>
																			<p className='text-[11px] font-bold text-[#18181B]/65 mt-0.5'>
																				NIS: {siswa.nis || '-'}
																			</p>
																		</div>
																	</div>

																	<span className={`px-2.5 py-1 rounded-lg border-2 border-[#18181B] text-[10px] font-black uppercase shrink-0 text-[#18181B] ${activeOpt.chipBg}`}>
																		{activeOpt.label}
																	</span>
																</div>

																{/* Grid 4 Tombol Status */}
																<div className='grid grid-cols-4 gap-2'>
																	{STATUS_OPTIONS.map((opt) => {
																		const isSelected = currentNorm === normStatus(opt.val);
																		return (
																			<label
																				key={opt.val}
																				className={`relative flex items-center justify-center min-h-[44px] px-2 py-2 rounded-xl border-2 border-[#18181B] font-black text-xs uppercase cursor-pointer transition-all select-none ${
																					isSelected
																						? `${opt.activeBg} text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] -translate-x-[1px] -translate-y-[1px]`
																						: 'bg-[#F6F4EF] text-[#18181B] hover:bg-white'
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
																	placeholder='Keterangan (opsional / alasan)...'
																	value={currentVal.keterangan || ''}
																	onChange={(e) => handleKeteranganChange(siswa.id, e.target.value)}
																	className='w-full mt-2.5 h-10 px-3 bg-[#F6F4EF] focus:bg-white border-2 border-[#18181B] rounded-xl text-base sm:text-xs font-bold text-[#18181B] placeholder:text-[#18181B]/45 outline-none transition-all'
																/>
															</div>
														);
													})}
												</div>
											)}
										</>
									)}
								</div>
							)}
						</section>
					</div>
				)}
			</div>

			{/* Floating Save Bar di Bawah saat Detail Sesi Terbuka */}
			{selectedMapel && selectedTanggal && siswaList.length > 0 && (
				<div className='neo-floating-bar bg-white'>
					<div className='max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3'>
						<div className='flex items-center gap-1.5 text-xs font-black text-[#18181B]'>
							<span className='hidden sm:inline text-[#18181B]/70 mr-1'>Ringkasan:</span>
							<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#52B788]/30'>H {liveSummary.h}</span>
							<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#F2CC8F]/60'>S {liveSummary.s}</span>
							<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#6C91BF]/30'>I {liveSummary.i}</span>
							<span className='px-2 py-1 rounded-lg border-2 border-[#18181B] bg-[#E07A5F]/35'>A {liveSummary.a}</span>
						</div>

						<button
							type='button'
							onClick={handleSimpan}
							disabled={saving}
							className='flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none font-black text-xs sm:text-sm uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'>
							<Save className='w-4 h-4' strokeWidth={2.5} />
							<span>{saving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
						</button>
					</div>
				</div>
			)}
		</main>
	);
}
