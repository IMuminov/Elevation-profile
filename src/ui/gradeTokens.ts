// Grade colours come from the theme's tokens (design Part 5 step 3), so every colour scheme can set its own. Canvas and
// inline styles read them here; when the stylesheet is not loaded (unit tests) the Paper values are used.
import { cssVar } from '../util/theme';
import type { SignedGradeClass } from '../profile/gradeStrip';

/** Paper's values, the fallback when a token is empty. */
const FALLBACK = {
  classes: ['#2e7d32', '#9ccc65', '#fbc02d', '#f57c00', '#c62828'],
  signed: { '-2': '#1f5fbf', '-1': '#9dbbe9', '0': '#d6d0c2', '1': '#ef9a9a', '2': '#c62828' },
} as const;

const SIGNED_TOKEN: Record<SignedGradeClass, string> = { [-2]: '--grade-descent', [-1]: '--grade-descent-soft', 0: '--grade-flat', 1: '--grade-climb-soft', 2: '--grade-climb' };

const read = (name: string, fallback: string): string => {
  try { return cssVar(name) || fallback; } catch { return fallback; }
};

/** The five steepness classes' colours, mild to severe (`--grade-1` … `--grade-5`). */
export const gradeClassColors = (): string[] => FALLBACK.classes.map((f, i) => read(`--grade-${i + 1}`, f));

/** The colour of a signed class of the G8 strip. */
export const signedGradeColor = (cls: SignedGradeClass): string => read(SIGNED_TOKEN[cls], FALLBACK.signed[cls]);

/** The CSS for a signed class (for inline styles that follow theme changes without a repaint). */
export const signedGradeVar = (cls: SignedGradeClass): string => `var(${SIGNED_TOKEN[cls]}, ${FALLBACK.signed[cls]})`;

const lum = (hex: string): number | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
};

/** White or near-black text, whichever contrasts more with `bg` (a #rrggbb colour); near-black when it cannot tell. */
export function inkOn(bg: string): '#ffffff' | '#1b1f24' {
  const L = lum(bg);
  if (L === null) return '#1b1f24';
  const dark = lum('#1b1f24')!;
  return (1.05) / (L + 0.05) >= (L + 0.05) / (dark + 0.05) ? '#ffffff' : '#1b1f24';
}
