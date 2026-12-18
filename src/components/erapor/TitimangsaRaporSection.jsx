'use client';

import Link from 'next/link';
import {
	Calendar,
	Check,
	MapPin,
	Printer,
	Save,
	School,
	ShieldCheck,
	Trash2,
} from 'lucide-react';
import { RaporTitimangsaLivePreview } from '@/components/erapor/RaporLivePreviewCards';
import {
	formatYmdOrIndoDateToIndo,
	parseIndoOrIsoDateToYmd,
} from '@/lib/raporTitimangsaUtils';

/**
 * Form terpadu tunggal untuk mengelola:
 * - Periode & Tanggal Pembagian Rapor (TA 2026/2027 Ganjil/Genap, 2027/2028+, dll.)
 * - Tempat Titimangsa, Identitas Kepala Sekolah, dan Alamat Sekolah pada Rapor
 * plus daftar riwayat jadwal tersimpan dalam 1 kartu sederhana.
 */
export default function TitimangsaRaporSection({
	settings,
	tahunAjaran,
	semester,
	isKepsek = false,
	saving = false,
	periodeList = [],
	tahunAjarOptions = [],
	editingPeriodeKey = '',
	unifiedForm,
	setUnifiedForm,
	onSelectPeriode,
	onSaveUnified,
	onDeletePeriode,
	sekolahHref = '/admin/sekolah',
	cetakHref = '/kurikulum/rapor/cetak',
}) {
	const baseYear = parseInt(String(tahunAjaran || '2026/2027').split('/')[0], 10) || 2026;
	const quickTargets = [
		{ ta: `${baseYear}/${baseYear + 1}`, sem: 1 },
		{ ta: `${baseYear}/${baseYear + 1}`, sem: 2 },
		{ ta: `${baseYear + 1}/${baseYear + 2}`, sem: 1 },
		{ ta: `${baseYear + 1}/${baseYear + 2}`, sem: 2 },
		{ ta: `${baseYear + 2}/${baseYear + 3}`, sem: 1 },
	];
	const quickKeySet = new Set(quickTargets.map((q) => `${q.ta}__sem_${q.sem}`));
	const mergedPeriodChips = [
		...quickTargets,
		...(periodeList || [])
			.filter((item) => item?.key && !quickKeySet.has(item.key))
			.map((item) => ({ ta: item.tahun_ajaran, sem: Number(item.semester) === 2 ? 2 : 1 })),
	];

	return (
		<div className='bg-white p-6 sm:p-8 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-6'>
			{/* Header Tunggal */}
			<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-black pb-4'>
				<div className='space-y-1'>
					<h2 className='text-lg sm:text-xl font-black text-black flex items-center gap-2'>
						<MapPin className='w-5 h-5 text-black' />
						<span>Pengaturan Titimangsa &amp; Kepala Sekolah</span>
					</h2>
					<p className='text-xs text-gray-600'>
						Pilih periode Tahun Ajaran &amp; Semester, isi tanggal pembagian rapor serta identitas Kepala Sekolah, lalu simpan dalam satu formulir ini.
					</p>
				</div>
				<div className='flex items-center gap-2 flex-wrap shrink-0'>
					<Link
						href={sekolahHref}
						className='px-3.5 py-2 bg-emerald-200 hover:bg-emerald-300 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all flex items-center gap-1.5 cursor-pointer'
						title='Kelola Cover Rapor & Identitas Sekolah (Lembar 2)'>
						<School className='w-4 h-4' />
						<span>Cover &amp; Identitas Sekolah</span>
					</Link>
					<Link
						href={cetakHref}
						className='px-3.5 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all flex items-center gap-2 cursor-pointer'
						title='Buka Pratinjau & Cetak Lembar Rapor Digital'>
						<Printer className='w-4 h-4' />
						<span>Buka Cetak Rapor →</span>
					</Link>
				</div>
			</div>

			{isKepsek && (
				<div className='p-3.5 bg-emerald-50 border-2 border-black rounded-2xl flex items-center gap-3 text-xs text-emerald-950 font-medium'>
					<ShieldCheck className='w-5 h-5 text-emerald-700 shrink-0' />
					<span>
						<strong>Hak Kelola Kepala Sekolah:</strong> Semua pengaturan tanggal pembagian rapor per periode, tempat TTD, dan pejabat Kepala Sekolah langsung berlaku saat mencetak rapor.
					</span>
				</div>
			)}

			{/* Pilih Cepat Periode */}
			<div className='space-y-2'>
				<span className='block text-[11px] font-black uppercase text-gray-700'>
					1. Pilih Periode Tahun Ajaran &amp; Semester:
				</span>
				<div className='flex flex-wrap items-center gap-2'>
					{mergedPeriodChips.map((q) => {
						const qKey = `${q.ta}__sem_${q.sem}`;
						const hasSaved = periodeList.some((p) => p.key === qKey);
						const isSelected =
							String(unifiedForm.tahun_ajaran || '').trim() === q.ta &&
							Number(unifiedForm.semester) === q.sem;
						return (
							<button
								key={qKey}
								type='button'
								onClick={() => onSelectPeriode(q.ta, q.sem)}
								className={`px-3 py-1.5 rounded-xl border-2 border-black text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
									isSelected
										? 'bg-yellow-300 shadow-[2px_2px_0px_#000]'
										: hasSaved
										? 'bg-emerald-100 hover:bg-emerald-200'
										: 'bg-gray-50 hover:bg-gray-100'
								}`}>
								<span>
									{q.ta} · {q.sem === 2 ? 'Genap' : 'Ganjil'}
								</span>
								{hasSaved && <Check className='w-3.5 h-3.5 text-emerald-700' />}
							</button>
						);
					})}
				</div>
			</div>

			{/* Satu Formulir Tunggal */}
			<form onSubmit={onSaveUnified} className='space-y-4 max-w-5xl'>
				<div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'>
					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Tahun Ajaran
						</label>
						<input
							type='text'
							list='erapor-ta-datalist'
							value={unifiedForm.tahun_ajaran}
							onChange={(e) => setUnifiedForm({ ...unifiedForm, tahun_ajaran: e.target.value })}
							placeholder='2026/2027 atau 2027/2028'
							className='w-full px-3.5 py-2.5 bg-gray-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none'
						/>
						<datalist id='erapor-ta-datalist'>
							{[
								...new Set([
									...tahunAjarOptions,
									tahunAjaran,
									'2026/2027',
									'2027/2028',
									'2028/2029',
									'2029/2030',
								]),
							]
								.filter(Boolean)
								.map((taOpt) => (
									<option key={taOpt} value={taOpt} />
								))}
						</datalist>
					</div>

					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Semester
						</label>
						<select
							value={unifiedForm.semester}
							onChange={(e) => setUnifiedForm({ ...unifiedForm, semester: e.target.value })}
							className='w-full px-3.5 py-2.5 bg-gray-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none cursor-pointer'>
							<option value='1'>Semester 1 (Ganjil)</option>
							<option value='2'>Semester 2 (Genap)</option>
						</select>
					</div>

					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Tanggal Pembagian Rapor
						</label>
						<input
							type='date'
							value={parseIndoOrIsoDateToYmd(unifiedForm.tanggal_rapor)}
							onChange={(e) =>
								setUnifiedForm({
									...unifiedForm,
									tanggal_rapor: e.target.value ? formatYmdOrIndoDateToIndo(e.target.value) : '',
								})
							}
							className='w-full px-3.5 py-2.5 bg-amber-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none cursor-pointer'
						/>
						<p className='text-[11px] text-gray-600 mt-1 font-medium'>
							{unifiedForm.tanggal_rapor ? (
								<>
									Tercetak di rapor: <strong className='text-black'>{formatYmdOrIndoDateToIndo(unifiedForm.tanggal_rapor)}</strong>
								</>
							) : (
								'Pilih tanggal di kalender (otomatis terformat Indonesia).'
							)}
						</p>
					</div>

					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Tempat TTD Rapor
						</label>
						<input
							type='text'
							value={unifiedForm.tempat_rapor}
							onChange={(e) => setUnifiedForm({ ...unifiedForm, tempat_rapor: e.target.value })}
							placeholder='Contoh: Kuala Gading'
							className='w-full px-3.5 py-2.5 bg-gray-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none'
						/>
					</div>
				</div>

				<div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Nama Kepala Sekolah &amp; Gelar
						</label>
						<input
							type='text'
							value={unifiedForm.nama_kepsek}
							onChange={(e) => setUnifiedForm({ ...unifiedForm, nama_kepsek: e.target.value })}
							placeholder='Contoh: Mujib Kodar, S.Pd,I'
							className='w-full px-3.5 py-2.5 bg-gray-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none'
						/>
					</div>

					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							NIP / NPY Kepala Sekolah
						</label>
						<input
							type='text'
							value={unifiedForm.nip_kepsek}
							onChange={(e) => setUnifiedForm({ ...unifiedForm, nip_kepsek: e.target.value })}
							placeholder='Contoh: - atau 1985xxxx xxxx'
							className='w-full px-3.5 py-2.5 bg-gray-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none font-mono'
						/>
					</div>
				</div>

				<div className='grid grid-cols-1 lg:grid-cols-3 gap-4 items-start'>
					<div className='lg:col-span-2'>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Alamat Lengkap Sekolah (Header Kiri Atas Rapor)
						</label>
						<textarea
							rows='2'
							value={unifiedForm.alamat_sekolah}
							onChange={(e) => setUnifiedForm({ ...unifiedForm, alamat_sekolah: e.target.value })}
							placeholder='Alamat lengkap, jalan, desa, kecamatan, kabupaten, dan kode pos...'
							className='w-full px-3.5 py-2.5 bg-gray-50 border-2 border-black rounded-xl text-sm font-bold focus:bg-white focus:outline-none leading-relaxed'
						/>
					</div>

					<div>
						<label className='block text-xs font-black uppercase text-gray-700 mb-1.5'>
							Satuan Pendidikan
						</label>
						<div className='px-3.5 py-2.5 bg-gray-100 border-2 border-black rounded-xl text-xs font-black text-gray-800'>
							{settings.nama_sekolah}
						</div>
						<p className='text-[11px] text-gray-500 mt-1'>
							Ubah nama &amp; logo di{' '}
							<Link href={sekolahHref} className='underline font-bold text-black'>
								Cover &amp; Identitas Sekolah
							</Link>
							.
						</p>
					</div>
				</div>

				<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2'>
					<label className='inline-flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer'>
						<input
							type='checkbox'
							checked={Boolean(unifiedForm.update_default_pejabat)}
							onChange={(e) =>
								setUnifiedForm({ ...unifiedForm, update_default_pejabat: e.target.checked })
							}
							className='w-4 h-4 accent-black border-2 border-black'
						/>
						<span>Jadikan nama Kepsek, tempat TTD &amp; alamat di atas sebagai pengaturan utama semua periode</span>
					</label>

					<button
						type='submit'
						disabled={saving}
						className='px-6 py-3 bg-yellow-300 hover:bg-yellow-400 text-black font-black text-sm rounded-xl border-2 border-black shadow-[3px_3px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 shrink-0'>
						<Save className='w-4 h-4' />
						<span>
							{saving
								? 'Menyimpan...'
								: editingPeriodeKey
								? `Perbarui Periode ${unifiedForm.tahun_ajaran}`
								: 'Simpan Pengaturan Rapor'}
						</span>
					</button>
				</div>
			</form>

			<RaporTitimangsaLivePreview settings={settings} unifiedForm={unifiedForm} />

			{/* Daftar Jadwal Periode Tersimpan (Satu Tempat) */}
			<div className='pt-4 border-t-2 border-black space-y-3'>
				<div className='flex items-center justify-between gap-2'>
					<h3 className='text-sm font-black uppercase text-black flex items-center gap-2'>
						<Calendar className='w-4 h-4' />
						<span>Daftar Tanggal Pembagian Rapor Tersimpan Per Periode</span>
					</h3>
					<span className='text-[11px] font-bold text-gray-500'>
						Untuk mengubah jadwal periode, pilih periode pada tombol di atas lalu simpan ulang
					</span>
				</div>

				<div className='overflow-x-auto border-2 border-black rounded-2xl'>
					<table className='w-full text-left border-collapse text-xs'>
						<thead>
							<tr className='bg-gray-100 border-b-2 border-black text-[11px] font-black uppercase text-gray-800'>
								<th className='px-4 py-3'>Tahun Ajaran</th>
								<th className='px-4 py-3'>Semester</th>
								<th className='px-4 py-3'>Tempat &amp; Tanggal Rapor</th>
								<th className='px-4 py-3'>Kepala Sekolah (TTD)</th>
								<th className='px-4 py-3 text-right'>Hapus</th>
							</tr>
						</thead>
						<tbody className='divide-y divide-gray-200'>
							{periodeList.length === 0 ? (
								<tr>
									<td colSpan={5} className='px-4 py-6 text-center text-gray-500 font-medium'>
										Belum ada jadwal tanggal per periode tersimpan. Isi tanggal pada form di atas lalu klik <strong>Simpan Pengaturan Rapor</strong>.
									</td>
								</tr>
							) : (
								periodeList.map((item) => {
									const isCurrent =
										item.tahun_ajaran === tahunAjaran && Number(item.semester) === Number(semester);
									const isEditingThis = editingPeriodeKey === item.key;
									return (
										<tr
											key={item.key}
											className={
												isEditingThis
													? 'bg-amber-50'
													: isCurrent
													? 'bg-yellow-50/70'
													: 'bg-white hover:bg-gray-50'
											}>
											<td className='px-4 py-3 font-black text-black whitespace-nowrap'>
												<div className='flex items-center gap-2'>
													<span>{item.tahun_ajaran}</span>
													{isCurrent && (
														<span className='px-2 py-0.5 bg-yellow-300 border border-black rounded-md text-[10px] font-black uppercase'>
															Aktif
														</span>
													)}
													{isEditingThis && (
														<span className='px-2 py-0.5 bg-indigo-200 border border-black rounded-md text-[10px] font-black uppercase'>
															Dipilih
														</span>
													)}
												</div>
											</td>
											<td className='px-4 py-3 font-bold text-gray-800 whitespace-nowrap'>
												{item.semester === 2 ? 'Semester 2 (Genap)' : 'Semester 1 (Ganjil)'}
											</td>
											<td className='px-4 py-3 font-bold text-black'>
												{item.tempat_rapor || settings.tempat_rapor || 'Kuala Gading'}, {item.tanggal_rapor}
											</td>
											<td className='px-4 py-3 text-gray-700'>
												{item.nama_kepsek ? (
													<div>
														<p className='font-bold text-black'>{item.nama_kepsek}</p>
														<p className='text-[11px] font-mono text-gray-500'>
															NIP/NPY: {item.nip_kepsek || '-'}
														</p>
													</div>
												) : (
													<span className='text-gray-600'>
														{settings.nama_kepsek || '-'}{' '}
														<span className='text-[11px] text-gray-400'>(utama)</span>
													</span>
												)}
											</td>
											<td className='px-4 py-3 text-right whitespace-nowrap'>
												<button
													type='button'
													onClick={() => onDeletePeriode(item)}
													disabled={saving}
													title='Hapus jadwal periode ini'
													className='px-2.5 py-1.5 bg-rose-200 hover:bg-rose-300 text-black border border-black rounded-lg text-[11px] font-black cursor-pointer inline-flex items-center gap-1 disabled:opacity-50'>
													<Trash2 className='w-3 h-3' />
													<span>Hapus</span>
												</button>
											</td>
										</tr>
									);
								})
							)}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	);
}
