import { describe, expect, it } from 'vitest';
import { buildChecklist, type InventoryLine } from '../src/lib/checklist';
import { colourDistance, hexToRgb } from '../src/lib/colour';
import {
	applyDelta,
	assignPiece,
	evenSplit,
	joinPieces,
	splitPiece,
	ignorePiece,
	nextToAssign,
	photoSummary,
	rankCandidates,
	removalDelta,
	colourMatches,
	colourOptions,
	rowsInColour,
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

describe('splitPiece and joinPieces', () => {
	const box = (x: number, rgb = '000000') => ({ x, y: 0.5, w: 0.05, h: 0.1, rgb });
	const start = [piece('p1'), piece('p2', { assignedKey: '3001:4' }), piece('p3')];

	it('replaces the region with its pieces, in place, and takes its count off', () => {
		const { pieces, delta } = splitPiece(start, 'p2', [box(0.1), box(0.2), box(0.3)]);
		expect(pieces.map((p) => p.id)).toEqual(['p1', 'p2.1', 'p2.2', 'p2.3', 'p3']);
		expect(pieces[1].assignedKey).toBeUndefined();
		expect(pieces[1].splitFrom).toEqual(piece('p2'));
		expect(delta).toEqual({ '3001:4': -1 });
	});

	it('does nothing with fewer than two parts', () => {
		expect(splitPiece(start, 'p2', [box(0.1)]).pieces).toBe(start);
	});

	it('joins the pieces back into the original region, taking their counts off', () => {
		const split = splitPiece(start, 'p2', [box(0.1), box(0.2)]).pieces;
		const assigned = assignPiece(split, 'p2.2', '3003:4').pieces;
		const { pieces, delta } = joinPieces(assigned, 'p2.2');
		expect(pieces).toEqual([piece('p1'), piece('p2'), piece('p3')]);
		expect(delta).toEqual({ '3003:4': -1 });
	});

	it('undoes one level of a piece split twice', () => {
		const once = splitPiece(start, 'p1', [box(0.1), box(0.2)]).pieces;
		const twice = splitPiece(once, 'p1.2', [box(0.2), box(0.25)]).pieces;
		expect(twice.map((p) => p.id)).toEqual(['p1.1', 'p1.2.1', 'p1.2.2', 'p2', 'p3']);
		expect(joinPieces(twice, 'p1.2.1').pieces.map((p) => p.id)).toEqual([
			'p1.1',
			'p1.2',
			'p2',
			'p3'
		]);
	});

	it('stores split pieces, including the region they came from, as plain objects', () => {
		const split = splitPiece(start, 'p2', [box(0.1), box(0.2)]).pieces;
		// Only the nested region is a proxy, which a shallow copy would miss.
		const proxied = split.map((p) =>
			p.splitFrom ? { ...p, splitFrom: new Proxy(p.splitFrom, {}) } : p
		);
		expect(() => structuredClone(proxied)).toThrow();
		expect(() => structuredClone(toStorablePieces(proxied))).not.toThrow();
	});
});

describe('evenSplit', () => {
	it('divides across a wide region', () => {
		const parts = evenSplit(piece('p1', { x: 0.2, y: 0.4, w: 0.3, h: 0.1 }), 3, 1);
		expect(parts.map((p) => +p.x.toFixed(2))).toEqual([0.2, 0.3, 0.4]);
		expect(parts.every((p) => p.y === 0.4 && +p.w.toFixed(2) === 0.1)).toBe(true);
	});

	it('divides down a tall region, allowing for the photo shape', () => {
		// 0.1 × 0.15 of a 4:3 photo is 0.133 wide by 0.15 tall: taller than wide.
		const parts = evenSplit(piece('p1', { x: 0, y: 0, w: 0.1, h: 0.15 }), 2, 4 / 3);
		expect(parts.map((p) => +p.y.toFixed(3))).toEqual([0, 0.075]);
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

	it('lists only parts in the typed colour', () => {
		expect(rowsInColour(rows, 'blue', 'b82010').map((r) => r.key)).toEqual(['3001:1']);
		expect(rowsInColour(rows, 're', 'b82010')).toHaveLength(3);
	});
});

describe('colourMatches', () => {
	it('finds a colour from any word, including part of a word as you type', () => {
		expect(colourMatches('Dark Bluish Gray', 'gray')).toBe(true);
		expect(colourMatches('Dark Bluish Gray', 'gr')).toBe(true);
		expect(colourMatches('Dark Bluish Gray', 'BLUISH')).toBe(true);
	});

	it('reads the UK spelling grey as gray', () => {
		expect(colourMatches('Dark Bluish Gray', 'grey')).toBe(true);
		expect(colourMatches('Light Bluish Gray', 'light grey')).toBe(true);
	});

	it('needs every word typed', () => {
		expect(colourMatches('Light Bluish Gray', 'dark grey')).toBe(false);
		expect(colourMatches('Dark Bluish Gray', 'dark gr')).toBe(true);
	});

	it('matches everything when nothing is typed', () => {
		expect(colourMatches('Red', '  ')).toBe(true);
	});
});

describe('colourOptions', () => {
	const rows = buildChecklist([
		line({ partNum: '3001', colorId: 1, colorName: 'Blue', colorRgb: '0055BF', quantity: 2 }),
		line({ partNum: '3003', colorId: 4, quantity: 1 }),
		line({ partNum: '3004', colorId: 4, quantity: 3 })
	]);

	it('lists each colour once, closest to the photo first, with parts to find', () => {
		expect(colourOptions(rows, 'b82010')).toEqual([
			{ name: 'Red', rgb: 'C91A09', toFind: 4 },
			{ name: 'Blue', rgb: '0055BF', toFind: 2 }
		]);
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
