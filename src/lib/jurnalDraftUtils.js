/**
 * Utilitas validasi dan pemulihan draft jurnal guru (localStorage `draft_jurnal_baru`).
 * Mencegah draft kosong atau draft dari tanggal sebelumnya menimpa tanggal hari ini secara diam-diam.
 */

export const JOURNAL_DRAFT_STORAGE_KEY = 'draft_jurnal_baru';

/**
 * Memeriksa apakah objek draft memiliki isian nyata dari pengguna
 * (bukan sekadar modal dibuka lalu ditutup dengan kelas/mapel default).
 * @param {Object|null} draft
 * @returns {boolean}
 */
export const isMeaningfulJurnalDraft = (draft) => {
	if (!draft || typeof draft !== 'object') return false;
	const textFields = ['materi', 'kegiatan', 'hambatan', 'solusi', 'jam_ke'];
	return textFields.some((key) => String(draft[key] || '').trim() !== '');
};

/**
 * Memeriksa apakah draft tersimpan di localStorage berasal dari tanggal yang berbeda dengan hari ini.
 * @param {Object|null} draft
 * @param {string} todayStr - Format 'YYYY-MM-DD'
 * @returns {boolean}
 */
export const isDraftFromDifferentDate = (draft, todayStr) => {
	if (!draft || typeof draft !== 'object') return false;
	const draftDate = String(draft.tanggal || '').trim();
	return Boolean(draftDate && todayStr && draftDate !== todayStr);
};

/**
 * Mem-parse string JSON draft dengan aman dan mengklasifikasikan statusnya terhadap tanggal hari ini.
 * @param {string|null} rawDraft
 * @param {string} todayStr
 * @returns {{ status: 'none'|'empty_discarded'|'same_day'|'stale_date', draft: Object|null }}
 */
export const evaluateSavedJurnalDraft = (rawDraft, todayStr) => {
	if (!rawDraft || typeof rawDraft !== 'string') {
		return { status: 'none', draft: null };
	}
	try {
		const parsed = JSON.parse(rawDraft);
		if (!isMeaningfulJurnalDraft(parsed)) {
			return { status: 'empty_discarded', draft: null };
		}
		if (isDraftFromDifferentDate(parsed, todayStr)) {
			return { status: 'stale_date', draft: parsed };
		}
		return { status: 'same_day', draft: { ...parsed, tanggal: todayStr } };
	} catch {
		return { status: 'empty_discarded', draft: null };
	}
};
