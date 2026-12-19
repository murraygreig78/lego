/** Colour helpers for matching a photographed piece to the set's colours. */

export type Lab = [number, number, number];

export function hexToRgb(hex: string): [number, number, number] {
	const clean = hex.replace(/^#/, '');
	const n = Number.parseInt(clean.length === 6 ? clean : '000000', 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** sRGB (0–255) to CIE L*a*b* (D65), where straight-line distance roughly tracks what eyes see. */
export function rgbToLab([r, g, b]: [number, number, number]): Lab {
	const lin = (v: number) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	const [lr, lg, lb] = [lin(r), lin(g), lin(b)];
	const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047;
	const y = lr * 0.2126 + lg * 0.7152 + lb * 0.0722;
	const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883;
	const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	const [fx, fy, fz] = [f(x), f(y), f(z)];
	return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 colour difference between two hex colours. About 2.3 is the smallest visible step. */
export function colourDistance(a: string, b: string): number {
	const [l1, a1, b1] = rgbToLab(hexToRgb(a));
	const [l2, a2, b2] = rgbToLab(hexToRgb(b));
	return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}
