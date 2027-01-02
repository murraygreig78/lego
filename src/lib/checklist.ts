export type SetInfo = {
	setNum: string;
	name: string;
	year: number;
	numParts: number;
	imgUrl: string | null;
};

/** One row of a set's inventory as Rebrickable lists it. */
export type InventoryLine = {
	partNum: string;
	partName: string;
	imgUrl: string | null;
	colorId: number;
	colorName: string;
	colorRgb: string;
	isTrans: boolean;
	quantity: number;
	isSpare: boolean;
	elementId: string | null;
	/** BrickLink's numbers for the part and colour. Missing on lists saved before scanning. */
	bricklinkIds?: string[];
	bricklinkColorIds?: string[];
};

/** One part in one colour, with what the set needs and what has been found. */
export type ChecklistRow = {
	key: string;
	partNum: string;
	partName: string;
	imgUrl: string | null;
	colorId: number;
	colorName: string;
	colorRgb: string;
	isTrans: boolean;
	elementIds: string[];
	bricklinkIds?: string[];
	bricklinkColorIds?: string[];
	needed: number;
	spares: number;
	found: number;
	missing: number;
	/** Found beyond what the set needs (spares, or pieces from elsewhere). */
	surplus: number;
};

export type Summary = {
	needed: number;
	/** Found pieces that count towards the set (capped per row at what is needed). */
	found: number;
	missing: number;
	percent: number;
	complete: boolean;
	rowsMissing: number;
};

/** Counts entered or detected so far, keyed by `rowKey`. */
export type Counts = Record<string, number>;

export const rowKey = (partNum: string, colorId: number) => `${partNum}:${colorId}`;

/**
 * Merges inventory lines into one row per part and colour. Rebrickable can list the same part
 * and colour more than once (main build, minifigures, spares); spares are kept apart because
 * the box may or may not contain them, so they never decide whether a set is complete.
 */
export function buildChecklist(lines: InventoryLine[], counts: Counts = {}): ChecklistRow[] {
	const rows = new Map<string, ChecklistRow>();
	for (const line of lines) {
		const key = rowKey(line.partNum, line.colorId);
		let row = rows.get(key);
		if (!row) {
			row = {
				key,
				partNum: line.partNum,
				partName: line.partName,
				imgUrl: line.imgUrl,
				colorId: line.colorId,
				colorName: line.colorName,
				colorRgb: line.colorRgb,
				isTrans: line.isTrans,
				elementIds: [],
				bricklinkIds: line.bricklinkIds,
				bricklinkColorIds: line.bricklinkColorIds,
				needed: 0,
				spares: 0,
				found: 0,
				missing: 0,
				surplus: 0
			};
			rows.set(key, row);
		}
		if (line.isSpare) row.spares += line.quantity;
		else row.needed += line.quantity;
		if (line.elementId && !row.elementIds.includes(line.elementId)) {
			row.elementIds.push(line.elementId);
		}
		row.imgUrl ??= line.imgUrl;
	}
	return [...rows.values()]
		.filter((row) => row.needed > 0 || row.spares > 0)
		.map((row) => applyCount(row, counts[row.key] ?? 0))
		.sort(byColourThenPart);
}

export function applyCount(row: ChecklistRow, found: number): ChecklistRow {
	const f = Math.max(0, Math.floor(found));
	return {
		...row,
		found: f,
		missing: Math.max(0, row.needed - f),
		surplus: Math.max(0, f - row.needed)
	};
}

function byColourThenPart(a: ChecklistRow, b: ChecklistRow): number {
	return (
		a.colorName.localeCompare(b.colorName) ||
		a.partName.localeCompare(b.partName) ||
		a.partNum.localeCompare(b.partNum)
	);
}

export function summarise(rows: ChecklistRow[]): Summary {
	let needed = 0;
	let found = 0;
	let rowsMissing = 0;
	for (const row of rows) {
		needed += row.needed;
		found += Math.min(row.found, row.needed);
		if (row.missing > 0) rowsMissing += 1;
	}
	const missing = needed - found;
	return {
		needed,
		found,
		missing,
		percent: needed === 0 ? 100 : Math.floor((found / needed) * 1000) / 10,
		complete: needed > 0 && missing === 0,
		rowsMissing
	};
}

/** Rows grouped by colour name, keeping the checklist's order. */
export function groupByColour(
	rows: ChecklistRow[]
): { colour: string; rgb: string; rows: ChecklistRow[] }[] {
	const groups: { colour: string; rgb: string; rows: ChecklistRow[] }[] = [];
	for (const row of rows) {
		const last = groups.at(-1);
		if (last && last.colour === row.colorName) last.rows.push(row);
		else groups.push({ colour: row.colorName, rgb: row.colorRgb, rows: [row] });
	}
	return groups;
}

/**
 * Missing parts in Rebrickable's CSV import format (Part, Color, Quantity), for building a
 * buy list from there.
 */
export function missingAsRebrickableCsv(rows: ChecklistRow[]): string {
	const lines = ['Part,Color,Quantity'];
	for (const row of rows) {
		if (row.missing > 0) lines.push(`${csvCell(row.partNum)},${row.colorId},${row.missing}`);
	}
	return lines.join('\n') + '\n';
}

function csvCell(value: string): string {
	return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
