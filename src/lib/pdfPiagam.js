/**
 * Helper untuk Mengenerate Piagam Penghargaan (Certificate of Achievement) Resmi
 * Format: A4 Landscape (297mm x 210mm)
 * Desain Islami-Klasik: Deep Emerald (#064E3B / #065F46), Royal Antique Gold (#C59B27 / #D4AF37),
 * latar Zellij 8-lipat lembut, sudut L-bracket geometris ramping, plakat chamfered 45°,
 * logo kanan transparan khusus piagam, dan segel medali Rub el Hizb sesuai peringkat.
 */

import { jsPDF } from 'jspdf';
import { DEFAULT_LOGO_KIRI } from './defaultLogos';
import { PIAGAM_LOGO_KANAN_PDF, PIAGAM_WATERMARK_LOGO } from './piagamLogos';
import { DEFAULT_PROFIL_SEKOLAH } from './pdfKopSurat';
import { buildERaporExportFilename } from './eraporPrintUtils';
import { PIAGAM_COLORS, formatIdentityNumber, resolvePiagamMeta, resolveSealPalette } from './piagamShared';

export { PIAGAM_COLORS, formatIdentityNumber, resolvePiagamMeta, resolveSealPalette };
const COLORS = PIAGAM_COLORS;

/**
 * Menggambar poligon tertutup dari array koordinat absolut [[x, y], ...].
 */
function drawPolygon(doc, points, style = 'S') {
	if (!points || points.length < 2) return;
	const [x0, y0] = points[0];
	const deltas = [];
	for (let i = 1; i < points.length; i += 1) {
		deltas.push([points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]);
	}
	doc.lines(deltas, x0, y0, [1, 1], style, true);
}

/**
 * Menggambar garis terbuka berantai (polyline) dari array koordinat absolut [[x, y], ...].
 */
function drawPolyline(doc, points) {
	for (let i = 0; i < points.length - 1; i += 1) {
		doc.line(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
	}
}

/**
 * Menggambar teks terpusat secara presisi dengan jarak antar-huruf (letter-spacing) dalam mm.
 * Menghindari bug pergeseran horizontal pada opsi charSpace + align:'center' di jsPDF.
 */
function drawCenteredTrackedText(doc, text, centerX, y, trackingMm = 0) {
	const chars = Array.from(String(text || ''));
	if (chars.length === 0) return;
	if (!trackingMm || chars.length === 1) {
		doc.text(String(text), centerX, y, { align: 'center' });
		return;
	}
	const widths = chars.map((ch) => doc.getTextWidth(ch));
	const totalWidth = widths.reduce((sum, w) => sum + w, 0) + trackingMm * (chars.length - 1);
	let cursorX = centerX - totalWidth / 2;
	for (let i = 0; i < chars.length; i += 1) {
		doc.text(chars[i], cursorX, y);
		cursorX += widths[i] + trackingMm;
	}
}

/**
 * Menggambar aksen belah ketupat (diamond) simetris di (cx, cy).
 */
function drawDiamond(doc, cx, cy, halfDiag, fillRgb, strokeRgb = null, lineWidth = 0.25) {
	const pts = [
		[cx, cy - halfDiag],
		[cx + halfDiag, cy],
		[cx, cy + halfDiag],
		[cx - halfDiag, cy],
	];
	if (fillRgb) doc.setFillColor(...fillRgb);
	if (strokeRgb) {
		doc.setDrawColor(...strokeRgb);
		doc.setLineWidth(lineWidth);
	}
	const style = fillRgb && strokeRgb ? 'FD' : fillRgb ? 'F' : 'S';
	drawPolygon(doc, pts, style);
}

/**
 * Menggambar bintang 8-sudut Islami (Rub el Hizb) pada pusat (cx, cy).
 */
function drawRubElHizb(doc, cx, cy, halfSide, strokeRgb, fillRgb = null, dotRgb = null, lineWidth = 0.35) {
	const d = halfSide * Math.SQRT2;
	const sq1 = [
		[cx - halfSide, cy - halfSide],
		[cx + halfSide, cy - halfSide],
		[cx + halfSide, cy + halfSide],
		[cx - halfSide, cy + halfSide],
	];
	const sq2 = [
		[cx, cy - d],
		[cx + d, cy],
		[cx, cy + d],
		[cx - d, cy],
	];
	doc.setDrawColor(...strokeRgb);
	doc.setLineWidth(lineWidth);
	if (fillRgb) {
		doc.setFillColor(...fillRgb);
		drawPolygon(doc, sq1, 'FD');
		drawPolygon(doc, sq2, 'FD');
		// Bersihkan garis tengah agar membentuk siluet bintang 8-sudut bersih
		drawPolygon(doc, sq1, 'S');
	} else {
		drawPolygon(doc, sq1, 'S');
		drawPolygon(doc, sq2, 'S');
	}
	if (dotRgb) {
		doc.setFillColor(...dotRgb);
		doc.circle(cx, cy, halfSide * 0.28, 'F');
	}
}

/**
 * Menggambar pola latar Zellij 8-lipat (Star, Cross & Diamond) secara tipis di area dalam bingkai.
 */
function drawZellijBackground(doc, width, height) {
	const tileSize = 16.4; // mm (~62px pada desain referensi)
	const cols = Math.floor((width - 24) / tileSize);
	const rows = Math.floor((height - 24) / tileSize);
	const startX = (width - cols * tileSize) / 2;
	const startY = (height - rows * tileSize) / 2;
	const s = tileSize / 100;

	const starTemplate = [
		[50, 7], [37, 20], [20, 20], [20, 37], [7, 50], [20, 63], [20, 80], [37, 80],
		[50, 93], [63, 80], [80, 80], [80, 63], [93, 50], [80, 37], [80, 20], [63, 20],
	];
	const polylines = [
		[[43, 0], [50, 7], [57, 0]],
		[[43, 100], [50, 93], [57, 100]],
		[[0, 43], [7, 50], [0, 57]],
		[[100, 43], [93, 50], [100, 57]],
		[[43, 0], [33, 10], [10, 10], [10, 33], [0, 43]],
		[[57, 0], [67, 10], [90, 10], [90, 33], [100, 43]],
		[[43, 100], [33, 90], [10, 90], [10, 67], [0, 57]],
		[[57, 100], [67, 90], [90, 90], [90, 67], [100, 57]],
	];

	doc.setDrawColor(...COLORS.zellijSubtle);
	doc.setLineWidth(0.75);
	for (let r = 0; r < rows; r += 1) {
		for (let c = 0; c < cols; c += 1) {
			const ox = startX + c * tileSize;
			const oy = startY + r * tileSize;
			drawPolygon(
				doc,
				starTemplate.map(([px, py]) => [ox + px * s, oy + py * s]),
				'S'
			);
			for (const pl of polylines) {
				drawPolyline(
					doc,
					pl.map(([px, py]) => [ox + px * s, oy + py * s])
				);
			}
		}
	}
}

/**
 * Menggambar ornamen sudut geometris Islami ramping (78px -> ~20.6mm) yang menempel di siku bingkai.
 * @param {jsPDF} doc
 * @param {number} cornerX - Koordinat X sudut bingkai dalam
 * @param {number} cornerY - Koordinat Y sudut bingkai dalam
 * @param {number} sx - Arah masuk X (+1 ke kanan, -1 ke kiri)
 * @param {number} sy - Arah masuk Y (+1 ke bawah, -1 ke atas)
 */
function drawSlimIslamicCorner(doc, cornerX, cornerY, sx, sy) {
	const sizeMm = 20.6;
	const k = sizeMm / 120;
	const pt = (lx, ly) => [cornerX + sx * (120 - lx) * k, cornerY + sy * (120 - ly) * k];

	// Siku penahan luar (emerald) & siku tipis dalam (gold)
	doc.setDrawColor(...COLORS.emeraldDark);
	doc.setLineWidth(0.45);
	drawPolyline(doc, [pt(8, 118), pt(118, 118), pt(118, 8)]);

	doc.setDrawColor(...COLORS.gold);
	doc.setLineWidth(0.25);
	drawPolyline(doc, [pt(22, 113), pt(113, 113), pt(113, 22)]);

	// Roset utama sudut berpusat di (91, 91)
	const rc = (dx, dy) => pt(91 + dx, 91 + dy);
	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.36);
	drawPolygon(doc, [rc(-18, -18), rc(18, -18), rc(18, 18), rc(-18, 18)], 'S');
	drawPolygon(doc, [rc(0, -25), rc(25, 0), rc(0, 25), rc(-25, 0)], 'S');

	const rosetteSegs = [
		[[-7, -18], [3.2, -7.8]], [[7.8, -3.2], [18, 7]],
		[[-18, -7], [-7.8, 3.2]], [[-3.2, 7.8], [7, 18]],
		[[7, -18], [-3.2, -7.8]], [[-7.8, -3.2], [-18, 7]],
		[[18, -7], [7.8, 3.2]], [[3.2, 7.8], [-7, 18]],
		[[-18, -7.8], [-3.2, -7.8]], [[3.2, -7.8], [18, -7.8]],
		[[-18, 7.8], [-3.2, 7.8]], [[3.2, 7.8], [18, 7.8]],
		[[-7.8, -18], [-7.8, -3.2]], [[-7.8, 3.2], [-7.8, 18]],
		[[7.8, -18], [7.8, -3.2]], [[7.8, 3.2], [7.8, 18]],
	];
	for (const [a, b] of rosetteSegs) {
		const p1 = rc(a[0], a[1]);
		const p2 = rc(b[0], b[1]);
		doc.line(p1[0], p1[1], p2[0], p2[1]);
	}

	// Inti permata emas di pusat roset sudut
	doc.setFillColor(...COLORS.gold);
	drawPolygon(doc, [rc(0, -5.6), rc(5.6, 0), rc(0, 5.6), rc(-5.6, 0)], 'F');

	// Helper bintang 8-sudut kecil untuk sayap & diagonal
	const drawSmallStarAt = (cx, cy, r, v1, v2) => {
		const pts = [
			[0, -r], [v1, -v2], [v2, -v2], [v2, -v1],
			[r, 0], [v2, v1], [v2, v2], [v1, v2],
			[0, r], [-v1, v2], [-v2, v2], [-v2, v1],
			[-r, 0], [-v2, -v1], [-v2, -v2], [-v1, -v2],
		].map(([dx, dy]) => pt(cx + dx, cy + dy));
		doc.setDrawColor(...COLORS.emerald);
		doc.setLineWidth(0.32);
		drawPolygon(doc, pts, 'S');
	};

	// Bintang Rub el Hizb diagonal di (61, 61)
	drawSmallStarAt(61, 61, 13, 4, 9);
	const [dcx, dcy] = pt(61, 61);
	doc.setFillColor(...COLORS.gold);
	doc.circle(dcx, dcy, 0.45, 'F');

	// Sayap meruncing horizontal & vertikal sepanjang bingkai
	drawSmallStarAt(52, 98, 11, 3.5, 7.5);
	drawSmallStarAt(98, 52, 11, 3.5, 7.5);

	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.28);
	drawPolygon(doc, [pt(29, 98), pt(35, 93), pt(41, 98), pt(35, 103)], 'S');
	drawPolygon(doc, [pt(98, 29), pt(93, 35), pt(98, 41), pt(103, 35)], 'S');

	doc.setFillColor(...COLORS.gold);
	drawPolygon(doc, [pt(16, 98), pt(20, 95), pt(24, 98), pt(20, 101)], 'F');
	drawPolygon(doc, [pt(98, 16), pt(95, 20), pt(98, 24), pt(101, 20)], 'F');
}

/**
 * Menggambar bingkai sertifikat Emerald-Gold, pola latar Zellij, aksen samping, dan keempat sudut Islami.
 */
function drawCertificateBorder(doc, width, height) {
	// 1. Kertas warm ivory
	doc.setFillColor(...COLORS.ivory);
	doc.rect(0, 0, width, height, 'F');

	// 2. Pola latar Zellij 8-lipat
	drawZellijBackground(doc, width, height);

	// 3. Bingkai bertingkat: Emerald tebal -> Gold -> Emerald tipis
	doc.setDrawColor(...COLORS.emeraldDark);
	doc.setLineWidth(1.05);
	doc.rect(6.5, 6.5, width - 13, height - 13);

	doc.setDrawColor(...COLORS.gold);
	doc.setLineWidth(0.65);
	doc.rect(8.5, 8.5, width - 17, height - 17);

	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.32);
	doc.rect(10.2, 10.2, width - 20.4, height - 20.4);

	// 4. Garis aksen vertikal samping
	doc.setDrawColor(...COLORS.sideAccent);
	doc.setLineWidth(0.5);
	doc.line(12.8, 32, 12.8, height - 32);
	doc.line(width - 12.8, 32, width - 12.8, height - 32);

	// 5. Keempat sudut ornamen geometris Islami ramping
	drawSlimIslamicCorner(doc, 10.2, 10.2, 1, 1);
	drawSlimIslamicCorner(doc, width - 10.2, 10.2, -1, 1);
	drawSlimIslamicCorner(doc, 10.2, height - 10.2, 1, -1);
	drawSlimIslamicCorner(doc, width - 10.2, height - 10.2, -1, -1);
}

/**
 * Menggambar watermark logo sekolah monokrom halus di tengah piagam.
 */
function drawCenterWatermark(doc, width, height) {
	if (!PIAGAM_WATERMARK_LOGO || !PIAGAM_WATERMARK_LOGO.startsWith('data:image')) return;
	const wmW = 54;
	const wmH = 65.6; // rasio 214:260
	const x = width / 2 - wmW / 2;
	const y = height / 2 - wmH / 2 + 4;
	try {
		doc.addImage(PIAGAM_WATERMARK_LOGO, 'PNG', x, y, wmW, wmH, 'piagam_watermark');
	} catch (err) {
		console.warn('Gagal merender watermark piagam:', err);
	}
}

/**
 * Menggambar Kop Sekolah & Logo Kiri/Kanan (Logo kanan khusus piagam menggunakan Al-Ishlah Transparant.png).
 */
function drawHeader(doc, school, width, logoKananOverride = null) {
	const centerX = width / 2;
	const logoKiri = school.logo_kiri || DEFAULT_LOGO_KIRI;
	const logoKanan = logoKananOverride || PIAGAM_LOGO_KANAN_PDF;

	// Logo Kiri (proporsional 214:260 -> 14.4mm x 17.5mm)
	if (logoKiri && typeof logoKiri === 'string' && logoKiri.startsWith('data:image')) {
		try {
			const fmt = logoKiri.includes('image/jpeg') || logoKiri.includes('image/jpg') ? 'JPEG' : 'PNG';
			doc.addImage(logoKiri, fmt, 32.5, 14.8, 14.4, 17.5, 'piagam_logo_kiri');
		} catch (err) {
			console.warn('Gagal merender logo kiri piagam:', err);
		}
	}

	// Logo Kanan (proporsional 309:320 -> 16.9mm x 17.5mm)
	if (logoKanan && typeof logoKanan === 'string' && logoKanan.startsWith('data:image')) {
		try {
			const fmt = logoKanan.includes('image/jpeg') || logoKanan.includes('image/jpg') ? 'JPEG' : 'PNG';
			doc.addImage(logoKanan, fmt, width - 32.5 - 16.9, 14.8, 16.9, 17.5, 'piagam_logo_kanan');
		} catch (err) {
			console.warn('Gagal merender logo kanan piagam:', err);
		}
	}

	// Nama Yayasan & Sekolah
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(8.2);
	doc.setTextColor(...COLORS.emerald);
	drawCenteredTrackedText(
		doc,
		String(school.kementerian || 'YAYASAN AL-ISHLAH KUALA GADING').toUpperCase(),
		centerX,
		19.5,
		0.55
	);

	doc.setFont('times', 'bold');
	doc.setFontSize(16.5);
	doc.setTextColor(...COLORS.slateDark);
	drawCenteredTrackedText(
		doc,
		String(school.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH').toUpperCase(),
		centerX,
		25.8,
		0.3
	);

	doc.setFont('helvetica', 'normal');
	doc.setTextColor(...COLORS.slateMedium);
	const alamatTeks = school.alamat || school.alamat_sekolah || DEFAULT_PROFIL_SEKOLAH.alamat;
	const akreditasiTeks = school.akreditasi || 'B';
	const subText = `${alamatTeks} • NPSN: ${school.npsn || '69953165'} • Akreditasi: ${akreditasiTeks}`;
	let subFontSize = 6.9;
	doc.setFontSize(subFontSize);
	while (doc.getTextWidth(subText) > 192 && subFontSize > 5.4) {
		subFontSize -= 0.3;
		doc.setFontSize(subFontSize);
	}
	doc.text(subText, centerX, 30.8, { align: 'center' });

	// Garis pemisah kop ganda dengan aksen berlian emas di tengah
	doc.setDrawColor(...COLORS.gold);
	doc.setLineWidth(0.48);
	doc.line(29, 35.2, width - 29, 35.2);
	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.24);
	doc.line(43, 36.5, width - 43, 36.5);
	drawDiamond(doc, centerX, 35.85, 1.35, COLORS.gold, COLORS.emeraldDark, 0.28);
}

/**
 * Menggambar plakat predikat juara berpotongan 45° (chamfered) diapit simbol Rub el Hizb.
 */
function drawAwardPlaque(doc, centerX, yTop, juaraLabel) {
	doc.setFont('times', 'bold');
	const textFontSize = juaraLabel.length > 26 ? 13.5 : 15;
	doc.setFontSize(textFontSize);
	const labelWidth = doc.getTextWidth(juaraLabel);
	const plaqueW = Math.min(144, Math.max(108, labelWidth + 28));
	const plaqueH = 12.2;
	const bev = 3.2;
	const xL = centerX - plaqueW / 2;
	const xR = centerX + plaqueW / 2;
	const yB = yTop + plaqueH;
	const yMid = yTop + plaqueH / 2;

	// Garis pengapit emas & Rub el Hizb di kiri dan kanan plakat
	const emblemOffset = plaqueW / 2 + 8;
	const lineStart = emblemOffset + 6.5;
	const lineEnd = emblemOffset + 22;
	doc.setDrawColor(...COLORS.gold);
	doc.setLineWidth(0.35);
	doc.line(centerX - lineEnd, yMid, centerX - lineStart, yMid);
	doc.line(centerX + lineStart, yMid, centerX + lineEnd, yMid);

	drawRubElHizb(doc, centerX - emblemOffset, yMid, 2.0, COLORS.goldAmber, COLORS.goldCream, COLORS.emerald, 0.35);
	drawRubElHizb(doc, centerX + emblemOffset, yMid, 2.0, COLORS.goldAmber, COLORS.goldCream, COLORS.emerald, 0.35);

	// Plakat chamfered 45° Emerald-Gold
	const outerPts = [
		[xL + bev, yTop],
		[xR - bev, yTop],
		[xR, yTop + bev],
		[xR, yB - bev],
		[xR - bev, yB],
		[xL + bev, yB],
		[xL, yB - bev],
		[xL, yTop + bev],
	];
	doc.setFillColor(...COLORS.emerald);
	doc.setDrawColor(...COLORS.goldBright);
	doc.setLineWidth(0.58);
	drawPolygon(doc, outerPts, 'FD');

	// Garis dalam halus krem-emas
	const ins = 1.05;
	const innerPts = [
		[xL + bev + ins * 0.4, yTop + ins],
		[xR - bev - ins * 0.4, yTop + ins],
		[xR - ins, yTop + bev + ins * 0.4],
		[xR - ins, yB - bev - ins * 0.4],
		[xR - bev - ins * 0.4, yB - ins],
		[xL + bev + ins * 0.4, yB - ins],
		[xL + ins, yB - bev - ins * 0.4],
		[xL + ins, yTop + bev + ins * 0.4],
	];
	doc.setDrawColor(...COLORS.plaqueInner);
	doc.setLineWidth(0.22);
	drawPolygon(doc, innerPts, 'S');

	// Teks Predikat Juara
	doc.setFont('times', 'bold');
	doc.setFontSize(textFontSize);
	doc.setTextColor(...COLORS.goldCream);
	drawCenteredTrackedText(doc, juaraLabel, centerX, yMid + textFontSize * 0.13, 0.65);
}

/**
 * Menggambar strip ringkasan nilai 2 kolom klasik (Nilai Rata-Rata | Total Nilai).
 */
function drawScoreLedger(doc, centerX, yTop, rataRata, totalNilai) {
	const hasTotal = totalNilai !== undefined && totalNilai !== null && String(totalNilai).trim() !== '';
	const boxW = hasTotal ? 84 : 48;
	const boxH = 12;
	const xL = centerX - boxW / 2;
	const xR = centerX + boxW / 2;
	const yB = yTop + boxH;

	// Garis pembingkai atas-bawah ganda klasik
	doc.setDrawColor(...COLORS.gold);
	doc.setLineWidth(0.42);
	doc.line(xL, yTop, xR, yTop);
	doc.line(xL, yB, xR, yB);

	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.18);
	doc.line(xL, yTop + 0.7, xR, yTop + 0.7);
	doc.line(xL, yB - 0.7, xR, yB - 0.7);

	const formatAvg = (val) => {
		const num = Number(String(val).replace(',', '.'));
		return Number.isFinite(num) ? num.toFixed(2).replace('.', ',') : String(val);
	};
	const formatTotal = (val) => {
		const num = Number(val);
		return Number.isFinite(num) ? num.toLocaleString('id-ID') : String(val);
	};

	if (hasTotal) {
		doc.setDrawColor(...COLORS.gold);
		doc.setLineWidth(0.25);
		doc.line(centerX, yTop + 2, centerX, yB - 2);

		const leftX = centerX - boxW / 4;
		const rightX = centerX + boxW / 4;

		doc.setFont('helvetica', 'bold');
		doc.setFontSize(6.6);
		doc.setTextColor(...COLORS.slateMuted);
		doc.text('NILAI RATA-RATA', leftX, yTop + 4.4, { align: 'center' });
		doc.text('TOTAL NILAI', rightX, yTop + 4.4, { align: 'center' });

		doc.setFont('times', 'bold');
		doc.setFontSize(11.5);
		doc.setTextColor(...COLORS.emeraldDark);
		doc.text(formatAvg(rataRata), leftX, yTop + 9.6, { align: 'center' });
		doc.setTextColor(...COLORS.goldDeep);
		doc.text(formatTotal(totalNilai), rightX, yTop + 9.6, { align: 'center' });
	} else {
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(6.6);
		doc.setTextColor(...COLORS.slateMuted);
		doc.text('NILAI RATA-RATA', centerX, yTop + 4.4, { align: 'center' });

		doc.setFont('times', 'bold');
		doc.setFontSize(11.5);
		doc.setTextColor(...COLORS.emeraldDark);
		doc.text(formatAvg(rataRata), centerX, yTop + 9.6, { align: 'center' });
	}
}

// Helpers resolveSealPalette, formatIdentityNumber, dan resolvePiagamMeta dire-export dari ./piagamShared
/**
 * Menggambar segel medali bergerigi (scalloped) dengan ikon Rub el Hizb Islami di bagian tengah footer.
 */
function drawRankMedalSeal(doc, cx, cy, juaraLabel) {
	const pal = resolveSealPalette(juaraLabel);

	// Dua pita ekor di bawah segel
	doc.setDrawColor(...pal.stroke);
	doc.setLineWidth(0.28);
	doc.setFillColor(...pal.ribbonLeft);
	drawPolygon(
		doc,
		[
			[cx - 4.8, cy + 7.2],
			[cx - 1.3, cy + 7.2],
			[cx - 2.6, cy + 16.5],
			[cx - 4.7, cy + 14.3],
			[cx - 6.9, cy + 16.0],
		],
		'FD'
	);
	doc.setFillColor(...pal.ribbonRight);
	drawPolygon(
		doc,
		[
			[cx + 1.3, cy + 7.2],
			[cx + 4.8, cy + 7.2],
			[cx + 6.9, cy + 16.0],
			[cx + 4.7, cy + 14.3],
			[cx + 2.6, cy + 16.5],
		],
		'FD'
	);

	// Pinggiran gerigi 24-sudut (scalloped seal)
	const teeth = 24;
	const rOuter = 10.6;
	const rInner = 9.4;
	const sealPts = [];
	for (let i = 0; i < teeth; i += 1) {
		const angle = (i * 2 * Math.PI) / teeth - Math.PI / 2;
		const r = i % 2 === 0 ? rOuter : rInner;
		sealPts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
	}
	doc.setFillColor(...pal.outer);
	doc.setDrawColor(...pal.stroke);
	doc.setLineWidth(0.38);
	drawPolygon(doc, sealPts, 'FD');

	// Cincin dalam halus + cakram utama
	doc.setDrawColor(...pal.crest);
	doc.setLineWidth(0.22);
	doc.circle(cx, cy, 8.2, 'S');

	doc.setFillColor(...pal.inner);
	doc.setDrawColor(...pal.crest);
	doc.setLineWidth(0.38);
	doc.circle(cx, cy, 6.8, 'FD');

	// Lambang Rub el Hizb Islami di pusat segel
	drawRubElHizb(doc, cx, cy, 3.0, pal.crest, null, pal.crest, 0.52);
}

// Helper metadata & formatter diimpor dari ./piagamShared

/**
 * Menggambar sebuah Piagam pada dokumen jsPDF yang sedang aktif
 */
export function drawSinglePiagam(doc, data = {}) {
	const width = doc.internal.pageSize.getWidth();
	const height = doc.internal.pageSize.getHeight();
	const centerX = width / 2;

	const {
		school,
		siswa,
		juaraLabel,
		kategoriLabel,
		kelas,
		tahunAjar,
		semester,
		nomorPiagam,
		tanggalPiagam,
		tempatPiagam,
		namaKepsek,
		nipKepsek,
		leftTitle,
		leftName,
		leftId,
	} = resolvePiagamMeta(data);

	// 1. Bingkai, Latar Zellij 8-Lipat, dan Sudut Islami Ramping
	drawCertificateBorder(doc, width, height);

	// 2. Watermark Monokrom Logo Sekolah
	drawCenterWatermark(doc, width, height);

	// 3. Kop Sekolah (Logo Kanan menggunakan Al-Ishlah Transparant.png khusus piagam)
	drawHeader(doc, school, width, data.logoKanan);

	// 4. Judul Piagam & Sub-judul
	doc.setFont('times', 'bold');
	doc.setFontSize(27.5);
	doc.setTextColor(...COLORS.goldDeep);
	drawCenteredTrackedText(doc, 'PIAGAM PENGHARGAAN', centerX, 49.5, 1.35);

	const subtitleText = 'APRESIASI PRESTASI AKADEMIK TERBAIK';
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(7.8);
	doc.setTextColor(...COLORS.emerald);
	const subTrack = 0.95;
	const subChars = Array.from(subtitleText);
	const subW = subChars.reduce((s, ch) => s + doc.getTextWidth(ch), 0) + subTrack * (subChars.length - 1);
	drawCenteredTrackedText(doc, subtitleText, centerX, 55.6, subTrack);

	// Garis pengapit sub-judul (dinamis agar tidak pernah menabrak teks)
	const subLineGap = subW / 2 + 5;
	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.28);
	doc.line(centerX - subLineGap - 22, 54.6, centerX - subLineGap, 54.6);
	doc.line(centerX + subLineGap, 54.6, centerX + subLineGap + 22, 54.6);

	doc.setFont('helvetica', 'bold');
	doc.setFontSize(8);
	doc.setTextColor(...COLORS.slateMuted);
	doc.text(`Nomor: ${nomorPiagam}`, centerX, 61.5, { align: 'center' });

	// 5. Kata Pengantar & Nama Siswa
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(9.5);
	doc.setTextColor(...COLORS.slateBody);
	doc.text('Dengan penuh rasa syukur dan bangga diberikan kepada:', centerX, 71, { align: 'center' });

	const namaSiswaUpper = String(siswa.nama_lengkap || 'NAMA SISWA').toUpperCase();
	const namaFontSize = namaSiswaUpper.length > 34 ? 19.5 : namaSiswaUpper.length > 26 ? 21.5 : 24;
	doc.setFont('times', 'bold');
	doc.setFontSize(namaFontSize);
	doc.setTextColor(...COLORS.slateDark);
	drawCenteredTrackedText(doc, namaSiswaUpper, centerX, 81.5, 0.35);

	// Garis pembatas ganda emas-emerald + berlian di bawah nama siswa
	const namaWidth = Math.min(width - 96, Math.max(116, doc.getTextWidth(namaSiswaUpper) + 22));
	const halfDivider = namaWidth / 2;
	doc.setDrawColor(...COLORS.gold);
	doc.setLineWidth(0.45);
	doc.line(centerX - halfDivider, 85, centerX - 3, 85);
	doc.line(centerX + 3, 85, centerX + halfDivider, 85);
	doc.setDrawColor(...COLORS.emerald);
	doc.setLineWidth(0.2);
	doc.line(centerX - halfDivider, 85.9, centerX - 3, 85.9);
	doc.line(centerX + 3, 85.9, centerX + halfDivider, 85.9);
	drawDiamond(doc, centerX, 85.45, 1.05, COLORS.gold);

	// Identitas NIS, NISN & Rombel dengan pemisah berlian emas (gaya editorial cetak)
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(8.8);
	doc.setTextColor(...COLORS.slateBody);
	const seg1 = `NIS: ${siswa.nis || '-'}`;
	const seg2 = `NISN: ${siswa.nisn || '-'}`;
	const seg3 = `Rombel: ${kelas}`;
	const gap = 7.5;
	const w1 = doc.getTextWidth(seg1);
	const w2 = doc.getTextWidth(seg2);
	const w3 = doc.getTextWidth(seg3);
	const totalMetaW = w1 + w2 + w3 + gap * 2;
	const metaStartX = centerX - totalMetaW / 2;

	doc.text(seg1, metaStartX, 92.2);
	drawDiamond(doc, metaStartX + w1 + gap / 2, 91.3, 0.72, COLORS.gold);
	doc.text(seg2, metaStartX + w1 + gap, 92.2);
	drawDiamond(doc, metaStartX + w1 + gap + w2 + gap / 2, 91.3, 0.72, COLORS.gold);
	doc.text(seg3, metaStartX + w1 + gap + w2 + gap, 92.2);

	// 6. Predikat Juara (Plakat Chamfered 45° + Rub el Hizb)
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(8);
	doc.setTextColor(...COLORS.slateMuted);
	drawCenteredTrackedText(doc, 'DITETAPKAN SEBAGAI', centerX, 100.8, 0.8);

	drawAwardPlaque(doc, centerX, 104.2, juaraLabel);

	// 7. Deskripsi Pencapaian & Kartu Nilai 2 Kolom
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(9.2);
	doc.setTextColor(...COLORS.slateBody);
	doc.text('Atas ketekunan, kedisiplinan, akhlak mulia, dan pencapaian prestasi akademik gemilang pada', centerX, 124.8, {
		align: 'center',
	});

	const semesterLabel = semester === '2' ? '2 (Genap)' : semester === '1' ? '1 (Ganjil)' : semester;
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(9.2);
	doc.setTextColor(...COLORS.emeraldDark);
	doc.text(`${kategoriLabel} • Semester ${semesterLabel} Tahun Ajaran ${tahunAjar}`, centerX, 130.2, {
		align: 'center',
	});

	const hasStats = data.rataRata !== undefined && data.rataRata !== null;
	if (hasStats) {
		drawScoreLedger(doc, centerX, 134, data.rataRata, data.totalNilai);
	}

	// Harapan dan Doa
	doc.setFont('times', 'italic');
	doc.setFontSize(8.8);
	doc.setTextColor(...COLORS.slateMedium);
	doc.text(
		'“Semoga ilmu yang diraih membawa keberkahan, menjadi teladan kebaikan, dan terus menginspirasi untuk meraih prestasi lebih tinggi.”',
		centerX,
		hasStats ? 152.2 : 142.5,
		{ align: 'center' }
	);

	// 8. Blok Tanda Tangan & Segel Medali Rub el Hizb Tengah
	const dateLine = `${tempatPiagam}, ${tanggalPiagam}`;
	const signY = 161.5;
	const leftSignX = 68;
	const rightSignX = width - 68;

	// Sisi Kiri: Wali Kelas / Waka Kurikulum
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8.8);
	doc.setTextColor(...COLORS.slateBody);
	doc.text('Mengetahui,', leftSignX, signY, { align: 'center' });
	doc.setFont('helvetica', 'bold');
	doc.setTextColor(...COLORS.emeraldDark);
	doc.text(leftTitle, leftSignX, signY + 4.4, { align: 'center' });

	doc.setFont('times', 'bold');
	doc.setFontSize(10.2);
	doc.setTextColor(...COLORS.slateDark);
	doc.text(leftName, leftSignX, signY + 24.5, { align: 'center' });
	const leftLineHalf = Math.min(34, Math.max(19, doc.getTextWidth(leftName) / 2 + 3));
	doc.setDrawColor(...COLORS.slateLine);
	doc.setLineWidth(0.22);
	doc.line(leftSignX - leftLineHalf, signY + 26, leftSignX + leftLineHalf, signY + 26);

	if (leftId) {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(8);
		doc.setTextColor(...COLORS.slateMedium);
		doc.text(leftId, leftSignX, signY + 29.8, { align: 'center' });
	}

	// Tengah: Segel Medali Peringkat (Emas / Perak / Perunggu)
	drawRankMedalSeal(doc, centerX, signY + 11.5, juaraLabel);

	// Sisi Kanan: Kepala Sekolah
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8.8);
	doc.setTextColor(...COLORS.slateBody);
	doc.text(dateLine, rightSignX, signY, { align: 'center' });
	doc.setFont('helvetica', 'bold');
	doc.setTextColor(...COLORS.emeraldDark);
	doc.text('Kepala Sekolah,', rightSignX, signY + 4.4, { align: 'center' });

	doc.setFont('times', 'bold');
	doc.setFontSize(10.2);
	doc.setTextColor(...COLORS.slateDark);
	doc.text(namaKepsek, rightSignX, signY + 24.5, { align: 'center' });
	const rightLineHalf = Math.min(34, Math.max(19, doc.getTextWidth(namaKepsek) / 2 + 3));
	doc.setDrawColor(...COLORS.slateLine);
	doc.setLineWidth(0.22);
	doc.line(rightSignX - rightLineHalf, signY + 26, rightSignX + rightLineHalf, signY + 26);

	if (nipKepsek) {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(8);
		doc.setTextColor(...COLORS.slateMedium);
		doc.text(nipKepsek, rightSignX, signY + 29.8, { align: 'center' });
	}
}

/**
 * Generate PDF untuk satu siswa (Single Piagam)
 */
export function generateSinglePiagamPDF(data) {
	const doc = new jsPDF({
		orientation: 'landscape',
		unit: 'mm',
		format: 'a4',
	});

	drawSinglePiagam(doc, data);

	const filename = buildERaporExportFilename({
		prefix: `Piagam_${data.juaraLabel || 'Penghargaan'}`,
		kelas: data.kelas || data.siswa?.kelas || '',
		siswa: data.siswa?.nama_lengkap || 'Siswa',
		semester: data.semester,
		tahunAjaran: data.tahunAjaran,
		ext: 'pdf',
	});
	doc.save(filename);
}

/**
 * Generate PDF multi-halaman untuk banyak siswa sekaligus (Batch Piagam)
 */
export function generateBatchPiagamPDF(items = [], commonData = {}) {
	if (!items || items.length === 0) return;

	const doc = new jsPDF({
		orientation: 'landscape',
		unit: 'mm',
		format: 'a4',
	});

	items.forEach((item, index) => {
		if (index > 0) {
			doc.addPage('a4', 'landscape');
		}
		drawSinglePiagam(doc, {
			...commonData,
			...item,
			schoolProfile: item.schoolProfile || commonData.schoolProfile,
		});
	});

	const titlePrefix = commonData.batchTitle || 'Koleksi_Piagam_Penghargaan';
	const filename = buildERaporExportFilename({
		prefix: titlePrefix,
		semester: commonData.semester,
		tahunAjaran: commonData.tahunAjaran,
		ext: 'pdf',
	});
	doc.save(filename);
}
