// Mackinac Bridge Authority: Mackinac Bridge (I-75, Mackinaw City – St. Ignace, FHWA 104) (T2-F).
//
// Source (official): mackinacbridge.org "Toll Schedule", parsed on every refresh (read 2026-12-15): "Passenger Vehicle –
// $2.00 per axle or $4.00 per car" and "All Others – $5.00 per axle: Vehicles not meeting passenger vehicle
// characteristics including but not limited to tractor trailers, buses, motor homes …" (5 axles $25.00). "All vehicles
// will be classified by the lead vehicle": a tractor-trailer pays $5.00 for each of its axles. Payment: cash, card (a 2.3%
// card fee, not modelled), Apple Pay / Google Pay, or a MacPass prepaid account (no commercial discount is published:
// the same rate). The page carries no date: the version starts on the day it was first read (2026-12-15).
// Direction: the plaza at the St. Ignace end charges each crossing, northbound and southbound (MacPass FAQ: the passenger
// commuter discount is "$4 for the first trip and $0 for the return trip", i.e. both trips are tolled).
// Positions: OSM toll booths of the St. Ignace plaza on I-75 (read 2026-12-15), one per direction.
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Mackinac Bridge Authority';
const PAGE = 'https://www.mackinacbridge.org/fares-traffic/fare-schedule/';
const FAQ = 'https://www.mackinacbridge.org/macpass-frequently-asked-questions/';
const FROM = '2026-12-15T00:00:00-05:00';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const SITES = [
  { label: 'St. Ignace plaza southbound', name: 'Mackinac Bridge toll plaza (southbound)', nodes: [[-84.72381, 45.848294, 172]], radiusM: 60 },
  { label: 'St. Ignace plaza northbound', name: 'Mackinac Bridge toll plaza (northbound)', nodes: [[-84.723501, 45.848317, 351]], radiusM: 60 },
];

/** Pure: the toll schedule page → cents per axle for "All Others" (tractor trailers). */
export function parsePage(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  const m = t.match(/All Others\s*[–-]\s*(\$[\d.]+) per axle Vehicles not meeting passenger vehicle characteristics including but not limited to tractor trailers/);
  if (!m) throw new Error('Mackinac: "All Others – $x per axle … tractor trailers" not found');
  return money(m[1]);
}

function build(ctx) {
  const perAxle = parsePage(ctx.text(PAGE));
  const cents = [2, 3, 4, 5, 6, 7].map((n) => n * perAxle);
  const sources = [
    { title: 'Mackinac Bridge Authority: toll schedule', url: PAGE },
    { title: 'Mackinac Bridge Authority: MacPass frequently asked questions (both directions tolled)', url: FAQ },
  ];
  const points = plazaPoints('mackinac', SITES);
  const byPlaza = Object.fromEntries(SITES.map((s) => [s.label, { cash: cents }]));
  return [
    {
      id: 'mackinac-bridge',
      name: 'Mackinac Bridge (I-75)',
      operator: OPERATOR,
      states: ['MI'],
      fhwaIds: [104],
      kind: 'point',
      status: 'verified',
      roads: ['Mackinac Bridge', 'I 75', 'I-75'],
      vehicleClass: { scheme: 'axles', note: 'All others (tractor trailers, buses, motor homes): per axle' },
      payments: {
        ezpass: { key: 'cash', label: 'MacPass or cash (same commercial rate)' },
        plate: { key: 'cash', label: 'Cash or card at the booth' },
        cash: { key: 'cash', label: 'Cash or card at the booth' },
      },
      accepts: ['macpass'],
      points: points.map((p) => p.point),
      notes: [
        'Both directions, at the toll plaza at the St. Ignace (north) end.',
        'Commercial vehicles pay per axle; card payments add a 2.3% fee (not modelled). Loads over 80,000 lb need an escort or an MBA heavy truck permit.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM.slice(0, 10), from: FROM, to: null, sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'mackinac',
  operator: OPERATOR,
  region: 'midwest',
  fhwaIds: [104],
  sources: [PAGE, FAQ],
  versions: () => [FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // mackinacbridge.org toll schedule, read 2026-12-15: "All Others – $5.00 per axle … tractor trailers"
    { facility: 'mackinac-bridge', entry: 'mackinac-st-ignace-plaza-northbound-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T10:00:00-05:00', cents: 2500, source: '5 axles × $5.00' },
    { facility: 'mackinac-bridge', entry: 'mackinac-st-ignace-plaza-southbound-1', exit: '*', axles: 3, pay: 'cash', at: '2026-12-15T10:00:00-05:00', cents: 1500, source: '3 axles × $5.00' },
  ],
};
