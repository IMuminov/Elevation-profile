// Types for scripts/make-tokens.mjs (imported by tests/unit/theme).
export interface SchemeSet {
  bg: string; card: string; panel: string; field: string; fieldHover: string; fg: string; muted: string; border: string;
  primary: string; primaryHover: string; ok: string; warn: string; bad: string; dim: string;
  viz: readonly string[]; grades: readonly string[]; signed: readonly string[];
  nav?: readonly string[]; route?: string; ends?: readonly string[]; hatch?: boolean;
}
export const SCHEMES: Record<string, { name: string; day: SchemeSet; night: SchemeSet }>;
export const CLASSIC: readonly string[];
export function tokens(s: SchemeSet, dark: boolean): Record<string, string>;
export function buildTokensCss(): string;
export function textPairs(s: SchemeSet, t: Record<string, string>): Array<[string, string, string]>;
export function contrast(a: string, b: string): number;
export const THEME_COLORS: Record<string, readonly [string, string]>;
