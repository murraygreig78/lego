/**
 * Pure logic for assigning detected pieces in a photo to checklist rows. Counts stay the single
 * source of truth: assigning a piece adds one to its row, and undoing it takes one off.
 */
import type { ChecklistRow, Counts } from './checklist';
import { colourDistance } from './colour';
import type { DetectedPiece } from './detect';

export type PhotoPiece = DetectedPiece & {
	/** The checklist row (`partNum:colorId`) this piece was counted towards. */
	assignedKey?: string;
	/** Marked by the user as not a piece (a shadow, a crumb, the mat's edge). */
	ignored?: boolean;
	/** The region this piece was split from, kept so the split can be undone. */
	splitFrom?: PhotoPiece;
};

/** A part of a split region, as fractions of the whole photo. */
export type PieceBox = { x: number; y: number; w: number; h: number; rgb: string };

/** Changes to apply to counts, keyed by row. */
export type CountDelta = Record<string, number>;

export type PieceChange = { pieces: PhotoPiece[]; delta: CountDelta };

function addTo(delta: CountDelta, key: string | undefined, n: number): void {
	if (!key) return;
	delta[key] = (delta[key] ?? 0) + n;
	if (delta[key] === 0) delete delta[key];
}

/** Assigns a piece to a row, moves it to another row, or unassigns it (`key` null). */
export function assignPiece(
	pieces: PhotoPiece[],
	pieceId: string,
	key: string | null
): PieceChange {
	const delta: CountDelta = {};
	const next = pieces.map((piece) => {
		if (piece.id !== pieceId || piece.assignedKey === (key ?? undefined)) return piece;
		addTo(delta, piece.assignedKey, -1);
		addTo(delta, key ?? undefined, 1);
		const updated: PhotoPiece = { ...piece, ignored: false };
		if (key) updated.assignedKey = key;
		else delete updated.assignedKey;
		return updated;
	});
	return { pieces: next, delta };
}

/** Marks a piece as not a piece (unassigning it first), or restores it. */
export function ignorePiece(pieces: PhotoPiece[], pieceId: string, ignored: boolean): PieceChange {
	const delta: CountDelta = {};
	const next = pieces.map((piece) => {
		if (piece.id !== pieceId) return piece;
		const updated: PhotoPiece = { ...piece, ignored };
		if (ignored && piece.assignedKey) {
			addTo(delta, piece.assignedKey, -1);
			delete updated.assignedKey;
		}
		return updated;
	});
	return { pieces: next, delta };
}

/**
 * Plain copies of pieces, safe to store. Pieces read from Svelte state are proxies, which
 * IndexedDB refuses to store (DataCloneError).
 */
export function toStorablePieces(pieces: PhotoPiece[]): PhotoPiece[] {
	return pieces.map((piece) => {
		const copy: PhotoPiece = { ...piece };
		if (piece.splitFrom) copy.splitFrom = toStorablePieces([piece.splitFrom])[0];
		return copy;
	});
}

/**
 * Divides a region evenly along its longer side: the fallback when the photo can't show where
 * one piece ends. `aspect` is the photo's width over its height.
 */
export function evenSplit(piece: PhotoPiece, count: number, aspect: number): PieceBox[] {
	const across = piece.w * aspect >= piece.h;
	return Array.from({ length: count }, (_, i) =>
		across
			? {
					x: piece.x + (piece.w * i) / count,
					y: piece.y,
					w: piece.w / count,
					h: piece.h,
					rgb: piece.rgb
				}
			: {
					x: piece.x,
					y: piece.y + (piece.h * i) / count,
					w: piece.w,
					h: piece.h / count,
					rgb: piece.rgb
				}
	);
}

/** Replaces one region with the pieces it holds, unassigning the region if it was counted. */
export function splitPiece(pieces: PhotoPiece[], pieceId: string, parts: PieceBox[]): PieceChange {
	const delta: CountDelta = {};
	const index = pieces.findIndex((p) => p.id === pieceId);
	if (index < 0 || parts.length < 2) return { pieces, delta };
	const parent = pieces[index];
	addTo(delta, parent.assignedKey, -1);
	const original: PhotoPiece = { ...parent };
	delete original.assignedKey;
	delete original.ignored;
	const children: PhotoPiece[] = parts.map((box, i) => ({
		id: `${parent.id}.${i + 1}`,
		x: box.x,
		y: box.y,
		w: box.w,
		h: box.h,
		rgb: box.rgb,
		area: parent.area / parts.length,
		splitFrom: original
	}));
	return { pieces: [...pieces.slice(0, index), ...children, ...pieces.slice(index + 1)], delta };
}

/** Undoes a split: puts back the region a piece came from, unassigning all its parts. */
export function joinPieces(pieces: PhotoPiece[], pieceId: string): PieceChange {
	const delta: CountDelta = {};
	const parent = pieces.find((p) => p.id === pieceId)?.splitFrom;
	if (!parent) return { pieces, delta };
	const isSibling = (p: PhotoPiece) => p.splitFrom?.id === parent.id;
	const at = pieces.findIndex(isSibling);
	for (const p of pieces) if (isSibling(p)) addTo(delta, p.assignedKey, -1);
	const rest = pieces.filter((p) => !isSibling(p));
	return { pieces: [...rest.slice(0, at), parent, ...rest.slice(at)], delta };
}

/** What deleting a photo takes off the counts. */
export function removalDelta(pieces: PhotoPiece[]): CountDelta {
	const delta: CountDelta = {};
	for (const piece of pieces) addTo(delta, piece.assignedKey, -1);
	return delta;
}

/** Applies a delta, never letting a count drop below zero. */
export function applyDelta(counts: Counts, delta: CountDelta): Counts {
	const next = { ...counts };
	for (const [key, n] of Object.entries(delta)) {
		const value = Math.max(0, (next[key] ?? 0) + n);
		if (value) next[key] = value;
		else delete next[key];
	}
	return next;
}

export type PhotoSummary = { pieces: number; assigned: number; toAssign: number; ignored: number };

export function photoSummary(pieces: PhotoPiece[]): PhotoSummary {
	const ignored = pieces.filter((p) => p.ignored).length;
	const assigned = pieces.filter((p) => p.assignedKey).length;
	const count = pieces.length - ignored;
	return { pieces: count, assigned, toAssign: count - assigned, ignored };
}

/** The next piece still to assign after `currentId`, in reading order, wrapping round. */
export function nextToAssign(pieces: PhotoPiece[], currentId: string | null): string | null {
	const open = (p: PhotoPiece) => !p.ignored && !p.assignedKey;
	const start = currentId ? pieces.findIndex((p) => p.id === currentId) : -1;
	for (let i = 1; i <= pieces.length; i++) {
		const piece = pieces[(start + i + pieces.length) % pieces.length];
		if (piece && open(piece) && piece.id !== currentId) return piece.id;
	}
	return null;
}

/**
 * Orders checklist rows for a photographed piece: closest colour first (photo colours drift with
 * the light, so this is a ranking, not a match), then parts still missing before parts already
 * found, then by name.
 */
export function rankCandidates(rows: ChecklistRow[], pieceRgb: string): ChecklistRow[] {
	const distance = new Map<string, number>();
	for (const row of rows) {
		if (!distance.has(row.colorRgb))
			distance.set(row.colorRgb, colourDistance(pieceRgb, row.colorRgb));
	}
	return [...rows].sort(
		(a, b) =>
			(distance.get(a.colorRgb) ?? 0) - (distance.get(b.colorRgb) ?? 0) ||
			Number(a.missing === 0) - Number(b.missing === 0) ||
			a.partName.localeCompare(b.partName)
	);
}

/** Lower case, with the UK spelling "grey" read as Rebrickable's "gray". */
function normaliseColourText(text: string): string {
	return text.toLowerCase().replace(/grey/g, 'gray');
}

/**
 * True when every word typed appears in the colour's name, so a partial word works as you type:
 * "gr", "grey" and "gray" all find Dark Bluish Gray, and "dark gr" narrows it down.
 */
export function colourMatches(colourName: string, query: string): boolean {
	const name = normaliseColourText(colourName);
	return normaliseColourText(query)
		.split(/\s+/)
		.filter(Boolean)
		.every((word) => name.includes(word));
}

export type ColourOption = { name: string; rgb: string; toFind: number };

/** The set's colours, closest to the piece's photographed colour first, with parts still to find. */
export function colourOptions(rows: ChecklistRow[], pieceRgb: string): ColourOption[] {
	const byName = new Map<string, ColourOption>();
	for (const row of rows) {
		const option = byName.get(row.colorName) ?? {
			name: row.colorName,
			rgb: row.colorRgb,
			toFind: 0
		};
		option.toFind += row.missing;
		byName.set(row.colorName, option);
	}
	const distance = (o: ColourOption) => colourDistance(pieceRgb, o.rgb);
	return [...byName.values()].sort((a, b) => distance(a) - distance(b));
}

/** Rows in a colour matching the query, ranked as `rankCandidates` does. */
export function rowsInColour(
	rows: ChecklistRow[],
	query: string,
	pieceRgb: string
): ChecklistRow[] {
	return rankCandidates(
		rows.filter((row) => colourMatches(row.colorName, query)),
		pieceRgb
	);
}
