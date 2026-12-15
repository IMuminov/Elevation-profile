// Dulles Greenway (VA 267, TRIP II / Atlas Arteria) (T2-E): FHWA 280.
//
// Source (official): the Greenway's own toll calculator (dullesgreenway.com/toll-calculator/) reads
// resources/assets/json/tolls-2025-08-01.json: per exit, `<congested|notcongested>-<ez|cc>-<n>axle` for 2…6 axles, the
// toll from the west end (Leesburg) to that exit. Exits 1–2 (Leesburg Bypass, Battlefield Pkwy) are "NO TOLL", exit 3
// (Shreve Mill) one flat toll, exits 4–6 one toll and exits 7–9 and the Mainline Plaza the full toll (5 axles $17.50
// rush hour, $15.75 otherwise). E-ZPass and credit card ("ez", "cc") are the same. Rush hour (calculator): "6:30am -
// 9:00am EASTBOUND 4:00pm - 6:30pm WESTBOUND", applied here on weekdays. The build reads the calculator page for the
// JSON's name and fails when it changes (new rates).
// Positions (OSM): the Mainline Plaza ("Dulles Greenway - Main Plaza - East/West", both directions, full toll) and the
// ramp toll booths mapped at Old Ox Road (exit 8) and Loudoun County Parkway (exit 7), both full-toll exits: the
// eastbound off-ramps (morning rush) and westbound on-ramps (evening rush). Ramp booths at exits 3–6 are not mapped, so
// trips that leave or join there are not charged (handoff note).
// The DTR ramp toll the Greenway collects for MWAA ("Additional $2.00 … for the Dulles Toll Road") is charged by the
// dulles-toll-road adapter at its Sully Road booths.
import { axleMap } from '../classes.mjs';
import { plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'TRIP II (Dulles Greenway)';
const CALC = 'https://www.dullesgreenway.com/toll-calculator/';
const JSON_FILE = 'tolls-2025-08-01.json';
const DATA = `https://www.dullesgreenway.com/wp-content/themes/dulles-greenway/resources/assets/json/${JSON_FILE}`;
const FROM = '2025-08-01T00:00:00-04:00';
const ZONE = 'America/New_York';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7] }]) };
axleMap(CLASSES);

/** dir 'east' (morning rush) or 'west' (evening rush); exit = the calculator's exit whose toll the booth charges. */
export const SITES = [
  { label: 'Mainline Plaza', name: 'Dulles Greenway Mainline Plaza', exit: 'exit-10', radiusM: 30, nodes: [[-77.443601, 38.975437, 115]], dir: 'east' },
  { label: 'Mainline Plaza West', name: 'Dulles Greenway Mainline Plaza', exit: 'exit-10', radiusM: 30, nodes: [[-77.44341, 38.975733, 295]], dir: 'west' },
  { label: 'Old Ox Road off', name: 'Old Ox Road (exit 8) eastbound off-ramp', exit: 'exit-8', radiusM: 12, nodes: [[-77.462945, 38.991415, 164]], dir: 'east' },
  { label: 'Old Ox Road on', name: 'Old Ox Road (exit 8) westbound on-ramps', exit: 'exit-8', radiusM: 12, nodes: [[-77.458827, 38.992349, 285], [-77.454688, 38.987194, 222]], dir: 'west' },
  { label: 'Loudoun County Parkway off', name: 'Loudoun County Parkway (exit 7) eastbound off-ramp', exit: 'exit-7', radiusM: 12, nodes: [[-77.480764, 38.997814, 164]], dir: 'east' },
  { label: 'Loudoun County Parkway on', name: 'Loudoun County Parkway (exit 7) westbound on-ramp', exit: 'exit-7', radiusM: 12, nodes: [[-77.479222, 38.999148, 287]], dir: 'west' },
];

const STEPS = [
  { key: 'am', label: 'Rush hour (weekdays 6:30–9:00, eastbound)', weekdays: [['06:30', '09:00']] },
  { key: 'pm', label: 'Rush hour (weekdays 16:00–18:30, westbound)', weekdays: [['16:00', '18:30']] },
];

/** Pure: the calculator JSON → { exit: { congested: cents[6], off: cents[6] } } (axles 2..7; 7 = 6+). */
export function parseTolls(json) {
  const tolls = /** @type {Record<string, Record<string, unknown>>} */ (json?.tolls ?? {});
  /** @type {Record<string, {congested: number[], off: number[]}>} */
  const out = {};
  for (const [exit, row] of Object.entries(tolls)) {
    const get = (/** @type {string} */ c, /** @type {number} */ n) => {
      const ez = row[`${c}-ez-${n}axle`];
      const cc = row[`${c}-cc-${n}axle`];
      if (ez === 'NO TOLL') return 0;
      if (typeof ez !== 'number' || ez !== cc) throw new Error(`Dulles Greenway: ${exit} ${c} ${n}-axle: ${ez} / ${cc}`);
      return Math.round(ez * 100);
    };
    const col = (/** @type {string} */ c) => { const v = [2, 3, 4, 5, 6].map((n) => get(c, n)); return [...v, v[4]]; };
    out[exit] = { congested: col('congested'), off: col('notcongested') };
  }
  for (const e of ['exit-7', 'exit-8', 'exit-10']) if (!out[e] || out[e].off[3] <= 0) throw new Error(`Dulles Greenway: ${e} missing`);
  return out;
}

function build(ctx) {
  if (!ctx.text(CALC).includes(JSON_FILE)) throw new Error(`Dulles Greenway: the calculator no longer reads ${JSON_FILE}: new rates`);
  const tolls = parseTolls(JSON.parse(ctx.text(DATA)));
  const sources = [
    { title: 'Dulles Greenway toll calculator (rates from August 1, 2025; rush-hour times)', url: CALC },
    { title: `Dulles Greenway calculator data (${JSON_FILE})`, url: DATA },
  ];
  const points = plazaPoints('dg', SITES);
  const byPlaza = Object.fromEntries(SITES.map((s) => {
    const t = tolls[s.exit];
    return [s.label, s.dir === 'east' ? { am: t.congested, pm: t.off, off: t.off } : { am: t.off, pm: t.congested, off: t.off }];
  }));
  const rule = (/** @type {string} */ label) => ({ key: 'off', label, issuers: [{ agencies: ['*'], key: 'off', label, zone: ZONE, steps: STEPS }] });
  return [
    {
      id: 'dulles-greenway',
      name: 'Dulles Greenway (VA 267)',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [280],
      kind: 'point',
      status: 'verified',
      roads: ['Dulles Greenway', 'VA 267'],
      vehicleClass: { scheme: 'axles', note: '2, 3, 4, 5, 6 or more axles' },
      payments: { ezpass: rule('E-ZPass'), plate: rule('Credit card / pay online (same rate; invoice fees not modelled)'), cash: rule('Credit card (same rate)') },
      accepts: ['e-zpass'],
      points: points.map((p) => p.point),
      notes: [
        'Mainline Plaza both directions; ramp booths at Loudoun County Parkway and Old Ox Road charge the full toll for eastbound exits and westbound entries.',
        'Rush-hour rate on weekdays 6:30–9:00 eastbound and 16:00–18:30 westbound.',
        'Ramp tolls at exits 3–6 (Shreve Mill to Ryan Road) are not mapped and not charged.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2025-08', from: FROM, to: null, sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'dulles-greenway',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [280],
  sources: [CALC, DATA],
  volatile: [CALC],
  versions: () => ['2025-08'],
  classes: CLASSES,
  build,
  fixtures: [
    // tolls-2025-08-01.json, exit-10 (Mainline Plaza), 5 axles: congested $17.50, notcongested $15.75
    { facility: 'dulles-greenway', entry: 'dg-mainline-plaza-1', exit: '*', axles: 5, pay: 'am', at: '2026-12-15T07:30:00-05:00', cents: 1750, source: 'exit-10 congested-ez-5axle 17.5 (eastbound rush)' },
    { facility: 'dulles-greenway', entry: 'dg-mainline-plaza-west-1', exit: '*', axles: 5, pay: 'am', at: '2026-12-15T07:30:00-05:00', cents: 1575, source: 'exit-10 notcongested-ez-5axle 15.75 (westbound, morning)' },
    { facility: 'dulles-greenway', entry: 'dg-old-ox-road-on-1', exit: '*', axles: 2, pay: 'pm', at: '2026-12-15T17:00:00-05:00', cents: 580, source: 'exit-8 congested-cc-2axle 5.8 (westbound, evening rush)' },
  ],
};
