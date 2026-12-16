// Mid-Bay Bridge Authority: Mid-Bay Bridge and Walter Francis Spence Parkway (Niceville / Destin, FL; FHWA 32) (T2-C2).
//
// MANUAL SOURCE (plan §6.3): mid-bay.com answers scripts with 403. The owner saved a summary of its "Bridge Toll Schedule" and
// "Parkway Toll Schedule" pages (checked Dec 15, 2026) as part of a compiled PDF:
//   save   .cache/tolls/mid-bay/owner-summary-2026-12-15.pdf   (copy in git: docs/tolls-owner-files/T2-C2 …)
// The figures are the owner's transcription, not the operator's own document (DECISIONS "Tolls T2-C2"). Both tables are
// "2 axles, 3 axles, each additional axle"; the build fails unless the printed 5-axle row equals 3 axles + 2 × additional.
// The summary also quotes FDOT's Enterprise Toll Operations schedule (5 axles: Mid-Bay $16.00, Spence $8.00): the same figures.
// Columns: bridge Cash | SunPass | SunPass Frequent; parkway Toll-By-Plate | SunPass | SunPass Frequent. The frequent-customer
// discount applies to 2-axle vehicles only (not modelled). Toll-By-Plate's $2.50 per monthly invoice is not included.
// The pages carry no effective date: the version starts on the day the owner checked them (2026-12-15).
// Positions (OSM, read 2026-12-16): the bridge plaza's two booths (nodes 611739038 southbound heading 183°, 1289857003
// northbound 3°, on the Spence Parkway motorway just north of the bridge) and the parkway's two gantries (3537266992
// northbound 357°, 5148894204 southbound 179°). Both pay in both directions ("Both directions": the summary).
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { addAxles, pickRows } from './florida-owner.mjs';

const OPERATOR = 'Mid-Bay Bridge Authority';
const PAGE = 'https://www.mid-bay.com/';
const FILE = 'owner-summary-2026-12-15.pdf';
const FROM = '2026-12-15T00:00:00-06:00';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7] }]) };
axleMap(CLASSES);

export const POINTS = [
  { id: 'mid-bay-bridge-sb', name: 'Mid-Bay Bridge toll plaza', at: [-86.415757, 30.456383], bearing: 183, radiusM: 30, rows: 'bridge' },
  { id: 'mid-bay-bridge-nb', name: 'Mid-Bay Bridge toll plaza', at: [-86.415498, 30.456381], bearing: 3, radiusM: 30, rows: 'bridge' },
  { id: 'mid-bay-spence-nb', name: 'Spence Parkway toll gantry', at: [-86.417922, 30.51947], bearing: 357, radiusM: 30, rows: 'spence' },
  { id: 'mid-bay-spence-sb', name: 'Spence Parkway toll gantry', at: [-86.418137, 30.519403], bearing: 179, radiusM: 30, rows: 'spence' },
];

/** Pure: the summary's text → { bridge: { cash, tag }, spence: { plate, tag } }, each [2 axles, 3 axles, each additional] in cents. */
export function parseSummary(text) {
  const sec = (head, tail) => {
    const m = text.match(new RegExp(`${head}[\\s\\S]*?(?=${tail})`));
    if (!m) throw new Error(`Mid-Bay summary: no "${head}" table`);
    return m[0];
  };
  const bridge = pickRows(sec('Mid-Bay Bridge toll plaza', 'Spence Parkway gantry'), 'Mid-Bay bridge', [0, 1]);
  const spence = pickRows(sec('Spence Parkway gantry', 'Bridge \\+ Parkway'), 'Spence Parkway', [0, 1]);
  return { bridge: { cash: bridge[0], tag: bridge[1] }, spence: { plate: spence[0], tag: spence[1] } };
}

function build(ctx) {
  const text = execFileSync('pdftotext', ['-layout', ctx.manual('mid-bay', FILE, PAGE), '-']).toString();
  const r = parseSummary(text);
  const rates = Object.fromEntries(
    POINTS.map((p) => {
      const t = r[p.rows];
      // the parkway has no cash lane: its non-tag rate is Toll-By-Plate; the bridge takes cash (and bills plates at the same rate)
      return [p.id, { '*': { tag: addAxles(t.tag), plate: addAxles(t.plate ?? t.cash), cash: addAxles(t.cash ?? t.plate) } }];
    }),
  );
  const sources = [{ title: "Mid-Bay Bridge Authority bridge and parkway toll schedules (5 axles = 3 axles + 2 additional), as transcribed in the owner's summary of 2026-12-15", url: PAGE }];
  return [
    {
      id: 'mid-bay',
      name: 'Mid-Bay Bridge and Spence Parkway',
      operator: OPERATOR,
      states: ['FL'],
      fhwaIds: [32],
      kind: 'point',
      status: 'verified',
      roads: ['Mid-Bay Bridge', 'Walter Francis Spence Parkway', 'SR 293'],
      vehicleClass: { scheme: 'axles', note: 'two axles, three axles, then the additional-axle charge per axle' },
      payments: {
        ezpass: { key: 'tag', label: 'SunPass rate' },
        plate: { key: 'plate', label: 'Toll-By-Plate (bridge: the cash rate; plus $2.50 per monthly invoice)' },
        cash: { key: 'cash', label: 'Cash (bridge plaza only)' },
      },
      accepts: ['sunpass'],
      points: POINTS.map((p) => ({ id: p.id, name: p.name, at: p.at, bearing: p.bearing, radiusM: p.radiusM })),
      notes: [
        'The bridge plaza and the parkway gantry each charge both directions: a trip across the bridge from the parkway pays both ($24.00 for 5 axles).',
        "Rates are the owner's transcription of the operator's pages (mid-bay.com refuses scripts); they show no effective date.",
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM.slice(0, 10), from: FROM, to: null, sources, rates }],
    },
  ];
}

export default {
  id: 'mid-bay',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: [32],
  sources: [],
  versions: () => [FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // Owner's summary of mid-bay.com (checked 2026-12-15): 5 axles = 3 axles + 2 additional
    { facility: 'mid-bay', entry: 'mid-bay-bridge-nb', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 1600, source: 'Mid-Bay Bridge toll plaza, 5 axles SunPass $16.00' },
    { facility: 'mid-bay', entry: 'mid-bay-bridge-sb', exit: '*', axles: 5, pay: 'cash', at: '2026-12-16T10:00:00-06:00', cents: 1600, source: 'Mid-Bay Bridge toll plaza, 5 axles cash $16.00' },
    { facility: 'mid-bay', entry: 'mid-bay-spence-nb', exit: '*', axles: 5, pay: 'plate', at: '2026-12-16T10:00:00-06:00', cents: 800, source: 'Spence Parkway gantry, 5 axles Toll-By-Plate $8.00' },
    { facility: 'mid-bay', entry: 'mid-bay-spence-sb', exit: '*', axles: 2, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 150, source: 'Spence Parkway gantry, 2 axles SunPass $1.50' },
  ],
};
