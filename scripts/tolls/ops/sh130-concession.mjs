// SH 130 segments 5–6, Mustang Ridge (SH 45 SE) to Seguin (I-10), SH 130 Concession Company (addition X-20; T2-B5).
// Segments 1–4 north of SH 45 SE are TxDOT's Central Texas Turnpike System (ops/txdot-ctts.mjs).
//
// MANUAL SOURCE (plan §6.3): mysh130.com answers scripts with 403. The owner saved a summary of its toll rates page
// ("SH 130 Concession Company, mysh130.com/about/toll-rates (checked Dec 15, 2026)") as part of a compiled PDF:
//   save   .cache/tolls/sh130/owner-summary-2026-12-15.pdf   (copy in git: docs/tolls-owner-files/T2-B4 Texas Tolls 5 Axle.pdf)
// The figures are the owner's transcription of the operator's page, not the operator's own document (DECISIONS "Tolls T2-B5").
// The PDF has text: the "Toll point / TxTag / Pay by Mail" table is parsed, and the build fails unless the two main-lane
// plazas add up to the operator's printed full-length trip ("Seguin – Mustang Ridge/Buda (Seg 5–6 full) $44.20 / $50.68").
//
// Classes: "Tolls here are based on vehicle shape, not axles. Class D = a larger vehicle with one trailer, over 12 ft high
// or over 46 ft long – a standard 5-axle tractor + 53' trailer is Class D." Only Class D is given, so 5, 6 and 7 axles
// (a tractor with one trailer) pay Class D and 2–4 axles are unpriced (their class depends on the vehicle's shape).
// Version: "Rates adjust every Nov 11": in force from 2026-11-11 to 2027-11-11 (a later date gets these rates as an estimate).
// Payment: TxTag (Texas tags) or Pay by Mail; E-ZPass is not read in Texas → Pay by Mail. All-electronic.
// Positions: OSM toll gantries (read 2026-12-15 through the Overpass mirror, .cache/tolls/texas/gantries-sh130.json).
// South of SH 45 SE there are eight gantry sites, in road order the same as the operator's eight toll points: ramp pairs at
// SH 21 (exit to "Briarpatch Road; Homannville Trail", R67), FM 1185 ("Schuelke Road", R69/R70), SH 142 ("Maple Street;
// Boggy Creek Road", R59/R60), SH 80 ("San Marcus;Luling"), FM 621 (R61) and FM 20 (R63); main-lane pairs at Skyline (ML11,
// north of Lockhart) and Bluebonnet (south of Lockhart). Each ramp pair is one northbound and one southbound ramp, as the
// operator lists (e.g. "SH 21 (NB entrance & SB exit)"): the gantry headings agree with every listed direction.
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';

const PAGE = 'https://www.mysh130.com/about/toll-rates';
const FILE = 'owner-summary-2026-12-15.pdf';
const OPERATOR = 'SH 130 Concession Company';

const CLASSES = {
  scheme: 'vehicle shape (Class D: a larger vehicle with one trailer)',
  classes: [
    { id: 'small', axles: [2, 3, 4] },
    { id: 'D', axles: [5, 6, 7] },
  ],
};
axleMap(CLASSES);

/** operator's toll point label (as printed, before the parenthesis) → kind and OSM gantries [lng, lat, bearing] */
export const SITES = {
  'SH 21': ['ramp', [[-97.689807, 30.040453, 181], [-97.688787, 30.040458, 350]]],
  'Skyline Plaza': ['main', [[-97.683992, 29.989716, 164], [-97.684003, 29.991536, 345]]],
  'FM 1185': ['ramp', [[-97.671724, 29.937229, 24], [-97.672954, 29.937077, 190]]],
  'SH 142': ['ramp', [[-97.70761, 29.897664, 240], [-97.708378, 29.89583, 41]]],
  'Bluebonnet Plaza': ['main', [[-97.761746, 29.815193, 229], [-97.761509, 29.814753, 49]]],
  'SH 80': ['ramp', [[-97.789983, 29.782273, 191], [-97.788975, 29.780757, 36]]],
  'FM 621': ['ramp', [[-97.824234, 29.756248, 217], [-97.821996, 29.755817, 64]]],
  'FM 20': ['ramp', [[-97.871656, 29.690426, 339], [-97.873555, 29.69038, 133]]],
};

const cents = (s) => Math.round(Number(s.replace(/[$,]/g, '')) * 100);

/** Pure: the summary's text → { label: { tag, mail } } in cents (Class D), checked against the printed full-length trip. */
export function parseSummary(text) {
  /** @type {Record<string, { tag: number, mail: number, where: string }>} */
  const out = {};
  for (const m of text.matchAll(/^\s*(SH \d+|FM \d+|Skyline Plaza|Bluebonnet Plaza) \(([^)]+)\)\s+(\$[\d.]+)\s+(\$[\d.]+)\s*$/gm)) {
    out[m[1]] = { tag: cents(m[3]), mail: cents(m[4]), where: m[2] };
  }
  const missing = Object.keys(SITES).filter((k) => !out[k]);
  if (missing.length) throw new Error(`SH 130 summary: no row for ${missing.join(', ')}`);
  const full = text.match(/Seg 5–6 full\)\s+(\$[\d.]+)\s+(\$[\d.]+)/);
  if (!full) throw new Error('SH 130 summary: the full-length trip is missing');
  const [tag, mail] = [cents(full[1]), cents(full[2])];
  const sum = (k) => out['Skyline Plaza'][k] + out['Bluebonnet Plaza'][k];
  if (sum('tag') !== tag || sum('mail') !== mail) throw new Error(`SH 130 summary: plazas ${sum('tag')}/${sum('mail')} ≠ full trip ${tag}/${mail}`);
  return out;
}

const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Pure: rates → points (main lanes 30 m, ramps 15 m, each in its own direction) and the version's rates. */
export function facilityParts(rows) {
  const points = [];
  const rates = {};
  for (const [label, [kind, nodes]] of Object.entries(SITES)) {
    const r = rows[label];
    nodes.forEach(([lng, lat, bearing], i) => {
      const id = `sh130c-${slugOf(label)}-${i + 1}`;
      points.push({ id, name: `SH 130 ${label}${kind === 'ramp' ? ' ramp' : ''}`, at: [lng, lat], bearing, radiusM: kind === 'main' ? 30 : 15 });
      // axles 2, 3, 4 (class by shape: not given) and 5, 6, 7 (Class D)
      rates[id] = { '*': { tag: [-1, -1, -1, r.tag, r.tag, r.tag], mail: [-1, -1, -1, r.mail, r.mail, r.mail] } };
    });
  }
  return { points, rates };
}

function build(ctx) {
  const text = execFileSync('pdftotext', ['-layout', ctx.manual('sh130', FILE, PAGE), '-']).toString();
  const { points, rates } = facilityParts(parseSummary(text));
  const sources = [{ title: 'SH 130 Concession Company toll rates (Class D), as transcribed in the owner\'s summary of 2026-12-15', url: PAGE }];
  return [
    {
      id: 'sh130-concession',
      name: 'SH 130 segments 5–6 (Mustang Ridge to Seguin)',
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: [],
      extraIds: ['X-20'],
      kind: 'point',
      status: 'verified',
      roads: ['TX 130 Toll', 'SH 130', 'Pickle Parkway'],
      vehicleClass: { scheme: 'shape', note: 'Class D (one trailer, over 12 ft high or 46 ft long): 5–7 axle tractor-trailers; 2–4 axles not priced (class by shape)' },
      payments: {
        ezpass: { key: 'tag', label: 'TxTag rate (Texas tags)' },
        plate: { key: 'mail', label: 'Pay by Mail' },
        cash: { key: 'mail', label: 'No cash: Pay by Mail' },
      },
      accepts: ['txtag'],
      points,
      notes: [
        'All-electronic: the Skyline and Bluebonnet main-lane plazas charge both directions; a ramp gantry charges only a vehicle using that ramp (the operator lists one northbound and one southbound ramp at each of six interchanges).',
        'E-ZPass is not read in Texas: billed Pay by Mail.',
        "Rates are the owner's transcription of the operator's page (mysh130.com refuses scripts); they adjust every November 11.",
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2026-11-11', from: '2026-11-11T00:00:00-06:00', to: '2027-11-11T00:00:00-06:00', sources, rates }],
    },
  ];
}

export default {
  id: 'sh130-concession',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [],
  sources: [],
  versions: () => ['2026-11-11'],
  classes: CLASSES,
  build,
  fixtures: [
    // Owner's summary of mysh130.com/about/toll-rates (2026-12-15), Class D
    { facility: 'sh130-concession', entry: 'sh130c-skyline-plaza-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 1388, source: 'Skyline Plaza (NB & SB): TxTag $13.88' },
    { facility: 'sh130-concession', entry: 'sh130c-bluebonnet-plaza-2', exit: '*', axles: 5, pay: 'mail', at: '2026-12-16T10:00:00-06:00', cents: 3356, source: 'Bluebonnet Plaza (NB & SB): Pay by Mail $33.56' },
    { facility: 'sh130-concession', entry: 'sh130c-sh-80-2', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 1747, source: 'SH 80 (NB exit & SB entrance): TxTag $17.47' },
  ],
};
