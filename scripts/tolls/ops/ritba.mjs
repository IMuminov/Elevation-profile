// Rhode Island Turnpike and Bridge Authority: Claiborne Pell Newport Bridge (FHWA 218), RI 138.
//
// RITBA's web pages answer scripts with a Cloudflare challenge; its published documents (wp-content/uploads) are served.
// Sources (official RITBA documents):
//  - FY2024 audited financial statements (October 2024): "bill by mail customers at $3/axle and non-RI EZ Pass
//    customers at $2/axle" (parsed on every refresh);
//  - RFP 21-08 (October 2021), toll table: image-based "$3.00 per axle per crossing (effective 12/1/2021)"; tags
//    "$2.00 per axle per crossing", "All interoperable ETC tags of E-ZPass Group member agencies are accepted"; the RI
//    resident discounts apply to 2-axle 4-tire passenger vehicles only;
//  - 2019 Series 1 Official Statement (re-posted 2026-07): trucks and 3+ axle vehicles pay per axle, any payment
//    method; "The Newport Pell Bridge charges $10.00 in each direction" for a five-axle truck -> both directions.
// All-electronic since 2021-10-29: E-ZPass of any issuer, otherwise bill by mail (also for cash).
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Rhode Island Turnpike and Bridge Authority',
  audit: 'https://www.ritba.org/wp-content/uploads/2024/10/FY2024-Audit.pdf',
  rfp: 'https://www.ritba.org/wp-content/uploads/2021/10/RFP-21-08-Toll-Collection-System-Upgrade.pdf',
  statement: 'https://www.ritba.org/wp-content/uploads/2026/07/Official-Statement-RITBA-Taxable-Refunding-Toll-Revenue-Bonds-Series-2019-1.pdf',
  versions: [{ id: '2021', from: '2021-12-01T00:00:00-05:00', to: null }],
};

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

/** Pure: the audit's text → { tag, mail } cents per axle. Throws when the sentence is missing. */
export function parsePerAxle(text) {
  const t = text.replace(/\s+/g, ' ');
  const mail = t.match(/bill by mail customers at \$(\d+(?:\.\d\d)?)\/axle/i);
  const tag = t.match(/E-?Z ?Pass customers at \$(\d+(?:\.\d\d)?)\/axle/i);
  if (!mail || !tag) throw new Error('RITBA audit: per-axle toll sentence not found');
  return { tag: Math.round(Number(tag[1]) * 100), mail: Math.round(Number(mail[1]) * 100) };
}

/** [suffix, label, lng, lat, bearing]: midpoints of the two OpenStreetMap carriageways over the bay (2026-12-14). */
const POINTS = [
  ['eb', 'eastbound, to Newport', -71.34173, 41.503406, 107],
  ['wb', 'westbound, to Jamestown', -71.341726, 41.503473, 287],
];
const ID = 'ritba-newport-pell-bridge';

function build(ctx) {
  const { tag, mail } = parsePerAxle(ctx.pdfPages(SRC.audit).join('\n'));
  const sources = [
    { title: 'RITBA FY2024 audited financial statements (per-axle tolls)', url: SRC.audit },
    { title: 'RITBA RFP 21-08: toll schedule from 12/1/2021', url: SRC.rfp },
    { title: 'RITBA Official Statement, Series 2019-1 (tolls in each direction)', url: SRC.statement },
  ];
  const row = { '*': { ezpass: AXLES.map((a) => a * tag), mail: AXLES.map((a) => a * mail) } };
  return [
    {
      id: ID,
      name: 'Claiborne Pell Newport Bridge',
      operator: SRC.operator,
      states: ['RI'],
      fhwaIds: [218],
      kind: 'point',
      status: 'verified',
      roads: ['Newport Bridge', 'Pell Bridge', 'Claiborne Pell Newport Bridge', 'RI 138', 'RI-138'],
      vehicleClass: { scheme: 'axles', note: 'Trucks pay per axle per crossing (E-ZPass or bill by mail)' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
        plate: { key: 'mail', label: 'Bill by mail' },
        cash: { key: 'mail', label: 'Bill by mail (all-electronic: no cash)' },
      },
      accepts: ['e-zpass'],
      points: POINTS.map(([s, label, lng, lat, bearing]) => ({ id: `${ID}-${s}`, name: `Newport Pell Bridge (${label})`, at: [lng, lat], bearing })),
      notes: [
        'Charged per axle in each direction: E-ZPass $2.00, bill by mail $3.00 per axle (RITBA documents; the toll web page refuses scripted downloads).',
        'Rhode Island resident and commuter discounts apply only to 2-axle passenger vehicles.',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: Object.fromEntries(POINTS.map(([s]) => [`${ID}-${s}`, row])) })),
    },
  ];
}

export default {
  id: 'ritba',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [218],
  sources: [SRC.audit, SRC.rfp, SRC.statement],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // RITBA FY2024 audit ($2 E-ZPass, $3 bill by mail per axle); 2019 OS: five-axle truck $10.00 each direction
    { facility: ID, entry: `${ID}-eb`, exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 1000, source: 'Five-axle truck, E-ZPass: $10.00 per crossing' },
    { facility: ID, entry: `${ID}-wb`, exit: '*', axles: 5, pay: 'mail', at: '2026-12-15T12:00:00-05:00', cents: 1500, source: 'Five axles × $3.00 bill by mail' },
  ],
};
