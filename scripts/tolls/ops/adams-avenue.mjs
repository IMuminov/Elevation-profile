// Adams Avenue Parkway (Washington Terrace / South Weber, Utah, FHWA 268) (T2-F3).
//
// Source (official, parsed on every refresh, read 2026-12-16): aaptoll.com "REGULAR VEHICLE $2.00 Per crossing for two-axle
// vehicle +$1.00 per additional axle". The page has no truck row: 5 axles = $2.00 + 3 × $1.00 = $5.00 by the rule it states.
// No effective date: the version starts on the read day. Direction: "per crossing", both directions (one booth, OSM node
// 298595202 "Adams Avenue Parkway", payment:cash=yes; the operator names ExpressCard or bar-coded decal at the booth).
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);
const OPERATOR = 'Adams Avenue Parkway';
const PAGE = 'https://aaptoll.com/';
const FROM = '2026-12-16T00:00:00-07:00';
const NAME = 'Adams Avenue Parkway';

/** Pure: aaptoll.com → cents for 2..7 axles (base + per additional axle). */
export function parseAdams(html) {
  const t = pageText(html).replace(/[|\s]+/g, ' ');
  const m = t.match(/REGULAR VEHICLE \$([\d.]+) Per crossing for two-axle vehicle \+\$([\d.]+) per additional axle/i);
  if (!m) throw new Error('Adams Avenue Parkway: pricing text changed');
  const [b, a] = [money(m[1]), money(m[2])];
  return [0, 1, 2, 3, 4, 5].map((k) => b + k * a);
}

function build(ctx) {
  const rates = parseAdams(ctx.text(PAGE));
  const points = plazaPoints('adams-avenue-parkway', [{ label: 'Plaza', name: NAME, nodes: [[-111.972441, 41.155791, 314]], radiusM: 40, both: true }]);
  const sources = [{ title: 'Adams Avenue Parkway: pricing (aaptoll.com)', url: PAGE }];
  return [
    {
      id: 'adams-avenue-parkway',
      name: NAME,
      operator: OPERATOR,
      states: ['UT'],
      fhwaIds: [268],
      kind: 'point',
      status: 'verified',
      roads: [NAME],
      vehicleClass: { scheme: 'axles', note: 'two axles plus one charge per additional axle' },
      payments: {
        ezpass: { key: 'cash', label: 'ExpressCard or decal (same toll)' },
        plate: { key: 'cash', label: 'Booth' },
        cash: { key: 'cash', label: 'Booth' },
      },
      accepts: [],
      points: points.map((p) => p.point),
      notes: ['The operator publishes $2.00 for two axles plus $1.00 per additional axle (no truck row): 5 axles = $5.00 by that rule.', 'Charged per crossing, both directions.'],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM.slice(0, 10), from: FROM, to: null, sources, rates: pointRates(points, { Plaza: { cash: rates } }) }],
    },
  ];
}

export default {
  id: 'adams-avenue',
  operator: OPERATOR,
  region: 'west',
  fhwaIds: [268],
  sources: [PAGE],
  versions: () => [FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // aaptoll.com, read 2026-12-16
    { facility: 'adams-avenue-parkway', entry: 'adams-avenue-parkway-plaza-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-16T10:00:00-07:00', cents: 500, source: '$2.00 + 3 × $1.00 per additional axle' },
    { facility: 'adams-avenue-parkway', entry: 'adams-avenue-parkway-plaza-2', exit: '*', axles: 2, pay: 'cash', at: '2026-12-16T10:00:00-07:00', cents: 200, source: '$2.00 per crossing for a two-axle vehicle' },
  ],
};
