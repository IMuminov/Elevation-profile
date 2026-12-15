// Cameron County Regional Mobility Authority (T2-B): SH 550 toll road, Brownsville (FHWA 330).
//
// Source (official): CCRMA "Toll Rates" PDF, SH 550 Toll Road: four tolling points (Paredes Line Road, Port Spur,
// Direct Connector, Old Alice Road), tag rate and pay-by-mail (PBM) rate for 2- to 6-axle vehicles (parser:
// ops/texas-rates.mjs). The sheet is undated: the version starts on the day it was first read. Seven axles are not
// published (-1). "PBM rates have an additional $1.00 mail processing fee per invoice" (not included: per invoice,
// not per toll). Tags: CCRMA's Fuego Tag and the Texas tags (TxTag, TollTag, EZ TAG). All-electronic.
// Positions: scripts/tolls/data/texas-gantries.json (scripts/tolls/texas-geometry.mjs).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { CCRMA_PDF, central, parseCcrma, placeRows, upTo6 } from './texas-rates.mjs';

const OPERATOR = 'Cameron County Regional Mobility Authority (CCRMA)';
const GEOMETRY = 'scripts/tolls/data/texas-gantries.json';
const HOME = 'https://ccrma.org/';
const FIRST_READ = '2026-12-15';
const ID = 'ccrma-sh550';

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

function build(ctx) {
  const parsed = parseCcrma(ctx.pdfPages(CCRMA_PDF).join('\n'));
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const sources = [
    { title: 'CCRMA toll rates, SH 550 Toll Road (undated sheet)', url: CCRMA_PDF },
    { title: 'Cameron County Regional Mobility Authority', url: HOME },
  ];
  const rows = parsed.map((r) => ({ key: r.label, label: r.label, main: true, rates: { tag: upTo6(r.tag), pbm: upTo6(r.pbm) } }));
  const { points, rates, unplaced } = placeRows(ID, rows, geometry[ID]);
  if (!points.length) throw new Error('CCRMA: no SH 550 gantry is placed');
  return [
    {
      id: ID,
      name: 'SH 550 Toll Road (Brownsville)',
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: [330],
      kind: 'point',
      status: 'verified',
      roads: ['TX 550 Toll', 'SH 550', 'I 169'],
      vehicleClass: { scheme: 'axles', note: '2–6 axles; 7 axles not published' },
      payments: {
        ezpass: { key: 'tag', label: 'Tag rate (Fuego Tag, TxTag, TollTag, EZ TAG)' },
        plate: { key: 'pbm', label: 'Pay By Mail (plus $1.00 per invoice)' },
        cash: { key: 'pbm', label: 'Pay By Mail (all-electronic: no cash)' },
      },
      accepts: ['txtag'],
      points,
      notes: [
        'All-electronic: each tolling point charges every vehicle passing it.',
        'Pay By Mail adds a $1.00 mail processing fee per invoice (not included).',
        `CCRMA's rate sheet is undated: rates as read on ${FIRST_READ}.`,
        ...(unplaced.length ? [`Tolling points with no position on the map (not detected): ${unplaced.join('; ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FIRST_READ, from: central(FIRST_READ), to: null, sources, rates }],
    },
  ];
}

export default {
  id: 'ccrma',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [330],
  sources: [CCRMA_PDF],
  versions: () => [FIRST_READ],
  classes: CLASSES,
  build,
  fixtures: [
    // CCRMA toll rates sheet (read 2026-12-15)
    { facility: ID, entry: 'ccrma-sh550-port-spur-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 200, source: 'SH 550 Port Spur: 5-axle tag $2.00' },
    { facility: ID, entry: 'ccrma-sh550-old-alice-road-1', exit: '*', axles: 6, pay: 'pbm', at: '2026-12-16T10:00:00-06:00', cents: 333, source: 'SH 550 Old Alice Road: 6-axle PBM $3.33' },
  ],
};
