// Dulles Toll Road (VA 267, Metropolitan Washington Airports Authority) (T2-E): FHWA 279.
//
// Source (official): dullestollroad.com "Toll Rates for Electronic Payment and Pay By Plate": "2023 Rate Table for the
// Dulles Toll Road", an image (DTR Rates 2_0.jpg) with Main Line Plaza and Ramps, E-ZPass Rate and Pay-By-Plate Rate for
// 2-axle … "6 or more axles" (5 axles: Main Line $10.50 / $12.10, Ramps $5.00 / $6.60). The image is transcribed below
// (read 2026-12-15); the build hashes it (watched) and checks that the page still names the 2023 table.
// MWAA's Dulles Corridor Advisory Committee update of December 4, 2026: "Toll rates were last increased on January 1,
// 2023. The next toll rate increase is planned for 2028." So one version from 2023-01-01 with no end.
// "The Dulles Greenway collects On/Off Ramp Tolls for the Dulles Toll Road": here the DTR ramp toll at Route 28 is
// charged at the DTR's own Sully Road booths (OSM), and the Greenway adapter charges only the Greenway's toll.
// Payment: all-electronic; E-ZPass (any issuer) or Pay-By-Plate; no cash.
// Positions (OSM toll booths named "Dulles Toll Road - <interchange> - East/West", read 2026-12-15): the main-line plaza
// near Tysons (both directions) and every ramp booth in its direction. The free Dulles Airport Access Road in the median
// is closed to trucks.
import { axleMap } from '../classes.mjs';
import { plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Metropolitan Washington Airports Authority (MWAA)';
const PAGE = 'https://www.dullestollroad.com/toll-rates-electronic-payment-and-pay-plate';
const IMAGE = 'https://www.dullestollroad.com/sites/dullestollroad.com/files/inline-images/DTR%20Rates%202_0.jpg';
const DCAC = 'https://www.dullestollroad.com/sites/dullestollroad.com/files/2026-12/dcac_financial_update_december_2026_-_final.pdf';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7] }]) };
axleMap(CLASSES);

/** The 2023 rate table (cents), axles 2, 3, 4, 5, 6 or more: [E-ZPass, Pay-By-Plate]. */
export const TABLE = {
  main: [[400, 560], [800, 960], [925, 1085], [1050, 1210], [1175, 1335]],
  ramp: [[200, 360], [400, 560], [450, 610], [500, 660], [550, 710]],
};

const ramp = (label, nodes) => ({ label, name: `Dulles Toll Road ${label} ramp`, nodes, radiusM: 15, kind: 'ramp' });
export const SITES = [
  { label: 'Main Line Plaza', name: 'Dulles Toll Road main-line plaza', nodes: [[-77.238944, 38.934168, 100], [-77.238749, 38.93494, 278]], radiusM: 30, kind: 'main' },
  ramp('Sully Road', [[-77.420064, 38.961766, 104], [-77.424945, 38.964064, 324], [-77.433006, 38.968805, 329]]),
  ramp('Centreville Road', [[-77.402872, 38.9557, 110], [-77.402256, 38.956748, 302]]),
  ramp('Herndon-Monroe Park & Ride', [[-77.38198, 38.952043, 77]]),
  ramp('Fairfax County Parkway', [[-77.372676, 38.952595, 75], [-77.370586, 38.953859, 272]]),
  ramp('Reston Parkway', [[-77.353309, 38.951165, 102], [-77.353751, 38.952265, 286]]),
  ramp('Wiehle Avenue', [[-77.335696, 38.945699, 105], [-77.335192, 38.946659, 295]]),
  ramp('Hunter Mill Road', [[-77.31043, 38.947456, 78], [-77.310312, 38.948563, 264]]),
  ramp('Route 7', [[-77.247502, 38.932187, 117]]),
  ramp('Spring Hill Road', [[-77.234191, 38.933256, 111], [-77.231286, 38.933186, 83], [-77.235831, 38.934629, 280], [-77.231619, 38.934599, 271]]),
];

/** Pure: check the rates page still shows the 2023 table image. */
export function checkPage(html) {
  if (!/2023 Rate Table for the Dulles Toll Road/.test(html)) throw new Error('Dulles Toll Road: the page no longer names the 2023 rate table: re-transcribe');
  if (!html.includes('DTR%20Rates%202_0.jpg')) throw new Error('Dulles Toll Road: rate image changed: re-transcribe');
}

function build(ctx) {
  checkPage(ctx.text(PAGE));
  const sources = [
    { title: 'Dulles Toll Road: 2023 rate table (E-ZPass and Pay-By-Plate)', url: PAGE },
    { title: 'MWAA, Dulles Corridor financial update, December 4, 2026: next toll increase planned for 2028', url: DCAC },
  ];
  const points = plazaPoints('dtr', SITES);
  const cols = (rows) => ({ ezpass: [...rows.map((r) => r[0]), rows[4][0]], plate: [...rows.map((r) => r[1]), rows[4][1]] });
  const byPlaza = Object.fromEntries(SITES.map((s) => [s.label, cols(s.kind === 'main' ? TABLE.main : TABLE.ramp)]));
  return [
    {
      id: 'dulles-toll-road',
      name: 'Dulles Toll Road (VA 267)',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [279],
      kind: 'point',
      status: 'verified',
      roads: ['Dulles Toll Road', 'VA 267'],
      vehicleClass: { scheme: 'axles', note: '2, 3, 4, 5, 6 or more axles' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass' },
        plate: { key: 'plate', label: 'Pay-By-Plate' },
        cash: { key: 'plate', label: 'No cash: Pay-By-Plate' },
      },
      accepts: ['e-zpass'],
      points: points.map((p) => p.point),
      notes: [
        'Main-line plaza both directions; each ramp booth only for the vehicles using that ramp.',
        'The ramp toll at Route 28 is charged here for Dulles Greenway traffic too (the Greenway collects it on the DTR\'s behalf).',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2023', from: '2023-01-01T00:00:00-05:00', to: null, sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'dulles-toll-road',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [279],
  sources: [PAGE, IMAGE],
  volatile: [PAGE],
  versions: () => ['2023'],
  classes: CLASSES,
  build,
  fixtures: [
    // dullestollroad.com 2023 rate table (image, read 2026-12-15)
    { facility: 'dulles-toll-road', entry: 'dtr-main-line-plaza-1', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 1050, source: '5-axle, Main Line Plaza, E-ZPass $10.50' },
    { facility: 'dulles-toll-road', entry: 'dtr-main-line-plaza-2', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 1210, source: '5-axle, Main Line Plaza, Pay-By-Plate $12.10' },
    { facility: 'dulles-toll-road', entry: 'dtr-wiehle-avenue-1', exit: '*', axles: 7, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 550, source: '6 or more axles, Ramps, E-ZPass $5.50' },
  ],
};
