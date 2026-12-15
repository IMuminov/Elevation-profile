// TxDOT's Houston-area toll roads (T2-B3), both missing from FHWA: SH 99 Grand Parkway System segments D (the Colonial
// Pkwy ramps at its tolled north end), E, F-1, F-2, G, H, I-1 and I-2 (addition X-21), and SH 249 Aggie Expressway
// segment 1, sections 1A and 1B (addition X-22).
//
// Sources (official): TxDOT "SH 99 Grand Parkway System toll rates" and "SH 249 toll rates", HTML pages in the Central
// Texas Turnpike layout (per segment a Tag and a Non-tag table: description, statement code, 2- to 6-axle rates),
// "effective Jan. 1, 2026" (parser: ops/texas-rates.mjs). Each row is a main-lane plaza or a ramp pair (exit and
// entrance at one cross street, same rate). "The remaining 3+ axle toll rates are calculated using the 2-axle rates
// multiplied by the N-1 formula", so seven axles pay 6 × the two-axle rate (the parser checks every printed row).
// "Drivers without a toll tag pay 50 percent more" (Non-tag; billed by mail, plus fees not modelled). All-electronic.
// Accepted tags (TxDOT Houston-area toll roads page): TxTag, EZ TAG, TollTag, K-TAG, PIKEPASS, ExpressToll, SunPass, as on
// TxDOT's Austin roads; E-ZPass is not accepted, so an E-ZPass truck pays Non-tag.
// Segment D south of Colonial Pkwy is FBCTRA's (ops/fbctra.mjs) in Fort Bend County and free in Harris County.
// Positions: scripts/tolls/data/texas-gantries.json (scripts/tolls/texas-geometry.mjs, OSM gantry nodes assigned by hand).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { SH249, SH249_PAGE, SH99, SH99_PAGE, central, nMinus1, parseCtts, placeRows } from './texas-rates.mjs';

const OPERATOR = 'Texas Department of Transportation (TxDOT)';
const GEOMETRY = 'scripts/tolls/data/texas-gantries.json';
const TAGS = 'https://www.txdot.gov/discover/toll-roads-managed-lanes/txdot-toll-roads/houston-area-toll-roads.html';

const PAGES = [
  { page: SH99_PAGE, list: SH99, pairs: 8, title: 'TxDOT SH 99 Grand Parkway System toll rates' },
  { page: SH249_PAGE, list: SH249, pairs: 2, title: 'TxDOT SH 249 toll rates' },
];

const FACILITIES = {
  'txdot-sh99': { extra: 'X-21', name: 'SH 99 Grand Parkway, segments E–I (TxDOT, Houston)', roads: ['TX 99 Toll', 'Grand Parkway', 'SH 99'] },
  'txdot-sh249': { extra: 'X-22', name: 'SH 249 Aggie Expressway (TxDOT, Montgomery and Grimes counties)', roads: ['TX 249 Toll', 'Aggie Expressway', 'SH 249'] },
};

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

function build(ctx) {
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const tagSource = { title: 'TxDOT Houston-area toll roads (accepted tags, non-tag surcharge)', url: TAGS };
  return PAGES.map(({ page, list, pairs, title }) => {
    const { effective, roads } = parseCtts(ctx.text(page), list, pairs);
    const [road] = roads;
    const id = road.facility;
    const f = FACILITIES[id];
    ctx.log?.(`${id}: rates effective ${effective}, ${road.rows.length} rows`);
    const sources = [{ title: `${title}, effective ${effective}`, url: page }, tagSource];
    const rows = road.rows.map((r) => ({
      key: r.codes[0],
      label: `${r.segment ? `${r.segment}: ` : ''}${r.label.replace(/\*$/, '')} (${r.codes.join('/')})`,
      main: /\bML\b|Mainlane/.test(r.label),
      rates: { tag: nMinus1(r.tag), nontag: nMinus1(r.nontag) },
    }));
    const { points, rates, unplaced } = placeRows(id, rows, geometry[id]);
    if (!points.length) throw new Error(`TxDOT Houston: no gantry of ${id} is placed`);
    return {
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: [],
      extraIds: [f.extra],
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–6 axles printed; 7 axles = 6 × the two-axle rate (TxDOT N − 1 rule)' },
      payments: {
        ezpass: { key: 'tag', label: 'Tag rate (TxTag, EZ TAG, TollTag, K-TAG, PIKEPASS, ExpressToll, SunPass)' },
        plate: { key: 'nontag', label: 'Non-tag rate (billed by mail, 50% more)' },
        cash: { key: 'nontag', label: 'Non-tag rate (all-electronic: no cash)' },
      },
      accepts: ['txtag', 'k-tag', 'pikepass', 'sunpass'],
      points,
      notes: [
        'All-electronic: a main-lane plaza charges every vehicle passing it, in both directions; a ramp gantry only a vehicle using that ramp.',
        'E-ZPass is not accepted in Texas: an E-ZPass truck is billed the Non-tag rate. Bills by mail add fees (not included).',
        `Rates effective ${effective}; TxDOT adjusts its toll rates on January 1.`,
        ...(unplaced.length ? [`Rows with no gantry position on the map (not detected): ${unplaced.join('; ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: effective, from: central(effective), to: null, sources, rates }],
    };
  });
}

export default {
  id: 'txdot-houston',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [],
  sources: [SH99_PAGE, SH249_PAGE],
  versions: () => ['2026-01-01'],
  classes: CLASSES,
  build,
  fixtures: [
    // TxDOT SH 99 Grand Parkway System toll rates and SH 249 toll rates, effective Jan. 1, 2026 (read 2026-12-15)
    { facility: 'txdot-sh99', entry: 'txdot-sh99-gpw-spnml-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 1024, source: 'SH 99 segment E, Spencer Mainlane Plaza (GPW-SPNML): 5-axle tag $10.24' },
    { facility: 'txdot-sh99', entry: 'txdot-sh99-gpw-wlfml-1', exit: '*', axles: 5, pay: 'nontag', at: '2026-12-16T10:00:00-06:00', cents: 2156, source: 'SH 99 segment H, Wolf Trot ML (GPW-WLFML): 5-axle non-tag $21.56' },
    { facility: 'txdot-sh99', entry: 'txdot-sh99-gpw-1314x-1', exit: '*', axles: 7, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 774, source: 'SH 99 segment G, Ramps at FM 1314 (GPW-1314X/GPW-1314N): 2-axle tag $1.29 × 6 (N − 1 rule, 7 axles)' },
    { facility: 'txdot-sh249', entry: 'txdot-sh249-249-174ml-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 1060, source: 'SH 249 section 1B, Mainlane Gantry north of CR 115 (249-174ML): 5-axle tag $10.60' },
  ],
};
