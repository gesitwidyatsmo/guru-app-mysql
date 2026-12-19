'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import { BookOpen, CheckCircle2, Eye, EyeOff, GraduationCap, Loader2, Lock, LogIn, User } from 'lucide-react';
import { neoSwal } from '@/lib/swal';

export default function LoginClient({ initialBranding = null }) {
	const router = useRouter();

	const [formData, setFormData] = useState({ username: '', password: '', rememberMe: false });
	const [logoSekolah, setLogoSekolah] = useState(initialBranding?.logo || null);
	const [namaSekolah, setNamaSekolah] = useState(initialBranding?.nama || null);

	useEffect(() => {
		let cancelled = false;

		// Simpan branding awal ke localStorage agar sinkron dengan client, atau muat fallback jika SSR kosong
		if (typeof window !== 'undefined') {
			if (initialBranding?.logo) {
				localStorage.setItem('school_logo', initialBranding.logo);
			}
			if (initialBranding?.nama) {
				localStorage.setItem('school_name', initialBranding.nama);
			}

			if (!initialBranding?.logo || !initialBranding?.nama) {
				const cachedLogo = localStorage.getItem('school_logo');
				const cachedName = localStorage.getItem('school_name');
				if (!initialBranding?.logo && cachedLogo) setLogoSekolah(cachedLogo);
				if (!initialBranding?.nama && cachedName) setNamaSekolah(cachedName);

				fetch('/api/settings?key=profil_sekolah')
					.then((res) => (res.ok ? res.json() : null))
					.then((data) => {
						if (cancelled) return;
						const val = data?.value;
						const fetchedLogo = val?.logo_kiri || val?.logo_kanan || null;
						const fetchedName = val?.nama_sekolah || null;
						if (fetchedLogo) {
							setLogoSekolah(fetchedLogo);
							localStorage.setItem('school_logo', fetchedLogo);
						}
						if (fetchedName) {
							setNamaSekolah(fetchedName);
							localStorage.setItem('school_name', fetchedName);
							document.title = fetchedName;
						}
					})
					.catch(() => {});
			}
		}

		const searchParams = new URLSearchParams(window.location.search);
		if (searchParams.get('expired') === '1') {
			// Bersihkan sisa sesi dari server secara paksa
			fetch('/api/logout', { method: 'POST' }).catch(() => {});
			neoSwal.fire({
				icon: 'info',
				title: 'Sesi Berakhir',
				text: 'Waktu sesi Anda telah habis. Silakan login kembali.',
			});
			// Hapus parameter dari URL agar tidak muncul terus saat refresh
			router.replace('/login');
		}

		return () => {
			cancelled = true;
		};
	}, [router, initialBranding]);

	const [loading, setLoading] = useState(false);
	const [showPswd, setShowPswd] = useState(false);

	const handleChange = (e) => {
		setFormData({ ...formData, [e.target.name]: e.target.value });
	};

	const handleSubmit = async (e) => {
		e.preventDefault();
		if (!formData.username || !formData.password) {
			neoSwal.fire('Login Gagal', 'Mohon isi username dan password.', 'warning');
			return;
		}

		setLoading(true);
		try {
			const res = await fetch('/api/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(formData),
			});

			const data = await res.json();

			if (res.ok) {
				const Toast = Swal.mixin({
					toast: true,
					position: 'top-end',
					showConfirmButton: false,
					timer: 2000,
					timerProgressBar: true,
				});

				Toast.fire({
					icon: 'success',
					title: `Selamat datang, ${data.user.nama_lengkap}!`,
				});

				// Simpan ke localStorage agar sinkronisasi client seketika tanpa jeda
				if (typeof window !== 'undefined') {
					localStorage.setItem('user_role', data.user.role);
					localStorage.setItem('user_name', data.user.nama_lengkap);
					window.dispatchEvent(new Event('guruapp:auth-changed'));
				}

				// Redirect ke Dashboard Home, Portal Admin, Kepsek, atau Bendahara berdasarkan Role
				if (data.user.role === 'Kepala Sekolah') {
					router.push('/kepsek');
				} else if (data.user.role === 'Bendahara') {
					router.push('/bendahara');
				} else if (data.user.role === 'Admin') {
					router.push('/admin');
				} else {
					router.push('/');
				}
			} else {
				neoSwal.fire('Gagal Masuk', data.error || 'Terjadi kesalahan.', 'error');
			}
		} catch (error) {
			neoSwal.fire('Error', 'Kesalahan server', 'error');
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className='min-h-[100dvh] bg-[#FFF5F0] flex flex-col justify-center items-center px-4 py-6 sm:px-6 sm:py-8 lg:px-8'>
			{/* Mobile: 1 Kartu Terpadu (Header Brand + Form) | Desktop: 3-Tile Neobrutalist Bento Grid */}
			<div className='w-full max-w-md md:max-w-4xl grid grid-cols-1 md:grid-cols-12 md:grid-rows-[1fr_auto] gap-0 md:gap-5 items-stretch border-[3px] border-[#0D0D0D] md:border-0 rounded-2xl md:rounded-none shadow-[6px_6px_0px_0px_#0D0D0D] md:shadow-none overflow-hidden md:overflow-visible bg-white md:bg-transparent'>
				{/* Bento Tile 1: Identitas & Logo Sekolah */}
				<section className='md:col-span-5 md:col-start-1 md:row-start-1 bg-[#F5C518] border-b-[3px] md:border-[3px] border-[#0D0D0D] md:rounded-2xl md:shadow-[6px_6px_0px_0px_#0D0D0D] p-4 sm:p-5 md:p-6 flex flex-row md:flex-col items-center md:items-start justify-start md:justify-between gap-3.5 md:gap-5'>
					<div className='shrink-0 md:w-full flex items-center md:items-start md:justify-between gap-3'>
						{logoSekolah ? (
							<div className='w-12 h-12 sm:w-14 sm:h-14 md:w-20 md:h-20 shrink-0 rounded-xl md:rounded-2xl bg-white border-2 md:border-[3px] border-[#0D0D0D] p-1.5 md:p-2.5 flex items-center justify-center shadow-[2px_2px_0px_0px_#0D0D0D] md:shadow-[4px_4px_0px_0px_#0D0D0D]'>
								{/* eslint-disable-next-line @next/next/no-img-element */}
								<img
									src={logoSekolah}
									alt={namaSekolah ? `Logo ${namaSekolah}` : 'Logo Sekolah'}
									className='w-full h-full object-contain'
								/>
							</div>
						) : (
							<div className='w-12 h-12 sm:w-14 sm:h-14 md:w-20 md:h-20 shrink-0 rounded-xl md:rounded-2xl bg-[#E8451A] border-2 md:border-[3px] border-[#0D0D0D] flex items-center justify-center text-white shadow-[2px_2px_0px_0px_#0D0D0D] md:shadow-[4px_4px_0px_0px_#0D0D0D]'>
								<BookOpen className='w-6 h-6 md:w-9 md:h-9' strokeWidth={2.5} />
							</div>
						)}

						<div className='hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border-2 border-[#0D0D0D] rounded-lg shadow-[2px_2px_0px_0px_#0D0D0D] shrink-0'>
							<GraduationCap className='w-3.5 h-3.5 text-[#0D0D0D]' strokeWidth={2.5} />
							<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#0D0D0D]'>
								Portal Akademik
							</span>
						</div>
					</div>

					<div className='min-w-0 flex-1 md:flex-none'>
						{namaSekolah && (
							<h1 className='text-sm sm:text-base md:text-xl font-black text-[#0D0D0D] uppercase tracking-tight leading-snug'>
								{namaSekolah}
							</h1>
						)}
						<p className='text-[11px] sm:text-xs md:text-sm font-bold text-[#0D0D0D]/85 mt-0.5 md:mt-1 leading-snug'>
							Sistem Manajemen Akademika Digital
						</p>
					</div>
				</section>

				{/* Bento Tile 2: Highlight Modul (Khusus Desktop agar Mobile Ringkas & Bebas Scroll) */}
				<aside className='hidden md:flex md:col-span-5 md:col-start-1 md:row-start-2 bg-[#00A693] border-[3px] border-[#0D0D0D] rounded-2xl shadow-[6px_6px_0px_0px_#0D0D0D] p-6 flex-col gap-3'>
					<div className='inline-flex items-center px-2.5 py-1 bg-[#F5C518] text-[#0D0D0D] border-2 border-[#0D0D0D] rounded-lg shadow-[2px_2px_0px_0px_#0D0D0D] w-fit'>
						<span className='text-[10px] font-black uppercase tracking-wider'>
							Ekosistem Terpadu
						</span>
					</div>

					<div className='flex flex-col gap-2'>
						{[
							'Presensi & Jurnal KBM',
							'Penilaian & E-Rapor',
							'Manajemen Kelas & Poin',
						].map((item) => (
							<div
								key={item}
								className='flex items-center gap-2.5 bg-white text-[#0D0D0D] border-2 border-[#0D0D0D] rounded-xl px-3.5 py-2 shadow-[2px_2px_0px_0px_#0D0D0D]'>
								<CheckCircle2 className='w-4 h-4 shrink-0 text-[#00A693]' strokeWidth={2.5} />
								<span className='text-[13px] font-extrabold leading-tight'>{item}</span>
							</div>
						))}
					</div>
				</aside>

				{/* Bento Tile 3: Form Login */}
				<main className='md:col-span-7 md:col-start-6 md:row-start-1 md:row-span-2 bg-white md:border-[3px] md:border-[#0D0D0D] md:rounded-2xl md:shadow-[8px_8px_0px_0px_#0D0D0D] p-5 sm:p-6 md:p-8 lg:p-10 flex flex-col justify-center'>
					<div className='mb-5 sm:mb-6'>
						<h2 className='text-xl sm:text-2xl font-black text-[#0D0D0D] tracking-tight'>
							Masuk ke Akun
						</h2>
						<p className='text-xs sm:text-sm font-medium text-gray-600 mt-1'>
							Masukkan username dan password Anda untuk melanjutkan.
						</p>
					</div>

					<form
						className='space-y-4 sm:space-y-5'
						onSubmit={handleSubmit}>
						<div>
							<label
								htmlFor='username'
								className='block text-xs font-extrabold text-[#0D0D0D] uppercase tracking-wider mb-1.5 sm:mb-2'>
								Username
							</label>
							<div className='relative'>
								<div className='absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#0D0D0D]'>
									<User className='h-5 w-5' strokeWidth={2.5} />
								</div>
								<input
									id='username'
									name='username'
									type='text'
									autoComplete='username'
									required
									value={formData.username}
									onChange={handleChange}
									className='neo-input neo-input-with-icon !py-2.5 sm:!py-3 text-base font-bold placeholder:text-gray-400 placeholder:font-medium'
									placeholder='Masukkan Username'
								/>
							</div>
						</div>

						<div>
							<label
								htmlFor='password'
								className='block text-xs font-extrabold text-[#0D0D0D] uppercase tracking-wider mb-1.5 sm:mb-2'>
								Password
							</label>
							<div className='relative'>
								<div className='absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#0D0D0D]'>
									<Lock className='h-5 w-5' strokeWidth={2.5} />
								</div>
								<input
									id='password'
									name='password'
									type={showPswd ? 'text' : 'password'}
									autoComplete='current-password'
									required
									value={formData.password}
									onChange={handleChange}
									className='neo-input neo-input-with-icon !py-2.5 sm:!py-3 !pr-12 text-base font-bold placeholder:text-gray-400 placeholder:font-medium'
									placeholder='••••••••'
								/>
								<button
									type='button'
									onClick={() => setShowPswd(!showPswd)}
									aria-label={showPswd ? 'Sembunyikan password' : 'Tampilkan password'}
									className='absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#0D0D0D] hover:text-[#E8451A] transition-colors cursor-pointer'>
									{showPswd ? (
										<EyeOff className='h-5 w-5' strokeWidth={2.5} />
									) : (
										<Eye className='h-5 w-5' strokeWidth={2.5} />
									)}
								</button>
							</div>
						</div>

						<div className='flex items-center justify-between pt-0.5'>
							<label
								htmlFor='rememberMe'
								className='inline-flex items-center gap-2.5 cursor-pointer select-none'>
								<input
									id='rememberMe'
									name='rememberMe'
									type='checkbox'
									checked={formData.rememberMe}
									onChange={(e) => setFormData({ ...formData, rememberMe: e.target.checked })}
									className='h-5 w-5 border-2 border-[#0D0D0D] rounded-md cursor-pointer accent-[#E8451A]'
								/>
								<span className='text-sm font-bold text-[#0D0D0D]'>Ingat Saya</span>
							</label>
						</div>

						<div className='pt-1'>
							<button
								type='submit'
								disabled={loading}
								className={`w-full flex items-center justify-center gap-2.5 py-3 sm:py-3.5 px-5 border-[2.5px] border-[#0D0D0D] rounded-xl shadow-[4px_4px_0px_0px_#0D0D0D] text-base font-black uppercase tracking-wide text-white bg-[#E8451A] hover:bg-[#d13a12] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[5px_5px_0px_0px_#0D0D0D] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all cursor-pointer ${
									loading ? 'opacity-80 cursor-not-allowed' : ''
								}`}>
								{loading ? (
									<>
										<Loader2 className='h-5 w-5 animate-spin' strokeWidth={2.5} />
										<span>Memuat...</span>
									</>
								) : (
									<>
										<LogIn className='h-5 w-5' strokeWidth={2.5} />
										<span>Masuk Dasbor</span>
									</>
								)}
							</button>
						</div>
					</form>
				</main>
			</div>

			{/* Footer Copyright */}
			<footer className='mt-5 md:mt-6 w-full flex justify-center items-center'>
				<div className='md:bg-white md:border-2 md:border-[#0D0D0D] md:rounded-xl md:px-5 md:py-2 md:shadow-[3px_3px_0px_0px_#0D0D0D] font-bold text-[#0D0D0D]/75 md:text-[#0D0D0D] text-[11px] sm:text-xs uppercase tracking-wide text-center'>
					Copyright &copy; {new Date().getFullYear()} GWA. All Rights Reserved.
				</div>
			</footer>
		</div>
	);
}
