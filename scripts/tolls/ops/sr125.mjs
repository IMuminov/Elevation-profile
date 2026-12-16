// SR 125 South Bay Expressway (San Diego County, FHWA 23), SANDAG (T2-D3). Distance-based tolls; open-road gantries.
//
// MANUAL SOURCE (plan §6.3): SANDAG's calculator is a JavaScript app and its schedule PDF (SBX_Toll_Schedule_2020.pdf) is a 404.
// The owner saved a summary (checked Dec 15, 2026) of the calculator and Caltrans' rule as part of a compiled PDF:
//   save   .cache/tolls/sr125/owner-summary-2026-12-15.pdf   (copy in git: docs/tolls-owner-files/T2-D3 …)
// The figures are the owner's transcription, not an official table (DECISIONS "Tolls T2-D3"). The calculator shows 2-axle
// rates only, "effective 06/30/2012 (unchanged since)". Caltrans (dot.ca.gov/programs/traffic-operations/legal-truck-access/tolls):
// 3–4 axles pay 2× and 5 axles 3× the 2-axle toll; 6+ axles are not stated, so 6 and 7 axles are not priced.
// What is priced: the full length, Otay Mainline Plaza → SR 54 (2-axle FasTrak $2.75, cash/card $3.50; the build fails unless the
// owner's 5-axle columns are 3× those). Every other trip is NOT priced: the pair rates in the summary (to East H St, Birch Rd,
// Otay Lakes Rd) cannot be tied to the OSM interchanges (their ramps carry no names) and three come from a 2016 SANDAG model
// report. The interchanges are nodes only so that a partial trip is recognised as partial and stays "Rate unavailable".
// Pay-by-Plate: "toll + $2 processing fee" (summary), i.e. cash + $2 per trip; the fee is not stated by axle class, so that
// column is an estimate (estimatedCols). FasTrak only (`accepts: ['fastrak']`); E-ZPass is not read in California.
// Positions: OSM motorway_junction nodes and the ends of the "South Bay Expressway" carriageways (read 2026-12-16, mail.ru
// Overpass mirror): south end at the SR 905 junction, north end at exit 8 (SR 54: the router signs the toll road's last exit "8").
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';

const OPERATOR = 'SANDAG (South Bay Expressway)';
const PAGE = 'https://myfastrak.511sd.com/en/learn/toll-calculator';
const FILE = 'owner-summary-2026-12-15.pdf';
const FROM = '2012-06-30T00:00:00-07:00';
const FEE = 200;

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '2', axles: [2] },
    { id: '3-4', axles: [3, 4], note: '2 × the 2-axle toll' },
    { id: '5', axles: [5], note: '3 × the 2-axle toll' },
  ],
};
axleMap(CLASSES);

const ROAD = 'South Bay Expressway';
const N = (id, name, at) => ({ id, name, road: ROAD, at });
/** south to north; "exit N" is the OSM junction ref, not a signed name */
export const NODES = [
  N('S', 'SR 905 (south end)', [[-116.9447, 32.5604]]),
  N('1', 'Exit 1', [[-116.9519, 32.5729]]),
  N('5', 'Exit 5', [[-116.9709, 32.6155], [-116.9716, 32.6251]]),
  N('6', 'Exit 6', [[-116.9711, 32.6267], [-116.9715, 32.637]]),
  N('7', 'Exit 7', [[-116.9704, 32.6416], [-116.9714, 32.6511]]),
  N('8', 'Exit 8 (SR 54, north end)', [[-116.9732, 32.6568], [-116.9815, 32.6625]]),
];

/** Pure: the summary → { two: { tag, cash }, five: { tag, cash } } (cents) for the full-length trip, 5 axles = 3 × 2 axles. */
export function parseSummary(text) {
  const m = text.match(/Otay Mainline Plaza → SR 54 \(full[\s\S]{0,80}?\$([\d.]+)\s+\$([\d.]+)\s+\$([\d.]+)\s+\$([\d.]+)/);
  if (!m) throw new Error('SR 125 summary: no "Otay Mainline Plaza → SR 54 (full length)" row');
  const [a, b, c, d] = m.slice(1).map(cents);
  if (c !== 3 * a || d !== 3 * b) throw new Error('SR 125 summary: the 5-axle columns are not 3 × the 2-axle columns');
  if (!/toll \+ \$2\s+processing fee/.test(text)) throw new Error('SR 125 summary: the $2 Pay-by-Plate fee is gone');
  return { two: { tag: a, cash: b }, five: { tag: c, cash: d } };
}

/** [2, 3, 4, 5, 6, 7] axles; 6 and 7 are not priced. */
const perAxle = (x) => [x, 2 * x, 2 * x, 3 * x, -1, -1];

function build(ctx) {
  const { two } = parseSummary(execFileSync('pdftotext', ['-layout', ctx.manual('sr125', FILE, PAGE), '-']).toString());
  const col = (x) => perAxle(x);
  const plate = col(two.cash).map((c) => (c < 0 ? c : c + FEE));
  const full = { tag: col(two.tag), cash: col(two.cash), plate };
  const rates = { S: { 8: full }, 8: { S: full } };
  const sources = [{ title: "SR 125 South Bay Expressway full-length toll (SANDAG calculator, 2012 schedule; Caltrans 3× rule for 5 axles), as transcribed in the owner's summary of 2026-12-15", url: PAGE }];
  return [
    {
      id: 'sr125-south-bay',
      name: 'SR 125 South Bay Expressway',
      operator: OPERATOR,
      states: ['CA'],
      fhwaIds: [23],
      kind: 'ticket',
      status: 'verified',
      roads: ['South Bay Expressway', 'CA 125 Toll', 'SR 125'],
      vehicleClass: { scheme: 'axles', note: '2 axles; 3–4 axles 2×; 5 axles 3× the 2-axle toll (Caltrans); 6+ not stated' },
      payments: {
        ezpass: { key: 'tag', label: 'FasTrak' },
        plate: { key: 'plate', label: 'Pay-by-Plate (toll + $2 processing fee; estimate)' },
        cash: { key: 'cash', label: 'Cash / credit card at the toll machine' },
      },
      accepts: ['fastrak'],
      nodes: NODES,
      notes: [
        'Only the full length (SR 905 ↔ SR 54, exit 8) is priced; shorter trips are "Rate unavailable" (SANDAG\'s per-trip calculator is not readable by the build).',
        "Rates are the owner's transcription (SANDAG's schedule PDF is a 404); the 2-axle rates are \"effective 06/30/2012\", and the 5-axle figure is Caltrans' 3× rule.",
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2012', from: FROM, to: null, sources, rates, estimatedCols: ['plate'], estimateNote: 'Estimate: Pay-by-Plate is the cash toll + the $2 processing fee; SANDAG does not say whether the fee depends on the axle class' }],
    },
  ];
}

export default {
  id: 'sr125-south-bay',
  operator: OPERATOR,
  region: 'west',
  fhwaIds: [23],
  sources: [],
  versions: () => ['2012'],
  classes: CLASSES,
  build,
  fixtures: [
    // Owner's summary of the SANDAG calculator (2-axle $2.75 / $3.50) × 3 for 5 axles (Caltrans)
    { facility: 'sr125-south-bay', entry: 'S', exit: '8', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-08:00', cents: 825, source: 'Otay Mainline → SR 54: 5-axle FasTrak $8.25' },
    { facility: 'sr125-south-bay', entry: '8', exit: 'S', axles: 5, pay: 'cash', at: '2026-12-16T10:00:00-08:00', cents: 1050, source: 'Full length: 5-axle cash/card $10.50' },
    { facility: 'sr125-south-bay', entry: 'S', exit: '8', axles: 2, pay: 'tag', at: '2026-12-16T10:00:00-08:00', cents: 275, source: 'Calculator: 2-axle FasTrak $2.75' },
  ],
};
