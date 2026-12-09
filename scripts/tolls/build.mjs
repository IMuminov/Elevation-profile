// Builds the static toll tariff files in public/tolls/ from official sources (see sources.mjs).
//   node scripts/tolls/build.mjs            # use cached downloads in .cache/tolls when present
//   node scripts/tolls/build.mjs --refresh  # download everything again
// Requires curl and pdftotext (poppler-utils). Output is deterministic for the same inputs.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import { FHWA, NJ, OH, OH_CENTERLINE, PA } from './sources.mjs';

const CACHE = '.cache/tolls';
const OUT = 'public/tolls';
const REFRESH = process.argv.includes('--refresh');
const TODAY = process.env.TOLLS_VERIFIED ?? new Date().toISOString().slice(0, 10);
mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT, { recursive: true });

// ---- helpers ---------------------------------------------------------------------------------------------
const slug = (u) => u.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 150);
function download(url) {
  const file = `${CACHE}/${slug(url)}`;
  if (REFRESH || !existsSync(file)) {
    execFileSync('curl', ['-sSfL', '--retry', '3', '-A', 'Mozilla/5.0 (toll tariff build)', '-o', file, url]);
  }
  return file;
}
const text = (url) => readFileSync(download(url), 'utf8');
const pdfPages = (url) => {
  const out = execFileSync('pdftotext', ['-layout', download(url), '-'], { maxBuffer: 1 << 28 }).toString();
  return out.split('\f');
};
const cents = (s) => Math.round(Number(String(s).replace(/[$,]/g, '')) * 100);
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const decode6 = (str) => {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, res = 0;
      do {
        b = str.charCodeAt(i++) - 63;
        res |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += d;
      else lng += d;
    }
    pts.push([lng / 1e6, lat / 1e6]);
  }
  return pts;
};
const hav = (a, b) => {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
/** Axle counts 2..7 → index 0..5 in every rate array. */
const AXLES = [2, 3, 4, 5, 6, 7];

// ---- Pennsylvania Turnpike (I-76/276 mainline, I-476 Northeast Extension, I-95 connector) ---------------------
function paServerData() {
  const html = text(PA.calculator);
  const i = html.indexOf('var serverData');
  const start = html.indexOf('{', i);
  let depth = 0, j = start;
  for (; j < html.length; j++) {
    if (html[j] === '{') depth++;
    else if (html[j] === '}' && --depth === 0) break;
  }
  return JSON.parse(html.slice(start, j + 1));
}
/** PA columns: 2L 2H 3L 3H 4L 4H 5L 5H 6L 6H 7H → high-profile (over 7'6") column for 2..7 axles. */
const PA_HIGH = [1, 3, 5, 7, 9, 10];
const PA_ROADS = new Set(['76', '276', '476', 'I-95']);
function parsePaSchedule(url) {
  const rates = {};
  for (const page of pdfPages(url)) {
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
function buildPa() {
  const sd = paServerData();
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
  const versions = PA.versions.map((v) => {
    const ez = parsePaSchedule(v.ezpass);
    const tbp = parsePaSchedule(v.plate);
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
  return {
    id: 'pa-turnpike',
    name: 'Pennsylvania Turnpike',
    operator: PA.operator,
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
    nodes,
    notes: [
      'Interchange-to-interchange rates; open-road-tolling gantries east of Reading are already folded into the schedule.',
      'Gateway (Ohio line) collects eastbound only; the Delaware River Bridge (H43) charge is included in trips to/from 42/43.',
      'Coordinates from the official toll calculator (paturnpike.com).',
    ],
    sources: [{ title: 'PA Turnpike toll calculator (interchange list and coordinates)', url: PA.calculator }],
    verified: TODAY,
    versions,
  };
}

// ---- Ohio Turnpike ---------------------------------------------------------------------------------------
function ohioCalculator() {
  const ctx = { structuredClone };
  vm.createContext(ctx);
  vm.runInContext(`${text(OH.calculatorJs)}\nthis.__out = { interchangesrate, tolls, barrierTolls };`, ctx);
  return ctx.__out;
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
function parseOhioSchedule(url) {
  const tolls = {};
  const barrierTolls = { eastbound: { 4: {}, 239: {} }, westbound: { 4: {}, 239: {} } };
  for (const page of pdfPages(url)) {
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
  console.warn(`Ohio ${what}: PDF parser matches the official calculator on ${n} ticket tolls and all barrier tolls`);
}
function ohioCenterline() {
  const q = JSON.stringify({
    locations: [OH_CENTERLINE.from, OH_CENTERLINE.to].map(([lon, lat]) => ({ lat, lon })),
    costing: 'auto',
    costing_options: { auto: { use_tolls: 1, use_highways: 1 } },
    directions_type: 'maneuvers',
    shape_format: 'polyline6',
  });
  const j = JSON.parse(text(`${OH_CENTERLINE.url}?json=${encodeURIComponent(q)}`));
  const leg = j.trip.legs[0];
  const shape = decode6(leg.shape);
  const on = leg.maneuvers.filter((m) => (m.street_names ?? []).includes('Ohio Turnpike'));
  const a = on[0].begin_shape_index, b = on[on.length - 1].end_shape_index;
  const line = shape.slice(a, b + 1);
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + hav(line[i - 1], line[i]));
  // milepost = road distance (miles), anchored where the line crosses the Pennsylvania border
  let k = line.findIndex((p) => p[0] >= OH_CENTERLINE.paBorderLon);
  const f = (OH_CENTERLINE.paBorderLon - line[k - 1][0]) / (line[k][0] - line[k - 1][0]);
  const borderD = cum[k - 1] + f * (cum[k] - cum[k - 1]);
  const mpAt = (d) => OH_CENTERLINE.paBorderMilepost - (borderD - d) / 1609.344;
  return { line, cum, mpAt, startMp: mpAt(0) };
}
function buildOhio() {
  const calc = ohioCalculator();
  const cl = ohioCenterline();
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
          // Ohio classes 2..7 are "high" 2..7-axle vehicles (class 5 = high 5-axle / low 6-axle)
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
  const laterVersions = OH.later.map((v) => {
    const src = parseOhioSchedule(v.pdf);
    return {
      id: v.id,
      from: v.from,
      to: v.to,
      sources: [{ title: `Ohio Turnpike ${v.id} schedule of tolls`, url: v.pdf }],
      rates: ratesFor(src),
    };
  });
  assertSameOhio(calc, parseOhioSchedule(OH.schedule), '2026');
  return {
    id: 'ohio-turnpike',
    name: 'Ohio Turnpike',
    operator: OH.operator,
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
      `Interchanges placed by official milepost along the turnpike centreline (traced once at build time, anchored at the Pennsylvania line, MP ${OH_CENTERLINE.paBorderMilepost}); position error ≈ 0.5 mi.`,
    ],
    sources: [
      { title: 'Ohio Turnpike 2026 toll rate calculator data', url: OH.calculatorJs },
      { title: 'Ohio Turnpike 2026 schedule of tolls', url: OH.schedule },
      { title: 'Ohio Turnpike schedules of tolls 2024–2028', url: OH.scheduleIndex },
    ],
    verified: TODAY,
    versions: [
      { id: '2026', from: OH.from, to: OH.to, sources: [{ title: 'Ohio Turnpike 2026 rates', url: OH.calculator }], rates },
      ...laterVersions,
    ],
  };
}

// ---- New Jersey Turnpike ---------------------------------------------------------------------------------
function njWords(url) {
  const html = execFileSync('pdftotext', ['-bbox', download(url), '-'], { maxBuffer: 1 << 26 }).toString();
  const pages = html.split('<page').slice(1);
  return pages.map((p) =>
    [...p.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map((m) => ({
      x0: +m[1],
      y: +m[2],
      x1: +m[3],
      w: m[4].replace(/&amp;/g, '&'),
    })),
  );
}
const NJ_ID = (s) => s.replace(/\*$/, '').replace(/^0(\d)$/, '$1').replace(/^(\d)([A-Z])$/, '$1$2');
function parseNjClass(url) {
  const rates = {};
  for (const words of njWords(url)) {
    // cluster words into text lines (rows are ~7 pt apart; labels and numbers differ by up to ~1.5 pt)
    const lines = [];
    for (const w of [...words].sort((a, b) => a.y - b.y)) {
      const cur = lines[lines.length - 1];
      if (cur && w.y - cur.y0 <= 3) cur.ws.push(w);
      else lines.push({ y0: w.y, ws: [w] });
    }
    for (const l of lines) l.ws.sort((a, b) => a.x0 - b.x0);
    const header = lines.map((l) => l.ws).find((ws) => ws[0]?.w === 'Entry');
    if (!header) continue;
    const cols = header.slice(1).map((w) => ({ id: NJ_ID(w.w), x: (w.x0 + w.x1) / 2 }));
    const firstCol = cols[0].x;
    let pending = {};
    let entry = null;
    for (const { ws } of lines) {
      const label = ws.filter((w) => w.x1 < firstCol - 8).map((w) => w.w).join(' ');
      const kind = /Off-Peak/.test(label) ? 'offpeak' : /E-ZPass/.test(label) ? 'peak' : /Cash/.test(label) ? 'cash' : null;
      if (!kind) continue;
      const id = label.match(/^(\d+[A-Z]?)\b/)?.[1];
      if (kind === 'peak' && id) entry = NJ_ID(id.padStart(2, '0'));
      const vals = {};
      for (const w of ws) {
        if (!/^\d+\.\d\d$/.test(w.w)) continue;
        const cx = (w.x0 + w.x1) / 2;
        const col = cols.reduce((best, c) => (Math.abs(c.x - cx) < Math.abs(best.x - cx) ? c : best));
        vals[col.id] = cents(w.w);
      }
      pending[kind] = vals;
      if (kind === 'offpeak') {
        if (entry) {
          for (const ex of Object.keys(pending.peak ?? {})) {
            (rates[entry] ??= {})[ex] = { cash: pending.cash?.[ex] ?? null, peak: pending.peak[ex], offpeak: pending.offpeak?.[ex] ?? null };
          }
        }
        pending = {};
        entry = null;
      }
    }
  }
  return rates;
}
function buildNj() {
  const html = text(NJ.interchanges);
  const sel = html.split('id="exit"')[0];
  const nodes = [...sel.matchAll(/value="([^"]+)"\s+data-lat="([^"]+)"\s+data-lng="([^"]+)"\s+data-milemarker="([^"]*)"[\s\S]*?>\s*([^<]+?)\s*</g)].map(
    (m) => ({ id: NJ_ID(m[1]), name: m[5].replace(/^\w+:\s*/, ''), road: 'New Jersey Turnpike', mp: Number(m[4]), at: [[r6(+m[3]), r6(+m[2])]] }),
  );
  const byClass = Object.fromEntries(Object.entries(NJ.classes).map(([c, url]) => [c, parseNjClass(url)]));
  const rates = {};
  const classFor = [2, 3, 4, 5, 6, 6]; // 7-axle vehicles pay the 6+ axle class
  for (const en of nodes) {
    for (const ex of nodes) {
      const row = { cash: [], peak: [], offpeak: [] };
      let any = false;
      classFor.forEach((c) => {
        const r = byClass[c][en.id]?.[ex.id];
        for (const k of ['cash', 'peak', 'offpeak']) row[k].push(r?.[k] ?? null);
        if (r) any = true;
      });
      if (any) (rates[en.id] ??= {})[ex.id] = row;
    }
  }
  return {
    id: 'nj-turnpike',
    name: 'New Jersey Turnpike',
    operator: NJ.operator,
    states: ['NJ'],
    fhwaIds: [150, 151, 152],
    kind: 'ticket',
    status: 'verified',
    roads: ['New Jersey Turnpike', 'Turnpike', 'Newark Bay Extension', 'I 95', 'I 78'],
    vehicleClass: { scheme: 'axles', note: 'Classes 2–6: trucks with 2–6+ axles (7-axle vehicles pay class 6)' },
    payments: {
      ezpass: { key: 'peak', label: 'E-ZPass', offPeak: { key: 'offpeak', agencies: ['NJ'], label: 'NJ E-ZPass off-peak' } },
      plate: { key: 'cash', label: 'Toll By Mail (cash rate)' },
      cash: { key: 'cash', label: 'Cash' },
    },
    timeBands: {
      zone: 'America/New_York',
      peak: { weekdays: [['07:00', '09:00'], ['16:30', '18:30']], weekendAllDay: true },
      basis: 'time of entry',
    },
    nodes,
    notes: [
      'Off-peak E-ZPass discount applies to NJ-issued E-ZPass only; peak = Mon–Fri 7–9 am and 4:30–6:30 pm, all day Sat–Sun (time of entry).',
      'When a vehicle exits at 18W and 19W within 20 minutes only the 18W toll is charged (not modelled; both are listed separately).',
      'Interchange coordinates and mileposts from the official NJTA toll calculator.',
    ],
    sources: [{ title: 'NJTA toll calculator interchanges', url: NJ.interchanges }],
    verified: TODAY,
    versions: [
      {
        id: '2026',
        from: NJ.from,
        to: NJ.to,
        sources: Object.entries(NJ.classes).map(([c, url]) => ({ title: `NJ Turnpike 2026 toll schedule, class ${c}`, url })),
        rates,
      },
    ],
  };
}

// ---- Known facilities without verified tariffs (charged only where the route crosses their collection point) --
const PENDING = [
  {
    id: 'holland-tunnel',
    name: 'Holland Tunnel',
    operator: 'Port Authority of New York and New Jersey',
    states: ['NJ', 'NY'],
    fhwaIds: [124],
    kind: 'point',
    status: 'pending',
    roads: ['Holland Tunnel', 'NJ 139', 'Route 139'],
    // FHWA T-1: one-way collection, eastbound (New York-bound). Trucks over 12 ft 6 in are not allowed.
    points: [{ id: 'nj-portal', name: 'Holland Tunnel (New York-bound)', at: [-74.0341, 40.7279], bearing: 90 }],
    notes: ['Toll collected New York-bound only (FHWA T-1). Truck tariff not yet verified.'],
    sources: [{ title: FHWA.title, url: FHWA.tables[0] }],
  },
];

// ---- FHWA inventory (nationwide coverage tracking) ------------------------------------------------------------
function fhwaInventory() {
  const out = new Map();
  for (const url of FHWA.tables) {
    const html = text(url).replace(/Â/g, '');
    const part = html.match(/<caption[^>]*>([\s\S]*?)<\/caption>/)?.[1].replace(/<[^>]+>|\s+/g, ' ').trim() ?? '';
    for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) =>
        c[1].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim(),
      );
      if (cells.length < 9 || !/^\d+$/.test(cells[2])) continue;
      const id = Number(cells[2]);
      const miles = Number(part.includes('PART 3') || part.includes('PART 4') ? cells[6] : cells[7]) || 0;
      const e = out.get(id) ?? { id, state: cells[0].replace(/\s*\d+\/$/, ''), name: cells[1], authority: cells[3], part, miles: 0 };
      e.miles = Math.round((e.miles + miles) * 100) / 100;
      out.set(id, e);
    }
  }
  return [...out.values()].sort((a, b) => a.state.localeCompare(b.state) || a.id - b.id);
}

// ---- write -------------------------------------------------------------------------------------------------
/** Compact form: per version a `pay` list; each entry→exit pair is one flat array of cents, pay-major × axles 2–7 (-1 = no rate). */
function compact(f) {
  return {
    ...f,
    versions: f.versions.map((v) => {
      const pay = [...new Set(Object.values(v.rates).flatMap((row) => Object.values(row).flatMap((r) => Object.keys(r))))];
      const rates = {};
      for (const [en, row] of Object.entries(v.rates)) {
        for (const [ex, r] of Object.entries(row)) {
          (rates[en] ??= {})[ex] = pay.flatMap((k) => (r[k] ?? AXLES.map(() => null)).map((c) => (c == null ? -1 : c)));
        }
      }
      return { ...v, axles: AXLES, pay, rates };
    }),
  };
}
const facilities = [buildOhio(), buildPa(), buildNj(), ...PENDING.map((p) => ({ ...p, verified: TODAY, versions: [] }))].map(compact);
const bbox = facilities.reduce(
  (b, f) => {
    for (const p of [...(f.nodes ?? []).flatMap((n) => n.at), ...(f.points ?? []).map((p) => p.at)]) {
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    }
    return b;
  },
  [180, 90, -180, -90],
);
const region = { schema: 1, region: 'oh-pa-nj', generated: TODAY, bbox: bbox.map((v) => r6(v)), facilities };
const file = `oh-pa-nj.${TODAY}.json`;
writeFileSync(`${OUT}/${file}`, JSON.stringify(region));
const inventory = fhwaInventory();
const covered = new Map();
for (const f of facilities) for (const id of f.fhwaIds) covered.set(id, f);
const coverage = inventory.map((e) => {
  const f = covered.get(e.id);
  return { ...e, facility: f?.id ?? null, status: f ? f.status : 'pending' };
});
writeFileSync(
  `${OUT}/index.json`,
  JSON.stringify(
    {
      schema: 1,
      generated: TODAY,
      regions: [{ id: 'oh-pa-nj', file, bbox: region.bbox, states: ['OH', 'PA', 'NJ'] }],
      coverage: { verified: coverage.filter((c) => c.status === 'verified').length, total: coverage.length },
    },
    null,
    1,
  ),
);
writeFileSync('docs/tolls-coverage.json', JSON.stringify(coverage, null, 1));
const size = (f) => (readFileSync(`${OUT}/${f}`).length / 1024).toFixed(0);
console.warn(`wrote ${OUT}/${file} (${size(file)} KiB), ${coverage.length} FHWA facilities, ${coverage.filter((c) => c.status === 'verified').length} verified`);
