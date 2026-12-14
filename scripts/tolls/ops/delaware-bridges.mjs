// Shared by the Delaware River crossing adapters (Part T1-E): DRJTBC (`drjtbc.mjs`), DRPA (`drpa.mjs`), Burlington
// County Bridge Commission (`bcbc.mjs`) and DRBA (`drba.mjs`). Each bridge is a `point` facility charged in one
// direction only, placed at the midpoint of the OpenStreetMap span carrying the charged direction (read 2026-12-14
// through the Overpass mirror; OSM has no gantry on most of these spans), with that carriageway's heading.
import { AXLES } from '../lib.mjs';

/** Pure: an HTML page → plain text on one line (scripts, styles and tags dropped, common entities decoded). */
export function htmlText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#0?36;/g, '$')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

export const money = (s) => Math.round(Number(s) * 100);

/** Pure: a per-axle toll → cents for axles 2..7. */
export const perAxle = (centsPerAxle) => AXLES.map((a) => a * centsPerAxle);

/**
 * One `point` facility per bridge. `bridge` = { id, fhwa?, extra?, name, roads, states, at: [lng, lat], bearing,
 * label, restrictions?, notes? }; `op` = { operator, payments, accepts, vehicleClass, notes, sources, versions:
 * [{ id, from, to, rates: { [payKey]: cents[6] }, estimated?, estimateNote? }] }.
 */
export function bridgeFacility(ctx, op, bridge) {
  const pointId = `${bridge.id}-${bridge.dir}`;
  return {
    id: bridge.id,
    name: bridge.name,
    operator: op.operator,
    states: bridge.states,
    fhwaIds: bridge.fhwa ? [bridge.fhwa] : [],
    ...(bridge.extra ? { extraIds: [bridge.extra] } : {}),
    kind: 'point',
    status: 'verified',
    roads: bridge.roads,
    vehicleClass: op.vehicleClass,
    payments: op.payments,
    accepts: op.accepts,
    ...(bridge.restrictions ? { restrictions: bridge.restrictions } : {}),
    points: [{ id: pointId, name: `${bridge.name} (${bridge.label})`, at: bridge.at, bearing: bridge.bearing }],
    notes: [...op.notes, ...(bridge.notes ?? [])],
    sources: op.sources,
    verified: ctx.today,
    versions: op.versions.map((v) => ({
      id: v.id,
      from: v.from,
      to: v.to,
      sources: v.sources ?? op.sources,
      ...(v.estimated ? { estimated: v.estimated, estimateNote: v.estimateNote } : {}),
      rates: { [pointId]: { '*': v.rates } },
    })),
  };
}
