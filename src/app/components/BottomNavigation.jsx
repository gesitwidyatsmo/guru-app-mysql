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
	{ label: 'Absen', path: '/absensi', icon: ClipboardCheck },
	{ label: 'Jurnal', path: '/jurnal', icon: BookOpen },
	{ label: 'Nilai', path: '/penilaian', icon: FileSpreadsheet },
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
			{/* Spacer untuk mencegah konten paling bawah tertutup kapsul navigasi di mobile */}
			<div className='h-24 md:hidden print:hidden' aria-hidden='true' />

			<nav
				aria-label='Navigasi Utama Mobile'
				className='md:hidden print:hidden fixed inset-x-3 z-40 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pointer-events-none'>
				<div className='mx-auto max-w-md bg-white/55 backdrop-blur-xl backdrop-saturate-150 border border-white/75 ring-1 ring-[#18181B]/15 rounded-2xl shadow-[0_10px_30px_-5px_rgba(24,24,27,0.18),inset_0_1px_1px_rgba(255,255,255,0.9)] p-1.5 pointer-events-auto'>
					<div className='grid grid-cols-5 items-center gap-1'>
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
									aria-current={isActive ? 'page' : undefined}
									className={`flex flex-col items-center justify-center min-h-[48px] px-1 py-1.5 rounded-xl transition-all duration-200 select-none ${
										isActive
											? 'bg-[#18181B]/90 backdrop-blur-md text-[#F2CC8F] shadow-[0_4px_12px_rgba(24,24,27,0.22),inset_0_1px_0_rgba(255,255,255,0.18)]'
											: 'bg-transparent text-[#18181B]/80 hover:text-[#18181B] hover:bg-white/50 active:scale-95'
									}`}>
									<Icon
										className='w-[18px] h-[18px] mb-1 shrink-0'
										strokeWidth={isActive ? 2.5 : 2.15}
									/>
									<span className={`text-[10px] leading-none tracking-tight ${isActive ? 'font-black' : 'font-bold'}`}>
										{item.label}
									</span>
								</Link>
							);
						})}
					</div>
				</div>
			</nav>
		</>
	);
}
