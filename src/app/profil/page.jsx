'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import Loader from '../components/loading';
import {
	ArrowLeft,
	ArrowRight,
	AtSign,
	BookOpen,
	CheckCircle2,
	Eye,
	EyeOff,
	FileSignature,
	GraduationCap,
	IdCard,
	KeyRound,
	Lock,
	RotateCcw,
	Save,
	ShieldCheck,
	User,
	AlertCircle,
} from 'lucide-react';

const brutalSwal = Swal.mixin({
	customClass: {
		popup: 'border-2 border-[#0D0D0D] rounded-2xl shadow-[6px_6px_0px_0px_#0D0D0D] bg-[#FFF5F0]',
		title: 'font-extrabold text-[#0D0D0D]',
		htmlContainer: 'font-semibold text-gray-700 text-sm',
		confirmButton:
			'bg-[#2F80ED] text-white font-bold border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] rounded-xl hover:-translate-y-0.5 transition-all px-5 py-2.5 mr-2',
		cancelButton:
			'bg-white text-[#0D0D0D] font-bold border-2 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] rounded-xl hover:-translate-y-0.5 transition-all px-5 py-2.5',
	},
	buttonsStyling: false,
});

function getInitials(name) {
	const cleaned = String(name || '')
		.replace(/^(Drs?\.|Prof\.|H\.|Hj\.|Ust\.|Ustadz(?:ah)?)\s+/i, '')
		.trim();
	if (!cleaned) return 'U';
	const parts = cleaned.split(/\s+/).filter(Boolean);
	if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
	return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

export default function ProfilAjarPage() {
	const router = useRouter();
	const [loadingPage, setLoadingPage] = useState(true);
	const [loadingSubmit, setLoadingSubmit] = useState(false);
	const [showPassword, setShowPassword] = useState(false);

	const [userProfile, setUserProfile] = useState({
		id_user: '',
		nama_lengkap: '',
		username: '',
		role: '',
		nip: '',
	});

	const [formData, setFormData] = useState({
		nama_lengkap: '',
		nip: '',
		password_baru: '',
		konfirmasi_password: '',
	});

	const [waliClasses, setWaliClasses] = useState([]);
	const [myClasses, setMyClasses] = useState([]);
	const [myMapels, setMyMapels] = useState([]);

	const handleBack = () => window.history.back();

	useEffect(() => {
		const fetchProfil = async () => {
			try {
				const res = await fetch('/api/profil/akun', { cache: 'no-store' });
				if (res.status === 401 || res.status === 404) {
					router.push('/login');
					return;
				}
				if (!res.ok) {
					throw new Error('Gagal memuat data profil.');
				}

				const payload = await res.json();
				const profile = payload?.user;
				if (!profile) {
					router.push('/login');
					return;
				}

				const userData = {
					id_user: profile.id_user || '',
					username: profile.username || '',
					nama_lengkap: profile.nama_lengkap || '',
					role: profile.role || '',
					nip: profile.nip || '',
				};
				setUserProfile(userData);
				setWaliClasses(Array.isArray(payload?.wali_kelas) ? payload.wali_kelas : []);
				setFormData({
					nama_lengkap: userData.nama_lengkap,
					nip: userData.nip,
					password_baru: '',
					konfirmasi_password: '',
				});

				if (profile.role === 'Guru' || profile.role === 'Wali Kelas') {
					const kbmRes = await fetch('/api/kbm/mandiri', { cache: 'no-store' });
					const myData = kbmRes.ok ? await kbmRes.json() : [];
					if (Array.isArray(myData)) {
						const myClassesSet = [
							...new Set(myData.map((r) => r.kelas).filter((val) => val && val.trim() !== '')),
						];
						const myMapelsSet = [
							...new Set(myData.map((r) => r.mapel).filter((val) => val && val.trim() !== '')),
						];
						setMyClasses(myClassesSet);
						setMyMapels(myMapelsSet);
					}
				}
			} catch (error) {
				console.error('Ada masalah saat mengambil data profil', error);
			} finally {
				setLoadingPage(false);
			}
		};

		fetchProfil();
	}, [router]);

	const hasChanges = useMemo(() => {
		return (
			formData.nama_lengkap.trim() !== (userProfile.nama_lengkap || '').trim() ||
			formData.nip.trim() !== (userProfile.nip || '').trim() ||
			formData.password_baru !== ''
		);
	}, [formData, userProfile]);

	const passwordMatches =
		formData.password_baru === '' ||
		(formData.password_baru.length >= 6 && formData.password_baru === formData.konfirmasi_password);

	const handleChange = (e) => {
		const { name, value } = e.target;
		setFormData((prev) => ({ ...prev, [name]: value }));
	};

	const handleReset = () => {
		setFormData({
			nama_lengkap: userProfile.nama_lengkap || '',
			nip: userProfile.nip || '',
			password_baru: '',
			konfirmasi_password: '',
		});
	};

	const handleSubmit = async (e) => {
		e.preventDefault();

		const trimmedNama = formData.nama_lengkap.trim();
		const trimmedNip = formData.nip.trim();

		if (!trimmedNama) {
			brutalSwal.fire({
				icon: 'warning',
				title: 'Data Belum Lengkap',
				text: 'Nama lengkap wajib diisi.',
			});
			return;
		}

		if (formData.password_baru && formData.password_baru.trim() !== '') {
			if (formData.password_baru.length < 6) {
				brutalSwal.fire({
					icon: 'warning',
					title: 'Kata Sandi Terlalu Pendek',
					text: 'Kata sandi baru minimal 6 karakter.',
				});
				return;
			}
			if (formData.password_baru !== formData.konfirmasi_password) {
				brutalSwal.fire({
					icon: 'warning',
					title: 'Kata Sandi Tidak Cocok',
					text: 'Konfirmasi kata sandi baru harus sama.',
				});
				return;
			}
		}

		setLoadingSubmit(true);

		try {
			const res = await fetch('/api/profil/akun', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					nama_lengkap: trimmedNama,
					nip: trimmedNip,
					password_baru: formData.password_baru,
				}),
			});

			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.error || 'Gagal menyimpan perubahan profil.');
			}

			const updatedUser = data.user || {
				...userProfile,
				nama_lengkap: trimmedNama,
				nip: trimmedNip,
			};

			setUserProfile((prev) => ({
				...prev,
				nama_lengkap: updatedUser.nama_lengkap,
				nip: updatedUser.nip || '',
			}));
			setFormData({
				nama_lengkap: updatedUser.nama_lengkap,
				nip: updatedUser.nip || '',
				password_baru: '',
				konfirmasi_password: '',
			});

			if (typeof window !== 'undefined' && updatedUser.nama_lengkap) {
				localStorage.setItem('user_name', updatedUser.nama_lengkap);
			}
			router.refresh();

			brutalSwal.fire({
				icon: 'success',
				title: 'Profil Disimpan',
				text: 'Perubahan nama, NIP, dan akun Anda berhasil diperbarui.',
				timer: 2000,
				showConfirmButton: false,
			});
		} catch (error) {
			brutalSwal.fire({
				icon: 'error',
				title: 'Gagal Menyimpan',
				text: error.message || 'Terjadi kesalahan sistem.',
			});
		} finally {
			setLoadingSubmit(false);
		}
	};

	if (loadingPage) return <Loader />;

	const previewName = formData.nama_lengkap.trim() || userProfile.nama_lengkap || 'Nama Lengkap Anda';
	const previewNip = formData.nip.trim();

	return (
		<div className='min-h-screen bg-[#FFF5F0] pb-24 md:pb-14 pt-6 sm:pt-8 font-sans'>
			<div className='max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6'>
				{/* Top Bar */}
				<div className='flex items-center justify-between gap-4'>
					<div className='flex items-center gap-3 sm:gap-4'>
						<button
							type='button'
							onClick={handleBack}
							aria-label='Kembali'
							className='w-11 h-11 bg-white border-2 border-[#0D0D0D] rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_0px_#0D0D0D] active:translate-y-0.5 active:shadow-none transition-all flex items-center justify-center shrink-0'>
							<ArrowLeft className='w-5 h-5 text-[#0D0D0D]' strokeWidth={2.5} />
						</button>
						<div>
							<h1 className='text-xl sm:text-2xl font-extrabold text-[#0D0D0D] tracking-tight'>
								Profil &amp; Akun Mengajar
							</h1>
							<p className='text-xs sm:text-sm font-medium text-gray-600'>
								Kelola identitas resmi E-Rapor, NIP, dan keamanan akun Anda
							</p>
						</div>
					</div>

					{hasChanges && (
						<span className='hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F5C518] text-[#0D0D0D] text-xs font-extrabold border-2 border-[#0D0D0D] rounded-xl shadow-[2px_2px_0px_0px_#0D0D0D]'>
							<AlertCircle className='w-3.5 h-3.5' strokeWidth={2.5} />
							Perubahan belum disimpan
						</span>
					)}
				</div>

				{/* Identity Hero Card */}
				<div className='bg-gradient-to-r from-[#F5C518] via-[#FFE082] to-[#FFE8DC] border-2 border-[#0D0D0D] rounded-3xl shadow-[5px_5px_0px_0px_#0D0D0D] p-5 sm:p-7'>
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-5'>
						<div className='flex items-center gap-4 sm:gap-5'>
							<div className='w-16 h-16 sm:w-20 sm:h-20 bg-white border-2 border-[#0D0D0D] rounded-2xl shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center justify-center text-[#0D0D0D] text-2xl sm:text-3xl font-black shrink-0'>
								{getInitials(userProfile.nama_lengkap)}
							</div>
							<div className='min-w-0'>
								<h2 className='text-xl sm:text-2xl font-extrabold text-[#0D0D0D] leading-snug break-words'>
									{userProfile.nama_lengkap}
								</h2>
								<div className='flex flex-wrap items-center gap-2 mt-2'>
									<span className='inline-flex items-center gap-1.5 bg-[#00A693] text-white border-2 border-[#0D0D0D] px-2.5 py-0.5 rounded-lg font-bold text-xs shadow-[2px_2px_0px_0px_#0D0D0D]'>
										<ShieldCheck className='w-3.5 h-3.5' strokeWidth={2.5} />
										{userProfile.role}
									</span>
									{waliClasses.length > 0 && (
										<span className='inline-flex items-center gap-1.5 bg-[#2F80ED] text-white border-2 border-[#0D0D0D] px-2.5 py-0.5 rounded-lg font-bold text-xs shadow-[2px_2px_0px_0px_#0D0D0D]'>
											Wali Kelas {waliClasses.join(', ')}
										</span>
									)}
									<span className='inline-flex items-center gap-1 bg-white text-[#0D0D0D] border-2 border-[#0D0D0D] px-2.5 py-0.5 rounded-lg font-mono font-bold text-xs shadow-[2px_2px_0px_0px_#0D0D0D]'>
										@{userProfile.username}
									</span>
								</div>
							</div>
						</div>

						<div className='sm:text-right shrink-0'>
							{userProfile.nip ? (
								<div className='inline-flex items-center gap-2 bg-white border-2 border-[#0D0D0D] px-3.5 py-2 rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D]'>
									<IdCard className='w-4 h-4 text-[#00A693]' strokeWidth={2.5} />
									<div className='text-left'>
										<p className='text-[10px] font-bold uppercase tracking-wider text-gray-500 leading-none'>
											NIP Terdaftar
										</p>
										<p className='font-mono text-xs sm:text-sm font-extrabold text-[#0D0D0D] mt-0.5'>
											{userProfile.nip}
										</p>
									</div>
								</div>
							) : (
								<div className='inline-flex items-center gap-2 bg-white/90 border-2 border-dashed border-[#0D0D0D] px-3.5 py-2 rounded-xl'>
									<IdCard className='w-4 h-4 text-[#E8451A]' strokeWidth={2.5} />
									<div className='text-left'>
										<p className='text-[10px] font-bold uppercase tracking-wider text-gray-500 leading-none'>
											NIP Belum Diisi
										</p>
										<p className='text-xs font-bold text-[#E8451A] mt-0.5'>
											Lengkapi untuk E-Rapor
										</p>
									</div>
								</div>
							)}
						</div>
					</div>
				</div>

				{/* Main 2-Column Content */}
				<div className='grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'>
					{/* Left Column: Edit Form */}
					<div className='lg:col-span-7'>
						<form
							onSubmit={handleSubmit}
							className='bg-white border-2 border-[#0D0D0D] rounded-3xl shadow-[5px_5px_0px_0px_#0D0D0D] overflow-hidden'>
							<div className='p-5 sm:p-7 space-y-7'>
								{/* Section 1: Identitas Resmi */}
								<div className='space-y-4'>
									<div className='flex items-center justify-between gap-2 pb-3 border-b-2 border-dashed border-gray-200'>
										<div>
											<h3 className='text-base font-extrabold text-[#0D0D0D]'>
												Identitas Resmi &amp; E-Rapor
											</h3>
											<p className='text-xs font-medium text-gray-500'>
												Data ini tampil pada rapor siswa, piagam, dan laporan akademik
											</p>
										</div>
									</div>

									{/* Read-only Username */}
									<div>
										<label className='block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5'>
											Username Login
										</label>
										<div className='flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#FFF5F0] border-2 border-gray-300 rounded-xl text-gray-600'>
											<div className='flex items-center gap-2.5 min-w-0'>
												<AtSign className='w-4 h-4 text-gray-500 shrink-0' />
												<span className='font-mono text-sm font-bold text-[#0D0D0D] truncate'>
													{userProfile.username}
												</span>
											</div>
											<span className='inline-flex items-center gap-1 text-[11px] font-bold text-gray-500 shrink-0'>
												<Lock className='w-3.5 h-3.5' />
												Dikelola Admin
											</span>
										</div>
									</div>

									{/* Nama Lengkap */}
									<div>
										<label
											htmlFor='nama_lengkap'
											className='block text-xs font-bold uppercase tracking-wider text-[#0D0D0D] mb-1.5'>
											Nama Lengkap &amp; Gelar <span className='text-[#E8451A]'>*</span>
										</label>
										<div className='relative'>
											<User className='w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none' />
											<input
												id='nama_lengkap'
												type='text'
												name='nama_lengkap'
												value={formData.nama_lengkap}
												onChange={handleChange}
												placeholder='Contoh: Drs. Ahmad Fauzi, M.Pd.'
												className='neo-input neo-input-with-icon font-semibold text-sm sm:text-base'
												required
											/>
										</div>
										<p className='text-[11px] font-medium text-gray-500 mt-1.5'>
											Gunakan huruf besar/kecil dan tanda baca gelar sesuai dokumen resmi.
										</p>
									</div>

									{/* NIP */}
									<div>
										<div className='flex items-center justify-between mb-1.5'>
											<label
												htmlFor='nip'
												className='block text-xs font-bold uppercase tracking-wider text-[#0D0D0D]'>
												NIP
											</label>
											<span className='text-[11px] font-bold px-2 py-0.5 bg-[#FFE8DC] text-[#0D0D0D] border border-[#0D0D0D] rounded-md'>
												Opsional
											</span>
										</div>
										<div className='relative'>
											<IdCard className='w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none' />
											<input
												id='nip'
												type='text'
												name='nip'
												value={formData.nip}
												onChange={handleChange}
												placeholder='Contoh: 198501012010011002'
												className='neo-input neo-input-with-icon font-mono font-bold text-sm sm:text-base tracking-wide'
											/>
										</div>
										<p className='text-[11px] font-medium text-gray-500 mt-1.5'>
											Terhubung otomatis ke tanda tangan Wali Kelas pada E-Rapor, Leger, dan Piagam.
										</p>
									</div>
								</div>

								{/* Section 2: Keamanan Akun */}
								<div className='space-y-4 pt-2 border-t-2 border-dashed border-gray-200'>
									<div>
										<h3 className='text-base font-extrabold text-[#0D0D0D]'>Keamanan Akun</h3>
										<p className='text-xs font-medium text-gray-500'>
											Kosongkan bila Anda tidak ingin mengganti kata sandi saat ini
										</p>
									</div>

									<div>
										<div className='flex items-center justify-between mb-1.5'>
											<label
												htmlFor='password_baru'
												className='block text-xs font-bold uppercase tracking-wider text-[#0D0D0D]'>
												Kata Sandi Baru
											</label>
											<span className='text-[11px] font-bold px-2 py-0.5 bg-gray-100 text-gray-700 border border-gray-300 rounded-md'>
												Min. 6 karakter
											</span>
										</div>
										<div className='relative'>
											<KeyRound className='w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none' />
											<input
												id='password_baru'
												type={showPassword ? 'text' : 'password'}
												name='password_baru'
												value={formData.password_baru}
												onChange={handleChange}
												placeholder='Masukkan kata sandi baru (opsional)'
												autoComplete='new-password'
												className='neo-input neo-input-with-icon pr-12 text-sm sm:text-base'
											/>
											<button
												type='button'
												onClick={() => setShowPassword((prev) => !prev)}
												aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
												className='absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-600 hover:text-[#0D0D0D] hover:bg-[#FFF5F0] transition-colors'>
												{showPassword ? <EyeOff className='w-4 h-4' /> : <Eye className='w-4 h-4' />}
											</button>
										</div>
									</div>

									{formData.password_baru !== '' && (
										<div>
											<div className='flex items-center justify-between mb-1.5'>
												<label
													htmlFor='konfirmasi_password'
													className='block text-xs font-bold uppercase tracking-wider text-[#0D0D0D]'>
													Konfirmasi Kata Sandi Baru <span className='text-[#E8451A]'>*</span>
												</label>
												{formData.konfirmasi_password !== '' && (
													<span
														className={`text-[11px] font-bold ${
															passwordMatches ? 'text-[#00A693]' : 'text-[#E8451A]'
														}`}>
														{passwordMatches ? 'Kata sandi cocok' : 'Belum sama / < 6 karakter'}
													</span>
												)}
											</div>
											<div className='relative'>
												<KeyRound className='w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none' />
												<input
													id='konfirmasi_password'
													type={showPassword ? 'text' : 'password'}
													name='konfirmasi_password'
													value={formData.konfirmasi_password}
													onChange={handleChange}
													placeholder='Ketik ulang kata sandi baru'
													autoComplete='new-password'
													className='neo-input neo-input-with-icon text-sm sm:text-base'
													required
												/>
											</div>
										</div>
									)}
								</div>
							</div>

							{/* Form Action Footer */}
							<div className='bg-[#FFF5F0] border-t-2 border-[#0D0D0D] px-5 sm:px-7 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
								<div className='flex items-center gap-2 text-xs font-bold'>
									{hasChanges ? (
										<>
											<span className='w-2.5 h-2.5 rounded-full bg-[#E8451A] border border-[#0D0D0D]' />
											<span className='text-[#0D0D0D]'>Ada perubahan belum disimpan</span>
										</>
									) : (
										<>
											<CheckCircle2 className='w-4 h-4 text-[#00A693]' strokeWidth={2.5} />
											<span className='text-gray-600'>Semua data profil sudah tersimpan</span>
										</>
									)}
								</div>

								<div className='flex items-center gap-2.5 justify-end'>
									{hasChanges && (
										<button
											type='button'
											onClick={handleReset}
											disabled={loadingSubmit}
											className='px-4 py-2.5 bg-white text-[#0D0D0D] font-bold text-sm border-2 border-[#0D0D0D] rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none transition-all inline-flex items-center gap-1.5 disabled:opacity-60'>
											<RotateCcw className='w-4 h-4' />
											Reset
										</button>
									)}
									<button
										type='submit'
										disabled={loadingSubmit}
										className='px-5 py-2.5 bg-[#2F80ED] text-white font-extrabold text-sm border-2 border-[#0D0D0D] rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_0px_#0D0D0D] active:translate-y-0.5 active:shadow-none transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:hover:translate-y-0'>
										{loadingSubmit ? (
											<>
												<svg
													className='animate-spin h-4 w-4 text-white'
													xmlns='http://www.w3.org/2000/svg'
													fill='none'
													viewBox='0 0 24 24'>
													<circle
														className='opacity-25'
														cx='12'
														cy='12'
														r='10'
														stroke='currentColor'
														strokeWidth='4'></circle>
													<path
														className='opacity-75'
														fill='currentColor'
														d='M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z'></path>
												</svg>
												Menyimpan...
											</>
										) : (
											<>
												<Save className='w-4 h-4' strokeWidth={2.5} />
												Simpan Perubahan
											</>
										)}
									</button>
								</div>
							</div>
						</form>
					</div>

					{/* Right Column: E-Rapor Live Preview & Teaching Assignment Summary (Guru/Wali/Kurikulum/Kepsek) */}
					<div className='lg:col-span-5 space-y-6'>
						{['Guru', 'Wali Kelas', 'Kurikulum', 'Kepala Sekolah'].includes(userProfile.role) ? (
							<>
								{/* Live E-Rapor Signature Preview */}
								<div className='bg-white border-2 border-[#0D0D0D] rounded-3xl shadow-[5px_5px_0px_0px_#0D0D0D] p-5 sm:p-6 space-y-4'>
									<div className='flex items-center justify-between gap-2'>
										<div className='flex items-center gap-2.5'>
											<div className='w-9 h-9 bg-[#FFE8DC] border-2 border-[#0D0D0D] rounded-xl flex items-center justify-center shrink-0'>
												<FileSignature className='w-4 h-4 text-[#E8451A]' strokeWidth={2.5} />
											</div>
											<div>
												<h3 className='text-sm font-extrabold text-[#0D0D0D]'>
													Pratinjau di E-Rapor
												</h3>
												<p className='text-[11px] font-medium text-gray-500'>
													{userProfile.role === 'Kepala Sekolah'
														? 'Tampilan blok tanda tangan Kepala Sekolah'
														: 'Tampilan blok tanda tangan Wali Kelas'}
												</p>
											</div>
										</div>
										<span className='px-2 py-0.5 bg-[#00A693] text-white text-[10px] font-extrabold uppercase tracking-wider border border-[#0D0D0D] rounded-md'>
											Live
										</span>
									</div>

									<div className='bg-[#FFFDF9] border-2 border-dashed border-[#0D0D0D]/40 rounded-2xl p-5 text-center space-y-1'>
										<p className='text-xs font-semibold text-gray-600'>
											{userProfile.role === 'Kepala Sekolah'
												? 'Kepala Sekolah,'
												: waliClasses.length > 0
												? `Wali Kelas ${waliClasses[0]},`
												: 'Wali Kelas,'}
										</p>
										<div className='h-8' />
										<p className='text-sm font-extrabold text-[#0D0D0D] underline underline-offset-4 break-words'>
											{previewName}
										</p>
										<p className='text-xs font-mono font-bold text-gray-700 pt-0.5'>
											NIP. {previewNip || '-'}
										</p>
									</div>

									<p className='text-[11px] font-medium text-gray-500 leading-relaxed'>
										Saat Anda menekan <span className='font-bold text-[#0D0D0D]'>Simpan Perubahan</span>, nama dan NIP di atas otomatis dipakai saat mencetak E-Rapor, Leger, dan Piagam.
									</p>
								</div>

								{(userProfile.role === 'Guru' || userProfile.role === 'Wali Kelas') && (
									<div className='bg-white border-2 border-[#0D0D0D] rounded-3xl shadow-[5px_5px_0px_0px_#0D0D0D] p-5 sm:p-6 space-y-5'>
										<div className='flex items-center justify-between gap-2 pb-3 border-b-2 border-dashed border-gray-200'>
											<div>
												<h3 className='text-sm font-extrabold text-[#0D0D0D]'>Ringkasan Penugasan Ajar</h3>
												<p className='text-[11px] font-medium text-gray-500'>
													Kelas dan mata pelajaran yang tertaut ke akun Anda
												</p>
											</div>
										</div>

										{/* Kelas Tertaut */}
										<div className='space-y-2.5'>
											<div className='flex items-center justify-between'>
												<span className='inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0D0D0D]'>
													<GraduationCap className='w-4 h-4 text-[#00A693]' strokeWidth={2.5} />
													Kelas Tertaut
												</span>
												<span className='text-[11px] font-extrabold px-2 py-0.5 bg-[#E6F7F5] text-[#00A693] border border-[#00A693]/40 rounded-md'>
													{myClasses.length} Kelas
												</span>
											</div>
											{myClasses.length === 0 ? (
												<div className='py-3.5 px-4 bg-[#FFF5F0] border-2 border-dashed border-gray-300 rounded-xl text-center'>
													<p className='text-xs font-bold text-gray-500'>Belum ada kelas tertaut</p>
												</div>
											) : (
												<div className='flex flex-wrap gap-2'>
													{myClasses.map((kls, i) => (
														<span
															key={i}
															className='bg-[#E6F7F5] text-[#0D0D0D] px-3 py-1 text-xs font-extrabold border-2 border-[#0D0D0D] rounded-xl shadow-[2px_2px_0px_0px_#0D0D0D]'>
															{kls}
														</span>
													))}
												</div>
											)}
										</div>

										{/* Mapel Tertaut */}
										<div className='space-y-2.5'>
											<div className='flex items-center justify-between'>
												<span className='inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0D0D0D]'>
													<BookOpen className='w-4 h-4 text-[#E8451A]' strokeWidth={2.5} />
													Mapel Tertaut
												</span>
												<span className='text-[11px] font-extrabold px-2 py-0.5 bg-[#FFE8DC] text-[#E8451A] border border-[#E8451A]/40 rounded-md'>
													{myMapels.length} Mapel
												</span>
											</div>
											{myMapels.length === 0 ? (
												<div className='py-3.5 px-4 bg-[#FFF5F0] border-2 border-dashed border-gray-300 rounded-xl text-center'>
													<p className='text-xs font-bold text-gray-500'>Belum ada mapel tertaut</p>
												</div>
											) : (
												<div className='flex flex-wrap gap-2'>
													{myMapels.map((mpl, i) => (
														<span
															key={i}
															className='bg-[#FFE8DC] text-[#0D0D0D] px-3 py-1 text-xs font-extrabold border-2 border-[#0D0D0D] rounded-xl shadow-[2px_2px_0px_0px_#0D0D0D]'>
															{mpl}
														</span>
													))}
												</div>
											)}
										</div>

										<Link
											href='/kelas?bukaPenugasan=true'
											className='w-full py-2.5 px-4 bg-[#F5C518] text-[#0D0D0D] font-extrabold text-xs sm:text-sm border-2 border-[#0D0D0D] rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_0px_#0D0D0D] active:translate-y-0.5 active:shadow-none transition-all flex items-center justify-between'>
											<span>Kelola Ceklis Ajar</span>
											<ArrowRight className='w-4 h-4' strokeWidth={2.5} />
										</Link>
									</div>
								)}
							</>
						) : (
							<div className='bg-white border-2 border-[#0D0D0D] rounded-3xl shadow-[5px_5px_0px_0px_#0D0D0D] p-5 sm:p-6 space-y-4'>
								<div className='flex items-center gap-2.5'>
									<div className='w-9 h-9 bg-[#FFF5F0] border-2 border-[#0D0D0D] rounded-xl flex items-center justify-center shrink-0'>
										<ShieldCheck className='w-4 h-4 text-[#2F80ED]' strokeWidth={2.5} />
									</div>
									<div>
										<h3 className='text-sm font-extrabold text-[#0D0D0D]'>Informasi Portal Akun</h3>
										<p className='text-[11px] font-medium text-gray-500'>
											Akun {userProfile.role || 'Pengguna'} aktif pada sistem GuruApp
										</p>
									</div>
								</div>
								<p className='text-xs font-medium text-gray-600 leading-relaxed'>
									Perubahan nama lengkap, NIP, atau kata sandi di halaman ini langsung memperbarui sesi login Anda dan nama petugas pada dokumen yang diterbitkan oleh peran <span className='font-bold text-[#0D0D0D]'>{userProfile.role}</span>.
								</p>
								<Link
									href={
										userProfile.role === 'Admin'
											? '/admin'
											: userProfile.role === 'Bendahara'
											? '/bendahara'
											: userProfile.role === 'Kesiswaan'
											? '/kesiswaan'
											: ['Keamanan', 'Keamanan Putra', 'Keamanan Putri'].includes(userProfile.role)
											? '/keamanan'
											: '/'
									}
									className='w-full py-2.5 px-4 bg-[#F5C518] text-[#0D0D0D] font-extrabold text-xs sm:text-sm border-2 border-[#0D0D0D] rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-0.5 transition-all flex items-center justify-between'>
									<span>Kembali ke Portal {userProfile.role}</span>
									<ArrowRight className='w-4 h-4' strokeWidth={2.5} />
								</Link>
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
