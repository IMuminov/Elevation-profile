// Chesapeake Bay Bridge and Tunnel District: Chesapeake Bay Bridge-Tunnel, US 13 (FHWA 274), Part T1-F.
//
// Sources (official, read 2026-12-14):
//  - toll page (www.cbbt.com/tolls/, "Effective January 1, 2024"), parsed on every refresh: Class 9 "Two-axle,
//    six-tire vehicle over 8' in height" $23.00, Class 10 three-axle $28.00, Class 11 four-axle $37.00, Class 12
//    "Five-axle vehicle … less than 84,000 lbs." $48.00, Class 13 six-axle $57.00, "Initial Crossing all payment types";
//    the 24-hour return discount is for Classes 1–4 (cars, cars with trailers) only, so trucks pay each crossing;
//  - toll schedule PDF (CBBTtollschedule2024FINAL.pdf, "EFFECTIVE JANUARY 1, 2024"), same heavy-truck table;
//  - toll benchmark "effective January 1, 2026": Class 12 5-axle tractor trailer $2.09 per mile one-way over 23 miles
//    (= $48), i.e. the 2024 rates still apply;
//  - regulations page: some hazard classes (e.g. 6.1 inhalation hazards) are not allowed across.
// Payment: cash, credit cards or E-ZPass at the same rate. 7+ axles: no class published (Class 16 special
// over-dimension vehicles need prior approval), so -1. Both directions are charged.
import { axleMap } from '../classes.mjs';
import { htmlText, money } from './delaware-bridges.mjs';

const SRC = {
  operator: 'Chesapeake Bay Bridge and Tunnel District',
  page: 'https://www.cbbt.com/tolls/',
  schedule: 'https://www.cbbt.com/wp-content/uploads/2023/11/CBBTtollschedule2024FINAL.pdf',
  benchmark: 'https://www.cbbt.com/wp-content/uploads/2026/01/CBBT-Toll-Benchmarkeff010126.pdf',
  regulations: 'https://www.cbbt.com/regulations/',
  versions: [{ id: '2024', from: '2024-01-01T00:00:00-05:00', to: null }],
};

/** Heavy-truck classes: Class 9 (2 axles, six tires, over 8 ft) … Class 13 (6 axles). */
const TRUCK = { 9: 2, 10: 3, 11: 4, 12: 5, 13: 6 };
const CLASSES = { scheme: 'cbbt', classes: Object.entries(TRUCK).map(([id, n]) => ({ id, axles: [n], note: `Class ${id}` })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

/** Pure: the toll page text → cents[6] for axles 2..7 (7 = -1). Throws when the date or a class is missing. */
export function parseTrucks(text) {
  const t = text.replace(/\s+/g, ' ');
  if (!/Effective January 1, 2024/i.test(t)) throw new Error('CBBT tolls: effective date changed (expected January 1, 2024)');
  const byAxles = {};
  for (const [cls, n] of Object.entries(TRUCK)) {
    const m = t.match(new RegExp(`Class ${cls} [^$]*?Initial Crossing all payment types \\$?([\\d.]+)`, 'i'));
    if (!m) throw new Error(`CBBT tolls: no Class ${cls} row`);
    byAxles[n] = money(m[1]);
  }
  return [2, 3, 4, 5, 6, 7].map((a) => byAxles[a] ?? -1);
}

const ID = 'cbbt';
/** Midpoints of the parallel trestles between the first and second islands (OpenStreetMap, 2026-12-14). */
const POINTS = [
  ['nb', 'northbound, to the Eastern Shore', -76.095707, 37.007193, 18],
  ['sb', 'southbound, to Virginia Beach', -76.094196, 37.01303, 198],
];

function build(ctx) {
  const truck = parseTrucks(htmlText(ctx.text(SRC.page)));
  const sources = [
    { title: 'CBBT toll schedule (effective January 1, 2024)', url: SRC.page },
    { title: 'CBBT toll schedule PDF (effective January 1, 2024)', url: SRC.schedule },
    { title: 'CBBT toll benchmark (effective January 1, 2026)', url: SRC.benchmark },
    { title: 'CBBT hazardous materials regulations', url: SRC.regulations },
  ];
  const points = POINTS.map(([s, label, lng, lat, bearing]) => ({ id: `${ID}-${s}`, name: `Chesapeake Bay Bridge-Tunnel (${label})`, at: [lng, lat], bearing }));
  return [
    {
      id: ID,
      name: 'Chesapeake Bay Bridge-Tunnel',
      operator: SRC.operator,
      states: ['VA'],
      fhwaIds: [274],
      kind: 'point',
      status: 'verified',
      roads: ['Chesapeake Bay Bridge-Tunnel', 'Lankford Highway', 'US 13', 'US-13'],
      vehicleClass: { scheme: 'cbbt', note: 'Heavy trucks: Class 9 (2 axles, six tires, over 8 ft) to Class 13 (6 axles), under 84,000 lb' },
      payments: {
        ezpass: { key: 'all', label: 'E-ZPass (same rate for all payment types)' },
        plate: { key: 'all', label: 'Cash or card at the plaza (no plate billing published)' },
        cash: { key: 'all', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      restrictions: { hazmat: 'Some hazardous materials are not allowed across (e.g. inhalation hazards; CBBT regulations)' },
      points,
      notes: [
        'Each one-way crossing is charged; the 24-hour return discount is for passenger vehicles (Classes 1–4) only.',
        'Seven or more axles: no class published (special over-dimension vehicles, Class 16, need prior approval).',
        'Wind restrictions can close the crossing to high-profile vehicles: not modelled.',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: Object.fromEntries(points.map((p) => [p.id, { '*': { all: truck } }])) })),
    },
  ];
}

export default {
  id: 'cbbt',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [274],
  sources: [SRC.page, SRC.schedule, SRC.benchmark, SRC.regulations],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // CBBT toll page and schedule PDF, effective January 1, 2024 (read 2026-12-14)
    { facility: ID, entry: `${ID}-nb`, exit: '*', axles: 5, pay: 'all', at: '2026-12-14T10:00:00-05:00', cents: 4800, source: 'Class 12 five-axle vehicle: $48.00' },
    { facility: ID, entry: `${ID}-sb`, exit: '*', axles: 6, pay: 'all', at: '2026-12-14T10:00:00-05:00', cents: 5700, source: 'Class 13 six-axle vehicle: $57.00' },
  ],
};
