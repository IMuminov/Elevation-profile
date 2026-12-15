// Louisville–Southern Indiana Ohio River Bridges (RiverLink; Kentucky Public Transportation Infrastructure Authority and
// Indiana Finance Authority) (T2-F): Abraham Lincoln (I-65 north), John F. Kennedy Memorial (I-65 south) and Lewis and
// Clark (KY 841 / SR 265) bridges. Missing from FHWA: inventory addition X-3.
//
// Source (official): riverlink.com "Tolling Options & Rates", rate chart image RL-TollRateCard-2026Update_Disclaimer.png
// "Toll Rates Effective 7/1/26 – 6/30/27" (read 2026-12-15, transcribed below; the image is served only with an image
// Accept header, so the build does not download it), columns Prepaid Account and Transponder | Prepaid Account / No Transponder | Pay By Mail / Pay By Plate;
// Passenger (2-axle up to 7½ ft) $2.79 / $4.18 / $5.57, Medium (2-axle over 7½ ft, all 3-axle, all 4-axle) $6.95 / $8.32 /
// $9.70, Large (5-axle or more) $13.84 / $15.21 / $16.62. The news item "Reminder: New Toll Rates Effective July 1" (2026)
// confirms the range ("$16.62 for trucks with five or more axles"). "The annual rates are determined by the bi-state
// resolution": a new card each July 1. The build checks that the page still shows the 2026 card.
// Classes: by height and axles; a 2-axle truck over 7½ ft is Medium.
// Payment: all-electronic. RiverLink and other E-ZPass transponders pay the transponder rate ("The E-ZPass transponder
// will work for the Louisville-Southern Indiana tolled bridges"); no account → Pay By Mail.
// Direction: every crossing is tolled: Lincoln carries I-65 northbound, Kennedy I-65 southbound, Lewis and Clark both.
// Positions: each bridge's midspan (OSM ways "Abraham Lincoln Bridge", "John F. Kennedy Memorial Bridge", "Lewis and Clark
// Bridge", read 2026-12-15).
import { axleMap } from '../classes.mjs';
import { plazaPoints, pointRates } from './plazas.mjs';

const OPERATOR = 'RiverLink (Kentucky and Indiana)';
const PAGE = 'https://riverlink.com/tolling-options-rates/';
const CARD = 'https://riverlink.com/wp-content/uploads/2026/07/RL-TollRateCard-2026Update_Disclaimer.png';
const NEWS = 'https://riverlink.com/2026/06/15/reminder-new-toll-rates-effective-july-1-5/';
const BRIDGES = 'https://riverlink.com/about/tolled-bridges/';
const FROM = '2026-07-01T00:00:00-04:00';
const TO = '2027-07-01T00:00:00-04:00';

const CLASSES = {
  scheme: 'riverlink',
  classes: [
    { id: 'medium', axles: [2, 3, 4] },
    { id: 'large', axles: [5, 6, 7] },
  ],
};
axleMap(CLASSES);

/** The 2026–27 card (cents): [transponder, account without transponder, pay by mail]. Medium covers 2-axle trucks. */
export const CARD_2026 = { medium: [695, 832, 970], large: [1384, 1521, 1662] };

const SITES = [
  { label: 'Lincoln', name: 'Abraham Lincoln Bridge (I-65 northbound)', nodes: [[-85.742535, 38.264274, 336]], radiusM: 30 },
  { label: 'Kennedy', name: 'John F. Kennedy Memorial Bridge (I-65 southbound)', nodes: [[-85.743378, 38.264261, 158]], radiusM: 30 },
  { label: 'Lewis and Clark', name: 'Lewis and Clark Bridge', nodes: [[-85.640505, 38.340219, 138], [-85.640415, 38.34034, 318]], radiusM: 25 },
];

/** Pure: the rates page must still show the 2026–27 card. */
export function checkPage(html) {
  if (!html.includes('RL-TollRateCard-2026Update')) throw new Error('RiverLink: the rate card image changed: transcribe the new card into CARD_<year>');
}

function build(ctx) {
  checkPage(ctx.text(PAGE));
  const sources = [
    { title: 'RiverLink toll rates, effective 7/1/26 – 6/30/27 (rate chart image)', url: CARD },
    { title: 'RiverLink: tolling options and rates', url: PAGE },
    { title: 'RiverLink: Reminder: New Toll Rates Effective July 1 (2026)', url: NEWS },
    { title: 'RiverLink: tolled bridges', url: BRIDGES },
  ];
  const col = (k) => [CARD_2026.medium[k], CARD_2026.medium[k], CARD_2026.medium[k], CARD_2026.large[k], CARD_2026.large[k], CARD_2026.large[k]];
  const rates = { transponder: col(0), account: col(1), mail: col(2) };
  const points = plazaPoints('riverlink', SITES);
  return [
    {
      id: 'riverlink',
      name: 'Louisville RiverLink bridges (I-65 Lincoln and Kennedy, Lewis and Clark)',
      operator: OPERATOR,
      states: ['KY', 'IN'],
      fhwaIds: [],
      extraIds: ['X-3'],
      kind: 'point',
      status: 'verified',
      roads: ['I 65', 'I-65', 'KY 841', 'IN 265', 'SR 265', 'Abraham Lincoln Bridge', 'John F. Kennedy Memorial Bridge', 'Lewis and Clark Bridge'],
      vehicleClass: { scheme: 'riverlink', note: 'Passenger, Medium (2-axle over 7½ ft, 3- and 4-axle), Large (5 or more axles)' },
      payments: {
        ezpass: { key: 'transponder', label: 'Prepaid account and transponder (RiverLink or E-ZPass)' },
        plate: { key: 'mail', label: 'Pay By Mail / Pay By Plate' },
        cash: { key: 'mail', label: 'No cash: Pay By Mail' },
      },
      accepts: ['e-zpass'],
      points: points.map((p) => p.point),
      notes: [
        'Every crossing is tolled: Lincoln Bridge northbound, Kennedy Bridge southbound, Lewis and Clark Bridge both ways. The Clark Memorial (US 31) and Sherman Minton (I-64) bridges are free.',
        'Rates change each July 1. A prepaid account without a transponder pays the middle rate (not offered as a payment choice here).',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: '2026-27', from: FROM, to: TO, sources, rates: pointRates(points, Object.fromEntries(SITES.map((s) => [s.label, rates]))) }],
    },
  ];
}

export default {
  id: 'riverlink',
  operator: OPERATOR,
  region: 'midwest',
  fhwaIds: [],
  sources: [PAGE, NEWS, BRIDGES],
  versions: () => ['2026-27'],
  classes: CLASSES,
  build,
  fixtures: [
    // RiverLink rate card, Effective 7/1/26 – 6/30/27 (read 2026-12-15)
    { facility: 'riverlink', entry: 'riverlink-lincoln-1', exit: '*', axles: 5, pay: 'transponder', at: '2026-12-15T10:00:00-05:00', cents: 1384, source: 'Large Vehicle, 5-axle or more, prepaid account and transponder $13.84' },
    { facility: 'riverlink', entry: 'riverlink-lewis-and-clark-2', exit: '*', axles: 5, pay: 'mail', at: '2026-12-15T10:00:00-05:00', cents: 1662, source: 'Large Vehicle, Pay By Mail / Pay By Plate $16.62' },
    { facility: 'riverlink', entry: 'riverlink-kennedy-1', exit: '*', axles: 3, pay: 'account', at: '2026-12-15T10:00:00-05:00', cents: 832, source: 'Medium Vehicle, all 3-axle, prepaid account / no transponder $8.32' },
  ],
};
