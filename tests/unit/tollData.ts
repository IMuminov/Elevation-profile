import { readFileSync } from 'node:fs';
import type { Facility, TariffIndex, TariffRegion } from '../../src/tolls/types';

/** Every facility of every generated region file (scripts/tolls/build.mjs output in public/tolls/). */
export function allFacilities(): Facility[] {
  const index = JSON.parse(readFileSync('public/tolls/index.json', 'utf8')) as TariffIndex;
  return index.regions.flatMap((r) => (JSON.parse(readFileSync(`public/tolls/${r.file}`, 'utf8')) as TariffRegion).facilities);
}
