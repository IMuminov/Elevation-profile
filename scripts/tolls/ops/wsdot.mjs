// Washington State DOT toll facilities (T2-F): SR 16 Tacoma Narrows Bridge (FHWA 285), SR 520 bridge (Albert D.
// Rosellini / Evergreen Point, FHWA 316) and the SR 99 tunnel (Seattle, inventory addition X-4).
//
// Sources (official, read 2026-12-15): WSDOT's three tolling pages, parsed on every refresh (tables "Number of Axles |
// Good To Go! Pass | Toll Booth | Pay By Mail" for the bridge; time-of-day tables by axle count, weekday and weekend,
// "Good To Go! Pass | Pay By Mail", for SR 520 and SR 99). The pages carry no date: the effective dates come from the
// Washington State Register rules that adopted these tables (TNB WSR 22-18-016, effective October 1, 2022; SR 520
// WSR 24-15-035, effective August 15, 2024; SR 99 WSR 25-11-070, effective July 1, 2025). Since May 1, 2026
// (WSR 26-08-076) the Transportation Commission posts rates on its own site instead of the WAC. A changed table fails
// the build (`EXPECT`): add it as a new version with its date.
// Directions: TNB "Tolls are only collected for trips headed to Tacoma" (eastbound); SR 520 "Tolls are collected for both
// directions of the bridge"; SR 99 "Tolls are collected in both directions as you exit the tunnel".
// Pay By Mail = Good To Go! + $1 per axle on every row (WSR rules). The SR 99 page prints the five-axle 6–7 a.m. Pay By
// Mail cell as $8.80; WSR 25-11-070 Table 10b says $8.90 (`TYPOS`).
// Not modelled: Pay By Plate (Good To Go! + $0.25), the holiday (weekend-rate) days.
// Positions: OSM (read 2026-12-15): TNB eastbound span midpoint; SR 520 "Medina" gantries; SR 99 gantries at the north
// (northbound) and south (southbound) portals.
import { axleMap } from '../classes.mjs';
import { money, pageText } from './plazas.mjs';

const OPERATOR = 'Washington State Department of Transportation';
const BASE = 'https://wsdot.wa.gov/travel/roads-bridges/toll-roads-bridges-tunnels/';
const PAGES = { tnb: `${BASE}tacoma-narrows-bridge-tolling`, sr520: `${BASE}sr-520-bridge-tolling`, sr99: `${BASE}sr-99-tunnel-tolling` };
const WSR = {
  tnb: 'https://lawfilesext.leg.wa.gov/law/wsr/2022/18/22-18-016.htm',
  sr520: 'https://lawfilesext.leg.wa.gov/law/wsr/2024/15/24-15-035.htm',
  sr99: 'https://lawfilesext.leg.wa.gov/law/wsr/2025/11/25-11-070.htm',
};
const FROM = { tnb: '2022-10-01T00:00:00-07:00', sr520: '2024-08-15T00:00:00-07:00', sr99: '2025-07-01T00:00:00-07:00' };
/** A cell of the version in `FROM` (2-axle Good To Go!): another value means a new schedule. */
const EXPECT = { tnb: 450, sr520: 490, sr99: 280 };
/** Known misprints on the WSDOT pages: [facility, axles, 'wd' | 'we', start minute, column] → [printed, official]. */
const TYPOS = [{ fac: 'sr99', axles: 5, day: 'wd', start: 360, col: 'mail', printed: 880, value: 890, source: 'WSR 25-11-070 Table 10b' }];

const WORDS = ['Two', 'Three', 'Four', 'Five', 'Six'];
const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const text = (html) => pageText(html).replace(/’/g, "'").replace(/[ \t]+/g, ' ');

/** "7 a.m." → 420; "12 a.m." → 0; "11:59 p.m." → 1439 */
function minutes(s) {
  const m = s.trim().match(/^(\d{1,2})(?::(\d\d))? ([ap])\.m\.$/);
  if (!m) throw new Error(`WSDOT: unreadable time "${s}"`);
  return ((Number(m[1]) % 12) + (m[3] === 'p' ? 12 : 0)) * 60 + Number(m[2] ?? 0);
}

/** Row label → [start, end) minute bands (an end of 0 means midnight; a range over midnight is split). */
export function bandsOf(label) {
  const l = label.trim();
  if (/all day/i.test(l)) return [[0, 1440]];
  const m = l.match(/^(.+?) to (.+)$/);
  if (!m) throw new Error(`WSDOT: unreadable band "${l}"`);
  const a = minutes(m[1]);
  const b = minutes(m[2]) || 1440;
  return a < b ? [[a, b]] : [[a, 1440], [0, b]];
}

/** Rows "| label | $a | $b" in a piece of page text. */
function rows(t) {
  return [...t.matchAll(/\| ([^|$]+?) \| \$([\d.,]+) \| \$([\d.,]+)/g)].map((m) => ({ label: m[1].trim(), gtg: money(m[2]), mail: money(m[3]) }));
}

function between(t, a, b) {
  const i = t.search(a);
  if (i < 0) throw new Error(`WSDOT: "${a}" not found`);
  const rest = t.slice(i);
  const j = rest.slice(1).search(b);
  return j < 0 ? rest : rest.slice(0, j + 1);
}

/** Pure: Tacoma Narrows page → { gtg, booth, mail: cents[6] for axles 2..7 } ("Six or more" covers 7). */
export function parseTnb(html) {
  const t = text(html);
  if (!/Tolls are only collected for trips headed to Tacoma/.test(t)) throw new Error('TNB: direction sentence changed');
  const out = { gtg: [], booth: [], mail: [] };
  for (const w of WORDS) {
    const m = t.match(new RegExp(`\\| ${w}[^|$]*\\| \\$([\\d.]+) \\| \\$([\\d.]+) \\| \\$([\\d.]+)`));
    if (!m) throw new Error(`TNB: row "${w}" not found`);
    out.gtg.push(money(m[1]));
    out.booth.push(money(m[2]));
    out.mail.push(money(m[3]));
  }
  if (!/\| Six or more \|/.test(t)) throw new Error('TNB: "Six or more" row changed');
  for (const k of Object.keys(out)) out[k].push(out[k][4]);
  return out;
}

/**
 * Pure: SR 520 or SR 99 page → per axle count (2..6) { wd, we }: rows of { bands, gtg, mail }. 2-axle tables are
 * "Weekday toll rates" / "Weekend toll rates"; heavier ones "<N>-axle vehicle (weekday |weekend )?toll rates".
 */
export function parseTimed(html, fac) {
  const t = text(html);
  const dir = fac === 'sr520' ? /Tolls are collected for both directions of the bridge/ : /Tolls are collected in both directions as you exit the tunnel/;
  if (!dir.test(t)) throw new Error(`${fac}: direction sentence changed`);
  const multi = t.search(/Multi-axle toll rates/);
  if (multi < 0) throw new Error(`${fac}: no multi-axle tables`);
  const two = t.slice(0, multi);
  const tables = {};
  const split = (list) => ({
    wd: list.filter((r) => !/weekend/i.test(r.label)).map((r) => ({ ...r, bands: bandsOf(r.label) })),
    we: list.filter((r) => /weekend/i.test(r.label)).map((r) => ({ ...r, bands: bandsOf(/all day/i.test(r.label) ? 'all day' : r.label.replace(/^Weekend /, '')) })),
  });
  {
    const wd = rows(between(two, /Weekday toll rates \(Monday through Friday\)/, /Weekend toll rates/));
    const we = rows(between(two, /Weekend toll rates/, /\*Holidays|Multi-axle/)).map((r) => ({ ...r, label: `Weekend ${r.label}` }));
    tables[2] = split([...wd, ...we]);
  }
  const heavy = t.slice(multi);
  WORDS.slice(1).forEach((w, k) => {
    const next = WORDS[k + 2] ? new RegExp(`${WORDS[k + 2]}-axle vehicle`) : /Para obtener|Related links|Exemptions/;
    const part = between(heavy, new RegExp(`${w}-axle vehicle`), next);
    if (fac === 'sr520') {
      const wd = rows(between(part, new RegExp(`${w}-axle vehicle weekday`), /weekend toll rates/));
      const we = rows(between(part, new RegExp(`${w}-axle vehicle weekend`), /$^/)).map((r) => ({ ...r, label: `Weekend ${r.label}` }));
      tables[k + 3] = split([...wd, ...we]);
    } else {
      tables[k + 3] = split(rows(part));
    }
  });
  for (const [n, tb] of Object.entries(tables)) {
    for (const d of ['wd', 'we']) {
      const covered = tb[d].flatMap((r) => r.bands).reduce((s, [a, b]) => s + b - a, 0);
      if (covered !== 1440) throw new Error(`${fac}: ${n}-axle ${d} bands cover ${covered} minutes, not a day`);
    }
  }
  return tables;
}

/** Tables → slot starts and cents per column key (gtg-wd-0500, mail-we-0800, …) for axles 2..7 (7: no rate). */
export function timedRates(tables, fac) {
  const starts = (d) => [...new Set(Object.values(tables).flatMap((tb) => tb[d].flatMap((r) => r.bands.map(([a]) => a))))].sort((a, b) => a - b);
  const slots = { wd: starts('wd'), we: starts('we') };
  /** @type {Record<string, number[]>} */
  const cols = {};
  const fixes = [];
  for (const d of ['wd', 'we']) {
    for (const s of slots[d]) {
      for (const col of ['gtg', 'mail']) cols[`${col}-${d}-${hhmm(s).replace(':', '')}`] = [-1, -1, -1, -1, -1, -1];
      for (let n = 2; n <= 6; n += 1) {
        const row = tables[n][d].find((r) => r.bands.some(([a, b]) => s >= a && s < b));
        if (!row) throw new Error(`${fac}: ${n}-axle ${d} has no rate at ${hhmm(s)}`);
        let mail = row.mail;
        const typo = TYPOS.find((x) => x.fac === fac && x.axles === n && x.day === d && x.start === s && x.col === 'mail');
        if (typo && mail === typo.printed) {
          mail = typo.value;
          fixes.push(`${n}-axle ${hhmm(s)} Pay By Mail ${typo.printed} → ${typo.value} (${typo.source})`);
        }
        if (mail !== row.gtg + 100 * n) throw new Error(`${fac}: ${n}-axle ${d} ${hhmm(s)}: Pay By Mail ${mail} is not Good To Go! ${row.gtg} + $${n}`);
        cols[`gtg-${d}-${hhmm(s).replace(':', '')}`][n - 2] = row.gtg;
        cols[`mail-${d}-${hhmm(s).replace(':', '')}`][n - 2] = mail;
      }
    }
  }
  return { slots, cols, fixes };
}

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Issuer steps choosing the slot column of `col` ('gtg' | 'mail') by time of entry (Pacific). */
function steps(col, slots, label) {
  const one = (d, s, k, list) => {
    const end = hhmm(list[k + 1] ?? 1440);
    const band = [[hhmm(s), end]];
    return { key: `${col}-${d}-${hhmm(s).replace(':', '')}`, label: `${label} (${d === 'wd' ? 'weekday' : 'weekend'} ${hhmm(s)}–${end})`, weekdays: d === 'wd' ? band : [], weekends: d === 'we' ? band : [] };
  };
  return [...slots.wd.map((s, k) => one('wd', s, k, slots.wd)), ...slots.we.map((s, k) => one('we', s, k, slots.we))];
}

const POINTS = {
  tnb: [{ id: 'wsdot-tnb-eb', name: 'Tacoma Narrows Bridge (eastbound, to Tacoma)', at: [-122.551041, 47.268146], bearing: 140, radiusM: 30 }],
  sr520: [
    { id: 'wsdot-sr520-eb', name: 'SR 520 bridge, Medina toll gantry (eastbound)', at: [-122.235924, 47.636641], bearing: 101, radiusM: 50 },
    { id: 'wsdot-sr520-wb', name: 'SR 520 bridge, Medina toll gantry (westbound)', at: [-122.235782, 47.63701], bearing: 285, radiusM: 50 },
  ],
  sr99: [
    { id: 'wsdot-sr99-nb', name: 'SR 99 tunnel, north portal toll gantry (northbound)', at: [-122.344224, 47.622478], bearing: 26, radiusM: 40 },
    { id: 'wsdot-sr99-sb', name: 'SR 99 tunnel, south portal toll gantry (southbound)', at: [-122.335558, 47.595412], bearing: 181, radiusM: 40 },
  ],
};

const GTG = 'Good To Go! pass';
const MAIL = 'Pay By Mail';

function build(ctx) {
  const tnb = parseTnb(ctx.text(PAGES.tnb));
  if (tnb.gtg[0] !== EXPECT.tnb) throw new Error(`TNB: 2-axle Good To Go! ${tnb.gtg[0]}, the ${FROM.tnb.slice(0, 10)} schedule has ${EXPECT.tnb}: add a new version`);
  const timed = {};
  for (const fac of ['sr520', 'sr99']) {
    const tables = parseTimed(ctx.text(PAGES[fac]), fac);
    const r = timedRates(tables, fac);
    const peak = Math.max(...tables[2].wd.map((x) => x.gtg));
    if (peak !== EXPECT[fac]) throw new Error(`${fac}: 2-axle weekday peak ${peak}, the ${FROM[fac].slice(0, 10)} schedule has ${EXPECT[fac]}: add a new version`);
    for (const f of r.fixes) ctx.log(`${fac} corrected ${f}`);
    timed[fac] = r;
  }
  const common = {
    operator: OPERATOR,
    status: 'verified',
    vehicleClass: { scheme: 'axles', note: 'Number of axles: 2 (incl. motorcycles), 3, 4, 5, 6' },
    accepts: ['good-to-go'],
    verified: ctx.today,
  };
  const src = (fac, title) => [
    { title: `WSDOT: ${title} tolling (toll rates)`, url: PAGES[fac] },
    { title: `Washington State Register ${WSR[fac].match(/\d\d-\d\d-\d{3}/)[0]} (schedule effective ${FROM[fac].slice(0, 10)})`, url: WSR[fac] },
  ];
  const tnbSrc = src('tnb', 'Tacoma Narrows Bridge');
  const out = [
    {
      ...common,
      id: 'wsdot-tacoma-narrows',
      name: 'Tacoma Narrows Bridge (SR 16)',
      states: ['WA'],
      fhwaIds: [285],
      kind: 'point',
      roads: ['Tacoma Narrows Bridge', 'SR 16', 'WA 16'],
      vehicleClass: { scheme: 'axles', note: 'Number of axles: 2 (incl. motorcycles), 3, 4, 5, six or more' },
      payments: {
        ezpass: { key: 'gtg', label: GTG },
        plate: { key: 'mail', label: MAIL },
        cash: { key: 'booth', label: 'Toll booth (cash or card, exit 8)' },
      },
      points: POINTS.tnb,
      notes: ['Eastbound only (to Tacoma); westbound is free. Fixed rates at any time.', 'Only Good To Go! is read: other transponders are billed by mail.'],
      sources: tnbSrc,
      versions: [{ id: FROM.tnb.slice(0, 10), from: FROM.tnb, to: null, sources: tnbSrc, rates: { 'wsdot-tnb-eb': { '*': tnb } } }],
    },
  ];
  for (const [fac, f] of Object.entries({
    sr520: { id: 'wsdot-sr520', name: 'SR 520 bridge (Evergreen Point Floating Bridge)', fhwaIds: [316], title: 'SR 520 bridge', roads: ['SR 520', 'WA 520', 'Evergreen Point Floating Bridge', 'Albert D. Rosellini Bridge'], note: 'Both directions, at the Medina gantry.' },
    sr99: { id: 'wsdot-sr99-tunnel', name: 'SR 99 tunnel (Seattle)', fhwaIds: [], extraIds: ['X-4'], title: 'SR 99 tunnel', roads: ['SR 99', 'WA 99', 'State Route 99', 'SR 99 Tunnel'], note: 'Both directions, as you exit the tunnel (north portal northbound, south portal southbound).' },
  })) {
    const { slots, cols } = timed[fac];
    const sources = src(fac, f.title);
    out.push({
      ...common,
      id: f.id,
      name: f.name,
      states: ['WA'],
      fhwaIds: f.fhwaIds,
      ...(f.extraIds ? { extraIds: f.extraIds } : {}),
      kind: 'point',
      roads: f.roads,
      payments: {
        ezpass: { key: 'gtg-wd-0000', label: GTG, issuers: [{ agencies: ['*'], key: 'gtg-wd-0000', label: GTG, zone: 'America/Los_Angeles', steps: steps('gtg', slots, GTG) }] },
        plate: { key: 'mail-wd-0000', label: MAIL, issuers: [{ agencies: ['*'], key: 'mail-wd-0000', label: MAIL, zone: 'America/Los_Angeles', steps: steps('mail', slots, MAIL) }] },
        cash: { key: 'mail-wd-0000', label: 'No cash: Pay By Mail', issuers: [{ agencies: ['*'], key: 'mail-wd-0000', label: 'No cash: Pay By Mail', zone: 'America/Los_Angeles', steps: steps('mail', slots, 'No cash: Pay By Mail') }] },
      },
      ...(fac === 'sr99' ? { restrictions: { hazmat: 'No hazardous materials in the SR 99 tunnel' } } : {}),
      points: POINTS[fac],
      notes: [
        f.note,
        'Rates by time of day, weekday and weekend; holidays (weekend rate) are not modelled. Pay By Plate (Good To Go! + $0.25) is not modelled.',
        'All-electronic: only Good To Go! is read; other transponders are billed by mail. Seven or more axles: no published rate.',
      ],
      sources,
      versions: [{ id: FROM[fac].slice(0, 10), from: FROM[fac], to: null, pricing: 'time-of-day', sources, rates: Object.fromEntries(POINTS[fac].map((p) => [p.id, { '*': cols }])) }],
    });
  }
  return out;
}

export default {
  id: 'wsdot',
  operator: OPERATOR,
  region: 'west',
  fhwaIds: [285, 316],
  sources: [PAGES.tnb, PAGES.sr520, PAGES.sr99, WSR.tnb, WSR.sr520, WSR.sr99],
  versions: () => Object.values(FROM).map((f) => f.slice(0, 10)),
  classes: CLASSES,
  build,
  fixtures: [
    // WSDOT tolling pages, read 2026-12-15
    { facility: 'wsdot-tacoma-narrows', entry: 'wsdot-tnb-eb', exit: '*', axles: 5, pay: 'gtg', at: '2026-12-15T10:00:00-08:00', cents: 1125, source: 'TNB, Five axles, Good To Go! $11.25' },
    { facility: 'wsdot-sr520', entry: 'wsdot-sr520-eb', exit: '*', axles: 5, pay: 'gtg-wd-0700', at: '2026-12-15T08:00:00-08:00', cents: 1225, source: 'SR 520, five-axle weekday 7–10 a.m., Good To Go! $12.25' },
    { facility: 'wsdot-sr99-tunnel', entry: 'wsdot-sr99-nb', exit: '*', axles: 5, pay: 'mail-wd-1500', at: '2026-12-15T16:00:00-08:00', cents: 1200, source: 'SR 99, five-axle 3–6 p.m., Pay By Mail $12.00' },
  ],
};
