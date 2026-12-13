// "Show the recorded track on the Map" (docs/WEEKS_TRIPS_PLAN.md §6.3, Part 8): the trip's span drawn on the Map, from
// the raw points when this device has the raw days covering it, else one point a minute from the day facts.
import { showPoints } from '../trip/shown';
import { toast } from '../ui/toast';
import { rawCovers, rawPoints, samplePoints } from '../work/tripTrack';
import type { Trip, WorkModel } from '../work/types';
import { WORDS } from './words';

export async function showTripTrack(t: Trip, track: WorkModel['track'], showMap: () => void): Promise<void> {
  const now = Date.now();
  if (!track || t.startTs === null) { toast(`No recorded track for this trip: ${WORDS.noRecording}.`, { type: 'error' }); return; }
  const from = t.startTs, to = Math.min(t.endTs ?? now, now);
  let points = samplePoints(track.samples, from, to);
  if (!points.length) { toast(`No recorded track for this trip: ${WORDS.noRecording}.`, { type: 'error' }); return; }
  try {
    const store = await import('../trip/tripStore').then((x) => x.sharedTripStore());
    const days = (await store.list()).filter((d) => d.firstTs !== null && d.lastTs !== null && d.lastTs >= from && d.firstTs < to);
    if (rawCovers(track.samples, days, from, to)) {
      const raw = (await Promise.all(days.map((d) => store.get(d.deviceId, d.date)))).filter((d) => d !== null);
      const pts = rawPoints(raw, from, to);
      if (pts.length) points = pts;
    }
  } catch { /* the minute samples it is */ }
  showPoints(points);
  showMap();
}
