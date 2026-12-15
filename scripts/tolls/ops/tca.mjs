// The Toll Roads of Orange County (Transportation Corridor Agencies, T2-D2): SR 73 (San Joaquin Hills, FHWA 21),
// SR 133 / 241 north / 261 (Eastern, FHWA 19) and SR 241 south of the 133 junction (Foothill, FHWA 20).
// MANUAL SOURCE (plan §6.3): thetollroads.com answers scripts with an Incapsula challenge, so the owner saved TCA's
// rate card PDF in a normal browser:
//   save   .cache/tolls/tca/rate-card-fy27.pdf   (site: https://thetollroads.com/tolls/rates — "Rate Card", FY 2027)
// The PDF has a text layer; `parseCard` reads its three pages ("Two-axle Vehicles and Motorcycles", "Three and Four-axle
// Vehicles", "Five or More Axle Vehicles"), "Rates effective July 1, 2026". Each page is two columns of toll points:
// mainline plazas with time-of-day Account (FasTrak) rates by direction on weekdays and one weekend rate, and ramps
// ("All Days" flat, or by direction). "Tolls paid without an account are charged at the Peak Hour toll rate": the
// Non-Account column is one rate per point (the parser checks it). Points printed "No Toll" are not charge points.
// Version: from 2026-07-01 (Pacific) with no end; TCA's fiscal-year card for July 2027 is a new owner download.
// Payment: FasTrak only (`accepts: ['fastrak']`); E-ZPass is not read in California → Non-Account (paid online or in the
// app within 5 days). The $1 prepaid-account discount and holiday schedules are not modelled.
// Positions: OSM "CA-73/133/241/261 Toll Gantry" nodes (Overpass mirror, read 2026-12-15); each node's direction says
// which of the card's direction rates it charges. Rows with no OSM gantry are left out (listed in UNPLACED).
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';

const SITE = 'https://thetollroads.com/tolls/rates';
const FILE = 'rate-card-fy27.pdf';
const OPERATOR = 'Transportation Corridor Agencies (The Toll Roads)';
const FROM = '2026-07-01T00:00:00-07:00';

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '2', axles: [2] },
    { id: '3-4', axles: [3, 4] },
    { id: '5+', axles: [5, 6, 7] },
  ],
};
axleMap(CLASSES);

/** card page title → axle counts it covers (index into 2..7) */
/** @type {Array<[string, number[]]>} */
const CARDS = [
  ['Two-axle Vehicles', [2]],
  ['Three and Four-axle Vehicles', [3, 4]],
  ['Five or More Axle Vehicles', [5, 6, 7]],
];

/**
 * Card point → facility, kind and OSM gantries [lng, lat, bearing of travel, card direction (SB, NB or ALL)].
 * Mainline plazas: one node per carriageway; radius 60 m covers the plaza's parallel lanes. Ramps: 8 m (several ramp gantries stand 12–16 m from the main-lane shape).
 * @type {Record<string, [string, string, Array<[number, number, number, string]>]>}
 */
export const SITES = {
  // Eastern: SR 133
  'Orange Grove MAINLINE': ['eastern', 'main', [[-117.723525, 33.711751, 19, 'NB'], [-117.723437, 33.713065, 202, 'SB']]],
  'Irvine Blvd - East': ['eastern', 'ramp', [[-117.736844, 33.694314, 56, 'ALL'], [-117.737304, 33.695786, 214, 'ALL']]],
  // Eastern: SR 241 north of the 133 junction
  'Windy Ridge MAINLINE': ['eastern', 'main', [[-117.716366, 33.824371, 2, 'NB'], [-117.716744, 33.824868, 183, 'SB']]],
  // Eastern: SR 261
  'Irvine Ranch MAINLINE': ['eastern', 'main', [[-117.775011, 33.730754, 35, 'NB'], [-117.77073, 33.736323, 215, 'SB']]],
  'Irvine Blvd - West NB Off': ['eastern', 'ramp', [[-117.779968, 33.724644, 65, 'ALL']]],
  'Irvine Blvd - West SB On': ['eastern', 'ramp', [[-117.781035, 33.725504, 225, 'ALL']]],
  'Portola Pkwy - West NB On': ['eastern', 'ramp', [[-117.765501, 33.742244, 7, 'ALL']]],
  'Portola Pkwy - West SB Off': ['eastern', 'ramp', [[-117.766384, 33.743645, 202, 'ALL']]],
  // Foothill: SR 241 south of the 133 junction
  'Tomato Springs MAINLINE': ['foothill', 'main', [[-117.702968, 33.700752, 300, 'NB'], [-117.70795, 33.702782, 120, 'SB']]],
  'Portola Pkwy - North': ['foothill', 'ramp', [[-117.692108, 33.694323, 120, 'SB'], [-117.689361, 33.693996, 313, 'NB']]],
  'Alton Pkwy': ['foothill', 'ramp', [[-117.672624, 33.678015, 144, 'ALL'], [-117.671708, 33.678488, 331, 'ALL']]],
  'Los Alisos Blvd': ['foothill', 'ramp', [[-117.624227, 33.654126, 105, 'ALL'], [-117.621599, 33.654335, 290, 'ALL']]],
  'Antonio Pkwy': ['foothill', 'ramp', [[-117.598409, 33.632069, 353, 'ALL'], [-117.599402, 33.632147, 177, 'ALL']]],
  'Oso Pkwy': ['foothill', 'ramp', [[-117.61125, 33.588931, 191, 'ALL'], [-117.610038, 33.589489, 338, 'ALL']]],
  'Oso Bridge MAINLINE': ['foothill', 'main', [[-117.6101, 33.588313, 349, 'ALL'], [-117.610446, 33.588496, 169, 'ALL']]],
  // San Joaquin Hills: SR 73
  'Catalina View MAINLINE': ['sjh', 'main', [[-117.794037, 33.604968, 295, 'NB'], [-117.793769, 33.60425, 115, 'SB']]],
  'Bonita Canyon Dr': ['sjh', 'ramp', [[-117.843717, 33.63114, 110, 'ALL'], [-117.84236, 33.631413, 288, 'ALL']]],
  'Newport Coast Dr': ['sjh', 'ramp', [[-117.829544, 33.624848, 309, 'ALL'], [-117.828113, 33.62186, 144, 'ALL']]],
  'El Toro Rd/Laguna Cyn/133': ['sjh', 'ramp', [[-117.74915, 33.589674, 100, 'ALL'], [-117.747924, 33.590448, 293, 'ALL']]],
  'Aliso Creek Rd': ['sjh', 'ramp', [[-117.7159, 33.577942, 298, 'ALL'], [-117.718895, 33.578698, 125, 'ALL']]],
  'La Paz Rd/Moulton Pkwy': ['sjh', 'ramp', [[-117.701688, 33.569596, 135, 'ALL'], [-117.703194, 33.572034, 313, 'ALL']]],
};
/** priced card rows with no OSM gantry (read 2026-12-15): not charged until mapped */
export const UNPLACED = ['Irvine Blvd - West NB On', 'Portola Pkwy - West SB On', 'Portola Pkwy - South'];

const FACILITIES = {
  eastern: { fhwa: 19, name: 'Eastern Transportation Corridor (SR 133, 241 north, 261)', roads: ['CA 133 Toll', 'CA 241 Toll', 'CA 261 Toll', 'Eastern Transportation Corridor'] },
  foothill: { fhwa: 20, name: 'Foothill Transportation Corridor (SR 241)', roads: ['CA 241 Toll', 'Foothill Transportation Corridor'] },
  sjh: { fhwa: 21, name: 'San Joaquin Hills Transportation Corridor (SR 73)', roads: ['CA 73 Toll', 'San Joaquin Hills Transportation Corridor'] },
};

const TIME = String.raw`(\d{1,2}):(\d\d) ([ap])\.m\.`;
const RATE = String.raw`(\$\d+\.\d\d|No Toll)`;
const ROW = new RegExp(String.raw`^(.*?)\s*${TIME} - ${TIME}\s+${RATE}\s+${RATE}`);
const mins = (h, m, ap) => (Number(h) % 12) * 60 + Number(m) + (ap === 'p' ? 720 : 0);
const cents = (s) => (s === 'No Toll' ? 0 : Math.round(Number(s.slice(1)) * 100));

/**
 * Pure: one column of a card page (lines) → rows { name, dir: SB | NB | WE | ALL, from, to (minutes, end exclusive),
 * account, nonAccount (cents; 0 = "No Toll") }.
 */
export function parseColumn(lines) {
  const rows = [];
  let dir = null;
  let name = null;
  for (const line of lines) {
    const d = line.match(/Monday through Friday - (Southbound|Northbound)/);
    if (d) dir = d[1] === 'Southbound' ? 'SB' : 'NB';
    else if (/Saturday and Sunday - Both Directions/.test(line)) dir = 'WE';
    else if (/All Days/.test(line)) dir = 'ALL';
    const m = line.match(ROW);
    if (!m) continue;
    if (m[1].trim()) name = m[1].trim().replace(/ﬁ/g, 'fi');
    if (!name || !dir) throw new Error(`TCA: rate row without a point or direction: "${line.trim()}"`);
    rows.push({ name, dir, from: mins(m[2], m[3], m[4]), to: mins(m[5], m[6], m[7]) + 1, account: cents(m[8]), nonAccount: cents(m[9]) });
  }
  return rows;
}

/** Pure: the PDF's text (pdftotext -layout, pages split by form feed) → { effective, cards: [{ axles, rows }] }. */
export function parseCard(text) {
  const pages = text.split('\f').filter((p) => p.trim());
  const eff = text.match(/Rates effective (\w+) (\d{1,2}), (\d{4})\./);
  if (!eff || eff[1] !== 'July' || eff[2] !== '1') throw new Error('TCA: "Rates effective July 1, YYYY." not found');
  const cards = CARDS.map(([title, axles]) => {
    const page = pages.find((p) => p.includes(`Rate Card: ${title}`));
    if (!page) throw new Error(`TCA: no "${title}" card`);
    const lines = page.split('\n');
    const splits = lines.flatMap((l) => [...l.matchAll(/Toll Point/g)].map((m) => m.index ?? 0)).filter((i) => i > 40);
    if (!splits.length) throw new Error(`TCA: ${title}: no right-hand column`);
    const at = Math.min(...splits) - 2;
    const rows = [...parseColumn(lines.map((l) => l.slice(0, at))), ...parseColumn(lines.map((l) => l.slice(at)))];
    return { axles, rows };
  });
  return { effective: `${eff[3]}-07-01`, cards };
}

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Weekday rate of `rows` for a direction at minute `t` (ALL rows apply to both directions). */
function rateAt(rows, dir, t) {
  const r = rows.find((x) => (x.dir === dir || x.dir === 'ALL') && x.from <= t && t < x.to);
  if (!r) throw new Error(`TCA: ${rows[0]?.name}: no ${dir} rate at ${hhmm(t)}`);
  return r.account;
}

/**
 * Pure: parsed card → weekday slots (start minutes), points and rates. Columns: `fastrak-HHMM` for each weekday slot,
 * `fastrak-weekend`, `nonaccount`; rates in cents for axles 2..7.
 * @param {{ cards: Array<{ axles: number[], rows: ReturnType<typeof parseColumn> }> }} card
 * @param {Record<string, [string, string, Array<[number, number, number, string]>]>} [sites]
 */
export function tariff(card, sites = SITES) {
  /** @type {Map<string, Array<{ axles: number[], rows: ReturnType<typeof parseColumn> }>>} */
  const byName = new Map();
  for (const { axles, rows } of card.cards) {
    for (const name of new Set(rows.map((r) => r.name))) {
      const own = rows.filter((r) => r.name === name);
      byName.set(name, [...(byName.get(name) ?? []), { axles, rows: own }]);
    }
  }
  for (const [name, list] of byName) {
    const priced = list.some((c) => c.rows.some((r) => r.account > 0 || r.nonAccount > 0));
    if (priced && !sites[name] && !UNPLACED.includes(name)) throw new Error(`TCA: card point "${name}" has no site`);
    for (const c of list) {
      if (new Set(c.rows.map((r) => r.nonAccount)).size > 1) throw new Error(`TCA: ${name}: Non-Account rate varies by time`);
    }
  }
  for (const name of Object.keys(sites)) {
    if (byName.get(name)?.length !== card.cards.length) throw new Error(`TCA: "${name}" is not on every card`);
  }
  const bounds = new Set([0]);
  for (const list of byName.values()) for (const c of list) for (const r of c.rows) if (r.dir !== 'WE' && r.to < 1440) bounds.add(r.to);
  const slots = [...bounds].sort((a, b) => a - b);
  const pay = [...slots.map((s) => `fastrak-${hhmm(s).replace(':', '')}`), 'fastrak-weekend', 'nonaccount'];
  const points = [];
  /** @type {Record<string, Record<string, Record<string, number[]>>>} */
  const rates = {};
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  for (const [name, [fac, kind, nodes]] of Object.entries(sites)) {
    const list = byName.get(name) ?? [];
    nodes.forEach(([lng, lat, bearing, dir], i) => {
      const id = `tca-${slug(name)}-${i + 1}`;
      points.push({ fac, point: { id, name: `${FACILITIES[fac].name.split(' (')[0]} ${name}`, at: [lng, lat], bearing, radiusM: kind === 'main' ? 60 : 8 } });
      /** @type {Record<string, number[]>} */
      const cols = Object.fromEntries(pay.map((k) => [k, [-1, -1, -1, -1, -1, -1]]));
      for (const { axles, rows } of list) {
        const weekend = rows.find((r) => r.dir === 'WE' || r.dir === 'ALL')?.account;
        for (const n of axles) {
          slots.forEach((s, k) => {
            cols[pay[k]][n - 2] = rateAt(rows, dir === 'ALL' ? 'ALL' : dir, s);
          });
          cols['fastrak-weekend'][n - 2] = weekend ?? -1;
          cols.nonaccount[n - 2] = rows[0].nonAccount;
        }
      }
      rates[id] = { '*': cols };
    });
  }
  return { slots, pay, points, rates };
}

function build(ctx) {
  const file = ctx.manual('tca', FILE, SITE);
  const card = parseCard(execFileSync('pdftotext', ['-layout', file, '-']).toString());
  if (`${card.effective}T00:00:00-07:00` !== FROM) throw new Error(`TCA: card effective ${card.effective}, adapter expects ${FROM}`);
  const { slots, points, rates } = tariff(card);
  const steps = [
    ...slots.map((s, k) => ({
      key: `fastrak-${hhmm(s).replace(':', '')}`,
      label: `FasTrak (weekday ${hhmm(s)}–${hhmm(slots[k + 1] ?? 1440)})`,
      weekdays: [[hhmm(s), hhmm(slots[k + 1] ?? 1440)]],
    })),
    { key: 'fastrak-weekend', label: 'FasTrak (Saturday and Sunday)', weekdays: [], weekends: [['00:00', '24:00']] },
  ];
  const sources = [{ title: 'The Toll Roads rate card, rates effective July 1, 2026 (owner-saved PDF, read 2026-12-15)', url: SITE }];
  return Object.entries(FACILITIES).map(([fac, f]) => {
    const own = points.filter((p) => p.fac === fac).map((p) => p.point);
    return {
      id: `tca-${fac}`,
      name: f.name,
      operator: OPERATOR,
      states: ['CA'],
      fhwaIds: [f.fhwa],
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: 'Rate cards: two-axle, three and four-axle, five or more axles' },
      payments: {
        ezpass: {
          key: 'fastrak-weekend',
          label: 'FasTrak account',
          issuers: [{ agencies: ['*'], key: 'fastrak-weekend', label: 'FasTrak account', zone: 'America/Los_Angeles', steps }],
        },
        plate: { key: 'nonaccount', label: 'Non-Account (pay online or in the app within 5 days; peak-hour rate)' },
        cash: { key: 'nonaccount', label: 'No cash: Non-Account' },
      },
      accepts: ['fastrak'],
      points: own,
      notes: [
        'All-electronic: main-line plazas charge both directions, FasTrak rates by time of day and direction on weekdays; ramp gantries charge only the vehicles using the ramp.',
        'E-ZPass is not read in California: billed at the Non-Account rate (the peak-hour rate).',
        'The $1 prepaid-account discount and holiday rates are not modelled.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: 'fy2027', from: FROM, to: null, pricing: 'time-of-day', rates: Object.fromEntries(own.map((p) => [p.id, rates[p.id]])) }],
    };
  });
}

export default {
  id: 'tca',
  operator: OPERATOR,
  region: 'west',
  fhwaIds: [19, 20, 21],
  sources: [],
  versions: () => ['fy2027'],
  classes: CLASSES,
  build,
  fixtures: [
    // The Toll Roads rate card, July 1, 2026, Five or More Axle Vehicles
    { facility: 'tca-sjh', entry: 'tca-catalina-view-mainline-1', exit: '*', axles: 5, pay: 'fastrak-0800', at: '2026-12-15T08:15:00-08:00', cents: 3896, source: 'Catalina View MAINLINE, NB weekday 8:00–8:59 a.m., Account $38.96' },
    { facility: 'tca-eastern', entry: 'tca-windy-ridge-mainline-2', exit: '*', axles: 6, pay: 'nonaccount', at: '2026-12-15T10:00:00-08:00', cents: 1904, source: 'Windy Ridge MAINLINE, Non-Account $19.04' },
    { facility: 'tca-foothill', entry: 'tca-oso-bridge-mainline-1', exit: '*', axles: 5, pay: 'fastrak-weekend', at: '2026-12-19T10:00:00-08:00', cents: 1116, source: 'Oso Bridge MAINLINE, all days $11.16' },
  ],
};
