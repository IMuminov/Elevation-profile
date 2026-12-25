// The Elevation view's list of steep grades and its four figures, as text. Pure: the card (src/ui/elevationCard.ts)
// only draws it. The grades come from the truck model's hills when it has them (they carry fuel and the lowest speed),
// else from the profile's own steep sections.
import type { HillForecast } from '../truck/simulation/hills';
import type { Profile } from '../types';
import { displaySpeed, formatDistance, formatElevation, toDisplayDistance, type Units } from '../util/units';

export interface GradeRow {
  startD: number;
  endD: number;
  up: boolean;
  /** "5.2% climb" / "6.0% descent" */
  title: string;
  /** "3.1 mi · at mi 512" */
  where: string;
  /** "1,200 → 2,050 ft", plus the truck model's "+1.2 gal · down to 42 mph" when known */
  detail: string;
}

const mileText = (d: number, units: Units): string => `${units === 'imperial' ? 'mi' : 'km'} ${toDisplayDistance(d, units).toFixed(0)}`;
const pct = (g: number): string => `${Math.abs(g).toFixed(1)}%`;

/** One row per steep grade, in the order they are driven. */
export function gradeRows(profile: Profile, units: Units, hills?: readonly HillForecast[] | null): GradeRow[] {
  if (hills?.length) {
    return hills.map((x) => {
      const up = x.gradePct > 0;
      const extra: string[] = [];
      if (x.flatFuelGal != null && up) extra.push(`+${Math.max(0, x.fuelGal - x.flatFuelGal).toFixed(1)} gal`);
      const low = displaySpeed(x.minimumMps, units);
      if (up && low != null) extra.push(`down to ${low} ${units === 'metric' ? 'km/h' : 'mph'}`);
      return {
        startD: x.startM,
        endD: x.endM,
        up,
        title: `${pct(x.gradePct)} ${up ? 'climb' : 'descent'}`,
        where: `${formatDistance(x.lengthM, units)} · at ${mileText(x.startM, units)}`,
        detail: [`${up ? '+' : '−'}${formatElevation(Math.abs(x.elevationDeltaM), units)}`, ...extra].join(' · '),
      };
    });
  }
  return profile.steepSections.map((s) => {
    const up = s.avgGrade >= 0;
    return {
      startD: s.startD,
      endD: s.endD,
      up,
      title: `${pct(s.avgGrade)} ${up ? 'climb' : 'descent'}`,
      where: `${formatDistance(s.endD - s.startD, units)} · at ${mileText(s.startD, units)}`,
      detail: `${formatElevation(s.startE, units)} → ${formatElevation(s.endE, units)}`,
    };
  });
}

export interface ElevationFigure {
  label: string;
  value: string;
  sub?: string;
  /** Where on the route the figure is, when it is a place (the card shows it on the chart and the map). */
  at?: number;
}

/** Climb, Descent, Highest point, Steepest grade: the four figures that matter for a loaded truck. */
export function elevationFigures(profile: Profile, units: Units): ElevationFigure[] {
  const s = profile.stats;
  const steep = Math.abs(s.maxGrade) >= Math.abs(s.minGrade) ? { g: s.maxGrade, at: s.maxGradeAt } : { g: s.minGrade, at: s.minGradeAt };
  return [
    { label: 'Total climb', value: `▲ ${formatElevation(s.ascent, units)}` },
    { label: 'Total descent', value: `▼ ${formatElevation(s.descent, units)}` },
    { label: 'Highest point', value: formatElevation(s.maxElev, units), sub: `at ${mileText(s.maxElevAt, units)}`, at: s.maxElevAt },
    { label: 'Steepest', value: `${steep.g >= 0 ? '▲' : '▼'} ${pct(steep.g)}`, sub: `at ${mileText(steep.at, units)}`, at: steep.at },
  ];
}
