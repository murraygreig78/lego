/**
 * Measuring a photographed piece's size and colour, and shortlisting the set's parts that match.
 * No machine learning and nothing leaves the phone:
 *
 * - Part sizes come from Rebrickable part names, which mostly give the footprint in studs
 *   ("Plate 2 x 3"). One stud is 8 mm.
 * - Each piece is measured as the tightest rotated rectangle around its outline, so a piece
 *   lying at an angle isn't measured too big.
 * - The photo's scale (mm per pixel) is fitted so the measured pieces best match the set's part
 *   sizes, so no ruler or printed mat is needed.
 * - The photo's colour balance is fitted so the pieces best match the set's colours, which
 *   corrects for warm or cool light.
 */
import type { ChecklistRow } from './checklist';
import { colourDistance, hexToRgb, rgbToLab } from './colour';
import { foregroundMask, type Pixels } from './detect';
import { label } from './split';

export const STUD_MM = 8;

/**
 * The outlines a part can show from above, in studs, short side first, read from its name. Empty
 * if the name gives no size. Technic pins, bushes and axles have standard lengths; wheels and
 * tyres are named in millimetres and may lie flat or stand up.
 */
export function partSizes(partName: string): [number, number][] {
	const sides = partName.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i);
	if (sides) {
		const a = Number(sides[1]);
		const b = Number(sides[2]);
		const short = Math.min(a, b);
		const long = Math.max(a, b);
		if (!short) return [];
		if (/^(tyre|tire|wheel)\b(?! arch)/i.test(partName)) {
			const d = long / STUD_MM;
			return [
				[d, d],
				[short / STUD_MM, d]
			];
		}
		return long > 48 ? [] : [[short, long]];
	}
	const axle = partName.match(/^Technic Axle (\d+(?:\.\d+)?)L?\b(?!\/)/i);
	if (axle) return [[0.6, Number(axle[1])]];
	if (/\d\/\d/.test(partName)) return []; // Half pins and bushes: no dependable length.
	if (/^Technic Bush\b/i.test(partName)) return [[0.9, 1]];
	if (/^Technic Pin Connector Round\b(?!.*1L)/i.test(partName)) return [[0.9, 2]];
	if (/^Technic (Axle )?Pin\b(?! Connector)/i.test(partName)) {
		return [[0.7, /\b(long|3L)\b/i.test(partName) ? 3 : 2]];
	}
	return [];
}

/** A part's usual outline in studs, short side first; null if its name gives none. */
export const studSize = (partName: string): [number, number] | null =>
	partSizes(partName)[0] ?? null;

type Point = [number, number];

/** Convex hull (monotone chain), counter-clockwise. */
function hull(points: Point[]): Point[] {
	const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	if (pts.length < 3) return pts;
	const cross = (o: Point, a: Point, b: Point) =>
		(a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
	const lower: Point[] = [];
	for (const p of pts) {
		while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0)
			lower.pop();
		lower.push(p);
	}
	const upper: Point[] = [];
	for (let i = pts.length - 1; i >= 0; i--) {
		const p = pts[i];
		while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0)
			upper.pop();
		upper.push(p);
	}
	return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Long and short side of the smallest rotated rectangle around pixel points. Sides count whole
 * pixels, so a single pixel measures 1 × 1.
 */
export function minAreaRect(points: Point[]): { long: number; short: number; angle: number } {
	const h = hull(points);
	if (h.length === 0) return { long: 0, short: 0, angle: 0 };
	let best = { area: Infinity, long: 0, short: 0, angle: 0 };
	const edges =
		h.length < 2
			? [0]
			: h.map((p, i) => {
					const q = h[(i + 1) % h.length];
					return Math.atan2(q[1] - p[1], q[0] - p[0]);
				});
	for (const angle of edges) {
		const c = Math.cos(angle);
		const s = Math.sin(angle);
		let minU = Infinity;
		let maxU = -Infinity;
		let minV = Infinity;
		let maxV = -Infinity;
		for (const [x, y] of h) {
			const u = x * c + y * s;
			const v = -x * s + y * c;
			minU = Math.min(minU, u);
			maxU = Math.max(maxU, u);
			minV = Math.min(minV, v);
			maxV = Math.max(maxV, v);
		}
		const a = maxU - minU + 1;
		const b = maxV - minV + 1;
		if (a * b < best.area)
			best = { area: a * b, long: Math.max(a, b), short: Math.min(a, b), angle };
	}
	return { long: best.long, short: best.short, angle: best.angle };
}

export type RegionMeasure = {
	/** Sides of the tightest rotated rectangle, in the given pixels. */
	long: number;
	short: number;
	/** Pixels inside the outline. */
	area: number;
	/** Average colour inside the outline. */
	rgb: string;
	/** True if the outline runs off the picture, so its size can't be trusted. */
	cutOff: boolean;
};

const hex = (r: number, g: number, b: number) =>
	[r, g, b]
		.map((v) =>
			Math.max(0, Math.min(255, Math.round(v)))
				.toString(16)
				.padStart(2, '0')
		)
		.join('');

/**
 * Measures the piece in a crop (some mat showing round it): the region under the centre, or the
 * nearest one if the centre is mat (a hole in a beam, or a tap just beside the piece).
 */
export function measureRegion(pixels: Pixels): RegionMeasure | null {
	const { mask } = foregroundMask(pixels);
	return measureMask(pixels, mask);
}

/** Measures the marked region under the centre of a picture, or the nearest one to it. */
export function measureMask(pixels: Pixels, mask: Uint8Array): RegionMeasure | null {
	const { width, height, data } = pixels;
	const { labels, areas } = label(mask, width, height);
	let target = labels[Math.floor(height / 2) * width + Math.floor(width / 2)];
	if (!target) {
		// Ignore crumbs; a piece covers at least this much of its own crop.
		const minArea = width * height * 0.004;
		let nearest = Infinity;
		for (let p = 0; p < labels.length; p++) {
			if (!labels[p] || areas[labels[p]] < minArea) continue;
			const x = p % width;
			const d = (x - width / 2) ** 2 + ((p - x) / width - height / 2) ** 2;
			if (d < nearest) {
				nearest = d;
				target = labels[p];
			}
		}
	}
	if (!target) return null;

	const edge: Point[] = [];
	// Median colour, per channel: stray mat pixels caught inside the outline can't skew it.
	const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
	let n = 0;
	for (let p = 0; p < labels.length; p++) {
		if (labels[p] !== target) continue;
		n++;
		hist[0][data[p * 4]]++;
		hist[1][data[p * 4 + 1]]++;
		hist[2][data[p * 4 + 2]]++;
		const x = p % width;
		const y = (p - x) / width;
		// Only boundary pixels can be on the hull.
		const inside =
			x > 0 &&
			y > 0 &&
			x < width - 1 &&
			y < height - 1 &&
			labels[p - 1] === target &&
			labels[p + 1] === target &&
			labels[p - width] === target &&
			labels[p + width] === target;
		if (!inside) edge.push([x, y]);
	}
	if (n < 4) return null;
	const { long, short } = minAreaRect(edge);
	const cutOff = edge.some(([x, y]) => x === 0 || y === 0 || x === width - 1 || y === height - 1);
	const median = (h: Uint32Array) => {
		let seen = 0;
		for (let v = 0; v < 256; v++) {
			seen += h[v];
			if (seen * 2 >= n) return v;
		}
		return 255;
	};
	return {
		long,
		short,
		area: n,
		rgb: hex(median(hist[0]), median(hist[1]), median(hist[2])),
		cutOff
	};
}

/** How far a measured size is from a part's footprint: 0 is exact, ln 2 is double. */
export function sizeError(longMm: number, shortMm: number, studs: [number, number]): number {
	const [s, l] = studs;
	return Math.abs(Math.log(longMm / (l * STUD_MM))) + Math.abs(Math.log(shortMm / (s * STUD_MM)));
}

export type ScaleFit = { mmPerPx: number; medianError: number };

/**
 * The mm-per-pixel scale at which the measured pieces best fit the set's footprints. Each piece
 * counts its closest footprint, capped so a few odd pieces (minifigures, mis-detections) can't
 * drag the fit. `range` bounds the answer to plausible phone heights.
 */
export function fitScale(
	measures: { long: number; short: number }[],
	footprints: [number, number][],
	range: [number, number] = [0.03, 1]
): ScaleFit | null {
	const usable = measures.filter((m) => m.long > 0 && m.short > 0);
	const sizes = [...new Map(footprints.map((f) => [f.join('x'), f])).values()];
	if (usable.length === 0 || sizes.length === 0) return null;
	const CAP = 0.8;
	const cost = (s: number) => {
		const errors = usable.map((m) =>
			Math.min(CAP, ...sizes.map((f) => sizeError(m.long * s, m.short * s, f)))
		);
		return { total: errors.reduce((a, e) => a + e, 0), errors };
	};
	// Candidate scales: every piece matched to every footprint by its long side, within range.
	const candidates = new Set<number>();
	for (const m of usable) {
		for (const [, l] of sizes) {
			const s = (l * STUD_MM) / m.long;
			if (s >= range[0] && s <= range[1]) candidates.add(Number(s.toPrecision(4)));
		}
	}
	let best: { s: number; total: number; errors: number[] } | null = null;
	for (const s of candidates) {
		const c = cost(s);
		if (!best || c.total < best.total) best = { s, ...c };
	}
	if (!best) return null;
	const sorted = [...best.errors].sort((a, b) => a - b);
	return { mmPerPx: best.s, medianError: sorted[Math.floor(sorted.length / 2)] };
}

export type Gains = [number, number, number];

/** Applies per-channel colour gains to a hex colour. */
export function applyGains(rgb: string, [gr, gg, gb]: Gains): string {
	const [r, g, b] = hexToRgb(rgb);
	return hex(r * gr, g * gg, b * gb);
}

/**
 * Per-channel gains that bring photographed colours closest to the set's palette (a simple white
 * balance): match each colour to its nearest palette colour, refit, repeat.
 */
export function fitGains(colours: string[], palette: string[]): Gains {
	let gains: Gains = [1, 1, 1];
	if (colours.length === 0 || palette.length === 0) return gains;
	const paletteLab = palette.map((p) => ({ rgb: hexToRgb(p), lab: rgbToLab(hexToRgb(p)) }));
	for (let round = 0; round < 6; round++) {
		const num = [0, 0, 0];
		const den = [0, 0, 0];
		for (const colour of colours) {
			const raw = hexToRgb(colour);
			const lab = rgbToLab(hexToRgb(applyGains(colour, gains)));
			let nearest = paletteLab[0];
			let bestD = Infinity;
			for (const p of paletteLab) {
				const d = Math.hypot(lab[0] - p.lab[0], lab[1] - p.lab[1], lab[2] - p.lab[2]);
				if (d < bestD) {
					bestD = d;
					nearest = p;
				}
			}
			for (let c = 0; c < 3; c++) {
				num[c] += raw[c] * nearest.rgb[c];
				den[c] += raw[c] * raw[c];
			}
		}
		gains = [0, 1, 2].map((c) =>
			den[c] ? Math.min(2, Math.max(0.5, num[c] / den[c])) : 1
		) as Gains;
	}
	return gains;
}

export type PieceReading = {
	/** Photographed colour, already light-corrected if wanted. */
	rgb: string;
	/** Measured size in mm, if the scale is known. */
	longMm?: number;
	shortMm?: number;
};

/** Penalty for a part with no size in its name, or a piece with no measured size. */
const UNKNOWN_SIZE = 1;

/**
 * Score for how well a part matches a reading; lower is better. Colour difference counts one
 * point per 10 ΔE; size counts four points per doubling. Weights are first guesses for the
 * shortlist test to check.
 */
export function matchScore(row: ChecklistRow, reading: PieceReading, useSize: boolean): number {
	const colour = colourDistance(reading.rgb, row.colorRgb) / 10;
	if (!useSize) return colour;
	const { longMm, shortMm } = reading;
	const sizes = partSizes(row.partName);
	if (!sizes.length || !longMm || !shortMm) return colour + UNKNOWN_SIZE;
	return colour + 4 * Math.min(...sizes.map((size) => sizeError(longMm, shortMm, size)));
}

/** The set's parts ordered best match first. */
export function shortlist(rows: ChecklistRow[], reading: PieceReading, useSize: boolean) {
	return rows
		.map((row) => ({ row, score: matchScore(row, reading, useSize) }))
		.sort((a, b) => a.score - b.score || a.row.partName.localeCompare(b.row.partName))
		.map((r) => r.row);
}

/** 1-based position of a row in a list, or Infinity if absent. */
export function rankOf(rows: ChecklistRow[], key: string): number {
	const i = rows.findIndex((r) => r.key === key);
	return i < 0 ? Infinity : i + 1;
}

export type RankStats = { n: number; top1: number; top3: number; top10: number; median: number };

export function rankStats(ranks: number[]): RankStats {
	const sorted = [...ranks].sort((a, b) => a - b);
	const share = (k: number) =>
		ranks.length ? ranks.filter((r) => r <= k).length / ranks.length : 0;
	return {
		n: ranks.length,
		top1: share(1),
		top3: share(3),
		top10: share(10),
		median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
	};
}
