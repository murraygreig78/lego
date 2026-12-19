import { describe, expect, it } from 'vitest';
import { detectPieces, type Pixels } from '../src/lib/detect';

type Rgb = [number, number, number];

/** A plain mat with optional seeded noise, so tests don't depend on Math.random. */
function mat(width: number, height: number, colour: Rgb, noise = 0): Pixels {
	const data = new Uint8ClampedArray(width * height * 4);
	let seed = 1;
	const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
	for (let i = 0; i < width * height; i++) {
		data[i * 4] = colour[0] + rand();
		data[i * 4 + 1] = colour[1] + rand();
		data[i * 4 + 2] = colour[2] + rand();
		data[i * 4 + 3] = 255;
	}
	return { width, height, data };
}

function fill(px: Pixels, x: number, y: number, w: number, h: number, colour: Rgb) {
	for (let yy = y; yy < y + h; yy++) {
		for (let xx = x; xx < x + w; xx++) {
			const i = (yy * px.width + xx) * 4;
			px.data[i] = colour[0];
			px.data[i + 1] = colour[1];
			px.data[i + 2] = colour[2];
		}
	}
}

const BLUE_MAT: Rgb = [150, 185, 215];

describe('detectPieces', () => {
	it('finds separate pieces on a plain mat', () => {
		const px = mat(200, 150, BLUE_MAT, 6);
		fill(px, 20, 20, 30, 15, [200, 20, 10]); // red
		fill(px, 120, 30, 20, 20, [240, 240, 240]); // white
		fill(px, 60, 100, 40, 12, [30, 30, 30]); // black
		const { pieces, background } = detectPieces(px);
		expect(pieces).toHaveLength(3);
		expect(background).toMatch(/^[0-9a-f]{6}$/);
	});

	it('gives positions as fractions of the image, in reading order', () => {
		const px = mat(200, 100, BLUE_MAT);
		fill(px, 150, 20, 20, 20, [200, 20, 10]);
		fill(px, 20, 20, 20, 20, [30, 30, 30]);
		const { pieces } = detectPieces(px);
		expect(pieces.map((p) => p.id)).toEqual(['p1', 'p2']);
		expect(pieces[0].x).toBeCloseTo(0.1, 2);
		expect(pieces[0].w).toBeCloseTo(0.1, 2);
		expect(pieces[0].h).toBeCloseTo(0.2, 2);
		expect(pieces[1].x).toBeCloseTo(0.75, 2);
	});

	it("reports each piece's average colour", () => {
		const px = mat(100, 100, BLUE_MAT);
		fill(px, 30, 30, 20, 20, [200, 20, 10]);
		expect(detectPieces(px).pieces[0].rgb).toBe('c8140a');
	});

	it('ignores specks smaller than the minimum size', () => {
		const px = mat(200, 200, BLUE_MAT);
		fill(px, 50, 50, 2, 2, [0, 0, 0]);
		fill(px, 100, 100, 20, 20, [0, 0, 0]);
		expect(detectPieces(px).pieces).toHaveLength(1);
	});

	it("ignores a piece's shadow on the mat", () => {
		const px = mat(200, 200, BLUE_MAT);
		const shadow: Rgb = BLUE_MAT.map((v) => Math.round(v * 0.75)) as Rgb;
		fill(px, 60, 60, 40, 40, shadow);
		fill(px, 55, 55, 30, 30, [200, 20, 10]);
		const { pieces } = detectPieces(px);
		expect(pieces).toHaveLength(1);
		expect(pieces[0].w * 200).toBeCloseTo(30, 0);
	});

	it('leaves out the table showing along an edge', () => {
		const px = mat(200, 200, BLUE_MAT);
		fill(px, 0, 0, 200, 15, [90, 60, 40]);
		fill(px, 100, 100, 20, 20, [200, 20, 10]);
		expect(detectPieces(px).pieces).toHaveLength(1);
	});

	it('counts touching pieces as one region', () => {
		const px = mat(200, 200, BLUE_MAT);
		fill(px, 50, 50, 20, 20, [200, 20, 10]);
		fill(px, 70, 50, 20, 20, [30, 30, 30]);
		expect(detectPieces(px).pieces).toHaveLength(1);
	});

	it('finds nothing on an empty mat', () => {
		expect(detectPieces(mat(120, 90, BLUE_MAT, 8)).pieces).toEqual([]);
	});
});
