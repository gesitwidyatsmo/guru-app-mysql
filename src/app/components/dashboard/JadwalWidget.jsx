import Link from 'next/link';
import { checkJamOverlap } from '@/lib/absensiUtils';

const isJurnalFilled = (jadwal, jurnalHariIni = []) => {
	if (!jurnalHariIni || jurnalHariIni.length === 0) return false;

	const targetKelas = String(jadwal.kelas || '').trim().toLowerCase();
	const targetMapel = String(jadwal.mapel || '').trim().toLowerCase();

	return jurnalHariIni.some((jurnal) => {
		const k = String(jurnal.kelas || '').trim().toLowerCase();
		const m = String(jurnal.mapel || '').trim().toLowerCase();

		if (k !== targetKelas || m !== targetMapel) return false;

		// Jika kedua entri memiliki data jam_ke, cek apakah jam pelajarannya bertabrakan / beririsan
		if (jurnal.jam_ke && jadwal.jam_ke) {
			const overlap = checkJamOverlap(jurnal.jam_ke, jadwal.jam_ke);
			return overlap.isOverlap;
		}

		return true;
	});
};

export default function JadwalWidget({
	jadwalHariIni = [],
	hariIni,
	jurnalHariIni = [],
	isJadwalVerified = true,
	onOpenVerifyModal = null,
}) {
	return (
		<div className='bg-white border-[3px] border-[#18181B] shadow-[6px_6px_0px_0px_#18181B] rounded-2xl p-5 sm:p-6 mb-8'>
			<div className='flex flex-wrap items-center justify-between mb-6 border-b-2 border-[#18181B] pb-4 gap-3'>
				<h2 className='text-lg sm:text-2xl font-black text-[#18181B] flex items-center gap-3 uppercase tracking-wider'>
					<span className='bg-[#F2CC8F] border-2 border-[#18181B] p-2 rounded-lg shadow-[2px_2px_0px_0px_#18181B]'>📅</span>
					Jadwal Hari Ini
					<span className='text-sm hidden lg:block font-bold text-[#18181B] border-2 border-[#18181B] bg-[#F6F4EF] rounded-lg px-2.5 py-1 shadow-[2px_2px_0px_0px_#18181B]'>({hariIni})</span>
				</h2>
				<div className='flex flex-wrap items-center gap-2'>
					{onOpenVerifyModal && (
						<button
							type='button'
							onClick={onOpenVerifyModal}
							className={`border-2 border-[#18181B] font-black px-3 py-2 rounded-xl shadow-[3px_3px_0px_0px_#18181B] hover:shadow-none hover:translate-x-[2px] hover:translate-y-[2px] transition-all text-xs sm:text-sm whitespace-nowrap cursor-pointer ${
								isJadwalVerified
									? 'bg-[#EAF7F0] text-[#18181B] hover:bg-[#52B788]'
									: 'bg-[#F2CC8F] text-[#18181B] hover:bg-[#E07A5F]'
							}`}>
							{isJadwalVerified ? '✓ Cek Jadwal' : '⚠ Konfirmasi Jadwal'}
						</button>
					)}
					<Link
						href='/jadwal'
						className='bg-[#18181B] text-white border-2 border-[#18181B] font-bold px-3.5 py-2 rounded-xl shadow-[3px_3px_0px_0px_#18181B] flex items-center gap-2 hover:bg-[#F2CC8F] hover:text-[#18181B] hover:shadow-none hover:translate-x-[2px] hover:translate-y-[2px] transition-all text-xs sm:text-sm whitespace-nowrap'>
						Lihat Semua
						<svg
							className='w-4 h-4'
							fill='none'
							stroke='currentColor'
							viewBox='0 0 24 24'>
							<path
								strokeLinecap='round'
								strokeLinejoin='round'
								strokeWidth={2.5}
								d='M9 5l7 7-7 7'
							/>
						</svg>
					</Link>
				</div>
			</div>
			{jadwalHariIni.length > 0 ? (
				<div className='space-y-4'>
					{jadwalHariIni.map((jadwal) => {
						const isFilled = isJurnalFilled(jadwal, jurnalHariIni);
						return (
							<div
								key={jadwal.id}
								className='flex flex-col sm:flex-row sm:items-center gap-4 p-4 sm:p-5 rounded-xl border-2 border-[#18181B] bg-[#F6F4EF] hover:bg-[#EDEAE2] transition-all shadow-[3px_3px_0px_0px_#18181B] hover:shadow-[5px_5px_0px_0px_#18181B] hover:-translate-y-0.5'>
								<div className='flex items-center gap-4 sm:w-56 flex-shrink-0 sm:border-r-2 border-[#18181B] sm:pr-4'>
									<div className={`w-3.5 h-12 rounded-md border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] ${isFilled ? 'bg-[#52B788]' : 'bg-[#6C91BF]'}`}></div>
									<div>
										<p className='font-black text-lg sm:text-xl text-[#18181B] font-mono'>
											{jadwal.jam_mulai.slice(0, 5)} - {jadwal.jam_selesai.slice(0, 5)}
										</p>
										<p className='text-[11px] font-black text-[#18181B] uppercase border-2 border-[#18181B] bg-[#F2CC8F] px-2 py-0.5 rounded-md shadow-[2px_2px_0px_0px_#18181B] inline-block mt-1'>Mulai</p>
									</div>
								</div>
								<div className='flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pl-0 sm:pl-2'>
									<div>
										<h3 className='font-black text-[#18181B] text-xl sm:text-2xl uppercase tracking-wide decoration-4 decoration-[#F2CC8F] underline-offset-4 hover:underline transition-colors'>{jadwal.mapel}</h3>
										<div className='flex flex-wrap items-center gap-2 mt-2'>
											<p className='text-[#18181B] font-bold text-xs sm:text-sm flex items-center gap-2 border-2 border-[#18181B] bg-white px-3 py-1 rounded-lg shadow-[2px_2px_0px_0px_#18181B] w-max'>
												<svg
													className='w-4 h-4'
													fill='none'
													stroke='currentColor'
													viewBox='0 0 24 24'>
													<path
														strokeLinecap='round'
														strokeLinejoin='round'
														strokeWidth={2.5}
														d='M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4'
													/>
												</svg>
												KELAS {jadwal.kelas}
											</p>
											{jadwal.jam_ke && (
												<span className='text-xs font-black uppercase border-2 border-[#18181B] bg-white px-2.5 py-1 rounded-lg shadow-[2px_2px_0px_0px_#18181B] text-[#18181B]'>
													Jam Ke-{jadwal.jam_ke}
												</span>
											)}
										</div>
									</div>

									{/* Status Keterangan Jurnal */}
									<div className='flex-shrink-0'>
										{isFilled ? (
											<span className='inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-black rounded-xl border-2 border-[#18181B] bg-[#52B788] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] uppercase tracking-wide'>
												<span className='text-base leading-none font-black'>✓</span>
												Sudah Mengisi Jurnal
											</span>
										) : (
											<span className='inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-black rounded-xl border-2 border-[#18181B] bg-[#EDEAE2] text-[#18181B] shadow-[3px_3px_0px_0px_#18181B] uppercase tracking-wide'>
												<span className='text-base leading-none'>⏳</span>
												Belum Mengisi Jurnal
											</span>
										)}
									</div>
								</div>
							</div>
						);
					})}
				</div>
			) : (
				<div className='text-center py-10 sm:py-12 bg-[#F6F4EF] rounded-2xl border-2 border-[#18181B] shadow-[4px_4px_0px_0px_#18181B]'>
					<div className='text-5xl sm:text-6xl mb-4 inline-block'>☕</div>
					<p className='text-[#18181B] font-black uppercase text-lg sm:text-xl'>Tidak ada jadwal mengajar hari ini</p>
					<p className='text-sm sm:text-base font-bold text-[#18181B] border-2 border-[#18181B] bg-[#F2CC8F] inline-block px-4 py-1 rounded-full shadow-[2px_2px_0px_0px_#18181B] mt-3'>
						Selamat beristirahat atau mengerjakan tugas lainnya!
					</p>
				</div>
			)}
		</div>
	);
}
