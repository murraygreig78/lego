import { z } from 'zod';
import type { InventoryLine, SetInfo } from './checklist';

const API = 'https://rebrickable.com/api/v3/lego';

/**
 * Accepts what people type or read off a box ("75192", "75192-1", " 10294 ") and returns
 * Rebrickable's set number. Box numbers have no suffix; "-1" is the first (usual) version.
 */
export function normaliseSetNumber(input: string): string | null {
	const trimmed = input.trim().toLowerCase().replace(/\s+/g, '');
	if (!trimmed) return null;
	if (/^[a-z0-9]+-\d+$/.test(trimmed)) return trimmed;
	if (/^[a-z0-9]+$/.test(trimmed)) return `${trimmed}-1`;
	return null;
}

const setSchema = z.object({
	set_num: z.string(),
	name: z.string(),
	year: z.number(),
	num_parts: z.number(),
	set_img_url: z.string().nullable(),
	set_url: z.string().nullable().optional()
});

const partLineSchema = z.object({
	part: z.object({
		part_num: z.string(),
		name: z.string(),
		part_img_url: z.string().nullable()
	}),
	color: z.object({
		id: z.number(),
		name: z.string(),
		rgb: z.string(),
		is_trans: z.boolean()
	}),
	quantity: z.number(),
	is_spare: z.boolean(),
	element_id: z.string().nullable().optional()
});

const pageSchema = z.object({
	count: z.number(),
	next: z.string().nullable(),
	results: z.array(partLineSchema)
});

export class RebrickableError extends Error {
	constructor(
		message: string,
		readonly status: number
	) {
		super(message);
	}
}

type FetchLike = typeof fetch;

async function getJson(url: string, apiKey: string, fetchFn: FetchLike): Promise<unknown> {
	const res = await fetchFn(url, { headers: { Authorization: `key ${apiKey}` } });
	if (res.status === 401 || res.status === 403) {
		throw new RebrickableError(
			'Rebrickable rejected the API key. Check it in Settings.',
			res.status
		);
	}
	if (res.status === 404)
		throw new RebrickableError('Rebrickable has no set with that number.', 404);
	if (res.status === 429) {
		throw new RebrickableError(
			'Rebrickable is rate-limiting requests. Wait a minute and retry.',
			429
		);
	}
	if (!res.ok) throw new RebrickableError(`Rebrickable returned ${res.status}.`, res.status);
	return res.json();
}

export function toSetInfo(raw: unknown): SetInfo {
	const s = setSchema.parse(raw);
	return {
		setNum: s.set_num,
		name: s.name,
		year: s.year,
		numParts: s.num_parts,
		imgUrl: s.set_img_url
	};
}

export function toInventoryLines(results: unknown[]): InventoryLine[] {
	return results.map((raw) => {
		const r = partLineSchema.parse(raw);
		return {
			partNum: r.part.part_num,
			partName: r.part.name,
			imgUrl: r.part.part_img_url,
			colorId: r.color.id,
			colorName: r.color.name,
			colorRgb: r.color.rgb,
			isTrans: r.color.is_trans,
			quantity: r.quantity,
			isSpare: r.is_spare,
			elementId: r.element_id ?? null
		};
	});
}

/** Fetches a set and its full parts list (minifigure parts included), following pagination. */
export async function fetchSetInventory(
	setNum: string,
	apiKey: string,
	fetchFn: FetchLike = fetch
): Promise<{ set: SetInfo; lines: InventoryLine[] }> {
	const set = toSetInfo(
		await getJson(`${API}/sets/${encodeURIComponent(setNum)}/`, apiKey, fetchFn)
	);
	const lines: InventoryLine[] = [];
	let url: string | null =
		`${API}/sets/${encodeURIComponent(setNum)}/parts/?page_size=1000&inc_minifig_parts=1`;
	while (url) {
		const page = pageSchema.parse(await getJson(url, apiKey, fetchFn));
		lines.push(...toInventoryLines(page.results));
		url = page.next;
	}
	return { set, lines };
}
