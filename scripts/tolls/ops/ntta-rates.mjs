// North Texas Tollway Authority rate tables (T2-A): pure parsing, shared by ops/ntta.mjs and the one-off geometry
// generator scripts/tolls/ntta-geometry.mjs.
//
// Source (official): "NTTA System Toll Rate Tables" linked from https://www.ntta.org/plan-your-trip (2025-06 upload,
// "TOLL RATES EFFECTIVE JULY 1, 2025 THROUGH JUNE 30, 2027"). One table per road; each row is one toll gantry, named
// with NTTA's gantry code in parentheses (e.g. "Wycliff Main Lane Gantry (MLP1)", "Mockingbird Lane (MOCLN)"), and ten
// rates: TollTag and ZipCash for two-axle, three-, four-, five- and six-or-more-axle vehicles.
import { cents } from '../lib.mjs';

export const RATE_PAGE = 'https://www.ntta.org/plan-your-trip';
/** The rate-table PDF is found on the plan-your-trip page (its upload folder and name change with each schedule). */
export const RATE_PDF_RE = /href="([^"]*Toll%20Rate%20Tables[^"]*\.pdf)"/i;

/** Table heading (as printed) → facility id. */
export const TABLES = {
  'Dallas North Tollway': 'ntta-dnt',
  'President George Bush Turnpike': 'ntta-pgbt',
  'Addison Airport Toll Tunnel': 'ntta-aatt',
  'Mountain Creek Lake Bridge': 'ntta-mclb',
  'Lewisville Lake Toll Bridge': 'ntta-lltb',
  'Sam Rayburn Tollway': 'ntta-srt',
  'Chisholm Trail Parkway': 'ntta-ctp',
  '360 Tollway': 'ntta-360',
};

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const iso = (m, d, y) => `${y}-${String(MONTHS.indexOf(m.toUpperCase()) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`;

/**
 * Pure: the rate-table PDF's text (pdftotext -layout) → { from, through, tables }.
 * `from` / `through`: ISO dates printed in the title ("EFFECTIVE JULY 1, 2025 THROUGH JUNE 30, 2027").
 * Each row: { code, label, tolltag: cents[5], zipcash: cents[5] } for 2, 3, 4, 5, 6+ axles.
 * @param {string} text
 * @returns {{ from: string, through: string, tables: Array<{ heading: string, facility: string, rows: Array<{ code: string, label: string, tolltag: number[], zipcash: number[] }> }> }}
 */
export function parseRates(text) {
  const t = text.match(/TOLL RATES EFFECTIVE\s+([A-Z]+)\s+(\d{1,2}),\s*(\d{4})\s+THROUGH\s+([A-Z]+)\s+(\d{1,2}),\s*(\d{4})/i);
  if (!t || !MONTHS.includes(t[1].toUpperCase()) || !MONTHS.includes(t[4].toUpperCase())) throw new Error('NTTA rates: no "TOLL RATES EFFECTIVE … THROUGH …" title');
  /** @type {Array<{ heading: string, facility: string, rows: Array<{ code: string, label: string, tolltag: number[], zipcash: number[] }> }>} */
  const tables = [];
  /** @type {{ heading: string, facility: string, rows: Array<{ code: string, label: string, tolltag: number[], zipcash: number[] }> } | null} */
  let cur = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const head = raw.trim();
    if (TABLES[head]) {
      if (tables.some((x) => x.heading === head)) throw new Error(`NTTA rates: table "${head}" printed twice`);
      cur = { heading: head, facility: TABLES[head], rows: [] };
      tables.push(cur);
      continue;
    }
    if (!cur) continue;
    const m = head.match(/^(.+?)\s*\(([A-Z0-9]+)\)\s+((?:\$\d+\.\d\d\s*){10})$/);
    if (m) {
      const v = m[3].trim().split(/\s+/).map(cents);
      const tolltag = [0, 2, 4, 6, 8].map((i) => v[i]);
      const zipcash = [1, 3, 5, 7, 9].map((i) => v[i]);
      if (cur.rows.some((r) => r.code === m[2])) throw new Error(`NTTA rates: gantry ${m[2]} twice in "${cur.heading}"`);
      cur.rows.push({ code: m[2], label: m[1].replace(/\s+/g, ' '), tolltag, zipcash });
      continue;
    }
    if (/\$\d/.test(head)) throw new Error(`NTTA rates: bad row "${head}"`);
    // the calculator pages that may follow have no table headings; stop at anything that is plainly not a table
    if (/Toll Rates\*/.test(head)) cur = null;
  }
  for (const id of Object.values(TABLES)) if (!tables.some((x) => x.facility === id)) throw new Error(`NTTA rates: no table for ${id}`);
  for (const x of tables) if (!x.rows.length) throw new Error(`NTTA rates: no rows in "${x.heading}"`);
  return { from: iso(t[1], t[2], t[3]), through: iso(t[4], t[5], t[6]), tables };
}

/** Pure: [2, 3, 4, 5, 6+] → axles 2–7 (seven axles pay the six-or-more rate). */
export const byAxles = (v) => [v[0], v[1], v[2], v[3], v[4], v[4]];

/** Local midnight in Dallas (US central time) with the offset in force that day. */
export function central(date) {
  const [y, mo, d] = date.split('-').map(Number);
  const sunday = (month, nth) => {
    const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (nth - 1);
  };
  const t = mo * 100 + d;
  const dst = t >= 300 + sunday(3, 2) && t < 1100 + sunday(11, 1);
  return `${date}T00:00:00${dst ? '-05:00' : '-06:00'}`;
}

/** The day after an ISO date ("THROUGH JUNE 30, 2027" → the schedule ends at 2027-07-01 00:00). */
export function nextDay(date) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
