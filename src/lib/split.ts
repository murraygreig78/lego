/**
 * Splits one detected region that the user says holds several pieces. Two attempts, no machine
 * learning:
 *
 * 1. Shape: shrink the region step by step until it falls apart into the requested number of
 *    parts (pieces joined by a narrow neck separate early), then grow each part back over the
 *    region.
 * 2. Colour: group the region's pixels into as many distinct colours as pieces, for touching
 *    pieces of different colours.
 *
 * Returns null when neither works (same-colour pieces pressed flat together); the caller then
 * divides the outline evenly.
 */
import { erode, foregroundMask, type Pixels } from './detect';

/** A part of the region, as fractions of the pixels given. */
export type SplitBox = { x: number; y: number; w: number; h: number; rgb: string };

const hex = (r: number, g: number, b: number) =>
	[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** Labels 8-connected regions of a mask. Labels start at 1; `areas[label]` is each size. */
export function label(mask: Uint8Array, width: number, height: number) {
	const labels = new Int32Array(mask.length);
	const stack = new Int32Array(mask.length);
	const areas = [0];
	for (let start = 0; start < mask.length; start++) {
		if (!mask[start] || labels[start]) continue;
		const id = areas.length;
		let top = 0;
		let area = 0;
		stack[top++] = start;
		labels[start] = id;
		while (top > 0) {
			const p = stack[--top];
			area++;
			const x = p % width;
			const y = (p - x) / width;
			for (let dy = -1; dy <= 1; dy++) {
				const yy = y + dy;
				if (yy < 0 || yy >= height) continue;
				for (let dx = -1; dx <= 1; dx++) {
					const xx = x + dx;
					if (xx < 0 || xx >= width) continue;
					const q = yy * width + xx;
					if (mask[q] && !labels[q]) {
						labels[q] = id;
						stack[top++] = q;
					}
				}
			}
		}
		areas.push(area);
	}
	return { labels, areas };
}

/** Labels of the `count` largest regions, or fewer if there aren't that many. */
function largest(areas: number[], count: number, minArea = 0): number[] {
	return areas
		.map((area, id) => ({ area, id }))
		.filter((r) => r.id > 0 && r.area >= minArea)
		.sort((a, b) => b.area - a.area)
		.slice(0, count)
		.map((r) => r.id);
}

/** Bounding box and average colour of each label in `owner`, in reading order. */
function boxes(owner: Int32Array, ids: number[], pixels: Pixels): SplitBox[] {
	const { width, height, data } = pixels;
	const stats = new Map(
		ids.map((id) => [id, { minX: width, minY: height, maxX: 0, maxY: 0, n: 0, r: 0, g: 0, b: 0 }])
	);
	for (let p = 0; p < owner.length; p++) {
		const s = stats.get(owner[p]);
		if (!s) continue;
		const x = p % width;
		const y = (p - x) / width;
		s.minX = Math.min(s.minX, x);
		s.maxX = Math.max(s.maxX, x);
		s.minY = Math.min(s.minY, y);
		s.maxY = Math.max(s.maxY, y);
		s.n++;
		s.r += data[p * 4];
		s.g += data[p * 4 + 1];
		s.b += data[p * 4 + 2];
	}
	return [...stats.values()]
		.filter((s) => s.n > 0)
		.map((s) => ({
			x: s.minX / width,
			y: s.minY / height,
			w: (s.maxX - s.minX + 1) / width,
			h: (s.maxY - s.minY + 1) / height,
			rgb: hex(s.r / s.n, s.g / s.n, s.b / s.n)
		}))
		.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
}

/** Grows seed labels outwards over the region, so each region pixel joins its nearest seed. */
function grow(region: Uint8Array, seeds: Int32Array, width: number, height: number): Int32Array {
	const owner = new Int32Array(seeds);
	const queue = new Int32Array(region.length);
	let head = 0;
	let tail = 0;
	for (let p = 0; p < owner.length; p++) if (owner[p]) queue[tail++] = p;
	while (head < tail) {
		const p = queue[head++];
		const x = p % width;
		const y = (p - x) / width;
		const near = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1];
		near.push(y < height - 1 ? p + width : -1);
		for (const q of near) {
			if (q >= 0 && region[q] && !owner[q]) {
				owner[q] = owner[p];
				queue[tail++] = q;
			}
		}
	}
	return owner;
}

function splitByShape(region: Uint8Array, regionArea: number, count: number, pixels: Pixels) {
	const { width, height } = pixels;
	const minPart = Math.max(4, regionArea * 0.03);
	let shrunk = region;
	for (let step = 0; step < 60; step++) {
		shrunk = erode(shrunk, width, height);
		const { labels, areas } = label(shrunk, width, height);
		const parts = largest(areas, count, minPart);
		if (parts.length >= count) {
			const seeds = new Int32Array(labels.length);
			for (let p = 0; p < labels.length; p++) if (parts.includes(labels[p])) seeds[p] = labels[p];
			return boxes(grow(region, seeds, width, height), parts, pixels);
		}
		if (areas.length === 1) return null; // shrunk to nothing without separating
	}
	return null;
}

function splitByColour(region: Uint8Array, regionArea: number, count: number, pixels: Pixels) {
	const { width, height, data } = pixels;
	const points: number[] = [];
	for (let p = 0; p < region.length; p++) if (region[p]) points.push(p);
	const rgb = (p: number): [number, number, number] => [
		data[p * 4],
		data[p * 4 + 1],
		data[p * 4 + 2]
	];
	const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

	// Start from far-apart colours (deterministic), then refine with k-means.
	const mean = [0, 1, 2].map(
		(c) => points.reduce((s, p) => s + data[p * 4 + c], 0) / points.length
	);
	const centres: number[][] = [];
	let from = mean;
	for (let k = 0; k < count; k++) {
		let best = points[0];
		let bestD = -1;
		for (const p of points) {
			const d = Math.min(dist(rgb(p), from), ...centres.map((c) => dist(rgb(p), c)));
			if (d > bestD) {
				bestD = d;
				best = p;
			}
		}
		centres.push(rgb(best));
		from = centres[0];
	}
	const cluster = new Int32Array(region.length);
	for (let round = 0; round < 10; round++) {
		const sums = centres.map(() => [0, 0, 0, 0]);
		for (const p of points) {
			const c = rgb(p);
			let k = 0;
			for (let j = 1; j < count; j++) if (dist(c, centres[j]) < dist(c, centres[k])) k = j;
			cluster[p] = k + 1;
			sums[k][0] += c[0];
			sums[k][1] += c[1];
			sums[k][2] += c[2];
			sums[k][3]++;
		}
		sums.forEach((s, k) => s[3] && (centres[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]));
	}

	// Accept only clearly different colours, each a real share of the region.
	for (let a = 0; a < count; a++) {
		for (let b = a + 1; b < count; b++) if (dist(centres[a], centres[b]) < 50) return null;
	}
	const owner = new Int32Array(region.length);
	const ids: number[] = [];
	for (let k = 1; k <= count; k++) {
		const own = new Uint8Array(region.length);
		for (const p of points) if (cluster[p] === k) own[p] = 1;
		const { labels, areas } = label(own, width, height);
		const [main] = largest(areas, 1, regionArea * 0.08);
		if (!main) return null;
		for (let p = 0; p < labels.length; p++) if (labels[p] === main) owner[p] = k;
		ids.push(k);
	}
	return boxes(owner, ids, pixels);
}

/**
 * Splits the main region in `pixels` (a crop around one detected piece, with some mat around it)
 * into `count` pieces, or returns null.
 */
export function splitRegion(pixels: Pixels, count: number): SplitBox[] | null {
	if (count < 2) return null;
	const { width, height } = pixels;
	const { mask } = foregroundMask(pixels);
	const { labels, areas } = label(mask, width, height);
	const [main] = largest(areas, 1);
	if (!main || areas[main] < count * 8) return null;
	const region = new Uint8Array(mask.length);
	for (let p = 0; p < labels.length; p++) if (labels[p] === main) region[p] = 1;

	return (
		splitByShape(region, areas[main], count, pixels) ??
		splitByColour(region, areas[main], count, pixels)
	);
}
