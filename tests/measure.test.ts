import { describe, expect, it } from 'vitest';
import { buildChecklist, type InventoryLine } from '../src/lib/checklist';
import type { Pixels } from '../src/lib/detect';
import {
	applyGains,
	fitGains,
	fitScale,
	measureRegion,
	minAreaRect,
	rankOf,
	rankStats,
	shortlist,
	sizeError,
	studSize
} from '../src/lib/measure';

const line = (over: Partial<InventoryLine>): InventoryLine => ({
	partNum: '3001',
	partName: 'Brick 2 x 4',
	imgUrl: null,
	colorId: 4,
	colorName: 'Red',
	colorRgb: 'C91A09',
	isTrans: false,
	quantity: 1,
	isSpare: false,
	elementId: null,
	...over
});

/** All pixel centres of a w × h rectangle rotated by `deg` around (cx, cy). */
function rotatedRect(w: number, h: number, deg: number, cx = 100, cy = 100): [number, number][] {
	const a = (deg * Math.PI) / 180;
	const out: [number, number][] = [];
	for (let y = -h / 2 + 0.5; y < h / 2; y++) {
		for (let x = -w / 2 + 0.5; x < w / 2; x++) {
			out.push([
				Math.round(cx + x * Math.cos(a) - y * Math.sin(a)),
				Math.round(cy + x * Math.sin(a) + y * Math.cos(a))
			]);
		}
	}
	return out;
}

describe('studSize', () => {
	it('reads the footprint from the part name, short side first', () => {
		expect(studSize('Plate 2 x 3')).toEqual([2, 3]);
		expect(studSize('Brick 4 x 1')).toEqual([1, 4]);
		expect(studSize('Brick 1 x 2 x 3')).toEqual([1, 2]);
		expect(studSize('Slope 45° 2 x 1 Double')).toEqual([1, 2]);
		expect(studSize('Tile Round 1 x 1')).toEqual([1, 1]);
	});

	it('returns null when the name has no size', () => {
		expect(studSize('Minifig Torso')).toBeNull();
		expect(studSize('Technic Axle and Pin Connector Angled')).toBeNull();
	});
});

describe('minAreaRect', () => {
	it('measures an upright rectangle', () => {
		const r = minAreaRect(rotatedRect(40, 20, 0));
		expect(r.long).toBeCloseTo(40, 0);
		expect(r.short).toBeCloseTo(20, 0);
	});

	it('measures a rotated rectangle by its own sides, not its bounding box', () => {
		const r = minAreaRect(rotatedRect(40, 20, 30));
		expect(r.long).toBeGreaterThan(38);
		expect(r.long).toBeLessThan(43);
		expect(r.short).toBeGreaterThan(18);
		expect(r.short).toBeLessThan(23);
	});
});

describe('measureRegion', () => {
	it('measures the piece under the centre of a crop, and its colour', () => {
		const width = 120;
		const height = 120;
		const data = new Uint8ClampedArray(width * height * 4);
		for (let i = 0; i < width * height; i++) data.set([150, 185, 215, 255], i * 4);
		for (const [x, y] of rotatedRect(48, 24, 20, 60, 60))
			data.set([200, 20, 10], (y * width + x) * 4);
		const m = measureRegion({ width, height, data } satisfies Pixels);
		expect(m).not.toBeNull();
		expect(m!.long).toBeGreaterThan(45);
		expect(m!.long).toBeLessThan(52);
		expect(m!.short).toBeGreaterThan(21);
		expect(m!.short).toBeLessThan(28);
		expect(m!.rgb).toBe('c8140a');
	});
});

describe('fitScale', () => {
	it('recovers the scale from pieces of known sizes', () => {
		// At 0.2 mm per pixel, a 1 x 2 is 40 × 80 px and a 2 x 4 is 80 × 160 px.
		const measures = [
			{ long: 80, short: 40 },
			{ long: 160, short: 80 },
			{ long: 40, short: 40 },
			{ long: 120, short: 40 }
		];
		const fit = fitScale(measures, [
			[1, 2],
			[2, 4],
			[1, 1],
			[1, 3]
		]);
		expect(fit!.mmPerPx).toBeCloseTo(0.2, 2);
		expect(fit!.medianError).toBeLessThan(0.05);
	});

	it('is not thrown by an odd piece', () => {
		const measures = [
			{ long: 80, short: 40 },
			{ long: 80, short: 40 },
			{ long: 40, short: 40 },
			{ long: 300, short: 37 } // a minifigure accessory, say
		];
		expect(
			fitScale(measures, [
				[1, 2],
				[1, 1]
			])!.mmPerPx
		).toBeCloseTo(0.2, 2);
	});

	it('returns null with nothing to fit', () => {
		expect(fitScale([], [[1, 2]])).toBeNull();
		expect(fitScale([{ long: 10, short: 5 }], [])).toBeNull();
	});
});

describe('fitGains', () => {
	it('undoes a warm colour cast', () => {
		// Mid-tone colours, so the cast doesn't clip any channel at 255.
		const palette = ['C91A09', '0055BF', '6C6E68', 'A0A5A9', '237841', 'A95500'];
		const warm: [number, number, number] = [1.1, 1, 0.8];
		const photographed = palette.map((p) => applyGains(p, warm));
		const gains = fitGains(photographed, palette);
		expect(gains[0]).toBeCloseTo(1 / 1.1, 1);
		expect(gains[2]).toBeCloseTo(1 / 0.8, 1);
	});
});

describe('shortlist', () => {
	const rows = buildChecklist([
		line({ partNum: '3023', partName: 'Plate 1 x 2' }),
		line({ partNum: '3710', partName: 'Plate 1 x 4' }),
		line({ partNum: '3001', partName: 'Brick 2 x 4' }),
		line({
			partNum: '3023',
			partName: 'Plate 1 x 2',
			colorId: 1,
			colorName: 'Blue',
			colorRgb: '0055BF'
		})
	]);

	it('ranks by colour alone when size is off', () => {
		const ranked = shortlist(rows, { rgb: 'c0200f' }, false);
		expect(ranked.at(-1)!.colorName).toBe('Blue');
	});

	it('uses size to pick the right part among same-coloured parts', () => {
		const reading = { rgb: 'c0200f', longMm: 31, shortMm: 8.4 };
		expect(rankOf(shortlist(rows, reading, true), '3710:4')).toBe(1);
		expect(rankOf(shortlist(rows, reading, false), '3710:4')).toBeGreaterThan(1);
	});

	it('scores a size match near zero and a doubled size at ln 2 per side', () => {
		expect(sizeError(16, 8, [1, 2])).toBeCloseTo(0, 5);
		expect(sizeError(32, 8, [1, 2])).toBeCloseTo(Math.LN2, 5);
	});
});

describe('rankStats', () => {
	it('summarises where the right part landed', () => {
		expect(rankStats([1, 2, 5, 12, Infinity])).toEqual({
			n: 5,
			top1: 0.2,
			top3: 0.4,
			top10: 0.6,
			median: 5
		});
	});
});
