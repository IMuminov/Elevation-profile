// Fort Bend County Toll Road Authority (T2-B): Grand Parkway segment D in Fort Bend County (FHWA 324, operated for the
// Fort Bend Grand Parkway Toll Road Authority), Fort Bend Parkway Toll Road (addition X-18) and Fort Bend Westpark
// Tollway (addition X-19). FHWA lists only the Harris County parts of those two roads (257 Fort Bend Parkway Extension
// and 253 Westpark Tollway, HCTRA), which stay pending.
//
// Source (official): FBCTRA "Toll Roads" page, per road a table of toll plazas with 2- to 6-axle rates for valid tag
// transactions and for "Invalid Transaction / Fleet" (twice the tag rate), plus the Westpark direct connector to the
// Grand Parkway (parser: ops/texas-rates.mjs). The page prints no effective date: the version starts on the day it
// was first read. Seven axles are not published (-1).
// "ELECTRONIC TOLL TAG ONLY – NO CASH, NO PAY BY MAIL": tags of the Texas agencies (EZ TAG, TxTag, TollTag) are
// accepted; driving without one "is a violation" billed at the invalid-transaction rate plus fines (not included).
// Positions: scripts/tolls/data/texas-gantries.json (scripts/tolls/texas-geometry.mjs).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { FBCTRA_PAGE, central, parseFbctra, placeRows, upTo6 } from './texas-rates.mjs';

const OPERATOR = 'Fort Bend County Toll Road Authority (FBCTRA)';
const GEOMETRY = 'scripts/tolls/data/texas-gantries.json';
const FIRST_READ = '2026-12-15';

const FACILITIES = {
  'fbctra-fort-bend-parkway': { fhwa: [], extra: 'X-18', name: 'Fort Bend Parkway Toll Road (Fort Bend County)', roads: ['Fort Bend Parkway Toll Road', 'Fort Bend Parkway', 'FBP'] },
  'fbctra-grand-parkway': { fhwa: [324], name: 'Grand Parkway (SH 99) segment D, US 59 to Fry Road (Fort Bend County)', roads: ['TX 99 Toll', 'West Grand Parkway South', 'Grand Parkway'] },
  'fbctra-westpark': { fhwa: [], extra: 'X-19', name: 'Fort Bend Westpark Tollway (Fort Bend County)', roads: ['Fort Bend Westpark Tollway', 'Westpark Tollway', 'WPT'] },
};

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

function build(ctx) {
  const { modified, roads } = parseFbctra(ctx.text(FBCTRA_PAGE));
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const sources = [{ title: `FBCTRA toll roads and toll rates (undated${modified ? `, page modified ${modified}` : ''})`, url: FBCTRA_PAGE }];
  return Object.entries(FACILITIES).map(([id, f]) => {
    const road = roads.find((r) => r.facility === id);
    const rows = road.rows.map((r) => ({ key: r.label, label: r.label, main: !/Direct Connector/.test(r.label), rates: { tag: upTo6(r.tag), invalid: upTo6(r.invalid) } }));
    const { points, rates, unplaced } = placeRows(id, rows, geometry[id]);
    if (!points.length) throw new Error(`FBCTRA: no plaza of ${id} is placed`);
    return {
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: f.fhwa,
      ...(f.extra ? { extraIds: [f.extra] } : {}),
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–6 axles; 7 axles not published' },
      payments: {
        ezpass: { key: 'tag', label: 'Valid tag rate (EZ TAG, TxTag, TollTag)' },
        plate: { key: 'invalid', label: 'Invalid transaction rate (no pay-by-mail: a violation, fines not included)' },
        cash: { key: 'invalid', label: 'Invalid transaction rate (no cash, no pay-by-mail)' },
      },
      accepts: ['txtag'],
      points,
      notes: [
        'Electronic toll tag only: no cash and no pay-by-mail. Without a Texas tag a trip is a violation, billed at the invalid-transaction rate (twice the tag rate) plus fines and fees.',
        'Each main-lane plaza charges every vehicle passing it, in both directions.',
        `FBCTRA prints no effective date: rates as read on ${FIRST_READ}.`,
        ...(unplaced.length ? [`Plazas with no position on the map (not detected): ${unplaced.join('; ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FIRST_READ, from: central(FIRST_READ), to: null, sources, rates }],
    };
  });
}

export default {
  id: 'fbctra',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [324],
  sources: [FBCTRA_PAGE],
  versions: () => [FIRST_READ],
  classes: CLASSES,
  build,
  fixtures: [
    // FBCTRA toll roads page (read 2026-12-15)
    { facility: 'fbctra-fort-bend-parkway', entry: 'fbctra-fort-bend-parkway-fondren-1', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 307, source: 'Fort Bend Parkway, Fondren: 5-axle valid tag $3.07' },
    { facility: 'fbctra-grand-parkway', entry: 'fbctra-grand-parkway-harlem-1', exit: '*', axles: 5, pay: 'invalid', at: '2026-12-16T10:00:00-06:00', cents: 376, source: 'Grand Parkway, Harlem: 5-axle invalid transaction $3.76' },
    { facility: 'fbctra-westpark', entry: 'fbctra-westpark-katy-gaston-1', exit: '*', axles: 6, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 420, source: 'Westpark Tollway, Katy Gaston: 6-axle valid tag $4.20' },
  ],
};
