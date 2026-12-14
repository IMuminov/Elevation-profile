// Atlantic City Expressway (FHWA 155), South Jersey Transportation Authority. All-electronic, trip-based tolling since
// 2026-01-04: "The first gantry that your vehicle is read at will be your entry point and the last gantry your vehicle is
// read at is your exit point. Tolls are determined based on your entry and exit points." (SJTA FAQ) -> a ticket road.
//
// Source (official): SJTA's "All Electronic Tolling" page, whose toll calculator carries the whole entry -> exit table as
// data in the page (TOLL_RATE_1..6 and TOLL_RATES). The build reads that data as text (never runs the page's script).
// The 2026 rate picture on the same page (three location groups) agrees: e.g. Egg Harbor barrier Class 5 E-ZPass $18.09
// = TOLL_RATE_5 (fixture below).
// Classes (calculator labels): Class 2 (2-axle), Class 17 (2-axle Dual/Over 9), Class 3 (3-axle), Class 4 (4-axle),
// Class 5 (5+-axle). A 2-axle truck (dual rear tyres) is Class 17; 5 or more axles are Class 5.
// Columns: E-ZPass (any issuer), Toll By Plate (also the only option without E-ZPass: no cash), ACX Plan (frequent-user
// plan for NJ E-ZPass accounts; not modelled).
// Exit 7: the calculator lists "Garden State Parkway North" (7N) and "South" (7S) as separate exits; the router gives no
// way to tell them apart, so exit 7 uses the 7N figures. Where 7S differs (Atlantic City -> 7S by plate), the pair is
// marked as an estimate.
// A new schedule: add a version to SRC.versions (from/to in America/New_York); the page data is parsed on every refresh.
import { axleMap } from '../classes.mjs';
import { AXLES, cents } from '../lib.mjs';

const SRC = {
  operator: 'South Jersey Transportation Authority',
  page: 'https://www.sjta.com/all-electronic-tolling',
  faq: 'https://www.sjta.com/faq',
  /** "All Electronic Tolling on the Atlantic City Expressway went live on Sunday, January 4, 2026"; the table is "2026 Toll Rates". */
  versions: [{ id: '2026', from: '2026-01-04T00:00:00-05:00', to: null }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: 'class17', axles: [2], note: 'Class 17: 2-axle dual tires / over 9 passengers' },
    { id: 'class3', axles: [3] },
    { id: 'class4', axles: [4] },
    { id: 'class5', axles: [5, 6, 7], note: 'Class 5: 5 or more axles' },
  ],
};
const CLASS_OF = axleMap(CLASSES);

/** Calculator columns used, and the rate columns they become. */
const COLS = { ezPass: 'ezpass', plate: 'plate' };

const ROAD = 'Atlantic City Expressway';
/**
 * Interchanges (exit number = milepost). Positions: OpenStreetMap motorway_junction nodes of the Expressway (Overpass,
 * 2026-12-14), both carriageways where mapped; exit 0 is the Atlantic City end of the motorway.
 */
export const NODES = [
  ['0', 'Atlantic City, Ventnor, Margate', [[-74.444, 39.3632]]],
  ['4', 'Pleasantville', [[-74.51219, 39.39499]]],
  ['5', 'Route 9, Northfield, Smithville', [[-74.52784, 39.40391], [-74.52073, 39.40036]]],
  ['7', 'Garden State Parkway', [[-74.55228, 39.41312], [-74.55938, 39.41646], [-74.554, 39.41413], [-74.54485, 39.4092]]],
  ['9', 'ACY, Pomona', [[-74.59286, 39.43693], [-74.58324, 39.43034]]],
  ['12', 'Mays Landing', [[-74.63036, 39.45797], [-74.61962, 39.44649]]],
  ['14', 'Leipzig Ave', [[-74.63572, 39.4763]]],
  ['17', 'Route 50', [[-74.68281, 39.51073], [-74.67816, 39.50775]]],
  ['28', 'Hammonton', [[-74.83486, 39.6184], [-74.82599, 39.61267]]],
  ['31', 'Route 73', [[-74.87131, 39.64834]]],
  ['33', 'Winslow', [[-74.89364, 39.66934]]],
  ['38', 'Williamstown, Sicklerville', [[-74.98305, 39.71105], [-74.97411, 39.70713]]],
  ['41', 'Berlin-Cross Keys', [[-75.01175, 39.73629], [-75.00572, 39.73055]]],
  ['44', 'Route 42', [[-75.04646, 39.76655]]],
].map(([id, name, at]) => ({ id, name, road: ROAD, mp: Number(id), at }));

/** Pure: the text of one `{ key: value, … }` object literal → { key: number }. */
const numbers = (body) => Object.fromEntries([...body.matchAll(/(\w+)\s*:\s*([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));

/**
 * Pure: the page HTML → { groups: { TOLL_RATE_n: { ezPass: { class5: dollars, … }, plate, ace } },
 * pairs: { entry: { exit: 'TOLL_RATE_n' } } } with entry/exit ids as the calculator's ("0", "7N", …; entries "EXIT_7" → "7").
 * Reads the data as text; throws when the layout changed.
 */
export function parseCalculator(html) {
  const groups = {};
  for (const m of html.matchAll(/const (TOLL_RATE_\d+) = Object\.freeze\(\{([\s\S]*?)\}\);/g)) {
    const g = {};
    for (const c of m[2].matchAll(/(ezPass|plate|ace)\s*:\s*(?:\{([^}]*)\}|(TOLL_RATE_\d+)\.(\w+))/g)) {
      g[c[1]] = c[2] !== undefined ? numbers(c[2]) : { ref: c[3], col: c[4] };
    }
    groups[m[1]] = g;
  }
  for (const g of Object.values(groups)) {
    for (const [col, v] of Object.entries(g)) {
      if (v.ref) {
        const target = groups[v.ref]?.[v.col];
        if (!target || target.ref) throw new Error(`ACE calculator: bad reference ${v.ref}.${v.col}`);
        g[col] = target;
      }
    }
  }
  if (Object.keys(groups).length < 3) throw new Error('ACE calculator: rate groups not found');
  const start = html.indexOf('const TOLL_RATES');
  const end = html.indexOf('const ACE_TOLLS', start);
  if (start < 0 || end < 0) throw new Error('ACE calculator: TOLL_RATES table not found');
  const table = html.slice(start, end);
  const pairs = {};
  const entries = [...table.matchAll(/"EXIT_(\w+)"\s*:\s*\{/g)];
  entries.forEach((e, i) => {
    const body = table.slice(e.index, i + 1 < entries.length ? entries[i + 1].index : table.length);
    for (const x of body.matchAll(/"(\w+)"\s*:\s*\{\s*rates\s*:\s*(TOLL_RATE_\d+)/g)) {
      if (!groups[x[2]]) throw new Error(`ACE calculator: unknown rate group ${x[2]}`);
      (pairs[e[1]] ??= {})[x[1]] = x[2];
    }
  });
  if (Object.keys(pairs).length < 10) throw new Error('ACE calculator: too few entries');
  for (const g of Object.values(groups)) {
    for (const col of Object.keys(COLS)) {
      for (const c of ['class17', 'class3', 'class4', 'class5']) {
        if (typeof g[col]?.[c] !== 'number') throw new Error(`ACE calculator: ${col}.${c} missing`);
      }
    }
  }
  return { groups, pairs };
}

/** Pure: parsed calculator → { rates: { entry: { exit: { ezpass: cents[6], plate } } }, estimated }. */
export function allRates({ groups, pairs }) {
  const rates = {};
  const estimated = {};
  const row = (g) => Object.fromEntries(Object.entries(COLS).map(([col, key]) => [key, AXLES.map((a) => cents(g[col][CLASS_OF[a]]))]));
  for (const [entry, exits] of Object.entries(pairs)) {
    for (const [exitId, groupId] of Object.entries(exits)) {
      if (exitId === '7S') continue; // folded into exit 7 below
      const exit = exitId === '7N' ? '7' : exitId;
      (rates[entry] ??= {})[exit] = row(groups[groupId]);
      const south = exitId === '7N' ? exits['7S'] : null;
      if (south && JSON.stringify(row(groups[south])) !== JSON.stringify(rates[entry][exit])) (estimated[entry] ??= []).push(exit);
    }
  }
  return { rates, estimated };
}

function build(ctx) {
  const parsed = parseCalculator(ctx.text(SRC.page));
  const sources = [
    { title: 'SJTA All Electronic Tolling: 2026 toll rates and toll calculator', url: SRC.page },
    { title: 'SJTA FAQ: toll zones (trip-based entry/exit tolling)', url: SRC.faq },
  ];
  return [
    {
      id: 'atlantic-city-expressway',
      name: 'Atlantic City Expressway',
      operator: SRC.operator,
      states: ['NJ'],
      fhwaIds: [155],
      kind: 'ticket',
      status: 'verified',
      roads: [ROAD, 'A.C. Expressway', 'AC Expressway'],
      vehicleClass: { scheme: 'axles', note: 'Class 17 = 2-axle dual tires; Class 3–4 = 3–4 axles; Class 5 = 5 or more axles' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass' },
        plate: { key: 'plate', label: 'Toll By Plate' },
        cash: { key: 'plate', label: 'Toll By Plate (all-electronic: no cash)' },
      },
      accepts: ['e-zpass'],
      nodes: NODES,
      notes: [
        'All-electronic since 2026-01-04: charged once per trip by the first and last gantry read (entry and exit).',
        'Exit 7 uses the "Garden State Parkway North" figures; "South" differs only Atlantic City → 7S by plate.',
        'The ACX frequent-user plan (NJ E-ZPass accounts) is not modelled.',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({
        id: v.id,
        from: v.from,
        to: v.to,
        sources,
        ...allRates(parsed),
        estimateNote: 'Estimate: SJTA prices exit 7 by Parkway direction; the northbound figure is used',
      })),
    },
  ];
}

export default {
  id: 'atlantic-city-expressway',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [155],
  sources: [SRC.page, SRC.faq],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // SJTA toll calculator data and 2026 toll rate picture (sjta.com/all-electronic-tolling, read 2026-12-14), Class 5
    { facility: 'atlantic-city-expressway', entry: '7', exit: '17', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 1809, source: 'Egg Harbor barrier group, Class 5 E-ZPass $18.09' },
    { facility: 'atlantic-city-expressway', entry: '44', exit: '0', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 2431, source: 'Calculator: Route 42 → Atlantic City, Class 5 (5+-axle), E-ZPass $24.31' },
    { facility: 'atlantic-city-expressway', entry: '41', exit: '44', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 593, source: 'Williamstown/Berlin-Cross Keys group, Class 5 Toll By Plate $5.93' },
  ],
};
