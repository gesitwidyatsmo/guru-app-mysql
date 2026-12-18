'use client';

import { X, Printer, Save, FileText, Pencil, NotebookPen } from 'lucide-react';
import LembarBimbinganDocument from '@/app/components/LembarBimbinganDocument';

export function ModalFormBimbingan({
	open,
	onClose,
	onSubmit,
	selectedKasus,
	kelas,
	siswaList = [],
	formSiswa,
	setFormSiswa,
	formJumlahAlpa,
	setFormJumlahAlpa,
	selectedPelanggaranOption,
	setSelectedPelanggaranOption,
	customPelanggaranText,
	setCustomPelanggaranText,
	isPelanggaranManual,
	setIsPelanggaranManual,
	formTanggalBimbingan,
	setFormTanggalBimbingan,
	formBentukPenanganan,
	setFormBentukPenanganan,
	formHasilCatatan,
	setFormHasilCatatan,
	formStatus,
	setFormStatus,
	formRekomendasi,
	setFormRekomendasi,
	submitting,
}) {
	if (!open) return null;

	return (
		<div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#18181B]/60 backdrop-blur-xs overflow-y-auto print:hidden'>
			<div className='bg-white border-2 border-[#18181B] rounded-2xl p-5 sm:p-6 shadow-[6px_6px_0_#18181B] w-full max-w-xl max-h-[92vh] overflow-y-auto'>
				<div className='flex items-center justify-between pb-3 mb-4 border-b-2 border-[#18181B]/15'>
					<div className='flex items-center gap-2.5'>
						<div className='w-9 h-9 rounded-xl bg-[#F2CC8F] border-2 border-[#18181B] flex items-center justify-center text-[#18181B]'>
							{selectedKasus ? <Pencil className='w-4 h-4' /> : <NotebookPen className='w-4 h-4' />}
						</div>
						<h3 className='font-black text-base text-[#18181B] tracking-tight'>
							{selectedKasus ? 'Edit Catatan Bimbingan Santri' : 'Catat Bimbingan & Kasus Santri'}
						</h3>
					</div>
					<button
						type='button'
						onClick={onClose}
						aria-label='Tutup modal'
						className='w-8 h-8 rounded-xl border-2 border-[#18181B] flex items-center justify-center bg-[#F6F4EF] hover:bg-[#E07A5F] text-[#18181B] transition-colors cursor-pointer'>
						<X className='w-4 h-4' />
					</button>
				</div>

				<form onSubmit={onSubmit} className='space-y-4'>
					{/* Pilih Santri */}
					<div>
						<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
							Santri Rombel {kelas.nama_kelas} <span className='text-[#B44A2D]'>*</span>
						</label>
						{selectedKasus ? (
							<div className='p-3 bg-[#F6F4EF] border-2 border-[#18181B] rounded-xl font-black text-xs text-[#18181B]'>
								{formSiswa?.nama_lengkap || formSiswa?.nama_santri} (NIS: {formSiswa?.nis || '-'})
							</div>
						) : (
							<select
								value={formSiswa ? formSiswa.id : ''}
								onChange={(e) => {
									const found = (siswaList || []).find((s) => String(s.id) === String(e.target.value));
									setFormSiswa(found || null);
								}}
								required
								className='neo-input !py-2.5 text-xs sm:text-sm font-bold bg-white'>
								<option value=''>-- Pilih Santri --</option>
								{(siswaList || []).map((s) => (
									<option key={s.id} value={s.id}>
										{s.nama_lengkap} {s.nis ? `(NIS: ${s.nis})` : ''}
									</option>
								))}
							</select>
						)}
					</div>

					{/* Info Kelas & Wali Kelas */}
					<div className='grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F6F4EF] p-3 border-2 border-[#18181B] rounded-xl text-xs'>
						<div>
							<span className='font-bold text-[#18181B]/60 block text-[10px] uppercase'>
								Rombongan Belajar
							</span>
							<span className='font-black text-[#18181B]'>Kelas {kelas.nama_kelas}</span>
						</div>
						<div>
							<span className='font-bold text-[#18181B]/60 block text-[10px] uppercase'>
								Wali Kelas Pembina
							</span>
							<span className='font-black text-[#18181B]'>{kelas.wali_kelas || 'Wali Kelas'}</span>
						</div>
					</div>

					{/* Jenis Pelanggaran & Akumulasi */}
					<div className='grid grid-cols-1 sm:grid-cols-3 gap-3'>
						<div className='sm:col-span-2'>
							<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
								Jenis Pelanggaran <span className='text-[#B44A2D]'>*</span>
							</label>
							<select
								value={isPelanggaranManual ? 'Lainnya' : selectedPelanggaranOption}
								onChange={(e) => {
									const val = e.target.value;
									if (val === 'Lainnya') {
										setIsPelanggaranManual(true);
									} else {
										setIsPelanggaranManual(false);
										setSelectedPelanggaranOption(val);
									}
								}}
								className='neo-input !py-2.5 text-xs sm:text-sm font-bold bg-white'>
								<option value='Bolos Jam Pelajaran'>Bolos Jam Pelajaran</option>
								<option value='Keluyuran saat KBM'>Keluyuran saat KBM</option>
								<option value='Tidak Hadir Tanpa Keterangan (Alpa)'>
									Tidak Hadir Tanpa Keterangan (Alpa)
								</option>
								<option value='Keterlambatan Berulang'>Keterlambatan Berulang</option>
								<option value='Lainnya'>Lainnya (Tulis Manual)...</option>
							</select>

							{isPelanggaranManual && (
								<div className='mt-2'>
									<input
										type='text'
										value={customPelanggaranText}
										onChange={(e) => setCustomPelanggaranText(e.target.value)}
										placeholder='Tuliskan jenis pelanggaran secara spesifik...'
										required
										className='neo-input !py-2 text-xs sm:text-sm font-bold bg-[#F6F4EF]'
									/>
								</div>
							)}
						</div>

						<div>
							<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
								Jumlah Alpa / Jam
							</label>
							<input
								type='number'
								min='1'
								value={formJumlahAlpa}
								onChange={(e) => setFormJumlahAlpa(e.target.value)}
								className='neo-input !py-2.5 text-xs sm:text-sm font-mono font-bold bg-white'
							/>
						</div>
					</div>

					{/* Tanggal Bimbingan */}
					<div>
						<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
							Tanggal Bimbingan <span className='text-[#B44A2D]'>*</span>
						</label>
						<input
							type='date'
							value={formTanggalBimbingan}
							onChange={(e) => setFormTanggalBimbingan(e.target.value)}
							required
							className='neo-input !py-2.5 text-xs sm:text-sm font-bold bg-white'
						/>
					</div>

					{/* Bentuk Penanganan */}
					<div>
						<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
							Bentuk Penanganan / Pembinaan <span className='text-[#B44A2D]'>*</span>
						</label>
						<textarea
							rows='2'
							value={formBentukPenanganan}
							onChange={(e) => setFormBentukPenanganan(e.target.value)}
							placeholder='Contoh: Pemanggilan santri, klarifikasi penyebab ketidakhadiran, nasihat kedisiplinan...'
							required
							className='neo-input !py-2.5 text-xs sm:text-sm font-medium bg-white'
						/>
					</div>

					{/* Hasil / Catatan */}
					<div>
						<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
							Hasil Bimbingan & Komitmen Santri <span className='text-[#B44A2D]'>*</span>
						</label>
						<textarea
							rows='2'
							value={formHasilCatatan}
							onChange={(e) => setFormHasilCatatan(e.target.value)}
							placeholder='Contoh: Santri mengakui kesalahan dan berkomitmen tidak mengulang...'
							required
							className='neo-input !py-2.5 text-xs sm:text-sm font-medium bg-white'
						/>
					</div>

					{/* Status & Rekomendasi */}
					<div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
						<div>
							<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
								Status Kasus
							</label>
							<select
								value={formStatus}
								onChange={(e) => setFormStatus(e.target.value)}
								className='neo-input !py-2.5 text-xs sm:text-sm font-bold bg-white'>
								<option value='Sudah Dibina'>Sudah Dibina</option>
								<option value='Menunggu Bimbingan'>Menunggu Bimbingan</option>
								<option value='Perlu Panggilan Orang Tua'>Perlu Panggilan Orang Tua</option>
								<option value='Selesai'>Selesai / Terbina</option>
							</select>
						</div>

						<div>
							<label className='block text-xs font-black uppercase tracking-wider text-[#18181B] mb-1.5'>
								Rekomendasi Tindak Lanjut
							</label>
							<select
								value={formRekomendasi}
								onChange={(e) => setFormRekomendasi(e.target.value)}
								className='neo-input !py-2.5 text-xs sm:text-sm font-bold bg-white'>
								<option value='Pembinaan Wali Kelas'>Cukup Pantauan Wali Kelas</option>
								<option value='Panggilan Orang Tua'>Eskalasi: Panggilan Orang Tua</option>
								<option value='Bimbingan Konseling'>Rujukan ke Guru BK</option>
								<option value='Selesai'>Kasus Tuntas</option>
							</select>
						</div>
					</div>

					{/* Actions */}
					<div className='flex items-center justify-end gap-2 pt-3 border-t-2 border-[#18181B]/15'>
						<button
							type='button'
							onClick={onClose}
							className='px-4 py-2 border-2 border-[#18181B] rounded-xl font-bold text-xs bg-white hover:bg-[#EDEAE2] text-[#18181B] cursor-pointer'>
							Batal
						</button>
						<button
							type='submit'
							disabled={submitting}
							className='px-5 py-2 border-2 border-[#18181B] rounded-xl font-black text-xs bg-[#52B788] hover:bg-[#45a578] text-[#18181B] shadow-[2px_2px_0_#18181B] flex items-center gap-1.5 disabled:opacity-60 cursor-pointer'>
							{submitting ? (
								<>
									<span className='inline-block w-3.5 h-3.5 border-2 border-[#18181B] border-t-transparent rounded-full animate-spin' />
									<span>Menyimpan...</span>
								</>
							) : (
								<>
									<Save className='w-3.5 h-3.5' />
									<span>Simpan Catatan</span>
								</>
							)}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}

export function ModalPrintBimbingan({ open, printItem, schoolProfile, siswaList, onClose, onPrint }) {
	if (!open || !printItem) return null;

	const regYear = printItem.tanggal_bimbingan
		? new Date(printItem.tanggal_bimbingan).getFullYear()
		: String(printItem.created_at || '').slice(0, 4) || '----';
	const regCode = `REG-KSW/${regYear}/${String(printItem.id).padStart(4, '0')}`;

	return (
		<>
			<div className='fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#18181B]/60 backdrop-blur-xs overflow-y-auto print:hidden'>
				<div className='bg-white border-2 border-[#18181B] rounded-2xl shadow-[6px_6px_0_#18181B] w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden'>
					<div className='p-4 bg-[#F2CC8F] border-b-2 border-[#18181B] flex items-center justify-between gap-3'>
						<div className='flex items-center gap-2.5 min-w-0'>
							<div className='w-9 h-9 bg-white border-2 border-[#18181B] rounded-xl flex items-center justify-center shrink-0'>
								<FileText className='w-4 h-4 text-[#18181B]' />
							</div>
							<div className='min-w-0'>
								<div className='flex flex-wrap items-center gap-2'>
									<span className='px-1.5 py-0.5 bg-[#18181B] text-white text-[10px] font-black uppercase rounded'>
										Dokumen Resmi
									</span>
									<span className='text-xs font-mono font-bold text-[#18181B]/80'>
										{regCode}
									</span>
								</div>
								<h3 className='font-black text-sm text-[#18181B] truncate'>
									Pratinjau Lembar Berita Acara Bimbingan Santri
								</h3>
							</div>
						</div>

						<div className='flex items-center gap-2 shrink-0'>
							<button
								type='button'
								onClick={onPrint}
								className='px-3.5 py-2 bg-white hover:bg-[#EDEAE2] border-2 border-[#18181B] rounded-xl text-xs font-black text-[#18181B] shadow-[2px_2px_0_#18181B] flex items-center gap-1.5 cursor-pointer'>
								<Printer className='w-3.5 h-3.5' />
								<span>Cetak (A4)</span>
							</button>

							<button
								type='button'
								onClick={onClose}
								title='Tutup Pratinjau'
								aria-label='Tutup Pratinjau'
								className='w-8 h-8 rounded-xl border-2 border-[#18181B] bg-white hover:bg-[#E07A5F] text-[#18181B] flex items-center justify-center transition-colors cursor-pointer'>
								<X className='w-4 h-4' />
							</button>
						</div>
					</div>

					<div className='p-4 sm:p-6 overflow-y-auto bg-[#F6F4EF] [scrollbar-width:thin]'>
						<div className='bg-white border-2 border-[#18181B] rounded-xl p-6 sm:p-8 max-w-3xl mx-auto shadow-[3px_3px_0_#18181B] text-black font-sans'>
							<LembarBimbinganDocument
								printItem={printItem}
								schoolProfile={schoolProfile}
								allSiswa={siswaList}
							/>
						</div>
					</div>

					<div className='p-4 bg-white border-t-2 border-[#18181B] flex items-center justify-between gap-3'>
						<button
							type='button'
							onClick={onClose}
							className='px-4 py-2 border-2 border-[#18181B] rounded-xl font-bold text-xs bg-white hover:bg-[#EDEAE2] text-[#18181B] cursor-pointer'>
							Tutup Pratinjau
						</button>
						<button
							type='button'
							onClick={onPrint}
							className='px-5 py-2 border-2 border-[#18181B] rounded-xl font-black text-xs bg-[#F2CC8F] hover:bg-[#eab86c] text-[#18181B] shadow-[2px_2px_0_#18181B] flex items-center gap-2 cursor-pointer'>
							<Printer className='w-3.5 h-3.5' />
							<span>Cetak Dokumen (A4)</span>
						</button>
					</div>
				</div>
			</div>

			{/* DOKUMEN CETAK MURNI */}
			<div id='print-clean-document' className='hidden print:block w-full text-black font-sans bg-white'>
				<LembarBimbinganDocument
					printItem={printItem}
					schoolProfile={schoolProfile}
					allSiswa={siswaList}
				/>
			</div>
		</>
	);
}
