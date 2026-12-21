// Times the owner was not in the truck (the mileage log's `offTruck`: a rental car to a new truck). The recording of
// those times is not the truck's, so it is cut out of the day facts before the work model reads them: no truck miles,
// deadhead, driving hours, idle, engine hours or fuel come from it. Pure.
import type { DayFacts, FactHole } from './dayFacts';

export interface Span { fromTs: number; toTs: number }

/** Milliseconds of [fromTs, toTs) inside any of `spans` (they do not overlap one another). */
export function offMs(spans: readonly Span[], fromTs: number, toTs: number): number {
  let ms = 0;
  for (const s of spans) ms += Math.max(0, Math.min(s.toTs, toTs) - Math.max(s.fromTs, fromTs));
  return ms;
}

const inside = (spans: readonly Span[], a: number, b: number): boolean => {
  const mid = (a + b) / 2;
  return spans.some((s) => mid >= s.fromTs && mid < s.toTs);
};

/** The parts of a hole outside `spans`, its moved metres shared by time. */
function cutHole(h: FactHole, spans: readonly Span[]): FactHole[] {
  let parts: Span[] = [{ fromTs: h.fromTs, toTs: h.toTs }];
  for (const s of spans) {
    parts = parts.flatMap((p) => (s.toTs <= p.fromTs || s.fromTs >= p.toTs ? [p]
      : [{ fromTs: p.fromTs, toTs: s.fromTs }, { fromTs: s.toTs, toTs: p.toTs }].filter((x) => x.toTs > x.fromTs)));
  }
  const len = h.toTs - h.fromTs;
  return parts.map((p) => ({ ...p, movedM: len > 0 ? Math.round((h.movedM * (p.toTs - p.fromTs)) / len * 10) / 10 : 0 }));
}

/** The holes outside `spans` (a hole across a span is cut at its edges). */
export const cutHoles = (holes: readonly FactHole[], spans: readonly Span[]): FactHole[] => (spans.length ? holes.flatMap((h) => cutHole(h, spans)) : [...holes]);

/** The facts without what was recorded while not in the truck (samples, segments and stops centred in a span). */
export function withoutOffTruck(facts: readonly DayFacts[], spans: readonly Span[]): DayFacts[] {
  if (!spans.length) return [...facts];
  return facts.map((d) => {
    if (!spans.some((s) => d.samples.some((x) => x.t1 > s.fromTs && x.t0 < s.toTs) || d.stops.some((x) => x.endTs > s.fromTs && x.startTs < s.toTs)
      || d.segments.some((x) => x.endTs > s.fromTs && x.startTs < s.toTs) || d.holes.some((x) => x.toTs > s.fromTs && x.fromTs < s.toTs))) return d;
    return {
      ...d,
      samples: d.samples.filter((x) => !inside(spans, x.t0, x.t1)),
      segments: d.segments.filter((x) => !inside(spans, x.startTs, x.endTs)),
      stops: d.stops.filter((x) => !inside(spans, x.startTs, x.endTs)),
      holes: d.holes.flatMap((x) => cutHole(x, spans)),
    };
  });
}
