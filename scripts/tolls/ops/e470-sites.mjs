// E-470 toll points (T2-F2). Main-line plazas A–E: positions from E-470's own toll calculator data
// (`calculator/data.json`, "center of mainline median at tolling point"), moved onto each carriageway at the OSM gantry
// node where OSM has one (PLAZA_OSM); one point per direction with the road's
// bearing there. Ramp gantries: OSM toll gantries (read 2026-12-15), one node per named gantry, each matched to the
// calculator's list of tolled ramps (`exits`: interchange number, direction of travel on E-470 — "north" toward I-25 north
// / exit 47 — and on or off). OSM's direction words in the gantry names are not always the E-470 direction; the node's
// bearing is. The build checks every ramp here against the calculator and lists tolled ramps with no gantry.

/** plaza → [bearing toward the north end (exit 47), bearing toward the south end] */
export const PLAZA_BEARINGS = { A: [85, 267], B: [350, 170], C: [0, 180], D: [339, 160], E: [302, 122] };

/** OSM per-carriageway gantry nodes ([lng, lat] north/east-bound, south/west-bound). The calculator's plaza point
 * sits between the carriageways (Plaza A: 87 m off the eastbound lanes), so these are used when within 150 m of it.
 * OSM has no Plaza C node; the calculator point lies on the road there. */
export const PLAZA_OSM = {
  A: [[-104.822183, 39.556165], [-104.822209, 39.556431]],
  B: [[-104.723063, 39.66847], [-104.723439, 39.668415]],
  D: [[-104.749861, 39.861259], [-104.750193, 39.861157]],
  E: [[-104.874231, 39.953432], [-104.87416, 39.95368]],
};
const metres = ([a, b], [c, d]) => Math.hypot((a - c) * 111320 * Math.cos((b * Math.PI) / 180), (b - d) * 110574);

/** [OSM gantry name, interchange number, direction, 'on' | 'off', lng, lat, bearing] */
export const RAMPS = [
  ['Peoria Street Offramp EB', 2, 'north', 'off', -104.842335, 39.550705, 75],
  ['Peoria Street Onramp WB', 2, 'south', 'on', -104.842437, 39.552033, 248],
  ['Chambers Road Onramp EB', 3, 'north', 'on', -104.805904, 39.55128, 115],
  ['Chambers Road Offramp WB', 3, 'south', 'off', -104.805417, 39.552203, 311],
  ['Jordan Road Onramp EB', 4, 'north', 'on', -104.791064, 39.548191, 86],
  ['Jordan Road Offramp WB', 4, 'south', 'off', -104.791522, 39.549396, 282],
  ['Smoky Hill Road Offramp NB', 10, 'north', 'off', -104.714513, 39.598798, 28],
  ['Smoky Hill Road Onramp SB', 10, 'south', 'on', -104.716243, 39.599565, 198],
  ['Gun Club Road Offramp NB', 13, 'north', 'off', -104.718346, 39.632168, 3],
  ['Quincy Avenue Onramp SB', 13, 'south', 'on', -104.719851, 39.636285, 170],
  ['Jewell Ave Onramp NB', 16, 'north', 'on', -104.725742, 39.68506, 349],
  ['Jewell Road Offramp SB', 16, 'south', 'off', -104.727095, 39.685666, 187],
  ['6th Pkwy Onramp EB', 19, 'north', 'on', -104.719635, 39.721523, 4],
  ['6th Pkwy Offramp WB', 19, 'south', 'off', -104.721177, 39.721457, 203],
  ['56th Ave Onramp SB', 24, 'north', 'on', -104.715484, 39.800769, 347],
  ['56th Ave Offramp NB', 24, 'south', 'off', -104.716832, 39.801352, 188],
  ['64th Ave Onramp NB', 25, 'north', 'on', -104.72131, 39.814693, 313],
  ['64th Ave Offramp SB', 25, 'south', 'off', -104.723278, 39.814699, 140],
  ['96th Ave Onramp NB', 31, 'north', 'on', -104.756421, 39.872891, 318],
  ['96th Ave Offramp SB', 31, 'south', 'off', -104.758225, 39.87321, 155],
  ['104th Ave Onramp NB', 32, 'north', 'on', -104.761261, 39.887757, 350],
  ['104th Ave Offramp SB', 32, 'south', 'off', -104.762632, 39.887727, 194],
  ['120th Ave Onramp WB', 34, 'north', 'on', -104.782721, 39.916079, 306],
  ['120th Ave Offramp EB', 34, 'south', 'off', -104.785201, 39.91643, 135],
  ['US 85 Offramp SB', 38, 'north', 'off', -104.851599, 39.932694, 181],
  ['US 85 Onramp NB', 38, 'south', 'on', -104.851351, 39.93268, 0],
  ['Colorado Blvd Onramp WB', 43, 'north', 'on', -104.938773, 39.976114, 296],
  ['Colorado Blvd Offramp EB', 43, 'south', 'off', -104.939784, 39.974832, 120],
  ['York Street Onramp WB', 45, 'north', 'on', -104.963204, 39.977381, 275],
  ['York Street Offramp EB', 45, 'south', 'off', -104.964197, 39.976375, 109],
];

/**
 * Pure: calculator data + RAMPS → plaza and ramp sites for `plazaPoints`, and the tolled ramps with no gantry.
 * Throws when a ramp here is not tolled in the calculator data, or a plaza is missing.
 */
export function e470Sites(data) {
  const plazas = Object.entries(PLAZA_BEARINGS).map(([p, [north, south]]) => {
    const d = data.plazas.find((x) => x.name === p);
    if (!d) throw new Error(`E-470: calculator has no plaza ${p}`);
    const at = [Math.round(d.lng * 1e6) / 1e6, Math.round(d.lat * 1e6) / 1e6];
    const osm = PLAZA_OSM[p];
    if (osm && osm.some((o) => metres(o, at) > 150)) throw new Error(`E-470: plaza ${p} moved more than 150 m from the OSM gantry`);
    const [n, s] = osm ?? [at, at];
    return { label: `Plaza ${p}`, name: `E-470 Plaza ${p}`, col: p === 'A' || p === 'C' ? p : 'BDE', nodes: [[...n, north], [...s, south]], radiusM: 50 };
  });
  const placed = new Set();
  const ramps = RAMPS.map(([name, ix, dir, move, lng, lat, bearing]) => {
    if (data.exits?.[dir]?.[String(ix)]?.[move] !== 'ramp') throw new Error(`E-470: "${name}" (${ix} ${dir} ${move}) is not a tolled ramp in the calculator`);
    placed.add(`${ix} ${dir} ${move}`);
    return { label: name, name: `E-470 ${name} ramp`, col: 'ramp', nodes: [[lng, lat, bearing]], radiusM: 12 };
  });
  const unplaced = [];
  for (const dir of ['north', 'south']) {
    for (const [ix, m] of Object.entries(data.exits?.[dir] ?? {})) {
      for (const move of ['on', 'off']) if (m[move] === 'ramp' && !placed.has(`${ix} ${dir} ${move}`)) unplaced.push(`${ix} ${dir} ${move}`);
    }
  }
  const name = (ix) => data.intersections.find((i) => String(i.number) === ix)?.name ?? ix;
  return { sites: [...plazas, ...ramps], unplaced: unplaced.map((u) => `${name(u.split(' ')[0])} (${u.split(' ').slice(1).join(' ')})`) };
}
