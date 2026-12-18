'use client';

import Link from 'next/link';
import { ChevronLeft, Construction, Wallet, FileText, Clock, ShieldCheck } from 'lucide-react';

const PLANNED_FEATURES = [
	{
		title: 'Rincian Honor & JTM',
		desc: 'Ringkasan jam tatap muka (JTM), tunjangan wali kelas, dan tunjangan kehadiran per periode.',
		icon: Clock,
		bg: 'bg-[#FFF5F0]',
	},
	{
		title: 'Slip Bisyaroh Digital',
		desc: 'Akses dan cetak slip bisaroh resmi setelah diverifikasi Bendahara & disetujui Kepala Sekolah.',
		icon: FileText,
		bg: 'bg-[#FEF08A]',
	},
	{
		title: 'Riwayat & Transparansi',
		desc: 'Arsip penerimaan bisaroh tiap bulan tersimpan rapi dan hanya dapat dilihat oleh masing-masing guru.',
		icon: ShieldCheck,
		bg: 'bg-[#CCFBF1]',
	},
];

export default function BisyarohPage() {
	return (
		<div className='min-h-screen bg-[#FFF5F0] p-4 sm:p-8 md:p-12 flex flex-col items-center font-sans pb-24'>
			{/* Top Bar Navigasi */}
			<div className='w-full max-w-4xl flex items-center justify-between gap-4 mb-8 sm:mb-10'>
				<Link
					href='/'
					aria-label='Kembali ke Beranda'
					className='p-3 sm:p-4 bg-white border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all inline-flex items-center justify-center text-[#0D0D0D]'>
					<ChevronLeft className='w-6 h-6 sm:w-7 sm:h-7' strokeWidth={3} />
				</Link>

				<div className='flex items-center gap-3'>
					<div className='bg-[#2F80ED] text-white px-4 py-2.5 sm:px-5 sm:py-3 border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center gap-2.5'>
						<Wallet className='w-5 h-5 sm:w-6 sm:h-6' strokeWidth={2.5} />
						<h1 className='text-lg sm:text-2xl font-black uppercase tracking-wider'>
							Gaji / Bisyaroh
						</h1>
					</div>
				</div>
			</div>

			{/* Banner Utama: Dalam Pengembangan */}
			<div className='w-full max-w-4xl mb-8'>
				<div className='bg-[#F5C518] border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D] relative overflow-hidden p-6 sm:p-8'>
					<div className='absolute top-0 left-0 right-0 h-3 bg-[repeating-linear-gradient(45deg,#0D0D0D,#0D0D0D_12px,#F5C518_12px,#F5C518_24px)] border-b-[3px] border-[#0D0D0D]' />

					<div className='flex flex-col sm:flex-row items-center sm:items-start gap-6 py-3'>
						<div className='w-16 h-16 sm:w-20 sm:h-20 bg-white border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] flex items-center justify-center shrink-0 -rotate-3'>
							<Construction className='w-10 h-10 sm:w-12 sm:h-12 text-[#E8451A]' strokeWidth={2.75} />
						</div>

						<div className='flex-1 text-center sm:text-left space-y-2.5'>
							<span className='inline-block bg-[#0D0D0D] text-[#F5C518] px-3 py-1 font-black uppercase text-xs tracking-widest'>
								Status: Masih Dalam Pengembangan
							</span>
							<h2 className='text-2xl sm:text-3xl font-black text-[#0D0D0D] uppercase tracking-tight'>
								Menu Gaji / Bisyaroh Segera Hadir
							</h2>
							<p className='text-sm sm:text-base font-bold text-[#0D0D0D] leading-relaxed'>
								Halaman ini saat ini masih dalam tahap pengembangan. Nantinya Anda dapat memantau rincian
								bisyaroh pribadi, riwayat penerimaan, serta mengunduh slip resmi langsung dari akun guru Anda.
							</p>
						</div>
					</div>

					<div className='absolute bottom-0 left-0 right-0 h-3 bg-[repeating-linear-gradient(45deg,#0D0D0D,#0D0D0D_12px,#F5C518_12px,#F5C518_24px)] border-t-[3px] border-[#0D0D0D]' />
				</div>
			</div>

			{/* Pratinjau Fitur yang Akan Datang */}
			<div className='w-full max-w-4xl grid grid-cols-1 md:grid-cols-3 gap-5 mb-8'>
				{PLANNED_FEATURES.map((feat) => {
					const Icon = feat.icon;
					return (
						<div
							key={feat.title}
							className={`${feat.bg} border-[3px] border-[#0D0D0D] shadow-[5px_5px_0px_0px_#0D0D0D] p-5 flex flex-col gap-3`}>
							<div className='w-11 h-11 bg-white border-[3px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] flex items-center justify-center'>
								<Icon className='w-6 h-6 text-[#0D0D0D]' strokeWidth={2.5} />
							</div>
							<h3 className='text-base font-black uppercase tracking-tight text-[#0D0D0D]'>
								{feat.title}
							</h3>
							<p className='text-xs sm:text-sm font-bold text-gray-800 leading-relaxed'>
								{feat.desc}
							</p>
						</div>
					);
				})}
			</div>

			{/* Tombol Kembali */}
			<div className='w-full max-w-4xl flex justify-center sm:justify-start'>
				<Link
					href='/'
					className='px-6 py-3 bg-[#0D0D0D] text-white border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#2F80ED] hover:-translate-y-0.5 active:translate-y-0.5 transition-all font-black text-xs sm:text-sm uppercase tracking-wider inline-flex items-center gap-2'>
					<ChevronLeft className='w-4 h-4' strokeWidth={3} />
					<span>Kembali ke Dashboard Guru</span>
				</Link>
			</div>
		</div>
	);
}
