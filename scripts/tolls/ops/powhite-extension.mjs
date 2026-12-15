// Powhite Parkway Extension (VA 76, VDOT; Chippenham Parkway to VA 288) (T2-E): FHWA 276.
//
// Source (official): Virginia Administrative Code 24VAC30-620-30 A, "Powhite Parkway Extension Toll Road maximum rate
// structure", parsed on every refresh: Vehicle class × Main Line Plaza | Main Line Plaza - East & West Ramp | Ramp -
// Route 60 | Ramp - Courthouse Road (five axles $1.50 / $0.55 / $0.55 / $0.80; six axles the same). The regulation sets
// maximum rates; the two-axle main-line toll actually charged ($0.75, reported with VDOT's plan to end the toll) equals
// its maximum, so the maxima are used as the tolls. One rate for every payment. Seven axles: the six-axle rate.
// VDOT plans to remove the toll (Powhite Parkway Extension Toll Removal Project, work from early 2027): the refresh must
// end the version when the regulation drops the schedule.
// Version from the day it was first read (2026-12-15); the regulation's own history lists no single effective date.
// Positions (OSM toll booths, read 2026-12-15): the main-line plaza (both directions), its east and west ramps, and the
// Route 60 and Courthouse Road ramp plazas (each ramp in its direction; small radius beside the main lanes).
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Virginia Department of Transportation (VDOT)';
const PAGE = 'https://law.lis.virginia.gov/admincode/title24/agency30/chapter620/section30/';
const FROM = '2026-12-15T00:00:00-05:00';
const PLAZAS = ['Main Line Plaza', 'Main Line Plaza - East & West Ramp', 'Ramp - Route 60', 'Ramp - Courthouse Road'];
const WORDS = ['Two', 'Three', 'Four', 'Five', 'Six'];

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6', axles: [6, 7] }]) };
axleMap(CLASSES);

const SITES = [
  { label: 'Main Line Plaza', name: 'Powhite Parkway Extension main-line plaza', nodes: [[-77.601223, 37.464889, 261], [-77.601251, 37.464718, 81]], radiusM: 15 },
  { label: 'Main Line Plaza - East & West Ramp', name: 'Powhite Parkway Extension main-plaza ramp', nodes: [[-77.6013, 37.465112, 263], [-77.601204, 37.464498, 81]], radiusM: 8 },
  { label: 'Ramp - Route 60', name: 'Powhite Parkway Extension Route 60 ramp', nodes: [[-77.558128, 37.500728, 211], [-77.557566, 37.500501, 30]], radiusM: 12 },
  { label: 'Ramp - Courthouse Road', name: 'Powhite Parkway Extension Courthouse Road ramp', nodes: [[-77.589351, 37.466259, 263], [-77.589283, 37.465822, 85]], radiusM: 12 },
];

/** Pure: the regulation page → cents [axles 2..6][PLAZAS]. */
export function parseRegulation(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  const i = t.indexOf('POWHITE PARKWAY EXTENSION TOLL ROAD MAXIMUM RATE STRUCTURE');
  if (i < 0) throw new Error('Powhite Extension: no "maximum rate structure" table (toll removed?)');
  const part = t.slice(i, i + 1200);
  if (!/MAIN LINE PLAZA \| MAIN LINE PLAZA - EAST & WEST RAMP \| RAMP - ROUTE 60 \| RAMP - COURTHOUSE ROAD/.test(part)) throw new Error('Powhite Extension: columns changed');
  return WORDS.map((w) => {
    const m = part.match(new RegExp(`${w} axle vehicles[^|]*\\| (\\$[\\d.]+) \\| (\\$[\\d.]+) \\| (\\$[\\d.]+) \\| (\\$[\\d.]+)`));
    if (!m) throw new Error(`Powhite Extension: no ${w} axle row`);
    return m.slice(1, 5).map(money);
  });
}

function build(ctx) {
  const rows = parseRegulation(ctx.text(PAGE));
  const sources = [{ title: '24VAC30-620-30 A: Powhite Parkway Extension toll rate schedule (read 2026-12-15)', url: PAGE }];
  const points = plazaPoints('powhite-ext', SITES);
  const byPlaza = Object.fromEntries(PLAZAS.map((p, k) => [p, { toll: [...rows.map((r) => r[k]), rows[4][k]] }]));
  return [
    {
      id: 'powhite-extension',
      name: 'Powhite Parkway Extension (VA 76, VDOT)',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [276],
      kind: 'point',
      status: 'verified',
      roads: ['Powhite Parkway', 'VA 76'],
      vehicleClass: { scheme: 'axles', note: 'Two … six axle vehicles (seven axles pay the six-axle rate)' },
      payments: {
        ezpass: { key: 'toll', label: 'E-ZPass (one rate for every payment)' },
        plate: { key: 'toll', label: 'Same rate' },
        cash: { key: 'toll', label: 'Same rate' },
      },
      points: points.map((p) => p.point),
      notes: [
        'The state regulation sets maximum rates; the toll charged equals them (two axles $0.75 at the main line).',
        'VDOT plans to remove this toll (work from early 2027).',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2026', from: FROM, to: null, sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'powhite-extension',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [276],
  sources: [PAGE],
  volatile: [PAGE],
  versions: () => ['2026'],
  classes: CLASSES,
  build,
  fixtures: [
    // 24VAC30-620-30 A (read 2026-12-15)
    { facility: 'powhite-extension', entry: 'powhite-ext-main-line-plaza-1', exit: '*', axles: 5, pay: 'toll', at: '2026-12-15T12:00:00-05:00', cents: 150, source: 'Five axle vehicles, Main Line Plaza $1.50' },
    { facility: 'powhite-extension', entry: 'powhite-ext-ramp-courthouse-road-2', exit: '*', axles: 5, pay: 'toll', at: '2026-12-15T12:00:00-05:00', cents: 80, source: 'Five axle vehicles, Ramp - Courthouse Road $0.80' },
    { facility: 'powhite-extension', entry: 'powhite-ext-ramp-route-60-1', exit: '*', axles: 2, pay: 'toll', at: '2026-12-15T12:00:00-05:00', cents: 25, source: 'Two axle vehicles, Ramp - Route 60 $0.25' },
  ],
};
