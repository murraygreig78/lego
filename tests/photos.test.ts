import { describe, expect, it } from 'vitest';
import { buildChecklist, type InventoryLine } from '../src/lib/checklist';
import { colourDistance, hexToRgb } from '../src/lib/colour';
import {
	applyDelta,
	assignPiece,
	ignorePiece,
	nextToAssign,
	photoSummary,
	rankCandidates,
	removalDelta,
	searchRows,
	toStorablePieces,
	type PhotoPiece
} from '../src/lib/photos';

const piece = (id: string, over: Partial<PhotoPiece> = {}): PhotoPiece => ({
	id,
	x: 0,
	y: 0,
	w: 0.1,
	h: 0.1,
	area: 0.01,
	rgb: 'c91a09',
	...over
});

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

describe('assignPiece', () => {
	it('adds one to the chosen row', () => {
		const { pieces, delta } = assignPiece([piece('p1')], 'p1', '3001:4');
		expect(pieces[0].assignedKey).toBe('3001:4');
		expect(delta).toEqual({ '3001:4': 1 });
	});

	it('moves the count when a piece is reassigned', () => {
		const { delta } = assignPiece([piece('p1', { assignedKey: '3001:4' })], 'p1', '3003:4');
		expect(delta).toEqual({ '3001:4': -1, '3003:4': 1 });
	});

	it('takes one off when a piece is unassigned', () => {
		const { pieces, delta } = assignPiece([piece('p1', { assignedKey: '3001:4' })], 'p1', null);
		expect(pieces[0].assignedKey).toBeUndefined();
		expect(delta).toEqual({ '3001:4': -1 });
	});

	it('changes nothing when assigned to the same row again', () => {
		expect(assignPiece([piece('p1', { assignedKey: '3001:4' })], 'p1', '3001:4').delta).toEqual({});
	});

	it('counts an ignored piece again once it is assigned', () => {
		const { pieces } = assignPiece([piece('p1', { ignored: true })], 'p1', '3001:4');
		expect(pieces[0].ignored).toBe(false);
	});
});

describe('ignorePiece', () => {
	it('unassigns a piece marked as not a piece', () => {
		const { pieces, delta } = ignorePiece([piece('p1', { assignedKey: '3001:4' })], 'p1', true);
		expect(pieces[0]).toMatchObject({ ignored: true });
		expect(pieces[0].assignedKey).toBeUndefined();
		expect(delta).toEqual({ '3001:4': -1 });
	});
});

describe('toStorablePieces', () => {
	it('turns reactive proxies into plain objects the database can store', () => {
		// Svelte state hands out proxies; IndexedDB rejects them as it does here.
		const proxied = new Proxy([new Proxy(piece('p1'), {}), new Proxy(piece('p2'), {})], {});
		const { pieces } = assignPiece(proxied, 'p1', '3001:4');
		expect(() => structuredClone(pieces)).toThrow();
		const storable = toStorablePieces(pieces);
		expect(() => structuredClone(storable)).not.toThrow();
		expect(storable[0].assignedKey).toBe('3001:4');
		expect(storable[1]).toEqual(piece('p2'));
	});
});

describe('removalDelta and applyDelta', () => {
	it('takes every assigned piece off the counts', () => {
		const pieces = [
			piece('p1', { assignedKey: '3001:4' }),
			piece('p2', { assignedKey: '3001:4' }),
			piece('p3')
		];
		expect(removalDelta(pieces)).toEqual({ '3001:4': -2 });
	});

	it('never takes a count below zero, and drops rows that reach zero', () => {
		expect(applyDelta({ a: 1, b: 3 }, { a: -2, b: 1, c: 2 })).toEqual({ b: 4, c: 2 });
	});
});

describe('photoSummary and nextToAssign', () => {
	const pieces = [
		piece('p1', { assignedKey: 'x' }),
		piece('p2'),
		piece('p3', { ignored: true }),
		piece('p4')
	];

	it('leaves ignored pieces out of the count', () => {
		expect(photoSummary(pieces)).toEqual({ pieces: 3, assigned: 1, toAssign: 2, ignored: 1 });
	});

	it('finds the next open piece, wrapping round', () => {
		expect(nextToAssign(pieces, null)).toBe('p2');
		expect(nextToAssign(pieces, 'p2')).toBe('p4');
		expect(nextToAssign(pieces, 'p4')).toBe('p2');
	});

	it('returns null when every piece is done', () => {
		expect(nextToAssign([piece('p1', { assignedKey: 'x' })], 'p1')).toBeNull();
	});
});

describe('rankCandidates', () => {
	const rows = buildChecklist(
		[
			line({
				partNum: '3001',
				partName: 'Brick 2 x 4',
				colorId: 1,
				colorName: 'Blue',
				colorRgb: '0055BF'
			}),
			line({ partNum: '3001', partName: 'Brick 2 x 4', colorId: 4 }),
			line({ partNum: '3003', partName: 'Brick 2 x 2', colorId: 4 }),
			line({ partNum: '3004', partName: 'Brick 1 x 2', colorId: 4 })
		],
		{ '3003:4': 1 }
	);

	it('puts the closest colour first, then parts still missing', () => {
		const ranked = rankCandidates(rows, 'b82010').map((r) => r.key);
		expect(ranked).toEqual(['3004:4', '3001:4', '3003:4', '3001:1']);
	});

	it('searches name, number and colour', () => {
		expect(searchRows(rows, 'blue 2 x 4').map((r) => r.key)).toEqual(['3001:1']);
		expect(searchRows(rows, '3003')).toHaveLength(1);
		expect(searchRows(rows, '  ')).toHaveLength(4);
	});
});

describe('colour', () => {
	it('reads hex with or without #', () => {
		expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
		expect(hexToRgb('FF8000')).toEqual([255, 128, 0]);
	});

	it('measures identical colours as zero apart, and red nearer red than blue', () => {
		expect(colourDistance('C91A09', 'c91a09')).toBe(0);
		expect(colourDistance('B82010', 'C91A09')).toBeLessThan(colourDistance('B82010', '0055BF'));
	});
});
