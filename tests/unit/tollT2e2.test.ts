import { describe, expect, it } from 'vitest';
import { parseSummary } from '../../scripts/tolls/ops/ert.mjs';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// The owner's summary of driveerc.com (checked 2026-12-15), as pdftotext prints it.
const TEXT = ` Current: 2026 heavy vehicle rates (effective Jan 1, 2026)
        Monday – Friday                                                   E-ZPass              Pay by Plate
        12:00 a.m. – 5:30 a.m.                                            $7.25                $12.08
        5:30 a.m. – 9:00 a.m. (PEAK)                                      $13.59               $18.42
        9:00 a.m. – 2:30 p.m.                                             $7.25                $12.08
        2:30 p.m. – 7:00 p.m. (PEAK)                                      $13.59               $18.42
        7:00 p.m. – 12:00 a.m.                                            $7.25                $12.08
 Pay by Plate rates include a $4.83 processing fee.

 Upcoming: 2027 heavy vehicle rates (effective Jan 1, 2027)
        Monday – Friday                                                   E-ZPass              Pay by Plate
        12:00 a.m. – 5:30 a.m.                                            $7.50                $12.50
        5:30 a.m. – 9:00 a.m. (PEAK)                                      $14.07               $19.07
        9:00 a.m. – 2:30 p.m.                                             $7.50                $12.50
        2:30 p.m. – 7:00 p.m. (PEAK)                                      $14.07               $19.07
        7:00 p.m. – 12:00 a.m.                                            $7.50                $12.50
 2027 Pay by Plate rates include a $5.00 processing fee. Same weekend/holiday off-peak rule.`;

describe('Elizabeth River Tunnels summary', () => {
  it('2026 and 2027 rates in cents', () => {
    expect(parseSummary(TEXT)).toEqual({
      '2026': { peak: 1359, off: 725, platePeak: 1842, plateOff: 1208 },
      '2027': { peak: 1407, off: 750, platePeak: 1907, plateOff: 1250 },
    });
  });
  it('fails when plate − E-ZPass is not the printed fee, or a band differs', () => {
    expect(() => parseSummary(TEXT.replace('$4.83', '$4.00'))).toThrow(/fee/);
    expect(() => parseSummary(TEXT.replace('$13.59               $18.42\n        9:00', '$13.60               $18.42\n        9:00'))).toThrow(/differ/);
  });
});

// The public truck router never routes through the tunnels (every Norfolk ↔ Portsmouth truck route takes the South Norfolk Jordan
// Bridge, VA 337), so the paths are built along the OSM carriageways: ~120 m either side of the gantry, flagged as a toll run.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'e-zpass', agency: 'other', departure: 0 };
const through = (at: [number, number], hdg: number): [number, number][] => {
  const r = (hdg * Math.PI) / 180;
  const step = (m: number): [number, number] => [at[0] + (Math.sin(r) * m) / 89000, at[1] + (Math.cos(r) * m) / 111000];
  return [step(-120), step(-60), at, step(60), step(120)];
};
const charge = (at: [number, number], hdg: number, when: string, o: Partial<TollOptions> = {}) => {
  const coords = through(at, hdg);
  return matchTolls({ coords, runs: [{ from: 0, to: 4, names: ['I 264'] }], facilities, options: { ...base, departure: Date.parse(when), ...o }, duration: 60 }).charges.map((c) => [c.point?.name ?? null, c.quote?.amount ?? null]);
};
const MT_EB: [number, number] = [-76.302409, 36.830892];
const DT_WB: [number, number] = [-76.324384, 36.852525];

describe('Elizabeth River Tunnels (path along the OSM carriageways, 5 axles)', () => {
  it('Midtown eastbound: peak $13.59 on a Wednesday morning, off-peak $7.25 at midday, 2027 peak $14.07', () => {
    expect(charge(MT_EB, 88, '2026-12-16T08:00:00-05:00')).toEqual([['Midtown Tunnel', 13.59]]);
    expect(charge(MT_EB, 88, '2026-12-16T11:00:00-05:00')).toEqual([['Midtown Tunnel', 7.25]]);
    expect(charge(MT_EB, 88, '2027-03-03T17:00:00-05:00')).toEqual([['Midtown Tunnel', 14.07]]);
  });
  it('Downtown westbound: Pay by Plate $18.42 at peak; a Saturday is off-peak all day', () => {
    expect(charge(DT_WB, 267, '2026-12-16T17:00:00-05:00', { payment: 'plate' })).toEqual([['Downtown Tunnel', 18.42]]);
    expect(charge(DT_WB, 267, '2026-12-19T17:00:00-05:00')).toEqual([['Downtown Tunnel', 7.25]]);
  });
  it('2-axle vehicles are not priced', () => {
    expect(charge(MT_EB, 88, '2026-12-16T11:00:00-05:00', { axles: 2 })).toEqual([['Midtown Tunnel', null]]);
  });
});
