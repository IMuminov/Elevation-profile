// South Norfolk Jordan Bridge (VA 337, Chesapeake – Portsmouth, VA), United Bridge Partners (addition X-34; QA-2).
//
// Source (official, read 2026-12-16): snjb.net "Toll Rates" (https://snjb.net/tolling/): "2026 Standard Toll Rates (Effective
// January 01, 2026. Toll rates are subject to change)", peak hours "Weekdays: 5:30 AM - 9:00 AM, 2:30 PM - 7:00 PM", off-peak
// "all other weekday hours, weekends, and select federal holidays". The table itself is an image (2026-Toll-Rates.jpg), so its
// figures are transcribed below: E-ZPass 2 AXLES $3.70 off-peak / $3.70 peak, 3+ AXLES $7.30 / $13.60; "PAY-BY-MAIL: ABOVE
// RATES + $5.50". The page is read on every build: a new year's heading or image fails it (a worker transcribes the new card).
// Direction: all-electronic video tolling, a travel fee for each crossing (the site names no free direction): both directions.
// Holidays are not modelled (a weekday holiday is shown at the peak rate, an overestimate), as for the Elizabeth River Tunnels.
// Position: OSM way 47473690 "South Norfolk Jordan Bridge" (two-way, toll=yes, no gantry node; read 2026-12-16), its midpoint
// (half of its 1,635 m), one point per direction.
import { axleMap } from '../classes.mjs';

const OPERATOR = 'South Norfolk Jordan Bridge (United Bridge Partners)';
const PAGE = 'https://snjb.net/tolling/';
const ZONE = 'America/New_York';

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '2', axles: [2] },
    { id: '3+', axles: [3, 4, 5, 6, 7], note: 'multi-axle: 3 or more axles' },
  ],
};
axleMap(CLASSES);

/** 2026 card in cents: [2 axles, 3+ axles] for E-ZPass off-peak and peak; pay by mail adds the printed fee */
export const CARD_2026 = { off: [370, 730], peak: [370, 1360], mailFee: 550 };

export const POINTS = [
  { id: 'snjb-wb', name: 'South Norfolk Jordan Bridge (toward Portsmouth)', at: [-76.292891, 36.807721], bearing: 257, radiusM: 30 },
  { id: 'snjb-eb', name: 'South Norfolk Jordan Bridge (toward Chesapeake)', at: [-76.292891, 36.807721], bearing: 77, radiusM: 30 },
];

/** Pure: checks the rates page still shows the 2026 card (throws otherwise). */
export function checkPage(html) {
  if (!/2026 Standard Toll Rates/.test(html) || !/Effective January 01, 2026/.test(html) || !/2026-Toll-Rates\.jpg/.test(html)) {
    throw new Error('snjb.net/tolling no longer shows the 2026 rate card: transcribe the new card into ops/snjb.mjs');
  }
}

/** Pure: a card → rate arrays for axles 2..7 by payment column. */
export function columns(card = CARD_2026) {
  const six = ([two, multi]) => [two, multi, multi, multi, multi, multi];
  const plus = (a) => a.map((c) => c + card.mailFee);
  return { off: six(card.off), peak: six(card.peak), mailOff: plus(six(card.off)), mailPeak: plus(six(card.peak)) };
}

function build(ctx) {
  checkPage(ctx.text(PAGE));
  const sources = [{ title: 'South Norfolk Jordan Bridge "Toll Rates", 2026 Standard Toll Rates (rate card image, transcribed)', url: PAGE }];
  const cols = columns();
  return [
    {
      id: 'snjb',
      name: 'South Norfolk Jordan Bridge',
      operator: OPERATOR,
      states: ['VA'],
      fhwaIds: [],
      extraIds: ['X-34'],
      kind: 'point',
      status: 'verified',
      roads: ['South Norfolk Jordan Bridge', 'Jordan Bridge', 'VA 337'],
      vehicleClass: { scheme: 'axles', note: '2 axles; 3 or more axles one class' },
      payments: {
        ezpass: { key: 'peak', label: 'E-ZPass', offPeak: { key: 'off', agencies: ['*'], label: 'E-ZPass, off-peak' } },
        plate: { key: 'mailPeak', label: 'Pay by Mail (rate + $5.50)', offPeak: { key: 'mailOff', agencies: ['*'], label: 'Pay by Mail, off-peak' } },
        cash: { key: 'mailPeak', label: 'No cash: Pay by Mail', offPeak: { key: 'mailOff', agencies: ['*'], label: 'Pay by Mail, off-peak' } },
      },
      accepts: ['e-zpass'],
      timeBands: { zone: ZONE, peak: { weekdays: [['05:30', '09:00'], ['14:30', '19:00']], weekendAllDay: false }, basis: 'time of crossing' },
      points: POINTS,
      notes: [
        'All-electronic (video): each crossing is charged, in both directions. Peak 5:30–9:00 a.m. and 2:30–7:00 p.m. Monday–Friday; peak rates apply to 3 or more axles only.',
        'Holidays (off-peak) are not modelled: a weekday holiday is shown at the peak rate.',
        'An official Virginia truck route (15 ft 0 in clearance): the public truck router uses it between Norfolk / Chesapeake and Portsmouth instead of the tunnels.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2026', from: '2026-01-01T00:00:00-05:00', to: null, sources, rates: Object.fromEntries(POINTS.map((p) => [p.id, { '*': cols }])) }],
    },
  ];
}

export default {
  id: 'snjb',
  operator: OPERATOR,
  region: 'midatlantic',
  fhwaIds: [],
  sources: [],
  versions: () => ['2026'],
  classes: CLASSES,
  build,
  fixtures: [
    // snjb.net 2026 Standard Toll Rates (image, read 2026-12-16)
    { facility: 'snjb', entry: 'snjb-wb', exit: '*', axles: 5, pay: 'off', at: '2026-12-16T10:00:00-05:00', cents: 730, source: '3+ axles, E-ZPass off-peak $7.30' },
    { facility: 'snjb', entry: 'snjb-eb', exit: '*', axles: 5, pay: 'peak', at: '2026-12-16T08:00:00-05:00', cents: 1360, source: '3+ axles, E-ZPass peak $13.60' },
    { facility: 'snjb', entry: 'snjb-wb', exit: '*', axles: 5, pay: 'mailPeak', at: '2026-12-16T17:00:00-05:00', cents: 1910, source: '3+ axles, peak $13.60 + pay-by-mail $5.50' },
  ],
};
