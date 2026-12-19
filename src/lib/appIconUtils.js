import sharp from 'sharp';

export const ICON_PRESETS = {
	any: {
		scale: 0.9,
		background: { r: 0, g: 0, b: 0, alpha: 0 },
		opaque: false,
	},
	maskable: {
		// Sisakan safe-zone ~19% per sisi agar tidak terpotong mask lingkaran/squircle launcher Android
		scale: 0.62,
		background: { r: 255, g: 255, b: 255, alpha: 1 },
		opaque: true,
	},
	apple: {
		// iOS tidak mendukung transparansi pada apple-touch-icon (diisi hitam oleh OS)
		scale: 0.8,
		background: { r: 255, g: 255, b: 255, alpha: 1 },
		opaque: true,
	},
};

const MIN_ICON_SIZE = 48;
const MAX_ICON_SIZE = 1024;

/**
 * Parsing aman query parameter `purpose` dan `size` untuk endpoint `/api/app-icon`.
 */
export function parseAppIconParams(searchParams) {
	const rawPurpose = String(searchParams?.get?.('purpose') || 'any')
		.trim()
		.toLowerCase();
	const purpose = Object.prototype.hasOwnProperty.call(ICON_PRESETS, rawPurpose) ? rawPurpose : 'any';

	const defaultSize = purpose === 'apple' ? 180 : 512;
	const rawSize = searchParams?.get?.('size');
	const parsedSize = rawSize ? Number.parseInt(rawSize, 10) : NaN;
	const size = Number.isFinite(parsedSize)
		? Math.min(MAX_ICON_SIZE, Math.max(MIN_ICON_SIZE, parsedSize))
		: defaultSize;

	return { purpose, size };
}

/**
 * Ekstrak buffer gambar dari data URL base64 (PNG, JPEG, WebP, SVG).
 */
export function decodeDataUrlImage(dataUrl) {
	if (!dataUrl || typeof dataUrl !== 'string') return null;
	const matches = dataUrl.match(/^data:(image\/[A-Za-z0-9.+-]+);base64,(.+)$/);
	if (!matches || matches.length !== 3) return null;

	const buffer = Buffer.from(matches[2], 'base64');
	if (!buffer.length) return null;

	return {
		contentType: matches[1],
		buffer,
	};
}

/**
 * Render buffer logo menjadi PNG persegi 1:1 sesuai ukuran & purpose PWA (`any`, `maskable`, `apple`).
 */
export async function renderAppIconPng(inputBuffer, { size = 512, purpose = 'any' } = {}) {
	const preset = ICON_PRESETS[purpose] || ICON_PRESETS.any;
	const targetSize = Math.min(MAX_ICON_SIZE, Math.max(MIN_ICON_SIZE, Math.round(size)));
	const innerSize = Math.max(1, Math.round(targetSize * preset.scale));

	const resizedLogo = await sharp(inputBuffer)
		.resize(innerSize, innerSize, {
			fit: 'contain',
			background: { r: 0, g: 0, b: 0, alpha: 0 },
		})
		.png()
		.toBuffer();

	let pipeline = sharp({
		create: {
			width: targetSize,
			height: targetSize,
			channels: 4,
			background: preset.background,
		},
	}).composite([{ input: resizedLogo, gravity: 'centre' }]);

	if (preset.opaque) {
		pipeline = pipeline.flatten({ background: preset.background }).removeAlpha();
	}

	return pipeline.png({ compressionLevel: 9 }).toBuffer();
}
