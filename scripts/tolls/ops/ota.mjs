// Oklahoma Turnpike Authority: Turner (FHWA 197), Will Rogers (198), H.E. Bailey (199), Indian Nation (200),
// Muskogee (201), Cimarron (202), John Kilpatrick (203), Creek (204), Chickasaw (205), Cherokee (206), and the
// Kickapoo, Southwest John Kilpatrick and Gilcrease turnpikes (inventory additions X-11, X-13, X-12).
//
// Source (official): the data service behind OTA's toll calculator (https://pikepass.com/plan-your-trip/toll-calculator),
// whose base address the site publishes at https://pikepass.com/api/environment:
//   …/sharedlookuppublic/turnpike                          turnpikes (key, name)
//   …/sharedlookuppublic/tollratecalcentryplaza/<tp>        entry plazas of a turnpike
//   …/sharedlookuppublic/turnpikes/<tp>/rateclasses         rate classes ("Class 2" … "Class 6"; Kilpatrick and Creek add "SB Small/Med/Large")
//   …/sharedlookuppublic/turnpikes/<tp>/class/<c>/tollrates every entry → exit pair: pikePassRate, cashCashlessRate, createdDate
// Plain JSON, no key. The rate lists carry the date the rates were loaded ("createdDate", 2026-11-12 on 2026-12-14); no
// effective date is published, so the version starts on that date (earlier trips get it as the nearest version).
// Classes: OTA's annual report (2024 ACFR, Schedule 6 "Toll Rates by Turnpike, Class and Type") heads the same five
// classes "2 axle … 6 axle": Class N = N axles, Class 6 = 6 or more. A 5-axle tractor-trailer is Class 5.
// Columns: PIKEPASS rate and PlatePay ("cashCashlessRate"; the calculator labels it "PlatePay Rates"; no cash rate).
// Kilpatrick and Creek price PlatePay by vehicle size ("SB Small/Med/Large") with no published axle rule: 5+ axles are
// read as "SB Large" and the column is marked as an estimate; 2–4 axles have no PlatePay price there.
// A 0.00 in the data is never a price: it stays unpriced ("Rate unavailable").
// Transponders: PIKEPASS works "across all turnpikes in Oklahoma and interoperable states: currently Kansas, Texas,
// and certain toll roads in Colorado and Florida" (pikepass.com): K-TAG and TxTag are accepted; E-ZPass is not, so an
// E-ZPass driver is billed PlatePay.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';
import { TURNPIKES } from './ota-plazas.mjs';

const API = 'https://ppentapi.pikepass.com/api/sharedlookuppublic';
const SRC = {
  operator: 'Oklahoma Turnpike Authority',
  calculator: 'https://pikepass.com/plan-your-trip/toll-calculator',
  interop: 'https://pikepass.com/plan-your-trip/interoperability',
  acfr: 'https://oklahoma.gov/ota/about-ota/financial-reports.html',
};
const url = {
  entries: (tp) => `${API}/tollratecalcentryplaza/${tp}`,
  classes: (tp) => `${API}/turnpikes/${tp}/rateclasses`,
  rates: (tp, c) => `${API}/turnpikes/${tp}/class/${c}/tollrates`,
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6', axles: [6, 7], note: 'Class 6: 6 or more axles' }]),
};
const CLASS_OF = axleMap(CLASSES);
/** PlatePay size class read for each axle count where PlatePay is by size (null = no price). */
const SIZE_OF = { 2: null, 3: null, 4: null, 5: 9, 6: 9, 7: 9 };

export const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cents = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * 100) : null);

/**
 * Pure: one turnpike's calculator data → { rates, loaded } where rates[entry][exit] = { pps: cents[6], plate: cents[6] }
 * (node ids = slugOf(plaza name)) and `loaded` = the latest createdDate (YYYY-MM-DD). `byClass` maps a class key
 * (2..6, and 9 = SB Large where present) to its rate list. Throws on a plaza name with no position.
 * @param {Record<number, Array<{ entryName: string, exitName: string, pikePassRate: number, cashCashlessRate: number, createdDate: string }>>} byClass
 * @param {Record<string, number[][]>} plazas
 * @returns {{ rates: Record<string, Record<string, { pps: (number | null)[], plate: (number | null)[] }>>, loaded: string, sized: boolean }}
 */
export function turnpikeRates(byClass, plazas) {
  /** @type {Record<string, Record<string, { pps: (number | null)[], plate: (number | null)[] }>>} */
  const rates = {};
  let loaded = '';
  const sized = Boolean(byClass[9]);
  const cell = (cls, en, ex) => byClass[cls]?.find((r) => r.entryName === en && r.exitName === ex);
  for (const r of byClass[5]) {
    for (const n of [r.entryName, r.exitName]) if (!plazas[n]) throw new Error(`OTA: plaza "${n}" has no position (ota-plazas.mjs)`);
    const pps = AXLES.map((a) => cents(cell(CLASS_OF[a], r.entryName, r.exitName)?.pikePassRate));
    const plate = AXLES.map((a) => {
      if (!sized) return cents(cell(CLASS_OF[a], r.entryName, r.exitName)?.cashCashlessRate);
      return SIZE_OF[a] ? cents(cell(SIZE_OF[a], r.entryName, r.exitName)?.cashCashlessRate) : null;
    });
    (rates[slugOf(r.entryName)] ??= {})[slugOf(r.exitName)] = { pps, plate };
  }
  for (const list of Object.values(byClass)) for (const r of list) if (r.createdDate > loaded) loaded = r.createdDate;
  return { rates, loaded: loaded.slice(0, 10), sized };
}

function build(ctx) {
  const json = (u) => JSON.parse(ctx.text(u));
  const out = [];
  for (const [tp, t] of Object.entries(TURNPIKES)) {
    const entries = json(url.entries(tp)).map((e) => e.value);
    for (const n of entries) if (!t.plazas[n]) throw new Error(`OTA ${t.name}: entry plaza "${n}" has no position (ota-plazas.mjs)`);
    const keys = json(url.classes(tp)).map((c) => c.key);
    for (const c of [2, 3, 4, 5, 6]) if (!keys.includes(c)) throw new Error(`OTA ${t.name}: no rate class ${c}`);
    const byClass = Object.fromEntries(keys.filter((c) => c <= 6 || c === 9).map((c) => [c, json(url.rates(tp, c))]));
    const { rates, loaded, sized } = turnpikeRates(byClass, t.plazas);
    const names = [...new Set([...entries, ...Object.keys(t.plazas)])];
    const sources = [
      { title: `OTA toll calculator data, ${t.name} (rates loaded ${loaded})`, url: SRC.calculator },
      { title: 'OTA 2024 Annual Comprehensive Financial Report, Schedule 6 (vehicle classes: 2–6 axles)', url: SRC.acfr },
    ];
    out.push({
      id: t.id,
      name: t.name,
      operator: SRC.operator,
      states: ['OK'],
      fhwaIds: t.fhwa ? [t.fhwa] : [],
      ...(t.extra ? { extraIds: [t.extra] } : {}),
      kind: 'ticket',
      status: 'verified',
      roads: t.roads,
      vehicleClass: { scheme: 'axles', note: 'Class 2–5 = 2–5 axles; Class 6 = 6 or more axles' },
      payments: {
        ezpass: { key: 'pps', label: 'PIKEPASS (or K-TAG / TxTag)' },
        plate: { key: 'plate', label: sized ? 'PlatePay (SB Large)' : 'PlatePay' },
        cash: { key: 'plate', label: 'PlatePay (cashless: no cash rate)' },
      },
      accepts: ['pikepass', 'k-tag', 'txtag'],
      nodes: names.map((n) => ({ id: slugOf(n), name: n, road: t.name, at: t.plazas[n] })),
      notes: [
        'Trip prices from OTA’s toll calculator (every entry → exit pair it lists); cashless: PIKEPASS or PlatePay.',
        'PIKEPASS is interoperable with K-TAG and TxTag; an E-ZPass is not accepted, so E-ZPass drivers are billed PlatePay.',
        ...(sized ? ['PlatePay is priced by vehicle size here (Small/Medium/Large) with no published axle rule: 5+ axles are priced as Large (estimate).'] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [
        {
          id: loaded,
          from: `${loaded}T00:00:00-06:00`,
          to: null,
          sources,
          rates,
          ...(sized ? { estimatedCols: ['plate'], estimateNote: 'Estimate: PlatePay is published by vehicle size; a 5+ axle truck is read as "Large"' } : {}),
        },
      ],
    });
  }
  return out;
}

export default {
  id: 'ota',
  operator: SRC.operator,
  region: 'plains',
  fhwaIds: [197, 198, 199, 200, 201, 202, 203, 204, 205, 206],
  sources: Object.keys(TURNPIKES).map((tp) => url.rates(tp, 5)),
  versions: () => ['calculator'],
  /** the rate lists' createdDate changes only when OTA reloads its rates: the hash watch flags a new schedule */
  classes: CLASSES,
  build,
  fixtures: [
    // OTA toll calculator, trip results read 2026-12-14 (rates loaded 2026-11-12); Class 5 = 5 axles
    { facility: 'ota-turner', entry: 'i-35-kilpatrick-tpk', exit: 'tulsa', axles: 5, pay: 'pps', at: '2026-12-15T12:00:00-06:00', cents: 2212, source: 'Turner, I-35 / Kilpatrick Tpk → Tulsa, PikePass Class 5 $22.12' },
    { facility: 'ota-turner', entry: 'i-35-kilpatrick-tpk', exit: 'tulsa', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-06:00', cents: 4403, source: 'Turner, I-35 / Kilpatrick Tpk → Tulsa, PlatePay Class 5 $44.03' },
    { facility: 'ota-will-rogers', entry: 'i-44-tulsa', exit: 'i-44-state-line', axles: 5, pay: 'pps', at: '2026-12-15T12:00:00-06:00', cents: 2212, source: 'Will Rogers, I-44 / Tulsa → I-44 / State Line, PikePass Class 5 $22.12' },
    { facility: 'ota-he-bailey', entry: 'i-44-oklahoma-city', exit: 'i-44-state-line', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-06:00', cents: 3773, source: 'H.E. Bailey, I-44 / Oklahoma City → I-44 / State Line, PlatePay Class 5 $37.73' },
    { facility: 'ota-creek', entry: 'sh-66-sapulpa', exit: 'us-412-admiral-pl-will-rogers-tpk', axles: 5, pay: 'pps', at: '2026-12-15T12:00:00-06:00', cents: 1163, source: 'Creek, SH 66 / Sapulpa → US 412 / Admiral Pl / Will Rogers Tpk, PikePass Class 5 $11.63' },
    { facility: 'ota-creek', entry: 'sh-66-sapulpa', exit: 'us-412-admiral-pl-will-rogers-tpk', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-06:00', cents: 2307, source: 'Creek, same trip, PlatePay SB Large $23.07 (read for 5 axles)' },
    { facility: 'ota-kilpatrick', entry: 'i-35-turner-tpk', exit: 'i-40-southwest-jkt', axles: 5, pay: 'pps', at: '2026-12-15T12:00:00-06:00', cents: 1060, source: 'Kilpatrick, I-35 / Turner Tpk → I-40 / Southwest JKT, PikePass Class 5 $10.60' },
  ],
};
