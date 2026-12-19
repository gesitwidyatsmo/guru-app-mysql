'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, Clock, Pencil, ShieldCheck, Wallet, X } from 'lucide-react';
import { computeJadwalSummary } from '@/lib/jadwalUtils';
import { normalizeHariName } from '@/lib/dateUtils';
import { parseJamPelajaran } from '@/lib/absensiUtils';

const DAY_GROUPS = [
	{ key: 'senin', label: 'Senin' },
	{ key: 'selasa', label: 'Selasa' },
	{ key: 'rabu', label: 'Rabu' },
	{ key: 'kamis', label: 'Kamis' },
	{ key: 'jumat', label: "Jum'at" },
	{ key: 'sabtu', label: 'Sabtu' },
	{ key: 'minggu', label: 'Minggu / Ahad' },
];

export default function ModalVerifikasiJadwal({
	isOpen,
	onClose,
	onConfirm,
	onEdit,
	confirming = false,
	jadwalList = [],
	tahunAjar = '',
	userName = '',
	isVerified = false,
	initialDontShowAgain = false,
}) {
	const [userDontShowAgain, setUserDontShowAgain] = useState(null);
	const dontShowAgain = userDontShowAgain ?? initialDontShowAgain;

	const handleCloseAction = () => {
		const flag = dontShowAgain;
		setUserDontShowAgain(null);
		onClose?.(flag);
	};

	const handleConfirmAction = () => {
		const flag = dontShowAgain;
		setUserDontShowAgain(null);
		onConfirm?.(flag);
	};

	const handleEditAction = () => {
		const flag = dontShowAgain;
		setUserDontShowAgain(null);
		onEdit?.(flag);
	};

	useEffect(() => {
		if (!isOpen) return undefined;
		const handleKeyDown = (e) => {
			if (e.key === 'Escape' && !confirming) {
				const flag = userDontShowAgain ?? initialDontShowAgain;
				setUserDontShowAgain(null);
				onClose?.(flag);
			}
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [isOpen, confirming, onClose, userDontShowAgain, initialDontShowAgain]);

	const summary = useMemo(() => computeJadwalSummary(jadwalList), [jadwalList]);

	const groupedByDay = useMemo(() => {
		const map = new Map();
		for (const item of summary.mergedList) {
			const normDay = normalizeHariName(item.hari) || 'lainnya';
			if (!map.has(normDay)) map.set(normDay, []);
			map.get(normDay).push(item);
		}
		const ordered = [];
		for (const dg of DAY_GROUPS) {
			const items = map.get(dg.key);
			if (items && items.length > 0) {
				ordered.push({ key: dg.key, label: dg.label, items });
				map.delete(dg.key);
			}
		}
		for (const [k, items] of map.entries()) {
			ordered.push({ key: k, label: items[0]?.hari || k, items });
		}
		return ordered;
	}, [summary.mergedList]);

	if (!isOpen) return null;

	return (
		<div
			className='fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#18181B]/70 backdrop-blur-sm'
			onClick={() => !confirming && handleCloseAction()}
			role='dialog'
			aria-modal='true'
			aria-labelledby='modal-verifikasi-jadwal-title'>
			<div
				className='bg-white w-full max-w-2xl border-[3px] border-[#18181B] rounded-2xl shadow-[6px_6px_0px_0px_#18181B] max-h-[92dvh] flex flex-col overflow-hidden'
				onClick={(e) => e.stopPropagation()}>
				{/* Header */}
				<div className='bg-[#EDEAE2] px-4 sm:px-6 py-4 border-b-2 border-[#18181B] flex items-start justify-between gap-3 shrink-0'>
					<div className='flex items-start gap-3 min-w-0'>
						<div className='w-11 h-11 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] flex items-center justify-center shrink-0 text-[#18181B]'>
							<ShieldCheck className='w-6 h-6' strokeWidth={2.5} />
						</div>
						<div className='min-w-0'>
							<div className='flex flex-wrap items-center gap-1.5 mb-1'>
								<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#18181B] text-[#F2CC8F] text-[10px] font-black uppercase tracking-wider'>
									<Calendar className='w-3 h-3' strokeWidth={2.5} />
									<span>TA {tahunAjar || 'Aktif'}</span>
								</span>
								{isVerified ? (
									<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#52B788] border border-[#18181B] text-[#18181B] text-[10px] font-black uppercase tracking-wider'>
										<CheckCircle2 className='w-3 h-3' strokeWidth={2.5} />
										<span>Sudah Dikonfirmasi</span>
									</span>
								) : (
									<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FBF5E6] border border-[#18181B] text-[#B44A2D] text-[10px] font-black uppercase tracking-wider'>
										<AlertTriangle className='w-3 h-3' strokeWidth={2.5} />
										<span>Perlu Cek Jadwal</span>
									</span>
								)}
							</div>
							<h2 id='modal-verifikasi-jadwal-title' className='text-base sm:text-xl font-black text-[#18181B] tracking-tight'>
								Konfirmasi Jadwal Mengajar{userName ? `, ${userName}` : ''}
							</h2>
							<p className='text-xs font-bold text-[#18181B]/75 mt-0.5'>
								Pastikan jadwal di bawah sudah sesuai agar rekap penggajian (Bisaroh), jurnal, dan absensi akurat.
							</p>
						</div>
					</div>
					<button
						type='button'
						onClick={() => !confirming && handleCloseAction()}
						disabled={confirming}
						aria-label='Tutup popup konfirmasi jadwal'
						className='w-10 h-10 flex items-center justify-center bg-white hover:bg-[#E07A5F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-colors cursor-pointer shrink-0 disabled:opacity-50'>
						<X className='w-5 h-5' strokeWidth={2.5} />
					</button>
				</div>

				{/* Ringkasan Beban Mengajar (Untuk Penggajian & KBM) */}
				<div className='px-4 sm:px-6 pt-3.5 pb-3 bg-[#F6F4EF] border-b-2 border-[#18181B]/15 shrink-0 space-y-2.5'>
					<div className='grid grid-cols-3 gap-2.5'>
						<div className='bg-white border-2 border-[#18181B] rounded-xl p-2.5 shadow-[2px_2px_0px_0px_#18181B]'>
							<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/65'>Hari Mengajar</p>
							<p className='text-base sm:text-lg font-black text-[#18181B] font-mono mt-0.5'>{summary.totalHari} Hari</p>
						</div>
						<div className='bg-white border-2 border-[#18181B] rounded-xl p-2.5 shadow-[2px_2px_0px_0px_#18181B]'>
							<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/65'>Total Sesi</p>
							<p className='text-base sm:text-lg font-black text-[#18181B] font-mono mt-0.5'>{summary.totalSesi} Sesi</p>
						</div>
						<div className='bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl p-2.5 shadow-[2px_2px_0px_0px_#18181B]'>
							<p className='text-[10px] font-black uppercase tracking-wider text-[#18181B]/80 flex items-center gap-1'>
								<Wallet className='w-3 h-3 shrink-0' strokeWidth={2.5} />
								<span>Total JP / Minggu</span>
							</p>
							<p className='text-base sm:text-lg font-black text-[#18181B] font-mono mt-0.5'>{summary.totalJP} JP</p>
						</div>
					</div>
				</div>

				{/* Daftar Jadwal Mingguan */}
				<div className='p-4 sm:p-6 overflow-y-auto grow bg-[#F6F4EF] space-y-3.5'>
					{groupedByDay.length === 0 ? (
						<div className='bg-[#FBEAE4] border-2 border-[#18181B] rounded-2xl p-5 shadow-[3px_3px_0px_0px_#18181B] space-y-2 text-center'>
							<div className='w-11 h-11 mx-auto rounded-xl bg-white border-2 border-[#18181B] flex items-center justify-center'>
								<AlertTriangle className='w-6 h-6 text-[#B44A2D]' strokeWidth={2.5} />
							</div>
							<h3 className='font-black text-sm sm:text-base text-[#18181B]'>Jadwal Mengajar Masih Kosong</h3>
							<p className='text-xs font-bold text-[#18181B]/80 max-w-md mx-auto leading-relaxed'>
								Belum ada jadwal mengajar yang tercatat untuk akun Anda pada Tahun Ajaran {tahunAjar || 'ini'}. Klik tombol{' '}
								<b>Edit / Ubah Jadwal</b> untuk menambahkan atau melengkapi jadwal Anda.
							</p>
						</div>
					) : (
						groupedByDay.map((group) => (
							<div
								key={group.key}
								className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0px_0px_#18181B] overflow-hidden'>
								<div className='px-3.5 py-2 bg-[#EDEAE2] border-b-2 border-[#18181B] flex items-center justify-between gap-2'>
									<span className='font-black text-xs sm:text-sm uppercase tracking-wider text-[#18181B]'>
										{group.label}
									</span>
									<span className='px-2 py-0.5 rounded-md bg-white border border-[#18181B] text-[10px] font-black text-[#18181B]'>
										{group.items.length} Sesi
									</span>
								</div>
								<div className='divide-y-2 divide-[#18181B]/10'>
									{group.items.map((item, idx) => {
										const jpCount = parseJamPelajaran(item.jam_ke).length || 1;
										return (
											<div
												key={item.id || `${group.key}-${idx}`}
												className='px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2'>
												<div className='flex flex-wrap items-center gap-2 min-w-0'>
													<span className='inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F2CC8F] border border-[#18181B] text-[11px] font-black text-[#18181B] shrink-0'>
														<Clock className='w-3 h-3' strokeWidth={2.5} />
														<span>Jam {item.jam_ke || '-'}</span>
													</span>
													<span className='px-2 py-0.5 rounded-lg bg-[#F6F4EF] border border-[#18181B] text-[11px] font-black uppercase text-[#18181B] shrink-0'>
														{item.kelas}
													</span>
													<span className='text-xs sm:text-sm font-black text-[#18181B] break-words'>
														{item.mapel}
													</span>
												</div>
												<div className='flex items-center gap-1.5 shrink-0'>
													{item.jam_mulai && item.jam_selesai && (
														<span className='text-[10px] font-mono font-bold text-[#18181B]/75 bg-[#F6F4EF] px-2 py-0.5 rounded border border-[#18181B]/25'>
															{String(item.jam_mulai).slice(0, 5)}–{String(item.jam_selesai).slice(0, 5)}
														</span>
													)}
													<span className='text-[10px] font-black font-mono px-2 py-0.5 rounded bg-[#EAF7F0] text-[#2D7A58] border border-[#18181B]'>
														{jpCount} JP
													</span>
												</div>
											</div>
										);
									})}
								</div>
							</div>
						))
					)}
				</div>

				{/* Footer Actions */}
				<div className='px-4 sm:px-6 py-4 bg-[#EDEAE2] border-t-2 border-[#18181B] space-y-3 shrink-0'>
					<label className='flex items-center gap-2.5 cursor-pointer select-none w-fit'>
						<input
							type='checkbox'
							checked={dontShowAgain}
							onChange={(e) => setUserDontShowAgain(e.target.checked)}
							disabled={confirming}
							className='w-4 h-4 accent-[#18181B] border-2 border-[#18181B] rounded cursor-pointer'
						/>
						<span className='text-xs font-bold text-[#18181B]'>
							Jangan tampilkan popup ini lagi saat masuk
						</span>
					</label>

					<div className='flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5'>
						<button
							type='button'
							onClick={handleEditAction}
							disabled={confirming}
							className='w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#F2CC8F] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs sm:text-sm font-black uppercase tracking-wider cursor-pointer disabled:opacity-50'>
							<Pencil className='w-4 h-4' strokeWidth={2.5} />
							<span>Salah, Edit / Ubah</span>
						</button>
						<button
							type='button'
							onClick={handleConfirmAction}
							disabled={confirming}
							className='w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-[#52B788] hover:bg-[#419e73] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all text-xs sm:text-sm font-black uppercase tracking-wider cursor-pointer disabled:opacity-50'>
							<CheckCircle2 className='w-4 h-4' strokeWidth={2.75} />
							<span>{confirming ? 'Menyimpan...' : 'Sudah Benar (Oke)'}</span>
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
