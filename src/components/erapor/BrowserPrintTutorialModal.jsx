'use client';

import { useState } from 'react';
import { Printer, X, AlertTriangle, CheckCircle2, HelpCircle, SlidersHorizontal } from 'lucide-react';

/**
 * Modal tutorial visual pengaturan dialog Print Browser (Chrome / Edge / Opera)
 * untuk membantu guru mengatur More settings (Margins & Scale Default, unceklis
 * Two-sided & Options) serta mengkalibrasi pergeseran +3 s.d. +3.5 mm pada kertas rapor 216x300mm.
 */
export default function BrowserPrintTutorialModal({
	isOpen,
	onClose,
	onProceedPrint,
	isA4Compensation,
	offsetXMm,
	offsetYMm,
	onEnableA4Mode,
	onAdjustOffsetX,
}) {
	const [dontShowAgain, setDontShowAgain] = useState(false);

	if (!isOpen) return null;

	const handleConfirm = () => {
		onProceedPrint(dontShowAgain);
	};

	return (
		<div
			role='dialog'
			aria-modal='true'
			aria-labelledby='print-tutorial-title'
			className='fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 overflow-y-auto print:hidden'>
			<div className='w-full max-w-4xl bg-white border-4 border-black rounded-2xl shadow-[8px_8px_0px_0px_#000] overflow-hidden my-auto'>
				{/* Header Modal */}
				<div className='flex items-center justify-between gap-3 px-5 py-3.5 bg-yellow-300 border-b-3 border-black'>
					<div className='flex items-center gap-2.5'>
						<div className='w-9 h-9 rounded-xl bg-white border-2 border-black flex items-center justify-center shrink-0'>
							<HelpCircle className='w-5 h-5 text-black' />
						</div>
						<div>
							<h3 id='print-tutorial-title' className='text-sm sm:text-base font-black text-black leading-tight'>
								Panduan Pengaturan Print Browser (Wajib Cek Sebelum Cetak)
							</h3>
							<p className='text-[11px] sm:text-xs font-bold text-gray-800'>
								Atur 4 bagian di jendela Print Browser agar rapor rapi &amp; pas pada kertas 216 × 300 mm
							</p>
						</div>
					</div>
					<button
						type='button'
						onClick={onClose}
						aria-label='Tutup panduan print'
						className='p-1.5 rounded-lg bg-white hover:bg-rose-100 border-2 border-black text-black cursor-pointer'>
						<X className='w-4 h-4' />
					</button>
				</div>

				{/* Konten: Mockup Gambar Pengaturan + Panduan Langkah + Tips Kalibrasi */}
				<div className='p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-h-[78vh] overflow-y-auto'>
					{/* Kolom Kiri: Gambar Visual Pengaturan Print Browser */}
					<div className='lg:col-span-6 space-y-2'>
						<div className='text-xs font-black uppercase tracking-wide text-gray-700 flex items-center gap-1.5'>
							<span>Contoh Tampilan Menu Print Browser:</span>
						</div>

						<div className='bg-slate-100 border-2 border-black rounded-xl p-3 shadow-[3px_3px_0px_0px_#000] font-sans text-xs select-none'>
							{/* Fake Browser Print Sidebar */}
							<div className='bg-white border border-gray-300 rounded-lg overflow-hidden shadow-sm'>
								<div className='px-3 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between'>
									<span className='font-bold text-gray-900 text-sm'>Print</span>
									<span className='text-[10px] font-semibold text-gray-500'>Chrome / Edge</span>
								</div>

								<div className='p-3 space-y-2.5'>
									{/* Destination & Pages */}
									<div className='grid grid-cols-12 items-center gap-2 text-[11px]'>
										<span className='col-span-4 text-gray-600 font-medium'>Destination</span>
										<div className='col-span-8 px-2 py-1 bg-gray-50 border border-gray-300 rounded text-gray-800 font-medium truncate'>
											Printer Sekolah Anda ▾
										</div>
									</div>
									<div className='grid grid-cols-12 items-center gap-2 text-[11px]'>
										<span className='col-span-4 text-gray-600 font-medium'>Pages</span>
										<div className='col-span-8 px-2 py-1 bg-gray-50 border border-gray-300 rounded text-gray-800 font-medium'>
											All (atau pilih 1 hal untuk tes) ▾
										</div>
									</div>

									{/* Highlight 1: More settings */}
									<div className='px-2 py-1.5 rounded-lg bg-amber-100 border-2 border-amber-500 flex items-center justify-between'>
										<div className='flex items-center gap-1.5 font-black text-amber-950 text-[11px]'>
											<span className='inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-600 text-white text-[10px] font-black'>
												1
											</span>
											<span>▾ More settings</span>
										</div>
										<span className='text-[10px] font-black text-amber-900 bg-white px-1.5 py-0.5 rounded border border-amber-400'>
											KLIK INI
										</span>
									</div>

									{/* Expanded More Settings */}
									<div className='pl-2 border-l-2 border-gray-300 space-y-2'>
										<div className='grid grid-cols-12 items-center gap-2 text-[11px]'>
											<span className='col-span-4 text-gray-600 font-medium'>Paper size</span>
											<div className='col-span-8 px-2 py-1 bg-gray-50 border border-gray-300 rounded text-gray-900 font-bold'>
												{isA4Compensation ? 'A4 (210 × 297 mm) ▾' : 'A4 / 216×300 mm ▾'}
											</div>
										</div>

										{/* Highlight 2a: Margins Default */}
										<div className='grid grid-cols-12 items-center gap-2 text-[11px] p-1.5 rounded-lg bg-emerald-100 border-2 border-emerald-600'>
											<span className='col-span-4 font-black text-emerald-950 flex items-center gap-1'>
												<span className='inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-700 text-white text-[10px] shrink-0'>
													2
												</span>
												<span>Margins</span>
											</span>
											<div className='col-span-8 px-2 py-1 bg-white border border-emerald-600 rounded text-emerald-950 font-black flex items-center justify-between'>
												<span>Default</span>
												<span className='text-[9px] bg-emerald-200 px-1 rounded'>WAJIB</span>
											</div>
										</div>

										{/* Highlight 2b: Scale Default */}
										<div className='grid grid-cols-12 items-center gap-2 text-[11px] p-1.5 rounded-lg bg-emerald-100 border-2 border-emerald-600'>
											<span className='col-span-4 font-black text-emerald-950 flex items-center gap-1'>
												<span className='inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-700 text-white text-[10px] shrink-0'>
													2
												</span>
												<span>Scale</span>
											</span>
											<div className='col-span-8 px-2 py-1 bg-white border border-emerald-600 rounded text-emerald-950 font-black flex items-center justify-between'>
												<span>Default</span>
												<span className='text-[9px] bg-emerald-200 px-1 rounded'>WAJIB</span>
											</div>
										</div>

										{/* Highlight 3: Two-sided Unchecked */}
										<div className='grid grid-cols-12 items-center gap-2 text-[11px] p-1.5 rounded-lg bg-rose-50 border-2 border-rose-500'>
											<span className='col-span-4 font-black text-rose-950 flex items-center gap-1'>
												<span className='inline-flex items-center justify-center w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] shrink-0'>
													3
												</span>
												<span>Two-sided</span>
											</span>
											<div className='col-span-8 flex items-center justify-between gap-1'>
												<label className='flex items-center gap-1.5 text-gray-800 font-semibold'>
													<span className='inline-block w-3.5 h-3.5 rounded border-2 border-rose-600 bg-white' />
													<span>Print on both sides</span>
												</label>
												<span className='text-[9px] font-black bg-rose-600 text-white px-1.5 py-0.5 rounded shrink-0'>
													UNCEKLIS
												</span>
											</div>
										</div>

										{/* Highlight 4: Options Unchecked */}
										<div className='grid grid-cols-12 items-start gap-2 text-[11px] p-1.5 rounded-lg bg-rose-50 border-2 border-rose-500'>
											<span className='col-span-4 font-black text-rose-950 flex items-center gap-1 pt-0.5'>
												<span className='inline-flex items-center justify-center w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] shrink-0'>
													4
												</span>
												<span>Options</span>
											</span>
											<div className='col-span-8 space-y-1'>
												<div className='flex items-center justify-between gap-1'>
													<span className='flex items-center gap-1.5 text-gray-800 font-semibold'>
														<span className='inline-block w-3.5 h-3.5 rounded border-2 border-rose-600 bg-white' />
														<span>Headers and footers</span>
													</span>
													<span className='text-[9px] font-black bg-rose-600 text-white px-1.5 py-0.5 rounded shrink-0'>
														UNCEKLIS
													</span>
												</div>
												<div className='flex items-center justify-between gap-1'>
													<span className='flex items-center gap-1.5 text-gray-800 font-semibold'>
														<span className='inline-block w-3.5 h-3.5 rounded border-2 border-rose-600 bg-white' />
														<span>Background graphics</span>
													</span>
													<span className='text-[9px] font-black bg-rose-600 text-white px-1.5 py-0.5 rounded shrink-0'>
														UNCEKLIS
													</span>
												</div>
											</div>
										</div>
									</div>
								</div>
							</div>
						</div>
					</div>

					{/* Kolom Kanan: Checklist Langkah & Anjuran Tes Cetak + Kalibrasi Geser */}
					<div className='lg:col-span-6 flex flex-col justify-between gap-3'>
						<div className='space-y-2.5'>
							<div className='text-xs font-black uppercase tracking-wide text-gray-700'>
								Ringkasan Langkah Pengaturan:
							</div>
							<ol className='space-y-2 text-xs text-gray-800'>
								<li className='flex items-start gap-2 bg-amber-50 border border-amber-300 rounded-xl p-2.5'>
									<span className='inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-600 text-white text-[11px] font-black shrink-0'>
										1
									</span>
									<span>
										Di jendela Print Browser, klik tulisan <strong>More settings</strong> agar semua pengaturan lanjutan muncul.
									</span>
								</li>
								<li className='flex items-start gap-2 bg-emerald-50 border border-emerald-300 rounded-xl p-2.5'>
									<span className='inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-700 text-white text-[11px] font-black shrink-0'>
										2
									</span>
									<span>
										Atur <strong>Margins</strong> ke <strong>Default</strong> dan <strong>Scale</strong> ke <strong>Default</strong> (jangan ubah ke Custom/Fit).
									</span>
								</li>
								<li className='flex items-start gap-2 bg-rose-50 border border-rose-300 rounded-xl p-2.5'>
									<span className='inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-black shrink-0'>
										3
									</span>
									<span>
										<strong>Unceklis (kosongkan centang)</strong> pada bagian <strong>Two-sided</strong> agar tidak tercetak bolak-balik.
									</span>
								</li>
								<li className='flex items-start gap-2 bg-rose-50 border border-rose-300 rounded-xl p-2.5'>
									<span className='inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-black shrink-0'>
										4
									</span>
									<span>
										<strong>Unceklis semua</strong> di bagian <strong>Options</strong> (<em>Headers and footers</em> &amp; <em>Background graphics</em>) agar alamat website/tanggal tidak ikut tercetak.
									</span>
								</li>
							</ol>

							{/* Kotak Anjuran Tes Cetak & Kalibrasi Geser +3 s.d. +3.5 mm */}
							<div className='p-3 bg-sky-50 border-2 border-black rounded-xl space-y-2'>
								<div className='flex items-start gap-2'>
									<AlertTriangle className='w-4 h-4 text-amber-600 shrink-0 mt-0.5' />
									<div className='text-xs text-sky-950 space-y-1'>
										<p className='font-black'>
											Saran Penting: Tes Cetak 1 Lembar Terlebih Dahulu!
										</p>
										<p className='font-medium leading-relaxed'>
											Coba cetak <strong>1 halaman / 1 siswa dulu</strong> sebelum mencetak seluruh kelas. Jika hasil cetakan terlihat masih <strong>lebih ke kiri</strong> (karena kertas rapor 216 mm dicetak memakai A4 210 mm), silakan klik tombol <strong>Aktifkan Mode A4</strong> dan geser ke kanan sekitar <strong>+3 s.d. +3.5 mm</strong>.
										</p>
									</div>
								</div>

								<div className='pt-1 border-t border-sky-200 flex flex-wrap items-center justify-between gap-2'>
									{isA4Compensation ? (
										<>
											<span className='inline-flex items-center gap-1 text-[11px] font-black text-emerald-900'>
												<CheckCircle2 className='w-3.5 h-3.5 text-emerald-700' />
												<span>
													Mode A4 Aktif (Kanan: {offsetXMm >= 0 ? `+${offsetXMm}` : offsetXMm} mm, Bawah:{' '}
													{offsetYMm >= 0 ? `+${offsetYMm}` : offsetYMm} mm)
												</span>
											</span>
											<div className='inline-flex items-center gap-1 text-[11px] font-bold bg-white border border-black rounded-lg px-2 py-0.5'>
												<SlidersHorizontal className='w-3 h-3 text-emerald-700' />
												<span>Kanan:</span>
												<button
													type='button'
													aria-label='Modal kurangi geser kanan'
													onClick={() => onAdjustOffsetX(-0.5)}
													className='w-5 h-5 rounded bg-gray-100 hover:bg-yellow-200 border border-black font-black leading-none cursor-pointer'>
													-
												</button>
												<span className='min-w-[42px] text-center font-black'>
													{offsetXMm >= 0 ? `+${offsetXMm}` : offsetXMm} mm
												</span>
												<button
													type='button'
													aria-label='Modal tambah geser kanan'
													onClick={() => onAdjustOffsetX(0.5)}
													className='w-5 h-5 rounded bg-gray-100 hover:bg-yellow-200 border border-black font-black leading-none cursor-pointer'>
													+
												</button>
											</div>
										</>
									) : (
										<div className='w-full flex flex-wrap items-center justify-between gap-2'>
											<span className='text-[11px] font-bold text-gray-700'>
												Saat ini memakai ukuran asli <strong>216×300 mm</strong>.
											</span>
											<button
												type='button'
												onClick={onEnableA4Mode}
												className='px-2.5 py-1 bg-emerald-300 hover:bg-emerald-400 text-black border border-black rounded-lg text-[11px] font-black cursor-pointer'>
												Aktifkan Mode A4 (+3 mm Kanan)
											</button>
										</div>
									)}
								</div>
							</div>
						</div>
					</div>
				</div>

				{/* Footer Aksi */}
				<div className='px-5 py-3.5 bg-gray-50 border-t-3 border-black flex flex-wrap items-center justify-between gap-3'>
					<label className='inline-flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer select-none'>
						<input
							type='checkbox'
							checked={dontShowAgain}
							onChange={(e) => setDontShowAgain(e.target.checked)}
							className='w-4 h-4 accent-black rounded border-2 border-black cursor-pointer'
						/>
						<span>Jangan tampilkan panduan ini lagi saat klik Print Browser</span>
					</label>

					<div className='flex items-center gap-2 ml-auto'>
						<button
							type='button'
							onClick={onClose}
							className='px-3.5 py-2 bg-white hover:bg-gray-100 text-black font-black text-xs rounded-xl border-2 border-black cursor-pointer'>
							Batal
						</button>
						<button
							type='button'
							onClick={handleConfirm}
							className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[3px_3px_0px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] flex items-center gap-2 cursor-pointer'>
							<Printer className='w-4 h-4' />
							<span>Mengerti &amp; Lanjut Print</span>
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
