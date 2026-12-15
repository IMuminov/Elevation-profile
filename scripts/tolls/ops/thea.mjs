// Tampa Hillsborough Expressway Authority (THEA) (T2-C): Selmon Expressway (FHWA 52), with the Selmon West Extension and the
// Reversible Express Lanes.
//
// Sources (official):
//   - THEA "Toll Map and Calculator" page (tampa-xway.com/for-travelers/tolls/toll-map-calculator/): "Toll Rates (2-axle
//     vehicles) New Rates Effective July 1st, 2026", SunPass and Toll-by-Plate per toll site. Its calculator script holds
//     older figures for some sites (e.g. $2.49 plate at the East plaza, the table says $2.54): the printed table wins.
//   - THEA 2025 Annual Comprehensive Financial Report, "Table 5: FY2025 Toll Rates": every toll site (number, name,
//     direction) with 2–5 axle rates and an "Additional Axle Charge" equal to the 2-axle rate, SunPass and Toll By Plate: an
//     N-axle vehicle pays (N − 1) × the 2-axle rate (the calculator computes the same). THEA prints the multi-axle rates only
//     there, for the previous year, so 3–7 axles are this rule applied to the 2026 table: marked as estimates.
//   - THEA "Transponders Accepted": E-Pass, LeeWay, Peach Pass, PikePass, NC Quick Pass, E-ZPass, SunPass.
// Positions: scripts/tolls/data/thea-gantries.json (scripts/tolls/thea-geometry.mjs). All-electronic; mainline plazas both
// directions, ramp gantries one direction (on westbound / off eastbound, Plant Avenue the other way round).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';
import { eastern, isoDate } from './florida-rates.mjs';
import { ASSIGN } from '../thea-geometry.mjs';

const OPERATOR = 'Tampa Hillsborough Expressway Authority (THEA)';
const RATE_PAGE = 'https://tampa-xway.com/for-travelers/tolls/toll-map-calculator/';
const ACFR = 'https://tampa-xway.com/wp-content/uploads/2026/02/THEA-ACFR_2025_DRAFT_V5_26.02.11_PAGES.pdf';
const TRANSPONDERS = 'https://tampa-xway.com/for-travelers/tolls/transponders-accepted/';
const GEOMETRY = 'scripts/tolls/data/thea-gantries.json';

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7], note: '+ the 2-axle rate per additional axle' }]),
};
axleMap(CLASSES);

const text = (html) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8217;|&rsquo;/g, '’')
    .replace(/\s+/g, ' ');

/** Pure: the calculator page → { effective: 'YYYY-MM-DD', rows: [{ label, sunpass, plate }] } (2-axle cents). */
export function parseRates(html) {
  const t = text(html);
  const eff = t.match(/New Rates Effective ([A-Z][a-z]+ \d{1,2})(?:st|nd|rd|th)?,? (\d{4})/);
  if (!eff) throw new Error('THEA: no "New Rates Effective <date>" on the toll map page');
  const i = t.indexOf('Toll Rates SunPass Toll-by-Plate');
  const j = t.indexOf('Trip Rates', i);
  if (i < 0 || j < 0) throw new Error('THEA: no "Toll Rates SunPass Toll-by-Plate" table');
  const rows = [...t.slice(i + 'Toll Rates SunPass Toll-by-Plate'.length, j).matchAll(/\s*\*?\s*([A-Z0-9][^$]*?)\s+\$(\d+\.\d\d)\s+\$(\d+\.\d\d)/g)].map((m) => ({
    label: m[1].trim(),
    sunpass: cents(m[2]),
    plate: cents(m[3]),
  }));
  if (!rows.length) throw new Error('THEA: empty toll rate table');
  return { effective: isoDate(`${eff[1]}, ${eff[2]}`), rows };
}

/** 2-axle cents → axles 2–7: (axles − 1) × the 2-axle rate (THEA's additional axle charge). */
export const byAxles = (c) => [1, 2, 3, 4, 5, 6].map((k) => k * c);

function build(ctx) {
  const { effective, rows } = parseRates(ctx.text(RATE_PAGE));
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const labels = rows.map((r) => r.label);
  const gone = Object.keys(ASSIGN).filter((l) => !labels.includes(l));
  const added = labels.filter((l) => !ASSIGN[l]);
  if (gone.length || added.length) throw new Error(`THEA: rate table rows changed (gone: ${gone.join(' | ') || '-'}; new: ${added.join(' | ') || '-'}); update thea-geometry.mjs`);
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const points = [];
  const rates = {};
  for (const r of rows) {
    geometry[r.label].points.forEach((p, i) => {
      const pid = `thea-selmon-${slug(r.label)}-${i + 1}`;
      points.push({ id: pid, name: r.label, at: p.at, bearing: p.bearing, radiusM: p.radiusM });
      rates[pid] = { '*': { sunpass: byAxles(r.sunpass), plate: byAxles(r.plate) } };
    });
  }
  const sources = [
    { title: `THEA toll map and calculator: toll rates (2-axle vehicles), effective ${effective}`, url: RATE_PAGE },
    { title: 'THEA 2025 Annual Comprehensive Financial Report, Table 5: FY2025 toll rates by toll site (2–5 axles, additional axle charge)', url: ACFR },
    { title: 'THEA: transponders accepted', url: TRANSPONDERS },
  ];
  return [
    {
      id: 'thea-selmon',
      name: 'Selmon Expressway (SR 618), with the West Extension and the Reversible Express Lanes',
      operator: OPERATOR,
      states: ['FL'],
      fhwaIds: [52],
      kind: 'point',
      status: 'verified',
      roads: ['Lee Roy Selmon Expressway', 'Selmon Expressway', 'Reversible Express Lanes', 'SR 618', 'FL 618', 'Selmon Expressway Toll'],
      vehicleClass: { scheme: 'axles', note: '(axles − 1) × the 2-axle rate' },
      payments: {
        ezpass: { key: 'sunpass', label: 'SunPass rate (SunPass, E-ZPass and other accepted transponders)' },
        plate: { key: 'plate', label: 'Toll-by-Plate (an administration fee may be added)' },
        cash: { key: 'plate', label: 'Toll-by-Plate (cashless: no cash)' },
      },
      accepts: ['sunpass', 'e-zpass', 'peach-pass', 'nc-quickpass', 'pikepass'],
      points,
      notes: [
        'All-electronic. Mainline plazas (West Extension, West, East, Reversible Express Lanes) charge both directions; the ramp gantries one direction (Willow Ave, 22nd St and 50th St: on westbound, off eastbound; Plant Ave: off westbound, on eastbound).',
        `2-axle rates from THEA's table effective ${effective}; more axles: (axles − 1) × the 2-axle rate, THEA's additional axle charge (estimate: THEA prints multi-axle rates only for the previous year).`,
        'Only one of the two Plant Ave ramp gantries is on the map (the eastbound on-ramp); the westbound exit to Plant Ave is not detected.',
      ],
      sources,
      verified: ctx.today,
      versions: [
        {
          id: effective,
          from: eastern(effective),
          to: null,
          sources,
          rates,
          estimatedAxles: [3, 4, 5, 6, 7],
          estimateNote: `THEA prints 2-axle rates only (effective ${effective}); (axles − 1) × the 2-axle rate is THEA's additional axle charge (FY2025 toll rate table)`,
        },
      ],
    },
  ];
}

export default {
  id: 'thea',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: [52],
  sources: [RATE_PAGE, ACFR],
  /** the page carries the site's live content (news, cookie banner) */
  volatile: [RATE_PAGE],
  versions: () => ['page'],
  classes: CLASSES,
  build,
  fixtures: [
    // THEA toll map page, "New Rates Effective July 1st, 2026" (read 2026-12-15)
    { facility: 'thea-selmon', entry: 'thea-selmon-east-main-plaza-78th-street-1', exit: '*', axles: 2, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 218, source: 'THEA 2026 table: East Main Plaza (78th Street) SunPass $2.18' },
    { facility: 'thea-selmon', entry: 'thea-selmon-west-main-plaza-hyde-park-1', exit: '*', axles: 2, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 180, source: 'THEA 2026 table: West Main Plaza (Hyde Park) Toll-by-Plate $1.80' },
    { facility: 'thea-selmon', entry: 'thea-selmon-east-main-plaza-78th-street-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 872, source: 'THEA: 4 × $2.18 (5 axles = 2-axle rate + 3 additional axles; FY2025 table: East mainline $2.08 / 5 axles $8.32)' },
  ],
};
