/**
 * Turning a segmentation model's raw masks into a clean set of pieces: where to prompt, which
 * masks to keep, and how to drop duplicates. Pure, so it can be tested without the model.
 *
 * Masks stay on the model's low-resolution grid (256 cells across the padded 1024-pixel input),
 * which is plenty to count and outline pieces and keeps phone memory use small.
 */
import type { DetectedPiece } from './detect';

export type Point = [number, number];

export type Mask = {
	/** 1 where the mask covers a cell, over the valid (unpadded) part of the grid. */
	cells: Uint8Array;
	/** Valid grid size: cells across and down. */
	w: number;
	h: number;
	/** The model's own confidence in the mask (predicted IoU). */
	score: number;
	area: number;
	box: { x0: number; y0: number; x1: number; y1: number };
};

/** An n × n grid of prompt points over an image, in image pixels. */
export function gridPoints(n: number, width: number, height: number): Point[] {
	const out: Point[] = [];
	for (let gy = 0; gy < n; gy++) {
		for (let gx = 0; gx < n; gx++) out.push([((gx + 0.5) * width) / n, ((gy + 0.5) * height) / n]);
	}
	return out;
}

/**
 * Prompt points inside each region the simple detector found: its centre, plus a small grid over
 * larger regions so each of several touching pieces gets a point. `spacing` is a share of the
 * image's long side; at most `perRegion` points per region.
 */
export function guidedPoints(
	regions: Pick<DetectedPiece, 'x' | 'y' | 'w' | 'h'>[],
	width: number,
	height: number,
	spacing = 0.035,
	perRegion = 9
): Point[] {
	const step = spacing * Math.max(width, height);
	const out: Point[] = [];
	for (const r of regions) {
		const rw = r.w * width;
		const rh = r.h * height;
		const nx = Math.max(1, Math.min(3, Math.floor(rw / step)));
		const ny = Math.max(1, Math.min(3, Math.floor(rh / step)));
		const pts: Point[] = [];
		for (let iy = 0; iy < ny; iy++) {
			for (let ix = 0; ix < nx; ix++) {
				pts.push([r.x * width + ((ix + 0.5) * rw) / nx, r.y * height + ((iy + 0.5) * rh) / ny]);
			}
		}
		out.push(...pts.slice(0, perRegion));
	}
	return out;
}

/**
 * Reads one mask from the model's logits (positive means inside). `offset` is where this mask's
 * grid starts in `logits`; `stride` is the full grid width (256); `w` × `h` is the valid part.
 */
export function maskFromLogits(
	logits: ArrayLike<number>,
	offset: number,
	stride: number,
	w: number,
	h: number,
	score: number
): Mask | null {
	const cells = new Uint8Array(w * h);
	let area = 0;
	let x0 = w;
	let y0 = h;
	let x1 = -1;
	let y1 = -1;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (logits[offset + y * stride + x] > 0) {
				cells[y * w + x] = 1;
				area++;
				if (x < x0) x0 = x;
				if (x > x1) x1 = x;
				if (y < y0) y0 = y;
				if (y > y1) y1 = y;
			}
		}
	}
	return area ? { cells, w, h, score, area, box: { x0, y0, x1, y1 } } : null;
}

/** Cells covered by both masks. */
export function overlap(a: Mask, b: Mask): number {
	if (a.box.x1 < b.box.x0 || b.box.x1 < a.box.x0 || a.box.y1 < b.box.y0 || b.box.y1 < a.box.y0)
		return 0;
	let n = 0;
	const x0 = Math.max(a.box.x0, b.box.x0);
	const x1 = Math.min(a.box.x1, b.box.x1);
	const y0 = Math.max(a.box.y0, b.box.y0);
	const y1 = Math.min(a.box.y1, b.box.y1);
	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) if (a.cells[y * a.w + x] && b.cells[y * b.w + x]) n++;
	}
	return n;
}

export type SelectOptions = {
	/** Lowest model confidence kept. */
	minScore?: number;
	/** Largest mask kept, as a share of the image: bigger ones are the mat or the table. */
	maxArea?: number;
	/** Smallest mask kept, in cells. */
	minCells?: number;
	/** Masks overlapping a kept one more than this (intersection over union) are duplicates. */
	duplicate?: number;
};

/**
 * Keeps one mask per piece: drops weak, tiny and huge masks, then duplicates (most confident
 * first), then any mask that mostly covers two or more kept masks (two pieces seen as one).
 */
export function selectMasks(masks: Mask[], options: SelectOptions = {}): Mask[] {
	const { minScore = 0.8, maxArea = 0.2, minCells = 4, duplicate = 0.6 } = options;
	const candidates = masks
		.filter((m) => m.score >= minScore && m.area >= minCells && m.area <= maxArea * m.w * m.h)
		.sort((a, b) => b.score - a.score || a.area - b.area);
	const kept: Mask[] = [];
	for (const m of candidates) {
		const dup = kept.some((k) => {
			const i = overlap(m, k);
			return i / (m.area + k.area - i) > duplicate;
		});
		if (!dup) kept.push(m);
	}
	return kept.filter((m) => {
		const inside = kept.filter((k) => k !== m && k.area < m.area && overlap(m, k) >= 0.8 * k.area);
		return inside.length < 2;
	});
}
