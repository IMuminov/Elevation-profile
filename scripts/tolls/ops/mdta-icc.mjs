// MDTA Intercounty Connector / MD 200 (FHWA 99), Part T1-F3. A ticket facility priced by the miles driven between the
// interchange where the truck gets on and the one where it gets off; every price is an ESTIMATE (owner's rule, plan §1.1).
//
// Sources (official, read 2026-12-14):
//  - ICC toll rates page (mdta.maryland.gov/ICC/Toll_Rates.html): "toll rates are set at the lowest end of the ranges", 2-axle
//    $0.22 Peak / $0.17 Off-Peak / $0.07 Overnight per mile; rounding "up to the nearest penny"; minimum toll "2 miles
//    multiplied by the mileage rate in effect or $0.40, whichever is greater"; pricing periods Peak Mon–Fri 6–9 am and
//    4–7 pm (not federal holidays), Off-Peak Mon–Fri 5–6 am, 9 am–4 pm, 7–11 pm and Sat/Sun 5 am–11 pm, Overnight 11 pm–5 am.
//    Example: I-370 to US 1, 2 axles E-ZPass $3.86 / $2.98 / $1.23 (= 17.52 miles: used to scale the road length below).
//  - 5-axle (and other) rate: only the 2015 notice prints per-mile rates by axle ("A New Direction for Maryland",
//    mdta.maryland.gov/sites/default/files/Files/MD_Toll_Rates_Effective_July_1.pdf): per mile at 7/1/2015 2 axle 0.22 /
//    0.17 / 0.07, 3 axle 0.44 / 0.34 / 0.14, 4 axle 0.66 / 0.51 / 0.21, 5 axle 1.32 / 1.02 / 0.42, 6+ axle 1.65 / 1.275 / 0.525.
//    The multiples of the 2-axle rate (1, 2, 3, 6, 7.5) are applied to today's 2-axle rate.
//  - Video Toll: "1.5 times the base toll rates with a minimum of $1 / maximum of $15 above" (footnote of the Toll Rates Tables).
//  - The calculator (driveezmd.com) is behind reCAPTCHA and is not scripted.
// Positions and distances: OpenStreetMap, MD 200 eastbound carriageway (ways ref "MD 200 Toll"), read 2026-12-14; interchange
// numbers are those OSM carries (ICC exits). The chain is 15.03 mi from the Konterra-side start of the chained ways to US 1;
// the I-370 end is placed so that I-370 → US 1 is the 17.52 miles the MDTA example implies (± 0.4 mi on the two west nodes).
import { AXLES } from '../lib.mjs';
import { rule } from './mdta-etl.mjs';

/** 2-axle rates per mile in cents [peak, off-peak, overnight] (ICC page, "lowest end of the ranges") and the axle multiples. */
export const BASE = { peak: 22, off: 17, night: 7 };
export const MULT = [1, 2, 3, 6, 7.5, 7.5];
const BANDS = ['peak', 'off', 'night'];

/** [id, name, miles from I-370, [lng, lat]] west → east. */
export const NODES = [
  ['2', 'I-370 / MD 355 (west end)', 0, [-77.178, 39.1232]],
  ['3', 'Shady Grove Road', 0.25, [-77.1702, 39.1313]],
  ['8', 'MD 97 (Georgia Avenue)', 5.89, [-77.072444, 39.117826]],
  ['10', 'MD 182 (Norwood / Layhill Road)', 7.99, [-77.042303, 39.099412]],
  ['13', 'MD 650 (New Hampshire Avenue)', 10.69, [-77.001201, 39.088177]],
  ['16', 'US 29 (Columbia Pike)', 13.39, [-76.954477, 39.078756]],
  ['17', 'Briggs Chaney Road', 14.68, [-76.932013, 39.073396]],
  ['19', 'I-95 (Washington / Baltimore)', 15.99, [-76.907752, 39.074535]],
  ['20', 'Konterra Drive', 16.89, [-76.895111, 39.067102]],
  ['US 1', 'US 1 (Laurel / Beltsville)', 17.52, [-76.883573, 39.067016]],
];

/** Pure: toll in cents of one trip: round up (miles × rate) with the minimum of 2 miles or $0.40. */
export function tripCents(miles, perMile, mult = 1) {
  const m = Math.max(miles, 2);
  return Math.max(40, Math.ceil(Math.round(m * perMile * mult * 1e6) / 1e6));
}

/** Pure: Video Toll = 1.5 × the base, at least $1 and at most $15 above it. */
export const videoCents = (base) => base + Math.min(1500, Math.max(100, Math.round(base * 0.5)));

/** Pure: { [a]: { [b]: { 'ez-peak': cents[6], …, 'video-night' } } } for every ordered pair of nodes. */
export function iccRates(nodes = NODES) {
  const rates = {};
  for (const [a, , ma] of nodes) {
    for (const [b, , mb] of nodes) {
      if (a === b) continue;
      const miles = Math.abs(mb - ma);
      const row = {};
      for (const band of BANDS) {
        const ez = AXLES.map((_, i) => tripCents(miles, BASE[band], MULT[i]));
        row[`ez-${band}`] = ez;
        row[`video-${band}`] = ez.map(videoCents);
      }
      (rates[a] ??= {})[b] = row;
    }
  }
  return rates;
}

const PEAK = { weekdays: [['06:00', '09:00'], ['16:00', '19:00']] };
const ESTIMATE_NOTE =
  'Estimate: MDTA publishes only per-mile rates for the ICC (2-axle $0.22 / $0.17 / $0.07; 5 axles = 6 × the 2-axle rate from the 2015 notice), so each trip is miles along MD 200 × the rate, rounded up, with the published minimum. Within about 5–10%.';

export function iccFacility({ today, from, sources, operator }) {
  const ids = NODES.map((n) => n[0]);
  const rates = iccRates();
  const estimated = Object.fromEntries(ids.map((a) => [a, ids.filter((b) => b !== a)]));
  return {
    id: 'mdta-icc',
    name: 'Intercounty Connector (ICC / MD 200)',
    operator,
    states: ['MD'],
    fhwaIds: [99],
    kind: 'ticket',
    status: 'verified',
    roads: ['Intercounty Connector', 'MD 200', 'MD-200', 'ICC'],
    vehicleClass: { scheme: 'axles', note: '2 axle … 6+ axle (7 axles pay the 6+ rate)' },
    payments: { ezpass: rule('ez', 'E-ZPass', PEAK), plate: rule('video', 'Video toll', PEAK), cash: rule('video', 'Video toll (all-electronic: no cash)', PEAK) },
    accepts: ['e-zpass'],
    nodes: NODES.map(([id, name, , at]) => ({ id, name, road: 'MD 200', at: [at] })),
    notes: [
      'Priced by the miles driven between the entry and exit interchange (per-mile rates; round up to the cent; minimum 2 miles or $0.40). Peak Mon–Fri 6–9 am and 4–7 pm, Off-Peak 5–6 am, 9 am–4 pm, 7–11 pm (weekends 5 am–11 pm), Overnight 11 pm–5 am.',
      'Federal holidays count as Off-Peak all day in the ICC plan ("peak excludes federal holidays"): not modelled. MDTA may move the pricing periods by up to 60 minutes.',
      'Charged in both directions. MDTA prints no out-of-state E-ZPass rate: every E-ZPass pays the E-ZPass rate; plate and cash pay the Video Toll (1.5 × base).',
      'Interchanges are the ICC exits OpenStreetMap carries (2 MD 355, 3 Shady Grove Road, 8 MD 97, 10 MD 182, 13 MD 650, 16 US 29, 17 Briggs Chaney Road, 19 I-95, 20 Konterra Drive, US 1); positions of the two west nodes are about 0.4 mi uncertain.',
    ],
    sources,
    verified: today,
    versions: [{ id: '2026', from, to: null, sources, rates, estimated, estimatedCols: [], estimateNote: ESTIMATE_NOTE }],
  };
}
