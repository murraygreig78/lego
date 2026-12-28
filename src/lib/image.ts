/** Browser-only: turns a camera or library file into a stored JPEG and pixels to analyse. */

/** Long side of the stored photo. Enough to zoom in on small pieces without filling storage. */
const STORE_SIZE = 2000;
/** Long side of the copy that piece detection reads. Keeps detection well under a second. */
const ANALYSE_SIZE = 640;

export type PreparedPhoto = { blob: Blob; width: number; height: number; pixels: ImageData };

export type Decoded = ImageBitmap | HTMLImageElement;

export async function decode(file: Blob): Promise<Decoded> {
	try {
		return await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		// Older Safari: fall back to an <img>, which also applies the photo's rotation.
		const url = URL.createObjectURL(file);
		try {
			const img = new Image();
			img.src = url;
			await img.decode();
			return img;
		} finally {
			URL.revokeObjectURL(url);
		}
	}
}

function draw(source: ImageBitmap | HTMLImageElement, longSide: number) {
	const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
	const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
	const scale = Math.min(1, longSide / Math.max(w, h));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(w * scale));
	canvas.height = Math.max(1, Math.round(h * scale));
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('This browser cannot read photos.');
	ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
	return { canvas, ctx };
}

export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
	let source: ImageBitmap | HTMLImageElement;
	try {
		source = await decode(file);
	} catch {
		throw new Error('Could not open that photo. Try a JPEG or PNG.');
	}
	const stored = draw(source, STORE_SIZE);
	const blob = await new Promise<Blob>((resolve, reject) =>
		stored.canvas.toBlob(
			(b) => (b ? resolve(b) : reject(new Error('Could not save the photo.'))),
			'image/jpeg',
			0.85
		)
	);
	const small = draw(source, ANALYSE_SIZE);
	const pixels = small.ctx.getImageData(0, 0, small.canvas.width, small.canvas.height);
	if ('close' in source) source.close();
	return { blob, width: stored.canvas.width, height: stored.canvas.height, pixels };
}

/** Long side of the crop that splitting reads. */
const SPLIT_SIZE = 360;

export type Frame = { x: number; y: number; w: number; h: number };

/**
 * Crops the stored photo around a piece, with mat showing on every side so the mat's colour can
 * be read again. Returns the pixels and where the crop sits, as fractions of the photo.
 */
export async function cropAround(
	blob: Blob,
	box: Frame,
	photoWidth: number,
	photoHeight: number
): Promise<{ pixels: ImageData; frame: Frame }> {
	const source = await decode(blob);
	try {
		return cropFrom(source, box, photoWidth, photoHeight);
	} finally {
		if ('close' in source) source.close();
	}
}

/**
 * Like `cropAround`, from a photo already decoded, so many pieces can be cropped from one decode.
 * `photoWidth` and `photoHeight` are the stored photo's size, which `source` must match.
 */
export function cropFrom(
	source: Decoded,
	box: Frame,
	photoWidth: number,
	photoHeight: number,
	longSide = SPLIT_SIZE
): { pixels: ImageData; frame: Frame; scale: number } {
	const margin = Math.max(box.w * photoWidth, box.h * photoHeight) * 0.3 + 8;
	const left = Math.max(0, box.x * photoWidth - margin);
	const top = Math.max(0, box.y * photoHeight - margin);
	const right = Math.min(photoWidth, (box.x + box.w) * photoWidth + margin);
	const bottom = Math.min(photoHeight, (box.y + box.h) * photoHeight + margin);
	const cw = right - left;
	const ch = bottom - top;
	const scale = Math.min(1, longSide / Math.max(cw, ch));

	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(cw * scale));
	canvas.height = Math.max(1, Math.round(ch * scale));
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('This browser cannot read photos.');
	ctx.drawImage(source, left, top, cw, ch, 0, 0, canvas.width, canvas.height);
	return {
		pixels: ctx.getImageData(0, 0, canvas.width, canvas.height),
		frame: {
			x: left / photoWidth,
			y: top / photoHeight,
			w: cw / photoWidth,
			h: ch / photoHeight
		},
		/** Crop pixels per stored-photo pixel. */
		scale: canvas.width / cw
	};
}
