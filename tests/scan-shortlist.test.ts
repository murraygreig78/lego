import { describe, expect, it } from 'vitest';
import { buildChecklist, type InventoryLine } from '../src/lib/checklist';
import type { Pixels } from '../src/lib/detect';
import { fitScale, partSizes, rankOf } from '../src/lib/measure';
import {
	measureTapped,
	rankTapped,
	summariseOutcomes,
	widthFromConfirmed
} from '../src/lib/scan-shortlist';

const line = (partNum: string, partName: string, colorRgb: string, colorId = 1): InventoryLine => ({
	partNum,
	partName,
	imgUrl: null,
	colorId,
	colorName: colorRgb,
	colorRgb,
	isTrans: false,
	quantity: 2,
	isSpare: false,
	elementId: null
});
const lines = [
	line('1', 'Brick 2 x 4', 'C91A09'),
	line('2', 'Plate 1 x 2', 'C91A09'),
	line('3', 'Plate 1 x 6', 'C91A09'),
	line('4', 'Brick 2 x 4', '0055BF', 2),
	line('5', 'Plate 2 x 3', '0055BF', 2)
];
const rows = buildChecklist(lines);

type Rect = { x: number; y: number; w: number; h: number; rgb: [number, number, number] };
function picture(width: number, height: number, rects: Rect[]): Pixels {
	const data = new Uint8ClampedArray(width * height * 4);
	for (let p = 0; p < width * height; p++) data.set([200, 190, 170, 255], p * 4);
	for (const r of rects)
		for (let y = r.y; y < r.y + r.h; y++)
			for (let x = r.x; x < r.x + r.w; x++) data.set([...r.rgb, 255], (y * width + x) * 4);
	return { width, height, data };
}
const red: [number, number, number] = [201, 26, 9];
const blue: [number, number, number] = [0, 85, 191];

describe('partSizes', () => {
	it('reads wheels and tyres as millimetres, lying flat or standing', () => {
		expect(partSizes('Tyre 43.2 x 22 ZR')).toEqual([
			[5.4, 5.4],
			[2.75, 5.4]
		]);
	});

	it('knows standard Technic lengths, but not half pins', () => {
		expect(partSizes('Technic Axle 5 with Stop')[0][1]).toBe(5);
		expect(partSizes('Technic Axle Pin with Friction Ridges Lengthwise')[0][1]).toBe(2);
		expect(partSizes('Technic Pin Long with Friction Ridges')[0][1]).toBe(3);
		expect(partSizes('Technic Bush')).toEqual([[0.9, 1]]);
		expect(partSizes('Technic Pin 1/2 without Friction Ridges')).toEqual([]);
		expect(partSizes('Technic Axle and Pin Connector Angled #3 - 157.5°')).toEqual([]);
	});
});

describe('scale of a real Technic photo', () => {
	it('is no longer thrown off by the tyre', () => {
		// Sizes the phone measured for the Dragster (42103), in units of that run's wrong "stud",
		// which was about three times too big: it read a 1 x 2 beam as 2.9 x 6.4.
		const measured = [
			[8.3, 9.1],
			[17.4, 20.1],
			[13.1, 15.1],
			[2.7, 3.8],
			[3.7, 8.9],
			[3.5, 6.9],
			[2.4, 6],
			[2.6, 6.4],
			[2.1, 6.2],
			[2.9, 6.4],
			[3.6, 6.3],
			[2.4, 3.8],
			[2.7, 6.1],
			[2.7, 6.6],
			[3.5, 4],
			[2.3, 4]
		].map(([short, long]) => ({ short, long }));
		const names = [
			'Tyre 43.2 x 22 ZR',
			'Wheel 30.4 x 20 without Pinholes, with Reinforced Rim',
			'Technic Bush',
			'Technic Pin Connector Round [Slotted]',
			'Technic Axle Pin with Friction Ridges Lengthwise',
			'Technic Beam 1 x 2 Thin',
			'Technic Pin with Friction Ridges Lengthwise and Center Slots'
		];
		const fit = fitScale(measured, names.flatMap(partSizes), [0.5, 16])!;
		const beam = 6.4 * (fit.mmPerPx / 8);
		expect(beam).toBeGreaterThan(1.7);
		expect(beam).toBeLessThan(2.4);
	});
});

describe('tapped piece', () => {
	it('keeps touching pieces of different colours apart', () => {
		const square = picture(160, 160, [
			{ x: 48, y: 64, w: 64, h: 32, rgb: red },
			{ x: 48, y: 96, w: 64, h: 32, rgb: blue }
		]);
		const piece = measureTapped(square, 0.4)!;
		expect(piece.long).toBeCloseTo(0.16, 2);
		expect(piece.short).toBeCloseTo(0.08, 2);
		expect(piece.rgb).toBe('c91a09');
	});

	it('uses colour alone until the scale is known, and finds nothing on a bare table', () => {
		const square = picture(160, 160, [{ x: 64, y: 72, w: 32, h: 16, rgb: blue }]);
		expect(rankTapped(rows, measureTapped(square, 0.4)!, null)[0].colorRgb).toBe('0055BF');
		expect(measureTapped(picture(160, 160, []), 0.4)).toBeNull();
	});

	it('ranks by size within a colour, and moves finished parts down', () => {
		const square = picture(160, 160, [{ x: 64, y: 72, w: 32, h: 16, rgb: red }]);
		const piece = measureTapped(square, 0.4)!;
		expect(piece.cutOff).toBe(false);
		expect(rankTapped(rows, piece, 200)[0].partName).toBe('Plate 1 x 2');
		const counted = buildChecklist(lines, { '1:1': 2 });
		expect(rankOf(rankTapped(counted, { ...piece, cutOff: true }, 200), '1:1')).toBe(3);
	});

	it('learns the scale from a confirmed piece, unless it was cut off or fits badly', () => {
		const piece = { rgb: 'C91A09', long: 0.16, short: 0.08, cutOff: false };
		expect(widthFromConfirmed(piece, 'Brick 2 x 4')).toBeCloseTo(200);
		expect(widthFromConfirmed({ ...piece, cutOff: true }, 'Brick 2 x 4')).toBeNull();
		expect(widthFromConfirmed(piece, 'Plate 1 x 6')).toBeNull();
		expect(widthFromConfirmed(piece, 'Minifig Torso')).toBeNull();
	});
});

it('summarises how scans were found', () => {
	const s = summariseOutcomes([
		{ phoneRank: 1, sized: true },
		{ phoneRank: 0, sized: false, onlineRank: 1 },
		{ phoneRank: 12, sized: true, onlineRank: 0 }
	]);
	expect(s.phone).toMatchObject({ n: 3 });
	expect(s.phone.top1).toBeCloseTo(1 / 3);
	expect(s.online).toMatchObject({ n: 2, top1: 0.5 });
	expect(s.sized).toBe(2);
});
