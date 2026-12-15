// Louisiana (T2-F): Lake Pontchartrain Causeway (Greater New Orleans Expressway Commission, FHWA 87) and the LA 1
// "Gateway to the Gulf" Expressway / Tomey J. Doucet Bridge at Leeville (LA DOTD, GeauxPass, FHWA 317).
//
// Sources (official, read 2026-12-15):
//  - Causeway: thecauseway.us "Toll Tags", parsed on every refresh: "Tolls are only collected on the North Shore
//    (Mandeville side of lake)"; "Tag Fare | Cash/CC Fare" by axles under / over 7′ (5 axles over 7′ $25.50 / $26.00;
//    6 and "7 axles or more" the same). "The south plaza …, where tolls are not collected". The page carries no date: the
//    version starts on the day it was first read. Card payments add 3% (not modelled).
//  - LA 1: GeauxPass "LA1 Toll Rates", an image-only PDF (GeauxPass_Toll_Rates_Sheet_Combined.pdf, transcribed below):
//    Class 1 (length ≤ 20′, width ≤ 8.5′, height ≤ 12′) $4.50 / $5.40, Class 2 (length > 20′ and ≤ 35′, or wider or
//    higher) $10.50 / $11.40, Class 3 (length > 35′) $21.00 / $21.90, GeauxPass / Toll-by-Plate. DOTD's announcement
//    "toll rate increase on the LA 1 bridge at Leeville effective January 1, 2023" (two-axle $4.50) dates the version;
//    the December 2025 "Pleasure Boat" announcement repeats the Class 3 rate ($21). A 5-axle tractor-trailer is Class 3;
//    3- and 4-axle trucks are taken as Class 3 too (length over 35 ft, an assumption logged in DECISIONS). The build checks
//    that the PDF is unchanged (its hash) and that the page still links it.
//    Payment: all-electronic; GeauxPass (and the Causeway tag: "The Causeway Toll Tag may be used on the LA 1 Bridge",
//    DOTD Tolling Operations); E-ZPass is not read → Toll-by-Plate.
// Directions and positions: see SITES (OSM, read 2026-12-15).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';

const CAUSEWAY = { operator: 'Greater New Orleans Expressway Commission (Lake Pontchartrain Causeway)', page: 'https://thecauseway.us/toll-tags/' };
const LA1 = {
  operator: 'Louisiana Department of Transportation and Development (GeauxPass)',
  page: 'https://www.geauxpass.com/la1_toll_rates.html',
  pdf: 'https://www.geauxpass.com/assets/files/GeauxPass_Toll_Rates_Sheet_Combined.pdf',
  pdfSha256: 'ad26609f28e7e7f938ac83e53a021d2e5befd8e30bb40ec21b3da10d140a55e7',
  increase: 'https://wwwapps.dotd.la.gov/administration/announcements/announcement.aspx?key=31588',
  dotd: 'https://www.dotd.la.gov/about/office-of-operations/tolling-operations/',
};
const CAUSEWAY_FROM = '2026-12-15T00:00:00-06:00';
const LA1_FROM = '2023-01-01T00:00:00-06:00';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

/** LA 1 rate sheet (cents): [GeauxPass, Toll-by-Plate]. */
export const LA1_RATES = { class2: [1050, 1140], class3: [2100, 2190] };

/** The North Shore plaza's toll booth on the southbound Causeway (OSM 124154866): the only charge point. */
const CAUSEWAY_SITES = [{ label: 'North Shore plaza', name: 'Causeway North Shore toll plaza (southbound)', nodes: [[-90.093844, 30.365155, 190]], radiusM: 60 }];
/**
 * The Leeville gantry (OSM 4529528929, "License plate reader for toll") on the southbound carriageway, toward Port
 * Fourchon and Grand Isle; no gantry on the northbound one. DOTD's notices describe the toll lanes for drivers heading
 * south; northbound is taken as free.
 */
const LA1_SITES = [{ label: 'Leeville', name: 'LA 1 Leeville toll gantry (southbound)', nodes: [[-90.216836, 29.258512, 227]], radiusM: 40 }];

/** Pure: the Causeway toll page → { tag, cash: cents[6] for axles 2..7 } (vehicles over 7′). */
export function parseCauseway(html) {
  const t = pageText(html).replace(/′|&prime;|'/g, '′').replace(/\s+/g, ' ');
  if (!/Tolls are only collected on the North Shore/.test(t)) throw new Error('Causeway: "Tolls are only collected on the North Shore" not found');
  const out = { tag: [], cash: [] };
  for (let n = 2; n <= 7; n += 1) {
    const m = t.match(new RegExp(`\\| ${n} axles${n === 7 ? ' or more' : ''} over 7′ \\| (\\$[\\d.]+) \\| (\\$[\\d.]+)`));
    if (!m) throw new Error(`Causeway: no "${n} axles over 7′" row`);
    out.tag.push(money(m[1]));
    out.cash.push(money(m[2]));
  }
  return out;
}

function build(ctx) {
  const cw = parseCauseway(ctx.text(CAUSEWAY.page));
  if (!ctx.text(LA1.page).includes('GeauxPass_Toll_Rates_Sheet_Combined.pdf')) throw new Error('LA 1: the rates page no longer links the rate sheet');
  const sha = createHash('sha256').update(readFileSync(ctx.download(LA1.pdf))).digest('hex');
  if (sha !== LA1.pdfSha256) throw new Error(`LA 1: the rate sheet changed (sha256 ${sha.slice(0, 12)}…): transcribe it into LA1_RATES`);
  const cwSources = [{ title: 'Lake Pontchartrain Causeway: toll tags and toll fare schedule', url: CAUSEWAY.page }];
  const la1Sources = [
    { title: 'GeauxPass: LA 1 Expressway vehicle class and toll rates (rate sheet)', url: LA1.pdf },
    { title: 'LA DOTD: toll rate increase on the LA 1 bridge at Leeville effective January 1, 2023', url: LA1.increase },
    { title: 'LA DOTD: Tolling Operations', url: LA1.dotd },
  ];
  const cwPoints = plazaPoints('causeway', CAUSEWAY_SITES);
  const la1Points = plazaPoints('la1', LA1_SITES);
  const la1 = { geauxpass: [LA1_RATES.class2[0], ...Array(5).fill(LA1_RATES.class3[0])], plate: [LA1_RATES.class2[1], ...Array(5).fill(LA1_RATES.class3[1])] };
  return [
    {
      id: 'lake-pontchartrain-causeway',
      name: 'Lake Pontchartrain Causeway',
      operator: CAUSEWAY.operator,
      states: ['LA'],
      fhwaIds: [87],
      kind: 'point',
      status: 'verified',
      roads: ['Lake Pontchartrain Causeway', 'Causeway', 'Causeway Boulevard'],
      vehicleClass: { scheme: 'axles', note: 'By axles and height (trucks: over 7 ft): 2 … 7 or more axles' },
      payments: {
        ezpass: { key: 'tag', label: 'Causeway toll tag (or linked GeauxPass)' },
        plate: { key: 'cash', label: 'Cash or card at the North Shore plaza' },
        cash: { key: 'cash', label: 'Cash or card at the North Shore plaza' },
      },
      accepts: ['causeway', 'geauxpass'],
      points: cwPoints.map((p) => p.point),
      notes: ['Charged only at the North Shore (Mandeville) plaza, southbound; northbound is free.', 'Card payments add 3% (not modelled). E-ZPass is not read.'],
      sources: cwSources,
      verified: ctx.today,
      versions: [{ id: CAUSEWAY_FROM.slice(0, 10), from: CAUSEWAY_FROM, to: null, sources: cwSources, rates: pointRates(cwPoints, Object.fromEntries(CAUSEWAY_SITES.map((s) => [s.label, cw]))) }],
    },
    {
      id: 'la1-expressway',
      name: 'LA 1 Expressway (Tomey J. Doucet Bridge, Leeville)',
      operator: LA1.operator,
      states: ['LA'],
      fhwaIds: [317],
      kind: 'point',
      status: 'verified',
      roads: ['LA 1', 'LA-1', 'Tomey J. Doucet Bridge', 'Gateway to the Gulf Expressway'],
      vehicleClass: { scheme: 'length', note: 'Class 1–3 by length, width and height; trucks over 35 ft are Class 3' },
      payments: {
        ezpass: { key: 'geauxpass', label: 'GeauxPass' },
        plate: { key: 'plate', label: 'Toll-by-Plate' },
        cash: { key: 'plate', label: 'No cash: Toll-by-Plate' },
      },
      accepts: ['geauxpass', 'causeway'],
      points: la1Points.map((p) => p.point),
      notes: ['All-electronic gantry at Leeville, southbound (toward Port Fourchon and Grand Isle); northbound is free.', 'E-ZPass is not read: billed by plate. 3- and 4-axle trucks are assumed longer than 35 ft (Class 3).'],
      sources: la1Sources,
      verified: ctx.today,
      versions: [{ id: LA1_FROM.slice(0, 10), from: LA1_FROM, to: null, sources: la1Sources, rates: pointRates(la1Points, Object.fromEntries(LA1_SITES.map((s) => [s.label, la1]))) }],
    },
  ];
}

export default {
  id: 'louisiana',
  operator: 'Louisiana toll bridges (Causeway Commission, LA DOTD)',
  region: 'southeast',
  fhwaIds: [87, 317],
  sources: [CAUSEWAY.page, LA1.page, LA1.pdf, LA1.increase],
  versions: () => [CAUSEWAY_FROM.slice(0, 10), LA1_FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // thecauseway.us toll tags page, read 2026-12-15
    { facility: 'lake-pontchartrain-causeway', entry: 'causeway-north-shore-plaza-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-15T10:00:00-06:00', cents: 2550, source: '5 axles over 7′, Tag Fare $25.50' },
    { facility: 'lake-pontchartrain-causeway', entry: 'causeway-north-shore-plaza-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T10:00:00-06:00', cents: 2600, source: '5 axles over 7′, Cash/CC Fare $26.00' },
    // GeauxPass LA 1 rate sheet, read 2026-12-15
    { facility: 'la1-expressway', entry: 'la1-leeville-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T10:00:00-06:00', cents: 2190, source: 'Class 3 (length > 35′), Toll-by-Plate $21.90' },
  ],
};
