// Florida's Turnpike Enterprise rate tables (T1-H): pure parsing, shared by ops/florida-turnpike.mjs and the one-off
// geometry generator scripts/tolls/florida-geometry.mjs.
//
// Source (official): "Florida's Turnpike Enterprise Toll Rates" (https://floridasturnpike.com/tolls/toll-rates/)
// links one PDF per region ("Toll Rates for Florida's Turnpike System and FDOT Toll Facilities"). Each facility has a
// table "Mile Post - Description | SunPass Rate 2/3/4/5 Axle, Add'l Axles | TOLL-BY-PLATE Rate 2/3/4/5 Axle, Add'l
// Axles", followed by its own line "FDOT Toll Rates - Effective <date>". The PDF file names change with every
// update, so the build finds them on the rate page by region name.
import { cents } from '../lib.mjs';

export const RATE_PAGE = 'https://floridasturnpike.com/tolls/toll-rates/';

/** Region PDFs on the rate page that hold T1-H / T2-C tables (link text is the file name). */
export const REGION_PDFS = [
  ['south', /\/South-Florida[^"/]*\.pdf$/i],
  ['south-central', /\/South-Central-Florida[^"/]*\.pdf$/i],
  ['central', /\/Central-Florida[^"/]*\.pdf$/i],
  ['west-central', /\/West-Central-Florida[^"/]*\.pdf$/i],
  ['panhandle', /\/Panhandle[^"/]*\.pdf$/i],
];

/**
 * Table heading (as printed) → facility id. The T1-H facilities and the FDOT facilities of T2-C that FTE prints
 * (Sunshine Skyway, Alligator Alley, Pinellas Bayway, Garcon Point, Western Beltway Part C, Wekiva Parkway); other tables
 * are skipped.
 */
export const TABLES = {
  'TURNPIKE MAINLINE - SR 91 (MP 0X - MP 88)': 'fl-turnpike',
  'TURNPIKE MAINLINE - SR 91 (MP 88 - MP 236)': 'fl-turnpike',
  'TURNPIKE MAINLINE - SR 91 (MP 236 - MP 309)': 'fl-turnpike',
  'TURNPIKE MAINLINE (SR 821)': 'fl-heft',
  'TURNPIKE MAINLINE: BEACHLINE WEST EXPRESSWAY (SR 528)': 'fl-beachline-west',
  'BEACHLINE EAST EXPRESSWAY (SR 528)': 'fl-beachline-east',
  'BEACHLINE EAST EXPRESSWAY (SR 520 RAMPS)': 'fl-beachline-east',
  'SAWGRASS EXPRESSWAY (SR 869)': 'fl-sawgrass',
  'VETERANS EXPRESSWAY (SR 589)': 'fl-veterans',
  'SEMINOLE EXPRESSWAY (SR 417)': 'fl-seminole',
  'SOUTHERN CONNECTOR (SR 417)': 'fl-southern-connector',
  'SUNCOAST PARKWAY (SR 589)': 'fl-suncoast',
  'POLK PARKWAY (SR 570)': 'fl-polk',
  'I-4 CONNECTOR': 'fl-i4-connector',
  'SUNSHINE SKYWAY BRIDGE (I - 275)': 'fl-sunshine-skyway',
  'ALLIGATOR ALLEY (EVERGLADES PARKWAY)': 'fl-alligator-alley',
  'PINELLAS BAYWAY SYSTEM (SR 682 and SR 679)': 'fl-pinellas-bayway',
  'GARCON POINT BRIDGE': 'fl-garcon-point',
  'DANIEL WEBSTER WESTERN BELTWAY, PART C (SR 429)': 'fl-western-beltway-c',
  'WEKIVA PARKWAY (SR 429)': 'fl-wekiva',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "August 14, 2026" → "2026-08-14" */
export function isoDate(s) {
  const m = s.match(/([A-Z][a-z]+)\s*(\d{1,2}),\s*(\d{4})/);
  if (!m || !MONTHS.includes(m[1])) throw new Error(`Florida rates: unreadable date "${s}"`);
  return `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/** Local midnight in Florida's (eastern) time zone, with the offset in force that day (DST: 2nd Sunday of March to 1st Sunday of November). */
export function eastern(date) {
  const [y, mo, d] = date.split('-').map(Number);
  const sunday = (month, nth) => {
    const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (nth - 1);
  };
  const t = mo * 100 + d;
  const dst = t >= 300 + sunday(3, 2) && t < 1100 + sunday(11, 1);
  return `${date}T00:00:00${dst ? '-04:00' : '-05:00'}`;
}

const money = (s) => (/^-+$/.test(s) ? null : cents(s));

/**
 * Pure: one region PDF's text → tables of T1-H rows.
 * @returns {Array<{ heading: string, facility: string, effective: string, rows: Array<{ mp: string, label: string, plaza: boolean, sunpass: Array<number|null>, plate: Array<number|null> }> }>}
 *   `sunpass` / `plate`: [2, 3, 4, 5 axles, additional axle] in cents (null = "-" or "--", no additional-axle charge)
 */
export function parseRegion(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const tables = [];
  let cur = null;
  let pending = '';
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const head = line.trim();
    if (TABLES[head]) {
      // a page title repeats the table heading just above the table
      if (cur?.heading === head && !cur.rows.length) continue;
      // two tables of one facility printed one after the other share the effective line below the second (Beachline East)
      const open = tables.find((t) => !t.effective && t.rows.length && t.facility !== TABLES[head]);
      if (open) throw new Error(`Florida rates: no effective date after "${open.heading}"`);
      cur = { heading: head, facility: TABLES[head], effective: null, rows: [] };
      tables.push(cur);
      pending = '';
      continue;
    }
    if (!cur) continue;
    const eff = line.match(/FDOT Toll Rates\s*-+\s*Effective\s+(.+\d{4})/);
    if (eff) {
      for (const t of tables) if (!t.effective) t.effective = isoDate(eff[1]);
      cur = null;
      continue;
    }
    const vals = line.match(/((?:(?:\$\d+\.\d\d|-{1,2})\s*){10})$/);
    if (vals) {
      const label = (line.slice(0, vals.index).trim() || pending).replace(/\s+/g, ' ');
      pending = '';
      const v = vals[1].trim().split(/\s+/).map(money);
      if (v.length !== 10 || v.slice(0, 4).some((x) => x === null) || v.slice(5, 9).some((x) => x === null)) throw new Error(`Florida rates: bad row "${line.trim()}"`);
      const m = label.match(/^(\d+(?:\.\d+)?[A-Z]?)\s*[-–]\s*(.+)$/);
      cur.rows.push({ mp: m ? m[1] : '', label, plaza: /PLAZA/.test(label), sunpass: v.slice(0, 5), plate: v.slice(5, 10) });
      continue;
    }
    if (/\$/.test(head) && /^\d+(?:\.\d+)?[A-Z]?\s*[-–]\s*\S/.test(head)) throw new Error(`Florida rates: bad row "${head}"`);
    // a label printed on its own line, its values on the next one (I-4 Connector, Pinellas Bayway); a "(S-Move)" or
    // "(WEST PLAZA)" line after the values
    const lone = head.match(/^(\d+(?:\.\d+)?[A-Z]?\s*[-–]\s*[A-Z].*)$/);
    if (lone && !/\$/.test(head)) pending = lone[1];
    else if (/^\([A-Z]-Move\)$/.test(head) && cur.rows.length) cur.rows[cur.rows.length - 1].label += ` ${head}`;
    else if (/^\([A-Z]+ PLAZA\)$/.test(head) && cur.rows.length) {
      const row = cur.rows[cur.rows.length - 1];
      row.label += ` ${head}`;
      row.plaza = true;
    }
  }
  for (const t of tables) {
    if (!t.effective) throw new Error(`Florida rates: no effective date after "${t.heading}"`);
    if (!t.rows.length) throw new Error(`Florida rates: no rows in "${t.heading}"`);
  }
  return tables;
}

/**
 * Pure: a row's [2, 3, 4, 5, additional] cents → axles 2–7. Six and seven axles pay the 5-axle rate plus one or two
 * additional axles; "-" (no additional-axle charge printed: a flat rate) means they pay the 5-axle rate.
 */
export function byAxles(v) {
  const add = v[4] ?? 0;
  return [v[0], v[1], v[2], v[3], v[3] + add, v[3] + 2 * add];
}
