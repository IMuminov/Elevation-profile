// Alabama toll roads (American Roads: Montgomery Expressway = FHWA 1 "Alabama River Parkway", Tuscaloosa By-Pass = 2 "Black
// Warrior Parkway", Emerald Mountain Expressway = 3) (T2-F3). Adams Avenue Parkway (Utah) is in adams-avenue.mjs.
//
// Sources (official, parsed on every refresh; all answer plain scripts, read 2026-12-16):
//   montgomeryexpressway.com/toll-rates, tuscaloosabypass.com/toll-rates, emeraldmountainexpressway.com/toll-rates:
//   "Commercial Vehicles" table, 2 to 6 axles and "More than 6: $X + $0.75 for each additional axle". Montgomery and Tuscaloosa
//   show no date (version starts on the read day); Emerald Mountain's table is "effective 11/9/2026".
// The Freedom Pass commercial discount ("a minimum 45¢ discount per trip") has no exact amount: the full toll is shown.
// Payment: one rate for everyone (cash at the booth; Freedom Pass / Bestpass at a discount that is not modelled).
// Direction: the pages say "per crossing" without a direction; OSM shows lanes both ways through each plaza: both directions.
// Positions: OSM toll booths (read 2026-12-16): Montgomery node 55386872 area (5 booths, way 769397083 and the untagged opposite
// lanes), Tuscaloosa 1050335594, Emerald Mountain 55418313.
// Foley Beach Express (FHWA 4): tolls ended May 23, 2024 (docs/tolls-tiers.json).
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const AR = 'American Roads (Alabama Freedom Pass)';
export const ROADS = [
  { id: 'al-montgomery-expressway', fhwa: 1, name: 'Montgomery Expressway (Alabama River Parkway bridge)', page: 'https://montgomeryexpressway.com/toll-rates', from: '2026-12-16T00:00:00-06:00', node: [-86.32091, 32.43411, 94], radiusM: 40 },
  { id: 'al-tuscaloosa-bypass', fhwa: 2, name: 'Tuscaloosa By-Pass (Black Warrior Parkway bridge)', page: 'https://tuscaloosabypass.com/toll-rates', from: '2026-12-16T00:00:00-06:00', node: [-87.624276, 33.194386, 131], radiusM: 40 },
  { id: 'al-emerald-mountain', fhwa: 3, name: 'Emerald Mountain Expressway', page: 'https://emeraldmountainexpressway.com/toll-rates', from: '2026-11-09T00:00:00-06:00', node: [-86.122127, 32.435901, 40], radiusM: 40 },
];

/** Pure: an American Roads page → commercial cents for 2..7 axles. */
export function parseCommercial(html) {
  const t = pageText(html).replace(/[|\s]+/g, ' ');
  const i = t.indexOf('Commercial Vehicles');
  if (i < 0) throw new Error('Alabama: no "Commercial Vehicles" table');
  const s = t.slice(i, i + 700);
  const row = (n) => {
    const m = s.match(new RegExp(`(?:^|\\s)${n} \\$([\\d.]+)`));
    if (!m) throw new Error(`Alabama: no ${n}-axle commercial row`);
    return money(m[1]);
  };
  const base = [2, 3, 4, 5, 6].map(row);
  const more = s.match(/More than 6 \$([\d.]+) \+ \$([\d.]+) for each additional axle/);
  if (!more || money(more[1]) !== base[4]) throw new Error('Alabama: "More than 6" row changed');
  const add = money(more[2]);
  base.slice(1).forEach((c, k) => {
    if (c <= base[k]) throw new Error('Alabama: commercial rates do not rise by axle');
  });
  return [...base, base[4] + add];
}

function facility(ctx, { id, name, operator, state, fhwa, page, from, node, radiusM }, rates, notes) {
  const sites = [{ label: 'Plaza', name, nodes: [node], radiusM, both: true }];
  const points = plazaPoints(id, sites);
  const sources = [{ title: `${operator}: toll rates`, url: page }];
  return {
    id,
    name,
    operator,
    states: [state],
    fhwaIds: [fhwa],
    kind: 'point',
    status: 'verified',
    roads: [name],
    vehicleClass: { scheme: 'axles', note: 'by axle count, 2 to 7' },
    payments: {
      ezpass: { key: 'cash', label: 'Same toll (transponder discounts not modelled)' },
      plate: { key: 'cash', label: 'Booth' },
      cash: { key: 'cash', label: 'Cash at the booth' },
    },
    accepts: [],
    points: points.map((p) => p.point),
    notes,
    sources,
    verified: ctx.today,
    versions: [{ id: from.slice(0, 10), from, to: null, sources, rates: pointRates(points, { Plaza: { cash: rates } }) }],
  };
}

function build(ctx) {
  const al = ROADS.map((r) =>
    facility(ctx, { ...r, operator: AR, state: 'AL' }, parseCommercial(ctx.text(r.page)), [
      'Charged each crossing (the page gives no direction): both directions.',
      'Commercial rate. A Freedom Pass commercial account saves at least $0.45 per trip (no exact amount published); not applied.',
    ]),
  );
  return al;
}

export default {
  id: 'alabama',
  operator: AR,
  region: 'southeast',
  fhwaIds: [1, 2, 3],
  sources: ROADS.map((r) => r.page),
  versions: () => ROADS.map((r) => r.from.slice(0, 10)),
  classes: CLASSES,
  build,
  fixtures: [
    // official pages, read 2026-12-16
    { facility: 'al-montgomery-expressway', entry: 'al-montgomery-expressway-plaza-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-16T10:00:00-06:00', cents: 625, source: 'Commercial 5 axles $6.25' },
    { facility: 'al-tuscaloosa-bypass', entry: 'al-tuscaloosa-bypass-plaza-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-16T10:00:00-06:00', cents: 625, source: 'Commercial 5 axles $6.25' },
    { facility: 'al-emerald-mountain', entry: 'al-emerald-mountain-plaza-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-16T10:00:00-06:00', cents: 700, source: 'Commercial 5 axles $7.00 (effective 11/9/2026)' },
    { facility: 'al-emerald-mountain', entry: 'al-emerald-mountain-plaza-1', exit: '*', axles: 7, pay: 'cash', at: '2026-12-16T10:00:00-06:00', cents: 850, source: 'More than 6: $7.75 + $0.75' },
  ],
};
