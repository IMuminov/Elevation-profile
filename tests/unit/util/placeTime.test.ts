// Settings → Local times (owner, 2026-12-25): Eastern everywhere, or each time on its own place's clock. Made-up data.
import { afterEach, describe, expect, it } from 'vitest';
import { stampLabel, stampZone } from '../../../src/entry/stamps';
import { fillupZone, whenLabel } from '../../../src/fuel/fillups';
import { pinKey } from '../../../src/loads/pin';
import { stopInstant, stopZone } from '../../../src/loads/time';
import type { Stop } from '../../../src/loads/api';
import { addressText, scheduleText } from '../../../src/today/loadDetails';
import { localTimes, setLocalTimes, showZone, zoneAt, zoneName } from '../../../src/util/placeTime';
import { gapText } from '../../../src/weeks-page/gapRow';
import { momentRows, phaseRows } from '../../../src/weeks-page/phaseBar';
import { stopRows } from '../../../src/weeks-page/stopsSection';
import { cardText } from '../../../src/weeks-page/tripCard';
import { buildWork } from '../../../src/work/model';
import { factsOnPlace, gapZones, midnightsAlong, pointZone, zoneAlong } from '../../../src/work/zones';
import type { DayFacts } from '../../../src/work/dayFacts';
import { load, stop, Z } from '../work/helpers';

const NJ: Stop = { when: '12-09-2026 08:00', address: '1 Example St, Newark, NJ', zip: '07101', city: 'Newark', state: 'NJ' };
const DENVER: Stop = { when: '12-11-2026 09:00-15:00', address: '2 Example St, Denver, CO', zip: '80202', city: 'Denver', state: 'CO' };
const NOW = Z('2026-12-12T18:00:00Z');
const A = load('a', null, null, { pickup: NJ, delivery: DENVER, pickedUpAt: '2026-12-09T14:00:00.000Z', deliveredAt: '2026-12-11T17:30:00.000Z' });
const B = load('b', null, null, { pickup: { ...DENVER, when: '12-14-2026 08:00' }, delivery: { ...NJ, when: '12-16-2026 08:00' } });
const model = () => buildWork({ loads: [A, B], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops: [], now: NOW });

afterEach(() => setLocalTimes(false));

describe('zones', () => {
  it('starts on local times; switched off, everything is Eastern', () => {
    expect(localTimes()).toBe(true);
    setLocalTimes(false);
    expect(showZone('America/Denver')).toBe('America/New_York');
    setLocalTimes(true);
    expect(showZone('America/Denver')).toBe('America/Denver');
    expect(showZone(null)).toBe('America/New_York');
  });
  it('by the point: a state with two zones, Arizona without daylight time; nothing for no point', () => {
    expect(zoneName(NOW, zoneAt(-83.92, 35.96)!)).toBe('EST'); // Knoxville
    expect(zoneName(NOW, zoneAt(-86.78, 36.16)!)).toBe('CST'); // Nashville
    const july = Z('2026-07-10T18:00:00Z');
    expect([zoneName(NOW, zoneAt(-104.99, 39.74)!), zoneName(july, zoneAt(-104.99, 39.74)!)]).toEqual(['MST', 'MDT']);
    expect(zoneName(july, zoneAt(-112.07, 33.45)!)).toBe('MST');
    expect([zoneAt(null, 40), zoneAt(NaN, 40), zoneAt(500, 100)]).toEqual([null, null, null]);
  });
  it('a stop\'s pin decides over its state, for the appointment too', () => {
    const s: Stop = { when: '12-09-2026 17:00', address: '3 Example St, Knoxville, TN', zip: '37902', city: 'Knoxville', state: 'TN' };
    expect(stopZone(s)).toBe('America/Chicago');
    const pinned = { ...s, pin: { lng: -83.92, lat: 35.96, precision: 'house', for: pinKey(s) } } as Stop;
    expect(stopZone(pinned)).toBe('America/New_York');
    expect(stopInstant(pinned, 'start')).toBe(Z('2026-12-09T22:00:00Z'));
  });
});

describe('a load from New Jersey to Denver', () => {
  it('Eastern: every time on Eastern time', () => {
    const t = model().trips.find((x) => x.id === 'a')!;
    expect(momentRows(t)[3]!.value).toContain('12:30 PM');
    expect(cardText(t, NOW).when).toMatch(/→ Fri 12:30 PM$/);
  });
  it('local: the pickup on Eastern, the delivery on Mountain; the lengths do not change', () => {
    const before = model().trips.find((x) => x.id === 'a')!, took = cardText(before, NOW).took;
    setLocalTimes(true);
    const m = model(), t = m.trips.find((x) => x.id === 'a')!;
    expect(cardText(t, NOW).when).toMatch(/→ Fri 10:30 AM$/);
    expect(cardText(t, NOW).took).toBe(took);
    expect(t.weekKey).toBe(before.weekKey);
    expect(momentRows(t)[1]!.value).toContain('9:00 AM');
    expect(momentRows(t)[3]!.value).toContain('10:30 AM');
    expect(phaseRows(t, NOW).at(-1)!.when).toContain('10:30 AM');
    expect(stampLabel(A.pickedUpAt, stampZone(A, 'pickedUp'))).toBe('Wed 9:00 AM');
    expect(stampLabel(A.deliveredAt, stampZone(A, 'delivered'))).toBe('Fri 10:30 AM');
    const g = m.gaps.find((x) => x.fromTripId === 'a')!;
    expect(gapZones(g, m.trips).from).toBe('America/Denver');
    expect(gapText(g.pieces[0]!, g, NOW, m.trips).details[0]!.value).toContain('10:30 AM');
  });
  it('a recorded stop is on the clock where the truck stood', () => {
    const s = { ...stop('fuel', '2026-12-10T18:00:00Z', '2026-12-10T18:30:00Z'), lng: -104.99, lat: 39.74 };
    expect(stopRows([s], null)[0]!.when).toContain('1:00 PM');
    setLocalTimes(true);
    expect(pointZone(s)).toBe('America/Denver');
    expect(stopRows([s], null)[0]!.when).toContain('11:00 AM');
  });
});

describe('fill-ups', () => {
  const at = new Date(NOW), typed = { when: '2026-12-08T22:45', whenIsNow: false, tz: 'America/Denver' };
  it('typed at the pump in Denver: Eastern by default, the pump\'s clock with local times', () => {
    expect(whenLabel(typed, at)).toBe('Dec 9 · 12:45 AM');
    expect(whenLabel({ when: '2026-12-08T15:45', whenIsNow: false }, at)).toBe('Dec 8 · 3:45 PM'); // place not known: as typed
    expect(whenLabel({ ...typed, when: '2026-12-08' }, at)).toBe('Dec 8');
    const place = { lng: -104.99, lat: 39.74, label: null };
    expect(whenLabel({ ...typed, tz: null, location: place }, at)).toBe('Dec 9 · 12:45 AM'); // no zone saved: from the point
    setLocalTimes(true);
    expect(whenLabel(typed, at)).toBe('Dec 8 · 10:45 PM');
    expect(whenLabel({ when: '2026-07-08T18:00:00Z', whenIsNow: true, tz: null, location: place }, at)).toBe('Jul 8 · 12:00 PM');
    expect(whenLabel({ when: '2026-07-08T18:00:00Z', whenIsNow: true, tz: 'America/Denver' }, at)).toBe('Jul 8 · 12:00 PM');
    expect(fillupZone({ tz: null, location: { lng: -104.99, lat: 39.74, label: null } }, null)).toBe('America/Denver');
  });
});

describe('along the track', () => {
  const track = [{ t0: Z('2026-12-10T00:00:00Z'), lng: -86.16, lat: 39.77 }, { t0: Z('2026-12-10T05:30:00Z'), lng: -87.63, lat: 41.88 }]; // Indianapolis, then Chicago
  it('the clock changes where the truck crosses; a day turns once', () => {
    const from = Z('2026-12-09T22:00:00Z'), to = Z('2026-12-11T12:00:00Z');
    expect(midnightsAlong(from, to, zoneAlong(track)).map((x) => new Date(x).toISOString())).toEqual(['2026-12-10T05:00:00.000Z', '2026-12-11T05:00:00.000Z']);
    setLocalTimes(true);
    const z = zoneAlong(track);
    expect([zoneName(track[0]!.t0, z(track[0]!.t0)), zoneName(NOW, z(NOW))]).toEqual(['EST', 'CST']);
    expect(midnightsAlong(from, to, z).map((x) => new Date(x).toISOString())).toEqual(['2026-12-10T05:00:00.000Z', '2026-12-11T06:00:00.000Z']);
  });
  it('a recorded day\'s usual hours are on the clock where it began', () => {
    const f = { tz: 'America/New_York', samples: [{ lng: -87.63, lat: 41.88 }] } as unknown as DayFacts;
    expect(factsOnPlace([f])[0]!.tz).toBe('America/New_York');
    setLocalTimes(true);
    expect(factsOnPlace([f])[0]!.tz).toBe('America/Chicago');
  });
});

describe('load details', () => {
  it('the schedule on the place\'s clock, named; what cannot be read is shown as written', () => {
    expect(scheduleText(DENVER)).toBe('Fri, Dec 11 · 9:00 AM – 3:00 PM MST');
    expect(scheduleText({ ...DENVER, when: '07-10-2026 21:00' })).toBe('Fri, Jul 10 · 9:00 PM MDT');
    expect(scheduleText({ ...DENVER, when: '12-11-2026 asap' })).toBe('Fri, Dec 11 · asap');
    expect(scheduleText({ ...DENVER, when: 'call first' })).toBe('call first');
    expect(scheduleText(null)).toBe('Not in the load');
  });
  it('the whole address, with its ZIP once', () => {
    expect(addressText(DENVER)).toBe('2 Example St, Denver, CO 80202');
    expect(addressText({ ...DENVER, address: '2 Example St, Denver, CO 80202' })).toBe('2 Example St, Denver, CO 80202');
    expect(addressText(null)).toBe('Not in the load');
  });
});
