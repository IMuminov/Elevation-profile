// Driving (docs/WEEKS_TRIPS_PLAN.md §6.3 section 12, Part 8): mean moving speed, cruise speed, time over the target
// speed and harsh events on the loaded phase, from the Trip Logger's track. `drivingRows` is pure.
import { TRIP } from '../config';
import { row, rowGroup } from '../ui/listRow';
import type { Trip } from '../work/types';
import { hoursText, WORDS } from './words';

const mph = (v: number | null): string => (v === null ? '—' : `${Math.round(v)} mph`);

export function drivingRows(t: Trip): { label: string; value: string }[] {
  const d = t.driving;
  if (!d) return [{ label: 'Speed, cruise, time over the target, harsh events', value: `— ${WORDS.noRecording}` }];
  return [
    { label: 'Mean moving speed', value: mph(d.movingAvgMph) },
    { label: 'Cruise speed (GPS)', value: d.cruiseGpsMph === null ? '— no steady highway driving' : mph(d.cruiseGpsMph) },
    { label: `Over ${TRIP.model.targetGpsMph} mph`, value: hoursText(d.overTargetS / 3600) },
    { label: 'Harsh events', value: `${d.harsh}${d.harshPer100Mi === null ? '' : ` · ${d.harshPer100Mi.toFixed(1)} per 100 mi`}` },
  ];
}

export const drivingSection = (t: Trip): HTMLElement =>
  rowGroup(drivingRows(t).map((x) => row({ title: x.label, value: x.value })), { heading: 'Driving', note: t.driving ? 'From the Trip Logger’s GPS, while loaded.' : undefined });
