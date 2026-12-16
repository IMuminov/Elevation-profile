// Northwest Parkway (Broomfield, Colorado, FHWA 25) (T2-F5).
//
// Source (official, parsed on every refresh, read 2026-12-16): nwpky.com/driver-information/ "Toll Rates": "Effective May 1st,
// 2026", rows Mainline and "Ramps US287 & Sheridan" for 6 am – 9 pm and 9 pm – 6 am, columns "Base Charge (2 axles)" and
// "Additional Axle"; "No Pending Toll Rate Changes in the near future". The owner's summary (T2-F5) reads the same page: 5 axles
// = base + 3 × additional axle (mainline day $30.00, night $14.00; ramps day $15.15, night $7.65).
// Fees: "Processing Fee: N/A (ExpressToll) | $1.35 / transaction" for customers without an ExpressToll transponder (all trips since
// 2026-02-02): plate = tag + $1.35 per charge point. The $0.90 mailing fee (waived when e-mailed) and late fees are not tolls.
// Time bands: the page gives no day split, so 9 pm – 6 am applies every day.
// Payment: ExpressToll (the page: "both the Northwest Parkway and E-470 accept the ExpressToll pass"); other tags are billed
// by plate. All-electronic, no cash.
// Positions (OSM toll gantries operated for the Parkway, read 2026-12-16): mainline WB 2646588248 / EB 2646588252 on the
// service-road carriageways at the service center; ramp gantries Dillon Road / US 287 off-ramp EB (176060264) and on-ramp WB
// (526599736), Sheridan Blvd EB on-ramp (1973328286) and WB off-ramp (1973328302). Bearings from the ways they sit on.
import { axleMap } from '../classes.mjs';
import { dateOf, money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Northwest Parkway LLC';
const PAGE = 'https://nwpky.com/driver-information/';
const ZONE = 'America/Denver';
const NIGHT = [['21:00', '24:00'], ['00:00', '06:00']];

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

/** [lng, lat, bearing of the charged direction] */
const SITES = [
  { label: 'Mainline', name: 'Northwest Parkway mainline', nodes: [[-105.041129, 39.980276, 254], [-105.040853, 39.980121, 75]], radiusM: 40 },
  { label: 'Ramps', name: 'Dillon Road / US 287 ramp', nodes: [[-105.097049, 39.95796, 87], [-105.095168, 39.958926, 262]], radiusM: 30 },
  { label: 'Ramps', name: 'Sheridan Boulevard ramp', nodes: [[-105.015799, 39.983442, 74], [-105.014788, 39.984944, 274]], radiusM: 30 },
];

/** Pure: the page → { from: 'YYYY-MM-DD', fee: cents, rows: { Mainline|Ramps: { day: [base, add], night: [base, add] } } }. */
export function parsePage(html) {
  const t = pageText(html).replace(/[|\s]+/g, ' ');
  const eff = t.match(/Effective ([A-Z][a-z]+) (\d{1,2})(?:st|nd|rd|th)?, (\d{4})/);
  if (!eff) throw new Error('Northwest Parkway: no "Effective" date');
  const from = dateOf(`${eff[1]} ${eff[2]}, ${eff[3]}`);
  if (/Pending Toll Rates\. (?!No Pending)/.test(t)) throw new Error('Northwest Parkway: a pending rate change is announced');
  const rows = {};
  for (const [name, pat] of [['Mainline', 'Mainline'], ['Ramps', 'Ramps US287 & Sheridan']]) {
    rows[name] = {};
    for (const [band, label] of [['day', '6 am – 9 pm'], ['night', '9 pm – 6 am']]) {
      const m = t.match(new RegExp(`${pat} ${label} \\$([\\d.]+) \\$([\\d.]+)`));
      if (!m) throw new Error(`Northwest Parkway: no ${name} ${label} row`);
      rows[name][band] = [money(m[1]), money(m[2])];
    }
  }
  const fee = t.match(/Processing Fee N\/A \$([\d.]+)\/ transaction/);
  if (!fee) throw new Error('Northwest Parkway: no processing fee');
  return { from, fee: money(fee[1]), rows };
}

const axles = ([base, add]) => [0, 1, 2, 3, 4, 5].map((k) => base + k * add);

function build(ctx) {
  const { from, fee, rows } = parsePage(ctx.text(PAGE));
  const FROM = `${from}T00:00:00-06:00`;
  const sources = [{ title: 'Northwest Parkway: driver information, toll rates and fees', url: PAGE }];
  const points = plazaPoints('nwp', SITES);
  const byPlaza = {};
  for (const [plaza, r] of Object.entries(rows)) {
    const day = axles(r.day);
    const night = axles(r.night);
    byPlaza[plaza] = { et: day, 'et-night': night, plate: day.map((c) => c + fee), 'plate-night': night.map((c) => c + fee) };
  }
  const col = (key, label) => ({
    key,
    label,
    issuers: [{ agencies: ['*'], key, label, zone: ZONE, steps: [{ key: `${key}-night`, label: `${label}, 9 p.m.–6 a.m.`, weekdays: NIGHT, weekends: NIGHT }] }],
  });
  return [
    {
      id: 'northwest-parkway',
      name: 'Northwest Parkway',
      operator: OPERATOR,
      states: ['CO'],
      fhwaIds: [25],
      kind: 'point',
      status: 'verified',
      roads: ['Northwest Parkway', 'Northwest Pkwy'],
      vehicleClass: { scheme: 'axles', note: 'base charge for 2 axles plus each additional axle' },
      payments: {
        ezpass: col('et', 'ExpressToll'),
        plate: col('plate', `GO-PASS bill (+ $${(fee / 100).toFixed(2)} processing fee per toll)`),
        cash: col('plate', 'No cash: GO-PASS bill'),
      },
      accepts: ['expresstoll'],
      points: points.map((p) => p.point),
      notes: ['All-electronic. Mainline both directions; the Dillon Road / US 287 and Sheridan Boulevard ramps charge only vehicles using that ramp.', '6 a.m.–9 p.m. and 9 p.m.–6 a.m. rates; the page names no weekday split. The $0.90 mailing fee is not added.'],
      sources,
      verified: ctx.today,
      versions: [{ id: from, from: FROM, to: null, pricing: 'time-of-day', sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'northwest-parkway',
  operator: OPERATOR,
  region: 'plains',
  fhwaIds: [25],
  sources: [PAGE],
  versions: () => ['2026-05-01'],
  classes: CLASSES,
  build,
  fixtures: [
    // nwpky.com/driver-information, read 2026-12-16
    { facility: 'northwest-parkway', entry: 'nwp-mainline-1', exit: '*', axles: 5, pay: 'et', at: '2026-12-16T10:00:00-07:00', cents: 3000, source: 'Mainline 6 am–9 pm: $7.50 + 3 × $7.50' },
    { facility: 'northwest-parkway', entry: 'nwp-mainline-1', exit: '*', axles: 5, pay: 'et-night', at: '2026-12-16T23:00:00-07:00', cents: 1400, source: 'Mainline 9 pm–6 am: $3.50 + 3 × $3.50' },
    { facility: 'northwest-parkway', entry: 'nwp-ramps-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-16T10:00:00-07:00', cents: 1650, source: 'Ramps 6 am–9 pm: $3.00 + 3 × $4.05 = $15.15, + $1.35 processing fee' },
  ],
};
