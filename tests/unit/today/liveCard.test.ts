import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { liveCardModel, pickCardLoad } from '../../../src/today/liveCard';

const stop = (city: string, when: string) => ({ when, address: `${city}, TX`, zip: null, city, state: 'TX' });
const load = (id: string, from: string, to: string): Load => ({
  id, loadNo: id, broker: null, pickup: stop('Dallas', from), delivery: stop('Atlanta', to), miles: { deadhead: null, loaded: 780, total: 780 },
  rate: 2600, weight: null, equipment: null, commodity: null,
});
const NOW = Date.parse('2026-12-11T18:00:00Z');

describe('liveCardModel', () => {
  const live = load('live', '12-11-2026 08:00', '12-12-2026 18:00');
  const later = load('later', '12-14-2026 08:00', '12-15-2026 18:00');
  it('picks the live load over a later one', () => expect(pickCardLoad([later, live], NOW)?.state).toBe('live'));
  it('picks the nearest upcoming pickup when none is live', () => {
    const p = pickCardLoad([later], NOW);
    expect(p?.state).toBe('next');
    expect(p?.load.id).toBe('later');
  });
  it('is null with nothing live or upcoming', () => expect(liveCardModel([], NOW, null)).toBeNull());
  it('shows progress while the tracker follows the route, clamped to the route', () => {
    const m = liveCardModel([live], NOW, { alongM: 1609.344 * 100, totalM: 1609.344 * 400 })!;
    expect(m.fraction).toBeCloseTo(0.25);
    expect(m.line).toBe('100 of 400 mi · 300 mi to go');
    expect(liveCardModel([live], NOW, { alongM: 9e9, totalM: 1000 })!.fraction).toBe(1);
  });
  it('tells the progress in the load\'s miles (as Money does) when it has them', () => {
    // a 724-mile route for a 780-mile load, a quarter done
    const m = liveCardModel([live], NOW, { alongM: 1609.344 * 181, totalM: 1609.344 * 724 }, (l) => l.miles.loaded)!;
    expect(m.fraction).toBeCloseTo(0.25);
    expect(m.line).toBe('195 of 780 mi · 585 mi to go');
    expect(liveCardModel([live], NOW, { alongM: 1609.344 * 1810, totalM: 1609.344 * 7240 }, () => 7800)!.line).toBe('1,950 of 7,800 mi · 5,850 mi to go');
  });
  it('falls back to the times with no meter when not tracking', () => {
    const m = liveCardModel([live], NOW, null)!;
    expect(m.fraction).toBeNull();
    expect(m.line).toContain('→');
  });
});
