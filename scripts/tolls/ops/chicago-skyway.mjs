// Chicago Skyway (FHWA 75), operated by Skyway Concession Company. One toll plaza on I-90, charged in both directions.
// Rates: https://www.chicagoskyway.org/toll-information/ lists the current table and, below it, the table that applies
// from "Effective January 1, 2027". Peak 4 am – 8 pm, off-peak 8 pm – 4 am; the table does not distinguish payment
// methods (cash, cards and E-ZPass/I-PASS pay the same), and 7 axles pay the "7 or more" row.
// The page prints no start date for the current table; the Skyway indexes on January 1, so it is dated 2026-01-01.
// Position and heading: the plaza's two lane groups in OpenStreetMap (toll_booth nodes, one per carriageway) and
// Valhalla /locate (I 90 East heading 134–136° at the eastern group, I 90 West 314° at the western one).
import { axleMap } from '../classes.mjs';
import { AXLES, cents } from '../lib.mjs';

const SRC = {
  operator: 'Skyway Concession Company, LLC',
  rates: 'https://www.chicagoskyway.org/toll-information/',
  versions: [
    { id: '2026', from: '2026-01-01T00:00:00-06:00', to: '2027-01-01T00:00:00-06:00', section: 'current' },
    { id: '2027', from: '2027-01-01T00:00:00-06:00', to: null, section: 'next' },
  ],
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '7', axles: [7], note: '7 or more axles' }]),
};
axleMap(CLASSES);

/** Pure: page HTML → { current: { 2: [peak, off], … 7: […] }, next: {…} } (cents). `next` follows "Effective January 1, 2027". */
export function parseRates(html) {
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  const at = text.search(/Effective January 1, 2027/i);
  if (at < 0) throw new Error('Skyway toll page: no "Effective January 1, 2027" table');
  const table = (s) => {
    const rows = {};
    for (const m of s.matchAll(/\b([2-7])(?: or more)? \$([\d.]+) \$([\d.]+)/g)) rows[m[1]] ??= [cents(m[2]), cents(m[3])];
    for (const a of AXLES) if (!rows[a]) throw new Error(`Skyway toll page: no ${a}-axle row`);
    return rows;
  };
  const head = text.slice(0, at);
  const start = head.search(/# OF AXLES/i);
  return { current: table(head.slice(start < 0 ? 0 : start)), next: table(text.slice(at)) };
}

const ZONE = 'America/Chicago';
const POINTS = [
  { id: 'skyway-eb', name: 'Chicago Skyway toll plaza (eastbound, toward Indiana)', at: [-87.56599, 41.73499], bearing: 135 },
  { id: 'skyway-wb', name: 'Chicago Skyway toll plaza (westbound, toward the Dan Ryan)', at: [-87.56443, 41.73438], bearing: 315 },
];

function build(ctx) {
  const t = parseRates(ctx.text(SRC.rates));
  const sources = [{ title: 'Chicago Skyway toll rates', url: SRC.rates }];
  const rows = (tbl) => ({
    peak: AXLES.map((a) => tbl[a][0]),
    offpeak: AXLES.map((a) => tbl[a][1]),
  });
  const rates = (tbl) => Object.fromEntries(POINTS.map((p) => [p.id, { '*': rows(tbl) }]));
  const pay = (label) => ({ key: 'peak', label, offPeak: { key: 'offpeak', agencies: ['*'], label: `${label}, off-peak` } });
  return [
    {
      id: 'chicago-skyway',
      name: 'Chicago Skyway',
      operator: SRC.operator,
      states: ['IL'],
      fhwaIds: [75],
      kind: 'point',
      status: 'verified',
      roads: ['Chicago Skyway', 'I 90', 'I-90', 'Interstate 90'],
      vehicleClass: { scheme: 'axles', note: '2–6 axles and "7 or more"' },
      payments: { ezpass: pay('E-ZPass / I-PASS'), plate: pay('Posted rate'), cash: pay('Cash') },
      accepts: ['e-zpass'],
      timeBands: { zone: ZONE, peak: { weekdays: [['04:00', '20:00']], weekendAllDay: false, weekends: [['04:00', '20:00']] }, basis: 'time of entry' },
      points: POINTS,
      notes: [
        'Peak 4 am–8 pm, off-peak 8 pm–4 am, every day. The published table is the same for cash, cards and E-ZPass/I-PASS.',
        'The page prints no start date for the current table; it is dated 2026-01-01 (the Skyway changes rates on January 1).',
        'Missed-toll (plate) billing rates are not published on the toll page; the posted rate is used.',
        'E-ZPass/I-PASS users also pay a $0.03 transaction fee per transit to some agencies (not modelled).',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: rates(t[v.section]) })),
    },
  ];
}

export default {
  id: 'chicago-skyway',
  operator: SRC.operator,
  region: 'midwest',
  fhwaIds: [75],
  sources: [SRC.rates],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // chicagoskyway.org/toll-information, read 2026-12-14: 5 axles, 2026 table
    { facility: 'chicago-skyway', entry: 'skyway-eb', exit: '*', axles: 5, pay: 'peak', at: '2026-12-14T10:00:00-06:00', cents: 4720, source: 'Skyway toll rates 2026, 5 axles, peak' },
    { facility: 'chicago-skyway', entry: 'skyway-wb', exit: '*', axles: 5, pay: 'offpeak', at: '2026-12-14T22:00:00-06:00', cents: 3380, source: 'Skyway toll rates 2026, 5 axles, off-peak' },
    // same page, "Effective January 1, 2027"
    { facility: 'chicago-skyway', entry: 'skyway-eb', exit: '*', axles: 5, pay: 'peak', at: '2027-03-02T10:00:00-06:00', cents: 4950, source: 'Skyway toll rates from 2027-01-01, 5 axles, peak' },
    { facility: 'chicago-skyway', entry: 'skyway-eb', exit: '*', axles: 7, pay: 'offpeak', at: '2027-03-02T23:00:00-06:00', cents: 4950, source: 'Skyway toll rates from 2027-01-01, 7 or more axles, off-peak' },
  ],
};
