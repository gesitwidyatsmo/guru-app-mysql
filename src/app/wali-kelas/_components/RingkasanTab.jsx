'use client';

import Link from 'next/link';
import {
	Users,
	CheckCircle2,
	Award,
	AlertTriangle,
	ShieldAlert,
	HeartHandshake,
	BookOpen,
	Calendar,
	ClipboardCheck,
	FileSpreadsheet,
	ArrowRight,
	ExternalLink,
	Check,
	Sparkles,
	Clock,
} from 'lucide-react';
import { normStatus } from '@/lib/absensiUtils';

export default function RingkasanTab({
	kelas,
	stats,
	siswaList = [],
	siswaPerhatian = [],
	siswaBolosList = [],
	bimbinganList = [],
	onSelectTab,
	onOpenAddModal,
}) {
	const absensiToday = stats?.absensiHariIni || {};
	const poinStats = stats?.poin || {};
	const todayDate = absensiToday.tanggal || '';

	const hasAttendanceToday = Boolean(absensiToday.recorded || absensiToday.totalSesiMapel > 0);
	const pctHadir = Math.min(100, Math.max(0, Number(absensiToday.persentaseHadir ?? 0)));

	// Cek apakah siswa di radar bolos sudah memiliki catatan bimbingan hari ini
	const bimbinganTodaySet = new Set(
		(bimbinganList || [])
			.filter((b) => todayDate && b.tanggal_bimbingan === todayDate)
			.map((b) => String(b.siswa_id))
	);

	const internalTabs = [
		{
			label: 'Pantau Presensi Hari Ini',
			desc: 'Detail kehadiran per jam pelajaran',
			icon: ClipboardCheck,
			bg: 'bg-[#EDEAE2]',
			onClick: () => onSelectTab('presensi'),
		},
		{
			label: 'Buku Bimbingan & Kasus',
			desc: 'Catat dan pantau tindak lanjut santri',
			icon: HeartHandshake,
			bg: 'bg-[#F2CC8F]/50',
			onClick: () => onSelectTab('pembinaan', 'bimbingan'),
		},
		{
			label: 'Log Poin Karakter',
			desc: 'Riwayat prestasi & pelanggaran kelas',
			icon: Award,
			bg: 'bg-[#52B788]/25',
			onClick: () => onSelectTab('pembinaan', 'poin'),
		},
	];

	const externalModules = [
		{
			label: 'Jurnal KBM Rombel',
			href: `/kelas/${kelas.id}/jurnal`,
			icon: BookOpen,
		},
		{
			label: 'Kalender Kehadiran',
			href: `/kelas/${kelas.id}/riwayat-absensi`,
			icon: Calendar,
		},
		{
			label: 'Buku Nilai Kelas',
			href: `/kelas/${kelas.id}/riwayat-nilai`,
			icon: FileSpreadsheet,
		},
	];

	return (
		<div className='space-y-6'>
			{/* KPI STRIP - Calmed Nordic Paper Cards */}
			<div className='grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4'>
				{/* 1. Siswa Terdaftar */}
				<button
					type='button'
					onClick={() => onSelectTab('akademik', 'siswa')}
					className='text-left bg-white border-2 border-[#18181B] rounded-2xl p-4 sm:p-5 shadow-[3px_3px_0_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer flex flex-col justify-between gap-3'>
					<div className='flex items-center justify-between gap-2'>
						<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
							Siswa Aktif
						</span>
						<div className='w-8 h-8 rounded-xl bg-[#6C91BF]/30 border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0'>
							<Users className='w-4 h-4' strokeWidth={2.25} />
						</div>
					</div>
					<div>
						<div className='text-3xl sm:text-4xl font-black font-mono text-[#18181B] leading-none'>
							{stats?.totalSiswa || 0}
						</div>
						<div className='flex flex-wrap items-center gap-1.5 mt-2.5'>
							<span className='px-2 py-0.5 rounded-md bg-[#EDEAE2] border border-[#18181B] text-[11px] font-bold text-[#18181B]'>
								{stats?.lakiLaki || 0} L
							</span>
							<span className='px-2 py-0.5 rounded-md bg-[#EDEAE2] border border-[#18181B] text-[11px] font-bold text-[#18181B]'>
								{stats?.perempuan || 0} P
							</span>
						</div>
					</div>
				</button>

				{/* 2. Kehadiran Hari Ini */}
				<button
					type='button'
					onClick={() => onSelectTab('presensi')}
					className='text-left bg-white border-2 border-[#18181B] rounded-2xl p-4 sm:p-5 shadow-[3px_3px_0_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer flex flex-col justify-between gap-3'>
					<div className='flex items-center justify-between gap-2'>
						<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
							{absensiToday.isJumat ? 'Status Hari Ini' : 'Presensi KBM'}
						</span>
						<div
							className={`w-8 h-8 rounded-xl border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0 ${
								absensiToday.isJumat
									? 'bg-[#F2CC8F]'
									: hasAttendanceToday
									? 'bg-[#52B788]'
									: 'bg-[#E07A5F]/40'
							}`}>
							<CheckCircle2 className='w-4 h-4' strokeWidth={2.25} />
						</div>
					</div>
					<div>
						{absensiToday.isJumat ? (
							<>
								<div className='text-2xl sm:text-3xl font-black text-[#18181B] leading-tight'>
									Libur
								</div>
								<p className='text-xs font-bold text-[#18181B]/70 mt-1.5'>
									Hari Jumat, tidak ada KBM reguler
								</p>
							</>
						) : hasAttendanceToday ? (
							<>
								<div className='flex items-baseline justify-between gap-2'>
									<span className='text-3xl sm:text-4xl font-black font-mono text-[#18181B] leading-none'>
										{pctHadir}%
									</span>
									<span className='text-xs font-bold font-mono text-[#18181B]/70'>
										{absensiToday.hadir || 0}/{stats?.totalSiswa || 0} Hadir
									</span>
								</div>
								<div className='w-full h-2 bg-[#F6F4EF] border border-[#18181B] rounded-full overflow-hidden my-2'>
									<div
										className='h-full bg-[#52B788] transition-all duration-300'
										style={{ width: `${pctHadir}%` }}
									/>
								</div>
								<div className='flex items-center justify-between text-[11px] font-bold font-mono text-[#18181B]/80'>
									<span>S:{absensiToday.sakit || 0}</span>
									<span>I:{absensiToday.izin || 0}</span>
									<span className={absensiToday.alfa > 0 ? 'text-[#B44A2D] font-black' : ''}>
										A:{absensiToday.alfa || 0}
									</span>
								</div>
							</>
						) : (
							<>
								<div className='text-lg sm:text-xl font-black text-[#B44A2D] leading-snug'>
									Belum Tercatat
								</div>
								<p className='text-xs font-semibold text-[#18181B]/70 mt-1'>
									Menunggu input absensi guru mapel hari ini
								</p>
							</>
						)}
					</div>
				</button>

				{/* 3. Poin Prestasi */}
				<button
					type='button'
					onClick={() => onSelectTab('pembinaan', 'poin')}
					className='text-left bg-white border-2 border-[#18181B] rounded-2xl p-4 sm:p-5 shadow-[3px_3px_0_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer flex flex-col justify-between gap-3'>
					<div className='flex items-center justify-between gap-2'>
						<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
							Poin Prestasi
						</span>
						<div className='w-8 h-8 rounded-xl bg-[#52B788]/40 border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0'>
							<Award className='w-4 h-4' strokeWidth={2.25} />
						</div>
					</div>
					<div>
						<div className='text-3xl sm:text-4xl font-black font-mono text-[#2D7A58] leading-none'>
							+{poinStats.totalPositif || 0}
						</div>
						<p className='text-xs font-semibold text-[#18181B]/70 mt-2'>
							Akumulasi sikap positif rombel
						</p>
					</div>
				</button>

				{/* 4. Poin Pelanggaran */}
				<button
					type='button'
					onClick={() => onSelectTab('pembinaan', 'poin')}
					className='text-left bg-white border-2 border-[#18181B] rounded-2xl p-4 sm:p-5 shadow-[3px_3px_0_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer flex flex-col justify-between gap-3'>
					<div className='flex items-center justify-between gap-2'>
						<span className='text-[11px] font-extrabold uppercase tracking-wider text-[#18181B]/70'>
							Poin Pelanggaran
						</span>
						<div className='w-8 h-8 rounded-xl bg-[#E07A5F]/40 border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0'>
							<AlertTriangle className='w-4 h-4' strokeWidth={2.25} />
						</div>
					</div>
					<div>
						<div className='text-3xl sm:text-4xl font-black font-mono text-[#B44A2D] leading-none'>
							-{poinStats.totalNegatif || 0}
						</div>
						<p className='text-xs font-semibold text-[#18181B]/70 mt-2'>
							{siswaPerhatian.length > 0
								? `${siswaPerhatian.length} siswa butuh pembinaan`
								: 'Belum ada pelanggaran berat'}
						</p>
					</div>
				</button>
			</div>

			{/* MAIN WORKSPACE SPLIT: RADAR ATENSI (2 Col) + PINTASAN (1 Col) */}
			<div className='grid grid-cols-1 lg:grid-cols-3 gap-6 items-start'>
				{/* KOLOM KIRI: RADAR ANOMALI & KARAKTER */}
				<div className='lg:col-span-2 space-y-6'>
					{/* RADAR 1: DETEKSI BOLOS PARSIAL */}
					{siswaBolosList.length > 0 && (
						<section className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] overflow-hidden'>
							<div className='bg-[#E07A5F]/20 border-b-2 border-[#18181B] px-5 py-4 flex items-center justify-between gap-3'>
								<div className='flex items-center gap-3 min-w-0'>
									<div className='w-9 h-9 rounded-xl bg-[#E07A5F] border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0'>
										<ShieldAlert className='w-5 h-5' strokeWidth={2.25} />
									</div>
									<div className='min-w-0'>
										<h2 className='text-sm sm:text-base font-black text-[#18181B] tracking-tight'>
											Anomali Kehadiran Hari Ini ({siswaBolosList.length} Siswa)
										</h2>
										<p className='text-xs font-semibold text-[#18181B]/75'>
											Hadir di sebagian jam pelajaran namun alfa di jam lainnya
										</p>
									</div>
								</div>
								<button
									type='button'
									onClick={() => onSelectTab('presensi')}
									className='text-xs font-black text-[#18181B] underline underline-offset-4 hover:text-[#B44A2D] shrink-0 cursor-pointer'>
									Cek Presensi
								</button>
							</div>

							<div className='divide-y-2 divide-[#18181B]/10'>
								{siswaBolosList.map((item, idx) => {
									const alreadyBinaToday = bimbinganTodaySet.has(String(item.siswa_id));
									return (
										<div key={item.siswa_id || idx} className='p-4 sm:p-5 space-y-3'>
											<div className='flex flex-col sm:flex-row sm:items-start justify-between gap-3'>
												<div className='min-w-0'>
													<div className='flex flex-wrap items-center gap-2'>
														<span className='font-black text-sm text-[#18181B]'>
															{item.nama_lengkap}
														</span>
														<span className='text-xs font-mono font-bold text-[#18181B]/60'>
															NIS {item.nis || '-'}
														</span>
														{alreadyBinaToday && (
															<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#52B788]/25 border border-[#18181B] text-[10px] font-black text-[#18181B]'>
																<Check className='w-3 h-3' />
																Sudah Dibina Hari Ini
															</span>
														)}
													</div>
													<p className='text-xs font-bold text-[#B44A2D] mt-1'>
														{item.judulKasus}:{' '}
														<span className='font-extrabold'>{item.keterangan}</span>
													</p>
												</div>

												<div className='flex flex-wrap items-center gap-2 shrink-0'>
													<button
														type='button'
														onClick={() => {
															const s =
																(siswaList || []).find(
																	(sw) => String(sw.id) === String(item.siswa_id)
																) || {
																	id: item.siswa_id,
																	nama_lengkap: item.nama_lengkap,
																	nis: item.nis || '',
																	kelas: kelas.nama_kelas,
																};
															onOpenAddModal(
																s,
																item.judulKasus || 'Bolos Jam Pelajaran',
																item.totalJpAlfa || 1
															);
														}}
														className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F2CC8F] hover:bg-[#eab86c] text-[#18181B] border-2 border-[#18181B] text-xs font-black shadow-[2px_2px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer'>
														<HeartHandshake className='w-3.5 h-3.5' />
														<span>{alreadyBinaToday ? 'Tambah Bimbingan' : 'Bina Kasus'}</span>
													</button>
													<Link
														href={`/kelas/${kelas.id}/poin`}
														className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#EDEAE2] text-[#18181B] border-2 border-[#18181B] text-xs font-bold shadow-[2px_2px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all'>
														<span>Catat Poin</span>
														<ExternalLink className='w-3 h-3' />
													</Link>
												</div>
											</div>

											{/* Timeline Sesi Mapel */}
											<div className='flex flex-wrap items-center gap-1.5 pt-1'>
												<span className='inline-flex items-center gap-1 text-[11px] font-bold text-[#18181B]/60 mr-1'>
													<Clock className='w-3 h-3' />
													Sesi:
												</span>
												{(item.sessions || []).map((sesi, sIdx) => {
													const isAlfa = normStatus(sesi.status) === 'alfa';
													return (
														<span
															key={sIdx}
															className={`px-2 py-0.5 rounded-md text-[11px] font-bold border border-[#18181B] ${
																isAlfa
																	? 'bg-[#E07A5F] text-[#18181B] font-black'
																	: 'bg-[#52B788]/25 text-[#18181B]'
															}`}>
															Jam {sesi.jam_ke} ({sesi.mapel}): {sesi.status}
														</span>
													);
												})}
											</div>
										</div>
									);
								})}
							</div>
						</section>
					)}

					{/* RADAR 2: SISWA PERLU ATENSI POIN */}
					<section className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] overflow-hidden'>
						<div className='px-5 py-4 border-b-2 border-[#18181B] bg-[#F6F4EF] flex items-center justify-between gap-3'>
							<div className='flex items-center gap-3 min-w-0'>
								<div className='w-9 h-9 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] text-[#18181B] flex items-center justify-center shrink-0'>
									<AlertTriangle className='w-5 h-5' strokeWidth={2.25} />
								</div>
								<div className='min-w-0'>
									<h2 className='text-sm sm:text-base font-black text-[#18181B] tracking-tight'>
										Radar Atensi Karakter
									</h2>
									<p className='text-xs font-semibold text-[#18181B]/70'>
										Siswa dengan akumulasi poin negatif terbanyak periode aktif
									</p>
								</div>
							</div>
							<Link
								href={`/kelas/${kelas.id}/poin`}
								className='inline-flex items-center gap-1 text-xs font-black text-[#18181B] hover:underline shrink-0'>
								<span>Kelola Poin</span>
								<ExternalLink className='w-3.5 h-3.5' />
							</Link>
						</div>

						<div className='p-4 sm:p-5'>
							{siswaPerhatian.length === 0 ? (
								<div className='text-center py-8 px-4 bg-[#52B788]/10 border-2 border-dashed border-[#52B788] rounded-xl'>
									<Sparkles className='w-7 h-7 text-[#2D7A58] mx-auto mb-2' />
									<p className='font-black text-sm text-[#18181B]'>
										Kondisi Kedisiplinan Kelas Terkendali
									</p>
									<p className='text-xs font-medium text-[#18181B]/70 mt-1 max-w-md mx-auto'>
										Tidak ada siswa dengan saldo poin negatif yang memerlukan perhatian khusus saat ini.
									</p>
								</div>
							) : (
								<div className='space-y-2.5'>
									{siswaPerhatian.map((siswa, idx) => (
										<div
											key={siswa.id}
											className='flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[#F6F4EF] border-2 border-[#18181B] rounded-xl'>
											<div className='flex items-center gap-3 min-w-0'>
												<span className='w-7 h-7 rounded-lg bg-[#18181B] text-white font-mono font-black text-xs flex items-center justify-center shrink-0'>
													{idx + 1}
												</span>
												<div className='min-w-0'>
													<div className='font-black text-sm text-[#18181B] truncate'>
														{siswa.nama_lengkap}
													</div>
													<div className='text-xs font-mono font-semibold text-[#18181B]/65'>
														NIS: {siswa.nis || '-'}
													</div>
												</div>
											</div>
											<div className='flex items-center justify-between sm:justify-end gap-2.5 shrink-0'>
												<span className='px-2.5 py-1 rounded-lg bg-[#E07A5F]/25 border border-[#18181B] text-xs font-mono font-black text-[#18181B]'>
													Skor {siswa.skorPoin}
												</span>
												<button
													type='button'
													onClick={() => {
														const s =
															(siswaList || []).find((sw) => String(sw.id) === String(siswa.id)) ||
															siswa;
														onOpenAddModal(s, 'Lainnya', 1);
													}}
													className='px-2.5 py-1 rounded-lg bg-[#F2CC8F] hover:bg-[#eab86c] border border-[#18181B] text-xs font-black text-[#18181B] cursor-pointer'>
													Bina
												</button>
												<Link
													href={`/siswa/${siswa.id}`}
													className='px-2.5 py-1 rounded-lg bg-white hover:bg-[#EDEAE2] border border-[#18181B] text-xs font-bold text-[#18181B]'>
													Profil
												</Link>
											</div>
										</div>
									))}
								</div>
							)}
						</div>
					</section>
				</div>

				{/* KOLOM KANAN: NAVIGASI KERJA & MODUL TERKAIT */}
				<aside className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] p-5 space-y-5'>
					<div>
						<h2 className='text-sm font-black uppercase tracking-wider text-[#18181B]'>
							Alur Kerja Harian
						</h2>
						<p className='text-xs font-medium text-[#18181B]/65 mt-0.5'>
							Buka bagian kerja langsung di halaman ini
						</p>
						<div className='mt-3 space-y-2.5'>
							{internalTabs.map((item) => {
								const Icon = item.icon;
								return (
									<button
										key={item.label}
										type='button'
										onClick={item.onClick}
										className='w-full text-left p-3 bg-[#F6F4EF] hover:bg-[#EDEAE2] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all flex items-center justify-between gap-3 cursor-pointer group'>
										<div className='flex items-center gap-3 min-w-0'>
											<div
												className={`w-9 h-9 rounded-lg ${item.bg} border border-[#18181B] flex items-center justify-center shrink-0`}>
												<Icon className='w-4 h-4 text-[#18181B]' strokeWidth={2.25} />
											</div>
											<div className='min-w-0'>
												<div className='text-xs font-black text-[#18181B] truncate'>
													{item.label}
												</div>
												<div className='text-[11px] font-medium text-[#18181B]/65 truncate'>
													{item.desc}
												</div>
											</div>
										</div>
										<ArrowRight className='w-4 h-4 text-[#18181B] shrink-0 group-hover:translate-x-0.5 transition-transform' />
									</button>
								);
							})}
						</div>
					</div>

					<div className='pt-4 border-t-2 border-[#18181B]/10'>
						<h3 className='text-xs font-black uppercase tracking-wider text-[#18181B]/75 mb-2.5'>
							Modul Kelas Terkait
						</h3>
						<div className='space-y-2'>
							{externalModules.map((mod) => {
								const Icon = mod.icon;
								return (
									<Link
										key={mod.href}
										href={mod.href}
										className='w-full px-3 py-2.5 bg-white hover:bg-[#EDEAE2] border-2 border-[#18181B] rounded-xl flex items-center justify-between gap-2 text-xs font-bold text-[#18181B] transition-colors'>
										<span className='flex items-center gap-2.5 min-w-0'>
											<Icon className='w-4 h-4 text-[#18181B]/75 shrink-0' strokeWidth={2.25} />
											<span className='truncate'>{mod.label}</span>
										</span>
										<ExternalLink className='w-3.5 h-3.5 text-[#18181B]/60 shrink-0' />
									</Link>
								);
							})}
						</div>
					</div>
				</aside>
			</div>
		</div>
	);
}
