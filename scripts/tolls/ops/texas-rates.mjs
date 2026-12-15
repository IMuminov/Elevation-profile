// Texas rate tables for T2-B: pure parsing, shared by the adapters (ops/txdot-ctts.mjs, ops/fbctra.mjs, ops/ccrma.mjs) and
// the one-off geometry generator scripts/tolls/texas-geometry.mjs.
import { cents } from '../lib.mjs';

export const CTTS_PAGE = 'https://www.txdot.gov/discover/toll-roads-managed-lanes/txdot-toll-roads/central-texas-turnpike-system-toll-rates.html';
export const FBCTRA_PAGE = 'https://www.fbctra.com/toll-roads/';
export const CCRMA_PDF = 'https://ccrma.org/wp-content/uploads/2026/08/CCRMA-Toll-Rates.pdf';
export const SH99_PAGE = 'https://www.txdot.gov/discover/toll-roads-managed-lanes/txdot-toll-roads/sh99-grand-parkway-system-toll-rates.html';
export const SH249_PAGE = 'https://www.txdot.gov/discover/toll-roads-managed-lanes/txdot-toll-roads/sh249-project-toll-rates.html';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const strip = (s) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8217;|&rsquo;|&#039;|&#39;/g, "'")
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#8220;|&#8221;|&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/** Pure: every <table> of a page → { before: text since the previous table, rows: cell texts }. */
export function htmlTables(html) {
  const out = [];
  const re = /<table[\s\S]*?<\/table>/gi;
  let m;
  let last = 0;
  while ((m = re.exec(html))) {
    const before = strip(html.slice(last, m.index).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' '));
    const rows = [...m[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((r) => [...r[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => strip(c[1])));
    out.push({ before, rows });
    last = m.index + m[0].length;
  }
  return out;
}

/** "$1.36" → 136; anything else throws */
const money = (s, what) => {
  if (!/^\$\s*\d+\.\d\d$/.test(s)) throw new Error(`${what}: bad rate "${s}"`);
  return cents(s.replace(/\s/g, ''));
};

/** CTTS road → facility id, recognised by the statement-code prefix of its first row. */
export const CTTS = [
  ['LOP-', 'txdot-loop-1'],
  ['H13-', 'txdot-sh130'],
  ['T45-', 'txdot-sh45n'],
  ['S45-', 'txdot-sh45se'],
];

/** SH 99 Grand Parkway System (segments D–I, one table pair each) and SH 249 (sections 1A and 1B). */
export const SH99 = [['GPW-', 'txdot-sh99']];
export const SH249 = [['249-', 'txdot-sh249']];

/**
 * Pure: a TxDOT toll-rate page in the Central Texas Turnpike layout → { effective, roads }.
 * Each road (or segment) prints a "Tag rates" table and a "Non-tag rates" table (Description | Statement Code | 2- … 6-Axle),
 * in that order. `list` maps a statement-code prefix to a facility; `pairs` is the number of table pairs the page must
 * have (a changed layout fails). Several pairs of one facility (SH 99 segments) are merged in page order.
 * Row: { label, segment, codes: string[], tag: cents[5], nontag: cents[5] } for 2–6 axles; `segment` is the heading
 * before the tag table ("Segment E", "Section 1A") or null.
 */
export function parseCtts(html, list = CTTS, pairs = CTTS.length) {
  const eff = strip(html).match(/Toll rates shown below are effective ([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})/);
  if (!eff || !MONTHS.includes(eff[1].toLowerCase())) throw new Error('CTTS: no "Toll rates shown below are effective …" line');
  const effective = `${eff[3]}-${String(MONTHS.indexOf(eff[1].toLowerCase()) + 1).padStart(2, '0')}-${eff[2].padStart(2, '0')}`;
  const tables = htmlTables(html).filter((t) => t.rows[0]?.[1] === 'Statement Code');
  if (tables.length !== 2 * pairs) throw new Error(`CTTS: ${tables.length} rate tables, expected ${2 * pairs}`);
  const roads = [];
  for (let i = 0; i < tables.length; i += 2) {
    const [tag, non] = [tables[i], tables[i + 1]];
    const head = ['Description', 'Statement Code', '2-Axle', '3-Axle', '4-Axle', '5-Axle', '6-Axle'];
    for (const t of [tag, non]) if (t.rows[0].join('|') !== head.join('|')) throw new Error(`CTTS: unexpected header ${t.rows[0].join(' | ')}`);
    const body = tag.rows.slice(1);
    const nbody = non.rows.slice(1);
    if (body.length !== nbody.length) throw new Error('CTTS: tag and non-tag tables differ in length');
    const codes = (s) => s.split('/').map((c) => c.replace(/\s+/g, ''));
    const road = list.find(([p]) => codes(body[0][1])[0].startsWith(p));
    if (!road || (list.length > 1 && roads.some((r) => r.facility === road[1]))) throw new Error(`CTTS: unknown or repeated road at ${body[0][1]}`);
    const segment = tag.before.match(/((?:Segment|Section) [A-Z0-9-]+) Tag rates/)?.[1] ?? null;
    const rows = body.map((r, j) => {
      const n = nbody[j];
      if (codes(n[1]).join('/') !== codes(r[1]).join('/')) throw new Error(`CTTS: non-tag row ${n[1]} does not match ${r[1]}`);
      return { label: r[0], segment, codes: codes(r[1]), tag: r.slice(2, 7).map((v) => money(v, 'CTTS')), nontag: n.slice(2, 7).map((v) => money(v, 'CTTS')) };
    });
    const have = roads.find((r) => r.facility === road[1]);
    if (have) have.rows.push(...rows);
    else roads.push({ facility: road[1], rows });
  }
  if (roads.length !== list.length) throw new Error(`CTTS: ${roads.length} roads, expected ${list.length}`);
  return { effective, roads };
}

/** Pure: TxDOT's N − 1 rule ("rates … calculated using the two-axle rates multiplied by N-1") → axles 2–7 from [2..6]. */
export const nMinus1 = (v) => {
  for (let i = 1; i < 5; i++) if (Math.abs(v[i] - v[0] * (i + 1)) > 1) throw new Error(`N-1 rule broken: ${v.join(',')}`);
  return [...v, v[0] * 6];
};

/** FBCTRA road → facility id, by the paragraph before its first table. */
const FB = [
  [/four main lane toll plazas at Sienna Parkway/, 'fbctra-fort-bend-parkway'],
  [/segment of the Grand Parkway/, 'fbctra-grand-parkway'],
  [/Westpark Tollway/, 'fbctra-westpark'],
];

/**
 * Pure: FBCTRA's "Toll Roads" page → roads. Each road: "Toll Rates for Valid Tag Transactions", (Westpark only) "Toll Rates for
 * Direct Connector to Grand Parkway", "Toll Rates for Invalid Transaction / Fleet", "Toll Rate for Non-Revenue Vehicles".
 * Row: { label, tag: cents[5], invalid: cents[5] } for 2–6 axles.
 */
export function parseFbctra(html) {
  const tables = htmlTables(html).filter((t) => t.rows[0]?.[0] === 'Toll Plaza');
  const roads = [];
  let cur = null;
  for (const t of tables) {
    const kind = /Valid Tag Transactions$/.test(t.before) ? 'tag' : /Direct Connector to Grand Parkway$/.test(t.before) ? 'dc' : /Invalid Transaction ?\/ ?Fleet$/.test(t.before) ? 'invalid' : /Non-Revenue Vehicles$/.test(t.before) ? 'skip' : null;
    if (!kind) throw new Error(`FBCTRA: unknown table after "${t.before.slice(-60)}"`);
    if (t.rows[0].slice(1).join('|') !== '2-Axle|3-Axle|4-Axle|5-Axle|6-Axle') throw new Error('FBCTRA: unexpected header');
    const rows = t.rows.slice(1).map((r) => ({ label: r[0], v: r.slice(1, 6).map((x) => money(x, 'FBCTRA')) }));
    if (kind === 'tag') {
      const road = FB.find(([re]) => re.test(t.before));
      if (!road) throw new Error(`FBCTRA: unknown road before "${t.before.slice(-80)}"`);
      cur = { facility: road[1], rows: rows.map((r) => ({ label: r.label, tag: r.v, invalid: null })) };
      roads.push(cur);
    } else if (kind === 'dc') {
      // one row: "Toll Rate for Valid Tag" and "Toll Rate for Invalid / Non-Tag Transactions"
      const tag = rows.find((r) => /^Toll Rate for Valid Tag$/.test(r.label));
      const inv = rows.find((r) => /Invalid/.test(r.label));
      if (!cur || !tag || !inv) throw new Error('FBCTRA: unreadable direct connector table');
      cur.rows.push({ label: 'Direct Connector to Grand Parkway', tag: tag.v, invalid: inv.v });
    } else if (kind === 'invalid') {
      for (const r of rows) {
        const row = cur?.rows.find((x) => x.label === r.label);
        if (!row) throw new Error(`FBCTRA: invalid-rate row "${r.label}" has no tag row`);
        row.invalid = r.v;
      }
    }
  }
  if (roads.length !== FB.length) throw new Error(`FBCTRA: ${roads.length} roads, expected ${FB.length}`);
  for (const r of roads) for (const x of r.rows) if (!x.invalid) throw new Error(`FBCTRA: no invalid-transaction rate for ${x.label}`);
  const mod = html.match(/"dateModified":"(\d{4}-\d\d-\d\d)/)?.[1] ?? html.match(/article:modified_time" content="(\d{4}-\d\d-\d\d)/)?.[1] ?? null;
  return { modified: mod, roads };
}

/** Pure: FBCTRA and CCRMA print 2–6 axles only; 7 axles are not published (-1, as for DelDOT). */
export const upTo6 = (v) => [...v, -1];

/**
 * Pure: CCRMA's toll rate PDF (pdftotext -layout) → rows { label, tag: cents[5], pbm: cents[5] } for 2–6 axles.
 */
export function parseCcrma(text) {
  if (!/CAMERON COUNTY REGIONAL MOBILITY AUTHORITY/.test(text) || !/SH 550 Toll Road/.test(text)) throw new Error('CCRMA: not the SH 550 toll rate sheet');
  const rows = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z .]+?)\s+((?:\$\s*\d+\.\d\d\s*){10})$/);
    if (!m) continue;
    const v = m[2].match(/\d+\.\d\d/g).map(cents);
    rows.push({ label: m[1].trim(), tag: [0, 2, 4, 6, 8].map((i) => v[i]), pbm: [1, 3, 5, 7, 9].map((i) => v[i]) });
  }
  if (!rows.length) throw new Error('CCRMA: no rate rows');
  return rows;
}

/** Local midnight in Texas (US central time) for a YYYY-MM-DD date. */
export { central } from './ntta-rates.mjs';

/**
 * Pure: rate rows + placed gantries (scripts/tolls/data/texas-gantries.json) → charge points and their rates.
 * rows: [{ key, label, main, rates: { payKey: cents[6] } }]; `main` marks a main-lane plaza (its points are not ramps).
 */
export function placeRows(fac, rows, geo) {
  const points = [];
  const rates = {};
  const unplaced = [];
  for (const row of rows) {
    const g = geo?.[row.key];
    if (!g?.points.length) {
      unplaced.push(row.label);
      continue;
    }
    g.points.forEach((p, i) => {
      const pid = `${fac}-${row.key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i + 1}`;
      points.push({ id: pid, name: `${row.label}${p.ramp && !row.main ? ' (ramp)' : ''}`, at: p.at, bearing: p.bearing, radiusM: p.radiusM });
      rates[pid] = { '*': row.rates };
    });
  }
  return { points, rates, unplaced };
}
