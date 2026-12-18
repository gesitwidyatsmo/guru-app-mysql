'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
	AlertCircle,
	ExternalLink,
	Film,
	Maximize2,
	Minimize2,
	Pause,
	Play,
	RotateCcw,
	RotateCw,
	Volume2,
	VolumeX,
} from 'lucide-react';
import { formatVideoTime, getVideoEmbedInfo } from '@/lib/tutorialUtils';

let ytApiPromise = null;

function loadYouTubeIframeAPI() {
	if (typeof window === 'undefined') return Promise.resolve(null);
	if (window.YT?.Player) return Promise.resolve(window.YT);
	if (ytApiPromise) return ytApiPromise;

	ytApiPromise = new Promise((resolve) => {
		const prevReady = window.onYouTubeIframeAPIReady;
		window.onYouTubeIframeAPIReady = () => {
			if (typeof prevReady === 'function') prevReady();
			resolve(window.YT);
		};

		const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
		if (!existing) {
			const tag = document.createElement('script');
			tag.src = 'https://www.youtube.com/iframe_api';
			tag.async = true;
			tag.onerror = () => resolve(null);
			document.head.appendChild(tag);
		}
	});

	return ytApiPromise;
}

const PLAYBACK_RATES = [1, 1.25, 1.5, 2];

/**
 * Komponen pemutar video tutorial cerdas (mendukung Google Drive & YouTube).
 * Untuk YouTube, menyediakan kontrol Play/Pause, -10s/+10s, Timeline Waktu, Volume, dan Kecepatan.
 */
export default function TutorialVideoPlayer({
	videos = [],
	selectedIndex = 0,
	onSelectVideo,
	onExpandModal,
	showSelector = true,
	fillViewport = false,
	showFullscreenButton = true,
}) {
	const containerRef = useRef(null);
	const ytIframeRef = useRef(null);
	const ytPlayerRef = useRef(null);
	const iframeDomId = useId().replace(/:/g, '');

	const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

	// State kontrol khusus YouTube (di-scope per embedUrl agar tidak perlu reset sinkron di useEffect)
	const [ytVolume, setYtVolume] = useState(100);
	const [ytMuted, setYtMuted] = useState(false);
	const [ytStatus, setYtStatus] = useState({
		url: '',
		ready: false,
		playing: false,
		currentTime: 0,
		duration: 0,
		rate: 1,
	});

	useEffect(() => {
		const handleFsChange = () => {
			const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
			setIsNativeFullscreen(Boolean(fsEl && containerRef.current && fsEl === containerRef.current));
		};

		document.addEventListener('fullscreenchange', handleFsChange);
		document.addEventListener('webkitfullscreenchange', handleFsChange);
		return () => {
			document.removeEventListener('fullscreenchange', handleFsChange);
			document.removeEventListener('webkitfullscreenchange', handleFsChange);
		};
	}, []);

	const hasVideos = Array.isArray(videos) && videos.length > 0;
	const safeIndex = hasVideos && selectedIndex >= 0 && selectedIndex < videos.length ? selectedIndex : 0;
	const activeVideo = hasVideos ? videos[safeIndex] : null;
	const embedInfo = getVideoEmbedInfo(activeVideo?.url);
	const isFullscreenView = isNativeFullscreen || fillViewport;
	const isYouTube = embedInfo.provider === 'youtube' && embedInfo.isValid;

	const isCurrentUrl = ytStatus.url === embedInfo.embedUrl;
	const ytReady = isYouTube && isCurrentUrl && ytStatus.ready;
	const ytPlaying = isYouTube && isCurrentUrl && ytStatus.playing;
	const ytCurrentTime = isYouTube && isCurrentUrl ? ytStatus.currentTime : 0;
	const ytDuration = isYouTube && isCurrentUrl ? ytStatus.duration : 0;
	const ytRate = isYouTube && isCurrentUrl ? ytStatus.rate : 1;

	// Inisialisasi YouTube IFrame Player API jika link adalah YouTube
	useEffect(() => {
		if (!isYouTube) return undefined;

		let cancelled = false;
		let localPlayer = null;
		const targetUrl = embedInfo.embedUrl;

		loadYouTubeIframeAPI().then((YT) => {
			if (cancelled || !YT?.Player || !ytIframeRef.current) return;
			try {
				localPlayer = new YT.Player(ytIframeRef.current, {
					events: {
						onReady: (event) => {
							if (cancelled) return;
							ytPlayerRef.current = event.target;
							let dur = 0;
							let vol = 100;
							let muted = false;
							try {
								dur = event.target.getDuration() || 0;
								vol = event.target.getVolume?.() ?? 100;
								muted = Boolean(event.target.isMuted?.());
							} catch {
								// Abaikan jika metadata belum siap
							}
							setYtVolume(vol);
							setYtMuted(muted);
							setYtStatus({
								url: targetUrl,
								ready: true,
								playing: false,
								currentTime: 0,
								duration: dur,
								rate: 1,
							});
						},
						onStateChange: (event) => {
							if (cancelled) return;
							const YTState = window.YT?.PlayerState;
							if (!YTState) return;
							let dur = 0;
							try {
								dur = event.target.getDuration?.() || 0;
							} catch {
								// Abaikan
							}
							setYtStatus((prev) => ({
								...(prev.url === targetUrl
									? prev
									: {
											url: targetUrl,
											ready: true,
											currentTime: 0,
											duration: 0,
											rate: 1,
									  }),
								playing: event.data === YTState.PLAYING,
								duration: dur > 0 ? dur : prev.duration,
							}));
						},
					},
				});
			} catch {
				// Tetap aman menggunakan kontrol bawaan iframe YouTube
			}
		});

		return () => {
			cancelled = true;
			ytPlayerRef.current = null;
			if (localPlayer && typeof localPlayer.destroy === 'function') {
				try {
					localPlayer.destroy();
				} catch {
					// Abaikan jika node sudah dilepas
				}
			}
		};
	}, [isYouTube, embedInfo.embedUrl]);

	// Sinkronisasi waktu berjalan hanya ketika YouTube sedang diputar
	useEffect(() => {
		if (!isYouTube || !ytReady || !ytPlaying) return undefined;
		const targetUrl = embedInfo.embedUrl;
		const timer = setInterval(() => {
			const player = ytPlayerRef.current;
			if (!player) return;
			try {
				const cur = player.getCurrentTime?.() || 0;
				const dur = player.getDuration?.() || 0;
				setYtStatus((prev) =>
					prev.url === targetUrl
						? {
								...prev,
								currentTime: cur,
								duration: dur > 0 ? dur : prev.duration,
						  }
						: prev
				);
			} catch {
				// Abaikan
			}
		}, 250);

		return () => clearInterval(timer);
	}, [isYouTube, ytReady, ytPlaying, embedInfo.embedUrl]);

	if (!hasVideos) {
		return null;
	}

	const handleToggleFullscreen = async () => {
		const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
		if (fsEl) {
			try {
				if (document.exitFullscreen) await document.exitFullscreen();
				else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
			} catch {
				// Abaikan jika sudah keluar fullscreen
			}
			return;
		}

		const target = containerRef.current;
		const reqFs = target?.requestFullscreen || target?.webkitRequestFullscreen;
		if (reqFs) {
			try {
				await reqFs.call(target);
				return;
			} catch {
				// Fallback ke modal jika perangkat memblokir requestFullscreen
			}
		}

		if (onExpandModal) {
			onExpandModal(safeIndex);
		}
	};

	const handleYtTogglePlay = () => {
		const p = ytPlayerRef.current;
		if (!p) return;
		if (ytPlaying) p.pauseVideo();
		else p.playVideo();
	};

	const handleYtSeekBy = (deltaSec) => {
		const p = ytPlayerRef.current;
		if (!p) return;
		const cur = p.getCurrentTime?.() || ytCurrentTime || 0;
		const dur = p.getDuration?.() || ytDuration || 0;
		const target = Math.max(0, dur > 0 ? Math.min(dur, cur + deltaSec) : cur + deltaSec);
		p.seekTo(target, true);
		setYtStatus((prev) => ({ ...prev, url: embedInfo.embedUrl, currentTime: target }));
	};

	const handleYtSeekTo = (val) => {
		const target = Number(val) || 0;
		setYtStatus((prev) => ({ ...prev, url: embedInfo.embedUrl, currentTime: target }));
		ytPlayerRef.current?.seekTo?.(target, true);
	};

	const handleYtToggleMute = () => {
		const p = ytPlayerRef.current;
		if (!p) return;
		if (ytMuted) {
			p.unMute();
			setYtMuted(false);
		} else {
			p.mute();
			setYtMuted(true);
		}
	};

	const handleYtVolumeChange = (val) => {
		const nextVol = Number(val);
		setYtVolume(nextVol);
		const p = ytPlayerRef.current;
		if (!p) return;
		p.setVolume(nextVol);
		if (nextVol > 0 && ytMuted) {
			p.unMute();
			setYtMuted(false);
		} else if (nextVol === 0 && !ytMuted) {
			p.mute();
			setYtMuted(true);
		}
	};

	const handleYtCycleRate = () => {
		const idx = PLAYBACK_RATES.indexOf(ytRate);
		const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
		setYtStatus((prev) => ({ ...prev, url: embedInfo.embedUrl, rate: nextRate }));
		ytPlayerRef.current?.setPlaybackRate?.(nextRate);
	};

	const originParam =
		isYouTube && typeof window !== 'undefined'
			? `&origin=${encodeURIComponent(window.location.origin)}`
			: '';
	const iframeSrc = `${embedInfo.embedUrl}${originParam}`;

	return (
		<div className={fillViewport ? 'flex flex-col h-full gap-3' : 'space-y-3'}>
			{showSelector && videos.length > 1 && (
				<div className='flex flex-wrap items-center gap-2 shrink-0'>
					<span
						className={`text-xs font-black uppercase tracking-wider mr-1 ${
							fillViewport ? 'text-yellow-300' : 'text-black'
						}`}>
						Pilih Video:
					</span>
					{videos.map((vid, idx) => {
						const isActive = idx === safeIndex;
						return (
							<button
								key={`${vid.url}-${idx}`}
								type='button'
								onClick={() => onSelectVideo?.(idx)}
								className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 border-black text-xs font-bold transition-all cursor-pointer ${
									isActive
										? 'bg-[#F5C518] text-black shadow-[3px_3px_0px_0px_#0D0D0D] -translate-x-0.5 -translate-y-0.5'
										: 'bg-white text-gray-800 hover:bg-yellow-100 shadow-[2px_2px_0px_0px_#0D0D0D]'
								}`}>
								<Film className='w-3.5 h-3.5 shrink-0' />
								<span>{vid.judul || `Video ${idx + 1}`}</span>
							</button>
						);
					})}
				</div>
			)}

			{embedInfo.isValid ? (
				<div
					ref={containerRef}
					className={`bg-black overflow-hidden flex flex-col ${
						isNativeFullscreen
							? 'w-screen h-screen rounded-none border-0 shadow-none'
							: fillViewport
							? 'flex-1 rounded-xl border-0 shadow-none'
							: 'border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#0D0D0D]'
					}`}>
					{(!isFullscreenView || showFullscreenButton) && (
						<div
							className={`flex flex-wrap items-center gap-2 px-3.5 py-2.5 bg-gray-900 text-white border-b-2 border-black shrink-0 ${
								isFullscreenView ? 'justify-end' : 'justify-between'
							}`}>
							{!isFullscreenView && (
								<div className='flex items-center gap-2 min-w-0'>
									<span
										className={`px-2 py-0.5 text-white text-[10px] font-black uppercase rounded border border-white/30 shrink-0 ${
											embedInfo.provider === 'youtube' ? 'bg-rose-600' : 'bg-[#00A693]'
										}`}>
										{embedInfo.provider === 'gdrive' ? 'Google Drive' : 'YouTube'}
									</span>
									<span className='text-xs sm:text-sm font-bold truncate'>
										{activeVideo?.judul || `Video ${safeIndex + 1}`}
									</span>
								</div>
							)}

							<div className='flex items-center gap-2 shrink-0'>
								{showFullscreenButton && (
									<button
										type='button'
										onClick={handleToggleFullscreen}
										className='inline-flex items-center gap-1 px-2.5 py-1 bg-yellow-300 text-black rounded-lg border border-black text-[11px] font-black uppercase hover:bg-yellow-400 transition-colors cursor-pointer'>
										{isNativeFullscreen ? (
											<>
												<Minimize2 className='w-3 h-3' />
												<span>Keluar Layar Penuh</span>
											</>
										) : (
											<>
												<Maximize2 className='w-3 h-3' />
												<span>Layar Penuh</span>
											</>
										)}
									</button>
								)}
								{!isFullscreenView && embedInfo.openUrl && (
									<a
										href={embedInfo.openUrl}
										target='_blank'
										rel='noopener noreferrer'
										className='inline-flex items-center gap-1 px-2.5 py-1 bg-white text-black rounded-lg border border-black text-[11px] font-black uppercase hover:bg-gray-100 transition-colors'>
										<ExternalLink className='w-3 h-3' />
										<span>Tab Baru</span>
									</a>
								)}
							</div>
						</div>
					)}

					<div
						className={`relative w-full bg-black ${
							isFullscreenView ? 'flex-1 min-h-0' : 'aspect-video'
						}`}>
						<iframe
							ref={isYouTube ? ytIframeRef : null}
							id={isYouTube ? `yt-player-${iframeDomId}` : undefined}
							key={iframeSrc}
							src={iframeSrc}
							title={activeVideo?.judul || 'Video Tutorial GuruApp'}
							allow='autoplay; fullscreen; picture-in-picture'
							allowFullScreen
							loading='lazy'
							className='w-full h-full border-0'
						/>
					</div>

					{/* Bar Kontrol Khusus YouTube (Play/Pause, Mundur/Maju 10s, Timeline, Volume, Kecepatan) */}
					{isYouTube && ytReady && (
						<div className='px-3 py-2.5 bg-gray-950 text-white border-t border-white/15 space-y-2 shrink-0'>
							{/* Timeline & Waktu */}
							<div className='flex items-center gap-2.5'>
								<span className='text-[11px] font-mono font-bold text-gray-300 w-11 text-right shrink-0'>
									{formatVideoTime(ytCurrentTime)}
								</span>
								<input
									type='range'
									min={0}
									max={ytDuration > 0 ? ytDuration : 100}
									step={0.5}
									value={Math.min(ytCurrentTime, ytDuration || 100)}
									onChange={(e) => handleYtSeekTo(e.target.value)}
									aria-label='Geser waktu video'
									className='flex-1 accent-[#F5C518] h-1.5 cursor-pointer'
								/>
								<span className='text-[11px] font-mono font-bold text-gray-400 w-11 shrink-0'>
									{formatVideoTime(ytDuration)}
								</span>
							</div>

							{/* Tombol Aksi */}
							<div className='flex flex-wrap items-center justify-between gap-2'>
								<div className='flex items-center gap-1.5'>
									<button
										type='button'
										onClick={() => handleYtSeekBy(-10)}
										title='Mundur 10 detik'
										className='inline-flex items-center gap-1 px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-xs font-bold cursor-pointer'>
										<RotateCcw className='w-3.5 h-3.5' />
										<span>10d</span>
									</button>

									<button
										type='button'
										onClick={handleYtTogglePlay}
										title={ytPlaying ? 'Jeda' : 'Putar'}
										className='inline-flex items-center gap-1.5 px-3.5 py-1 bg-[#F5C518] hover:bg-yellow-400 text-black rounded-lg text-xs font-black uppercase cursor-pointer'>
										{ytPlaying ? (
											<>
												<Pause className='w-3.5 h-3.5 fill-current' />
												<span>Jeda</span>
											</>
										) : (
											<>
												<Play className='w-3.5 h-3.5 fill-current' />
												<span>Putar</span>
											</>
										)}
									</button>

									<button
										type='button'
										onClick={() => handleYtSeekBy(10)}
										title='Maju 10 detik'
										className='inline-flex items-center gap-1 px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-xs font-bold cursor-pointer'>
										<span>10d</span>
										<RotateCw className='w-3.5 h-3.5' />
									</button>
								</div>

								<div className='flex items-center gap-2'>
									<button
										type='button'
										onClick={handleYtToggleMute}
										title={ytMuted ? 'Bunyikan suara' : 'Bisukan suara'}
										className='p-1.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-white cursor-pointer'>
										{ytMuted || ytVolume === 0 ? (
											<VolumeX className='w-4 h-4 text-rose-400' />
										) : (
											<Volume2 className='w-4 h-4' />
										)}
									</button>
									<input
										type='range'
										min={0}
										max={100}
										value={ytMuted ? 0 : ytVolume}
										onChange={(e) => handleYtVolumeChange(e.target.value)}
										aria-label='Volume suara'
										className='w-20 sm:w-24 accent-[#00A693] h-1.5 cursor-pointer'
									/>
									<button
										type='button'
										onClick={handleYtCycleRate}
										title='Ubah kecepatan putar'
										className='px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-yellow-300 rounded-lg text-xs font-mono font-black cursor-pointer'>
										{ytRate}x
									</button>
								</div>
							</div>
						</div>
					)}

					{!isFullscreenView && embedInfo.provider === 'gdrive' && (
						<div className='px-3.5 py-2 bg-[#FFF5F0] border-t-2 border-black text-[11px] font-semibold text-gray-700 flex flex-wrap items-center justify-between gap-2 shrink-0'>
							<span>
								💡 Jika pemutar meminta login Google, buka via tombol <strong>Tab Baru</strong> atau pastikan izin file Drive disetel ke publik (Siapa saja yang memiliki link).
							</span>
						</div>
					)}
				</div>
			) : (
				<div className='p-4 bg-rose-50 border-2 border-black rounded-xl flex items-start gap-3 text-xs font-bold text-rose-900'>
					<AlertCircle className='w-4 h-4 text-rose-600 shrink-0 mt-0.5' />
					<div className='space-y-1'>
						<p>Format tautan video tidak dapat diputar langsung di dalam aplikasi.</p>
						{embedInfo.openUrl && (
							<a
								href={embedInfo.openUrl}
								target='_blank'
								rel='noopener noreferrer'
								className='inline-flex items-center gap-1 underline text-rose-700 hover:text-rose-950'>
								<ExternalLink className='w-3.5 h-3.5' />
								<span>Buka tautan secara eksternal</span>
							</a>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
