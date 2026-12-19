/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
	decodeDataUrlImage,
	parseAppIconParams,
	renderAppIconPng,
} from '@/lib/appIconUtils';

describe('appIconUtils', () => {
	describe('parseAppIconParams', () => {
		it('uses safe defaults when query params are omitted or invalid', () => {
			expect(parseAppIconParams(new URLSearchParams())).toEqual({
				purpose: 'any',
				size: 512,
			});
			expect(parseAppIconParams(new URLSearchParams('purpose=unknown&size=abc'))).toEqual({
				purpose: 'any',
				size: 512,
			});
		});

		it('clamps size to [48, 1024] and defaults apple to 180', () => {
			expect(parseAppIconParams(new URLSearchParams('purpose=apple'))).toEqual({
				purpose: 'apple',
				size: 180,
			});
			expect(parseAppIconParams(new URLSearchParams('purpose=maskable&size=512'))).toEqual({
				purpose: 'maskable',
				size: 512,
			});
			expect(parseAppIconParams(new URLSearchParams('size=10'))).toEqual({
				purpose: 'any',
				size: 48,
			});
			expect(parseAppIconParams(new URLSearchParams('size=5000'))).toEqual({
				purpose: 'any',
				size: 1024,
			});
		});
	});

	describe('decodeDataUrlImage', () => {
		it('parses valid base64 data URLs and rejects invalid ones', () => {
			const encoded = Buffer.from('hello').toString('base64');
			const decoded = decodeDataUrlImage(`data:image/png;base64,${encoded}`);
			expect(decoded).not.toBeNull();
			expect(decoded.contentType).toBe('image/png');
			expect(decoded.buffer.toString()).toBe('hello');

			expect(decodeDataUrlImage('')).toBeNull();
			expect(decodeDataUrlImage('https://example.com/logo.png')).toBeNull();
			expect(decodeDataUrlImage('data:text/plain;base64,aGVsbG8=')).toBeNull();
		});
	});

	describe('renderAppIconPng', () => {
		const sampleLogoPath = path.join(process.cwd(), 'public', 'logo smp.png');
		const sampleBuffer = fs.readFileSync(sampleLogoPath);

		it('renders square transparent PNG for purpose=any', async () => {
			const out = await renderAppIconPng(sampleBuffer, { size: 192, purpose: 'any' });
			const meta = await sharp(out).metadata();

			expect(meta.format).toBe('png');
			expect(meta.width).toBe(192);
			expect(meta.height).toBe(192);
			expect(meta.hasAlpha).toBe(true);
		});

		it('renders opaque square PNG with safe-zone padding for purpose=maskable', async () => {
			const out = await renderAppIconPng(sampleBuffer, { size: 512, purpose: 'maskable' });
			const meta = await sharp(out).metadata();

			expect(meta.format).toBe('png');
			expect(meta.width).toBe(512);
			expect(meta.height).toBe(512);
			expect(meta.hasAlpha).toBe(false);

			// Top-left corner pixel must be solid white safe-zone padding
			const { data } = await sharp(out)
				.extract({ left: 0, top: 0, width: 1, height: 1 })
				.raw()
				.toBuffer({ resolveWithObject: true });
			expect(Array.from(data)).toEqual([255, 255, 255]);
		});

		it('renders opaque 180x180 PNG for purpose=apple', async () => {
			const out = await renderAppIconPng(sampleBuffer, { size: 180, purpose: 'apple' });
			const meta = await sharp(out).metadata();

			expect(meta.format).toBe('png');
			expect(meta.width).toBe(180);
			expect(meta.height).toBe(180);
			expect(meta.hasAlpha).toBe(false);
		});
	});
});
