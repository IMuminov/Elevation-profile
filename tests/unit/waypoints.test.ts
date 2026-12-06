import { describe, expect, it } from 'vitest';
import { createStore, defaultState } from '../../src/state/store';
import {
  MAX_VIA,
  addViaSlot,
  commitSlots,
  deriveWaypoints,
  makeWaypoint,
  removeViaSlot,
  setSlot,
  swapSlots,
} from '../../src/state/waypoints';

const a = makeWaypoint([-74, 40], 'A');
const b = makeWaypoint([-87, 43], 'B');
const v = makeWaypoint([-80, 41], 'V');

describe('waypoints', () => {
  it('derives only when start and end are set, skipping empty vias', () => {
    expect(deriveWaypoints({ start: a, via: [], end: null })).toEqual([]);
    expect(deriveWaypoints({ start: a, via: [null, v], end: b })).toEqual([a, v, b]);
  });
  it('swaps and reverses vias', () => {
    const v2 = makeWaypoint([-82, 42], 'V2');
    expect(swapSlots({ start: a, via: [v, v2], end: b })).toEqual({ start: b, via: [v2, v], end: a });
  });
  it('setSlot / via management', () => {
    const s = createStore(defaultState());
    setSlot(s, 'start', 0, a);
    setSlot(s, 'end', 0, b);
    expect(s.get().waypoints).toEqual([a, b]);
    for (let i = 0; i < MAX_VIA + 2; i++) addViaSlot(s);
    expect(s.get().slots.via.length).toBe(MAX_VIA);
    setSlot(s, 'via', 1, v);
    expect(s.get().waypoints).toEqual([a, v, b]);
    removeViaSlot(s, 1);
    expect(s.get().waypoints).toEqual([a, b]);
  });
  it('does not replace waypoints when only a label changes', () => {
    const s = createStore(defaultState());
    commitSlots(s, { start: a, via: [], end: b });
    const before = s.get().waypoints;
    commitSlots(s, { start: { ...a, label: 'renamed' }, via: [], end: b });
    expect(s.get().waypoints).toBe(before);
    expect(s.get().slots.start?.label).toBe('renamed');
  });
});
