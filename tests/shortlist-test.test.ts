import { describe, expect, it } from 'vitest';
import { buildChecklist, type InventoryLine } from '../src/lib/checklist';
import { formatReport, runShortlistTest, type MeasuredPiece } from '../src/lib/shortlist-test';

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

const rows = buildChecklist([
	line({ partNum: '3024', partName: 'Plate 1 x 1' }),
	line({ partNum: '3023', partName: 'Plate 1 x 2' }),
	line({ partNum: '3710', partName: 'Plate 1 x 4' }),
	line({ partNum: '3020', partName: 'Plate 2 x 4' }),
	line({ partNum: '973', partName: 'Minifig Torso' })
]);

/** A red piece measured at 0.2 mm per pixel (one stud is 40 px). */
const piece = (key: string | undefined, long: number, short: number): MeasuredPiece => ({
	key,
	detectedRgb: 'b02818',
	rgb: 'c21c0c',
	long,
	short
});

describe('runShortlistTest', () => {
	const photos = [
		{
			photoId: 'photo-1',
			pieces: [
				piece('3023:4', 80, 40),
				piece('3710:4', 160, 40),
				piece('3020:4', 160, 80),
				piece('3024:4', 40, 40),
				piece(undefined, 80, 40) // not assigned: helps fit the scale, isn't scored
			]
		}
	];
	const report = runShortlistTest(photos, rows);

	it('scores only assigned pieces', () => {
		expect(report.cases).toHaveLength(4);
		expect(report.photos[0]).toMatchObject({ pieces: 5, assigned: 4 });
	});

	it('finds the photo scale', () => {
		expect(report.photos[0].mmPerPx).toBeCloseTo(0.2, 2);
	});

	it('puts every same-coloured part first once size is used', () => {
		expect(report.stats.size.top1).toBe(1);
		expect(report.stats.colour.top1).toBeLessThan(1);
	});

	it('reports measured sizes in studs', () => {
		const plate = report.cases.find((c) => c.partName === 'Plate 1 x 4')!;
		expect(plate.measuredStuds![0]).toBeCloseTo(1, 1);
		expect(plate.measuredStuds![1]).toBeCloseTo(4, 1);
	});

	it('counts parts with a size in their name', () => {
		expect(report.rowsWithSize).toBe(4);
		expect(report.rows).toBe(5);
	});

	it('formats a plain-text report', () => {
		const text = formatReport(report, '1234-1', 'test device');
		expect(text).toContain('set 1234-1');
		expect(text).toContain('Colour + size: 100% / 100% / 100%');
		expect(text).toContain('Plate 1 x 4 (Red) · 1×4 · 1×4');
	});
});
