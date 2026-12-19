/** Browser-only: turns a camera or library file into a stored JPEG and pixels to analyse. */

/** Long side of the stored photo. Enough to zoom in on small pieces without filling storage. */
const STORE_SIZE = 2000;
/** Long side of the copy that piece detection reads. Keeps detection well under a second. */
const ANALYSE_SIZE = 640;

export type PreparedPhoto = { blob: Blob; width: number; height: number; pixels: ImageData };

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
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
