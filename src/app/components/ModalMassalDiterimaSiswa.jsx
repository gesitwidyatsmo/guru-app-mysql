'use client';

import { useState, useEffect, useMemo } from 'react';
import Swal from 'sweetalert2';
import { X, CalendarCheck2, ShieldAlert } from 'lucide-react';

const EMPTY_KELAS_LIST = [];

/**
 * Modal bersama untuk pengisian massal data "Diterima di sekolah ini" (Di kelas & Pada tanggal)
 * per rombel dengan perlindungan agar data siswa pindahan yang sudah diisi tidak tertimpa.
 */
export default function ModalMassalDiterimaSiswa({
	isOpen,
	onClose,
	onSuccess,
	kelasList = EMPTY_KELAS_LIST,
	defaultKelas = '',
	students = [],
	lockKelas = false,
}) {
	const [kelasTarget, setKelasTarget] = useState('');
	const [diterimaDiKelas, setDiterimaDiKelas] = useState('');
	const [diterimaPadaTanggal, setDiterimaPadaTanggal] = useState('');
	const [overwriteExisting, setOverwriteExisting] = useState(false);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (isOpen) {
			const fallbackKelas = defaultKelas || kelasList[0]?.kelas || kelasList[0]?.nama_kelas || '';
			setKelasTarget(fallbackKelas);
			setDiterimaDiKelas('');
			setDiterimaPadaTanggal('');
			setOverwriteExisting(false);
		}
	}, [isOpen, defaultKelas, kelasList]);

	const stats = useMemo(() => {
		if (!kelasTarget || !Array.isArray(students) || students.length === 0) {
			return null;
		}
		const targetStudents = students.filter(
			(s) => String(s.kelas || '').trim() === String(kelasTarget).trim() && (!s.status || s.status === 'Aktif')
		);
		const emptyKelasCount = targetStudents.filter((s) => !String(s.diterima_di_kelas || '').trim()).length;
		const emptyTanggalCount = targetStudents.filter((s) => !s.diterima_pada_tanggal).length;
		const filledCustomCount = targetStudents.filter(
			(s) => Boolean(String(s.diterima_di_kelas || '').trim()) || Boolean(s.diterima_pada_tanggal)
		).length;

		return {
			total: targetStudents.length,
			emptyKelasCount,
			emptyTanggalCount,
			filledCustomCount,
		};
	}, [students, kelasTarget]);

	if (!isOpen) return null;

	const handleSubmit = async (e) => {
		e.preventDefault();
		if (!kelasTarget) {
			Swal.fire('Perhatian', 'Silakan pilih rombel / kelas tujuan terlebih dahulu.', 'warning');
			return;
		}
		if (!diterimaDiKelas.trim() && !diterimaPadaTanggal) {
			Swal.fire('Perhatian', 'Isi minimal salah satu: Diterima di Kelas atau Tanggal Diterima.', 'warning');
			return;
		}

		try {
			setSaving(true);
			const res = await fetch('/api/siswa', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'bulk_diterima',
					kelas_target: kelasTarget,
					diterima_di_kelas: diterimaDiKelas.trim(),
					diterima_pada_tanggal: diterimaPadaTanggal,
					overwrite_existing: overwriteExisting,
				}),
			});

			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.error || 'Gagal memperbarui data diterima siswa secara massal.');
			}

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil Diperbarui!',
				text: `${data.updated_count || 0} siswa diperbarui dan ${data.skipped_count || 0} siswa dilewati (sudah terisi/sama).`,
				confirmButtonColor: '#00A693',
			});

			if (onSuccess) await onSuccess();
			onClose();
		} catch (err) {
			Swal.fire('Gagal', err.message || 'Terjadi kesalahan saat menyimpan data massal.', 'error');
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs'>
			<div className='bg-white border-3 border-black rounded-2xl w-full max-w-lg shadow-[8px_8px_0px_0px_#0D0D0D] overflow-hidden'>
				<div className='bg-emerald-300 border-b-2 border-black p-5 flex items-center justify-between'>
					<h3 className='font-black text-base sm:text-lg text-black uppercase tracking-tight flex items-center gap-2'>
						<CalendarCheck2 className='w-5 h-5' />
						<span>Isi Massal Data Diterima Siswa</span>
					</h3>
					<button
						type='button'
						onClick={() => !saving && onClose()}
						className='w-8 h-8 rounded-lg bg-white border-2 border-black font-black text-sm flex items-center justify-center hover:bg-rose-400 hover:text-white transition-all shadow-[2px_2px_0px_0px_#0D0D0D]'>
						<X className='w-4 h-4' strokeWidth={3} />
					</button>
				</div>

				<form onSubmit={handleSubmit} className='p-5 sm:p-6 space-y-4'>
					<div className='p-3.5 bg-amber-50 border-2 border-black rounded-xl text-xs text-amber-950 space-y-1'>
						<p className='font-black uppercase flex items-center gap-1.5'>
							<ShieldAlert className='w-4 h-4 text-amber-700 shrink-0' />
							<span>Cocok untuk Angkatan / Rombel Tanpa Mengubah Siswa Pindahan</span>
						</p>
						<p className='font-medium leading-relaxed'>
							Misal kelas IX.A dulu masuk kelas VII pada Juli 2024. Biarkan opsi pelindung di bawah tetap tercentang agar siswa pindahan yang sudah diisi tanggal/kelas masuk khususnya tidak ikut tertimpa.
						</p>
					</div>

					<div>
						<label className='block text-xs font-black uppercase text-black mb-1.5'>
							Rombel Siswa Saat Ini <span className='text-rose-600'>*</span>
						</label>
						{lockKelas ? (
							<input
								type='text'
								disabled
								value={kelasTarget}
								className='w-full px-3.5 py-2.5 bg-gray-100 border-2 border-black rounded-xl text-sm font-black text-gray-800'
							/>
						) : (
							<select
								required
								value={kelasTarget}
								onChange={(e) => setKelasTarget(e.target.value)}
								className='w-full px-3.5 py-2.5 bg-white border-2 border-black rounded-xl text-sm font-bold'>
								<option value=''>-- Pilih Rombel --</option>
								{kelasList.map((k) => {
									const name = k.kelas || k.nama_kelas;
									return (
										<option key={k.id || name} value={name}>
											Kelas {name}
										</option>
									);
								})}
							</select>
						)}
						{stats && (
							<p className='text-[11px] font-bold text-gray-600 mt-1.5'>
								{stats.total} siswa aktif: <span className='text-rose-700'>{stats.emptyKelasCount} kosong kelas awal</span>,{' '}
								<span className='text-rose-700'>{stats.emptyTanggalCount} kosong tanggal</span>,{' '}
								<span className='text-emerald-700'>{stats.filledCustomCount} sudah memiliki data</span>.
							</p>
						)}
					</div>

					<div className='grid grid-cols-1 sm:grid-cols-2 gap-3.5'>
						<div>
							<div className='flex items-center justify-between mb-1.5'>
								<label className='block text-xs font-black uppercase text-black'>
									Diterima di Kelas
								</label>
								{kelasTarget && (
									<button
										type='button'
										onClick={() => setDiterimaDiKelas(kelasTarget)}
										className='text-[10px] font-black text-teal-800 underline hover:text-black cursor-pointer'>
										Pakai {kelasTarget}
									</button>
								)}
							</div>
							<input
								type='text'
								placeholder='Contoh: VII.A'
								value={diterimaDiKelas}
								onChange={(e) => setDiterimaDiKelas(e.target.value)}
								className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-sm font-bold'
							/>
							<p className='text-[10px] text-gray-500 mt-1'>
								Kosongkan jika tidak ingin mengubah kelas diterima.
							</p>
						</div>

						<div>
							<label className='block text-xs font-black uppercase text-black mb-1.5'>
								Tanggal Diterima
							</label>
							<input
								type='date'
								value={diterimaPadaTanggal}
								onChange={(e) => setDiterimaPadaTanggal(e.target.value)}
								className='w-full px-3 py-2 bg-white border-2 border-black rounded-xl text-sm font-bold'
							/>
							<p className='text-[10px] text-gray-500 mt-1'>
								Kosongkan jika tidak ingin mengubah tanggal diterima.
							</p>
						</div>
					</div>

					<label className='flex items-start gap-2.5 p-3 bg-teal-50 border-2 border-black rounded-xl cursor-pointer select-none'>
						<input
							type='checkbox'
							checked={!overwriteExisting}
							onChange={(e) => setOverwriteExisting(!e.target.checked)}
							className='mt-0.5 w-4 h-4 accent-teal-700'
						/>
						<span className='text-xs font-bold text-gray-900 leading-snug'>
							Hanya isi siswa yang datanya masih kosong
							<span className='block text-[11px] font-medium text-gray-600'>
								(Lindungi tanggal/kelas masuk khusus milik siswa pindahan yang sudah diisi sebelumnya.)
							</span>
						</span>
					</label>

					<div className='pt-3 border-t-2 border-black/10 flex justify-end gap-2.5'>
						<button
							type='button'
							disabled={saving}
							onClick={onClose}
							className='px-4 py-2.5 bg-white hover:bg-gray-100 border-2 border-black rounded-xl text-xs font-black uppercase'>
							Batal
						</button>
						<button
							type='submit'
							disabled={saving}
							className='px-5 py-2.5 bg-black hover:bg-gray-800 text-white border-2 border-black rounded-xl text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] disabled:opacity-50 cursor-pointer'>
							{saving ? 'Menyimpan...' : 'Terapkan ke Siswa'}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}
