'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useIdleTimer } from 'react-idle-timer';
import { usePathname, useRouter } from 'next/navigation';
import { PING_THROTTLE_MS } from '@/lib/activeUsersUtils';

const PUBLIC_TRACKING_EXCLUDED_PREFIXES = ['/login', '/pemeliharaan', '/offline', '/soal', '/berkas'];

function isExcludedPath(pathname) {
	if (!pathname) return true;
	return PUBLIC_TRACKING_EXCLUDED_PREFIXES.some(
		(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
	);
}

function getClientCookie(name) {
	if (typeof document === 'undefined') return '';
	const cookies = document.cookie ? document.cookie.split('; ') : [];
	const prefix = `${name}=`;
	for (const entry of cookies) {
		if (entry.startsWith(prefix)) {
			return decodeURIComponent(entry.slice(prefix.length));
		}
	}
	return '';
}

export default function IdleTimerWrapper({ children }) {
	const pathname = usePathname();
	const router = useRouter();
	const isPingingRef = useRef(false);
	const lastPingMemoryRef = useRef(0);

	const maybeSendActivityPing = useCallback(async () => {
		if (isExcludedPath(pathname)) return;
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

		const userId = getClientCookie('user_id');
		if (!userId) return;
		if (isPingingRef.current) return;

		const storageKey = `guruapp_last_ping_at_${userId}`;
		const now = Date.now();

		let lastPingAt = lastPingMemoryRef.current;
		try {
			const stored = Number(localStorage.getItem(storageKey) || 0);
			if (!Number.isNaN(stored) && stored > lastPingAt) {
				lastPingAt = stored;
			}
		} catch {
			// Abaikan jika localStorage tidak tersedia
		}

		if (now - lastPingAt < PING_THROTTLE_MS) {
			return;
		}

		isPingingRef.current = true;
		lastPingMemoryRef.current = now;
		try {
			localStorage.setItem(storageKey, String(now));
		} catch {
			// Abaikan jika localStorage tidak tersedia
		}

		try {
			await fetch('/api/auth/ping', {
				method: 'POST',
				keepalive: true,
			});
		} catch {
			// Gagal jaringan tidak memblokir aktivitas pengguna
		} finally {
			isPingingRef.current = false;
		}
	}, [pathname]);

	useEffect(() => {
		maybeSendActivityPing();
	}, [maybeSendActivityPing]);

	const handleOnIdle = async () => {
		// Jangan lakukan auto-logout jika pengguna sudah berada di halaman login
		if (pathname === '/login') return;

		try {
			console.log('Sesi kedaluwarsa karena tidak ada aktivitas (Idle timeout).');

			// Bersihkan penyimpanan lokal
			localStorage.clear();
			sessionStorage.clear();

			// Panggil API logout untuk menghapus cookie sesi di server
			await fetch('/api/logout', { method: 'POST' });

			// Redirect secara paksa ke halaman login
			router.push('/login');
		} catch (error) {
			console.error('Error saat mencoba auto-logout:', error);
			// Tetap paksa ke halaman login meskipun fetch gagal (misal karena jaringan)
			router.push('/login');
		}
	};

	useIdleTimer({
		timeout: 1000 * 60 * 30, // 30 Menit dalam satuan milidetik
		onIdle: handleOnIdle,
		onAction: () => {
			maybeSendActivityPing();
		},
		debounce: 500, // Menghindari pemanggilan fungsi yang terlalu sering
	});

	return <>{children}</>;
}
