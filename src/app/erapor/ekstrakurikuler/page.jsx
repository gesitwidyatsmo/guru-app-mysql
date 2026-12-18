'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Swal from 'sweetalert2';
import {
	Award,
	Save,
	Plus,
	Trash2,
	AlertCircle,
	Search,
	Info,
	Sparkles,
	Lock,
	ShieldAlert,
	CheckCircle2,
} from 'lucide-react';
import Loader from '@/app/components/loading';
import { extractTingkat } from '@/utils/erapor';
import { getFaseForTingkat } from '@/lib/jenjangUtils';
import { useERaporAuth } from '@/app/erapor/ERaporLayoutClient';
import { useAcademic } from '@/context/AcademicContext';
import { isEkskulMapel, isKkaEkskul } from '@/lib/eraporEkskulUtils';

const EKSKUL_PRESETS = [
	{ nama_ekskul: 'Pramuka', keterangan: 'Aktif dan tertib mengikuti kegiatan kepramukaan mingguan' },
	{ nama_ekskul: 'Aswaja', keterangan: 'Aktif mengikuti kegiatan keaswajaan dan amaliah keagamaan' },
	{ nama_ekskul: 'Khot', keterangan: 'Mampu menulis kaligrafi khat dengan baik, rapi, dan tekun' },
	{ nama_ekskul: "Tahfidz Al-Qur'an", keterangan: "Menghafal Al-Qur'an dengan tartil dan menjaga muraja'ah" },
	{ nama_ekskul: 'Hadrah & Seni Islami', keterangan: 'Terampil memainkan alat musik hadrah dan bersholawat' },
	{ nama_ekskul: 'Futsal & Olahraga', keterangan: 'Menunjukkan sportivitas tinggi, fisik tangguh, dan kerjasama tim yang baik' },
];

export default function EkstrakurikulerPage() {
	const { userRole, isWaliKelas, isPrivileged } = useERaporAuth();
	const { tahunAjar, semester: academicSemester, isLoading: isAcademicLoading } = useAcademic();
	const tahunAjaran = tahunAjar || '2026/2027';
	const semester = academicSemester || 1;
	const isAdminOrKurikulum = ['Admin', 'Kurikulum', 'Superadmin'].includes(userRole);
	const isReadOnlyKepsek = userRole === 'Kepala Sekolah';

	// Wali kelas memantau nilai mapel ekskul (Aswaja & Khot) dan menilai ekskul murni/pilihan
	const isWaliKelasUser = userRole === 'Guru';

	const [kelasList, setKelasList] = useState([]);
	const [selectedKelasId, setSelectedKelasId] = useState('');
	const [masterPresets, setMasterPresets] = useState([]);

	const [students, setStudents] = useState([]);
	const [ekskulData, setEkskulData] = useState({}); // { [siswaId]: [ { nama_ekskul, predikat, keterangan } ] }
	const [lockStatus, setLockStatus] = useState({ isLocked: false, lockedByName: '', isGlobal: false });
	const isWriteLocked = isReadOnlyKepsek || (lockStatus.isLocked && !isAdminOrKurikulum);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [searchQuery, setSearchQuery] = useState('');

	const selectedKelasObj = useMemo(() => {
		return kelasList.find((k) => k.id === selectedKelasId);
	}, [kelasList, selectedKelasId]);

	const currentTingkat = useMemo(() => {
		if (!selectedKelasObj) return 7;
		return extractTingkat(selectedKelasObj.kelas || selectedKelasObj.nama_kelas);
	}, [selectedKelasObj]);

	// Load dynamic master ekskul presets yang disesuaikan dengan tingkat kelas
	useEffect(() => {
		async function loadPresets() {
			try {
				const res = await fetch(`/api/erapor/master-ekskul?tingkat=${currentTingkat}`);
				if (res.ok) {
					const data = await res.json();
					if (Array.isArray(data) && data.length > 0) {
						setMasterPresets(data);
					}
				}
			} catch (err) {
				console.error('Error load master presets:', err);
			}
		}
		loadPresets();
	}, [currentTingkat]);

	const availablePresets = useMemo(() => {
		if (masterPresets.length > 0) {
			return masterPresets.map((m) => ({
				nama_ekskul: m.nama_ekskul,
				keterangan: m.deskripsi_standar,
				kategori: m.kategori,
			}));
		}
		return EKSKUL_PRESETS.filter((p) => {
			// Aswaja hanya untuk jenjang kelas 9
			if (p.nama_ekskul.toLowerCase().includes('aswaja') && currentTingkat !== 9) {
				return false;
			}
			return true;
		});
	}, [masterPresets, currentTingkat]);

	useEffect(() => {
		async function fetchMaster() {
			try {
				const [resKelas, resMyClass] = await Promise.all([
					fetch('/api/kelas?only_wali=true'),
					fetch('/api/wali-kelas/my-class').catch(() => null),
				]);

				let listK = [];
				if (resKelas.ok) {
					listK = (await resKelas.json()) || [];
				}

				if (listK.length === 0 && resMyClass && resMyClass.ok) {
					const myC = await resMyClass.json();
					if (myC?.kelas) {
						listK = [myC.kelas];
					}
				}

				setKelasList(listK);
				if (listK.length > 0) setSelectedKelasId(listK[0].id);
			} catch (err) {
				console.error('Error fetching master:', err);
			} finally {
				setLoading(false);
			}
		}
		fetchMaster();
	}, []);

	const fetchEkskul = useCallback(async () => {
		if (isAcademicLoading || !selectedKelasId || !tahunAjaran || !semester) return;
		try {
			setLoading(true);
			const url = `/api/erapor/ekstrakurikuler?kelas_id=${selectedKelasId}&semester=${semester}&tahun_ajaran=${encodeURIComponent(tahunAjaran)}`;
			const res = await fetch(url, { cache: 'no-store' });
			if (res.ok) {
				const json = await res.json();
				setStudents(json.students || []);
				setLockStatus({
					isLocked: Boolean(json.is_locked),
					isGlobal: Boolean(json.is_locked_global),
					lockedByName: json.locked_by_name || (json.is_locked_global ? 'Kurikulum (Global)' : ''),
				});

				const eMap = {};
				(json.students || []).forEach((s) => {
					const list = s.kegiatan || s.ekskul_list || [];
					eMap[s.siswa_id] =
						list.length > 0
							? list.map((item) => ({
									id: item.id,
									nama_ekskul: item.nama_ekskul || item.nama_kegiatan,
									nama_kegiatan: item.nama_kegiatan || item.nama_ekskul,
									predikat: item.predikat || '',
									keterangan: item.keterangan || '',
									nilai_angka: item.nilai_angka,
									is_auto_synced: item.is_auto_synced,
									is_mapel_ekskul: item.is_mapel_ekskul || isEkskulMapel(item.nama_ekskul || item.nama_kegiatan),
							  }))
							: [
									{
										nama_ekskul: 'Pramuka',
										predikat: '',
										keterangan: '',
										is_mapel_ekskul: false,
									},
									...(currentTingkat === 9
										? [
												{
													nama_ekskul: 'Aswaja',
													predikat: '',
													keterangan: '',
													is_mapel_ekskul: true,
												},
										  ]
										: []),
									{
										nama_ekskul: 'Khot',
										predikat: '',
										keterangan: '',
										is_mapel_ekskul: true,
									},
							  ];
				});
				setEkskulData(eMap);
			} else {
				const errJson = await res.json().catch(() => ({}));
				Swal.fire('Gagal Memuat', errJson.error || 'Gagal memuat data ekstrakurikuler siswa.', 'error');
			}
		} catch (err) {
			console.error('Error fetching ekskul:', err);
			Swal.fire('Gagal Memuat', err.message || 'Terjadi kesalahan jaringan saat memuat data ekstrakurikuler.', 'error');
		} finally {
			setLoading(false);
		}
	}, [isAcademicLoading, selectedKelasId, semester, tahunAjaran, currentTingkat]);

	useEffect(() => {
		fetchEkskul();
	}, [fetchEkskul]);

	const addEkskulRow = (siswaId) => {
		if (isWriteLocked) return;
		setEkskulData((prev) => ({
			...prev,
			[siswaId]: [
				...(prev[siswaId] || []),
				{ nama_ekskul: '', predikat: '', keterangan: '', is_mapel_ekskul: false },
			],
		}));
	};

	const removeEkskulRow = (siswaId, index) => {
		if (isWriteLocked) return;
		setEkskulData((prev) => {
			const list = prev[siswaId] || [];
			const target = list[index];
			// Cegah penghapusan jika ini mapel ekstrakurikuler wajib atau KKA otomatis
			if (target && (target.is_mapel_ekskul || target.is_kka_auto || isEkskulMapel(target.nama_ekskul) || isKkaEkskul(target.nama_ekskul))) {
				Swal.fire({
					icon: 'warning',
					title: 'Tidak Dapat Dihapus',
					text: 'Kegiatan ekstrakurikuler terintegrasi (Aswaja, Khot, dan KKA Informatika) disinkronkan otomatis dari nilai mapel dan tidak dapat dihapus.',
					timer: 2200,
					showConfirmButton: false,
				});
				return prev;
			}
			return {
				...prev,
				[siswaId]: list.filter((_, i) => i !== index),
			};
		});
	};

	const updateEkskulField = (siswaId, index, field, value) => {
		if (isWriteLocked) return;
		setEkskulData((prev) => {
			const list = [...(prev[siswaId] || [])];
			const target = list[index];
			const isMapel = target && (target.is_mapel_ekskul || target.is_auto_synced || target.is_kka_auto || isEkskulMapel(target.nama_ekskul) || isKkaEkskul(target.nama_ekskul));

			// Proteksi: Nilai & deskripsi Mapel Ekskul (Aswaja/Khot) dikunci khusus pantauan nilai guru mapel
			if (isMapel && (field === 'predikat' || field === 'keterangan')) {
				return prev;
			}

			const currentItem = { ...list[index], [field]: value };
			list[index] = currentItem;
			return { ...prev, [siswaId]: list };
		});
	};

	const handleSave = async () => {
		try {
			setSaving(true);
			const payloadData = students.map((s) => ({
				siswa_id: s.siswa_id,
				kegiatan: ekskulData[s.siswa_id] || [],
				ekskul_list: ekskulData[s.siswa_id] || [],
			}));

			const res = await fetch('/api/erapor/ekstrakurikuler', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kelas_id: selectedKelasId,
					semester,
					tahun_ajaran: tahunAjaran,
					payload: payloadData,
					data_ekskul: payloadData,
				}),
			});

			const json = await res.json();
			if (!res.ok) throw new Error(json.error || 'Gagal menyimpan');

			Swal.fire({
				icon: 'success',
				title: 'Tersimpan',
				text: 'Pemetaan kegiatan ekstrakurikuler berhasil disimpan.',
				timer: 1500,
				showConfirmButton: false,
			});
			fetchEkskul();
		} catch (err) {
			Swal.fire({ icon: 'error', title: 'Gagal', text: err.message });
		} finally {
			setSaving(false);
		}
	};

	const filteredStudents = useMemo(() => {
		return students.filter((s) => {
			if (!searchQuery.trim()) return true;
			const q = searchQuery.toLowerCase();
			return s.nama_lengkap.toLowerCase().includes(q) || (s.nis && s.nis.includes(q));
		});
	}, [students, searchQuery]);

	return (
		<div className='space-y-6'>
			{/* Header */}
			<div className='flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000]'>
				<div className='space-y-1'>
					<h2 className='text-xl sm:text-2xl font-black text-black flex items-center gap-2'>
						<Award className='w-6 h-6 text-purple-600' />
						<span>Penilaian Ekstrakurikuler</span>
					</h2>
					<p className='text-xs sm:text-sm font-medium text-gray-600'>
						Catat partisipasi, predikat, dan keterangan kegiatan ekstrakurikuler siswa (Pramuka, Aswaja, Khot, dll.) untuk dicetak pada lembar rapor.
					</p>
				</div>
				<button
					onClick={handleSave}
					disabled={saving || loading || students.length === 0 || isWriteLocked}
					title={isWriteLocked ? `Terkunci (${lockStatus.lockedByName || 'Kurikulum'})` : 'Simpan Pemetaan Ekstrakurikuler'}
					className='px-5 py-2.5 bg-yellow-300 hover:bg-yellow-400 text-black font-black text-xs sm:text-sm rounded-xl border-2 border-black shadow-[3px_3px_0px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-2 cursor-pointer'>
					{isWriteLocked ? <Lock className='w-4 h-4' /> : <Save className='w-4 h-4' />}
					<span>{isWriteLocked ? 'Rombel Terkunci' : saving ? 'Menyimpan...' : 'Simpan Pemetaan Ekskul'}</span>
				</button>
			</div>

			{isReadOnlyKepsek && (
				<div className='p-4 bg-indigo-50 border-3 border-indigo-500 rounded-2xl shadow-[3px_3px_0px_0px_#6366f1] flex items-center gap-3 text-indigo-950'>
					<div className='w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 border-2 border-black shadow-[2px_2px_0px_0px_#000]'>
						<Lock className='w-5 h-5' />
					</div>
					<div>
						<div className='text-xs sm:text-sm font-black'>MODE SUPERVISI KEPALA SEKOLAH (HANYA BACA)</div>
						<p className='text-xs text-indigo-900 font-medium mt-0.5'>
							Akun Kepala Sekolah hanya dapat memantau data ekstrakurikuler siswa tanpa melakukan perubahan.
						</p>
					</div>
				</div>
			)}

			{lockStatus.isLocked && (
				<div className='p-4 bg-rose-50 border-3 border-rose-500 rounded-2xl shadow-[3px_3px_0px_0px_#f43f5e] flex items-center gap-3 text-rose-900'>
					<div className='w-9 h-9 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0 border-2 border-black shadow-[2px_2px_0px_0px_#000]'>
						<Lock className='w-5 h-5' />
					</div>
					<div>
						<div className='text-xs sm:text-sm font-black text-rose-950 flex items-center gap-2'>
							<span>STATUS ROMBEL: TERKUNCI</span>
							<span className='px-2 py-0.5 text-[10px] font-black uppercase rounded bg-rose-200 text-rose-800 border border-rose-400'>
								{lockStatus.isGlobal ? 'Kunci Global Kurikulum' : 'Kunci Wali Kelas'}
							</span>
						</div>
						<p className='text-xs text-rose-800 font-medium mt-0.5'>
							{lockStatus.isGlobal
								? 'Pengisian nilai dan data ekstrakurikuler sedang dikunci terpusat oleh Kurikulum.'
								: `Rombel ini sedang dikunci (${lockStatus.lockedByName || 'Wali Kelas'}). Pengubahan data dikunci untuk role non-Admin.`}
						</p>
					</div>
				</div>
			)}

			{loading ? (
				<div className='p-16 text-center bg-white border-3 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] space-y-4'>
					<Loader />
					<p className='text-sm font-black text-black'>Memuat data siswa dan ekstrakurikuler...</p>
				</div>
			) : (
				<>
					{/* Filter Bar */}
					<div className='p-4 sm:p-5 bg-white border-2 border-black rounded-2xl shadow-[3px_3px_0px_0px_#000] flex flex-wrap gap-4 items-center justify-between'>
						<div className='flex flex-wrap items-center gap-3 w-full sm:w-auto'>
							<div className='flex items-center gap-2'>
								<span className='text-xs font-black uppercase text-gray-600'>Kelas Binaan:</span>
								{kelasList.length > 1 ? (
									<select
										value={selectedKelasId}
										onChange={(e) => setSelectedKelasId(e.target.value)}
										className='px-3 py-1.5 bg-gray-50 border-2 border-black rounded-xl text-xs font-bold cursor-pointer'>
										{kelasList.map((k) => (
											<option key={k.id} value={k.id}>
												{k.nama_kelas}
											</option>
										))}
									</select>
								) : kelasList.length === 1 ? (
									<span className='px-3.5 py-1 bg-yellow-300 text-black border-2 border-black rounded-xl text-xs font-black shadow-[2px_2px_0px_#000]'>
										{kelasList[0].nama_kelas}
									</span>
								) : loading ? (
									<span className='px-3 py-1 bg-gray-100 text-gray-600 border-2 border-dashed border-gray-400 rounded-xl text-xs font-bold animate-pulse'>
										Memuat kelas...
									</span>
								) : (
									<span className='px-3 py-1 bg-rose-100 text-rose-700 border-2 border-rose-400 rounded-xl text-xs font-bold'>
										Bukan Wali Kelas
									</span>
								)}
							</div>

							<span className='px-2.5 py-1 bg-gray-100 text-black border border-black rounded-lg text-xs font-black'>
								Semester {semester} • {tahunAjaran}
							</span>

							<span className='px-2.5 py-1 bg-yellow-100 text-yellow-950 border border-black rounded-lg text-xs font-black shadow-[1px_1px_0px_#000]'>
								Jenjang Kelas {currentTingkat} (Fase {getFaseForTingkat(currentTingkat)})
							</span>

							{currentTingkat <= 9 && (
								<span className='text-[11px] font-bold text-gray-600 hidden lg:inline'>
									{currentTingkat === 9
										? '• Ekskul Wajib Pesantren: Pramuka, Aswaja, Khot'
										: '• Ekskul Wajib Pesantren: Pramuka & Khot (Aswaja khusus Kelas 9)'}
								</span>
							)}
						</div>

						<div className='relative w-full sm:w-64'>
							<Search className='w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400' />
							<input
								type='text'
								placeholder='Cari nama siswa...'
								value={searchQuery}
								onChange={(e) => setSearchQuery(e.target.value)}
								className='w-full pl-9 pr-3 py-1.5 bg-gray-50 border-2 border-black rounded-xl text-xs font-bold placeholder-gray-400 focus:outline-none focus:bg-yellow-50'
							/>
						</div>
					</div>

					{/* Banner Aturan & Pantauan Nilai Ekstrakurikuler */}
					<div className='p-4 bg-amber-50 border-2 border-black rounded-2xl flex items-start gap-3 shadow-[2px_2px_0px_0px_#000]'>
						<Info className='w-5 h-5 text-amber-700 shrink-0 mt-0.5' />
						<div className='text-xs space-y-1 text-amber-950 font-medium'>
							<p className='font-black text-black flex items-center gap-1.5'>
								<span>📌 Informasi Penilaian Ekstrakurikuler &amp; Pantauan Wali Kelas</span>
							</p>
							<p>
								Sesuai struktur akademik sekolah, penilaian kegiatan pada halaman ini terbagi menjadi 2 kategori:
							</p>
							<ul className='list-disc pl-4 space-y-1 text-gray-700 text-[11px]'>
								<li>
									<strong>Aswaja, Khot &amp; Koding/KA (KKA):</strong> Untuk <strong>Aswaja &amp; Khot</strong> diambil dari nilai Guru Mapel terkait, sedangkan <strong>Koding dan Kecerdasan Artifisial (KKA)</strong> kelas 7–9 otomatis diambil dari nilai mapel <strong>Informatika</strong> menggunakan skala &amp; deskripsi yang diatur Kurikulum. Kolom ini <strong>hanya sebagai pantauan Wali Kelas</strong> dan tidak dapat diubah manual.
								</li>
								<li>
									<strong>Pramuka &amp; Ekskul Pilihan (Futsal, Hadrah, Tahfidz, dll.):</strong> Dikelola dan <strong>dinilai langsung oleh Wali Kelas</strong>. Wali Kelas dapat menentukan predikat (Sangat Baik, Baik, Cukup) serta mengisi catatan capaian siswa.
								</li>
							</ul>
						</div>
					</div>

					{/* Tabel Siswa & Ekskul */}
					{kelasList.length === 0 ? (
						<div className='p-8 bg-white border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] text-center space-y-2'>
							<AlertCircle className='w-8 h-8 mx-auto text-amber-500' />
							<h3 className='text-base font-black text-black'>Bukan Wali Kelas</h3>
							<p className='text-xs text-gray-500'>
								Akun Anda tidak tercatat sebagai Wali Kelas pada periode ini. Penilaian ekstrakurikuler hanya dapat dikelola oleh Wali Kelas binaan atau Administrator.
							</p>
						</div>
					) : filteredStudents.length === 0 ? (
						<div className='p-8 bg-white border-2 border-black rounded-2xl shadow-[4px_4px_0px_0px_#000] text-center space-y-2'>
							<AlertCircle className='w-8 h-8 mx-auto text-amber-500' />
							<h3 className='text-base font-black text-black'>Tidak Ada Siswa Ditemukan</h3>
						</div>
					) : (
						<div className='space-y-4'>
							{filteredStudents.map((s, idx) => {
								const list = ekskulData[s.siswa_id] || [];
								return (
									<div
										key={s.siswa_id}
										className='p-4 sm:p-5 bg-white border-3 border-black rounded-2xl shadow-[3px_3px_0px_0px_#000] space-y-3'>
										<div className='flex items-center justify-between border-b-2 border-black pb-2.5'>
											<div className='flex items-center gap-2'>
												<span className='w-6 h-6 rounded-lg bg-yellow-300 border-2 border-black font-black text-xs flex items-center justify-center'>
													{idx + 1}
												</span>
												<span className='font-black text-sm text-black'>{s.nama_lengkap}</span>
												<span className='text-[10px] font-mono text-gray-500 hidden sm:inline'>
													({s.nis || s.nisn || '-'})
												</span>
											</div>
											<button
												onClick={() => addEkskulRow(s.siswa_id)}
												disabled={isWriteLocked}
												className='px-2.5 py-1 bg-yellow-200 hover:bg-yellow-300 text-black border border-black rounded-lg text-xs font-black flex items-center gap-1 shadow-[1px_1px_0px_0px_#000] disabled:opacity-50 disabled:cursor-not-allowed'>
												<Plus className='w-3 h-3' />
												<span>Tambah Kegiatan</span>
											</button>
										</div>

										{list.length === 0 ? (
											<p className='text-xs text-gray-400 italic py-1'>
												Belum ada kegiatan ekstrakurikuler. Klik tombol &quot;+ Tambah Kegiatan&quot;.
											</p>
										) : (
											<div className='space-y-2'>
												{list.map((item, eIdx) => {
													const isKka = Boolean(item.is_kka_auto || isKkaEkskul(item.nama_ekskul));
													const isMapel = item.is_mapel_ekskul || item.is_auto_synced || isKka || isEkskulMapel(item.nama_ekskul);
													const isGraded = item.is_graded_by_guru || (item.nilai_angka !== undefined && item.nilai_angka !== null && item.nilai_angka !== '');
													const isRowLocked = isMapel || isWriteLocked;

													return (
														<div
															key={eIdx}
															className={`grid grid-cols-12 gap-2.5 items-center text-xs p-2.5 rounded-xl border-2 transition-all ${
																isMapel
																	? isGraded
																		? 'bg-purple-50/60 border-purple-300'
																		: 'bg-amber-50/50 border-amber-300'
																	: 'bg-gray-50 border-black/20 hover:border-black'
															}`}>
															{/* Kolom 1: Nama Ekstrakurikuler */}
															<div className='col-span-12 sm:col-span-4 space-y-1'>
																<div className='relative'>
																	<input
																		type='text'
																		list={isRowLocked ? undefined : 'ekskul-options'}
																		disabled={isRowLocked}
																		placeholder='Pilih kegiatan ekstrakurikuler...'
																		value={item.nama_ekskul}
																		onChange={(e) => updateEkskulField(s.siswa_id, eIdx, 'nama_ekskul', e.target.value)}
																		className={`w-full px-2.5 py-1.5 border-2 rounded-xl font-bold focus:outline-none transition-all ${
																			isRowLocked
																				? 'bg-purple-100/70 border-purple-400 text-purple-950 cursor-not-allowed shadow-xs'
																				: 'bg-white border-black focus:bg-yellow-50'
																		}`}
																	/>
																</div>
																<div className='flex flex-wrap items-center gap-1.5'>
																	{isMapel ? (
																		<>
																			{isGraded ? (
																				<span className='inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 bg-emerald-100 text-emerald-900 border border-emerald-400 rounded-md shadow-[1px_1px_0px_#000]'>
																					<CheckCircle2 className='w-3 h-3 text-emerald-700' />
																					<span>{isKka ? 'Otomatis dari Informatika' : 'Sudah Dinilai Guru Mapel'}</span>
																					<span className='font-mono font-black'>({item.nilai_angka})</span>
																				</span>
																			) : (
																				<span className='inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-400 rounded-md shadow-[1px_1px_0px_#000]'>
																					<AlertCircle className='w-3 h-3 text-amber-700' />
																					<span>{isKka ? '⏳ Menunggu Nilai Informatika' : '⏳ Belum Dinilai Guru Mapel'}</span>
																				</span>
																			)}
																			<span className='text-[9px] font-bold text-gray-500 flex items-center gap-0.5'>
																				<Lock className='w-2.5 h-2.5 text-gray-400' /> Khusus Pantauan
																			</span>
																		</>
																	) : (
																		<span className='text-[9px] font-bold text-gray-500 flex items-center gap-1'>
																			<span className='w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block'></span>
																			<span>Dinilai oleh Wali Kelas</span>
																		</span>
																	)}
																</div>
															</div>

															{/* Kolom 2: Predikat (Nilai) */}
															<div className='col-span-5 sm:col-span-2 space-y-1'>
																<div className='relative'>
																	<select
																		value={item.predikat || ''}
																		disabled={isRowLocked}
																		onChange={(e) => updateEkskulField(s.siswa_id, eIdx, 'predikat', e.target.value)}
																		title={isMapel ? 'Nilai predikat terhubung langsung dari Guru Mapel (hanya pantauan)' : isWriteLocked ? 'Rombel dikunci' : 'Pilih Predikat'}
																		className={`w-full px-2.5 py-1.5 border-2 rounded-xl font-bold focus:outline-none transition-all ${
																			isRowLocked
																				? 'bg-purple-50/70 border-purple-300 text-purple-950 cursor-not-allowed font-black'
																				: 'bg-white border-black focus:bg-yellow-50 cursor-pointer'
																		}`}>
																		<option value=''>- Belum Dinilai -</option>
																		<option value='Sangat Baik'>Sangat Baik</option>
																		<option value='Baik'>Baik</option>
																		<option value='Cukup'>Cukup</option>
																		<option value='Kurang'>Kurang</option>
																	</select>
																	{isRowLocked && (
																		<Lock className='w-3 h-3 absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none' />
																	)}
																</div>
																<span className='text-[9px] font-bold text-gray-400 flex items-center gap-0.5'>
																	{isRowLocked && <Lock className='w-2.5 h-2.5' />} Predikat
																</span>
															</div>

															{/* Kolom 3: Keterangan (Deskripsi) */}
															<div className='col-span-6 sm:col-span-5 space-y-1'>
																<div className='relative'>
																	<input
																		type='text'
																		readOnly={isRowLocked}
																		disabled={isRowLocked}
																		placeholder={
																			isMapel
																				? isGraded
																					? '(Catatan capaian dari Guru Mapel)'
																					: '(Menunggu input nilai dari Guru Mapel di Nilai Kuantitatif)'
																				: 'Keterangan capaian kegiatan...'
																		}
																		value={item.keterangan || ''}
																		onChange={(e) => updateEkskulField(s.siswa_id, eIdx, 'keterangan', e.target.value)}
																		title={isMapel ? 'Deskripsi capaian disinkronkan dari Guru Mapel' : isWriteLocked ? 'Rombel dikunci' : 'Keterangan capaian kegiatan'}
																		className={`w-full px-2.5 py-1.5 border-2 rounded-xl font-medium focus:outline-none transition-all ${
																			isRowLocked
																				? 'bg-purple-50/70 border-purple-300 text-purple-950 cursor-not-allowed placeholder-gray-400'
																				: 'bg-white border-black focus:bg-yellow-50'
																		}`}
																	/>
																	{isRowLocked && (
																		<Lock className='w-3 h-3 absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none' />
																	)}
																</div>
																<span className='text-[9px] font-bold text-gray-400 flex items-center gap-0.5'>
																	{isRowLocked && <Lock className='w-2.5 h-2.5' />} Deskripsi Capaian
																</span>
															</div>

															{/* Kolom 4: Aksi Hapus */}
															<div className='col-span-1 text-center'>
																<button
																	type='button'
																	onClick={() => removeEkskulRow(s.siswa_id, eIdx)}
																	disabled={isRowLocked}
																	title={isMapel ? 'Mapel ekstrakurikuler wajib tidak dapat dihapus' : isWriteLocked ? 'Rombel dikunci' : 'Hapus Baris'}
																	className={`p-1.5 border rounded-lg transition-all ${
																		isRowLocked
																			? 'bg-gray-100 text-gray-300 border-gray-200 cursor-not-allowed'
																			: 'bg-rose-100 hover:bg-rose-200 text-rose-900 border-black shadow-[1px_1px_0px_#000] cursor-pointer'
																	}`}>
																	<Trash2 className='w-3.5 h-3.5' />
																</button>
															</div>
														</div>
													);
												})}
											</div>
										)}
									</div>
								);
							})}
						</div>
					)}
				</>
			)}

			{/* Datalist pilihan preset ekstrakurikuler terfilter jenjang */}
			<datalist id='ekskul-options'>
				{availablePresets.map((p, pIdx) => (
					<option key={pIdx} value={p.nama_ekskul}>
						{p.kategori ? `[${p.kategori}] ` : ''}{p.keterangan}
					</option>
				))}
			</datalist>
		</div>
	);
}
