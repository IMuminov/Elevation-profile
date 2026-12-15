// Chesapeake Expressway (VA 168, City of Chesapeake) (T2-E): FHWA 281.
//
// Source (official): City of Chesapeake "Chesapeake Expressway" page: "Chesapeake Expressway Toll Structure as of <date>",
// two tables (Regular Tolls; Peak Weekends* (Sat & Sun)) by Axles 2 / 3 or More / Motorcycle with Cash Rate = E-ZPass Rate
// and a Discount Member Rate (Virginia E-ZPass enrolled separately in the city's Discount Program; not modelled).
// "*Peak Weekend: The period beginning 12:01 a.m. on Saturday through 12:00 midnight Sunday beginning the weekend before
// Memorial Day weekend to the weekend after Labor Day weekend." 2026 (as of May 1): 3 or more axles $5.00, peak weekends $11.00.
// Versions: off-season and season alternate; the season runs from the Saturday nine days before Memorial Day to the
// Sunday six days after Labor Day; in season the weekend column applies on Saturday and Sunday (column steps). The
// page's date starts the first version; seasons are generated for that year and the next two.
// "The Chesapeake Expressway does not bill by plate": plate and cash pay the cash rate (= E-ZPass).
// Position: the toll plaza (OSM toll booths on both carriageways, read 2026-12-15); every trip through the plaza pays.
import { axleMap } from '../classes.mjs';
import { eastern } from './florida-rates.mjs';
import { dateOf, money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'City of Chesapeake (Chesapeake Expressway)';
const PAGE = 'https://www.cityofchesapeake.net/2982/Chesapeake-Expressway/toll-rates';
const ZONE = 'America/New_York';

const CLASSES = { scheme: 'axles', classes: [{ id: '2', axles: [2] }, { id: '3+', axles: [3, 4, 5, 6, 7] }] };
axleMap(CLASSES);

const SITES = [{ label: 'Toll Plaza', name: 'Chesapeake Expressway toll plaza', nodes: [[-76.204382, 36.608732, 320], [-76.204613, 36.608561, 139]], radiusM: 40 }];

/** Pure: the page → { effective, regular: [two, threePlus], peak: [two, threePlus] } (cash = E-ZPass, cents). */
export function parsePage(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  const eff = t.match(/Toll Structure as of ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  if (!eff) throw new Error('Chesapeake Expressway: no "Toll Structure as of <date>"');
  const table = (name) => {
    const m = t.match(new RegExp(`${name}.{0,40}?\\| 2 \\| (\\$[\\d.]+) \\| (\\$[\\d.]+) \\| \\$[\\d.]+ \\| 3 or More \\| (\\$[\\d.]+) \\| (\\$[\\d.]+) \\|`));
    if (!m) throw new Error(`Chesapeake Expressway: no ${name} table`);
    if (m[1] !== m[2] || m[3] !== m[4]) throw new Error('Chesapeake Expressway: cash and E-ZPass rates differ');
    return [money(m[1]), money(m[3])];
  };
  return { effective: dateOf(eff[1]), regular: table('Regular Tolls'), peak: table('Peak Weekends') };
}

/** Pure: the peak-weekend season of `year`: [Saturday nine days before Memorial Day, Monday after the weekend after Labor Day). */
export function season(year) {
  const iso = (d) => d.toISOString().slice(0, 10);
  const memorial = new Date(Date.UTC(year, 4, 31));
  while (memorial.getUTCDay() !== 1) memorial.setUTCDate(memorial.getUTCDate() - 1);
  const labor = new Date(Date.UTC(year, 8, 1));
  while (labor.getUTCDay() !== 1) labor.setUTCDate(labor.getUTCDate() + 1);
  return [iso(new Date(memorial.getTime() - 9 * 864e5)), iso(new Date(labor.getTime() + 7 * 864e5))];
}

const STEPS = [{ key: 'weekend', label: 'Peak weekend (in season)', weekdays: [], weekends: [['00:00', '24:00']] }];
const rule = (label) => ({ key: 'regular', label, issuers: [{ agencies: ['*'], key: 'regular', label, zone: ZONE, steps: STEPS }] });

function build(ctx) {
  const r = parsePage(ctx.text(PAGE));
  const sources = [{ title: `Chesapeake Expressway toll structure (as of ${r.effective})`, url: PAGE }];
  const points = plazaPoints('chesapeake-expressway', SITES);
  const cols = (weekend) => ({ regular: [r.regular[0], ...Array(5).fill(r.regular[1])], weekend: [weekend[0], ...Array(5).fill(weekend[1])] });
  const off = pointRates(points, { 'Toll Plaza': cols(r.regular) });
  const peak = pointRates(points, { 'Toll Plaza': cols(r.peak) });
  const y0 = Number(r.effective.slice(0, 4));
  const edges = [r.effective];
  for (const y of [y0, y0 + 1, y0 + 2]) for (const d of season(y)) if (d > r.effective) edges.push(d);
  const versions = edges.map((from, i) => {
    const inSeason = season(Number(from.slice(0, 4)))[0] === from;
    return { id: `${from}${inSeason ? '-season' : ''}`, from: eastern(from), to: edges[i + 1] ? eastern(edges[i + 1]) : null, sources, rates: inSeason ? peak : off };
  });
  return [
    {
      id: 'chesapeake-expressway',
      name: 'Chesapeake Expressway (VA 168)',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [281],
      kind: 'point',
      status: 'verified',
      roads: ['Chesapeake Expressway', 'VA 168'],
      vehicleClass: { scheme: 'axles', note: '2 axles; 3 or more axles' },
      payments: { ezpass: rule('E-ZPass (same as cash)'), plate: rule('Toll notice (cash rate; no plate billing)'), cash: rule('Cash') },
      points: points.map((p) => p.point),
      notes: [
        'One plaza, both directions. Peak-weekend rates on Saturday and Sunday from the weekend before Memorial Day weekend to the weekend after Labor Day weekend.',
        'The Discount Program rate (Virginia E-ZPass enrolled separately) is not modelled.',
      ],
      sources,
      verified: ctx.today,
      versions,
    },
  ];
}

export default {
  id: 'chesapeake-expressway',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [281],
  sources: [PAGE],
  versions: () => ['page'],
  classes: CLASSES,
  build,
  fixtures: [
    // City of Chesapeake, Chesapeake Expressway Toll Structure as of May 1, 2026 (read 2026-12-15)
    { facility: 'chesapeake-expressway', entry: 'chesapeake-expressway-toll-plaza-1', exit: '*', axles: 5, pay: 'regular', at: '2026-12-15T12:00:00-05:00', cents: 500, source: 'Regular Tolls, 3 or More axles $5.00' },
    { facility: 'chesapeake-expressway', entry: 'chesapeake-expressway-toll-plaza-2', exit: '*', axles: 5, pay: 'weekend', at: '2026-07-11T12:00:00-04:00', cents: 1100, source: 'Peak Weekends (Sat & Sun), 3 or More axles $11.00' },
    { facility: 'chesapeake-expressway', entry: 'chesapeake-expressway-toll-plaza-1', exit: '*', axles: 2, pay: 'weekend', at: '2026-12-19T12:00:00-05:00', cents: 400, source: 'Off season: weekends pay the regular 2-axle $4.00' },
  ],
};
