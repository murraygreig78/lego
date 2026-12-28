/**
 * The shortlist experiment: for every piece the user has assigned (the right answers), where does
 * the right part land in the shortlist under each way of ranking? Pure, so it can be tested.
 */
import type { ChecklistRow } from './checklist';
import {
	applyGains,
	fitGains,
	fitScale,
	rankOf,
	rankStats,
	shortlist,
	studSize,
	type Gains,
	type PieceReading,
	type RankStats
} from './measure';

export const VARIANTS = [
	{ id: 'today', label: 'Colour, as the app ranks now' },
	{ id: 'colour', label: 'Colour, measured inside the outline' },
	{ id: 'balanced', label: 'Colour, corrected for the light' },
	{ id: 'size', label: 'Colour + size' },
	{ id: 'balancedSize', label: 'Colour corrected + size' }
] as const;

export type VariantId = (typeof VARIANTS)[number]['id'];

export type MeasuredPiece = {
	/** The row the user assigned, if any. */
	key?: string;
	/** Average colour from piece detection (what the app ranks by today). */
	detectedRgb: string;
	/** Median colour inside the outline, measured on a full-size crop. */
	rgb: string;
	/** Tightest rotated rectangle, in stored-photo pixels; 0 if it couldn't be measured. */
	long: number;
	short: number;
};

export type PhotoMeasures = { photoId: string; pieces: MeasuredPiece[] };

export type CaseResult = {
	partName: string;
	colorName: string;
	studs: [number, number] | null;
	/** Measured size in studs (short side first), if the photo's scale was found. */
	measuredStuds: [number, number] | null;
	ranks: Record<VariantId, number>;
};

export type PhotoResult = {
	photoId: string;
	pieces: number;
	assigned: number;
	mmPerPx: number | null;
	/** How well sizes fitted at that scale: 0 is perfect, 0.69 is off by double. */
	fitError: number | null;
	gains: Gains;
};

export type Report = {
	stats: Record<VariantId, RankStats>;
	photos: PhotoResult[];
	cases: CaseResult[];
	rows: number;
	rowsWithSize: number;
};

export function runShortlistTest(photos: PhotoMeasures[], rows: ChecklistRow[]): Report {
	const byKey = new Map(rows.map((r) => [r.key, r]));
	const footprints = rows.map((r) => studSize(r.partName)).filter((s) => s !== null);
	const palette = [...new Set(rows.map((r) => r.colorRgb))];
	const cases: CaseResult[] = [];
	const photoResults: PhotoResult[] = [];

	for (const photo of photos) {
		const measured = photo.pieces.filter((p) => p.long > 0 && p.short > 0);
		const scale = fitScale(measured, footprints);
		const gains = fitGains(
			photo.pieces.map((p) => p.rgb),
			palette
		);
		const assigned = photo.pieces.filter((p) => p.key && byKey.has(p.key));
		photoResults.push({
			photoId: photo.photoId,
			pieces: photo.pieces.length,
			assigned: assigned.length,
			mmPerPx: scale?.mmPerPx ?? null,
			fitError: scale?.medianError ?? null,
			gains
		});

		for (const piece of assigned) {
			const row = byKey.get(piece.key!)!;
			const size =
				scale && piece.long > 0
					? { longMm: piece.long * scale.mmPerPx, shortMm: piece.short * scale.mmPerPx }
					: {};
			const readings: Record<VariantId, [PieceReading, boolean]> = {
				today: [{ rgb: piece.detectedRgb }, false],
				colour: [{ rgb: piece.rgb }, false],
				balanced: [{ rgb: applyGains(piece.rgb, gains) }, false],
				size: [{ rgb: piece.rgb, ...size }, true],
				balancedSize: [{ rgb: applyGains(piece.rgb, gains), ...size }, true]
			};
			const ranks = Object.fromEntries(
				VARIANTS.map(({ id }) => {
					const [reading, useSize] = readings[id];
					return [id, rankOf(shortlist(rows, reading, useSize), row.key)];
				})
			) as Record<VariantId, number>;
			cases.push({
				partName: row.partName,
				colorName: row.colorName,
				studs: studSize(row.partName),
				measuredStuds:
					'longMm' in size && size.longMm && size.shortMm
						? [size.shortMm / 8, size.longMm / 8]
						: null,
				ranks
			});
		}
	}

	const stats = Object.fromEntries(
		VARIANTS.map(({ id }) => [id, rankStats(cases.map((c) => c.ranks[id]))])
	) as Record<VariantId, RankStats>;
	return {
		stats,
		photos: photoResults,
		cases,
		rows: rows.length,
		rowsWithSize: rows.filter((r) => studSize(r.partName)).length
	};
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const studsText = (s: [number, number] | null) =>
	s ? `${+s[0].toFixed(1)}×${+s[1].toFixed(1)}` : '–';

/** Plain text for the user to copy and paste back. */
export function formatReport(report: Report, setNum: string, device: string): string {
	const lines = [
		`Shortlist test · set ${setNum} · ${new Date().toISOString().slice(0, 16)}`,
		`Device: ${device}`,
		`Parts list: ${report.rows} rows, ${report.rowsWithSize} with a size in the name`,
		`Pieces tested: ${report.cases.length}`,
		'',
		'Where the right part landed (top 1 / top 3 / top 10, median position):'
	];
	for (const { id, label } of VARIANTS) {
		const s = report.stats[id];
		lines.push(`- ${label}: ${pct(s.top1)} / ${pct(s.top3)} / ${pct(s.top10)}, median ${s.median}`);
	}
	lines.push('', 'Photos:');
	for (const p of report.photos) {
		lines.push(
			`- ${p.photoId.slice(0, 8)}: ${p.assigned}/${p.pieces} assigned, scale ${
				p.mmPerPx ? p.mmPerPx.toFixed(3) + ' mm/px' : 'not found'
			}, size fit ${p.fitError?.toFixed(2) ?? '–'}, light ${p.gains.map((g) => g.toFixed(2)).join('/')}`
		);
	}
	lines.push(
		'',
		'Pieces (actual size · measured size · rank: today, colour, light, size, light+size):'
	);
	for (const c of report.cases) {
		const r = VARIANTS.map(({ id }) => (Number.isFinite(c.ranks[id]) ? c.ranks[id] : '–')).join(
			','
		);
		lines.push(
			`- ${c.partName} (${c.colorName}) · ${studsText(c.studs)} · ${studsText(c.measuredStuds)} · ${r}`
		);
	}
	return lines.join('\n');
}
