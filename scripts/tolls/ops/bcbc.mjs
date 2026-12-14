// Burlington County Bridge Commission: Tacony-Palmyra (FHWA 134, NJ 73 / PA 73) and Burlington-Bristol (135, NJ 413 /
// PA 413) bridges.
//
// Sources (official, read 2026-12-14): the Commission's "Toll Rates / E-ZPass" page, parsed on every refresh:
//  - "Tolls … are collected in New Jersey for Pennsylvania-bound traffic. No tolls are collected for traffic traveling
//    across the bridge into New Jersey.";
//  - trucks: Two Axle Truck (Class 5) $12.00, Three (6) $18.00, Four (7) $24.00, Five Axle Truck (Class 8) $30.00,
//    Six Axle Truck $36.00, "Additional Axles being pulled by Class 5,6,7,8" (Class 9) $6.00; cash and E-ZPass alike.
//    7 axles = the six-axle toll + one additional axle ($42.00);
//  - payment: cash, credit card and E-ZPass (any issuer). A missed E-ZPass lane is billed by mail (not priced).
// The page prints no effective date: the version starts on the day it was first read. The Commission publishes no
// weight limit for either bridge and the schedule prices five- and six-axle trucks, so trucks are priced.
import { axleMap } from '../classes.mjs';
import { bridgeFacility, htmlText, money } from './delaware-bridges.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Burlington County Bridge Commission',
  page: 'https://www.bcbridges.org/toll-rates-e-zpass/',
  versions: [{ id: '2026', from: '2026-12-14T00:00:00-05:00', to: null }],
};

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n], note: n === 7 ? 'six-axle truck plus one additional axle' : undefined })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

const WORDS = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six' };
/**
 * Pure: the toll page → { cash: cents[6], ezpass: cents[6] } for axles 2..7. Rows read
 * "Five Axle Truck Class 8 $30.00 $30.00" (cash, then E-ZPass). Throws when a row is missing.
 */
export function parseTrucks(html) {
  const t = htmlText(html);
  const rows = {};
  for (const n of [2, 3, 4, 5, 6]) {
    const m = t.match(new RegExp(`${WORDS[n]} Axle Truck (?:Class \\d )?\\$([\\d.]+) \\$([\\d.]+)`));
    if (!m) throw new Error(`BCBC toll page: no ${n}-axle truck row`);
    rows[n] = [money(m[1]), money(m[2])];
  }
  const x = t.match(/Additional Axles being pulled by Class 5,6,7,8 (?:Class 9 )?\$([\d.]+) \$([\d.]+)/);
  if (!x) throw new Error('BCBC toll page: no additional-axle row for trucks');
  const col = (i) => AXLES.map((a) => (a <= 6 ? rows[a][i] : rows[6][i] + money(x[i + 1])));
  return { cash: col(0), ezpass: col(1) };
}

/** id, FHWA row, name, roads, [lng, lat, bearing] of the bridge way midpoint (OSM), heading toward Pennsylvania */
const BRIDGES = [
  ['bcbc-tacony-palmyra', 134, 'Tacony-Palmyra Bridge', ['Tacony-Palmyra Bridge', 'NJ 73', 'NJ-73', 'PA 73', 'PA-73'], [-75.042032, 40.010774, 330]],
  ['bcbc-burlington-bristol', 135, 'Burlington-Bristol Bridge', ['Burlington-Bristol Bridge', 'NJ 413', 'NJ-413', 'PA 413', 'PA-413'], [-74.86937, 40.081066, 343]],
];

function build(ctx) {
  const { cash, ezpass } = parseTrucks(ctx.text(SRC.page));
  const sources = [{ title: 'Burlington County Bridge Commission: toll rates / E-ZPass', url: SRC.page }];
  const op = {
    operator: SRC.operator,
    vehicleClass: { scheme: 'axles', note: 'Trucks by axle count (classes 5–8, six axles, class 9 per additional axle); cash and E-ZPass pay the same' },
    payments: {
      ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
      plate: { key: 'cash', label: 'Cash (no plate billing; same truck rate)' },
      cash: { key: 'cash', label: 'Cash or credit card' },
    },
    accepts: ['e-zpass'],
    notes: [
      'Tolls are collected in New Jersey for Pennsylvania-bound traffic only; the crossing into New Jersey is free.',
      'The toll page prints no effective date; the schedule is dated from the day it was first read (2026-12-14).',
      'Position: midpoint of the bridge (OpenStreetMap), not the toll plaza itself.',
    ],
    sources,
    versions: SRC.versions.map((v) => ({ ...v, rates: { cash, ezpass } })),
  };
  return BRIDGES.map(([id, fhwa, name, roads, [lng, lat, bearing]]) =>
    bridgeFacility(ctx, op, { id, fhwa, name, roads, states: ['NJ', 'PA'], at: [lng, lat], bearing, dir: 'pa', label: 'to Pennsylvania' }),
  );
}

export default {
  id: 'bcbc',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: BRIDGES.map((b) => b[1]),
  sources: [SRC.page],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // BCBC "Toll Rates / E-ZPass", read 2026-12-14
    { facility: 'bcbc-tacony-palmyra', entry: 'bcbc-tacony-palmyra-pa', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 3000, source: 'Five Axle Truck (Class 8), E-ZPass: $30.00' },
    { facility: 'bcbc-burlington-bristol', entry: 'bcbc-burlington-bristol-pa', exit: '*', axles: 6, pay: 'cash', at: '2026-12-14T10:00:00-05:00', cents: 3600, source: 'Six Axle Truck, cash: $36.00' },
  ],
};
