// Massachusetts Turnpike (FHWA 103), MassDOT: I-90 from the New York line to Boston, all-electronic (EZDriveMA).
//
// Source: MANUAL (plan §6.3). mass.gov refuses scripted downloads and EZDriveMA's calculator form fails after a few
// scripted requests, so the owner saves a five-axle reference built from the official EZDriveMA calculator
// ("Massachusetts truck tolls", 14 Dec 2026) as .cache/tolls/massdot-pike/rates.pdf. Its page "I-90 toll by gantry"
// lists each overhead toll point (west to east) with the five-axle E-ZPass and Pay By Plate tolls; "Each overhead toll
// point charges once per crossing". The build checks that the gantries add up to its own exit-3 → exit-137 cell, and
// the fixtures pin the totals read by this project from the calculator itself (3 → 137 E-ZPass $26.95) and from the
// official tunnel table (Ted Williams $4.40 / $4.70, priced by ops/massdot-boston.mjs and skipped here).
// Only the five-axle class is in the file: other axle counts show "Rate unavailable".
// Both directions are charged (EZDriveMA toll zones: an east and a west zone at every gantry, e.g. 010 Lee East / 510
// Lee West). E-ZPass: "The five-axle E-ZPass rate applies to both Massachusetts and out-of-state tags." Pay By Plate
// rates are before the $0.60 per-invoice fee (not modelled). No cash.
// Positions: OpenStreetMap highway=toll_gantry nodes on each I-90 carriageway (Overpass, 2026-12-14), in the
// published west-to-east order, with the carriageway's heading.
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Massachusetts Department of Transportation (MassDOT)',
  calculator: 'https://www.ezdrivema.com/TollCalculator',
  zones: 'https://www.ezdrivema.com/About-EZDriveMA/TollZoneLocations',
  /** The reference is dated 14 Dec 2026 and gives no start date; the version starts that day. */
  versions: [{ id: '2026', from: '2026-12-14T00:00:00-05:00', to: null }],
};

const CLASSES = { scheme: 'axles', classes: [{ id: '5', axles: [5], note: 'Five axles (the only class in the reference)' }] };
axleMap(CLASSES); // throws if the scheme is ambiguous

/** [gantry name in the file, EZDriveMA east/west zone ids, [eastbound lng, lat, bearing], [westbound lng, lat, bearing]] */
export const GANTRIES = [
  ['Lee', ['010', '510'], [-73.244413, 42.297418, 81], [-73.244435, 42.297555, 261]],
  ['Blandford', ['026', '526'], [-72.970562, 42.22569, 132], [-72.970331, 42.225869, 310]],
  ['Westfield', ['040', '540'], [-72.727803, 42.143642, 103], [-72.727758, 42.143771, 283]],
  ['Ludlow', ['057', '557'], [-72.419272, 42.159903, 120], [-72.419013, 42.160209, 301]],
  ['Warren', ['069', '569'], [-72.205199, 42.180338, 123], [-72.205114, 42.180469, 302]],
  ['Charlton', ['083', '583'], [-71.975923, 42.15312, 87], [-71.975938, 42.153301, 267]],
  ['Hopkinton', ['104', '604'], [-71.58652, 42.249555, 34], [-71.586722, 42.24964, 214]],
  ['Southborough', ['109', '609'], [-71.51823, 42.279718, 71], [-71.518319, 42.279881, 251]],
  ['Framingham', ['113', '613'], [-71.435262, 42.309661, 71], [-71.435328, 42.309788, 252]],
  ['Weston', ['120', '620'], [-71.323083, 42.331269, 59], [-71.323162, 42.331426, 239]],
  ['Newtonville', ['126', '626'], [-71.211438, 42.350474, 80], [-71.211477, 42.350598, 260]],
  ['Brighton', ['130', '630'], [-71.13761, 42.357207, 100], [-71.137574, 42.357362, 280]],
  ['Allston', ['131', '631'], [-71.112478, 42.351326, 120], [-71.112382, 42.351452, 300]],
];
const TUNNEL = 'Ted Williams Tunnel';

const money = (s) => Math.round(Number(s) * 100);

/**
 * Pure: the reference's text → { gantries: { name: { ezpass, plate } } (cents), total: { ezpass, plate } } where
 * `total` is the exit 3 → 137 cell of the E-ZPass and Pay By Plate tables. Throws when a gantry is missing, the
 * order changed, or the gantries do not add up to the total.
 */
export function parseReference(text) {
  const t = text.replace(/\r/g, '');
  const start = t.indexOf('I-90 toll by gantry');
  if (start < 0) throw new Error('Mass Pike reference: "I-90 toll by gantry" page not found');
  const page = t.slice(start, t.indexOf('Billing', start));
  const rows = [...page.matchAll(/^\s*([A-Z][A-Za-z ]+?)\s+(\d+) and (\d+)\s+\$(\d+\.\d\d)\s+\$(\d+\.\d\d)\s*$/gm)];
  const names = rows.map((r) => r[1].trim());
  const want = [...GANTRIES.map((g) => g[0]), TUNNEL];
  if (names.join('|') !== want.join('|')) throw new Error(`Mass Pike reference: gantries changed (${names.join(', ')})`);
  const gantries = Object.fromEntries(rows.map((r) => [r[1].trim(), { ezpass: money(r[4]), plate: money(r[5]) }]));
  const trip = t.match(/New York line to Logan through the Ted Williams Tunnel\s+3 - 137\s+\$(\d+\.\d\d)\s+\$(\d+\.\d\d)/);
  if (!trip) throw new Error('Mass Pike reference: the 3 - 137 trip is missing');
  const total = { ezpass: money(trip[1]), plate: money(trip[2]) };
  for (const k of ['ezpass', 'plate']) {
    const sum = Object.values(gantries).reduce((s, g) => s + g[k], 0);
    if (sum !== total[k]) throw new Error(`Mass Pike reference: ${k} gantries add up to ${sum}, the 3 - 137 trip is ${total[k]}`);
  }
  return { gantries, total };
}

const only5 = (c) => AXLES.map((a) => (a === 5 ? c : null));

function build(ctx) {
  const file = ctx.manual('massdot-pike', 'rates.pdf', SRC.calculator);
  const { gantries } = parseReference(execFileSync('pdftotext', ['-layout', file, '-'], { maxBuffer: 1 << 26 }).toString());
  const sources = [
    { title: 'Five-axle Massachusetts toll reference from the EZDriveMA calculator (14 Dec 2026; saved by the owner)', url: SRC.calculator },
    { title: 'EZDriveMA toll zone locations (an east and a west zone at each gantry)', url: SRC.zones },
  ];
  const points = GANTRIES.flatMap(([name, [east, west], eb, wb]) => [
    { id: `ma-pike-${east}`, name: `${name} gantry (${east}, eastbound)`, at: [eb[0], eb[1]], bearing: eb[2] },
    { id: `ma-pike-${west}`, name: `${name} gantry (${west}, westbound)`, at: [wb[0], wb[1]], bearing: wb[2] },
  ]);
  const rates = Object.fromEntries(
    GANTRIES.flatMap(([name, ids]) => ids.map((z) => [`ma-pike-${z}`, { '*': { ezpass: only5(gantries[name].ezpass), plate: only5(gantries[name].plate) } }])),
  );
  return [
    {
      id: 'massdot-turnpike',
      name: 'Massachusetts Turnpike',
      operator: SRC.operator,
      states: ['MA'],
      fhwaIds: [103],
      kind: 'point',
      status: 'verified',
      roads: ['Massachusetts Turnpike', 'Mass Pike', 'I 90', 'I-90'],
      vehicleClass: { scheme: 'axles', note: 'Five-axle trucks only (other axle counts are not in the reference)' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass (Massachusetts or out-of-state)' },
        plate: { key: 'plate', label: 'Pay By Plate (before the $0.60 invoice fee)' },
        cash: { key: 'plate', label: 'Pay By Plate (all-electronic: no cash)' },
      },
      accepts: ['e-zpass'],
      points,
      notes: [
        'All-electronic: each overhead gantry charges once per crossing, in both directions (13 gantries; the Ted Williams Tunnel is a separate facility).',
        'Rates are the five-axle tolls of a reference built from the official EZDriveMA calculator and saved by the owner (mass.gov refuses scripted downloads); other axle counts show "Rate unavailable".',
        'Pay By Plate: MassDOT adds $0.60 per invoice (not included).',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates })),
    },
  ];
}

export default {
  id: 'massdot-pike',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [103],
  sources: [], // the only rate source is manual: the monthly watch cannot download it
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // Five-axle reference (EZDriveMA calculator, 14 Dec 2026), page "I-90 toll by gantry"
    { facility: 'massdot-turnpike', entry: 'ma-pike-010', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 100, source: 'Lee gantry, E-ZPass $1.00' },
    { facility: 'massdot-turnpike', entry: 'ma-pike-526', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 415, source: 'Blandford gantry, Pay By Plate $4.15' },
    { facility: 'massdot-turnpike', entry: 'ma-pike-630', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 330, source: 'Brighton gantry, E-ZPass $3.30' },
  ],
};
