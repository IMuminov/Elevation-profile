// Ohio Turnpike (FHWA 196). Template adapter: copy this file's shape for a new operator (see docs/TOLLS.md).
// 2026 rates come from the official calculator's data file (its logic is ported below); 2027 and 2028 are parsed
// from the official schedule-of-tolls PDFs. The 2026 PDF is parsed too and must agree with the calculator.
import vm from 'node:vm';
import { AXLES, decode6, hav, r6 } from '../lib.mjs';

const SRC = {
  operator: 'Ohio Turnpike and Infrastructure Commission',
  calculator: 'https://www.ohioturnpike.org/travelers/toll-information/toll-rate-calculator',
  calculatorJs: 'https://www.ohioturnpike.org/js/rate_calculator_2026_combined.js',
  schedule:
    'https://www.ohioturnpike.org/docs/default-source/schedule-of-tolls/new-toll-system/2026-schedule-of-tolls---new-toll-system.pdf?sfvrsn=fc30f2c4_2',
  from: '2026-01-01T00:00:00-05:00',
  to: '2027-01-01T00:00:00-05:00',
  /** Later years are parsed from the official schedule-of-tolls PDFs (published through 2028 on the 2024–2028 page). */
  scheduleIndex: 'https://www.ohioturnpike.org/schedule-of-tolls-(2024-2028)',
  later: [
    {
      id: '2027',
      from: '2027-01-01T00:00:00-05:00',
      to: '2028-01-01T00:00:00-05:00',
      pdf: 'https://www.ohioturnpike.org/docs/default-source/schedule-of-tolls/new-toll-system/2027-schedule-of-tolls---new-toll-system.pdf?sfvrsn=ec30f2c4_2',
    },
    {
      id: '2028',
      from: '2028-01-01T00:00:00-05:00',
      to: '2029-01-01T00:00:00-05:00',
      pdf: 'https://www.ohioturnpike.org/docs/default-source/schedule-of-tolls/new-toll-system/2028-schedule-of-tolls---new-toll-system.pdf?sfvrsn=e030f2c4_2',
    },
  ],
};

/** Routing service used once, at build time, to trace the turnpike centreline (interchanges are placed by milepost). */
const CENTERLINE = {
  url: 'https://valhalla1.openstreetmap.de/route',
  from: [-84.8065, 41.6935],
  to: [-80.4946171, 40.9039627],
  paBorderLon: -80.519,
  paBorderMilepost: 241.2,
};

function ohioCalculator(ctx) {
  const sandbox = { structuredClone };
  vm.createContext(sandbox);
  vm.runInContext(`${ctx.text(SRC.calculatorJs)}\nthis.__out = { interchangesrate, tolls, barrierTolls };`, sandbox);
  return sandbox.__out;
}

/** Port of the official calculator (ohioturnpike.org, calculatetoll()): barrier tolls + ticket between 49 and 211. */
function ohioTrip({ tolls, barrierTolls }, en, ex, cls, pay) {
  const dir = en <= ex ? 'eastbound' : 'westbound';
  if (dir === 'eastbound' && ([142, 151, 215].includes(en) || [216, 234].includes(ex))) return null;
  if (dir === 'westbound' && ([142, 151, 215].includes(ex) || [216, 234].includes(en))) return null;
  const barrier = (plaza, d) => (plaza === 4 || plaza === 239 ? barrierTolls[d][plaza][cls][pay] : 0);
  const b = en === 239 && ex === 239 ? barrier(en, 'westbound') + barrier(ex, 'eastbound') : barrier(en, dir) + barrier(ex, dir);
  const aEn = en < 49 && 49 < ex ? 49 : en > 211 && 211 > ex ? 211 : en;
  const aEx = en > 49 && 49 > ex ? 49 : en < 211 && 211 < ex ? 211 : ex;
  const base = (aEn < 49 && aEx < 49) || (aEn > 211 && aEx > 211) ? 0 : tolls[aEn]?.[aEx]?.[cls]?.[pay];
  if (typeof base !== 'number' || typeof b !== 'number') return null;
  return Math.round((base + b) * 100);
}

/** Parses an official Ohio schedule PDF into the same shape as the calculator data: dollars, payment index 0 cash, 1 E-ZPass, 2 V-Toll, 3 unpaid. */
const OH_PAY = [
  [/Video E-ZPass/i, 2],
  [/E-ZPass/i, 1],
  [/Cash\/Credit/i, 0],
  [/Unpaid Toll/i, 3],
];
function parseOhioSchedule(ctx, url) {
  const tolls = {};
  const barrierTolls = { eastbound: { 4: {}, 239: {} }, westbound: { 4: {}, 239: {} } };
  for (const page of ctx.pdfPages(url)) {
    const head = page.match(/SCHEDULE OF TOLLS\s*[–-]\s*(.+?)\s+CLASS\s+(\d)\b/i);
    if (!head) continue;
    const pay = OH_PAY.find(([re]) => re.test(head[1]))?.[1];
    const cls = Number(head[2]);
    if (pay === undefined) continue;
    const lines = page.split('\n');
    const hdr = lines.find((l) => /^\s*Class\s+\d\s+Interchange\s+MP\s/.test(l));
    if (!hdr) continue;
    const cols = hdr.replace(/^.*?\bMP\b/, '').trim().split(/\s+/).filter((t) => /^\d+$/.test(t)).slice(0, 22).map(Number);
    for (const l of lines) {
      const m = l.match(/^\s*[^\d]+?\s+(\d{2,3})\s+((?:(?:\d*\.\d\d|N\/A)\s*)+)\s*(?:\d{2,3})?\s*$/);
      if (!m) continue;
      const row = Number(m[1]);
      const ri = cols.indexOf(row);
      if (ri < 0) continue;
      const vals = m[2].trim().split(/\s+/);
      if (vals.length !== cols.length - 1) throw new Error(`Ohio schedule row ${row} class ${cls}: ${vals.length} values`);
      const others = cols.filter((c) => c !== row);
      others.forEach((c, k) => {
        // N/A = partial interchange pair (142, 151): recorded as null and never priced
        (((tolls[row] ??= {})[c] ??= {})[cls] ??= [])[pay] = vals[k] === 'N/A' ? null : Number(vals[k]);
      });
    }
    const b = page.match(/Westgate Barrier\s+([\d.]+)\s+Eastgate Barrier\s+([\d.]+)/);
    if (!b) throw new Error(`Ohio schedule class ${cls}: no barrier tolls`);
    for (const d of ['eastbound', 'westbound']) (barrierTolls[d][4][cls] ??= [])[pay] = Number(b[1]);
    // Eastgate is collected in one direction (westbound) only; the 2026 calculator data has the same shape
    (barrierTolls.westbound[239][cls] ??= [])[pay] = Number(b[2]);
    (barrierTolls.eastbound[239][cls] ??= [])[pay] = 0;
  }
  return { tolls, barrierTolls };
}

/** Both sources must agree on every ticket toll and barrier toll of the year they share. */
function assertSameOhio(a, b, what) {
  let n = 0;
  for (const [en, row] of Object.entries(a.tolls)) {
    for (const [ex, byCls] of Object.entries(row)) {
      if (en === ex) continue; // degenerate same-plaza entries are never used
      for (const cls of [2, 3, 4, 5, 6, 7]) {
        for (let pay = 0; pay < 4; pay++) {
          const x = byCls[cls]?.[pay];
          const y = b.tolls[en]?.[ex]?.[cls]?.[pay];
          if (typeof x === 'number' && y !== null && x !== y) throw new Error(`${what}: ${en}→${ex} class ${cls} pay ${pay}: calculator ${x} vs PDF ${y}`);
          if (typeof x === 'number') n++;
        }
      }
    }
  }
  for (const d of ['eastbound', 'westbound']) {
    for (const plaza of [4, 239]) {
      for (const cls of [2, 3, 4, 5, 6, 7]) {
        for (let pay = 0; pay < 4; pay++) {
          if (a.barrierTolls[d][plaza][cls][pay] !== b.barrierTolls[d][plaza][cls][pay]) {
            throw new Error(`${what}: ${d} barrier ${plaza} class ${cls} pay ${pay}`);
          }
        }
      }
    }
  }
  return `PDF parser matches the official calculator on ${n} ticket tolls and all barrier tolls`;
}

function ohioCenterline(ctx) {
  const q = JSON.stringify({
    locations: [CENTERLINE.from, CENTERLINE.to].map(([lon, lat]) => ({ lat, lon })),
    costing: 'auto',
    costing_options: { auto: { use_tolls: 1, use_highways: 1 } },
    directions_type: 'maneuvers',
    shape_format: 'polyline6',
  });
  const j = JSON.parse(ctx.text(`${CENTERLINE.url}?json=${encodeURIComponent(q)}`));
  const leg = j.trip.legs[0];
  const shape = decode6(leg.shape);
  const on = leg.maneuvers.filter((m) => (m.street_names ?? []).includes('Ohio Turnpike'));
  const a = on[0].begin_shape_index, b = on[on.length - 1].end_shape_index;
  const line = shape.slice(a, b + 1);
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + hav(line[i - 1], line[i]));
  // milepost = road distance (miles), anchored where the line crosses the Pennsylvania border
  let k = line.findIndex((p) => p[0] >= CENTERLINE.paBorderLon);
  const f = (CENTERLINE.paBorderLon - line[k - 1][0]) / (line[k][0] - line[k - 1][0]);
  const borderD = cum[k - 1] + f * (cum[k] - cum[k - 1]);
  const mpAt = (d) => CENTERLINE.paBorderMilepost - (borderD - d) / 1609.344;
  return { line, cum, mpAt, startMp: mpAt(0) };
}

function build(ctx) {
  const calc = ohioCalculator(ctx);
  const cl = ohioCenterline(ctx);
  const at = (mp) => {
    let i = cl.cum.findIndex((d) => cl.mpAt(d) >= mp);
    if (i <= 0) i = 1;
    const d0 = cl.mpAt(cl.cum[i - 1]), d1 = cl.mpAt(cl.cum[i]);
    const t = Math.max(0, Math.min(1, (mp - d0) / (d1 - d0 || 1)));
    const p = cl.line[i - 1], q = cl.line[i];
    return [r6(p[0] + (q[0] - p[0]) * t), r6(p[1] + (q[1] - p[1]) * t)];
  };
  const nodes = calc.interchangesrate.map((x) => ({ id: String(x.milepost), name: x.name, road: 'Ohio Turnpike', mp: x.milepost, at: [at(x.milepost)] }));
  const PAY = { cash: 0, ezpass: 1, vtoll: 2, plate: 3 };
  const ratesFor = (src) => {
    const rates = {};
    for (const en of nodes) {
      for (const ex of nodes) {
        if (en.id === ex.id && en.id !== '239') continue;
        const row = {};
        let any = false;
        for (const [key, idx] of Object.entries(PAY)) {
          // Ohio classes 2..7 are "high" 2..7-axle vehicles (class 5 = high 5-axle / low 6-axle); see CLASSES
          const arr = AXLES.map((ax) => ohioTrip(src, en.mp, ex.mp, ax, idx));
          if (arr.some((v) => v != null)) any = true;
          row[key] = arr;
        }
        if (any) (rates[en.id] ??= {})[ex.id] = row;
      }
    }
    return rates;
  };
  const rates = ratesFor(calc);
  const laterVersions = SRC.later.map((v) => ({
    id: v.id,
    from: v.from,
    to: v.to,
    sources: [{ title: `Ohio Turnpike ${v.id} schedule of tolls`, url: v.pdf }],
    rates: ratesFor(parseOhioSchedule(ctx, v.pdf)),
  }));
  ctx.log(`2026: ${assertSameOhio(calc, parseOhioSchedule(ctx, SRC.schedule), '2026')}`);
  return [
    {
      id: 'ohio-turnpike',
      name: 'Ohio Turnpike',
      operator: SRC.operator,
      states: ['OH'],
      fhwaIds: [196],
      kind: 'ticket',
      status: 'verified',
      roads: ['Ohio Turnpike', 'I 80', 'I 90', 'I 76'],
      vehicleClass: { scheme: 'axles-height', note: 'Classes 2–7: high-profile (over 7 ft 6 in) vehicles with 2–7 axles' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass' },
        plate: { key: 'plate', label: 'Unpaid toll (plate invoice)' },
        cash: { key: 'cash', label: 'Cash/credit' },
      },
      nodes,
      notes: [
        'Rates computed with the official calculator logic: barrier tolls at Westgate (4) and Eastgate (239) plus the ticket between toll points 49 and 211.',
        `Interchanges placed by official milepost along the turnpike centreline (traced once at build time, anchored at the Pennsylvania line, MP ${CENTERLINE.paBorderMilepost}); position error ≈ 0.5 mi.`,
      ],
      sources: [
        { title: 'Ohio Turnpike 2026 toll rate calculator data', url: SRC.calculatorJs },
        { title: 'Ohio Turnpike 2026 schedule of tolls', url: SRC.schedule },
        { title: 'Ohio Turnpike schedules of tolls 2024–2028', url: SRC.scheduleIndex },
      ],
      verified: ctx.today,
      versions: [
        { id: '2026', from: SRC.from, to: SRC.to, sources: [{ title: 'Ohio Turnpike 2026 rates', url: SRC.calculator }], rates },
        ...laterVersions,
      ],
    },
  ];
}

export default {
  id: 'ohio',
  operator: SRC.operator,
  region: 'midwest',
  fhwaIds: [196],
  sources: [SRC.calculatorJs, SRC.schedule, ...SRC.later.map((v) => v.pdf)],
  versions: () => ['2026', ...SRC.later.map((v) => v.id)],
  /** Ohio vehicle classes: by axles and height (over 7 ft 6 in = "high"). Trucks use the high classes 2–7. */
  classes: {
    scheme: 'axles-height',
    classes: [
      { id: '1', axles: [2], high: false },
      { id: '2', axles: [2], high: true },
      { id: '3', axles: [3], high: true },
      { id: '4', axles: [4], high: true },
      { id: '5', axles: [5], high: true },
      { id: '6', axles: [6], high: true },
      { id: '7', axles: [7], high: true },
    ],
  },
  build,
  /** Official examples; checked on every build and by tests/unit/tollFixtures.test.ts. */
  fixtures: [
    { facility: 'ohio-turnpike', entry: '239', exit: '218', axles: 5, pay: 'ezpass', at: '2026-12-09T10:00:00-05:00', cents: 925, source: 'Ohio Turnpike toll rate calculator (Eastgate barrier 239 → 218, class 5, E-ZPass)' },
    { facility: 'ohio-turnpike', entry: '49', exit: '211', axles: 5, pay: 'ezpass', at: '2026-12-09T10:00:00-05:00', cents: 4250, source: 'Ohio Turnpike 2026 schedule of tolls, class 5 E-ZPass, 49 → 211' },
    { facility: 'ohio-turnpike', entry: '49', exit: '211', axles: 5, pay: 'ezpass', at: '2027-02-01T10:00:00-05:00', cents: 4375, source: 'Ohio Turnpike 2027 schedule of tolls, class 5 E-ZPass, 49 → 211' },
    { facility: 'ohio-turnpike', entry: '49', exit: '211', axles: 5, pay: 'ezpass', at: '2028-02-01T10:00:00-05:00', cents: 4500, source: 'Ohio Turnpike 2028 schedule of tolls, class 5 E-ZPass, 49 → 211' },
  ],
};
