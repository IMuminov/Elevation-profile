// MDTA I-95 Express Toll Lanes (FHWA 98), Part T1-F2. One ticket facility per direction (the pricing periods differ).
//
// Sources (official, read 2026-12-14):
//  - "Toll Rates Tables" (mdta.maryland.gov/TollRatesTables): "I-95 Express Toll Lanes | Toll Rate Schedule" tables per
//    segment (I95/I895 to MD 43, I95/I895 to MD 152, MD 43 to MD 152 northbound; MD 43 to I95/I895 southbound), 2 axle … 6+
//    axle, E-ZPass Maryland / Pay-By-Plate (Maryland only) / Video Toll, each in Peak, Off-Peak and Overnight. The page
//    and the ETL brochure (mdta.maryland.gov/sites/default/files/Files/ETL%20Brochure.pdf) both publish 5-axle and 6+ axle
//    rates and no vehicle ban: trucks may use the lanes. The page prints no effective date ("revised … northbound extension
//    to Route 152, open December 2024"): the version starts 2024-12-01 as an assumption (DECISIONS).
//  - pricing periods (same page): northbound Peak Mon–Fri 3–7 pm, Sat 12–2 pm, Sun 2–5 pm; southbound Peak Mon–Fri 6–9 am,
//    Sat 12–2 pm, Sun 2–5 pm; Overnight 9 pm–5 am every day; Off-Peak otherwise.
//  - Other E-ZPass issuers: no out-of-state column is printed (the brochure says "E-ZPass Toll Rates"): every E-ZPass pays
//    the E-ZPass rate. The plate and cash options pay the Video Toll (all-electronic).
import { AXLES, cents } from '../lib.mjs';

export const SEGMENTS = {
  'I95/I895 to MD 43 Northbound': ['I-95/I-895', '67'],
  'I95/I895 to MD 152 Northbound': ['I-95/I-895', '74'],
  'MD 43 to MD 152 Northbound': ['67', '74'],
  'MD 43 to I95/I895 Southbound': ['67', 'I-95/I-895'],
};
const BANDS = ['peak', 'off', 'night'];

/**
 * Pure: the rate-table page text → { [segment]: { 'ez-peak': cents[6], 'ez-off', 'ez-night', 'video-peak', … } } for axles 2..7
 * (7 = the "6+ axle" row). Rows read "5 axle $8.58 $6.63 $2.73 $10.73 $8.29 $3.41 $12.87 $9.95 $4.10": E-ZPass Maryland,
 * Pay-By-Plate, Video Toll, each Peak / Off-Peak / Overnight. Throws when a table or a row is missing.
 */
export function parseEtl(text) {
  const t = text.replace(/\s+/g, ' ');
  const out = {};
  for (const name of Object.keys(SEGMENTS)) {
    const at = t.indexOf(`Toll Rate Schedule ${name}`);
    if (at < 0) throw new Error(`MDTA ETL: no table "${name}"`);
    const rest = t.slice(at + 20);
    const next = rest.search(/I-95 Express Toll Lanes \| Toll Rate Schedule|Video Toll Rates are 1\.5/);
    const part = t.slice(at, next < 0 ? undefined : at + 20 + next);
    const row = {};
    for (const n of [2, 3, 4, 5, 6]) {
      const m = part.match(new RegExp(`${n}\\+? axle((?: \\$[\\d.]+){9})`, 'i'));
      if (!m) throw new Error(`MDTA ETL: no ${n}-axle row in "${name}"`);
      row[n] = m[1].trim().split(' ').map(cents);
    }
    const col = (i) => AXLES.map((a) => row[Math.min(a, 6)][i]);
    out[name] = {};
    BANDS.forEach((b, i) => {
      out[name][`ez-${b}`] = col(i);
      out[name][`video-${b}`] = col(6 + i);
    });
  }
  return out;
}

const NB = { Peak: { weekdays: [['15:00', '19:00']], byDay: { 6: [['12:00', '14:00']], 0: [['14:00', '17:00']] } } };
const SB = { Peak: { weekdays: [['06:00', '09:00']], byDay: { 6: [['12:00', '14:00']], 0: [['14:00', '17:00']] } } };
const NIGHT = [['21:00', '24:00'], ['00:00', '05:00']];
const ZONE = 'America/New_York';

/** Payment rule for one column family ('ez' or 'video'): Off-Peak by default, Overnight and Peak by time of entry. */
export const rule = (fam, label, peak) => ({
  key: `${fam}-off`,
  label: `${label}, off-peak`,
  issuers: [
    {
      agencies: ['*'],
      key: `${fam}-off`,
      label: `${label}, off-peak`,
      zone: ZONE,
      steps: [
        { key: `${fam}-night`, label: `${label}, overnight`, weekdays: NIGHT, weekends: NIGHT },
        { key: `${fam}-peak`, label: `${label}, peak`, weekdays: peak.weekdays, byDay: peak.byDay },
      ],
    },
  ],
});

/** Positions (OpenStreetMap "Express Exit" junctions, 2026-12-14). */
const AT = { 'I-95/I-895': [[-76.526357, 39.326516]], '67': [[-76.454196, 39.374108]], '74': [[-76.358009, 39.441976]] };
const NODE_NAMES = { 'I-95/I-895': 'I-95 / I-895 (south end of the Express Toll Lanes)', '67': 'MD 43 (White Marsh Boulevard)', '74': 'MD 152 (Mountain Road)' };

/** Both ETL facilities from the parsed tables. */
export function etlFacilities(parsed, { today, from, sources, operator }) {
  const make = (dir, segs, bands) => {
    const rates = {};
    const ids = new Set();
    for (const s of segs) {
      const [en, ex] = SEGMENTS[s];
      ids.add(en).add(ex);
      ((rates[en] ??= {})[ex] = parsed[s]);
    }
    return {
      id: `mdta-i95-etl-${dir.toLowerCase().slice(0, 2)}`,
      name: `I-95 Express Toll Lanes (${dir.toLowerCase()})`,
      operator,
      states: ['MD'],
      fhwaIds: [98],
      kind: 'ticket',
      status: 'verified',
      roads: ['Express Toll Lanes', 'I-95 Express', 'I 95 Express'],
      vehicleClass: { scheme: 'axles', note: '2 axle … 6+ axle (7 axles pay the 6+ rate)' },
      payments: { ezpass: rule('ez', 'E-ZPass', bands), plate: rule('video', 'Video toll', bands), cash: rule('video', 'Video toll (all-electronic: no cash)', bands) },
      accepts: ['e-zpass'],
      nodes: [...ids].map((id) => ({ id, name: NODE_NAMES[id], road: 'I-95', mp: Number.parseInt(id, 10) || 62, at: AT[id] })),
      notes: [
        `Priced by entry and exit gantry segment (${segs.join('; ')}); Peak, Off-Peak and Overnight by the time of entry.`,
        'MDTA prints no rate for out-of-state E-ZPass; every E-ZPass pays the E-ZPass rate. Plate and cash pay the Video Toll (1.5 × base, at most +$15).',
        'The rate page prints no effective date: the schedule is treated as in force from 2024-12-01 (the Route 152 extension opened that month).',
      ],
      sources,
      verified: today,
      versions: [{ id: '2024', from, to: null, sources, rates }],
    };
  };
  return [
    make('Northbound', ['I95/I895 to MD 43 Northbound', 'I95/I895 to MD 152 Northbound', 'MD 43 to MD 152 Northbound'], NB.Peak),
    make('Southbound', ['MD 43 to I95/I895 Southbound'], SB.Peak),
  ];
}
