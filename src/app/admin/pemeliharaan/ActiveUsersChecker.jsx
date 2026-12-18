'use client';

import { useState, useMemo } from 'react';

const STATUS_BADGE_MAP = {
	active_now: {
		dot: 'bg-emerald-500',
		badge: 'bg-emerald-100 text-emerald-950 border-emerald-700',
	},
	recent: {
		dot: 'bg-amber-500',
		badge: 'bg-amber-100 text-amber-950 border-amber-700',
	},
	today: {
		dot: 'bg-sky-500',
		badge: 'bg-sky-100 text-sky-950 border-sky-700',
	},
	logged_out: {
		dot: 'bg-gray-500',
		badge: 'bg-gray-100 text-gray-800 border-gray-500',
	},
	inactive: {
		dot: 'bg-stone-400',
		badge: 'bg-stone-100 text-stone-700 border-stone-400',
	},
	never: {
		dot: 'bg-zinc-300',
		badge: 'bg-zinc-100 text-zinc-600 border-zinc-300',
	},
};

function formatTimeWIB(isoString) {
	if (!isoString) return '-';
	const d = new Date(isoString);
	if (Number.isNaN(d.getTime())) return '-';
	return d.toLocaleString('id-ID', {
		timeZone: 'Asia/Jakarta',
		day: '2-digit',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
	});
}

export default function ActiveUsersChecker() {
	const [checking, setChecking] = useState(false);
	const [hasChecked, setHasChecked] = useState(false);
	const [errorMsg, setErrorMsg] = useState('');
	const [checkedAt, setCheckedAt] = useState(null);
	const [summary, setSummary] = useState(null);
	const [users, setUsers] = useState([]);
	const [statusFilter, setStatusFilter] = useState('all');
	const [searchQuery, setSearchQuery] = useState('');

	const handleCheckActiveUsers = async () => {
		setChecking(true);
		setErrorMsg('');

		try {
			const res = await fetch('/api/admin/active-users', { cache: 'no-store' });
			const data = await res.json();

			if (!res.ok) {
				setErrorMsg(data?.error || 'Gagal memuat aktivitas pengguna.');
				setHasChecked(true);
				return;
			}

			setUsers(Array.isArray(data.users) ? data.users : []);
			setSummary(data.summary || null);
			setCheckedAt(data.checkedAt || new Date().toISOString());
			setHasChecked(true);
		} catch {
			setErrorMsg('Kesalahan jaringan saat memeriksa aktivitas pengguna.');
			setHasChecked(true);
		} finally {
			setChecking(false);
		}
	};

	const filteredUsers = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return users.filter((u) => {
			if (statusFilter !== 'all' && u.status !== statusFilter) return false;
			if (!q) return true;
			return (
				String(u.nama_lengkap || '').toLowerCase().includes(q) ||
				String(u.username || '').toLowerCase().includes(q) ||
				String(u.role || '').toLowerCase().includes(q)
			);
		});
	}, [users, statusFilter, searchQuery]);

	const filterTabs = summary
		? [
				{ key: 'all', label: 'Semua', count: summary.total, pill: 'bg-white' },
				{ key: 'active_now', label: 'Aktif < 5 mnt', count: summary.active_now, pill: 'bg-emerald-200' },
				{ key: 'recent', label: '5-15 mnt lalu', count: summary.recent, pill: 'bg-amber-200' },
				{ key: 'today', label: 'Hari Ini', count: summary.today, pill: 'bg-sky-200' },
				{ key: 'logged_out', label: 'Sudah Logout', count: summary.logged_out, pill: 'bg-gray-200' },
		  ]
		: [];

	return (
		<div className='bg-white border-2 border-black rounded-3xl p-6 sm:p-8 shadow-[6px_6px_0px_0px_#0D0D0D] space-y-5'>
			<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-4'>
				<div>
					<div className='inline-flex items-center gap-2 px-3 py-1 bg-sky-200 border-2 border-black rounded-full text-[11px] font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] mb-2'>
						<span>👥</span>
						<span>Pengecekan On-Demand (Hemat Kuota)</span>
					</div>
					<h3 className='text-lg sm:text-xl font-black text-gray-900'>
						Cek Aktivitas Pengguna Sebelum Mengunci Website
					</h3>
					<p className='text-xs sm:text-sm text-gray-600 font-medium mt-1'>
						Data hanya diambil saat Anda menekan tombol cek (tanpa auto-refresh). Pelacakan pasif diperbarui setiap jeda 2 menit saat pengguna aktif.
					</p>
				</div>

				<button
					type='button'
					disabled={checking}
					onClick={handleCheckActiveUsers}
					className='shrink-0 px-5 py-3 bg-sky-300 hover:bg-sky-400 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none text-black font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_#0D0D0D] transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2'
				>
					<svg
						className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`}
						fill='none'
						stroke='currentColor'
						viewBox='0 0 24 24'
						strokeWidth='2.5'
					>
						<path
							strokeLinecap='round'
							strokeLinejoin='round'
							d='M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15'
						/>
					</svg>
					<span>
						{checking
							? 'Memeriksa...'
							: hasChecked
							? 'Muat Ulang Status'
							: 'Cek User Aktif Sekarang'}
					</span>
				</button>
			</div>

			{!hasChecked && !errorMsg && (
				<div className='p-4 bg-gray-50 border-2 border-dashed border-gray-400 rounded-2xl text-xs sm:text-sm text-gray-600 font-medium'>
					Belum ada pengecekan dilakukan pada sesi ini. Klik <strong>Cek User Aktif Sekarang</strong> untuk melihat siapa saja yang baru berinteraksi sebelum Anda mengaktifkan Mode Pemeliharaan.
				</div>
			)}

			{errorMsg && (
				<div className='p-4 bg-rose-50 border-2 border-black rounded-2xl text-xs sm:text-sm text-rose-900 font-bold'>
					⚠️ {errorMsg}
				</div>
			)}

			{hasChecked && !errorMsg && summary && (
				<div className='space-y-4'>
					<div className='flex flex-col md:flex-row md:items-center justify-between gap-3'>
						<div className='flex flex-wrap items-center gap-2'>
							{filterTabs.map((tab) => (
								<button
									key={tab.key}
									type='button'
									onClick={() => setStatusFilter(tab.key)}
									className={`px-3 py-1.5 rounded-xl border-2 border-black text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
										statusFilter === tab.key
											? `${tab.pill} shadow-[2px_2px_0px_0px_#0D0D0D]`
											: 'bg-white hover:bg-gray-50 text-gray-700'
									}`}
								>
									<span>{tab.label}</span>
									<span className='px-1.5 py-0.5 bg-white/80 border border-black rounded-md text-[10px]'>
										{tab.count}
									</span>
								</button>
							))}
						</div>

						{checkedAt && (
							<span className='text-[11px] font-bold text-gray-500'>
								Terakhir dicek: {formatTimeWIB(checkedAt)} WIB
							</span>
						)}
					</div>

					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<input
							type='text'
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							placeholder='Cari nama, username, atau role...'
							className='w-full sm:w-80 px-4 py-2 bg-gray-50 border-2 border-black rounded-xl font-medium text-xs sm:text-sm focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-sky-400'
						/>
						<span className='text-xs font-bold text-gray-600'>
							Menampilkan {filteredUsers.length} dari {users.length} pengguna
						</span>
					</div>

					<div className='border-2 border-black rounded-2xl overflow-hidden'>
						<div className='max-h-96 overflow-y-auto overflow-x-auto'>
							<table className='w-full text-left border-collapse text-xs sm:text-sm'>
								<thead className='bg-gray-100 border-b-2 border-black sticky top-0 z-10'>
									<tr>
										<th className='px-4 py-3 font-black uppercase text-[11px] text-gray-800'>Pengguna</th>
										<th className='px-4 py-3 font-black uppercase text-[11px] text-gray-800'>Role</th>
										<th className='px-4 py-3 font-black uppercase text-[11px] text-gray-800'>Status</th>
										<th className='px-4 py-3 font-black uppercase text-[11px] text-gray-800'>Aktivitas Terakhir</th>
									</tr>
								</thead>
								<tbody className='divide-y divide-gray-200 bg-white'>
									{filteredUsers.length === 0 ? (
										<tr>
											<td colSpan={4} className='px-4 py-6 text-center text-gray-500 font-bold'>
												Tidak ada pengguna yang sesuai dengan filter ini.
											</td>
										</tr>
									) : (
										filteredUsers.map((u) => {
											const style = STATUS_BADGE_MAP[u.status] || STATUS_BADGE_MAP.never;
											return (
												<tr key={u.id_user} className='hover:bg-gray-50'>
													<td className='px-4 py-2.5'>
														<p className='font-black text-gray-900'>{u.nama_lengkap}</p>
														<p className='text-[11px] font-bold text-gray-500'>@{u.username}</p>
													</td>
													<td className='px-4 py-2.5'>
														<span className='inline-block px-2 py-0.5 bg-yellow-100 border border-black rounded-md text-[11px] font-black text-gray-900'>
															{u.role}
														</span>
													</td>
													<td className='px-4 py-2.5'>
														<span
															className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-black ${style.badge}`}
														>
															<span className={`w-2 h-2 rounded-full ${style.dot}`} />
															{u.label}
														</span>
													</td>
													<td className='px-4 py-2.5'>
														<p className='font-bold text-gray-900'>{u.relativeTime}</p>
														{u.lastActivityAt && (
															<p className='text-[11px] font-medium text-gray-500'>
																{formatTimeWIB(u.lastActivityAt)} WIB
															</p>
														)}
													</td>
												</tr>
											);
										})
									)}
								</tbody>
							</table>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
