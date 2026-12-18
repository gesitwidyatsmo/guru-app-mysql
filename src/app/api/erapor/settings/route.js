import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { EDIT_PRIVILEGED_ROLES, getERaporAuth, requireERaporRole } from '@/lib/eraporAuth';
import { clearSchoolBrandingCache, getCachedProfilSekolah } from '@/lib/schoolBranding';
import {
	makeTitimangsaKey,
	matchesExpectedTitimangsaYear,
	normalizeTitimangsaEntry,
	normalizeTitimangsaSemester,
	resolveTitimangsaForPeriod,
	sortTitimangsaList,
} from '@/lib/raporTitimangsaUtils';

const SETTINGS_CRUD_ROLES = new Set([...EDIT_PRIVILEGED_ROLES, 'Kepala Sekolah']);

async function syncSettingsToRaporPengaturan(supabase, payload, isLockedChangedOnly = false) {
	try {
		const { data: existing } = await supabase.from('rapor_pengaturan').select('id').limit(1).maybeSingle();
		if (existing) {
			const updateBody = isLockedChangedOnly
				? {
						is_locked_global: payload.is_locked_global,
						locked_at_global: payload.locked_at_global,
						locked_by_global: payload.locked_by_global,
						updated_at: payload.updated_at,
				  }
				: {
						tempat_rapor: payload.tempat_rapor,
						tanggal_rapor: payload.tanggal_rapor_ganjil,
						tanggal_rapor_ganjil: payload.tanggal_rapor_ganjil,
						tanggal_rapor_genap: payload.tanggal_rapor_genap,
						alamat_sekolah: payload.alamat_sekolah,
						nama_kepsek: payload.nama_kepsek,
						nip_kepsek: payload.nip_kepsek,
						is_locked_global: payload.is_locked_global,
						locked_at_global: payload.locked_at_global,
						locked_by_global: payload.locked_by_global,
						updated_at: payload.updated_at,
				  };
			await supabase.from('rapor_pengaturan').update(updateBody).eq('id', existing.id);
		} else {
			await supabase.from('rapor_pengaturan').insert([
				{
					tempat_rapor: payload.tempat_rapor,
					tanggal_rapor: payload.tanggal_rapor_ganjil,
					tanggal_rapor_ganjil: payload.tanggal_rapor_ganjil,
					tanggal_rapor_genap: payload.tanggal_rapor_genap,
					alamat_sekolah: payload.alamat_sekolah,
					nama_kepsek: payload.nama_kepsek,
					nip_kepsek: payload.nip_kepsek,
					is_locked_global: payload.is_locked_global,
					locked_at_global: payload.locked_at_global,
					locked_by_global: payload.locked_by_global,
				},
			]);
		}
	} catch (err) {
		console.warn('Note: Update table rapor_pengaturan:', err.message);
	}
}

export const dynamic = 'force-dynamic';

export async function GET(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const queryTahunAjaran = searchParams.get('tahun_ajaran') || '';
		const querySemester = searchParams.get('semester') ? parseInt(searchParams.get('semester'), 10) : null;

		const [resRapor, profil, resSetting, resTahunAjar] = await Promise.all([
			supabase.from('rapor_pengaturan').select('*').limit(1).maybeSingle(),
			getCachedProfilSekolah(supabase),
			supabase.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle(),
			supabase.from('tahun_ajar').select('id, nama, semester, is_aktif, tanggal_selesai').order('nama', { ascending: false }),
		]);

		const setRapor = resRapor?.data || {};
		const extra = resSetting?.data?.value || {};
		const periodeMap = extra?.periode_map && typeof extra.periode_map === 'object' ? extra.periode_map : {};
		const periodeList = sortTitimangsaList(periodeMap);

		const taRows = Array.isArray(resTahunAjar?.data) ? resTahunAjar.data : [];
		const activeTaRow = taRows.find((t) => t.is_aktif) || null;
		const effectiveTa = queryTahunAjaran || activeTaRow?.nama || '';
		const effectiveSem = querySemester || activeTaRow?.semester || 1;
		const matchedTaRow =
			taRows.find((t) => t.nama === effectiveTa && Number(t.semester) === Number(effectiveSem)) || activeTaRow;

		const baseTempat = setRapor?.tempat_rapor || extra.tempat_rapor || 'Kuala Gading';
		const baseGanjil =
			extra.tanggal_rapor_ganjil !== undefined
				? extra.tanggal_rapor_ganjil
				: setRapor?.tanggal_rapor_ganjil ?? setRapor?.tanggal_rapor ?? '';
		const baseGenap =
			extra.tanggal_rapor_genap !== undefined
				? extra.tanggal_rapor_genap
				: setRapor?.tanggal_rapor_genap ?? '';

		const resolvedPeriod = effectiveTa
			? resolveTitimangsaForPeriod({
					tahunAjaran: effectiveTa,
					semester: effectiveSem,
					periodeMap,
					setRapor,
					extraSet: extra,
					profil,
					taRow: matchedTaRow,
			  })
			: null;

		const tahunAjarOptions = [...new Set(taRows.map((t) => t.nama).filter(Boolean))];

		const defaultNamaKepsek = setRapor?.nama_kepsek || extra?.nama_kepsek || profil.nama_kepsek || '';
		const defaultNipKepsek = setRapor?.nip_kepsek || extra?.nip_kepsek || profil.nip_kepsek || '-';

		const result = {
			tempat_rapor: resolvedPeriod?.tempatRapor || baseTempat,
			default_tempat_rapor: baseTempat,
			tanggal_rapor_ganjil:
				effectiveTa && Number(effectiveSem) === 1 && resolvedPeriod?.isTitimangsaOfficial
					? resolvedPeriod.tanggalRapor
					: baseGanjil,
			tanggal_rapor_genap:
				effectiveTa && Number(effectiveSem) === 2 && resolvedPeriod?.isTitimangsaOfficial
					? resolvedPeriod.tanggalRapor
					: baseGenap,
			alamat_sekolah:
				profil.alamat ||
				setRapor?.alamat_sekolah ||
				extra?.alamat_sekolah ||
				'Sekretariat Jl. Perintis Desa Kuala Gading, Batang Cenaku, Indragiri Hulu, Riau Kode Pos 29355',
			nama_sekolah: profil.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH',
			nama_kepsek: resolvedPeriod?.namaKepsek || defaultNamaKepsek,
			nip_kepsek: resolvedPeriod?.nipKepsek || defaultNipKepsek,
			default_nama_kepsek: defaultNamaKepsek,
			default_nip_kepsek: defaultNipKepsek,
			is_locked_global: Boolean(setRapor?.is_locked_global ?? extra.is_locked_global),
			locked_at_global: setRapor?.locked_at_global || extra.locked_at_global || null,
			locked_by_global: setRapor?.locked_by_global || extra.locked_by_global || null,
			periode_map: periodeMap,
			periode_list: periodeList,
			tahun_ajar_options: tahunAjarOptions,
		};

		return NextResponse.json(result);
	} catch (error) {
		console.error('Error GET erapor settings:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function POST(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth, SETTINGS_CRUD_ROLES);
		if (authError) return authError;
		const { userId, role, userName } = auth;
		const isKepsekOnly = role === 'Kepala Sekolah';

		const body = await request.json();

		// Tolak bila Kepala Sekolah mencoba mengubah Global Master Lock secara langsung
		if (isKepsekOnly && body.toggle_lock_only) {
			return NextResponse.json(
				{ error: 'Akses Ditolak: Kunci Global E-Rapor hanya dapat dikendalikan oleh Waka Kurikulum / Admin.' },
				{ status: 403 }
			);
		}

		// Ambil state existing agar periode_map & lock global aman
		const [resExistingRapor, resExistingApp] = await Promise.all([
			supabase.from('rapor_pengaturan').select('*').limit(1).maybeSingle(),
			supabase.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle(),
		]);

		const existingRapor = resExistingRapor?.data || {};
		const existingExtra =
			resExistingApp?.data?.value && typeof resExistingApp.data.value === 'object' ? resExistingApp.data.value : {};
		const existingPeriodeMap =
			existingExtra.periode_map && typeof existingExtra.periode_map === 'object' ? { ...existingExtra.periode_map } : {};
		const existingIsLockedGlobal = Boolean(existingRapor.is_locked_global ?? existingExtra.is_locked_global);

		// Mode A: Pengaturan Terpadu / Create-Update Titimangsa Per Tahun Ajaran & Semester
		if (body.titimangsa_periode && typeof body.titimangsa_periode === 'object') {
			const rawPeriode = body.titimangsa_periode;
			const hasPeriodDate = Boolean(String(rawPeriode.tanggal_rapor || '').trim());
			const updateDefaultPejabat = body.update_default_pejabat !== false;

			let savedEntry = null;
			if (hasPeriodDate) {
				const rawEntry = normalizeTitimangsaEntry(rawPeriode, userName || role);
				if (!rawEntry) {
					return NextResponse.json(
						{ error: 'Tahun Ajaran dan Semester tidak valid.' },
						{ status: 400 }
					);
				}
				savedEntry = {
					...rawEntry,
					tempat_rapor:
						rawEntry.tempat_rapor ||
						String(body.tempat_rapor || '').trim() ||
						existingRapor.tempat_rapor ||
						existingExtra.tempat_rapor ||
						'Kuala Gading',
					// Bila update_default_pejabat aktif, kosongkan override per periode agar selalu ikut Kepsek utama;
					// jika tidak, simpan nama/NIP khusus periode tersebut.
					nama_kepsek: updateDefaultPejabat ? '' : rawEntry.nama_kepsek,
					nip_kepsek: updateDefaultPejabat ? '' : rawEntry.nip_kepsek,
				};
				existingPeriodeMap[savedEntry.key] = savedEntry;
			} else if (!updateDefaultPejabat) {
				return NextResponse.json(
					{ error: 'Tanggal Pembagian Rapor wajib diisi untuk periode yang dipilih.' },
					{ status: 400 }
				);
			}

			const nextTempat =
				(updateDefaultPejabat && (rawPeriode.tempat_rapor || body.tempat_rapor)?.trim()) ||
				existingRapor.tempat_rapor ||
				existingExtra.tempat_rapor ||
				'Kuala Gading';
			const nextAlamat =
				(updateDefaultPejabat && body.alamat_sekolah !== undefined ? String(body.alamat_sekolah).trim() : '') ||
				existingRapor.alamat_sekolah ||
				existingExtra.alamat_sekolah ||
				'';
			const nextKepsek =
				updateDefaultPejabat && rawPeriode.nama_kepsek !== undefined
					? String(rawPeriode.nama_kepsek).trim()
					: updateDefaultPejabat && body.nama_kepsek !== undefined
					? String(body.nama_kepsek).trim()
					: existingRapor.nama_kepsek || existingExtra.nama_kepsek || '';
			const nextNip =
				updateDefaultPejabat && rawPeriode.nip_kepsek !== undefined
					? String(rawPeriode.nip_kepsek).trim() || '-'
					: updateDefaultPejabat && body.nip_kepsek !== undefined
					? String(body.nip_kepsek).trim() || '-'
					: existingRapor.nip_kepsek || existingExtra.nip_kepsek || '-';

			let nextGanjil =
				existingExtra.tanggal_rapor_ganjil !== undefined
					? existingExtra.tanggal_rapor_ganjil
					: existingRapor.tanggal_rapor_ganjil || '';
			let nextGenap =
				existingExtra.tanggal_rapor_genap !== undefined
					? existingExtra.tanggal_rapor_genap
					: existingRapor.tanggal_rapor_genap || '';

			if (savedEntry && (body.sync_as_default || matchesExpectedTitimangsaYear(savedEntry.tanggal_rapor, savedEntry.tahun_ajaran, savedEntry.semester))) {
				if (savedEntry.semester === 2) {
					nextGenap = savedEntry.tanggal_rapor;
				} else {
					nextGanjil = savedEntry.tanggal_rapor;
				}
			}

			const unifiedPayload = {
				...existingExtra,
				tempat_rapor: nextTempat,
				tanggal_rapor_ganjil: nextGanjil,
				tanggal_rapor_genap: nextGenap,
				alamat_sekolah: nextAlamat,
				nama_kepsek: nextKepsek,
				nip_kepsek: nextNip,
				is_locked_global: existingIsLockedGlobal,
				locked_at_global: existingRapor.locked_at_global ?? existingExtra.locked_at_global ?? null,
				locked_by_global: existingRapor.locked_by_global ?? existingExtra.locked_by_global ?? null,
				periode_map: existingPeriodeMap,
				updated_at: new Date().toISOString(),
			};

			await Promise.all([
				syncSettingsToRaporPengaturan(supabase, unifiedPayload),
				supabase.from('app_settings').upsert(
					{
						key: 'rapor_settings',
						value: unifiedPayload,
						updated_at: new Date().toISOString(),
					},
					{ onConflict: 'key' }
				),
			]);

			if (updateDefaultPejabat) {
				try {
					const { data: profRow } = await supabase
						.from('app_settings')
						.select('value')
						.eq('key', 'profil_sekolah')
						.maybeSingle();
					if (profRow?.value) {
						await supabase
							.from('app_settings')
							.update({
								value: {
									...profRow.value,
									alamat: nextAlamat || profRow.value.alamat,
									nama_kepsek: nextKepsek || profRow.value.nama_kepsek,
									nip_kepsek: nextNip || profRow.value.nip_kepsek,
								},
								updated_at: new Date().toISOString(),
							})
							.eq('key', 'profil_sekolah');
						clearSchoolBrandingCache();
					}
				} catch (profErr) {
					console.warn('Sync profil_sekolah warning:', profErr.message);
				}
			}

			return NextResponse.json({
				success: true,
				entry: savedEntry,
				data: unifiedPayload,
				periode_map: existingPeriodeMap,
				periode_list: sortTitimangsaList(existingPeriodeMap),
			});
		}

		// Mode B: Simpan Pengaturan Umum Tab 1 (atau toggle Global Lock oleh Kurikulum/Admin)
		const {
			tempat_rapor,
			tanggal_rapor_ganjil,
			tanggal_rapor_genap,
			alamat_sekolah,
			nama_kepsek,
			nip_kepsek,
			is_locked_global,
		} = body;

		const nextIsLockedGlobal = isKepsekOnly
			? existingIsLockedGlobal
			: is_locked_global !== undefined
			? Boolean(is_locked_global)
			: existingIsLockedGlobal;

		const fallbackGanjil =
			existingExtra.tanggal_rapor_ganjil !== undefined
				? existingExtra.tanggal_rapor_ganjil
				: existingRapor.tanggal_rapor_ganjil || '';
		const fallbackGenap =
			existingExtra.tanggal_rapor_genap !== undefined
				? existingExtra.tanggal_rapor_genap
				: existingRapor.tanggal_rapor_genap || '';

		const payload = {
			...existingExtra,
			tempat_rapor: tempat_rapor?.trim() || existingRapor.tempat_rapor || existingExtra.tempat_rapor || 'Kuala Gading',
			tanggal_rapor_ganjil:
				tanggal_rapor_ganjil !== undefined ? String(tanggal_rapor_ganjil || '').trim() : fallbackGanjil,
			tanggal_rapor_genap:
				tanggal_rapor_genap !== undefined ? String(tanggal_rapor_genap || '').trim() : fallbackGenap,
			alamat_sekolah: alamat_sekolah?.trim() || existingRapor.alamat_sekolah || existingExtra.alamat_sekolah || '',
			nama_kepsek:
				nama_kepsek !== undefined
					? String(nama_kepsek).trim()
					: existingRapor.nama_kepsek || existingExtra.nama_kepsek || '',
			nip_kepsek:
				nip_kepsek !== undefined
					? String(nip_kepsek).trim() || '-'
					: existingRapor.nip_kepsek || existingExtra.nip_kepsek || '-',
			is_locked_global: nextIsLockedGlobal,
			periode_map: existingPeriodeMap,
			updated_at: new Date().toISOString(),
		};

		if (nextIsLockedGlobal) {
			payload.locked_at_global = existingRapor.locked_at_global || new Date().toISOString();
			payload.locked_by_global = existingRapor.locked_by_global || userId;
		} else {
			payload.locked_at_global = null;
			payload.locked_by_global = null;
		}

		await syncSettingsToRaporPengaturan(supabase, payload, Boolean(body.toggle_lock_only));

		await supabase.from('app_settings').upsert(
			{
				key: 'rapor_settings',
				value: payload,
				updated_at: new Date().toISOString(),
			},
			{ onConflict: 'key' }
		);

		// Sinkronkan juga alamat dan kepsek ke profil_sekolah jika ada
		try {
			const { data: profRow } = await supabase.from('app_settings').select('value').eq('key', 'profil_sekolah').maybeSingle();
			if (profRow?.value) {
				const updatedProf = {
					...profRow.value,
					alamat: payload.alamat_sekolah || profRow.value.alamat,
					nama_kepsek: payload.nama_kepsek || profRow.value.nama_kepsek,
					nip_kepsek: payload.nip_kepsek || profRow.value.nip_kepsek,
				};
				await supabase
					.from('app_settings')
					.update({
						value: updatedProf,
						updated_at: new Date().toISOString(),
					})
					.eq('key', 'profil_sekolah');
				clearSchoolBrandingCache();
			}
		} catch (profErr) {
			console.warn('Sync profil_sekolah warning:', profErr.message);
		}

		return NextResponse.json({
			success: true,
			data: payload,
			periode_map: existingPeriodeMap,
			periode_list: sortTitimangsaList(existingPeriodeMap),
		});
	} catch (error) {
		console.error('Error POST erapor settings:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}

export async function DELETE(request) {
	try {
		const supabase = supabaseAdmin || (await createClient());
		const auth = await getERaporAuth(request, supabase);
		const authError = requireERaporRole(auth, SETTINGS_CRUD_ROLES);
		if (authError) return authError;

		const { searchParams } = new URL(request.url);
		const tahunAjaran = searchParams.get('tahun_ajaran') || '';
		const semester = normalizeTitimangsaSemester(searchParams.get('semester'));
		const targetKey = makeTitimangsaKey(tahunAjaran, semester);

		if (!targetKey) {
			return NextResponse.json({ error: 'Parameter tahun_ajaran dan semester wajib disertakan.' }, { status: 400 });
		}

		const [{ data: appRow }, { data: existingRapor }] = await Promise.all([
			supabase.from('app_settings').select('value').eq('key', 'rapor_settings').maybeSingle(),
			supabase
				.from('rapor_pengaturan')
				.select('id, tanggal_rapor, tanggal_rapor_ganjil, tanggal_rapor_genap')
				.limit(1)
				.maybeSingle(),
		]);

		const extra = appRow?.value && typeof appRow.value === 'object' ? { ...appRow.value } : {};
		const nextMap = extra.periode_map && typeof extra.periode_map === 'object' ? { ...extra.periode_map } : {};
		delete nextMap[targetKey];

		const nextList = sortTitimangsaList(nextMap);
		const legacyKey = semester === 2 ? 'tanggal_rapor_genap' : 'tanggal_rapor_ganjil';
		const matchesDeletedLegacy =
			matchesExpectedTitimangsaYear(extra?.[legacyKey], tahunAjaran, semester) ||
			matchesExpectedTitimangsaYear(existingRapor?.[legacyKey], tahunAjaran, semester) ||
			(semester === 1 && matchesExpectedTitimangsaYear(existingRapor?.tanggal_rapor, tahunAjaran, 1));

		const nowIso = new Date().toISOString();
		const nextExtra = {
			...extra,
			periode_map: nextMap,
			updated_at: nowIso,
		};

		let replacementDate = '';
		if (matchesDeletedLegacy) {
			const survivingSameSem = nextList.find((item) => normalizeTitimangsaSemester(item.semester) === semester);
			replacementDate = survivingSameSem?.tanggal_rapor || '';
			nextExtra[legacyKey] = replacementDate;
		}

		const dbOps = [
			supabase.from('app_settings').upsert(
				{
					key: 'rapor_settings',
					value: nextExtra,
					updated_at: nowIso,
				},
				{ onConflict: 'key' }
			),
		];

		if (matchesDeletedLegacy && existingRapor?.id) {
			const raporUpdate = {
				[legacyKey]: replacementDate,
				updated_at: nowIso,
			};
			if (semester === 1) {
				raporUpdate.tanggal_rapor = replacementDate;
			}
			dbOps.push(
				supabase.from('rapor_pengaturan').update(raporUpdate).eq('id', existingRapor.id)
			);
		}

		await Promise.all(dbOps);

		return NextResponse.json({
			success: true,
			deleted_key: targetKey,
			periode_map: nextMap,
			periode_list: nextList,
		});
	} catch (error) {
		console.error('Error DELETE erapor settings:', error);
		return NextResponse.json({ error: error.message }, { status: 500 });
	}
}
