// North East Texas Regional Mobility Authority: Toll 49 / Loop 49 around Tyler, with the Lindale Relief Route (FHWA 261).
// MANUAL SOURCE (plan §6.3): netrma.org answers scripts with a Cloudflare challenge, so the owner saved NETRMA's rate cards
// "TOLL RATES – 2025*" and "TOLL RATES – 2027*" (images) in a normal browser:
//   save   .cache/tolls/netrma/toll-rates-2025.webp and .cache/tolls/netrma/toll-rates-2027.jpg   (site: https://www.netrma.org)
// The cards are images, so their figures are transcribed below (read 2026-12-15) and the build only checks that the files
// are there. Each card lists the nine toll gantries with a "Transponder Rate (e.g., tag)" and a "Pay by Mail Rate (video
// tolling)" for 2 axles (base rate), 3 axles (2 × base), 4 (3 × base), 5 (4 × base) and "6 Axles & above" (5 × base);
// "*Base Rates effective on 1/1/27 [1/1/25], based on CDM Smith Toll Rates Chart. Pay by Mail (PBM) base surcharge based
// on a multiplier of 1.5." Every printed multi-axle cell equals that multiple of the printed 2-axle cell (checked for all
// nine rows on both cards), so the rows are stored as the 2-axle figures and the card's multipliers.
// Versions: the cards are biennial (2025, 2027): the 2025 rates apply from 2025-01-01 until the 2027 ones on 2027-01-01.
// Payment: Texas tags (TxTag, EZ TAG, TollTag) pay the transponder rate; E-ZPass is not read in Texas → Pay by Mail.
// Positions: the 13 OSM toll gantries "TL 49 toll gantry" (operator North East Texas Regional Mobility Authority, read
// 2026-12-15 through the Overpass mirror). In road order from the Lindale end they are: mainline, ramp pair, mainline,
// ramp pair, mainline, mainline, ramp pair, ramp pair, mainline — the same pattern and order as the card's rows
// (Stevenson, FM 16, Prairie Creek, SH 64, SH 31, Saline Creek, FM 2493, FM 756, SH 110), so row k is the k-th site.
// Mainline gantries stand on the two-way main lanes (a point for each direction); each ramp pair is one entry and one exit
// ramp, both charged at the row's rate (small radius, so the main lanes beside them are not charged).
import { axleMap } from '../classes.mjs';

const SITE = 'https://www.netrma.org';
const OPERATOR = 'North East Texas Regional Mobility Authority (NETRMA)';
const FILES = { 2025: 'toll-rates-2025.webp', 2027: 'toll-rates-2027.jpg' };

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: n === 6 ? [6, 7] : [n] })) };
axleMap(CLASSES);

/** Card multipliers by axles 2..7 (6 and 7 = "6 Axles & above"). */
export const MULT = [1, 2, 3, 4, 5, 5];

/** row label, kind, 2-axle [tag, pay by mail] in cents for 2025 and 2027, OSM nodes as [lng, lat, bearing] */
export const ROWS = [
  ['Stevenson Mainline', 'main', { 2025: [167, 251], 2027: [176, 264] }, [[-95.443984, 32.521215, 1]]],
  ['FM 16 - Ent./Ext. Ramp', 'ramp', { 2025: [77, 116], 2027: [81, 122] }, [[-95.441268, 32.508413, 144], [-95.440653, 32.508741, 336]]],
  ['Prairie Creek Mainline', 'main', { 2025: [252, 378], 2027: [266, 399] }, [[-95.435158, 32.413163, 164]]],
  ['SH 64 NB/SB Ramp', 'ramp', { 2025: [66, 99], 2027: [69, 104] }, [[-95.428488, 32.360242, 357], [-95.429473, 32.361224, 160]]],
  ['SH 31 Plaza Mainline', 'main', { 2025: [150, 225], 2027: [158, 237] }, [[-95.410126, 32.282634, 181]]],
  ['Saline Creek Plaza Mainline', 'main', { 2025: [129, 194], 2027: [136, 204] }, [[-95.378354, 32.242611, 105]]],
  ["FM 2493 - Old J'Ville Ent./Ext. Ramp", 'ramp', { 2025: [60, 90], 2027: [64, 96] }, [[-95.344167, 32.243855, 70], [-95.343325, 32.244661, 267]]],
  ['FM 756 - Paluxy Drive Ent./Ext. Ramp', 'ramp', { 2025: [50, 75], 2027: [53, 80] }, [[-95.279987, 32.245363, 76], [-95.280466, 32.246215, 238]]],
  ['SH 110 Plaza Mainline', 'main', { 2025: [116, 174], 2027: [122, 183] }, [[-95.2611, 32.253356, 52]]],
];

const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Pure: the rows → points (mainline: both directions, 30 m; ramps: the ramp's direction, 20 m) and per-version rates. */
export function facilityParts(rows = ROWS) {
  const points = [];
  /** @type {Record<number, Record<string, Record<string, { tag: number[], mail: number[] }>>>} */
  const rates = { 2025: {}, 2027: {} };
  for (const [label, kind, base, nodes] of rows) {
    const sites = kind === 'main' ? nodes.flatMap(([lng, lat, b]) => [[lng, lat, b], [lng, lat, (b + 180) % 360]]) : nodes;
    sites.forEach(([lng, lat, bearing], i) => {
      const id = `netrma-${slugOf(label)}-${i + 1}`;
      points.push({ id, name: `Toll 49 ${label}`, at: [lng, lat], bearing, radiusM: kind === 'main' ? 30 : 20 });
      for (const y of [2025, 2027]) {
        const [tag, mail] = base[y];
        rates[y][id] = { '*': { tag: MULT.map((m) => m * tag), mail: MULT.map((m) => m * mail) } };
      }
    });
  }
  return { points, rates };
}

function build(ctx) {
  for (const f of Object.values(FILES)) ctx.manual('netrma', f, SITE);
  const { points, rates } = facilityParts();
  const sources = [{ title: 'NETRMA Toll 49 toll rates 2025 and 2027 (rate cards saved by the owner, 2026-12-15)', url: SITE }];
  return [
    {
      id: 'netrma-toll-49',
      name: 'Toll 49 (Loop 49, Tyler)',
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: [261],
      kind: 'point',
      status: 'verified',
      roads: ['Toll 49', 'TX 49', 'Loop 49', 'West Loop 49', 'South Loop 49', 'Lindale Relief Route'],
      vehicleClass: { scheme: 'axles', note: '2 axles (base rate), 3 (2 × base), 4 (3 × base), 5 (4 × base), 6 & above (5 × base)' },
      payments: {
        ezpass: { key: 'tag', label: 'Transponder (TxTag, EZ TAG, TollTag)' },
        plate: { key: 'mail', label: 'Pay by Mail (1.5 × the transponder rate)' },
        cash: { key: 'mail', label: 'No cash: Pay by Mail' },
      },
      accepts: ['txtag'],
      points,
      notes: [
        'All-electronic: every main-lane gantry charges both directions; a ramp gantry charges only a vehicle using that ramp.',
        'E-ZPass is not read on Texas toll roads: billed Pay by Mail.',
      ],
      sources,
      verified: ctx.today,
      versions: [
        { id: '2025', from: '2025-01-01T00:00:00-06:00', to: '2027-01-01T00:00:00-06:00', rates: rates[2025] },
        { id: '2027', from: '2027-01-01T00:00:00-06:00', to: null, rates: rates[2027] },
      ],
    },
  ];
}

export default {
  id: 'netrma',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [261],
  sources: [],
  versions: () => ['2025', '2027'],
  classes: CLASSES,
  build,
  fixtures: [
    // NETRMA "TOLL RATES – 2025*" card (owner-saved, read 2026-12-15): Prairie Creek Mainline, 5 Axles, transponder $10.08
    { facility: 'netrma-toll-49', entry: 'netrma-prairie-creek-mainline-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-15T10:00:00-06:00', cents: 1008, source: '2025 card: Prairie Creek Mainline 5 axles $10.08' },
    // "TOLL RATES – 2027*": Stevenson Mainline, 5 Axles, Pay by Mail $10.56
    { facility: 'netrma-toll-49', entry: 'netrma-stevenson-mainline-2', exit: '*', axles: 5, pay: 'mail', at: '2027-02-01T10:00:00-06:00', cents: 1056, source: '2027 card: Stevenson Mainline 5 axles Pay by Mail $10.56' },
    // "TOLL RATES – 2027*": SH 110 Plaza Mainline, 6 Axles & above, transponder $6.10
    { facility: 'netrma-toll-49', entry: 'netrma-sh-110-plaza-mainline-1', exit: '*', axles: 6, pay: 'tag', at: '2027-02-01T10:00:00-06:00', cents: 610, source: '2027 card: SH 110 Plaza Mainline 6 axles & above $6.10' },
  ],
};
