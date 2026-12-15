// Central Florida Expressway Authority (T2-C): SR 408 East-West Expressway (FHWA 53), SR 414 John Land Apopka Expressway (303),
// SR 417 Central Florida GreeneWay (58), SR 429 Western Beltway and Wekiva Parkway, CFX section (addition X-24), SR 453 (X-25),
// SR 528 Beachline Expressway (48) and Beachline East with FDOT's portion (47), SR 538 Poinciana Parkway (X-26), SR 551
// Goldenrod Road Extension (301), SR 522 Osceola Parkway (60).
//
// Sources (official):
//   - "CFX Toll Rates as of July 1, 2026" (one-page PDF linked from cfxway.com/for-travelers/tolls/toll-rates/; the file name
//     changes every July): one row per toll location (mainline plaza or an interchange's tolled ramps), Electronic and Pay By
//     Plate rates for 2, 3, 4 and 5 axles. CFX indexes every July 1 (Customer-First Toll Policy).
//   - CFX's toll calculator data (the `mapData` object on cfxway.com/for-travelers/): every plaza with its coordinates and every
//     interchange with the ramps that carry a toll, per direction, with rates for 2–8 axles. It shows that vehicles with more
//     than five axles pay the 5-axle rate on CFX roads. Osceola Parkway (SR 522, CFX-operated since its transfer) is not in the
//     rate chart: its rates come from the calculator. A few calculator ramp rates are out of date (Mercy Drive, SR 438 plate,
//     SR 520): the chart wins where both exist; Mercy Drive (not in the chart) is left without a rate.
//   - Beachline East (47): CFX's Dallas Main Plaza row is CFX's portion; FTE's Central Florida PDF prints the FDOT portion ($0.28
//     for every class) at the Dallas plaza and the SR 520 ramps (ops/florida-rates.mjs). The calculator's Dallas total ($1.55
//     for 5 axles) = $1.27 + $0.28. The Beachline West plaza is FTE's (its table includes CFX's portion): not here.
// Positions: scripts/tolls/data/cfx-gantries.json (scripts/tolls/cfx-geometry.mjs: OSM gantries assigned to the calculator's
// plazas and tolled interchanges). All-electronic; plazas charge both directions; a ramp toll only where the ramp has a gantry.
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';
import { CALC_PAGE, calcItems, parseMapData } from '../cfx-geometry.mjs';
import { RATE_PAGE as FTE_RATE_PAGE, REGION_PDFS, byAxles as fteByAxles, eastern, isoDate, parseRegion } from './florida-rates.mjs';

const OPERATOR = 'Central Florida Expressway Authority';
const RATE_PAGE = 'https://www.cfxway.com/for-travelers/tolls/toll-rates/';
const FAQ = 'https://www.cfxway.com/faqs/';
const MANUAL = 'https://www.cfxway.com/wp-content/uploads/2026/09/2026-Toll-Facilities-Reference-Manual-08-26-2026-Final.pdf';
const GEOMETRY = 'scripts/tolls/data/cfx-gantries.json';
const FTE_GEOMETRY = 'scripts/tolls/data/florida-gantries.json';

/** facility id → FHWA row or addition, name, road names for the matcher */
const FACILITIES = {
  'cfx-sr408': { fhwa: 53, name: 'East-West Expressway (SR 408)', roads: ['East-West Expressway', 'Spessard L. Holland East-West Expressway', 'SR 408', 'FL 408'] },
  'cfx-sr414': { fhwa: 303, name: 'John Land Apopka Expressway (SR 414)', roads: ['John Land Apopka Expressway', 'Apopka Expressway', 'SR 414', 'FL 414'] },
  'cfx-sr417': { fhwa: 58, name: 'Central Florida GreeneWay (SR 417)', roads: ['Central Florida GreeneWay', 'GreeneWay', 'SR 417', 'FL 417'] },
  'cfx-sr429': { extra: 'X-24', name: 'Western Beltway and Wekiva Parkway, CFX section (SR 429)', roads: ['Western Beltway', 'Daniel Webster Western Beltway', 'Wekiva Parkway', 'SR 429', 'FL 429'] },
  'cfx-sr453': { extra: 'X-25', name: 'SR 453 (CFX)', roads: ['SR 453', 'FL 453'] },
  'cfx-sr528': { fhwa: 48, name: 'Beachline Expressway (SR 528), CFX section', roads: ['Beachline Expressway', 'Martin Andersen Beachline Expressway', 'SR 528', 'FL 528'] },
  'cfx-beachline-east': { fhwa: 47, name: 'Beachline East Expressway (SR 528): Dallas plaza and SR 520 ramps', roads: ['Beachline Expressway', 'Martin Andersen Beachline Expressway', 'SR 528', 'FL 528'] },
  'cfx-sr538': { extra: 'X-26', name: 'Poinciana Parkway (SR 538)', roads: ['Poinciana Parkway', 'SR 538', 'FL 538'] },
  'cfx-sr551': { fhwa: 301, name: 'Goldenrod Road Extension (SR 551)', roads: ['Goldenrod Road', 'SR 551', 'FL 551'] },
  'cfx-sr522': { fhwa: 60, name: 'Osceola Parkway (SR 522)', roads: ['Osceola Parkway', 'West Osceola Parkway', 'SR 522', 'FL 522'] },
};

/**
 * The rate chart's rows, in printed order (footnote letters dropped): label, facility, calculator item ids. Several rows share a
 * label (both John Young Parkways); the order tells them apart. A changed chart fails the build here.
 */
export const ROWS = [
  ['Beachline West Main Plaza (TPK)', null, []], // FTE's (its table includes CFX's portion)
  ['Boggy Creek Road/McCoy Road', 'cfx-sr528', ['1398']],
  ['Conway Road/Tradeport Drive', 'cfx-sr528', ['1399']],
  ['Beachline Main Plaza', 'cfx-sr528', ['440']],
  ['Innovation Way', 'cfx-sr528', ['1403']],
  ['Dallas Blvd.', 'cfx-sr528', ['1404']],
  ['Dallas Main Plaza', 'cfx-beachline-east', ['441']],
  ['Good Homes Road', 'cfx-sr408', ['1415']],
  ['Hiawassee Main Plaza', 'cfx-sr408', ['442']],
  ['Hiawassee Road', 'cfx-sr408', ['1416']],
  ['Pine Hills Main Plaza', 'cfx-sr408', ['443']],
  ['Old Winter Garden Road', 'cfx-sr408', ['1439']],
  ['John Young Parkway (S.R. 423)', 'cfx-sr408', ['1420']],
  ['Orange Blossom Trail', 'cfx-sr408', ['1422']],
  ['Mills Avenue', 'cfx-sr408', ['1425']],
  ['Bumby Avenue', 'cfx-sr408', ['1426']],
  ['Conway Road', 'cfx-sr408', ['1428']],
  ['Andes/Semoran Blvd.', 'cfx-sr408', ['1429']],
  ['Conway Main Plaza', 'cfx-sr408', ['446']],
  ['Semoran Blvd. (S.R. 436)', 'cfx-sr408', ['1437']],
  ['Dean Road', 'cfx-sr408', ['1433']],
  ['Dean Main Plaza', 'cfx-sr408', ['445']],
  ['Rouse Road', 'cfx-sr408', ['1434']],
  ['John Young Main Plaza', 'cfx-sr417', ['449']],
  ['John Young Parkway (S.R. 423)', 'cfx-sr417', ['1450']],
  ['Orange Blossom Trail', 'cfx-sr417', ['1451']],
  ['Landstar Boulevard', 'cfx-sr417', ['1453']],
  ['Boggy Creek Main Plaza', 'cfx-sr417', ['450']],
  // the calculator's "Boggy Creek Rd." interchange holds both: the airport's South Access Road ramps and Boggy Creek Road's (same rate)
  ["South Access Rd/Int'l Airport", 'cfx-sr417', ['1454']],
  ['Boggy Creek Road', 'cfx-sr417', ['1454']],
  ['Lake Nona Blvd.', 'cfx-sr417', ['1455']],
  ['Narcoossee Road', 'cfx-sr417', ['1456']],
  ['Moss Park Road', 'cfx-sr417', ['1457']],
  ['Dowden Road', 'cfx-sr417', ['1458']], // the calculator's "Innovation Way" interchange
  ['Lee Vista Blvd.', 'cfx-sr417', ['1459']],
  ['Curry Ford Main Plaza', 'cfx-sr417', ['451']],
  ['Curry Ford Road (S.R. 552)', 'cfx-sr417', ['1460']],
  ['Colonial Drive (S.R. 50)', 'cfx-sr417', ['1461']],
  ['University Main Plaza', 'cfx-sr417', ['452']],
  ['University Blvd.', 'cfx-sr417', ['1462']],
  ['Schofield Road', 'cfx-sr429', ['1387']],
  ['New Independence Parkway', 'cfx-sr429', ['1386']],
  ['Independence Main Plaza', 'cfx-sr429', ['436']],
  ['Stoneybrook Parkway', 'cfx-sr429', ['1519']],
  ['C.R. 535', 'cfx-sr429', ['1385']], // Winter Garden Vineland Road
  ['S.R. 438', 'cfx-sr429', ['1383']], // Plant Street
  ['West Road', 'cfx-sr429', ['1382']],
  ['Forest Lake Main Plaza', 'cfx-sr429', ['435']],
  ['C.R. 437A', 'cfx-sr429', ['1381']], // Ocoee Apopka Road
  ['Ponkan Main Plaza', 'cfx-sr429', ['434']],
  ['Mt. Plymouth Main Plaza', 'cfx-sr429', ['432']],
  ['Coral Hills Main Plaza', 'cfx-sr414', ['447']],
  ['Keene Road', 'cfx-sr414', ['1441']],
  ['Hiawassee Road', 'cfx-sr414', ['1442']],
  ['Coronado Main Plaza', 'cfx-sr453', ['438']],
  ['Marigold Main Plaza', 'cfx-sr538', ['456']],
  ['Koa Main Plaza', 'cfx-sr538', ['457']],
  ['Goldenrod Main Plaza', 'cfx-sr551', ['454']],
];

/** Calculator items with a gantry but no row in the chart: [facility, rates from the calculator?] */
const CALC_ONLY = {
  1419: ['cfx-sr408', false], // Mercy Drive eastbound on-ramp: the calculator's rate is out of date (plate not 2× E-PASS); no chart row
  455: ['cfx-sr522', true], // Shingle Creek (Osceola Parkway)
  1474: ['cfx-sr522', true], // Poinciana Boulevard ramps (Osceola Parkway)
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7], note: 'the 5-axle rate (CFX toll calculator)' }]),
};
axleMap(CLASSES);

const MONEY = /\$(\d+\.\d\d)/g;

/** Pure: the rate chart's text → { effective: 'YYYY-MM-DD', rows: [{ label, electronic: [2..5], plate: [2..5] }] } (cents). */
export function parseChart(text) {
  const eff = text.match(/CFX Toll Rates as of\s+([A-Z][a-z]+\s*\d{1,2},\s*\d{4})/);
  if (!eff) throw new Error('CFX chart: no "CFX Toll Rates as of <date>" title');
  const rows = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const vals = [...line.matchAll(MONEY)];
    if (!vals.length) continue;
    if (vals.length !== 8) throw new Error(`CFX chart: bad row "${line.trim()}"`);
    const label = line
      .slice(0, vals[0].index)
      .trim()
      .replace(/^(?:SR\s*\d+\s+)/, '')
      .replace(/\s+[A-D]$/, '')
      .replace(/\s+/g, ' ');
    const c = vals.map((m) => cents(m[1]));
    rows.push({ label, electronic: c.slice(0, 4), plate: c.slice(4, 8) });
  }
  return { effective: isoDate(eff[1]), rows };
}

/** Pure: chart rows → the same rows tagged with ROWS' facility and calculator ids; fails if the chart's rows changed. */
export function tagRows(rows) {
  if (rows.length !== ROWS.length || rows.some((r, i) => r.label !== ROWS[i][0])) {
    const got = rows.map((r) => r.label);
    const want = ROWS.map((r) => r[0]);
    const diff = got.filter((l, i) => l !== want[i]).slice(0, 5);
    throw new Error(`CFX chart: rows changed (${rows.length} rows, expected ${ROWS.length}; first differences: ${diff.join(' | ')})`);
  }
  return rows.map((r, i) => ({ ...r, facility: ROWS[i][1], items: ROWS[i][2] }));
}

/** [2, 3, 4, 5] cents → axles 2–7 (more than five axles pay the 5-axle rate). */
export const byAxles = (v) => [...v, v[3], v[3]];

/** The rate chart's PDF on CFX's rate page (the name changes every July). */
export function chartUrl(page) {
  const m = page.match(/href="([^"]*CFX-Toll-Rates[^"]*\.pdf)"/i);
  if (!m) throw new Error(`CFX: no toll rate chart PDF on ${RATE_PAGE}`);
  return new URL(m[1], RATE_PAGE).href;
}

function build(ctx) {
  const pdf = chartUrl(ctx.text(RATE_PAGE));
  const chart = parseChart(ctx.pdfPages(pdf).join('\n'));
  const rows = tagRows(chart.rows);
  const calc = new Map(calcItems(parseMapData(ctx.text(CALC_PAGE))).map((x) => [x.id, x]));
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  // FDOT's portion of Beachline East (FTE's Central Florida PDF) and the SR 520 ramp gantries placed for it (florida-geometry.mjs)
  const fteLinks = [...ctx.text(FTE_RATE_PAGE).matchAll(/href="([^"]+\.pdf)"/g)].map((m) => m[1]);
  const ftePdf = fteLinks.find((u) => REGION_PDFS.find(([id]) => id === 'central')[1].test(u) && !/West-Central|South-Central/i.test(u));
  if (!ftePdf) throw new Error('CFX: no Central Florida PDF on the FTE rate page (Beachline East FDOT portion)');
  const east = parseRegion(ctx.pdfPages(ftePdf).join('\n')).filter((t) => t.facility === 'fl-beachline-east');
  const fdotRow = (re) => {
    const r = east.flatMap((t) => t.rows.map((x) => ({ ...x, effective: t.effective }))).find((x) => re.test(x.label));
    if (!r) throw new Error(`CFX: no FDOT Beachline East row ${re}`);
    return r;
  };
  const fdotDallas = fdotRow(/DALLAS PLAZA/);
  const fdot520 = fdotRow(/SR 520/);
  const sr520 = JSON.parse(readFileSync(FTE_GEOMETRY, 'utf8'))['fl-beachline-east']?.[fdot520.label];
  if (!sr520?.points.length) throw new Error('CFX: no SR 520 ramp gantries in florida-gantries.json');

  const sources = [
    { title: 'CFX toll rates (rate chart PDF linked here)', url: RATE_PAGE },
    { title: `Toll rate chart: ${pdf.split('/').pop()}`, url: pdf },
    { title: 'CFX toll calculator (plazas, tolled ramps per direction, rates for more than five axles)', url: CALC_PAGE },
    { title: 'CFX Toll Facilities Reference Manual', url: MANUAL },
    { title: 'CFX FAQ: accepted transponders (E-ZPass charged the electronic rate)', url: FAQ },
  ];
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const fac = Object.fromEntries(Object.keys(FACILITIES).map((id) => [id, { points: [], rates: {}, unplaced: [], unpriced: [], calcOnly: [] }]));
  const place = (id, itemId, label, rate) => {
    const g = geometry[itemId];
    const f = fac[id];
    if (!g?.points.length) {
      f.unplaced.push(label);
      return;
    }
    const plaza = g.kind === 'plaza';
    g.points.forEach((p, i) => {
      const pid = `${id}-${slug(label)}-${i + 1}`;
      if (f.points.some((q) => q.id === pid)) return; // two chart rows on one calculator interchange (Boggy Creek Road / South Access Road)
      f.points.push({ id: pid, name: `${label}${plaza ? '' : ' (ramp)'}`, at: p.at, bearing: p.bearing, radiusM: p.radiusM });
      if (rate) f.rates[pid] = { '*': rate };
    });
    if (!rate) f.unpriced.push(label);
  };
  const seen = new Set();
  for (const r of rows) {
    if (!r.facility) continue;
    for (const item of r.items) {
      if (!calc.has(item)) throw new Error(`CFX: calculator item ${item} ("${r.label}") is gone; re-run scripts/tolls/cfx-geometry.mjs`);
      if (seen.has(item)) continue;
      seen.add(item);
      let electronic = r.electronic;
      let plate = r.plate;
      if (r.facility === 'cfx-beachline-east') {
        electronic = electronic.map((c, i) => c + fdotDallas.sunpass[i]);
        plate = plate.map((c, i) => c + fdotDallas.plate[i]);
      }
      const label = r.facility === 'cfx-beachline-east' ? 'Dallas Main Plaza (CFX + FDOT portions)' : r.label === "South Access Rd/Int'l Airport" ? "Boggy Creek Road / South Access Road (Int'l Airport)" : r.label;
      place(r.facility, item, label, { electronic: byAxles(electronic), plate: byAxles(plate) });
    }
  }
  for (const [item, [id, useCalc]] of Object.entries(CALC_ONLY)) {
    const x = calc.get(item);
    if (!x) throw new Error(`CFX: calculator item ${item} is gone`);
    if (!useCalc) {
      place(id, item, x.name, null);
      continue;
    }
    const pick = (k) => {
      const all = x.kind === 'plaza' ? x.prices.map((p) => p[`${k === 'plate' ? 'paybyplate' : 'epass'}_price`].map(Number)) : x.ramps.map((p) => p[k]);
      const a = all[0].map((v) => Math.round(v * 100));
      if (all.some((b) => b.some((v, i) => Math.round(v * 100) !== a[i]))) throw new Error(`CFX: calculator rates of ${x.name} differ by ramp or direction`);
      return a.slice(0, 6); // 2–7 axles
    };
    fac[id].calcOnly.push(x.name);
    place(id, item, x.name, { electronic: pick('epass'), plate: pick('plate') });
  }
  // SR 520 ramps: FDOT portion only (CFX prints no SR 520 toll; its calculator total there is FDOT's)
  sr520.points.forEach((p, i) => {
    const pid = `cfx-beachline-east-sr-520-${i + 1}`;
    fac['cfx-beachline-east'].points.push({ id: pid, name: 'SR 520 (ramp, FDOT portion)', at: p.at, bearing: p.bearing, radiusM: p.radiusM });
    fac['cfx-beachline-east'].rates[pid] = { '*': { electronic: fteByAxles(fdot520.sunpass), plate: fteByAxles(fdot520.plate) } };
  });

  const out = [];
  for (const [id, f] of Object.entries(FACILITIES)) {
    const x = fac[id];
    if (!x.points.length) throw new Error(`CFX: no points for ${id}`);
    const dates = id === 'cfx-beachline-east' ? [chart.effective, fdotDallas.effective, fdot520.effective].sort() : [chart.effective];
    const from = dates.at(-1);
    const facSources = id === 'cfx-beachline-east' ? [...sources, { title: "FDOT portion: Florida's Turnpike Enterprise toll rates (Central Florida PDF)", url: ftePdf }] : sources;
    out.push({
      id,
      name: f.name,
      operator: id === 'cfx-beachline-east' ? `${OPERATOR} and Florida's Turnpike Enterprise (FDOT)` : OPERATOR,
      states: ['FL'],
      fhwaIds: f.fhwa ? [f.fhwa] : [],
      ...(f.extra ? { extraIds: [f.extra] } : {}),
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–5 axles; more than five axles pay the 5-axle rate' },
      payments: {
        ezpass: { key: 'electronic', label: 'Electronic rate (E-PASS, SunPass, E-ZPass and other accepted transponders)' },
        plate: { key: 'plate', label: 'Pay By Plate' },
        cash: { key: 'plate', label: 'Pay By Plate (cashless: no cash)' },
      },
      accepts: ['sunpass', 'e-zpass', 'peach-pass', 'nc-quickpass'],
      points: x.points,
      notes: [
        'All-electronic: a mainline plaza charges both directions; a ramp toll only on the ramps that carry a gantry (CFX lists them per direction).',
        ...(rows.some((r) => r.facility === id) ? [`Rates from CFX's toll rate chart as of ${chart.effective}${id === 'cfx-beachline-east' ? ` plus FDOT's portion (FTE, from ${fdotDallas.effective})` : ''}.`] : []),
        ...(x.calcOnly.length ? [`Not in the rate chart, rates from CFX's toll calculator: ${x.calcOnly.join(', ')}.`] : []),
        ...(x.unpriced.length ? [`Toll locations with no published rate (Rate unavailable): ${x.unpriced.join(', ')}.`] : []),
        ...(x.unplaced.length ? [`Toll locations with no gantry on the map (not detected): ${x.unplaced.join(', ')}.`] : []),
        ...(id === 'cfx-sr528' ? ["The Beachline West plaza is Florida's Turnpike's (its toll includes CFX's portion). The McCoy Road and Jetport Drive rebate gantries are not modelled."] : []),
        ...(id === 'cfx-beachline-east' ? ["Dallas plaza: CFX's portion plus FDOT's ($0.28 for every class); SR 520 ramps: FDOT's portion only."] : []),
        ...(id === 'cfx-sr429' ? ["Seidel Road to I-4 is FDOT's Western Beltway Part C; east of CFX's Mount Plymouth gantry the Wekiva Parkway is FDOT's (both in Florida's Turnpike's facilities)."] : []),
      ],
      sources: facSources,
      verified: ctx.today,
      versions: [{ id: from, from: eastern(from), to: null, sources: facSources, rates: x.rates }],
    });
  }
  return out;
}

export default {
  id: 'cfx',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: Object.values(FACILITIES).flatMap((f) => (f.fhwa ? [f.fhwa] : [])),
  sources: [RATE_PAGE, CALC_PAGE],
  /** the calculator page carries live alerts and camera tokens; the chart PDF's name changes every July */
  volatile: [RATE_PAGE, CALC_PAGE],
  versions: () => ['chart'],
  classes: CLASSES,
  build,
  fixtures: [
    // printed cells of "CFX Toll Rates as of July 1, 2026" (read 2026-12-15)
    { facility: 'cfx-sr408', entry: 'cfx-sr408-dean-main-plaza-1', exit: '*', axles: 5, pay: 'electronic', at: '2026-12-15T12:00:00-05:00', cents: 311, source: 'CFX chart July 1, 2026: SR 408 Dean Main Plaza, 5 axles Electronic $3.11' },
    { facility: 'cfx-sr417', entry: 'cfx-sr417-john-young-main-plaza-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 756, source: 'CFX chart July 1, 2026: SR 417 John Young Main Plaza, 5 axles Pay By Plate $7.56' },
    { facility: 'cfx-sr429', entry: 'cfx-sr429-independence-main-plaza-1', exit: '*', axles: 6, pay: 'electronic', at: '2026-12-15T12:00:00-05:00', cents: 378, source: 'CFX chart: SR 429 Independence Main Plaza, 5 axles $3.78; the calculator charges 6 axles the same' },
    { facility: 'cfx-sr538', entry: 'cfx-sr538-marigold-main-plaza-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 1116, source: 'CFX chart July 1, 2026: SR 538 Marigold Main Plaza, 5 axles Pay By Plate $11.16' },
    { facility: 'cfx-beachline-east', entry: 'cfx-beachline-east-dallas-main-plaza-cfx-fdot-portions-1', exit: '*', axles: 5, pay: 'electronic', at: '2026-12-15T12:00:00-05:00', cents: 155, source: "CFX chart: Dallas Main Plaza 5 axles $1.27 + FTE Central Florida: Dallas Plaza (FDOT Portion) $0.28 = $1.55 (CFX's calculator total)" },
  ],
};
