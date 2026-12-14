import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRates, ratesFor, tableFromModel } from '../../scripts/tolls/ops/port-authority.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import { payColumn, quote } from '../../src/tolls/tariff';
import type { Facility, TollOptions } from '../../src/tolls/types';
import type { LngLat, Route } from '../../src/types';
import { allFacilities } from './tollData';

// Port Authority of NY & NJ (Part T1-D). Rates: Truckers' Guide, April 2026 (effective 2026-01-04) and the toll page
// ("July 2026 Toll Rates"), read 2026-12-14. Only the truck rows (classes 2–6) are reproduced here.
const cell = (v: string) => `<td style="text-align: center;">${v}</td>`;
const truckRow = (cls: string, label: string, axles: string, v: string[]) => `<tr><td>${cls}</td><td>${label}</td><td>&nbsp;</td><td>&nbsp;</td><td>${axles}</td>${v.map(cell).join('')}</tr>`;
const HTML = `<table><caption>July 2026 Toll Rates</caption>
<tr><td colspan="16"><b>TOLLS ARE COLLECTED ONLY ENTERING NEW YORK.</b></td></tr>
<tr><td rowspan="2"><b>CLASS</b></td><td rowspan="2"><b>VEHICLE TYPE</b></td><td>EASTBOUND<br> TOLL ONLY</td><td>&nbsp;</td><td>EASTBOUND<br> TOLL ONLY</td><td rowspan="2"><b>TOLLS BY MAIL<br> ALL HOURS</b></td></tr>
<tr><td><b>OFF-PEAK HOURS</b></td><td><b>PEAK HOURS</b></td><td><b>MID-TIER^</b></td><td><b>TRUCKS WEEKDAY<br> OVERNIGHT HOURS</b></td></tr>
${truckRow('1', 'VEHICLES WITH TWO AXLES &amp; SINGLE REAR WHEELS', '2', ['$14.79', '$16.79', '$19.55', 'N/A', '$23.30'])}
${truckRow('2', 'VEHICLES WITH TWO AXLES &amp; DUAL REAR WHEELS', '2', ['$43.34', '$45.34', '$48.34', '$40.34', '$51.34'])}
${truckRow('3', 'VEHICLES WITH THREE AXLES', '3', ['$65.01', '$68.01', '$72.51', '$60.51', '$77.01'])}
${truckRow('4', 'VEHICLES WITH FOUR AXLES', '4', ['$86.68', '$90.68', '$96.68', '$80.68', '$102.68'])}
${truckRow('5', 'VEHICLES WITH FIVE AXLES', '5', ['$108.35', '$113.35', '$120.85', '$100.85', '$128.35'])}
${truckRow('6', 'VEHICLES WITH AT LEAST SIX AXLES', '6 &amp; Up', ['$130.02<br>Additional Axles<br>$21.67 each', '$136.02 Additional Axles $22.67 each', '$145.02 Additional Axles $24.17 each', '$121.02 Additional Axles $20.17 each', '$154.02 Additional Axles $25.67 each'])}
</table>`;

describe('Port Authority rate table parser', () => {
  it('reads classes 2–6 and the additional-axle toll, in the published column order', () => {
    const t = parseRates(HTML) as { rows: Record<number, Record<string, number>>; extra: Record<string, number> };
    expect(t.rows[5]).toEqual({ off: 10835, peak: 11335, mid: 12085, night: 10085, mail: 12835 });
    expect(t.rows[2]!.night).toBe(4034);
    expect(t.extra).toEqual({ off: 2167, peak: 2267, mid: 2417, night: 2017, mail: 2567 });
  });
  it('7 axles pay the 6-axle toll plus one additional axle', () => {
    const t = parseRates(HTML);
    expect(ratesFor(t, 'off')).toEqual([4334, 6501, 8668, 10835, 13002, 15169]);
    expect(ratesFor(t, 'night')[5]).toBe(12102 + 2017);
  });
  it('fails loudly when the columns move or a row is missing', () => {
    expect(() => parseRates(HTML.replace('OFF-PEAK HOURS', 'PEAK HOURS ').replace('<b>PEAK HOURS</b>', '<b>OFF-PEAK HOURS</b>'))).toThrow(/column order/);
    expect(() => parseRates(HTML.replace(/<tr><td>5<\/td>.*?<\/tr>/s, ''))).toThrow(/no class 5 row/);
    expect(() => parseRates('<table></table>')).toThrow(/header row/);
  });
  it('finds the table inside the page model JSON', () => {
    const json = JSON.stringify({ ':items': { text: { text: '<p>x</p>' }, table: { text: HTML } } });
    expect(tableFromModel(json)).toBe(HTML);
    expect(() => tableFromModel('{"a":"b"}')).toThrow(/not found/);
  });
});

const facilities = allFacilities();
const byId = (id: string): Facility => facilities.find((f) => f.id === id)!;
const at = (iso: string, extra: Partial<TollOptions> = {}): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'NJ', departure: Date.parse(iso), ...extra });
const TUE_NOON = '2026-12-15T12:00:00-05:00';

describe('Port Authority tariff (5 axles)', () => {
  const lincoln = byId('pa-lincoln-tunnel');
  const price = (o: TollOptions) => quote(lincoln, 'pa-lincoln-tunnel-ny', '*', o, o.departure);
  it('NY/NJ E-ZPass pays off-peak, peak and weekday overnight rates by time of entry', () => {
    expect(price(at(TUE_NOON)).amount).toBe(108.35);
    expect(price(at('2026-12-15T08:00:00-05:00')).amount).toBe(113.35); // weekday peak
    expect(price(at('2026-12-15T17:00:00-05:00')).amount).toBe(113.35);
    expect(price(at('2026-12-19T12:00:00-05:00')).amount).toBe(113.35); // Saturday peak 11 a.m.–9 p.m.
    expect(price(at('2026-12-19T09:00:00-05:00')).amount).toBe(108.35); // Saturday before 11 a.m.
    expect(price(at('2026-12-15T23:00:00-05:00')).amount).toBe(100.85); // Tuesday night
    expect(price(at('2026-12-16T05:30:00-05:00')).amount).toBe(100.85); // Wednesday early morning
    expect(price(at('2026-12-13T23:00:00-05:00')).amount).toBe(100.85); // Sunday night
  });
  it('Friday and Saturday nights are not "overnight hours for trucks"', () => {
    expect(price(at('2026-12-18T23:00:00-05:00')).amount).toBe(108.35); // Friday night, off-peak
    expect(price(at('2026-12-19T03:00:00-05:00')).amount).toBe(108.35); // Saturday early morning
    expect(price(at('2026-12-20T03:00:00-05:00')).amount).toBe(108.35); // Sunday early morning
  });
  it('every other issuer, plate and cash pay Tolls by Mail, all hours', () => {
    expect(price(at(TUE_NOON, { agency: 'PA' })).amount).toBe(128.35);
    expect(price(at(TUE_NOON, { agency: 'other', payment: 'plate' })).amount).toBe(128.35);
    expect(price(at(TUE_NOON, { payment: 'cash' })).amount).toBe(128.35);
    expect(price(at('2026-12-15T23:00:00-05:00', { agency: 'OH' })).amount).toBe(128.35);
    expect(payColumn(lincoln, { payment: 'ezpass', agency: 'NY', transponder: 'sunpass' }, Date.parse(TUE_NOON))!.key).toBe('mail');
  });
  it('the 2026 version ends nowhere and starts 2026-01-04 12:01 a.m.', () => {
    expect(price(at('2026-01-03T12:00:00-05:00')).status).toBe('estimated');
    expect(price(at('2026-01-04T00:30:00-05:00')).status).toBe('verified');
    expect(price(at('2030-06-01T12:00:00-04:00')).status).toBe('verified');
  });
  it('a 6-axle truck pays the 6-axle toll, a 7-axle one the additional-axle toll more', () => {
    expect(price(at(TUE_NOON, { axles: 6 })).amount).toBe(130.02);
    expect(price(at(TUE_NOON, { axles: 7 })).amount).toBe(151.69);
  });
  it('warns about the 13 ft Lincoln Tunnel height limit for the default 13 ft 6 in truck', () => {
    expect(lincoln.restrictions?.maxHeightIn).toBe(156);
  });
});

describe('Holland Tunnel', () => {
  it('is closed to tractor-trailers (official Truckers’ Guide): prohibited, never priced', () => {
    const holland = byId('holland-tunnel');
    expect(holland.status).toBe('trucks-prohibited');
    expect(quote(holland, 'nj-portal', '*', at(TUE_NOON), Date.parse(TUE_NOON))).toMatchObject({ amount: null, status: 'prohibited' });
  });
});

// ---- the New York-bound crossings, synthetic straight carriageways through each charge point ----
const METRES_PER_DEG = 111_320;
function through(at0: LngLat, bearing: number, km = 1, step = 0.1): LngLat[] {
  const rad = (bearing * Math.PI) / 180;
  const out: LngLat[] = [];
  for (let k = -km; k <= km + 1e-9; k += step) {
    out.push([at0[0] + (k * 1000 * Math.sin(rad)) / (METRES_PER_DEG * Math.cos((at0[1] * Math.PI) / 180)), at0[1] + (k * 1000 * Math.cos(rad)) / METRES_PER_DEG]);
  }
  return out;
}
const flagged = (coords: LngLat[], names: string[]) => ({ coords, runs: [{ from: 0, to: coords.length - 1, names }], facilities, duration: 600 });

describe.each([
  ['pa-george-washington-bridge', 'George Washington Bridge', ['I 95', 'US 1']],
  ['pa-goethals-bridge', 'Goethals Bridge', ['I 278']],
  ['pa-bayonne-bridge', 'Bayonne Bridge', ['NJ 440']],
  ['pa-outerbridge-crossing', 'Outerbridge Crossing', ['NJ 440']],
  ['pa-lincoln-tunnel', 'Lincoln Tunnel', ['NJ 495']],
])('%s', (id, name, roads) => {
  const f = byId(id);
  const p = f.points![0]!;
  it('is charged New York-bound only', () => {
    const toNy = matchTolls({ ...flagged(through(p.at, p.bearing), [name, ...roads]), options: at(TUE_NOON) });
    // the Lincoln Tunnel line runs on into Manhattan: its zone entry is tested in tollCongestionZone.test.ts
    const crossing = toNy.charges.filter((c) => c.kind !== 'zone');
    expect(crossing.map((c) => [c.kind, c.facility?.id, c.quote?.amount])).toEqual([['point', id, 108.35]]);
    expect(toNy.complete).toBe(true);
    expect(toNy.known - toNy.charges.filter((c) => c.kind === 'zone').reduce((t, c) => t + c.quote!.amount!, 0)).toBeCloseTo(108.35, 6);
    const toNj = matchTolls({ ...flagged(through(p.at, (p.bearing + 180) % 360), [name, ...roads]), options: at(TUE_NOON) });
    expect(toNj.known).toBe(0);
    expect(toNj.charges.every((c) => c.kind === 'no-charge')).toBe(true);
  });
});

// Recorded 2026-12-14 from the public truck router: Fort Lee → the Bronx. For a 13 ft 6 in truck the router avoids
// the Goethals, Bayonne, Outerbridge and George Washington bridges; the fixture was recorded with a 3.5 m truck
// height so that it crosses the Lincoln Tunnel (NJ Turnpike Eastern Spur, NJ 495).
const d = JSON.parse(readFileSync('tests/fixtures/valhalla-lincoln.json', 'utf8')) as { trip: TruckTrip };
const route = parseTrip(d.trip) as Route;
const match = (o: TollOptions) => matchTolls({ coords: route.coordinates, runs: route.tollRuns!, facilities, options: o, duration: route.duration });

describe('Lincoln Tunnel (recorded Valhalla truck route)', () => {
  it('is priced New York-bound with the 5-axle NY/NJ E-ZPass rate', () => {
    const m = match(at(TUE_NOON));
    const lt = m.charges.filter((c) => c.facility?.id === 'pa-lincoln-tunnel');
    expect(lt).toHaveLength(1);
    expect(lt[0]!.quote?.amount).toBe(108.35);
  });
  it('another issuer pays Tolls by Mail', () => {
    const lt = match(at(TUE_NOON, { agency: 'other' })).charges.filter((c) => c.facility?.id === 'pa-lincoln-tunnel');
    expect(lt[0]!.quote?.amount).toBe(128.35);
  });
});
