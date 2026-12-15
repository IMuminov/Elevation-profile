// Port of Cascade Locks: Bridge of the Gods (Cascade Locks OR – Stevenson WA, FHWA 207) (T2-F).
//
// Source (official): portofcascadelocks.gov "Bridge of the Gods", parsed on every refresh (read 2026-12-15): "Vehicle
// Class | Cash/Card | BreezeBy", Class 2 "2-axle Trucks (RVs, commercial trucks, buses)" … Class 8 (5 axles: "Class 5 |
// 5-axle Trucks | $20.00 | $15.25"); bridge limits "Max Weight 80,000 lb", clearance "H : 14 ft 6 in / W : 17 ft 6 in"
// (a legal 5-axle truck may cross). The page carries no date; the Port's notice "Bridge of the Gods Tolls Changing July
// 1st, 2022" (cash $3.00 "per crossing", "$1/axle" more for other vehicles) is the last change, so the version starts
// 2022-07-01. A changed page fails the fixtures.
// Direction: one toll booth at the Oregon end charges every crossing, both directions ("$3.00/crossing").
// Payment: BreezeBy (the Port of Hood River / Port of Cascade Locks tag) or cash / card at the booth; other transponders
// are not read (cash rate).
// Position: the bridge's midspan (OSM way 546246818 "Bridge of the Gods", read 2026-12-15), both directions.
// The other Columbia Gorge toll bridge, Hood River–White Salmon (FHWA 284), limits a Type 3S2 to 32 tons (64,000 lb): it is
// trucks-prohibited in docs/tolls-tiers.json.
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Port of Cascade Locks';
const PAGE = 'https://www.portofcascadelocks.gov/bridge-of-the-gods';
const NOTICE = 'https://www.portofcascadelocks.gov/june-10-2022-bridge-of-the-gods-tolls-changing-july-1st-2022';
const FROM = '2022-07-01T00:00:00-07:00';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const SITES = [{ label: 'Bridge', name: 'Bridge of the Gods', nodes: [[-121.900794, 45.66229, 284]], radiusM: 60, both: true }];

/** Pure: the Port's page → { cash, breezeby: cents[6] for axles 2..7 }; checks the weight limit. */
export function parsePage(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  if (!/Max Weight \| 80,000 lb/.test(t)) throw new Error('Bridge of the Gods: weight limit changed (was 80,000 lb)');
  const out = { cash: [], breezeby: [] };
  for (let n = 2; n <= 7; n += 1) {
    const m = t.match(new RegExp(`\\| Class ${n} \\| ${n}-axle Trucks[^|]*\\| \\$([\\d.]+) \\| \\$([\\d.]+)`));
    if (!m) throw new Error(`Bridge of the Gods: no Class ${n} row`);
    out.cash.push(money(m[1]));
    out.breezeby.push(money(m[2]));
  }
  return out;
}

function build(ctx) {
  const rates = parsePage(ctx.text(PAGE));
  const sources = [
    { title: 'Port of Cascade Locks: Bridge of the Gods toll rates and limits', url: PAGE },
    { title: 'Bridge of the Gods tolls changing July 1st, 2022 (Port of Cascade Locks)', url: NOTICE },
  ];
  const points = plazaPoints('bridge-of-the-gods', SITES);
  return [
    {
      id: 'bridge-of-the-gods',
      name: 'Bridge of the Gods (Cascade Locks)',
      operator: OPERATOR,
      states: ['OR', 'WA'],
      fhwaIds: [207],
      kind: 'point',
      status: 'verified',
      roads: ['Bridge of the Gods'],
      vehicleClass: { scheme: 'axles', note: 'Class 2 (2-axle trucks) to Class 8 by axle count' },
      payments: {
        ezpass: { key: 'breezeby', label: 'BreezeBy' },
        plate: { key: 'cash', label: 'Cash or card' },
        cash: { key: 'cash', label: 'Cash or card' },
      },
      accepts: ['breezeby'],
      restrictions: { maxWeightLb: 80000, maxHeightIn: 174 },
      points: points.map((p) => p.point),
      notes: [
        'Both directions, at the booth on the Oregon end. Max weight 80,000 lb, clearance 14 ft 6 in high and 17 ft 6 in wide; speed 15 mph.',
        'Only BreezeBy is read: other transponders pay cash or card.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM.slice(0, 10), from: FROM, to: null, sources, rates: pointRates(points, { Bridge: rates }) }],
    },
  ];
}

export default {
  id: 'bridge-of-the-gods',
  operator: OPERATOR,
  region: 'west',
  fhwaIds: [207],
  sources: [PAGE, NOTICE],
  versions: () => [FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // portofcascadelocks.gov "Bridge of the Gods", read 2026-12-15
    { facility: 'bridge-of-the-gods', entry: 'bridge-of-the-gods-bridge-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T10:00:00-08:00', cents: 2000, source: 'Class 5, 5-axle Trucks, Cash/Card $20.00' },
    { facility: 'bridge-of-the-gods', entry: 'bridge-of-the-gods-bridge-2', exit: '*', axles: 5, pay: 'breezeby', at: '2026-12-15T10:00:00-08:00', cents: 1525, source: 'Class 5, 5-axle Trucks, BreezeBy $15.25' },
    { facility: 'bridge-of-the-gods', entry: 'bridge-of-the-gods-bridge-1', exit: '*', axles: 7, pay: 'cash', at: '2026-12-15T10:00:00-08:00', cents: 2800, source: 'Class 7, 7-axle Trucks, Cash/Card $28.00' },
  ],
};
