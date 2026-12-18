/**
 * Utility functions for date manipulation with Asia/Jakarta (WIB) timezone awareness.
 */

let serverClockOffsetMs = 0;

/**
 * Menyelaraskan offset jam server terhadap jam perangkat client
 * agar tanggal hari ini tetap akurat walaupun jam/tanggal HP atau laptop guru meleset.
 * @param {string|number|Date} serverTimeInput
 */
export const syncServerClock = (serverTimeInput) => {
	if (!serverTimeInput) return;
	const serverMs = serverTimeInput instanceof Date ? serverTimeInput.getTime() : new Date(serverTimeInput).getTime();
	if (isNaN(serverMs)) return;
	const diff = serverMs - Date.now();
	// Koreksi hanya jika selisih > 60 detik agar tidak terpengaruh latensi jaringan normal
	serverClockOffsetMs = Math.abs(diff) > 60000 ? diff : 0;
};

/**
 * Mengambil header waktu server (`x-server-time` atau `date`) dari objek Response fetch.
 * @param {Response} response
 */
export const syncServerClockFromResponse = (response) => {
	try {
		const headerVal = response?.headers?.get?.('x-server-time') || response?.headers?.get?.('date');
		if (headerVal) syncServerClock(headerVal);
	} catch {
		// Abaikan jika response mock tidak memiliki headers
	}
};

/**
 * Mengembalikan objek Date saat ini yang telah dikoreksi dengan offset waktu server.
 * @returns {Date}
 */
export const getServerAwareNow = () => new Date(Date.now() + serverClockOffsetMs);

/**
 * Reset offset jam server (terutama untuk kebutuhan unit test).
 */
export const resetServerClockOffset = () => {
	serverClockOffsetMs = 0;
};

/**
 * Returns date in 'YYYY-MM-DD' string format based on Asia/Jakarta timezone (WIB).
 * Handles Date objects, timestamp numbers, or ISO/date strings.
 * Defaults to current server-aware date/time if no argument is provided.
 *
 * @param {Date|string|number} [date]
 * @returns {string} Date formatted as 'YYYY-MM-DD'
 */
export const getTodayDateString = (date) => {
	const target = date !== undefined ? date : getServerAwareNow();
	const d = target instanceof Date ? target : new Date(target || Date.now());
	if (isNaN(d.getTime())) {
		return getServerAwareNow().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
	}
	return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
};

/**
 * Memformat komponen tanggal badge kartu jurnal ('YYYY-MM-DD') secara aman di zona waktu WIB
 * agar tidak bergeser mundur 1 hari pada perangkat dengan timezone di sebelah barat UTC.
 *
 * @param {string} dateStr - Tanggal format 'YYYY-MM-DD'
 * @returns {{ day: string|number, monthShort: string }}
 */
export const formatJournalDateBadge = (dateStr) => {
	if (!dateStr) return { day: '-', monthShort: '-' };
	const raw = String(dateStr).trim();
	const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (match) {
		const safeDate = new Date(`${match[1]}-${match[2]}-${match[3]}T12:00:00+07:00`);
		return {
			day: parseInt(match[3], 10),
			monthShort: safeDate.toLocaleDateString('id-ID', { month: 'short', timeZone: 'Asia/Jakarta' }),
		};
	}
	const parsed = new Date(raw);
	if (isNaN(parsed.getTime())) return { day: '-', monthShort: '-' };
	return {
		day: Number(parsed.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'Asia/Jakarta' })),
		monthShort: parsed.toLocaleDateString('id-ID', { month: 'short', timeZone: 'Asia/Jakarta' }),
	};
};

/**
 * Menormalkan nama hari Bahasa Indonesia (menyamakan "Jum'at"/"Jumat" dan "Ahad"/"Minggu").
 * @param {string} hari
 * @returns {string}
 */
export const normalizeHariName = (hari) => {
	const clean = String(hari || '').trim().toLowerCase().replace(/['`\s]+/g, '');
	if (clean === 'ahad' || clean === 'minggu') return 'minggu';
	if (clean === 'jumat') return 'jumat';
	return clean;
};

/**
 * Membandingkan dua nama hari secara toleran terhadap variasi ejaan lokal.
 * @param {string} h1
 * @param {string} h2
 * @returns {boolean}
 */
export const isSameHari = (h1, h2) => {
	const n1 = normalizeHariName(h1);
	const n2 = normalizeHariName(h2);
	return Boolean(n1 && n2 && n1 === n2);
};
