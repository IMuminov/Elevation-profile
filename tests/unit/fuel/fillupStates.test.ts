import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { usMap } from '../../../src/chart/usMap';
import { fillupState, shadeOf, stateInText, statesHeadline, stateSummary } from '../../../src/fuel/fillupStates';
import type { Fillup } from '../../../src/fuel/fillups';
import { parseStateShapes } from '../../../src/live/stateLines';

const shapes = parseStateShapes(JSON.parse(readFileSync('public/states/borders.json', 'utf8')))!;
const fill = (label: string | null, pricePerGal = 3.5, gallons = 100, p: Partial<Fillup> = {}): Fillup => ({
  id: `${label}${pricePerGal}${gallons}`, gallons, pricePerGal, totalUsd: pricePerGal * gallons, retailPerGal: null, receiptNo: null, odometer: null, when: '2026-03-10T08:00',
  whenIsNow: false, location: { lat: null, lng: null, label }, addedAt: '', ...p,
});

describe('the state of a fill-up', () => {
  it('reads it from the place text', () => {
    expect(stateInText('Joplin, MO')).toBe('MO');
    expect(stateInText('Joplin, Missouri')).toBe('MO');
    expect(stateInText('Truck stop #12, 1 Main St, Amarillo, TX 79101, USA')).toBe('TX');
    expect(stateInText('Nevada, MO')).toBe('MO');
    expect(stateInText('Tulsa OK')).toBe('OK');
    for (const none of ['68801', 'Nevada', 'Pilot', '', null]) expect(stateInText(none)).toBeNull();
  });
  it('coordinates win over the text; without the outlines, or outside them, the text is used', () => {
    const f = fill('Somewhere, OK', 3, 100, { location: { lat: 32.78, lng: -96.8, label: 'Somewhere, OK' } });
    expect(fillupState(f, shapes)).toBe('TX');
    expect(fillupState(f, null)).toBe('OK');
    expect(fillupState({ ...f, location: { lat: 51, lng: -114, label: 'Somewhere, OK' } }, shapes)).toBe('OK');
  });
});

describe('stateSummary', () => {
  it('groups by gallons, most first, unknown places last, prices weighted by gallons', () => {
    const s = stateSummary([fill('A, OK', 3, 100), fill('B, TX', 3, 100), fill('C, TX', 4, 300), fill('68801', 3, 900)], null, 0)!;
    expect(s.states.map((x) => x.code)).toEqual(['TX', 'OK', null]);
    expect(s.states[0]).toMatchObject({ count: 2, gallons: 400, price: 3.75 });
    expect(s.states.reduce((t, x) => t + x.share, 0)).toBeCloseTo(1);
    expect(s.avgPrice).toBeCloseTo((300 + 300 + 1200 + 2700) / 1400);
  });
  it('leaves out what is older than the window, and is null when nothing is left', () => {
    expect(stateSummary([fill('A, OK')], null, Date.parse('2026-06-01'))).toBeNull();
  });
  it('the headline names the top states and never says 100% when there are more', () => {
    const say = (...f: Fillup[]) => statesHeadline(stateSummary(f, null, 0)!, 3);
    expect(say(fill('A, TX'))).toBe('All of your diesel comes from Texas');
    expect(say(fill('A, TX', 3, 200), fill('B, OK'))).toBe('All of your diesel comes from Texas and Oklahoma');
    expect(say(fill('A, TX', 3, 9000), fill('B, OK', 3, 900), fill('C, MO', 3, 800), fill('D, OH', 3, 1))).toBe('99% of your diesel comes from Texas, Oklahoma and Missouri');
    expect(say(fill('68801'))).toBeNull();
  });
  it('shades run from the least to the state with the most', () => {
    expect([0.4, 0.3, 0.15, 0.01].map((x) => shadeOf(x, 0.4, 4))).toEqual([3, 2, 1, 0]);
  });
});

describe('usMap', () => {
  const m = usMap(shapes, 358);
  it('draws every state inside the frame, the right way up', () => {
    expect(m.states).toHaveLength(shapes.length);
    expect(m.states.every((s) => s.d.startsWith('M'))).toBe(true);
    const at = (c: string) => m.states.find((s) => s.code === c)!.label;
    expect(at('WA')[1]).toBeLessThan(at('CA')[1]);
    expect(at('CA')[0]).toBeLessThan(at('NC')[0]);
    for (const s of m.states) { expect(s.label[0]).toBeGreaterThan(0); expect(s.label[0]).toBeLessThan(358); expect(s.label[1]).toBeLessThan(m.height); }
  });
  it('no outlines: an empty map', () => expect(usMap([], 358)).toEqual({ width: 358, height: 0, states: [] }));
});
