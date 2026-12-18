/**
 * Role Constants & Permissions Helper — Guru App
 */

export const ROLES = {
	ADMIN: 'Admin',
	GURU: 'Guru',
	KEPALA_SEKOLAH: 'Kepala Sekolah',
	BENDAHARA: 'Bendahara',
	KESISWAAN: 'Kesiswaan',
	KURIKULUM: 'Kurikulum',
	KEAMANAN: 'Keamanan',
	KEAMANAN_PUTRA: 'Keamanan Putra',
	KEAMANAN_PUTRI: 'Keamanan Putri',
	// Role berbasis penugasan rombel (`kelas.id_wali_kelas`) atau rencana pengembangan lanjutan:
	WALI_KELAS: 'Wali Kelas',
	WALI_MURID: 'Wali Murid',
	GURU_BK: 'Guru BK',
	TATA_USAHA: 'Tata Usaha',
	SISWA: 'Siswa',
};

// Role akun aktif yang memiliki portal/login tersendiri
export const ACTIVE_ACCOUNT_ROLES = [
	ROLES.ADMIN,
	ROLES.GURU,
	ROLES.KEPALA_SEKOLAH,
	ROLES.BENDAHARA,
	ROLES.KESISWAAN,
	ROLES.KURIKULUM,
	ROLES.KEAMANAN,
	ROLES.KEAMANAN_PUTRA,
	ROLES.KEAMANAN_PUTRI,
];

// Role yang baru dipersiapkan secara konstanta dan belum memiliki portal akun tersendiri
export const PLANNED_ACCOUNT_ROLES = [
	ROLES.WALI_MURID,
	ROLES.GURU_BK,
	ROLES.TATA_USAHA,
	ROLES.SISWA,
];

// Pengelompokan Role
export const MANAGEMENT_ROLES = [ROLES.ADMIN, ROLES.KEPALA_SEKOLAH, ROLES.BENDAHARA, ROLES.KESISWAAN, ROLES.KURIKULUM];
export const READ_ALL_ROLES = [ROLES.ADMIN, ROLES.KEPALA_SEKOLAH, ROLES.KESISWAAN, ROLES.KURIKULUM];
export const DISCIPLINE_MANAGERS = [ROLES.ADMIN, ROLES.KESISWAAN];
export const ACADEMIC_MANAGERS = [ROLES.ADMIN, ROLES.KURIKULUM, ROLES.KEPALA_SEKOLAH];
export const SECURITY_ROLES = [ROLES.ADMIN, ROLES.KEAMANAN, ROLES.KEAMANAN_PUTRA, ROLES.KEAMANAN_PUTRI];

// Warna badge konsisten Neobrutalism
export const ROLE_BADGE_STYLES = {
	[ROLES.ADMIN]: {
		bg: 'bg-rose-400 text-white',
		border: 'border-rose-500',
		icon: '👑',
		label: 'Administrator',
	},
	[ROLES.KEPALA_SEKOLAH]: {
		bg: 'bg-indigo-300 text-black',
		border: 'border-indigo-400',
		icon: '🎓',
		label: 'Kepala Sekolah',
	},
	[ROLES.KURIKULUM]: {
		bg: 'bg-amber-300 text-black',
		border: 'border-amber-400',
		icon: '📐',
		label: 'Waka Kurikulum',
	},
	[ROLES.BENDAHARA]: {
		bg: 'bg-teal-300 text-black',
		border: 'border-teal-400',
		icon: '💼',
		label: 'Bendahara',
	},
	[ROLES.KESISWAAN]: {
		bg: 'bg-violet-300 text-black',
		border: 'border-violet-400',
		icon: '🛡️',
		label: 'Kesiswaan',
	},
	[ROLES.KEAMANAN]: {
		bg: 'bg-orange-300 text-black',
		border: 'border-orange-400',
		icon: '👮‍♂️',
		label: 'Petugas Keamanan',
	},
	[ROLES.KEAMANAN_PUTRA]: {
		bg: 'bg-sky-300 text-sky-950',
		border: 'border-sky-500',
		icon: '👮‍♂️',
		label: 'Keamanan Putra',
	},
	[ROLES.KEAMANAN_PUTRI]: {
		bg: 'bg-pink-300 text-pink-950',
		border: 'border-pink-500',
		icon: '🧕',
		label: 'Keamanan Putri',
	},
	[ROLES.GURU]: {
		bg: 'bg-emerald-300 text-black',
		border: 'border-emerald-400',
		icon: '👨‍🏫',
		label: 'Guru Pengajar',
	},
};
