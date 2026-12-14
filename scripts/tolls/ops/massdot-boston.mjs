// MassDOT Boston crossings: Ted Williams Tunnel (FHWA 100), Sumner and Callahan tunnels (101), Maurice J. Tobin
// Memorial Bridge (102). All-electronic (EZDriveMA).
//
// Source (official): EZDriveMA's toll calculator page (https://www.ezdrivema.com/TollCalculator), section "Toll Rates
// for Tunnels and Tobin Bridge": two tables, E-ZPass and Pay By Plate MA, columns by vehicle (2-Axle POV, 2-Axle COV,
// 3-Axle … 9-Axle). "Tolls are charged in both directions at tunnels and the Tobin." The page prints no effective date.
// Columns used: the commercial ones (2-Axle COV = a 2-axle truck; 3–7 axles); E-ZPass of any issuer (the Mass/non-Mass
// split applies to passenger cars only), Pay By Plate for plate and cash (no cash lanes).
// Positions: midpoint of each direction's OpenStreetMap tunnel or bridge way (Overpass, 2026-12-14) with its heading.
// The Sumner (into Boston) and Callahan (out of Boston) are one-way tubes: one point each, in their direction. The
// EZDriveMA toll zones (TWE/TWW, STW/CTE, Tobin TLN/TLS/TCN/TCS on the Charlestown ramps) all charge the same rate.
// Hazardous materials: restricted in the Boston tunnels (plan §3); the MassDOT rule itself could not be read
// (mass.gov refuses scripted downloads), so the warning names no detail.
// The Massachusetts Turnpike (FHWA 103) is not priced here: see DECISIONS T1-C.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Massachusetts Department of Transportation (MassDOT)',
  page: 'https://www.ezdrivema.com/TollCalculator',
  zones: 'https://www.ezdrivema.com/About-EZDriveMA/TollZoneLocations',
  /** The page is undated; the version starts on the day the table was first read. */
  versions: [{ id: '2026', from: '2026-12-14T00:00:00-05:00', to: null }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n], ...(n === 2 ? { note: '2-Axle COV (commercial)' } : {}) })),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

const ROWS = { tunnels: /^Sumner\/Callahan Tunnels$/, twt: /^TWT$/, tobin: /^Tobin Bridge$/ };
const cellText = (c) => c.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/**
 * Pure: the calculator page → { ezpass: { tunnels, twt, tobin }, plate: { … } }, each cents for axles 2..7
 * (2 axles = "2-Axle COV"). Throws when a table, a column or a row is missing.
 */
export function parseRates(html) {
  const start = html.indexOf('Toll Rates for Tunnels and Tobin Bridge');
  if (start < 0) throw new Error('EZDriveMA: tunnel and Tobin rate section not found');
  const tables = html
    .slice(start)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .split(/<table/i)
    .slice(1)
    .map((t) => [...t.split(/<\/table>/i)[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => cellText(c[1]))))
    .filter((rows) => rows.some((r) => r.some((c) => /^TWT$/.test(c))));
  if (tables.length !== 2) throw new Error(`EZDriveMA: expected 2 rate tables, found ${tables.length}`);
  const out = {};
  tables.forEach((rows, i) => {
    const head = rows[0];
    const pay = head.some((c) => /Mass E-ZPass/i.test(c)) ? 'ezpass' : 'plate';
    if ((i === 0) !== (pay === 'ezpass')) throw new Error('EZDriveMA: table order changed');
    const col = AXLES.map((a) => head.findIndex((c) => (a === 2 ? /^2-Axle COV$/ : new RegExp(`^${a}-Axle$`)).test(c)));
    if (col.some((c) => c < 0)) throw new Error(`EZDriveMA: ${pay} table columns changed (${head.join(' | ')})`);
    out[pay] = {};
    for (const [key, re] of Object.entries(ROWS)) {
      const r = rows.find((x) => re.test(x[0] ?? ''));
      if (!r) throw new Error(`EZDriveMA: no ${key} row in the ${pay} table`);
      out[pay][key] = col.map((c) => {
        const m = /^\$ ?(\d+\.\d\d)$/.exec(r[c] ?? '');
        if (!m) throw new Error(`EZDriveMA: bad ${key} cell "${r[c]}"`);
        return Math.round(Number(m[1]) * 100);
      });
    }
  });
  return out;
}

const HAZMAT = 'Hazardous materials are restricted in the Boston tunnels (MassDOT); check the hazmat route before carrying placarded loads';
/** [facility id, FHWA row, name, rate row, roads, points [id suffix, label, lng, lat, bearing], hazmat] */
const CROSSINGS = [
  ['massdot-ted-williams-tunnel', 100, 'Ted Williams Tunnel', 'twt', ['Ted Williams Tunnel', 'Massachusetts Turnpike', 'I 90', 'I-90'],
    [['eb', 'eastbound, toward Logan Airport', -71.030126, 42.35112, 30], ['wb', 'westbound, toward South Boston', -71.028342, 42.354269, 205]], true],
  ['massdot-sumner-callahan-tunnels', 101, 'Sumner and Callahan Tunnels', 'tunnels', ['Sumner Tunnel', 'Callahan Tunnel', 'MA 1A', 'MA-1A'],
    [['sumner', 'Sumner Tunnel, into Boston', -71.04679, 42.367968, 229], ['callahan', 'Callahan Tunnel, to East Boston', -71.046475, 42.367815, 49]], true],
  ['massdot-tobin-bridge', 102, 'Maurice J. Tobin Memorial Bridge', 'tobin', ['Tobin Bridge', 'Tobin Memorial Bridge', 'US 1', 'US-1'],
    [['sb', 'southbound, to Boston', -71.051848, 42.380122, 214], ['nb', 'northbound, to Chelsea', -71.051005, 42.381065, 34]], false],
];

function build(ctx) {
  const table = parseRates(ctx.text(SRC.page));
  const sources = [
    { title: 'EZDriveMA toll calculator: toll rates for tunnels and Tobin Bridge', url: SRC.page },
    { title: 'EZDriveMA toll zone locations', url: SRC.zones },
  ];
  return CROSSINGS.map(([id, fhwa, name, row, roads, pts, hazmat]) => ({
    id,
    name,
    operator: SRC.operator,
    states: ['MA'],
    fhwaIds: [fhwa],
    kind: 'point',
    status: 'verified',
    roads,
    vehicleClass: { scheme: 'axles', note: 'Commercial vehicles by axle count (2-Axle COV, 3–9 axles)' },
    payments: {
      ezpass: { key: 'ezpass', label: 'E-ZPass (commercial rate, any issuer)' },
      plate: { key: 'plate', label: 'Pay By Plate MA' },
      cash: { key: 'plate', label: 'Pay By Plate MA (all-electronic: no cash)' },
    },
    accepts: ['e-zpass'],
    ...(hazmat ? { restrictions: { hazmat: HAZMAT } } : {}),
    points: pts.map(([suffix, label, lng, lat, bearing]) => ({ id: `${id}-${suffix}`, name: `${name} (${label})`, at: [lng, lat], bearing })),
    notes: [
      'Tolls are charged in both directions at the tunnels and the Tobin (EZDriveMA). All-electronic: E-ZPass or Pay By Plate.',
      'The rate table prints no effective date; it was read on 2026-12-14.',
      ...(hazmat ? ['Hazardous-materials restrictions apply in the Boston tunnels; their detail (MassDOT, mass.gov) was not readable from the build.'] : []),
    ],
    sources,
    verified: ctx.today,
    versions: SRC.versions.map((v) => ({
      id: v.id,
      from: v.from,
      to: v.to,
      sources,
      rates: Object.fromEntries(pts.map(([suffix]) => [`${id}-${suffix}`, { '*': { ezpass: table.ezpass[row], plate: table.plate[row] } }])),
    })),
  }));
}

export default {
  id: 'massdot-boston',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [100, 101, 102],
  sources: [SRC.page, SRC.zones],
  // ASP.NET page: view state and tokens change on every download
  volatile: [SRC.page],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // EZDriveMA "Toll Rates for Tunnels and Tobin Bridge", read 2026-12-14
    { facility: 'massdot-ted-williams-tunnel', entry: 'massdot-ted-williams-tunnel-wb', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 440, source: 'E-ZPass table: TWT, 5-Axle $4.40' },
    { facility: 'massdot-sumner-callahan-tunnels', entry: 'massdot-sumner-callahan-tunnels-callahan', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 470, source: 'Pay By Plate table: Sumner/Callahan Tunnels, 5-Axle $4.70' },
    { facility: 'massdot-tobin-bridge', entry: 'massdot-tobin-bridge-nb', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 375, source: 'E-ZPass table: Tobin Bridge, 5-Axle $3.75' },
    { facility: 'massdot-tobin-bridge', entry: 'massdot-tobin-bridge-sb', exit: '*', axles: 2, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 255, source: 'Pay By Plate table: Tobin Bridge, 2-Axle COV $2.55' },
  ],
};
