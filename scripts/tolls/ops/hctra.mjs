// Harris County Toll Road Authority (T2-B4): Sam Houston Tollway (FHWA 248) with the Ship Channel Bridge (224), Hardy
// Toll Road with the Airport Connector (252), Westpark Tollway (253), Fort Bend Parkway Extension (257) and the Tomball
// Tollway (addition X-31).
//
// Source (official): HCTRA's system map service, the data behind its interactive map (hctra.org/TollRoadMap, which the
// rate page hctra.org/TollRates points to for non-tag rates): ArcGIS layers "Tolling Locations - Mainlane" and
// "Tolling Locations - Ramps". Each location has its road, name, direction of travel, a point, and rates by axles: EZ_Rate
// (2 axles, EZ TAG discount), OtherTAG2AxleRate (2 axles, other tags), AxleRate3–8 (tag), NoTAG and AxleRate3–8NoTAG.
// Plain JSON, no key, read on every refresh. hctra.org itself is a reCAPTCHA-protected app (no rate data for scripts);
// the owner's screen captures of its rate page (2026-12-15, docs/tolls-owner-files/T2-B4 Texas Tolls 5 Axle.pdf, pages
// 7–21) print the same tag rates: the fixtures below are copied from them.
// The layers also list other agencies' roads (Grand Parkway, SH 130, Fort Bend, SH 288…): only HCTRA's are used here.
// Katy Managed Lanes (FHWA 246) carry no rates in the service and stay pending (DECISIONS "Tolls T2-B4").
// Columns: 'tag' (EZ TAG and other tags; 2 axles = the other-tag rate, EZ TAG's 10 % two-axle discount is not modelled)
// and 'nontag' (billed by mail; HCTRA has no cash lanes). Classes by axles; 7 axles = AxleRate7 (8 axles not stored).
// No effective date is published: the version starts on the day the owner captured the page (2026-12-15).
// Positions: scripts/tolls/data/hctra-gantries.json (scripts/tolls/hctra-geometry.mjs: each location on its OSM gantry,
// heading checked against HCTRA's direction). A location missing from that file fails the build (a new gantry needs a
// re-run of the generator); a location recorded there as unplaced is listed in the notes and not charged.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';

const OPERATOR = 'Harris County Toll Road Authority (HCTRA)';
const SERVICE = 'https://gismaps.hctra.org/portal-ags/rest/services/ExternalOnlineMap/SystemMap/MapServer';
const query = (layer) => `${SERVICE}/${layer}/query?where=1%3D1&outFields=*&outSR=4326&f=json`;
export const LAYERS = { 1: 'Tolling Locations - Mainlane', 2: 'Tolling Locations - Ramps' };
const RATE_PAGE = 'https://www.hctra.org/TollRates';
const GEOMETRY = 'scripts/tolls/data/hctra-gantries.json';
const FROM = '2026-12-15';

/** HCTRA's road name in the service → facility id */
export const HCTRA_ROADS = {
  'Sam Houston': 'hctra-sam-houston',
  'Dr. Richard A. Tapia Bridge': 'hctra-ship-channel',
  'Hardy Toll Rd': 'hctra-hardy',
  'Airport Connector': 'hctra-hardy',
  'Westpark Tollway': 'hctra-westpark',
  'Fort Bend Parkway Extension': 'hctra-fort-bend-extension',
  'Tomball Tollway': 'hctra-tomball',
};

const FACILITIES = {
  'hctra-sam-houston': { name: 'Sam Houston Tollway (Beltway 8)', fhwa: [248], roads: ['SHT', 'Sam Houston Tollway', 'Beltway 8'] },
  'hctra-ship-channel': { name: 'Sam Houston Ship Channel Bridge (Dr. Richard A. Tapia Bridge)', fhwa: [224], roads: ['SHT', 'Sam Houston Tollway', 'Beltway 8'] },
  'hctra-hardy': { name: 'Hardy Toll Road and Airport Connector', fhwa: [252], roads: ['HTR', 'Hardy Toll Road', 'Hardy Toll Road Airport Connector'] },
  'hctra-westpark': { name: 'Westpark Tollway (Harris County)', fhwa: [253], roads: ['WPT', 'Westpark Tollway'] },
  'hctra-fort-bend-extension': { name: 'Fort Bend Parkway Extension (Harris County)', fhwa: [257], roads: ['FBP', 'Fort Bend Toll Road', 'Fort Bend Parkway'] },
  'hctra-tomball': { name: 'Tomball Tollway', fhwa: [], extra: ['X-31'], roads: ['TBT', 'Tomball Tollway'] },
};

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

/** A location's stable key: road | name | direction | type (two Fondren Rd ramps share a name and direction). */
export const locationKey = (a) => [a.Toll_Road, a.Name, a.TrafficDirection, a.OnlineMapType].join(' | ');
const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const c = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * 100) : -1);

/** Pure: the service's features → { [facility]: { points, rates, unplaced } }. */
export function hctraParts(features, geometry) {
  /** @type {Record<string, {points: object[], rates: Record<string, object>, unplaced: string[]}>} */
  const out = Object.fromEntries(Object.keys(FACILITIES).map((id) => [id, { points: [], rates: {}, unplaced: [] }]));
  const missing = [];
  for (const { attributes: a, main } of features) {
    const fac = HCTRA_ROADS[a.Toll_Road];
    if (!fac) continue;
    const k = locationKey(a);
    const g = geometry[k];
    if (!g) {
      missing.push(k);
      continue;
    }
    const label = `${a.Name.replace(/ (Canopy|Gantry)$/, '')} (${a.TrafficDirection.toLowerCase()}bound${main ? '' : `, ${a.OnlineMapType.replace(/^Paid /, '').toLowerCase()}`})`;
    if (g.unplaced) {
      out[fac].unplaced.push(label);
      continue;
    }
    const tag = [c(a.OtherTAG2AxleRate ?? a.EZ_Rate), c(a.AxleRate3), c(a.AxleRate4), c(a.AxleRate5), c(a.AxleRate6), c(a.AxleRate7)];
    const nontag = [c(a.NoTAG), c(a.AxleRate3NoTAG), c(a.AxleRate4NoTAG), c(a.AxleRate5NoTAG), c(a.AxleRate6NoTAG), c(a.AxleRate7NoTAG)];
    if (tag[3] < 0) throw new Error(`HCTRA ${k}: no 5-axle tag rate`);
    const id = `hctra-${slugOf(k)}`;
    out[fac].points.push({ id, name: label, at: g.at, bearing: g.bearing, radiusM: g.radiusM });
    out[fac].rates[id] = { '*': { tag, nontag } };
  }
  if (missing.length) throw new Error(`HCTRA: no position for ${missing.join('; ')} (re-run node scripts/tolls/hctra-geometry.mjs)`);
  return out;
}

function build(ctx) {
  mkdirSync('.cache/tolls/hctra', { recursive: true });
  const features = [];
  for (const layer of Object.keys(LAYERS)) {
    const text = ctx.text(query(layer));
    const json = JSON.parse(text);
    if (!Array.isArray(json.features) || json.exceededTransferLimit) throw new Error(`HCTRA layer ${layer}: unexpected reply`);
    writeFileSync(`.cache/tolls/hctra/layer-${layer}.json`, text); // input of scripts/tolls/hctra-geometry.mjs
    features.push(...json.features.map((f) => ({ ...f, main: layer === '1' })));
  }
  const parts = hctraParts(features, JSON.parse(readFileSync(GEOMETRY, 'utf8')));
  const sources = [
    { title: 'HCTRA system map service: Tolling Locations - Mainlane / Ramps (tag and non-tag rates by axles)', url: `${SERVICE}/1` },
    { title: 'HCTRA toll rates (hctra.org/TollRates; screen captures saved by the owner, 2026-12-15)', url: RATE_PAGE },
  ];
  return Object.entries(FACILITIES).map(([id, f]) => {
    const { points, rates, unplaced } = parts[id];
    if (!points.length) throw new Error(`HCTRA: no location of ${id}`);
    return {
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['TX'],
      fhwaIds: f.fhwa,
      ...(f.extra ? { extraIds: f.extra } : {}),
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–7 axles as HCTRA prints them (8 axles not stored)' },
      payments: {
        ezpass: { key: 'tag', label: 'Tag rate (EZ TAG and other Texas tags)' },
        plate: { key: 'nontag', label: 'Non-tag rate (billed by mail)' },
        cash: { key: 'nontag', label: 'No cash: non-tag rate (billed by mail)' },
      },
      accepts: ['txtag'],
      points,
      notes: [
        'All-electronic: a main-lane plaza or gantry charges every vehicle passing it in its direction; a ramp gantry only a vehicle using that ramp.',
        'E-ZPass is not read in Texas: billed at the non-tag rate. Two-axle EZ TAG accounts get a 10 % discount (not modelled).',
        'No effective date is published: rates as read from HCTRA\'s map service, which matches the rate page captured 2026-12-15.',
        ...(unplaced.length ? [`Tolled locations with no gantry position on the map (not charged): ${unplaced.join('; ')}.`] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM, from: `${FROM}T00:00:00-06:00`, to: null, sources, rates }],
    };
  });
}

export default {
  id: 'hctra',
  operator: OPERATOR,
  region: 'texas',
  fhwaIds: [224, 248, 252, 253, 257],
  sources: Object.keys(LAYERS).map(query),
  // the service carries edit timestamps: a change shows up in the fixtures, not as a hash alarm
  volatile: Object.keys(LAYERS).map(query),
  versions: () => [FROM],
  classes: CLASSES,
  build,
  fixtures: [
    // Owner's screen captures of hctra.org/TollRates, "All Axles", 2026-12-15 (5 Axles TAG column)
    { facility: 'hctra-ship-channel', entry: 'hctra-dr-richard-a-tapia-bridge-dr-richard-a-tapia-bridge-gantry-north-tolling-zone', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 800, source: 'Sam Houston Ship Channel Bridge, pass through, 5 Axles TAG $8.00' },
    { facility: 'hctra-sam-houston', entry: 'hctra-sam-houston-wilson-oates-road-east-paid-off-ramp', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 200, source: 'Sam Houston clockwise, Wilson Road exit ramp, 5 Axles TAG $2.00' },
    { facility: 'hctra-westpark', entry: 'hctra-westpark-tollway-fondren-rd-east-paid-on-ramp', exit: '*', axles: 5, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 300, source: 'Westpark eastbound, Fondren East on ramp, 5 Axles TAG $3.00' },
    { facility: 'hctra-sam-houston', entry: 'hctra-sam-houston-sam-houston-north-plaza-canopy-east-tolling-zone', exit: '*', axles: 7, pay: 'tag', at: '2026-12-16T10:00:00-06:00', cents: 1050, source: 'Sam Houston North Plaza, pass through, 7 Axles TAG $10.50' },
  ],
};
