// Stops from several recorded days in one list (pure). A stop that crosses midnight is cut in two by the day split;
// the halves are joined again so arrival, departure and detention are right.
import { TRIP } from '../config';
import { haversine } from '../util/geo';
import type { EngineSpan, Stop } from './types';

const mergeSpans = (spans: EngineSpan[]): EngineSpan[] => {
  const out: EngineSpan[] = [];
  for (const s of [...spans].sort((a, b) => a.startTs - b.startTs)) {
    const last = out[out.length - 1];
    if (last && last.state === s.state && s.startTs <= last.endTs) last.endTs = Math.max(last.endTs, s.endTs);
    else out.push({ ...s });
  }
  return out;
};

export function joinStops(stops: readonly Stop[]): Stop[] {
  const out: Stop[] = [];
  for (const s of [...stops].sort((a, b) => a.startTs - b.startTs)) {
    const last = out[out.length - 1];
    if (last && s.startTs - last.endTs <= TRIP.link.joinGapS * 1000
      && haversine([last.lng, last.lat], [s.lng, s.lat]) <= TRIP.stopRadiusM) {
      const a = last.endTs - last.startTs + 1, b = s.endTs - s.startTs + 1;
      const onS = last.onS + s.onS, offS = last.offS + s.offS, unknownS = last.unknownS + s.unknownS;
      const total = onS + offS + unknownS;
      const gapS = Math.max(0, (s.startTs - last.endTs) / 1000);
      out[out.length - 1] = {
        ...last,
        lng: (last.lng * a + s.lng * b) / (a + b), lat: (last.lat * a + s.lat * b) / (a + b),
        endTs: Math.max(last.endTs, s.endTs),
        engineSpans: mergeSpans([...last.engineSpans, ...s.engineSpans]),
        onS, offS, unknownS: unknownS + gapS,
        engine: onS * 2 > total + gapS ? 'on' : offS * 2 > total + gapS ? 'off' : 'unknown',
        kind: last.kind === 'unknown' || last.kind === 'traffic' ? s.kind : last.kind,
      };
    } else out.push({ ...s });
  }
  return out;
}
