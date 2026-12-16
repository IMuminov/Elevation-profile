// Lee County toll bridges: Sanibel Causeway (FHWA 40), Cape Coral Bridge (41), Midpoint Memorial Bridge (42) (T2-C2).
//
// MANUAL SOURCE (plan §6.3): leegov.com answers scripts with 403. The owner saved a summary of its "Standard Toll Fares"
// page (leegov.com/tolls/cost, checked Dec 15, 2026; "No effective date is shown on the page") as part of a compiled PDF:
//   save   .cache/tolls/lee-county/owner-summary-2026-12-15.pdf   (copy in git: docs/tolls-owner-files/T2-C2 …)
// The figures are the owner's transcription, not the operator's own document (DECISIONS "Tolls T2-C2"). Table rows 2, 3, 4,
// 5 axles and "Each additional axle" for Midpoint & Cape Coral | Sanibel: the build fails unless each printed row follows
// 3 axles + (axles − 3) × additional. Payment: "Pay-by-plate adds a $3 administrative fee per toll; transponder/prepaid
// accounts do not" (the summary): plate = tag + $3.00. No cash (the OSM gantries: payment:cash=no).
// Direction: "Tolls are charged only on trips from Fort Myers to Cape Coral or Sanibel; the return trip is free": one point per
// bridge, in the charged direction (Midpoint westbound on Veterans Pkwy 269°, Cape Coral westbound on College Pkwy 292°,
// Sanibel westbound on the causeway 253°). The prepaid off-peak 25 % discount is not modelled (the page does not say whether
// trucks qualify: the full toll is shown).
// Positions: OSM toll gantries operator "Lee County, FL" (read 2026-12-15, .cache/tolls/florida/gantries.json): Midpoint two
// lane gantries (985216796, 4162255031; midpoint here), Cape Coral two (1379307957, 1910770976), Sanibel one (1481520934).
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';
import { addAxles } from './florida-owner.mjs';

const OPERATOR = 'Lee County, Florida';
const PAGE = 'https://www.leegov.com/tolls/cost';
const FILE = 'owner-summary-2026-12-15.pdf';
const FROM = '2026-12-15T00:00:00-05:00';
const PLATE_FEE = 300;

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7] }]) };
axleMap(CLASSES);

/** facility id, FHWA row, name, which table column, the gantry */
export const BRIDGES = [
  { id: 'lee-sanibel', fhwa: 40, name: 'Sanibel Causeway', col: 1, at: [-82.00855, 26.48465], bearing: 253, radiusM: 25 },
  { id: 'lee-cape-coral', fhwa: 41, name: 'Cape Coral Bridge', col: 0, at: [-81.920793, 26.558132], bearing: 292, radiusM: 30 },
  { id: 'lee-midpoint', fhwa: 42, name: 'Midpoint Memorial Bridge', col: 0, at: [-81.932293, 26.607812], bearing: 269, radiusM: 30 },
];

/** Pure: the summary's text → { midpoint: [two, three, each additional], sanibel: [...] } in cents (the same for Cape Coral). */
export function parseSummary(text) {
  const sec = text.match(/Lee County toll bridges[\s\S]*?Pay-by-plate/);
  if (!sec) throw new Error('Lee County summary: no "Lee County toll bridges" table');
  const row = (label) => {
    const m = sec[0].match(new RegExp(`^\\s*${label}\\s+\\+?\\$([\\d.]+)\\s+\\+?\\$([\\d.]+)\\s*$`, 'm'));
    if (!m) throw new Error(`Lee County summary: missing row "${label}"`);
    return [cents(m[1]), cents(m[2])];
  };
  const [two, three, four, five] = ['2', '3', '4', '5'].map(row);
  const add = row('Each additional axle');
  const cols = [0, 1].map((c) => {
    if (four[c] !== three[c] + add[c] || five[c] !== three[c] + 2 * add[c]) throw new Error(`Lee County summary: 4 and 5 axles do not follow 3 axles + additional (column ${c})`);
    return [two[c], three[c], add[c]];
  });
  return { midpoint: cols[0], sanibel: cols[1] };
}

function build(ctx) {
  const text = execFileSync('pdftotext', ['-layout', ctx.manual('lee-county', FILE, PAGE), '-']).toString();
  const r = parseSummary(text);
  const sources = [{ title: "Lee County Standard Toll Fares (leegov.com/tolls/cost), as transcribed in the owner's summary of 2026-12-15", url: PAGE }];
  return BRIDGES.map((b) => {
    const tag = addAxles(b.col ? r.sanibel : r.midpoint);
    const point = { id: `${b.id}-wb`, name: b.name, at: b.at, bearing: b.bearing, radiusM: b.radiusM };
    return {
      id: b.id,
      name: b.name,
      operator: OPERATOR,
      states: ['FL'],
      fhwaIds: [b.fhwa],
      kind: 'point',
      status: 'verified',
      roads: [b.name],
      vehicleClass: { scheme: 'axles', note: 'two axles, three axles, then the additional-axle charge per axle' },
      payments: {
        ezpass: { key: 'tag', label: 'Transponder / prepaid account (SunPass and interoperable tags)' },
        plate: { key: 'plate', label: 'Pay-by-plate (+ $3.00 administrative fee per toll)' },
        cash: { key: 'plate', label: 'No cash: pay-by-plate' },
      },
      accepts: ['sunpass', 'e-zpass', 'peach-pass', 'nc-quickpass'],
      points: [point],
      notes: ['Tolled only from Fort Myers toward Cape Coral or Sanibel; the return trip is free.', "Rates are the owner's transcription of the county's page (leegov.com refuses scripts); it shows no effective date. The prepaid off-peak discount is not applied."],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM.slice(0, 10), from: FROM, to: null, sources, rates: { [point.id]: { '*': { tag, plate: tag.map((c) => c + PLATE_FEE) } } } }],
    };
  });
}

export default {
  id: 'lee-county',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: [40, 41, 42],
  sources: [],
  versions: () => [FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // Owner's summary of leegov.com/tolls/cost (checked 2026-12-15)
    { facility: 'lee-midpoint', entry: 'lee-midpoint-wb', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-05:00', cents: 800, source: 'Standard Toll Fares: Midpoint & Cape Coral, 5 axles $8.00' },
    { facility: 'lee-cape-coral', entry: 'lee-cape-coral-wb', exit: '*', axles: 5, pay: 'plate', at: '2026-12-16T10:00:00-05:00', cents: 1100, source: 'Standard Toll Fares: $8.00 + $3.00 pay-by-plate fee' },
    { facility: 'lee-sanibel', entry: 'lee-sanibel-wb', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-05:00', cents: 1500, source: 'Standard Toll Fares: Sanibel, 5 axles $15.00' },
  ],
};
