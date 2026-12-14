// Kansas Turnpike (FHWA 83), Kansas Turnpike Authority: I-35 / I-335 / I-470 / I-70 from Oklahoma to Bonner Springs.
// MANUAL SOURCE (plan §6.3): ksturnpike.com answers scripted requests with HTTP 403, so the owner saves the official
// "Cash Rate Chart" (KTA Toll Schedule, "Fares effective February 1, 2022") in a normal browser:
//   save   the PDF to .cache/tolls/kansas/cash-rate-chart.pdf   (site: https://ksturnpike.com, toll rates page)
// The chart is a triangle per vehicle class (Class 2–9 = 2–9 axles), one grid cell per pair of plazas, listed by plaza
// number (the exit number): 17 Southern Terminal, 19, 33, 39, 42, 45, 50, 53A/B, 57, 71, 76, 92, 127, 147, 177, 182/183,
// 197, 202, 204, 212, 217 Eastern Terminal. 53A/53B and 182/183 share one row. Only the CASH rate is printed; the
// chart says a compatible transponder "can save you up to 25% on tolls" for Class 5–9 (up to 35% for Class 2–4) without
// giving the rate, so the transponder and plate columns are NOT priced (shown as "Rate unavailable"); see DECISIONS.
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { AXLES, ManualSourceMissing } from '../lib.mjs';

const URL = 'https://ksturnpike.com';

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
  let bbox;
  try {
    bbox = execFileSync('pdftotext', ['-bbox', ctx.manual('kansas', 'cash-rate-chart.pdf', URL), '-'], { maxBuffer: 1 << 26 }).toString();
  } catch (e) {
    if (e instanceof ManualSourceMissing) throw e;
    throw e;
  }
  const chart = parseChart(bbox);
  const sources = [{ title: `Kansas Turnpike toll schedule, cash rates (fares effective ${chart.effective}; file saved by the owner)`, url: URL }];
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
      vehicleClass: { scheme: 'axles', note: 'Class 2–9 = 2–9 axles' },
      payments: {
        ezpass: { key: 'ktag', label: 'K-TAG / compatible transponder (rate not published: up to 25% below cash for Class 5–9)' },
        plate: { key: 'plate', label: 'Pay by plate (no rate in the chart)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['k-tag', 'e-zpass'],
      nodes: NODES,
      notes: [
        'Only the cash rates are printed in the chart; the transponder discount is "up to 25%" (Class 5–9), so those columns stay unpriced.',
        'Fares effective ' + chart.effective + '; the chart is a manual source.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: chart.effective.slice(0, 4), from: `${chart.effective}T00:00:00-06:00`, to: null, sources, rates: allRates(chart) }],
    },
  ];
}

export default {
  id: 'kansas',
  operator: 'Kansas Turnpike Authority',
  region: 'plains',
  fhwaIds: [83],
  sources: [],
  versions: () => ['2022'],
  classes: CLASSES,
  build,
  fixtures: [
    // KTA Toll Schedule, "Fares effective February 1, 2022", cash rate cells (read from the printed chart)
    { facility: 'kansas-turnpike', entry: '217', exit: '17', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-06:00', cents: 4300, source: 'Class 5 cash, 217 Eastern Terminal ↔ 17 Southern Terminal $43.00' },
    { facility: 'kansas-turnpike', entry: '212', exit: '217', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-06:00', cents: 400, source: 'Class 5 cash, 212 ↔ 217 $4.00' },
    { facility: 'kansas-turnpike', entry: '19', exit: '17', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-06:00', cents: 325, source: 'Class 5 cash, 19 ↔ 17 $3.25' },
    { facility: 'kansas-turnpike', entry: '217', exit: '17', axles: 6, pay: 'cash', at: '2026-12-15T12:00:00-06:00', cents: 5825, source: 'Class 6 cash, 217 ↔ 17 $58.25' },
  ],
};
