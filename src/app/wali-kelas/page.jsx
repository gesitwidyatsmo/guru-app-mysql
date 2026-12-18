'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Loader from '../components/loading';
import Swal from 'sweetalert2';
import {
	Users,
	Calendar,
	BookOpen,
	ArrowLeft,
	ExternalLink,
	HeartHandshake,
	RefreshCw,
	GraduationCap,
	Table2,
} from 'lucide-react';
import { fetchSchoolProfile, DEFAULT_PROFIL_SEKOLAH } from '@/lib/pdfKopSurat';
import { getTodayDateString } from '@/lib/dateUtils';
import { fetchWithRetry, isAbortError } from '@/lib/fetchUtils';
import RingkasanTab from './_components/RingkasanTab';
import PresensiTab from './_components/PresensiTab';
import PembinaanTab from './_components/PembinaanTab';
import AkademikTab from './_components/AkademikTab';
import { ModalFormBimbingan, ModalPrintBimbingan } from './_components/BimbinganModals';

function resolveTabFromQuery(rawTab) {
	if (rawTab === 'presensi') {
		return { main: 'presensi', pembinaan: 'bimbingan', akademik: 'siswa' };
	}
	if (rawTab === 'bimbingan') {
		return { main: 'pembinaan', pembinaan: 'bimbingan', akademik: 'siswa' };
	}
	if (rawTab === 'poin') {
		return { main: 'pembinaan', pembinaan: 'poin', akademik: 'siswa' };
	}
	if (rawTab === 'pembinaan') {
		return { main: 'pembinaan', pembinaan: 'bimbingan', akademik: 'siswa' };
	}
	if (rawTab === 'siswa') {
		return { main: 'akademik', pembinaan: 'bimbingan', akademik: 'siswa' };
	}
	if (rawTab === 'leger') {
		return { main: 'akademik', pembinaan: 'bimbingan', akademik: 'leger' };
	}
	if (rawTab === 'akademik') {
		return { main: 'akademik', pembinaan: 'bimbingan', akademik: 'siswa' };
	}
	return { main: 'ringkasan', pembinaan: 'bimbingan', akademik: 'siswa' };
}

function getQueryParamForTab(mainTab, subPembinaan, subAkademik) {
	if (mainTab === 'presensi') return 'presensi';
	if (mainTab === 'pembinaan') return subPembinaan === 'poin' ? 'poin' : 'bimbingan';
	if (mainTab === 'akademik') return subAkademik === 'leger' ? 'leger' : 'siswa';
	return 'ringkasan';
}

function WaliKelasHubContent() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const rawTab = searchParams.get('tab') || 'ringkasan';
	const initialTabs = resolveTabFromQuery(rawTab);

	const [activeTab, setActiveTab] = useState(initialTabs.main);
	const [subTabPembinaan, setSubTabPembinaan] = useState(initialTabs.pembinaan);
	const [subTabAkademik, setSubTabAkademik] = useState(initialTabs.akademik);

	const [dataHub, setDataHub] = useState(null);
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [fetchError, setFetchError] = useState(null);
	const hubAbortRef = useRef(null);
	const bimbinganAbortRef = useRef(null);

	// Sinkronkan state tab jika parameter URL berubah dari navigasi luar
	useEffect(() => {
		const resolved = resolveTabFromQuery(rawTab);
		setActiveTab(resolved.main);
		if (rawTab === 'bimbingan' || rawTab === 'poin') {
			setSubTabPembinaan(resolved.pembinaan);
		}
		if (rawTab === 'siswa' || rawTab === 'leger') {
			setSubTabAkademik(resolved.akademik);
		}
	}, [rawTab]);

	const syncUrlTab = useCallback((main, subPem, subAkd) => {
		if (typeof window === 'undefined') return;
		const nextQuery = getQueryParamForTab(main, subPem, subAkd);
		const url = new URL(window.location.href);
		if (nextQuery === 'ringkasan') {
			url.searchParams.delete('tab');
		} else {
			url.searchParams.set('tab', nextQuery);
		}
		window.history.replaceState({}, '', url.toString());
	}, []);

	const handleSelectMainTab = useCallback(
		(tabId, optionalSubTab) => {
			setActiveTab(tabId);
			let nextPem = subTabPembinaan;
			let nextAkd = subTabAkademik;
			if (tabId === 'pembinaan' && optionalSubTab) {
				nextPem = optionalSubTab;
				setSubTabPembinaan(optionalSubTab);
			}
			if (tabId === 'akademik' && optionalSubTab) {
				nextAkd = optionalSubTab;
				setSubTabAkademik(optionalSubTab);
			}
			syncUrlTab(tabId, nextPem, nextAkd);
		},
		[subTabPembinaan, subTabAkademik, syncUrlTab]
	);

	const handleChangeSubPembinaan = useCallback(
		(nextSub) => {
			setSubTabPembinaan(nextSub);
			syncUrlTab('pembinaan', nextSub, subTabAkademik);
		},
		[subTabAkademik, syncUrlTab]
	);

	const handleChangeSubAkademik = useCallback(
		(nextSub) => {
			setSubTabAkademik(nextSub);
			syncUrlTab('akademik', subTabPembinaan, nextSub);
		},
		[subTabPembinaan, syncUrlTab]
	);

	const fetchHubData = useCallback(
		async ({ silent = false, signal } = {}) => {
			let localController = null;
			if (!signal) {
				hubAbortRef.current?.abort();
				localController = new AbortController();
				hubAbortRef.current = localController;
			}
			const activeSignal = signal || localController.signal;

			try {
				if (silent) setRefreshing(true);
				setFetchError(null);
				const res = await fetchWithRetry(`/api/wali-kelas/my-class?_t=${Date.now()}`, {
					cache: 'no-store',
					headers: { 'Cache-Control': 'no-cache' },
					signal: activeSignal,
				});
				if (!res.ok) {
					if (res.status === 401) {
						router.replace('/login');
						return;
					}
					throw new Error('Gagal memuat data kelas binaan');
				}
				const data = await res.json();
				if (!activeSignal.aborted) {
					setDataHub(data);
				}
			} catch (err) {
				if (isAbortError(err) || activeSignal.aborted) {
					return;
				}
				const friendlyMsg =
					err?.name === 'TypeError'
						? 'Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.'
						: err?.message || 'Tidak dapat memuat data Hub Wali Kelas';
				console.warn('Hub Wali Kelas gagal dimuat:', err?.message || 'Network error');
				setFetchError(friendlyMsg);
				if (!silent) {
					Swal.fire({
						icon: 'error',
						title: 'Terjadi Kesalahan',
						text: friendlyMsg,
					});
				}
			} finally {
				if (!activeSignal.aborted) {
					setLoading(false);
					setRefreshing(false);
				}
			}
		},
		[router]
	);

	useEffect(() => {
		const controller = new AbortController();
		hubAbortRef.current = controller;
		fetchHubData({ signal: controller.signal });
		return () => {
			controller.abort();
		};
	}, [fetchHubData]);

	const {
		isWaliKelas,
		kelas,
		tahunAjar,
		stats,
		siswaList = [],
		siswaPerhatian = [],
		siswaBolosList = [],
		siswaMapelBreakdown = [],
	} = dataHub || {};

	// Bimbingan & Kasus Santri State
	const [bimbinganList, setBimbinganList] = useState([]);
	const [bimbinganSummary, setBimbinganSummary] = useState({
		total: 0,
		menungguBimbingan: 0,
		sudahDibina: 0,
		perluPanggilanOrtu: 0,
		selesai: 0,
	});
	const [loadingBimbingan, setLoadingBimbingan] = useState(false);

	// Form Modal State
	const [showModalBimbingan, setShowModalBimbingan] = useState(false);
	const [selectedKasus, setSelectedKasus] = useState(null);
	const [formSiswa, setFormSiswa] = useState(null);
	const [formJumlahAlpa, setFormJumlahAlpa] = useState(1);
	const [selectedPelanggaranOption, setSelectedPelanggaranOption] = useState('Bolos Jam Pelajaran');
	const [customPelanggaranText, setCustomPelanggaranText] = useState('');
	const [isPelanggaranManual, setIsPelanggaranManual] = useState(false);
	const [formTanggalBimbingan, setFormTanggalBimbingan] = useState(getTodayDateString());
	const [formBentukPenanganan, setFormBentukPenanganan] = useState('');
	const [formHasilCatatan, setFormHasilCatatan] = useState('');
	const [formStatus, setFormStatus] = useState('Sudah Dibina');
	const [formRekomendasi, setFormRekomendasi] = useState('Pembinaan Wali Kelas');
	const [submittingBimbingan, setSubmittingBimbingan] = useState(false);

	// Print Modal State
	const [showPrintModal, setShowPrintModal] = useState(false);
	const [printItem, setPrintItem] = useState(null);
	const [schoolProfile, setSchoolProfile] = useState(DEFAULT_PROFIL_SEKOLAH);

	const fetchBimbingan = useCallback(
		async ({ signal } = {}) => {
			if (!kelas?.nama_kelas) return;
			let localController = null;
			if (!signal) {
				bimbinganAbortRef.current?.abort();
				localController = new AbortController();
				bimbinganAbortRef.current = localController;
			}
			const activeSignal = signal || localController.signal;

			setLoadingBimbingan(true);
			try {
				const res = await fetchWithRetry(
					`/api/kesiswaan/penanganan?kelas=${encodeURIComponent(kelas.nama_kelas)}`,
					{ signal: activeSignal }
				);
				if (!res.ok) throw new Error('Gagal memuat catatan bimbingan');
				const json = await res.json();
				if (!activeSignal.aborted) {
					setBimbinganList(json.penangananList || []);
					if (json.summary) {
						setBimbinganSummary(json.summary);
					}
				}
			} catch (err) {
				if (isAbortError(err) || activeSignal.aborted) return;
				console.warn('Error fetch bimbingan:', err?.message || 'Network error');
			} finally {
				if (!activeSignal.aborted) {
					setLoadingBimbingan(false);
				}
			}
		},
		[kelas?.nama_kelas]
	);

	useEffect(() => {
		if (!kelas?.nama_kelas) return undefined;
		const controller = new AbortController();
		bimbinganAbortRef.current = controller;
		fetchBimbingan({ signal: controller.signal });
		fetchSchoolProfile()
			.then((p) => {
				if (p && !controller.signal.aborted) setSchoolProfile(p);
			})
			.catch(() => {});
		return () => {
			controller.abort();
		};
	}, [kelas?.nama_kelas, fetchBimbingan]);

	const handleRefreshAll = async () => {
		await Promise.all([fetchHubData({ silent: true }), fetchBimbingan()]);
	};

	const handleOpenAddModal = (
		defaultSiswa = null,
		defaultPelanggaran = 'Bolos Jam Pelajaran',
		defaultAlpa = 1
	) => {
		setSelectedKasus(null);
		setFormSiswa(defaultSiswa || (siswaList && siswaList.length > 0 ? siswaList[0] : null));
		setFormJumlahAlpa(defaultAlpa || 1);
		const standardOptions = [
			'Bolos Jam Pelajaran',
			'Keluyuran saat KBM',
			'Tidak Hadir Tanpa Keterangan (Alpa)',
			'Keterlambatan Berulang',
		];
		if (standardOptions.includes(defaultPelanggaran)) {
			setSelectedPelanggaranOption(defaultPelanggaran);
			setIsPelanggaranManual(false);
			setCustomPelanggaranText('');
		} else {
			setSelectedPelanggaranOption('Lainnya');
			setIsPelanggaranManual(true);
			setCustomPelanggaranText(
				defaultPelanggaran === 'Lainnya' ? '' : defaultPelanggaran || ''
			);
		}
		setFormTanggalBimbingan(getTodayDateString());
		setFormBentukPenanganan('');
		setFormHasilCatatan('');
		setFormStatus('Sudah Dibina');
		setFormRekomendasi('Pembinaan Wali Kelas');
		setShowModalBimbingan(true);
	};

	const handleOpenEditModal = (item) => {
		setSelectedKasus(item);
		const s = (siswaList || []).find((sw) => String(sw.id) === String(item.siswa_id)) || {
			id: item.siswa_id,
			nama_lengkap: item.nama_santri,
			nis: item.nis || '',
			kelas: item.kelas,
		};
		setFormSiswa(s);
		setFormJumlahAlpa(item.jumlah_alpa || 1);

		const standardOptions = [
			'Bolos Jam Pelajaran',
			'Keluyuran saat KBM',
			'Tidak Hadir Tanpa Keterangan (Alpa)',
			'Keterlambatan Berulang',
		];
		if (standardOptions.includes(item.jenis_pelanggaran)) {
			setSelectedPelanggaranOption(item.jenis_pelanggaran);
			setIsPelanggaranManual(false);
			setCustomPelanggaranText('');
		} else {
			setSelectedPelanggaranOption('Lainnya');
			setIsPelanggaranManual(true);
			setCustomPelanggaranText(item.jenis_pelanggaran);
		}

		setFormTanggalBimbingan(item.tanggal_bimbingan || getTodayDateString());
		setFormBentukPenanganan(item.bentuk_penanganan || '');
		setFormHasilCatatan(item.hasil_catatan || '');
		setFormStatus(item.status || 'Sudah Dibina');
		setFormRekomendasi(item.rekomendasi_tindak_lanjut || 'Pembinaan Wali Kelas');
		setShowModalBimbingan(true);
	};

	const handleSubmitBimbingan = async (e) => {
		e.preventDefault();
		if (!formSiswa) {
			Swal.fire({ icon: 'warning', title: 'Perhatian', text: 'Pilih santri terlebih dahulu' });
			return;
		}

		const jenisPelanggaranFinal = isPelanggaranManual
			? customPelanggaranText.trim() || 'Pelanggaran Lainnya'
			: selectedPelanggaranOption;

		setSubmittingBimbingan(true);
		try {
			const payload = {
				siswa_id: formSiswa.id,
				nama_santri: formSiswa.nama_lengkap,
				kelas: kelas.nama_kelas,
				wali_kelas_id: kelas.wali_kelas_id || null,
				wali_kelas_nama: kelas.wali_kelas || 'Wali Kelas',
				jenis_pelanggaran: jenisPelanggaranFinal,
				jumlah_alpa: Number(formJumlahAlpa) || 1,
				tanggal_bimbingan: formTanggalBimbingan,
				bentuk_penanganan: formBentukPenanganan,
				hasil_catatan: formHasilCatatan,
				status: formStatus,
				rekomendasi_tindak_lanjut: formRekomendasi,
				created_by: `Wali Kelas ${kelas.nama_kelas}`,
			};

			if (selectedKasus) {
				payload.id = selectedKasus.id;
				const res = await fetch('/api/kesiswaan/penanganan', {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(payload),
				});
				const resJson = await res.json();
				if (!res.ok) throw new Error(resJson.error || 'Gagal memperbarui catatan bimbingan');
			} else {
				const res = await fetch('/api/kesiswaan/penanganan', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(payload),
				});
				const resJson = await res.json();
				if (!res.ok) throw new Error(resJson.error || 'Gagal menyimpan catatan bimbingan');
			}

			Swal.fire({
				icon: 'success',
				title: 'Berhasil Disimpan',
				text: selectedKasus
					? 'Catatan bimbingan berhasil diperbarui.'
					: 'Kasus & bimbingan santri berhasil dicatat.',
				confirmButtonColor: '#52B788',
			});

			setShowModalBimbingan(false);
			fetchBimbingan();
		} catch (err) {
			Swal.fire({
				icon: 'error',
				title: 'Gagal Menyimpan',
				text: err.message,
			});
		} finally {
			setSubmittingBimbingan(false);
		}
	};

	const handleDeleteBimbingan = async (id, nama) => {
		const confirm = await Swal.fire({
			title: 'Hapus Catatan Bimbingan?',
			text: `Kasus santri ${nama} akan dihapus secara permanen.`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
			confirmButtonColor: '#E07A5F',
		});

		if (confirm.isConfirmed) {
			try {
				const res = await fetch(`/api/kesiswaan/penanganan?id=${id}`, { method: 'DELETE' });
				const json = await res.json();
				if (!res.ok) throw new Error(json.error || 'Gagal menghapus catatan bimbingan');

				Swal.fire({
					icon: 'success',
					title: 'Terhapus',
					text: 'Catatan bimbingan berhasil dihapus.',
					confirmButtonColor: '#52B788',
				});
				fetchBimbingan();
			} catch (err) {
				Swal.fire({
					icon: 'error',
					title: 'Gagal Menghapus',
					text: err.message,
				});
			}
		}
	};

	const handleCopyWABimbingan = (item) => {
		const text = `*LAPORAN BIMBINGAN SANTRI ROMBEL ${kelas?.nama_kelas?.toUpperCase() || ''}*

Nama Santri : ${item.nama_santri}
Kelas : ${item.kelas}
Wali Kelas : ${item.wali_kelas_nama || kelas?.wali_kelas || '-'}
Jenis Pelanggaran : ${item.jenis_pelanggaran}
Akumulasi Kejadian : ${item.jumlah_alpa} Kali
Tanggal Bimbingan : ${item.tanggal_bimbingan}
Bentuk Pembinaan : ${item.bentuk_penanganan}
Hasil / Evaluasi : ${item.hasil_catatan}
Status Kasus : ${item.status}
Rekomendasi : ${item.rekomendasi_tindak_lanjut || 'Pembinaan Wali Kelas'}`;

		navigator.clipboard.writeText(text);
		Swal.fire({
			icon: 'success',
			title: 'Tersalin!',
			text: 'Format teks laporan bimbingan telah disalin ke clipboard.',
			timer: 1500,
			showConfirmButton: false,
		});
	};

	const handleOpenPrintBimbingan = (item) => {
		setPrintItem(item);
		setShowPrintModal(true);
	};

	if (loading) {
		return <Loader />;
	}

	if (fetchError && !dataHub) {
		return (
			<div className='min-h-[100dvh] bg-[var(--background)] theme-calm-nordic flex items-center justify-center p-4'>
				<div className='max-w-md w-full bg-white text-center p-7 sm:p-8 border-2 border-[#18181B] rounded-2xl shadow-[5px_5px_0_#18181B]'>
					<div className='w-16 h-16 bg-[#E07A5F]/25 border-2 border-[#18181B] rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-[3px_3px_0_#18181B]'>
						<RefreshCw className='w-8 h-8 text-[#18181B]' strokeWidth={2.25} />
					</div>
					<h1 className='text-xl sm:text-2xl font-black text-[#18181B] mb-2'>
						Gagal Memuat Data Kelas
					</h1>
					<p className='text-sm font-medium text-[#18181B]/75 mb-6 leading-relaxed'>
						{fetchError}
					</p>
					<div className='flex flex-col gap-2.5'>
						<button
							type='button'
							onClick={() => {
								setLoading(true);
								fetchHubData();
							}}
							className='w-full py-3 px-4 rounded-xl bg-[#18181B] hover:bg-[#E07A5F] text-white hover:text-[#18181B] border-2 border-[#18181B] font-black text-sm text-center shadow-[3px_3px_0_#18181B] transition-colors cursor-pointer'>
							Coba Muat Ulang
						</button>
						<Link
							href='/'
							className='w-full py-2.5 px-4 rounded-xl bg-white hover:bg-[#EDEAE2] text-[#18181B] border-2 border-[#18181B] font-bold text-sm text-center transition-colors'>
							Kembali ke Beranda KBM
						</Link>
					</div>
				</div>
			</div>
		);
	}

	// State jika akun login BUKAN wali kelas
	if (!isWaliKelas || !kelas) {
		return (
			<div className='min-h-[100dvh] bg-[var(--background)] theme-calm-nordic flex items-center justify-center p-4'>
				<div className='max-w-md w-full bg-white text-center p-7 sm:p-8 border-2 border-[#18181B] rounded-2xl shadow-[5px_5px_0_#18181B]'>
					<div className='w-16 h-16 bg-[#F2CC8F] border-2 border-[#18181B] rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-[3px_3px_0_#18181B]'>
						<GraduationCap className='w-8 h-8 text-[#18181B]' strokeWidth={2.25} />
					</div>
					<h1 className='text-xl sm:text-2xl font-black text-[#18181B] mb-2'>
						Belum Ditugaskan sebagai Wali Kelas
					</h1>
					<p className='text-sm font-medium text-[#18181B]/75 mb-6 leading-relaxed'>
						Akun Anda saat ini belum terhubung ke rombel aktif mana pun. Penugasan dapat diatur oleh Administrator melalui menu Manajemen Kelas.
					</p>
					<div className='flex flex-col gap-2.5'>
						<Link
							href='/'
							className='w-full py-3 px-4 rounded-xl bg-[#18181B] hover:bg-[#E07A5F] text-white hover:text-[#18181B] border-2 border-[#18181B] font-black text-sm text-center shadow-[3px_3px_0_#18181B] transition-colors'>
							Kembali ke Beranda KBM
						</Link>
						<Link
							href='/kelas'
							className='w-full py-2.5 px-4 rounded-xl bg-white hover:bg-[#EDEAE2] text-[#18181B] border-2 border-[#18181B] font-bold text-sm text-center transition-colors'>
							Lihat Daftar Kelas
						</Link>
					</div>
				</div>
			</div>
		);
	}

	const absensiToday = stats?.absensiHariIni || {};
	const poinStats = stats?.poin || {};

	const tabs = [
		{
			id: 'ringkasan',
			label: 'Ringkasan',
			icon: BookOpen,
			badge: siswaBolosList.length > 0 ? `${siswaBolosList.length}` : null,
			badgeAlert: siswaBolosList.length > 0,
		},
		{
			id: 'presensi',
			label: 'Presensi KBM',
			icon: Calendar,
			badge: absensiToday.isJumat ? null : `${absensiToday.persentaseHadir ?? 0}%`,
			badgeAlert: false,
		},
		{
			id: 'pembinaan',
			label: 'Pembinaan',
			icon: HeartHandshake,
			badge: bimbinganList.length > 0 ? `${bimbinganList.length}` : null,
			badgeAlert: false,
		},
		{
			id: 'akademik',
			label: 'Data Siswa',
			icon: Users,
			badge: stats?.totalSiswa ? `${stats.totalSiswa}` : null,
			badgeAlert: false,
		},
	];

	return (
		<div
			className={`min-h-[100dvh] bg-[var(--background)] theme-calm-nordic text-[#18181B] pb-20 font-sans ${
				showPrintModal ? 'print:hidden' : ''
			}`}>
			{/* TOP HEADER BAR (Compact & Calm, Tidak memakan viewport mobile) */}
			<header className='bg-[#F2CC8F] border-b-2 border-[#18181B]'>
				<div className='max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-5 flex flex-col md:flex-row md:items-center justify-between gap-4'>
					<div className='flex items-start sm:items-center gap-3 min-w-0'>
						<Link
							href='/'
							className='w-10 h-10 bg-white border-2 border-[#18181B] rounded-xl flex items-center justify-center shadow-[2px_2px_0_#18181B] hover:bg-[#18181B] hover:text-white transition-colors shrink-0'
							title='Kembali ke Beranda'>
							<ArrowLeft className='w-5 h-5' strokeWidth={2.5} />
						</Link>
						<div className='min-w-0'>
							<div className='flex flex-wrap items-center gap-1.5 mb-1'>
								<span className='text-[10px] sm:text-xs font-black uppercase tracking-wider px-2 py-0.5 bg-[#18181B] text-[#F2CC8F] rounded-md'>
									Hub Wali Kelas
								</span>
								<span className='text-[10px] sm:text-xs font-bold px-2 py-0.5 bg-white text-[#18181B] border border-[#18181B] rounded-md'>
									TA {tahunAjar?.nama || '2026/2027'} · Sem {tahunAjar?.semester || 1}
								</span>
							</div>
							<h1 className='text-xl sm:text-2xl font-black tracking-tight text-[#18181B] truncate'>
								Rombel {kelas.nama_kelas}
								<span className='font-semibold text-sm sm:text-base text-[#18181B]/75 ml-2'>
									· Wali: {kelas.wali_kelas}
								</span>
							</h1>
						</div>
					</div>

					{/* ACTION TOOLBAR */}
					<div className='flex flex-wrap items-center gap-2 shrink-0'>
						<button
							type='button'
							onClick={handleRefreshAll}
							disabled={refreshing}
							title='Muat ulang data kelas dan presensi'
							className='inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-[#EDEAE2] text-[#18181B] border-2 border-[#18181B] rounded-xl text-xs font-black shadow-[2px_2px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer disabled:opacity-60'>
							<RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
							<span className='hidden sm:inline'>Segarkan</span>
						</button>
						<Link
							href='/wali-kelas/biodata'
							className='inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#18181B] hover:bg-[#E07A5F] text-white hover:text-[#18181B] border-2 border-[#18181B] rounded-xl text-xs font-black shadow-[2px_2px_0_#18181B] transition-colors'>
							<Table2 className='w-3.5 h-3.5' />
							<span>Kelola Biodata</span>
						</Link>
						<Link
							href={`/kelas/${kelas.id}`}
							className='inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#EDEAE2] text-[#18181B] border-2 border-[#18181B] rounded-xl text-xs font-bold shadow-[2px_2px_0_#18181B] transition-colors'>
							<span>Profil Rombel</span>
							<ExternalLink className='w-3.5 h-3.5' />
						</Link>
					</div>
				</div>
			</header>

			{/* MAIN WORKSPACE */}
			<main className='max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6'>
				{/* PRIMARY TAB BAR (Clean Single-Row on Desktop, 2x2 on Mobile) */}
				<nav
					aria-label='Navigasi Hub Wali Kelas'
					className='grid grid-cols-2 lg:grid-cols-4 gap-2.5'>
					{tabs.map((tab) => {
						const Icon = tab.icon;
						const isActive = activeTab === tab.id;
						return (
							<button
								key={tab.id}
								type='button'
								onClick={() => handleSelectMainTab(tab.id)}
								className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl border-2 border-[#18181B] text-left transition-all cursor-pointer ${
									isActive
										? 'bg-[#18181B] text-white shadow-[3px_3px_0_#F2CC8F]'
										: 'bg-white text-[#18181B] hover:bg-[#EDEAE2] shadow-[2px_2px_0_#18181B]'
								}`}>
								<div className='flex items-center gap-2.5 min-w-0'>
									<div
										className={`w-8 h-8 rounded-xl border border-[#18181B] flex items-center justify-center shrink-0 ${
											isActive ? 'bg-[#F2CC8F] text-[#18181B]' : 'bg-[#F6F4EF] text-[#18181B]'
										}`}>
										<Icon className='w-4 h-4' strokeWidth={2.25} />
									</div>
									<span className='font-black text-xs sm:text-sm truncate'>{tab.label}</span>
								</div>
								{tab.badge && (
									<span
										className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-black border shrink-0 ${
											tab.badgeAlert
												? 'bg-[#E07A5F] text-[#18181B] border-[#18181B]'
												: isActive
												? 'bg-white text-[#18181B] border-white'
												: 'bg-[#EDEAE2] text-[#18181B] border-[#18181B]/40'
										}`}>
										{tab.badge}
									</span>
								)}
							</button>
						);
					})}
				</nav>

				{/* ACTIVE TAB VIEW */}
				{activeTab === 'ringkasan' && (
					<RingkasanTab
						kelas={kelas}
						stats={stats}
						siswaList={siswaList}
						siswaPerhatian={siswaPerhatian}
						siswaBolosList={siswaBolosList}
						bimbinganList={bimbinganList}
						onSelectTab={handleSelectMainTab}
						onOpenAddModal={handleOpenAddModal}
					/>
				)}

				{activeTab === 'presensi' && (
					<PresensiTab
						kelas={kelas}
						stats={stats}
						siswaMapelBreakdown={siswaMapelBreakdown}
					/>
				)}

				{activeTab === 'pembinaan' && (
					<PembinaanTab
						kelas={kelas}
						subTab={subTabPembinaan}
						onChangeSubTab={handleChangeSubPembinaan}
						siswaList={siswaList}
						bimbinganList={bimbinganList}
						bimbinganSummary={bimbinganSummary}
						loadingBimbingan={loadingBimbingan}
						poinStats={poinStats}
						onRefreshBimbingan={fetchBimbingan}
						onOpenAddModal={handleOpenAddModal}
						onOpenEditModal={handleOpenEditModal}
						onDeleteBimbingan={handleDeleteBimbingan}
						onCopyWABimbingan={handleCopyWABimbingan}
						onOpenPrintBimbingan={handleOpenPrintBimbingan}
					/>
				)}

				{activeTab === 'akademik' && (
					<AkademikTab
						kelas={kelas}
						stats={stats}
						subTab={subTabAkademik}
						onChangeSubTab={handleChangeSubAkademik}
						siswaList={siswaList}
					/>
				)}
			</main>

			{/* MODALS */}
			<ModalFormBimbingan
				open={showModalBimbingan}
				onClose={() => setShowModalBimbingan(false)}
				onSubmit={handleSubmitBimbingan}
				selectedKasus={selectedKasus}
				kelas={kelas}
				siswaList={siswaList}
				formSiswa={formSiswa}
				setFormSiswa={setFormSiswa}
				formJumlahAlpa={formJumlahAlpa}
				setFormJumlahAlpa={setFormJumlahAlpa}
				selectedPelanggaranOption={selectedPelanggaranOption}
				setSelectedPelanggaranOption={setSelectedPelanggaranOption}
				customPelanggaranText={customPelanggaranText}
				setCustomPelanggaranText={setCustomPelanggaranText}
				isPelanggaranManual={isPelanggaranManual}
				setIsPelanggaranManual={setIsPelanggaranManual}
				formTanggalBimbingan={formTanggalBimbingan}
				setFormTanggalBimbingan={setFormTanggalBimbingan}
				formBentukPenanganan={formBentukPenanganan}
				setFormBentukPenanganan={setFormBentukPenanganan}
				formHasilCatatan={formHasilCatatan}
				setFormHasilCatatan={setFormHasilCatatan}
				formStatus={formStatus}
				setFormStatus={setFormStatus}
				formRekomendasi={formRekomendasi}
				setFormRekomendasi={setFormRekomendasi}
				submitting={submittingBimbingan}
			/>

			<ModalPrintBimbingan
				open={showPrintModal}
				printItem={printItem}
				schoolProfile={schoolProfile}
				siswaList={siswaList}
				onClose={() => {
					setShowPrintModal(false);
					setPrintItem(null);
				}}
				onPrint={() => window.print()}
			/>

			{/* CSS Khusus Print Dokumen Lembar Bimbingan Santri */}
			<style
				dangerouslySetInnerHTML={{
					__html: `
						@media print {
							@page {
								size: A4 portrait;
								margin: 10mm 15mm 10mm 15mm;
							}
							html, body {
								background: #ffffff !important;
								color: #000000 !important;
								margin: 0 !important;
								padding: 0 !important;
								width: 100% !important;
								height: auto !important;
								overflow: visible !important;
								-webkit-print-color-adjust: exact !important;
								print-color-adjust: exact !important;
							}
							.print\\:hidden,
							header,
							aside,
							nav {
								display: none !important;
							}
							#print-clean-document {
								display: block !important;
								position: static !important;
								width: 100% !important;
								max-width: 100% !important;
								margin: 0 !important;
								padding: 0 !important;
								background: #ffffff !important;
							}
						}
					`,
				}}
			/>
		</div>
	);
}

export default function WaliKelasHubPage() {
	return (
		<Suspense fallback={<Loader />}>
			<WaliKelasHubContent />
		</Suspense>
	);
}
