'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
	AlertTriangle,
	Calendar,
	Check,
	Printer,
	School,
	ShieldCheck,
} from 'lucide-react';
import Loader from '@/app/components/loading';
import AcademicPeriodChip, { ArchiveBanner } from '@/app/components/AcademicPeriodChip';
import { useAcademic } from '@/context/AcademicContext';
import TitimangsaRaporSection from '@/components/erapor/TitimangsaRaporSection';
import { useTitimangsaSettings } from '@/hooks/useTitimangsaSettings';

export default function KepsekTitimangsaPage() {
	const { tahunAjar, semester: academicSemester, isLoading: isAcademicLoading } = useAcademic();
	const tahunAjaran = tahunAjar || '2026/2027';
	const semester = academicSemester || 1;

	const [loading, setLoading] = useState(true);
	const [notification, setNotification] = useState(null);

	const showToast = useCallback((msg, type = 'success') => {
		setNotification({ msg, type });
		setTimeout(() => setNotification(null), 4000);
	}, []);

	const {
		settings,
		periodeList,
		tahunAjarOptions,
		editingPeriodeKey,
		saving,
		unifiedForm,
		setUnifiedForm,
		refreshSettings,
		handleSelectPeriode,
		handleSaveUnified,
		handleDeletePeriode,
	} = useTitimangsaSettings({
		tahunAjaran,
		semester,
		showToast,
	});

	useEffect(() => {
		if (isAcademicLoading || !tahunAjar || !academicSemester) return;
		let cancelled = false;
		async function loadInitial() {
			try {
				setLoading(true);
				await refreshSettings();
			} finally {
				if (!cancelled) setLoading(false);
			}
		}
		loadInitial();
		return () => {
			cancelled = true;
		};
	}, [isAcademicLoading, tahunAjar, academicSemester, refreshSettings]);

	if (loading) {
		return (
			<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12'>
				<div className='p-16 text-center bg-white border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
					<Loader />
					<p className='text-sm font-black text-black'>Memuat Pengaturan Titimangsa Rapor...</p>
				</div>
			</div>
		);
	}

	return (
		<div className='max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 pb-20'>
			<ArchiveBanner />

			{notification && (
				<div
					className={`fixed bottom-6 right-6 z-50 px-5 py-3 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] text-xs font-black flex items-center gap-2 ${
						notification.type === 'error' ? 'bg-rose-200 text-rose-900' : 'bg-emerald-200 text-emerald-900'
					}`}>
					{notification.type === 'error' ? <AlertTriangle className='w-4 h-4' /> : <Check className='w-4 h-4' />}
					<span>{notification.msg}</span>
				</div>
			)}

			{/* Header Banner Khusus Kepala Sekolah */}
			<div className='p-6 bg-gradient-to-r from-indigo-200 via-indigo-100 to-amber-100 border-3 border-black rounded-3xl shadow-[4px_4px_0px_0px_#000] flex flex-col lg:flex-row lg:items-center justify-between gap-4'>
				<div className='space-y-1.5'>
					<span className='inline-flex items-center gap-1.5 px-3 py-1 bg-black text-white rounded-lg text-[10px] font-black uppercase tracking-wider'>
						<ShieldCheck className='w-3.5 h-3.5 text-indigo-300' />
						<span>Portal Kepala Sekolah · E-Rapor</span>
					</span>
					<h1 className='text-2xl font-black text-black flex items-center gap-2.5'>
						<Calendar className='w-7 h-7 text-black' />
						<span>Titimangsa &amp; Pejabat Penandatangan Rapor</span>
					</h1>
					<p className='text-xs sm:text-sm font-medium text-gray-800 max-w-2xl'>
						Atur tanggal pembagian rapor per Tahun Ajaran &amp; Semester (Ganjil, Genap, hingga TA berikutnya) serta identitas Kepala Sekolah langsung dari portal Kepala Sekolah.
					</p>
				</div>

				<div className='flex items-center gap-2.5 flex-wrap'>
					<Link
						href='/kepsek/sekolah'
						className='px-4 py-2 bg-emerald-200 hover:bg-emerald-300 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2.5px_2.5px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all flex items-center gap-2 cursor-pointer'>
						<School className='w-4 h-4' />
						<span>Cover &amp; Identitas Sekolah</span>
					</Link>
					<Link
						href='/kepsek/rapor/cetak'
						className='px-4 py-2 bg-yellow-300 hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2.5px_2.5px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] transition-all flex items-center gap-2 cursor-pointer'>
						<Printer className='w-4 h-4' />
						<span>Pratinjau / Cetak Rapor</span>
					</Link>
					<AcademicPeriodChip />
				</div>
			</div>

			<TitimangsaRaporSection
				settings={settings}
				tahunAjaran={tahunAjaran}
				semester={semester}
				isKepsek
				saving={saving}
				periodeList={periodeList}
				tahunAjarOptions={tahunAjarOptions}
				editingPeriodeKey={editingPeriodeKey}
				unifiedForm={unifiedForm}
				setUnifiedForm={setUnifiedForm}
				onSelectPeriode={handleSelectPeriode}
				onSaveUnified={handleSaveUnified}
				onDeletePeriode={handleDeletePeriode}
				sekolahHref='/kepsek/sekolah'
				cetakHref='/kepsek/rapor/cetak'
			/>
		</div>
	);
}
