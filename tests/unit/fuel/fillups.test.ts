// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { detailLine, fillupTotals, mapsUrl, parseFillups, placeText, receiptLine, savingsUsd, usd, whenLabel, wallClock } from '../../../src/fuel/fillups';
import { FillupStore } from '../../../src/fuel/fillupStore';
import { renderFillups } from '../../../src/fuel/fillupsView';
import { setLocalTimes } from '../../../src/util/placeTime';

const rec = (over: Record<string, unknown> = {}) => ({
  id: 'F1', gallons: 112.4, pricePerGal: 3.459, totalUsd: 388.79, odometer: 1045, when: '2026-12-08T15:45', whenIsNow: false,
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
  it('keeps a Now fill-up\'s day on this device\'s clock, and shows it on Eastern time', () => {
    const iso = new Date(2026, 11, 9, 20, 15).toISOString();
    const eastern = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(', ', ' · ');
    expect(wallClock({ when: iso, whenIsNow: true })).toBe('2026-12-09T20:15');
    expect(whenLabel({ when: iso, whenIsNow: true }, NOW)).toBe(eastern);
  });
  it('places, map links, details and money', () => {
    const [f] = parseFillups([rec()]);
    expect(placeText(f!.location)).toBe('Grand Island, NE');
    expect(placeText({ lat: 40.92, lng: -98.34, label: null })).toBe('40.9200, -98.3400');
    expect(placeText({ lat: null, lng: null, label: null })).toBe('Location not set');
    expect(mapsUrl(f!.location)).toBe('https://www.google.com/maps/search/?api=1&query=40.92,-98.34');
    expect(mapsUrl({ lat: null, lng: null, label: 'x' })).toBeNull();
    expect(detailLine(f!)).toBe('112.4 gal × $3.46 · 1,045 mi since last fill-up');
    expect(detailLine({ ...f!, odometer: null })).toBe('112.4 gal × $3.46');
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
  const base = { now: NOW, openLoads: () => undefined, syncedAt: '2026-12-10T15:05:00.000Z', botReached: true as boolean | null };
  it('shows this week: the spend as the hero, the figures, and one row per fill-up', () => {
    setLocalTimes(false); // the times below are Eastern
    const el = renderFillups({ ...base, loggedIn: true, fillups: parseFillups([rec(), rec({ id: 'F2', when: '2026-12-02', location: { lat: null, lng: null, label: null } })]) });
    expect(el.querySelector('.ns-stepper-label')?.textContent).toContain('This week');
    expect(el.querySelector('.ns-hero-value')?.textContent).toBe('$389');
    expect(el.querySelector('.ns-hero-sub')?.textContent).toBe('1 fill-up · 112 gal');
    expect([...el.querySelectorAll('.ns-fig')].map((f) => f.textContent)).toEqual(['Avg price$3.46', 'Fill-ups1']);
    const rows = el.querySelectorAll('.ns-row-btn');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain('Grand Island, NE');
    expect(rows[0]!.textContent).toContain('Dec 8 · 4:45 PM');
  });
  it('steps to an older week, and an empty week says so', () => {
    const fillups = parseFillups([rec(), rec({ id: 'F2', when: '2026-11-24', location: { lat: null, lng: null, label: null } })]);
    const empty = renderFillups({ ...base, loggedIn: true, fillups, weekKey: '2026-11-30' });
    expect(empty.querySelector('.ns-stepper-label')?.textContent).toContain('Last week');
    expect(empty.querySelector('.ns-hero-sub')?.textContent).toBe('No fill-ups this week');
    const older = renderFillups({ ...base, loggedIn: true, fillups, weekKey: '2026-11-23' });
    expect(older.querySelector('.ns-row-btn')?.textContent).toContain('Location not set');
  });
  it('says what to do when there is nothing to show', () => {
    expect(renderFillups({ ...base, loggedIn: true, fillups: [] }).textContent).toContain('Tap ⛽ Fill up in your bot');
    const out = renderFillups({ ...base, loggedIn: false, fillups: [] });
    expect(out.textContent).toContain('Log in on the Weeks page');
    expect(out.querySelector('button')).not.toBeNull();
  });
});

describe('renderFillups: what is said about the saved copy', () => {
  const list = parseFillups([rec()]);
  const base = { now: NOW, openLoads: () => undefined, fillups: list, syncedAt: '2026-12-10T15:05:00.000Z' };
  it('says when the bot was last read', () => {
    const t = renderFillups({ ...base, loggedIn: true, botReached: true }).textContent!;
    expect(t).toContain('Saved on this device · last synced Dec 10');
    expect(t).not.toContain('could not be reached');
  });
  it('shows the saved fill-ups and says so when the bot cannot be reached', () => {
    const el = renderFillups({ ...base, loggedIn: true, botReached: false });
    expect(el.querySelectorAll('.ns-row-btn')).toHaveLength(1);
    expect(el.querySelector('.fp-offline')?.textContent).toContain('The bot could not be reached: these are the fill-ups saved on this device');
  });
  it('logged out: still shows the saved ones, without claiming the bot is down', () => {
    const el = renderFillups({ ...base, loggedIn: false, botReached: false });
    expect(el.querySelectorAll('.ns-row-btn')).toHaveLength(1);
    expect(el.textContent).toContain('Log in on the Weeks page to check for new ones');
    expect(el.querySelector('.fp-offline')).toBeNull();
  });
  it('nothing saved and the bot down', () => {
    expect(renderFillups({ ...base, fillups: [], loggedIn: true, botReached: false }).textContent).toContain('no fill-ups are saved on this device yet');
  });
});

describe('FillupStore', () => {
  const mem = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  const T1 = '2026-12-10T15:00:00.000Z';
  const T2 = '2026-12-10T16:00:00.000Z';

  it('keeps what the bot gave, across a reload', () => {
    const kv = mem();
    const a = new FillupStore(kv);
    expect(a.all()).toEqual([]);
    expect(a.syncedAt()).toBeNull();
    a.merge(parseFillups([rec(), rec({ id: 'F2', when: '2026-12-02' })]), T1);
    const b = new FillupStore(kv); // the next visit, bot unreachable
    expect(b.all().map((f) => f.id)).toEqual(['F1', 'F2']);
    expect(b.syncedAt()).toBe(T1);
  });
  it('never drops a fill-up the bot no longer has; the bot wins for the same id', () => {
    const s = new FillupStore(mem());
    s.merge(parseFillups([rec({ id: 'A', when: '2026-12-01' }), rec({ id: 'B', when: '2026-12-02', gallons: 50 })]), T1);
    s.merge(parseFillups([rec({ id: 'B', when: '2026-12-02', gallons: 60 }), rec({ id: 'C', when: '2026-12-03' })]), T2);
    expect(s.all().map((f) => f.id)).toEqual(['C', 'B', 'A']);
    expect(s.all().find((f) => f.id === 'B')!.gallons).toBe(60);
    expect(s.syncedAt()).toBe(T2);
    s.merge([], T2); // an empty answer deletes nothing
    expect(s.all()).toHaveLength(3);
  });
  it('drops the fill-ups the bot lists as deleted (on another device or in the chat), and never brings them back', () => {
    const kv = mem();
    const s = new FillupStore(kv);
    s.merge(parseFillups([rec({ id: 'A', when: '2026-12-01' }), rec({ id: 'B', when: '2026-12-02' })]), T1);
    s.merge(parseFillups([rec({ id: 'A', when: '2026-12-01' })]), T2, new Set(['B']));
    expect(s.all().map((f) => f.id)).toEqual(['A']);
    expect(new FillupStore(kv).all().map((f) => f.id)).toEqual(['A']); // saved on the device too
    s.merge(parseFillups([rec({ id: 'B', when: '2026-12-02' })]), T2, new Set(['B'])); // a stale copy listed as deleted
    expect(s.all().map((f) => f.id)).toEqual(['A']);
  });
  it('notifies subscribers, and survives unreadable or hostile storage', () => {
    const kv = mem();
    const s = new FillupStore(kv);
    let n = 0;
    const off = s.subscribe(() => n++);
    s.merge(parseFillups([rec()]), T1);
    off();
    s.merge(parseFillups([rec()]), T2);
    expect(n).toBe(1);
    for (const bad of ['not json', '[]', '{"items":"x"}', '{"items":[{"id":1}],"syncedAt":5}', 'null']) {
      const t = new FillupStore({ getItem: () => bad, setItem: () => undefined });
      expect(t.all()).toEqual([]);
      expect(t.syncedAt()).toBeNull();
    }
    const full = new FillupStore({ getItem: () => null, setItem: () => { throw new Error('quota'); } });
    expect(() => full.merge(parseFillups([rec()]), T1)).not.toThrow();
    expect(full.all()).toHaveLength(1); // kept in memory for this visit
  });
});

describe('receipts: pump price, receipt number, savings', () => {
  const receipt = (over: Record<string, unknown> = {}) => rec({ id: 'R5550001', gallons: 120, pricePerGal: 4.1, totalUsd: 492, retailPerGal: 5.05, receiptNo: '5550001', when: '2026-12-03', odometer: null, ...over });
  it('reads the optional fields and ignores bad ones', () => {
    const [a] = parseFillups([receipt()]);
    expect([a!.retailPerGal, a!.receiptNo]).toEqual([5.05, '5550001']);
    const [b] = parseFillups([rec()]);
    expect([b!.retailPerGal, b!.receiptNo]).toEqual([null, null]);
    expect(parseFillups([receipt({ retailPerGal: 'x', receiptNo: 5 })])[0]).toMatchObject({ retailPerGal: null, receiptNo: null });
    expect(parseFillups([receipt({ retailPerGal: -1 })])[0]!.retailPerGal).toBeNull();
  });
  it('works out the savings to the cent', () => {
    const list = parseFillups([receipt(), receipt({ id: 'R5550002', gallons: 130, pricePerGal: 3.9, retailPerGal: 5, receiptNo: '5550002', when: '2026-12-08' })]);
    const a = list.find((f) => f.id === 'R5550001')!;
    const b = list.find((f) => f.id === 'R5550002')!;
    expect(list[0]).toBe(b); // newest first
    expect(savingsUsd(a)).toBe(114);
    expect(savingsUsd(b)).toBe(143);
    expect(savingsUsd({ gallons: 100, pricePerGal: 4, retailPerGal: null })).toBeNull();
    expect(savingsUsd({ gallons: 100, pricePerGal: 4, retailPerGal: 4 })).toBeNull();
    expect(fillupTotals([a, b]).savedUsd).toBe(257);
    expect(receiptLine(a)).toBe('Pump $5.05/gal · saved $114.00 · receipt #5550001');
    expect(receiptLine(parseFillups([rec()])[0]!)).toBe('');
    expect(receiptLine(parseFillups([rec({ receiptNo: '9' })])[0]!)).toBe('receipt #9');
  });
  it('shows the total saved in the week, and the receipt in the fill-up\'s sheet', () => {
    const el = renderFillups({ now: NOW, openLoads: () => undefined, syncedAt: null, botReached: true, loggedIn: true, fillups: parseFillups([receipt(), rec()]), weekKey: '2026-11-30' });
    expect([...el.querySelectorAll('.ns-fig')].map((f) => f.textContent)).toContain('Saved$114');
    el.querySelector<HTMLElement>('.ns-row-btn')!.click();
    expect(document.body.textContent).toContain('Pump $5.05/gal · saved $114.00 · receipt #5550001');
    const thisWeek = renderFillups({ now: NOW, openLoads: () => undefined, syncedAt: null, botReached: true, loggedIn: true, fillups: parseFillups([receipt(), rec()]) });
    thisWeek.querySelector('.fp-charts')!.remove(); // the charts span all weeks; the week itself has no receipt
    expect(thisWeek.textContent).not.toContain('Pump');
  });
});

describe('a deleted fill-up stays gone', () => {
  it('forget removes it for good: the bot\'s next list without it does not bring it back', async () => {
    const { FillupStore } = await import('../../../src/fuel/fillupStore');
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    const mk = (id: string) => ({ id, gallons: 100, pricePerGal: 3.5, totalUsd: 350, when: '2026-12-10T12:00:00.000Z', location: { lat: null, lng: null, label: 'Made-up stop' }, addedAt: '2026-12-10T12:00:00.000Z' });
    const store = new FillupStore(st, 'k');
    store.merge(parseFillups([mk('F-aaaa-1'), mk('F-aaaa-2')]), '2026-12-11T00:00:00Z');
    store.overlay([], new Set(['F-aaaa-1']));
    expect(store.all().map((f) => f.id)).toEqual(['F-aaaa-2']);
    store.overlay([], new Set());
    store.forget('F-aaaa-1');
    store.merge(parseFillups([mk('F-aaaa-2')]), '2026-12-12T00:00:00Z');
    expect(store.all().map((f) => f.id)).toEqual(['F-aaaa-2']);
    expect(new FillupStore(st, 'k').all().map((f) => f.id)).toEqual(['F-aaaa-2']);
  });
});
