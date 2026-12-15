// Card Sound Road toll, Monroe County Card Sound Toll Authority (T2-C): FHWA 31.
//
// Source (official): Monroe County "Card Sound Toll Authority" page: "As of <date>, the Card Sound Bridge tolls are as
// follows: SunPass $x for two-axle vehicles … $y for three-axles $z for each additional axle Toll-By-Plate …". All-electronic
// ("Motorists can use SunPass, another interoperable transponder, or be billed through the TOLL-BY-PLATE system. Cash is not
// accepted"); every one-way trip through the toll pays ("28 one-way trips through the toll" for the frequent-user rebate),
// so the one gantry charges both directions. TOLL-BY-PLATE's monthly $2.50 administrative fee is not included.
// Position: OSM toll gantry 990895550 (operator Monroe County, FL) on the two-way Card Sound Road (CR 905A), way heading 115°
// toward Key Largo; read 2026-12-15.
import { axleMap } from '../classes.mjs';
import { cents } from '../lib.mjs';
import { eastern, isoDate } from './florida-rates.mjs';

const OPERATOR = 'Monroe County (Card Sound Toll Authority)';
const PAGE = 'https://www.monroecounty-fl.gov/100/Card-Sound-Toll-Authority';
const AT = [-80.377571, 25.291045];
const HEADING = 115;

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7], note: '+ the additional-axle charge per axle' }]),
};
axleMap(CLASSES);

const text = (html) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

/** Pure: the county page → { effective, sunpass: [two, three, each additional], plate: [...] } (cents). */
export function parsePage(html) {
  const t = text(html);
  const m = t.match(/As of ([A-Z][a-z]{2,8})\.? (\d{1,2}), (\d{4}), the Card Sound Bridge tolls are as follows:(.*?)Toll Discount Programs/);
  if (!m) throw new Error('Card Sound: no "As of <date>, the Card Sound Bridge tolls are as follows" paragraph');
  const block = (name, s) => {
    const b = s.match(new RegExp(`${name}\\s+\\$(\\d+\\.\\d\\d) for two-axle vehicles.*?\\$(\\d+\\.\\d\\d) for three-axles\\s+\\$(\\d+\\.\\d\\d) for each additional axle`));
    if (!b) throw new Error(`Card Sound: no ${name} rates`);
    return [cents(b[1]), cents(b[2]), cents(b[3])];
  };
  const months = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', Aug: 'August', Sept: 'September', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };
  return { effective: isoDate(`${months[m[1]] ?? m[1]} ${m[2]}, ${m[3]}`), sunpass: block('SunPass', m[4]), plate: block('Toll-By-Plate', m[4]) };
}

/** [two, three, each additional] → axles 2–7. */
export const byAxles = ([two, three, add]) => [two, three, three + add, three + 2 * add, three + 3 * add, three + 4 * add];

function build(ctx) {
  const r = parsePage(ctx.text(PAGE));
  const sources = [{ title: `Monroe County Card Sound Toll Authority: current toll rates (as of ${r.effective})`, url: PAGE }];
  const points = [HEADING, (HEADING + 180) % 360].map((bearing, i) => ({ id: `card-sound-${i ? 'north' : 'south'}bound`, name: 'Card Sound Road toll', at: AT, bearing, radiusM: 40 }));
  const rate = { sunpass: byAxles(r.sunpass), plate: byAxles(r.plate) };
  return [
    {
      id: 'card-sound',
      name: 'Card Sound Road (CR 905A) toll',
      operator: OPERATOR,
      states: ['FL'],
      fhwaIds: [31],
      kind: 'point',
      status: 'verified',
      roads: ['Card Sound Road', 'CR 905A'],
      vehicleClass: { scheme: 'axles', note: 'two axles, three axles, then the additional-axle charge per axle' },
      payments: {
        ezpass: { key: 'sunpass', label: 'SunPass rate (SunPass and interoperable transponders)' },
        plate: { key: 'plate', label: 'TOLL-BY-PLATE (plus a monthly $2.50 administrative fee)' },
        cash: { key: 'plate', label: 'TOLL-BY-PLATE (no cash)' },
      },
      accepts: ['sunpass', 'e-zpass', 'peach-pass', 'nc-quickpass'],
      points,
      notes: ['All-electronic; each one-way trip through the toll pays. Two-axle frequent-user rebate and annual pass not modelled.'],
      sources,
      verified: ctx.today,
      versions: [{ id: r.effective, from: eastern(r.effective), to: null, sources, rates: Object.fromEntries(points.map((p) => [p.id, { '*': rate }])) }],
    },
  ];
}

export default {
  id: 'card-sound',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: [31],
  sources: [PAGE],
  volatile: [PAGE],
  versions: () => ['page'],
  classes: CLASSES,
  build,
  fixtures: [
    // Monroe County page "As of Oct. 1, 2026" (read 2026-12-15)
    { facility: 'card-sound', entry: 'card-sound-southbound', exit: '*', axles: 2, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 218, source: 'Monroe County: SunPass $2.18 for two-axle vehicles' },
    { facility: 'card-sound', entry: 'card-sound-northbound', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 695, source: 'Monroe County: SunPass $4.17 for three axles + 2 × $1.39 each additional axle' },
    { facility: 'card-sound', entry: 'card-sound-southbound', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 1045, source: 'Monroe County: Toll-By-Plate $6.27 for three axles + 2 × $2.09 each additional axle' },
  ],
};
