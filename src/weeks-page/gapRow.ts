// A gap piece as a thin row between two trip cards (docs/WEEKS_TRIPS_PLAN.md §6.2 section 4): "Between loads · 96
// empty mi · 18 h 30 min · ≈ $58 fuel". It opens the gap's screen: its stops, hours and fuel (Part 8). `gapText` is
// pure.
import type { Gap, GapPiece, Trip } from '../work/types';
import { gapZones } from '../work/zones';
import { approx, dayTime, galText, hoursText, numMiles, SRC_WORD, usdOr, WORDS } from './words';

export interface GapText { title: string; line: string; details: { label: string; value: string }[] }

export function gapText(p: GapPiece, gap: Gap | null, now: number, trips: readonly Trip[] = []): GapText {
  const zone = gapZones(gap, trips);
  const open = gap?.endTs === null && p.endTs >= now - 1;
  const hours = (Math.min(p.endTs, now) - p.startTs) / 3_600_000;
  const f = p.fuel;
  const fuelEst = f.gal !== null && f.measuredShare < 1;
  const fuel = f.usd === null ? null : `${usdOr(f.usd, fuelEst)} fuel`;
  const title = open ? `${WORDS.betweenSince} ${dayTime(p.startTs, zone.from)}` : WORDS.between;
  const line = [p.emptyMiles ? `${numMiles(p.emptyMiles)} empty` : 'empty miles —', hoursText(Math.max(0, hours)), fuel].filter(Boolean).join(' · ');
  const t = p.time;
  const recorded = t.movingS !== null;
  return {
    title, line,
    details: [
      { label: 'From', value: dayTime(p.startTs, zone.from) },
      { label: 'To', value: open ? 'now' : dayTime(p.endTs, zone.to) },
      { label: 'Empty miles', value: p.emptyMiles ? `${numMiles(p.emptyMiles)} · ${SRC_WORD[p.emptyMiles.src]}` : '— no miles from the load, the statement or the Trip Logger' },
      { label: 'Driving · idle · engine off', value: recorded ? `${hoursText((t.movingS ?? 0) / 3600)} · ${hoursText((t.idleS ?? 0) / 3600)} · ${hoursText((t.offS ?? 0) / 3600)}` : `— ${WORDS.noRecording}` },
      { label: 'Stops', value: gap?.stops.length ? `${gap.stops.length}` : recorded ? 'none' : `— ${WORDS.noRecording}` },
      { label: 'Fuel', value: f.gal === null ? '— not known yet' : `${approx(fuelEst)}${galText(f.gal)} · ${usdOr(f.usd, fuelEst)}${f.pendingGal > 0 ? ' · final at the next full fill-up' : ''}` },
      { label: 'Idle', value: f.idleS === null ? '—' : `${hoursText(f.idleS / 3600)} · ${f.idleGal === null ? '—' : galText(f.idleGal)} · ${usdOr(f.idleUsd, true)}` },
    ],
  };
}
