import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { extractTingkat, cleanTpDeskripsi, checkClassLock } from '@/utils/erapor';
import {
	EDIT_PRIVILEGED_ROLES,
	getERaporAuth,
	PRIVILEGED_ROLES,
	requireERaporRole,
	requireERaporWriteAccess,
} from '@/lib/eraporAuth';
import {
	computeNextTpCode,
	fetchPeriodKbmAndJadwal,
	fetchScopedRaporTp,
	isMissingColumnError,
	syncKualitatifAfterTpChange,
} from '@/lib/eraporServerUtils';

async function checkTeacherMapelTingkat(supabase, { userId, mapelId, tingkatNum, tahunAjar = '', semester = null }) {
	const { kbmRows, jadwalRows } = await fetchPeriodKbmAndJadwal(supabase, {
		tahunAjar,
		semester,
		userId,
		selectFields: 'kelas, mapel, tahun_ajar, semester',
	});
	const normalizeName = (v) => String(v || '').trim().toLowerCase();
	const myCombined = [...kbmRows, ...jadwalRows];
	const assignedPairs = new Set();
	const myMapelNames = new Set();
	const myTingkats = new Set();

	myCombined.forEach((r) => {
		const mName = normalizeName(r.mapel);
		const t = extractTingkat(r.kelas);
		if (mName) myMapelNames.add(mName);
		if (t) myTingkats.add(t);
		if (mName && t) assignedPairs.add(`${mName}::${t}`);
	});

	if (mapelId) {
		const { data: mapelData } = await supabase.from('mapel').select('id, mapel, nama_resmi').eq('id', mapelId).maybeSingle();
		const candidates = [normalizeName(mapelData?.mapel), normalizeName(mapelData?.nama_resmi)].filter(Boolean);
		const hasMapel = mapelData && candidates.some((nm) => myMapelNames.has(nm));
		if (!hasMapel) {
			return { ok: false, error: `Akses Ditolak: Anda tidak mengajar mata pelajaran ${mapelData?.mapel || ''}.` };
		}
		if (tingkatNum) {
			const hasExactPair = candidates.some((nm) => assignedPairs.has(`${nm}::${tingkatNum}`));
			if (!hasExactPair) {
				return {
					ok: false,
					error: `Akses Ditolak: Anda tidak memiliki penugasan mengajar ${mapelData?.mapel || 'mata pelajaran ini'} di Kelas ${tingkatNum}.`,
				};
			}
		}
	} else if (tingkatNum && !myTingkats.has(tingkatNum)) {
		return { ok: false, error: `Akses Ditolak: Anda tidak memiliki penugasan mengajar di Kelas ${tingkatNum}.` };
	}

	return { ok: true, myMapelNames: [...myMapelNames], myTingkats: [...myTingkats] };
}

async function fetchTpRowSafe(supabase, id) {
	let { data, error } = await supabase
		.from('rapor_tp')
		.select('id, id_user, mapel_id, tingkat, deskripsi, kode_tp')
		.eq('id', id)
		.maybeSingle();

	if (error && isMissingColumnError(error, 'id_user')) {
		const fallback = await supabase
			.from('rapor_tp')
			.select('id, mapel_id, tingkat, deskripsi, kode_tp')
			.eq('id', id)
			.maybeSingle();
		data = fallback.data;
		error = fallback.error;
		return { data, error, missingIdUser: true };
	}

	return { data, error, missingIdUser: false };
}

async function verifyTpOwnership(supabase, { id, userId, actionLabel }) {
	const { data: existingTp, error: existingTpErr, missingIdUser } = await fetchTpRowSafe(supabase, id);

	if (missingIdUser) {
		return {
			ok: false,
			response: NextResponse.json(
				{ error: 'Kolom kepemilikan TP (id_user) belum tersedia di database.' },
				{ status: 500 }
			),
		};
	}
	if (existingTpErr) throw existingTpErr;

	if (!existingTp || existingTp.id_user !== userId) {
		return {
			ok: false,
			response: NextResponse.json(
				{ error: `Akses Ditolak: Anda hanya dapat ${actionLabel} TP yang Anda buat sendiri.` },
				{ status: 403 }
			),
		};
	}

	return { ok: true, existingTp };
}

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const mapelId = searchParams.get('mapel_id');
		const tingkat = searchParams.get('tingkat');
		const tahunAjarParam = searchParams.get('tahun_ajaran') || searchParams.get('tahun_ajar') || '';
		const semesterParam = searchParams.get('semester') ? parseInt(searchParams.get('semester'), 10) : null;

		let allowedPairs = null;
		let myMapelIds = null;
		let myTingkats = null;
		let ownerUserId = null;

		if (!PRIVILEGED_ROLES.has(auth.role)) {
			ownerUserId = auth.userId;
			const { kbmRows, jadwalRows } = await fetchPeriodKbmAndJadwal(supabase, {
				tahunAjar: tahunAjarParam,
				semester: semesterParam,
				userId: auth.userId,
				selectFields: 'kelas, mapel, tahun_ajar, semester',
			});
			const myCombined = [...kbmRows, ...jadwalRows];
			const myMapelNames = [...new Set(myCombined.map((r) => r.mapel).filter(Boolean))];
			myTingkats = [...new Set(myCombined.map((r) => extractTingkat(r.kelas)).filter(Boolean))];

			if (myMapelNames.length > 0 && myTingkats.length > 0) {
				const { data: allMapels } = await supabase.from('mapel').select('id, mapel, nama_resmi');
				const nameToIds = new Map();
				(allMapels || []).forEach((m) => {
					[m.mapel, m.nama_resmi].filter(Boolean).forEach((nm) => {
						if (!nameToIds.has(nm)) nameToIds.set(nm, []);
						nameToIds.get(nm).push(m.id);
					});
				});

				allowedPairs = new Set();
				myCombined.forEach((row) => {
					const t = extractTingkat(row.kelas);
					const ids = nameToIds.get(row.mapel) || [];
					if (t) {
						ids.forEach((mid) => allowedPairs.add(`${mid}::${t}`));
					}
				});

				myMapelIds = [...new Set(myMapelNames.flatMap((nm) => nameToIds.get(nm) || []))];
				if (myMapelIds.length === 0) return NextResponse.json([]);
				if (mapelId && mapelId !== 'all' && !myMapelIds.includes(mapelId)) {
					return NextResponse.json([]);
				}
			} else {
				return NextResponse.json([]);
			}
		}

		let { data, error } = await fetchScopedRaporTp(supabase, {
			selectCols: '*, mapel:mapel_id(id, mapel, nama_resmi)',
			mapelId,
			mapelIds: myMapelIds,
			tingkat,
			tingkats: myTingkats,
			ownerUserId,
			orderBy: [
				{ col: 'tingkat', ascending: true },
				{ col: 'created_at', ascending: true },
			],
		});

		if (error) throw error;

		if (allowedPairs && Array.isArray(data)) {
			data = data.filter((item) => allowedPairs.has(`${item.mapel_id}::${item.tingkat}`));
		}

		if (Array.isArray(data) && data.length > 0) {
			const userIds = [...new Set(data.map((d) => d.id_user).filter(Boolean))];
			let userMap = {};
			if (userIds.length > 0) {
				const { data: usersData } = await supabase
					.from('users')
					.select('id_user, nama_lengkap, username')
					.in('id_user', userIds);
				userMap = Object.fromEntries((usersData || []).map((u) => [u.id_user, u]));
			}

			data = data.map((item) => ({
				...item,
				pembuat: item.id_user ? userMap[item.id_user] || null : null,
			}));
		}

		return NextResponse.json(data || []);
	} catch (error) {
		console.error('Error GET rapor_tp:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const lockInfo = await checkClassLock(supabase, {});
		if (lockInfo.isGlobal && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: `Akses Ditolak: E-Rapor sedang dikunci terpusat (${lockInfo.lockedByName}). TP tidak dapat ditambah.` },
				{ status: 403 }
			);
		}

		const body = await request.json();
		const { mapel_id, tingkat, deskripsi, kode_tp, list_tp, tahun_ajaran, tahun_ajar, semester } = body;

		if (!mapel_id) {
			return NextResponse.json({ error: 'Mata pelajaran wajib dipilih' }, { status: 400 });
		}

		const tingkatNum = parseInt(tingkat, 10) || 7;
		if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			const check = await checkTeacherMapelTingkat(supabase, {
				userId: auth.userId,
				mapelId: mapel_id,
				tingkatNum,
				tahunAjar: tahun_ajaran || tahun_ajar || '',
				semester: semester ? parseInt(semester, 10) : null,
			});
			if (!check.ok) {
				return NextResponse.json({ error: check.error }, { status: 403 });
			}
		}

		if (Array.isArray(list_tp) && list_tp.length > 0) {
			const normalizedBulk = list_tp
				.map((t) => ({
					cleanD: cleanTpDeskripsi(t?.deskripsi),
					kode_tp: t?.kode_tp?.trim() || '-',
				}))
				.filter((r) => r.cleanD);

			if (normalizedBulk.length === 0) {
				return NextResponse.json({ error: 'Data TP tidak valid' }, { status: 400 });
			}

			const tooLongIdx = normalizedBulk.findIndex((r) => r.cleanD.length > 100);
			if (tooLongIdx !== -1) {
				return NextResponse.json(
					{
						error: `Deskripsi TP ke-${tooLongIdx + 1} melebihi 100 karakter (${normalizedBulk[tooLongIdx].cleanD.length} karakter). Harap persingkat agar rapi di lembar rapor.`,
					},
					{ status: 400 }
				);
			}

			const rows = normalizedBulk.map((item) => ({
				mapel_id,
				tingkat: tingkatNum,
				deskripsi: item.cleanD,
				kode_tp: item.kode_tp,
				id_user: auth.userId,
			}));

			let { data, error } = await supabase.from('rapor_tp').insert(rows).select();
			if (error && isMissingColumnError(error, 'id_user')) {
				const fallbackRows = rows.map(({ id_user: _, ...rest }) => rest);
				const res = await supabase.from('rapor_tp').insert(fallbackRows).select();
				data = res.data;
				error = res.error;
			}

			if (error) throw error;
			return NextResponse.json({ success: true, data });
		}

		const cleanDesc = cleanTpDeskripsi(deskripsi);
		if (!cleanDesc) {
			return NextResponse.json({ error: 'Deskripsi TP wajib diisi' }, { status: 400 });
		}

		if (cleanDesc.length > 100) {
			return NextResponse.json(
				{ error: 'Deskripsi Tujuan Pembelajaran maksimal 100 karakter agar rapi di lembar rapor' },
				{ status: 400 }
			);
		}

		let finalKodeTp = kode_tp?.trim();
		if (!finalKodeTp || finalKodeTp === '-') {
			const { data: existingTps, error: existingTpErr } = await fetchScopedRaporTp(supabase, {
				selectCols: 'kode_tp, id_user',
				fallbackSelectCols: 'kode_tp',
				mapelId: mapel_id,
				tingkat: tingkatNum,
				ownerUserId: !EDIT_PRIVILEGED_ROLES.has(auth.role) ? auth.userId : null,
			});
			if (existingTpErr) throw existingTpErr;
			finalKodeTp = computeNextTpCode(existingTps || []);
		}

		const insertPayload = {
			mapel_id,
			tingkat: tingkatNum,
			deskripsi: cleanDesc,
			kode_tp: finalKodeTp,
			id_user: auth.userId,
		};

		let { data, error } = await supabase
			.from('rapor_tp')
			.insert(insertPayload)
			.select()
			.single();

		if (error && isMissingColumnError(error, 'id_user')) {
			const { id_user: _, ...fallbackPayload } = insertPayload;
			const res = await supabase.from('rapor_tp').insert(fallbackPayload).select().single();
			data = res.data;
			error = res.error;
		}

		if (error) throw error;
		return NextResponse.json({ success: true, data });
	} catch (error) {
		console.error('Error POST rapor_tp:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function PUT(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const lockInfo = await checkClassLock(supabase, {});
		if (lockInfo.isGlobal && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: `Akses Ditolak: E-Rapor sedang dikunci terpusat (${lockInfo.lockedByName}). TP tidak dapat diubah.` },
				{ status: 403 }
			);
		}

		const body = await request.json();
		const { id, mapel_id, tingkat, deskripsi, kode_tp, tahun_ajaran, tahun_ajar, semester } = body;

		const cleanDesc = cleanTpDeskripsi(deskripsi);
		if (!id || !cleanDesc) {
			return NextResponse.json({ error: 'ID dan deskripsi wajib diisi' }, { status: 400 });
		}

		if (cleanDesc.length > 100) {
			return NextResponse.json(
				{ error: 'Deskripsi Tujuan Pembelajaran maksimal 100 karakter agar rapi di lembar rapor' },
				{ status: 400 }
			);
		}

		let existingTp = null;
		if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			const ownership = await verifyTpOwnership(supabase, {
				id,
				userId: auth.userId,
				actionLabel: 'mengubah',
			});
			if (!ownership.ok) return ownership.response;
			existingTp = ownership.existingTp;

			const checkTarget = await checkTeacherMapelTingkat(supabase, {
				userId: auth.userId,
				mapelId: mapel_id || existingTp.mapel_id || null,
				tingkatNum: tingkat ? parseInt(tingkat, 10) : existingTp.tingkat || null,
				tahunAjar: tahun_ajaran || tahun_ajar || null,
				semester: semester || null,
			});
			if (!checkTarget.ok) {
				return NextResponse.json({ error: checkTarget.error }, { status: 403 });
			}
		} else {
			const { data: fetchedTp, error: fetchedTpErr } = await fetchTpRowSafe(supabase, id);
			if (fetchedTpErr) throw fetchedTpErr;
			existingTp = fetchedTp;
		}

		const targetMapelId = existingTp?.mapel_id || mapel_id;
		const targetTingkat = existingTp?.tingkat || (tingkat ? parseInt(tingkat, 10) : null);
		const targetOwnerId = existingTp?.id_user || null;
		const shouldSyncKualitatif = Boolean(
			existingTp &&
				(cleanDesc !== String(existingTp.deskripsi || '').trim() ||
					(mapel_id && mapel_id !== existingTp.mapel_id) ||
					(tingkat && parseInt(tingkat, 10) !== existingTp.tingkat))
		);

		let oldTpList = [];
		if (shouldSyncKualitatif && targetMapelId && targetTingkat) {
			const { data: fetchedOld } = await fetchScopedRaporTp(supabase, {
				selectCols: 'id, kode_tp, deskripsi, tingkat, id_user',
				fallbackSelectCols: 'id, kode_tp, deskripsi, tingkat',
				mapelId: targetMapelId,
				tingkat: targetTingkat,
				ownerUserId: targetOwnerId,
				orderBy: [{ col: 'created_at', ascending: true }],
			});
			oldTpList = fetchedOld || [];
		}

		const updatePayload = {
			deskripsi: cleanDesc,
			updated_at: new Date().toISOString(),
		};

		if (mapel_id) updatePayload.mapel_id = mapel_id;
		if (tingkat) updatePayload.tingkat = parseInt(tingkat, 10);
		if (kode_tp !== undefined) updatePayload.kode_tp = kode_tp.trim();

		const { data, error } = await supabase
			.from('rapor_tp')
			.update(updatePayload)
			.eq('id', id)
			.select()
			.single();

		if (error) throw error;

		let syncSummary = { updatedCount: 0, skippedManualCount: 0, skippedLockedCount: 0 };
		if (shouldSyncKualitatif && targetMapelId && targetTingkat) {
			const newTpList = oldTpList
				.map((tp) =>
					String(tp.id) === String(id)
						? { ...tp, ...data, deskripsi: data?.deskripsi ?? cleanDesc }
						: tp
				)
				.filter(
					(tp) =>
						String(tp.mapel_id || targetMapelId) === String(targetMapelId) &&
						Number(tp.tingkat || targetTingkat) === Number(targetTingkat)
				);

			syncSummary = await syncKualitatifAfterTpChange(supabase, {
				affectedTpId: id,
				mapelId: targetMapelId,
				tingkat: targetTingkat,
				ownerUserId: targetOwnerId,
				oldTpList,
				newTpList,
				bypassClassLock: EDIT_PRIVILEGED_ROLES.has(auth.role),
				checkClassLockFn: checkClassLock,
			});
		}

		return NextResponse.json({ success: true, data, sync_summary: syncSummary });
	} catch (error) {
		console.error('Error PUT rapor_tp:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function DELETE(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporWriteAccess(auth);
		if (authError) return authError;

		const lockInfo = await checkClassLock(supabase, {});
		if (lockInfo.isGlobal && !EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			return NextResponse.json(
				{ error: `Akses Ditolak: E-Rapor sedang dikunci terpusat (${lockInfo.lockedByName}). TP tidak dapat dihapus.` },
				{ status: 403 }
			);
		}

		const { searchParams } = new URL(request.url);
		const id = searchParams.get('id');

		if (!id) {
			return NextResponse.json({ error: 'ID wajib disertakan' }, { status: 400 });
		}

		let existingTp = null;
		if (!EDIT_PRIVILEGED_ROLES.has(auth.role)) {
			const ownership = await verifyTpOwnership(supabase, {
				id,
				userId: auth.userId,
				actionLabel: 'menghapus',
			});
			if (!ownership.ok) return ownership.response;
			existingTp = ownership.existingTp;
		} else {
			const { data: fetchedTp, error: fetchedTpErr } = await fetchTpRowSafe(supabase, id);
			if (fetchedTpErr) throw fetchedTpErr;
			existingTp = fetchedTp;
		}

		let preFetchedAffectedRows = [];
		let oldTpList = [];
		if (existingTp?.mapel_id && existingTp?.tingkat) {
			const { data: affectedData, error: affectedErr } = await supabase
				.from('rapor_nilai_tp')
				.select('siswa_id, tp_id, semester, tahun_ajaran, nilai')
				.eq('tp_id', id);
			if (affectedErr) throw affectedErr;
			preFetchedAffectedRows = affectedData || [];

			if (preFetchedAffectedRows.length > 0) {
				const { data: fetchedOld } = await fetchScopedRaporTp(supabase, {
					selectCols: 'id, kode_tp, deskripsi, tingkat, id_user',
					fallbackSelectCols: 'id, kode_tp, deskripsi, tingkat',
					mapelId: existingTp.mapel_id,
					tingkat: existingTp.tingkat,
					ownerUserId: existingTp.id_user || null,
					orderBy: [{ col: 'created_at', ascending: true }],
				});
				oldTpList = fetchedOld || [];
			}
		}

		const { error } = await supabase.from('rapor_tp').delete().eq('id', id);
		if (error) throw error;

		let syncSummary = { updatedCount: 0, skippedManualCount: 0, skippedLockedCount: 0 };
		if (existingTp?.mapel_id && existingTp?.tingkat && preFetchedAffectedRows.length > 0) {
			const newTpList = oldTpList.filter((tp) => String(tp.id) !== String(id));
			syncSummary = await syncKualitatifAfterTpChange(supabase, {
				affectedTpId: id,
				mapelId: existingTp.mapel_id,
				tingkat: existingTp.tingkat,
				ownerUserId: existingTp.id_user || null,
				oldTpList,
				newTpList,
				preFetchedAffectedRows,
				isDelete: true,
				bypassClassLock: EDIT_PRIVILEGED_ROLES.has(auth.role),
				checkClassLockFn: checkClassLock,
			});
		}

		return NextResponse.json({ success: true, sync_summary: syncSummary });
	} catch (error) {
		console.error('Error DELETE rapor_tp:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
