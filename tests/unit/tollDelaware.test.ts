import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGrid, parseUs301Exits, parseUs301Rate } from '../../scripts/tolls/ops/deldot-grid.mjs';
import { parseEtl, SEGMENTS } from '../../scripts/tolls/ops/mdta-etl.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import { quote } from '../../src/tolls/tariff';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T1-F2: DelDOT SR 1 and US 301, MDTA I-95 Express Toll Lanes. Excerpts copied from the official pages read 2026-12-14.
describe('T1-F2 parsers', () => {
  const grid = (heading: string, dir: string) =>
    `<strong>Current Weekday Rates</strong> for ${heading} / ${dir}
     <table><tr><td>&nbsp;</td><td><a href="#" tabindex="1" title="Entry 93 - ${dir}<br>Dover Air Force Base">93</a></td><td><a href="#" tabindex="2" title="Entry 104 - ${dir}<br>Scarborough Road">104</a></td></tr>
     <tr><td><a href="#" tabindex="3" title="Exit 104 - ${dir}<br>Scarborough Road">104</a></td><td><a href="#" title="Dover Toll Plaza $5.50" tabindex="4">$5.50</a></td><td>&nbsp;</td></tr>
     <tr><td><a href="#" tabindex="5" title="Exit 142 - ${dir}<br>Boyd's Corner">142</a></td><td><a href="#" title="x" tabindex="6">$9.25</a></td><td><a href="#" title="y" tabindex="7">$3.75</a></td></tr></table>`;
  it('SR 1 grid: entries, exits, names; blank cells left out', () => {
    const g = parseGrid(grid('5 Axle (includes trailer) / E-ZPass', 'Northbound'));
    expect(g).toMatchObject({ period: 'Weekday', direction: 'Northbound', entries: ['93', '104'], exits: ['104', '142'] });
    expect(g.rates).toEqual({ '93': { '104': 550, '142': 925 }, '104': { '142': 375 } });
    expect((g.names as Record<string, string>)['93']).toBe('Dover Air Force Base');
    expect(() => parseGrid('<table></table>')).toThrow(/heading/);
  });
  it('US 301 calculator: exits offered and the E-ZPass / video rate', () => {
    expect(parseUs301Exits('<select name="exit" size="1"><option value="-1" selected>Please select</option><option value="126">Northbound\n - Summit Bridge Road</option></select>')).toEqual([{ id: '126', name: 'Northbound - Summit Bridge Road' }]);
    expect(parseUs301Rate('<p>Toll Rates &nbsp; Rate E-ZPass $12.00 Video $14.40 Hover</p>')).toEqual({ ezpass: 1200, video: 1440 });
    expect(() => parseUs301Rate('nothing')).toThrow(/rate not found/);
  });
  it('MDTA ETL tables: three bands per payment; 7 axles pay the 6+ rate', () => {
    const t = (name: string) => `I-95 Express Toll Lanes | Toll Rate Schedule ${name} Vehicle Classification Peak Off-Peak Overnight 2 axle $1.43 $1.11 $0.46 $1.79 $1.38 $0.57 $2.43 $2.11 $1.46 3 axle $2.86 $2.21 $0.91 $3.58 $2.76 $1.14 $4.29 $3.32 $1.91 4 axle $4.29 $3.32 $1.37 $5.36 $4.14 $1.71 $6.44 $4.97 $2.37 5 axle $8.58 $6.63 $2.73 $10.73 $8.29 $3.41 $12.87 $9.95 $4.10 6+ axle $10.73 $8.29 $3.41 $13.41 $10.36 $4.27 $16.09 $12.43 $5.12`;
    const page = Object.keys(SEGMENTS).map(t).join(' ') + ' Video Toll Rates are 1.5 times';
    const p = parseEtl(page) as Record<string, Record<string, number[]>>;
    expect(p['MD 43 to MD 152 Northbound']?.['ez-peak']).toEqual([143, 286, 429, 858, 1073, 1073]);
    expect(p['MD 43 to MD 152 Northbound']?.['video-night']).toEqual([146, 191, 237, 410, 512, 512]);
    expect(() => parseEtl(page.replace('MD 43 to I95/I895 Southbound', 'x'))).toThrow(/no table/);
  });
});

const facilities = allFacilities();
const fac = (id: string) => facilities.find((f) => f.id === id)!;
const MON = Date.parse('2026-12-14T10:00:00-05:00');
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: MON };
const amount = (id: string, a: string, b: string, o: Partial<TollOptions>, t = MON) => quote(fac(id), a, b, { ...base, ...o }, t).amount;

describe('SR 1 rate columns by issuer and time of entry', () => {
  it('only a Delaware E-ZPass account gets the E-ZPass rate; the weekend rate runs Friday 7 pm to Sunday 11 pm', () => {
    const fri = (h: string) => Date.parse(`2026-12-11T${h}-05:00`);
    expect(amount('deldot-sr1', '93', '104', { agency: 'DE' })).toBe(5.5);
    expect(amount('deldot-sr1', '93', '104', { agency: 'NJ' })).toBe(6.5);
    expect(amount('deldot-sr1', '93', '104', { agency: 'DE' }, fri('18:59:00'))).toBe(5.5);
    expect(amount('deldot-sr1', '93', '104', { agency: 'DE' }, fri('19:00:00'))).toBe(8);
    expect(amount('deldot-sr1', '93', '104', { agency: 'NJ' }, Date.parse('2026-12-12T09:00:00-05:00'))).toBe(10);
    expect(amount('deldot-sr1', '93', '104', { agency: 'NJ' }, Date.parse('2026-12-13T23:00:00-05:00'))).toBe(6.5);
    expect(amount('deldot-sr1', '93', '104', { payment: 'plate' })).toBe(6.5); // no plate or video rate is published
  });
  it('north of the Biddles plaza nothing is charged', () => {
    expect(amount('deldot-sr1', '152', '156', {})).toBe(0);
    expect(amount('deldot-sr1', '165B', '148', {})).toBe(0);
    expect(amount('deldot-sr1', '165A', '142', { agency: 'DE' })).toBe(5.5);
  });
});

describe('I-95 Express Toll Lanes pricing periods', () => {
  const t = (iso: string) => Date.parse(iso);
  it('northbound: peak Mon–Fri 3–7 pm, Saturday 12–2 pm, Sunday 2–5 pm; overnight 9 pm–5 am', () => {
    const nb = (iso: string) => amount('mdta-i95-etl-no', 'I-95/I-895', '67', {}, t(iso));
    expect(nb('2026-12-14T16:00:00-05:00')).toBe(8.58);
    expect(nb('2026-12-14T10:00:00-05:00')).toBe(6.63);
    expect(nb('2026-12-14T21:00:00-05:00')).toBe(2.73);
    expect(nb('2026-12-12T13:00:00-05:00')).toBe(8.58);
    expect(nb('2026-12-12T15:00:00-05:00')).toBe(6.63);
    expect(nb('2026-12-13T15:00:00-05:00')).toBe(8.58);
    expect(nb('2026-12-14T04:59:00-05:00')).toBe(2.73);
  });
  it('southbound: peak Mon–Fri 6–9 am; video toll for plate and cash', () => {
    const sb = (iso: string, o: Partial<TollOptions> = {}) => amount('mdta-i95-etl-so', '67', 'I-95/I-895', o, t(iso));
    expect(sb('2026-12-14T07:00:00-05:00')).toBe(9.24);
    expect(sb('2026-12-14T16:00:00-05:00')).toBe(7.14);
    expect(sb('2026-12-14T07:00:00-05:00', { payment: 'plate' })).toBe(13.86);
    expect(sb('2026-12-14T07:00:00-05:00', { payment: 'cash' })).toBe(13.86);
  });
});

// Recorded 2026-12-14 (tests/fixtures/valhalla-t1f2.json).
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t1f2.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const tickets = (k: string, o?: Partial<TollOptions>) => match(k, o).charges.filter((c) => c.kind === 'ticket').map((c) => [c.facility?.id, c.entry?.id, c.exit?.id, c.quote?.amount]);

describe('T1-F2 recorded routes', () => {
  it('SR 1 Dover → Wilmington: two plazas, $13.00 (Delaware E-ZPass $11.00), both ways', () => {
    expect(tickets('sr1-nb')).toEqual([['deldot-sr1', '98', '156', 13]]);
    expect(tickets('sr1-nb', { agency: 'DE' })).toEqual([['deldot-sr1', '98', '156', 11]]);
    expect(tickets('sr1-sb')).toEqual([['deldot-sr1', '165B', '95', 13]]);
    expect(match('sr1-nb').known).toBe(13);
  });
  it('US 301 toll road: $12.00 from the Maryland line to SR 1 each way (video $14.40), then nothing on SR 1', () => {
    expect(tickets('us301-nb')).toEqual([['deldot-us301', 'Stateline', 'SR 1', 12], ['deldot-sr1', '148', '156', 0]]);
    expect(tickets('us301-sb')).toEqual([['deldot-sr1', '165B', '148', 0], ['deldot-us301', 'SR 1', 'Stateline', 12]]);
    expect(tickets('us301-nb', { payment: 'plate' })[0]).toEqual(['deldot-us301', 'Stateline', 'SR 1', 14.4]);
    // US 301 in Maryland (free, 43 km to Centreville) arrives flagged on the maneuver that runs through the Stateline
    // gantry: "No charge" both ways, so both routes are fully priced (QA 2026-12-15)
    for (const k of ['us301-nb', 'us301-sb']) {
      expect(match(k).charges.filter((c) => c.kind === 'no-charge').map((c) => c.note)).toEqual([expect.stringMatching(/Stateline, where the route (gets on|leaves) the/)]);
      expect(match(k).complete).toBe(true);
    }
  });
  it('the router does not use the Express Toll Lanes: only the Fort McHenry Tunnel is charged', () => {
    expect(match('etl-nb').charges.map((c) => [c.facility?.id, c.quote?.amount])).toEqual([['mdta-fort-mchenry-tunnel', 24]]);
  });
});
