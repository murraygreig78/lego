/** Cutting a small picture of one piece out of the live camera view. */
import type { Box } from './brickognize';

export type Size = { width: number; height: number };
export type Square = { x: number; y: number; side: number };

/**
 * Where a tap on the view lands in the video, and how big the aiming square is there. The video
 * fills the view and is cropped to fit (CSS object-fit: cover), so it is scaled and centred.
 * The square is kept inside the video.
 */
export function aimInVideo(
	tap: { x: number; y: number },
	viewSide: number,
	view: Size,
	video: Size
): Square {
	const scale = Math.max(view.width / video.width, view.height / video.height);
	const side = Math.min(viewSide / scale, video.width, video.height);
	const left = (view.width - video.width * scale) / 2;
	const top = (view.height - video.height * scale) / 2;
	const clamp = (v: number, max: number) => Math.min(Math.max(0, v), max);
	return {
		x: clamp((tap.x - left) / scale - side / 2, video.width - side),
		y: clamp((tap.y - top) / scale - side / 2, video.height - side),
		side
	};
}

/** A square around a found piece with a little room, as pixels of a `size`-wide square picture. */
export function squareAround(box: Box, size: number, room = 1.25): Square {
	const side = Math.min(size, Math.max(box.w, box.h) * size * room);
	const at = (start: number, length: number) =>
		Math.min(Math.max(0, (start + length / 2) * size - side / 2), size - side);
	return { x: at(box.x, box.w), y: at(box.y, box.h), side };
}

/** Browser-only: draws a square of `source` onto a new canvas, never enlarging it. */
export function cutSquare(source: CanvasImageSource, from: Square, maxSide: number) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = Math.max(1, Math.round(Math.min(maxSide, from.side)));
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('This browser cannot read the camera picture.');
	ctx.drawImage(source, from.x, from.y, from.side, from.side, 0, 0, canvas.width, canvas.height);
	return canvas;
}

/**
 * Browser-only: a small canvas as a JPEG. Encodes at once: `toBlob` waits for the browser to be
 * idle, which took up to a second per picture while the camera was running.
 */
export function toJpeg(canvas: HTMLCanvasElement, quality: number): Blob {
	const encoded = atob(canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '');
	if (!encoded) throw new Error('Could not read the camera picture.');
	return new Blob([Uint8Array.from(encoded, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}
