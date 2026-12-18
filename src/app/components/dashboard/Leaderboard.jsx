import Link from 'next/link';

export default function Leaderboard({ leaderboard }) {
	return (
		<div className='grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 mb-8'>
			{/* Top Positif */}
			<div className='neo-card relative overflow-hidden'>
				<h2 className='text-xl sm:text-2xl font-black text-[#18181B] mb-4 flex items-center gap-2'>
					<span className='text-2xl'>🌟</span>
					Bintang Kelas
				</h2>
				{leaderboard.topPositif.length > 0 ? (
					<div className='space-y-3'>
						{leaderboard.topPositif.map((siswa, idx) => (
							<div
								key={siswa.id}
								className='flex items-center gap-3 p-3 bg-[#F6F4EF] hover:bg-[#52B788]/15 border-2 border-[#18181B] rounded-xl transition-all shadow-[2px_2px_0px_0px_#18181B] hover:shadow-[3px_3px_0px_0px_#18181B]'>
								<div
									className={`w-8 h-8 rounded-full border-2 border-[#18181B] flex items-center justify-center font-black text-sm ${idx === 0 ? 'bg-[#F2CC8F] text-[#18181B]' : idx === 1 ? 'bg-[#E4E4E7] text-[#18181B]' : idx === 2 ? 'bg-[#EDEAE2] text-[#18181B]' : 'bg-white text-[#18181B]'}`}>
									{idx + 1}
								</div>
								<div className='flex-1 min-w-0'>
									<Link
										href={`/siswa/${siswa.id}`}
										className='font-bold text-[#18181B] text-sm hover:text-[#6C91BF] transition-colors truncate block'>
										{siswa.nama_lengkap}
									</Link>
									<p className='text-xs font-medium text-[#18181B]/70'>{siswa.kelas}</p>
								</div>
								<div className='bg-[#52B788] border-2 border-[#18181B] text-[#18181B] px-3 py-1 rounded-full font-black text-xs sm:text-sm font-mono'>+{siswa.poinPositif}</div>
							</div>
						))}
					</div>
				) : (
					<p className='text-sm text-[#18181B]/70 italic text-center py-4 bg-[#F6F4EF] rounded-xl border-2 border-[#18181B]/20'>Belum ada siswa dengan poin positif.</p>
				)}
			</div>

			{/* Top Negatif */}
			<div className='neo-card relative overflow-hidden'>
				<h2 className='text-xl sm:text-2xl font-black text-[#18181B] mb-4 flex items-center gap-2'>
					<span className='text-2xl'>⚠️</span>
					Perhatian Khusus
				</h2>
				{leaderboard.topNegatif.length > 0 ? (
					<div className='space-y-3'>
						{leaderboard.topNegatif.map((siswa, idx) => (
							<div
								key={siswa.id}
								className='flex items-center gap-3 p-3 bg-[#F6F4EF] hover:bg-[#E07A5F]/15 border-2 border-[#18181B] rounded-xl transition-all shadow-[2px_2px_0px_0px_#18181B] hover:shadow-[3px_3px_0px_0px_#18181B]'>
								<div className='w-8 h-8 rounded-full border-2 border-[#18181B] flex items-center justify-center font-black text-sm bg-[#EDEAE2] text-[#18181B]'>{idx + 1}</div>
								<div className='flex-1 min-w-0'>
									<Link
										href={`/siswa/${siswa.id}`}
										className='font-bold text-[#18181B] text-sm hover:text-[#E07A5F] transition-colors truncate block'>
										{siswa.nama_lengkap}
									</Link>
									<p className='text-xs font-medium text-[#18181B]/70'>{siswa.kelas}</p>
								</div>
								<div className='bg-[#E07A5F] border-2 border-[#18181B] text-[#18181B] px-3 py-1 rounded-full font-black text-xs sm:text-sm font-mono'>-{siswa.poinNegatif}</div>
							</div>
						))}
					</div>
				) : (
					<p className='text-sm text-[#18181B]/70 italic text-center py-4 bg-[#F6F4EF] rounded-xl border-2 border-[#18181B]/20'>Sempurna! Tidak ada siswa dengan pelanggaran.</p>
				)}
			</div>
		</div>
	);
}
