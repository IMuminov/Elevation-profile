// Colour maths for the theme tests: WCAG contrast, CIELAB ΔE76 and colour-vision-deficiency simulation (Machado,
// Oliveira & Fernandes 2009, severity 1.0, applied in linear sRGB). Written apart from scripts/make-tokens.mjs on purpose.
import { readFileSync } from 'node:fs';

export const tokensCss = (): string => readFileSync('src/styles/tokens.css', 'utf8');

/** The tokens of one generated block: `[data-scheme='id']` (day) or `[data-scheme='id'][data-theme='dark']` (night). */
export function block(css: string, id: string, night: boolean): Map<string, string> {
  const sel = night ? `[data-scheme='${id}'][data-theme='dark'] {` : `[data-scheme='${id}'] {`;
  const at = css.indexOf(sel);
  if (at < 0) throw new Error(`no block ${sel}`);
  const body = css.slice(at + sel.length, css.indexOf('}', at));
  return new Map([...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

type RGB = [number, number, number];
const channels = (hex: string): RGB => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: readonly number[]): string => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** `rgba(r, g, b, a)` laid over an opaque `#rrggbb`. */
export function over(rgba: string, under: string): string {
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)$/.exec(rgba.trim());
  if (!m) return rgba;
  const a = Number(m[4]);
  const u = channels(under);
  return toHex([1, 2, 3].map((i, k) => u[k]! + (Number(m[i]) - u[k]!) * a));
}

const linear = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const lum = (hex: string): number => { const [r, g, b] = channels(hex).map(linear) as RGB; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string): number => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

export type Vision = 'normal' | 'deutan' | 'protan';
const MACHADO: Record<Exclude<Vision, 'normal'>, readonly RGB[]> = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};

/** CIELAB (D65) of a colour as seen with the given vision. */
export function lab(hex: string, vision: Vision = 'normal'): RGB {
  let l = channels(hex).map(linear) as RGB;
  if (vision !== 'normal') l = MACHADO[vision].map((r) => Math.min(1, Math.max(0, r[0] * l[0] + r[1] * l[1] + r[2] * l[2]))) as RGB;
  const [r, g, b] = l;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

/** ΔE76 between two colours as seen with the given vision. */
export function deltaE(a: string, b: string, vision: Vision = 'normal'): number {
  const x = lab(a, vision), y = lab(b, vision);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
