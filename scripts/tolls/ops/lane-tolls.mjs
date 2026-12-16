// Lane-only tolls a 5-axle truck never pays (QA-3): roadways whose OSM toll tag belongs to an HOV / express lane on the
// same way as the general lanes. The public truck router flags the whole roadway as tolled; a truck may not use the lane,
// so it pays nothing. Listed by hand: tags alone cannot tell them apart from fully tolled roads with an HOV lane (SR 520,
// the Dulles Toll Road, the Bay Area bridges, Tacoma Narrows all carry hov:lanes and charge every lane; DECISIONS "Tolls QA-3").
//
// Hampton Roads Express Lanes (addition X-35), I-64 eastbound at the High Rise Bridge (Chesapeake): OSM way 123061056
// (read 2026-12-16 from the OSM API): toll=yes, hov:lanes=yes|, toll:hov=no, hgv=designated, 2 lanes. Every other
// Hampton Roads Express Lanes way is its own way (hov=yes / designated), which the truck router does not use.
// Rule (VDOT "HOV" page, read 2026-12-16): "Tractor trailer trucks are not permitted on the HOV lanes in the Hampton Roads
// area or on I-66 inside the Beltway at any time."
import { axleMap } from '../classes.mjs';

/** one class: the lane is closed to tractor-trailers, nothing is priced */
const CLASSES = { scheme: 'axles', classes: [{ id: 'all', axles: [2, 3, 4, 5, 6, 7] }] };
axleMap(CLASSES);

const VDOT = 'https://www.vdot.virginia.gov/travel-traffic/commuters/hov/';
const RULE = 'Tractor trailer trucks are not permitted on the HOV lanes in the Hampton Roads area or on I-66 inside the Beltway at any time.';

/** way 123061056 in node order = its direction of travel ("I-64 East" runs west-southwest here, round the Beltway) */
export const HIGH_RISE_EB = [
  [-76.277999, 36.758198], [-76.278366, 36.758138], [-76.278698, 36.75809], [-76.27936, 36.758006], [-76.279856, 36.757958],
  [-76.280164, 36.757932], [-76.280681, 36.757901], [-76.280907, 36.757892], [-76.282525, 36.757791], [-76.285376, 36.757648],
  [-76.285988, 36.757619],
];

function build(ctx) {
  return [
    {
      id: 'hampton-roads-express-lanes',
      name: 'Hampton Roads Express Lanes (I-64)',
      operator: 'Virginia Department of Transportation',
      states: ['VA'],
      fhwaIds: [],
      extraIds: ['X-35'],
      kind: 'lane',
      status: 'trucks-prohibited',
      roads: ['Hampton Roads Beltway', 'I 64', 'I-64', 'High Rise Bridge'],
      lanes: [{ id: 'way/123061056', name: 'Hampton Roads Express Lane at the I-64 High Rise Bridge (eastbound)', line: HIGH_RISE_EB, rule: RULE, url: VDOT }],
      notes: [
        'The express (HOV) lane shares one OSM way with the general lanes, so the router flags the whole roadway; tractor-trailers may not use the lane and pay nothing.',
      ],
      sources: [{ title: 'VDOT, HOV lanes: who may use them (Hampton Roads)', url: VDOT }],
      verified: ctx.today,
      versions: [],
    },
  ];
}

export default {
  id: 'lane-tolls',
  operator: 'Virginia Department of Transportation',
  region: 'midatlantic',
  fhwaIds: [],
  sources: [],
  versions: () => [],
  classes: CLASSES,
  build,
  fixtures: [],
};
