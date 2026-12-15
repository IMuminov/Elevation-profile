// North Texas Tollway Authority (T2-A): Dallas North Tollway (FHWA 247), President George Bush Turnpike (254), Sam
// Rayburn Tollway (262), Chisholm Trail Parkway (321), 360 Tollway (addition X-17), Addison Airport Toll Tunnel (222),
// Mountain Creek Lake Bridge (223), Lewisville Lake Toll Bridge (305).
//
// Source (official): NTTA's toll rate tables "TOLL RATES EFFECTIVE JULY 1, 2025 THROUGH JUNE 30, 2027", linked from
// https://www.ntta.org/plan-your-trip (parser: ops/ntta-rates.mjs). Every row is one toll gantry with its rate for
// two-, three-, four-, five- and six-or-more-axle vehicles, TollTag and ZipCash (ZipCash = twice TollTag: "non-TollTag
// (ZipCash) customers pay twice as much", ntta.org/get-a-tolltag). All-electronic: no cash.
// Main-lane gantries charge every vehicle passing in either direction; a ramp gantry charges only a vehicle using that
// ramp (NTTA's trip calculator: Wycliff → US 380 = the four DNT main-lane gantries, $6.75 for two axles).
// Accepted tags in Dallas–Fort Worth (TxDOT, "Dallas-Fort Worth area toll roads"): TxTag, EZ TAG, TollTag, K-TAG,
// PIKEPASS, ExpressToll and SunPass. E-ZPass is not among them, so an E-ZPass truck is billed ZipCash.
// Positions: scripts/tolls/data/ntta-gantries.json, made once by scripts/tolls/ntta-geometry.mjs from OSM gantry nodes
// (main lanes: one point per carriageway, radius 30 m; ramps: 12–25 m).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { RATE_PAGE, RATE_PDF_RE, byAxles, central, nextDay, parseRates } from './ntta-rates.mjs';

const OPERATOR = 'North Texas Tollway Authority (NTTA)';
const GEOMETRY = 'scripts/tolls/data/ntta-gantries.json';
const PDF = 'https://www.ntta.org/sites/default/files/2025-06/NTTAS_2025-2027_Toll%20Rate%20Tables.pdf';
const CALCULATOR = 'https://www.ntta.org/sites/default/files/2025-06/NTTAS%20Toll%20Calculator_April%202025.pdf';
const ZIPCASH = 'https://www.ntta.org/get-a-tolltag';
const TAGS = 'https://www.txdot.gov/discover/toll-roads-managed-lanes/txdot-toll-roads/dallas-fort-worth-area-toll-roads.html';

/** facility id → FHWA row (or addition), name, road names */
const FACILITIES = {
  'ntta-dnt': { fhwa: 247, name: 'Dallas North Tollway', roads: ['Dallas North Tollway', 'DNT'] },
  'ntta-pgbt': { fhwa: 254, name: 'President George Bush Turnpike', roads: ['President George Bush Turnpike', 'PGBT', 'TX 161', 'SH 161'] },
  'ntta-srt': { fhwa: 262, name: 'Sam Rayburn Tollway', roads: ['Sam Rayburn Tollway', 'SRT', 'TX 121 Toll', 'SH 121'] },
  'ntta-ctp': { fhwa: 321, name: 'Chisholm Trail Parkway', roads: ['Chisholm Trail Parkway', 'CTP'] },
  'ntta-360': { extra: 'X-17', name: '360 Tollway', roads: ['360 Tollway', '360 Toll', 'Senator Chris Harris Memorial Highway', 'Rosa Parks Memorial Highway'] },
  'ntta-aatt': { fhwa: 222, name: 'Addison Airport Toll Tunnel', roads: ['Addison Airport Toll Tunnel', 'Keller Springs Road'] },
  'ntta-mclb': { fhwa: 223, name: 'Mountain Creek Lake Bridge', roads: ['Mountain Creek Lake Bridge', 'East Pioneer Parkway', 'Spur 303'] },
  'ntta-lltb': { fhwa: 305, name: 'Lewisville Lake Toll Bridge', roads: ['Lewisville Lake Toll Bridge', 'Swisher Road', 'Eldorado Parkway'] },
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7], note: 'Six or More Axle Vehicles and Special Permits' }]),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

function build(ctx) {
  const page = ctx.text(RATE_PAGE);
  const link = page.match(RATE_PDF_RE)?.[1];
  if (!link) throw new Error(`NTTA: no toll rate table PDF on ${RATE_PAGE}`);
  const url = new URL(link, RATE_PAGE).href;
  const { from, through, tables } = parseRates(ctx.pdfPages(url).join('\n'));
  ctx.log?.(`rates ${from} – ${through}`);
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const sources = [
    { title: `NTTA toll rate tables, effective ${from} through ${through}`, url },
    { title: 'NTTA plan your trip (rate tables and trip calculators)', url: RATE_PAGE },
    { title: 'NTTA trip calculator sheets (2-axle TollTag/ZipCash by entry and exit)', url: CALCULATOR },
    { title: 'NTTA: ZipCash customers pay twice as much', url: ZIPCASH },
    { title: 'TxDOT: tags accepted on Dallas–Fort Worth toll roads', url: TAGS },
  ];
  const out = [];
  for (const [id, f] of Object.entries(FACILITIES)) {
    const t = tables.find((x) => x.facility === id);
    const geo = geometry[id] ?? {};
    const points = [];
    const rates = {};
    const unplaced = [];
    for (const row of t.rows) {
      const g = geo[row.code];
      if (!g?.points.length) {
        unplaced.push(`${row.label} (${row.code})`);
        continue;
      }
      g.points.forEach((p, i) => {
        const pid = `${id}-${row.code.toLowerCase()}-${i + 1}`;
        const main = /Main ?Lane|Mainlane|^Gantry \d/i.test(row.label) || t.rows.length === 1;
        points.push({ id: pid, name: `${row.label} (${row.code})${main || !p.ramp ? '' : ' (ramp)'}`, at: p.at, bearing: p.bearing, radiusM: p.radiusM });
        rates[pid] = { '*': { tolltag: byAxles(row.tolltag), zipcash: byAxles(row.zipcash) } };
      });
    }
    if (!points.length) throw new Error(`NTTA: no gantry of ${id} is placed`);
    const version = { id: from, from: central(from), to: central(nextDay(through)), sources, rates };
    out.push({
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: f.fhwa ? [f.fhwa] : [],
      ...(f.extra ? { extraIds: [f.extra] } : {}),
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2, 3, 4, 5 axles; 6 or more axles (and special permits) one rate, so 7 axles pay the 6+ rate' },
      payments: {
        ezpass: { key: 'tolltag', label: 'TollTag rate (TollTag, TxTag, EZ TAG, K-TAG, PIKEPASS, ExpressToll, SunPass)' },
        plate: { key: 'zipcash', label: 'ZipCash (billed by plate, twice the TollTag rate)' },
        cash: { key: 'zipcash', label: 'ZipCash (all-electronic: no cash)' },
      },
      accepts: ['txtag', 'k-tag', 'pikepass', 'sunpass'],
      points,
      notes: [
        'All-electronic: a main-lane gantry charges every vehicle passing it, in both directions; a ramp gantry only a vehicle using that ramp.',
        'E-ZPass is not accepted in Texas (TxDOT list of accepted tags): an E-ZPass truck is billed ZipCash.',
        `Rates effective ${from} through ${through} (NTTA raises its tolls every other year on July 1).`,
        ...(unplaced.length ? [`Ramp gantries with no position on the map (not detected): ${unplaced.join(', ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [version],
    });
  }
  return out;
}

export default {
  id: 'ntta',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: Object.values(FACILITIES).flatMap((f) => (f.fhwa ? [f.fhwa] : [])),
  sources: [RATE_PAGE, PDF],
  /** the plan-your-trip page carries per-request tokens; the PDF itself is hashed */
  volatile: [RATE_PAGE],
  versions: () => ['2025-07-01'],
  classes: CLASSES,
  build,
  fixtures: [
    // NTTA toll rate tables, effective July 1, 2025 through June 30, 2027 (read 2026-12-15)
    { facility: 'ntta-dnt', entry: 'ntta-dnt-mlp1-1', exit: '*', axles: 5, pay: 'tolltag', at: '2026-12-16T10:00:00-06:00', cents: 776, source: 'Dallas North Tollway, Wycliff Main Lane Gantry (MLP1): five-axle TollTag $7.76' },
    { facility: 'ntta-pgbt', entry: 'ntta-pgbt-mlg5-1', exit: '*', axles: 5, pay: 'zipcash', at: '2026-12-16T10:00:00-06:00', cents: 1784, source: 'President George Bush Turnpike, Merritt Main Lane Gantry (MLG5): five-axle ZipCash $17.84' },
    { facility: 'ntta-srt', entry: 'ntta-srt-mlg3-1', exit: '*', axles: 7, pay: 'tolltag', at: '2026-12-16T10:00:00-06:00', cents: 1320, source: 'Sam Rayburn Tollway, Custer Main Lane Gantry (MLG3): six-or-more-axle TollTag $13.20' },
    { facility: 'ntta-lltb', entry: 'ntta-lltb-lltb-1', exit: '*', axles: 5, pay: 'zipcash', at: '2026-12-16T10:00:00-06:00', cents: 1240, source: 'Lewisville Lake Toll Bridge (LLTB): five-axle ZipCash $12.40' },
  ],
};
