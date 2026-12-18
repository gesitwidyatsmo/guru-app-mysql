'use client';

import { useState } from 'react';
import Swal from 'sweetalert2';
import {
	AlertTriangle,
	Check,
	Crosshair,
	Crown,
	Loader2,
	LocateFixed,
	MapPin,
	ShieldCheck,
	Sparkles,
	X,
} from 'lucide-react';
import { useGeolocation } from '@/hooks/useGeolocation';
import { isWithinGeofence, formatDistance } from '@/lib/haversine';

export default function GeofenceStatusCard({
	geofenceSettings,
	moduleName = 'absensi',
	userRole = '',
	locationStatus,
	setLocationStatus,
	className = '',
	isExempted = false,
}) {
	const { getPosition, loading: gpsLoading, isInAppBrowser } = useGeolocation();
	const [internalStatus, setInternalStatus] = useState(null);

	// Sinkronisasi status dari props jika ada, atau gunakan state internal
	const status = locationStatus !== undefined ? locationStatus : internalStatus;
	const updateStatus = (newStatus) => {
		if (setLocationStatus) {
			setLocationStatus(newStatus);
		} else {
			setInternalStatus(newStatus);
		}
	};

	// Cek apakah geofence aktif untuk modul ini
	if (!geofenceSettings?.enabled) return null;
	const berlakuUntuk = geofenceSettings.berlaku_untuk || [];
	if (!berlakuUntuk.includes(moduleName)) return null;

	const isAdmin = userRole === 'Admin';
	const isChecked = Boolean(status?.checked);
	const isInside = Boolean(status?.isInside);

	const handleCheckGPS = async () => {
		try {
			const coords = await getPosition();
			const check = isWithinGeofence(
				coords.lat,
				coords.lng,
				geofenceSettings.lat,
				geofenceSettings.lng,
				geofenceSettings.radius,
				coords.accuracy
			);

			const newStatus = {
				...check,
				checked: true,
				userLat: coords.lat,
				userLng: coords.lng,
				accuracy: coords.accuracy,
			};
			updateStatus(newStatus);

			if (check.isInside) {
				const bufferNote = check.accuracyBuffer > 0 && check.distance > geofenceSettings.radius
					? `<p class="text-xs text-emerald-800 bg-emerald-50 p-2 rounded border border-emerald-200 mt-2">ℹ️ Jarak terhitung <b>${formatDistance(check.distance)}</b> lolos batas toleransi berkat penyesuaian margin akurasi sensor (±${Math.round(coords.accuracy)}m).</p>`
					: '';

				Swal.fire({
					icon: 'success',
					title: 'Lokasi Terverifikasi!',
					html: `
						<div class="text-left text-sm space-y-1">
							<p>Posisi Anda berada di dalam area <b>${geofenceSettings.nama_lokasi || 'Sekolah'}</b>.</p>
							<p class="text-xs text-gray-600 font-semibold mt-2">Jarak ke titik pusat: <b class="text-emerald-700">${formatDistance(check.distance)}</b> (Batas: ${geofenceSettings.radius}m)</p>
							<p class="text-xs text-gray-500">Tingkat akurasi GPS: ±${Math.round(coords.accuracy || 0)} meter</p>
							${bufferNote}
							${isExempted ? '<p class="text-xs text-teal-800 bg-teal-50 p-2 rounded border border-teal-200 mt-2 font-bold">✨ Catatan: Akun Anda memiliki izin Dispensasi GPS Khusus dari Admin.</p>' : ''}
						</div>
					`,
					confirmButtonColor: '#00A693',
				});
			} else {
				Swal.fire({
					icon: isExempted ? 'info' : 'warning',
					title: isExempted ? 'Dispensasi GPS Aktif' : 'Di Luar Area Sekolah',
					html: `
						<div class="text-left text-sm space-y-2">
							<p>Sistem mendeteksi posisi Anda saat ini di luar radius <b>${geofenceSettings.nama_lokasi || 'Sekolah'}</b>.</p>
							<div class="bg-red-50 p-2.5 rounded-lg border border-red-200 text-xs">
								<p>Jarak Anda saat ini: <b class="text-red-600">${formatDistance(check.distance)}</b></p>
								<p>Radius maksimum izin: <b>${geofenceSettings.radius} meter</b></p>
								<p class="text-gray-500 mt-1">Akurasi GPS perangkat: ±${Math.round(coords.accuracy || 0)} meter</p>
							</div>
							${isExempted ? '<p class="text-xs font-bold text-teal-800 bg-teal-50 p-2 rounded border border-teal-200 mt-2">✨ Karena akun Anda memiliki Dispensasi GPS Khusus dari Admin, Anda tetap dapat menyimpan data tanpa kendala radius.</p>' : isAdmin ? '<p class="text-xs font-bold text-amber-700 mt-2">ℹ️ Catatan: Karena Anda adalah Admin, Anda tetap dapat menyimpan data (Bypass Aktif).</p>' : '<p class="text-xs text-gray-600">Pastikan Anda berada di lingkungan sekolah sebelum menyimpan. Jika Anda sedang di dalam ruangan, coba dekati jendela atau buka aplikasi Google Maps sebentar agar GPS HP terkunci.</p>'}
						</div>
					`,
					confirmButtonColor: isExempted ? '#00A693' : '#E8451A',
				});
			}
		} catch (err) {
			console.error('GPS Check error:', err);
			Swal.fire({
				icon: isExempted ? 'info' : 'error',
				title: isExempted ? 'GPS Tidak Terbaca (Dispensasi Aktif)' : 'Gagal Membaca GPS',
				html: `
					<div class="text-left text-sm space-y-2">
						<p class="text-xs text-red-600 font-bold">${err.message || 'Pastikan GPS dan izin akses lokasi telah diaktifkan di browser perangkat Anda.'}</p>
						${isExempted ? '<p class="text-xs font-bold text-teal-800 bg-teal-50 p-2 rounded border border-teal-200 mt-2">✨ Akun Anda memiliki izin dispensasi geofencing dari Admin, sehingga Anda tetap dapat menyimpan data tanpa gangguan.</p>' : '<p class="text-xs text-gray-600">Pastikan GPS aktif dan izin lokasi telah diberikan di browser perangkat Anda.</p>'}
					</div>
				`,
				confirmButtonColor: isExempted ? '#00A693' : '#E8451A',
			});
		}
	};

	let bgClass = 'bg-[#FBF5E6] text-[#18181B] border-[#18181B]';
	let iconBg = 'bg-[#F2CC8F] text-[#18181B]';
	let IconComp = MapPin;

	if (isExempted) {
		bgClass = 'bg-[#EAF7F0] text-[#18181B] border-[#18181B]';
		iconBg = 'bg-[#52B788] text-[#18181B]';
		IconComp = ShieldCheck;
	} else if (isChecked) {
		if (isInside) {
			bgClass = 'bg-[#EAF7F0] text-[#18181B] border-[#18181B]';
			iconBg = 'bg-[#52B788] text-[#18181B]';
			IconComp = Check;
		} else {
			bgClass = 'bg-[#FBEAE4] text-[#18181B] border-[#18181B]';
			iconBg = 'bg-[#E07A5F] text-[#18181B]';
			IconComp = X;
		}
	}

	return (
		<div className={`p-3.5 sm:p-4 border-2 shadow-[3px_3px_0px_0px_#18181B] rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3 ${bgClass} ${className}`}>
			<div className='flex items-start sm:items-center gap-3 min-w-0'>
				<div className={`w-10 h-10 rounded-xl border-2 border-[#18181B] flex items-center justify-center shrink-0 shadow-[2px_2px_0px_0px_#18181B] ${iconBg}`}>
					<IconComp className='w-5 h-5' strokeWidth={2.5} />
				</div>
				<div className='min-w-0'>
					<div className='flex flex-wrap items-center gap-2'>
						<p className='text-xs font-black uppercase tracking-wider text-[#18181B]'>
							{isExempted
								? `Dispensasi Geofencing Aktif`
								: !isChecked
								? `Validasi Lokasi: ${geofenceSettings.nama_lokasi || 'Area Sekolah'}`
								: isInside
								? `Lokasi Terverifikasi (${formatDistance(status.distance)})`
								: `Di Luar Area Sekolah (${formatDistance(status.distance || 0)})`}
						</p>
						{isExempted ? (
							<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-[#52B788] text-[#18181B] border border-[#18181B] shadow-[1px_1px_0px_0px_#18181B] inline-flex items-center gap-1'>
								<Sparkles className='w-3 h-3' strokeWidth={2.5} />
								<span>Bebas Radius GPS</span>
							</span>
						) : isAdmin && (
							<span className='px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-[#F2CC8F] text-[#18181B] border border-[#18181B] shadow-[1px_1px_0px_0px_#18181B] inline-flex items-center gap-1'>
								<Crown className='w-3 h-3' strokeWidth={2.5} />
								<span>Mode Admin (Bypass)</span>
							</span>
						)}
						{isChecked && status?.accuracy && (
							<span
								className={`px-2 py-0.5 rounded-md text-[10px] font-black border border-[#18181B] inline-flex items-center gap-1 text-[#18181B] ${
									status.accuracy <= 25
										? 'bg-[#52B788]/40'
										: status.accuracy <= 70
										? 'bg-[#F2CC8F]/70'
										: 'bg-[#E07A5F]/45'
								}`}>
								<Crosshair className='w-3 h-3' strokeWidth={2.5} />
								<span>Akurasi: ±{Math.round(status.accuracy)}m</span>
							</span>
						)}
					</div>
					<p className='text-[11px] font-bold text-[#18181B]/75 mt-1 leading-relaxed'>
						{isExempted
							? `Akun Anda memiliki izin dispensasi dari Admin. Anda dapat mengisi ${moduleName === 'absensi' ? 'absensi' : 'jurnal'} tanpa dibatasi radius jarak.`
							: !isChecked
							? `Radius wajib maksimal ${geofenceSettings.radius}m dari sekolah. Diperiksa otomatis saat menyimpan atau lewat tombol Cek GPS.`
							: isInside
							? `Posisi Anda memenuhi batas radius izin (${geofenceSettings.radius}m). Absensi siap disimpan.`
							: `Posisi Anda melebihi batas radius (${geofenceSettings.radius}m).${isAdmin ? ' Admin tetap dapat menyimpan.' : ' Pengisian hanya dapat dilakukan dari sekolah.'}`}
					</p>
					{isInAppBrowser && (
						<p className='text-[10px] text-[#18181B] font-bold mt-1.5 bg-[#F2CC8F]/60 px-2.5 py-1 rounded-lg border border-[#18181B] inline-flex items-center gap-1.5'>
							<AlertTriangle className='w-3.5 h-3.5 shrink-0' strokeWidth={2.5} />
							<span>Terdeteksi di WhatsApp/In-App Browser: Buka di Chrome / Safari agar GPS lebih akurat.</span>
						</p>
					)}
				</div>
			</div>

			<div className='flex items-center gap-2 w-full md:w-auto justify-end shrink-0'>
				<button
					type='button'
					onClick={handleCheckGPS}
					disabled={gpsLoading}
					className='w-full md:w-auto px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#F2CC8F] text-[#18181B] rounded-xl border-2 border-[#18181B] shadow-[2px_2px_0px_0px_#18181B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none font-black text-xs uppercase transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0 disabled:opacity-60'>
					{gpsLoading ? (
						<>
							<Loader2 className='w-4 h-4 animate-spin' strokeWidth={2.5} />
							<span>Mendeteksi GPS...</span>
						</>
					) : (
						<>
							<LocateFixed className='w-4 h-4' strokeWidth={2.5} />
							<span>{isChecked ? 'Cek Ulang GPS' : isExempted ? 'Tes Sinyal GPS (Opsional)' : 'Cek Posisi GPS Sekarang'}</span>
						</>
					)}
				</button>
			</div>
		</div>
	);
}
