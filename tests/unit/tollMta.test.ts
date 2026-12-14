import { describe, expect, it } from 'vitest';
import { parseRates, ratesFor } from '../../scripts/tolls/ops/mta.mjs';
import { matchTolls } from '../../src/tolls/match';
import { quote } from '../../src/tolls/tariff';
import type { Facility, TollOptions } from '../../src/tolls/types';
import type { LngLat } from '../../src/types';
import { allFacilities } from './tollData';

// MTA Bridges and Tunnels (Part T1-D2). Truck toll rates page, effective 2026-01-04, read 2026-12-14; only the
// 2–6 axle rows are reproduced. Same markup as the live page (a heading paragraph, then a <table>).
const table = (rows: string[][]) =>
  `<table class="mta-table-bordered"><thead><tr><th><p>Axles</p></th><th><p>E-ZPass (NYCSC)</p></th><th><p>Mid-Tier (NYCSC)</p></th><th><p>Tolls by Mail / non-NYCSC E-ZPass</p></th></tr></thead><tbody>` +
  rows.map((r) => `<tr>${r.map((c) => `<td><p>${c}</p></td>`).join('')}</tr>`).join('') +
  `</tbody></table>`;
const MAJOR = [['2 Axle ', '$13.49', '$18.87', '$24.07'], ['3 Axle ', '$22.10', '$31.00', '$39.62'], ['4 Axle ', '$28.26', '$39.08', '$49.54'], ['5 Axle ', '$36.84', '$51.19', '$65.10'], ['6 Axles or Greater', '$42.98', '$59.26', '$75.00']];
const MINOR = [['2 Axle ', '$6.75', '$9.43', '$12.03'], ['3 Axle ', '$11.05', '$15.50', '$19.82'], ['4 Axle ', '$14.13', '$19.53', '$24.76'], ['5 Axle ', '$18.43', '$25.61', '$32.55'], ['6 Axles or Greater', '$21.50', '$29.64', '$37.51']];
const PAGE = `<script>var x = "Cross Bay and Marine Parkway Bridges <table>";</script>
<h2>Robert F. Kennedy, Bronx-Whitestone, Throgs Neck, and Verrazzano-Narrows Bridges and Queens Midtown and Hugh L. Carey Tunnels</h2>${table(MAJOR)}
<h2>Cross Bay and Marine Parkway Bridges</h2>${table(MINOR)}<p>Note: E-ZPass rates apply to NYCSC customers only.</p>`;

describe('MTA truck page parser', () => {
  it('reads both tables, classes 2–6, in cents', () => {
    const t = parseRates(PAGE) as Record<string, Record<number, Record<string, number>>>;
    expect(t.major![5]).toEqual({ ezpass: 3684, mid: 5119, mail: 6510 });
    expect(t.major![6]).toEqual({ ezpass: 4298, mid: 5926, mail: 7500 });
    expect(t.minor![5]).toEqual({ ezpass: 1843, mid: 2561, mail: 3255 });
  });
  it('7 axles pay the same flat charge as 6 axles or greater', () => {
    const t = parseRates(PAGE) as { major: Record<number, Record<string, number>> };
    expect(ratesFor(t.major, 'ezpass')).toEqual([1349, 2210, 2826, 3684, 4298, 4298]);
  });
  it('fails loudly when a table, a column or a row moves', () => {
    expect(() => parseRates('<p>nothing</p>')).toThrow(/table was not found/);
    expect(() => parseRates(PAGE.replace('Mid-Tier (NYCSC)', 'Tolls by Mail').replace('Tolls by Mail / non-NYCSC E-ZPass', 'Mid-Tier'))).toThrow(/column order/);
    expect(() => parseRates(PAGE.replace('5 Axle ', '5 Axle x'))).toThrow(/no 5-axle row/);
    expect(() => parseRates(PAGE.replace('$36.84', 'n/a'))).toThrow(/bad row/);
  });
});

const facilities = allFacilities();
const byId = (id: string): Facility => facilities.find((f) => f.id === id)!;
const TUE_NOON = '2026-12-15T12:00:00-05:00';
const at = (extra: Partial<TollOptions> = {}): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'NY', departure: Date.parse(TUE_NOON), ...extra });

const IDS = ['mta-bronx-whitestone-bridge', 'mta-throgs-neck-bridge', 'mta-verrazzano-narrows-bridge', 'mta-queens-midtown-tunnel', 'mta-hugh-l-carey-tunnel', 'mta-marine-parkway-bridge', 'mta-cross-bay-bridge'];

describe('MTA tariff (5 axles)', () => {
  it('covers FHWA 161–166, 176 and 177 as verified facilities', () => {
    const all = ['mta-rfk-bridge', ...IDS];
    expect(all.map((id) => byId(id).status)).toEqual(all.map(() => 'verified'));
    expect(all.flatMap((id) => byId(id).fhwaIds).sort()).toEqual([161, 162, 163, 164, 165, 166, 176, 177]);
  });
  it('NY (NYCSC) E-ZPass pays the E-ZPass rate; every other issuer, plate and cash pay Tolls by Mail', () => {
    const v = byId('mta-verrazzano-narrows-bridge');
    const p = (o: TollOptions) => quote(v, 'mta-verrazzano-narrows-bridge-0', '*', o, o.departure).amount;
    expect(p(at())).toBe(36.84);
    expect(p(at({ agency: 'NJ' }))).toBe(65.1);
    expect(p(at({ agency: 'other', payment: 'plate' }))).toBe(65.1);
    expect(p(at({ payment: 'cash' }))).toBe(65.1);
  });
  it('the minor crossings are about half the price, and 6+ axles are one flat charge', () => {
    const cb = byId('mta-cross-bay-bridge');
    const p = (o: TollOptions) => quote(cb, 'mta-cross-bay-bridge-0', '*', o, o.departure).amount;
    expect(p(at())).toBe(18.43);
    expect(p(at({ axles: 6 }))).toBe(21.5);
    expect(p(at({ axles: 7 }))).toBe(21.5);
  });
  it('the schedule starts on 2026-01-04 and is open-ended', () => {
    const f = byId('mta-throgs-neck-bridge');
    const p = (iso: string) => quote(f, 'mta-throgs-neck-bridge-0', '*', at(), Date.parse(iso));
    expect(p('2026-01-03T12:00:00-05:00')).toMatchObject({ status: 'estimated', amount: 36.84 }); // before: nearest version
    expect(p('2026-01-04T12:00:00-05:00').status).toBe('verified');
    expect(p('2031-01-01T12:00:00-05:00').status).toBe('verified');
  });
  it('records the tunnel limits: 12 ft 1 in, no hazardous materials', () => {
    for (const id of ['mta-queens-midtown-tunnel', 'mta-hugh-l-carey-tunnel']) {
      expect(byId(id).restrictions).toMatchObject({ maxHeightIn: 145, maxWeightLb: 80000 });
      expect(byId(id).restrictions?.hazmat).toBeTruthy();
    }
    expect(byId('mta-throgs-neck-bridge').restrictions?.maxHeightIn).toBe(162);
  });
});

// ---- synthetic straight carriageways through each charge point: both directions are charged ----
const METRES_PER_DEG = 111_320;
function through(at0: LngLat, bearing: number, km = 1, step = 0.1): LngLat[] {
  const rad = (bearing * Math.PI) / 180;
  const out: LngLat[] = [];
  for (let k = -km; k <= km + 1e-9; k += step) {
    out.push([at0[0] + (k * 1000 * Math.sin(rad)) / (METRES_PER_DEG * Math.cos((at0[1] * Math.PI) / 180)), at0[1] + (k * 1000 * Math.cos(rad)) / METRES_PER_DEG]);
  }
  return out;
}

describe.each(IDS)('%s', (id) => {
  const f = byId(id);
  const major = !/marine|cross-bay/.test(id);
  const expected = major ? 36.84 : 18.43;
  it('has one charge point per direction, with opposite headings', () => {
    expect(f.points).toHaveLength(2);
    const [a, b] = f.points!;
    const diff = Math.abs(((a!.bearing - b!.bearing + 360) % 360) - 180);
    expect(diff).toBeLessThanOrEqual(30);
  });
  it.each([0, 1])('is charged crossing in direction %i, once', (i) => {
    const p = f.points![i]!;
    const coords = through(p.at, p.bearing);
    const m = matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names: f.roads ?? [] }], facilities, options: at(), duration: 600 });
    const mine = m.charges.filter((c) => c.facility?.id === id);
    expect(mine.map((c) => [c.kind, c.quote?.amount])).toEqual([['point', expected]]);
  });
});

// RFK: one point per span, heading toward Randalls Island; a trip between any two spans is charged once.
describe('RFK / Triborough Bridge', () => {
  const rfk = byId('mta-rfk-bridge');
  const span = (i: number) => rfk.points![i]!; // 0 Manhattan, 1 Bronx, 2 Queens
  const trip = (from: number, to: number): LngLat[] => [
    ...through(span(from).at, span(from).bearing, 0.5), // onto the island over the origin span
    ...through(span(to).at, (span(to).bearing + 180) % 360, 0.5), // off it over the destination span
  ];
  it.each([
    [0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1],
  ])('span %i → span %i: one charge of $36.84 (5 axles, NY E-ZPass)', (a, b) => {
    const coords = trip(a, b);
    const m = matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names: rfk.roads }], facilities, options: at(), duration: 600 });
    const mine = m.charges.filter((c) => c.facility?.id === 'mta-rfk-bridge');
    expect(mine.map((c) => [c.kind, c.quote?.amount])).toEqual([['point', 36.84]]);
  });
});
