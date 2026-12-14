// Pennsylvania Turnpike (FHWA 208–212, 132): I-76/276 mainline, I-476 Northeast Extension, I-95 connector.
// Interchange coordinates from the official toll calculator; rates parsed from the official E-ZPass and Toll By
// Plate schedule PDFs. Part T1-G extends this adapter for the PA secondary roads (do not write a new one).
import { axleMap } from '../classes.mjs';
import { AXLES, cents, r6 } from '../lib.mjs';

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
  ];
}

export default {
  id: 'pennsylvania',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [208, 209, 210, 211, 212, 132],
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
  ],
};
