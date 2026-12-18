'use client';

import { useState, useEffect } from 'react';
import {
	BarChart,
	Bar,
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip,
	Legend,
	ResponsiveContainer,
	LineChart,
	Line,
	PieChart,
	Pie,
	Cell
} from 'recharts';
import { getTodayDateString } from '@/lib/dateUtils';
import { useAcademic } from '@/context/AcademicContext';

export default function DashboardCharts() {
	const { buildPeriodeQuery, isLoading: isAcademicLoading } = useAcademic();
	const [poinData, setPoinData] = useState([]);
	const [jurnalData, setJurnalData] = useState([]);
	const [isLoading, setIsLoading] = useState(true);

	useEffect(() => {
		if (isAcademicLoading) return;
		const periodeQuery = buildPeriodeQuery();

		const fetchChartData = async () => {
			try {
				const [resPoin, resSiswa, resJurnal] = await Promise.all([
					fetch(`/api/poin?${periodeQuery}`, { cache: 'no-store' }),
					fetch(`/api/siswa?${periodeQuery}`, { cache: 'no-store' }),
					fetch(`/api/jurnal?${periodeQuery}`, { cache: 'no-store' })
				]);

				if (resPoin.ok && resSiswa.ok && resJurnal.ok) {
					const poin = await resPoin.json();
					const siswa = await resSiswa.json();
					const jurnal = await resJurnal.json();

					// 1. Process Poin per Kelas
					// Gabungkan data poin dengan data siswa untuk mendapatkan kelasnya
					const kelasMap = {}; // { 'X-1': { positif: 10, negatif: 5 } }
					
					// Setup map dengan kelas unik
					siswa.forEach(s => {
						if (s.kelas && !kelasMap[s.kelas]) {
							kelasMap[s.kelas] = { name: s.kelas, Positif: 0, Negatif: 0 };
						}
					});

					// Distribusi poin
					poin.forEach(p => {
						const siswaTerkait = siswa.find(s => s.id === p.siswa_id);
						if (siswaTerkait && siswaTerkait.kelas) {
							const kelas = siswaTerkait.kelas;
							if (p.tipe === 'positif') {
								kelasMap[kelas].Positif += (p.poin || 0);
							} else if (p.tipe === 'negatif') {
								kelasMap[kelas].Negatif += (p.poin || 0);
							}
						}
					});

					const processedPoinData = Object.values(kelasMap).filter(k => k.Positif > 0 || k.Negatif > 0);
					setPoinData(processedPoinData);

					// 2. Process Tren Jurnal 7 Hari Terakhir
					// Generate array of last 7 dates
					const last7Days = [];
					for (let i = 6; i >= 0; i--) {
						const d = new Date();
						d.setDate(d.getDate() - i);
						const dateStr = getTodayDateString(d);
						last7Days.push({ 
							dateStr, 
							name: d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' }),
							'Jurnal Diisi': 0
						});
					}

					// Hitung jurnal per hari
					jurnal.forEach(j => {
						const dayIndex = last7Days.findIndex(d => d.dateStr === j.tanggal);
						if (dayIndex !== -1) {
							last7Days[dayIndex]['Jurnal Diisi'] += 1;
						}
					});

					setJurnalData(last7Days);
				}
			} catch (error) {
				console.error('Error fetching chart data:', error);
			} finally {
				setIsLoading(false);
			}
		};

		fetchChartData();
	}, [buildPeriodeQuery, isAcademicLoading]);

	if (isLoading) {
		return (
			<div className='bg-white border-[3px] border-[#18181B] shadow-[6px_6px_0px_0px_#18181B] rounded-2xl flex items-center justify-center min-h-[300px] mb-8'>
				<div className='animate-pulse flex flex-col items-center gap-4'>
					<div className='w-12 h-12 border-4 border-[#18181B] border-t-[#F2CC8F] rounded-full animate-spin'></div>
					<p className='text-[#18181B] font-black uppercase tracking-wider'>Memuat Visualisasi Data...</p>
				</div>
			</div>
		);
	}

	return (
		<div className='grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-8 mb-8'>
			{/* Chart 1: Poin per Kelas */}
			<div className='bg-white border-[3px] border-[#18181B] shadow-[6px_6px_0px_0px_#18181B] rounded-2xl p-5 sm:p-6'>
				<div className='mb-6 border-b-2 border-[#18181B] pb-4'>
					<h2 className='text-xl sm:text-2xl font-black text-[#18181B] flex items-center gap-3 uppercase tracking-wider'>
						<span className='bg-[#F2CC8F] border-2 border-[#18181B] p-2 rounded-lg shadow-[2px_2px_0px_0px_#18181B]'>📊</span>
						Distribusi Poin Kelas
					</h2>
					<p className='text-sm text-[#18181B]/75 font-bold mt-2'>Akumulasi poin positif dan negatif per kelas</p>
				</div>
				<div className='h-[300px] w-full'>
					{poinData.length > 0 ? (
						<ResponsiveContainer width='100%' height='100%'>
							<BarChart data={poinData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
								<CartesianGrid strokeDasharray='0' vertical={false} stroke='#18181B' strokeOpacity={0.18} strokeWidth={1.5} />
								<XAxis dataKey='name' axisLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tickLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tick={{ fill: '#18181B', fontSize: 13, fontWeight: 'bold' }} />
								<YAxis axisLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tickLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tick={{ fill: '#18181B', fontSize: 13, fontWeight: 'bold' }} />
								<Tooltip 
									cursor={{ fill: 'rgba(24,24,27,0.06)' }}
									contentStyle={{ backgroundColor: '#fff', borderRadius: '10px', border: '2px solid #18181B', boxShadow: '4px 4px 0px 0px #18181B', fontWeight: 'bold', color: '#18181B' }}
									itemStyle={{ color: '#18181B', fontWeight: '900' }}
								/>
								<Legend wrapperStyle={{ paddingTop: '20px', fontWeight: 'bold', color: '#18181B' }} />
								<Bar dataKey='Positif' fill='#52B788' stroke='#18181B' strokeWidth={2.5} radius={[4, 4, 0, 0]} maxBarSize={40} />
								<Bar dataKey='Negatif' fill='#E07A5F' stroke='#18181B' strokeWidth={2.5} radius={[4, 4, 0, 0]} maxBarSize={40} />
							</BarChart>
						</ResponsiveContainer>
					) : (
						<div className='h-full flex items-center justify-center text-[#18181B] bg-[#F6F4EF] rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] font-bold'>
							Belum ada data poin siswa
						</div>
					)}
				</div>
			</div>

			{/* Chart 2: Tren Jurnal */}
			<div className='bg-white border-[3px] border-[#18181B] shadow-[6px_6px_0px_0px_#18181B] rounded-2xl p-5 sm:p-6'>
				<div className='mb-6 border-b-2 border-[#18181B] pb-4'>
					<h2 className='text-xl sm:text-2xl font-black text-[#18181B] flex items-center gap-3 uppercase tracking-wider'>
						<span className='bg-[#EDEAE2] border-2 border-[#18181B] p-2 rounded-lg shadow-[2px_2px_0px_0px_#18181B]'>📈</span>
						Aktivitas Mengajar
					</h2>
					<p className='text-sm text-[#18181B]/75 font-bold mt-2'>Grafik pengisian jurnal mengajar harian (7 Hari)</p>
				</div>
				<div className='h-[300px] w-full'>
					<ResponsiveContainer width='100%' height='100%'>
						<LineChart data={jurnalData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
							<CartesianGrid strokeDasharray='0' vertical={false} stroke='#18181B' strokeOpacity={0.18} strokeWidth={1.5} />
							<XAxis dataKey='name' axisLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tickLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tick={{ fill: '#18181B', fontSize: 13, fontWeight: 'bold' }} />
							<YAxis axisLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tickLine={{ stroke: '#18181B', strokeWidth: 2.5 }} tick={{ fill: '#18181B', fontSize: 13, fontWeight: 'bold' }} allowDecimals={false} />
							<Tooltip 
								contentStyle={{ backgroundColor: '#fff', borderRadius: '10px', border: '2px solid #18181B', boxShadow: '4px 4px 0px 0px #18181B', fontWeight: 'bold', color: '#18181B' }}
								itemStyle={{ color: '#18181B', fontWeight: '900' }}
							/>
							<Line 
								type='linear' 
								dataKey='Jurnal Diisi' 
								stroke='#6C91BF' 
								strokeWidth={3.5} 
								dot={{ r: 5, strokeWidth: 2.5, stroke: '#18181B', fill: '#F2CC8F' }} 
								activeDot={{ r: 8, fill: '#E07A5F', stroke: '#18181B', strokeWidth: 2.5 }} 
							/>
						</LineChart>
					</ResponsiveContainer>
				</div>
			</div>
		</div>
	);
}
