'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
	Calendar,
	Clock,
	FileText,
	Search,
	X,
	CheckCircle2,
	AlertTriangle,
	Info,
} from 'lucide-react';
import { normStatus } from '@/lib/absensiUtils';

const STATUS_FILTERS = [
	{ id: 'all', label: 'Semua' },
	{ id: 'hadir', label: 'Hadir' },
	{ id: 'sakit', label: 'Sakit' },
	{ id: 'izin', label: 'Izin' },
	{ id: 'alfa', label: 'Alfa / Bolos' },
	{ id: 'belum', label: 'Belum Tercatat' },
];

export default function PresensiTab({ kelas, stats, siswaMapelBreakdown = [] }) {
	const absensiToday = stats?.absensiHariIni || {};
	const [statusFilter, setStatusFilter] = useState('all');
	const [searchQuery, setSearchQuery] = useState('');

	const counts = useMemo(() => {
		let hadir = 0;
		let sakit = 0;
		let izin = 0;
		let alfa = 0;
		let bolosParsial = 0;
		let belum = 0;

		siswaMapelBreakdown.forEach((item) => {
			const st = normStatus(item.recommendedStatus);
			if (st === 'hadir') hadir++;
			else if (st === 'sakit') sakit++;
			else if (st === 'izin') izin++;
			else if (st === 'alfa') alfa++;
			else belum++;

			if (item.isBolosParsial) bolosParsial++;
		});

		return {
			all: siswaMapelBreakdown.length,
			hadir,
			sakit,
			izin,
			alfa,
			bolosParsial,
			belum,
		};
	}, [siswaMapelBreakdown]);

	const filteredBreakdown = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return siswaMapelBreakdown.filter((item) => {
			const st = normStatus(item.recommendedStatus);
			if (statusFilter === 'hadir' && st !== 'hadir') return false;
			if (statusFilter === 'sakit' && st !== 'sakit') return false;
			if (statusFilter === 'izin' && st !== 'izin') return false;
			if (statusFilter === 'alfa' && st !== 'alfa' && !item.isBolosParsial) return false;
			if (statusFilter === 'belum' && st !== 'belum ada data' && st !== '') return false;

			if (q) {
				const namaMatch = (item.nama_lengkap || '').toLowerCase().includes(q);
				const nisMatch = (item.nis || '').toLowerCase().includes(q);
				if (!namaMatch && !nisMatch) return false;
			}
			return true;
		});
	}, [siswaMapelBreakdown, statusFilter, searchQuery]);

	const getStatusBadgeClass = (statusText) => {
		const st = normStatus(statusText);
		if (st === 'hadir') return 'bg-[#52B788]/30 text-[#18181B] border-[#18181B]';
		if (st === 'sakit') return 'bg-[#F2CC8F] text-[#18181B] border-[#18181B]';
		if (st === 'izin') return 'bg-[#6C91BF]/35 text-[#18181B] border-[#18181B]';
		if (st === 'alfa') return 'bg-[#E07A5F] text-[#18181B] border-[#18181B]';
		return 'bg-[#EDEAE2] text-[#18181B]/75 border-[#18181B]/50';
	};

	const sessionsToday = absensiToday.sesiMapelToday || [];

	return (
		<div className='space-y-5'>
			{/* HEADER PANEL & EXPORT LINKS */}
			<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] p-5 space-y-4'>
				<div className='flex flex-col md:flex-row md:items-center justify-between gap-4'>
					<div>
						<div className='flex flex-wrap items-center gap-2 mb-1.5'>
							<span className='inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-[#18181B] bg-[#52B788]/30 text-[#18181B] text-[11px] font-black'>
								<CheckCircle2 className='w-3.5 h-3.5' />
								Terakumulasi Otomatis dari KBM Mapel
							</span>
							{absensiToday.tanggal && (
								<span className='text-xs font-mono font-bold text-[#18181B]/70'>
									{absensiToday.tanggal}
								</span>
							)}
						</div>
						<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight'>
							Monitoring Presensi KBM Hari Ini
						</h2>
						<p className='text-xs font-medium text-[#18181B]/70 mt-0.5'>
							Minimal 1 JP tercatat hadir oleh guru mapel dihitung Hadir hari ini.
						</p>
					</div>

					<div className='flex flex-wrap items-center gap-2 shrink-0'>
						<Link
							href={`/kelas/${kelas.id}/laporan-absensi`}
							className='inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#EDEAE2] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B] text-xs font-black text-[#18181B] transition-colors'>
							<FileText className='w-4 h-4' />
							<span>Rekap Bulanan</span>
						</Link>
						<Link
							href={`/kelas/${kelas.id}/riwayat-absensi`}
							className='inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F2CC8F] hover:bg-[#eab86c] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B] text-xs font-black text-[#18181B] transition-colors'>
							<Calendar className='w-4 h-4' />
							<span>Kalender Kehadiran</span>
						</Link>
					</div>
				</div>

				{/* NOTIFIKASI JUMAT */}
				{absensiToday.isJumat && (
					<div className='p-3.5 bg-[#F2CC8F]/35 border-2 border-[#18181B] rounded-xl flex items-start gap-3'>
						<Info className='w-5 h-5 text-[#18181B] shrink-0 mt-0.5' />
						<div>
							<p className='text-xs sm:text-sm font-black text-[#18181B]'>
								Hari Jumat: Libur Mingguan Sekolah
							</p>
							<p className='text-xs font-medium text-[#18181B]/75 mt-0.5'>
								Sesuai kalender akademik, tidak ada jadwal KBM reguler pada hari Jumat.
							</p>
						</div>
					</div>
				)}

				{/* SESI MAPEL YANG MASUK */}
				{sessionsToday.length > 0 ? (
					<div className='p-3.5 bg-[#F6F4EF] border-2 border-[#18181B] rounded-xl space-y-2'>
						<div className='flex items-center gap-1.5 text-xs font-black text-[#18181B]'>
							<Clock className='w-3.5 h-3.5' />
							<span>Sesi Mapel Terlaksana ({sessionsToday.length} Sesi)</span>
						</div>
						<div className='flex flex-wrap gap-1.5'>
							{sessionsToday.map((sesi, idx) => (
								<span
									key={idx}
									className='px-2.5 py-1 bg-white border border-[#18181B] rounded-lg text-xs font-semibold text-[#18181B]'>
									<span className='font-black font-mono'>Jam {sesi.jam_ke}</span> · {sesi.mapel}{' '}
									<span className='text-[#18181B]/60'>({sesi.guru})</span>
								</span>
							))}
						</div>
					</div>
				) : !absensiToday.isJumat ? (
					<div className='p-3.5 bg-[#EDEAE2]/60 border-2 border-dashed border-[#18181B]/40 rounded-xl text-xs font-bold text-[#18181B]/75'>
						Belum ada guru mata pelajaran yang menginput absensi KBM hari ini.
					</div>
				) : null}
			</div>

			{/* INTERACTIVE FILTER CARDS */}
			<div className='grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5'>
				{STATUS_FILTERS.filter((f) => f.id !== 'belum' || counts.belum > 0).map((f) => {
					const active = statusFilter === f.id;
					const val =
						f.id === 'alfa' ? counts.alfa + (counts.bolosParsial > 0 && counts.alfa === 0 ? 0 : 0) : counts[f.id];
					const displayCount = f.id === 'alfa' ? counts.alfa : val;
					const extraBolos = f.id === 'alfa' && counts.bolosParsial > 0 ? ` (${counts.bolosParsial} parsial)` : '';

					return (
						<button
							key={f.id}
							type='button'
							onClick={() => setStatusFilter(f.id)}
							className={`p-3 rounded-xl border-2 border-[#18181B] text-left transition-all cursor-pointer ${
								active
									? 'bg-[#18181B] text-white shadow-[3px_3px_0_#F2CC8F]'
									: 'bg-white text-[#18181B] hover:bg-[#EDEAE2] shadow-[2px_2px_0_#18181B]'
							}`}>
							<div
								className={`text-[11px] font-extrabold uppercase tracking-wider ${
									active ? 'text-white/80' : 'text-[#18181B]/65'
								}`}>
								{f.label}
							</div>
							<div className='flex items-baseline gap-1.5 mt-1'>
								<span className='text-2xl font-black font-mono'>{displayCount}</span>
								{extraBolos && (
									<span
										className={`text-[10px] font-bold ${
											active ? 'text-[#F2CC8F]' : 'text-[#B44A2D]'
										}`}>
										{extraBolos}
									</span>
								)}
							</div>
						</button>
					);
				})}
			</div>

			{/* TOOLBAR PENCARIAN + DAFTAR KEHADIRAN */}
			<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] overflow-hidden'>
				<div className='p-4 border-b-2 border-[#18181B] bg-[#F6F4EF] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
					<div>
						<h3 className='text-sm font-black text-[#18181B]'>
							Daftar Kehadiran Siswa ({filteredBreakdown.length} dari {siswaMapelBreakdown.length})
						</h3>
					</div>
					<div className='flex items-center gap-2 w-full sm:w-auto'>
						<div className='relative flex-1 sm:w-64'>
							<Search className='w-4 h-4 text-[#18181B]/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none' />
							<input
								type='text'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								placeholder='Cari nama atau NIS...'
								className='neo-input !py-2 !pl-9 !pr-8 text-xs sm:text-sm font-bold'
							/>
							{searchQuery && (
								<button
									type='button'
									onClick={() => setSearchQuery('')}
									aria-label='Hapus pencarian'
									className='absolute right-2.5 top-1/2 -translate-y-1/2 text-[#18181B]/60 hover:text-[#18181B] cursor-pointer'>
									<X className='w-4 h-4' />
								</button>
							)}
						</div>
						{statusFilter !== 'all' && (
							<button
								type='button'
								onClick={() => setStatusFilter('all')}
								className='px-3 py-2 rounded-xl bg-white hover:bg-[#EDEAE2] border-2 border-[#18181B] text-xs font-bold text-[#18181B] shrink-0 cursor-pointer'>
								Reset
							</button>
						)}
					</div>
				</div>

				{filteredBreakdown.length === 0 ? (
					<div className='p-8 text-center text-xs sm:text-sm font-bold text-[#18181B]/60'>
						Tidak ada siswa yang sesuai dengan filter atau pencarian saat ini.
					</div>
				) : (
					<>
						{/* DESKTOP TABLE */}
						<div className='hidden md:block overflow-x-auto'>
							<table className='w-full text-left border-collapse text-xs sm:text-sm'>
								<thead className='bg-[#EDEAE2] border-b-2 border-[#18181B] text-[11px] font-black uppercase tracking-wider text-[#18181B]'>
									<tr>
										<th className='py-3 px-4 w-12 text-center'>No</th>
										<th className='py-3 px-4'>Siswa</th>
										<th className='py-3 px-4'>Rincian Sesi Mapel</th>
										<th className='py-3 px-4 text-center w-28'>Jam Hadir</th>
										<th className='py-3 px-4 text-center w-40'>Status Harian</th>
									</tr>
								</thead>
								<tbody className='divide-y divide-[#18181B]/10 bg-white'>
									{filteredBreakdown.map((item, idx) => {
										const currentStatus = item.recommendedStatus || 'Belum Ada Data';
										return (
											<tr key={item.siswa_id} className='hover:bg-[#F6F4EF]/70 transition-colors'>
												<td className='py-3 px-4 text-center font-mono font-bold text-[#18181B]/70'>
													{idx + 1}
												</td>
												<td className='py-3 px-4'>
													<Link
														href={`/siswa/${item.siswa_id}`}
														className='font-black text-[#18181B] hover:underline'>
														{item.nama_lengkap}
													</Link>
													<div className='text-[11px] font-mono text-[#18181B]/60'>
														{item.nis || '-'}
													</div>
												</td>
												<td className='py-3 px-4'>
													{item.sessions && item.sessions.length > 0 ? (
														<div className='flex flex-wrap gap-1.5'>
															{item.sessions.map((sesi, sIdx) => {
																const st = normStatus(sesi.status);
																return (
																	<span
																		key={sIdx}
																		title={`${sesi.mapel} (${sesi.guru})`}
																		className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
																			st === 'alfa'
																				? 'bg-[#E07A5F] text-[#18181B] border-[#18181B] font-black'
																				: st === 'hadir'
																				? 'bg-[#52B788]/25 text-[#18181B] border-[#18181B]/40'
																				: 'bg-[#F2CC8F]/70 text-[#18181B] border-[#18181B]/40'
																		}`}>
																		Jam {sesi.jam_ke}: {sesi.status}
																	</span>
																);
															})}
														</div>
													) : (
														<span className='text-xs italic text-[#18181B]/45'>
															Belum ada sesi tercatat
														</span>
													)}
												</td>
												<td className='py-3 px-4 text-center'>
													<span className='inline-block px-2 py-0.5 rounded-md bg-[#F6F4EF] border border-[#18181B]/40 font-mono text-xs font-black text-[#18181B]'>
														{item.totalJpHadir || 0}/{item.totalRecorded || 0} JP
													</span>
												</td>
												<td className='py-3 px-4 text-center'>
													<span
														className={`inline-block px-2.5 py-1 rounded-lg text-xs font-black border ${getStatusBadgeClass(
															currentStatus
														)}`}>
														{currentStatus}
													</span>
													{item.isBolosParsial && (
														<div className='inline-flex items-center gap-1 text-[11px] font-black text-[#B44A2D] mt-1'>
															<AlertTriangle className='w-3 h-3' />
															<span>Bolos {item.totalJpAlfa || 0} JP</span>
														</div>
													)}
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>

						{/* MOBILE CARD LIST (Bebas horizontal scroll) */}
						<div className='md:hidden divide-y divide-[#18181B]/15'>
							{filteredBreakdown.map((item, idx) => {
								const currentStatus = item.recommendedStatus || 'Belum Ada Data';
								return (
									<div key={item.siswa_id} className='p-4 space-y-2.5'>
										<div className='flex items-start justify-between gap-2'>
											<div className='min-w-0'>
												<Link
													href={`/siswa/${item.siswa_id}`}
													className='font-black text-sm text-[#18181B] hover:underline block truncate'>
													{idx + 1}. {item.nama_lengkap}
												</Link>
												<span className='text-[11px] font-mono text-[#18181B]/60'>
													NIS {item.nis || '-'} · {item.totalJpHadir || 0}/{item.totalRecorded || 0} JP
												</span>
											</div>
											<div className='text-right shrink-0'>
												<span
													className={`inline-block px-2.5 py-0.5 rounded-lg text-[11px] font-black border ${getStatusBadgeClass(
														currentStatus
													)}`}>
													{currentStatus}
												</span>
												{item.isBolosParsial && (
													<div className='text-[10px] font-black text-[#B44A2D] mt-0.5'>
														Bolos {item.totalJpAlfa || 0} JP
													</div>
												)}
											</div>
										</div>

										{item.sessions && item.sessions.length > 0 ? (
											<div className='flex flex-wrap gap-1.5'>
												{item.sessions.map((sesi, sIdx) => {
													const st = normStatus(sesi.status);
													return (
														<span
															key={sIdx}
															className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
																st === 'alfa'
																	? 'bg-[#E07A5F] text-[#18181B] border-[#18181B] font-black'
																	: st === 'hadir'
																	? 'bg-[#52B788]/25 text-[#18181B] border-[#18181B]/40'
																	: 'bg-[#F2CC8F]/70 text-[#18181B] border-[#18181B]/40'
															}`}>
															J{sesi.jam_ke} {sesi.mapel}: {sesi.status}
														</span>
													);
												})}
											</div>
										) : (
											<p className='text-[11px] italic text-[#18181B]/45'>
												Belum ada sesi tercatat
											</p>
										)}
									</div>
								);
							})}
						</div>
					</>
				)}
			</div>
		</div>
	);
}
