// NYC Congestion Relief Zone (Manhattan Central Business District toll; inventory addition X-1), Triborough Bridge and
// Tunnel Authority (MTA Bridges and Tunnels). Tolled since 2025-01-05.
//
// Sources (official):
//  - the toll schedule "TBTA Central Business District (CBD) Charges", parsed on every refresh:
//    https://www.mta.info/document/138931 (linked as "full toll schedule" from the MTA pages below). Page 1: E-ZPass
//    entry charges, peak and overnight, and the per-trip tunnel crossing credits; page 2: other fare media (Tolls by
//    Mail). Three phases: 2025-2027, 2028-2030, from 2031.
//  - https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/about and .../faq: peak 5 am-9 pm weekdays and
//    9 am-9 pm weekends; credits only in the peak and only with E-ZPass; out-of-state E-ZPass pays the E-ZPass rate;
//    tolling began 2025-01-05; a trip that starts inside the zone is charged only after leaving and re-entering.
//  - the zone boundary: MTA "Central Business District Geofence" (data.ny.gov srxy-5nxn), the area of Manhattan south
//    of and including 60th Street WITHOUT the FDR Drive, the West Side Highway/Route 9A, the Battery Park Underpass and
//    the Hugh L. Carey Tunnel connections to West Street: seven polygons, the gaps between them are those roadways.
// Classes: "Single-unit trucks" (class 2) and "Multi-unit trucks ... a power unit carrying one or more trailers"
// (class 3). The app's axle setting: 2 axles = single-unit, 3+ axles = multi-unit (a tractor-trailer has 3+).
// Charged on EACH entry: the schedule caps only classes 1 and 5 (cars, motorcycles) at once a day.
// Not modelled: Gridlock Alert Days (the Authority "reserves the right" to charge 25% more), exemptions and the
// low-income plan (cars only).
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'MTA Bridges and Tunnels (Triborough Bridge and Tunnel Authority)',
  schedule: 'https://www.mta.info/document/138931',
  about: 'https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/about',
  faq: 'https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/faq',
  geofence: 'https://data.ny.gov/resource/srxy-5nxn.json',
  // Phase 1 began 2025-01-05 (FAQ). The schedule dates the later phases by year only ("2028-2030", "starting 2031"):
  // they are entered from January 1 and marked as estimates until the MTA announces the day.
  versions: [
    { id: 'phase-1', phase: 0, from: '2025-01-05T00:00:00-05:00', to: '2028-01-01T00:00:00-05:00' },
    { id: 'phase-2', phase: 1, from: '2028-01-01T00:00:00-05:00', to: '2031-01-01T00:00:00-05:00', estimate: 'Phase 2 (2028–2030) charge of the official schedule; the MTA has not yet announced the day in 2028 it takes effect' },
    { id: 'phase-3', phase: 2, from: '2031-01-01T00:00:00-05:00', to: null, estimate: 'Phase 3 (from 2031) charge of the official schedule; the MTA has not yet announced the day in 2031 it takes effect' },
  ],
};

const CLASSES = {
  scheme: 'cbd',
  classes: [
    { id: '2', axles: [2], note: 'Single-unit trucks' },
    { id: '3', axles: [3, 4, 5, 6, 7], note: 'Multi-unit trucks (tractor-trailers)' },
  ],
};
axleMap(CLASSES); // throws if the scheme is ambiguous

const money = (s) => Math.round(Number(s) * 100);
const amounts = (line) => [...line.matchAll(/\$(\d+\.\d\d)/g)].map((m) => money(m[1]));

/** The block of one vehicle class ("3 Multi-unit trucks …") on a schedule page, up to the next class. */
function classBlock(page, n, label) {
  const lines = page.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^\\s*${n}\\s+${label}`, 'i').test(l));
  if (start < 0) throw new Error(`CBD schedule: class ${n} (${label}) not found`);
  const end = lines.findIndex((l, i) => i > start && /^\s*\d\s+[A-Z]/.test(l));
  return lines.slice(start, end < 0 ? undefined : end);
}

/** The three phase amounts on the first line of `block` matching `re`. */
function row(block, re, what) {
  const line = block.find((l) => re.test(l));
  const v = line ? amounts(line) : [];
  if (v.length !== 3) throw new Error(`CBD schedule: ${what}: expected 3 phase amounts, got "${line?.trim() ?? 'no line'}"`);
  return v;
}

const PEAK = /^\s*Peak period \(5am-9pm weekdays, 9am-9pm weekends\)/i;
const NIGHT = /^\s*Overnight period \(9pm-5am weekdays, 9pm-9am weekends\)/i;
const NJ = /If entering the CBD via the Lincoln Tunnel or Holland Tunnel/i;
const MTA = /If entering or exiting the CBD via the Queens-Midtown Tunnel or Hugh L\. Carey Tunnel/i;
const TRUCKS = [
  [2, 'Single-unit trucks'],
  [3, 'Multi-unit trucks'],
];

/**
 * Pure: the schedule's `pdftotext -layout` pages → { [class 2|3]: { peak, overnight, mailPeak, mailOvernight, creditNj,
 * creditMta } }, each [phase 1, phase 2, phase 3] in cents. Throws when a page, class or row is missing.
 */
export function parseSchedule(pages) {
  const ez = pages.find((p) => /E-ZPass Customers/i.test(p));
  const other = pages.find((p) => /Customers Using Fare Media Other Than E-ZPass/i.test(p));
  if (!ez || !other) throw new Error('CBD schedule: the E-ZPass or the other-fare-media page is missing');
  for (const p of [ez, other]) {
    if (!/PHASE 1\s+PHASE 2\s+PHASE 3/.test(p) || !/2025-2027\s+2028-2030\s+starting 2031/.test(p)) throw new Error('CBD schedule: phase columns changed');
  }
  const out = {};
  for (const [n, label] of TRUCKS) {
    const a = classBlock(ez, n, label);
    const b = classBlock(other, n, label);
    out[n] = {
      peak: row(a, PEAK, `class ${n} E-ZPass peak`),
      overnight: row(a, NIGHT, `class ${n} E-ZPass overnight`),
      creditNj: row(a, NJ, `class ${n} Lincoln/Holland credit`),
      creditMta: row(a, MTA, `class ${n} Queens-Midtown/Carey credit`),
      mailPeak: row(b, PEAK, `class ${n} other media peak`),
      mailOvernight: row(b, NIGHT, `class ${n} other media overnight`),
    };
  }
  return out;
}

/** Pure: the geofence rows (GeoJSON polygons, possibly as strings) → outer rings rounded to 6 decimals. */
export function parseGeofence(json) {
  const rows = JSON.parse(json);
  if (!Array.isArray(rows) || !rows.length) throw new Error('CBD geofence: no polygons');
  return rows.map((r, i) => {
    const g = typeof r.polygon === 'string' ? JSON.parse(r.polygon) : r.polygon;
    if (g?.type !== 'Polygon' || !Array.isArray(g.coordinates?.[0]) || g.coordinates[0].length < 4) throw new Error(`CBD geofence: row ${i} is not a polygon`);
    return g.coordinates[0].map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
  });
}

/** Pure: cents for axles 2..7 (2 = single-unit, 3+ = multi-unit) of one field and phase. */
export function ratesFor(t, field, phase) {
  return AXLES.map((a) => t[a <= 2 ? 2 : 3][field][phase]);
}

const ZONE = 'America/New_York';
const PAYMENTS = {
  ezpass: { key: 'peak', label: 'E-ZPass, peak', offPeak: { key: 'overnight', agencies: ['*'], label: 'E-ZPass, overnight' } },
  plate: { key: 'mail-peak', label: 'Tolls by Mail, peak', offPeak: { key: 'mail-overnight', agencies: ['*'], label: 'Tolls by Mail, overnight' } },
  cash: { key: 'mail-peak', label: 'Tolls by Mail, peak (cashless)', offPeak: { key: 'mail-overnight', agencies: ['*'], label: 'Tolls by Mail, overnight (cashless)' } },
};

/** Crossing credits, by the charge points of the Port Authority and MTA adapters (crossed in their charged direction). */
const CREDITS = [
  { id: 'credit-nj-tunnels', label: 'entered via the Lincoln or Holland Tunnel', entry: ['pa-lincoln-tunnel-ny', 'nj-portal'], exit: [], field: 'creditNj' },
  {
    id: 'credit-mta-tunnels',
    label: 'entered or left via the Queens-Midtown or Hugh L. Carey Tunnel',
    entry: ['mta-queens-midtown-tunnel-0', 'mta-hugh-l-carey-tunnel-0'],
    exit: ['mta-queens-midtown-tunnel-1', 'mta-hugh-l-carey-tunnel-1'],
    field: 'creditMta',
  },
];

function build(ctx) {
  const t = parseSchedule(ctx.pdfPages(SRC.schedule));
  const polygons = parseGeofence(ctx.text(SRC.geofence));
  ctx.log(`${polygons.length} polygons`);
  const sources = [
    { title: 'TBTA Central Business District (CBD) Charges (Congestion Relief Zone toll schedule)', url: SRC.schedule },
    { title: 'MTA: About the Congestion Relief Zone toll', url: SRC.about },
  ];
  const zero = AXLES.map(() => 0);
  return [
    {
      id: 'nyc-congestion-relief-zone',
      name: 'NYC Congestion Relief Zone',
      operator: SRC.operator,
      states: ['NY'],
      kind: 'zone',
      fhwaIds: [],
      extraIds: ['X-1'],
      status: 'verified',
      roads: [],
      vehicleClass: { scheme: 'cbd', note: 'Multi-unit trucks (2 axles: single-unit trucks)' },
      payments: PAYMENTS,
      accepts: ['e-zpass'],
      timeBands: {
        zone: ZONE,
        peak: { weekdays: [['05:00', '21:00']], weekendAllDay: false, weekends: [['09:00', '21:00']] },
        basis: 'time of entry into the zone',
      },
      zone: { polygons, credits: CREDITS.map((c) => ({ id: c.id, label: c.label, entry: c.entry, exit: c.exit })) },
      notes: [
        'Charged on each entry into Manhattan south of and including 60th Street; staying on the FDR Drive or the West Side Highway/Route 9A is not an entry. Trucks have no daily cap.',
        'Peak 5 am–9 pm weekdays, 9 am–9 pm weekends; overnight rates are 75% lower. Any E-ZPass linked to the plate pays the E-ZPass rate; otherwise Tolls by Mail.',
        'Crossing credit in the peak with E-ZPass only, after entering via the Lincoln or Holland Tunnel, or entering or leaving via the Queens-Midtown or Hugh L. Carey Tunnel (one credit per entry). Gridlock Alert Days (up to 25% more) are not modelled.',
      ],
      verified: ctx.today,
      sources: [...sources, { title: 'MTA Central Business District Geofence (data.ny.gov)', url: 'https://data.ny.gov/d/srxy-5nxn' }, { title: 'Congestion Relief Zone FAQ', url: SRC.faq }],
      versions: SRC.versions.map((v) => {
        const col = (peak, night) => ({ peak: ratesFor(t, peak, v.phase), overnight: ratesFor(t, night, v.phase) });
        const entry = { ...col('peak', 'overnight'), ...Object.fromEntries(Object.entries(col('mailPeak', 'mailOvernight')).map(([k, r]) => [`mail-${k}`, r])) };
        const credit = (field) => ({ peak: ratesFor(t, field, v.phase), overnight: zero, 'mail-peak': zero, 'mail-overnight': zero });
        return {
          id: v.id,
          from: v.from,
          to: v.to,
          sources,
          pricing: 'time-of-day',
          rates: { entry: { '*': entry }, ...Object.fromEntries(CREDITS.map((c) => [c.id, { '*': credit(c.field) }])) },
          ...(v.estimate ? { estimatedCols: ['peak', 'overnight', 'mail-peak', 'mail-overnight'], estimateNote: v.estimate } : {}),
        };
      }),
    },
  ];
}

export default {
  id: 'congestion-relief-zone',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [],
  sources: [SRC.schedule, SRC.geofence],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // TBTA CBD Charges (https://www.mta.info/document/138931), read 2026-12-14; class 3 = multi-unit trucks
    { facility: 'nyc-congestion-relief-zone', entry: 'entry', exit: '*', axles: 5, pay: 'peak', at: '2026-12-15T12:00:00-05:00', cents: 2160, source: 'E-ZPass, class 3 multi-unit trucks, peak, phase 1: $21.60' },
    { facility: 'nyc-congestion-relief-zone', entry: 'entry', exit: '*', axles: 5, pay: 'overnight', at: '2026-12-15T23:00:00-05:00', cents: 540, source: 'E-ZPass, class 3, overnight, phase 1: $5.40' },
    { facility: 'nyc-congestion-relief-zone', entry: 'entry', exit: '*', axles: 5, pay: 'mail-peak', at: '2026-12-15T12:00:00-05:00', cents: 3240, source: 'Other fare media, class 3, peak, phase 1: $32.40' },
    { facility: 'nyc-congestion-relief-zone', entry: 'credit-nj-tunnels', exit: '*', axles: 5, pay: 'peak', at: '2026-12-15T12:00:00-05:00', cents: 1200, source: 'Class 3 peak per-trip credit, entering via the Lincoln or Holland Tunnel, phase 1: $12.00' },
    { facility: 'nyc-congestion-relief-zone', entry: 'credit-mta-tunnels', exit: '*', axles: 5, pay: 'peak', at: '2026-12-15T12:00:00-05:00', cents: 600, source: 'Class 3 peak per-trip credit, Queens-Midtown or Hugh L. Carey Tunnel, phase 1: $6.00' },
    { facility: 'nyc-congestion-relief-zone', entry: 'entry', exit: '*', axles: 2, pay: 'peak', at: '2026-12-15T12:00:00-05:00', cents: 1440, source: 'E-ZPass, class 2 single-unit trucks, peak, phase 1: $14.40' },
  ],
};
