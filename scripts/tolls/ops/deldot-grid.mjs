// DelDOT toll calculator pages (Part T1-F2): pure parsers and URL builders for the SR 1 entry × exit grid and the
// US 301 calculator. Both pages answer a plain GET (the form's POST fields work as query parameters, checked
// 2026-12-14), so they go through the shared download cache. Parsed on every refresh; a changed layout throws.
import { AXLES, cents } from '../lib.mjs';

const BASE = 'https://deldot.gov/public.ejs?command=';
/** Calculator vehicle codes → axle counts (2 to 6 axles; 7 axles are not published). */
export const VEHICLES = { 1: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
/** SR 1 grid payment codes: 2 cash (and non-Delaware E-ZPass), 3 E-ZPass (Delaware account). Video and the frequent user plan print "N/A" (empty grids). */
export const GRID_PAYMENTS = { cash: 2, ezpass: 3 };

export const gridUrl = ({ vehicle, payment, direction, period }) =>
  `${BASE}PublicTollRateGrid&vehicle=${vehicle}&payment=${payment}&direction=${direction}&timePeriod=${period}`;
export const us301Url = ({ entry, exit, vehicle }) => `${BASE}PublicTollRateUS301&entry=${entry}&exit=${exit}&vehicle=${vehicle}`;

const dollars = (s) => cents(s.replace(/[^\d.]/g, ''));

/**
 * Pure: one SR 1 grid page → { period: 'Weekday' | 'Weekend', heading, direction, rates: { entry: { exit: cents } }, names: { id: name }, entries: ids in column order, exits: ids in row order }.
 * Interchange ids are the printed exit numbers ("142", "165A"). Blank cells (no such trip) are left out.
 */
export function parseGrid(html) {
  const h = html.replace(/<br\s*\/?>/gi, ' | ');
  const head = h.match(/Current (Weekday|Weekend) Rates<\/strong>\s*for\s*([^<]*?)\s*\/\s*([^<]*?)\s*\/\s*(Northbound|Southbound)/i);
  if (!head) throw new Error('DelDOT SR 1 grid: heading not found');
  const body = h.slice(head.index);
  const chunks = body.split(/<tr\b/i).slice(1);
  const cell = /<td[^>]*>\s*(?:<a\b([^>]*)>([^<]*)<\/a>|&nbsp;)?\s*<\/td>/gi;
  let entries = null;
  const exits = [];
  const rates = {};
  /** interchange names as printed in the tooltips: "Entry 93 - Northbound | Dover Air Force Base (Main Gate)" */
  const names = {};
  for (const m of h.matchAll(/title="(?:Entry|Exit)\s+(\w+)\s*-\s*\w+\s*\|\s*([^"|$]*?)\s*"/g)) names[m[1]] ??= m[2];
  for (const chunk of chunks) {
    const cells = [...chunk.matchAll(cell)].map((m) => ({ attrs: m[1] ?? '', text: (m[2] ?? '').trim() }));
    if (!cells.length) continue;
    const isHeader = cells.slice(1).some((c) => /title="Entry /.test(c.attrs)) && !cells.some((c) => c.text.includes('$'));
    if (isHeader) {
      entries = cells.slice(1).map((c) => c.attrs.match(/title="Entry\s+(\w+)/)?.[1]);
      if (entries.some((e) => !e)) throw new Error('DelDOT SR 1 grid: bad entry header');
      continue;
    }
    const exit = cells[0].attrs.match(/title="Exit\s+(\w+)/)?.[1];
    if (!exit || !entries) continue;
    const vals = cells.slice(1);
    exits.push(exit);
    if (vals.length !== entries.length) throw new Error(`DelDOT SR 1 grid: exit ${exit} has ${vals.length} cells for ${entries.length} entries`);
    vals.forEach((c, i) => {
      if (!c.text) return;
      if (!/^\$[\d.]+$/.test(c.text)) throw new Error(`DelDOT SR 1 grid: bad cell "${c.text}" at ${entries[i]} → ${exit}`);
      (rates[entries[i]] ??= {})[exit] = dollars(c.text);
    });
  }
  if (!entries || !Object.keys(rates).length) throw new Error('DelDOT SR 1 grid: no rates found');
  return { period: head[1], heading: `${head[2]} / ${head[3]}`, direction: head[4], rates, names, entries, exits };
}

/** Pure: a US 301 calculator page (entry chosen, exit not) → [{ id, name }] of the exits offered. */
export function parseUs301Exits(html) {
  const i = html.indexOf('name="exit"');
  const j = html.indexOf('</select>', i);
  if (i < 0 || j < 0) throw new Error('DelDOT US 301: exit list not found');
  return [...html.slice(i, j).matchAll(/value="(\d+)"\s*>\s*([^<]*)/g)].map((m) => ({ id: m[1], name: m[2].replace(/\s+/g, ' ').trim() }));
}

/** Pure: a US 301 calculator page with entry, exit and vehicle chosen → { ezpass, video } in cents. */
export function parseUs301Rate(html) {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const m = t.match(/Rate E-ZPass \$([\d.]+) Video \$([\d.]+)/);
  if (!m) throw new Error('DelDOT US 301: rate not found');
  return { ezpass: dollars(m[1]), video: dollars(m[2]) };
}

/** [axle count → cents] to the 6-slot array (axles 2..7; 7 = -1, not published). */
export const byAxles = (perAxle) => AXLES.map((a) => perAxle[a] ?? -1);
