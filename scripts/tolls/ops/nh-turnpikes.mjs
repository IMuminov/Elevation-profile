// New Hampshire Turnpike System (NHDOT): Blue Star Turnpike / I-95 (FHWA 117), F.E. Everett Turnpike incl. its I-93
// section through Hooksett (118), Spaulding Turnpike / NH 16 (120).
//
// Source: MANUAL (plan §6.3). Every NHDOT host (dot.nh.gov, mm.nh.gov, nh.gov) and the legislature's RSA pages refuse
// scripted downloads, so the owner saves NHDOT's "NH Turnpike System Toll Rate Schedule" PDF
// (new-toll-rates-january-1-2020-no-merrimack-exit11.pdf, "EFFECTIVE January 1, 2020", revised 12/31/2019) as
// .cache/tolls/nh-turnpikes/rates.pdf. One table: per plaza a Cash Fare and an E-ZPass Fare row, classes 1–12.
// Classes: 1–4 = 2–5 axles with single rear tires, 5–12 = 2–9 axles with dual rear tires. Trucks use the dual-tire
// classes: 2 axles = class 5 … 5 axles = class 8, 6 = 9, 7 = 10.
// Columns: "E-ZPass fare is for NH E-ZPass account holders only. Non-NH E-ZPass Account holder's fare rate is the same
// as the cash rate." Plate: no plate rate is printed, the cash fare is used.
// 2027: the 2026 transportation law (enacted over the governor's veto, effective 2027-01-01) changes the rates; its
// schedule could not be read here, so a 2027 version without rates makes trips from that day "Rate unavailable"
// rather than an estimate that could be half the real toll. Add the 2027 schedule as soon as NHDOT posts it.
// Charged direction: the mainline plazas have booths or gantries on both carriageways (OpenStreetMap, 2026-12-14): both
// directions. Hampton Side (I-95 exit 2): the two ramp booths, 30 m radius. Hooksett Ramp (I-93 exit 11) and
// Merrimack Industrial (Everett exit 10) are not placed: OSM shows one two-way booth at Hooksett and none at exit 10,
// and the schedule does not say which movements pay.
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'New Hampshire Department of Transportation (Bureau of Turnpikes)',
  schedule: 'https://mm.nh.gov/files/uploads/dot/remote-docs/new-toll-rates-january-1-2020-no-merrimack-exit11.pdf',
  versions: [
    { id: '2020', from: '2020-01-01T00:00:00-05:00', to: '2027-01-01T00:00:00-05:00', printed: 'January 1, 2020' },
    { id: '2027', from: '2027-01-01T00:00:00-05:00', to: null, unpublished: true },
  ],
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n + 3), axles: [n], note: `Class ${n + 3}: ${n} axles, dual rear tires` })),
};
const CLASS_OF = axleMap(CLASSES);
const PLAZAS = ['Hooksett Main', 'Hooksett Ramp', 'Bedford Main', 'Merrimack Industrial', 'Hampton Main', 'Hampton Side', 'Dover Toll', 'Rochester Toll'];

/**
 * Pure: the schedule's `pdftotext -layout` text → { effective, plazas: { name: { cash: { class: cents }, ezpass } } }
 * for classes 1–12. Each plaza is a "Cash Fare" row followed by an "E-ZPass Fare" row. Throws when a plaza or a row
 * is missing.
 */
export function parseSchedule(text) {
  const effective = text.match(/EFFECTIVE\s+(\w+ \d+, \d{4})/)?.[1] ?? null;
  const lines = text.split('\n');
  const plazas = {};
  const nums = (l) => [...l.matchAll(/\b\d+\.\d\d\b/g)].map((m) => Math.round(Number(m[0]) * 100));
  lines.forEach((l, i) => {
    const m = l.match(/^\s*(.+?)\s+Cash Fare\s/);
    if (!m) return;
    const name = m[1].trim();
    const cash = nums(l);
    const ez = /E-ZPass Fare/.test(lines[i + 1] ?? '') ? nums(lines[i + 1]) : [];
    if (cash.length !== 12 || ez.length !== 12) throw new Error(`NH schedule: ${name} has ${cash.length} cash and ${ez.length} E-ZPass fares`);
    const byClass = (v) => Object.fromEntries(v.map((c, k) => [String(k + 1), c]));
    plazas[name] = { cash: byClass(cash), ezpass: byClass(ez) };
  });
  for (const p of PLAZAS) if (!plazas[p]) throw new Error(`NH schedule: no ${p} rows`);
  if (!/E-ZPass fare is for NH E-ZPass account holders only/.test(text)) throw new Error('NH schedule: the NH-only E-ZPass note is missing');
  return { effective, plazas };
}

/** [facility id, FHWA row, name, roads, plazas: [schedule name, id, [[lng, lat, bearing, label], …], radiusM?]] */
const FACILITIES = [
  ['nh-blue-star-turnpike', 117, 'Blue Star Turnpike (I-95)', ['Blue Star Turnpike', 'I 95', 'I-95'], [
    ['Hampton Main', 'hampton-main', [[-70.856247, 42.962443, 8, 'northbound'], [-70.856414, 42.962462, 188, 'southbound']]],
    ['Hampton Side', 'hampton-side', [[-70.860576, 42.964255, 56, 'exit 2 ramp'], [-70.860713, 42.964404, 236, 'exit 2 ramp']], 30],
  ]],
  ['nh-everett-turnpike', 118, 'F.E. Everett Turnpike (incl. I-93 Hooksett)', ['Everett Turnpike', 'F.E. Everett Turnpike', 'I 93', 'I-93'], [
    ['Hooksett Main', 'hooksett-main', [[-71.473617, 43.085179, 351, 'northbound'], [-71.473776, 43.08516, 171, 'southbound']]],
    ['Bedford Main', 'bedford-main', [[-71.464959, 42.915068, 353, 'northbound'], [-71.465379, 42.915021, 173, 'southbound']]],
  ]],
  ['nh-spaulding-turnpike', 120, 'Spaulding Turnpike (NH 16)', ['Spaulding Turnpike', 'NH 16', 'NH-16'], [
    ['Dover Toll', 'dover', [[-70.841961, 43.138341, 343, 'northbound'], [-70.842183, 43.138288, 163, 'southbound']]],
    ['Rochester Toll', 'rochester', [[-70.964757, 43.275022, 319, 'northbound'], [-70.964892, 43.274932, 137, 'southbound']]],
  ]],
];

function build(ctx) {
  const file = ctx.manual('nh-turnpikes', 'rates.pdf', SRC.schedule);
  const sched = parseSchedule(execFileSync('pdftotext', ['-layout', file, '-'], { maxBuffer: 1 << 26 }).toString());
  if (!SRC.versions.some((v) => v.printed === sched.effective)) throw new Error(`NH schedule effective "${sched.effective}": add it to SRC.versions`);
  const sources = [{ title: `NHDOT NH Turnpike System toll rate schedule, effective ${sched.effective} (saved by the owner)`, url: SRC.schedule }];
  const col = (plaza, k) => AXLES.map((a) => sched.plazas[plaza][k][CLASS_OF[a]]);
  return FACILITIES.map(([id, fhwa, name, roads, plazas]) => {
    const points = plazas.flatMap(([plaza, pid, pts, radiusM]) =>
      pts.map(([lng, lat, bearing, label], i) => ({ id: `${id}-${pid}-${i}`, name: `${plaza} (${label})`, at: [lng, lat], bearing, ...(radiusM ? { radiusM } : {}) })),
    );
    const rates = (v) =>
      Object.fromEntries(
        plazas.flatMap(([plaza, pid, pts]) =>
          pts.map((_, i) => [`${id}-${pid}-${i}`, { '*': v.unpublished ? { ezpass: AXLES.map(() => null), cash: AXLES.map(() => null) } : { ezpass: col(plaza, 'ezpass'), cash: col(plaza, 'cash') } }]),
        ),
      );
    return {
      id,
      name,
      operator: SRC.operator,
      states: ['NH'],
      fhwaIds: [fhwa],
      kind: 'point',
      status: 'verified',
      roads,
      vehicleClass: { scheme: 'axles', note: 'Trucks: dual rear tires, class 5 (2 axles) to class 10 (7 axles); 5 axles = class 8' },
      payments: {
        ezpass: { key: 'cash', label: 'Cash rate (E-ZPass not issued in New Hampshire)', issuers: [{ agencies: ['NH'], key: 'ezpass', label: 'NH E-ZPass' }] },
        plate: { key: 'cash', label: 'Cash fare (no plate rate published)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      points,
      notes: [
        'Barrier plazas charged in both directions; the E-ZPass fare is for NH E-ZPass accounts only, every other issuer pays the cash fare.',
        'New rates take effect on 2027-01-01 by state law; that schedule is not loaded yet, so later trips show "Rate unavailable".',
        ...(id === 'nh-everett-turnpike' ? ['The Hooksett exit 11 and Merrimack exit 10 ramp tolls are not placed (their charged movements are not published).'] : []),
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: rates(v) })),
    };
  });
}

export default {
  id: 'nh-turnpikes',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [117, 118, 120],
  sources: [], // the only source is manual: the monthly watch cannot download it
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // NHDOT toll rate schedule effective 2020-01-01 (saved by the owner 2026-12-14), class 8 = 5 axles dual rear tires
    { facility: 'nh-blue-star-turnpike', entry: 'nh-blue-star-turnpike-hampton-main-0', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 495, source: 'Hampton Main, class 8, E-ZPass $4.95' },
    { facility: 'nh-blue-star-turnpike', entry: 'nh-blue-star-turnpike-hampton-main-1', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 550, source: 'Hampton Main, class 8, cash $5.50' },
    { facility: 'nh-everett-turnpike', entry: 'nh-everett-turnpike-hooksett-main-0', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 315, source: 'Hooksett Main, class 8, E-ZPass $3.15' },
    { facility: 'nh-spaulding-turnpike', entry: 'nh-spaulding-turnpike-dover-0', exit: '*', axles: 2, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 150, source: 'Dover Toll, class 5 (2 axles dual), cash $1.50' },
  ],
};
