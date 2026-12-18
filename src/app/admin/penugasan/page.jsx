'use client';

import { useState, useEffect, useMemo } from 'react';
import Loader from '@/app/components/loading';
import Swal from 'sweetalert2';
import { createClient } from '@/utils/supabase/client';
import { useAdminAuth } from '../AdminLayoutClient';
import { useAcademic } from '@/context/AcademicContext';
import AcademicPeriodChip from '@/app/components/AcademicPeriodChip';

const buildKelasMapelKey = (kelas, mapel) =>
	`${String(kelas || '').trim().toLowerCase()}|||${String(mapel || '').trim().toLowerCase()}`;

export default function PenugasanPage() {
	const { role: authRole } = useAdminAuth();
	const { tahunAjar, tahunAjarAktif, isLoading: isAcademicLoading } = useAcademic();
	const activeTahunAjar = tahunAjar || tahunAjarAktif || '2026/2027';
	const isViewingActiveYear = !tahunAjarAktif || activeTahunAjar === tahunAjarAktif;
	const [penugasanList, setPenugasanList] = useState([]);
	const [guruList, setGuruList] = useState([]);
	const [kelasList, setKelasList] = useState([]);
	const [mapelList, setMapelList] = useState([]);
	const [loading, setLoading] = useState(true);
	const [currentUserRole, setCurrentUserRole] = useState(authRole || null);

	useEffect(() => {
		if (authRole) setCurrentUserRole(authRole);
	}, [authRole]);

	const [searchQuery, setSearchQuery] = useState('');
	const [filterKelas, setFilterKelas] = useState('all');
	const [filterMapel, setFilterMapel] = useState('all');
	const [showOnlyConflicts, setShowOnlyConflicts] = useState(false);

	const [isModalOpen, setIsModalOpen] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [formData, setFormData] = useState({
		id_user: '',
		kelas: '',
		mapel: '',
	});

	const fetchAllData = async () => {
		try {
			setLoading(true);
			const supabase = createClient();

			const {
				data: { user },
			} = await supabase.auth.getUser();
			if (!user) throw new Error('Sesi telah habis, silakan login ulang.');

			const { data: profile } = await supabase.from('users').select('role').eq('id_user', user.id).single();
			if (profile?.role !== 'Admin' && profile?.role !== 'Kepala Sekolah' && profile?.role !== 'Kurikulum') throw new Error('Akses KBM Ditolak.');
			setCurrentUserRole(profile?.role);

			// 1. Ambil data Penugasan KBM per Tahun Ajar (berlaku sama untuk Semester 1 & 2)
			const resKbm = await fetch(`/api/kbm?tahun_ajar=${encodeURIComponent(activeTahunAjar)}`, {
				cache: 'no-store',
			});
			const kbmData = resKbm.ok ? await resKbm.json() : [];
			if (!resKbm.ok) throw new Error(kbmData?.error || 'Gagal memuat data penugasan KBM.');

			setPenugasanList(Array.isArray(kbmData) ? kbmData : []);

			// 2. Ambil daftar Guru
			const { data: guruData } = await supabase.from('users').select('*').eq('role', 'Guru').order('nama_lengkap', { ascending: true });
			if (guruData) setGuruList(guruData);

			// 3. Ambil daftar Kelas
			const { data: kelasData } = await supabase.from('kelas').select('*').order('nama_kelas', { ascending: true });
			if (kelasData) setKelasList(kelasData);

			// 4. Ambil daftar Mapel
			const { data: mapelData } = await supabase.from('mapel').select('*').order('mapel', { ascending: true });
			if (mapelData) setMapelList(mapelData);
		} catch (error) {
			Swal.fire('Terjadi Kesalahan', error.message, 'error');
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		if (!isAcademicLoading) {
			fetchAllData();
		}
	}, [activeTahunAjar, isAcademicLoading]);

	// Petakan pasangan (kelas, mapel) -> daftar guru pengampu untuk mendeteksi kelas & mapel dengan >= 2 guru
	const kelasMapelTeachersMap = useMemo(() => {
		const map = new Map();
		penugasanList.forEach((item) => {
			const key = buildKelasMapelKey(item.kelas, item.mapel);
			if (!item.kelas || !item.mapel) return;
			if (!map.has(key)) {
				map.set(key, {
					key,
					kelas: item.kelas,
					mapel: item.mapel,
					teachersMap: new Map(),
					entries: [],
				});
			}
			const group = map.get(key);
			group.entries.push(item);
			const teacherKey = item.id_user || item.username;
			if (!group.teachersMap.has(teacherKey)) {
				group.teachersMap.set(teacherKey, {
					id_user: item.id_user,
					username: item.username,
					nama_guru: item.nama_guru,
				});
			}
		});

		const result = new Map();
		map.forEach((group, key) => {
			result.set(key, {
				key: group.key,
				kelas: group.kelas,
				mapel: group.mapel,
				teachers: Array.from(group.teachersMap.values()),
				entries: group.entries,
			});
		});
		return result;
	}, [penugasanList]);

	const { conflictMap, conflictList } = useMemo(() => {
		const cMap = new Map();
		const cList = [];
		kelasMapelTeachersMap.forEach((group, key) => {
			if (group.teachers.length >= 2) {
				cMap.set(key, group);
				cList.push(group);
			}
		});
		cList.sort((a, b) => a.kelas.localeCompare(b.kelas) || a.mapel.localeCompare(b.mapel));
		return { conflictMap: cMap, conflictList: cList };
	}, [kelasMapelTeachersMap]);

	const selectedPairInfo = useMemo(() => {
		if (!formData.kelas || !formData.mapel) return null;
		return kelasMapelTeachersMap.get(buildKelasMapelKey(formData.kelas, formData.mapel)) || null;
	}, [kelasMapelTeachersMap, formData.kelas, formData.mapel]);

	const isSameTeacherSelected = Boolean(
		selectedPairInfo && formData.id_user && selectedPairInfo.teachers.some((t) => t.id_user === formData.id_user)
	);
	const otherTeachersSelected = selectedPairInfo
		? selectedPairInfo.teachers.filter((t) => t.id_user !== formData.id_user)
		: [];

	const openModal = () => {
		if (!isViewingActiveYear) {
			Swal.fire(
				'Mode Arsip Tahun Ajar',
				`Anda sedang melihat arsip TA ${activeTahunAjar}. Pindah ke TA Aktif (${tahunAjarAktif}) terlebih dahulu untuk menambah penugasan baru.`,
				'info'
			);
			return;
		}
		setFormData({ id_user: '', kelas: '', mapel: '' });
		setIsModalOpen(true);
	};

	const handleSubmit = async (e) => {
		e.preventDefault();
		if (!isViewingActiveYear) {
			Swal.fire('Mode Arsip', `Tidak dapat menambah penugasan pada arsip TA ${activeTahunAjar}.`, 'warning');
			return;
		}
		if (!formData.id_user || !formData.kelas || !formData.mapel) {
			Swal.fire('Perhatian', 'Harap pilih Guru, Kelas, dan Mata Pelajaran!', 'warning');
			return;
		}

		// Cek apakah pasangan (kelas, mapel) sudah memiliki guru pengampu
		if (isSameTeacherSelected) {
			Swal.fire(
				'Penugasan Duplikat',
				`Guru ini sudah ditugaskan mengajar "${formData.mapel}" di kelas "${formData.kelas}".`,
				'warning'
			);
			return;
		}

		if (otherTeachersSelected.length > 0) {
			const existingNames = otherTeachersSelected.map((t) => t.nama_guru).join(', ');
			const confirmResult = await Swal.fire({
				title: 'Peringatan: Kelas & Mapel Sudah Ada Guru!',
				text: `Mata pelajaran "${formData.mapel}" di kelas "${formData.kelas}" sudah diampu oleh ${existingNames}. Jika dilanjutkan, kelas dan mapel ini akan memiliki ${selectedPairInfo.teachers.length + 1} guru sekaligus. Tetap tugaskan?`,
				icon: 'warning',
				showCancelButton: true,
				confirmButtonColor: '#E8451A',
				cancelButtonColor: '#0D0D0D',
				confirmButtonText: 'Ya, Tetap Tugaskan',
				cancelButtonText: 'Batal',
			});

			if (!confirmResult.isConfirmed) return;
		}

		try {
			setSubmitting(true);
			const res = await fetch('/api/kbm', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					id_user: formData.id_user,
					kelas: formData.kelas,
					mapel: formData.mapel,
					tahun_ajar: activeTahunAjar,
				}),
			});
			const resData = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(resData?.error || 'Gagal menyimpan penugasan KBM.');

			setIsModalOpen(false);
			await fetchAllData();
			Swal.fire({
				icon: 'success',
				title: 'Ditugaskan!',
				text: `Relasi mengajar KBM untuk TA ${activeTahunAjar} (Sem 1 & 2) telah diformalkan.`,
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		} catch (error) {
			Swal.fire('Gagal!', error.message, 'error');
		} finally {
			setSubmitting(false);
		}
	};

	const handleDelete = async (kbmId, infoTugas) => {
		if (!isViewingActiveYear) {
			Swal.fire('Mode Arsip', `Tidak dapat menghapus penugasan pada arsip TA ${activeTahunAjar}.`, 'warning');
			return;
		}
		const result = await Swal.fire({
			title: 'Cabut Wewenang Mengajar?',
			text: `Wewenang mengampu "${infoTugas.mapel}" di kelas "${infoTugas.kelas}" akan dicabut dari ${infoTugas.nama_guru}.`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#E8451A',
			cancelButtonColor: '#0D0D0D',
			confirmButtonText: 'Ya, Cabut!',
			cancelButtonText: 'Batal',
			showLoaderOnConfirm: true,
			allowOutsideClick: () => !Swal.isLoading(),
			preConfirm: async () => {
				try {
					const res = await fetch(`/api/kbm?id_kbm=${encodeURIComponent(kbmId)}`, {
						method: 'DELETE',
					});
					const resData = await res.json().catch(() => ({}));
					if (!res.ok) throw new Error(resData?.error || 'Gagal mencabut wewenang');
					return true;
				} catch (error) {
					Swal.showValidationMessage(error.message || 'Gagal mencabut wewenang');
					return false;
				}
			},
		});

		if (result.isConfirmed) {
			await fetchAllData();
			Swal.fire({
				icon: 'success',
				title: 'Dicabut!',
				text: 'Penugasan KBM berhasil dihapus.',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		}
	};

	// Filter data berdasarkan pencarian, filter kelas, filter mapel, & filter konflik 2+ guru
	const filteredList = useMemo(() => {
		return penugasanList.filter((item) => {
			const matchKelas = filterKelas === 'all' || item.kelas === filterKelas;
			const matchMapel = filterMapel === 'all' || item.mapel === filterMapel;
			const matchConflict =
				!showOnlyConflicts ||
				conflictMap.size === 0 ||
				conflictMap.has(buildKelasMapelKey(item.kelas, item.mapel));
			const q = searchQuery.toLowerCase().trim();
			const matchSearch =
				!q ||
				item.nama_guru.toLowerCase().includes(q) ||
				item.username.toLowerCase().includes(q) ||
				item.mapel.toLowerCase().includes(q) ||
				item.kelas.toLowerCase().includes(q);
			return matchKelas && matchMapel && matchConflict && matchSearch;
		});
	}, [penugasanList, filterKelas, filterMapel, searchQuery, showOnlyConflicts, conflictMap]);

	// Kelompokkan per Guru
	const groupedByGuru = useMemo(() => {
		return filteredList.reduce((acc, curr) => {
			if (!acc[curr.username]) {
				acc[curr.username] = {
					nama: curr.nama_guru,
					username: curr.username,
					tugas: [],
				};
			}
			acc[curr.username].tugas.push(curr);
			return acc;
		}, {});
	}, [filteredList]);

	if (loading && penugasanList.length === 0) return <Loader />;

	const activeGuruWithKBM = new Set(penugasanList.map((p) => p.username)).size;

	return (
		<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6'>
			{/* Monitoring Banner for Kepala Sekolah */}
			{currentUserRole === 'Kepala Sekolah' && (
				<div className='p-4 bg-indigo-50 border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center gap-3.5'>
					<span className='text-3xl shrink-0'>🎓</span>
					<div>
						<p className='text-xs sm:text-sm font-black text-indigo-950 uppercase tracking-tight'>Mode Monitoring Kepala Sekolah (Hanya Baca)</p>
						<p className='text-xs font-medium text-indigo-900 mt-0.5'>
							Anda memiliki hak akses penuh untuk meninjau seluruh distribusi penugasan mengajar dan beban guru per rombel/mapel. Pemetaan dan modifikasi penugasan KBM dikelola secara terpusat oleh Administrator.
						</p>
					</div>
				</div>
			)}

			{/* Page Header */}
			<div className='bg-white border-2 border-black rounded-2xl p-6 shadow-[5px_5px_0px_0px_#0D0D0D] flex flex-col md:flex-row items-start md:items-center justify-between gap-4'>
				<div>
					<div className='inline-flex items-center gap-2 px-3 py-1 bg-teal-300 border-2 border-black rounded-full text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] mb-2'>
						<span>📋</span> Distribusi Beban Mengajar
					</div>
					<h1 className='text-2xl sm:text-3xl font-black text-black tracking-tight'>
						Penugasan KBM & Rombel
					</h1>
					<p className='text-xs sm:text-sm font-medium text-gray-600 mt-1'>
						Atur relasi kewenangan akses mengajar guru untuk TA {activeTahunAjar} (berlaku sama untuk Semester 1 & 2).
					</p>
				</div>

				<div className='flex flex-wrap items-center gap-2.5 shrink-0 self-stretch sm:self-auto'>
					<AcademicPeriodChip />
					{currentUserRole !== 'Kepala Sekolah' && (
						<button
							onClick={openModal}
							className='neo-btn-primary flex items-center gap-2 text-xs sm:text-sm !py-3 !px-5 whitespace-nowrap shrink-0 justify-center'>
							<svg className='w-5 h-5' fill='none' stroke='currentColor' viewBox='0 0 24 24' strokeWidth='2.5'>
								<path strokeLinecap='round' strokeLinejoin='round' d='M12 4v16m8-8H4' />
							</svg>
							<span>Tambah Relasi Mengajar</span>
						</button>
					)}
				</div>
			</div>

			{/* Stat Highlights Bar */}
			<div className='grid grid-cols-1 sm:grid-cols-3 gap-4'>
				<div className='bg-white border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center justify-between'>
					<div>
						<p className='text-xs font-black uppercase text-gray-500'>Total Relasi Mengajar</p>
						<p className='text-2xl font-black text-black mt-0.5'>{penugasanList.length}</p>
					</div>
					<span className='w-10 h-10 bg-teal-300 border-2 border-black rounded-xl flex items-center justify-center font-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
						📋
					</span>
				</div>

				<div className='bg-yellow-50 border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center justify-between'>
					<div>
						<p className='text-xs font-black uppercase text-yellow-800'>Guru Aktif Mengajar</p>
						<p className='text-2xl font-black text-black mt-0.5'>{activeGuruWithKBM} / {guruList.length}</p>
					</div>
					<span className='w-10 h-10 bg-yellow-300 border-2 border-black rounded-xl flex items-center justify-center font-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
						👨‍🏫
					</span>
				</div>

				<div className='bg-purple-50 border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center justify-between'>
					<div>
						<p className='text-xs font-black uppercase text-purple-800'>Rombongan Belajar</p>
						<p className='text-2xl font-black text-black mt-0.5'>{kelasList.length} Kelas</p>
					</div>
					<span className='w-10 h-10 bg-purple-300 border-2 border-black rounded-xl flex items-center justify-center font-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
						🏫
					</span>
				</div>
			</div>

			{/* Warning Banner: Kelas & Mapel dengan >= 2 Guru */}
			{conflictList.length > 0 && (
				<div className='bg-amber-100 border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_0px_#0D0D0D] space-y-3'>
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='flex items-start gap-3'>
							<span className='w-10 h-10 bg-rose-500 text-white border-2 border-black rounded-xl flex items-center justify-center text-lg font-black shadow-[2px_2px_0px_0px_#0D0D0D] shrink-0'>
								⚠️
							</span>
							<div>
								<p className='text-xs sm:text-sm font-black text-black uppercase tracking-tight'>
									Peringatan: {conflictList.length} Kelas &amp; Mapel Memiliki Lebih dari 1 Guru
								</p>
								<p className='text-xs font-medium text-amber-950 mt-0.5'>
									Ditemukan penugasan ganda pada kelas dan mata pelajaran yang sama. Klik item di bawah untuk memfilter dan meninjau daftar guru pengampunya.
								</p>
							</div>
						</div>

						<button
							type='button'
							onClick={() => {
								setShowOnlyConflicts((prev) => !prev);
								setFilterKelas('all');
								setFilterMapel('all');
								setSearchQuery('');
							}}
							className={`px-3.5 py-2 rounded-xl border-2 border-black text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
								showOnlyConflicts
									? 'bg-black text-white hover:bg-neutral-800'
									: 'bg-white text-black hover:bg-rose-100'
							}`}>
							{showOnlyConflicts ? 'Tampilkan Semua Data' : `Filter Hanya Bermasalah (${conflictList.length})`}
						</button>
					</div>

					<div className='flex flex-wrap gap-2 pt-1'>
						{conflictList.map((conflict) => (
							<button
								key={conflict.key}
								type='button'
								onClick={() => {
									setShowOnlyConflicts(false);
									setFilterKelas(conflict.kelas);
									setFilterMapel(conflict.mapel);
									setSearchQuery('');
								}}
								className='inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-50 border-2 border-black rounded-xl text-xs font-bold text-black shadow-[2px_2px_0px_0px_#0D0D0D] transition-all cursor-pointer text-left'
								title='Klik untuk memfilter kelas dan mapel ini'>
								<span className='px-1.5 py-0.5 bg-rose-500 text-white rounded text-[10px] font-black uppercase'>
									{conflict.teachers.length} Guru
								</span>
								<span className='font-black'>
									{conflict.kelas} • {conflict.mapel}
								</span>
								<span className='text-gray-600 font-medium'>
									({conflict.teachers.map((t) => t.nama_guru).join(', ')})
								</span>
							</button>
						))}
					</div>
				</div>
			)}

			{/* Search & Filter Bar */}
			<div className='bg-white border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3'>
				<div className='relative w-full lg:w-80'>
					<svg
						className='w-5 h-5 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2'
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'
						strokeWidth='2.5'>
						<path strokeLinecap='round' strokeLinejoin='round' d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z' />
					</svg>
					<input
						type='text'
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						placeholder='Cari guru, kelas, atau mapel...'
						className='neo-input neo-input-with-icon !py-2 text-xs sm:text-sm'
					/>
				</div>

				<div className='flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-end'>
					{(filterKelas !== 'all' || filterMapel !== 'all' || searchQuery || showOnlyConflicts) && (
						<button
							type='button'
							onClick={() => {
								setFilterKelas('all');
								setFilterMapel('all');
								setSearchQuery('');
								setShowOnlyConflicts(false);
							}}
							className='px-3 py-2 bg-rose-100 hover:bg-rose-200 text-rose-950 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] transition-all cursor-pointer'>
							Reset Filter
						</button>
					)}
					<div className='flex items-center gap-2'>
						<label className='text-xs font-black uppercase text-black whitespace-nowrap'>Filter Kelas:</label>
						<select
							value={filterKelas}
							onChange={(e) => setFilterKelas(e.target.value)}
							className='neo-input !py-2 text-xs sm:text-sm bg-white font-bold max-w-[180px]'>
							<option value='all'>Semua Kelas ({kelasList.length})</option>
							{kelasList.map((k) => (
								<option key={k.id || k.kelas || k.nama_kelas} value={k.nama_kelas || k.kelas}>
									{k.nama_kelas || k.kelas}
								</option>
							))}
						</select>
					</div>
					<div className='flex items-center gap-2'>
						<label className='text-xs font-black uppercase text-black whitespace-nowrap'>Filter Mapel:</label>
						<select
							value={filterMapel}
							onChange={(e) => setFilterMapel(e.target.value)}
							className='neo-input !py-2 text-xs sm:text-sm bg-white font-bold max-w-[220px]'>
							<option value='all'>Semua Mapel ({mapelList.length})</option>
							{mapelList.map((m) => (
								<option key={m.id || m.mapel} value={m.mapel}>
									{m.mapel}
								</option>
							))}
						</select>
					</div>
				</div>
			</div>

			{/* Table Container */}
			<div className='bg-white border-2 border-black rounded-2xl shadow-[5px_5px_0px_0px_#0D0D0D] overflow-hidden'>
				<div className='overflow-x-auto'>
					<table className='w-full text-left border-collapse'>
						<thead>
							<tr className='bg-teal-300 border-b-2 border-black'>
								<th className='px-6 py-3.5 text-xs font-black text-black uppercase tracking-wider'>Guru Pengajar</th>
								<th className='px-6 py-3.5 text-xs font-black text-black uppercase tracking-wider'>Kelas Binaan</th>
								<th className='px-6 py-3.5 text-xs font-black text-black uppercase tracking-wider'>Mata Pelajaran</th>
								<th className='px-6 py-3.5 text-right text-xs font-black text-black uppercase tracking-wider'>Aksi</th>
							</tr>
						</thead>
						<tbody className='divide-y-2 divide-black/10'>
							{Object.keys(groupedByGuru).length === 0 ? (
								<tr>
									<td
										colSpan={4}
										className='px-6 py-12 text-center text-sm font-bold text-gray-500 bg-teal-50/50'>
										Tidak ada jadwal penugasan KBM yang sesuai filter.
									</td>
								</tr>
							) : (
								Object.entries(groupedByGuru).map(([username, info]) => {
									const hasGuruConflict = info.tugas.some((t) =>
										conflictMap.has(buildKelasMapelKey(t.kelas, t.mapel))
									);

									return info.tugas.map((tugas, idx) => {
										const conflict = conflictMap.get(buildKelasMapelKey(tugas.kelas, tugas.mapel));
										const otherTeachers = conflict
											? conflict.teachers.filter(
													(t) => (t.id_user || t.username) !== (tugas.id_user || tugas.username)
												)
											: [];

										return (
											<tr
												key={tugas.id_kbm || `${username}-${idx}`}
												className={
													conflict
														? 'bg-amber-50/80 hover:bg-amber-100/80 transition-colors'
														: 'hover:bg-teal-50/50 transition-colors'
												}>
												{/* Guru Column (Merged Rowspan) */}
												{idx === 0 && (
													<td
														className='px-6 py-4 align-top border-r-2 border-black/10 bg-yellow-50/40'
														rowSpan={info.tugas.length}>
														<div className='flex items-start gap-3'>
															<div className='w-10 h-10 rounded-xl bg-yellow-300 border-2 border-black flex items-center justify-center font-black text-sm shadow-[2px_2px_0px_0px_#0D0D0D] shrink-0'>
																{info.nama.charAt(0).toUpperCase()}
															</div>
															<div>
																<span className='font-black text-black block text-sm sm:text-base'>
																	{info.nama}
																</span>
																<span className='font-mono text-xs font-bold text-gray-700 bg-white px-2 py-0.5 rounded border border-black shadow-[1px_1px_0px_0px_#0D0D0D] inline-block mt-1'>
																	@{username}
																</span>
																<div className='mt-2 flex flex-wrap gap-1.5'>
																	<span className='text-[10px] font-black uppercase px-2 py-0.5 bg-black text-white rounded-md'>
																		{info.tugas.length} Beban Tugas
																	</span>
																	{hasGuruConflict && (
																		<span className='text-[10px] font-black uppercase px-2 py-0.5 bg-rose-500 text-white border border-black rounded-md'>
																			⚠️ Ada Mapel Ganda
																		</span>
																	)}
																</div>
															</div>
														</div>
													</td>
												)}

												{/* Kelas Column */}
												<td className='px-6 py-4'>
													<span className='inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-black bg-orange-200 text-orange-950 border-2 border-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
														<span>🏫</span>
														<span>{tugas.kelas}</span>
													</span>
												</td>

												{/* Mapel Column */}
												<td className='px-6 py-4'>
													<div className='flex flex-col items-start gap-1.5'>
														<span className='inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-black bg-teal-200 text-teal-950 border-2 border-black shadow-[2px_2px_0px_0px_#0D0D0D]'>
															<span>📚</span>
															<span>{tugas.mapel}</span>
														</span>
														{conflict && (
															<span className='inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-black bg-rose-100 text-rose-950 border border-rose-600'>
																<span>⚠️</span>
																<span>
																	{conflict.teachers.length} Guru
																	{otherTeachers.length > 0
																		? ` (Bersama: ${otherTeachers.map((t) => t.nama_guru).join(', ')})`
																		: ''}
																</span>
															</span>
														)}
													</div>
												</td>

												{/* Action Column */}
												<td className='px-6 py-4 text-right'>
													{currentUserRole === 'Kepala Sekolah' ? (
														<span className='inline-flex items-center gap-1 px-3 py-1 bg-yellow-100 border border-black/30 rounded-lg text-xs font-bold text-gray-700'>
															<span>👁️</span> Pantau
														</span>
													) : (
														<button
															onClick={() => handleDelete(tugas.id_kbm, tugas)}
															className='p-2 bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-900 border-2 border-black rounded-xl shadow-[2px_2px_0px_0px_#0D0D0D] active:translate-x-0.5 active:translate-y-0.5 active:shadow-none transition-all'
															title='Hapus Penugasan Ini'>
															<svg
																className='w-4 h-4'
																fill='none'
																stroke='currentColor'
																viewBox='0 0 24 24'
																strokeWidth='2.5'>
																<path
																	strokeLinecap='round'
																	strokeLinejoin='round'
																	d='M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16'
																/>
															</svg>
														</button>
													)}
												</td>
											</tr>
										);
									});
								})
							)}
						</tbody>
					</table>
				</div>
			</div>

			{/* Modal UI Registrasi Penugasan */}
			{isModalOpen && (
				<div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs'>
					<div className='bg-white border-3 border-black rounded-2xl shadow-[8px_8px_0px_0px_#0D0D0D] w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-150'>
						<div className='px-6 py-4 border-b-2 border-black flex items-center justify-between bg-teal-300'>
							<h3 className='text-lg font-black text-black uppercase tracking-tight flex items-center gap-2'>
								<span>📋</span>
								<span>Registrasi Penugasan KBM</span>
							</h3>
							<button
								onClick={() => setIsModalOpen(false)}
								className='w-8 h-8 bg-white border-2 border-black rounded-lg flex items-center justify-center text-black font-black hover:bg-rose-400 hover:text-white transition-colors shadow-[2px_2px_0px_0px_#0D0D0D]'>
								✕
							</button>
						</div>

						<div className='p-6 bg-[var(--background)]'>
							<form
								onSubmit={handleSubmit}
								className='space-y-4'>
								<div>
									<label className='block text-xs font-black text-black uppercase tracking-wider mb-1.5'>
										Pilih Guru Pengajar <span className='text-rose-600'>*</span>
									</label>
									<select
										value={formData.id_user}
										onChange={(e) => setFormData({ ...formData, id_user: e.target.value })}
										className='neo-input text-sm bg-white font-bold'
										required>
										<option value=''>-- Pilih Guru dari Akun Terdaftar --</option>
										{guruList.map((g) => (
											<option
												key={g.id_user}
												value={g.id_user}>
												{g.nama_lengkap} (@{g.username})
											</option>
										))}
									</select>
								</div>

								<div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
									<div>
										<label className='block text-xs font-black text-black uppercase tracking-wider mb-1.5'>
											Kelas Target <span className='text-rose-600'>*</span>
										</label>
										<select
											value={formData.kelas}
											onChange={(e) => setFormData({ ...formData, kelas: e.target.value })}
											className='neo-input text-sm bg-white font-bold'
											required>
											<option value=''>-- Pilih Kelas --</option>
											{kelasList.map((k) => (
												<option
													key={k.id || k.kelas || k.nama_kelas}
													value={k.nama_kelas || k.kelas}>
													{k.nama_kelas || k.kelas}
												</option>
											))}
										</select>
									</div>

									<div>
										<label className='block text-xs font-black text-black uppercase tracking-wider mb-1.5'>
											Mata Pelajaran <span className='text-rose-600'>*</span>
										</label>
										<select
											value={formData.mapel}
											onChange={(e) => setFormData({ ...formData, mapel: e.target.value })}
											className='neo-input text-sm bg-white font-bold'
											required>
											<option value=''>-- Pilih Mapel --</option>
											{mapelList.map((m) => (
												<option
													key={m.id || m.mapel}
													value={m.mapel}>
													{m.mapel}
												</option>
											))}
										</select>
									</div>
								</div>

								{isSameTeacherSelected && (
									<div className='p-3 bg-rose-100 border-2 border-black rounded-xl shadow-[2px_2px_0px_0px_#0D0D0D] flex items-start gap-2.5'>
										<span className='text-lg leading-none shrink-0'>⛔</span>
										<div className='text-xs font-bold text-rose-950'>
											<p className='font-black uppercase'>Penugasan Duplikat</p>
											<p className='mt-0.5 font-medium'>
												Guru yang dipilih sudah terdaftar mengampu <strong>{formData.mapel}</strong> di kelas{' '}
												<strong>{formData.kelas}</strong>.
											</p>
										</div>
									</div>
								)}

								{!isSameTeacherSelected && otherTeachersSelected.length > 0 && (
									<div className='p-3 bg-amber-100 border-2 border-black rounded-xl shadow-[2px_2px_0px_0px_#0D0D0D] flex items-start gap-2.5'>
										<span className='text-lg leading-none shrink-0'>⚠️</span>
										<div className='text-xs font-bold text-amber-950'>
											<p className='font-black uppercase'>Peringatan: Sudah Ada Guru Pengampu</p>
											<p className='mt-0.5 font-medium'>
												Mapel <strong>{formData.mapel}</strong> di kelas <strong>{formData.kelas}</strong> sudah diampu oleh{' '}
												<strong>{otherTeachersSelected.map((t) => t.nama_guru).join(', ')}</strong>. Jika disimpan, kelas &amp;
												mapel ini akan memiliki <strong>{selectedPairInfo.teachers.length + 1} guru</strong>.
											</p>
										</div>
									</div>
								)}

								<div className='pt-4 border-t-2 border-black/10 flex gap-3'>
									<button
										type='button'
										disabled={submitting}
										onClick={() => setIsModalOpen(false)}
										className='neo-btn-outline flex-1 text-center justify-center text-xs sm:text-sm !py-2.5 disabled:opacity-50'>
										Batal
									</button>
									<button
										type='submit'
										disabled={submitting}
										className='neo-btn-primary flex-1 text-center justify-center text-xs sm:text-sm !py-2.5 bg-black text-white disabled:opacity-50 flex items-center justify-center gap-2'>
										{submitting ? 'Menyimpan...' : 'Simpan Penugasan'}
									</button>
								</div>
							</form>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
