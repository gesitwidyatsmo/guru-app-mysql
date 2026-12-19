'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Calendar, CheckCircle2, ClipboardCheck, Clock, Sparkles, X } from 'lucide-react';
import { findFilledJurnalForJadwal, findSavedAbsensiForJadwal } from '@/lib/jadwalUtils';
import { getTodayDateString, isSameHari } from '@/lib/dateUtils';
import { getDayNameID } from '@/lib/kbmRealtimeUtils';

export default function ModalPilihJadwal({
	isOpen,
	onClose,
	onSelectJadwal,
	mode = 'jurnal',
	todayDateStr = '',
	jadwalHariIni = [],
	allJadwal = [],
	existingRecords = [],
	initialDontShowAgain = false,
}) {
	const resolvedToday = todayDateStr || getTodayDateString();
	const todayDayName = useMemo(() => getDayNameID(resolvedToday), [resolvedToday]);
	const [selectedTab, setSelectedTab] = useState(null);
	const [userDontShowAgain, setUserDontShowAgain] = useState(null);
	const activeTab = selectedTab ?? (jadwalHariIni.length > 0 ? 'today' : 'all');
	const dontShowAgain = userDontShowAgain ?? initialDontShowAgain;

	const handleClose = () => {
		const flag = dontShowAgain;
		setSelectedTab(null);
		setUserDontShowAgain(null);
		onClose?.(flag);
	};

	useEffect(() => {
		if (!isOpen) return undefined;
		const handleKeyDown = (e) => {
			if (e.key === 'Escape') {
				const flag = userDontShowAgain ?? initialDontShowAgain;
				setSelectedTab(null);
				setUserDontShowAgain(null);
				onClose?.(flag);
			}
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [isOpen, onClose, userDontShowAgain, initialDontShowAgain]);

	const formattedDateLabel = useMemo(() => {
		try {
			const d = new Date(`${resolvedToday}T12:00:00+07:00`);
			if (isNaN(d.getTime())) return resolvedToday;
			return d.toLocaleDateString('id-ID', {
				weekday: 'long',
				day: 'numeric',
				month: 'short',
				year: 'numeric',
				timeZone: 'Asia/Jakarta',
			});
		} catch {
			return resolvedToday;
		}
	}, [resolvedToday]);

	const pendingTodayCount = useMemo(() => {
		return (jadwalHariIni || []).filter((item) => {
			const match =
				mode === 'jurnal'
					? findFilledJurnalForJadwal(item, existingRecords, resolvedToday)
					: findSavedAbsensiForJadwal(item, existingRecords, resolvedToday);
			return !match;
		}).length;
	}, [jadwalHariIni, mode, existingRecords, resolvedToday]);

	if (!isOpen) return null;

	const displayList = activeTab === 'today' ? jadwalHariIni : allJadwal;
	const hasOtherDays = allJadwal.length > jadwalHariIni.length;

	const titleText = mode === 'jurnal' ? 'Pilih Jadwal Mengajar (Jurnal)' : 'Pilih Jadwal Mengajar (Absensi)';
	const subtitleText =
		mode === 'jurnal'
			? 'Pilih sesi kelas untuk mengisi form jurnal secara otomatis'
			: 'Pilih sesi kelas untuk mengisi form presensi siswa secara otomatis';

	return (
		<div
			className='fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#18181B]/65 backdrop-blur-sm'
			onClick={handleClose}
			role='dialog'
			aria-modal='true'
			aria-labelledby='modal-pilih-jadwal-title'>
			<div
				className='bg-white w-full max-w-2xl border-[3px] border-[#18181B] rounded-2xl shadow-[6px_6px_0px_0px_#18181B] max-h-[90dvh] flex flex-col overflow-hidden'
				onClick={(e) => e.stopPropagation()}>
				{/* Header */}
				<div className='bg-[#EDEAE2] px-4 sm:px-6 py-4 border-b-2 border-[#18181B] flex items-start justify-between gap-3 shrink-0'>
					<div className='flex items-start gap-3 min-w-0'>
						<div className='w-11 h-11 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] flex items-center justify-center shrink-0 text-[#18181B]'>
							{mode === 'jurnal' ? <BookOpen className='w-5 h-5' strokeWidth={2.5} /> : <ClipboardCheck className='w-5 h-5' strokeWidth={2.5} />}
						</div>
						<div className='min-w-0'>
							<div className='flex flex-wrap items-center gap-1.5 mb-1'>
								<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#18181B] text-[10px] font-black uppercase tracking-wider text-[#18181B]'>
									<Calendar className='w-3 h-3' strokeWidth={2.5} />
									<span>{formattedDateLabel}</span>
								</span>
								{jadwalHariIni.length > 0 && (
									<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#52B788] border border-[#18181B] text-[10px] font-black uppercase tracking-wider text-[#18181B]'>
										<Sparkles className='w-3 h-3' strokeWidth={2.5} />
										<span>
											{jadwalHariIni.length} Jadwal Hari Ini
											{pendingTodayCount > 0 ? ` • ${pendingTodayCount} Belum Diisi` : ' • Semua Terisi'}
										</span>
									</span>
								)}
							</div>
							<h2 id='modal-pilih-jadwal-title' className='text-base sm:text-xl font-black text-[#18181B] tracking-tight'>
								{titleText}
							</h2>
							<p className='text-xs font-bold text-[#18181B]/70 mt-0.5'>{subtitleText}</p>
						</div>
					</div>
					<button
						type='button'
						onClick={handleClose}
						aria-label='Tutup popup jadwal'
						className='w-10 h-10 flex items-center justify-center bg-white hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-colors cursor-pointer shrink-0'>
						<X className='w-5 h-5' strokeWidth={2.5} />
					</button>
				</div>

				{/* Tab Switch jika ada jadwal di hari lain */}
				{hasOtherDays && (
					<div className='px-4 sm:px-6 pt-3 pb-2 bg-[#F6F4EF] border-b-2 border-[#18181B]/15 flex items-center gap-2 shrink-0'>
						<button
							type='button'
							onClick={() => setSelectedTab('today')}
							className={`px-3 py-1.5 min-h-[36px] rounded-xl border-2 border-[#18181B] text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
								activeTab === 'today'
									? 'bg-[#18181B] text-white shadow-none'
									: 'bg-white text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:bg-[#F2CC8F]'
							}`}>
							Hari Ini ({jadwalHariIni.length})
						</button>
						<button
							type='button'
							onClick={() => setSelectedTab('all')}
							className={`px-3 py-1.5 min-h-[36px] rounded-xl border-2 border-[#18181B] text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
								activeTab === 'all'
									? 'bg-[#18181B] text-white shadow-none'
									: 'bg-white text-[#18181B] shadow-[2px_2px_0px_0px_#18181B] hover:bg-[#F2CC8F]'
							}`}>
							Semua Hari ({allJadwal.length})
						</button>
					</div>
				)}

				{/* Body List */}
				<div className='p-4 sm:p-6 overflow-y-auto grow bg-[#F6F4EF] space-y-3'>
					{displayList.length === 0 ? (
						<div className='bg-white border-2 border-[#18181B] rounded-2xl p-6 text-center shadow-[3px_3px_0px_0px_#18181B]'>
							<p className='font-black text-sm text-[#18181B]'>Tidak ada jadwal mengajar untuk hari {todayDayName || 'ini'}.</p>
							<p className='text-xs font-medium text-[#18181B]/70 mt-1'>
								Anda tetap bisa menutup popup ini dan mengisi form secara manual.
							</p>
						</div>
					) : (
						displayList.map((item, idx) => {
							const isTodaySchedule = isSameHari(item.hari, todayDayName);
							const existingMatch = isTodaySchedule
								? mode === 'jurnal'
									? findFilledJurnalForJadwal(item, existingRecords, resolvedToday)
									: findSavedAbsensiForJadwal(item, existingRecords, resolvedToday)
								: null;
							const isDone = Boolean(existingMatch);

							return (
								<button
									key={item.id || `${item.hari}-${item.kelas}-${item.mapel}-${item.jam_ke}-${idx}`}
									type='button'
									onClick={() => {
										const flag = dontShowAgain;
										setSelectedTab(null);
										setUserDontShowAgain(null);
										onSelectJadwal?.(item, existingMatch, flag);
									}}
									className={`w-full text-left p-3.5 sm:p-4 rounded-2xl border-2 border-[#18181B] transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
										isDone
											? 'bg-[#EAF7F0] hover:bg-[#dcf2e6] shadow-[3px_3px_0px_0px_#18181B]'
											: 'bg-white hover:bg-[#FBF5E6] shadow-[3px_3px_0px_0px_#18181B] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_0px_#18181B]'
									}`}>
									<div className='space-y-2 min-w-0 flex-1'>
										{/* Badges: Hari, Jam Ke, Waktu, Status */}
										<div className='flex flex-wrap items-center gap-1.5'>
											{activeTab === 'all' && (
												<span className='px-2 py-0.5 rounded-md bg-[#18181B] text-white text-[10px] font-black uppercase tracking-wider'>
													{item.hari}
												</span>
											)}
											<span className='inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#F2CC8F] border-2 border-[#18181B] text-xs font-black text-[#18181B]'>
												<Clock className='w-3.5 h-3.5' strokeWidth={2.5} />
												<span>Jam ke-{item.jam_ke || '-'}</span>
											</span>
											{item.jam_mulai && item.jam_selesai && (
												<span className='px-2 py-0.5 rounded-lg bg-[#EDEAE2] border border-[#18181B] text-[11px] font-mono font-bold text-[#18181B]'>
													{String(item.jam_mulai).slice(0, 5)}–{String(item.jam_selesai).slice(0, 5)} WIB
												</span>
											)}
											{isTodaySchedule && (
												isDone ? (
													<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#52B788] border border-[#18181B] text-[10px] font-black uppercase text-[#18181B]'>
														<CheckCircle2 className='w-3 h-3' strokeWidth={2.5} />
														<span>{mode === 'jurnal' ? 'Sudah Diisi' : 'Sudah Diabsen'}</span>
													</span>
												) : (
													<span className='px-2 py-0.5 rounded-md bg-[#FBF5E6] border border-[#18181B] text-[10px] font-black uppercase text-[#B44A2D]'>
														{mode === 'jurnal' ? 'Belum Diisi' : 'Belum Diabsen'}
													</span>
												)
											)}
										</div>

										{/* Kelas & Mapel */}
										<div className='flex flex-wrap items-center gap-2'>
											<span className='px-2.5 py-1 rounded-lg bg-white border-2 border-[#18181B] text-xs font-black text-[#18181B] uppercase shadow-[1px_1px_0px_0px_#18181B]'>
												Kelas {item.kelas}
											</span>
											<h3 className='text-sm sm:text-base font-black text-[#18181B] leading-snug'>
												{item.mapel}
											</h3>
										</div>

										{/* Ringkasan Absensi jika sudah ada */}
										{mode === 'absensi' && existingMatch?.summary && (
											<div className='inline-flex items-center gap-1.5 font-mono text-[10px] font-black bg-white px-2 py-0.5 rounded-md border border-[#18181B]'>
												<span>H:{existingMatch.summary.hadir ?? 0}</span>
												<span>S:{existingMatch.summary.sakit ?? 0}</span>
												<span>I:{existingMatch.summary.izin ?? 0}</span>
												<span>A:{existingMatch.summary.alfa ?? 0}</span>
											</div>
										)}
									</div>

									{/* Action CTA */}
									<div className='shrink-0 self-end sm:self-center'>
										<span
											className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-2 border-[#18181B] text-xs font-black uppercase tracking-wider shadow-[2px_2px_0px_0px_#18181B] ${
												isDone
													? 'bg-white text-[#18181B]'
													: 'bg-[#52B788] text-[#18181B]'
											}`}>
											<span>
												{isDone
													? mode === 'jurnal'
														? 'Edit Jurnal'
														: 'Lihat / Edit'
													: 'Pilih Sesi'}
											</span>
											<ArrowRight className='w-3.5 h-3.5' strokeWidth={2.75} />
										</span>
									</div>
								</button>
							);
						})
					)}
				</div>

				{/* Footer */}
				<div className='px-4 sm:px-6 py-3.5 bg-[#EDEAE2] border-t-2 border-[#18181B] space-y-2.5 shrink-0'>
					<label className='flex items-center gap-2 cursor-pointer select-none w-fit'>
						<input
							type='checkbox'
							checked={dontShowAgain}
							onChange={(e) => setUserDontShowAgain(e.target.checked)}
							className='w-4 h-4 accent-[#18181B] border-2 border-[#18181B] rounded cursor-pointer'
						/>
						<span className='text-xs font-bold text-[#18181B]'>
							Jangan tampilkan otomatis lagi saat membuka halaman ini
						</span>
					</label>
					<div className='flex flex-wrap items-center justify-between gap-2.5'>
						<p className='text-[11px] font-bold text-[#18181B]/75'>
							Klik salah satu sesi jadwal untuk mengisi input secara otomatis.
						</p>
						<button
							type='button'
							onClick={handleClose}
							className='px-4 py-2 min-h-[40px] bg-white hover:bg-[#F2CC8F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] text-xs font-black uppercase tracking-wider cursor-pointer transition-all'>
							Input Manual / Tutup
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
