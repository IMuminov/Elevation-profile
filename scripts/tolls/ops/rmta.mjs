// Richmond Metropolitan Transportation Authority (T2-E): Downtown Expressway (VA 195, FHWA 277) and the RMTA's Powhite
// Parkway (VA 76 from the Chippenham Parkway to the Downtown Expressway; FHWA lacks it: addition X-30). The Boulevard
// Bridge (FHWA 272) carries a 7,500 lb limit and is recorded as trucks-prohibited in the inventory.
//
// Source (official, read 2026-12-15): rmtaonline.org "Toll Rates", parsed on every refresh: per toll point a table
// Out-of-State E-ZPass | Virginia E-ZPass | Pay-By-Plate (Downtown Expressway Mainline: "Cash + Out-of-State E-ZPass")
// for Two … Five Axle (5 axles: Powhite James River $1.30 / $1.30 / $2.60, Douglasdale Road, Second Street and Eleventh
// Street $1.20 / $1.20 / $2.40, Downtown Expressway Mainline $1.30 / $1.30 / $2.60). Six and more axles are not published
// (-1). All-electronic since February 28, 2026, except cash on the Downtown Expressway mainline (6:30 a.m. – 9 p.m.).
// The page prints no effective date: the version starts on the day it was first read (2026-12-15).
// Payment: Virginia-issued E-ZPass pays the Virginia column (issuer 'VA'), other E-ZPass the out-of-state column;
// plate → Pay-By-Plate; cash → the cash rate at the Downtown mainline, Pay-By-Plate elsewhere.
// Positions (OSM, read 2026-12-15): the AET gantries of the James River plaza and the Downtown Expressway mainline (both
// directions), and the Douglasdale Road, Second Street and Eleventh Street ramp booths.
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'Richmond Metropolitan Transportation Authority (RMTA)';
const PAGE = 'https://www.rmtaonline.org/toll-rates/';
const FROM = '2026-12-15T00:00:00-05:00';
const WORDS = ['Two', 'Three', 'Four', 'Five'];

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const POWHITE = [
  { label: 'Powhite James River', name: 'Powhite Parkway James River plaza', nodes: [[-77.502032, 37.535837, 233], [-77.501936, 37.535634, 53]], radiusM: 30 },
  { label: 'Douglasdale Road', name: 'Powhite Parkway Douglasdale Road ramp', nodes: [[-77.492066, 37.54628, 193], [-77.490303, 37.547614, 309]], radiusM: 15 },
];
const DOWNTOWN = [
  { label: 'Downtown Expressway Mainline', name: 'Downtown Expressway mainline plaza', nodes: [[-77.462066, 37.545238, 295], [-77.46191, 37.544944, 114]], radiusM: 40 },
  { label: 'Second Street', name: 'Downtown Expressway Second Street ramp', nodes: [[-77.445062, 37.539656, 122], [-77.445938, 37.54107, 318]], radiusM: 15 },
  { label: 'Eleventh Street', name: 'Downtown Expressway Eleventh Street ramp', nodes: [[-77.435999, 37.535131, 329], [-77.436975, 37.534786, 120]], radiusM: 15 },
];

/** Pure: the rates page → { [toll point]: { oos, va, plate: cents for 2..5 axles } }. Throws when a point or row is missing. */
export function parsePage(html) {
  const t = pageText(html).replace(/\s+/g, ' ');
  /** @type {Record<string, { oos: number[], va: number[], plate: number[] }>} */
  const out = {};
  for (const label of [...POWHITE, ...DOWNTOWN].map((s) => s.label)) {
    const i = t.indexOf(`${label} `);
    if (i < 0) throw new Error(`RMTA: no "${label}" table`);
    const part = t.slice(i, i + 400);
    if (!/(Out-of-State E-ZPass|Cash \+ Out-of-State E-ZPass) (\| )?Virginia E-ZPass (\| )?Pay-By-Plate/.test(part)) throw new Error(`RMTA: ${label}: columns changed`);
    const rows = WORDS.map((w) => {
      const m = part.match(new RegExp(`${w} Axle (?:\\| )?(\\$[\\d.]+) (?:\\| )?(\\$[\\d.]+) (?:\\| )?(\\$[\\d.]+)`));
      if (!m) throw new Error(`RMTA: ${label}: no ${w} Axle row`);
      return m.slice(1, 4).map(money);
    });
    out[label] = { oos: rows.map((r) => r[0]), va: rows.map((r) => r[1]), plate: rows.map((r) => r[2]) };
  }
  return out;
}

const PAYMENTS = {
  ezpass: { key: 'oos', label: 'E-ZPass (out-of-state)', issuers: [{ agencies: ['VA'], key: 'va', label: 'Virginia E-ZPass' }] },
  plate: { key: 'plate', label: 'Pay-By-Plate' },
  cash: { key: 'cash', label: 'Cash at the Downtown Expressway mainline (6:30 a.m. – 9 p.m.); elsewhere Pay-By-Plate' },
};

function build(ctx) {
  const r = parsePage(ctx.text(PAGE));
  const sources = [{ title: 'RMTA toll rates (Powhite Parkway, Downtown Expressway; read 2026-12-15)', url: PAGE }];
  const six = (a) => [...a, -1, -1];
  const cols = (label) => {
    const x = r[label];
    return { oos: six(x.oos), va: six(x.va), plate: six(x.plate), cash: six(label === 'Downtown Expressway Mainline' ? x.oos : x.plate) };
  };
  const facility = (id, name, fhwa, extra, roads, sites) => {
    const points = plazaPoints(id, sites);
    return {
      id,
      name,
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: fhwa,
      ...(extra ? { extraIds: [extra] } : {}),
      kind: 'point',
      status: 'verified',
      roads,
      vehicleClass: { scheme: 'axles', note: 'Two, Three, Four, Five Axle (six and more not published)' },
      payments: PAYMENTS,
      points: points.map((p) => p.point),
      notes: [
        'Main-line plazas charge both directions; ramp tolls only the vehicles using the ramp.',
        'Virginia E-ZPass pays a discounted two-axle rate; choose "Virginia" as the issuing agency.',
        'The page prints no effective date; the schedule is dated from the day it was first read (2026-12-15).',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2026', from: FROM, to: null, sources, rates: pointRates(points, Object.fromEntries(sites.map((s) => [s.label, cols(s.label)]))) }],
    };
  };
  return [
    facility('rmta-powhite', 'Powhite Parkway (VA 76, RMTA)', [], 'X-30', ['Powhite Parkway', 'VA 76'], POWHITE),
    facility('rmta-downtown', 'Downtown Expressway (VA 195)', [277], null, ['Downtown Expressway', 'VA 195'], DOWNTOWN),
  ];
}

export default {
  id: 'rmta',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [277],
  sources: [PAGE],
  versions: () => ['2026'],
  classes: CLASSES,
  build,
  fixtures: [
    // rmtaonline.org "Toll Rates" (read 2026-12-15)
    { facility: 'rmta-powhite', entry: 'rmta-powhite-powhite-james-river-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 260, source: 'Powhite James River, Five Axle, Pay-By-Plate $2.60' },
    { facility: 'rmta-downtown', entry: 'rmta-downtown-downtown-expressway-mainline-2', exit: '*', axles: 5, pay: 'oos', at: '2026-12-15T12:00:00-05:00', cents: 130, source: 'Downtown Expressway Mainline, Five Axle, Cash + Out-of-State E-ZPass $1.30' },
    { facility: 'rmta-downtown', entry: 'rmta-downtown-eleventh-street-1', exit: '*', axles: 2, pay: 'va', at: '2026-12-15T12:00:00-05:00', cents: 45, source: 'Eleventh Street, Two Axle, Virginia E-ZPass $0.45' },
  ],
};
