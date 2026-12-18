'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import SectionHeader from '@/app/components/SectionHeader';
import Swal from 'sweetalert2';
import { createClient } from '@/utils/supabase/client';
import { calcNilaiFromBenar as calcNilaiFromBenarUtil, clampScore, buildTaskCompletionSummary, getTaskDisplayTitle, isOnlineTaskId, isValidScore, resolveTaskKkm } from '@/lib/penilaianUtils';
import { fetchTaskDetailFromApi, syncOnlineTaskParent, updateTugasViaApi } from '@/lib/penilaianClient';
import TaskCompletionPanel from '@/app/components/TaskCompletionPanel';

export default function EditNilaiPage() {
	const params = useParams();
	const router = useRouter();
	const { id, tugasId: rawTugasId } = params;
	const tugasId = decodeURIComponent(rawTugasId || '');

	const [judul, setJudul] = useState('');
	const [type, setType] = useState('Formatif');
	const [deskripsi, setDeskripsi] = useState('');
	const [kelas, setKelas] = useState('');
	const [mapel, setMapel] = useState('');
	const [tanggal, setTanggal] = useState('');
	const [siswaList, setSiswaList] = useState([]);
	const [nilaiSiswa, setNilaiSiswa] = useState({});
	const [jumlahBenarSiswa, setJumlahBenarSiswa] = useState({});
	const [modePenilaian, setModePenilaian] = useState('langsung');
	const [totalSoal, setTotalSoal] = useState(25);
	const [skalaMaks, setSkalaMaks] = useState(100);
	const [pembulatan, setPembulatan] = useState('decimal_1');
	const [taskKkm, setTaskKkm] = useState(75);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [searchSiswa, setSearchSiswa] = useState('');

	// Fetch data tugas yang akan diedit
	useEffect(() => {
		if (!tugasId) return;

		const fetchDetailTugas = async () => {
			try {
				const { header: tugasDetail, scores: submittedSiswa = [] } = await fetchTaskDetailFromApi(tugasId);

				if (tugasDetail) {
					const isOnline = isOnlineTaskId(tugasId);
					setJudul(getTaskDisplayTitle(tugasDetail));
					setType(tugasDetail.type || 'Formatif');
					setDeskripsi(isOnline ? '' : (tugasDetail.deskripsi || ''));
					setKelas(tugasDetail.kelas);
					setMapel(tugasDetail.mapel);
					setTanggal(tugasDetail.tanggal);
					setModePenilaian(tugasDetail.mode_penilaian || 'langsung');
					setTotalSoal(tugasDetail.total_soal || 25);
					setSkalaMaks(tugasDetail.skala_maks || 100);
					setPembulatan(tugasDetail.pembulatan || 'decimal_1');

					let kktpList = [];
					try {
						const kRes = await fetch(
							`/api/kktp?tahun_ajar=${encodeURIComponent(tugasDetail.tahun_ajar || '2026/2027')}&semester=${tugasDetail.semester || 1}`,
							{ cache: 'no-store' }
						);
						if (kRes.ok) kktpList = await kRes.json();
					} catch (e) {}
					setTaskKkm(resolveTaskKkm({ kelas: tugasDetail.kelas, mapel: tugasDetail.mapel, kktpList }));

					// Fetch all students for this class (via API server agar aman dari sesi client kedaluwarsa, dengan fallback Supabase)
					let daftarSiswa = null;
					try {
						const siswaRes = await fetch(`/api/siswa?kelas=${encodeURIComponent(tugasDetail.kelas)}`, { cache: 'no-store' });
						if (siswaRes.ok) {
							const siswaJson = await siswaRes.json();
							if (Array.isArray(siswaJson)) daftarSiswa = siswaJson;
						}
					} catch (e) {}

					if (!daftarSiswa) {
						const supabase = createClient();
						let { data: dSiswa, error: errSiswa } = await supabase
							.from('siswa')
							.select('id, nama_lengkap, status, nomor_absen')
							.eq('kelas', tugasDetail.kelas)
							.order('nomor_absen', { ascending: true, nullsFirst: false })
							.order('nama_lengkap', { ascending: true });

						if (errSiswa && (errSiswa.code === '42703' || errSiswa.message?.includes('nomor_absen'))) {
							const fallback = await supabase
								.from('siswa')
								.select('id, nama_lengkap, status')
								.eq('kelas', tugasDetail.kelas)
								.order('nama_lengkap', { ascending: true });
							daftarSiswa = fallback.data;
						} else {
							daftarSiswa = dSiswa;
						}
						if (errSiswa && !daftarSiswa) console.error('Error fetching siswa', errSiswa);
					}

					let finalSiswaList = [];

					if (daftarSiswa && daftarSiswa.length > 0) {
						finalSiswaList = daftarSiswa.map((s, index) => {
							const found = submittedSiswa.find(sub => sub.siswa_id === s.id);
							const nomorAbsen = String(s.nomor_absen || index + 1);
							return {
								id: s.id,
								nama_lengkap: s.nama_lengkap,
								status: s.status,
								absen: nomorAbsen,
								nilai: found && found.nilai !== null ? found.nilai : '',
								jumlah_benar: found && found.jumlah_benar !== null && found.jumlah_benar !== undefined ? found.jumlah_benar : '',
								rowId: found ? found.id : null,
							};
						});
					} else {
						// FALLBACK
						console.warn("Daftar siswa kosong untuk kelas:", tugasDetail.kelas);
						finalSiswaList = submittedSiswa.map((item) => ({
							id: item.siswa_id,
							nama_lengkap: item.nama_siswa,
							status: 'Aktif',
							absen: '-',
							nilai: item.nilai,
							jumlah_benar: item.jumlah_benar,
							rowId: item.id,
						}));
					}

					setSiswaList(finalSiswaList);

					const initialNilai = {};
					const initialBenar = {};
					finalSiswaList.forEach((siswa) => {
						initialNilai[siswa.id] = siswa.nilai !== undefined && siswa.nilai !== null ? String(siswa.nilai) : '';
						initialBenar[siswa.id] = siswa.jumlah_benar !== undefined && siswa.jumlah_benar !== null ? String(siswa.jumlah_benar) : '';
					});
					setNilaiSiswa(initialNilai);
					setJumlahBenarSiswa(initialBenar);
				}
			} catch (error) {
				console.error('Error fetching tugas:', error);
				Swal.fire({
					icon: 'error',
					title: 'Gagal Memuat Data',
					text: error.message,
					confirmButtonColor: '#4F46E5',
				});
			} finally {
				setLoading(false);
			}
		};

		fetchDetailTugas();
	}, [tugasId]);

	// Kalkulasi Nilai dari Jumlah Benar (helper terpusat)
	const calcNilaiFromBenar = (benar, total = totalSoal, skala = skalaMaks, roundType = pembulatan) => {
		return calcNilaiFromBenarUtil(benar, total, skala, roundType);
	};

	// Handle perubahan nilai siswa (Mode Langsung)
	const handleNilaiChange = (siswaId, value) => {
		if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
			setNilaiSiswa((prev) => ({
				...prev,
				[siswaId]: value,
			}));
		}
	};

	// Handle perubahan jumlah benar (Mode Jumlah Benar)
	const handleJumlahBenarChange = (siswaId, value) => {
		const max = parseFloat(totalSoal) || 100;
		if (value === '') {
			setJumlahBenarSiswa((prev) => ({ ...prev, [siswaId]: '' }));
			setNilaiSiswa((prev) => ({ ...prev, [siswaId]: '' }));
			return;
		}
		let num = parseFloat(value);
		if (num < 0) num = 0;
		if (num > max) num = max;
		const clampedStr = String(num);
		setJumlahBenarSiswa((prev) => ({ ...prev, [siswaId]: clampedStr }));
		const calculated = calcNilaiFromBenar(clampedStr, totalSoal, skalaMaks, pembulatan);
		setNilaiSiswa((prev) => ({ ...prev, [siswaId]: String(calculated) }));
	};

	// Recalculate saat konfigurasi Total Soal / Skala / Pembulatan berubah
	const recalculateLiveScores = (nextTotal = totalSoal, nextSkala = skalaMaks, nextPembulatan = pembulatan) => {
		if (modePenilaian !== 'jumlah_benar') return;
		const t = Math.max(1, parseFloat(nextTotal) || 100);
		const updatedNilai = {};
		const updatedBenar = {};
		Object.keys(jumlahBenarSiswa).forEach((id) => {
			const b = jumlahBenarSiswa[id];
			if (isValidScore(b)) {
				const clamped = Math.min(Math.max(parseFloat(b) || 0, 0), t);
				updatedBenar[id] = String(clamped);
				updatedNilai[id] = String(calcNilaiFromBenar(clamped, t, nextSkala, nextPembulatan));
			}
		});
		setJumlahBenarSiswa((prev) => ({ ...prev, ...updatedBenar }));
		setNilaiSiswa((prev) => ({ ...prev, ...updatedNilai }));
	};

	const handleTotalSoalChange = (newTotal) => {
		setTotalSoal(newTotal);
		recalculateLiveScores(newTotal, skalaMaks, pembulatan);
	};

	const handleSkalaMaksChange = (newSkala) => {
		setSkalaMaks(newSkala);
		recalculateLiveScores(totalSoal, newSkala, pembulatan);
	};

	const handlePembulatanChange = (newPembulatan) => {
		setPembulatan(newPembulatan);
		recalculateLiveScores(totalSoal, skalaMaks, newPembulatan);
	};

	// Quick Actions (Set All Max & Clear)
	const handleSetAllMax = () => {
		const newBenar = {};
		const newNilai = {};
		const max = parseFloat(totalSoal) || 25;
		const calculated = calcNilaiFromBenar(max, totalSoal, skalaMaks, pembulatan);
		siswaList.forEach((s) => {
			if (s.status === 'Aktif') {
				newBenar[s.id] = String(max);
				newNilai[s.id] = String(calculated);
			}
		});
		setJumlahBenarSiswa((prev) => ({ ...prev, ...newBenar }));
		setNilaiSiswa((prev) => ({ ...prev, ...newNilai }));

		const Toast = Swal.mixin({
			toast: true,
			position: 'top-end',
			showConfirmButton: false,
			timer: 2000,
			timerProgressBar: true,
		});
		Toast.fire({
			icon: 'success',
			title: `Semua siswa diisi ${max} Benar (Nilai ${calculated})`,
		});
	};

	const handleClearAll = () => {
		setNilaiSiswa({});
		setJumlahBenarSiswa({});
	};

	const getNilaiColor = (nilaiValue) => {
		if (!isValidScore(nilaiValue)) return 'bg-[#E8E8E8] text-[#0D0D0D]';
		const n = Number(nilaiValue);
		if (n >= 90) return 'bg-[#00A693] text-white';
		if (n >= 80) return 'bg-[#2F80ED] text-white';
		if (n >= 70) return 'bg-[#F5C518] text-[#0D0D0D]';
		if (n >= 60) return 'bg-[#E8451A] text-white';
		return 'bg-[#0D0D0D] text-white';
	};

	// Handle submit update
	const handleSubmit = async (e) => {
		e.preventDefault();

		// Konfirmasi
		const result = await Swal.fire({
			title: 'Update Nilai?',
			text: 'Nilai dan konfigurasi yang diubah akan tersimpan',
			icon: 'question',
			showCancelButton: true,
			confirmButtonColor: '#4F46E5',
			cancelButtonColor: '#6B7280',
			confirmButtonText: 'Ya, Update',
			cancelButtonText: 'Batal',
		});

		if (!result.isConfirmed) return;

		setSaving(true);

		try {
			const safeTotalSoal = Math.max(1, parseInt(totalSoal) || 100);
			const safeSkalaMaks = clampScore(parseInt(skalaMaks) || 100, 1, 100);
			const isOnline = isOnlineTaskId(tugasId);

			const nilaiPayload = siswaList
				.filter((siswa) => !siswa.status || siswa.status === 'Aktif')
				.map((siswa) => ({
					siswa_id: siswa.id,
					nama_siswa: siswa.nama_lengkap,
					nilai: nilaiSiswa[siswa.id],
					jumlah_benar: jumlahBenarSiswa[siswa.id],
				}));

			const batchRes = await updateTugasViaApi({
				tugasId,
				judul: judul.trim(),
				type,
				deskripsi,
				kelas,
				mapel,
				tanggal,
				mode_penilaian: modePenilaian,
				total_soal: safeTotalSoal,
				skala_maks: safeSkalaMaks,
				pembulatan,
				nilai: nilaiPayload,
			});

			if (isOnline) {
				await syncOnlineTaskParent({
					tugasId,
					judul: judul.trim(),
					type,
					kategori: type || 'Formatif',
				});
			}

			const updatedCount = (batchRes?.updatedCount || 0) + (batchRes?.insertedCount || 0);

			await Swal.fire({
				icon: 'success',
				title: 'Berhasil!',
				text: `${updatedCount} nilai berhasil diperbarui`,
				confirmButtonColor: '#4F46E5',
				timer: 2000,
				timerProgressBar: true,
			});

			router.refresh();
			router.push(`/kelas/${id}/nilai/${tugasId}`);
		} catch (error) {
			console.error('Error updating nilai:', error);
			Swal.fire({
				icon: 'error',
				title: 'Gagal Memperbarui',
				text: error.message,
				confirmButtonColor: '#4F46E5',
			});
		} finally {
			setSaving(false);
		}
	};

	const filteredSiswa = siswaList.filter((s) => (s.nama_lengkap?.toLowerCase() || '').includes(searchSiswa.toLowerCase()) || (s.nis?.toLowerCase() || '').includes(searchSiswa.toLowerCase()));

	if (loading) {
		return (
			<div className='min-h-screen bg-[#FFF5F0] bg-[url("data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9IiMwMDAwMDAiIGZpbGwtb3BhY2l0eT0iMC4xIi8+PC9zdmc+")] flex flex-col font-sans'>
				<div className='bg-[#00A693] border-b-[4px] border-[#0D0D0D] p-6 flex items-center gap-4'>
					<button onClick={() => router.back()} className='p-3 bg-white border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_#0D0D0D] transition-all rounded-none'>
						<svg className='w-6 h-6' fill='none' stroke='currentColor' strokeWidth={4} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M15 19l-7-7 7-7'/></svg>
					</button>
					<h1 className='text-2xl font-black text-white uppercase tracking-widest drop-shadow-[2px_2px_0px_#0D0D0D]'>EDIT NILAI</h1>
				</div>
				<div className='flex items-center justify-center flex-1'>
					<div className='bg-white border-[4px] border-[#0D0D0D] p-6 shadow-[8px_8px_0px_0px_#0D0D0D] font-black uppercase text-lg animate-pulse'>MEMUAT DATA...</div>
				</div>
			</div>
		);
	}

	return (
		<div className='min-h-screen bg-[#FFF5F0] bg-[url("data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9IiMwMDAwMDAiIGZpbGwtb3BhY2l0eT0iMC4xIi8+PC9zdmc+")] pb-20 font-sans'>
			{/* Header Brutalist */}
			<div className='bg-[#8B5CF6] border-b-[4px] border-[#0D0D0D] pb-16 pt-10 px-4 sm:px-8 relative overflow-hidden'>
				<div className='absolute top-4 right-10 w-24 h-24 bg-[#FF90E8] border-[4px] border-[#0D0D0D] rounded-full shadow-[4px_4px_0px_0px_#0D0D0D] hidden md:block'></div>
				<div className='absolute bottom-8 left-1/4 w-12 h-12 bg-[#F5C518] border-[4px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] rotate-45 hidden md:block'></div>

				<div className='max-w-4xl mx-auto relative z-10'>
					<div className='flex items-center gap-4 mb-4'>
						<button
							onClick={() => router.back()}
							className='p-3 bg-white border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] text-[#0D0D0D] hover:-translate-y-1 hover:-translate-x-1 hover:shadow-[8px_8px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all rounded-none'>
							<svg className='w-8 h-8' fill='none' stroke='currentColor' strokeWidth={4} viewBox='0 0 24 24'><path strokeLinecap='round' strokeLinejoin='round' d='M15 19l-7-7 7-7'/></svg>
						</button>
						<div>
							<h1 className='text-3xl sm:text-5xl font-black text-white uppercase tracking-widest drop-shadow-[4px_4px_0px_#0D0D0D]'>
								EDIT NILAI
							</h1>
						</div>
					</div>
				</div>
			</div>

			<form onSubmit={handleSubmit} className='max-w-4xl mx-auto px-4 sm:px-8 -mt-8 relative z-20 space-y-8'>
				
				{/* Section 1: Judul Tugas & Mode Penilaian */}
				<div className='bg-white p-6 border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D] space-y-6'>
					<div>
						<label className='block text-sm font-black text-[#0D0D0D] uppercase tracking-wider mb-2'>JUDUL TUGAS</label>
						<input
							type='text'
							value={judul}
							onChange={(e) => setJudul(e.target.value)}
							className='w-full px-4 py-4 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] outline-none rounded-none text-xl transition-all uppercase'
							required
						/>
					</div>

					{/* Mode Penilaian Switcher */}
					<div className='p-4 bg-[#FFF5F0] border-3 border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D]'>
						<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-widest mb-3'>
							PILIH METODE PENILAIAN
						</label>
						<div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
							<button
								type='button'
								onClick={() => setModePenilaian('langsung')}
								className={`py-3 px-4 font-black text-sm uppercase tracking-wider border-3 border-[#0D0D0D] transition-all flex items-center justify-center gap-2 ${
									modePenilaian === 'langsung'
										? 'bg-[#0D0D0D] text-white shadow-[3px_3px_0px_0px_#F5C518] -translate-y-0.5'
										: 'bg-white text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:bg-[#F5C518]'
								}`}>
								<span>🎯</span>
								<span>Nilai Langsung (0 - 100)</span>
							</button>
							<button
								type='button'
								onClick={() => setModePenilaian('jumlah_benar')}
								className={`py-3 px-4 font-black text-sm uppercase tracking-wider border-3 border-[#0D0D0D] transition-all flex items-center justify-center gap-2 ${
									modePenilaian === 'jumlah_benar'
										? 'bg-[#00A693] text-white shadow-[3px_3px_0px_0px_#0D0D0D] -translate-y-0.5'
										: 'bg-white text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:bg-[#A3E635]'
								}`}>
								<span>⭐</span>
								<span>Hitung dari Jumlah Benar</span>
							</button>
						</div>

						{/* Konfigurasi Mode Jumlah Benar */}
						{modePenilaian === 'jumlah_benar' && (
							<div className='mt-4 pt-4 border-t-2 border-[#0D0D0D] space-y-4'>
								<div className='grid grid-cols-1 sm:grid-cols-3 gap-4'>
									<div>
										<label className='block text-[11px] font-black text-[#0D0D0D] uppercase tracking-tight mb-1'>
											Total Soal / Skor Maksimal
										</label>
										<input
											type='number'
											min='1'
											max='500'
											value={totalSoal}
											onChange={(e) => handleTotalSoalChange(e.target.value)}
											onWheel={(e) => e.target.blur()}
											className='w-full px-3 py-2 border-2 border-[#0D0D0D] font-black text-lg text-center bg-white shadow-[2px_2px_0px_0px_#0D0D0D] outline-none'
											placeholder='25'
										/>
									</div>
									<div>
										<label className='block text-[11px] font-black text-[#0D0D0D] uppercase tracking-tight mb-1'>
											Skala Target Nilai (1–100)
										</label>
										<input
											type='number'
											min='1'
											max='100'
											value={skalaMaks}
											onChange={(e) => handleSkalaMaksChange(e.target.value)}
											onWheel={(e) => e.target.blur()}
											className='w-full px-3 py-2 border-2 border-[#0D0D0D] font-black text-lg text-center bg-white shadow-[2px_2px_0px_0px_#0D0D0D] outline-none'
											placeholder='100'
										/>
									</div>
									<div>
										<label className='block text-[11px] font-black text-[#0D0D0D] uppercase tracking-tight mb-1'>
											Format Pembulatan
										</label>
										<div className='relative'>
											<select
												value={pembulatan}
												onChange={(e) => handlePembulatanChange(e.target.value)}
												className='w-full px-3 py-2 border-2 border-[#0D0D0D] font-bold text-sm bg-white shadow-[2px_2px_0px_0px_#0D0D0D] outline-none cursor-pointer appearance-none'>
												<option value='decimal_1'>1 Desimal (cth: 87.5)</option>
												<option value='decimal_2'>2 Desimal (cth: 87.67)</option>
												<option value='round'>Bulat Utuh (cth: 88)</option>
											</select>
											<div className='absolute inset-y-0 right-3 flex items-center pointer-events-none font-bold text-[#0D0D0D]'>▼</div>
										</div>
									</div>
								</div>

								{/* Quick Presets */}
								<div className='flex flex-wrap items-center gap-2'>
									<span className='text-xs font-black uppercase text-gray-600 mr-1'>Preset Soal:</span>
									{[10, 15, 20, 25, 30, 40, 50].map((preset) => (
										<button
											key={preset}
											type='button'
											onClick={() => handleTotalSoalChange(preset)}
											className={`px-3 py-1 text-xs font-black border-2 border-[#0D0D0D] transition-all ${
												parseInt(totalSoal) === preset
													? 'bg-[#F5C518] text-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] -translate-y-0.5'
													: 'bg-white text-[#0D0D0D] shadow-[1px_1px_0px_0px_#0D0D0D] hover:bg-gray-100'
											}`}>
											{preset} Soal
										</button>
									))}
								</div>

								<div className='text-xs font-bold text-[#0D0D0D] bg-[#A3E635] p-2 border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] flex items-center gap-2'>
									<span>💡</span>
									<span>
										Rumus: <b>(Jumlah Benar ÷ {totalSoal || 25}) × {skalaMaks || 100}</b>. Nilai otomatis dihitung dan dikonversi saat disimpan.
									</span>
								</div>
							</div>
						)}
					</div>
				</div>

				{/* Section 2: Detail Tugas */}
				<div className='bg-[#F5C518] p-6 border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D]'>
					<div className='grid grid-cols-1 md:grid-cols-3 gap-6'>
						<div>
							<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-wider mb-2'>KELAS (READ ONLY)</label>
							<input
								type='text'
								value={kelas}
								readOnly
								className='w-full px-4 py-3 bg-[#E5E7EB] border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black text-lg uppercase shadow-[4px_4px_0px_0px_#0D0D0D] cursor-not-allowed pointer-events-none'
							/>
						</div>
						<div>
							<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-wider mb-2'>MATA PELAJARAN (READ ONLY)</label>
							<input
								type='text'
								value={mapel}
								readOnly
								className='w-full px-4 py-3 bg-[#E5E7EB] border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black text-lg uppercase shadow-[4px_4px_0px_0px_#0D0D0D] cursor-not-allowed pointer-events-none'
							/>
						</div>
						<div>
							<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-wider mb-2'>TANGGAL</label>
							<input
								type='date'
								value={tanggal}
								onChange={(e) => setTanggal(e.target.value)}
								className='w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black text-lg shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] outline-none rounded-none uppercase cursor-pointer transition-all'
								required
							/>
						</div>
					</div>
					{/* Tambahan Baris untuk Tipe Tugas & Deskripsi */}
					<div className='grid grid-cols-1 md:grid-cols-2 gap-6 mt-6'>
						<div>
							<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-wider mb-2'>TIPE TUGAS</label>
							<div className='relative'>
								<select
									value={type}
									onChange={(e) => setType(e.target.value)}
									className='w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black text-lg uppercase shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] outline-none rounded-none cursor-pointer transition-all appearance-none'
								>
									<option value='Formatif'>Formatif</option>
									<option value='Sumatif'>Sumatif</option>
									<option value='SAS'>SAS</option>
								</select>
								<div className='absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none'>
									<svg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' strokeWidth='3' stroke='currentColor' className='w-5 h-5'>
										<path strokeLinecap='round' strokeLinejoin='round' d='m19.5 8.25-7.5 7.5-7.5-7.5' />
									</svg>
								</div>
							</div>
						</div>
						<div>
							<label className='block text-xs font-black text-[#0D0D0D] uppercase tracking-wider mb-2'>DESKRIPSI (OPSIONAL)</label>
							<textarea
								value={deskripsi}
								onChange={(e) => setDeskripsi(e.target.value)}
								placeholder='Contoh: BAB 1 Eksponen'
								className='w-full px-4 py-3 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-medium text-base shadow-[4px_4px_0px_0px_#0D0D0D] focus:shadow-[6px_6px_0px_0px_#0D0D0D] outline-none rounded-none transition-all min-h-[56px] resize-y'
								rows='1'
							></textarea>
						</div>
					</div>
				</div>

				{/* Panel Siswa Belum Dinilai & Di Bawah KKM */}
				<TaskCompletionPanel
					summary={buildTaskCompletionSummary({
						activeStudents: siswaList,
						scores: nilaiSiswa,
						kkm: taskKkm,
					})}
					taskTitle={judul}
					onSelectStudent={(student) => setSearchSiswa(student.nama_lengkap)}
				/>

				{/* Section 3: Daftar Nilai Siswa */}
				<div className='bg-white border-[4px] border-[#0D0D0D] shadow-[8px_8px_0px_0px_#0D0D0D] overflow-hidden'>
					<div className='bg-[#0D0D0D] px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4'>
						<div className='flex items-center gap-3'>
							<h3 className='text-white font-black uppercase tracking-widest'>DAFTAR SISWA</h3>
							<span className='bg-[#F5C518] text-[#0D0D0D] text-[10px] font-black px-2 py-1 border-[2px] border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D]'>
								{modePenilaian === 'jumlah_benar' ? `TOTAL ${totalSoal} SOAL` : 'SKALA 0-100'}
							</span>
						</div>
						
						{/* Search Box */}
						<div className='relative w-full md:w-64'>
							<div className='absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none'>
								<svg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' strokeWidth='3' stroke='currentColor' className='w-5 h-5 text-[#0D0D0D]'><path strokeLinecap='round' strokeLinejoin='round' d='M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z' /></svg>
							</div>
							<input
								type='text'
								placeholder='CARI SISWA...'
								value={searchSiswa}
								onChange={(e) => setSearchSiswa(e.target.value)}
								className='w-full pl-10 pr-4 py-2 bg-white border-[3px] border-[#0D0D0D] text-[#0D0D0D] font-black placeholder-gray-500 uppercase outline-none focus:shadow-[4px_4px_0px_0px_#0D0D0D] transition-all'
							/>
						</div>
					</div>

					{/* Toolbar Cepat Mode Jumlah Benar */}
					{modePenilaian === 'jumlah_benar' && (
						<div className='p-3 bg-[#FFF5F0] border-b-3 border-[#0D0D0D] flex flex-wrap items-center justify-between gap-2'>
							<div className='flex items-center gap-2'>
								<button
									type='button'
									onClick={handleSetAllMax}
									className='px-3 py-1.5 bg-[#00A693] text-white font-black text-xs uppercase tracking-wider border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_#0D0D0D] transition-all flex items-center gap-1.5'>
									<span>✨</span>
									<span>Isi Semua Benar ({totalSoal})</span>
								</button>
								<button
									type='button'
									onClick={handleClearAll}
									className='px-3 py-1.5 bg-white text-[#E8451A] font-black text-xs uppercase tracking-wider border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_#0D0D0D] transition-all'>
									🧹 Kosongkan
								</button>
							</div>
							<span className='text-xs font-black text-[#0D0D0D] bg-white px-2 py-1 border-2 border-[#0D0D0D] shadow-[1px_1px_0px_0px_#0D0D0D]'>
								Maks: {totalSoal} Soal
							</span>
						</div>
					)}

					<div className='max-h-[500px] overflow-y-auto bg-[#FFF5F0]'>
						{filteredSiswa.length > 0 ? (
							filteredSiswa.map((siswa, index) => {
								const nilaiVal = nilaiSiswa[siswa.id] || '';
								const benarVal = jumlahBenarSiswa[siswa.id] !== undefined ? jumlahBenarSiswa[siswa.id] : '';

								return (
									<div
										key={siswa.id}
										className={`flex items-center justify-between gap-4 p-4 transition-colors group border-b-[3px] border-[#0D0D0D] ${siswa.status !== 'Aktif' ? 'bg-gray-100 opacity-60' : 'bg-white hover:bg-[#FFF5F0]'}`}>
										
										<div className='flex items-center gap-4 flex-1'>
											<div className='w-8 h-8 flex items-center justify-center bg-[#0D0D0D] text-white font-black text-sm rounded-full shadow-[2px_2px_0px_0px_#0D0D0D]'>
												{siswa.absen || index + 1}
											</div>
											<div className='text-base font-black text-[#0D0D0D] uppercase'>
												{siswa.nama_lengkap}
												{siswa.status && siswa.status !== 'Aktif' && (
													<span className='ml-2 inline-flex items-center text-[10px] font-black uppercase tracking-wider text-white bg-red-600 px-2 py-0.5 rounded-full border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] align-middle'>
														{siswa.status}
													</span>
												)}
											</div>
										</div>

										{modePenilaian === 'jumlah_benar' ? (
											<div className='flex items-center gap-3'>
												<div className='relative w-28'>
													<input
														type='number'
														min='0'
														max={totalSoal}
														disabled={siswa.status && siswa.status !== 'Aktif'}
														value={benarVal}
														onChange={(e) => handleJumlahBenarChange(siswa.id, e.target.value)}
														onWheel={(e) => e.target.blur()}
														placeholder='0'
														className='w-full px-2 py-2 text-center bg-white border-[3px] border-[#0D0D0D] shadow-[3px_3px_0px_0px_#0D0D0D] text-[#0D0D0D] font-black text-lg outline-none focus:-translate-y-0.5 focus:shadow-[5px_5px_0px_0px_#0D0D0D] transition-all disabled:opacity-50 disabled:bg-gray-100 disabled:cursor-not-allowed'
													/>
													<span className='absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 pointer-events-none'>/{totalSoal}</span>
												</div>
												<div
													className={`w-16 h-10 flex items-center justify-center rounded-xl font-black border-2 border-[#0D0D0D] shadow-[2px_2px_0px_0px_#0D0D0D] ${getNilaiColor(
														nilaiVal,
													)}`}>
													{nilaiVal !== '' && Number(nilaiVal) >= 0 ? nilaiVal : '-'}
												</div>
											</div>
										) : (
											<div className='w-24'>
												<input
													type='number'
													min='0'
													max='100'
													disabled={siswa.status && siswa.status !== 'Aktif'}
													value={nilaiVal}
													onChange={(e) => {
														const value = e.target.value;
														if (value === '' || (parseFloat(value) >= 0 && parseFloat(value) <= 100)) {
															handleNilaiChange(siswa.id, value);
														}
													}}
													onWheel={(e) => e.target.blur()}
													placeholder='0'
													className='w-full px-2 py-2 text-center bg-white border-[3px] border-[#0D0D0D] shadow-[4px_4px_0px_0px_#0D0D0D] text-[#0D0D0D] font-black text-xl outline-none focus:-translate-y-1 focus:shadow-[6px_6px_0px_0px_#0D0D0D] transition-all disabled:opacity-50 disabled:bg-gray-100 disabled:cursor-not-allowed'
												/>
											</div>
										)}
									</div>
								);
							})
						) : (
							<div className='p-8 text-center bg-white border-b-[3px] border-[#0D0D0D]'>
								<div className='text-4xl mb-2'>📭</div>
								<div className='text-[#0D0D0D] font-black uppercase'>TIDAK ADA SISWA</div>
							</div>
						)}
					</div>
				</div>

				{/* Tombol Action */}
				<div className='flex flex-col sm:flex-row gap-4 pt-4'>
					<button
						type='button'
						onClick={() => router.back()}
						className='flex-1 px-6 py-4 bg-white text-[#0D0D0D] border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:shadow-[8px_8px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all font-black uppercase tracking-widest text-center'>
						BATAL
					</button>
					<button
						type='submit'
						disabled={saving}
						className='flex-1 px-6 py-4 bg-[#A3E635] text-[#0D0D0D] border-[4px] border-[#0D0D0D] shadow-[6px_6px_0px_0px_#0D0D0D] hover:-translate-y-1 hover:shadow-[8px_8px_0px_0px_#0D0D0D] active:translate-y-1 active:translate-x-1 active:shadow-none transition-all font-black uppercase tracking-widest text-center disabled:opacity-50 disabled:cursor-not-allowed'>
						{saving ? 'MENYIMPAN...' : 'SIMPAN PERUBAHAN'}
					</button>
				</div>
			</form>
		</div>
	);
}

