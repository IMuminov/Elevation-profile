// Pennsylvania Turnpike (FHWA 208–212, 132): I-76/276 mainline, I-476 Northeast Extension, I-95 connector; and the
// secondary roads (FHWA 214–217, 311, addition X-14).
// Interchange coordinates from the official toll calculator; rates parsed from the official E-ZPass and Toll By
// Plate schedule PDFs. Part T1-G2 adds the PA secondary roads (Toll 376, Turnpike 576, 66 and 43) from the same PDFs
// as four more ticket facilities; their parsers are in ./pennsylvania-secondary.mjs.
import { axleMap } from '../classes.mjs';
import { AXLES, cents, r6 } from '../lib.mjs';
import { SECONDARY, axleClasses, beltwayMapRates, bboxPages, gantriesFromAxleMap, gantriesFromTable, pairGrid, tablePage } from './pennsylvania-secondary.mjs';

const SRC = {
  operator: 'Pennsylvania Turnpike Commission',
  calculator: 'https://www.paturnpike.com/toll-calculator',
  versions: [
    {
      id: '2026',
      from: '2026-01-04T00:00:00-05:00',
      to: '2027-01-03T12:00:00-05:00',
      ezpass:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2026/2026-e-zpass-11-20-rev.pdf?sfvrsn=f79492f8_3',
      plate:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2026/2026-toll-by-plate-(tbp)-11-20-rev2.pdf?sfvrsn=2bbbe95a_0',
    },
    {
      id: '2027',
      from: '2027-01-03T12:00:00-05:00',
      to: null,
      ezpass:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2027/2027-e-zpass.pdf?sfvrsn=76a5f4fc_4',
      plate:
        'https://files.paturnpike.com/production/docs/default-source/resources/tolls/toll-schedule-2027/2027-toll-by-plate.pdf?sfvrsn=78ef8e68_4',
    },
  ],
};

function paServerData(ctx) {
  const html = ctx.text(SRC.calculator);
  const i = html.indexOf('var serverData');
  const start = html.indexOf('{', i);
  let depth = 0, j = start;
  for (; j < html.length; j++) {
    if (html[j] === '{') depth++;
    else if (html[j] === '}' && --depth === 0) break;
  }
  return JSON.parse(html.slice(start, j + 1));
}

/** Schedule columns, in order. Trucks use the high-profile (over 7 ft 6 in) column for 2..7 axles; see CLASSES. */
const PA_COLUMNS = ['2L', '2H', '3L', '3H', '4L', '4H', '5L', '5H', '6L', '6H', '7H'];
/** PA schedule columns: L = up to 7 ft 6 in high, H = over. A tractor-trailer is high profile. */
const CLASSES = {
  scheme: 'axles-height',
  classes: PA_COLUMNS.map((c) => ({ id: c, axles: [Number(c[0])], high: c.endsWith('H') })),
};
const CLASS_OF = axleMap(CLASSES);
const PA_HIGH = AXLES.map((a) => PA_COLUMNS.indexOf(CLASS_OF[a]));
const PA_ROADS = new Set(['76', '276', '476', 'I-95']);

function parsePaSchedule(ctx, url) {
  const rates = {};
  for (const page of ctx.pdfPages(url)) {
    const lines = page.split('\n');
    const head = lines.slice(0, 12).join(' ');
    if (!/Toll Schedule/i.test(head)) continue;
    const road = head.match(/Toll Schedule:\s*(I-?\d+|\d+)/i)?.[1]?.replace(/^I-?(?=\d)/, '') ?? '';
    if (!['76', '276', '476', '95'].includes(road.replace('I-', ''))) continue;
    const entry = head.match(/#\s*(\d+)/)?.[1];
    if (!entry) continue;
    for (const line of lines) {
      const m = line.match(/^\s*(\d+)\s+(.+?)\s+((?:\$[\d,]+\.\d\d\s*){11})\s*$/);
      if (!m) continue;
      const vals = m[3].trim().split(/\s+/).map(cents);
      (rates[entry] ??= {})[m[1]] = PA_HIGH.map((k) => vals[k]);
    }
  }
  return rates;
}

/** 2026 map labels → gantry codes (the 2027 tables print the codes themselves). */
const MAP_LABELS = {
  376: [[/^Exit 17 \(/, 'B17'], [/^West Toll 376 \(W18\)/, 'B18'], [/^Exit 20 \(/, 'B20'], [/^Exit 29 \(/, 'B29'], [/^East Toll 376 \(E30\)/, 'B30']],
  66: [[/^Exit 4 \(/, 'G04'], [/^AKH Mainline 5 \(M66\)/, 'G05'], [/^Exit 6 \(/, 'G06'], [/^Exit 8 \(/, 'G08'], [/^Exit 9 \(/, 'G09']],
};
/** The 2026 map page of a road: the one naming all its gantries' labels. */
const MAP_MARK = { 376: 'W18', 576: 'S14', 66: 'M66' };

/** Gantries of one road in one schedule PDF; `ref2027` (that road's 2027 gantries) supplies the 2026 maps' rules. */
function secondaryGantries(ctx, url, key, like, ref2027) {
  const road = SECONDARY[key];
  const table = tablePage(ctx.pdfPages(url), key);
  if (table) return gantriesFromTable(table, road, like);
  if (!ref2027) throw new Error(`${road.name}: no toll schedule table in ${url}`);
  const page = bboxPages(ctx.pdfBbox(url)).find((ws) => ws.some((w) => w.text.includes(MAP_MARK[key])) && ws.some((w) => w.text === 'Class' || w.text === '2H'));
  if (!page) throw new Error(`${road.name}: no rate map in ${url}`);
  if (key === '576') {
    const vals = beltwayMapRates(page, PA_COLUMNS);
    return ref2027.map((g) => ({ ...g, vals }));
  }
  const rules = Object.fromEntries(ref2027.map((g) => [g.code, g.rule]));
  return gantriesFromAxleMap(page, road, MAP_LABELS[key], rules);
}

/** A version's rates at most 10 % above the previous version's, gantry by gantry (catches a mis-read map). */
function checkStep(road, prev, next) {
  for (const g of next) {
    const p = prev.find((x) => x.code === g.code);
    if (!p) continue; // a new toll point (M55 opened 2026-11-20)
    g.vals.forEach((c, i) => {
      if (c < p.vals[i] || c > p.vals[i] * 1.1 + 1) throw new Error(`${road.name}: ${g.code} column ${i + 1} goes from ${p.vals[i]} to ${c} cents`);
    });
  }
}

function secondaryFacilities(ctx, sd) {
  const out = [];
  for (const [key, road] of Object.entries(SECONDARY)) {
    const nodes = [];
    for (const t of sd.tollInterchanges) {
      if (!t.title.includes(`[${key}]`)) continue;
      const id = t.title.split(' - ')[0].trim();
      if (road.drop.includes(id)) continue;
      const name = t.title.split('] ')[1]?.trim() ?? t.title;
      nodes.push({ id, name, road: road.label, at: [[r6(t.longitude), r6(t.latitude)]] });
    }
    nodes.sort((a, b) => Number(a.id) - Number(b.id));
    if (nodes.length < 5) throw new Error(`${road.name}: only ${nodes.length} interchanges in the toll calculator`);
    const toAxles = road.scheme === 'axles-height' ? (v) => PA_HIGH.map((k) => v[k]) : axleClasses;
    const last = SRC.versions[SRC.versions.length - 1];
    const ez27 = secondaryGantries(ctx, last.ezpass, key);
    const tbp27 = secondaryGantries(ctx, last.plate, key, ez27);
    const versions = SRC.versions.map((v) => {
      const ez = v === last ? ez27 : secondaryGantries(ctx, v.ezpass, key, null, ez27);
      const tbp = v === last ? tbp27 : secondaryGantries(ctx, v.plate, key, ez, ez27);
      if (v !== last) {
        checkStep(road, ez, ez27);
        checkStep(road, tbp, tbp27);
      }
      return {
        id: v.id,
        from: v.from,
        to: v.to,
        sources: [
          { title: `PA Turnpike ${v.id} E-ZPass toll schedule (${road.name} page)`, url: v.ezpass },
          { title: `PA Turnpike ${v.id} Toll By Plate toll schedule (${road.name} page)`, url: v.plate },
        ],
        rates: pairGrid(nodes.map((n) => n.id), { ezpass: ez, plate: tbp }, toAxles),
      };
    });
    const gantries = ez27.map((g) => (g.rule.ramp ? `${g.code} (ramp: entry ${road[g.rule.entry]}, exit ${road[g.rule.exit]})` : `${g.code} (mainline, both directions)`));
    out.push({
      id: road.id,
      name: road.name,
      operator: SRC.operator,
      states: ['PA'],
      fhwaIds: road.fhwaIds,
      ...(road.extraIds ? { extraIds: road.extraIds } : {}),
      kind: 'ticket',
      status: 'verified',
      roads: road.roads,
      vehicleClass:
        road.scheme === 'axles-height'
          ? { scheme: 'axles-height', note: 'High profile (over 7 ft 6 in): 2H–7H columns of the official schedule' }
          : { scheme: 'axles', note: 'Axle classes 1–5 = 2, 3, 4, 5, 6+ axles (class 4 = 5 axles)' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass' },
        plate: { key: 'plate', label: 'Toll By Plate' },
        cash: { key: 'plate', label: 'Toll By Plate (no cash on the PA Turnpike)' },
      },
      accepts: ['e-zpass'],
      nodes,
      notes: [
        `The schedule prints a toll per gantry: ${gantries.join('; ')}. Each entry–exit toll is the sum of the gantries the trip passes; a trip that passes none is $0.`,
        'Interchange coordinates from the official toll calculator (paturnpike.com).',
        ...(key === '43' ? ['M55 and Exit 57 (West Mifflin/Clairton) opened 2026-11-20; the 2027 table also lists "Exit 57 – Toll" with no amount, the map says "No Toll" (no toll assumed).'] : []),
        ...(road.drop.length ? [`Interchange ${road.drop.join(', ')} left out: it lies within 2 km of the PA Turnpike mainline (no gantry between it and its neighbour).`] : []),
      ],
      sources: [{ title: 'PA Turnpike toll calculator (interchange list and coordinates)', url: SRC.calculator }],
      verified: ctx.today,
      versions,
    });
  }
  return out;
}

function build(ctx) {
  const sd = paServerData(ctx);
  const byNum = new Map();
  for (const t of sd.tollInterchanges) {
    const road = t.title.match(/\[([^\]]+)\]/)?.[1] ?? '';
    if (!PA_ROADS.has(road)) continue;
    const num = t.title.split(' - ')[0].trim();
    const name = t.title.split('] ')[1]?.trim() ?? t.title;
    const node = byNum.get(num) ?? { id: num, name, road: road === 'I-95' ? 'I-95' : `I-${road}`, at: [] };
    node.at.push([r6(t.longitude), r6(t.latitude)]);
    byNum.set(num, node);
  }
  const versions = SRC.versions.map((v) => {
    const ez = parsePaSchedule(ctx, v.ezpass);
    const tbp = parsePaSchedule(ctx, v.plate);
    const rates = {};
    for (const [en, row] of Object.entries(ez)) {
      for (const [ex, arr] of Object.entries(row)) {
        if (!byNum.has(en) || !byNum.has(ex) || en === ex) continue;
        (rates[en] ??= {})[ex] = { ezpass: arr, plate: tbp[en]?.[ex] ?? null };
      }
    }
    return {
      id: v.id,
      from: v.from,
      to: v.to,
      sources: [
        { title: `PA Turnpike ${v.id} E-ZPass toll schedule`, url: v.ezpass },
        { title: `PA Turnpike ${v.id} Toll By Plate toll schedule`, url: v.plate },
      ],
      rates,
    };
  });
  const nodes = [...byNum.values()].sort((a, b) => Number(a.id) - Number(b.id));
  return [
    {
      id: 'pa-turnpike',
      name: 'Pennsylvania Turnpike',
      operator: SRC.operator,
      states: ['PA'],
      fhwaIds: [208, 209, 210, 211, 212, 132],
      kind: 'ticket',
      status: 'verified',
      roads: ['Pennsylvania Turnpike', 'Turnpike', 'Northeast Extension', 'I 76', 'I 276', 'I 476'],
      vehicleClass: { scheme: 'axles-height', note: 'High profile (over 7 ft 6 in): 2H–7H columns of the official schedule' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass' },
        plate: { key: 'plate', label: 'Toll By Plate' },
        cash: { key: 'plate', label: 'Toll By Plate (no cash on the PA Turnpike)' },
      },
      accepts: ['e-zpass'],
      nodes,
      notes: [
        'Interchange-to-interchange rates; open-road-tolling gantries east of Reading are already folded into the schedule.',
        'Gateway (Ohio line) collects eastbound only; the Delaware River Bridge (H43) charge is included in trips to/from 42/43.',
        'Coordinates from the official toll calculator (paturnpike.com).',
      ],
      sources: [{ title: 'PA Turnpike toll calculator (interchange list and coordinates)', url: SRC.calculator }],
      verified: ctx.today,
      versions,
    },
    ...secondaryFacilities(ctx, sd),
  ];
}

export default {
  id: 'pennsylvania',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [208, 209, 210, 211, 212, 132, 214, 215, 216, 217, 311],
  sources: [SRC.calculator, ...SRC.versions.flatMap((v) => [v.ezpass, v.plate])],
  versions: () => SRC.versions.map((v) => v.id),
  /** the calculator page embeds per-request data, so its hash changes on every download (ignored by the watch) */
  volatile: [SRC.calculator],
  classes: CLASSES,
  build,
  fixtures: [
    { facility: 'pa-turnpike', entry: '2', exit: '247', axles: 5, pay: 'ezpass', at: '2026-12-09T10:00:00-05:00', cents: 16805, source: 'PA Turnpike toll calculator, Gateway (2) → Harrisburg East (247), class 5H E-ZPass' },
    { facility: 'pa-turnpike', entry: '43', exit: '2', axles: 5, pay: 'ezpass', at: '2026-12-09T10:00:00-05:00', cents: 24860, source: 'PA Turnpike 2026 E-ZPass schedule, 43 → 2, 5H' },
    { facility: 'pa-turnpike', entry: '2', exit: '43', axles: 5, pay: 'ezpass', at: '2026-12-09T10:00:00-05:00', cents: 24981, source: 'PA Turnpike 2026 E-ZPass schedule, 2 → 43, 5H' },
    { facility: 'pa-turnpike', entry: '95', exit: '74', axles: 5, pay: 'ezpass', at: '2026-12-09T10:00:00-05:00', cents: 1520, source: 'PA Turnpike 2026 E-ZPass schedule, Northeast Extension 95 → 74, 5H' },
    // T1-G2 secondary roads: one gantry each (the trip passes only that gantry), copied from the schedule cells
    { facility: 'pa-beaver-valley', entry: '15', exit: '17', axles: 5, pay: 'ezpass', at: '2026-12-15T10:00:00-05:00', cents: 660, source: 'PA Turnpike 2026 E-ZPass schedule p. 55, Toll 376 Exit 17 Mt. Jackson ramp (exit eastbound), Class 4' },
    { facility: 'pa-southern-beltway', entry: '2', exit: '4', axles: 5, pay: 'ezpass', at: '2027-02-01T10:00:00-05:00', cents: 702, source: 'PA Turnpike 2027 E-ZPass schedule p. 62, Turnpike 576 S3 Toll Point (S03), Class 5H' },
    { facility: 'pa-amos-k-hutchinson', entry: '0', exit: '4', axles: 5, pay: 'plate', at: '2027-02-01T10:00:00-05:00', cents: 1728, source: 'PA Turnpike 2027 Toll By Plate schedule, Turnpike 66 Exit 4 West Newton (G04, exit northbound), Class 4' },
    { facility: 'pa-mon-fayette', entry: '18', exit: '22', axles: 5, pay: 'ezpass', at: '2027-02-01T10:00:00-05:00', cents: 1120, source: 'PA Turnpike 2027 E-ZPass schedule p. 66, Turnpike 43 Milepost 19 Mainline Toll Point (M19), Class 4' },
  ],
};
