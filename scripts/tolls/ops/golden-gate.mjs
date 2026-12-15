// Golden Gate Bridge, Highway and Transportation District: Golden Gate Bridge (FHWA 15).
//
// Sources (official, read 2026-12-15):
//  - "Tolls & Payment" page, parsed on every refresh: "Tolls are collected in one direction only — in the southbound
//    direction into San Francisco. Toll rates are effective July 1, 2026." Table: 2 Axles/Motorcycles … 7 Axles or More,
//    columns FasTrak Toll, License Plate Account & One-Time Payment, Toll Invoice (5 axles $51.25 / $52.50 / $56.25);
//  - news "Golden Gate Bridge Toll Rates Increase July 1, 2026" (same table; part of the multi-year program adopted in
//    2024). The July 2027 rates are not published yet: the 2026 version has no end date and a refresh adds the next one.
//  - "Cash tolls are no longer collected at the Bridge": cash maps to the invoice column.
// Position: the OSM toll gantries "Golden Gate Bridge Automated Toll Plaza" at the south end (read 2026-12-15 through the
// Overpass mirror), southbound heading.
import { axleMap } from '../classes.mjs';
import { bridgeFacility, htmlText } from './delaware-bridges.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Golden Gate Bridge, Highway and Transportation District',
  page: 'https://www.goldengate.org/bridge/tolls-payment/',
  news: 'https://www.goldengate.org/golden-gate-bridge-toll-rates-increase-july-1-2026/',
};

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dollars = (s) => Math.round(Number(s) * 100);

/** Pure: the tolls page → { from: 'YYYY-MM-DD', fastrak, plate, invoice: cents[6] for axles 2..7 }. Throws when missing. */
export function parseTolls(html) {
  const t = htmlText(html).replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ');
  if (!/collected in one direction only\W+in the southbound direction into San Francisco/i.test(t)) throw new Error('Golden Gate: direction sentence changed');
  const eff = t.match(/Toll rates are effective (\w+) (\d{1,2}), (\d{4})/);
  if (!eff || !MONTHS.includes(eff[1])) throw new Error('Golden Gate: effective date not found');
  const from = `${eff[3]}-${String(MONTHS.indexOf(eff[1]) + 1).padStart(2, '0')}-${eff[2].padStart(2, '0')}`;
  const cols = { fastrak: [], plate: [], invoice: [] };
  const labels = ['2 Axles/ ?Motorcycles', '3 Axles', '4 Axles', '5 Axles', '6 Axles', '7 Axles or More'];
  for (const l of labels) {
    const m = t.match(new RegExp(`${l} \\$([\\d.]+) \\$([\\d.]+) \\$([\\d.]+)`));
    if (!m) throw new Error(`Golden Gate: row "${l}" not found`);
    cols.fastrak.push(dollars(m[1]));
    cols.plate.push(dollars(m[2]));
    cols.invoice.push(dollars(m[3]));
  }
  return { from, ...cols };
}

function build(ctx) {
  const { from, ...rates } = parseTolls(ctx.text(SRC.page));
  const sources = [
    { title: 'Golden Gate Bridge: tolls and payment (toll rates effective July 1, 2026)', url: SRC.page },
    { title: 'Golden Gate Bridge toll rates increase July 1, 2026', url: SRC.news },
  ];
  const op = {
    operator: SRC.operator,
    vehicleClass: { scheme: 'axles', note: 'Number of axles: 2, 3, 4, 5, 6, 7 or more' },
    payments: {
      ezpass: { key: 'fastrak', label: 'FasTrak' },
      plate: { key: 'plate', label: 'License Plate Account / One-Time Payment' },
      cash: { key: 'invoice', label: 'No cash: toll invoice' },
    },
    accepts: ['fastrak'],
    notes: [
      'Southbound only, into San Francisco; the northbound crossing is free.',
      'All-electronic: FasTrak, a License Plate Account / One-Time Payment, or a toll invoice. E-ZPass is not read in California (billed by plate).',
    ],
    sources,
    versions: [{ id: from.slice(0, 4), from: `${from}T00:00:00-07:00`, to: null, rates }],
  };
  return [
    bridgeFacility(ctx, op, {
      id: 'golden-gate-bridge',
      fhwa: 15,
      name: 'Golden Gate Bridge',
      roads: ['Golden Gate Bridge', 'US 101', 'US-101', 'CA 1', 'Presidio Parkway'],
      states: ['CA'],
      at: [-122.475658, 37.807167],
      bearing: 140,
      dir: 'sb',
      label: 'southbound, to San Francisco',
    }),
  ];
}

export default {
  id: 'golden-gate',
  operator: SRC.operator,
  region: 'west',
  fhwaIds: [15],
  sources: [SRC.page, SRC.news],
  versions: () => ['2026'],
  classes: CLASSES,
  build,
  fixtures: [
    // goldengate.org "Tolls & Payment", read 2026-12-15: "5 Axles $51.25 $52.50 $56.25" (effective July 1, 2026)
    { facility: 'golden-gate-bridge', entry: 'golden-gate-bridge-sb', exit: '*', axles: 5, pay: 'fastrak', at: '2026-12-15T10:00:00-08:00', cents: 5125, source: '5 axles FasTrak $51.25' },
    { facility: 'golden-gate-bridge', entry: 'golden-gate-bridge-sb', exit: '*', axles: 5, pay: 'invoice', at: '2026-12-15T10:00:00-08:00', cents: 5625, source: '5 axles Toll Invoice $56.25' },
    { facility: 'golden-gate-bridge', entry: 'golden-gate-bridge-sb', exit: '*', axles: 7, pay: 'plate', at: '2026-12-15T10:00:00-08:00', cents: 7350, source: '7 axles or more, License Plate Account $73.50' },
  ],
};
