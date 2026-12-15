// Central Texas Regional Mobility Authority (T2-B2): 183A Toll (FHWA 256), 290 Toll / Manor Expressway (331), and three
// roads FHWA lacks: 71 Toll Lane (X-27), 45SW Toll (X-28) and 183 Toll / Bergstrom Expressway (X-29).
//
// Source (official): CTRMA's "Toll Rates" page, parsed on every refresh: "The toll rates below are effective as of
// January 1, 2026", then per road a "<road>: 2026 Rates" table, one row per tolling point with TxTag and Pay by Mail
// rates for 2, 3, 4, 5 and 6 axles (a few cells print without "$"). Rates rise every January 1 by the CPI (Policy Code
// §301.003; Resolution 25-059 adds step increases at Lakeline, Crystal Falls ramps and main lanes in 2026 and 2027), so
// the version runs from the page's date with no end: the January refresh adds the next one. Seven axles are not
// published (-1). The MoPac and 183 (183N) Express Lanes have variable prices and are not part of this adapter.
// (The owner also saved the 2025 chart PDFs; the page's 2026 tables replace them.)
// Payment: all-electronic; Texas tags (TxTag, EZ TAG, TollTag) pay the tag rate, everything else Pay by Mail (E-ZPass is
// not read in Texas). A tag not attached to the vehicle pays 10 % more (not modelled).
// Positions: scripts/tolls/data/texas-gantries.json (scripts/tolls/texas-geometry.mjs; stick maps of 183A, 290 and 183).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { htmlText } from './delaware-bridges.mjs';
import { central, placeRows, upTo6 } from './texas-rates.mjs';

const OPERATOR = 'Central Texas Regional Mobility Authority (CTRMA)';
const PAGE = 'https://www.mobilityauthority.com/pay-your-toll/rates/calculate/';
const RESOLUTION = 'https://www.mobilityauthority.com/wp-content/uploads/2026/01/Resolution-No.-25-059-2026-Toll-Rates.pdf';
const GEOMETRY = 'scripts/tolls/data/texas-gantries.json';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** facility id → page heading, FHWA row or addition, name, road names; `main`: rows that are main-lane plazas */
const FACILITIES = {
  'ctrma-183a': { heading: '183A Toll', fhwa: [256], name: '183A Toll (Cedar Park, Leander)', roads: ['183A Toll', '183A Toll Road', '183A'] },
  'ctrma-290': { heading: '290 Toll', fhwa: [331], name: '290 Toll (Manor Expressway)', roads: ['290 Toll', 'Manor Expressway'] },
  'ctrma-71': { heading: '71 Toll Lane', fhwa: [], extra: 'X-27', name: '71 Toll Lane (Bastrop Highway)', roads: ['TX 71 Toll', '71 Toll Lane', 'Bastrop Freeway'] },
  'ctrma-45sw': { heading: '45SW Toll', fhwa: [], extra: 'X-28', name: '45SW Toll', roads: ['45 Toll', '45 Southwest Toll Road', '45SW Toll'] },
  'ctrma-183': { heading: '183 Toll', fhwa: [], extra: 'X-29', name: '183 Toll (Bergstrom Expressway)', roads: ['183 Toll', 'Bergstrom Expressway'] },
};

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const MONEY = String.raw`\$?(\d+\.\d\d)`;
const ROW = new RegExp(String.raw`([A-Z0-9][^$]*?) ${Array(10).fill(MONEY).join(' ')}(?= |$)`, 'g');

/**
 * Pure: the rates page → { effective: 'YYYY-MM-DD', year, roads: { heading: [{ label, tag: cents[5], mail: cents[5] }] } }
 * for 2–6 axles. Throws when the date or a road's table is missing.
 */
export function parsePage(html) {
  const t = htmlText(html).replace(/&#\d+;|&\w+;/g, ' ').replace(/\s+/g, ' ');
  const eff = t.match(/toll rates below are effective as of (\w+) (\d{1,2}), (\d{4})/i);
  if (!eff || !MONTHS.includes(eff[1])) throw new Error('CTRMA: effective date not found');
  const effective = `${eff[3]}-${String(MONTHS.indexOf(eff[1]) + 1).padStart(2, '0')}-${eff[2].padStart(2, '0')}`;
  const year = eff[3];
  const heads = Object.values(FACILITIES).map((f) => f.heading);
  /** @type {Record<string, { label: string, tag: number[], mail: number[] }[]>} */
  const roads = {};
  for (const h of heads) {
    const start = t.indexOf(`${h}: ${year} Rates`);
    if (start < 0) throw new Error(`CTRMA: no "${h}: ${year} Rates" table`);
    const body = t.slice(start).split('TxTag Pay by Mail TxTag Pay by Mail TxTag Pay by Mail TxTag Pay by Mail TxTag Pay by Mail ')[1] ?? '';
    const end = body.search(/ [0-9A-Za-z ]+: \d{4} Rates| Sign Up for the CTRMA Newsletter/);
    const rows = [];
    for (const m of (end < 0 ? body : body.slice(0, end)).matchAll(ROW)) {
      const c = m.slice(2).map((v) => Math.round(Number(v) * 100));
      rows.push({ label: m[1].trim(), tag: c.filter((_, i) => i % 2 === 0), mail: c.filter((_, i) => i % 2 === 1) });
    }
    if (!rows.length) throw new Error(`CTRMA: no rows under "${h}"`);
    roads[h] = rows;
  }
  return { effective, year, roads };
}

function build(ctx) {
  const { effective, year, roads } = parsePage(ctx.text(PAGE));
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const sources = [
    { title: `CTRMA toll rates (effective as of ${effective})`, url: PAGE },
    { title: 'CTRMA Resolution 25-059: 2026 toll rates (183A step increases)', url: RESOLUTION },
  ];
  return Object.entries(FACILITIES).map(([id, f]) => {
    const rows = roads[f.heading].map((r) => ({ key: r.label, label: `${f.heading} ${r.label}`, main: /Mainline|ML Plaza/.test(r.label), rates: { tag: upTo6(r.tag), mail: upTo6(r.mail) } }));
    const { points, rates, unplaced } = placeRows(id, rows, geometry[id]);
    if (!points.length) throw new Error(`CTRMA: no tolling point of ${id} is placed`);
    return {
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: f.fhwa,
      ...(f.extra ? { extraIds: [f.extra] } : {}),
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–6 axles; 7 axles not published' },
      payments: {
        ezpass: { key: 'tag', label: 'TxTag (also EZ TAG, TollTag)' },
        plate: { key: 'mail', label: 'Pay by Mail' },
        cash: { key: 'mail', label: 'No cash: Pay by Mail' },
      },
      accepts: ['txtag'],
      points,
      notes: [
        'All-electronic: main-lane plazas charge every vehicle passing them; ramp tolling points only vehicles using the ramp.',
        'E-ZPass is not read on Texas toll roads: billed Pay by Mail.',
        `Rates rise every January 1 (CPI); these are the ${year} rates.`,
        ...(unplaced.length ? [`Tolling points with no position on the map (not detected): ${unplaced.join('; ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: year, from: central(effective), to: null, sources, rates }],
    };
  });
}

export default {
  id: 'ctrma',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [256, 331],
  sources: [PAGE, RESOLUTION],
  versions: () => ['2026'],
  classes: CLASSES,
  build,
  fixtures: [
    // CTRMA toll rates page, "effective as of January 1, 2026" (read 2026-12-15)
    { facility: 'ctrma-183a', entry: 'ctrma-183a-park-street-mainline-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-15T10:00:00-06:00', cents: 800, source: '183A Park Street Mainline, 5 axles TxTag $8.00' },
    { facility: 'ctrma-290', entry: 'ctrma-290-giles-lane-mainline-plaza-1', exit: '*', axles: 5, pay: 'mail', at: '2026-12-15T10:00:00-06:00', cents: 920, source: '290 Giles Lane Mainline Plaza, 5 axles Pay by Mail $9.20' },
    { facility: 'ctrma-183', entry: 'ctrma-183-51st-st-ramps-1', exit: '*', axles: 6, pay: 'mail', at: '2026-12-15T10:00:00-06:00', cents: 625, source: '183 Toll 51st St Ramps, 6 axles Pay by Mail 6.25 (printed without $)' },
  ],
};
