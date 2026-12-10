// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { detailLine, fillupTotals, mapsUrl, parseFillups, placeText, usd, whenLabel, wallClock } from '../../../src/fuel/fillups';
import { renderFillups } from '../../../src/fuel/fillupsView';

const rec = (over: Record<string, unknown> = {}) => ({
  id: 'F1', gallons: 112.4, pricePerGal: 3.459, totalUsd: 388.79, odometer: 812345, when: '2026-12-08T15:45', whenIsNow: false,
  location: { lat: 40.92, lng: -98.34, label: 'Grand Island, NE', source: 'place' }, addedAt: '2026-12-10T12:00:00.000Z', ...over,
});
const NOW = new Date(2026, 11, 10, 12, 0);

describe('parseFillups', () => {
  it('keeps valid records, newest first, and drops everything else', () => {
    const list = parseFillups([
      rec({ id: 'old', when: '2026-12-01' }), rec({ id: 'new', when: '2026-12-09T08:00' }), rec({ id: 'mid', when: '2026-12-05T10:00' }),
      null, 'x', [], { id: 'bad' }, rec({ id: 'zero', gallons: 0 }), rec({ id: 'nan', pricePerGal: 'free' }), rec({ id: '', when: '2026-12-01' }),
    ]);
    expect(list.map((f) => f.id)).toEqual(['new', 'mid', 'old']);
  });
  it('is empty for anything that is not a list (an older bot)', () => {
    expect(parseFillups(undefined)).toEqual([]);
    expect(parseFillups({ a: 1 })).toEqual([]);
  });
  it('fills in a missing total and treats a place without coordinates as text', () => {
    const [f] = parseFillups([rec({ totalUsd: undefined, odometer: null, location: { lat: null, lng: null, label: '68801' } })]);
    expect(f!.totalUsd).toBe(388.79);
    expect(f!.odometer).toBeNull();
    expect(f!.location).toEqual({ lat: null, lng: null, label: '68801' });
  });
  it('ignores half a coordinate pair', () => {
    expect(parseFillups([rec({ location: { lat: 40.9, lng: 'x', label: null } })])[0]!.location).toEqual({ lat: null, lng: null, label: null });
  });
  it('puts a later entry first when two share a time', () => {
    const l = parseFillups([rec({ id: 'a', addedAt: '2026-12-10T10:00:00Z' }), rec({ id: 'b', addedAt: '2026-12-10T11:00:00Z' })]);
    expect(l.map((f) => f.id)).toEqual(['b', 'a']);
  });
});

describe('text', () => {
  it('shows a typed date as typed, with the year only for another year', () => {
    expect(whenLabel({ when: '2026-12-08T15:45', whenIsNow: false }, NOW)).toBe('Dec 8 · 3:45 PM');
    expect(whenLabel({ when: '2026-12-08T00:05', whenIsNow: false }, NOW)).toBe('Dec 8 · 12:05 AM');
    expect(whenLabel({ when: '2026-12-08', whenIsNow: false }, NOW)).toBe('Dec 8');
    expect(whenLabel({ when: '2025-01-05T08:30', whenIsNow: false }, NOW)).toBe('Jan 5, 2025 · 8:30 AM');
    expect(whenLabel({ when: 'garbage', whenIsNow: false }, NOW)).toBe('Date unknown');
  });
  it('shows a Now fill-up on this device\'s clock', () => {
    const iso = new Date(2026, 11, 9, 20, 15).toISOString();
    expect(wallClock({ when: iso, whenIsNow: true })).toBe('2026-12-09T20:15');
    expect(whenLabel({ when: iso, whenIsNow: true }, NOW)).toBe('Dec 9 · 8:15 PM');
  });
  it('places, map links, details and money', () => {
    const [f] = parseFillups([rec()]);
    expect(placeText(f!.location)).toBe('Grand Island, NE');
    expect(placeText({ lat: 40.92, lng: -98.34, label: null })).toBe('40.9200, -98.3400');
    expect(placeText({ lat: null, lng: null, label: null })).toBe('Location not set');
    expect(mapsUrl(f!.location)).toBe('https://www.google.com/maps/search/?api=1&query=40.92,-98.34');
    expect(mapsUrl({ lat: null, lng: null, label: 'x' })).toBeNull();
    expect(detailLine(f!)).toBe('112.4 gal × $3.459 · 812,345 mi');
    expect(detailLine({ ...f!, odometer: null })).toBe('112.4 gal × $3.459');
    expect(usd(1234.5)).toBe('$1,234.50');
  });
  it('totals', () => {
    const list = parseFillups([rec(), rec({ id: 'F2', gallons: 100, pricePerGal: 4, totalUsd: 400 })]);
    const t = fillupTotals(list);
    expect([t.count, t.gallons, t.spendUsd]).toEqual([2, 212.4, 788.79]);
    expect(t.avgPrice).toBeCloseTo(788.79 / 212.4, 6);
    expect(fillupTotals([]).avgPrice).toBeNull();
  });
});

describe('renderFillups', () => {
  const base = { now: NOW, openLoads: () => undefined };
  it('lists the fill-ups with a summary and a Maps link', () => {
    const el = renderFillups({ ...base, loggedIn: true, fillups: parseFillups([rec(), rec({ id: 'F2', when: '2026-12-02', location: { lat: null, lng: null, label: null } })]) });
    expect(el.querySelector('.fin-hint')?.textContent).toBe('2 fill-ups · 225 gal · $777.58 · avg $3.459/gal');
    const rows = el.querySelectorAll('article');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Dec 8 · 3:45 PM');
    expect(rows[0]!.textContent).toContain('$388.79');
    const link = rows[0]!.querySelector('a')!;
    expect(link.getAttribute('href')).toContain('query=40.92,-98.34');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(rows[1]!.querySelector('a')).toBeNull();
    expect(rows[1]!.textContent).toContain('Location not set');
  });
  it('says what to do when there is nothing to show', () => {
    expect(renderFillups({ ...base, loggedIn: true, fillups: [] }).textContent).toContain('Tap ⛽ Fill up in your bot');
    const out = renderFillups({ ...base, loggedIn: false, fillups: [] });
    expect(out.textContent).toContain('Log in on the Loads page');
    expect(out.querySelector('button')).not.toBeNull();
  });
});
