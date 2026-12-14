// Garden State Parkway (FHWA 154), New Jersey Turnpike Authority: barrier plazas and tolled ramps (charge points).
//
// Sources (official): the 2026 Parkway schedules on https://www.njta.gov/toll-schedules-garden-state-parkway/ (Cash,
// NJ E-ZPass, Truck Off-Peak NJ E-ZPass), parsed on every refresh. Each prints, per plaza: name, milepost, the tolled
// ramps (NE = northbound entrance, SX = southbound exit, …) and the rate by class.
// Trucks: "Heavy Trucks registered 10,000 lbs or more (6 tires or 3-or-more-axles) prohibited north of Interchange 105"
// (footnote of every schedule; the plazas north of 105 are starred). So:
//  - `gsp`: the plazas south of interchange 105, priced (verified);
//  - `gsp-north`: the five barrier plazas north of 105, `trucks-prohibited`, so a route there gets a warning, not a price.
// Classes: 2-axle dual tire, 3-, 4-, 5-, 6-axle vehicle (or vehicle/trailer combination). As on the Turnpike, 7 axles
// pay class 6 (NJTA's class 6 is the top truck class).
// Columns: E-ZPass (the "NJ E-ZPass Rates" sheet; other issuers pay it too, as on the Turnpike), NJ E-ZPass truck
// off-peak ("Peak periods are 7:00 am - 9:00 am, 4:30 pm - 6:30 pm Monday - Friday, all day Saturday and Sunday"), and
// cash (also the Toll By Mail rate).
// Positions and charged directions: OpenStreetMap toll booth / gantry nodes and the one-way carriageway or ramp through
// each (Overpass, 2026-12-14); ramp booths match within 30 m only.
// A new year: add its three schedule URLs as a version in SRC.versions (from/to in America/New_York) and fixtures.
import { axleMap } from '../classes.mjs';
import { AXLES, cents } from '../lib.mjs';

const DOC = (slug) => `https://www.njta.gov/document/${slug}/`;
const SRC = {
  operator: 'New Jersey Turnpike Authority',
  page: 'https://www.njta.gov/toll-schedules-garden-state-parkway/',
  versions: [
    {
      id: '2026',
      from: '2026-01-01T00:00:00-05:00',
      to: null,
      sheets: { cash: DOC('2026-parkway-cash-rates'), peak: DOC('2026-parkway-nj-e-zpass-rates'), offpeak: DOC('2026-parkway-truck-off-peak-nj-e-zpass') },
    },
  ],
};

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '2', axles: [2], note: '2-axle dual tire' },
    { id: '3', axles: [3] },
    { id: '4', axles: [4] },
    { id: '5', axles: [5] },
    { id: '6', axles: [6, 7], note: '6-axle; 7 axles assumed to pay class 6 (top class)' },
  ],
};
const CLASS_OF = axleMap(CLASSES);

/**
 * Pure: one schedule's pdftotext -layout text → { [plaza label]: { 2..6: cents | null } } for every plaza row, e.g.
 * "Toms River", "Barnegat SB", "*Paramus". `kind` 'cash'/'peak' rows print 8 amounts (car, classes 2–6, two bus classes);
 * the 'offpeak' sheet prints 7 (classes 2–6, buses) or, at the starred plazas, only the 2 bus amounts.
 */
export function parseSheet(text, kind) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = /^\s*(\*?[A-Z][A-Za-z/ .]*?(?:\(EZP Only\))?)\s+(\d+\.\d)\s+((?:[NS][EX][, ]*)*)\s*((?:\$\d+\.\d\d\s*)+)$/.exec(line);
    if (!m) continue;
    const label = m[1].trim();
    const amounts = [...m[4].matchAll(/\$(\d+\.\d\d)/g)].map((x) => cents(x[1]));
    let classes;
    if (kind === 'offpeak') classes = amounts.length === 7 ? amounts.slice(0, 5) : amounts.length === 2 ? [null, null, null, null, null] : null;
    else classes = amounts.length === 8 ? amounts.slice(1, 6) : null;
    if (!classes) throw new Error(`Parkway ${kind} sheet: unexpected row "${line.trim()}"`);
    out[label] = Object.fromEntries([2, 3, 4, 5, 6].map((c, i) => [c, classes[i]]));
  }
  if (Object.keys(out).length < 30) throw new Error(`Parkway ${kind} sheet: only ${Object.keys(out).length} plaza rows found`);
  return out;
}

/** [point id, schedule label, name, lng, lat, bearing, ramp?] south of interchange 105 (priced). */
const SOUTH = [
  ['asbury-park-nb', 'Asbury Park NB', 'Asbury Park barrier (northbound)', -74.0819, 40.2502, 8],
  ['toms-river-nb', 'Toms River', 'Toms River barrier (northbound)', -74.20581, 39.99762, 25],
  ['toms-river-sb', 'Toms River', 'Toms River barrier (southbound)', -74.20698, 39.99665, 200],
  ['barnegat-sb', 'Barnegat SB', 'Barnegat barrier (southbound)', -74.24523, 39.77451, 187],
  ['new-gretna-nb', 'New Gretna NB', 'New Gretna barrier (northbound)', -74.42424, 39.61299, 55],
  ['great-egg-sb', 'Great Egg SB', 'Great Egg barrier (southbound)', -74.61827, 39.30675, 175],
  ['cape-may-nb', 'Cape May NB', 'Cape May barrier (northbound)', -74.70967, 39.19374, 38],
  ['belmar-wall-ne', 'Belmar/Wall', 'Belmar/Wall ramp (exit 98, northbound entrance)', -74.09883, 40.17496, 352, true],
  ['belmar-wall-sx', 'Belmar/Wall', 'Belmar/Wall ramp (exit 98, southbound exit)', -74.101, 40.1743, 174, true],
  ['brick-ne', 'Brick', 'Brick ramp (exit 91, northbound entrance)', -74.13901, 40.10165, 36, true],
  ['brick-sx', 'Brick', 'Brick ramp (exit 91, southbound exit)', -74.13921, 40.1024, 210, true],
  ['lakewood-ne', 'Lakewood', 'Lakewood ramp (exit 89, northbound entrance)', -74.16265, 40.06332, 20, true],
  ['lakewood-sx', 'Lakewood', 'Lakewood ramp (exit 89, southbound exit)', -74.16397, 40.064, 202, true],
  ['berkeley-ne', 'Berkeley', 'Berkeley ramp (exit 77, northbound entrance)', -74.21129, 39.89365, 352, true],
  ['berkeley-sx', 'Berkeley', 'Berkeley ramp (exit 77, southbound exit)', -74.21288, 39.90596, 183, true],
  ['forked-river-ne', 'Forked River', 'Forked River ramp (exit 74, northbound entrance)', -74.21814, 39.86444, 352, true],
  ['forked-river-sx', 'Forked River', 'Forked River ramp (exit 74, southbound exit)', -74.22177, 39.8633, 24, true],
  ['waretown-ne', 'Waretown', 'Waretown ramp (exit 69, northbound entrance)', -74.23458, 39.79353, 207, true],
  ['waretown-sx', 'Waretown', 'Waretown ramp (exit 69, southbound exit)', -74.23917, 39.79508, 5, true],
  ['somers-point-sx', 'Somers Point SB', 'Somers Point ramp (exit 30, southbound exit)', -74.61484, 39.32194, 131, true],
  ['wildwood-a', 'Wildwood', 'Wildwood ramp (exit 4, entrance)', -74.86735, 39.0106, 37, true],
  ['wildwood-b', 'Wildwood', 'Wildwood ramp (exit 4)', -74.86534, 39.007, 28, true],
];
const RAMP_RADIUS_M = 30;

/** Barrier plazas north of interchange 105 (trucks prohibited), both directions: [id, name, lng, lat, northbound bearing]. */
const NORTH = [
  ['raritan', 'Raritan barrier', -74.30346, 40.48537, 0],
  ['union', 'Union barrier', -74.24645, 40.70347, 350],
  ['essex', 'Essex barrier', -74.1843, 40.80511, 15],
  ['bergen', 'Bergen barrier', -74.0975, 40.90839, 30],
  ['pascack-valley', 'Pascack Valley barrier', -74.07127, 40.97962, 10],
];

const ZONE = 'America/New_York';
const ROADS = ['Garden State Parkway', 'Garden State Pkwy', 'GSP'];
const TRUCK_RULE = 'Heavy trucks (10,000 lb or more: 6 tires or 3 or more axles) are prohibited north of Interchange 105 (NJTA Parkway toll schedules).';

function build(ctx) {
  const versions = SRC.versions.map((v) => {
    const sheets = Object.fromEntries(Object.entries(v.sheets).map(([k, url]) => [k, parseSheet(ctx.pdfPages(url).join('\n'), k)]));
    const rates = {};
    for (const [id, label] of SOUTH) {
      const col = (k) => {
        const row = sheets[k][label];
        if (!row) throw new Error(`Parkway ${k} sheet: no row "${label}"`);
        return AXLES.map((a) => row[CLASS_OF[a]] ?? null);
      };
      rates[id] = { '*': { cash: col('cash'), peak: col('peak'), offpeak: col('offpeak') } };
    }
    return {
      id: v.id,
      from: v.from,
      to: v.to,
      pricing: 'time-of-day',
      sources: Object.entries(v.sheets).map(([k, url]) => ({ title: `Garden State Parkway ${v.id} toll rates (${k === 'peak' ? 'E-ZPass' : k === 'offpeak' ? 'truck off-peak NJ E-ZPass' : 'cash'})`, url })),
      rates,
    };
  });
  const sources = [{ title: 'NJTA toll schedules: Garden State Parkway', url: SRC.page }, ...versions[versions.length - 1].sources];
  const common = { operator: SRC.operator, states: ['NJ'], kind: 'point', roads: ROADS, verified: ctx.today, sources };
  return [
    {
      ...common,
      id: 'gsp',
      name: 'Garden State Parkway',
      fhwaIds: [154],
      status: 'verified',
      vehicleClass: { scheme: 'axles', note: 'Classes 2–6: trucks with 2–6 axles (7-axle vehicles assumed to pay class 6)' },
      payments: {
        ezpass: { key: 'peak', label: 'E-ZPass', offPeak: { key: 'offpeak', agencies: ['NJ'], label: 'NJ E-ZPass truck off-peak' } },
        plate: { key: 'cash', label: 'Toll By Mail (cash rate)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      timeBands: { zone: ZONE, peak: { weekdays: [['07:00', '09:00'], ['16:30', '18:30']], weekendAllDay: true }, basis: 'time at the plaza' },
      points: SOUTH.map(([id, , name, lng, lat, bearing, ramp]) => ({ id, name, at: [lng, lat], bearing, ...(ramp ? { radiusM: RAMP_RADIUS_M } : {}) })),
      notes: [
        'Priced south of Interchange 105 only: ' + TRUCK_RULE,
        'Barrier plazas charge one direction (Toms River both, at half rate); tolled ramps charge the movements the schedule lists (e.g. NE, SX).',
        'Off-peak E-ZPass discount for trucks applies to NJ-issued E-ZPass only; peak = Mon–Fri 7–9 am and 4:30–6:30 pm, all day Sat–Sun.',
        'Plaza and ramp positions from OpenStreetMap toll booths (the schedule gives mileposts only).',
      ],
      versions,
    },
    {
      ...common,
      id: 'gsp-north',
      name: 'Garden State Parkway north of Interchange 105',
      fhwaIds: [],
      status: 'trucks-prohibited',
      restrictions: { trucksProhibited: true },
      points: NORTH.flatMap(([id, name, lng, lat, b]) => [
        { id: `${id}-nb`, name: `${name} (northbound)`, at: [lng, lat], bearing: b },
        { id: `${id}-sb`, name: `${name} (southbound)`, at: [lng, lat], bearing: (b + 180) % 360 },
      ]),
      notes: [TRUCK_RULE],
      versions: [],
    },
  ];
}

export default {
  id: 'garden-state-parkway',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [154],
  sources: [SRC.page, ...SRC.versions.flatMap((v) => Object.values(v.sheets))],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // NJTA 2026 Garden State Parkway toll schedules (read 2026-12-14), class 5; times are America/New_York
    { facility: 'gsp', entry: 'barnegat-sb', exit: '*', axles: 5, pay: 'peak', at: '2026-12-15T08:00:00-05:00', cents: 1107, source: 'NJ E-ZPass sheet: Barnegat SB, Class 5 $11.07' },
    { facility: 'gsp', entry: 'toms-river-nb', exit: '*', axles: 5, pay: 'offpeak', at: '2026-12-15T12:00:00-05:00', cents: 526, source: 'Truck Off-Peak NJ E-ZPass sheet: Toms River, Class 5 $5.26' },
    { facility: 'gsp', entry: 'brick-ne', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 410, source: 'Cash sheet: Brick ramps, Class 5 $4.10' },
  ],
};
