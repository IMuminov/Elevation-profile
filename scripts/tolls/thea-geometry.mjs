// Tampa Hillsborough Expressway Authority (THEA) gantry positions (T2-C): Selmon Expressway (FHWA 52).
//   node scripts/tolls/thea-geometry.mjs        → scripts/tolls/data/thea-gantries.json (committed)
// Every OSM toll gantry tagged operator=Tampa Hillsborough Expressway Authority is pinned to a row of THEA's toll rate table
// (tampa-xway.com toll map and calculator page), by its place and the ramp's destination tags; THEA's 2025 financial report
// lists the toll sites and their directions (Willow Ave on westbound / off eastbound, Plant Ave off westbound / on
// eastbound, 22nd St and 50th St on westbound / off eastbound). Read 2026-12-15.
import { pinGeometry } from './pinned-geometry.mjs';

const OUT = 'scripts/tolls/data/thea-gantries.json';
const OPERATOR = 'Tampa Hillsborough Expressway Authority';

/** rate table row label → OSM toll gantry nodes */
export const ASSIGN = {
  // mainline pair over Gandy Blvd, and the "SR573/US92 off ramp" gantry beside it (same rate in THEA's FY2025 table)
  'Selmon West Extension': [8067990083, 9992811621, 9992811622],
  'Willow Avenue': [97753350, 365956305],
  // 259487572: the westbound exit to Hyde Park Ave passes the plaza on its own lane (OSM: the plaza's rate)
  'West Main Plaza (Hyde Park)': [5039609643, 5039609644, 259487572],
  // one of the two Plant Ave ramp gantries (THEA lists off westbound and on eastbound) is mapped
  'Plant Avenue': [259487665],
  '22nd Street': [259471622, 259476904],
  '50th Street': [297817633, 297817624],
  'East Main Plaza (78th Street)': [5037693551, 5037742181],
  // one gantry on the reversible viaduct: a point for each direction
  'Reversible Express Lanes (REL)': [281938725],
};

/** the REL viaduct runs in the median, 22 m from the local lanes' center lines: only a route on it passes within 10 m */
const RADIUS = { 'Reversible Express Lanes (REL)': 10 };

if (process.argv[1]?.endsWith('thea-geometry.mjs')) pinGeometry({ operator: OPERATOR, assign: ASSIGN, radius: RADIUS, out: OUT });
