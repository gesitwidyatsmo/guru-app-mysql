'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
	Users,
	FileText,
	Search,
	X,
	ExternalLink,
	ArrowUpDown,
	Table2,
	Printer,
	CalendarX2,
	Award,
	BookOpenCheck,
} from 'lucide-react';

export default function AkademikTab({ kelas, stats, subTab, onChangeSubTab, siswaList = [] }) {
	const [searchSiswa, setSearchSiswa] = useState('');
	const [genderFilter, setGenderFilter] = useState('all'); // 'all' | 'L' | 'P'

	const filteredSiswa = useMemo(() => {
		const q = searchSiswa.trim().toLowerCase();
		return (siswaList || []).filter((s) => {
			if (genderFilter === 'L' && s.jenis_kelamin !== 'Laki-laki') return false;
			if (genderFilter === 'P' && s.jenis_kelamin !== 'Perempuan') return false;
			if (q) {
				const namaMatch = (s.nama_lengkap || '').toLowerCase().includes(q);
				const nisMatch = (s.nis || '').toLowerCase().includes(q);
				if (!namaMatch && !nisMatch) return false;
			}
			return true;
		});
	}, [siswaList, genderFilter, searchSiswa]);

	const eraporTools = [
		{
			title: 'Matriks Leger Nilai',
			desc: 'Rekapitulasi nilai kuantitatif seluruh mata pelajaran dan peringkat siswa.',
			href: '/erapor/rekap-leger',
			icon: Table2,
			accent: 'bg-[#F2CC8F]',
		},
		{
			title: 'Rekap Ketidakhadiran',
			desc: 'Tarik otomatis data Sakit, Izin, dan Alfa untuk isian rapor semester.',
			href: '/erapor/ketidakhadiran',
			icon: CalendarX2,
			accent: 'bg-[#52B788]/40',
		},
		{
			title: 'Catatan Ekstrakurikuler',
			desc: 'Input predikat dan deskripsi kegiatan ekstrakurikuler tiap santri.',
			href: '/erapor/ekstrakurikuler',
			icon: Award,
			accent: 'bg-[#6C91BF]/35',
		},
		{
			title: 'Cetak Rapor Siswa',
			desc: 'Cetak lembar rapor Kurikulum Merdeka per siswa atau satu rombel.',
			href: '/erapor/cetak',
			icon: Printer,
			accent: 'bg-[#E07A5F]/35',
		},
	];

	return (
		<div className='space-y-5'>
			{/* SEGMENTED SWITCHER (Hanya untuk sub-tab internal) */}
			<div className='inline-flex flex-wrap items-center gap-1.5 bg-[#EDEAE2] p-1.5 rounded-2xl border-2 border-[#18181B] w-full sm:w-auto'>
				<button
					type='button'
					onClick={() => onChangeSubTab('siswa')}
					className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl font-black text-xs sm:text-sm transition-all flex-1 sm:flex-initial cursor-pointer ${
						subTab === 'siswa'
							? 'bg-white text-[#18181B] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B]'
							: 'text-[#18181B]/70 hover:text-[#18181B]'
					}`}>
					<Users className='w-4 h-4' />
					<span>Buku Induk ({stats?.totalSiswa || 0})</span>
				</button>
				<button
					type='button'
					onClick={() => onChangeSubTab('leger')}
					className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl font-black text-xs sm:text-sm transition-all flex-1 sm:flex-initial cursor-pointer ${
						subTab === 'leger'
							? 'bg-white text-[#18181B] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B]'
							: 'text-[#18181B]/70 hover:text-[#18181B]'
					}`}>
					<FileText className='w-4 h-4' />
					<span>Leger & E-Rapor</span>
				</button>
			</div>

			{/* SUB-TAB 1: BUKU INDUK SISWA */}
			{subTab === 'siswa' && (
				<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] overflow-hidden'>
					<div className='p-5 border-b-2 border-[#18181B] flex flex-col lg:flex-row lg:items-center justify-between gap-4'>
						<div>
							<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight'>
								Daftar Siswa Rombel {kelas.nama_kelas}
							</h2>
							<p className='text-xs font-medium text-[#18181B]/70 mt-0.5'>
								Menampilkan {filteredSiswa.length} dari {siswaList.length} siswa aktif terdaftar.
							</p>
						</div>

						{/* EXTERNAL MANAGEMENT ACTIONS (Terpisah jelas dari Tab) */}
						<div className='flex flex-wrap items-center gap-2'>
							<Link
								href={`/wali-kelas/urutan?kelas=${encodeURIComponent(kelas.nama_kelas)}`}
								className='inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#EDEAE2] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B] text-xs font-black text-[#18181B] transition-colors'>
								<ArrowUpDown className='w-3.5 h-3.5' />
								<span>Atur No. Absen</span>
							</Link>
							<Link
								href='/wali-kelas/biodata'
								className='inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F2CC8F] hover:bg-[#eab86c] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B] text-xs font-black text-[#18181B] transition-colors'>
								<Table2 className='w-3.5 h-3.5' />
								<span>Kelola Biodata</span>
								<ExternalLink className='w-3 h-3' />
							</Link>
						</div>
					</div>

					{/* SEARCH & GENDER FILTER */}
					<div className='p-4 bg-[#F6F4EF] border-b-2 border-[#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='relative flex-1 sm:max-w-sm'>
							<Search className='w-4 h-4 text-[#18181B]/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none' />
							<input
								type='text'
								placeholder='Cari nama atau NIS...'
								value={searchSiswa}
								onChange={(e) => setSearchSiswa(e.target.value)}
								className='neo-input !py-2 !pl-9 !pr-8 text-xs sm:text-sm font-bold'
							/>
							{searchSiswa && (
								<button
									type='button'
									onClick={() => setSearchSiswa('')}
									aria-label='Hapus pencarian'
									className='absolute right-2.5 top-1/2 -translate-y-1/2 text-[#18181B]/60 hover:text-[#18181B] cursor-pointer'>
									<X className='w-4 h-4' />
								</button>
							)}
						</div>

						<div className='flex items-center gap-1.5'>
							{[
								{ id: 'all', label: `Semua (${siswaList.length})` },
								{ id: 'L', label: `L (${stats?.lakiLaki || 0})` },
								{ id: 'P', label: `P (${stats?.perempuan || 0})` },
							].map((opt) => (
								<button
									key={opt.id}
									type='button'
									onClick={() => setGenderFilter(opt.id)}
									className={`px-3 py-2 rounded-xl border-2 border-[#18181B] text-xs font-black transition-colors cursor-pointer ${
										genderFilter === opt.id
											? 'bg-[#18181B] text-white'
											: 'bg-white text-[#18181B] hover:bg-[#EDEAE2]'
									}`}>
									{opt.label}
								</button>
							))}
						</div>
					</div>

					{filteredSiswa.length === 0 ? (
						<div className='p-8 text-center text-xs sm:text-sm font-bold text-[#18181B]/60'>
							Tidak ada siswa yang sesuai dengan filter atau pencarian.
						</div>
					) : (
						<>
							{/* DESKTOP TABLE */}
							<div className='hidden md:block overflow-x-auto'>
								<table className='w-full text-left border-collapse text-xs sm:text-sm'>
									<thead className='bg-[#EDEAE2] border-b-2 border-[#18181B] text-[11px] font-black uppercase tracking-wider text-[#18181B]'>
										<tr>
											<th className='py-3 px-4 w-16 text-center'>Absen</th>
											<th className='py-3 px-4'>NIS</th>
											<th className='py-3 px-4'>Nama Siswa</th>
											<th className='py-3 px-4 text-center w-20'>L/P</th>
											<th className='py-3 px-4 text-center w-28'>Status</th>
											<th className='py-3 px-4 text-center w-28'>Aksi</th>
										</tr>
									</thead>
									<tbody className='divide-y divide-[#18181B]/10 bg-white'>
										{filteredSiswa.map((siswa, idx) => (
											<tr key={siswa.id} className='hover:bg-[#F6F4EF]/70 transition-colors'>
												<td className='py-3 px-4 text-center font-mono font-bold text-[#18181B]/75'>
													{siswa.nomor_absen || idx + 1}
												</td>
												<td className='py-3 px-4 font-mono text-xs font-bold text-[#18181B]/80'>
													{siswa.nis || '-'}
												</td>
												<td className='py-3 px-4 font-black text-[#18181B]'>
													{siswa.nama_lengkap}
												</td>
												<td className='py-3 px-4 text-center'>
													<span
														className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-black border border-[#18181B] ${
															siswa.jenis_kelamin === 'Laki-laki'
																? 'bg-[#6C91BF]/30 text-[#18181B]'
																: 'bg-[#E07A5F]/30 text-[#18181B]'
														}`}>
														{siswa.jenis_kelamin === 'Laki-laki' ? 'L' : 'P'}
													</span>
												</td>
												<td className='py-3 px-4 text-center'>
													<span className='inline-block px-2 py-0.5 rounded-md text-[11px] font-black bg-[#52B788]/25 text-[#18181B] border border-[#18181B]'>
														{siswa.status}
													</span>
												</td>
												<td className='py-3 px-4 text-center'>
													<Link
														href={`/siswa/${siswa.id}`}
														className='inline-block px-3 py-1 rounded-lg bg-white hover:bg-[#EDEAE2] border border-[#18181B] text-xs font-bold text-[#18181B]'>
														Profil
													</Link>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>

							{/* MOBILE CARD LIST */}
							<div className='md:hidden divide-y divide-[#18181B]/15'>
								{filteredSiswa.map((siswa, idx) => (
									<div
										key={siswa.id}
										className='p-4 flex items-center justify-between gap-3'>
										<div className='flex items-center gap-3 min-w-0'>
											<span className='w-8 h-8 rounded-lg bg-[#EDEAE2] border border-[#18181B] font-mono font-black text-xs flex items-center justify-center shrink-0'>
												{siswa.nomor_absen || idx + 1}
											</span>
											<div className='min-w-0'>
												<div className='font-black text-sm text-[#18181B] truncate'>
													{siswa.nama_lengkap}
												</div>
												<div className='flex items-center gap-2 text-[11px] font-mono text-[#18181B]/65 mt-0.5'>
													<span>NIS {siswa.nis || '-'}</span>
													<span>·</span>
													<span>{siswa.jenis_kelamin === 'Laki-laki' ? 'L' : 'P'}</span>
												</div>
											</div>
										</div>
										<Link
											href={`/siswa/${siswa.id}`}
											className='px-3 py-1.5 rounded-lg bg-white hover:bg-[#EDEAE2] border-2 border-[#18181B] text-xs font-black text-[#18181B] shrink-0'>
											Profil
										</Link>
									</div>
								))}
							</div>
						</>
					)}
				</div>
			)}

			{/* SUB-TAB 2: LEGER & E-RAPOR */}
			{subTab === 'leger' && (
				<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] p-5 sm:p-6 space-y-5'>
					<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b-2 border-[#18181B]/15'>
						<div className='flex items-start gap-3'>
							<div className='w-10 h-10 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] flex items-center justify-center shrink-0'>
								<BookOpenCheck className='w-5 h-5 text-[#18181B]' strokeWidth={2.25} />
							</div>
							<div>
								<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight'>
									Pusat Leger & E-Rapor {kelas.nama_kelas}
								</h2>
								<p className='text-xs font-medium text-[#18181B]/70 mt-0.5'>
									Akses cepat modul penilaian akhir semester, absensi rapor, dan pencetakan dokumen.
								</p>
							</div>
						</div>
						<Link
							href='/erapor/rekap-leger'
							className='inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#18181B] hover:bg-[#F2CC8F] text-white hover:text-[#18181B] border-2 border-[#18181B] text-xs font-black shadow-[2px_2px_0_#18181B] transition-colors shrink-0'>
							<span>Buka Leger Nilai</span>
							<ExternalLink className='w-3.5 h-3.5' />
						</Link>
					</div>

					<div className='grid grid-cols-1 sm:grid-cols-2 gap-3.5'>
						{eraporTools.map((tool) => {
							const Icon = tool.icon;
							return (
								<Link
									key={tool.href}
									href={tool.href}
									className='p-4 bg-[#F6F4EF] hover:bg-[#EDEAE2] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0_#18181B] transition-all flex items-start justify-between gap-3 group'>
									<div className='flex items-start gap-3 min-w-0'>
										<div
											className={`w-10 h-10 rounded-xl ${tool.accent} border-2 border-[#18181B] flex items-center justify-center shrink-0`}>
											<Icon className='w-5 h-5 text-[#18181B]' strokeWidth={2.25} />
										</div>
										<div className='min-w-0'>
											<h3 className='text-sm font-black text-[#18181B]'>{tool.title}</h3>
											<p className='text-xs font-medium text-[#18181B]/70 mt-1 leading-relaxed'>
												{tool.desc}
											</p>
										</div>
									</div>
									<ExternalLink className='w-4 h-4 text-[#18181B]/60 group-hover:text-[#18181B] shrink-0 mt-1' />
								</Link>
							);
						})}
					</div>
				</div>
			)}
		</div>
	);
}
