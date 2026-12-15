import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byAxles, parseSchedule } from '../../scripts/tolls/ops/gmx.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-gmx.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);

// GMX "Toll Rate Schedule" page 1 (pdftotext -layout excerpt, read 2026-12-15)
describe('GMX Toll Rate Schedule', () => {
  const page = [
    '                        Location & Direction of Travel',
    '                                                    2 - axles        3 - axles       4 - axles       5 - axles   axle (each)',
    'Gratigny (SR924) - Eastbound and Westbound',
    'SR924 (at 57th Ave)                                             SunPass            $        0.47    $       0.94    $       0.94    $       0.94     $         -',
    '                                                           Toll-By-Plate                     0.94           1.88            2.82            3.76            0.94',
    'Dolphin (SR836) - Ramps',
    'SR836 (27th Ave NB & SB)                                        SunPass            $        0.28    $       0.56    $       0.56    $       0.56     $         -',
    '                                                           Toll-By-Plate                     0.56           1.12            1.68            2.24            0.56',
  ].join('\n');
  it('reads each gantry row with its section; a "Ramps" section marks ramp gantries', () => {
    expect(parseSchedule(page)).toEqual([
      { section: 'Gratigny (SR924)', label: 'SR924 (at 57th Ave)', ramp: false, sunpass: [47, 94, 94, 94, 0], plate: [94, 188, 282, 376, 94] },
      { section: 'Dolphin (SR836)', label: 'SR836 (27th Ave NB & SB)', ramp: true, sunpass: [28, 56, 56, 56, 0], plate: [56, 112, 168, 224, 56] },
    ]);
    expect(() => parseSchedule(page.replace('3.76            0.94', '3.76'))).toThrow(/bad Toll-By-Plate/);
    expect(() => parseSchedule(page.split('\n').slice(0, 4).join('\n'))).toThrow(/no Toll-By-Plate/);
  });
  it('SunPass stays at the 5-axle rate above five axles; Toll-By-Plate adds each axle', () => {
    expect(byAxles([47, 94, 94, 94, 0])).toEqual([47, 94, 94, 94, 94, 94]);
    expect(byAxles([94, 188, 282, 376, 94])).toEqual([94, 188, 282, 376, 470, 564]);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-gmx.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb, 5 axles.
describe('GMX (recorded Valhalla truck routes)', () => {
  it('Dolphin Expressway end to end, both directions: four mainline gantries, $4.52 SunPass, $18.08 Toll-By-Plate', () => {
    const want = [['SR836 (at 137th Ave)', 0.56], ['SR836 (at 97th Ave)', 1.32], ['SR836 (at 57th Ave)', 1.32], ['SR836 (at 17th Ave)', 1.32]];
    expect(priced('sr836-eb')).toEqual(want);
    expect(priced('sr836-wb')).toEqual([...want].reverse());
    expect(match('sr836-eb', { payment: 'plate' }).known).toBeCloseTo(18.08, 2);
  });
  it('a ramp gantry only on the ramp: westbound exit to NW 87th Ave pays the 84th Ave ramp; nearby mainline routes do not', () => {
    expect(priced('sr836-87th-exit-wb')).toEqual([['SR836 (at 57th Ave)', 1.32], ['SR836 West (84th Ave) (ramp)', 0.56]]);
    expect(priced('sr836-87th-exit-eb')).toEqual([['SR836 (at 97th Ave)', 1.32]]);
    expect(priced('sr836-12th-entry-wb')).toEqual([['SR836 (at 17th Ave)', 1.32]]);
  });
  it('Don Shula, Airport Expressway, Gratigny and Snapper Creek', () => {
    expect(priced('sr874-nb')).toEqual([['SR874 (at Turnpike)', 0.46], ['SR874 (at Killian)', 0.46], ['SR874 (at SR826)', 0.94]]);
    expect(priced('sr112-eb')).toEqual([['SR112 (at 32nd Ave)', 0.66], ['SR112 (at 17th Ave)', 0.66]]);
    expect(priced('sr924-wb')).toEqual([['SR924 (at 42nd Ave)', 0.94], ['SR924 (at 57th Ave)', 0.94]]);
    expect(priced('sr924-eb', { payment: 'plate' })).toEqual([['SR924 (at 57th Ave)', 3.76]]);
    expect(priced('sr878-eb')).toEqual([['SR878 (at SR826)', 0.46]]);
    expect(priced('sr878-wb')).toEqual([['SR878 (at SR826)', 0.46]]);
  });
});
