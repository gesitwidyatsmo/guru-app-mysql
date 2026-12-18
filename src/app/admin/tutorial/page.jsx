'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
	Plus,
	Pencil,
	Trash2,
	Eye,
	EyeOff,
	ArrowUp,
	ArrowDown,
	Film,
	ListOrdered,
	Search,
	X,
	CheckCircle2,
	AlertTriangle,
	ExternalLink,
	Save,
	Database,
	Tag,
	RotateCcw,
	Sparkles,
	ClipboardPaste,
} from 'lucide-react';
import { useAdminAuth } from '../AdminLayoutClient';
import TutorialVideoPlayer from '@/app/components/TutorialVideoPlayer';
import {
	TUTORIAL_CATEGORIES,
	TUTORIAL_TARGET_ROLES,
	TUTORIAL_TEMPLATES,
	buildTutorialFormFromTemplate,
	ensureOptionIncluded,
	getVideoEmbedInfo,
	parseBulkTutorialSteps,
	sanitizeOptionList,
} from '@/lib/tutorialUtils';
import {
	swalSuccess,
	swalError,
	swalConfirmDeleteAsync,
} from '@/lib/swal';

const createEmptyForm = (nextUrutan = 1, defaultKategori = 'Umum', defaultRole = 'Semua') => ({
	id: null,
	judul: '',
	kategori: defaultKategori,
	target_role: defaultRole,
	deskripsi: '',
	urutan: nextUrutan,
	is_published: true,
	langkah: [{ judul: '', deskripsi: '' }],
	videos: [],
});

function EditableSelectField({
	label,
	value,
	options,
	onChange,
	onAddOption,
	onRemoveOption,
	canEdit,
	isSavingOptions,
	placeholder,
}) {
	const [showAdd, setShowAdd] = useState(false);
	const [draft, setDraft] = useState('');
	const displayOptions = useMemo(
		() => ensureOptionIncluded(options, value),
		[options, value]
	);
	const isInConfiguredList = options.some(
		(opt) => opt.toLowerCase() === String(value || '').trim().toLowerCase()
	);

	const handleAdd = async () => {
		const clean = draft.trim();
		if (!clean) return;
		const ok = await onAddOption(clean);
		if (ok) {
			setDraft('');
			setShowAdd(false);
		}
	};

	return (
		<div className='space-y-1.5'>
			<div className='flex items-center justify-between gap-2'>
				<label className='block text-xs font-black uppercase tracking-wider'>
					{label}
				</label>
				{canEdit && (
					<div className='flex items-center gap-1'>
						<button
							type='button'
							onClick={() => setShowAdd((prev) => !prev)}
							disabled={isSavingOptions}
							title={`Tambah ${label} baru`}
							className='inline-flex items-center gap-0.5 px-2 py-0.5 bg-yellow-300 hover:bg-yellow-400 border border-black rounded-md text-[10px] font-black uppercase cursor-pointer'>
							<Plus className='w-3 h-3' />
							<span>Baru</span>
						</button>
						{isInConfiguredList && options.length > 1 && (
							<button
								type='button'
								onClick={() => onRemoveOption(value)}
								disabled={isSavingOptions}
								title={`Hapus "${value}" dari daftar pilihan`}
								className='inline-flex items-center gap-0.5 px-2 py-0.5 bg-rose-100 hover:bg-rose-200 text-rose-800 border border-black rounded-md text-[10px] font-black uppercase cursor-pointer'>
								<Trash2 className='w-3 h-3' />
								<span>Hapus</span>
							</button>
						)}
					</div>
				)}
			</div>

			<select
				value={value}
				onChange={(e) => onChange(e.target.value)}
				className='w-full bg-[#FFF5F0] border-2 border-black rounded-xl px-3.5 py-2.5 text-sm font-bold focus:bg-white focus:outline-none'>
				{displayOptions.map((opt) => (
					<option key={opt} value={opt}>
						{opt}
					</option>
				))}
			</select>

			{showAdd && (
				<div className='flex items-center gap-1.5 pt-0.5'>
					<input
						type='text'
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								handleAdd();
							}
						}}
						placeholder={placeholder}
						className='flex-1 bg-white border-2 border-black rounded-lg px-2.5 py-1.5 text-xs font-bold focus:outline-none'
					/>
					<button
						type='button'
						onClick={handleAdd}
						disabled={!draft.trim() || isSavingOptions}
						className='px-2.5 py-1.5 bg-[#00A693] text-white border-2 border-black rounded-lg text-xs font-black uppercase disabled:opacity-50 cursor-pointer'>
						Simpan
					</button>
					<button
						type='button'
						onClick={() => {
							setShowAdd(false);
							setDraft('');
						}}
						className='p-1.5 bg-gray-200 border-2 border-black rounded-lg cursor-pointer'
						title='Batal'>
						<X className='w-3.5 h-3.5' />
					</button>
				</div>
			)}
		</div>
	);
}

function OptionChipManager({
	title,
	items,
	onAdd,
	onRemove,
	placeholder,
	isSaving,
}) {
	const [draft, setDraft] = useState('');

	const handleSubmit = async (e) => {
		e.preventDefault();
		const clean = draft.trim();
		if (!clean) return;
		const ok = await onAdd(clean);
		if (ok) setDraft('');
	};

	return (
		<div className='bg-[#FFF5F0] border-2 border-black rounded-xl p-4 space-y-3'>
			<h3 className='text-xs font-black uppercase tracking-wider text-black'>
				{title} ({items.length})
			</h3>

			<div className='flex flex-wrap gap-2'>
				{items.map((item) => (
					<span
						key={item}
						className='inline-flex items-center gap-1.5 px-3 py-1 bg-white border-2 border-black rounded-xl text-xs font-bold shadow-[2px_2px_0px_0px_#0D0D0D]'>
						<span>{item}</span>
						{items.length > 1 && (
							<button
								type='button'
								disabled={isSaving}
								onClick={() => onRemove(item)}
								title={`Hapus ${item}`}
								className='p-0.5 rounded bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-800 transition-colors cursor-pointer'>
								<X className='w-3 h-3' />
							</button>
						)}
					</span>
				))}
			</div>

			<form onSubmit={handleSubmit} className='flex items-center gap-2'>
				<input
					type='text'
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					placeholder={placeholder}
					className='flex-1 bg-white border-2 border-black rounded-xl px-3 py-2 text-xs sm:text-sm font-bold focus:outline-none'
				/>
				<button
					type='submit'
					disabled={!draft.trim() || isSaving}
					className='inline-flex items-center gap-1 px-3.5 py-2 bg-[#00A693] hover:bg-teal-700 text-white border-2 border-black rounded-xl text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] disabled:opacity-50 cursor-pointer'>
					<Plus className='w-3.5 h-3.5' />
					<span>Tambah</span>
				</button>
			</form>
		</div>
	);
}

export default function AdminTutorialPage() {
	const { isAdmin, isKepsek } = useAdminAuth();
	const canEdit = isAdmin && !isKepsek;

	const [tutorials, setTutorials] = useState([]);
	const [categories, setCategories] = useState([...TUTORIAL_CATEGORIES]);
	const [targetRoles, setTargetRoles] = useState([...TUTORIAL_TARGET_ROLES]);
	const [tableReady, setTableReady] = useState(true);
	const [loading, setLoading] = useState(true);
	const [searchQuery, setSearchQuery] = useState('');
	const [filterKategori, setFilterKategori] = useState('Semua');

	// State Form Modal & Kelola Opsi Modal
	const [isModalOpen, setIsModalOpen] = useState(false);
	const [isOptionsModalOpen, setIsOptionsModalOpen] = useState(false);
	const [isSavingOptions, setIsSavingOptions] = useState(false);
	const [form, setForm] = useState(createEmptyForm(1));
	const [isSaving, setIsSaving] = useState(false);
	const [previewVideoIdx, setPreviewVideoIdx] = useState(null);
	const [activeTemplateId, setActiveTemplateId] = useState(null);
	const [showBulkPaste, setShowBulkPaste] = useState(false);
	const [bulkStepsText, setBulkStepsText] = useState('');

	const fetchTutorials = useCallback(async () => {
		try {
			setLoading(true);
			const res = await fetch('/api/tutorials?all=true', { cache: 'no-store' });
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Gagal memuat data tutorial.');

			setTutorials(Array.isArray(data?.tutorials) ? data.tutorials : []);
			if (data?.options) {
				setCategories(
					sanitizeOptionList(data.options.categories, TUTORIAL_CATEGORIES)
				);
				setTargetRoles(
					sanitizeOptionList(data.options.target_roles, TUTORIAL_TARGET_ROLES)
				);
			}
			setTableReady(data?.tableReady !== false);
		} catch (err) {
			swalError('Gagal Memuat', err.message);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		fetchTutorials();
	}, [fetchTutorials]);

	const filteredTutorials = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return tutorials.filter((item) => {
			if (filterKategori !== 'Semua' && item.kategori !== filterKategori) return false;
			if (!q) return true;
			return (
				(item.judul || '').toLowerCase().includes(q) ||
				(item.deskripsi || '').toLowerCase().includes(q) ||
				(item.kategori || '').toLowerCase().includes(q)
			);
		});
	}, [tutorials, searchQuery, filterKategori]);

	const openCreateModal = () => {
		const maxUrutan = tutorials.reduce((m, t) => Math.max(m, Number(t.urutan) || 0), 0);
		setForm(
			createEmptyForm(
				maxUrutan + 1,
				categories[0] || 'Umum',
				targetRoles[0] || 'Semua'
			)
		);
		setPreviewVideoIdx(null);
		setActiveTemplateId(null);
		setShowBulkPaste(false);
		setBulkStepsText('');
		setIsModalOpen(true);
	};

	const saveOptions = async (nextCategories, nextTargetRoles) => {
		try {
			setIsSavingOptions(true);
			const res = await fetch('/api/tutorials/options', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					categories: nextCategories,
					target_roles: nextTargetRoles,
				}),
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Gagal menyimpan pilihan.');
			setCategories(data.options.categories);
			setTargetRoles(data.options.target_roles);
			return true;
		} catch (err) {
			swalError('Gagal Menyimpan Pilihan', err.message);
			return false;
		} finally {
			setIsSavingOptions(false);
		}
	};

	const handleAddCategory = async (newCat, selectInForm = false) => {
		const clean = newCat.trim();
		if (!clean) return false;
		const existing = categories.find((c) => c.toLowerCase() === clean.toLowerCase());
		if (existing) {
			if (selectInForm) setForm((prev) => ({ ...prev, kategori: existing }));
			return true;
		}
		const nextCategories = [...categories, clean];
		const ok = await saveOptions(nextCategories, targetRoles);
		if (ok && selectInForm) {
			setForm((prev) => ({ ...prev, kategori: clean }));
		}
		return ok;
	};

	const handleRemoveCategory = async (catToRemove) => {
		if (categories.length <= 1) {
			swalError('Tidak Dapat Dihapus', 'Minimal harus tersisa 1 pilihan kategori.');
			return;
		}
		const nextCategories = categories.filter(
			(c) => c.toLowerCase() !== catToRemove.toLowerCase()
		);
		const ok = await saveOptions(nextCategories, targetRoles);
		if (ok) {
			if (filterKategori.toLowerCase() === catToRemove.toLowerCase()) {
				setFilterKategori('Semua');
			}
			if (form.kategori.toLowerCase() === catToRemove.toLowerCase()) {
				setForm((prev) => ({ ...prev, kategori: nextCategories[0] || 'Umum' }));
			}
		}
	};

	const handleAddTargetRole = async (newRole, selectInForm = false) => {
		const clean = newRole.trim();
		if (!clean) return false;
		const existing = targetRoles.find((r) => r.toLowerCase() === clean.toLowerCase());
		if (existing) {
			if (selectInForm) setForm((prev) => ({ ...prev, target_role: existing }));
			return true;
		}
		const nextRoles = [...targetRoles, clean];
		const ok = await saveOptions(categories, nextRoles);
		if (ok && selectInForm) {
			setForm((prev) => ({ ...prev, target_role: clean }));
		}
		return ok;
	};

	const handleRemoveTargetRole = async (roleToRemove) => {
		if (targetRoles.length <= 1) {
			swalError('Tidak Dapat Dihapus', 'Minimal harus tersisa 1 pilihan target peran.');
			return;
		}
		const nextRoles = targetRoles.filter(
			(r) => r.toLowerCase() !== roleToRemove.toLowerCase()
		);
		const ok = await saveOptions(categories, nextRoles);
		if (ok && form.target_role.toLowerCase() === roleToRemove.toLowerCase()) {
			setForm((prev) => ({ ...prev, target_role: nextRoles[0] || 'Semua' }));
		}
	};

	const handleResetDefaultOptions = async () => {
		const ok = await saveOptions([...TUTORIAL_CATEGORIES], [...TUTORIAL_TARGET_ROLES]);
		if (ok) {
			swalSuccess('Direset!', 'Daftar kategori dan target peran dikembalikan ke bawaan.');
		}
	};

	const openEditModal = (item) => {
		setForm({
			id: item.id,
			judul: item.judul || '',
			kategori: item.kategori || 'Umum',
			target_role: item.target_role || 'Semua',
			deskripsi: item.deskripsi || '',
			urutan: Number(item.urutan) || 0,
			is_published: item.is_published !== false,
			langkah:
				item.langkah && item.langkah.length > 0
					? item.langkah.map((s) => ({
							judul: s.judul || '',
							deskripsi: s.deskripsi || '',
					  }))
					: [{ judul: '', deskripsi: '' }],
			videos: (item.videos || []).map((v) => ({
				judul: v.judul || '',
				url: v.url || '',
			})),
		});
		setPreviewVideoIdx(null);
		setActiveTemplateId(null);
		setShowBulkPaste(false);
		setBulkStepsText('');
		setIsModalOpen(true);
	};

	const closeModal = () => {
		setIsModalOpen(false);
		setPreviewVideoIdx(null);
		setActiveTemplateId(null);
		setShowBulkPaste(false);
		setBulkStepsText('');
	};

	const applyTemplate = (template) => {
		setForm((prev) =>
			buildTutorialFormFromTemplate(template, prev, { categories, targetRoles })
		);
		setActiveTemplateId(template.id);
	};

	const resetToEmptyForm = () => {
		const maxUrutan = tutorials.reduce((m, t) => Math.max(m, Number(t.urutan) || 0), 0);
		setForm((prev) => ({
			...createEmptyForm(
				prev.urutan ?? maxUrutan + 1,
				categories[0] || 'Umum',
				targetRoles[0] || 'Semua'
			),
			id: prev.id,
			videos: prev.videos,
		}));
		setActiveTemplateId(null);
	};

	const applyBulkSteps = (mode = 'replace') => {
		const parsed = parseBulkTutorialSteps(bulkStepsText);
		if (parsed.length === 0) {
			swalError('Teks Kosong', 'Tempelkan daftar langkah terlebih dahulu sebelum menerapkan.');
			return;
		}
		setForm((prev) => {
			const existingFilled = prev.langkah.filter(
				(s) => String(s.judul || '').trim() || String(s.deskripsi || '').trim()
			);
			return {
				...prev,
				langkah: mode === 'append' && existingFilled.length > 0 ? [...existingFilled, ...parsed] : parsed,
			};
		});
		setBulkStepsText('');
		setShowBulkPaste(false);
	};

	// Builder Langkah
	const addStep = () => {
		setForm((prev) => ({
			...prev,
			langkah: [...prev.langkah, { judul: '', deskripsi: '' }],
		}));
	};

	const updateStep = (idx, field, val) => {
		setForm((prev) => {
			const next = [...prev.langkah];
			next[idx] = { ...next[idx], [field]: val };
			return { ...prev, langkah: next };
		});
	};

	const removeStep = (idx) => {
		setForm((prev) => ({
			...prev,
			langkah: prev.langkah.filter((_, i) => i !== idx),
		}));
	};

	const moveStep = (idx, dir) => {
		setForm((prev) => {
			const target = idx + dir;
			if (target < 0 || target >= prev.langkah.length) return prev;
			const next = [...prev.langkah];
			[next[idx], next[target]] = [next[target], next[idx]];
			return { ...prev, langkah: next };
		});
	};

	// Builder Video
	const addVideo = () => {
		setForm((prev) => ({
			...prev,
			videos: [
				...prev.videos,
				{ judul: `Video Tutorial ${prev.videos.length + 1}`, url: '' },
			],
		}));
	};

	const updateVideo = (idx, field, val) => {
		setForm((prev) => {
			const next = [...prev.videos];
			next[idx] = { ...next[idx], [field]: val };
			return { ...prev, videos: next };
		});
	};

	const removeVideo = (idx) => {
		setForm((prev) => ({
			...prev,
			videos: prev.videos.filter((_, i) => i !== idx),
		}));
		if (previewVideoIdx === idx) setPreviewVideoIdx(null);
	};

	const handleSubmit = async (e) => {
		e.preventDefault();
		if (!form.judul.trim()) {
			swalError('Validasi', 'Judul tutorial wajib diisi.');
			return;
		}

		const cleanSteps = form.langkah
			.map((s) => ({
				judul: String(s.judul || '').trim(),
				deskripsi: String(s.deskripsi || '').trim(),
			}))
			.filter((s) => s.judul || s.deskripsi);

		const cleanVideos = form.videos
			.map((v, i) => ({
				judul: String(v.judul || '').trim() || `Video Tutorial ${i + 1}`,
				url: String(v.url || '').trim(),
			}))
			.filter((v) => v.url);

		for (let i = 0; i < cleanVideos.length; i += 1) {
			if (!getVideoEmbedInfo(cleanVideos[i].url).isValid) {
				swalError(
					'Link Video Tidak Valid',
					`Link pada Video ke-${i + 1} ("${cleanVideos[i].judul}") harus berupa link Google Drive atau YouTube yang valid.`
				);
				return;
			}
		}

		try {
			setIsSaving(true);
			const isEdit = Boolean(form.id);
			const endpoint = isEdit ? `/api/tutorials/${form.id}` : '/api/tutorials';
			const method = isEdit ? 'PATCH' : 'POST';

			const res = await fetch(endpoint, {
				method,
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					judul: form.judul.trim(),
					kategori: form.kategori,
					target_role: form.target_role,
					deskripsi: form.deskripsi.trim(),
					urutan: Number(form.urutan) || 0,
					is_published: form.is_published,
					langkah: cleanSteps,
					videos: cleanVideos,
				}),
			});

			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Gagal menyimpan tutorial.');

			await fetchTutorials();
			closeModal();
			swalSuccess(
				isEdit ? 'Tutorial Diperbarui!' : 'Tutorial Ditambahkan!',
				`Panduan "${form.judul.trim()}" berhasil disimpan.`
			);
		} catch (err) {
			swalError('Gagal Menyimpan', err.message);
		} finally {
			setIsSaving(false);
		}
	};

	const handleTogglePublish = async (item) => {
		try {
			const res = await fetch(`/api/tutorials/${item.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ is_published: !item.is_published }),
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data?.error || 'Gagal mengubah status publikasi.');
			await fetchTutorials();
		} catch (err) {
			swalError('Gagal', err.message);
		}
	};

	const handleDelete = async (item) => {
		const res = await swalConfirmDeleteAsync({
			title: 'Hapus Tutorial?',
			text: `Panduan "${item.judul}" akan dihapus permanen.`,
			actionFn: async () => {
				const resp = await fetch(`/api/tutorials/${item.id}`, { method: 'DELETE' });
				const data = await resp.json();
				if (!resp.ok) throw new Error(data?.error || 'Gagal menghapus tutorial.');
				return data;
			},
		});

		if (res.isConfirmed) {
			await fetchTutorials();
			swalSuccess('Terhapus!', 'Tutorial berhasil dihapus.');
		}
	};

	return (
		<div className='max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6'>
			{/* Page Header */}
			<div className='bg-white border-2 border-black rounded-2xl p-6 shadow-[5px_5px_0px_0px_#0D0D0D] flex flex-col md:flex-row md:items-center justify-between gap-4'>
				<div>
					<div className='inline-flex items-center gap-2 px-3 py-1 bg-[#00A693] text-white border-2 border-black rounded-full text-xs font-black uppercase shadow-[2px_2px_0px_0px_#0D0D0D] mb-2'>
						<span>📖</span> Pusat Bantuan & Video
					</div>
					<h1 className='text-2xl sm:text-3xl font-black text-black tracking-tight'>
						Kelola Tutorial Aplikasi
					</h1>
					<p className='text-xs sm:text-sm font-medium text-gray-600 mt-1'>
						Tambah, edit, dan susun panduan langkah teks serta tautan video Google Drive yang tampil pada menu Tutorial Guru.
					</p>
				</div>

				<div className='flex flex-wrap items-center gap-2.5 shrink-0'>
					<Link
						href='/tutorial'
						className='inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-yellow-200 text-black border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#0D0D0D] transition-all'>
						<ExternalLink className='w-4 h-4' />
						<span>Lihat Halaman Tutorial</span>
					</Link>
					{canEdit && (
						<button
							type='button'
							onClick={() => setIsOptionsModalOpen(true)}
							className='inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-yellow-100 text-black border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#0D0D0D] transition-all cursor-pointer'>
							<Tag className='w-4 h-4' />
							<span>Kategori &amp; Peran</span>
						</button>
					)}
					{canEdit && tableReady && (
						<button
							type='button'
							onClick={openCreateModal}
							className='inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#F5C518] hover:bg-yellow-400 text-black border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#0D0D0D] transition-all cursor-pointer'>
							<Plus className='w-4 h-4' />
							<span>Tambah Tutorial</span>
						</button>
					)}
				</div>
			</div>

			{!tableReady && (
				<div className='bg-amber-100 border-2 border-black rounded-2xl p-5 shadow-[4px_4px_0px_0px_#0D0D0D] flex items-start gap-3'>
					<Database className='w-6 h-6 text-amber-800 shrink-0 mt-0.5' />
					<div className='space-y-1 text-sm'>
						<p className='font-black text-black'>Migrasi Database Diperlukan</p>
						<p className='font-medium text-gray-800'>
							Tabel <code className='px-1.5 py-0.5 bg-white border border-black rounded text-xs'>public.tutorials</code> belum ditemukan di Supabase. Jalankan file{' '}
							<code className='px-1.5 py-0.5 bg-white border border-black rounded text-xs'>migrations/20261204_add_tutorials_table.sql</code> di Supabase SQL Editor lalu muat ulang halaman ini.
						</p>
					</div>
				</div>
			)}

			{/* Filter Bar */}
			<div className='bg-white border-2 border-black rounded-2xl p-4 shadow-[4px_4px_0px_0px_#0D0D0D] flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between'>
				<div className='relative flex-1'>
					<Search className='w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2' />
					<input
						type='text'
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						placeholder='Cari judul atau deskripsi tutorial...'
						className='w-full bg-[#FFF5F0] border-2 border-black rounded-xl pl-10 pr-4 py-2 text-sm font-bold focus:outline-none focus:bg-white'
					/>
				</div>
				<select
					value={filterKategori}
					onChange={(e) => setFilterKategori(e.target.value)}
					className='bg-[#FFF5F0] border-2 border-black rounded-xl px-3.5 py-2 text-xs font-black uppercase focus:outline-none'>
					<option value='Semua'>Semua Kategori</option>
					{categories.map((cat) => (
						<option key={cat} value={cat}>
							{cat}
						</option>
					))}
				</select>
			</div>

			{/* Tabel / Daftar Tutorial */}
			<div className='bg-white border-2 border-black rounded-2xl shadow-[5px_5px_0px_0px_#0D0D0D] overflow-hidden'>
				{loading ? (
					<div className='p-10 text-center text-sm font-bold text-gray-600'>
						Memuat daftar tutorial...
					</div>
				) : filteredTutorials.length === 0 ? (
					<div className='p-10 text-center space-y-2'>
						<div className='text-4xl'>📘</div>
						<p className='text-base font-black text-black'>Belum Ada Data Tutorial</p>
						<p className='text-xs font-medium text-gray-600'>
							Klik tombol &ldquo;Tambah Tutorial&rdquo; untuk membuat panduan langkah-langkah dan video Drive baru.
						</p>
					</div>
				) : (
					<div className='divide-y-2 divide-black'>
						{filteredTutorials.map((item) => (
							<div
								key={item.id}
								className='p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FFF5F0]/60 transition-colors'>
								<div className='space-y-1.5 min-w-0 flex-1'>
									<div className='flex flex-wrap items-center gap-2'>
										<span className='px-2 py-0.5 bg-black text-white text-[10px] font-mono font-black rounded'>
											Urutan #{item.urutan ?? 0}
										</span>
										<span className='px-2 py-0.5 bg-yellow-300 border border-black text-[10px] font-black uppercase rounded'>
											{item.kategori || 'Umum'}
										</span>
										<span className='px-2 py-0.5 bg-white border border-black text-[10px] font-bold rounded'>
											Target: {item.target_role || 'Semua'}
										</span>
										<span
											className={`px-2 py-0.5 border border-black text-[10px] font-black uppercase rounded ${
												item.is_published
													? 'bg-emerald-300 text-black'
													: 'bg-gray-200 text-gray-700'
											}`}>
											{item.is_published ? 'Dipublikasikan' : 'Draft'}
										</span>
									</div>

									<h3 className='text-base sm:text-lg font-black text-black'>
										{item.judul}
									</h3>

									{item.deskripsi && (
										<p className='text-xs font-medium text-gray-600 line-clamp-2'>
											{item.deskripsi}
										</p>
									)}

									<div className='flex flex-wrap items-center gap-3 pt-1 text-xs font-bold text-gray-700'>
										<span className='inline-flex items-center gap-1'>
											<ListOrdered className='w-3.5 h-3.5' />
											{item.langkah?.length || 0} Langkah
										</span>
										<span className='inline-flex items-center gap-1'>
											<Film className='w-3.5 h-3.5' />
											{item.videos?.length || 0} Video
										</span>
									</div>
								</div>

								{canEdit && (
									<div className='flex flex-wrap items-center gap-2 shrink-0'>
										<button
											type='button'
											onClick={() => handleTogglePublish(item)}
											title={item.is_published ? 'Ubah ke Draft' : 'Publikasikan'}
											className='inline-flex items-center gap-1 px-3 py-1.5 bg-white hover:bg-yellow-100 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer'>
											{item.is_published ? (
												<>
													<EyeOff className='w-3.5 h-3.5' />
													<span>Sembunyikan</span>
												</>
											) : (
												<>
													<Eye className='w-3.5 h-3.5' />
													<span>Terbitkan</span>
												</>
											)}
										</button>

										<button
											type='button'
											onClick={() => openEditModal(item)}
											className='inline-flex items-center gap-1 px-3 py-1.5 bg-[#2F80ED] hover:bg-blue-600 text-white border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer'>
											<Pencil className='w-3.5 h-3.5' />
											<span>Edit</span>
										</button>

										<button
											type='button'
											onClick={() => handleDelete(item)}
											className='inline-flex items-center gap-1 px-3 py-1.5 bg-[#E8451A] hover:bg-rose-600 text-white border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer'>
											<Trash2 className='w-3.5 h-3.5' />
											<span>Hapus</span>
										</button>
									</div>
								)}
							</div>
						))}
					</div>
				)}
			</div>

			{/* Modal Tambah / Edit Tutorial */}
			{isModalOpen && (
				<div
					className='fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto'
					onClick={closeModal}>
					<div
						className='w-full max-w-3xl my-6 bg-white border-[3px] border-black rounded-2xl shadow-[8px_8px_0px_0px_#0D0D0D] overflow-hidden'
						onClick={(e) => e.stopPropagation()}>
						<div className='bg-[#F5C518] border-b-2 border-black px-5 py-4 flex items-center justify-between gap-3'>
							<h2 className='text-lg font-black uppercase text-black'>
								{form.id ? '✏️ Edit Tutorial' : '➕ Tambah Tutorial Baru'}
							</h2>
							<button
								type='button'
								onClick={closeModal}
								className='p-1.5 bg-white border-2 border-black rounded-lg hover:bg-rose-100 cursor-pointer'>
								<X className='w-4 h-4' />
							</button>
						</div>

						<form onSubmit={handleSubmit} className='p-5 sm:p-6 space-y-6'>
							{/* Template Input Cepat (Mode Tambah Baru) */}
							{!form.id && (
								<div className='bg-[#FFFBEB] border-2 border-black rounded-xl p-4 space-y-3 shadow-[3px_3px_0px_0px_#0D0D0D]'>
									<div className='flex flex-wrap items-center justify-between gap-2'>
										<div className='space-y-0.5'>
											<h3 className='text-xs sm:text-sm font-black uppercase tracking-wide flex items-center gap-1.5 text-black'>
												<Sparkles className='w-4 h-4 text-amber-600' />
												<span>Template Input Cepat</span>
											</h3>
											<p className='text-[11px] font-medium text-gray-600'>
												Pilih salah satu template di bawah untuk mengisi judul, kategori, peran, dan langkah secara otomatis lalu tinggal sesuaikan.
											</p>
										</div>
										{activeTemplateId && (
											<button
												type='button'
												onClick={resetToEmptyForm}
												className='inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-gray-100 border-2 border-black rounded-lg text-[11px] font-black uppercase cursor-pointer'>
												<RotateCcw className='w-3 h-3' />
												<span>Kosongkan</span>
											</button>
										)}
									</div>

									<div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2'>
										{TUTORIAL_TEMPLATES.map((tpl) => {
											const isActive = activeTemplateId === tpl.id;
											return (
												<button
													key={tpl.id}
													type='button'
													onClick={() => applyTemplate(tpl)}
													className={`text-left p-2.5 border-2 border-black rounded-xl transition-all cursor-pointer ${
														isActive
															? 'bg-[#F5C518] shadow-[2px_2px_0px_0px_#0D0D0D]'
															: 'bg-white hover:bg-yellow-100 shadow-[2px_2px_0px_0px_#0D0D0D]'
													}`}>
													<div className='flex items-center justify-between gap-1.5 mb-1'>
														<span className='px-1.5 py-0.5 bg-black text-white text-[9px] font-black uppercase rounded'>
															{tpl.badge}
														</span>
														<span className='text-[10px] font-bold text-gray-700'>
															{tpl.langkah.length} Langkah
														</span>
													</div>
													<p className='text-xs font-black text-black leading-snug line-clamp-1'>
														{tpl.nama}
													</p>
												</button>
											);
										})}
									</div>
								</div>
							)}

							{/* Info Dasar */}
							<div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
								<div className='sm:col-span-2'>
									<label className='block text-xs font-black uppercase tracking-wider mb-1.5'>
										Judul Tutorial <span className='text-rose-600'>*</span>
									</label>
									<input
										type='text'
										required
										value={form.judul}
										onChange={(e) => setForm({ ...form, judul: e.target.value })}
										placeholder='Contoh: Cara Mengisi Absensi Mapel'
										className='w-full bg-[#FFF5F0] border-2 border-black rounded-xl px-3.5 py-2.5 text-sm font-bold focus:bg-white focus:outline-none'
									/>
								</div>

								<EditableSelectField
									label='Kategori'
									value={form.kategori}
									options={categories}
									onChange={(val) => setForm({ ...form, kategori: val })}
									onAddOption={(val) => handleAddCategory(val, true)}
									onRemoveOption={handleRemoveCategory}
									canEdit={canEdit}
									isSavingOptions={isSavingOptions}
									placeholder='Nama kategori baru...'
								/>

								<EditableSelectField
									label='Target Peran'
									value={form.target_role}
									options={targetRoles}
									onChange={(val) => setForm({ ...form, target_role: val })}
									onAddOption={(val) => handleAddTargetRole(val, true)}
									onRemoveOption={handleRemoveTargetRole}
									canEdit={canEdit}
									isSavingOptions={isSavingOptions}
									placeholder='Nama peran baru...'
								/>

								<div className='sm:col-span-2'>
									<label className='block text-xs font-black uppercase tracking-wider mb-1.5'>
										Ringkasan Singkat
									</label>
									<textarea
										rows={2}
										value={form.deskripsi}
										onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
										placeholder='Penjelasan singkat mengenai fungsi panduan ini...'
										className='w-full bg-[#FFF5F0] border-2 border-black rounded-xl px-3.5 py-2 text-sm font-medium focus:bg-white focus:outline-none'
									/>
								</div>

								<div>
									<label className='block text-xs font-black uppercase tracking-wider mb-1.5'>
										Urutan Tampil
									</label>
									<input
										type='number'
										min={1}
										value={form.urutan}
										onChange={(e) => setForm({ ...form, urutan: e.target.value })}
										className='w-full bg-[#FFF5F0] border-2 border-black rounded-xl px-3.5 py-2 text-sm font-bold focus:bg-white focus:outline-none'
									/>
									<p className='text-[10px] font-medium text-gray-600 mt-1'>
										Otomatis menggeser nomor urut lain saat disimpan agar tidak ganda.
									</p>
								</div>

								<div className='flex items-end pb-1'>
									<label className='inline-flex items-center gap-2.5 cursor-pointer select-none bg-[#FFF5F0] border-2 border-black rounded-xl px-4 py-2.5 w-full'>
										<input
											type='checkbox'
											checked={form.is_published}
											onChange={(e) =>
												setForm({ ...form, is_published: e.target.checked })
											}
											className='w-4 h-4 accent-black'
										/>
										<span className='text-xs font-black uppercase'>
											Terbitkan ke Pengguna
										</span>
									</label>
								</div>
							</div>

							{/* Builder Langkah-Langkah */}
							<div className='space-y-3 border-t-2 border-black pt-5'>
								<div className='flex flex-wrap items-center justify-between gap-2'>
									<h3 className='text-sm font-black uppercase tracking-wide flex items-center gap-2'>
										<ListOrdered className='w-4 h-4' />
										<span>Langkah-Langkah Teks ({form.langkah.length})</span>
									</h3>
									<div className='flex flex-wrap items-center gap-2'>
										<button
											type='button'
											onClick={() => setShowBulkPaste((prev) => !prev)}
											className={`inline-flex items-center gap-1 px-3 py-1.5 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer ${
												showBulkPaste
													? 'bg-[#2F80ED] text-white'
													: 'bg-white hover:bg-blue-50 text-black'
											}`}>
											<ClipboardPaste className='w-3.5 h-3.5' />
											<span>Tempel Langkah Massal</span>
										</button>
										<button
											type='button'
											onClick={addStep}
											className='inline-flex items-center gap-1 px-3 py-1.5 bg-yellow-300 hover:bg-yellow-400 border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer'>
											<Plus className='w-3.5 h-3.5' />
											<span>Tambah Langkah</span>
										</button>
									</div>
								</div>

								{showBulkPaste && (
									<div className='bg-[#EFF6FF] border-2 border-black rounded-xl p-3.5 space-y-2.5'>
										<div className='flex items-start justify-between gap-2'>
											<div className='space-y-0.5'>
												<p className='text-xs font-black uppercase text-black'>
													Tempel Daftar Langkah Sekaligus
												</p>
												<p className='text-[11px] font-medium text-gray-700'>
													Format cepat: tulis 1 langkah per baris dengan pemisah{' '}
													<code className='px-1 bg-white border border-black rounded'>|</code>{' '}
													(contoh:{' '}
													<code className='px-1 bg-white border border-black rounded'>
														1. Buka Menu Penilaian | Klik Penilaian di Beranda
													</code>
													) atau pisahkan tiap blok langkah dengan baris kosong.
												</p>
											</div>
											<button
												type='button'
												onClick={() => setShowBulkPaste(false)}
												className='p-1 bg-white border border-black rounded cursor-pointer'
												title='Tutup'>
												<X className='w-3.5 h-3.5' />
											</button>
										</div>

										<textarea
											rows={5}
											value={bulkStepsText}
											onChange={(e) => setBulkStepsText(e.target.value)}
											placeholder={`1. Buka Menu Penilaian | Klik menu Penilaian di Beranda\n2. Pilih Kelas & Mapel | Pilih kelas dan mata pelajaran yang diampu\n3. Simpan Semua Nilai | Klik tombol Simpan Semua Nilai di bagian bawah`}
											className='w-full bg-white border-2 border-black rounded-lg px-3 py-2 text-xs font-medium focus:outline-none'
										/>

										<div className='flex flex-wrap items-center justify-end gap-2'>
											<button
												type='button'
												onClick={() => applyBulkSteps('append')}
												className='px-3 py-1.5 bg-white hover:bg-yellow-100 border-2 border-black rounded-lg text-xs font-black uppercase cursor-pointer'>
												+ Tambahkan di Bawah
											</button>
											<button
												type='button'
												onClick={() => applyBulkSteps('replace')}
												className='px-3 py-1.5 bg-[#00A693] hover:bg-teal-700 text-white border-2 border-black rounded-lg text-xs font-black uppercase cursor-pointer'>
												Terapkan (Ganti Langkah)
											</button>
										</div>
									</div>
								)}

								<div className='space-y-3'>
									{form.langkah.map((step, sIdx) => (
										<div
											key={sIdx}
											className='bg-[#FFF5F0] border-2 border-black rounded-xl p-3.5 space-y-2.5'>
											<div className='flex items-center justify-between gap-2'>
												<span className='px-2 py-0.5 bg-black text-yellow-300 text-xs font-black rounded'>
													Langkah {sIdx + 1}
												</span>
												<div className='flex items-center gap-1'>
													<button
														type='button'
														disabled={sIdx === 0}
														onClick={() => moveStep(sIdx, -1)}
														className='p-1 bg-white border border-black rounded disabled:opacity-30 cursor-pointer'
														title='Naikkan'>
														<ArrowUp className='w-3.5 h-3.5' />
													</button>
													<button
														type='button'
														disabled={sIdx === form.langkah.length - 1}
														onClick={() => moveStep(sIdx, 1)}
														className='p-1 bg-white border border-black rounded disabled:opacity-30 cursor-pointer'
														title='Turunkan'>
														<ArrowDown className='w-3.5 h-3.5' />
													</button>
													{form.langkah.length > 1 && (
														<button
															type='button'
															onClick={() => removeStep(sIdx)}
															className='p-1 bg-rose-500 text-white border border-black rounded cursor-pointer'
															title='Hapus langkah'>
															<Trash2 className='w-3.5 h-3.5' />
														</button>
													)}
												</div>
											</div>

											<input
												type='text'
												value={step.judul}
												onChange={(e) => updateStep(sIdx, 'judul', e.target.value)}
												placeholder='Judul singkat langkah (misal: Buka Menu Absensi)'
												className='w-full bg-white border-2 border-black rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold focus:outline-none'
											/>
											<textarea
												rows={2}
												value={step.deskripsi}
												onChange={(e) => updateStep(sIdx, 'deskripsi', e.target.value)}
												placeholder='Penjelasan detail apa yang harus diklik/diisi...'
												className='w-full bg-white border-2 border-black rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium focus:outline-none'
											/>
										</div>
									))}
								</div>
							</div>

							{/* Builder Pilihan Video (Google Drive / YouTube) */}
							<div className='space-y-3 border-t-2 border-black pt-5'>
								<div className='flex flex-wrap items-center justify-between gap-2'>
									<div>
										<h3 className='text-sm font-black uppercase tracking-wide flex items-center gap-2'>
											<Film className='w-4 h-4' />
											<span>Pilihan Video Tutorial ({form.videos.length})</span>
										</h3>
										<p className='text-[11px] font-medium text-gray-600 mt-0.5'>
											Tempelkan link <strong>Google Drive</strong> atau <strong>YouTube</strong> &mdash; sistem otomatis mengenali keduanya. Gunakan YouTube (Unlisted) jika ingin kontrol Play, Mundur/Maju 10d, Waktu &amp; Volume kustom.
										</p>
									</div>
									<button
										type='button'
										onClick={addVideo}
										className='inline-flex items-center gap-1 px-3 py-1.5 bg-[#00A693] hover:bg-teal-700 text-white border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_0px_#0D0D0D] cursor-pointer'>
										<Plus className='w-3.5 h-3.5' />
										<span>Tambah Video</span>
									</button>
								</div>

								{form.videos.length === 0 ? (
									<div className='p-4 bg-[#FFF5F0] border-2 border-dashed border-gray-400 rounded-xl text-xs font-medium text-gray-600'>
										Belum ada video ditambahkan. Klik &ldquo;Tambah Video&rdquo; untuk menyematkan link Google Drive atau YouTube.
									</div>
								) : (
									<div className='space-y-3'>
										{form.videos.map((vid, vIdx) => {
											const info = getVideoEmbedInfo(vid.url);
											const isPreviewing = previewVideoIdx === vIdx;
											return (
												<div
													key={vIdx}
													className='bg-[#FFF5F0] border-2 border-black rounded-xl p-3.5 space-y-2.5'>
													<div className='flex items-center justify-between gap-2'>
														<div className='flex items-center gap-2'>
															<span className='px-2 py-0.5 bg-[#2F80ED] text-white text-xs font-black rounded'>
																Video #{vIdx + 1}
															</span>
															{info.isValid && (
																<span
																	className={`px-2 py-0.5 text-white text-[10px] font-black uppercase rounded ${
																		info.provider === 'youtube' ? 'bg-rose-600' : 'bg-[#00A693]'
																	}`}>
																	{info.provider === 'youtube' ? 'YouTube' : 'Google Drive'}
																</span>
															)}
														</div>
														<div className='flex items-center gap-2'>
															{info.isValid && (
																<button
																	type='button'
																	onClick={() =>
																		setPreviewVideoIdx(isPreviewing ? null : vIdx)
																	}
																	className='px-2.5 py-1 bg-yellow-300 border border-black rounded-lg text-[11px] font-black cursor-pointer'>
																	{isPreviewing ? 'Tutup Preview' : '▶ Tes Putar'}
																</button>
															)}
															<button
																type='button'
																onClick={() => removeVideo(vIdx)}
																className='p-1 bg-rose-500 text-white border border-black rounded cursor-pointer'
																title='Hapus video'>
																<Trash2 className='w-3.5 h-3.5' />
															</button>
														</div>
													</div>

													<input
														type='text'
														value={vid.judul}
														onChange={(e) =>
															updateVideo(vIdx, 'judul', e.target.value)
														}
														placeholder='Label pilihan video (contoh: Versi HP / Langkah Lengkap)'
														className='w-full bg-white border-2 border-black rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold focus:outline-none'
													/>

													<input
														type='url'
														value={vid.url}
														onChange={(e) =>
															updateVideo(vIdx, 'url', e.target.value)
														}
														placeholder='Link Google Drive (drive.google.com/file/d/...) atau YouTube (youtu.be/...)'
														className='w-full bg-white border-2 border-black rounded-lg px-3 py-1.5 text-xs sm:text-sm font-mono focus:outline-none'
													/>

													{vid.url.trim() && (
														<div className='text-[11px] font-bold flex items-center gap-1.5'>
															{info.isValid ? (
																<>
																	<CheckCircle2 className='w-3.5 h-3.5 text-emerald-600 shrink-0' />
																	<span className='text-emerald-800'>
																		{info.provider === 'youtube'
																			? 'Link YouTube terdeteksi — siap diputar dengan kontrol Play, -10d/+10d, Waktu & Volume.'
																			: 'Link Google Drive terdeteksi — siap diputar di GuruApp.'}
																	</span>
																</>
															) : (
																<>
																	<AlertTriangle className='w-3.5 h-3.5 text-rose-600 shrink-0' />
																	<span className='text-rose-700'>
																		Link belum dikenali sebagai tautan Google Drive atau YouTube yang valid.
																	</span>
																</>
															)}
														</div>
													)}

													{isPreviewing && info.isValid && (
														<div className='pt-2'>
															<TutorialVideoPlayer
																videos={[vid]}
																selectedIndex={0}
																showSelector={false}
															/>
														</div>
													)}
												</div>
											);
										})}
									</div>
								)}
							</div>

							{/* Submit Footer */}
							<div className='flex flex-wrap items-center justify-end gap-3 border-t-2 border-black pt-4'>
								<button
									type='button'
									onClick={closeModal}
									disabled={isSaving}
									className='px-4 py-2.5 bg-gray-200 hover:bg-gray-300 border-2 border-black rounded-xl text-xs font-black uppercase cursor-pointer'>
									Batal
								</button>
								<button
									type='submit'
									disabled={isSaving}
									className='inline-flex items-center gap-2 px-5 py-2.5 bg-black hover:bg-[#E8451A] text-white border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#F5C518] disabled:opacity-60 cursor-pointer'>
									<Save className='w-4 h-4' />
									<span>{isSaving ? 'Menyimpan...' : 'Simpan Tutorial'}</span>
								</button>
							</div>
						</form>
					</div>
				</div>
			)}

			{/* Modal Kelola Kategori & Target Peran */}
			{isOptionsModalOpen && (
				<div
					className='fixed inset-0 z-[125] bg-black/70 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto'
					onClick={() => setIsOptionsModalOpen(false)}>
					<div
						className='w-full max-w-2xl my-8 bg-white border-[3px] border-black rounded-2xl shadow-[8px_8px_0px_0px_#0D0D0D] overflow-hidden'
						onClick={(e) => e.stopPropagation()}>
						<div className='bg-[#00A693] text-white border-b-2 border-black px-5 py-4 flex items-center justify-between gap-3'>
							<h2 className='text-base sm:text-lg font-black uppercase flex items-center gap-2'>
								<Tag className='w-5 h-5' />
								<span>Kelola Kategori &amp; Target Peran</span>
							</h2>
							<button
								type='button'
								onClick={() => setIsOptionsModalOpen(false)}
								className='p-1.5 bg-white text-black border-2 border-black rounded-lg hover:bg-rose-100 cursor-pointer'>
								<X className='w-4 h-4' />
							</button>
						</div>

						<div className='p-5 sm:p-6 space-y-5'>
							<p className='text-xs sm:text-sm font-medium text-gray-600'>
								Tambahkan atau hapus pilihan <strong>Kategori</strong> dan <strong>Target Peran</strong> sesuai kebutuhan sekolah. Perubahan tersimpan otomatis dan langsung muncul di form tutorial maupun filter halaman Tutorial.
							</p>

							<OptionChipManager
								title='Daftar Kategori'
								items={categories}
								onAdd={(val) => handleAddCategory(val, false)}
								onRemove={handleRemoveCategory}
								placeholder='Tambah kategori (misal: E-Rapor, Bendahara)...'
								isSaving={isSavingOptions}
							/>

							<OptionChipManager
								title='Daftar Target Peran'
								items={targetRoles}
								onAdd={(val) => handleAddTargetRole(val, false)}
								onRemove={handleRemoveTargetRole}
								placeholder='Tambah peran (misal: Bendahara, Kesiswaan)...'
								isSaving={isSavingOptions}
							/>

							<div className='flex flex-wrap items-center justify-between gap-3 border-t-2 border-black pt-4'>
								<button
									type='button'
									onClick={handleResetDefaultOptions}
									disabled={isSavingOptions}
									className='inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-yellow-100 border-2 border-black rounded-xl text-xs font-black uppercase cursor-pointer disabled:opacity-50'>
									<RotateCcw className='w-3.5 h-3.5' />
									<span>Reset ke Bawaan</span>
								</button>

								<button
									type='button'
									onClick={() => setIsOptionsModalOpen(false)}
									className='px-5 py-2 bg-black text-white border-2 border-black rounded-xl text-xs font-black uppercase shadow-[3px_3px_0px_0px_#F5C518] cursor-pointer'>
									Selesai
								</button>
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
