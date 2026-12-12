import { DEFAULT_EXAGGERATION, EXAGGERATION_MAX, EXAGGERATION_MIN, EXAGGERATION_SCHEMA, EXAGGERATION_STEP } from '../config';

/**
 * Terrain exaggeration saved by earlier builds, mapped onto the 1–10× slider (0.5× steps, default 1.5×).
 *
 * History of what was stored:
 * - no `exagSchema`: 1–3× slider (PLAN §4.4) → reset to the default;
 * - schema 2 without `roadPalette` and 50: the short-lived 50× default → reset;
 * - schema 2 and exactly 1: the 1× default of the 1–100× build. A deliberate 1× cannot be told apart from it,
 *   and settings were saved on every change, so it is treated as the untouched default → reset to the default;
 * - schema 2, any other number: a value the driver chose → kept, clamped into 1–10×;
 * - schema 3 and exactly 3: the 3× default of that build, untouched for the same reason → the 1.5× default;
 * - schema 3, any other number: kept, clamped and rounded to the slider's step (0.5×);
 * - schema 4 (current): kept, clamped and rounded to the step.
 */
export function migrateExaggeration(stored: unknown, schema: unknown, roadPalette: unknown): number {
  if (typeof stored !== 'number' || !Number.isFinite(stored)) return DEFAULT_EXAGGERATION;
  const clamp = (v: number) =>
    Math.min(EXAGGERATION_MAX, Math.max(EXAGGERATION_MIN, Math.round(v / EXAGGERATION_STEP) * EXAGGERATION_STEP));
  if (schema === EXAGGERATION_SCHEMA) return clamp(stored);
  if (schema === 3) return stored === 3 ? DEFAULT_EXAGGERATION : clamp(stored);
  if (schema !== 2) return DEFAULT_EXAGGERATION;
  if (stored === 1) return DEFAULT_EXAGGERATION;
  if (stored === 50 && roadPalette !== true) return DEFAULT_EXAGGERATION;
  return clamp(stored);
}
