// Elizabeth River Tunnels: Downtown Tunnel and Midtown Tunnel (Norfolk – Portsmouth, VA), Elizabeth River Crossings (addition X-2; T2-E2).
//
// MANUAL SOURCE (plan §6.3): the operator's site (driveerc.com, formerly driveert.com) is a JavaScript app. The owner saved a
// summary of its rate tables (checked Dec 15, 2026) as part of a compiled PDF:
//   save   .cache/tolls/ert/owner-summary-2026-12-15.pdf   (copy in git: docs/tolls-owner-files/T2-E2 …)
// The figures are the owner's transcription, not the operator's own document (DECISIONS "Tolls T2-E2").
// Tables "heavy vehicle rates" (3 or more axles: one class), Monday–Friday: 5:30–9:00 a.m. and 2:30–7:00 p.m. are PEAK, every
// other hour off-peak; off-peak all day on weekends and holidays. Columns E-ZPass | Pay by Plate (the plate rate includes the
// processing fee: $4.83 in 2026, $5.00 in 2027). 2026 effective Jan 1, 2026; 2027 effective Jan 1, 2027. The same rates in both
// tunnels. 2-axle vehicles are not in the summary: not priced. Rates by time of entry (the framework's time bands).
// Holidays (New Year's Day, Memorial Day, Juneteenth, July 4th, Labor Day, Thanksgiving, Christmas) are not modelled: a weekday
// holiday is shown at the peak rate (an overestimate).
// Positions (OSM toll gantries without operator tags, read 2026-12-16): Midtown Tunnel 4638557430 (eastbound 88°) and
// 4638558478 (westbound 268°); Downtown Tunnel 6003881984 (eastbound 83°) and 6003882486 (westbound 267°) on the motorway ways.
import { execFileSync } from 'node:child_process';
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';

const OPERATOR = 'Elizabeth River Crossings';
const PAGE = 'https://www.driveerc.com/tolls/toll-rates';
const FILE = 'owner-summary-2026-12-15.pdf';
const ZONE = 'America/New_York';

const CLASSES = { scheme: 'axles', classes: [{ id: '3+', axles: [3, 4, 5, 6, 7], note: 'heavy vehicle: 3 or more axles' }] };
axleMap(CLASSES);

const VERSIONS = [
  { id: '2026', from: '2026-01-01T00:00:00-05:00', to: '2027-01-01T00:00:00-05:00', head: 'Current: 2026 heavy vehicle rates' },
  { id: '2027', from: '2027-01-01T00:00:00-05:00', to: null, head: 'Upcoming: 2027 heavy vehicle rates' },
];

export const POINTS = [
  { id: 'ert-midtown-eb', name: 'Midtown Tunnel', at: [-76.302409, 36.830892], bearing: 88, radiusM: 40 },
  { id: 'ert-midtown-wb', name: 'Midtown Tunnel', at: [-76.302413, 36.831102], bearing: 268, radiusM: 40 },
  { id: 'ert-downtown-eb', name: 'Downtown Tunnel', at: [-76.324368, 36.852297], bearing: 83, radiusM: 40 },
  { id: 'ert-downtown-wb', name: 'Downtown Tunnel', at: [-76.324384, 36.852525], bearing: 267, radiusM: 40 },
];

/** Pure: the summary → { '2026': { peak, off, platePeak, plateOff }, '2027': … } in cents; the plate rate = E-ZPass + the printed fee. */
export function parseSummary(text) {
  const out = {};
  VERSIONS.forEach((v, i) => {
    const start = text.indexOf(v.head);
    if (start < 0) throw new Error(`ERT summary: no "${v.head}" table`);
    const end = i + 1 < VERSIONS.length ? text.indexOf(VERSIONS[i + 1].head) : text.length;
    const sec = text.slice(start, end);
    const row = (label) => {
      const m = sec.match(new RegExp(`${label}[^\\n]*?\\$([\\d.]+)\\s+\\$([\\d.]+)`));
      if (!m) throw new Error(`ERT summary ${v.id}: missing row "${label}"`);
      return [cents(m[1]), cents(m[2])];
    };
    const peaks = [row('5:30 a\\.m\\. – 9:00 a\\.m\\. \\(PEAK\\)'), row('2:30 p\\.m\\. – 7:00 p\\.m\\. \\(PEAK\\)')];
    const offs = [row('12:00 a\\.m\\. – 5:30 a\\.m\\.'), row('9:00 a\\.m\\. – 2:30 p\\.m\\.'), row('7:00 p\\.m\\. – 12:00 a\\.m\\.')];
    const same = (rs) => rs.every((r) => r[0] === rs[0][0] && r[1] === rs[0][1]);
    if (!same(peaks) || !same(offs)) throw new Error(`ERT summary ${v.id}: the peak or the off-peak rows differ`);
    const fee = sec.match(/(?:rates include a|Pay by Plate rates include a) \$([\d.]+) processing fee/);
    if (!fee) throw new Error(`ERT summary ${v.id}: the processing fee is not stated`);
    if (peaks[0][1] - peaks[0][0] !== cents(fee[1]) || offs[0][1] - offs[0][0] !== cents(fee[1])) throw new Error(`ERT summary ${v.id}: plate − E-ZPass ≠ the processing fee`);
    out[v.id] = { peak: peaks[0][0], off: offs[0][0], platePeak: peaks[0][1], plateOff: offs[0][1] };
  });
  return out;
}

/** axles 2..7: 2 axles are not priced */
const six = (c) => [-1, c, c, c, c, c];

function build(ctx) {
  const r = parseSummary(execFileSync('pdftotext', ['-layout', ctx.manual('ert', FILE, PAGE), '-']).toString());
  const sources = [{ title: "Elizabeth River Crossings heavy vehicle toll rates (driveerc.com), as transcribed in the owner's summary of 2026-12-15", url: PAGE }];
  const rates = (x) => Object.fromEntries(POINTS.map((p) => [p.id, { '*': { peak: six(x.peak), off: six(x.off), platePeak: six(x.platePeak), plateOff: six(x.plateOff) } }]));
  return [
    {
      id: 'elizabeth-river-tunnels',
      name: 'Elizabeth River Tunnels (Downtown and Midtown)',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [],
      extraIds: ['X-2'],
      kind: 'point',
      status: 'verified',
      roads: ['Downtown Tunnel', 'Midtown Tunnel', 'I-264', 'I 264', 'US 58', 'VA 58'],
      vehicleClass: { scheme: 'axles', note: 'heavy vehicle = 3 or more axles; 2 axles not priced' },
      payments: {
        ezpass: { key: 'peak', label: 'E-ZPass', offPeak: { key: 'off', agencies: ['*'], label: 'E-ZPass, off-peak' } },
        plate: { key: 'platePeak', label: 'Pay by Plate (incl. processing fee)', offPeak: { key: 'plateOff', agencies: ['*'], label: 'Pay by Plate, off-peak' } },
        cash: { key: 'platePeak', label: 'No cash: Pay by Plate', offPeak: { key: 'plateOff', agencies: ['*'], label: 'Pay by Plate, off-peak' } },
      },
      accepts: ['e-zpass'],
      timeBands: { zone: ZONE, peak: { weekdays: [['05:30', '09:00'], ['14:30', '19:00']], weekendAllDay: false }, basis: 'time of entry' },
      points: POINTS,
      notes: [
        'All-electronic; each tunnel charges both directions. The same rates apply in both tunnels. Peak 5:30–9:00 a.m. and 2:30–7:00 p.m. Monday–Friday.',
        'Weekends and holidays are off-peak all day; holidays are not modelled (a weekday holiday is shown at the peak rate).',
        "Rates are the owner's transcription of the operator's tables (the site is a JavaScript app).",
      ],
      sources,
      verified: ctx.today,
      versions: VERSIONS.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: rates(r[v.id]) })),
    },
  ];
}

export default {
  id: 'elizabeth-river-tunnels',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [],
  sources: [],
  versions: () => VERSIONS.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // Owner's summary of driveerc.com (checked 2026-12-15), heavy vehicles
    { facility: 'elizabeth-river-tunnels', entry: 'ert-midtown-eb', exit: '*', axles: 5, pay: 'peak', at: '2026-12-16T08:00:00-05:00', cents: 1359, source: '2026 Monday–Friday peak, E-ZPass $13.59' },
    { facility: 'elizabeth-river-tunnels', entry: 'ert-downtown-wb', exit: '*', axles: 5, pay: 'off', at: '2026-12-16T11:00:00-05:00', cents: 725, source: '2026 off-peak, E-ZPass $7.25' },
    { facility: 'elizabeth-river-tunnels', entry: 'ert-downtown-eb', exit: '*', axles: 5, pay: 'platePeak', at: '2027-03-02T17:00:00-05:00', cents: 1907, source: '2027 peak, Pay by Plate $19.07' },
    { facility: 'elizabeth-river-tunnels', entry: 'ert-midtown-wb', exit: '*', axles: 5, pay: 'plateOff', at: '2026-12-19T12:00:00-05:00', cents: 1208, source: '2026 weekend, Pay by Plate $12.08' },
  ],
};
