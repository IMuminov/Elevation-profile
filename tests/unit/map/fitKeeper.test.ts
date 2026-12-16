import { describe, expect, it } from 'vitest';
import { createFitKeeper, type Box } from '../../../src/map/fitKeeper';

const pad = (top = 0, bottom = 0, left = 0, right = 0) => ({ top, bottom, left, right });
const phone: Box = { width: 412, height: 860, padding: pad(300) }; // the planner card open, no sheet yet
const sheetOpen: Box = { ...phone, padding: pad(128, 245) }; // the card folded, the route's sheet open

describe('keeping a fitted route on screen', () => {
  it('fits again when the sheet opens and its padding jump cancels the fit (the phone bug)', () => {
    const k = createFitKeeper();
    k.fitted(phone);
    k.moveStart(false, true); // the fit's own animation starts
    // setPadding is a jumpTo: it cancels the fit (whose moveend comes first), then moves with no gesture
    expect(k.moveEnd(phone)).toBe(false);
    k.moveStart(false, false);
    expect(k.moveEnd(sheetOpen)).toBe(true);
    // the refit runs to its end in the new box: nothing more to do
    k.fitted(sheetOpen);
    k.moveStart(false, true);
    expect(k.moveEnd(sheetOpen)).toBe(false);
    expect(k.active).toBe(true);
  });

  it('fits again whichever comes first, the cancelled fit\'s end or the jump\'s start', () => {
    const k = createFitKeeper();
    k.fitted(phone);
    k.moveStart(false, true);
    k.moveStart(false, false); // the jump starts before the cancelled fit reports its end
    expect(k.moveEnd(sheetOpen)).toBe(true); // the cancelled fit's end, seen with the new padding
    expect(k.moveEnd(sheetOpen)).toBe(false); // the jump's own end: already handled
    expect(k.active).toBe(true);
  });

  it('fits again when the map is resized (the chart opens beside it), not when the size is unchanged', () => {
    const k = createFitKeeper();
    const wide: Box = { width: 1440, height: 806, padding: pad() };
    k.fitted(wide);
    k.moveStart(false, true);
    expect(k.moveEnd(wide)).toBe(false);
    // MapLibre's resize starts a move, reports the resize, then ends the move
    k.moveStart(false, false);
    expect(k.resized({ ...wide, width: 960 })).toBe(true);
    expect(k.moveEnd({ ...wide, width: 960 })).toBe(false);
    // a resize to the same size takes nothing away
    k.moveStart(false, false);
    expect(k.resized({ ...wide, width: 960 })).toBe(false);
    expect(k.moveEnd({ ...wide, width: 960 })).toBe(false);
    expect(k.active).toBe(true);
  });

  it('leaves the camera alone once the user has moved the map', () => {
    const k = createFitKeeper();
    k.fitted(sheetOpen);
    k.moveStart(false, true);
    k.moveEnd(sheetOpen);
    k.moveStart(true, false); // a drag or a zoom button
    expect(k.moveEnd(sheetOpen)).toBe(false);
    expect(k.active).toBe(false);
    k.moveStart(false, false);
    expect(k.moveEnd({ ...sheetOpen, padding: pad(128, 400) })).toBe(false); // the sheet dragged up
    expect(k.resized({ ...sheetOpen, width: 300 })).toBe(false);
  });

  it('leaves the camera alone once other code has moved it (a jump from the chart, the recorded track)', () => {
    const k = createFitKeeper();
    k.fitted(sheetOpen);
    k.moveStart(false, true);
    k.moveEnd(sheetOpen);
    k.moveStart(false, false); // flyTo from the chart: no gesture, same box
    expect(k.moveEnd(sheetOpen)).toBe(false);
    expect(k.active).toBe(false);
    k.moveStart(false, false);
    expect(k.moveEnd({ ...sheetOpen, padding: pad(128, 400) })).toBe(false);
  });

  it('does nothing before a route has been fitted, and a new fit starts over', () => {
    const k = createFitKeeper();
    expect(k.active).toBe(false);
    k.moveStart(false, false);
    expect(k.moveEnd(sheetOpen)).toBe(false);
    expect(k.resized({ ...sheetOpen, height: 500 })).toBe(false);
    k.moveStart(true, false);
    k.moveEnd(sheetOpen);
    k.fitted(sheetOpen); // a new route
    expect(k.active).toBe(true);
    k.moveStart(false, false);
    expect(k.moveEnd({ ...sheetOpen, padding: pad(128, 300) })).toBe(true);
  });
});
