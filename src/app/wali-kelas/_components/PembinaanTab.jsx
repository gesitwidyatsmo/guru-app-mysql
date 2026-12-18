'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
	HeartHandshake,
	Award,
	RefreshCw,
	Plus,
	Search,
	X,
	Copy,
	Printer,
	Edit3,
	Trash2,
	ShieldAlert,
	ExternalLink,
	Sprout,
} from 'lucide-react';

export default function PembinaanTab({
	kelas,
	subTab,
	onChangeSubTab,
	siswaList = [],
	bimbinganList = [],
	bimbinganSummary = {},
	loadingBimbingan = false,
	poinStats = {},
	onRefreshBimbingan,
	onOpenAddModal,
	onOpenEditModal,
	onDeleteBimbingan,
	onCopyWABimbingan,
	onOpenPrintBimbingan,
}) {
	const [searchBimbingan, setSearchBimbingan] = useState('');
	const [statusFilterBimbingan, setStatusFilterBimbingan] = useState('Semua');

	const [searchPoin, setSearchPoin] = useState('');
	const [filterPoinTipe, setFilterPoinTipe] = useState('all'); // 'all' | 'positif' | 'negatif'

	// Map siswa_id -> nis agar tidak menampilkan ID database sebagai NIS
	const siswaNisMap = useMemo(() => {
		const map = new Map();
		(siswaList || []).forEach((s) => {
			map.set(String(s.id), s.nis || '-');
		});
		return map;
	}, [siswaList]);

	const filteredBimbinganList = useMemo(() => {
		let list = bimbinganList || [];
		if (statusFilterBimbingan && statusFilterBimbingan !== 'Semua') {
			list = list.filter((b) => b.status === statusFilterBimbingan);
		}
		if (searchBimbingan.trim()) {
			const q = searchBimbingan.toLowerCase();
			list = list.filter(
				(b) =>
					(b.nama_santri && b.nama_santri.toLowerCase().includes(q)) ||
					(b.jenis_pelanggaran && b.jenis_pelanggaran.toLowerCase().includes(q)) ||
					(b.bentuk_penanganan && b.bentuk_penanganan.toLowerCase().includes(q)) ||
					(b.hasil_catatan && b.hasil_catatan.toLowerCase().includes(q))
			);
		}
		return list;
	}, [bimbinganList, statusFilterBimbingan, searchBimbingan]);

	const filteredPoinLogs = useMemo(() => {
		const logs = poinStats?.recentLogs || [];
		const q = searchPoin.trim().toLowerCase();
		return logs.filter((item) => {
			const isPos = String(item.tipe || '').toLowerCase() === 'positif';
			if (filterPoinTipe === 'positif' && !isPos) return false;
			if (filterPoinTipe === 'negatif' && isPos) return false;
			if (q) {
				const namaMatch = (item.nama_siswa || '').toLowerCase().includes(q);
				const aktMatch = (item.aktifitas || '').toLowerCase().includes(q);
				const ketMatch = (item.keterangan || '').toLowerCase().includes(q);
				if (!namaMatch && !aktMatch && !ketMatch) return false;
			}
			return true;
		});
	}, [poinStats?.recentLogs, filterPoinTipe, searchPoin]);

	const statFilters = [
		{ id: 'Semua', label: 'Total Kasus', value: bimbinganSummary.total || 0 },
		{
			id: 'Menunggu Bimbingan',
			label: 'Menunggu',
			value: bimbinganSummary.menungguBimbingan || 0,
		},
		{ id: 'Sudah Dibina', label: 'Sudah Dibina', value: bimbinganSummary.sudahDibina || 0 },
		{
			id: 'Perlu Panggilan Orang Tua',
			label: 'Panggilan Ortu',
			value: bimbinganSummary.perluPanggilanOrtu || 0,
		},
		{ id: 'Selesai', label: 'Selesai', value: bimbinganSummary.selesai || 0 },
	];

	const getCaseStatusClass = (status) => {
		if (status === 'Selesai') return 'bg-[#52B788]/30 text-[#18181B] border-[#18181B]';
		if (status === 'Sudah Dibina') return 'bg-[#6C91BF]/35 text-[#18181B] border-[#18181B]';
		if (status === 'Perlu Panggilan Orang Tua')
			return 'bg-[#E07A5F] text-[#18181B] border-[#18181B]';
		return 'bg-[#F2CC8F] text-[#18181B] border-[#18181B]';
	};

	return (
		<div className='space-y-5'>
			{/* SEGMENTED SWITCHER */}
			<div className='inline-flex flex-wrap items-center gap-1.5 bg-[#EDEAE2] p-1.5 rounded-2xl border-2 border-[#18181B] w-full sm:w-auto'>
				<button
					type='button'
					onClick={() => onChangeSubTab('bimbingan')}
					className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl font-black text-xs sm:text-sm transition-all flex-1 sm:flex-initial cursor-pointer ${
						subTab === 'bimbingan'
							? 'bg-white text-[#18181B] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B]'
							: 'text-[#18181B]/70 hover:text-[#18181B]'
					}`}>
					<HeartHandshake className='w-4 h-4' />
					<span>Buku Bimbingan ({(bimbinganList || []).length})</span>
				</button>
				<button
					type='button'
					onClick={() => onChangeSubTab('poin')}
					className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl font-black text-xs sm:text-sm transition-all flex-1 sm:flex-initial cursor-pointer ${
						subTab === 'poin'
							? 'bg-white text-[#18181B] border-2 border-[#18181B] shadow-[2px_2px_0_#18181B]'
							: 'text-[#18181B]/70 hover:text-[#18181B]'
					}`}>
					<Award className='w-4 h-4' />
					<span>Log Poin Karakter</span>
				</button>
			</div>

			{/* SUB-TAB 1: BUKU BIMBINGAN & KASUS */}
			{subTab === 'bimbingan' && (
				<div className='space-y-5'>
					{/* COMPACT HEADER & CTA */}
					<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4'>
						<div>
							<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight'>
								Buku Bimbingan & Kasus Santri
							</h2>
							<p className='text-xs font-medium text-[#18181B]/70 mt-0.5'>
								Dokumentasi pembinaan wali kelas yang terintegrasi dengan Kesiswaan dan BK.
							</p>
						</div>
						<div className='flex items-center gap-2 shrink-0'>
							<button
								type='button'
								onClick={onRefreshBimbingan}
								disabled={loadingBimbingan}
								title='Muat ulang daftar bimbingan'
								className='p-2.5 bg-white hover:bg-[#EDEAE2] text-[#18181B] border-2 border-[#18181B] rounded-xl shadow-[2px_2px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer disabled:opacity-50'>
								<RefreshCw className={`w-4 h-4 ${loadingBimbingan ? 'animate-spin' : ''}`} />
							</button>
							<button
								type='button'
								onClick={() => onOpenAddModal()}
								className='inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#52B788] hover:bg-[#45a578] text-[#18181B] border-2 border-[#18181B] rounded-xl font-black text-xs sm:text-sm shadow-[2px_2px_0_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none transition-all cursor-pointer'>
								<Plus className='w-4 h-4' strokeWidth={2.5} />
								<span>Catat Bimbingan</span>
							</button>
						</div>
					</div>

					{/* CLICKABLE STATUS SUMMARY FILTER STRIP */}
					<div className='grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5'>
						{statFilters.map((sf, i) => {
							const active = statusFilterBimbingan === sf.id;
							return (
								<button
									key={sf.id}
									type='button'
									onClick={() => setStatusFilterBimbingan(sf.id)}
									className={`p-3 rounded-xl border-2 border-[#18181B] text-left transition-all cursor-pointer ${
										i === 4 ? 'col-span-2 sm:col-span-1' : ''
									} ${
										active
											? 'bg-[#18181B] text-white shadow-[3px_3px_0_#F2CC8F]'
											: 'bg-white text-[#18181B] hover:bg-[#EDEAE2] shadow-[2px_2px_0_#18181B]'
									}`}>
									<div
										className={`text-[11px] font-extrabold uppercase tracking-wider ${
											active ? 'text-white/80' : 'text-[#18181B]/65'
										}`}>
										{sf.label}
									</div>
									<div className='text-2xl font-black font-mono mt-1'>{sf.value}</div>
								</button>
							);
						})}
					</div>

					{/* TOOLBAR & TABLE */}
					<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] overflow-hidden'>
						<div className='p-4 border-b-2 border-[#18181B] bg-[#F6F4EF] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
							<div className='relative flex-1'>
								<Search className='w-4 h-4 text-[#18181B]/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none' />
								<input
									type='text'
									value={searchBimbingan}
									onChange={(e) => setSearchBimbingan(e.target.value)}
									placeholder='Cari nama santri, pelanggaran, atau hasil pembinaan...'
									className='neo-input !py-2 !pl-9 !pr-8 text-xs sm:text-sm font-bold'
								/>
								{searchBimbingan && (
									<button
										type='button'
										onClick={() => setSearchBimbingan('')}
										aria-label='Hapus pencarian'
										className='absolute right-2.5 top-1/2 -translate-y-1/2 text-[#18181B]/60 hover:text-[#18181B] cursor-pointer'>
										<X className='w-4 h-4' />
									</button>
								)}
							</div>

							<div className='flex items-center gap-2 shrink-0'>
								<select
									value={statusFilterBimbingan}
									onChange={(e) => setStatusFilterBimbingan(e.target.value)}
									className='neo-input !py-2 !w-auto text-xs font-bold bg-white'>
									<option value='Semua'>Semua Status</option>
									<option value='Menunggu Bimbingan'>Menunggu Bimbingan</option>
									<option value='Sudah Dibina'>Sudah Dibina</option>
									<option value='Perlu Panggilan Orang Tua'>Perlu Panggilan Orang Tua</option>
									<option value='Selesai'>Selesai</option>
								</select>
							</div>
						</div>

						{loadingBimbingan ? (
							<div className='py-12 text-center'>
								<div className='inline-block w-7 h-7 border-2 border-[#18181B] border-t-transparent rounded-full animate-spin' />
								<p className='text-xs font-bold text-[#18181B]/70 mt-2'>
									Memuat catatan bimbingan...
								</p>
							</div>
						) : filteredBimbinganList.length === 0 ? (
							<div className='p-8 text-center space-y-3'>
								<Sprout className='w-8 h-8 text-[#2D7A58] mx-auto' />
								<div>
									<p className='font-black text-sm text-[#18181B]'>
										{searchBimbingan || statusFilterBimbingan !== 'Semua'
											? 'Tidak ada catatan yang cocok'
											: 'Belum ada catatan bimbingan'}
									</p>
									<p className='text-xs font-medium text-[#18181B]/70 mt-1 max-w-md mx-auto'>
										{searchBimbingan || statusFilterBimbingan !== 'Semua'
											? 'Coba ubah filter status atau kata kunci pencarian.'
											: 'Catat pembinaan saat ada santri yang membolos, alfa berulang, atau butuh pendampingan.'}
									</p>
								</div>
								{searchBimbingan || statusFilterBimbingan !== 'Semua' ? (
									<button
										type='button'
										onClick={() => {
											setSearchBimbingan('');
											setStatusFilterBimbingan('Semua');
										}}
										className='px-4 py-2 bg-[#EDEAE2] hover:bg-[#F2CC8F] border-2 border-[#18181B] rounded-xl text-xs font-black text-[#18181B] cursor-pointer'>
										Reset Filter
									</button>
								) : (
									<button
										type='button'
										onClick={() => onOpenAddModal()}
										className='px-4 py-2 bg-[#F2CC8F] hover:bg-[#eab86c] border-2 border-[#18181B] rounded-xl text-xs font-black text-[#18181B] shadow-[2px_2px_0_#18181B] cursor-pointer'>
										Catat Bimbingan Pertama
									</button>
								)}
							</div>
						) : (
							<>
								{/* DESKTOP TABLE */}
								<div className='hidden md:block overflow-x-auto'>
									<table className='w-full text-left border-collapse text-xs sm:text-sm'>
										<thead className='bg-[#EDEAE2] border-b-2 border-[#18181B] text-[11px] font-black uppercase tracking-wider text-[#18181B]'>
											<tr>
												<th className='py-3 px-4 w-12 text-center'>No</th>
												<th className='py-3 px-4 whitespace-nowrap'>Tanggal</th>
												<th className='py-3 px-4'>Santri</th>
												<th className='py-3 px-4'>Pelanggaran</th>
												<th className='py-3 px-4'>Pembinaan & Hasil</th>
												<th className='py-3 px-4'>Status</th>
												<th className='py-3 px-4 text-center w-36'>Aksi</th>
											</tr>
										</thead>
										<tbody className='divide-y divide-[#18181B]/10 bg-white'>
											{filteredBimbinganList.map((item, idx) => {
												const nisDisplay =
													item.nis || siswaNisMap.get(String(item.siswa_id)) || '-';
												return (
													<tr key={item.id} className='hover:bg-[#F6F4EF]/70 transition-colors'>
														<td className='py-3 px-4 text-center font-mono font-bold text-[#18181B]/70'>
															{idx + 1}
														</td>
														<td className='py-3 px-4 font-mono text-xs font-bold whitespace-nowrap'>
															{item.tanggal_bimbingan}
														</td>
														<td className='py-3 px-4'>
															<div className='font-black text-[#18181B]'>{item.nama_santri}</div>
															<div className='text-[11px] font-mono text-[#18181B]/60'>
																NIS {nisDisplay}
															</div>
														</td>
														<td className='py-3 px-4'>
															<div className='font-bold text-[#B44A2D]'>
																{item.jenis_pelanggaran}
															</div>
															<div className='text-[11px] font-mono text-[#18181B]/65 mt-0.5'>
																Akumulasi: {item.jumlah_alpa}x
															</div>
														</td>
														<td className='py-3 px-4 max-w-xs'>
															<div className='line-clamp-2 text-xs font-medium text-[#18181B]'>
																<span className='font-bold'>Bina:</span> {item.bentuk_penanganan}
															</div>
															<div className='line-clamp-2 text-[11px] text-[#18181B]/70 mt-0.5'>
																<span className='font-bold'>Hasil:</span> {item.hasil_catatan}
															</div>
														</td>
														<td className='py-3 px-4 whitespace-nowrap'>
															<span
																className={`inline-block px-2 py-0.5 text-[11px] font-black rounded-md border ${getCaseStatusClass(
																	item.status
																)}`}>
																{item.status}
															</span>
															{item.rekomendasi_tindak_lanjut && (
																<div className='text-[11px] font-semibold text-[#18181B]/65 mt-1'>
																	{item.rekomendasi_tindak_lanjut}
																</div>
															)}
														</td>
														<td className='py-3 px-4'>
															<div className='flex items-center justify-center gap-1.5'>
																<button
																	type='button'
																	onClick={() => onCopyWABimbingan(item)}
																	title='Salin format teks WhatsApp'
																	className='p-1.5 bg-[#52B788]/25 hover:bg-[#52B788]/45 text-[#18181B] border border-[#18181B] rounded-lg cursor-pointer'>
																	<Copy className='w-3.5 h-3.5' />
																</button>
																<button
																	type='button'
																	onClick={() => onOpenPrintBimbingan(item)}
																	title='Pratinjau & Cetak Dokumen A4'
																	className='p-1.5 bg-[#F2CC8F] hover:bg-[#eab86c] text-[#18181B] border border-[#18181B] rounded-lg cursor-pointer'>
																	<Printer className='w-3.5 h-3.5' />
																</button>
																<button
																	type='button'
																	onClick={() => onOpenEditModal(item)}
																	title='Edit catatan'
																	className='p-1.5 bg-[#6C91BF]/30 hover:bg-[#6C91BF]/50 text-[#18181B] border border-[#18181B] rounded-lg cursor-pointer'>
																	<Edit3 className='w-3.5 h-3.5' />
																</button>
																<button
																	type='button'
																	onClick={() => onDeleteBimbingan(item.id, item.nama_santri)}
																	title='Hapus catatan'
																	className='p-1.5 bg-[#E07A5F]/30 hover:bg-[#E07A5F]/55 text-[#18181B] border border-[#18181B] rounded-lg cursor-pointer'>
																	<Trash2 className='w-3.5 h-3.5' />
																</button>
															</div>
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>

								{/* MOBILE CARD LIST */}
								<div className='md:hidden divide-y divide-[#18181B]/15'>
									{filteredBimbinganList.map((item) => {
										const nisDisplay =
											item.nis || siswaNisMap.get(String(item.siswa_id)) || '-';
										return (
											<div key={item.id} className='p-4 space-y-2.5'>
												<div className='flex items-start justify-between gap-2'>
													<div className='min-w-0'>
														<div className='font-black text-sm text-[#18181B] truncate'>
															{item.nama_santri}
														</div>
														<div className='text-[11px] font-mono text-[#18181B]/60'>
															NIS {nisDisplay} · {item.tanggal_bimbingan}
														</div>
													</div>
													<span
														className={`px-2 py-0.5 text-[10px] font-black rounded-md border shrink-0 ${getCaseStatusClass(
															item.status
														)}`}>
														{item.status}
													</span>
												</div>
												<div className='text-xs font-bold text-[#B44A2D]'>
													{item.jenis_pelanggaran} ({item.jumlah_alpa}x)
												</div>
												<div className='text-xs text-[#18181B]/80 space-y-0.5'>
													<p>
														<span className='font-bold text-[#18181B]'>Bina:</span>{' '}
														{item.bentuk_penanganan}
													</p>
													<p>
														<span className='font-bold text-[#18181B]'>Hasil:</span>{' '}
														{item.hasil_catatan}
													</p>
												</div>
												<div className='flex items-center justify-end gap-1.5 pt-1'>
													<button
														type='button'
														onClick={() => onCopyWABimbingan(item)}
														className='px-2.5 py-1.5 bg-[#52B788]/25 border border-[#18181B] rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer'>
														<Copy className='w-3 h-3' />
														<span>WA</span>
													</button>
													<button
														type='button'
														onClick={() => onOpenPrintBimbingan(item)}
														className='px-2.5 py-1.5 bg-[#F2CC8F] border border-[#18181B] rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer'>
														<Printer className='w-3 h-3' />
														<span>Cetak</span>
													</button>
													<button
														type='button'
														onClick={() => onOpenEditModal(item)}
														className='px-2.5 py-1.5 bg-[#6C91BF]/30 border border-[#18181B] rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer'>
														<Edit3 className='w-3 h-3' />
														<span>Edit</span>
													</button>
													<button
														type='button'
														onClick={() => onDeleteBimbingan(item.id, item.nama_santri)}
														className='p-1.5 bg-[#E07A5F]/30 border border-[#18181B] rounded-lg cursor-pointer'
														aria-label='Hapus catatan'>
														<Trash2 className='w-3.5 h-3.5' />
													</button>
												</div>
											</div>
										);
									})}
								</div>
							</>
						)}
					</div>
				</div>
			)}

			{/* SUB-TAB 2: LOG POIN KARAKTER */}
			{subTab === 'poin' && (
				<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[3px_3px_0_#18181B] overflow-hidden'>
					<div className='p-5 border-b-2 border-[#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-4'>
						<div>
							<h2 className='text-lg sm:text-xl font-black text-[#18181B] tracking-tight'>
								Catatan Karakter & Poin Siswa
							</h2>
							<p className='text-xs font-medium text-[#18181B]/70 mt-0.5'>
								Ringkasan log poin terbaru rombel {kelas.nama_kelas} pada periode aktif.
							</p>
						</div>
						<div className='flex flex-wrap items-center gap-2 shrink-0'>
							<span className='px-2.5 py-1.5 rounded-lg bg-[#52B788]/25 border border-[#18181B] font-mono text-xs font-black text-[#18181B]'>
								+{poinStats.totalPositif || 0}
							</span>
							<span className='px-2.5 py-1.5 rounded-lg bg-[#E07A5F]/30 border border-[#18181B] font-mono text-xs font-black text-[#18181B]'>
								-{poinStats.totalNegatif || 0}
							</span>
							<Link
								href={`/kelas/${kelas.id}/poin`}
								className='inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#18181B] hover:bg-[#E07A5F] text-white hover:text-[#18181B] border-2 border-[#18181B] text-xs font-black shadow-[2px_2px_0_#18181B] transition-colors'>
								<ShieldAlert className='w-3.5 h-3.5' />
								<span>Kelola & Catat Poin</span>
								<ExternalLink className='w-3 h-3' />
							</Link>
						</div>
					</div>

					{/* FILTER POIN */}
					<div className='p-4 bg-[#F6F4EF] border-b-2 border-[#18181B] flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
						<div className='relative flex-1'>
							<Search className='w-4 h-4 text-[#18181B]/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none' />
							<input
								type='text'
								value={searchPoin}
								onChange={(e) => setSearchPoin(e.target.value)}
								placeholder='Cari nama siswa atau aktivitas poin...'
								className='neo-input !py-2 !pl-9 text-xs sm:text-sm font-bold'
							/>
						</div>
						<div className='flex items-center gap-1.5'>
							{[
								{ id: 'all', label: 'Semua' },
								{ id: 'positif', label: 'Prestasi (+)' },
								{ id: 'negatif', label: 'Pelanggaran (-)' },
							].map((opt) => (
								<button
									key={opt.id}
									type='button'
									onClick={() => setFilterPoinTipe(opt.id)}
									className={`px-3 py-2 rounded-xl border-2 border-[#18181B] text-xs font-black transition-colors cursor-pointer ${
										filterPoinTipe === opt.id
											? 'bg-[#18181B] text-white'
											: 'bg-white text-[#18181B] hover:bg-[#EDEAE2]'
									}`}>
									{opt.label}
								</button>
							))}
						</div>
					</div>

					<div className='p-4 sm:p-5'>
						{filteredPoinLogs.length > 0 ? (
							<div className='space-y-2.5'>
								{filteredPoinLogs.map((item) => {
									const isPos = String(item.tipe || '').toLowerCase() === 'positif';
									return (
										<div
											key={item.id}
											className='p-3.5 bg-[#F6F4EF] border-2 border-[#18181B] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
											<div className='space-y-1 min-w-0'>
												<div className='flex flex-wrap items-center gap-2'>
													<span
														className={`px-2 py-0.5 text-[10px] font-black uppercase rounded border border-[#18181B] ${
															isPos ? 'bg-[#52B788]/35 text-[#18181B]' : 'bg-[#E07A5F]/40 text-[#18181B]'
														}`}>
														{item.tipe}
													</span>
													<span className='font-black text-sm text-[#18181B]'>
														{item.nama_siswa}
													</span>
												</div>
												<p className='text-xs font-bold text-[#18181B]/85'>{item.aktifitas}</p>
												{item.keterangan && (
													<p className='text-[11px] text-[#18181B]/65 italic'>
														&ldquo;{item.keterangan}&rdquo;
													</p>
												)}
											</div>
											<div className='flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0'>
												<span
													className={`font-mono text-sm font-black px-2.5 py-1 rounded-lg border-2 border-[#18181B] ${
														isPos ? 'bg-[#52B788] text-[#18181B]' : 'bg-[#E07A5F] text-[#18181B]'
													}`}>
													{isPos ? `+${item.poin}` : `-${item.poin}`}
												</span>
												<span className='text-[11px] font-mono font-bold text-[#18181B]/60'>
													{item.tanggal}
												</span>
											</div>
										</div>
									);
								})}
								{(poinStats.totalLog || 0) > 10 && (
									<div className='pt-2 text-center'>
										<Link
											href={`/kelas/${kelas.id}/poin`}
											className='inline-flex items-center gap-1.5 text-xs font-black text-[#18181B] underline underline-offset-4'>
											<span>Lihat seluruh {poinStats.totalLog} log poin kelas</span>
											<ExternalLink className='w-3.5 h-3.5' />
										</Link>
									</div>
								)}
							</div>
						) : (
							<div className='py-8 text-center text-xs sm:text-sm font-bold text-[#18181B]/60 bg-[#F6F4EF] border-2 border-dashed border-[#18181B]/25 rounded-xl'>
								{(poinStats.recentLogs || []).length === 0
									? 'Belum ada catatan poin perilaku siswa di kelas ini.'
									: 'Tidak ada log poin yang sesuai dengan filter.'}
							</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
