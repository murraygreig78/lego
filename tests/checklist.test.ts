import { describe, expect, it } from 'vitest';
import {
	buildChecklist,
	groupByColour,
	missingAsRebrickableCsv,
	rowKey,
	summarise,
	type InventoryLine
} from '../src/lib/checklist';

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

describe('buildChecklist', () => {
	it('merges repeated lines for the same part and colour', () => {
		const rows = buildChecklist([line({ quantity: 2 }), line({ quantity: 3 })]);
		expect(rows).toHaveLength(1);
		expect(rows[0].needed).toBe(5);
	});

	it('keeps colours apart', () => {
		const rows = buildChecklist([line({}), line({ colorId: 0, colorName: 'Black' })]);
		expect(rows.map((r) => r.key)).toEqual([rowKey('3001', 0), rowKey('3001', 4)]);
	});

	it('counts spares separately and never as needed', () => {
		const [row] = buildChecklist([line({ quantity: 4 }), line({ quantity: 1, isSpare: true })]);
		expect(row.needed).toBe(4);
		expect(row.spares).toBe(1);
	});

	it('applies counts: missing, surplus and found', () => {
		const lines = [line({ quantity: 4 })];
		expect(buildChecklist(lines, { '3001:4': 1 })[0]).toMatchObject({
			found: 1,
			missing: 3,
			surplus: 0
		});
		expect(buildChecklist(lines, { '3001:4': 6 })[0]).toMatchObject({
			found: 6,
			missing: 0,
			surplus: 2
		});
	});

	it('ignores negative and fractional counts', () => {
		expect(buildChecklist([line({ quantity: 2 })], { '3001:4': -3 })[0].found).toBe(0);
		expect(buildChecklist([line({ quantity: 2 })], { '3001:4': 1.7 })[0].found).toBe(1);
	});

	it('collects distinct element IDs', () => {
		const [row] = buildChecklist([
			line({ elementId: '300121' }),
			line({ elementId: '300121' }),
			line({ elementId: '4114313' })
		]);
		expect(row.elementIds).toEqual(['300121', '4114313']);
	});
});

describe('summarise', () => {
	it('does not let surplus in one part cover a shortfall in another', () => {
		const rows = buildChecklist(
			[line({ quantity: 2 }), line({ partNum: '3003', partName: 'Brick 2 x 2', quantity: 2 })],
			{ '3001:4': 4, '3003:4': 0 }
		);
		const s = summarise(rows);
		expect(s).toMatchObject({ needed: 4, found: 2, missing: 2, complete: false, rowsMissing: 1 });
		expect(s.percent).toBe(50);
	});

	it('is complete only when every needed part is found', () => {
		const rows = buildChecklist([line({ quantity: 2 }), line({ quantity: 1, isSpare: true })], {
			'3001:4': 2
		});
		expect(summarise(rows).complete).toBe(true);
	});

	it('rounds the percentage down so 99.96% never shows as 100%', () => {
		const rows = buildChecklist([line({ quantity: 2500 })], { '3001:4': 2499 });
		expect(summarise(rows).percent).toBe(99.9);
		expect(summarise(rows).complete).toBe(false);
	});

	it('treats an empty inventory as not complete', () => {
		expect(summarise([]).complete).toBe(false);
	});
});

describe('groupByColour', () => {
	it('groups consecutive rows by colour', () => {
		const rows = buildChecklist([
			line({}),
			line({ partNum: '3003', partName: 'Brick 2 x 2' }),
			line({ colorId: 0, colorName: 'Black' })
		]);
		expect(groupByColour(rows).map((g) => [g.colour, g.rows.length])).toEqual([
			['Black', 1],
			['Red', 2]
		]);
	});
});

describe('missingAsRebrickableCsv', () => {
	it('lists only missing parts, with Rebrickable colour IDs', () => {
		const rows = buildChecklist(
			[line({ quantity: 3 }), line({ partNum: '973pr1"x', partName: 'Torso', quantity: 1 })],
			{ '3001:4': 1, '973pr1"x:4': 1 }
		);
		expect(missingAsRebrickableCsv(rows)).toBe('Part,Color,Quantity\n3001,4,2\n');
	});

	it('quotes awkward part numbers', () => {
		const rows = buildChecklist([line({ partNum: '973,"a' })]);
		expect(missingAsRebrickableCsv(rows)).toBe('Part,Color,Quantity\n"973,""a",4,1\n');
	});
});
