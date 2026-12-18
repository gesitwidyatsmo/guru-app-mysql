'use client';

import { useState, useCallback } from 'react';
import Swal from 'sweetalert2';
import { makeTitimangsaKey, matchesExpectedTitimangsaYear } from '@/lib/raporTitimangsaUtils';

const DEFAULT_RAPOR_SETTINGS = {
	tempat_rapor: 'Kuala Gading',
	default_tempat_rapor: 'Kuala Gading',
	tanggal_rapor_ganjil: '',
	tanggal_rapor_genap: '',
	alamat_sekolah:
		'Sekretariat Jl. Perintis Desa Kuala Gading, Batang Cenaku, Indragiri Hulu, Riau Kode Pos 29355',
	nama_sekolah: 'SMP IT TEBUIRENG 4 AL-ISHLAH',
	nama_kepsek: '',
	nip_kepsek: '-',
	default_nama_kepsek: '',
	default_nip_kepsek: '-',
	is_locked_global: false,
};

function buildUnifiedFormState({
	targetTa,
	targetSem,
	baseSettings,
	periodeList,
}) {
	const semNum = Number(targetSem) === 2 ? 2 : 1;
	const key = makeTitimangsaKey(targetTa, semNum);
	const savedEntry = (periodeList || []).find((item) => item.key === key) || null;

	const defaultKepsekNama = baseSettings.default_nama_kepsek ?? baseSettings.nama_kepsek ?? '';
	const defaultKepsekNip = baseSettings.default_nip_kepsek ?? baseSettings.nip_kepsek ?? '-';
	const defaultTempat = baseSettings.default_tempat_rapor ?? baseSettings.tempat_rapor ?? 'Kuala Gading';

	let initialDate = savedEntry?.tanggal_rapor || '';
	if (!initialDate) {
		const legacyDate = semNum === 2 ? baseSettings.tanggal_rapor_genap : baseSettings.tanggal_rapor_ganjil;
		if (matchesExpectedTitimangsaYear(legacyDate, targetTa, semNum)) {
			initialDate = legacyDate;
		}
	}

	const hasCustomKepsek = Boolean(
		savedEntry?.nama_kepsek && savedEntry.nama_kepsek !== defaultKepsekNama
	);

	return {
		key: savedEntry?.key || '',
		form: {
			tahun_ajaran: String(targetTa || '2026/2027').trim(),
			semester: String(semNum),
			tempat_rapor: savedEntry?.tempat_rapor || defaultTempat || 'Kuala Gading',
			tanggal_rapor: initialDate,
			nama_kepsek: savedEntry?.nama_kepsek || defaultKepsekNama || '',
			nip_kepsek: savedEntry?.nip_kepsek || defaultKepsekNip || '-',
			alamat_sekolah: baseSettings.alamat_sekolah || '',
			update_default_pejabat: !hasCustomKepsek,
		},
	};
}

/**
 * Hook tunggal terpadu untuk mengelola Identitas Pejabat, Alamat Rapor,
 * dan Jadwal Titimangsa Per Tahun Ajaran & Semester.
 */
export function useTitimangsaSettings({ tahunAjaran, semester, showToast }) {
	const [settings, setSettings] = useState(DEFAULT_RAPOR_SETTINGS);
	const [isLockedGlobal, setIsLockedGlobal] = useState(false);
	const [periodeList, setPeriodeList] = useState([]);
	const [tahunAjarOptions, setTahunAjarOptions] = useState([]);
	const [editingPeriodeKey, setEditingPeriodeKey] = useState('');
	const [saving, setSaving] = useState(false);
	const [unifiedForm, setUnifiedForm] = useState({
		tahun_ajaran: tahunAjaran,
		semester: String(Number(semester) === 2 ? 2 : 1),
		tempat_rapor: DEFAULT_RAPOR_SETTINGS.tempat_rapor,
		tanggal_rapor: '',
		nama_kepsek: '',
		nip_kepsek: '-',
		alamat_sekolah: DEFAULT_RAPOR_SETTINGS.alamat_sekolah,
		update_default_pejabat: true,
	});

	const notify = useCallback(
		(msg, type = 'success') => {
			if (typeof showToast === 'function') {
				showToast(msg, type);
			} else {
				Swal.fire({
					icon: type === 'error' ? 'error' : 'success',
					title: type === 'error' ? 'Gagal' : 'Berhasil',
					text: msg,
					confirmButtonColor: '#6366F1',
				});
			}
		},
		[showToast]
	);

	const refreshSettings = useCallback(
		async (focusTa = tahunAjaran, focusSem = semester) => {
			try {
				const resSettings = await fetch(
					`/api/erapor/settings?tahun_ajaran=${encodeURIComponent(tahunAjaran)}&semester=${semester}`
				);
				if (resSettings.ok) {
					const sData = await resSettings.json();
					const nextSettings = { ...DEFAULT_RAPOR_SETTINGS, ...sData };
					const nextList = Array.isArray(sData.periode_list) ? sData.periode_list : [];

					setSettings(nextSettings);
					setIsLockedGlobal(Boolean(sData.is_locked_global));
					setPeriodeList(nextList);
					setTahunAjarOptions(Array.isArray(sData.tahun_ajar_options) ? sData.tahun_ajar_options : []);

					const targetTaVal = typeof focusTa === 'string' && focusTa.trim() ? focusTa : tahunAjaran;
					const targetSemVal = focusSem ?? semester;
					const built = buildUnifiedFormState({
						targetTa: targetTaVal,
						targetSem: targetSemVal,
						baseSettings: nextSettings,
						periodeList: nextList,
					});
					setEditingPeriodeKey(built.key);
					setUnifiedForm(built.form);
				}
			} catch (err) {
				console.error('Error refreshing erapor settings:', err);
			}
		},
		[tahunAjaran, semester]
	);

	const handleSelectPeriode = (nextTa = tahunAjaran, nextSem = semester) => {
		const built = buildUnifiedFormState({
			targetTa: nextTa,
			targetSem: nextSem,
			baseSettings: settings,
			periodeList,
		});
		setEditingPeriodeKey(built.key);
		setUnifiedForm(built.form);
	};

	const handleSaveUnified = async (e) => {
		if (e) e.preventDefault();
		const ta = String(unifiedForm.tahun_ajaran || '').trim();
		const sem = Number(unifiedForm.semester) === 2 ? 2 : 1;
		const tgl = String(unifiedForm.tanggal_rapor || '').trim();

		if (tgl && !ta) {
			notify('Tahun Ajaran wajib diisi jika mengatur tanggal pembagian rapor.', 'error');
			return;
		}
		if (!tgl && !unifiedForm.update_default_pejabat) {
			notify('Isi Tanggal Pembagian Rapor terlebih dahulu untuk menyimpan jadwal periode.', 'error');
			return;
		}

		try {
			setSaving(true);
			const res = await fetch('/api/erapor/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					titimangsa_periode: {
						tahun_ajaran: ta || tahunAjaran,
						semester: sem,
						tempat_rapor: String(unifiedForm.tempat_rapor || '').trim(),
						tanggal_rapor: tgl,
						nama_kepsek: String(unifiedForm.nama_kepsek || '').trim(),
						nip_kepsek: String(unifiedForm.nip_kepsek || '').trim() || '-',
					},
					tempat_rapor: String(unifiedForm.tempat_rapor || '').trim(),
					alamat_sekolah: String(unifiedForm.alamat_sekolah || '').trim(),
					nama_kepsek: String(unifiedForm.nama_kepsek || '').trim(),
					nip_kepsek: String(unifiedForm.nip_kepsek || '').trim() || '-',
					update_default_pejabat: Boolean(unifiedForm.update_default_pejabat),
					sync_as_default: ta === tahunAjaran,
				}),
			});

			const rJson = await res.json().catch(() => ({}));
			if (res.ok) {
				await refreshSettings(ta || tahunAjaran, sem);
				if (tgl) {
					notify(
						`Pengaturan pejabat & Titimangsa TA ${ta || tahunAjaran} (${sem === 2 ? 'Genap' : 'Ganjil'}) berhasil disimpan!`
					);
				} else {
					notify('Identitas Pejabat, Tempat TTD & Alamat Rapor berhasil disimpan!');
				}
			} else {
				notify(rJson.error || 'Gagal menyimpan pengaturan rapor', 'error');
			}
		} catch {
			notify('Terjadi kesalahan jaringan saat menyimpan pengaturan rapor', 'error');
		} finally {
			setSaving(false);
		}
	};

	const handleDeletePeriode = async (item) => {
		const confirmRes = await Swal.fire({
			title: 'Hapus Titimangsa Periode?',
			text: `Hapus jadwal titimangsa TA ${item.tahun_ajaran} Semester ${item.semester === 2 ? 'Genap (2)' : 'Ganjil (1)'}?`,
			icon: 'warning',
			showCancelButton: true,
			confirmButtonColor: '#e11d48',
			confirmButtonText: 'Ya, Hapus',
			cancelButtonText: 'Batal',
		});
		if (!confirmRes.isConfirmed) return;

		try {
			setSaving(true);
			const res = await fetch(
				`/api/erapor/settings?tahun_ajaran=${encodeURIComponent(item.tahun_ajaran)}&semester=${item.semester}`,
				{ method: 'DELETE' }
			);
			const rJson = await res.json().catch(() => ({}));
			if (res.ok) {
				await refreshSettings();
				notify(`Titimangsa TA ${item.tahun_ajaran} Sem ${item.semester} berhasil dihapus.`);
			} else {
				notify(rJson.error || 'Gagal menghapus titimangsa periode', 'error');
			}
		} catch {
			notify('Terjadi kesalahan jaringan saat menghapus titimangsa', 'error');
		} finally {
			setSaving(false);
		}
	};

	return {
		settings,
		setSettings,
		isLockedGlobal,
		setIsLockedGlobal,
		periodeList,
		tahunAjarOptions,
		editingPeriodeKey,
		saving,
		setSaving,
		unifiedForm,
		setUnifiedForm,
		refreshSettings,
		handleSelectPeriode,
		handleSaveUnified,
		handleDeletePeriode,
	};
}
