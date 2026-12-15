// PA Turnpike secondary roads (Part T1-G2), used by ops/pennsylvania.mjs: Beaver Valley Expressway (Toll 376),
// Southern Beltway (Turnpike 576, with the Findlay Connector), Amos K. Hutchinson Bypass (Turnpike 66) and the
// Mon/Fayette Expressway (Turnpike 43). The official schedules print a toll per gantry (mainline toll points and ramp
// toll plazas charged in one direction only), not an entry × exit grid. A trip's toll is the sum of the gantries it
// passes, so the grid is derived exactly from the printed gantry tolls (see `pairGrid`).
import { cents } from '../lib.mjs';

/**
 * Per road: the facility, the schedule's class scheme and the travel direction of rising exit numbers ("up").
 * `drop`: calculator interchanges left out because they lie within the matcher's 2 km node tolerance of the PA
 * Turnpike mainline (they would turn every Turnpike trip past them into a $0 ticket here); no gantry lies between a
 * dropped interchange and its neighbour, so no trip's price changes.
 */
export const SECONDARY = {
  376: {
    id: 'pa-beaver-valley',
    name: 'Beaver Valley Expressway (Toll 376)',
    fhwaIds: [215],
    roads: ['I 376 Toll', 'Beaver Valley Expressway'],
    label: 'Toll 376',
    up: 'Eastbound',
    down: 'Westbound',
    scheme: 'axles',
    code: 'B',
    drop: [],
  },
  576: {
    id: 'pa-southern-beltway',
    name: 'Southern Beltway (Turnpike 576)',
    fhwaIds: [311],
    extraIds: ['X-14'],
    roads: ['PA 576', 'Southern Beltway', 'Findlay Connector'],
    label: 'PA 576',
    up: 'Eastbound',
    down: 'Westbound',
    scheme: 'axles-height',
    code: 'S',
    drop: [],
  },
  66: {
    id: 'pa-amos-k-hutchinson',
    name: 'Amos K. Hutchinson Bypass (Turnpike 66)',
    fhwaIds: [214],
    roads: ['PA Tpke 66', 'Amos K. Hutchinson Bypass', 'Greensburg Bypass'],
    label: 'PA Tpke 66',
    up: 'Northbound',
    down: 'Southbound',
    scheme: 'axles',
    code: 'G',
    drop: ['1'],
  },
  43: {
    id: 'pa-mon-fayette',
    name: 'Mon/Fayette Expressway (Turnpike 43)',
    fhwaIds: [216, 217],
    roads: ['Mon/Fayette Expressway', 'Monvalley Expressway', 'PA Tpke 43'],
    label: 'PA Tpke 43',
    up: 'Northbound',
    down: 'Southbound',
    scheme: 'axles',
    code: 'M',
    drop: [],
  },
};

const MONEY = /\$\d[\d,]*\.\d\d/g;
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Charging rule from the schedule's "Toll Paid …" text. A ramp plaza ("Entry Westbound and Exit Eastbound") charges a
 * vehicle that gets on there travelling one way or gets off there travelling the other; a mainline toll point
 * ("Westbound and Eastbound") charges every vehicle passing it.
 */
export function parseRule(text, road) {
  const t = text.replace(/\s+/g, ' ');
  const dir = (w) => (w.toLowerCase() === road.up.toLowerCase() ? 'up' : w.toLowerCase() === road.down.toLowerCase() ? 'down' : null);
  const ramp = t.match(/Entry (\w+) and Exit (\w+)/i);
  if (ramp) {
    const en = dir(ramp[1]), ex = dir(ramp[2]);
    if (!en || !ex || en === ex) throw new Error(`${road.name}: unreadable ramp rule "${t}"`);
    return { ramp: true, entry: en, exit: ex };
  }
  const main = t.match(/Toll Paid (\w+) and (\w+)/i);
  if (main && dir(main[1]) && dir(main[2]) && dir(main[1]) !== dir(main[2])) return { ramp: false };
  throw new Error(`${road.name}: unreadable toll rule "${t}"`);
}

/**
 * Rows of a schedule table page (2027 layout, and Turnpike 43 in 2026): one row per gantry with its code (B17, M04,
 * "M4 S and M4 N" → M04; null where the text extraction lost the label), the printed amounts in cents and the
 * "Toll Paid …" text (null on the Southern Beltway, whose toll points print none).
 */
export function tableRows(page, road) {
  const rows = [];
  for (const line of page.split('\n')) {
    const money = line.match(MONEY) ?? [];
    if (money.length < 5) continue;
    const code =
      line.match(new RegExp(`\\((${road.code})(\\d\\d)\\)`))?.slice(1).join('') ??
      (line.match(new RegExp(`\\b${road.code}(\\d+) S and ${road.code}\\d+ N\\b`)) ? `${road.code}${pad2(line.match(new RegExp(`\\b${road.code}(\\d+) S`))[1])}` : null);
    rows.push({ code, vals: money.map(cents), rule: line.match(/\(Toll Paid[^)]*\)/i)?.[0] ?? null });
  }
  return rows;
}

/** The table page of one road in a schedule PDF (its title line, then "… Toll Schedule"), or null. */
export function tablePage(pages, key) {
  const title = new RegExp(`Turnpike ${key}\\s{2,}[A-Z/ .]+\\n[\\s\\S]{0,200}Toll Schedule`);
  return pages.find((p) => title.test(p.slice(0, 1500))) ?? null;
}

/**
 * Gantries from a table page. `like` (the same road's E-ZPass table) supplies codes and rules for rows whose label
 * the text extraction lost (the 2027 Toll By Plate Turnpike 43 page): rows are then matched by order, and every row
 * that does carry a code or rule must agree with it.
 * @param {string} page
 * @param {typeof SECONDARY[keyof typeof SECONDARY]} road
 * @param {Array<{ code: string, rule: object }> | null} [like]
 */
export function gantriesFromTable(page, road, like = null) {
  const rows = tableRows(page, road);
  const width = road.scheme === 'axles-height' ? 11 : 5;
  if (like && rows.length !== like.length) throw new Error(`${road.name}: ${rows.length} rows, the E-ZPass table has ${like.length}`);
  return rows.map((r, i) => {
    if (r.vals.length !== width) throw new Error(`${road.name}: row ${i + 1} has ${r.vals.length} amounts, expected ${width}`);
    const ref = like?.[i];
    const code = r.code ?? ref?.code;
    if (!code) throw new Error(`${road.name}: row ${i + 1} has no gantry code`);
    if (ref && ref.code !== code) throw new Error(`${road.name}: row ${i + 1} is ${code}, the E-ZPass table has ${ref.code}`);
    const rule = r.rule ? parseRule(r.rule, road) : ref?.rule ?? (road.scheme === 'axles-height' ? { ramp: false } : null);
    if (!rule) throw new Error(`${road.name}: ${code} prints no toll rule`);
    if (ref && JSON.stringify(ref.rule) !== JSON.stringify(rule)) throw new Error(`${road.name}: ${code} rule differs from the E-ZPass table`);
    return { code, mp: Number(code.slice(1)), rule, vals: r.vals };
  });
}

// ---- 2026 map pages (Toll 376, Turnpike 576, Turnpike 66 print their 2026 tolls on the map) --------------------

/** Words of each page of `pdftotext -bbox` output: { text, x0, y0, x1 }. */
export function bboxPages(xml) {
  return xml.split(/<page\b/).slice(1).map((p) =>
    [...p.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map((m) => ({
      text: m[4].replace(/&amp;/g, '&'),
      x0: Number(m[1]),
      y0: Number(m[2]),
      x1: Number(m[3]),
    })),
  );
}

/** Words joined into phrases (same line, word spacing; label words in a larger font sit up to 5 pt higher). */
function phrases(words, isPart, gap = 14) {
  const ws = words.filter(isPart).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const out = [];
  for (const w of ws) {
    const p = out.find((q) => Math.abs(q.y0 - w.y0) < 6 && w.x0 - q.x1 > -1 && w.x0 - q.x1 < gap);
    if (p) {
      p.words.push(w);
      p.text += ` ${w.text}`;
      p.x1 = w.x1;
    } else out.push({ text: w.text, x0: w.x0, y0: w.y0, x1: w.x1, words: [w] });
  }
  return out;
}

/**
 * Gantries of a 2026 axle-class map page (Toll 376, Turnpike 66): each label ("Exit 17 (…", "West Toll 376 (W18)",
 * "AKH Mainline 5 (M66)") takes the nearest row of five amounts printed below it in its own column. Rules come from
 * the 2027 table (`rulesByCode`): the map's gantries must be the same set.
 */
export function gantriesFromAxleMap(words, road, labels, rulesByCode) {
  const isMoney = (w) => /^\$\d[\d,]*\.\d\d$/.test(w.text);
  const rows = phrases(words, isMoney, 30).filter((p) => p.words.length === 5);
  const texts = phrases(words, (w) => !isMoney(w));
  const used = new Set();
  const out = [];
  for (const [re, code] of labels) {
    const label = texts.filter((t) => re.test(t.text));
    if (label.length !== 1) throw new Error(`${road.name} 2026 map: label ${re} found ${label.length} times`);
    const l = label[0];
    const below = rows.filter((r) => r.y0 > l.y0 && r.y0 - l.y0 < 140 && Math.abs(r.x0 - l.x0) < 60 && !used.has(r));
    below.sort((a, b) => a.y0 - b.y0);
    const row = below[0];
    if (!row) throw new Error(`${road.name} 2026 map: no amounts below ${code}`);
    used.add(row);
    const rule = rulesByCode[code];
    if (!rule) throw new Error(`${road.name} 2026 map: ${code} is not in the 2027 table`);
    out.push({ code, mp: Number(code.slice(1)), rule, vals: row.words.map((w) => cents(w.text)) });
  }
  if (out.length !== Object.keys(rulesByCode).length) throw new Error(`${road.name}: the 2026 map has ${out.length} gantries, the 2027 table ${Object.keys(rulesByCode).length}`);
  return out;
}

/**
 * Southern Beltway 2026 map: every amount sits under its column header (2L … 7H). Each column must print the same
 * amount at all three toll points (S3, S7, S14), as in 2027; anything else fails the build.
 */
export function beltwayMapRates(words, columns) {
  const heads = words.filter((w) => columns.includes(w.text));
  const money = words.filter((w) => /^\$\d[\d,]*\.\d\d$/.test(w.text));
  const byCol = Object.fromEntries(columns.map((c) => [c, []]));
  for (const m of money) {
    const cx = (m.x0 + m.x1) / 2;
    const h = heads
      .filter((w) => w.y0 < m.y0 && m.y0 - w.y0 < 20 && Math.abs((w.x0 + w.x1) / 2 - cx) < 12)
      .sort((a, b) => b.y0 - a.y0)[0];
    if (h) byCol[h.text].push(cents(m.text));
  }
  return columns.map((c) => {
    const v = byCol[c];
    if (v.length !== 3 || new Set(v).size !== 1) throw new Error(`Southern Beltway 2026 map: column ${c} reads ${v.join(', ') || 'nothing'} (expected one amount at S3, S7, S14)`);
    return v[0];
  });
}

/**
 * Entry × exit grid from gantries. Travelling from interchange `en` to `ex` (exit numbers = mileposts), a trip pays
 * every mainline toll point strictly between them, the ramp plaza at `en` if it charges entry in that direction, and
 * the one at `ex` if it charges exit in that direction. `toAxles` maps a gantry's printed amounts to axles 2–7.
 * Returns { [en]: { [ex]: { [pay]: cents[6] } } } with every pair of `nodeIds` (a pair passing no gantry is $0).
 * @returns {Record<string, Record<string, Record<string, number[]>>>}
 */
export function pairGrid(nodeIds, byPay, toAxles) {
  const mp = (id) => Number(String(id).match(/^\d+/)?.[0]);
  const ids = [...nodeIds].sort((a, b) => mp(a) - mp(b));
  for (const g of Object.values(byPay).flat()) {
    if (!g.rule.ramp && ids.some((id) => mp(id) === g.mp)) throw new Error(`mainline toll point ${g.code} sits at interchange ${g.mp}`);
    if (g.rule.ramp && !ids.some((id) => mp(id) === g.mp)) throw new Error(`ramp plaza ${g.code} has no interchange ${g.mp}`);
  }
  const rates = {};
  for (const en of ids) {
    for (const ex of ids) {
      if (en === ex) continue;
      const a = mp(en), b = mp(ex);
      const dir = b > a ? 'up' : 'down';
      const cell = {};
      for (const [pay, gantries] of Object.entries(byPay)) {
        const sum = [0, 0, 0, 0, 0, 0];
        for (const g of gantries) {
          const passes = g.rule.ramp
            ? (g.mp === a && g.rule.entry === dir) || (g.mp === b && g.rule.exit === dir)
            : g.mp > Math.min(a, b) && g.mp < Math.max(a, b);
          if (passes) toAxles(g.vals).forEach((c, i) => (sum[i] += c));
        }
        cell[pay] = sum;
      }
      (rates[en] ??= {})[ex] = cell;
    }
  }
  return rates;
}

/** Axle classes 1–5 = 2, 3, 4, 5, 6+ axles (Toll 376, Turnpike 66, Turnpike 43). */
export const axleClasses = (v) => [v[0], v[1], v[2], v[3], v[4], v[4]];
