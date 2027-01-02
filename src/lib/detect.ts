/**
 * Finds separate pieces lying on a plain mat, with no machine learning: estimate the mat's colour
 * from the photo's edges, mark every pixel that differs from it, clean up the mask and count the
 * connected regions. Works on a matte mat in a colour none of the pieces share, with the pieces
 * spread out. Touching pieces come out as one region; that is why the user confirms every piece.
 */

/** The shape of the browser's ImageData, so tests can pass plain objects. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray };

/** A detected piece. Position and size are fractions of the image, so they fit any display size. */
export type DetectedPiece = {
	id: string;
	x: number;
	y: number;
	w: number;
	h: number;
	/** Share of the image's area the piece covers. */
	area: number;
	/** Average colour of the piece's pixels as 6-digit hex, no `#`. */
	rgb: string;
};

export type Detection = {
	pieces: DetectedPiece[];
	/** The mat colour the detection assumed, as 6-digit hex. */
	background: string;
};

export type DetectOptions = {
	/** Smallest piece kept, as a share of the image's area. */
	minArea?: number;
	/** Largest piece kept, as a share of the image's area. */
	maxArea?: number;
};

const hex = (r: number, g: number, b: number) =>
	[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function percentile(values: number[], p: number): number {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

/** Samples a band around the edges, where the mat is most likely to show. */
function borderSamples({ width, height, data }: Pixels): [number, number, number][] {
	const band = Math.max(2, Math.round(Math.min(width, height) * 0.03));
	const step = Math.max(1, Math.round(Math.max(width, height) / 400));
	const out: [number, number, number][] = [];
	for (let y = 0; y < height; y += step) {
		for (let x = 0; x < width; x += step) {
			if (x >= band && x < width - band && y >= band && y < height - band) continue;
			const i = (y * width + x) * 4;
			out.push([data[i], data[i + 1], data[i + 2]]);
		}
	}
	return out;
}

/**
 * True when a pixel looks like the mat: close in colour, or the mat's colour in shadow (darker
 * but the same hue), which pieces cast on the mat under most lights.
 */
function makeIsBackground(bg: [number, number, number], threshold: number) {
	const [br, bgc, bb] = bg;
	const bSum = br + bgc + bb || 1;
	const cr = br / bSum;
	const cg = bgc / bSum;
	return (r: number, g: number, b: number) => {
		const dr = r - br;
		const dg = g - bgc;
		const db = b - bb;
		if (dr * dr + dg * dg + db * db <= threshold * threshold) return true;
		const sum = r + g + b;
		const ratio = sum / bSum;
		if (ratio < 0.6 || ratio >= 1 || sum === 0) return false;
		return Math.abs(r / sum - cr) < 0.025 && Math.abs(g / sum - cg) < 0.025;
	};
}

/** One 3×3 erosion (keep a pixel only if all neighbours are set) or dilation (set if any is). */
function morph(mask: Uint8Array, width: number, height: number, erode: boolean): Uint8Array {
	const out = new Uint8Array(mask.length);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let hit = erode ? 1 : 0;
			for (let dy = -1; dy <= 1 && hit === (erode ? 1 : 0); dy++) {
				const yy = y + dy;
				for (let dx = -1; dx <= 1; dx++) {
					const xx = x + dx;
					// Outside the image counts as neutral, so regions at the edge keep touching it.
					const outside = yy < 0 || yy >= height || xx < 0 || xx >= width;
					const v = outside ? (erode ? 1 : 0) : mask[yy * width + xx];
					if (erode && !v) {
						hit = 0;
						break;
					}
					if (!erode && v) {
						hit = 1;
						break;
					}
				}
			}
			out[y * width + x] = hit;
		}
	}
	return out;
}

/**
 * Marks every pixel that differs from the mat (1) or looks like the mat (0), after cleaning up
 * specks and small gaps. The mat's colour is estimated from the image's edges.
 */
export function foregroundMask(pixels: Pixels): { mask: Uint8Array; background: string } {
	const { width, height, data } = pixels;
	const total = width * height;
	const samples = borderSamples(pixels);
	const bg: [number, number, number] = [
		median(samples.map((s) => s[0])),
		median(samples.map((s) => s[1])),
		median(samples.map((s) => s[2]))
	];
	// Allow for the mat's own texture and uneven light, measured from the same edge samples.
	const noise = percentile(
		samples.map(([r, g, b]) => Math.hypot(r - bg[0], g - bg[1], b - bg[2])),
		0.9
	);
	const threshold = Math.min(90, Math.max(30, noise * 2.5));
	const isBackground = makeIsBackground(bg, threshold);

	let mask: Uint8Array = new Uint8Array(total);
	for (let i = 0; i < total; i++) {
		const j = i * 4;
		mask[i] = isBackground(data[j], data[j + 1], data[j + 2]) ? 0 : 1;
	}
	// Opening removes specks of noise; closing then fills small gaps such as stud highlights.
	mask = morph(morph(mask, width, height, true), width, height, false);
	mask = morph(morph(mask, width, height, false), width, height, true);

	return { mask, background: hex(...bg) };
}

/** Exported for splitting: one 3×3 erosion of a mask. */
export const erode = (mask: Uint8Array, width: number, height: number) =>
	morph(mask, width, height, true);

/** Exported for tapped pieces: fills gaps up to `by` pixels wide, such as highlights. */
export function fillGaps(mask: Uint8Array, width: number, height: number, by: number): Uint8Array {
	let out = mask;
	for (let i = 0; i < by; i++) out = morph(out, width, height, false);
	for (let i = 0; i < by; i++) out = morph(out, width, height, true);
	return out;
}

export function detectPieces(pixels: Pixels, options: DetectOptions = {}): Detection {
	const { width, height, data } = pixels;
	const total = width * height;
	const minArea = Math.max(8, (options.minArea ?? 0.00008) * total);
	const maxArea = (options.maxArea ?? 0.25) * total;

	const { mask, background } = foregroundMask(pixels);

	const labels = new Int32Array(total);
	const stack = new Int32Array(total);
	const found: (DetectedPiece & { cx: number; cy: number })[] = [];
	let next = 0;

	for (let start = 0; start < total; start++) {
		if (!mask[start] || labels[start]) continue;
		next++;
		let top = 0;
		stack[top++] = start;
		labels[start] = next;
		let area = 0;
		let minX = width;
		let minY = height;
		let maxX = 0;
		let maxY = 0;
		let sr = 0;
		let sg = 0;
		let sb = 0;
		while (top > 0) {
			const p = stack[--top];
			const x = p % width;
			const y = (p - x) / width;
			area++;
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
			sr += data[p * 4];
			sg += data[p * 4 + 1];
			sb += data[p * 4 + 2];
			for (let dy = -1; dy <= 1; dy++) {
				const yy = y + dy;
				if (yy < 0 || yy >= height) continue;
				for (let dx = -1; dx <= 1; dx++) {
					const xx = x + dx;
					if (xx < 0 || xx >= width) continue;
					const q = yy * width + xx;
					if (mask[q] && !labels[q]) {
						labels[q] = next;
						stack[top++] = q;
					}
				}
			}
		}

		if (area < minArea || area > maxArea) continue;
		// Regions running into the photo's edge are usually the table or the mat's own edge.
		const touchesEdge = minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1;
		const spansFar = maxX - minX > width * 0.5 || maxY - minY > height * 0.5;
		if (touchesEdge && (spansFar || area > total * 0.05)) continue;

		found.push({
			id: '',
			x: minX / width,
			y: minY / height,
			w: (maxX - minX + 1) / width,
			h: (maxY - minY + 1) / height,
			area: area / total,
			rgb: hex(sr / area, sg / area, sb / area),
			cx: (minX + maxX) / 2,
			cy: (minY + maxY) / 2
		});
	}

	// Reading order (rows of roughly a piece's height, then left to right) for "next piece".
	const rowHeight = Math.max(1, median(found.map((p) => p.h * height)));
	found.sort((a, b) => Math.floor(a.cy / rowHeight) - Math.floor(b.cy / rowHeight) || a.cx - b.cx);

	return {
		pieces: found.map((p, i) => ({
			id: `p${i + 1}`,
			x: p.x,
			y: p.y,
			w: p.w,
			h: p.h,
			area: p.area,
			rgb: p.rgb
		})),
		background
	};
}
