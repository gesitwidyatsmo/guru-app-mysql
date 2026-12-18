'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
	BookOpen,
	ClipboardCheck,
	FileSpreadsheet,
	Home,
	User,
} from 'lucide-react';

const HIDDEN_PREFIXES = [
	'/login',
	'/offline',
	'/pemeliharaan',
	'/game',
	'/typing',
	'/admin',
	'/kepsek',
	'/bendahara',
	'/erapor',
	'/kesiswaan',
	'/kurikulum',
];

const NAV_ITEMS = [
	{ label: 'Home', path: '/', icon: Home },
	{ label: 'Jurnal', path: '/jurnal', icon: BookOpen },
	{ label: 'Absensi', path: '/absensi', icon: ClipboardCheck },
	{ label: 'Penilaian', path: '/penilaian', icon: FileSpreadsheet },
	{ label: 'Profil', path: '/profil', icon: User },
];

export default function BottomNavigation() {
	const pathname = usePathname();

	if (
		!pathname ||
		HIDDEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
	) {
		return null;
	}

	return (
		<>
			{/* Spacer untuk mencegah konten paling bawah tertutup Bottom Navigation di mobile */}
			<div className='h-20 md:hidden print:hidden' aria-hidden='true' />

			<nav
				aria-label='Navigasi Utama Mobile'
				className='md:hidden print:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t-[3px] border-[#18181B] pb-[env(safe-area-inset-bottom,0px)]'>
				<div className='grid grid-cols-5 items-center h-16 px-1.5 gap-1'>
					{NAV_ITEMS.map((item) => {
						const Icon = item.icon;
						const isActive =
							item.path === '/'
								? pathname === '/'
								: pathname === item.path || pathname.startsWith(`${item.path}/`);

						return (
							<Link
								key={item.path}
								href={item.path}
								className={`flex flex-col items-center justify-center min-h-[48px] px-1 py-1 rounded-xl border-2 transition-all select-none ${
									isActive
										? 'bg-[#F2CC8F] text-[#18181B] border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] -translate-y-0.5'
										: 'bg-transparent text-[#18181B]/70 border-transparent hover:text-[#18181B] hover:bg-[#F6F4EF]'
								}`}>
								<Icon className='w-5 h-5 mb-0.5 shrink-0' strokeWidth={isActive ? 2.75 : 2.25} />
								<span className={`text-[10px] leading-none tracking-tight ${isActive ? 'font-black' : 'font-bold'}`}>
									{item.label}
								</span>
							</Link>
						);
					})}
				</div>
			</nav>
		</>
	);
}
