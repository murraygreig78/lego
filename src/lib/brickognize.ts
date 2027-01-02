/**
 * Identifies one piece from a small picture with the Brickognize API, then matches its guesses
 * to the set's own parts. The guesses are only a shortlist: the user confirms every piece.
 *
 * Brickognize's terms allow personal, non-commercial use and let it keep uploaded pictures, so
 * get its permission before charging for anything that uses this.
 */
import { z } from 'zod';
import type { ChecklistRow } from './checklist';

const API = 'https://api.brickognize.com/predict/parts/';
const TIMEOUT_MS = 20_000;

/** Below this, the best guess is usually noise (a plain table scores about 0.3). */
const UNSURE_BELOW = 0.4;

const guessSchema = z.object({ id: z.string(), name: z.string(), score: z.number() });

const responseSchema = z.object({
	bounding_box: z
		.object({
			left: z.number(),
			upper: z.number(),
			right: z.number(),
			lower: z.number(),
			image_width: z.number().positive(),
			image_height: z.number().positive()
		})
		.nullish(),
	items: z.array(guessSchema),
	colors: z.array(guessSchema).nullish()
});

export type Guess = z.infer<typeof guessSchema>;

/** A rectangle as fractions of a picture. */
export type Box = { x: number; y: number; w: number; h: number };

export type Recognition = {
	/** Part guesses (BrickLink numbers), best first. */
	parts: Guess[];
	/** Colour guesses (BrickLink colours), best first. */
	colours: Guess[];
	/** Where the piece is in the picture, if found. */
	box: Box | null;
	/** True when the best part guess is too weak to trust. */
	unsure: boolean;
};

export function toRecognition(raw: unknown): Recognition {
	const r = responseSchema.parse(raw);
	const byScore = (a: Guess, b: Guess) => b.score - a.score;
	const parts = [...r.items].sort(byScore);
	const b = r.bounding_box;
	return {
		parts,
		colours: [...(r.colors ?? [])].sort(byScore),
		box: b
			? {
					x: b.left / b.image_width,
					y: b.upper / b.image_height,
					w: (b.right - b.left) / b.image_width,
					h: (b.lower - b.upper) / b.image_height
				}
			: null,
		unsure: (parts[0]?.score ?? 0) < UNSURE_BELOW
	};
}

export async function recognisePiece(
	picture: Blob,
	{ signal, fetchFn = fetch }: { signal?: AbortSignal; fetchFn?: typeof fetch } = {}
): Promise<Recognition> {
	// Ask for many weak guesses: the right one is picked out by what the set contains.
	const query = new URLSearchParams({
		predict_color: 'true',
		top_k_items: '50',
		min_similarity_items: '0.1',
		top_k_colors: '10',
		min_similarity_colors: '0.02'
	});
	const body = new FormData();
	body.append('query_image', picture, 'piece.jpg');

	const controller = new AbortController();
	const cancel = () => controller.abort();
	signal?.addEventListener('abort', cancel);
	const timer = setTimeout(cancel, TIMEOUT_MS);
	try {
		let res: Response;
		try {
			res = await fetchFn(`${API}?${query}`, { method: 'POST', body, signal: controller.signal });
		} catch (e) {
			if (signal?.aborted) throw e;
			throw new Error(
				controller.signal.aborted
					? 'Identifying took too long. Check your signal and tap the piece again.'
					: "Couldn't reach Brickognize. Check your connection and tap the piece again.",
				{ cause: e }
			);
		}
		if (res.status === 429) {
			throw new Error('Brickognize is limiting requests. Wait a minute, then try again.');
		}
		if (!res.ok) throw new Error(`Brickognize returned an error (${res.status}). Try again.`);
		return toRecognition(await res.json());
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', cancel);
	}
}

/** The leading number of a part, shared by its variants and prints: 3068b and 3068bpb01 → 3068. */
function baseNumber(id: string): string | null {
	return /^\d{3,}/.exec(id)?.[0] ?? null;
}

/** How well a guessed BrickLink number fits a row: 1 exact, 0.7 a variant or print, 0 no match. */
function partFit(row: ChecklistRow, id: string): number {
	const own = [row.partNum, ...(row.bricklinkIds ?? [])].map((n) => n.toLowerCase());
	if (own.includes(id.toLowerCase())) return 1;
	const base = baseNumber(id);
	return base && own.some((n) => baseNumber(n) === base) ? 0.7 : 0;
}

const sameName = (a: string, b: string) =>
	a.toLowerCase().replace(/[^a-z]/g, '') === b.toLowerCase().replace(/[^a-z]/g, '');

/** The score of the row's own colour among the guesses, or 0. */
function colourScore(row: ChecklistRow, colours: Guess[]): number {
	const match = colours.find(
		(c) => row.bricklinkColorIds?.includes(c.id) || sameName(c.name, row.colorName)
	);
	return match?.score ?? 0;
}

/** The part matters most; colour decides between the same part in several colours. */
const COLOUR_WEIGHT = 0.4;

const stillMissingFirst = (a: ChecklistRow, b: ChecklistRow) =>
	Number(a.missing === 0) - Number(b.missing === 0);

/** The set's parts that fit the guesses, best first. Empty if none of the guesses is in the set. */
export function matchToSet(rows: ChecklistRow[], found: Recognition, limit = 8): ChecklistRow[] {
	return rows
		.map((row) => {
			const part = Math.max(0, ...found.parts.map((g) => g.score * partFit(row, g.id)));
			return { row, part, total: part + COLOUR_WEIGHT * colourScore(row, found.colours) };
		})
		.filter((m) => m.part > 0)
		.sort((a, b) => b.total - a.total || stillMissingFirst(a.row, b.row))
		.slice(0, limit)
		.map((m) => m.row);
}

/** Every part in the set, likeliest colour first, for when the right part isn't suggested. */
export function byLikelyColour(rows: ChecklistRow[], found: Recognition): ChecklistRow[] {
	return rows
		.map((row) => ({ row, score: colourScore(row, found.colours) }))
		.sort(
			(a, b) =>
				b.score - a.score ||
				stillMissingFirst(a.row, b.row) ||
				a.row.partName.localeCompare(b.row.partName)
		)
		.map((m) => m.row);
}
