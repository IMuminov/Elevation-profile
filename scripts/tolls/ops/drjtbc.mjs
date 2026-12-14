// Delaware River Joint Toll Bridge Commission: the eight toll bridges between New Jersey and Pennsylvania.
// FHWA rows: Trenton-Morrisville 136, New Hope-Lambertville 140, I-78 128, Easton-Phillipsburg 137,
// Portland-Columbia 138, Delaware Water Gap 129, Milford-Montague 139; Scudder Falls (I-295) is addition X-9.
//
// Sources (official, read 2026-12-14):
//  - "Approved Toll Rates by Vehicle Class for All Toll Bridges", effective revenue day 1/1/2026 (12:01 AM), parsed on
//    every refresh: Class 2–7 trucks by axle count, $6.50 per axle E-ZPass, $8.00 per axle TOLL BY PLATE; class 7 =
//    7 or more axles (the extra-axle charge applies beyond 7);
//  - each bridge's page: tolls are collected in the Pennsylvania-bound direction only (Easton-Phillipsburg: the one
//    toll plaza on the New Jersey side, westbound). Cash ended in 2024–2025: E-ZPass (any issuer) or TOLL BY PLATE;
//  - "Bridge Load, Size & Speed Limits": the toll bridges allow loads up to 80,000 lb (Milford-Montague,
//    Portland-Columbia and New Hope-Lambertville print "No Loads Over 80,000 Pounds"; the others list none), so a
//    5-axle 80,000 lb truck is priced, not prohibited.
// A new schedule: add a version to SRC.versions (the 2026 PDF's URL is versioned by its effective date) and fixtures.
import { axleMap } from '../classes.mjs';
import { bridgeFacility, money } from './delaware-bridges.mjs';

const SRC = {
  operator: 'Delaware River Joint Toll Bridge Commission',
  page: 'https://www.drjtbc.org/currenttolls',
  limits: 'https://www.drjtbc.org/bridge-limits/',
  versions: [{ id: '2026', from: '2026-01-01T00:01:00-05:00', to: null, pdf: 'https://www.drjtbc.org/wp-content/uploads/Approved_New_Toll_Schedule_Effective_01-01-26.pdf' }],
};
const bridgePage = (slug) => `https://www.drjtbc.org/bridges/${slug}/`;

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '7', axles: [7], note: '7 or more axles' }]) };
axleMap(CLASSES); // throws if the scheme is ambiguous

/**
 * Pure: the schedule PDF's text → { plate: cents[6], ezpass: cents[6] } for classes 2..7 (= axles 2..7).
 * Rows read "CLASS 5 (Truck) … $40.00 … $32.50" (TOLL-BY-PLATE first, then E-ZPass). Throws when a class is missing.
 */
export function parseSchedule(text) {
  const t = text.replace(/\s+/g, ' ');
  const plate = [];
  const ezpass = [];
  for (let n = 2; n <= 7; n++) {
    const m = t.match(new RegExp(`CLASS ${n} \\((?:Light )?Truck\\) \\$([\\d.]+) \\$([\\d.]+)`));
    if (!m) throw new Error(`DRJTBC schedule: no class ${n} row`);
    plate.push(money(m[1]));
    ezpass.push(money(m[2]));
  }
  return { plate, ezpass };
}

const W80 = { maxWeightLb: 80000 };
/** id, FHWA row or addition, name, roads, states, page slug, [lng, lat, bearing] of the PA-bound span midpoint (OSM), label, restrictions */
const BRIDGES = [
  ['drjtbc-trenton-morrisville', 136, 'Trenton-Morrisville Toll Bridge', ['Trenton-Morrisville Toll Bridge', 'US 1', 'US-1'], 'trenton-morrisville', [-74.768142, 40.208995, 237], 'southbound, to Pennsylvania'],
  ['drjtbc-scudder-falls', 'X-9', 'Scudder Falls Toll Bridge', ['Scudder Falls Toll Bridge', 'Scudder Falls Bridge', 'I 295', 'I-295'], 'scudder-falls', [-74.845423, 40.260134, 232], 'Pennsylvania-bound'],
  ['drjtbc-new-hope-lambertville', 140, 'New Hope-Lambertville Toll Bridge', ['New Hope-Lambertville Toll Bridge', 'US 202', 'US-202'], 'new-hope-lambertville-toll', [-74.955019, 40.379552, 246], 'westbound, to Pennsylvania', W80],
  ['drjtbc-i-78', 128, 'I-78 Toll Bridge', ['I-78 Toll Bridge', 'I 78', 'I-78'], 'i-78', [-75.178539, 40.673181, 325], 'westbound, to Pennsylvania'],
  ['drjtbc-easton-phillipsburg', 137, 'Easton-Phillipsburg Toll Bridge', ['Easton-Phillipsburg Toll Bridge', 'US 22', 'US-22', 'William Penn Highway'], 'easton-phillipsburg', [-75.202316, 40.694569, 260], 'westbound, to Pennsylvania'],
  ['drjtbc-portland-columbia', 138, 'Portland-Columbia Toll Bridge', ['Portland-Columbia Toll Bridge', 'US 46', 'US-46', 'PA 611', 'PA-611'], 'portland-columbia', [-75.093081, 40.920691, 227], 'westbound, to Pennsylvania', W80],
  ['drjtbc-delaware-water-gap', 129, 'Delaware Water Gap Toll Bridge', ['Delaware Water Gap Toll Bridge', 'I 80', 'I-80'], 'delaware-water-gap', [-75.136531, 40.97975, 343], 'westbound, to Pennsylvania'],
  ['drjtbc-milford-montague', 139, 'Milford-Montague Toll Bridge', ['Milford-Montague Toll Bridge', 'US 206', 'US-206'], 'milford-montague', [-74.80012, 41.306962, 328], 'northbound, to Pennsylvania', W80],
];

function build(ctx) {
  const sources = [
    { title: 'DRJTBC current toll rates', url: SRC.page },
    { title: 'DRJTBC bridge load, size and speed limits', url: SRC.limits },
  ];
  const op = {
    operator: SRC.operator,
    vehicleClass: { scheme: 'axles', note: 'Class 2–7 trucks by axle count ($6.50 per axle E-ZPass, $8.00 TOLL BY PLATE in 2026); class 7 = 7 or more axles' },
    payments: {
      ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
      plate: { key: 'plate', label: 'TOLL BY PLATE' },
      cash: { key: 'plate', label: 'TOLL BY PLATE (cashless: no cash lanes)' },
    },
    accepts: ['e-zpass'],
    notes: [
      'Tolls are collected in the Pennsylvania-bound direction only; the New Jersey-bound crossing is free.',
      'All-electronic: E-ZPass of any issuer pays the E-ZPass rate, everyone else is billed TOLL BY PLATE.',
      'Position: midpoint of the Pennsylvania-bound span (OpenStreetMap), not the toll plaza itself.',
    ],
    sources,
    versions: SRC.versions.map((v) => {
      const { plate, ezpass } = parseSchedule(ctx.pdfPages(v.pdf).join('\n'));
      return { id: v.id, from: v.from, to: v.to, sources: [...sources, { title: `DRJTBC approved toll rates (${v.id} PDF)`, url: v.pdf }], rates: { ezpass, plate } };
    }),
  };
  return BRIDGES.map(([id, row, name, roads, slug, [lng, lat, bearing], label, restrictions]) =>
    bridgeFacility(ctx, { ...op, sources: [...sources, { title: `DRJTBC: ${name}`, url: bridgePage(slug) }] }, {
      id,
      ...(typeof row === 'number' ? { fhwa: row } : { extra: row }),
      name,
      roads,
      states: ['NJ', 'PA'],
      at: [lng, lat],
      bearing,
      dir: 'pa',
      label,
      restrictions,
    }),
  );
}

export default {
  id: 'drjtbc',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: BRIDGES.map((b) => b[1]).filter((r) => typeof r === 'number'),
  sources: [SRC.page, SRC.limits, ...SRC.versions.map((v) => v.pdf), ...BRIDGES.map((b) => bridgePage(b[4]))],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // DRJTBC "Approved Toll Rates by Vehicle Class for All Toll Bridges", effective 1/1/2026, read 2026-12-14
    { facility: 'drjtbc-i-78', entry: 'drjtbc-i-78-pa', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 3250, source: 'Class 5 (5-axle) truck, E-ZPass: $32.50' },
    { facility: 'drjtbc-i-78', entry: 'drjtbc-i-78-pa', exit: '*', axles: 5, pay: 'plate', at: '2026-12-14T10:00:00-05:00', cents: 4000, source: 'Class 5 (5-axle) truck, TOLL BY PLATE: $40.00' },
    { facility: 'drjtbc-scudder-falls', entry: 'drjtbc-scudder-falls-pa', exit: '*', axles: 7, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 4550, source: 'Class 7 (7 or more axles), E-ZPass: $45.50' },
  ],
};
