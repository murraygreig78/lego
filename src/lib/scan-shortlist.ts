/**
 * Shortlists one tapped piece on the phone, by colour and size, with nothing uploaded.
 *
 * A single piece gives no scale: a near small piece looks like a far big one. So the scale comes
 * from the last piece the user confirmed, assuming the phone stays at about the same height; being
 * 20% out still beats colour alone. Until then the shortlist uses colour only. Working the scale
 * out from everything in view was tried on a wooden table and found nothing usable.
 *
 * Scale is kept as the width of table the camera sees, in mm, so it doesn't depend on pixels.
 */
import type { ChecklistRow } from './checklist';
import { rgbToLab, type Lab } from './colour';
import { fillGaps, foregroundMask, type Pixels } from './detect';
import {
	matchScore,
	measureMask,
	partSizes,
	rankStats,
	sizeError,
	STUD_MM,
	type PieceReading,
	type RegionMeasure
} from './measure';

/** The width of table a phone held over pieces plausibly sees. */
const VIEW_MM: [number, number] = [60, 500];
/** How much a piece's colour may vary across its own surface (ΔE, lightness counting half). */
const SAME_PIECE = 16;
/** A part already counted in full is less likely than one still missing. */
const COMPLETE_PENALTY = 1.5;

/** A tapped piece: its colour, and its sides as shares of the camera view's width. */
export type TappedPiece = { rgb: string; long: number; short: number; cutOff: boolean };

/**
 * Outlines the tapped piece: the pixels like the colour under the tap. Unlike "anything that isn't
 * the table", this keeps touching pieces of different colours apart.
 */
function outlineTapped(square: Pixels): RegionMeasure | null {
	const { width, height, data } = square;
	const { mask } = foregroundMask(square);
	const lab = (p: number): Lab => rgbToLab([data[p * 4], data[p * 4 + 1], data[p * 4 + 2]]);

	// The tap may land just beside the piece: start from the nearest pixels that aren't table.
	const near: { p: number; d: number }[] = [];
	const reach = width * 0.15;
	for (let p = 0; p < mask.length; p++) {
		if (!mask[p]) continue;
		const x = p % width;
		const d = Math.hypot(x - width / 2, (p - x) / width - height / 2);
		if (d < reach) near[near.length] = { p, d };
	}
	if (near.length < 20) return null;
	near.sort((a, b) => a.d - b.d);

	// Judge the colour from a small patch: a larger one picks up neighbours in a crowded pile.
	const count = Math.max(20, Math.round((width * 0.05) ** 2));
	const sample = near.slice(0, count).map((n) => lab(n.p));
	const middle = (channel: number) => {
		const sorted = sample.map((c) => c[channel]).sort((a, b) => a - b);
		return sorted[Math.floor(sorted.length / 2)];
	};
	const seed = [middle(0), middle(1), middle(2)];
	const like = new Uint8Array(mask.length);
	for (let p = 0; p < mask.length; p++) {
		if (!mask[p]) continue;
		const c = lab(p);
		const d = Math.hypot((c[0] - seed[0]) / 2, c[1] - seed[1], c[2] - seed[2]);
		if (d < SAME_PIECE) like[p] = 1;
	}
	return measureMask(square, fillGaps(like, width, height, 2));
}

/** Measures the piece in the aiming square. `share` is the square's side / the view's width. */
export function measureTapped(square: Pixels, share: number): TappedPiece | null {
	const m = outlineTapped(square);
	if (!m) return null;
	const scale = share / square.width;
	return { rgb: m.rgb, long: m.long * scale, short: m.short * scale, cutOff: m.cutOff };
}

/** Every part in the set, likeliest first. */
export function rankTapped(
	rows: ChecklistRow[],
	piece: TappedPiece,
	widthMm: number | null
): ChecklistRow[] {
	const useSize = widthMm !== null && !piece.cutOff;
	const reading: PieceReading = {
		rgb: piece.rgb,
		...(useSize && { longMm: piece.long * widthMm, shortMm: piece.short * widthMm })
	};
	return rows
		.map((row) => ({
			row,
			score: matchScore(row, reading, useSize) + (row.missing === 0 ? COMPLETE_PENALTY : 0)
		}))
		.sort((a, b) => a.score - b.score || a.row.partName.localeCompare(b.row.partName))
		.map((r) => r.row);
}

/** The width of table in view, worked out from a piece the user has just named. */
export function widthFromConfirmed(piece: TappedPiece, partName: string): number | null {
	if (piece.cutOff) return null;
	let best: { width: number; error: number } | null = null;
	for (const size of partSizes(partName)) {
		const width = (size[1] * STUD_MM) / piece.long;
		const error = sizeError(piece.long * width, piece.short * width, size);
		if (!best || error < best.error) best = { width, error };
	}
	// A poor fit means the outline was wrong or the piece is standing on end.
	if (!best || best.error > 0.4 || best.width < VIEW_MM[0] || best.width > VIEW_MM[1]) return null;
	return best.width;
}

/** How a confirmed piece was found, kept with the scan so the app's accuracy can be measured. */
export type ScanOutcome = {
	/** Place of the right part in the phone's own list, from 1; 0 if the piece wasn't measured. */
	phoneRank: number;
	/** Whether size was used, or colour alone. */
	sized: boolean;
	/** Place of the right part in Brickognize's matches, 0 if missing. Absent if not asked. */
	onlineRank?: number;
};

/** Totals over scans. A piece that couldn't be measured counts as a miss. */
export function summariseOutcomes(outcomes: ScanOutcome[]) {
	const online = outcomes.flatMap((o) => (o.onlineRank === undefined ? [] : [o.onlineRank]));
	const stats = (ranks: number[]) => rankStats(ranks.map((r) => r || Infinity));
	return {
		phone: stats(outcomes.map((o) => o.phoneRank)),
		sized: outcomes.filter((o) => o.sized).length,
		online: stats(online)
	};
}
