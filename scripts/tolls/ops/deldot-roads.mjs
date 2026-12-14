// Delaware SR 1 (FHWA 29) and the US 301 toll road (inventory addition X-10): DelDOT publishes full entry × exit rates.
//
// Sources (official, read 2026-12-14):
//  - DelDOT "SR 1 Grid" (command=PublicTollRateGrid): one page per axle class, payment (cash, E-ZPass), direction
//    and weekday/weekend, every cell the whole trip's toll (mainline plazas and ramp tolls included; the tooltip lists the
//    parts). Weekend = Friday 7:00 pm to Sunday 11:00 pm (DelDOT toll-rate pages; weekday rates the rest of the week).
//  - DelDOT "US 301" calculator (command=PublicTollRateUS301): entry, exit and class -> E-ZPass and video rates; "Rates
//    apply for both weekdays and weekends"; no cash.
//  - DelDOT "2025 Fee and Toll Increases" (rates from 2025-08-15): SR 1 columns are "CASH AND NON DE E-Z PASS ACCOUNT HOLDER"
//    and "DE E-Z PASS ACCOUNT HOLDER", so only a Delaware E-ZPass account gets the grid's "E-ZPass" rate; US 301 has one
//    E-ZPass column (any issuer) and Video (1.2 ×).
// Classes: 2 to 6 axles (trailer axles included); 7 axles are not published (-1).
import { VEHICLES, GRID_PAYMENTS, gridUrl, parseGrid, parseUs301Exits, parseUs301Rate, us301Url, byAxles } from './deldot-grid.mjs';

export const OPERATOR = 'Delaware Department of Transportation';
export const FROM = '2025-08-15T00:00:00-04:00';
const ZONE = 'America/New_York';
/** Weekend rate: Saturday all day, Friday from 19:00, Sunday until 23:00. */
const BY_DAY = { 5: [['19:00', '24:00']], 0: [['00:00', '23:00']] };
const PERIODS = [['wd', 'WKDAY', 'Weekday'], ['we', 'WKEND', 'Weekend']];
const DIRECTIONS = [[1, 'Northbound'], [2, 'Southbound']];

/** OpenStreetMap motorway_junction nodes of SR 1 (Overpass mirror, 2026-12-14): both carriageways where mapped. */
export const SR1_AT = {
  '93': [[-75.475936, 39.119348], [-75.483181, 39.123133]],
  '95': [[-75.4963, 39.146708], [-75.489712, 39.127836]],
  '97': [[-75.494547, 39.151901]],
  '98': [[-75.495614, 39.170825]],
  '104': [[-75.53656, 39.19982], [-75.546338, 39.209009]],
  '114': [[-75.586168, 39.27803], [-75.592505, 39.287209]],
  '119': [[-75.628135, 39.332049]],
  '119A': [[-75.632811, 39.334165]],
  '119B': [[-75.62174, 39.328337]],
  '136': [[-75.672552, 39.458691], [-75.672944, 39.449649]],
  '142': [[-75.646388, 39.504699], [-75.646183, 39.496253]],
  '148': [[-75.650712, 39.543463]],
  '152': [[-75.661775, 39.575703], [-75.661947, 39.58404]],
  '156': [[-75.649967, 39.609753], [-75.647603, 39.622803]],
  '160': [[-75.652256, 39.640689], [-75.652926, 39.63251]],
  '162': [[-75.651287, 39.656699], [-75.654166, 39.664136]],
  '164': [[-75.655057, 39.668758]],
  '165A': [[-75.655687, 39.686935], [-75.655814, 39.685347]],
  '165B': [[-75.656811, 39.682327], [-75.656356, 39.678567]],
};
/** The southbound entry "165 (I-95N)" is the 165A/165B interchange: its rates are copied to both. */
/** Entry 148 (S St Georges) exists only as a southbound exit, but the US 301 toll road joins SR 1 there, north of the Biddles Corner plaza: it takes entry 152's rates (nothing is charged north of the plaza). */
const ENTRY_ALIASES = { '165': ['165A', '165B'], '152': ['152', '148'] };

/** Position along SR 1 of an interchange id ("165A" → 165.1). */
const order = (id) => parseInt(id, 10) + (id.endsWith('B') ? 0.2 : id.endsWith('A') ? 0.1 : 0);

/** Pure: all SR 1 grids (get(url) → HTML) → { names, rates: { entry: { exit: { [col-period]: cents[6] } } } }, col ∈ cash/ezpass. */
export function sr1Rates(get) {
  const rates = {};
  const names = {};
  for (const [pay, payment] of Object.entries(GRID_PAYMENTS)) {
    for (const [per, period] of PERIODS) {
      for (const [direction, dirName] of DIRECTIONS) {
        const perAxle = {};
        for (const [vehicle, axles] of Object.entries(VEHICLES)) {
          const g = parseGrid(get(gridUrl({ vehicle, payment, direction, period })));
          const want = pay === 'ezpass' ? 'E-ZPass' : 'Cash';
          if (g.direction !== dirName || g.period !== PERIODS.find((p) => p[0] === per)[2] || !g.heading.startsWith(`${axles} Axle`) || !g.heading.includes(want)) {
            throw new Error(`DelDOT SR 1 grid: asked ${axles} axles / ${want} / ${dirName} / ${period}, got "${g.heading} ${g.direction} ${g.period}"`);
          }
          Object.assign(names, g.names);
          for (const [en, row] of Object.entries(g.rates)) for (const [ex, c] of Object.entries(row)) ((perAxle[`${en}|${ex}`] ??= {})[axles] = c);
          // a blank cell for a trip DelDOT lists (the calculator prints "N/A" in every column) crosses no plaza and no ramp toll: free
          for (const en of g.entries) {
            for (const ex of g.exits) {
              const ahead = dirName === 'Northbound' ? order(ex) > order(en) : order(ex) < order(en);
              if (ahead && g.rates[en]?.[ex] === undefined) (perAxle[`${en}|${ex}`] ??= {})[axles] = 0;
            }
          }
        }
        for (const [pair, byAxle] of Object.entries(perAxle)) {
          const [en, ex] = pair.split('|');
          for (const entry of ENTRY_ALIASES[en] ?? [en]) {
            const cell = ((rates[entry] ??= {})[ex] ??= {});
            const key = `${pay}-${per}`;
            if (cell[key]) throw new Error(`DelDOT SR 1 grid: ${entry} → ${ex} listed twice`);
            cell[key] = byAxles(byAxle);
          }
        }
      }
    }
  }
  return { rates, names };
}

/** Pure: the US 301 calculator (get(url) → HTML) → { rates: { entry: { exit: { ezpass, video: cents[6] } } } } with node ids from US301_NODES. */
export function us301Rates(get) {
  const rates = {};
  for (const code of US301_ENTRIES) {
    const [id] = US301_CODES[code];
    const exits = parseUs301Exits(get(us301Url({ entry: code, exit: -1, vehicle: 5 })));
    for (const x of exits) {
      const to = US301_CODES[x.id]?.[0];
      if (!to) throw new Error(`DelDOT US 301: unknown exit ${x.id} (${x.name})`);
      const per = { ezpass: {}, video: {} };
      for (const [vehicle, axles] of Object.entries(VEHICLES)) {
        const r = parseUs301Rate(get(us301Url({ entry: code, exit: x.id, vehicle })));
        per.ezpass[axles] = r.ezpass;
        per.video[axles] = r.video;
      }
      ((rates[id] ??= {})[to] = { ezpass: byAxles(per.ezpass), video: byAxles(per.video) });
    }
  }
  return { rates };
}

/** Calculator codes → [node id, direction]; the nodes are listed in US301_NODES (OpenStreetMap, 2026-12-14). */
const US301_CODES = {
  121: ['Stateline'], 122: ['2'], 123: ['5'], 124: ['9'], 125: ['2'], 126: ['5'], 127: ['9'], 128: ['SR 1'],
  129: ['SR 1'], 130: ['9'], 131: ['5'], 132: ['2'], 133: ['9'], 134: ['5'], 135: ['2'], 136: ['Stateline'],
};
/** Entry interchanges of the calculator (121–124 northbound from the Maryland line, 129–132 southbound from SR 1); 125–128 and 133–136 are exits only. */
const US301_ENTRIES = [121, 122, 123, 124, 129, 130, 131, 132];
const R = 'US 301';
/** Interchanges, in driving order from the Maryland line: ids are the exit numbers where signed (OSM refs 2, 5, 9). */
export const US301_NODES = [
  ['Stateline', 'DE/MD Stateline', [[-75.7997, 39.3846]]],
  ['2', 'Levels Road', [[-75.74877, 39.448321], [-75.75471, 39.441861]]],
  ['5', 'Summit Bridge Road', [[-75.723623, 39.481136], [-75.719255, 39.487776]]],
  ['9', 'Jamison Corner Road', [[-75.685712, 39.523101]]],
  ['SR 1', 'SR 1', [[-75.6502, 39.5295]]],
].map(([id, name, at], i) => ({ id, name, road: R, mp: i, at }));

/** Facility parts shared by both roads. */
const bands = { zone: ZONE, peak: { weekdays: [], weekendAllDay: true, byDay: BY_DAY }, basis: 'time of entry (weekend: Friday 7:00 pm to Sunday 11:00 pm)' };
const weekendStep = { key: 'ezpass-we', label: 'E-ZPass, weekend', weekdays: [], weekends: [['00:00', '24:00']], byDay: BY_DAY };

export function sr1Facility(ctx, get, sources) {
  const { rates, names } = sr1Rates(get);
  const ids = new Set(Object.entries(rates).flatMap(([en, row]) => [en, ...Object.keys(row)]));
  for (const id of ids) if (!SR1_AT[id]) throw new Error(`DelDOT SR 1: no position for interchange ${id}`);
  const nodes = Object.keys(SR1_AT)
    .filter((id) => ids.has(id))
    .map((id) => ({ id, name: names[id] ?? names[id.replace(/[AB]$/, '')] ?? `Exit ${id}`, road: 'SR 1', mp: parseInt(id, 10), at: SR1_AT[id] }));
  const version = { id: '2025', from: FROM, to: null, sources, rates };
  return {
    id: 'deldot-sr1',
    name: 'Delaware SR 1 toll road',
    operator: OPERATOR,
    states: ['DE'],
    fhwaIds: [29],
    kind: 'ticket',
    status: 'verified',
    roads: ['SR 1', 'DE 1', 'Delaware 1', 'Korean War Veterans Memorial Highway', 'Dover Toll Plaza', 'Biddles Toll Plaza'],
    vehicleClass: { scheme: 'axles', note: '2 to 6 axles (trailer axles included); 7 axles not published' },
    payments: {
      ezpass: {
        key: 'cash-we',
        label: 'E-ZPass from another state: cash rate',
        offPeak: { key: 'cash-wd', agencies: ['*'], label: 'Cash rate, weekday' },
        issuers: [{ agencies: ['DE'], key: 'ezpass-wd', label: 'Delaware E-ZPass account', zone: ZONE, steps: [weekendStep] }],
      },
      plate: { key: 'cash-we', label: 'Cash rate (no plate or video rate is published)', offPeak: { key: 'cash-wd', agencies: ['*'], label: 'Cash rate, weekday' } },
      cash: { key: 'cash-we', label: 'Cash (weekend)', offPeak: { key: 'cash-wd', agencies: ['*'], label: 'Cash, weekday' } },
    },
    accepts: ['e-zpass'],
    timeBands: bands,
    nodes,
    notes: [
      'Each pair is the whole trip: the Dover and Biddles mainline plazas plus any entry or exit ramp toll (DelDOT SR 1 grid).',
      'Only a Delaware E-ZPass account gets the E-ZPass rate; cash and E-ZPass from other states pay the cash rate (DelDOT, from 2025-08-15). The frequent user plan is not modelled.',
      'The weekend rate runs from Friday 7:00 pm to Sunday 11:00 pm, by the time of entry.',
      'The southbound entry "165 (I-95N)" is placed at both 165A and 165B.',
      'A trip the grid lists but prints as blank (the calculator says N/A) crosses neither plaza nor a ramp toll, so it is priced $0: only the Dover and Biddles Corner plazas and the Scarborough Road, Boyd\'s Corner and South Smyrna ramps charge on SR 1.',
    ],
    sources,
    verified: ctx.today,
    versions: [version],
  };
}

export function us301Facility(ctx, get, sources) {
  const { rates } = us301Rates(get);
  return {
    id: 'deldot-us301',
    name: 'US 301 toll road (Delaware)',
    operator: OPERATOR,
    states: ['DE'],
    fhwaIds: [],
    extraIds: ['X-10'],
    kind: 'ticket',
    status: 'verified',
    roads: ['US 301', 'US-301', 'Blue Star Memorial Highway', 'US 301 Toll First Responders Memorial Highway'],
    vehicleClass: { scheme: 'axles', note: '2 to 6 axles (trailer axles included); 7 axles not published' },
    payments: {
      ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
      plate: { key: 'video', label: 'Video toll' },
      cash: { key: 'video', label: 'Video toll (all-electronic: no cash)' },
    },
    accepts: ['e-zpass'],
    nodes: US301_NODES,
    notes: [
      'All-electronic: E-ZPass of any issuer, or a video toll (1.2 × the E-ZPass rate). The same rates apply on weekdays and weekends.',
      'Charged by entry and exit (DE/MD line, Levels Road, Summit Bridge Road, Jamison Corner Road, SR 1), both directions.',
    ],
    sources,
    verified: ctx.today,
    versions: [{ id: '2025', from: FROM, to: null, sources, rates }],
  };
}
