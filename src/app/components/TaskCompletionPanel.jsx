'use client';

import { useState } from 'react';

/**
 * Panel ringkasan ketuntasan tugas untuk siswa aktif:
 * menampilkan daftar siswa yang belum dinilai serta siswa yang nilainya masih di bawah KKM.
 */
export default function TaskCompletionPanel({
	summary,
	taskTitle = '',
	onSelectStudent = null,
	onFillEmptyZero = null,
	className = '',
	readOnly = false,
}) {
	const hasIssues = Boolean(summary && (summary.unscoredCount > 0 || summary.belowKkmCount > 0));
	const [expanded, setExpanded] = useState(hasIssues);

	if (!summary || summary.activeTotal === 0) return null;

	const {
		kkm,
		activeTotal,
		gradedCount,
		unscoredCount,
		belowKkmCount,
		unscoredStudents = [],
		belowKkmStudents = [],
	} = summary;

	const isOpen = expanded;

	return (
		<div className={`border-4 border-[#0D0D0D] bg-white shadow-[5px_5px_0px_0px_#0D0D0D] overflow-hidden ${className}`}>
			{/* Header Ringkasan */}
			<div className='bg-[#FFF5F0] px-4 py-3 border-b-2 border-[#0D0D0D] flex flex-wrap items-center justify-between gap-2'>
				<div className='flex flex-wrap items-center gap-2 min-w-0'>
					<span className='font-black text-xs sm:text-sm uppercase tracking-wider text-[#0D0D0D]'>
						Monitor Siswa{taskTitle ? `: ${taskTitle}` : ''}
					</span>
					<span className={`px-2 py-0.5 text-[11px] font-black border-2 border-[#0D0D0D] ${unscoredCount === 0 ? 'bg-[#A3E635] text-[#0D0D0D]' : 'bg-white text-[#0D0D0D]'}`}>
						Ternilai {gradedCount}/{activeTotal}
					</span>
					<span className={`px-2 py-0.5 text-[11px] font-black border-2 border-[#0D0D0D] ${unscoredCount > 0 ? 'bg-[#F5C518] text-[#0D0D0D]' : 'bg-gray-100 text-gray-600'}`}>
						Belum Dinilai: {unscoredCount}
					</span>
					<span className={`px-2 py-0.5 text-[11px] font-black border-2 border-[#0D0D0D] ${belowKkmCount > 0 ? 'bg-[#E8451A] text-white' : 'bg-[#00A693] text-white'}`}>
						&lt; KKM ({kkm}): {belowKkmCount}
					</span>
				</div>

				<div className='flex items-center gap-2 shrink-0'>
					{!readOnly && onFillEmptyZero && unscoredCount > 0 && (
						<button
							type='button'
							onClick={onFillEmptyZero}
							className='px-2.5 py-1 bg-white hover:bg-[#F5C518] text-[#0D0D0D] font-black text-[11px] uppercase border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] transition-all cursor-pointer'>
							0️⃣ Isi Kosong = 0
						</button>
					)}
					<button
						type='button'
						onClick={() => setExpanded((prev) => !prev)}
						className='px-2.5 py-1 bg-[#0D0D0D] text-white font-black text-[11px] uppercase border-2 border-[#0D0D0D] hover:bg-gray-800 transition-colors cursor-pointer'>
						{isOpen ? 'Tutup Rincian ▲' : 'Lihat Nama ▼'}
					</button>
				</div>
			</div>

			{/* Isi 2 Kolom: Belum Dinilai & Di Bawah KKM */}
			{isOpen && (
				<div className='grid grid-cols-1 md:grid-cols-2 divide-y-2 md:divide-y-0 md:divide-x-2 divide-[#0D0D0D]'>
					{/* Kolom Belum Dinilai */}
					<div className='p-3.5 bg-white space-y-2'>
						<div className='flex items-center justify-between'>
							<h3 className='text-xs font-black uppercase tracking-wider text-[#0D0D0D] flex items-center gap-1.5'>
								<span className='inline-block w-2.5 h-2.5 bg-[#F5C518] border border-[#0D0D0D]'></span>
								<span>Belum Dinilai ({unscoredCount} Siswa)</span>
							</h3>
						</div>
						{unscoredStudents.length === 0 ? (
							<p className='text-xs font-bold text-[#00A693] bg-[#00A693]/10 border-2 border-[#00A693] px-3 py-2'>
								✓ Semua siswa aktif sudah memiliki nilai.
							</p>
						) : (
							<div className='flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1'>
								{unscoredStudents.map((s) => (
									<button
										key={s.id}
										type='button'
										disabled={!onSelectStudent}
										onClick={() => onSelectStudent && onSelectStudent(s)}
										title={onSelectStudent ? `Klik untuk input/cari ${s.nama_lengkap}` : s.nama_lengkap}
										className={`px-2 py-1 text-[11px] font-bold border-2 border-[#0D0D0D] bg-[#FEF08A] text-[#0D0D0D] text-left ${
											onSelectStudent ? 'hover:bg-[#F5C518] shadow-[1px_1px_0px_0px_#0D0D0D] cursor-pointer' : 'cursor-default'
										}`}>
										{s.nama_lengkap}
									</button>
								))}
							</div>
						)}
					</div>

					{/* Kolom Masih Di Bawah KKM */}
					<div className='p-3.5 bg-white space-y-2'>
						<div className='flex items-center justify-between'>
							<h3 className='text-xs font-black uppercase tracking-wider text-[#0D0D0D] flex items-center gap-1.5'>
								<span className='inline-block w-2.5 h-2.5 bg-[#E8451A] border border-[#0D0D0D]'></span>
								<span>Di Bawah KKM &lt; {kkm} ({belowKkmCount} Siswa)</span>
							</h3>
						</div>
						{belowKkmStudents.length === 0 ? (
							<p className='text-xs font-bold text-[#00A693] bg-[#00A693]/10 border-2 border-[#00A693] px-3 py-2'>
								✓ Tidak ada siswa aktif di bawah KKM ({kkm}).
							</p>
						) : (
							<div className='flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1'>
								{belowKkmStudents.map((s) => (
									<button
										key={s.id}
										type='button'
										disabled={!onSelectStudent}
										onClick={() => onSelectStudent && onSelectStudent(s)}
										title={onSelectStudent ? `Klik untuk perbaiki nilai ${s.nama_lengkap}` : s.nama_lengkap}
										className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-bold border-2 border-[#0D0D0D] bg-rose-50 text-[#0D0D0D] text-left ${
											onSelectStudent ? 'hover:bg-rose-200 shadow-[1px_1px_0px_0px_#0D0D0D] cursor-pointer' : 'cursor-default'
										}`}>
										<span>{s.nama_lengkap}</span>
										<span className='px-1.5 py-0.2 bg-[#E8451A] text-white text-[10px] font-black border border-[#0D0D0D]'>
											{s.nilai}
										</span>
									</button>
								))}
							</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
