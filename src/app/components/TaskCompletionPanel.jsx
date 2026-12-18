'use client';

import { useState } from 'react';
import {
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	Eraser,
	Users,
} from 'lucide-react';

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
		<div className={`border-2 border-[#18181B] rounded-2xl bg-white shadow-[3px_3px_0px_0px_#18181B] overflow-hidden ${className}`}>
			{/* Header Ringkasan */}
			<div className='bg-[#EDEAE2] px-4 py-3 border-b-2 border-[#18181B] flex flex-wrap items-center justify-between gap-2.5'>
				<div className='flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0'>
					<span className='font-black text-xs sm:text-sm text-[#18181B] inline-flex items-center gap-1.5 mr-1'>
						<Users className='w-4 h-4 shrink-0' strokeWidth={2.5} />
						<span className='truncate'>Monitor Siswa{taskTitle ? `: ${taskTitle}` : ''}</span>
					</span>
					<span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border border-[#18181B] text-[#18181B] ${unscoredCount === 0 ? 'bg-[#52B788]' : 'bg-white'}`}>
						Ternilai {gradedCount}/{activeTotal}
					</span>
					<span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border border-[#18181B] text-[#18181B] ${unscoredCount > 0 ? 'bg-[#F2CC8F]' : 'bg-[#F6F4EF] opacity-75'}`}>
						Belum: {unscoredCount}
					</span>
					<span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border border-[#18181B] text-[#18181B] ${belowKkmCount > 0 ? 'bg-[#E07A5F]' : 'bg-[#52B788]'}`}>
						&lt; KKM ({kkm}): {belowKkmCount}
					</span>
				</div>

				<div className='flex items-center gap-2 shrink-0'>
					{!readOnly && onFillEmptyZero && unscoredCount > 0 && (
						<button
							type='button'
							onClick={onFillEmptyZero}
							className='px-2.5 py-1.5 min-h-[36px] bg-white hover:bg-[#F2CC8F] text-[#18181B] font-black text-[11px] uppercase border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0px_0px_#18181B] transition-all cursor-pointer inline-flex items-center gap-1'>
							<Eraser className='w-3.5 h-3.5' strokeWidth={2.5} />
							<span>Kosong = 0</span>
						</button>
					)}
					<button
						type='button'
						onClick={() => setExpanded((prev) => !prev)}
						className='px-3 py-1.5 min-h-[36px] bg-[#18181B] hover:bg-[#18181B]/85 text-white font-black text-[11px] uppercase border-2 border-[#18181B] rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1'>
						<span>{isOpen ? 'Tutup' : 'Lihat Nama'}</span>
						{isOpen ? <ChevronUp className='w-3.5 h-3.5' strokeWidth={2.5} /> : <ChevronDown className='w-3.5 h-3.5' strokeWidth={2.5} />}
					</button>
				</div>
			</div>

			{/* Isi 2 Kolom: Belum Dinilai & Di Bawah KKM */}
			{isOpen && (
				<div className='grid grid-cols-1 md:grid-cols-2 divide-y-2 md:divide-y-0 md:divide-x-2 divide-[#18181B]'>
					{/* Kolom Belum Dinilai */}
					<div className='p-3.5 bg-white space-y-2'>
						<h3 className='text-xs font-black uppercase tracking-wider text-[#18181B] flex items-center gap-1.5'>
							<span className='inline-block w-2.5 h-2.5 rounded-sm bg-[#F2CC8F] border border-[#18181B]' />
							<span>Belum Dinilai ({unscoredCount} Siswa)</span>
						</h3>
						{unscoredStudents.length === 0 ? (
							<p className='text-xs font-bold text-[#2D7A58] bg-[#EAF7F0] border-2 border-[#52B788] rounded-xl px-3 py-2 inline-flex items-center gap-1.5 w-full'>
								<CheckCircle2 className='w-4 h-4 shrink-0' strokeWidth={2.5} />
								<span>Semua siswa aktif sudah memiliki nilai.</span>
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
										className={`px-2.5 py-1 text-[11px] font-bold border border-[#18181B] rounded-lg bg-[#FBF5E6] text-[#18181B] text-left ${
											onSelectStudent ? 'hover:bg-[#F2CC8F] shadow-[1px_1px_0px_0px_#18181B] cursor-pointer' : 'cursor-default'
										}`}>
										{s.nama_lengkap}
									</button>
								))}
							</div>
						)}
					</div>

					{/* Kolom Masih Di Bawah KKM */}
					<div className='p-3.5 bg-white space-y-2'>
						<h3 className='text-xs font-black uppercase tracking-wider text-[#18181B] flex items-center gap-1.5'>
							<span className='inline-block w-2.5 h-2.5 rounded-sm bg-[#E07A5F] border border-[#18181B]' />
							<span>Di Bawah KKM &lt; {kkm} ({belowKkmCount} Siswa)</span>
						</h3>
						{belowKkmStudents.length === 0 ? (
							<p className='text-xs font-bold text-[#2D7A58] bg-[#EAF7F0] border-2 border-[#52B788] rounded-xl px-3 py-2 inline-flex items-center gap-1.5 w-full'>
								<CheckCircle2 className='w-4 h-4 shrink-0' strokeWidth={2.5} />
								<span>Tidak ada siswa aktif di bawah KKM ({kkm}).</span>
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
										className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold border border-[#18181B] rounded-lg bg-[#FBEAE4] text-[#18181B] text-left ${
											onSelectStudent ? 'hover:bg-[#E07A5F]/45 shadow-[1px_1px_0px_0px_#18181B] cursor-pointer' : 'cursor-default'
										}`}>
										<span>{s.nama_lengkap}</span>
										<span className='px-1.5 py-0.2 rounded bg-[#E07A5F] text-[#18181B] text-[10px] font-black border border-[#18181B]'>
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
