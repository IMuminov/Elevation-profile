// The drawing under the road signs: a road that swings from side to side past them, contour lines and trees. Units are
// the design's, 402 across; the ground may reach further out on both sides. The same day is always drawn the same. Pure.
export const ROAD_W = 402;
const LEFT = 92, RIGHT = 310;
export type Side = 'l' | 'r';
/** A stretch of road from `y0` to `y1` on one side, a sign on the other. */
export interface Reach { y0: number; y1: number; side: Side }

/** Where the middle of the road is at `y`: straight along a reach, easing over to the next one. */
export function roadX(reaches: readonly Reach[], y: number): number {
  const x = (r: Reach): number => (r.side === 'l' ? LEFT : RIGHT);
  const EASE = 90;
  for (let i = 0; i < reaches.length; i++) {
    const r = reaches[i]!, n = reaches[i + 1];
    if (!n || y < r.y1 - EASE) return x(r);
    if (y < r.y1 + EASE) { const u = (y - r.y1 + EASE) / (2 * EASE); return x(r) + (x(n) - x(r)) * u * u * (3 - 2 * u); }
  }
  return LEFT;
}

export function roadPath(reaches: readonly Reach[], height: number): string {
  let d = '';
  for (let y = -20; y <= height + 20; y += 10) d += `${d ? 'L' : 'M'}${roadX(reaches, y).toFixed(1)} ${y}`;
  return d;
}

/** A small repeatable random (mulberry32). */
export function random(seed: number): () => number {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Hills as rings of wobbly contour lines over [x0, x1] × [0, height]; the third ring of each is the heavier one. */
export function contours(x0: number, x1: number, height: number): { d: string; heavy: boolean }[] {
  const rnd = random(7), out: { d: string; heavy: boolean }[] = [];
  const cell = 330;
  for (let y = 0; y < height + cell; y += cell) {
    for (let x = x0 - ((x0 % cell) + cell) % cell; x < x1 + cell; x += cell) {
      const cx = x + rnd() * cell, cy = y + rnd() * cell, w1 = rnd() * 6, w2 = rnd() * 6, flat = 0.6 + rnd() * 0.35, n = 4 + Math.floor(rnd() * 3);
      for (let k = 1; k <= n; k++) {
        const r = 16 + k * 27, p: string[] = [];
        for (let a = 0; a < 36; a++) {
          const t = (a / 36) * 2 * Math.PI, q = r * (1 + 0.13 * Math.sin(2 * t + w1) + 0.07 * Math.sin(3 * t + w2));
          p.push(`${(cx + Math.cos(t) * q).toFixed(0)} ${(cy + Math.sin(t) * q * flat).toFixed(0)}`);
        }
        out.push({ d: `M${p.join('L')}Z`, heavy: k === 3 });
      }
    }
  }
  return out;
}

/** Trees clear of the road, as one path; the signs stand in front of the few behind them. */
export function trees(reaches: readonly Reach[], x0: number, x1: number, height: number): string {
  const rnd = random(11);
  let d = '';
  for (let n = Math.round(((x1 - x0) * height) / 21_000); n > 0; n--) {
    const x = x0 + rnd() * (x1 - x0), y = 150 + rnd() * (height - 160), s = 0.8 + rnd() * 0.5;
    if (Math.abs(x - roadX(reaches, y)) < 74) continue;
    const at = (dx: number, dy: number): string => `${(x + dx * s).toFixed(1)} ${(y + dy * s).toFixed(1)}`;
    d += `M${at(0, -24)}L${at(8, -9)}L${at(4, -9)}L${at(11, 3)}L${at(2, 3)}L${at(2, 8)}L${at(-2, 8)}L${at(-2, 3)}L${at(-11, 3)}L${at(-4, -9)}L${at(-8, -9)}Z`;
  }
  return d;
}
