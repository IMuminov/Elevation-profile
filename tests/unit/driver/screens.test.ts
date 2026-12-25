// The Driving habits screen behind the scenes: choices, erasing, what goes into the sums, and its sentences. Made-up data.
import { describe, expect, it, vi } from 'vitest';
import { assembleInput, type InputParts } from '../../../src/driver/appInput';
import { eraseHabitData, HABIT_KEYS, onHabitErase } from '../../../src/driver/erase';
import { learnFromTs, readPrefs, validDate, writePrefs } from '../../../src/driver/prefs';
import { computeDriving } from '../../../src/driver/view';
import { aheadTrips, bars, pastTrips, plainArrival, scoreText } from '../../../src/driver-page/lines';
import { createSession, type State } from '../../../src/driver-page/session';
import { wantedKey } from '../../../src/state/deviceBackup';
import { history } from './made';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as Storage;
};

const parts = (over: Partial<InputParts> = {}): InputParts => {
  const h = history(4);
  return {
    model: h.model, facts: [], offTruck: [], swaps: [], enrich: {}, truckStops: [], states: null, fillups: [], bands: h.bands, prefs: { on: true, learnFrom: null },
    cruiseSettingMps: 27, idleGalPerH: 0.7, units: 'imperial', route: null, now: h.now, ...over,
  };
};

describe('choices', () => {
  it('starts on, learning from everything, and keeps what is picked', () => {
    const s = memory();
    expect(readPrefs(s)).toEqual({ on: true, learnFrom: null });
    writePrefs(s, { on: false, learnFrom: '2026-03-04' });
    expect(readPrefs(s)).toEqual({ on: false, learnFrom: '2026-03-04' });
    s.setItem('ep:driver-prefs', '{"on":"no","learnFrom":"soon"}');
    expect(readPrefs(s)).toEqual({ on: true, learnFrom: null });
    expect([validDate('2026-13-45'), validDate(''), learnFromTs(null)]).toEqual([false, false, null]);
  });
});

describe('erasing', () => {
  it('removes everything about habits and tells whoever holds results', () => {
    const s = memory(), told = vi.fn();
    for (const k of [...HABIT_KEYS, 'ep:truck:v1']) s.setItem(k, '1');
    const off = onHabitErase(told);
    eraseHabitData(s);
    off();
    expect(HABIT_KEYS.map((k) => s.getItem(k))).toEqual([null, null, null]);
    expect(s.getItem('ep:truck:v1')).toBe('1');
    expect(told).toHaveBeenCalledOnce();
  });
  it('the settings file holds the typed numbers and choices, not what was worked out', () => {
    expect([wantedKey('ep:driver-bands'), wantedKey('ep:driver-prefs'), wantedKey('ep:launches:v1')]).toEqual([true, true, false]);
  });
});

describe('the input', () => {
  it('passes the choices on, and takes the planned route only for a load not finished', async () => {
    const p = parts({ prefs: { on: true, learnFrom: '2026-03-05' }, route: { loadId: 'L0', coords: [[-95, 39], [-94, 39]], profile: null } });
    expect(assembleInput(p).routes!.size).toBe(0);
    expect(assembleInput(p).learnFromTs).toBe(learnFromTs('2026-03-05'));
    const view = await computeDriving({ ...assembleInput(p), yieldFn: async () => {} });
    expect(view.skipped.map((x) => x.reason)).toContain('Before the “Learn from” date');
    const open = { ...p.model.trips[0]!, status: 'booked' as const };
    const q = parts({ model: { ...p.model, trips: [open] }, route: p.route });
    expect(assembleInput(q).routes!.get('L0')!.openM).toBeGreaterThan(80_000);
  });
});

describe('the sentences', () => {
  it('says how far off and which way', () => {
    expect(scoreText({ offByS: 2100, leansS: 600 })).toBe('Usually off by 35 min. It tends to guess 10 min too late.');
    expect(scoreText({ offByS: 3600, leansS: -1200 })).toBe('Usually off by 1 h. It tends to guess 20 min too early.');
    expect(scoreText({ offByS: null, leansS: null })).toBe('Not enough loads yet.');
  });
  it('orders loads, draws only bars above nothing, and works out the plain arrival', () => {
    const t = history(3).model.trips;
    expect(pastTrips(t).map((x) => x.id)).toEqual(['L2', 'L1', 'L0']);
    expect(aheadTrips(t)).toEqual([]);
    const f = { id: 'x', label: 'X', text: '', value: 1, unit: 's' as const, count: 3, of: 'days' as const, learned: true, series: [{ label: 'a', value: 0 }, { label: 'b', value: 3600 }, { label: 'c', value: 1800 }] };
    expect(bars(f, 'imperial')).toEqual([{ label: 'b', text: '1 h', share: 1 }, { label: 'c', text: '30 min', share: 0.5 }]);
    const prediction = { road: { plainS: 3600 }, shipper: { leaveTs: 0 } } as never;
    expect(plainArrival({ ...t[0]!, status: 'loaded' }, prediction, 1000)).toEqual({ driveS: 3600, arriveTs: 3_601_000 });
  });
});

describe('one visit', () => {
  it('works it out, and drops an answer that comes after the screen was left', async () => {
    const seen: State['phase'][] = [];
    const run = vi.fn(async () => ({}) as never);
    const s = createSession({ gather: async () => parts(), run, changed: () => seen.push(s.state().phase) });
    s.refresh();
    await vi.waitFor(() => expect(s.state().phase).toBe('ready'));
    s.refresh();
    s.close();
    await new Promise((r) => setTimeout(r, 10));
    expect(s.state().phase).toBe('loading');
    expect(run).toHaveBeenCalledOnce();
    const bad = createSession({ gather: () => Promise.reject(new Error('no')), run, changed: () => {} });
    bad.refresh();
    await vi.waitFor(() => expect(bad.state().phase).toBe('error'));
  });
});
