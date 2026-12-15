// Greater Miami Expressway Agency (GMX, formerly MDX) gantry positions (T2-C).
//   node scripts/tolls/gmx-geometry.mjs        → scripts/tolls/data/gmx-gantries.json (committed)
// Reads the Florida Overpass cache (.cache/tolls/florida/gantries.json, written by florida-geometry.mjs). Every toll gantry node
// tagged operator=Miami-Dade Expressway Authority is pinned below to a row of GMX's Toll Rate Schedule; a node that is not
// pinned (or a pinned one that is gone) fails the run, so a change on the map is seen. Rows are matched by road and cross
// avenue: Miami's avenue grid (NW/SW N-th Avenue ≈ longitude −80.1937 − N × 0.001645) and the nodes' OSM names
// ("NW 87th Ave Toll Gantry"). Read 2026-12-15.
import { pinGeometry } from './pinned-geometry.mjs';

const OUT = 'scripts/tolls/data/gmx-gantries.json';
const OPERATOR = 'Miami-Dade Expressway Authority';

/** schedule row label (as printed, spaces collapsed) → OSM toll gantry nodes */
export const ASSIGN = {
  // Gratigny Parkway: the western pair (≈ NW 67th Ave, Hialeah) is the "57th Ave" gantry, the eastern pair the "42nd Ave" one
  'SR924 (at 57th Ave)': [99257119, 425501737],
  'SR924 (at 42nd Ave)': [5609798605, 5609798606],
  'SR874 (at Turnpike)': [7859090281, 457947982],
  'SR874 (at Killian)': [9426861421, 9426861422],
  'SR874 (at SR826)': [9553069222, 9553069223],
  'SR878 (at 87th Ave)': [5609896545, 5609896546],
  'SR878 (at SR826)': [9520739420, 9520739421],
  'SR112 (at 32nd Ave)': [467107310, 467109818],
  'SR112 (at 17th Ave)': [467111132, 5649673704],
  'SR836 (at 137th Ave)': [459161730, 459158611],
  'SR836 (at 97th Ave)': [5141748967, 459470588],
  'SR836 (at 57th Ave)': [5058337215, 5058337216],
  // 5058268216: the eastbound exit to NW 17th Ave leaves before the mainline gantry and carries its own at the same place
  'SR836 (at 17th Ave)': [99131868, 459813391, 5058268216],
  'SR836 (107th Ave)': [459174906, 9553072606],
  'SR836 (87th Ave)': [7858785561],
  // the westbound exit to NW 87th Ave: two parallel links carry a gantry (12791620531 on the 3-lane exit, mapped 2025-04-27
  // with GMX's tags; 7626550458 on the 1-lane link); no route passes both
  'SR836 West (84th Ave)': [7626550458, 12791620531],
  // OSM tags these two 57th Ave ramp gantries with the mainline rate; GMX's schedule prices the 57th Ave ramps at the ramp rate
  'SR836 (57th Ave)': [9553065074, 6937763309],
  'SR836 (27th Ave NB & SB)': [9553065075, 9553065076],
  'SR 836 (12th Ave NB & SB)': [9553065077, 9553065078, 99022278],
};

/**
 * Left out. 12793262622: on the westbound exit to SR 826 south / Flagler St (mapped 2025-04-27 with GMX's ramp tags), a
 * gantry GMX's schedule does not list, 9 m from the 87th Ave exit's gantry where the two links split, so a route cannot be
 * told apart by position (a possible undercount of one ramp toll, logged in DECISIONS). 11899327342: a bare
 * highway=toll_gantry node (no operator, no charge) on the same exit before it splits.
 */
export const LEFT_OUT = [12793262622, 11899327342];

if (process.argv[1]?.endsWith('gmx-geometry.mjs')) pinGeometry({ operator: OPERATOR, assign: ASSIGN, leftOut: LEFT_OUT, out: OUT });
