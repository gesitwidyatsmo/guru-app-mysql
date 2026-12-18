'use client';

import { useState } from 'react';
import { DEFAULT_LOGO_KIRI } from '@/lib/defaultLogos';
import { resolveRaporCoverMinistry } from '@/lib/eraporPrintUtils';
import {
	formatYmdOrIndoDateToIndo,
	resolveTitimangsaForPeriod,
} from '@/lib/raporTitimangsaUtils';

/**
 * Live Preview Lembar 1 (Cover Rapor) dan Lembar 2 (Identitas Sekolah)
 * untuk digunakan langsung di /kepsek/sekolah dan /admin/sekolah.
 */
export function RaporCoverAndSchoolPreview({ profil = {} }) {
	const [previewTab, setPreviewTab] = useState('cover'); // 'cover' | 'identitas'
	const resolvedMinistry = resolveRaporCoverMinistry(profil);
	const namaSekolah = profil.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH';
	const logoSrc = profil.logo_kiri || DEFAULT_LOGO_KIRI;

	return (
		<div className='bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_0px_#0D0D0D] space-y-3'>
			<div className='flex flex-wrap items-center justify-between gap-2'>
				<div className='flex items-center gap-2'>
					<span>👁️</span>
					<h3 className='text-xs font-black uppercase text-black'>
						Preview Langsung Rapor
					</h3>
				</div>

				<div className='inline-flex rounded-xl border-2 border-black overflow-hidden bg-gray-100'>
					<button
						type='button'
						onClick={() => setPreviewTab('cover')}
						className={`px-3 py-1 text-[11px] font-black uppercase cursor-pointer transition-colors ${
							previewTab === 'cover' ? 'bg-yellow-300 text-black' : 'text-gray-700 hover:bg-gray-200'
						}`}>
						Lembar 1 · Cover
					</button>
					<button
						type='button'
						onClick={() => setPreviewTab('identitas')}
						className={`px-3 py-1 text-[11px] font-black uppercase cursor-pointer border-l-2 border-black transition-colors ${
							previewTab === 'identitas' ? 'bg-yellow-300 text-black' : 'text-gray-700 hover:bg-gray-200'
						}`}>
						Lembar 2 · Identitas
					</button>
				</div>
			</div>

			{previewTab === 'cover' ? (
				<div className='border-2 border-black rounded-xl bg-white p-5 sm:p-6 shadow-[3px_3px_0px_0px_#0D0D0D] flex flex-col items-center justify-between text-center min-h-[370px] font-sans text-black'>
					<div className='space-y-1'>
						<p className='text-sm font-black uppercase tracking-wider m-0'>RAPOR</p>
						<p className='text-xs font-black uppercase tracking-wide m-0'>{namaSekolah}</p>
					</div>

					<div className='my-4 flex items-center justify-center'>
						<div className='w-24 h-24 flex items-center justify-center'>
							<img
								src={logoSrc}
								alt='Preview Cover Logo Sekolah'
								className='w-full h-full object-contain'
								onError={(e) => {
									e.currentTarget.src = DEFAULT_LOGO_KIRI;
								}}
							/>
						</div>
					</div>

					<div className='w-full max-w-[230px] space-y-2.5 my-2'>
						<div className='space-y-1'>
							<p className='text-[10px] font-bold text-gray-800 m-0'>Nama Peserta Didik :</p>
							<div className='border-2 border-black py-1 px-2 bg-white text-[10px] font-black uppercase tracking-wide'>
								CONTOH NAMA SANTRI
							</div>
						</div>
						<div className='space-y-1'>
							<p className='text-[10px] font-bold text-gray-800 m-0'>NIS / NISN :</p>
							<div className='border-2 border-black py-1 px-2 bg-white text-[10px] font-black tracking-wider'>
								26001 / 0091234567
							</div>
						</div>
					</div>

					<div className='pt-3 space-y-0.5 w-full'>
						<p className='text-[10px] font-black uppercase tracking-wide m-0'>{resolvedMinistry}</p>
						<p className='text-[10px] font-black uppercase tracking-wide m-0'>REPUBLIK INDONESIA</p>
					</div>
				</div>
			) : (
				<div className='border-2 border-black rounded-xl bg-white p-5 shadow-[3px_3px_0px_0px_#0D0D0D] min-h-[370px] font-sans text-black text-[11px]'>
					<div className='text-center mb-4 space-y-0.5'>
						<p className='text-xs font-black uppercase tracking-wide m-0'>RAPOR</p>
						<p className='text-xs font-black uppercase tracking-wide m-0'>{namaSekolah}</p>
					</div>

					<table className='w-full border-collapse leading-relaxed'>
						<tbody>
							<tr>
								<td className='py-0.5 font-bold align-top w-[125px]'>Nama Sekolah</td>
								<td className='py-0.5 text-center align-top w-[12px]'>:</td>
								<td className='py-0.5 font-bold uppercase align-top'>{namaSekolah}</td>
							</tr>
							<tr>
								<td className='py-0.5 font-bold align-top'>NPSN</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top'>{profil.npsn || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 font-bold align-top'>NIS / NSS / NDS</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top'>{profil.nis_nss_nds || '-'}</td>
							</tr>
							<tr>
								<td colSpan={3} className='pt-1.5 pb-0.5 font-bold uppercase text-[10px]'>
									Alamat
								</td>
							</tr>
							<tr>
								<td className='py-0.5 pl-3 align-top'>Satuan Pendidikan</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top leading-snug'>{profil.alamat || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 pl-3 align-top'>Kelurahan / Desa</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top'>{profil.kelurahan_desa || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 pl-3 align-top'>Kecamatan</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top'>{profil.kecamatan || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 pl-3 align-top'>Kota / Kabupaten</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top'>{profil.kota_kabupaten || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 pl-3 align-top'>Provinsi</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 align-top'>{profil.provinsi || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 font-bold align-top'>Website</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 text-blue-900 align-top'>{profil.website || '-'}</td>
							</tr>
							<tr>
								<td className='py-0.5 font-bold align-top'>E-mail</td>
								<td className='py-0.5 text-center align-top'>:</td>
								<td className='py-0.5 text-blue-900 align-top break-all'>{profil.email || '-'}</td>
							</tr>
						</tbody>
					</table>
				</div>
			)}

			<p className='text-[11px] font-bold text-gray-600 flex items-center gap-1.5'>
				<span>ℹ️</span>
				<span>Preview diperbarui otomatis setiap kali Anda mengetik atau mengganti logo.</span>
			</p>
		</div>
	);
}

/**
 * Live Preview Titimangsa, Header Alamat, dan Blok TTD Kepala Sekolah pada Lembar Rapor.
 */
export function RaporTitimangsaLivePreview({ settings = {}, unifiedForm = {} }) {
	const ta = String(unifiedForm.tahun_ajaran || '2026/2027').trim() || '2026/2027';
	const sem = Number(unifiedForm.semester) === 2 ? 2 : 1;
	const fallbackResolved = resolveTitimangsaForPeriod({
		tahunAjaran: ta,
		semester: sem,
		setRapor: settings,
		extraSet: settings,
	});

	const rawDateInput = String(unifiedForm.tanggal_rapor || '').trim();
	const displayDate = formatYmdOrIndoDateToIndo(rawDateInput) || fallbackResolved.tanggalRapor;
	const isUsingAutoDate = !rawDateInput;
	const displayTempat = String(unifiedForm.tempat_rapor || '').trim() || fallbackResolved.tempatRapor;
	const displayKepsek = String(unifiedForm.nama_kepsek || '').trim() || '-';
	const displayNip = String(unifiedForm.nip_kepsek || '').trim() || '-';
	const displayAlamat = String(unifiedForm.alamat_sekolah || '').trim() || '-';
	const namaSekolah = settings.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH';

	return (
		<div className='bg-slate-50 border-2 border-black rounded-2xl p-4 sm:p-5 space-y-3'>
			<div className='flex flex-wrap items-center justify-between gap-2'>
				<span className='text-xs font-black uppercase text-black flex items-center gap-1.5'>
					<span>👁️</span>
					<span>Preview Langsung Tampilan di Rapor</span>
				</span>
				<span className='px-2.5 py-0.5 bg-white border border-black rounded-lg text-[10px] font-black uppercase'>
					{ta} · Sem {sem === 2 ? '2 (Genap)' : '1 (Ganjil)'}
				</span>
			</div>

			<div className='grid grid-cols-1 lg:grid-cols-2 gap-4'>
				{/* Kiri: Preview Header Atas Lembar Nilai Rapor */}
				<div className='bg-white border-2 border-black rounded-xl p-4 text-[11px] text-black space-y-2 shadow-[2px_2px_0px_0px_#0D0D0D]'>
					<div className='text-center pb-1 border-b border-black font-black uppercase tracking-wide text-[11px]'>
						Header Lembar Nilai Rapor
					</div>
					<div className='grid grid-cols-1 sm:grid-cols-2 gap-2 leading-snug'>
						<table className='border-collapse w-full'>
							<tbody>
								<tr>
									<td className='py-0.5 font-semibold align-top w-[88px]'>Nama Sekolah</td>
									<td className='py-0.5 text-center align-top w-[10px]'>:</td>
									<td className='py-0.5 align-top font-bold'>{namaSekolah}</td>
								</tr>
								<tr>
									<td className='py-0.5 font-semibold align-top'>Alamat</td>
									<td className='py-0.5 text-center align-top'>:</td>
									<td className='py-0.5 align-top'>{displayAlamat}</td>
								</tr>
							</tbody>
						</table>
						<table className='border-collapse w-full'>
							<tbody>
								<tr>
									<td className='py-0.5 font-semibold align-top w-[88px]'>Semester</td>
									<td className='py-0.5 text-center align-top w-[10px]'>:</td>
									<td className='py-0.5 align-top'>{sem === 2 ? '2 (Genap)' : '1 (Ganjil)'}</td>
								</tr>
								<tr>
									<td className='py-0.5 font-semibold align-top'>Tahun Pelajaran</td>
									<td className='py-0.5 text-center align-top'>:</td>
									<td className='py-0.5 align-top font-bold'>{ta}</td>
								</tr>
							</tbody>
						</table>
					</div>
				</div>

				{/* Kanan: Preview Blok 3 Tanda Tangan Penutup Rapor */}
				<div className='bg-white border-2 border-black rounded-xl p-4 text-[11px] text-black space-y-3 shadow-[2px_2px_0px_0px_#0D0D0D]'>
					<div className='text-center pb-1 border-b border-black font-black uppercase tracking-wide text-[11px]'>
						Blok Tanda Tangan Penutup Rapor
					</div>
					<div className='flex justify-between items-start gap-2 text-center leading-snug'>
						<div className='w-1/2'>
							<p className='font-semibold m-0'>Mengetahui,</p>
							<p className='font-semibold m-0'>Orang Tua / Wali,</p>
							<div className='h-6' />
							<p className='border-b border-black w-28 mx-auto' />
						</div>
						<div className='w-1/2'>
							<p className='m-0 font-medium'>
								{displayTempat},{' '}
								<span className={isUsingAutoDate ? 'italic text-amber-700' : 'font-bold'}>
									{displayDate}
								</span>
							</p>
							<p className='font-semibold m-0'>Wali Kelas,</p>
							<div className='h-5' />
							<p className='font-bold underline m-0'>Nama Wali Kelas</p>
							<p className='text-[10px] m-0'>NIP. -</p>
						</div>
					</div>
					<div className='text-center leading-snug pt-1'>
						<p className='font-semibold m-0'>Mengetahui,</p>
						<p className='font-semibold m-0'>Kepala {namaSekolah},</p>
						<div className='h-5' />
						<p className='font-bold underline m-0'>{displayKepsek}</p>
						<p className='text-[10px] m-0'>NIP. {displayNip}</p>
					</div>
					{isUsingAutoDate && (
						<p className='text-[10px] text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-2 py-1 text-center font-medium'>
							Tanggal berwarna cokelat di atas adalah perkiraan otomatis karena input tanggal periode masih kosong.
						</p>
					)}
				</div>
			</div>
		</div>
	);
}
