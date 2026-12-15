// Pocahontas Parkway (VA 895, Richmond; Transurban concession) (T2-E): FHWA 282.
//
// Source (official): pocahontas895.com "Toll Rates": "Effective <date>", one table Vehicle Class × Main Toll Plaza,
// Laburnum Ave., Airport Drive for 2 … 6 Axle (2026: from April 1, 5 axles $10.50 / $7.95 / $7.95). "Tolls are payable
// with E-ZPass® or by using any major debit or credit card" (cash at full-service lanes): one rate for every payment.
// Rates step up each April 1 under the 2006 VDOT schedule; the refresh adds the new version from the page's date.
// Seven axles are not published (-1).
// Positions (OSM, read 2026-12-15): the main toll plaza on the main lanes (both directions, 40 m: the plaza's lanes are
// separate ways), and the ramp booths at Laburnum Ave. / New Market Rd. and at Airport Drive (each ramp in its direction).
import { axleMap } from '../classes.mjs';
import { eastern } from './florida-rates.mjs';
import { dateOf, money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Pocahontas Parkway (Transurban)';
const PAGE = 'https://pocahontas895.com/toll-rates/';
const PLAZAS = ['Main Toll Plaza', 'Laburnum Ave.', 'Airport Drive'];

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const SITES = [
  { label: 'Main Toll Plaza', name: 'Pocahontas Parkway main toll plaza', nodes: [[-77.407878, 37.445667, 242], [-77.407761, 37.445486, 62]], radiusM: 40 },
  { label: 'Laburnum Ave.', name: 'Pocahontas Parkway Laburnum Ave. ramp', nodes: [[-77.384836, 37.460406, 326], [-77.38468, 37.458745, 165]], radiusM: 15 },
  { label: 'Airport Drive', name: 'Pocahontas Parkway Airport Drive ramp', nodes: [[-77.339627, 37.480421, 339], [-77.339845, 37.47802, 177]], radiusM: 15 },
];

/** Pure: the rates page → { effective, rows: { [axles]: cents per plaza (PLAZAS order) } }. */
export function parsePage(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  const eff = t.match(/Effective ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  if (!eff) throw new Error('Pocahontas: no "Effective <date>"');
  if (!/Vehicle Class \| Main Toll Plaza \| Laburnum Ave\. \| Airport Drive/.test(t)) throw new Error('Pocahontas: table header changed');
  /** @type {Record<number, number[]>} */
  const rows = {};
  for (const m of t.matchAll(/\| (\d) Axle \| (\$[\d.]+) \| (\$[\d.]+) \| (\$[\d.]+)/g)) rows[Number(m[1])] = [m[2], m[3], m[4]].map(money);
  for (const n of [2, 3, 4, 5, 6]) if (!rows[n]) throw new Error(`Pocahontas: no ${n} Axle row`);
  return { effective: dateOf(eff[1]), rows };
}

function build(ctx) {
  const r = parsePage(ctx.text(PAGE));
  const sources = [{ title: `Pocahontas Parkway toll rates (effective ${r.effective})`, url: PAGE }];
  const points = plazaPoints('pocahontas', SITES);
  const byPlaza = Object.fromEntries(PLAZAS.map((p, k) => [p, { toll: [2, 3, 4, 5, 6, 7].map((n) => r.rows[n]?.[k] ?? -1) }]));
  return [
    {
      id: 'pocahontas-895',
      name: 'Pocahontas Parkway (VA 895)',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [282],
      kind: 'point',
      status: 'verified',
      roads: ['Pocahontas Parkway', 'VA 895'],
      vehicleClass: { scheme: 'axles', note: '2, 3, 4, 5, 6 axles' },
      payments: {
        ezpass: { key: 'toll', label: 'E-ZPass (same rate as card or cash)' },
        plate: { key: 'toll', label: 'Card or cash (same rate)' },
        cash: { key: 'toll', label: 'Cash or card at full-service lanes' },
      },
      points: points.map((p) => p.point),
      notes: ['Main plaza both directions; the Laburnum Ave. and Airport Drive ramp tolls only when the route uses the ramp.'],
      sources,
      verified: ctx.today,
      versions: [{ id: r.effective, from: eastern(r.effective), to: null, sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'pocahontas',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [282],
  sources: [PAGE],
  versions: () => ['page'],
  classes: CLASSES,
  build,
  fixtures: [
    // pocahontas895.com "Toll Rates", Effective April 1, 2026 (read 2026-12-15)
    { facility: 'pocahontas-895', entry: 'pocahontas-main-toll-plaza-1', exit: '*', axles: 5, pay: 'toll', at: '2026-12-15T12:00:00-05:00', cents: 1050, source: '5 Axle, Main Toll Plaza $10.50' },
    { facility: 'pocahontas-895', entry: 'pocahontas-airport-drive-2', exit: '*', axles: 5, pay: 'toll', at: '2026-12-15T12:00:00-05:00', cents: 795, source: '5 Axle, Airport Drive $7.95' },
    { facility: 'pocahontas-895', entry: 'pocahontas-laburnum-ave-1', exit: '*', axles: 6, pay: 'toll', at: '2026-12-15T12:00:00-05:00', cents: 945, source: '6 Axle, Laburnum Ave. $9.45' },
  ],
};
