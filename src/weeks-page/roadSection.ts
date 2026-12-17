// Road and weather (docs/WEEKS_TRIPS_PLAN.md §6.3 sections 10–11, §6.2 section 10, Part 9). A trip: climb, descent,
// highest point, steepest grade, miles over 4 %, the elevation profile of the loaded phase with its grade strip, and the
// weather (temperature range, wind, wet and snow time). A week: the sum over its trips. From the Trip Logger's track
// through the fuel model's DEM and the weather; without a recording, the planned route's climb and highest point. The
// row texts are pure; units are the app's road units (feet, mph); temperatures in °C.
import { GRADE_CLASSES, GRADE_STRIP, WORK } from '../config';
import { h, svg } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { M_PER_FT, M_PER_MI } from '../util/units';
import { terrainProblem, type TerrainProfile } from '../work/terrainOf';
import type { Trip, TripWeatherSum, Week } from '../work/types';
import { weekRoad } from '../work/weatherOf';
import { hoursText, milesText, WORDS } from './words';
import { formatTemp } from '../util/units';

const ft = (m: number | null): string => (m === null ? '—' : `${Math.round(m / M_PER_FT).toLocaleString('en-US')} ft`);
const degC = (c: number | null): string => (c === null ? '—' : formatTemp(c));
/** "6 mph head wind" / "4 mph tail wind" / "calm". */
export function windText(headMps: number | null): string {
  if (headMps === null) return '—';
  const mph = Math.round((Math.abs(headMps) * 3600) / M_PER_MI);
  return mph < 1 ? 'calm' : `${mph} mph ${headMps > 0 ? 'head' : 'tail'} wind`;
}
const range = (lo: number | null, hi: number | null): string => (lo === null || hi === null ? '—' : `${degC(lo)} to ${degC(hi)}`);

/** Miles over `WORK.enrich.steepPct` from the grade classes (the classes above it). */
export function milesOver(milesByGrade: readonly number[], pct: number = WORK.enrich.steepPct): number {
  return GRADE_CLASSES.reduce((t, _c, k) => t + (k > 0 && GRADE_CLASSES[k - 1]!.max >= pct ? milesByGrade[k] ?? 0 : 0), 0);
}

export function roadRows(t: Pick<Trip, 'terrain'>): { label: string; value: string }[] {
  const r = t.terrain;
  if (!r) return [{ label: 'Climb, descent, highest point, steepest grade', value: `— ${WORDS.waitsForDays}` }];
  const gps = r.src === 'gps';
  if (terrainProblem(r)) {
    return ['Climb', 'Descent', 'Highest point', 'Steepest grade', `Miles over ${WORK.enrich.steepPct} %`].map((label) => ({ label, value: '—' }));
  }
  return [
    { label: 'Climb', value: ft(r.climbM) },
    { label: 'Descent', value: ft(r.descentM) },
    { label: 'Highest point', value: ft(r.maxElevM) },
    { label: 'Steepest grade', value: r.steepestPct === null ? '—' : `${r.steepestPct.toFixed(1)} % over ${(WORK.terrain.steepWindowM / M_PER_MI).toFixed(1)} mi` },
    { label: `Miles over ${WORK.enrich.steepPct} %`, value: gps ? milesText(milesOver(r.milesByGrade)) : '—' },
  ];
}

export function weatherRows(w: TripWeatherSum | null): { label: string; value: string }[] {
  if (!w) return [{ label: 'Temperature, wind, wet and snow time', value: `— ${WORDS.noRecording}` }];
  return [
    { label: 'Temperature', value: `${range(w.tempMinC, w.tempMaxC)}${w.tempMeanC === null ? '' : ` · mean ${degC(w.tempMeanC)}`}` },
    { label: 'Wind', value: windText(w.headMps) },
    { label: 'Wet roads', value: w.wetS > 0 ? hoursText(w.wetS / 3600) : 'none' },
    { label: 'Snow', value: w.snowS > 0 ? hoursText(w.snowS / 3600) : 'none' },
  ];
}

export function weekRoadRows(w: Pick<Week, 'trips'>): { label: string; value: string }[] {
  const r = weekRoad(w.trips);
  if (!r) return [{ label: 'Climb, highest point, wind, temperature, wet hours', value: `— ${WORDS.waitsForDays}` }];
  return [
    { label: 'Total climb', value: ft(r.climbM) },
    { label: 'Highest point', value: ft(r.maxElevM) },
    { label: 'Wind', value: windText(r.headMps) },
    { label: 'Temperature', value: range(r.tempMinC, r.tempMaxC) },
    { label: 'Wet hours', value: r.wetS === null ? '—' : r.wetS > 0 ? hoursText(r.wetS / 3600) : 'none' },
  ];
}

/** The G8 grade token of a signed grade (%). */
export function gradeToken(pct: number): string {
  if (!Number.isFinite(pct) || Math.abs(pct) < GRADE_STRIP.flatPct) return '--grade-flat';
  const strong = Math.abs(pct) >= GRADE_STRIP.steepPct;
  return pct > 0 ? (strong ? '--grade-climb' : '--grade-climb-soft') : (strong ? '--grade-descent' : '--grade-descent-soft');
}

/** The elevation profile (feet over miles) with the signed grade strip under it; null with too few points. */
export function elevationProfile(p: TerrainProfile | null | undefined): SVGSVGElement | null {
  const idx = p ? p.d.map((_, i) => i).filter((i) => Number.isFinite(p.e[i]!)) : [];
  if (!p || idx.length < 2) return null;
  const W = 320, H = 96, strip = GRADE_STRIP.heightPx, top = 4, plotH = H - strip - GRADE_STRIP.gapPx - top;
  const d0 = p.d[0]!, span = Math.max(1, p.d[p.d.length - 1]! - d0);
  const es = idx.map((i) => p.e[i]!);
  const lo = Math.min(...es), hi = Math.max(...es), ez = Math.max(hi - lo, 30);
  const x = (d: number): number => ((d - d0) / span) * W;
  const y = (e: number): number => top + plotH - ((e - lo) / ez) * plotH;
  const line = idx.map((i, k) => `${k ? 'L' : 'M'}${x(p.d[i]!).toFixed(1)},${y(p.e[i]!).toFixed(1)}`).join('');
  const base = (top + plotH).toFixed(1);
  const area = `${line}L${x(p.d[idx[idx.length - 1]!]!).toFixed(1)},${base}L${x(p.d[idx[0]!]!).toFixed(1)},${base}Z`;
  const cells = p.d.slice(1).map((d, i) => svg('rect', {
    x: x(p.d[i]!).toFixed(1), y: H - strip, width: Math.max(0.5, x(d) - x(p.d[i]!)).toFixed(1), height: strip, style: `fill: var(${gradeToken(p.g[i + 1]!)})`,
  }));
  const miles = (span / M_PER_MI).toFixed(0);
  return svg('svg', { class: 'wk-elev', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Elevation while loaded over ${miles} mi: from ${ft(lo)} to ${ft(hi)}` },
    svg('path', { class: 'wk-elev-area', d: area }), svg('path', { class: 'wk-elev-line', d: line }), ...cells);
}

export function roadSection(t: Trip, profile: TerrainProfile | null | undefined): HTMLElement {
  const problem = t.terrain ? terrainProblem(t.terrain) : null;
  const ok = problem === null;
  const note = !t.terrain ? undefined
    : problem === 'climb' ? WORDS.terrainImplausible
    : problem === 'coverage' ? WORDS.terrainPartial
      : t.terrain.src === 'gps' ? 'From the elevation map along the Trip Logger’s track, while loaded.' : 'The planned route: no recording of this trip.';
  const pic = ok ? elevationProfile(profile) : null;
  return h('div', { class: 'wk-road' },
    rowGroup(roadRows(t).map((x) => row({ title: x.label, value: x.value })), { heading: 'Road', note }),
    pic ? h('figure', { class: 'viz-card wk-elev-card' }, h('figcaption', { class: 'viz-title' }, 'Elevation while loaded'), pic) : null);
}

export const weatherSection = (t: Trip): HTMLElement =>
  rowGroup(weatherRows(t.weather).map((x) => row({ title: x.label, value: x.value })), { heading: 'Weather', note: t.weather ? 'From the phone’s own readings and the weather history along the track.' : undefined });

export const weekRoadSection = (w: Week): HTMLElement => {
  const n = weekRoad(w.trips)?.trips ?? 0;
  return rowGroup(weekRoadRows(w).map((x) => row({ title: x.label, value: x.value })), { heading: 'Road and weather', note: n ? `Over ${n} of the week’s ${w.trips.length} trips.` : undefined });
};
