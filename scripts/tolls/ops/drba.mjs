// Delaware River and Bay Authority: Delaware Memorial Bridge (FHWA 27), I-295 / US 40 between New Jersey and Delaware.
//
// Sources (official, read 2026-12-14), both parsed on every refresh:
//  - toll rate page, "Delaware Memorial Bridge Toll Rate Schedule Effective April 1, 2025" (phase I): two- to six-axle
//    dual-tire vehicles and "Special: any combination of axles greater than six, per axle"; E-ZPass and cash columns;
//  - press release of 2026-11-24 (Resolution 26-53) with the phase II "Toll Rate Schedule" effective 2027-02-01:
//    "5-axle combinations move from $35.00 E-ZPass / $40.00 Cash to $45.00 / $50.00"; "Any video tolls will be charged
//    at the cash rate";
//  - charged direction: the 2025 annual report says "The bridge is a one-way tolling facility"; the toll plaza is on
//    I-295 southbound in Delaware (DRBA police release, "I-295 Southbound west of the Delaware Memorial Bridge Toll
//    Plaza"), so tolls are paid Delaware-bound (southbound) only.
// The local DE/NJ E-ZPass discount and the commuter plans apply to passenger cars only. Over-width (10 ft+) loads pay a
// special rate and must use lane 13: not modelled. Over seven axles: the per-axle "Special" rate times the axles.
import { axleMap } from '../classes.mjs';
import { bridgeFacility, htmlText, money } from './delaware-bridges.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Delaware River and Bay Authority',
  page: 'https://www.delawarememorialbridge.com/toll-rates',
  phase2: 'https://www.drba.net/sites/default/files/2026-12/DMB_New_Toll_Rates_2027-rel-B.pdf',
  release: 'https://www.drba.net/press-release/drba-modifies-phase-ii-delaware-memorial-bridge-toll-structure-plan',
  report: 'https://www.drba.net/sites/default/files/2026-06/2025_DRBA_Annual_Comprehensive_Financial_Report-061026.pdf',
  plaza: 'https://www.drba.net/press-release/four-vehicle-accident-west-delaware-memorial-bridge-toll-plaza',
};

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n], note: n === 7 ? 'per-axle special rate (more than six axles)' : undefined })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

const WORDS = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six' };
/**
 * Pure: the schedule text (web page or the phase II PDF) → { ezpass: cents[6], cash: cents[6] } for axles 2..7.
 * Truck rows read "Five Axle Dual-Tire Vehicles … 5 $35.00 $40.00" (2025 page) or "FIVE AXLE TRUCKS OR COMBINATION 5
 * $45.00 $50.00" (2027 PDF); E-ZPass first. Seven axles = 7 × the "Special" per-axle rate. Throws when a row is missing.
 */
export function parseSchedule(text) {
  const t = text.replace(/\s+/g, ' ');
  const row = {};
  for (const n of [2, 3, 4, 5, 6]) {
    const m = t.match(new RegExp(`${WORDS[n]} Axles? (?:Dual-Tire Vehicles|Trucks)[^$]*? ${n} \\$([\\d.]+) \\$([\\d.]+)`, 'i'));
    if (!m) throw new Error(`DMB schedule: no ${n}-axle truck row`);
    row[n] = [money(m[1]), money(m[2])];
  }
  const s = t.match(/Specials? [^$]*?per axle \$([\d.]+) \$([\d.]+)/i);
  if (!s) throw new Error('DMB schedule: no per-axle special row');
  const col = (i) => AXLES.map((a) => (a <= 6 ? row[a][i] : a * money(s[i + 1])));
  return { ezpass: col(0), cash: col(1) };
}

const ID = 'drba-delaware-memorial-bridge';
/** Midpoint of the southbound (Delaware-bound) span, OpenStreetMap, with its heading. */
const POINT = [-75.522588, 39.690517, 293];

function build(ctx) {
  const sources = [
    { title: 'Delaware Memorial Bridge toll rates (effective April 1, 2025)', url: SRC.page },
    { title: 'DRBA release: phase II toll schedule from February 1, 2027 (with rate chart)', url: SRC.phase2 },
    { title: 'DRBA 2025 annual report ("a one-way tolling facility")', url: SRC.report },
    { title: 'DRBA police release (toll plaza on I-295 southbound)', url: SRC.plaza },
  ];
  const versions = [
    { id: '2025', from: '2025-04-01T00:00:00-04:00', to: '2027-02-01T00:00:00-05:00', rates: parseSchedule(htmlText(ctx.text(SRC.page))) },
    { id: '2027', from: '2027-02-01T00:00:00-05:00', to: null, rates: parseSchedule(ctx.pdfPages(SRC.phase2).join('\n')) },
  ];
  const op = {
    operator: SRC.operator,
    vehicleClass: { scheme: 'axles', note: 'Dual-tire vehicles and combinations by axle count; over six axles a per-axle rate' },
    payments: {
      ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
      plate: { key: 'cash', label: 'Video toll (charged at the cash rate)' },
      cash: { key: 'cash', label: 'Cash' },
    },
    accepts: ['e-zpass'],
    notes: [
      'Tolls are collected southbound (into Delaware) only; the New Jersey-bound crossing is free.',
      'Over-width loads (10 ft or more) pay a special rate and must use lane 13: not modelled.',
      'Position: midpoint of the southbound span (OpenStreetMap), not the toll plaza itself.',
    ],
    sources,
    versions,
  };
  return [
    bridgeFacility(ctx, op, {
      id: ID,
      fhwa: 27,
      name: 'Delaware Memorial Bridge',
      roads: ['Delaware Memorial Bridge', 'I 295', 'I-295', 'US 40', 'US-40'],
      states: ['NJ', 'DE'],
      at: [POINT[0], POINT[1]],
      bearing: POINT[2],
      dir: 'sb',
      label: 'southbound, to Delaware',
    }),
  ];
}

export default {
  id: 'drba',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [27],
  sources: [SRC.page, SRC.phase2, SRC.release, SRC.report, SRC.plaza],
  versions: () => ['2025', '2027'],
  classes: CLASSES,
  build,
  fixtures: [
    // DMB toll rate page (effective April 1, 2025) and the phase II chart (effective February 1, 2027), read 2026-12-14
    { facility: ID, entry: `${ID}-sb`, exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 3500, source: 'Five-axle dual-tire vehicles, E-ZPass: $35.00 (2025)' },
    { facility: ID, entry: `${ID}-sb`, exit: '*', axles: 5, pay: 'cash', at: '2026-12-14T10:00:00-05:00', cents: 4000, source: 'Five-axle dual-tire vehicles, cash: $40.00 (2025)' },
    { facility: ID, entry: `${ID}-sb`, exit: '*', axles: 5, pay: 'ezpass', at: '2027-03-01T10:00:00-05:00', cents: 4500, source: 'Phase II, five-axle trucks or combination, E-ZPass: $45.00 (from 2027-02-01)' },
  ],
};
