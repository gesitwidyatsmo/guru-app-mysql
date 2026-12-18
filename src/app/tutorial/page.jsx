'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import {
	ArrowLeft,
	BookOpen,
	ChevronDown,
	ChevronUp,
	Film,
	ListOrdered,
	Maximize2,
	Play,
	Search,
	Settings,
	X,
	Database,
} from 'lucide-react';
import Loader from '../components/loading';
import TutorialVideoPlayer from '../components/TutorialVideoPlayer';

const MANAGER_ROLES = new Set(['Admin', 'Superadmin', 'Kurikulum']);

function getHomePathForRole(role) {
	if (role === 'Admin') return '/admin';
	if (role === 'Kurikulum') return '/kurikulum';
	if (role === 'Kepala Sekolah') return '/kepsek';
	if (role === 'Bendahara') return '/bendahara';
	if (role === 'Kesiswaan') return '/kesiswaan';
	if (role === 'Keamanan' || role === 'Keamanan Putra' || role === 'Keamanan Putri') return '/keamanan';
	return '/';
}

const CATEGORY_BADGE_COLORS = {
	Umum: 'bg-yellow-300 text-black',
	Absensi: 'bg-[#00A693] text-white',
	'Jurnal KBM': 'bg-[#2F80ED] text-white',
	'Penilaian & Rapor': 'bg-[#E8451A] text-white',
	'Wali Kelas': 'bg-amber-300 text-black',
	'Kurikulum & Admin': 'bg-purple-300 text-black',
};

export default function TutorialPage() {
	const [tutorials, setTutorials] = useState([]);
	const [configuredCategories, setConfiguredCategories] = useState([]);
	const [tableReady, setTableReady] = useState(true);
	const [loading, setLoading] = useState(true);
	const [errorMsg, setErrorMsg] = useState('');
	const [userRole, setUserRole] = useState('');

	const [searchQuery, setSearchQuery] = useState('');
	const [selectedCategory, setSelectedCategory] = useState('Semua');
	const [onlyWithVideo, setOnlyWithVideo] = useState(false);

	// ID tutorial yang sedang dibuka akordeonnya
	const [expandedId, setExpandedId] = useState(null);
	// Menyimpan index video yang aktif per tutorial ID: { [tutorialId]: number }
	const [activeVideoByTutorial, setActiveVideoByTutorial] = useState({});
	// Menyimpan tutorial ID mana yang sedang menampilkan player inline
	const [openPlayerByTutorial, setOpenPlayerByTutorial] = useState({});
	// Pilihan mode putar video: 'fullscreen' (langsung layar penuh) atau 'inline' (di dalam halaman)
	const [videoPlayMode, setVideoPlayMode] = useState('fullscreen');
	// Modal fullscreen video player
	const [modalPlayer, setModalPlayer] = useState(null);
	const fullscreenModalRef = useRef(null);
	const enteredNativeFsRef = useRef(false);

	useEffect(() => {
		let cancelled = false;

		async function loadData() {
			try {
				const [resTutorials, resAuth] = await Promise.all([
					fetch('/api/tutorials', { cache: 'no-store' }),
					fetch('/api/auth/me', { cache: 'no-store' }),
				]);

				if (resAuth.ok) {
					const authData = await resAuth.json();
					if (!cancelled) {
						setUserRole(authData?.user?.role || '');
					}
				}

				const data = await resTutorials.json();
				if (!resTutorials.ok) {
					throw new Error(data?.error || 'Gagal memuat panduan tutorial.');
				}

				if (!cancelled) {
					const list = Array.isArray(data?.tutorials) ? data.tutorials : [];
					setTutorials(list);
					setConfiguredCategories(
						Array.isArray(data?.options?.categories) ? data.options.categories : []
					);
					setTableReady(data?.tableReady !== false);
					if (list.length > 0) {
						setExpandedId(list[0].id);
					}
				}
			} catch (err) {
				if (!cancelled) {
					setErrorMsg(err.message || 'Terjadi kesalahan saat memuat tutorial.');
				}
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		}

		loadData();
		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		if (!modalPlayer) return;
		const onKeyDown = (e) => {
			if (e.key === 'Escape') setModalPlayer(null);
		};
		const onFsChange = () => {
			const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
			if (!fsEl && enteredNativeFsRef.current) {
				enteredNativeFsRef.current = false;
				setModalPlayer(null);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		document.addEventListener('fullscreenchange', onFsChange);
		document.addEventListener('webkitfullscreenchange', onFsChange);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			document.removeEventListener('fullscreenchange', onFsChange);
			document.removeEventListener('webkitfullscreenchange', onFsChange);
		};
	}, [modalPlayer]);

	const categories = useMemo(() => {
		const used = new Set(tutorials.map((t) => t.kategori).filter(Boolean));
		const ordered = ['Semua'];
		const seen = new Set(['semua']);

		for (const cat of configuredCategories) {
			const clean = String(cat || '').trim();
			if (!clean || seen.has(clean.toLowerCase())) continue;
			if (used.has(clean)) {
				seen.add(clean.toLowerCase());
				ordered.push(clean);
			}
		}

		for (const cat of used) {
			if (!seen.has(cat.toLowerCase())) {
				seen.add(cat.toLowerCase());
				ordered.push(cat);
			}
		}

		return ordered;
	}, [tutorials, configuredCategories]);

	const filteredTutorials = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return tutorials.filter((item) => {
			if (selectedCategory !== 'Semua' && item.kategori !== selectedCategory) return false;
			if (onlyWithVideo && (!item.videos || item.videos.length === 0)) return false;

			if (!q) return true;
			const inTitle = (item.judul || '').toLowerCase().includes(q);
			const inDesc = (item.deskripsi || '').toLowerCase().includes(q);
			const inCat = (item.kategori || '').toLowerCase().includes(q);
			const inSteps = (item.langkah || []).some(
				(s) =>
					(s.judul || '').toLowerCase().includes(q) ||
					(s.deskripsi || '').toLowerCase().includes(q)
			);
			const inVideos = (item.videos || []).some((v) =>
				(v.judul || '').toLowerCase().includes(q)
			);
			return inTitle || inDesc || inCat || inSteps || inVideos;
		});
	}, [tutorials, selectedCategory, onlyWithVideo, searchQuery]);

	const totalVideos = useMemo(
		() => tutorials.reduce((sum, item) => sum + (item.videos?.length || 0), 0),
		[tutorials]
	);

	const canManage = MANAGER_ROLES.has(userRole);
	const backHref = getHomePathForRole(userRole);

	const handleToggleExpand = (id) => {
		setExpandedId((prev) => (prev === id ? null : id));
	};

	const openFullscreenVideoModal = async (title, videos, videoIndex = 0) => {
		enteredNativeFsRef.current = false;
		flushSync(() => {
			setModalPlayer({
				title,
				videos,
				selectedIndex: videoIndex,
			});
		});

		const el = fullscreenModalRef.current;
		const reqFs = el?.requestFullscreen || el?.webkitRequestFullscreen;
		if (reqFs) {
			try {
				await reqFs.call(el);
				enteredNativeFsRef.current = true;
			} catch {
				// Tetap tampil sebagai layar penuh penuh-viewport (mis. iOS Safari)
			}
		}
	};

	const closeFullscreenVideoModal = async () => {
		enteredNativeFsRef.current = false;
		const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
		if (fsEl) {
			try {
				if (document.exitFullscreen) await document.exitFullscreen();
				else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
			} catch {
				// Abaikan jika gagal keluar fullscreen
			}
		}
		setModalPlayer(null);
	};

	const handleOpenVideo = (item, videoIndex = 0) => {
		setActiveVideoByTutorial((prev) => ({ ...prev, [item.id]: videoIndex }));
		if (videoPlayMode === 'fullscreen') {
			openFullscreenVideoModal(item.judul, item.videos || [], videoIndex);
			return;
		}
		setOpenPlayerByTutorial((prev) => ({ ...prev, [item.id]: true }));
	};

	const handleCloseVideo = (tutorialId) => {
		setOpenPlayerByTutorial((prev) => ({ ...prev, [tutorialId]: false }));
	};

	if (loading) {
		return <Loader />;
	}

	return (
		<main className='min-h-screen bg-[var(--background)] text-black pb-20 md:pb-12'>
			<div className='max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6'>
				{/* Header */}
				<div className='bg-white border-2 border-black rounded-2xl p-5 sm:p-6 shadow-[5px_5px_0px_0px_#0D0D0D] flex flex-col sm:flex-row sm:items-center justify-between gap-4'>
					<div className='flex items-start gap-3.5'>
						<Link
							href={backHref}
							title='Kembali ke Beranda'
							className='p-2.5 bg-[#FFF5F0] hover:bg-yellow-300 border-2 border-black rounded-xl shadow-[3px_3px_0px_0px_#0D0D0D] transition-all shrink-0'>
							<ArrowLeft className='w-5 h-5' />
						</Link>
						<div>
							<div className='inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-yellow-300 border-2 border-black rounded-full text-[11px] font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] mb-2'>
								<BookOpen className='w-3.5 h-3.5' />
								<span>Pusat Panduan GuruApp</span>
							</div>
							<h1 className='text-2xl sm:text-3xl font-black tracking-tight text-black'>
								Tutorial Penggunaan Aplikasi
							</h1>
							<p className='text-xs sm:text-sm font-medium text-gray-600 mt-1'>
								Ikuti panduan langkah demi langkah atau pilih video tutorial yang tersedia untuk diputar langsung di aplikasi.
							</p>
						</div>
					</div>

					<div className='flex flex-wrap items-center gap-2 shrink-0'>
						<div className='px-3 py-1.5 bg-[#FFE8DC] border-2 border-black rounded-xl text-xs font-black'>
							📘 {tutorials.length} Panduan &bull; 🎬 {totalVideos} Video
						</div>
						{canManage && (
							<Link
								href='/admin/tutorial'
								className='inline-flex items-center gap-1.5 px-3.5 py-2 bg-black hover:bg-[#E8451A] text-white border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#F5C518] transition-all'>
								<Settings className='w-4 h-4' />
								<span>Kelola Tutorial</span>
							</Link>
						)}
					</div>
				</div>

				{/* Peringatan jika tabel belum dimigrasi */}
				{!tableReady && (
					<div className='bg-amber-100 border-2 border-black rounded-2xl p-5 shadow-[4px_4px_0px_0px_#0D0D0D] flex items-start gap-3'>
						<Database className='w-6 h-6 text-amber-800 shrink-0 mt-0.5' />
						<div className='space-y-1 text-sm'>
							<p className='font-black text-black'>Tabel Tutorial Belum Dibuat di Supabase</p>
							<p className='font-medium text-gray-800'>
								Jalankan file migrasi <code className='px-1.5 py-0.5 bg-white border border-black rounded text-xs'>migrations/20261204_add_tutorials_table.sql</code> pada Supabase SQL Editor agar daftar panduan dan video dapat ditampilkan serta dikelola.
							</p>
						</div>
					</div>
				)}

				{errorMsg && (
					<div className='bg-rose-100 border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] text-sm font-bold text-rose-900'>
						⚠️ {errorMsg}
					</div>
				)}

				{/* Pencarian & Filter */}
				<div className='bg-white border-2 border-black rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_0px_#0D0D0D] space-y-4'>
					<div className='flex flex-col sm:flex-row gap-3'>
						<div className='relative flex-1'>
							<Search className='w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2' />
							<input
								type='text'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								placeholder='Cari topik tutorial, langkah, atau kata kunci...'
								className='w-full bg-[#FFF5F0] border-2 border-black rounded-xl pl-10 pr-9 py-2.5 text-sm font-bold placeholder:text-gray-500 focus:outline-none focus:bg-white focus:shadow-[3px_3px_0px_0px_#0D0D0D] transition-all'
							/>
							{searchQuery && (
								<button
									type='button'
									onClick={() => setSearchQuery('')}
									className='absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-black cursor-pointer'
									title='Hapus pencarian'>
									<X className='w-4 h-4' />
								</button>
							)}
						</div>

						<button
							type='button'
							onClick={() => setOnlyWithVideo((prev) => !prev)}
							className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 border-black text-xs font-black uppercase transition-all cursor-pointer shrink-0 ${
								onlyWithVideo
									? 'bg-[#00A693] text-white shadow-[3px_3px_0px_0px_#0D0D0D]'
									: 'bg-white text-black hover:bg-yellow-100 shadow-[2px_2px_0px_0px_#0D0D0D]'
							}`}>
							<Film className='w-4 h-4' />
							<span>Ada Video ({tutorials.filter((t) => t.videos?.length > 0).length})</span>
						</button>
					</div>

					{/* Filter Kategori */}
					<div className='flex flex-wrap gap-2'>
						{categories.map((cat) => {
							const active = selectedCategory === cat;
							return (
								<button
									key={cat}
									type='button'
									onClick={() => setSelectedCategory(cat)}
									className={`px-3 py-1.5 rounded-xl border-2 border-black text-xs font-black transition-all cursor-pointer ${
										active
											? 'bg-black text-yellow-300 shadow-[3px_3px_0px_0px_#F5C518]'
											: 'bg-[#FFF5F0] text-black hover:bg-yellow-200'
									}`}>
									{cat}
								</button>
							);
						})}
					</div>
				</div>

				{/* Daftar Tutorial */}
				{filteredTutorials.length === 0 ? (
					<div className='bg-white border-2 border-black rounded-2xl p-10 text-center shadow-[4px_4px_0px_0px_#0D0D0D] space-y-2'>
						<div className='text-4xl'>📭</div>
						<h2 className='text-lg font-black text-black'>Belum Ada Tutorial yang Cocok</h2>
						<p className='text-sm font-medium text-gray-600'>
							{tutorials.length === 0
								? 'Belum ada panduan yang dipublikasikan.'
								: 'Coba ubah kata kunci pencarian atau filter kategori di atas.'}
						</p>
						{(searchQuery || selectedCategory !== 'Semua' || onlyWithVideo) && (
							<button
								type='button'
								onClick={() => {
									setSearchQuery('');
									setSelectedCategory('Semua');
									setOnlyWithVideo(false);
								}}
								className='mt-2 inline-flex items-center gap-1.5 px-4 py-2 bg-yellow-300 border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#0D0D0D] cursor-pointer'>
								Reset Filter
							</button>
						)}
					</div>
				) : (
					<div className='space-y-4'>
						{filteredTutorials.map((item, idx) => {
							const isExpanded = expandedId === item.id;
							const videos = item.videos || [];
							const steps = item.langkah || [];
							const isPlayerOpen = !!openPlayerByTutorial[item.id];
							const activeVideoIdx = activeVideoByTutorial[item.id] ?? 0;
							const badgeColor =
								CATEGORY_BADGE_COLORS[item.kategori] || 'bg-gray-200 text-black';

							return (
								<article
									key={item.id}
									className='bg-white border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#0D0D0D] overflow-hidden transition-all'>
									{/* Card Header / Accordion Toggle */}
									<button
										type='button'
										onClick={() => handleToggleExpand(item.id)}
										className='w-full text-left p-4 sm:p-5 flex items-start justify-between gap-4 hover:bg-[#FFF5F0]/70 transition-colors cursor-pointer'>
										<div className='space-y-2 min-w-0 flex-1'>
											<div className='flex flex-wrap items-center gap-2'>
												<span className='px-2 py-0.5 bg-black text-white text-[10px] font-black rounded-md'>
													#{idx + 1}
												</span>
												<span
													className={`px-2.5 py-0.5 border border-black rounded-md text-[11px] font-black uppercase ${badgeColor}`}>
													{item.kategori || 'Umum'}
												</span>
												{item.target_role && item.target_role !== 'Semua' && (
													<span className='px-2.5 py-0.5 bg-white border border-black rounded-md text-[11px] font-bold text-gray-800'>
														👤 {item.target_role}
													</span>
												)}
												<span className='inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 border border-black/30 rounded-md text-[11px] font-bold text-gray-700'>
													<ListOrdered className='w-3 h-3' />
													{steps.length} Langkah
												</span>
												{videos.length > 0 && (
													<span className='inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-200 border border-black rounded-md text-[11px] font-black text-black'>
														<Film className='w-3 h-3' />
														{videos.length > 1 ? `${videos.length} Pilihan Video` : 'Ada Video'}
													</span>
												)}
											</div>

											<h2 className='text-lg sm:text-xl font-black text-black leading-snug'>
												{item.judul}
											</h2>

											{item.deskripsi && (
												<p className='text-xs sm:text-sm font-medium text-gray-600'>
													{item.deskripsi}
												</p>
											)}
										</div>

										<div className='p-2 bg-[#FFF5F0] border-2 border-black rounded-xl shrink-0 mt-1'>
											{isExpanded ? (
												<ChevronUp className='w-5 h-5' />
											) : (
												<ChevronDown className='w-5 h-5' />
											)}
										</div>
									</button>

									{/* Isi Detail: Langkah Teks + Pilihan Video */}
									{isExpanded && (
										<div className='border-t-2 border-black p-4 sm:p-6 bg-[#FFF5F0]/50 space-y-6'>
											{/* Langkah Teks */}
											<div className='space-y-3'>
												<div className='flex items-center gap-2'>
													<span className='w-7 h-7 rounded-lg bg-[#F5C518] border-2 border-black flex items-center justify-center'>
														<ListOrdered className='w-4 h-4 text-black' />
													</span>
													<h3 className='text-sm sm:text-base font-black uppercase tracking-wide text-black'>
														Langkah-Langkah Penggunaan
													</h3>
												</div>

												{steps.length === 0 ? (
													<p className='text-xs sm:text-sm font-medium text-gray-600 italic bg-white border-2 border-dashed border-gray-400 rounded-xl p-4'>
														Belum ada rincian langkah teks untuk topik ini.
													</p>
												) : (
													<ol className='space-y-2.5'>
														{steps.map((step, sIdx) => (
															<li
																key={sIdx}
																className='flex items-start gap-3 bg-white border-2 border-black rounded-xl p-3.5 shadow-[2px_2px_0px_0px_#0D0D0D]'>
																<span className='w-7 h-7 rounded-lg bg-black text-yellow-300 text-xs font-black flex items-center justify-center shrink-0 mt-0.5'>
																	{sIdx + 1}
																</span>
																<div className='space-y-0.5 min-w-0'>
																	{step.judul && (
																		<p className='text-sm font-black text-black'>
																			{step.judul}
																		</p>
																	)}
																	{step.deskripsi && (
																		<p className='text-xs sm:text-sm font-medium text-gray-700 whitespace-pre-line leading-relaxed'>
																			{step.deskripsi}
																		</p>
																	)}
																</div>
															</li>
														))}
													</ol>
												)}
											</div>

											{/* Pilihan Video */}
											<div className='space-y-3'>
												<div className='flex flex-wrap items-center justify-between gap-2'>
													<div className='flex items-center gap-2'>
														<span className='w-7 h-7 rounded-lg bg-[#00A693] border-2 border-black flex items-center justify-center'>
															<Film className='w-4 h-4 text-white' />
														</span>
														<h3 className='text-sm sm:text-base font-black uppercase tracking-wide text-black'>
															Pilihan Video Tutorial
														</h3>
													</div>

													<div className='flex flex-wrap items-center gap-2'>
														{videos.length > 0 && (
															<div
																className='inline-flex items-center bg-white border-2 border-black rounded-xl p-0.5 shadow-[2px_2px_0px_0px_#0D0D0D]'
																role='group'
																aria-label='Mode putar video'>
																<button
																	type='button'
																	onClick={() => setVideoPlayMode('fullscreen')}
																	className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black uppercase transition-colors cursor-pointer ${
																		videoPlayMode === 'fullscreen'
																			? 'bg-[#F5C518] text-black'
																			: 'text-gray-600 hover:text-black'
																	}`}>
																	<Maximize2 className='w-3 h-3' />
																	<span>Layar Penuh</span>
																</button>
																<button
																	type='button'
																	onClick={() => setVideoPlayMode('inline')}
																	className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black uppercase transition-colors cursor-pointer ${
																		videoPlayMode === 'inline'
																			? 'bg-black text-white'
																			: 'text-gray-600 hover:text-black'
																	}`}>
																	<span>Di Halaman</span>
																</button>
															</div>
														)}

														{isPlayerOpen && videos.length > 0 && (
															<button
																type='button'
																onClick={() => handleCloseVideo(item.id)}
																className='inline-flex items-center gap-1 px-3 py-1 bg-white hover:bg-rose-100 border-2 border-black rounded-lg text-xs font-black cursor-pointer'>
																<X className='w-3.5 h-3.5' />
																<span>Tutup Pemutar</span>
															</button>
														)}
													</div>
												</div>

												{videos.length === 0 ? (
													<div className='bg-white border-2 border-dashed border-gray-400 rounded-xl p-4 text-xs sm:text-sm font-medium text-gray-600'>
														🎬 Belum ada video tutorial yang dilampirkan pada topik ini.
													</div>
												) : (
													<div className='space-y-3'>
														{/* Tombol Pilihan Video */}
														<div className='flex flex-wrap gap-2.5'>
															{videos.map((vid, vIdx) => {
																const isSelected = isPlayerOpen && activeVideoIdx === vIdx;
																return (
																	<button
																		key={`${vid.url}-${vIdx}`}
																		type='button'
																		onClick={() => handleOpenVideo(item, vIdx)}
																		className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-black text-xs sm:text-sm font-black transition-all cursor-pointer ${
																			isSelected
																				? 'bg-[#F5C518] text-black shadow-[3px_3px_0px_0px_#0D0D0D]'
																				: 'bg-[#2F80ED] hover:bg-[#1f6fd9] text-white shadow-[3px_3px_0px_0px_#0D0D0D] hover:-translate-y-0.5'
																		}`}>
																		<Play className='w-4 h-4 fill-current shrink-0' />
																		<span>
																			{vid.judul || `Putar Video ${vIdx + 1}`}
																		</span>
																		{videoPlayMode === 'fullscreen' && (
																			<Maximize2 className='w-3.5 h-3.5 opacity-90 shrink-0' />
																		)}
																	</button>
																);
															})}
														</div>

														{/* Pemutar Video Inline */}
														{isPlayerOpen && (
															<TutorialVideoPlayer
																videos={videos}
																selectedIndex={activeVideoIdx}
																onSelectVideo={(vIdx) => {
																	setActiveVideoByTutorial((prev) => ({
																		...prev,
																		[item.id]: vIdx,
																	}));
																}}
																onExpandModal={(vIdx) =>
																	openFullscreenVideoModal(item.judul, videos, vIdx)
																}
																showSelector={false}
															/>
														)}
													</div>
												)}
											</div>
										</div>
									)}
								</article>
							);
						})}
					</div>
				)}
			</div>

			{/* Modal Pemutar Video Layar Penuh */}
			{modalPlayer && (
				<div
					ref={fullscreenModalRef}
					className='fixed inset-0 z-[150] bg-black flex flex-col p-3 sm:p-5 gap-3'
					onClick={closeFullscreenVideoModal}>
					<div
						className='w-full h-full flex flex-col gap-3'
						onClick={(e) => e.stopPropagation()}>
						<div className='flex items-center justify-between gap-3 shrink-0'>
							<h3 className='text-sm sm:text-lg font-black text-white truncate'>
								🎬 {modalPlayer.title}
							</h3>
							<button
								type='button'
								onClick={closeFullscreenVideoModal}
								className='inline-flex items-center gap-1.5 px-3 py-2 bg-[#E8451A] text-white border-2 border-white rounded-xl text-xs font-black uppercase hover:bg-rose-600 cursor-pointer shrink-0'
								title='Tutup Layar Penuh (Esc)'>
								<X className='w-4 h-4' />
								<span>Tutup</span>
							</button>
						</div>

						<div className='flex-1 min-h-0'>
							<TutorialVideoPlayer
								videos={modalPlayer.videos}
								selectedIndex={modalPlayer.selectedIndex}
								onSelectVideo={(idx) =>
									setModalPlayer((prev) => (prev ? { ...prev, selectedIndex: idx } : null))
								}
								fillViewport={true}
								showFullscreenButton={false}
							/>
						</div>
					</div>
				</div>
			)}
		</main>
	);
}
