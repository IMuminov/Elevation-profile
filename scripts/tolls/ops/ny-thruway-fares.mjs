// NY Thruway fare tables: parsers for the official PDFs and the fare composition the official calculator uses.
// Used by ./ny-thruway.mjs only (not an adapter of its own).
import { cents } from '../lib.mjs';

/** Closed segments as printed (members in table order; `head` = members that appear only in the column header). */
export const SEGMENTS = [
  { id: 'S5', head: 2, members: ['15', '16', '17', '18', '19', '20', '21', '21B', 'B1', 'B2', 'B3', '22', '23'] },
  { id: 'S4', head: 0, members: ['25A', '26', '27', '28', '29', '29A', '30', '31', '32', '33', '34', '34A'] },
  { id: 'S3', head: 0, members: ['36', '37', '38', '39'] },
  { id: 'S2', head: 0, members: ['39', '40', '41', '42', '43', '44'] },
  { id: 'S1', head: 0, members: ['47', '48', '48A', '49', '50'] },
  { id: 'S6', head: 1, members: ['55', '56', '57', '57A', '58', '59', '60', '61'] },
];
/** Fixed highway gantries between two exits, in the order the fare tables print them. */
export const GANTRIES = [['23', '24'], ['24', '25'], ['25', '25A'], ['34A', '35'], ['35', '36'], ['44', '45'], ['45', '46'], ['46', '47']];
const BERKSHIRE = ['B1', 'B2', 'B3'];

/** One fare table PDF → { [class]: { seg: { [a]: { [b]: cents } }, gantry: cents[] } }. */
export function parseFares(ctx, url) {
  const out = {};
  for (const page of ctx.pdfPages(url)) {
    const cls = page.match(/Class\s+(\d[LH])\s+(?:New York|Non)/)?.[1];
    if (!cls) continue;
    const seg = {};
    const gantry = [];
    let si = 0;
    let mi = SEGMENTS[0].head;
    for (const line of page.split('\n')) {
      const nums = [...line.matchAll(/(?<![\d.])\d+\.\d\d(?![\d.])/g)].map((m) => cents(m[0]));
      if (/GANTRY\s*-\s*Fixed toll/i.test(line)) {
        gantry.push(nums[0]);
        continue;
      }
      const s = SEGMENTS[si];
      const id = line.match(/^\s*(\d+[AB]?|B\d)\s/)?.[1];
      if (!s || id !== s.members[mi] || nums.length !== mi) continue;
      nums.forEach((c, k) => {
        ((seg[s.id] ??= {})[id] ??= {})[s.members[k]] = c;
      });
      if (++mi === s.members.length) mi = SEGMENTS[++si]?.head ?? 0;
    }
    if (si !== SEGMENTS.length || gantry.length !== GANTRIES.length) {
      throw new Error(`${url} class ${cls}: parsed ${si}/${SEGMENTS.length} segments, ${gantry.length}/${GANTRIES.length} gantries`);
    }
    out[cls] = { seg, gantry };
  }
  for (const c of ['2H', '3H', '4H', '5H', '6H', '7H']) if (!out[c]) throw new Error(`${url}: no class ${c} page`);
  return out;
}

/** Fixed-gantry chart: per table (matched by its title) and class, the columns below. */
const CHART_COLS = ['mainlinePerMile', 'castleton', 'grandIsland', 'harriman', 'yonkers', 'newRochelle', 'springValleyPeak', 'springValleyOffPeak'];
export function parseChart(ctx, chartUrl, title, group) {
  const text = ctx.pdfPages(chartUrl).join('\n');
  const blocks = text.split(/\n(?=(?:Current|Proposed) rates )/);
  const block = blocks.find((b) => title.test(b) && (group === 'ny' ? !/Non New York/i.test(b.split('\n')[0]) : /Non New York/i.test(b.split('\n')[0])));
  if (!block) throw new Error(`gantry chart: no table ${title} (${group})`);
  const rows = {};
  for (const m of block.matchAll(/^\s*(\d[LH])\s+((?:\$[\d.]+\s*)+)$/gm)) {
    const vals = m[2].trim().split(/\s+/).map(cents);
    rows[m[1]] = Object.fromEntries(vals.map((v, i) => [CHART_COLS[i], v]));
  }
  if (!rows['5H']?.harriman) throw new Error(`gantry chart ${title} (${group}): no 5H row`);
  return rows;
}

/** Fare (cents) between two exits for one class and payment group, composed like the official calculator. */
export function trip(a, b, pos, fares, chart) {
  const [lo, hi] = pos[a] <= pos[b] ? [a, b] : [b, a];
  let total = 0;
  for (const s of SEGMENTS) {
    const first = pos[s.members[0]], last = pos[s.members[s.members.length - 1]];
    // exits 15 and 15A lie south of the Woodbury gantry, which the tables print as "15"
    const start = s.id === 'S5' ? pos['16'] - 1e-9 : first;
    const clip = (e) => (BERKSHIRE.includes(e) && s.members.includes(e) ? e : pos[e] <= start ? s.members[0] : pos[e] >= last ? s.members[s.members.length - 1] : e);
    const x = clip(lo), y = clip(hi);
    // Woodbury–16 has no segment fare: a trip between exit 16 and the south pays the Harriman toll (below)
    if (x === y || (s.id === 'S5' && [x, y].sort().join() === '15,16')) continue;
    if (!s.members.includes(x) || !s.members.includes(y)) return null; // an exit inside a segment the tables do not list
    let c = fares.seg[s.id][x]?.[y] ?? fares.seg[s.id][y]?.[x];
    if (c == null) throw new Error(`no fare ${s.id} ${x}–${y}`);
    // 25A: "toll will be credited if entry or exit point is at 25A" (credit = the 25A–26 fare)
    if (s.id === 'S4' && (a === '25A' || b === '25A')) c -= fares.seg.S4['26']['25A'];
    total += c;
  }
  GANTRIES.forEach(([g0, g1], i) => {
    if (!(pos[lo] <= pos[g0] && pos[hi] >= pos[g1])) return;
    // the gantries between 24 and 25A are "0.00 if get on or off at 25A"
    if ((a === '25A' || b === '25A') && (g1 === '25' || g1 === '25A')) return;
    total += fares.gantry[i];
  });
  // Harriman ramp gantries: entering I-87 South from exit 16, or leaving I-87 North at exit 16
  if ((a === '16' && pos[b] < pos['16']) || (b === '16' && pos[a] < pos['16'])) total += chart.harriman;
  return total;
}

/** "3:14PM" → minutes after midnight. */
const clock = (s) => {
  const m = s.match(/^(\d{1,2}):(\d\d)([AP])M$/);
  if (!m) throw new Error(`bad time ${s}`);
  return ((Number(m[1]) % 12) + (m[3] === 'P' ? 12 : 0)) * 60 + Number(m[2]);
};
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/**
 * Incentive pricing chart (NY E-ZPass, weekdays): the table under the heading matching `title` →
 * `{ bands: [[from, to]] per column ("HH:MM", end exclusive), rows: { [class]: cents[] } }`.
 * Weekends pay the first (midnight) column, which the chart's note states; checked here.
 */
export function parseIncentive(ctx, url, title) {
  const text = ctx.pdfPages(url).join('\n');
  const start = text.search(title);
  if (start < 0) throw new Error(`${url}: no table ${title}`);
  const rest = text.slice(start);
  const end = rest.slice(1).search(/\n.*\((?:NORTH|SOUTH)BO\w*ND ONLY\)/); // the chart spells it "SOUTHBOUOND"
  const block = end < 0 ? rest : rest.slice(0, end + 1);
  const lines = block.split('\n');
  const hi = lines.findIndex((l) => (l.match(/\d{1,2}:\d\d[AP]M-/g) ?? []).length >= 3);
  if (hi < 0) throw new Error(`${url} ${title}: no time header`);
  const starts = lines[hi].match(/\d{1,2}:\d\d[AP]M(?=-)/g).map(clock);
  const endsLine = lines.slice(hi + 1).find((l) => (l.match(/\d{1,2}:\d\d[AP]M/g) ?? []).length === starts.length);
  if (!endsLine) throw new Error(`${url} ${title}: no time header end line`);
  const ends = endsLine.match(/\d{1,2}:\d\d[AP]M/g).map((s) => clock(s) + 1);
  const bands = starts.map((a, i) => {
    if (i > 0 && a !== ends[i - 1]) throw new Error(`${url} ${title}: gap before ${hhmm(a)}`);
    return [hhmm(a), hhmm(ends[i])];
  });
  if (bands[0][0] !== '00:00' || bands.at(-1)[1] !== '24:00') throw new Error(`${url} ${title}: bands do not cover the day`);
  if (!/On weekends,? E-ZPass customers[^.]*charged the 12:00AM \(Midnight\)/.test(block.replace(/\s+/g, ' '))) {
    throw new Error(`${url} ${title}: weekend rule changed`);
  }
  const rows = {};
  for (const m of block.matchAll(/^\s*(\d[LH])\s+((?:\$[\d.]+\s*)+)$/gm)) rows[m[1]] = m[2].trim().split(/\s+/).map(cents);
  for (const c of ['2H', '3H', '4H', '5H', '6H', '7H']) {
    if (rows[c]?.length !== bands.length) throw new Error(`${url} ${title}: class ${c} has ${rows[c]?.length} of ${bands.length} columns`);
  }
  return { bands, rows };
}

/** Mario Cuomo Bridge chart: the table whose title matches → `{ [class]: { peak, offPeak, nonny } }` (cents). */
export function parseGmmcb(ctx, url, title) {
  const text = ctx.pdfPages(url).join('\n');
  const block = text.split(/\n(?=\S.*(?:Toll Rates|Rates) \d{1,2}\/\d{1,2}\/\d\d)/).find((b) => title.test(b.split('\n')[0]));
  if (!block) throw new Error(`${url}: no table ${title}`);
  const rows = {};
  for (const m of block.matchAll(/^\s*(\d[LH])\s+\$([\d.]+)\s+\$([\d.]+)\s+\$([\d.]+)\s*$/gm)) {
    rows[m[1]] = { peak: cents(m[2]), offPeak: cents(m[3]), nonny: cents(m[4]) };
  }
  for (const c of ['2H', '3H', '4H', '5H', '6H', '7H']) if (!rows[c]) throw new Error(`${url} ${title}: no class ${c}`);
  return rows;
}
