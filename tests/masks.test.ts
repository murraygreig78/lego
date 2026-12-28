import { describe, expect, it } from 'vitest';
import {
	gridPoints,
	guidedPoints,
	maskFromLogits,
	overlap,
	selectMasks,
	type Mask
} from '../src/lib/masks';

const W = 64;
const H = 48;

/** A mask covering a rectangle of cells on a W × H grid. */
function rect(x: number, y: number, w: number, h: number, score = 0.95): Mask {
	const logits = new Float32Array(W * H).fill(-1);
	for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) logits[yy * W + xx] = 1;
	return maskFromLogits(logits, 0, W, W, H, score)!;
}

describe('gridPoints', () => {
	it('spreads n × n points evenly', () => {
		const pts = gridPoints(2, 100, 50);
		expect(pts).toEqual([
			[25, 12.5],
			[75, 12.5],
			[25, 37.5],
			[75, 37.5]
		]);
	});
});

describe('guidedPoints', () => {
	it('puts one point in the middle of a small region', () => {
		expect(guidedPoints([{ x: 0.1, y: 0.1, w: 0.02, h: 0.02 }], 1000, 1000)).toEqual([[110, 110]]);
	});

	it('spreads points over a long region so each touching piece gets one', () => {
		const pts = guidedPoints([{ x: 0, y: 0, w: 0.12, h: 0.02 }], 1000, 1000);
		expect(pts).toHaveLength(3);
		expect(pts.map((p) => p[0])).toEqual([20, 60, 100]);
	});
});

describe('maskFromLogits', () => {
	it('reads only the valid part of a padded grid', () => {
		const stride = 8;
		const logits = new Float32Array(stride * stride).fill(1);
		const m = maskFromLogits(logits, 0, stride, 4, 3, 0.9)!;
		expect(m.area).toBe(12);
		expect(m.box).toEqual({ x0: 0, y0: 0, x1: 3, y1: 2 });
	});

	it('returns null for an empty mask', () => {
		expect(maskFromLogits(new Float32Array(16).fill(-1), 0, 4, 4, 4, 0.9)).toBeNull();
	});
});

describe('selectMasks', () => {
	it('drops weak, tiny and mat-sized masks', () => {
		const kept = selectMasks([
			rect(1, 1, 5, 5, 0.5),
			rect(10, 10, 1, 1),
			rect(0, 0, 60, 40),
			rect(20, 20, 5, 5)
		]);
		expect(kept).toHaveLength(1);
		expect(kept[0].box.x0).toBe(20);
	});

	it('keeps the more confident of two near-identical masks', () => {
		const kept = selectMasks([rect(10, 10, 8, 8, 0.9), rect(10, 10, 8, 9, 0.97)]);
		expect(kept).toHaveLength(1);
		expect(kept[0].score).toBe(0.97);
	});

	it('drops a mask of two touching pieces when both pieces have their own mask', () => {
		const kept = selectMasks([
			rect(10, 10, 8, 8, 0.92),
			rect(18, 10, 8, 8, 0.93),
			rect(10, 10, 16, 8, 0.96)
		]);
		expect(kept.map((m) => m.box.x0).sort((a, b) => a - b)).toEqual([10, 18]);
	});

	it('counts overlap in cells', () => {
		expect(overlap(rect(0, 0, 4, 4), rect(2, 2, 4, 4))).toBe(4);
		expect(overlap(rect(0, 0, 2, 2), rect(10, 10, 2, 2))).toBe(0);
	});
});
