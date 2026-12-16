// TxDOT Central Texas Turnpike System (T2-B): Loop 1 (FHWA 263), SH 130 segments 1–4 (260), SH 45 N (258), SH 45 SE (259).
//
// Source (official): TxDOT "Central Texas Turnpike System toll rates", an HTML page with a Tag and a Non-tag table per
// road (description, statement code, 2- to 6-axle rates), "effective Jan. 1, 2026" (parser: ops/texas-rates.mjs).
// Each row is a main-lane plaza or a pair of ramp gantries (entrance and exit at one cross street, same rate).
// "The remaining three or more axle rates are calculated using the two-axle rates multiplied by the N-1 formulas, where
// N is the number of axles", so seven axles pay 6 × the two-axle rate (the parser checks every printed row obeys it).
// "Drivers without a toll tag pay 50 percent more on Austin-area toll roads" (the Non-tag table; billed by mail, plus
// a per-invoice fee not modelled). All-electronic: no cash. Accepted tags (TxDOT, Austin-area toll roads): TxTag,
// EZ TAG, TollTag, K-TAG, PIKEPASS, ExpressToll, SunPass; E-ZPass is not accepted, so an E-ZPass truck pays Non-tag.
// SH 130 segments 5–6 (south of SH 45 SE, SH 130 Concession Company) are a different operator: ops/sh130-concession.mjs.
// Positions: scripts/tolls/data/texas-gantries.json (scripts/tolls/texas-geometry.mjs, OSM gantry nodes assigned by
// cross street).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { CTTS_PAGE, central, nMinus1, parseCtts, placeRows } from './texas-rates.mjs';

const OPERATOR = 'Texas Department of Transportation (TxDOT), Central Texas Turnpike System';
const GEOMETRY = 'scripts/tolls/data/texas-gantries.json';
const TAGS = 'https://www.txdot.gov/discover/toll-roads-managed-lanes/txdot-toll-roads/austin-area-toll-roads.html';

const FACILITIES = {
  'txdot-loop-1': { fhwa: 263, name: 'Loop 1 (MoPac) toll lanes, north of Parmer Lane', roads: ['Loop 1 Toll', 'North Mopac Expressway', 'MoPac'] },
  'txdot-sh130': { fhwa: 260, name: 'SH 130 (Pickle Parkway), segments 1–4', roads: ['TX 130 Toll', 'SH 130', 'Pickle Parkway'] },
  'txdot-sh45n': { fhwa: 258, name: 'SH 45 North', roads: ['TX 45 Toll', 'State Highway 45 North', 'SH 45'] },
  'txdot-sh45se': { fhwa: 259, name: 'SH 45 Southeast', roads: ['TX 45 Toll', 'State Highway 45 Southeast', 'SH 45 SE'] },
};

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

function build(ctx) {
  const { effective, roads } = parseCtts(ctx.text(CTTS_PAGE));
  ctx.log?.(`rates effective ${effective}`);
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const sources = [
    { title: `TxDOT Central Texas Turnpike System toll rates, effective ${effective}`, url: CTTS_PAGE },
    { title: 'TxDOT Austin-area toll roads (accepted tags, non-tag surcharge)', url: TAGS },
  ];
  return Object.entries(FACILITIES).map(([id, f]) => {
    const road = roads.find((r) => r.facility === id);
    const rows = road.rows.map((r) => ({
      key: r.codes[0],
      label: `${r.label} (${r.codes.join('/')})`,
      main: /Mainlane|Mainline|ML Plaza/.test(r.label),
      rates: { tag: nMinus1(r.tag), nontag: nMinus1(r.nontag) },
    }));
    const { points, rates, unplaced } = placeRows(id, rows, geometry[id]);
    if (!points.length) throw new Error(`CTTS: no gantry of ${id} is placed`);
    return {
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: [f.fhwa],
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
        'E-ZPass is not accepted in Texas: an E-ZPass truck is billed the Non-tag rate. Bills by mail add a per-invoice fee (not included).',
        `Rates effective ${effective}; TxDOT adjusts Central Texas Turnpike rates on January 1.`,
        ...(unplaced.length ? [`Rows with no gantry position on the map (not detected): ${unplaced.join('; ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: effective, from: central(effective), to: null, sources, rates }],
    };
  });
}

export default {
  id: 'txdot-ctts',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: Object.values(FACILITIES).map((f) => f.fhwa),
  sources: [CTTS_PAGE],
  versions: () => ['2026-01-01'],
  classes: CLASSES,
  build,
  fixtures: [
    // TxDOT Central Texas Turnpike System toll rates, effective Jan. 1, 2026 (read 2026-12-15)
    { facility: 'txdot-sh130', entry: 'txdot-sh130-h13-deckc-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 896, source: 'SH 130 Decker Creek ML Plaza (H13-DECKC): 5-axle tag $8.96' },
    { facility: 'txdot-sh130', entry: 'txdot-sh130-h13-tslan-1', exit: '*', axles: 5, pay: 'nontag', at: '2026-12-16T10:00:00-06:00', cents: 368, source: 'SH 130 Ramps at Tesla Rd. (H13-TSLAN/H13-TSLAX): 5-axle non-tag $3.68' },
    { facility: 'txdot-loop-1', entry: 'txdot-loop-1-lop-mtown-1', exit: '*', axles: 6, pay: 'nontag', at: '2026-12-16T10:00:00-06:00', cents: 1020, source: 'Loop 1 Merrilltown ML Plaza (LOP-MTOWN): 6-axle non-tag $10.20' },
    { facility: 'txdot-sh45se', entry: 'txdot-sh45se-s45-selmp-1', exit: '*', axles: 7, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 804, source: 'SH 45 SE ML Plaza (S45-SELMP): 2-axle tag $1.34 × 6 (N − 1 rule, 7 axles)' },
  ],
};
