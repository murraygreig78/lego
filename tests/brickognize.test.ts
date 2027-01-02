import { describe, expect, it, vi } from 'vitest';
import {
	byLikelyColour,
	matchToSet,
	recognisePiece,
	toRecognition,
	type Guess
} from '../src/lib/brickognize';
import { aimInVideo, squareAround } from '../src/lib/camera';
import { buildChecklist, type InventoryLine } from '../src/lib/checklist';
import { toInventoryLines } from '../src/lib/rebrickable';
import response from './fixtures/brickognize-2x4-red.json';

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
const blue = { colorId: 1, colorName: 'Blue', colorRgb: '0055BF' };
const guess = (id: string, score: number): Guess => ({ id, name: id, score });
const found = (parts: Guess[], colours: Guess[] = []) => ({
	parts,
	colours,
	box: null,
	unsure: false
});

describe('toRecognition', () => {
	it('reads a real response', () => {
		const r = toRecognition(response);
		expect(r.parts[0]).toMatchObject({ id: '3001', name: 'Brick 2 x 4' });
		expect(r.colours[0].name).toBe('Red');
		expect(r.unsure).toBe(false);
		expect(r.box!.x).toBeCloseTo(0.047, 2);
		expect(r.box!.w).toBeCloseTo(0.905, 2);
	});

	it('is unsure about weak or missing guesses', () => {
		expect(toRecognition({ items: [] }).unsure).toBe(true);
		expect(toRecognition({ items: [guess('blankie03', 0.31)] }).unsure).toBe(true);
	});
});

describe('matchToSet', () => {
	const rows = buildChecklist([
		line({}),
		line(blue),
		line({ partNum: '3020', partName: 'Plate 2 x 4' }),
		line({ partNum: '3068b', partName: 'Tile 2 x 2' }),
		line({ partNum: '970c00', partName: 'Legs', bricklinkIds: ['970c00x'] })
	]);
	const keys = (...args: Parameters<typeof found>) =>
		matchToSet(rows, found(...args)).map((r) => r.key);

	it('keeps only parts in the set, with the likeliest colour of the same part first', () => {
		expect(
			keys(
				[guess('2456', 0.9), guess('3001', 0.67), guess('3020', 0.31)],
				[guess('Red', 0.68), guess('Blue', 0.02)]
			)
		).toEqual(['3001:4', '3001:1', '3020:4']);
	});

	it('uses BrickLink numbers, and accepts variants of a part', () => {
		expect(keys([guess('970c00x', 0.8)])).toEqual(['970c00:4']);
		expect(keys([guess('3068', 0.8)])).toEqual(['3068b:4']);
	});

	it('returns nothing when no guess is in the set', () => {
		expect(keys([guess('2456', 0.9)])).toEqual([]);
	});

	it('orders the whole set by likely colour as a fallback', () => {
		expect(byLikelyColour(rows, found([], [guess('Blue', 0.7)]))[0].key).toBe('3001:1');
	});
});

describe('BrickLink numbers from Rebrickable', () => {
	const raw = (part: unknown, color: unknown) => ({
		part: { part_num: '1', name: 'x', part_img_url: null, external_ids: part },
		color: { id: 4, name: 'Red', rgb: 'C91A09', is_trans: false, external_ids: color },
		quantity: 1,
		is_spare: false
	});

	it('reads both shapes, and ignores missing or odd data', () => {
		const [full, empty, odd] = toInventoryLines([
			raw({ BrickLink: ['3001', '3001old'] }, { BrickLink: { ext_ids: [5], ext_descrs: [] } }),
			raw(undefined, undefined),
			raw('nonsense', { BrickLink: 7 })
		]);
		expect(full).toMatchObject({ bricklinkIds: ['3001', '3001old'], bricklinkColorIds: ['5'] });
		expect(empty).toMatchObject({ bricklinkIds: [], bricklinkColorIds: [] });
		expect(odd).toMatchObject({ bricklinkIds: [], bricklinkColorIds: [] });
	});
});

describe('recognisePiece', () => {
	const picture = new Blob(['x'], { type: 'image/jpeg' });

	it('posts one picture and asks for colours', async () => {
		const fetchFn = vi.fn<typeof fetch>(async () => Response.json(response));
		const r = await recognisePiece(picture, { fetchFn });
		expect(r.parts[0].id).toBe('3001');
		const [url, init] = fetchFn.mock.calls[0];
		expect(String(url)).toContain('predict_color=true');
		expect((init!.body as FormData).getAll('query_image')).toHaveLength(1);
	});

	it('explains rate limits and lost connections', async () => {
		const limited = async () => new Response('', { status: 429 });
		await expect(recognisePiece(picture, { fetchFn: limited })).rejects.toThrow(/Wait a minute/);
		const offline = async () => Promise.reject(new TypeError('Failed to fetch'));
		await expect(recognisePiece(picture, { fetchFn: offline })).rejects.toThrow(/connection/);
	});
});

describe('aiming', () => {
	const view = { width: 400, height: 400 };
	const video = { width: 1080, height: 1920 }; // portrait, so top and bottom are cropped off

	it('maps the middle of the view to the middle of the video', () => {
		const s = aimInVideo({ x: 200, y: 200 }, 100, view, video);
		expect(s.side).toBeCloseTo(270);
		expect(s.x + s.side / 2).toBeCloseTo(540);
		expect(s.y + s.side / 2).toBeCloseTo(960);
	});

	it('allows for the hidden part of the video, and stays inside it', () => {
		const s = aimInVideo({ x: 0, y: 0 }, 100, view, video);
		expect(s.x).toBe(0);
		expect(s.y + s.side / 2).toBeCloseTo(420);
	});

	it('trims to the piece with some room, inside the picture', () => {
		const s = squareAround({ x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, 100);
		expect(s.side).toBeCloseTo(25);
		expect(s.x + s.side / 2).toBeCloseTo(50);
		expect(squareAround({ x: 0, y: 0, w: 1, h: 1 }, 100)).toEqual({ x: 0, y: 0, side: 100 });
	});
});
