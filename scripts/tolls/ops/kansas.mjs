// Kansas Turnpike (FHWA 83), Kansas Turnpike Authority: I-35 / I-335 / I-470 / I-70 from Oklahoma to Bonner Springs.
//
// Two rate versions:
// 1. 2022-02-01 … 2026-09-01: cash fares. MANUAL SOURCE (plan §6.3): ksturnpike.com answers scripted requests with
//    HTTP 403, so the owner saves the official "Cash Rate Chart" (KTA Toll Schedule, "Fares effective February 1, 2022"):
//      save   the PDF to .cache/tolls/kansas/cash-rate-chart.pdf   (site: https://ksturnpike.com, toll rates page)
//    The chart is a triangle per vehicle class (Class 2–9 = 2–9 axles), one grid cell per pair of plazas, listed by plaza
//    number (the exit number): 17 Southern Terminal, 19, 33, 39, 42, 45, 50, 53A/B, 57, 71, 76, 92, 127, 147, 177,
//    182/183, 197, 202, 204, 212, 217 Eastern Terminal. 53A/53B and 182/183 share one row. Only cash is printed.
//    When the chart is not saved in .cache, this version is read back from the published tariff (public/tolls), so a
//    rebuild never loses it.
// 2. from 2026-09-01: cashless, billed per mile at overhead gantries (see the ZONES table below). KTA's "Cashless
//    Per-Mile Toll Rates, effective September 2026" gives per-mile rates; the zone lengths come from KTA's gantry and
//    interchange map (effective July 1, 2024). A zone's transponder toll = miles × the per-mile rate, rounded to the cent
//    (half up); the plate toll = twice the rounded transponder toll (KTA's 2024 zone schedule). Only Class 3 (3 axles)
//    and Class 5 (5 axles, tractor-trailer) were compiled (owner's reference sheet "Kansas Turnpike, Class 3 & Class 5",
//    2026-12-16); other axle counts are unpriced ("Rate unavailable"). See DECISIONS 2026-12-16.
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { AXLES, ManualSourceMissing } from '../lib.mjs';

const URL = 'https://ksturnpike.com';
const CASHLESS_URL = 'https://ksturnpike.com/uploads/misc-documents/Cashless-Toll-Rates-09-2026-V2.pdf';
const MAP_URL = 'https://www.ksturnpike.com/uploads/sliders/KTA-Map---Interchange-and-Gantries.pdf';
/** Cashless per-mile rates start (KTA: "effective September 2026"; the day is not printed, so the 1st). */
export const CASHLESS_FROM = '2026-09-01T00:00:00-05:00';
/** Official per-mile rates in tenths of a cent ($0.068 = 68), transponder (K-TAG or compatible); by axle count. */
export const PER_MILE = { 3: 68, 5: 144 };
/**
 * Billing zones on the mainline, south → east: [from plaza, to plaza, billed miles] (KTA map, July 1, 2024). The I-70
 * branch zone 182 → 183 (2 miles) is left out: plaza 182 stands for both exits, and mainline trips do not pay it.
 */
export const ZONES = [
  ['17', '19', 19], ['19', '33', 14], ['33', '39', 6], ['39', '42', 3], ['42', '45', 3], ['45', '50', 5], ['50', '53', 3],
  ['53', '57', 4], ['57', '71', 14], ['71', '76', 5], ['76', '92', 16], ['92', '127', 35], ['127', '147', 20],
  ['147', '177', 30], ['177', '182', 5], ['182', '197', 15], ['197', '202', 5], ['202', '204', 2], ['204', '212', 8],
  ['212', '217', 25],
];

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: String(n), axles: [n] })),
};
const CLASS_OF = axleMap(CLASSES); // 7 axles = class 7

/** Plaza numbers south → north; 53A/53B and 182/183 are one row each (same fare). */
export const PLAZAS = ['17', '19', '33', '39', '42', '45', '50', '53', '57', '71', '76', '92', '127', '147', '177', '182', '197', '202', '204', '212', '217'];

const WORD = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g;

/**
 * Pure: `pdftotext -bbox` output of the chart → { effective, classes: { 2..9: { entry: { exit: cents } } } } (both
 * directions). In each class block the rows are stacked south-east: row k from the top has k fares, the right-most
 * for plaza 17, then 19, 33 … (the plaza list order); a row belongs to plaza PLAZAS[k]. Throws when a block does not
 * have exactly 210 fares in rows of 1…20.
 */
export function parseChart(bbox) {
  const out = { effective: null, classes: {} };
  for (const page of bbox.split('<page ').slice(1)) {
    const words = [...page.matchAll(WORD)].map((m) => ({ x: (+m[1] + +m[3]) / 2, y: (+m[2] + +m[4]) / 2, t: m[5] }));
    const heads = words.filter((w) => w.t === 'CLASS').sort((a, b) => a.y - b.y);
    const fares = words.filter((w) => /^\d+\.\d\d$/.test(w.t));
    heads.forEach((h, i) => {
      const next = heads[i + 1]?.y ?? Infinity;
      const cls = words.filter((w) => /^[2-9]$/.test(w.t) && Math.abs(w.y - h.y) < 40 && w.x > h.x).sort((a, b) => a.x - b.x)[0]?.t;
      if (!cls) throw new Error('Kansas chart: class number not found');
      const mine = fares.filter((f) => f.y > h.y && f.y < next - 8).sort((a, b) => a.y - b.y);
      const rows = [];
      for (const f of mine) {
        const row = rows.at(-1);
        if (row && Math.abs(row.y - f.y) < 5) row.cells.push(f);
        else rows.push({ y: f.y, cells: [f] });
      }
      if (rows.length !== 20 || rows.some((r, k) => r.cells.length !== k + 1)) throw new Error(`Kansas chart: class ${cls} has rows ${rows.map((r) => r.cells.length).join(',')} (expected 1…20)`);
      const rates = {};
      rows.forEach((r, k) => {
        const plaza = PLAZAS[k + 1];
        r.cells.sort((a, b) => b.x - a.x).forEach((c, j) => {
          const cents = Math.round(Number(c.t) * 100);
          const other = PLAZAS[j];
          (rates[plaza] ??= {})[other] = cents;
          (rates[other] ??= {})[plaza] = cents;
        });
      });
      out.classes[cls] = rates;
    });
    const eff = words.map((w) => w.t).join(' ').match(/effective (\w+) (\d+), (\d{4})/i);
    if (eff) out.effective = `${eff[3]}-${String(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].indexOf(eff[1].toLowerCase()) + 1).padStart(2, '0')}-${eff[2].padStart(2, '0')}`;
  }
  for (const c of [2, 3, 4, 5, 6, 7, 8, 9]) if (!out.classes[c]) throw new Error(`Kansas chart: class ${c} missing`);
  if (!out.effective) throw new Error('Kansas chart: effective date not found');
  return out;
}

/** Pure: parsed chart → { rates: { entry: { exit: { cash: cents × axles 2..7 } } } } for the app's axle counts. */
export function allRates(chart) {
  const rates = {};
  for (const a of PLAZAS) {
    for (const b of PLAZAS) {
      if (a === b) continue;
      (rates[a] ??= {})[b] = { cash: AXLES.map((x) => chart.classes[CLASS_OF[x]][a][b]) };
    }
  }
  return rates;
}

/** Pure: one zone's transponder toll in cents: miles × rate (tenths of a cent), rounded half up. */
export const zoneCents = (miles, perMileTenths) => Math.floor((miles * perMileTenths + 5) / 10);

/**
 * Pure: the cashless trip tolls → { entry: { exit: { ktag: cents × axles 2..7, plate: … } } } (both directions). A trip
 * pays every zone between its two plazas; axle counts without a compiled rate are null (unpriced).
 */
export function cashlessRates() {
  const rates = {};
  for (let i = 0; i < PLAZAS.length; i++) {
    for (let j = 0; j < PLAZAS.length; j++) {
      if (i === j) continue;
      const zones = ZONES.slice(Math.min(i, j), Math.max(i, j));
      const ktag = AXLES.map((x) => (PER_MILE[x] ? zones.reduce((sum, z) => sum + zoneCents(z[2], PER_MILE[x]), 0) : null));
      (rates[PLAZAS[i]] ??= {})[PLAZAS[j]] = { ktag, plate: ktag.map((c) => (c == null ? null : 2 * c)) };
    }
  }
  return rates;
}

/**
 * The published 2022 cash version (compact) → { cash: cents × axles } pairs, or null when it is not in public/tolls.
 * Used when the owner's chart is not saved in .cache, so the cash history survives a rebuild.
 */
function publishedCash() {
  const dir = 'public/tolls';
  if (!existsSync(`${dir}/index.json`)) return null;
  const index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'));
  const region = index.regions.find((r) => r.id === 'plains');
  if (!region || !existsSync(`${dir}/${region.file}`)) return null;
  const f = JSON.parse(readFileSync(`${dir}/${region.file}`, 'utf8')).facilities.find((x) => x.id === 'kansas-turnpike');
  const v = f?.versions.find((x) => x.pay.includes('cash') && x.from.startsWith('2022'));
  if (!v) return null;
  const pi = v.pay.indexOf('cash');
  const rates = {};
  for (const [en, row] of Object.entries(v.rates)) {
    for (const [ex, arr] of Object.entries(row)) {
      const cash = AXLES.map((x) => {
        const c = arr[pi * v.axles.length + v.axles.indexOf(x)];
        return c == null || c < 0 ? null : c;
      });
      (rates[en] ??= {})[ex] = { cash };
    }
  }
  return { effective: v.from.slice(0, 10), rates };
}

/** Plaza = exit number = milepost. Positions: OpenStreetMap motorway_junction nodes (both carriageways) and, for the terminals, the toll booth nodes (Overpass, 2026-12-14). */
export const NODES = [
  ['17', 'Southern Terminal', [[-97.338236, 37.23922], [-97.338395, 37.238967]]],
  ['19', 'Wellington (US-160)', [[-97.340149, 37.276843], [-97.340283, 37.282387]]],
  ['33', 'Mulvane (K-53)', [[-97.322974, 37.475471], [-97.322621, 37.469378]]],
  ['39', 'Haysville-Derby (71st St.)', [[-97.32591, 37.563128], [-97.325732, 37.555222]]],
  ['42', 'Wichita (I-135, I-235, 47th St.)', [[-97.324187, 37.595682], [-97.318577, 37.60358]]],
  ['45', 'Wichita (K-15)', [[-97.289598, 37.62954], [-97.29507, 37.625255]]],
  ['50', 'Wichita (Webb Road)', [[-97.227136, 37.675205], [-97.23496, 37.67391]]],
  ['53', 'Wichita (US-54/400, K-96)', [[-97.185793, 37.68365], [-97.186682, 37.683182], [-97.176839, 37.688942]]],
  ['57', 'Andover (21st Street)', [[-97.10848, 37.721879], [-97.116261, 37.718239]]],
  ['71', 'El Dorado (K-254)', [[-96.899789, 37.821907], [-96.904332, 37.818004]]],
  ['76', 'El Dorado (US-77)', [[-96.849715, 37.873694], [-96.84348, 37.87962]]],
  ['92', 'Cassoday (K-177)', [[-96.630836, 38.053355], [-96.637058, 38.049229]]],
  ['127', 'Emporia (I-35N)', [[-96.239083, 38.412732], [-96.238445, 38.413858]]],
  ['147', 'Council Grove, Osage City (US-56)', [[-96.03227, 38.646485], [-96.029729, 38.649766]]],
  ['177', 'Topeka (I-470W, US-75, Topeka Blvd.)', [[-95.68993, 38.991683], [-95.697425, 38.988601]]],
  ['182', 'Topeka (K-4, I-70; exits 182 and 183)', [[-95.624579, 39.026419], [-95.584549, 39.031687]]],
  ['197', 'Lecompton, Lawrence (K-10)', [[-95.333597, 38.996362], [-95.352091, 38.996991]]],
  ['202', 'Lawrence (US-59S, Iowa St.)', [[-95.260761, 38.990069], [-95.25219, 38.990309]]],
  ['204', 'Lawrence (US-59, US-40)', [[-95.223735, 38.993943], [-95.2346, 38.992745]]],
  ['212', 'Tonganoxie-Eudora (222nd St.)', [[-95.099214, 39.040597], [-95.087099, 39.046563]]],
  ['217', 'Eastern Terminal', [[-95.007915, 39.070745], [-95.007581, 39.06985]]],
].map(([id, name, at]) => ({ id, name, road: 'Kansas Turnpike', mp: Number(id), at }));

function build(ctx) {
  let cash;
  try {
    const bbox = execFileSync('pdftotext', ['-bbox', ctx.manual('kansas', 'cash-rate-chart.pdf', URL), '-'], { maxBuffer: 1 << 26 }).toString();
    const chart = parseChart(bbox);
    cash = { effective: chart.effective, rates: allRates(chart) };
  } catch (e) {
    if (!(e instanceof ManualSourceMissing)) throw e;
    cash = publishedCash();
    if (!cash) throw e;
  }
  const cashSources = [{ title: `Kansas Turnpike toll schedule, cash rates (fares effective ${cash.effective}; file saved by the owner)`, url: URL }];
  const cashlessSources = [
    { title: 'KTA: Cashless Per-Mile Toll Rates, effective September 2026', url: CASHLESS_URL },
    { title: 'KTA: interchange and gantry map, billing zone lengths (effective July 1, 2024)', url: MAP_URL },
  ];
  const sources = [...cashlessSources, ...cashSources];
  return [
    {
      id: 'kansas-turnpike',
      name: 'Kansas Turnpike',
      operator: 'Kansas Turnpike Authority',
      states: ['KS'],
      fhwaIds: [83],
      kind: 'ticket',
      status: 'verified',
      roads: ['Kansas Turnpike', 'I 35', 'I-35', 'I 335', 'I-335', 'I 470', 'I-470', 'I 70', 'I-70'],
      vehicleClass: { scheme: 'axles', note: 'Class 2–9 = 2–9 axles; since September 2026 only 3 and 5 axles are priced here' },
      payments: {
        ezpass: { key: 'ktag', label: 'Transponder (K-TAG or a compatible one)' },
        plate: { key: 'plate', label: 'Pay by plate (bill by mail)' },
        // cashless from September 2026: no cash rate in that version, so "Cash" reads the plate column there
        cash: { key: 'cash', label: 'Cash (before September 2026; now cashless, billed by plate)' },
      },
      nodes: NODES,
      notes: [
        'From September 2026 the turnpike is cashless and charges per mile at overhead gantries: transponder $0.068 a mile (3 axles), $0.144 (5 axles); by plate twice that.',
        'Trip tolls add up the billing zones between the two exits (zone miles from KTA’s July 2024 map); KTA’s own calculator may differ by a few cents.',
        'Only 3-axle and 5-axle rates are loaded for September 2026 on; other axle counts show "Rate unavailable".',
        'Before September 2026: the 2022 cash chart (cash only; the transponder discount was not published).',
      ],
      sources,
      verified: ctx.today,
      versions: [
        { id: cash.effective.slice(0, 4), from: `${cash.effective}T00:00:00-06:00`, to: CASHLESS_FROM, sources: cashSources, rates: cash.rates },
        { id: '2026-09', from: CASHLESS_FROM, to: null, sources: cashlessSources, rates: withCash(cashlessRates()) },
      ],
    },
  ];
}

/** Cashless version: "Cash" drivers are billed by plate, so the cash column repeats the plate column. */
function withCash(rates) {
  for (const row of Object.values(rates)) for (const r of Object.values(row)) r.cash = r.plate;
  return rates;
}

export default {
  id: 'kansas',
  operator: 'Kansas Turnpike Authority',
  region: 'plains',
  fhwaIds: [83],
  sources: [],
  versions: () => ['2022', '2026-09'],
  classes: CLASSES,
  build,
  fixtures: [
    // KTA Toll Schedule, "Fares effective February 1, 2022", cash rate cells (read from the printed chart)
    { facility: 'kansas-turnpike', entry: '217', exit: '17', axles: 5, pay: 'cash', at: '2026-06-15T12:00:00-05:00', cents: 4300, source: 'Class 5 cash, 217 Eastern Terminal ↔ 17 Southern Terminal $43.00' },
    { facility: 'kansas-turnpike', entry: '212', exit: '217', axles: 5, pay: 'cash', at: '2026-06-15T12:00:00-05:00', cents: 400, source: 'Class 5 cash, 212 ↔ 217 $4.00' },
    { facility: 'kansas-turnpike', entry: '19', exit: '17', axles: 5, pay: 'cash', at: '2026-06-15T12:00:00-05:00', cents: 325, source: 'Class 5 cash, 19 ↔ 17 $3.25' },
    { facility: 'kansas-turnpike', entry: '217', exit: '17', axles: 6, pay: 'cash', at: '2026-06-15T12:00:00-05:00', cents: 5825, source: 'Class 6 cash, 217 ↔ 17 $58.25' },
    // Cashless from September 2026: cells of the owner's reference sheet (Class 3 & Class 5 matrices, 2026-12-16)
    { facility: 'kansas-turnpike', entry: '17', exit: '217', axles: 5, pay: 'ktag', at: '2026-12-15T12:00:00-06:00', cents: 3413, source: 'Five axles electronic, S → E $34.13' },
    { facility: 'kansas-turnpike', entry: '217', exit: '17', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-06:00', cents: 6826, source: 'Five axles plate image, E → S $68.26' },
    { facility: 'kansas-turnpike', entry: '204', exit: '217', axles: 5, pay: 'ktag', at: '2026-12-15T12:00:00-06:00', cents: 475, source: 'Five axles electronic, 204 → E $4.75' },
    { facility: 'kansas-turnpike', entry: '217', exit: '50', axles: 5, pay: 'ktag', at: '2026-12-15T12:00:00-06:00', cents: 2693, source: 'Five axles electronic, E → 50 $26.93' },
    { facility: 'kansas-turnpike', entry: '19', exit: '217', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-06:00', cents: 6278, source: 'Five axles plate image, 19 → E $62.78' },
    { facility: 'kansas-turnpike', entry: '17', exit: '217', axles: 3, pay: 'ktag', at: '2026-12-15T12:00:00-06:00', cents: 1610, source: 'Three axles electronic, S → E $16.10' },
    { facility: 'kansas-turnpike', entry: '92', exit: '204', axles: 3, pay: 'plate', at: '2026-12-15T12:00:00-06:00', cents: 1524, source: 'Three axles plate image, 92 → 204 $15.24' },
  ],
};
