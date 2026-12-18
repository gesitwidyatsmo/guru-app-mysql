/**
 * Helper Print Browser Full-Bleed untuk Piagam Penghargaan (A4 Landscape: 297mm x 210mm)
 * Merender setiap lembar piagam sebagai SVG vektor presisi 297mm x 210mm tanpa margin (@page margin: 0mm)
 * agar cetak langsung via browser (window.print) tampil penuh dari tepi ke tepi tanpa sisa putih bawaan PDF viewer.
 */

import { DEFAULT_LOGO_KIRI } from './defaultLogos';
import { PIAGAM_LOGO_KANAN, PIAGAM_WATERMARK_LOGO } from './piagamLogos';
import { PIAGAM_COLORS, resolvePiagamMeta, resolveSealPalette } from './piagamShared';
import { buildERaporExportFilename } from './eraporPrintUtils';

const PAGE_W = 297;
const PAGE_H = 210;
const PT_TO_MM = 25.4 / 72;

const rgb = (arr) => `rgb(${arr[0]}, ${arr[1]}, ${arr[2]})`;
const pt = (val) => (val * PT_TO_MM).toFixed(3);
const ptsAttr = (points) => points.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ');

function escapeXml(value) {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function buildRubElHizbSvg(cx, cy, halfSide, strokeStr, fillStr = 'none', dotStr = '', lineWidth = 0.35) {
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
	const parts = [
		`<polygon points="${ptsAttr(sq1)}" fill="${fillStr}" stroke="${strokeStr}" stroke-width="${lineWidth}" stroke-linejoin="miter" />`,
		`<polygon points="${ptsAttr(sq2)}" fill="${fillStr}" stroke="${strokeStr}" stroke-width="${lineWidth}" stroke-linejoin="miter" />`,
	];
	if (fillStr !== 'none') {
		parts.push(`<polygon points="${ptsAttr(sq1)}" fill="none" stroke="${strokeStr}" stroke-width="${lineWidth}" />`);
	}
	if (dotStr) {
		parts.push(`<circle cx="${cx.toFixed(3)}" cy="${cy.toFixed(3)}" r="${(halfSide * 0.28).toFixed(3)}" fill="${dotStr}" />`);
	}
	return parts.join('');
}

function buildDiamondSvg(cx, cy, halfDiag, fillStr, strokeStr = 'none', lineWidth = 0.25) {
	const pts = [
		[cx, cy - halfDiag],
		[cx + halfDiag, cy],
		[cx, cy + halfDiag],
		[cx - halfDiag, cy],
	];
	return `<polygon points="${ptsAttr(pts)}" fill="${fillStr}" stroke="${strokeStr}" stroke-width="${lineWidth}" />`;
}

function buildSlimIslamicCornerInnerSvg() {
	const sizeMm = 20.6;
	const k = sizeMm / 120;
	const p = (lx, ly) => [(120 - lx) * k, (120 - ly) * k];
	const rc = (dx, dy) => p(91 + dx, 91 + dy);
	const emeraldDark = rgb(PIAGAM_COLORS.emeraldDark);
	const emerald = rgb(PIAGAM_COLORS.emerald);
	const gold = rgb(PIAGAM_COLORS.gold);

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

	const smallStarPts = (cx, cy, r, v1, v2) =>
		[
			[0, -r], [v1, -v2], [v2, -v2], [v2, -v1],
			[r, 0], [v2, v1], [v2, v2], [v1, v2],
			[0, r], [-v1, v2], [-v2, v2], [-v2, v1],
			[-r, 0], [-v2, -v1], [-v2, -v2], [-v1, -v2],
		].map(([dx, dy]) => p(cx + dx, cy + dy));

	const [dcx, dcy] = p(61, 61);

	return `
		<polyline points="${ptsAttr([p(8, 118), p(118, 118), p(118, 8)])}" fill="none" stroke="${emeraldDark}" stroke-width="0.45" />
		<polyline points="${ptsAttr([p(22, 113), p(113, 113), p(113, 22)])}" fill="none" stroke="${gold}" stroke-width="0.25" />
		<polygon points="${ptsAttr([rc(-18, -18), rc(18, -18), rc(18, 18), rc(-18, 18)])}" fill="none" stroke="${emerald}" stroke-width="0.36" />
		<polygon points="${ptsAttr([rc(0, -25), rc(25, 0), rc(0, 25), rc(-25, 0)])}" fill="none" stroke="${emerald}" stroke-width="0.36" />
		${rosetteSegs
			.map(([a, b]) => {
				const p1 = rc(a[0], a[1]);
				const p2 = rc(b[0], b[1]);
				return `<line x1="${p1[0].toFixed(3)}" y1="${p1[1].toFixed(3)}" x2="${p2[0].toFixed(3)}" y2="${p2[1].toFixed(3)}" stroke="${emerald}" stroke-width="0.36" />`;
			})
			.join('')}
		<polygon points="${ptsAttr([rc(0, -5.6), rc(5.6, 0), rc(0, 5.6), rc(-5.6, 0)])}" fill="${gold}" />
		<polygon points="${ptsAttr(smallStarPts(61, 61, 13, 4, 9))}" fill="none" stroke="${emerald}" stroke-width="0.32" />
		<circle cx="${dcx.toFixed(3)}" cy="${dcy.toFixed(3)}" r="0.45" fill="${gold}" />
		<polygon points="${ptsAttr(smallStarPts(52, 98, 11, 3.5, 7.5))}" fill="none" stroke="${emerald}" stroke-width="0.32" />
		<polygon points="${ptsAttr(smallStarPts(98, 52, 11, 3.5, 7.5))}" fill="none" stroke="${emerald}" stroke-width="0.32" />
		<polygon points="${ptsAttr([p(29, 98), p(35, 93), p(41, 98), p(35, 103)])}" fill="none" stroke="${emerald}" stroke-width="0.28" />
		<polygon points="${ptsAttr([p(98, 29), p(93, 35), p(98, 41), p(103, 35)])}" fill="none" stroke="${emerald}" stroke-width="0.28" />
		<polygon points="${ptsAttr([p(16, 98), p(20, 95), p(24, 98), p(20, 101)])}" fill="${gold}" />
		<polygon points="${ptsAttr([p(98, 16), p(95, 20), p(98, 24), p(101, 20)])}" fill="${gold}" />
	`;
}

function buildRankMedalSealSvg(cx, cy, juaraLabel) {
	const pal = resolveSealPalette(juaraLabel);
	const strokeStr = rgb(pal.stroke);
	const outerStr = rgb(pal.outer);
	const innerStr = rgb(pal.inner);
	const crestStr = rgb(pal.crest);

	const ribbonLeft = [
		[cx - 4.8, cy + 7.2],
		[cx - 1.3, cy + 7.2],
		[cx - 2.6, cy + 16.5],
		[cx - 4.7, cy + 14.3],
		[cx - 6.9, cy + 16.0],
	];
	const ribbonRight = [
		[cx + 1.3, cy + 7.2],
		[cx + 4.8, cy + 7.2],
		[cx + 6.9, cy + 16.0],
		[cx + 4.7, cy + 14.3],
		[cx + 2.6, cy + 16.5],
	];

	const teeth = 24;
	const rOuter = 10.6;
	const rInner = 9.4;
	const sealPts = [];
	for (let i = 0; i < teeth; i += 1) {
		const angle = (i * 2 * Math.PI) / teeth - Math.PI / 2;
		const r = i % 2 === 0 ? rOuter : rInner;
		sealPts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
	}

	return `
		<polygon points="${ptsAttr(ribbonLeft)}" fill="${rgb(pal.ribbonLeft)}" stroke="${strokeStr}" stroke-width="0.28" />
		<polygon points="${ptsAttr(ribbonRight)}" fill="${rgb(pal.ribbonRight)}" stroke="${strokeStr}" stroke-width="0.28" />
		<polygon points="${ptsAttr(sealPts)}" fill="${outerStr}" stroke="${strokeStr}" stroke-width="0.38" />
		<circle cx="${cx}" cy="${cy}" r="8.2" fill="none" stroke="${crestStr}" stroke-width="0.22" />
		<circle cx="${cx}" cy="${cy}" r="6.8" fill="${innerStr}" stroke="${crestStr}" stroke-width="0.38" />
		${buildRubElHizbSvg(cx, cy, 3.0, crestStr, 'none', crestStr, 0.52)}
	`;
}

/**
 * Membangun markup SVG 297mm x 210mm (full-bleed) untuk satu piagam penghargaan.
 * @param {Object} data
 * @param {number} sheetIndex
 * @returns {string}
 */
export function buildPiagamSheetSvg(data = {}, sheetIndex = 0) {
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

	const centerX = PAGE_W / 2;
	const uid = `pg${sheetIndex}_${Math.random().toString(36).slice(2, 7)}`;

	const ivory = rgb(PIAGAM_COLORS.ivory);
	const emeraldDark = rgb(PIAGAM_COLORS.emeraldDark);
	const emerald = rgb(PIAGAM_COLORS.emerald);
	const gold = rgb(PIAGAM_COLORS.gold);
	const goldBright = rgb(PIAGAM_COLORS.goldBright);
	const goldDeep = rgb(PIAGAM_COLORS.goldDeep);
	const goldAmber = rgb(PIAGAM_COLORS.goldAmber);
	const goldCream = rgb(PIAGAM_COLORS.goldCream);
	const zellijSubtle = rgb(PIAGAM_COLORS.zellijSubtle);
	const sideAccent = rgb(PIAGAM_COLORS.sideAccent);
	const plaqueInner = rgb(PIAGAM_COLORS.plaqueInner);
	const slateDark = rgb(PIAGAM_COLORS.slateDark);
	const slateBody = rgb(PIAGAM_COLORS.slateBody);
	const slateMuted = rgb(PIAGAM_COLORS.slateMuted);
	const slateMedium = rgb(PIAGAM_COLORS.slateMedium);
	const slateLine = rgb(PIAGAM_COLORS.slateLine);

	// Zellij pattern grid (16.4mm tiles centered inside page)
	const tileSize = 16.4;
	const cols = Math.floor((PAGE_W - 24) / tileSize);
	const rows = Math.floor((PAGE_H - 24) / tileSize);
	const zStartX = (PAGE_W - cols * tileSize) / 2;
	const zStartY = (PAGE_H - rows * tileSize) / 2;
	const starPts = [
		[50, 7], [37, 20], [20, 20], [20, 37], [7, 50], [20, 63], [20, 80], [37, 80],
		[50, 93], [63, 80], [80, 80], [80, 63], [93, 50], [80, 37], [80, 20], [63, 20],
	];
	const zellijPolylines = [
		[[43, 0], [50, 7], [57, 0]],
		[[43, 100], [50, 93], [57, 100]],
		[[0, 43], [7, 50], [0, 57]],
		[[100, 43], [93, 50], [100, 57]],
		[[43, 0], [33, 10], [10, 10], [10, 33], [0, 43]],
		[[57, 0], [67, 10], [90, 10], [90, 33], [100, 43]],
		[[43, 100], [33, 90], [10, 90], [10, 67], [0, 57]],
		[[57, 100], [67, 90], [90, 90], [90, 67], [100, 57]],
	];

	const logoKiri = school.logo_kiri || DEFAULT_LOGO_KIRI;
	const logoKanan = data.logoKanan || PIAGAM_LOGO_KANAN;

	const kementerianText = String(school.kementerian || 'YAYASAN AL-ISHLAH KUALA GADING').toUpperCase();
	const namaSekolahText = String(school.nama_sekolah || 'SMP IT TEBUIRENG 4 AL-ISHLAH').toUpperCase();
	const alamatTeks = school.alamat || school.alamat_sekolah || '';
	const akreditasiTeks = school.akreditasi || 'B';
	const subHeaderText = `${alamatTeks} • NPSN: ${school.npsn || '69953165'} • Akreditasi: ${akreditasiTeks}`;
	const subHeaderFontPt = subHeaderText.length > 96 ? 5.8 : subHeaderText.length > 78 ? 6.3 : 6.9;

	const namaSiswaUpper = String(siswa.nama_lengkap || 'NAMA SISWA').toUpperCase();
	const namaFontPt = namaSiswaUpper.length > 34 ? 19.5 : namaSiswaUpper.length > 26 ? 21.5 : 24;
	const namaDividerWidth = Math.min(PAGE_W - 96, Math.max(116, namaSiswaUpper.length * 4.9 + 22));
	const halfDivider = namaDividerWidth / 2;

	// Plakat Juara
	const plaqueFontPt = juaraLabel.length > 26 ? 13.5 : 15;
	const plaqueW = Math.min(146, Math.max(108, juaraLabel.length * (plaqueFontPt > 14 ? 4.35 : 3.85) + 28));
	const plaqueH = 12.2;
	const yTopPlaque = 104.2;
	const yBPlaque = yTopPlaque + plaqueH;
	const yMidPlaque = yTopPlaque + plaqueH / 2;
	const bev = 3.2;
	const xLPlaque = centerX - plaqueW / 2;
	const xRPlaque = centerX + plaqueW / 2;
	const ins = 1.05;
	const emblemOffset = plaqueW / 2 + 8;
	const lineStart = emblemOffset + 6.5;
	const lineEnd = emblemOffset + 22;

	const outerPlaquePts = [
		[xLPlaque + bev, yTopPlaque],
		[xRPlaque - bev, yTopPlaque],
		[xRPlaque, yTopPlaque + bev],
		[xRPlaque, yBPlaque - bev],
		[xRPlaque - bev, yBPlaque],
		[xLPlaque + bev, yBPlaque],
		[xLPlaque, yBPlaque - bev],
		[xLPlaque, yTopPlaque + bev],
	];
	const innerPlaquePts = [
		[xLPlaque + bev + ins * 0.4, yTopPlaque + ins],
		[xRPlaque - bev - ins * 0.4, yTopPlaque + ins],
		[xRPlaque - ins, yTopPlaque + bev + ins * 0.4],
		[xRPlaque - ins, yBPlaque - bev - ins * 0.4],
		[xRPlaque - bev - ins * 0.4, yBPlaque - ins],
		[xLPlaque + bev + ins * 0.4, yBPlaque - ins],
		[xLPlaque + ins, yBPlaque - bev - ins * 0.4],
		[xLPlaque + ins, yTopPlaque + bev + ins * 0.4],
	];

	// Ledger Nilai
	const hasStats = data.rataRata !== undefined && data.rataRata !== null;
	const hasTotal = data.totalNilai !== undefined && data.totalNilai !== null && String(data.totalNilai).trim() !== '';
	const ledgerW = hasTotal ? 84 : 48;
	const ledgerH = 12;
	const ledgerY = 134;
	const ledgerB = ledgerY + ledgerH;
	const ledgerXL = centerX - ledgerW / 2;
	const ledgerXR = centerX + ledgerW / 2;

	const formatAvg = (val) => {
		const num = Number(String(val).replace(',', '.'));
		return Number.isFinite(num) ? num.toFixed(2).replace('.', ',') : String(val);
	};
	const formatTotal = (val) => {
		const num = Number(val);
		return Number.isFinite(num) ? num.toLocaleString('id-ID') : String(val);
	};

	const semesterLabel = semester === '2' ? '2 (Genap)' : semester === '1' ? '1 (Ganjil)' : semester;
	const dateLine = `${tempatPiagam}, ${tanggalPiagam}`;
	const signY = 161.5;
	const leftSignX = 68;
	const rightSignX = PAGE_W - 68;
	const leftLineHalf = Math.max(19, Math.min(34, leftName.length * 0.88 + 3));
	const rightLineHalf = Math.max(19, Math.min(34, namaKepsek.length * 0.88 + 3));
	const subLineGap = 54.5;

	return `<svg class="piagam-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="297mm" height="210mm">
	<defs>
		<pattern id="zellij-${uid}" x="${zStartX.toFixed(3)}" y="${zStartY.toFixed(3)}" width="${tileSize}" height="${tileSize}" patternUnits="userSpaceOnUse" viewBox="0 0 100 100">
			<polygon points="${ptsAttr(starPts)}" fill="none" stroke="${zellijSubtle}" stroke-width="4.5" stroke-linejoin="miter" />
			${zellijPolylines
				.map((pl) => `<polyline points="${ptsAttr(pl)}" fill="none" stroke="${zellijSubtle}" stroke-width="4.5" stroke-linejoin="miter" />`)
				.join('')}
		</pattern>
		<g id="corner-${uid}">
			${buildSlimIslamicCornerInnerSvg()}
		</g>
	</defs>

	<!-- 1. Kertas Warm Ivory Full-Bleed (oversized bleed agar nol sisa putih) -->
	<rect x="-3" y="-3" width="${PAGE_W + 6}" height="${PAGE_H + 6}" fill="${ivory}" />

	<!-- 2. Pola Latar Zellij 8-Lipat -->
	<rect x="${zStartX.toFixed(3)}" y="${zStartY.toFixed(3)}" width="${(cols * tileSize).toFixed(3)}" height="${(rows * tileSize).toFixed(3)}" fill="url(#zellij-${uid})" />

	<!-- 3. Bingkai Ganda Emerald-Gold & Garis Aksen Samping -->
	<rect x="6.5" y="6.5" width="${PAGE_W - 13}" height="${PAGE_H - 13}" fill="none" stroke="${emeraldDark}" stroke-width="1.05" />
	<rect x="8.5" y="8.5" width="${PAGE_W - 17}" height="${PAGE_H - 17}" fill="none" stroke="${gold}" stroke-width="0.65" />
	<rect x="10.2" y="10.2" width="${PAGE_W - 20.4}" height="${PAGE_H - 20.4}" fill="none" stroke="${emerald}" stroke-width="0.32" />
	<line x1="12.8" y1="32" x2="12.8" y2="${PAGE_H - 32}" stroke="${sideAccent}" stroke-width="0.5" />
	<line x1="${PAGE_W - 12.8}" y1="32" x2="${PAGE_W - 12.8}" y2="${PAGE_H - 32}" stroke="${sideAccent}" stroke-width="0.5" />

	<!-- 4. Keempat Sudut Geometris Islami Ramping -->
	<use href="#corner-${uid}" transform="translate(10.2, 10.2)" />
	<use href="#corner-${uid}" transform="translate(${PAGE_W - 10.2}, 10.2) scale(-1, 1)" />
	<use href="#corner-${uid}" transform="translate(10.2, ${PAGE_H - 10.2}) scale(1, -1)" />
	<use href="#corner-${uid}" transform="translate(${PAGE_W - 10.2}, ${PAGE_H - 10.2}) scale(-1, -1)" />

	<!-- 5. Watermark Monokrom Logo Sekolah -->
	${
		PIAGAM_WATERMARK_LOGO && PIAGAM_WATERMARK_LOGO.startsWith('data:image')
			? `<image href="${escapeXml(PIAGAM_WATERMARK_LOGO)}" x="${(centerX - 27).toFixed(2)}" y="${(PAGE_H / 2 - 32.8 + 4).toFixed(2)}" width="54" height="65.6" preserveAspectRatio="xMidYMid meet" />`
			: ''
	}

	<!-- 6. Kop Sekolah & Logo Kiri / Kanan -->
	${
		logoKiri && String(logoKiri).startsWith('data:image')
			? `<image href="${escapeXml(logoKiri)}" x="32.5" y="14.8" width="14.4" height="17.5" preserveAspectRatio="xMidYMid meet" />`
			: ''
	}
	${
		logoKanan && String(logoKanan).startsWith('data:image')
			? `<image href="${escapeXml(logoKanan)}" x="${(PAGE_W - 32.5 - 16.9).toFixed(2)}" y="14.8" width="16.9" height="17.5" preserveAspectRatio="xMidYMid meet" />`
			: ''
	}

	<text x="${centerX}" y="19.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(8.2)}" letter-spacing="0.55" fill="${emerald}">${escapeXml(kementerianText)}</text>
	<text x="${centerX}" y="25.8" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(16.5)}" letter-spacing="0.3" fill="${slateDark}">${escapeXml(namaSekolahText)}</text>
	<text x="${centerX}" y="30.8" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(subHeaderFontPt)}" fill="${slateMedium}">${escapeXml(subHeaderText)}</text>

	<line x1="29" y1="35.2" x2="${PAGE_W - 29}" y2="35.2" stroke="${gold}" stroke-width="0.48" />
	<line x1="43" y1="36.5" x2="${PAGE_W - 43}" y2="36.5" stroke="${emerald}" stroke-width="0.24" />
	${buildDiamondSvg(centerX, 35.85, 1.35, gold, emeraldDark, 0.28)}

	<!-- 7. Judul Piagam & Sub-judul -->
	<text x="${centerX}" y="49.5" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(27.5)}" letter-spacing="1.35" fill="${goldDeep}">PIAGAM PENGHARGAAN</text>
	<line x1="${centerX - subLineGap - 22}" y1="54.6" x2="${centerX - subLineGap}" y2="54.6" stroke="${emerald}" stroke-width="0.28" />
	<line x1="${centerX + subLineGap}" y1="54.6" x2="${centerX + subLineGap + 22}" y2="54.6" stroke="${emerald}" stroke-width="0.28" />
	<text x="${centerX}" y="55.6" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(7.8)}" letter-spacing="0.95" fill="${emerald}">APRESIASI PRESTASI AKADEMIK TERBAIK</text>
	<text x="${centerX}" y="61.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(8)}" fill="${slateMuted}">Nomor: ${escapeXml(nomorPiagam)}</text>

	<!-- 8. Pengantar, Nama Siswa & Identitas Editorial -->
	<text x="${centerX}" y="71" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(9.5)}" fill="${slateBody}">Dengan penuh rasa syukur dan bangga diberikan kepada:</text>
	<text x="${centerX}" y="81.5" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(namaFontPt)}" letter-spacing="0.35" fill="${slateDark}">${escapeXml(namaSiswaUpper)}</text>

	<line x1="${(centerX - halfDivider).toFixed(2)}" y1="85" x2="${centerX - 3}" y2="85" stroke="${gold}" stroke-width="0.45" />
	<line x1="${centerX + 3}" y1="85" x2="${(centerX + halfDivider).toFixed(2)}" y2="85" stroke="${gold}" stroke-width="0.45" />
	<line x1="${(centerX - halfDivider).toFixed(2)}" y1="85.9" x2="${centerX - 3}" y2="85.9" stroke="${emerald}" stroke-width="0.2" />
	<line x1="${centerX + 3}" y1="85.9" x2="${(centerX + halfDivider).toFixed(2)}" y2="85.9" stroke="${emerald}" stroke-width="0.2" />
	${buildDiamondSvg(centerX, 85.45, 1.05, gold)}

	<text x="${centerX}" y="92.2" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(8.8)}" fill="${slateBody}">NIS: ${escapeXml(siswa.nis || '-')}<tspan fill="${gold}">&#160;&#160;&#9670;&#160;&#160;</tspan>NISN: ${escapeXml(siswa.nisn || '-')}<tspan fill="${gold}">&#160;&#160;&#9670;&#160;&#160;</tspan>Rombel: ${escapeXml(kelas)}</text>

	<!-- 9. Plakat Chamfered Predikat Juara -->
	<text x="${centerX}" y="100.8" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(8)}" letter-spacing="0.8" fill="${slateMuted}">DITETAPKAN SEBAGAI</text>
	<line x1="${(centerX - lineEnd).toFixed(2)}" y1="${yMidPlaque}" x2="${(centerX - lineStart).toFixed(2)}" y2="${yMidPlaque}" stroke="${gold}" stroke-width="0.35" />
	<line x1="${(centerX + lineStart).toFixed(2)}" y1="${yMidPlaque}" x2="${(centerX + lineEnd).toFixed(2)}" y2="${yMidPlaque}" stroke="${gold}" stroke-width="0.35" />
	${buildRubElHizbSvg(centerX - emblemOffset, yMidPlaque, 2.0, goldAmber, goldCream, emerald, 0.35)}
	${buildRubElHizbSvg(centerX + emblemOffset, yMidPlaque, 2.0, goldAmber, goldCream, emerald, 0.35)}
	<polygon points="${ptsAttr(outerPlaquePts)}" fill="${emerald}" stroke="${goldBright}" stroke-width="0.58" />
	<polygon points="${ptsAttr(innerPlaquePts)}" fill="none" stroke="${plaqueInner}" stroke-width="0.22" />
	<text x="${centerX}" y="${(yMidPlaque + plaqueFontPt * 0.13).toFixed(2)}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(plaqueFontPt)}" letter-spacing="0.65" fill="${goldCream}">${escapeXml(juaraLabel)}</text>

	<!-- 10. Deskripsi Pencapaian & Score Ledger -->
	<text x="${centerX}" y="124.8" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(9.2)}" fill="${slateBody}">Atas ketekunan, kedisiplinan, akhlak mulia, dan pencapaian prestasi akademik gemilang pada</text>
	<text x="${centerX}" y="130.2" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(9.2)}" fill="${emeraldDark}">${escapeXml(`${kategoriLabel} • Semester ${semesterLabel} Tahun Ajaran ${tahunAjar}`)}</text>

	${
		hasStats
			? `
		<line x1="${ledgerXL}" y1="${ledgerY}" x2="${ledgerXR}" y2="${ledgerY}" stroke="${gold}" stroke-width="0.42" />
		<line x1="${ledgerXL}" y1="${ledgerB}" x2="${ledgerXR}" y2="${ledgerB}" stroke="${gold}" stroke-width="0.42" />
		<line x1="${ledgerXL}" y1="${ledgerY + 0.7}" x2="${ledgerXR}" y2="${ledgerY + 0.7}" stroke="${emerald}" stroke-width="0.18" />
		<line x1="${ledgerXL}" y1="${ledgerB - 0.7}" x2="${ledgerXR}" y2="${ledgerB - 0.7}" stroke="${emerald}" stroke-width="0.18" />
		${
			hasTotal
				? `
			<line x1="${centerX}" y1="${ledgerY + 2}" x2="${centerX}" y2="${ledgerB - 2}" stroke="${gold}" stroke-width="0.25" />
			<text x="${centerX - ledgerW / 4}" y="${ledgerY + 4.4}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(6.6)}" fill="${slateMuted}">NILAI RATA-RATA</text>
			<text x="${centerX + ledgerW / 4}" y="${ledgerY + 4.4}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(6.6)}" fill="${slateMuted}">TOTAL NILAI</text>
			<text x="${centerX - ledgerW / 4}" y="${ledgerY + 9.6}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(11.5)}" fill="${emeraldDark}">${escapeXml(formatAvg(data.rataRata))}</text>
			<text x="${centerX + ledgerW / 4}" y="${ledgerY + 9.6}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(11.5)}" fill="${goldDeep}">${escapeXml(formatTotal(data.totalNilai))}</text>
			`
				: `
			<text x="${centerX}" y="${ledgerY + 4.4}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(6.6)}" fill="${slateMuted}">NILAI RATA-RATA</text>
			<text x="${centerX}" y="${ledgerY + 9.6}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(11.5)}" fill="${emeraldDark}">${escapeXml(formatAvg(data.rataRata))}</text>
			`
		}
		`
			: ''
	}

	<text x="${centerX}" y="${hasStats ? 152.2 : 142.5}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-style="italic" font-size="${pt(8.8)}" fill="${slateMedium}">“Semoga ilmu yang diraih membawa keberkahan, menjadi teladan kebaikan, dan terus menginspirasi untuk meraih prestasi lebih tinggi.”</text>

	<!-- 11. Tanda Tangan & Segel Medali Peringkat Tengah -->
	<text x="${leftSignX}" y="${signY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(8.8)}" fill="${slateBody}">Mengetahui,</text>
	<text x="${leftSignX}" y="${signY + 4.4}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(8.8)}" fill="${emeraldDark}">${escapeXml(leftTitle)}</text>
	<text x="${leftSignX}" y="${signY + 24.5}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(10.2)}" fill="${slateDark}">${escapeXml(leftName)}</text>
	<line x1="${(leftSignX - leftLineHalf).toFixed(2)}" y1="${signY + 26}" x2="${(leftSignX + leftLineHalf).toFixed(2)}" y2="${signY + 26}" stroke="${slateLine}" stroke-width="0.22" />
	${leftId ? `<text x="${leftSignX}" y="${signY + 29.8}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(8)}" fill="${slateMedium}">${escapeXml(leftId)}</text>` : ''}

	${buildRankMedalSealSvg(centerX, signY + 11.5, juaraLabel)}

	<text x="${rightSignX}" y="${signY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(8.8)}" fill="${slateBody}">${escapeXml(dateLine)}</text>
	<text x="${rightSignX}" y="${signY + 4.4}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${pt(8.8)}" fill="${emeraldDark}">Kepala Sekolah,</text>
	<text x="${rightSignX}" y="${signY + 24.5}" text-anchor="middle" font-family="'Times New Roman', Georgia, serif" font-weight="700" font-size="${pt(10.2)}" fill="${slateDark}">${escapeXml(namaKepsek)}</text>
	<line x1="${(rightSignX - rightLineHalf).toFixed(2)}" y1="${signY + 26}" x2="${(rightSignX + rightLineHalf).toFixed(2)}" y2="${signY + 26}" stroke="${slateLine}" stroke-width="0.22" />
	${nipKepsek ? `<text x="${rightSignX}" y="${signY + 29.8}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="400" font-size="${pt(8)}" fill="${slateMedium}">${escapeXml(nipKepsek)}</text>` : ''}
</svg>`;
}

/**
 * Membangun dokumen HTML lengkap siap cetak browser (@page size: 297mm 210mm; margin: 0mm).
 * @param {Array<Object>} items
 * @param {Object} commonData
 * @param {string} documentTitle
 * @returns {string}
 */
export function buildPiagamPrintDocumentHtml(items = [], commonData = {}, documentTitle = 'Piagam_Penghargaan') {
	const sheets = (items || [])
		.map((item, idx) => {
			const merged = {
				...commonData,
				...item,
				schoolProfile: item?.schoolProfile || commonData?.schoolProfile,
			};
			return `<section class="piagam-sheet">${buildPiagamSheetSvg(merged, idx)}</section>`;
		})
		.join('\n');

	return `<!DOCTYPE html>
<html lang="id">
<head>
	<meta charset="utf-8" />
	<title>${escapeXml(documentTitle)}</title>
	<style>
		@page {
			size: 297mm 210mm;
			margin: 0mm !important;
		}
		*, *::before, *::after {
			box-sizing: border-box;
			-webkit-print-color-adjust: exact !important;
			print-color-adjust: exact !important;
			color-adjust: exact !important;
		}
		html, body {
			width: 297mm;
			margin: 0 !important;
			padding: 0 !important;
			background: #FFFCF5 !important;
			overflow: visible;
		}
		.piagam-sheet {
			width: 297mm;
			height: 210mm;
			margin: 0;
			padding: 0;
			background: #FFFCF5;
			overflow: hidden;
			page-break-after: always;
			break-after: page;
			page-break-inside: avoid;
			break-inside: avoid;
		}
		.piagam-sheet:last-child {
			page-break-after: auto;
			break-after: auto;
		}
		.piagam-svg {
			display: block;
			width: 297mm;
			height: 210mm;
		}
		@media screen {
			body {
				background: #e2e8f0;
				padding: 12px 0;
			}
			.piagam-sheet {
				margin: 0 auto 12px auto;
				box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
			}
		}
		@media print {
			html, body {
				width: 297mm !important;
				height: auto !important;
				margin: 0 !important;
				padding: 0 !important;
				background: #FFFCF5 !important;
			}
			.piagam-sheet {
				box-shadow: none !important;
				margin: 0 !important;
			}
		}
	</style>
</head>
<body>
${sheets}
</body>
</html>`;
}

function triggerHiddenIframePrint(html, docTitle) {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;

	const prevFrame = document.getElementById('piagam-browser-print-frame');
	if (prevFrame) {
		prevFrame.remove();
	}

	const iframe = document.createElement('iframe');
	iframe.id = 'piagam-browser-print-frame';
	iframe.setAttribute('aria-hidden', 'true');
	iframe.style.position = 'fixed';
	iframe.style.right = '0';
	iframe.style.bottom = '0';
	iframe.style.width = '0';
	iframe.style.height = '0';
	iframe.style.border = '0';
	iframe.style.opacity = '0';
	iframe.style.pointerEvents = 'none';
	document.body.appendChild(iframe);

	const prevTitle = document.title;
	if (docTitle) {
		document.title = docTitle;
	}

	const cleanup = () => {
		document.title = prevTitle;
		setTimeout(() => {
			if (iframe.parentNode) iframe.remove();
		}, 1500);
	};

	const frameWin = iframe.contentWindow;
	const frameDoc = iframe.contentDocument || frameWin?.document;
	if (!frameDoc || !frameWin) {
		cleanup();
		throw new Error('Browser tidak mendukung iframe print.');
	}

	frameDoc.open();
	frameDoc.write(html);
	frameDoc.close();

	let printed = false;
	const runPrint = () => {
		if (printed) return;
		printed = true;
		try {
			frameWin.addEventListener('afterprint', cleanup, { once: true });
			frameWin.focus();
			frameWin.print();
		} finally {
			setTimeout(cleanup, 60000);
		}
	};

	// Beri kesempatan image data-URI & SVG di dalam iframe selesai decode sebelum dialog print muncul
	setTimeout(() => {
		const imgs = Array.from(frameDoc.querySelectorAll('image, img'));
		Promise.all(
			imgs.map((el) => {
				if (typeof el.decode === 'function') {
					return el.decode().catch(() => {});
				}
				return Promise.resolve();
			})
		).finally(() => setTimeout(runPrint, 60));
	}, 80);
}

/**
 * Mencetak 1 lembar piagam langsung melalui dialog Print Browser (Full-Bleed A4 Landscape, Margin 0mm).
 * @param {Object} data
 */
export function printSinglePiagamBrowser(data = {}) {
	const filename = buildERaporExportFilename({
		prefix: `Piagam_${data.juaraLabel || 'Penghargaan'}`,
		kelas: data.kelas || data.siswa?.kelas || '',
		siswa: data.siswa?.nama_lengkap || 'Siswa',
		semester: data.semester,
		tahunAjaran: data.tahunAjaran,
		ext: 'pdf',
	}).replace(/\.pdf$/i, '');

	const html = buildPiagamPrintDocumentHtml([data], {}, filename);
	triggerHiddenIframePrint(html, filename);
}

/**
 * Mencetak banyak piagam sekaligus melalui dialog Print Browser (Full-Bleed A4 Landscape, Margin 0mm).
 * @param {Array<Object>} items
 * @param {Object} commonData
 */
export function printBatchPiagamBrowser(items = [], commonData = {}) {
	if (!items || items.length === 0) return;

	const titlePrefix = commonData.batchTitle || 'Koleksi_Piagam_Penghargaan';
	const filename = buildERaporExportFilename({
		prefix: titlePrefix,
		semester: commonData.semester,
		tahunAjaran: commonData.tahunAjaran,
		ext: 'pdf',
	}).replace(/\.pdf$/i, '');

	const html = buildPiagamPrintDocumentHtml(items, commonData, filename);
	triggerHiddenIframePrint(html, filename);
}
