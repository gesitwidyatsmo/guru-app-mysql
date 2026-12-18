'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import Swal from 'sweetalert2';
import { swalProcess } from '@/lib/swal';
import { useParams, useRouter } from 'next/navigation';
import SectionHeader from '@/app/components/SectionHeader';
import Link from 'next/link';
import Loader from '@/app/components/loading';
import { createClient } from '@/utils/supabase/client';
import { getTodayDateString } from '@/lib/dateUtils';
import { useGeolocation } from '@/hooks/useGeolocation';
import { isWithinGeofence, formatDistance } from '@/lib/haversine';
import GeofenceStatusCard from '@/app/components/GeofenceStatusCard';
import { getTimeWIB } from '@/lib/kbmRealtimeUtils';
import { useAcademic } from '@/context/AcademicContext';

export default function AbsensiKelasPage() {
	const { tahunAjar, semester, tahunAjarAktif, semesterAktif, isLoading: isAcademicLoading } = useAcademic();
	const activeTahunAjar = tahunAjar || tahunAjarAktif || '';
	const activeSemester = semester || semesterAktif || 1;
	const params = useParams();
	const router = useRouter();
	const id = params.id;

	const [kelasDetail, setKelasDetail] = useState(null);
	const [statusList, setStatusList] = useState([]);
	const [siswaList, setSiswaList] = useState([]);
	const [tanggal, setTanggal] = useState(() => getTodayDateString());
	const [userRole, setUserRole] = useState('');
	const [currentUserId, setCurrentUserId] = useState('');

	// Geolocation & Geofencing State
	const { getPosition, loading: gpsLoading } = useGeolocation();
	const [geofenceSettings, setGeofenceSettings] = useState(null);
	const [locationStatus, setLocationStatus] = useState(null);

	const [absensi, setAbsensi] = useState({});
	const [loading, setLoading] = useState(true);
	const [loadingPage, setLoadingPage] = useState(true);
	const [saving, setSaving] = useState(false);
	const [saveMessage, setSaveMessage] = useState('');

	const [cekLoading, setCekLoading] = useState(false);
	const [sudahAdaAbsensi, setSudahAdaAbsensi] = useState(false);

	// ✅ NEW: State untuk data absensi yang sudah tersimpan
	const [dataAbsensiTersimpan, setDataAbsensiTersimpan] = useState([]);
	const [loadingAbsensi, setLoadingAbsensi] = useState(false);
	const [searchQuery, setSearchQuery] = useState('');

	const getStatusClasses = (warna, active) => {
		const base = 'text-xs px-2 py-1 rounded-full border transition';
		if (active) {
			switch (warna) {
				case 'green':
					return `${base} bg-green-500 text-white border-green-500`;
				case 'yellow':
					return `${base} bg-yellow-400 text-white border-yellow-400`;
				case 'blue':
					return `${base} bg-blue-500 text-white border-blue-500`;
				case 'red':
					return `${base} bg-red-500 text-white border-red-500`;
				case 'purple':
					return `${base} bg-purple-500 text-white border-purple-500`;
				default:
					return `${base} bg-indigo-600 text-white border-indigo-600`;
			}
		}
		return `${base} bg-white text-gray-500 border-gray-200 hover:bg-gray-100`;
	};

	// 1) Fetch detail kelas, status absensi, dan siswa
	useEffect(() => {
		if (!id) return;

		const fetchAll = async () => {
			try {
				const supabase = createClient();
				
				let poinQ = supabase.from('poin').select('*');
				if (activeTahunAjar) poinQ = poinQ.eq('tahun_ajar', activeTahunAjar);
				if (activeSemester) poinQ = poinQ.eq('semester', Number(activeSemester));

				const [
					{ data: dataKelas },
					{ data: dataStatus },
					{ data: dataSiswa },
					{ data: dataPoin }
				] = await Promise.all([
					supabase.from('kelas').select('*'),
					supabase.from('status_absensi').select('*').order('id', { ascending: true }),
					supabase.from('siswa').select('*'),
					poinQ
				]);

				const poinMap = {};
				(dataPoin || []).forEach((p) => {
					if (!poinMap[p.siswa_id]) poinMap[p.siswa_id] = { positif: 0, negatif: 0 };
					if (p.tipe === 'positif') poinMap[p.siswa_id].positif += p.poin || 0;
					if (p.tipe === 'negatif') poinMap[p.siswa_id].negatif += p.poin || 0;
				});

				const siswaDataUpdated = (dataSiswa || []).map((s) => ({
					...s,
					poinPositif: poinMap[s.id]?.positif || 0,
					poinNegatif: poinMap[s.id]?.negatif || 0,
				}));

				const kelas = (dataKelas || []).find((k) => String(k.id) === String(id)) || null;
				setKelasDetail(kelas);
				setStatusList(dataStatus || []);
				setSiswaList(siswaDataUpdated);

				const { data: { user } } = await supabase.auth.getUser();
				if (user) {
					const { data: profile } = await supabase.from('users').select('id_user, role').eq('id_user', user.id).single();
					if (profile) {
						setUserRole(profile.role || '');
						setCurrentUserId(profile.id_user || '');
					}
				}

				try {
					const geoRes = await fetch('/api/settings?key=geofence');
					if (geoRes.ok) {
						const geoData = await geoRes.json();
						if (geoData?.value) setGeofenceSettings(geoData.value);
					}
				} catch (geoErr) {
					console.warn('Gagal memuat pengaturan geofence:', geoErr);
				}
			} catch (err) {
				console.error(err);
			} finally {
				setLoading(false);
				setLoadingPage(false);
			}
		};

		fetchAll();
	}, [id, activeTahunAjar, activeSemester, isAcademicLoading]);

	const namaKelas = kelasDetail?.kelas || kelasDetail?.nama_kelas || '';
	const siswaKelasIni = useMemo(() => {
		const filtered = siswaList.filter((s) => namaKelas && String(s.kelas || '').trim() === String(namaKelas || '').trim());
		return [...filtered].sort((a, b) => {
			const aAbsen = a.nomor_absen != null && !isNaN(Number(a.nomor_absen)) ? Number(a.nomor_absen) : 9999;
			const bAbsen = b.nomor_absen != null && !isNaN(Number(b.nomor_absen)) ? Number(b.nomor_absen) : 9999;
			if (aAbsen !== bAbsen) return aAbsen - bAbsen;
			return (a.nama_lengkap || '').localeCompare(b.nama_lengkap || '', 'id');
		});
	}, [siswaList, namaKelas]);

	const filteredSiswaInput = useMemo(() => {
		if (!searchQuery.trim()) return siswaKelasIni;
		const q = searchQuery.toLowerCase().trim();
		return siswaKelasIni.filter(
			(s) =>
				(s.nama_lengkap && s.nama_lengkap.toLowerCase().includes(q)) ||
				(s.nis && String(s.nis).toLowerCase().includes(q))
		);
	}, [siswaKelasIni, searchQuery]);

	const filteredAbsensiTersimpan = useMemo(() => {
		if (!searchQuery.trim()) return dataAbsensiTersimpan;
		const q = searchQuery.toLowerCase().trim();
		return dataAbsensiTersimpan.filter((abs) => {
			const s = siswaList.find((item) => item.id === abs.siswa_id);
			if (!s) return false;
			return (
				(s.nama_lengkap && s.nama_lengkap.toLowerCase().includes(q)) ||
				(s.nis && String(s.nis).toLowerCase().includes(q))
			);
		});
	}, [dataAbsensiTersimpan, siswaList, searchQuery]);

	// Reset absensi saat tanggal berubah
	useEffect(() => {
		// console.log('🔄 Tanggal berubah, reset absensi');
		setAbsensi({});
		setDataAbsensiTersimpan([]);
	}, [tanggal]);

	// 2) CEK apakah untuk tanggal + kelas ini sudah ada absensi
	useEffect(() => {
		let active = true;

		const cek = async () => {
			if (!kelasDetail || !tanggal || !namaKelas) {
				if (active) setSudahAdaAbsensi(false);
				return;
			}

			try {
				if (active) setCekLoading(true);

				const supabase = createClient();
				let cekQ = supabase.from('absensi_harian').select('sesi_id').eq('kelas', namaKelas).eq('tanggal', tanggal);
				if (activeTahunAjar) cekQ = cekQ.eq('tahun_ajar', activeTahunAjar);
				if (activeSemester) cekQ = cekQ.eq('semester', Number(activeSemester));
				const { data, error } = await cekQ.single();

				if (active) {
					setSudahAdaAbsensi(!!data);
				}
			} catch (err) {
				console.error('Error cek absensi:', err);
				if (active) setSudahAdaAbsensi(false);
			} finally {
				if (active) setCekLoading(false);
			}
		};

		cek();

		return () => {
			active = false;
		};
	}, [kelasDetail, tanggal, namaKelas, activeTahunAjar, activeSemester]);

	// ✅ Fetch data absensi tersimpan
	const fetchAbsensi = useCallback(async () => {
		if (!namaKelas || !tanggal) return;
		try {
			setLoadingAbsensi(true);
			const supabase = createClient();
			let sesiQ = supabase.from('absensi_harian').select('sesi_id').eq('kelas', namaKelas).eq('tanggal', tanggal);
			if (activeTahunAjar) sesiQ = sesiQ.eq('tahun_ajar', activeTahunAjar);
			if (activeSemester) sesiQ = sesiQ.eq('semester', Number(activeSemester));
			const { data: sesi } = await sesiQ.maybeSingle();
			
			if (sesi) {
				const { data: details } = await supabase.from('absensi_harian_siswa').select('siswa_id, status, keterangan').eq('sesi_id', sesi.sesi_id);
				setDataAbsensiTersimpan(details || []);
			} else {
				setDataAbsensiTersimpan([]);
			}
		} catch (err) {
			console.error('Error fetch absensi:', err);
		} finally {
			setLoadingAbsensi(false);
		}
	}, [namaKelas, tanggal, activeTahunAjar, activeSemester]);

	useEffect(() => {
		if (sudahAdaAbsensi) {
			fetchAbsensi();
		}
	}, [sudahAdaAbsensi, fetchAbsensi]);

	// 3) Inisialisasi absensi dengan default status
	useEffect(() => {
		if (sudahAdaAbsensi || cekLoading) return;
		if (!namaKelas || siswaKelasIni.length === 0 || statusList.length === 0) return;

		console.log('✅ Inisialisasi absensi dengan default status');
		const defaultStatus = statusList[0].label;
		const init = {};

		siswaKelasIni.forEach((s) => {
			init[s.id] = {
				status: null,
				keterangan: '',
			};
		});

		setAbsensi(init);
	}, [namaKelas, siswaKelasIni, statusList, sudahAdaAbsensi, cekLoading]);

	const handleStatusChange = (siswaId, labelStatus) => {
		setAbsensi((prev) => ({
			...prev,
			[siswaId]: {
				...(prev[siswaId] || { keterangan: '' }),
				status: labelStatus,
			},
		}));
	};

	const handleKeteranganChange = (siswaId, value) => {
		setAbsensi((prev) => ({
			...prev,
			[siswaId]: {
				...(prev[siswaId] || { status: statusList[0]?.label || '' }),
				keterangan: value,
			},
		}));
	};

	const handleTandaiSemua = (labelStatus) => {
		setAbsensi((prev) => {
			const updated = { ...prev };
			const targetSiswa = searchQuery.trim() ? filteredSiswaInput : siswaKelasIni;
			targetSiswa.forEach((s) => {
				if (s.status === 'Aktif') {
					updated[s.id] = {
						status: labelStatus,
						keterangan: prev[s.id]?.keterangan || '',
					};
				}
			});
			return updated;
		});
	};

	// Handle edit absensi dipindahkan mutlak ke halaman "Riwayat Absensi"

	const handleSimpan = async () => {
		if (!kelasDetail) return;

		if (!siswaKelasIni || siswaKelasIni.length === 0) {
			Swal.fire('Error', 'Data siswa kelas belum termuat atau tidak ditemukan', 'warning');
			return;
		}

		setSaving(true);
		swalProcess('Sedang Menyimpan...', 'Mohon tunggu, sedang memverifikasi lokasi & menyimpan data absensi...');

		// Pengecekan Geofencing jika diaktifkan untuk absensi, bukan Admin, dan tidak memiliki dispensasi
		let userCoords = null;
		const isExempted = Boolean(
			currentUserId &&
			Array.isArray(geofenceSettings?.exempted_teachers) &&
			geofenceSettings.exempted_teachers.some((id) => String(id) === String(currentUserId))
		);

		if (geofenceSettings?.enabled && (geofenceSettings.berlaku_untuk || []).includes('absensi') && userRole !== 'Admin' && !isExempted) {
			try {
				if (locationStatus?.checked && locationStatus?.isInside && locationStatus?.userLat) {
					userCoords = { lat: locationStatus.userLat, lng: locationStatus.userLng, accuracy: locationStatus.accuracy };
				} else {
					userCoords = await getPosition();
					const check = isWithinGeofence(userCoords.lat, userCoords.lng, geofenceSettings.lat, geofenceSettings.lng, geofenceSettings.radius, userCoords.accuracy);
					setLocationStatus({ ...check, checked: true, userLat: userCoords.lat, userLng: userCoords.lng, accuracy: userCoords.accuracy });

					if (!check.isInside) {
						await Swal.fire({
							icon: 'error',
							title: 'Di Luar Area Sekolah',
							html: `
								<div class="text-left text-sm space-y-2">
									<p>Sistem mendeteksi posisi Anda saat ini di luar area <b>${geofenceSettings.nama_lokasi || 'Sekolah'}</b>.</p>
									<div class="bg-red-50 p-3 rounded border border-red-200">
										<p class="text-xs text-gray-700">Jarak Anda ke sekolah: <b class="text-red-600 text-sm">${formatDistance(check.distance)}</b></p>
										<p class="text-xs text-gray-500 mt-1">Radius maksimum yang diizinkan: <b>${geofenceSettings.radius} meter</b></p>
										<p class="text-xs text-gray-500 mt-0.5">Akurasi GPS perangkat: ±${Math.round(userCoords.accuracy || 0)} meter</p>
									</div>
									<p class="text-xs text-gray-600 font-medium">Pengisian absensi harian hanya dapat dilakukan dari lingkungan sekolah.</p>
								</div>
							`,
							confirmButtonColor: '#E8451A',
							confirmButtonText: 'Tutup',
						});
						setSaving(false);
						return;
					}
				}
			} catch (gpsErr) {
				await Swal.fire({
					icon: 'warning',
					title: 'Akses Lokasi Wajib',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Sekolah mewajibkan verifikasi lokasi GPS untuk mengisi absensi harian siswa.</p>
							<p class="text-xs text-red-600 font-bold">${gpsErr.message || 'Gagal membaca GPS'}</p>
							<p class="text-xs text-gray-600">Pastikan GPS aktif dan izin lokasi telah diberikan di browser perangkat Anda.</p>
						</div>
					`,
					confirmButtonColor: '#E8451A',
					confirmButtonText: 'Mengerti',
				});
				setSaving(false);
				return;
			}
		} else if (isExempted) {
			try {
				if (locationStatus?.userLat) {
					userCoords = { lat: locationStatus.userLat, lng: locationStatus.userLng, accuracy: locationStatus.accuracy };
				} else {
					userCoords = await getPosition();
				}
			} catch {
				// Abaikan jika GPS gagal karena guru memiliki dispensasi
			}
		}

		const data_absensi = siswaKelasIni.map((s) => ({
			siswa_id: s.id,
			status: absensi[s.id]?.status || (s.status === 'Aktif' ? 'Hadir' : '-'),
			keterangan: absensi[s.id]?.keterangan || '',
		}));

		try {
			const res = await fetch('/api/absensi', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas: namaKelas,
					tanggal,
					oldTanggal: tanggal,
					newTanggal: tanggal,
					data: data_absensi,
					user_lat: userCoords?.lat,
					user_lng: userCoords?.lng,
					user_accuracy: userCoords?.accuracy,
					client_time: getTimeWIB(new Date()),
				}),
			});

			if (!res.ok) {
				const errJson = await res.json().catch(() => ({}));
				throw new Error(errJson.error || 'Gagal menyimpan absensi');
			}

			setSudahAdaAbsensi(true);
			await fetchAbsensi();

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil',
				text: 'Absensi berhasil disimpan',
				timer: 2000,
				showConfirmButton: false,
				timerProgressBar: true,
			});
		} catch (err) {
			console.error(err);
			Swal.fire({
				icon: 'error',
				title: 'Gagal Menyimpan',
				text: err.message || 'Gagal menyimpan absensi',
				confirmButtonColor: '#E8451A',
			});
		} finally {
			setSaving(false);
		}
	};

	// Hitung statistik absensi
	const getStatistikAbsensi = () => {
		const stats = {};
		const total = dataAbsensiTersimpan.length;

		statusList.forEach((st) => {
			const count = dataAbsensiTersimpan.filter((d) => d.status === st.label).length;
			stats[st.label] = {
				count,
				percentage: total > 0 ? ((count / total) * 100).toFixed(1) : 0,
				color: st.warna,
				kode: st.kode,
			};
		});

		return { stats, total };
	};

	const { stats, total } = sudahAdaAbsensi ? getStatistikAbsensi() : { stats: {}, total: 0 };

	if (loading) {
		return <Loader />;
	}

	const renderAbsensiTersimpan = () => {
		if (loadingAbsensi) {
			return <div className='p-6 text-center text-gray-400 text-sm'>Memuat data absensi...</div>;
		}

		return (
			<>
				{/* Section 1: Statistik Absensi */}
				<div className='p-4 bg-linear-to-br from-indigo-50 to-blue-50 border-b border-gray-100'>
					<h3 className='text-sm font-semibold text-gray-700 mb-3'>📊 Ringkasan Absensi - {tanggal}</h3>
					<div className='grid grid-cols-2 md:grid-cols-4 gap-3'>
						{Object.entries(stats).map(([label, data]) => (
							<div
								key={label}
								className='bg-white rounded-xl p-3 shadow-sm border border-gray-100'>
								<div className='flex items-center justify-between mb-1'>
									<span
										className={`w-7 h-7 flex items-center justify-center rounded-full text-xs font-bold ${
											data.color === 'green'
												? 'bg-green-100 text-green-700'
												: data.color === 'red'
													? 'bg-red-100 text-red-700'
													: data.color === 'yellow'
														? 'bg-yellow-100 text-yellow-700'
														: data.color === 'blue'
															? 'bg-blue-100 text-blue-700'
															: 'bg-purple-100 text-purple-700'
										}`}>
										{data.kode}
									</span>
									<span className='text-2xl font-bold text-gray-800'>{data.count}</span>
								</div>
								<div className='text-xs text-gray-500 mb-1'>{label}</div>
								<div className='w-full bg-gray-200 rounded-full h-1.5'>
									<div
										className={`h-1.5 rounded-full ${
											data.color === 'green' ? 'bg-green-500' : data.color === 'red' ? 'bg-red-500' : data.color === 'yellow' ? 'bg-yellow-400' : data.color === 'blue' ? 'bg-blue-500' : 'bg-purple-500'
										}`}
										style={{ width: `${data.percentage}%` }}></div>
								</div>
								<div className='text-xs text-gray-600 font-medium mt-1'>{data.percentage}%</div>
							</div>
						))}
					</div>
					<div className='mt-3 text-xs text-gray-600 text-center'>
						Total: <span className='font-semibold'>{total} siswa</span>
					</div>
				</div>

				{/* Section 2: List Siswa dengan Status */}
				<div className='p-4'>
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3'>
						<h3 className='text-sm font-semibold text-gray-700'>
							<span>👥 Daftar Siswa</span>
						</h3>
						<div className='relative w-full sm:w-64'>
							<input
								type='text'
								placeholder='Cari nama atau NIS...'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								className='w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500'
							/>
							<svg className='w-4 h-4 absolute left-2.5 top-2 text-gray-400' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
								<path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2} d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z' />
							</svg>
							{searchQuery && (
								<button onClick={() => setSearchQuery('')} className='absolute right-2 top-1.5 text-gray-400 hover:text-gray-600 text-xs font-bold'>✕</button>
							)}
						</div>
					</div>
					<div className='bg-yellow-50 text-yellow-800 p-3 rounded-lg text-sm mb-4 border border-yellow-200'>
						Absensi untuk pertemuan ini telah tersimpan. Jika ada kesalahan, klik tombol <b>Riwayat Absensi</b> di bawah untuk mengubah status atau mengganti tanggal sesi secara interaktif.
					</div>
					{filteredAbsensiTersimpan.length === 0 ? (
						<div className='p-6 text-center text-gray-500 text-sm'>
							Tidak ada siswa yang cocok dengan &quot;{searchQuery}&quot;
						</div>
					) : (
						<div className='space-y-2'>
							{filteredAbsensiTersimpan.map((absensi, index) => {
								const siswa = siswaList.find((s) => s.id === absensi.siswa_id);
								if (!siswa) return null;

								const statusData = statusList.find((st) => st.label === absensi.status);

								return (
									<div
										key={absensi.siswa_id || index}
										className='w-full flex items-center justify-between p-3 bg-white hover:bg-gray-50 rounded-lg border border-gray-100 transition text-left'>
										<div className='flex items-center gap-3'>
											<div className='w-8 h-8 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center text-xs font-bold'>{siswa.nomor_absen || index + 1}</div>
											<div>
												<div className='text-sm font-medium text-gray-800'>
													{siswa.nama_lengkap}
													{siswa.status !== 'Aktif' && (
														<span className='ml-2 text-[10px] font-black uppercase tracking-wider text-white bg-red-600 px-2 py-0.5 rounded-full border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]'>
															{siswa.status}
														</span>
													)}
												</div>
												<div className='text-xs text-gray-500'>NIS: {siswa.nis}</div>
												{absensi.keterangan && <div className='text-xs text-gray-600 italic mt-0.5'>{absensi.keterangan}</div>}
											</div>
										</div>
										<div className='flex items-center gap-2'>
											<span
												className={`w-7 h-7 flex items-center justify-center rounded-full text-xs font-bold
												${
													statusData?.warna === 'green'
														? 'bg-green-500 text-white'
														: statusData?.warna === 'red'
															? 'bg-red-500 text-white'
															: statusData?.warna === 'yellow'
																? 'bg-yellow-400 text-white'
																: statusData?.warna === 'blue'
																	? 'bg-blue-500 text-white'
																	: 'bg-purple-500 text-white'
												}  `}>
												{statusData?.kode || absensi.status}
											</span>
										</div>
									</div>
								);
							})}
						</div>
					)}
				</div>
			</>
		);
	};

	return (
		<div className='bg-gray-50 min-h-screen pb-10'>
			<SectionHeader
				title={namaKelas ? `Absensi ${namaKelas}` : 'Absensi'}
				leftIcon={
					<div className='bg-indigo-100 text-indigo-600 p-2 rounded-full'>
						<svg
							width='24'
							height='24'
							fill='none'
							stroke='currentColor'
							strokeWidth={2}>
							<path
								strokeLinecap='round'
								strokeLinejoin='round'
								d='M15 19l-7-7 7-7'
							/>
						</svg>
					</div>
				}
				rightIcon={
					<svg
						xmlns='http://www.w3.org/2000/svg'
						fill='none'
						viewBox='0 0 24 24'
						strokeWidth='1.5'
						stroke='currentColor'
						className='size-6'>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							d='M7.5 14.25v2.25m3-4.5v4.5m3-6.75v6.75m3-9v9M6 20.25h12A2.25 2.25 0 0 0 20.25 18V6A2.25 2.25 0 0 0 18 3.75H6A2.25 2.25 0 0 0 3.75 6v12A2.25 2.25 0 0 0 6 20.25Z'
						/>
					</svg>
				}
				onLeftClick={() => window.history.back()}
			/>

			{/* SECTION ATAS: Info kelas & tanggal */}
			<div className='px-4 mt-4 space-y-4'>
				{/* Geofence Status Card Banner */}
				<GeofenceStatusCard
					geofenceSettings={geofenceSettings}
					moduleName="absensi"
					userRole={userRole}
					isExempted={Boolean(currentUserId && Array.isArray(geofenceSettings?.exempted_teachers) && geofenceSettings.exempted_teachers.some((id) => String(id) === String(currentUserId)))}
					locationStatus={locationStatus}
					setLocationStatus={setLocationStatus}
				/>

				<div className='bg-white rounded-2xl shadow-sm border border-gray-100 p-4 gap-3'>
					<div className='flex items-center justify-between gap-3 h-full mx-3'>
						<div className='flex items-center gap-3'>
							<div className='bg-indigo-100 text-indigo-600 p-2 rounded-full'>
								<svg
									xmlns='http://www.w3.org/2000/svg'
									fill='none'
									viewBox='0 0 24 24'
									strokeWidth='1.5'
									stroke='currentColor'
									className='size-6'>
									<path
										strokeLinecap='round'
										strokeLinejoin='round'
										d='M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.62 48.62 0 0 1 12 20.904a48.62 48.62 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.636 50.636 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.717 50.717 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342M6.75 15a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm0 0v-3.675A55.378 55.378 0 0 1 12 8.443m-7.007 11.55A5.981 5.981 0 0 0 6.75 15.75v-1.5'
									/>
								</svg>
							</div>
							<div className='text-sm font-medium'>Kelas</div>
						</div>
						<div className='mt-1 font-semibold text-sm'>{namaKelas || '-'}</div>
					</div>

					<div className='flex items-center justify-between gap-3 h-full mx-3 mt-4'>
						<div className='flex items-center gap-2'>
							<div className='bg-indigo-100 text-indigo-600 p-2 rounded-full'>
								<svg
									xmlns='http://www.w3.org/2000/svg'
									fill='none'
									viewBox='0 0 24 24'
									strokeWidth='1.5'
									stroke='currentColor'
									className='size-6'>
									<path
										strokeLinecap='round'
										strokeLinejoin='round'
										d='M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z'
									/>
								</svg>
							</div>
							<div className='text-sm font-medium'>Tanggal</div>
						</div>
						<input
							type='date'
							className='border border-gray-200 rounded-lg px-3 py-1 text-sm'
							value={tanggal}
							onChange={(e) => setTanggal(e.target.value)}
						/>
					</div>

					{geofenceSettings?.enabled && (geofenceSettings.berlaku_untuk || []).includes('absensi') && (
						<div className='flex items-center justify-between gap-3 mx-3 mt-3 pt-3 border-t border-gray-100 text-xs'>
							{currentUserId && Array.isArray(geofenceSettings?.exempted_teachers) && geofenceSettings.exempted_teachers.some((id) => String(id) === String(currentUserId)) ? (
								<div className='flex items-center gap-1.5 font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200'>
									<span>🛡️</span>
									<span>Dispensasi GPS Aktif (Bebas Radius Geofence)</span>
								</div>
							) : (
								<div className='flex items-center gap-1.5 font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200'>
									<span>📍</span>
									<span>Geofence Aktif: {geofenceSettings.nama_lokasi || 'Area Sekolah'} (Radius: {geofenceSettings.radius}m)</span>
								</div>
							)}
						</div>
					)}
				</div>
			</div>

			{/* SECTION BAWAH */}
			<div className='px-4 mt-4 mb-20'>
				<div className='bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden'>
					{loading ? (
						<div className='p-6 text-center text-gray-400 text-sm'>Memuat data...</div>
					) : !namaKelas ? (
						<div className='p-6 text-center text-gray-400 text-sm'>Kelas tidak ditemukan.</div>
					) : cekLoading ? (
						<div className='p-6 text-center text-gray-400 text-sm'>Mengecek absensi...</div>
					) : sudahAdaAbsensi ? (
						renderAbsensiTersimpan()
					) : siswaKelasIni.length === 0 ? (
						<div className='p-6 text-center text-gray-400 text-sm'>Tidak ada siswa aktif di kelas {namaKelas}.</div>
					) : (
						<div>
							{/* Search Toolbar */}
							<div className='p-3 bg-gray-50 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2'>
								<div className='relative flex-1 max-w-sm'>
									<input
										type='text'
										placeholder='Cari nama atau NIS siswa...'
										value={searchQuery}
										onChange={(e) => setSearchQuery(e.target.value)}
										className='w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500'
									/>
									<svg className='w-4 h-4 absolute left-2.5 top-2 text-gray-400' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
										<path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2} d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z' />
									</svg>
									{searchQuery && (
										<button onClick={() => setSearchQuery('')} className='absolute right-2 top-1.5 text-gray-400 hover:text-gray-600 text-xs font-bold'>✕</button>
									)}
								</div>
								<div className='text-xs text-gray-500'>
									{searchQuery.trim() ? `Menampilkan ${filteredSiswaInput.length} dari ${siswaKelasIni.length} siswa` : `Total ${siswaKelasIni.length} siswa`}
								</div>
							</div>

							{filteredSiswaInput.length === 0 ? (
								<div className='p-8 text-center text-gray-500 text-sm'>
									Tidak ada siswa yang cocok dengan &quot;{searchQuery}&quot;
								</div>
							) : (
								<div className='overflow-x-auto'>
									<table className='min-w-full text-sm'>
										<thead>
											<tr className='bg-gray-50 border-b border-gray-100'>
												<th className='px-3 py-2 text-left w-8'>No</th>
												<th className='px-3 py-2 text-left'>Nama Siswa</th>

												{statusList.map((st) => (
													<th
														key={st.id}
														className='px-3 py-2 text-center'>
														<button
															type='button'
															onClick={() => handleTandaiSemua(st.label)}
															className={`${getStatusClasses(st.warna, true)} h-8 w-8 rounded-full`}>
															{st.kode}
														</button>
													</th>
												))}

												<th className='px-3 py-2 text-left w-56'>Keterangan</th>
											</tr>
										</thead>
										<tbody>
											{filteredSiswaInput.map((siswa, index) => (
												<tr
													key={siswa.id}
													className='border-b border-gray-50 hover:bg-gray-50'>
													<td className='px-3 py-2 align-top text-gray-500 font-bold'>{siswa.nomor_absen || index + 1}</td>
													<td className='px-3 py-2 align-top'>
														<div className='flex items-center gap-1.5'>
															<div className='font-medium text-gray-800 text-sm'>
																{siswa.nama_lengkap}
																{siswa.status !== 'Aktif' && (
																	<span className='ml-2 inline-flex items-center text-[9px] font-black uppercase tracking-wider text-white bg-red-600 px-1.5 py-0.5 rounded border border-black align-middle'>
																		{siswa.status}
																	</span>
																)}
															</div>
															<div className='flex gap-1 shrink-0'>
																{siswa.poinPositif > 0 && (
																	<span
																		className='text-[9px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-1 py-0.5 rounded-sm'
																		title='Poin +'>
																		+{siswa.poinPositif}
																	</span>
																)}
																{siswa.poinNegatif > 0 && (
																	<span
																		className='text-[9px] font-bold text-rose-700 bg-rose-100 border border-rose-200 px-1 py-0.5 rounded-sm'
																		title='Pelanggaran -'>
																		-{siswa.poinNegatif}
																	</span>
																)}
															</div>
														</div>
														<div className='text-[11px] text-gray-400 mt-0.5'>NIS: {siswa.nis}</div>
													</td>

													{statusList.map((st) => {
														const active = absensi[siswa.id]?.status === st.label;
														return (
															<td
																key={st.id}
																className='px-3 py-2 text-center align-middle'>
																<button
																	type='button'
																	disabled={siswa.status !== 'Aktif'}
																	onClick={() => handleStatusChange(siswa.id, st.label)}
																	className={`${getStatusClasses(st.warna, active)} h-8 w-8 rounded-full ${siswa.status !== 'Aktif' ? 'opacity-50 cursor-not-allowed grayscale' : ''}`}>
																	{st.kode}
																</button>
															</td>
														);
													})}

													<td className='px-3 py-2 align-middle text-center'>
														<textarea
															disabled={siswa.status !== 'Aktif'}
															className='inline-block w-40 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none resize-none text-left disabled:opacity-50 disabled:bg-gray-100 disabled:cursor-not-allowed'
															rows={2}
															placeholder='Keterangan (opsional)'
															value={absensi[siswa.id]?.keterangan || ''}
															onChange={(e) => handleKeteranganChange(siswa.id, e.target.value)}
														/>
													</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							)}
						</div>
					)}
				</div>
			</div>

			{/* Tombol simpan */}
			{!loading && !cekLoading && siswaKelasIni.length > 0 ? (
				!sudahAdaAbsensi ? (
					<div className='fixed inset-x-0 bottom-0 z-40 hover:cursor-pointer'>
						<div className='max-w-3xl mx-auto px-4 pb-4'>
							<button
								onClick={handleSimpan}
								disabled={saving}
								className={`w-full text-sm font-semibold py-3 rounded-2xl shadow-lg shadow-indigo-300 ${saving ? 'bg-indigo-400 cursor-wait' : 'bg-indigo-600 hover:bg-indigo-700 text-white'}`}>
								{saving ? 'Menyimpan...' : 'Simpan Absensi'}
							</button>
						</div>
					</div>
				) : (
					<Link
						href={`/kelas/${id}/riwayat-absensi`}
						className='fixed inset-x-0 bottom-0 z-40 cursor-pointer'>
						<div className='max-w-3xl mx-auto px-4 pb-4'>
							<button
								// onClick={handleSimpan}
								// disabled={saving}
								className={`w-full text-sm font-semibold py-3 rounded-2xl shadow-lg shadow-indigo-300 ${saving ? 'bg-indigo-400 cursor-wait' : 'bg-indigo-600 hover:bg-indigo-700 text-white'}`}>
								Riwayat Absensi
							</button>
						</div>
					</Link>
				)
			) : null}

			{saveMessage && (
				<div className='fixed inset-x-0 bottom-20 z-50 flex justify-center'>
					<div className='max-w-sm w-full mx-4 bg-gray-900 text-white text-sm px-4 py-3 rounded-2xl shadow-lg flex items-center justify-between'>
						<span>{saveMessage}</span>
						<button
							className='ml-3 text-gray-300 hover:text-white text-xs font-semibold'
							onClick={() => setSaveMessage('')}>
							Tutup
						</button>
					</div>
				</div>
			)}
		</div>
	);
}
