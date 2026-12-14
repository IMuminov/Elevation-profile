// Delaware River Port Authority: Ben Franklin (FHWA 130), Walt Whitman (131), Betsy Ross (141) and Commodore Barry
// (142) bridges between New Jersey and Pennsylvania.
//
// Sources (official, read 2026-12-14):
//  - toll schedule page ("Effective 9/1/24"), parsed on every refresh: "Trucks & Motorhomes 7,001 lbs. & Over GVWR
//    $18.00, Each additional axle +$9.00". Read as $18.00 for two axles plus $9.00 per axle beyond two, i.e. $9.00 per
//    axle ($45.00 for 5 axles): the 2011 schedule was $7.50 per axle and the 2024 change raised every class by 20 %
//    (DRPA release of 2024: "rounded up to the nearest $0.25");
//  - "Tolls are paid by vehicles traveling westbound from New Jersey to Pennsylvania";
//  - payment: cash and E-ZPass at the same truck rate (no E-ZPass discount for trucks), so every column is one rate;
//  - Overweight Truck Permit: authorization only for loads over 80,000 lb, so a 5-axle 80,000 lb truck is priced.
//    The Commodore Barry has a wide-load restriction until 2027-07-31 (oversize/overweight only): a note.
//  - DRPA's 2027 budget (news, December 2026): "no toll or fare increases".
import { axleMap } from '../classes.mjs';
import { bridgeFacility, htmlText, money } from './delaware-bridges.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Delaware River Port Authority',
  page: 'https://www.drpa.org/travel/toll-schedule.html',
  release: 'https://www.drpa.org/news/news.asp?param=2&num=9660',
  permit: 'https://www.drpa.org/travel/truck-permit.html',
  barry: 'https://www.drpa.org/bridges/commodore-barry-bridge.asp',
  versions: [{ id: '2024', from: '2024-09-01T00:00:00-04:00', to: null }],
};

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n], weightLb: [7001, null] })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

/** Pure: the toll schedule page → cents for axles 2..7 (two-axle toll + each additional axle). Throws when missing. */
export function parseTrucks(html) {
  const m = htmlText(html).match(/Trucks & Motorhomes 7,001 lbs\.? & Over GVWR \$([\d.]+) Each additional axle \+\$([\d.]+)/i);
  if (!m) throw new Error('DRPA toll schedule: truck row not found');
  const [two, extra] = [money(m[1]), money(m[2])];
  return AXLES.map((a) => two + (a - 2) * extra);
}

/** id, FHWA row, name, roads, [lng, lat, bearing] of the westbound (PA-bound) span midpoint (OSM), notes */
const BRIDGES = [
  ['drpa-ben-franklin', 130, 'Benjamin Franklin Bridge', ['Benjamin Franklin Bridge', 'Ben Franklin Bridge', 'I 676', 'I-676', 'US 30', 'US-30'], [-75.127258, 39.951746, 286]],
  ['drpa-walt-whitman', 131, 'Walt Whitman Bridge', ['Walt Whitman Bridge', 'I 76', 'I-76'], [-75.141035, 39.907296, 283]],
  ['drpa-betsy-ross', 141, 'Betsy Ross Bridge', ['Betsy Ross Bridge', 'NJ 90', 'NJ-90', 'PA 90', 'PA-90'], [-75.076032, 39.990418, 320]],
  ['drpa-commodore-barry', 142, 'Commodore Barry Bridge', ['Commodore Barry Bridge', 'US 322', 'US-322'], [-75.362778, 39.820072, 321], ['Wide-load restriction until 2027-07-31: all oversized and overweight trucks are barred in both directions (DRPA).']],
];

function build(ctx) {
  const trucks = parseTrucks(ctx.text(SRC.page));
  const sources = [
    { title: 'DRPA toll schedule (effective 9/1/24)', url: SRC.page },
    { title: 'DRPA release: new toll schedule from September 1, 2024', url: SRC.release },
    { title: 'DRPA overweight truck permits', url: SRC.permit },
  ];
  const op = {
    operator: SRC.operator,
    vehicleClass: { scheme: 'axles', note: 'Trucks 7,001 lb GVWR and over: $18.00 for two axles, $9.00 per additional axle' },
    payments: {
      ezpass: { key: 'toll', label: 'E-ZPass (same truck rate as cash)' },
      plate: { key: 'toll', label: 'Cash (no plate billing; same rate)' },
      cash: { key: 'toll', label: 'Cash' },
    },
    accepts: ['e-zpass'],
    notes: [
      'Tolls are paid westbound only, from New Jersey to Pennsylvania; the New Jersey-bound crossing is free.',
      'Trucks pay the same toll with cash or E-ZPass; loads over 80,000 lb need a DRPA permit.',
      'Position: midpoint of the westbound span (OpenStreetMap), not the toll plaza itself.',
    ],
    sources,
    versions: SRC.versions.map((v) => ({ ...v, rates: { toll: trucks } })),
  };
  return BRIDGES.map(([id, fhwa, name, roads, [lng, lat, bearing], notes]) =>
    bridgeFacility(ctx, op, { id, fhwa, name, roads, states: ['NJ', 'PA'], at: [lng, lat], bearing, dir: 'wb', label: 'westbound, to Pennsylvania', notes }),
  );
}

export default {
  id: 'drpa',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: BRIDGES.map((b) => b[1]),
  sources: [SRC.page, SRC.release, SRC.permit, SRC.barry],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // DRPA toll schedule "Effective 9/1/24", read 2026-12-14: $18.00 + $9.00 per additional axle
    { facility: 'drpa-walt-whitman', entry: 'drpa-walt-whitman-wb', exit: '*', axles: 5, pay: 'toll', at: '2026-12-14T10:00:00-05:00', cents: 4500, source: '5-axle truck: $18.00 + 3 × $9.00' },
    { facility: 'drpa-ben-franklin', entry: 'drpa-ben-franklin-wb', exit: '*', axles: 2, pay: 'toll', at: '2026-12-14T10:00:00-05:00', cents: 1800, source: 'Trucks 7,001 lb and over (two axles): $18.00' },
  ],
};
