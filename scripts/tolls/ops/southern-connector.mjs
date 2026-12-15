// Southern Connector (I-185, Greenville SC; Connector 2000 Association) (T2-E): FHWA 219.
//
// Source (official): southernconnector.com "Palmetto Pass Toll Rates" and "Cash Toll Rates" pages, "Effective January 2,
// 2024": one table per class (TWO- … SIX-AXLE VEHICLE) with WEST PLAZA | SC 20 | FORK SHOALS | EAST PLAZA (5 axles:
// Palmetto Pass $7.60 / $1.50 / $1.50 / $7.60, cash $8.00 / $1.50 / $1.50 / $8.00). Seven axles are not published (-1).
// Payment: Palmetto Pass (the road's own tag) or cash / card; E-ZPass and other tags are not read there, so they pay
// the cash rate.
// Positions (OSM "Palmetto Pass" toll booths, read 2026-12-15): the West and East main-line plazas (both directions) and
// the SC 20 and Fork Shoals ramp plazas (each ramp in its direction).
import { axleMap } from '../classes.mjs';
import { eastern } from './florida-rates.mjs';
import { dateOf, money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Connector 2000 Association (Southern Connector)';
const PAGES = { palpass: 'https://www.southernconnector.com/rates-palpass.html', cash: 'https://www.southernconnector.com/rates-cash.html' };
const PLAZAS = ['West Plaza', 'SC 20', 'Fork Shoals', 'East Plaza'];
const WORDS = ['TWO', 'THREE', 'FOUR', 'FIVE', 'SIX'];

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const SITES = [
  { label: 'West Plaza', name: 'Southern Connector West Plaza', nodes: [[-82.446609, 34.750996, 317], [-82.446795, 34.750814, 137]], radiusM: 30 },
  { label: 'SC 20', name: 'Southern Connector SC 20 ramp', nodes: [[-82.433749, 34.741248, 335], [-82.43527, 34.739876, 125]], radiusM: 15 },
  { label: 'Fork Shoals', name: 'Southern Connector Fork Shoals ramp', nodes: [[-82.343209, 34.724905, 224], [-82.342565, 34.723697, 66]], radiusM: 15 },
  { label: 'East Plaza', name: 'Southern Connector East Plaza', nodes: [[-82.315336, 34.743849, 222], [-82.315135, 34.743697, 42]], radiusM: 30 },
];

/** Pure: one rates page → { effective, rows: cents[axles 2..6][PLAZAS] }. */
export function parsePage(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  const eff = t.match(/Effective ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  if (!eff) throw new Error('Southern Connector: no "Effective <date>"');
  const rows = WORDS.map((w) => {
    const m = t.match(new RegExp(`${w}-AXLE VEHICLE[^$]*?WEST PLAZA \\| SC 20 \\| FORK SHOALS \\| EAST PLAZA[ |]*(\\$[\\d.]+)[ |]*(\\$[\\d.]+)[ |]*(\\$[\\d.]+)[ |]*(\\$[\\d.]+)`));
    if (!m) throw new Error(`Southern Connector: no ${w}-AXLE table`);
    return m.slice(1, 5).map(money);
  });
  return { effective: dateOf(eff[1]), rows };
}

function build(ctx) {
  const pal = parsePage(ctx.text(PAGES.palpass));
  const cash = parsePage(ctx.text(PAGES.cash));
  if (pal.effective !== cash.effective) throw new Error(`Southern Connector: pages differ in date (${pal.effective}, ${cash.effective})`);
  const sources = [
    { title: `Southern Connector Palmetto Pass toll rates (effective ${pal.effective})`, url: PAGES.palpass },
    { title: `Southern Connector cash toll rates (effective ${cash.effective})`, url: PAGES.cash },
  ];
  const points = plazaPoints('southern-connector', SITES);
  const col = (r, k) => [...r.rows.map((row) => row[k]), -1];
  const byPlaza = Object.fromEntries(PLAZAS.map((p, k) => [p, { palpass: col(pal, k), cash: col(cash, k) }]));
  return [
    {
      id: 'southern-connector',
      name: 'Southern Connector (I-185, Greenville)',
      operator: OPERATOR,
      states: ['SC'],
      fhwaIds: [219],
      kind: 'point',
      status: 'verified',
      roads: ['Southern Connector', 'I 185'],
      vehicleClass: { scheme: 'axles', note: '2, 3, 4, 5, 6 axles' },
      payments: {
        ezpass: { key: 'palpass', label: 'Palmetto Pass' },
        plate: { key: 'cash', label: 'Cash or card' },
        cash: { key: 'cash', label: 'Cash or card' },
      },
      accepts: ['palmetto-pass'],
      points: points.map((p) => p.point),
      notes: [
        'Main-line plazas charge both directions; the SC 20 and Fork Shoals ramp plazas only the ramp traffic.',
        'Only Palmetto Pass is read: E-ZPass and other transponders pay the cash rate.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: pal.effective, from: eastern(pal.effective), to: null, sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'southern-connector',
  operator: OPERATOR,
  region: 'southeast',
  fhwaIds: [219],
  sources: [PAGES.palpass, PAGES.cash],
  versions: () => ['page'],
  classes: CLASSES,
  build,
  fixtures: [
    // southernconnector.com rate pages, Effective January 2, 2024 (read 2026-12-15)
    { facility: 'southern-connector', entry: 'southern-connector-west-plaza-1', exit: '*', axles: 5, pay: 'palpass', at: '2026-12-15T12:00:00-05:00', cents: 760, source: 'FIVE-AXLE (Pal-Pass), West Plaza $7.60' },
    { facility: 'southern-connector', entry: 'southern-connector-east-plaza-2', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 800, source: 'FIVE-AXLE (cash), East Plaza $8.00' },
    { facility: 'southern-connector', entry: 'southern-connector-sc-20-1', exit: '*', axles: 6, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 150, source: 'SIX-AXLE (cash), SC 20 $1.50' },
  ],
};
