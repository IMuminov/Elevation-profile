// Maine Turnpike (FHWA 90), Maine Turnpike Authority: I-95 from York to Augusta.
//
// Source (official): the MTA "Toll Rates" page (https://www.maineturnpike.com/traveler-services/tolls) links one
// "Toll Rate Chart" PDF per class and payment (E-ZPass, Cash), each an entrance x exit matrix ("select entrance
// location from the column on left, follow line across to exit location"), "Above rates effective November 1, 2021".
// The PDF links carry a changing attachment id, so the build reads them from the page on every refresh.
// Classes (page): 2 = two-axle six-tire, 3 = three axles, 4 = four axles, 5 = five axles, 6 = six or more axles; a
// 5-axle tractor-trailer is Class 5; 7 axles pay Class 6. Classes 1, 7 and 8 (cars, cars with trailers) are not read.
// Columns: E-ZPass ("Discounted E-ZPass rates are for Maine Turnpike Class 1 E-ZPass Account Holders only", so the
// commercial E-ZPass chart applies to every issuer) and Cash. No plate-billing rate is published: plate uses Cash.
// Ticket road: barrier plazas at York (mile 7), New Gloucester (67) and West Gardiner (about 100) plus ramp tolls; the
// chart prices every entrance -> exit pair. "67 New Gloucester" is the mainline plaza (rows 75-86: "Entering Toll Paid
// at New Gloucester"), so node 67 sits on the plaza. Node 7 includes the York plaza (traffic from New Hampshire).
// Exit 103 (Gardiner, I-295): the charts give only the 103 ramp itself; a trip that continues past 103 on I-95 passes
// no plaza north of West Gardiner, so it is priced as the 102 pair and marked as an estimate (see DECISIONS T1-C).
// A new schedule: the effective date is parsed from the PDFs; add a version to SRC.versions with that date.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Maine Turnpike Authority',
  page: 'https://www.maineturnpike.com/traveler-services/tolls',
  base: 'https://www.maineturnpike.com',
  versions: [{ id: '2021', from: '2021-11-01T00:00:00-04:00', to: null, printed: 'November 1, 2021' }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '2', axles: [2], note: 'Class 2: two-axle six-tire' },
    { id: '3', axles: [3] },
    { id: '4', axles: [4] },
    { id: '5', axles: [5] },
    { id: '6', axles: [6, 7], note: 'Class 6: six or more axles' },
  ],
};
const CLASS_OF = axleMap(CLASSES);
const CHARTS = { ezpass: 'E-ZPassRateChartAllClasses', cash: 'CashRateChartAllClasses' };

/** Pure: the toll page HTML → { ezpass: { 2: url, … 6 }, cash: { … } } (absolute PDF urls). */
export function chartLinks(html) {
  const out = {};
  for (const [pay, name] of Object.entries(CHARTS)) {
    for (const cls of ['2', '3', '4', '5', '6']) {
      const m = html.match(new RegExp(`href="(/getattachment/[^"]*/${name}-\\d+_Part${cls}\\.pdf)"`));
      if (!m) throw new Error(`Maine Turnpike toll page: no ${pay} chart for class ${cls}`);
      (out[pay] ??= {})[cls] = SRC.base + m[1];
    }
  }
  return out;
}

const WORD = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g;

/**
 * Pure: `pdftotext -bbox` output of one chart → { title, effective, rates: { entry: { exit: cents } } }. The exit
 * numbers stand in the "Plaza Mile Marker" header row, the entry numbers in the left column; each rate cell belongs
 * to the nearest of each. Throws when a cell cannot be placed or the header is missing.
 */
export function parseChart(bbox) {
  const words = [...bbox.matchAll(WORD)].map((m) => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: m[5] }));
  const marker = words.find((w) => w.t === 'Marker');
  if (!marker) throw new Error('Maine Turnpike chart: "Plaza Mile Marker" header not found');
  const cx = (w) => (w.x0 + w.x1) / 2;
  const cy = (w) => (w.y0 + w.y1) / 2;
  const cols = words.filter((w) => Math.abs(w.y0 - marker.y0) < 3 && w.x0 > marker.x1 + 20 && /^\d+$/.test(w.t));
  const rows = words.filter((w) => w.x1 < marker.x0 && w.y0 > marker.y1 + 3 && /^\d+$/.test(w.t));
  if (cols.length < 15 || rows.length < 15) throw new Error(`Maine Turnpike chart: ${cols.length} exits, ${rows.length} entrances`);
  const rates = {};
  for (const v of words.filter((w) => w.y0 > marker.y1 + 3 && /^\d+\.\d\d$/.test(w.t))) {
    const c = cols.reduce((a, b) => (Math.abs(cx(b) - cx(v)) < Math.abs(cx(a) - cx(v)) ? b : a));
    const r = rows.reduce((a, b) => (Math.abs(cy(b) - cy(v)) < Math.abs(cy(a) - cy(v)) ? b : a));
    if (Math.abs(cx(c) - cx(v)) > 10 || Math.abs(cy(r) - cy(v)) > 6) throw new Error(`Maine Turnpike chart: cell ${v.t} at ${cx(v)},${cy(v)} is off the grid`);
    (rates[r.t] ??= {})[c.t] = Math.round(Number(v.t) * 100);
  }
  const text = words.map((w) => w.t).join(' ');
  const effective = text.match(/rates effective (\w+ \d+, \d{4})/)?.[1] ?? null;
  const title = text.match(/(E-ZPass|Cash) Toll Rate Chart - Class (\d)/);
  return { title: title ? { pay: title[1], cls: title[2] } : null, effective, rates };
}

/**
 * Pure: charts { ezpass: { cls: parsed }, cash: { … } } → { rates: { entry: { exit: { ezpass: cents[6], cash } } },
 * estimated } with the exit-103 continuation (see the header) filled in from the 102 pairs as estimates.
 */
export function allRates(charts) {
  const rates = {};
  const pairs = new Set();
  for (const byClass of Object.values(charts)) for (const c of Object.values(byClass)) for (const [en, row] of Object.entries(c.rates)) for (const ex of Object.keys(row)) pairs.add(`${en}>${ex}`);
  for (const p of pairs) {
    const [en, ex] = p.split('>');
    (rates[en] ??= {})[ex] = Object.fromEntries(
      Object.entries(charts).map(([pay, byClass]) => [pay, AXLES.map((a) => byClass[CLASS_OF[a]].rates[en]?.[ex] ?? null)]),
    );
  }
  const estimated = {};
  const copy = (en, ex, fromEn, fromEx) => {
    if (en === ex || rates[en]?.[ex] || !rates[fromEn]?.[fromEx]) return;
    (rates[en] ??= {})[ex] = structuredClone(rates[fromEn][fromEx]);
    (estimated[en] ??= []).push(ex);
  };
  for (const en of Object.keys(rates)) copy(en, '103', en, '102');
  for (const ex of Object.keys(rates['102'] ?? {})) copy('103', ex, '102', ex);
  return { rates, estimated };
}

const ROAD = 'Maine Turnpike';
/**
 * Interchanges (number = milepost). Positions: OpenStreetMap motorway_junction nodes on I-95 (Overpass, 2026-12-14),
 * both carriageways where mapped; 7 adds the York mainline plaza, 67 is the New Gloucester mainline plaza.
 */
export const NODES = [
  ['7', 'York', [[-70.670646, 43.15417], [-70.661932, 43.158523], [-70.648489, 43.180372]]],
  ['19', 'Wells', [[-70.606951, 43.325198], [-70.605274, 43.328673]]],
  ['25', 'Kennebunk', [[-70.561385, 43.406931], [-70.557246, 43.414815]]],
  ['32', 'Biddeford', [[-70.496222, 43.484203], [-70.50217, 43.477555]]],
  ['35', 'Saco/Biddeford', [[-70.465978, 43.517508], [-70.456775, 43.524533]]],
  ['36', 'Saco', [[-70.457719, 43.523464], [-70.446058, 43.534192]]],
  ['42', 'Scarborough', [[-70.375615, 43.601843], [-70.367952, 43.609496]]],
  ['44', 'Portland/I-295', [[-70.353304, 43.623267]]],
  ['45', 'Maine Mall Rd', [[-70.347645, 43.62871], [-70.341448, 43.634937]]],
  ['46', 'Jetport', [[-70.331315, 43.650292], [-70.332393, 43.644642]]],
  ['47', 'Rand Rd', [[-70.331266, 43.667398], [-70.332017, 43.661702]]],
  ['48', 'Riverside St', [[-70.326538, 43.677471], [-70.324626, 43.682121]]],
  ['52', 'Falmouth', [[-70.305424, 43.718966], [-70.305218, 43.720585]]],
  ['53', 'West Falmouth', [[-70.302657, 43.730425], [-70.302526, 43.731734]]],
  ['63', 'Gray', [[-70.333483, 43.879221], [-70.3363, 43.88361]]],
  ['67', 'New Gloucester (mainline plaza)', [[-70.334881, 43.935831]]],
  ['75', 'Auburn', [[-70.271263, 44.036789], [-70.268698, 44.037905]]],
  ['80', 'Lewiston', [[-70.188553, 44.07228], [-70.17981, 44.071296]]],
  ['86', 'Sabattus', [[-70.081116, 44.103627], [-70.091641, 44.097419]]],
  ['102', 'West Gardiner', [[-69.831584, 44.209574]]],
  ['103', 'Gardiner I-295', [[-69.817854, 44.224394]]],
].map(([id, name, at]) => ({ id, name, road: ROAD, mp: Number(id), at }));

function build(ctx) {
  const links = chartLinks(ctx.text(SRC.page));
  const charts = {};
  for (const [pay, byClass] of Object.entries(links)) {
    for (const [cls, url] of Object.entries(byClass)) {
      const c = parseChart(ctx.pdfBbox(url));
      if (!c.title || c.title.cls !== cls || (c.title.pay === 'Cash') !== (pay === 'cash')) throw new Error(`Maine Turnpike: ${url} is not the ${pay} class ${cls} chart`);
      const v = SRC.versions.find((x) => x.printed === c.effective);
      if (!v) throw new Error(`Maine Turnpike: chart ${pay} ${cls} is effective "${c.effective}", not a known version (add it to SRC.versions)`);
      (charts[pay] ??= {})[cls] = c;
    }
  }
  const sources = [{ title: 'Maine Turnpike Authority toll rates and toll rate charts (effective November 1, 2021)', url: SRC.page }];
  return [
    {
      id: 'maine-turnpike',
      name: 'Maine Turnpike',
      operator: SRC.operator,
      states: ['ME'],
      fhwaIds: [90],
      kind: 'ticket',
      status: 'verified',
      roads: [ROAD, 'I 95', 'I-95'],
      vehicleClass: { scheme: 'axles', note: 'Class 2 = two-axle six-tire; Class 3–5 = 3–5 axles; Class 6 = six or more axles' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer; the commercial chart)' },
        plate: { key: 'cash', label: 'Cash rate (no plate-billing rate is published)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      nodes: NODES,
      notes: [
        'Priced by entrance and exit from the official toll rate charts (barrier plazas at York, New Gloucester and West Gardiner, plus ramp tolls).',
        'A trip that continues past exit 103 on I-95 is priced as the exit-102 pair (no plaza north of West Gardiner): an estimate. Leaving onto I-295 at 103 may add the 103 ramp toll.',
        'The Maine Class 1 E-ZPass discount does not apply to trucks; the volume discount program is not modelled.',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({
        id: v.id,
        from: v.from,
        to: v.to,
        sources,
        ...allRates(charts),
        estimateNote: 'Estimate: the chart lists exit 103 only for its ramp; a trip past 103 on I-95 pays the exit-102 toll (no plaza north of West Gardiner)',
      })),
    },
  ];
}

export default {
  id: 'maine-turnpike',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [90],
  sources: [SRC.page],
  // the page carries per-request tokens; the charts are parsed and checked by the fixtures
  volatile: [SRC.page],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // Maine Turnpike toll rate charts, Class 5, effective 2021-11-01 (read 2026-12-14)
    { facility: 'maine-turnpike', entry: '7', exit: '102', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 2680, source: 'E-ZPass chart Class 5: York → West Gardiner $26.80' },
    { facility: 'maine-turnpike', entry: '7', exit: '102', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 3200, source: 'Cash chart Class 5: York → West Gardiner $32.00' },
    { facility: 'maine-turnpike', entry: '7', exit: '19', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 380, source: 'E-ZPass chart Class 5: York → Wells $3.80' },
    { facility: 'maine-turnpike', entry: '102', exit: '75', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 520, source: 'E-ZPass chart Class 5: West Gardiner → Auburn $5.20' },
  ],
};
