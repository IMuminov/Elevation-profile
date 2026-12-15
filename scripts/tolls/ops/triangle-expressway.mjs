// Triangle Expressway (Toll NC 885 / Toll NC 540, North Carolina Turnpike Authority) (T2-E): FHWA 193.
//
// Source (official): NCTA Finance Committee presentation of November 20, 2025, slide "Triangle Expressway System Toll
// Rates (2026)": the full entry × exit matrix for "ETC (Class 1)" — "Rates depicted are for a class 1 (2-axle) vehicle
// traveling with a transponder" (Begin → Exit 36: $8.50). NCTA has not published a 2027 table (board materials of
// November 19, 2026 have none), so the 2026 table runs on with no end; the next NCTA schedule must be added here.
// Classes (ncquickpass.com/triangle): "Class 2 Tolls for vehicles with 3 axles are two times (2x) the Class 1 vehicle
// toll. Class 3 Tolls for vehicles with 4 or more axles are four times (4x) the Class 1 vehicle toll." E-ZPass, SunPass
// and Peach Pass accounts pay the NC Quick Pass rate (NCTA 2025 toll schedule). Bill by Mail: ncquickpass.com shows "the
// 50% savings for NC Quick Pass accounts compared to receiving a toll invoice in the mail", so the invoice is
// estimated at 2 × the transponder toll (column `mail`, estimated).
// Interchanges: OpenStreetMap motorway_junction nodes on both carriageways (read 2026-12-15); Begin (Toll NC 885 at
// I-40) and Exit 36 (I-40, Garner) where Valhalla's toll flag starts and ends. Exits 3 and 2 (Hopson Road / Davis Drive)
// share one fare and are one node.
import { axleMap } from '../classes.mjs';

const OPERATOR = 'North Carolina Turnpike Authority (NCTA)';
const DECK = 'https://www.ncdot.gov/about-us/board-offices/boards/turnpike-authority/Documents/2025-11-20-turnpike-finance-committee-meeting-presentation.pdf';
const QP = 'https://www.ncquickpass.com/triangle/';
const FROM = '2026-01-01T00:00:00-05:00';

const CLASSES = { scheme: 'axles', classes: [{ id: '1', axles: [2] }, { id: '2', axles: [3] }, { id: '3', axles: [4, 5, 6, 7] }] };
axleMap(CLASSES);
/** Class multiple of the Class 1 toll for axles 2..7. */
const MULT = [1, 2, 4, 4, 4, 4];

/** Matrix order (west/north → east): [id, name, [lng, lat] …]. */
export const NODES = [
  ['Begin', 'Toll NC 885 at I-40', [-78.872799, 35.904211]],
  ['3', 'Hopson Road / Davis Drive (exits 3 and 2)', [-78.868524, 35.881939], [-78.864556, 35.865566]],
  ['69', 'Chapel Hill Road / NC 54', [-78.839551, 35.863615], [-78.844807, 35.861264]],
  ['66', 'NC 55', [-78.881595, 35.843848], [-78.885874, 35.840995], [-78.886982, 35.840451], [-78.889978, 35.836321]],
  ['64', 'Morrisville Parkway', [-78.892476, 35.814614], [-78.891385, 35.803969]],
  ['62', 'Green Level West Road', [-78.887689, 35.787883], [-78.886288, 35.783942]],
  ['59', 'US 64', [-78.891999, 35.754269], [-78.891788, 35.739614]],
  ['57', 'Old US 1 / S. Salem Street', [-78.883125, 35.71409], [-78.880253, 35.709485]],
  ['56', 'US 1', [-78.875388, 35.702056], [-78.868038, 35.692781]],
  ['55', 'Veridea Parkway', [-78.862609, 35.6892], [-78.856768, 35.688668]],
  ['54', 'NC 55 Bypass', [-78.847221, 35.688023], [-78.834154, 35.687125]],
  ['50', 'Holly Springs Road', [-78.787414, 35.675273], [-78.800993, 35.674526]],
  ['47', 'Bells Lake Road', [-78.752657, 35.675854], [-78.73734, 35.673156]],
  ['45', 'US 401', [-78.710776, 35.657745], [-78.69974, 35.6537]],
  ['43', 'Old Stage Road', [-78.677349, 35.649075], [-78.662376, 35.643215]],
  ['39', 'NC 50', [-78.607362, 35.622924], [-78.612815, 35.621638]],
  ['36', 'I-40 (Garner)', [-78.580512, 35.631185]],
];

/** Pure: the deck's text → 17 × 17 Class 1 cents (null on the diagonal), rows and columns in NODES order. */
export function parseMatrix(text) {
  const start = text.indexOf('Triangle Expressway System Toll Rates (2026)\nTriangle Expressway System');
  const end = text.indexOf('Rates depicted are for a class 1', start);
  if (start < 0 || end < 0) throw new Error('Triangle Expressway: 2026 rate matrix not found');
  const head = text.slice(start, end).split('\n').find((l) => l.includes('ETC (Class 1)')) ?? '';
  const cols = [...head.matchAll(/Begin|Exit [\d/]+/g)].map((m) => m[0]);
  if (cols.join(',') !== 'Begin,Exit 3/2,' + NODES.slice(2).map((n) => `Exit ${n[0]}`).join(',')) throw new Error(`Triangle Expressway: columns changed: ${cols}`);
  const rows = text
    .slice(start, end)
    .split('\n')
    .map((l) => [...l.matchAll(/\$\s*(\d+\.\d\d)/g)].map((m) => Math.round(Number(m[1]) * 100)))
    .filter((v) => v.length === NODES.length - 1);
  if (rows.length !== NODES.length) throw new Error(`Triangle Expressway: ${rows.length} rows, expected ${NODES.length}`);
  const m = rows.map((r, i) => [...r.slice(0, i), null, ...r.slice(i)]);
  for (let i = 0; i < m.length; i++) for (let j = 0; j < i; j++) if (m[i][j] !== m[j][i]) throw new Error(`Triangle Expressway: matrix not symmetric at ${i},${j}`);
  return m;
}

/** Pure: matrix → rates[entry][exit] = { qp: cents[6], mail: cents[6] }. */
export function triangleRates(m) {
  /** @type {Record<string, Record<string, {qp: number[], mail: number[]}>>} */
  const rates = {};
  NODES.forEach(([a], i) => NODES.forEach(([b], j) => {
    const c = m[i][j];
    if (c == null) return;
    const qp = MULT.map((k) => c * k);
    (rates[a] ??= {})[b] = { qp, mail: qp.map((v) => v * 2) };
  }));
  return rates;
}

function build(ctx) {
  const m = parseMatrix(ctx.pdfPages(DECK).join('\n'));
  const sources = [
    { title: 'NCTA Finance Committee, November 20, 2025: Triangle Expressway System Toll Rates (2026), Class 1 transponder', url: DECK },
    { title: 'NC Quick Pass, Triangle Expressway: vehicle classes (3 axles 2×, 4+ axles 4×) and invoice savings', url: QP },
  ];
  const rates = triangleRates(m);
  return [
    {
      id: 'triangle-expressway',
      name: 'Triangle Expressway (Toll NC 885 / NC 540)',
      operator: OPERATOR,
      states: ['NC'],
      fhwaIds: [193],
      kind: 'ticket',
      status: 'verified',
      roads: ['Triangle Expressway', 'NC 540 Toll', 'NC 885 Toll', 'Toll NC 540', 'Toll NC 885'],
      vehicleClass: { scheme: 'axles', note: 'Class 1: 2 axles; Class 2: 3 axles (2×); Class 3: 4 or more axles (4×)' },
      payments: {
        ezpass: { key: 'qp', label: 'NC Quick Pass / E-ZPass / SunPass / Peach Pass' },
        plate: { key: 'mail', label: 'Bill by Mail (estimated)' },
        cash: { key: 'mail', label: 'No cash: Bill by Mail (estimated)' },
      },
      accepts: ['nc-quickpass', 'e-zpass', 'sunpass', 'peach-pass'],
      nodes: NODES.map(([id, name, ...at]) => ({ id, name, road: 'Triangle Expressway', at })),
      notes: [
        'All-electronic; priced from the interchange where the truck gets on to the one where it gets off (NCTA 2026 matrix).',
        'Bill by Mail is estimated at twice the transponder toll (NC Quick Pass: "50% savings" over a toll invoice).',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2026', from: FROM, to: null, sources, rates, estimatedCols: ['mail'], estimateNote: 'Bill by Mail: NCTA prints only the transponder matrix; NC Quick Pass advertises 50% savings over an invoice, so the invoice is taken as 2 × the transponder toll.' }],
    },
  ];
}

export default {
  id: 'triangle-expressway',
  operator: OPERATOR,
  region: 'southeast',
  fhwaIds: [193],
  sources: [DECK, QP],
  volatile: [QP],
  versions: () => ['2026'],
  classes: CLASSES,
  build,
  fixtures: [
    // NCTA 2026 matrix: Begin → Exit 36 $8.50 (Class 1); 5 axles = Class 3 = 4×
    { facility: 'triangle-expressway', entry: 'Begin', exit: '36', axles: 2, pay: 'qp', at: '2026-12-15T12:00:00-05:00', cents: 850, source: 'Begin Toll 885 → Exit 36 I-40, Class 1 $8.50' },
    { facility: 'triangle-expressway', entry: '36', exit: 'Begin', axles: 5, pay: 'qp', at: '2026-12-15T12:00:00-05:00', cents: 3400, source: 'Exit 36 → Begin $8.50 × 4 (Class 3)' },
    { facility: 'triangle-expressway', entry: '66', exit: '50', axles: 3, pay: 'qp', at: '2026-12-15T12:00:00-05:00', cents: 728, source: 'Exit 66 NC 55 → Exit 50 Holly Springs Rd. $3.64 × 2 (Class 2)' },
  ],
};
