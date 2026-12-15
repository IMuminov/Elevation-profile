// Greater Miami Expressway Agency (GMX, formerly Miami-Dade Expressway Authority, MDX) (T2-C): Dolphin Expressway SR 836
// (FHWA 45), Don Shula Expressway SR 874 (51), Airport Expressway SR 112 (55), Gratigny Parkway SR 924 (62), Snapper Creek
// Expressway SR 878 (315).
//
// Sources (official):
//   - GMX "Toll Rate Schedule" (gmx-way.com/pdf/Toll_Rate_Schedule.pdf, linked as "Toll Rates" from gmx-way.com/help/
//     toll-inquiries; page 1 is the table, the rest are maps): one row per gantry, SunPass and Toll-By-Plate for 2, 3, 4, 5
//     axles and each additional axle. Mainline gantries charge both directions ("Eastbound and Westbound"); the "Ramps" rows
//     charge on the ramps carrying a gantry. The PDF carries no date; its footer names the file "Toll Rate Schedule for Web
//     5.3.22" (2022-05-03).
//   - GMX 2025 Annual Comprehensive Financial Report (fiscal year ended June 30, 2025), "Schedule of Toll Rates by Vehicle
//     Class — CURRENT TOLL RATES": the same rates at every location ("Rates lowered on July 1, 2018"; "Multi-axle vehicles
//     are capped at 3 axles for SunPass only. Toll by Plate (TBP) rates are x2 SunPass rates"). It is the evidence that the
//     schedule is still in force.
//   - CFX: "E-ZPass accepted on all Florida toll roads" (cfxway.com/e-ZPass/); E-ZPass is charged the SunPass rate.
// Positions: scripts/tolls/data/gmx-gantries.json (scripts/tolls/gmx-geometry.mjs: every MDX/GMX gantry node in OSM pinned to
// a schedule row). All-electronic, no cash.
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';
import { eastern } from './florida-rates.mjs';

const OPERATOR = 'Greater Miami Expressway Agency (GMX)';
const RATE_PAGE = 'https://gmx-way.com/help/toll-inquiries';
const SCHEDULE = 'https://gmx-way.com/pdf/Toll_Rate_Schedule.pdf?2';
const ACFR = 'https://flauditor.gov/pages/specialdistricts_efile%20rpts/2025%20greater%20miami%20expressway%20agency.pdf';
const EZPASS = 'https://www.cfxway.com/e-ZPass/';
const GEOMETRY = 'scripts/tolls/data/gmx-gantries.json';
/** the schedule's file date (its footer: "Toll Rate Schedule for Web 5.3.22"); rates unchanged since July 1, 2018 (ACFR) */
const FROM = '2022-05-03';

/** facility id → FHWA row, name, road names, schedule section heading (road part) */
const FACILITIES = {
  'gmx-sr836': { fhwa: 45, name: 'Dolphin Expressway (SR 836)', roads: ['Dolphin Expressway', 'SR 836', 'FL 836', 'SR 836 Toll'], section: 'Dolphin (SR836)' },
  'gmx-sr874': { fhwa: 51, name: 'Don Shula Expressway (SR 874)', roads: ['Don Shula Expressway', 'SR 874', 'FL 874', 'SR 874 Toll'], section: 'Don Shula (SR874)' },
  'gmx-sr112': { fhwa: 55, name: 'Airport Expressway (SR 112)', roads: ['Airport Expressway', 'SR 112', 'FL 112', 'SR 112 Toll'], section: 'Airport Expressway (SR112)' },
  'gmx-sr924': { fhwa: 62, name: 'Gratigny Parkway (SR 924)', roads: ['Gratigny Parkway', 'SR 924', 'FL 924', 'SR 924 Toll'], section: 'Gratigny (SR924)' },
  'gmx-sr878': { fhwa: 315, name: 'Snapper Creek Expressway (SR 878)', roads: ['Snapper Creek Expressway', 'SR 878', 'FL 878', 'SR 878 Toll'], section: 'Snapper Creek (SR878)' },
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7], note: 'SunPass: the 5-axle rate; Toll-By-Plate: + each additional axle' }]),
};
axleMap(CLASSES);

const NUM = /(\d+\.\d\d|-)/g;

/**
 * Pure: the schedule's page-1 text → [{ section, label, ramp, sunpass: [2..5, add], plate: [2..5, add] }] (cents; '-' = 0).
 * A section line is "<Road> (SRnnn) - Eastbound and Westbound" or "… - Ramps"; a row is "<label> SunPass $ a $ b …" followed by
 * a "Toll-By-Plate a b …" line.
 */
export function parseSchedule(text) {
  const rows = [];
  let section = null;
  let ramp = false;
  let open = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    const sec = line.match(/^([A-Za-z ]+\(SR\s?\d+\))\s+-\s+(.+)$/);
    if (sec && !/SunPass|Toll-By-Plate/.test(line)) {
      section = sec[1].replace(/\s+/g, ' ');
      ramp = /^Ramps$/i.test(sec[2].trim());
      continue;
    }
    const sp = line.match(/^(.*?)\s+SunPass\s+(.*)$/);
    if (sp) {
      if (!section) throw new Error(`GMX schedule: row before any section: "${line}"`);
      const v = sp[2].replace(/\$/g, ' ').match(NUM);
      if (v?.length !== 5) throw new Error(`GMX schedule: bad SunPass row "${line}"`);
      open = { section, label: sp[1].replace(/\s+/g, ' ').trim(), ramp, sunpass: v.map((x) => (x === '-' ? 0 : cents(x))) };
      continue;
    }
    const tp = line.match(/^Toll-By-Plate\s+(.*)$/);
    if (tp) {
      const v = tp[1].replace(/\$/g, ' ').match(NUM);
      if (!open || v?.length !== 5) throw new Error(`GMX schedule: bad Toll-By-Plate row "${line}"`);
      rows.push({ ...open, plate: v.map((x) => (x === '-' ? 0 : cents(x))) });
      open = null;
    }
  }
  if (open) throw new Error(`GMX schedule: "${open.label}" has no Toll-By-Plate row`);
  return rows;
}

/** [2, 3, 4, 5, each additional] cents → axles 2–7. */
export const byAxles = (v) => [v[0], v[1], v[2], v[3], v[3] + v[4], v[3] + 2 * v[4]];

function build(ctx) {
  const page = ctx.text(RATE_PAGE);
  if (!page.includes('Toll_Rate_Schedule.pdf')) throw new Error(`GMX: no Toll_Rate_Schedule.pdf link on ${RATE_PAGE}`);
  const rows = parseSchedule(ctx.pdfPages(SCHEDULE)[0]);
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const labels = rows.map((r) => r.label);
  const missing = Object.keys(geometry).filter((l) => !labels.includes(l));
  const extra = labels.filter((l) => !geometry[l]);
  if (missing.length || extra.length) throw new Error(`GMX: schedule rows changed (gone: ${missing.join(' | ') || '-'}; new: ${extra.join(' | ') || '-'}); re-run scripts/tolls/gmx-geometry.mjs`);
  const sources = [
    { title: 'GMX Toll Inquiries (links the Toll Rate Schedule)', url: RATE_PAGE },
    { title: 'GMX Toll Rate Schedule (file "Toll Rate Schedule for Web 5.3.22")', url: SCHEDULE },
    { title: 'GMX 2025 Annual Comprehensive Financial Report: Schedule of Toll Rates by Vehicle Class, current toll rates (same rates)', url: ACFR },
    { title: 'CFX: E-ZPass accepted on all Florida toll roads', url: EZPASS },
  ];
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const out = [];
  for (const [id, f] of Object.entries(FACILITIES)) {
    const mine = rows.filter((r) => r.section === f.section);
    if (!mine.length) throw new Error(`GMX: no schedule section "${f.section}"`);
    const points = [];
    const rates = {};
    for (const r of mine) {
      const rate = { sunpass: byAxles(r.sunpass), plate: byAxles(r.plate) };
      geometry[r.label].points.forEach((p, i) => {
        const pid = `${id}-${slug(r.label.replace(/^SR\s?\d+\s*/, ''))}-${i + 1}`;
        points.push({ id: pid, name: `${r.label}${r.ramp ? ' (ramp)' : ''}`, at: p.at, bearing: p.bearing, radiusM: p.radiusM });
        rates[pid] = { '*': rate };
      });
    }
    out.push({
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['FL'],
      fhwaIds: [f.fhwa],
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–5 axles; SunPass caps at the 3-axle rate, Toll-By-Plate adds each axle over five' },
      payments: {
        ezpass: { key: 'sunpass', label: 'SunPass rate (SunPass, E-ZPass and other accepted transponders)' },
        plate: { key: 'plate', label: 'Toll-By-Plate' },
        cash: { key: 'plate', label: 'Toll-By-Plate (cashless: no cash)' },
      },
      accepts: ['sunpass', 'e-zpass', 'peach-pass', 'nc-quickpass'],
      points,
      notes: [
        "All-electronic. Mainline gantries charge both directions; a ramp toll only on the ramps that carry a gantry. Rates from GMX's Toll Rate Schedule (undated; file of 2022-05-03), the same as the current rates in GMX's 2025 financial report (unchanged since July 1, 2018).",
        ...(id === 'gmx-sr836' ? ["A gantry mapped on the westbound exit to SR 826 south / Flagler St is not in GMX's schedule and is not charged."] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM, from: eastern(FROM), to: null, sources, rates }],
    });
  }
  return out;
}

export default {
  id: 'gmx',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: Object.values(FACILITIES).map((f) => f.fhwa),
  sources: [RATE_PAGE, SCHEDULE],
  volatile: [RATE_PAGE],
  versions: () => [FROM],
  classes: CLASSES,
  build,
  fixtures: [
    // printed cells of GMX's Toll Rate Schedule (read 2026-12-15)
    { facility: 'gmx-sr836', entry: 'gmx-sr836-at-97th-ave-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 132, source: 'GMX Toll Rate Schedule: SR836 (at 97th Ave), 5 axles SunPass $1.32' },
    { facility: 'gmx-sr836', entry: 'gmx-sr836-at-97th-ave-1', exit: '*', axles: 6, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 660, source: 'GMX Toll Rate Schedule: SR836 (at 97th Ave), Toll-By-Plate 5 axles $5.28 + additional axle $1.32' },
    { facility: 'gmx-sr924', entry: 'gmx-sr924-at-57th-ave-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 376, source: 'GMX Toll Rate Schedule: SR924 (at 57th Ave), 5 axles Toll-By-Plate $3.76' },
    { facility: 'gmx-sr874', entry: 'gmx-sr874-at-killian-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 46, source: 'GMX Toll Rate Schedule: SR874 (at Killian), 5 axles SunPass $0.46' },
    { facility: 'gmx-sr112', entry: 'gmx-sr112-at-32nd-ave-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 264, source: 'GMX Toll Rate Schedule: SR112 (at 32nd Ave), 5 axles Toll-By-Plate $2.64' },
    { facility: 'gmx-sr878', entry: 'gmx-sr878-at-87th-ave-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 46, source: 'GMX Toll Rate Schedule: SR878 (at 87th Ave), 5 axles SunPass $0.46' },
  ],
};
