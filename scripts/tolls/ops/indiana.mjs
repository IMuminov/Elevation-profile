// Indiana Toll Road (FHWA 78), ITR Concession Company. Charged by where the truck gets on and off (a ticket road with
// a barrier section at its west end).
// MANUAL SOURCE (plan §6.3): the operator's site answers scripted requests with HTTP 403 (bot challenge), so the
// owner saves the official rate page in a normal browser:
//   open   https://www.indianatollroad.org/toll-calculator/rates/
//   save   as PDF (print) to .cache/tolls/indiana/rates.pdf, or "Webpage, HTML only" to .cache/tolls/indiana/rates.html
// What the page publishes (the "Public Notice: Toll Rates" saved 2026-12-14): for Class 2–7, Cash and ETC (E-ZPass),
// three totals only: "Westpoint" (the full western barrier segment), "Portage – Eastpoint" (the full ticket segment)
// and "Through" (= the two added). "If a shorter trip is travelled within a given segment prices may vary": partial
// trips are NOT published (only the operator's interactive calculator has them). So the full-length trip, Illinois state
// line ↔ Ohio state line, is the published Through; every other entry/exit pair is an ESTIMATE pro-rated by mileposts
// from the segment totals (estimateCents; the owner accepts about 5–10% error, 2026-12-14) and quoted as "estimated".
// Classes (135 IAC 2-5-1, Indiana Finance Authority): Class N = N axles for 2–6; Class 7 = 7 or more axles and all LCVs.
// Effective date: the page says "effective January 1, 2027. Subject to change until January 1, 2027." There is no
// published current (2026) table on the page, so trips before 2027-01-01 get the 2027 rates as an estimate.
// A new notice: save the page again; the effective date is read from it and becomes the version id/from.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { AXLES, ManualSourceMissing } from '../lib.mjs';

const URL = 'https://www.indianatollroad.org/toll-calculator/rates/';
const CLASS_RULE = 'https://www.law.cornell.edu/regulations/indiana/135-IAC-2-5-1';

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '7', axles: [7], note: '7 or more axles and all LCVs' }]),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const money = (s) => Math.round(Number(s.replace(',', '')) * 100);
const SEGMENTS = [['westpoint', /Westpoint\*?:\s*\$([\d,]+\.\d\d)/], ['portage', /Portage\s*[–-]\s*Eastpoint\*?:\s*\$([\d,]+\.\d\d)/], ['through', /Through:\s*\$([\d,]+\.\d\d)/]];

/**
 * Pure: the rate page as plain text → { effective: 'YYYY-MM-DD', classes: { 2..7: { cash: {westpoint, portage, through},
 * etc: {…} } } } in cents. Throws when the date, a class, a column or a segment is missing, or when Through is not
 * Westpoint + Portage–Eastpoint (a cross-check of the transcription).
 */
export function parseRates(text) {
  const t = text.replace(/\u00a0/g, ' ');
  const d = /toll rates are effective\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(t);
  const mi = d ? MONTHS.indexOf(d[1].toLowerCase()) : -1;
  if (!d || mi < 0) throw new Error('Indiana rate page: no "toll rates are effective <date>" line');
  const effective = `${d[3]}-${String(mi + 1).padStart(2, '0')}-${d[2].padStart(2, '0')}`;
  const classes = {};
  for (let n = 2; n <= 7; n++) {
    const start = t.search(new RegExp(`Class\\s+${n}\\b`));
    if (start < 0) throw new Error(`Indiana rate page: no Class ${n}`);
    const rest = t.slice(start + 7);
    const next = rest.search(/Class\s+\d\b|\* The rates/);
    const block = next < 0 ? rest : rest.slice(0, next);
    const cashAt = block.search(/\bCash\b/);
    const etcAt = block.search(/\bETC\b/);
    if (cashAt < 0 || etcAt < cashAt) throw new Error(`Indiana rate page: Class ${n} has no Cash then ETC column`);
    const col = (s, name) => {
      const out = {};
      for (const [k, re] of SEGMENTS) {
        const m = re.exec(s);
        if (!m) throw new Error(`Indiana rate page: Class ${n} ${name} has no ${k} rate`);
        out[k] = money(m[1]);
      }
      if (out.westpoint + out.portage !== out.through) throw new Error(`Indiana rate page: Class ${n} ${name}: Westpoint + Portage–Eastpoint ≠ Through`);
      return out;
    };
    classes[n] = { cash: col(block.slice(cashAt, etcAt), 'Cash'), etc: col(block.slice(etcAt), 'ETC') };
  }
  return { effective, classes };
}

/** Reads the saved page (PDF or HTML) as text; throws ManualSourceMissing when neither file is there. */
function pageText(ctx) {
  try {
    return execFileSync('pdftotext', ['-layout', ctx.manual('indiana', 'rates.pdf', URL), '-'], { maxBuffer: 1 << 26 }).toString();
  } catch (e) {
    if (!(e instanceof ManualSourceMissing)) throw e;
  }
  const html = readFileSync(ctx.manual('indiana', 'rates.html', URL), 'utf8');
  return html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&#8211;|&ndash;/g, '–').replace(/&amp;/g, '&');
}

/**
 * Interchanges: OpenStreetMap motorway_junction nodes on the I-90 carriageways (Overpass, 2026-12-14), one position
 * per carriageway where mapped. They are nodes only so that a partial trip is recognised as such (and stays unpriced).
 * The two ends are the state lines on the mainline: Illinois (where the Chicago Skyway ends) and Ohio (where the Ohio
 * Turnpike begins), both carriageways.
 */
const IL = ['IL', 'Illinois state line (Chicago Skyway)', [[-87.5249, 41.7035], [-87.5249, 41.70365]]];
const OH = ['OH', 'Ohio state line (Ohio Turnpike)', [[-84.8057, 41.62842], [-84.8057, 41.62864]]];
const EXITS = [
  ['0', [[-87.52184, 41.69395]]],
  ['3', [[-87.5177, 41.66112]]],
  ['5', [[-87.50626, 41.63946], [-87.5059, 41.63576]]],
  ['10', [[-87.43103, 41.61023], [-87.41216, 41.60869]]],
  ['14A', [[-87.36472, 41.60915], [-87.35448, 41.60893]]],
  ['14B', [[-87.34267, 41.60598], [-87.3296, 41.60373]]],
  ['17', [[-87.30558, 41.59601], [-87.3015, 41.58666]]],
  ['21', [[-87.24175, 41.59274], [-87.22823, 41.59165]]],
  ['23', [[-87.18191, 41.58014], [-87.17385, 41.58027]]],
  ['31', [[-87.0572, 41.57476], [-87.0475, 41.57368]]],
  ['39', [[-86.90635, 41.58896], [-86.89607, 41.59091]]],
  ['49', [[-86.73638, 41.66408], [-86.72706, 41.66824]]],
  ['72', [[-86.33886, 41.73027], [-86.32733, 41.73053]]],
  ['77', [[-86.26067, 41.72247], [-86.25571, 41.72274]]],
  ['83', [[-86.14639, 41.72916], [-86.13533, 41.73352]]],
  ['92', [[-85.97496, 41.73092], [-85.96354, 41.73104]]],
  ['96', [[-85.89196, 41.7299], [-85.87942, 41.7309]]],
  ['101', [[-85.79697, 41.73471], [-85.78496, 41.73536]]],
  ['107', [[-85.69254, 41.74698], [-85.68211, 41.74728]]],
  ['121', [[-85.43943, 41.75348], [-85.42795, 41.75396]]],
  ['144', [[-84.99919, 41.73551], [-84.98798, 41.73563]]],
  ['153', [[-84.85383, 41.66612], [-84.85282, 41.66588]]],
];

const ROAD = 'Indiana Toll Road';
export const NODES = [
  { id: IL[0], name: IL[1], road: ROAD, at: IL[2] },
  ...EXITS.map(([id, at]) => ({ id, name: `Exit ${id}`, road: ROAD, at })),
  { id: OH[0], name: OH[1], road: ROAD, at: OH[2] },
];

/** Milepost of a node: exit numbers are mileposts (14A/14B = 14); the state lines are the ends. */
export const mpOf = (id) => (id === 'IL' ? 0 : id === 'OH' ? 157 : Number.parseInt(id, 10));
/** The Westpoint mainline barrier sits between exit 0 and exit 3; the Portage barrier at milepost 24; Eastpoint at 153. */
const PORTAGE_MP = 24;
const EASTPOINT_MP = 153;
const passesWestpoint = (a, b) => {
  const [w, e] = mpOf(a) <= mpOf(b) ? [a, b] : [b, a];
  return (w === 'IL' || w === '0') && mpOf(e) >= 3;
};

/**
 * Pure: cents for one trip a → b (either direction) from the published full-segment totals { westpoint, portage }:
 * - western barrier section: the full Westpoint toll when the trip passes the Westpoint barrier, else the Westpoint toll
 *   pro-rated by the miles driven in the section (milepost 0–24), standing in for the unpublished ramp tolls;
 * - ticket section (Portage, milepost 24 → Eastpoint, 153): the Portage–Eastpoint toll pro-rated by the miles driven in it.
 * IL → OH gives exactly Westpoint + Portage–Eastpoint = Through.
 */
export function estimateCents(seg, a, b) {
  const lo = Math.min(mpOf(a), mpOf(b));
  const hi = Math.max(mpOf(a), mpOf(b));
  const west = passesWestpoint(a, b) ? seg.westpoint : lo < PORTAGE_MP ? (seg.westpoint * Math.max(1, Math.min(hi, PORTAGE_MP) - lo)) / PORTAGE_MP : 0;
  const east = (seg.portage * Math.max(0, Math.min(hi, EASTPOINT_MP) - Math.max(lo, PORTAGE_MP))) / (EASTPOINT_MP - PORTAGE_MP);
  return Math.round(west + east);
}

/**
 * Pure: parsed page → { rates, estimated } for every pair of nodes, both directions: { cash: cents × axles 2..7, etc: … }.
 * IL ↔ OH is the published Through; every other pair is an estimate (listed in `estimated`).
 */
export function allRates({ classes }, ids = NODES.map((n) => n.id)) {
  const rates = {};
  const estimated = {};
  for (const a of ids) {
    for (const b of ids) {
      if (a === b) continue;
      const published = (a === 'IL' && b === 'OH') || (a === 'OH' && b === 'IL');
      (rates[a] ??= {})[b] = Object.fromEntries(
        ['cash', 'etc'].map((col) => [col, AXLES.map((x) => (published ? classes[x][col].through : estimateCents(classes[x][col], a, b)))]),
      );
      if (!published) (estimated[a] ??= []).push(b);
    }
  }
  return { rates, estimated };
}

const ESTIMATE_NOTE =
  'Estimate: the operator publishes only full-length segment prices; this trip is pro-rated by miles (within about 10%)';

function build(ctx) {
  const page = parseRates(pageText(ctx));
  const from = `${page.effective}T00:00:00-05:00`;
  const sources = [
    { title: `Indiana Toll Road toll rates, public notice (effective ${page.effective}; page saved by the owner)`, url: URL },
    { title: 'Vehicle classes: 135 IAC 2-5-1 (Indiana Finance Authority)', url: CLASS_RULE },
  ];
  return [
    {
      id: 'indiana-toll-road',
      name: 'Indiana Toll Road',
      operator: 'ITR Concession Company LLC',
      states: ['IN'],
      fhwaIds: [78],
      kind: 'ticket',
      status: 'verified',
      roads: ['Indiana Toll Road', 'I 90', 'I-90', 'I 80', 'I-80'],
      vehicleClass: { scheme: 'axles', note: 'Class 2–6 = 2–6 axles; Class 7 = 7 or more axles and all LCVs' },
      payments: {
        ezpass: { key: 'etc', label: 'ETC (E-ZPass)' },
        plate: { key: 'plate', label: 'Pay by plate (no rate published)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      nodes: NODES,
      notes: [
        'Only the full-length trip (Illinois line ↔ Ohio line) is published ("Through"); every partial trip is an estimate, pro-rated by miles from the published segment totals.',
        'Westpoint (western barrier segment) and Portage–Eastpoint (ticket segment) are published for their full length only; a shorter trip "may vary".',
        'Trucks 13 ft 6 in – 14 ft 6 in high or 8 ft 6 in – 12 ft wide pay the Class 7 toll (operator, commercial drivers page); not modelled.',
        'The notice says "subject to change until January 1, 2027".',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: page.effective.slice(0, 4), from, to: null, sources, ...allRates(page), estimateNote: ESTIMATE_NOTE }],
    },
  ];
}

export default {
  id: 'indiana',
  operator: 'ITR Concession Company LLC (Indiana Toll Road)',
  region: 'midwest',
  fhwaIds: [78],
  sources: [], // the only source is manual: the monthly watch cannot download it
  versions: () => ['2027'],
  classes: CLASSES,
  build,
  fixtures: [
    // Indiana Toll Road public notice, rates effective 2027-01-01 (saved 2026-12-14): "Through" totals
    { facility: 'indiana-toll-road', entry: 'IL', exit: 'OH', axles: 5, pay: 'etc', at: '2027-02-01T10:00:00-06:00', cents: 9415, source: 'Class 5 ETC Through $94.15' },
    { facility: 'indiana-toll-road', entry: 'OH', exit: 'IL', axles: 5, pay: 'cash', at: '2027-02-01T10:00:00-05:00', cents: 9410, source: 'Class 5 Cash Through $94.10' },
    { facility: 'indiana-toll-road', entry: 'IL', exit: 'OH', axles: 7, pay: 'etc', at: '2027-02-01T10:00:00-06:00', cents: 20521, source: 'Class 7 ETC Through $205.21' },
    { facility: 'indiana-toll-road', entry: 'IL', exit: 'OH', axles: 3, pay: 'cash', at: '2027-02-01T10:00:00-06:00', cents: 3460, source: 'Class 3 Cash Through $34.60' },
  ],
};
