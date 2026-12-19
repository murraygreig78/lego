import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/lib/detect';
import { splitRegion } from '../src/lib/split';

type Rgb = [number, number, number];
const MAT: Rgb = [150, 185, 215];

function mat(width: number, height: number): Pixels {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let i = 0; i < width * height; i++) data.set([...MAT, 255], i * 4);
	return { width, height, data };
}

function fill(px: Pixels, x: number, y: number, w: number, h: number, colour: Rgb) {
	for (let yy = y; yy < y + h; yy++) {
		for (let xx = x; xx < x + w; xx++) px.data.set(colour, (yy * px.width + xx) * 4);
	}
}

const RED: Rgb = [200, 20, 10];
const BLACK: Rgb = [30, 30, 30];

describe('splitRegion', () => {
	it('separates two same-colour pieces joined by a narrow neck', () => {
		const px = mat(160, 100);
		fill(px, 20, 30, 40, 40, RED);
		fill(px, 100, 30, 40, 40, RED);
		fill(px, 60, 48, 40, 4, RED); // where the two pieces touch
		const parts = splitRegion(px, 2);
		expect(parts).toHaveLength(2);
		const [left, right] = parts!;
		expect(left.x * 160).toBeLessThan(25);
		expect((left.x + left.w) * 160).toBeLessThan(90);
		expect((right.x + right.w) * 160).toBeGreaterThan(135);
		expect(right.x * 160).toBeGreaterThan(70);
	});

	it('separates touching pieces of different colours', () => {
		const px = mat(160, 100);
		fill(px, 30, 30, 50, 40, RED);
		fill(px, 80, 30, 50, 40, BLACK);
		const parts = splitRegion(px, 2);
		expect(parts).toHaveLength(2);
		expect(parts!.map((p) => p.rgb)).toEqual(['c8140a', '1e1e1e']);
		expect(parts![0].w * 160).toBeCloseTo(50, -1);
	});

	it('splits three pieces in a row', () => {
		const px = mat(220, 100);
		for (const x of [20, 90, 160]) fill(px, x, 30, 40, 40, RED);
		fill(px, 60, 48, 30, 4, RED);
		fill(px, 130, 48, 30, 4, RED);
		expect(splitRegion(px, 3)).toHaveLength(3);
	});

	it('gives up on same-colour pieces pressed flat together', () => {
		const px = mat(160, 100);
		fill(px, 30, 30, 50, 40, RED);
		fill(px, 80, 30, 50, 40, RED);
		expect(splitRegion(px, 2)).toBeNull();
	});

	it('needs at least two pieces', () => {
		const px = mat(100, 100);
		fill(px, 30, 30, 40, 40, RED);
		expect(splitRegion(px, 1)).toBeNull();
	});
});
