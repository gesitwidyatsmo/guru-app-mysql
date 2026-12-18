'use client';

import { useState, useEffect, useMemo } from 'react';
import Swal from 'sweetalert2';
import { X, Layers, Plus, Trash2, Eraser, Check, ShieldAlert } from 'lucide-react';
import { BIODATA_FIELD_MAP, UNIFORM_ALLOWED_FIELDS } from '@/lib/siswaBiodataBulkUtils';

const WALI_FIELD_KEYS = ['nama_wali', 'pendidikan_wali', 'pekerjaan_wali', 'alamat_wali', 'telepon_wali'];

export default function ModalMassalBiodataSeragam({
	isOpen,
	onClose,
	onSuccess,
	kelasNama = '',
	students = [],
	selectedStudentIds = [],
}) {
	const [targetMode, setTargetMode] = useState('all'); // 'all' | 'selected'
	const [actionMode, setActionMode] = useState('fill'); // 'fill' | 'clear'
	const [fieldRows, setFieldRows] = useState([{ field: 'jenis_tinggal', value: 'Asrama' }]);
	const [clearFields, setClearFields] = useState([]);
	const [overwriteExisting, setOverwriteExisting] = useState(false);
	const [saving, setSaving] = useState(false);

	const activeStudents = useMemo(
		() => (Array.isArray(students) ? students.filter((s) => !s.status || s.status === 'Aktif') : []),
		[students]
	);

	useEffect(() => {
		if (isOpen) {
			setTargetMode(selectedStudentIds.length > 0 ? 'selected' : 'all');
			setActionMode('fill');
			setFieldRows([{ field: 'jenis_tinggal', value: 'Asrama' }]);
			setClearFields([]);
			setOverwriteExisting(false);
			setSaving(false);
		}
	}, [isOpen, selectedStudentIds.length]);

	const targetIds = useMemo(() => {
		if (targetMode === 'selected' && selectedStudentIds.length > 0) {
			return selectedStudentIds;
		}
		return activeStudents.map((s) => s.id);
	}, [targetMode, selectedStudentIds, activeStudents]);

	const handleRowFieldChange = (idx, nextField) => {
		const def = BIODATA_FIELD_MAP.get(nextField);
		const defaultVal = def?.options?.[0] || '';
		setFieldRows((prev) =>
			prev.map((row, i) => (i === idx ? { field: nextField, value: defaultVal } : row))
		);
	};

	const handleRowValueChange = (idx, nextVal) => {
		setFieldRows((prev) =>
			prev.map((row, i) => (i === idx ? { ...row, value: nextVal } : row))
		);
	};

	const handleAddRow = () => {
		const used = new Set(fieldRows.map((r) => r.field));
		const nextAvailable = UNIFORM_ALLOWED_FIELDS.find((f) => !used.has(f.key));
		if (!nextAvailable) return;
		setFieldRows((prev) => [
			...prev,
			{ field: nextAvailable.key, value: nextAvailable.options?.[0] || '' },
		]);
	};

	const handleRemoveRow = (idx) => {
		setFieldRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
	};

	const toggleClearField = (key) => {
		setClearFields((prev) =>
			prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
		);
	};

	const handleSelectAllWaliClear = () => {
		setClearFields((prev) => {
			const next = new Set(prev);
			WALI_FIELD_KEYS.forEach((k) => next.add(k));
			return Array.from(next);
		});
	};

	const handleSubmit = async (e) => {
		e.preventDefault();
		if (targetIds.length === 0) {
			Swal.fire('Perhatian', 'Tidak ada siswa target yang dipilih.', 'warning');
			return;
		}

		const fieldValues = {};
		if (actionMode === 'fill') {
			fieldRows.forEach((r) => {
				if (r.field && String(r.value ?? '').trim() !== '') {
					fieldValues[r.field] = String(r.value).trim();
				}
			});
			if (Object.keys(fieldValues).length === 0) {
				Swal.fire('Perhatian', 'Isi minimal satu nilai kolom untuk diterapkan.', 'warning');
				return;
			}
		} else if (clearFields.length === 0) {
			Swal.fire('Perhatian', 'Pilih minimal satu kolom yang ingin dikosongkan.', 'warning');
			return;
		}

		try {
			setSaving(true);
			const res = await fetch('/api/siswa', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'bulk_uniform',
					kelas_target: kelasNama,
					siswa_ids: targetIds,
					field_values: actionMode === 'fill' ? fieldValues : {},
					clear_fields: actionMode === 'clear' ? clearFields : [],
					overwrite_existing: overwriteExisting,
				}),
			});

			const data = await res.json();
			if (!res.ok || data.success !== true) {
				throw new Error(data.error || 'Gagal menyimpan perubahan massal.');
			}

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil Diterapkan!',
				text: `${data.updated_count || 0} siswa diperbarui dan ${data.skipped_count || 0} siswa dilewati.`,
				confirmButtonColor: '#00A693',
			});

			if (onSuccess) await onSuccess(data);
			onClose();
		} catch (err) {
			Swal.fire('Gagal', err.message || 'Terjadi kesalahan saat menyimpan data massal.', 'error');
		} finally {
			setSaving(false);
		}
	};

	if (!isOpen) return null;

	return (
		<div className='fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4'>
			<div className='bg-white w-full max-w-2xl border-[4px] border-[#0D0D0D] shadow-[10px_10px_0px_0px_#0D0D0D] flex flex-col max-h-[90vh] overflow-hidden'>
				{/* Header */}
				<div className='px-5 py-4 bg-[#FF90E8] border-b-[4px] border-[#0D0D0D] flex items-center justify-between gap-3'>
					<div className='flex items-center gap-2'>
						<Layers className='w-5 h-5 text-[#0D0D0D]' />
						<div>
							<h2 className='text-base sm:text-lg font-black text-[#0D0D0D] uppercase tracking-tight'>
								Isi Massal Seragam &amp; Kosongkan Kolom
							</h2>
							<p className='text-[11px] font-bold text-[#0D0D0D]/80'>
								Rombel {kelasNama || '-'} • Terapkan ke banyak siswa sekaligus dalam 1 klik
							</p>
						</div>
					</div>
					<button
						type='button'
						disabled={saving}
						onClick={onClose}
						className='w-8 h-8 bg-white text-[#0D0D0D] border-2 border-[#0D0D0D] flex items-center justify-center hover:bg-rose-400 hover:text-white transition-all cursor-pointer'>
						<X className='w-4 h-4' strokeWidth={3} />
					</button>
				</div>

				<form onSubmit={handleSubmit} className='flex-1 overflow-y-auto p-5 bg-[#FFF5F0] space-y-4 text-xs sm:text-sm'>
					{/* Pilihan Target Siswa */}
					<div className='bg-white border-[2.5px] border-[#0D0D0D] p-3.5 space-y-2'>
						<p className='text-xs font-black uppercase text-[#0D0D0D]'>1. Sasaran Siswa</p>
						<div className='grid grid-cols-1 sm:grid-cols-2 gap-2'>
							<label
								className={`flex items-center gap-2 p-2.5 border-2 border-black cursor-pointer ${
									targetMode === 'all' ? 'bg-[#F5C518]' : 'bg-gray-50'
								}`}>
								<input
									type='radio'
									name='targetMode'
									checked={targetMode === 'all'}
									onChange={() => setTargetMode('all')}
									className='accent-black'
								/>
								<span className='font-black text-xs'>
									Semua Siswa Aktif ({activeStudents.length})
								</span>
							</label>

							<label
								className={`flex items-center gap-2 p-2.5 border-2 border-black ${
									selectedStudentIds.length === 0 ? 'opacity-50 cursor-not-allowed bg-gray-100' : 'cursor-pointer'
								} ${targetMode === 'selected' ? 'bg-[#A3E635]' : 'bg-gray-50'}`}>
								<input
									type='radio'
									name='targetMode'
									disabled={selectedStudentIds.length === 0}
									checked={targetMode === 'selected'}
									onChange={() => setTargetMode('selected')}
									className='accent-black'
								/>
								<span className='font-black text-xs'>
									Siswa Tercentang di Tabel ({selectedStudentIds.length})
								</span>
							</label>
						</div>
					</div>

					{/* Tab Mode Aksi */}
					<div className='grid grid-cols-2 border-[2.5px] border-[#0D0D0D] bg-white'>
						<button
							type='button'
							onClick={() => setActionMode('fill')}
							className={`py-2.5 font-black text-xs uppercase flex items-center justify-center gap-1.5 border-r-2 border-black cursor-pointer ${
								actionMode === 'fill' ? 'bg-[#A3E635] text-black' : 'bg-gray-100 text-gray-600'
							}`}>
							<Layers className='w-4 h-4' />
							<span>Isi Nilai Seragam</span>
						</button>
						<button
							type='button'
							onClick={() => setActionMode('clear')}
							className={`py-2.5 font-black text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer ${
								actionMode === 'clear' ? 'bg-rose-300 text-black' : 'bg-gray-100 text-gray-600'
							}`}>
							<Eraser className='w-4 h-4' />
							<span>Kosongkan Kolom Massal</span>
						</button>
					</div>

					{actionMode === 'fill' ? (
						<div className='space-y-3'>
							<div className='bg-white border-[2.5px] border-[#0D0D0D] p-3.5 space-y-3'>
								<div className='flex items-center justify-between'>
									<p className='text-xs font-black uppercase text-[#0D0D0D]'>2. Kolom &amp; Nilai Seragam</p>
									<button
										type='button'
										onClick={handleAddRow}
										className='px-2.5 py-1 bg-cyan-200 hover:bg-cyan-300 border-2 border-black text-[11px] font-black uppercase flex items-center gap-1 cursor-pointer'>
										<Plus className='w-3.5 h-3.5' /> Tambah Kolom
									</button>
								</div>

								{fieldRows.map((row, idx) => {
									const def = BIODATA_FIELD_MAP.get(row.field);
									return (
										<div key={idx} className='grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#FFF5F0] p-2.5 border-2 border-black/80'>
											<div className='sm:col-span-5'>
												<select
													value={row.field}
													onChange={(e) => handleRowFieldChange(idx, e.target.value)}
													className='w-full px-2.5 py-2 bg-white border-2 border-black text-xs font-bold'>
													{UNIFORM_ALLOWED_FIELDS.map((f) => (
														<option key={f.key} value={f.key}>
															{f.label}
														</option>
													))}
												</select>
											</div>

											<div className='sm:col-span-6'>
												{def?.options ? (
													<select
														value={row.value}
														onChange={(e) => handleRowValueChange(idx, e.target.value)}
														className='w-full px-2.5 py-2 bg-white border-2 border-black text-xs font-bold'>
														<option value=''>-- Pilih Nilai --</option>
														{def.options.map((opt) => (
															<option key={opt} value={opt}>
																{opt}
															</option>
														))}
													</select>
												) : def?.type === 'date' ? (
													<input
														type='date'
														value={row.value}
														onChange={(e) => handleRowValueChange(idx, e.target.value)}
														className='w-full px-2.5 py-2 bg-white border-2 border-black text-xs font-bold'
													/>
												) : (
													<input
														type='text'
														placeholder={`Isi ${def?.label || 'nilai'}...`}
														value={row.value}
														onChange={(e) => handleRowValueChange(idx, e.target.value)}
														className='w-full px-2.5 py-2 bg-white border-2 border-black text-xs font-bold'
													/>
												)}
											</div>

											<div className='sm:col-span-1 flex justify-end'>
												<button
													type='button'
													disabled={fieldRows.length <= 1}
													onClick={() => handleRemoveRow(idx)}
													className='p-2 bg-rose-200 hover:bg-rose-300 border border-black disabled:opacity-40 cursor-pointer'>
													<Trash2 className='w-3.5 h-3.5' />
												</button>
											</div>
										</div>
									);
								})}
							</div>

							<label className='flex items-start gap-2.5 p-3 bg-teal-50 border-2 border-black cursor-pointer'>
								<input
									type='checkbox'
									checked={!overwriteExisting}
									onChange={(e) => setOverwriteExisting(!e.target.checked)}
									className='mt-0.5 w-4 h-4 accent-teal-700'
								/>
								<span className='text-xs font-bold text-gray-900 leading-snug'>
									Hanya isi siswa yang kolomnya masih kosong
									<span className='block text-[11px] font-medium text-gray-600'>
										Data siswa yang sudah terisi sebelumnya (misal alamat khusus atau tanggal masuk pindahan) tidak akan tertimpa.
									</span>
								</span>
							</label>
						</div>
					) : (
						<div className='bg-white border-[2.5px] border-[#0D0D0D] p-3.5 space-y-3'>
							<div className='p-3 bg-rose-50 border-2 border-black text-xs font-bold text-rose-950 space-y-1.5'>
								<p className='font-black uppercase flex items-center gap-1.5'>
									<ShieldAlert className='w-4 h-4 text-rose-700 shrink-0' />
									<span>Bersihkan Kolom yang Memang Harus Kosong</span>
								</p>
								<p className='font-medium leading-relaxed'>
									Cocok untuk menghapus data yang sebelumnya terlanjur terisi (misalnya siswa yang tinggal bersama orang tua kandung sehingga data Wali harusnya kosong / tampil &quot;-&quot;).
								</p>
								<button
									type='button'
									onClick={handleSelectAllWaliClear}
									className='px-3 py-1.5 bg-white hover:bg-rose-100 border-2 border-black text-[11px] font-black uppercase cursor-pointer'>
									+ Pilih Semua Kolom Data Wali
								</button>
							</div>

							<div className='grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto'>
								{UNIFORM_ALLOWED_FIELDS.filter((f) => f.key !== 'status').map((f) => {
									const checked = clearFields.includes(f.key);
									return (
										<label
											key={f.key}
											className={`flex items-center gap-2 p-2 border-2 border-black cursor-pointer text-xs font-bold ${
												checked ? 'bg-rose-200' : 'bg-[#FFF5F0]'
											}`}>
											<input
												type='checkbox'
												checked={checked}
												onChange={() => toggleClearField(f.key)}
												className='accent-rose-700'
											/>
											<span className='truncate'>{f.label}</span>
										</label>
									);
								})}
							</div>
						</div>
					)}

					<div className='pt-3 border-t-2 border-black/15 flex justify-end gap-2.5'>
						<button
							type='button'
							disabled={saving}
							onClick={onClose}
							className='px-4 py-2.5 bg-white hover:bg-gray-100 border-[2.5px] border-black text-xs font-black uppercase cursor-pointer'>
							Batal
						</button>
						<button
							type='submit'
							disabled={saving || targetIds.length === 0}
							className='px-5 py-2.5 bg-[#0D0D0D] hover:bg-gray-800 text-white border-[2.5px] border-black text-xs font-black uppercase shadow-[2px_2px_0_#000] disabled:opacity-50 flex items-center gap-1.5 cursor-pointer'>
							<Check className='w-4 h-4' />
							<span>{saving ? 'Menyimpan...' : `Terapkan ke ${targetIds.length} Siswa`}</span>
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}
