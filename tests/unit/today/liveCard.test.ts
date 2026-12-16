// The live card read off the work model (Part 12): the trip under way, between loads with the next booked load, or the
// next load. Made-up loads; Eastern time.
import { describe, expect, it } from 'vitest';
import { betweenLine, liveCardModel, nextBooked, progress } from '../../../src/today/liveCard';
import { buildWork } from '../../../src/work/model';
import { load, stop, Z } from '../work/helpers';

const DONE = load('done', '12-09-2026 08:00', '12-10-2026 09:00-10:00', { deliveredAt: '2026-12-10T15:40:00.000Z' });
const LIVE = load('live', '12-11-2026 08:00', '12-12-2026 18:00', { miles: { deadhead: 10, loaded: 780, total: 790 } });
const LATER = load('later', '12-14-2026 08:00', '12-15-2026 18:00');
const model = (loads = [DONE, LIVE, LATER], now = Z('2026-12-11T18:00:00Z'), stops = [stop('delivery', '2026-12-10T14:00:00Z', '2026-12-10T15:40:00Z', 'done')]) =>
  buildWork({ loads, fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops, now });

describe('liveCardModel', () => {
  it('the trip under way: its phase and how long it has run', () => {
    const m = liveCardModel(model(), Z('2026-12-11T18:00:00Z'), null)!;
    expect(m.state).toBe('live');
    expect(m.load?.id).toBe('live');
    expect(m.fraction).toBeNull();
    expect(m.line).toBe('Loaded · 5 h'); // 08:00 Eastern = 13:00Z; no recording: no miles so far
    expect(m.sub).toContain('→');
  });

  it('progress while the tracker follows the route, told in the trip\'s loaded miles, clamped to the route', () => {
    const w = model();
    // a 724-mile route for a 780-mile load, a quarter done
    const m = liveCardModel(w, Z('2026-12-11T18:00:00Z'), { alongM: 1609.344 * 181, totalM: 1609.344 * 724 })!;
    expect(m.fraction).toBeCloseTo(0.25);
    expect(m.line).toBe('195 of 780 mi · 585 mi to go');
    expect(liveCardModel(w, Z('2026-12-11T18:00:00Z'), { alongM: 9e9, totalM: 1000 })!.fraction).toBe(1);
    expect(progress({ alongM: 1609.344 * 100, totalM: 1609.344 * 400 }, null)!.line).toBe('100 of 400 mi · 300 mi to go');
    expect(progress({ alongM: 1, totalM: 0 }, 780)).toBeNull();
  });

  it('between loads: since when, the miles and hours so far, and the next booked load under it', () => {
    const now = Z('2026-12-10T21:00:00Z'); // done: Delivered at 15:40Z = 10:40 AM Eastern (the recorded stop changes nothing)
    const w = model([DONE, LATER], now);
    const m = liveCardModel(w, now, null)!;
    expect(m.state).toBe('between');
    expect(m.title).toBe('Between loads');
    expect(m.line).toMatch(/^Between loads since Thu 10:40 AM( · .* mi)? · 5 h 20 min$/);
    expect(m.sub).toContain('Next: ');
    expect(m.load?.id).toBe('later');
    expect(betweenLine(w.openGap!, now)).toBe(m.line);
  });

  it('between loads with nothing booked: no buttons, says so', () => {
    const now = Z('2026-12-10T21:00:00Z');
    const m = liveCardModel(model([DONE], now), now, null)!;
    expect(m.state).toBe('between');
    expect(m.load).toBeNull();
    expect(m.sub).toBe('No load booked yet.');
  });

  it('before any trip: the next booked load; nothing at all: null', () => {
    const now = Z('2026-12-01T12:00:00Z');
    const w = model([LATER], now, []);
    expect(nextBooked(w.trips, now)?.id).toBe('later');
    expect(liveCardModel(w, now, null)).toMatchObject({ state: 'next', title: expect.stringContaining('Springfield') });
    expect(liveCardModel(model([], now, []), now, null)).toBeNull();
  });
});
