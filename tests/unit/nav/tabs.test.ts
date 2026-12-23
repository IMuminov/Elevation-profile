import { describe, expect, it } from 'vitest';
import { LEGACY_TABS, opensElevation, PAGES, resolvePage, resolveTab, tabFromUrl, TABS, tripFromUrl, urlForTab, urlForTrip } from '../../../src/nav/tabs';

const at = (qs: string, hash = '') => `https://x.test/Elevation-profile/${qs}${hash}`;

describe('tabFromUrl', () => {
  it('reads ?tab=', () => {
    for (const t of TABS) expect(tabFromUrl(at(`?tab=${t}`))).toBe(t);
  });
  it('the bar is Today · Weeks · Log · Map, plus Settings', () => expect(TABS).toEqual(['today', 'weeks', 'log', 'map', 'settings']));
  it('sends every old address to the page that took its place (§6.1)', () => {
    expect(tabFromUrl(at('?tab=trips'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=money'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=loads'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=finance'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=fuel'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=elevation'))).toBe('map');
    expect(tabFromUrl(at('?debug&tab=fuel&r=1,2;3,4'))).toBe('weeks');
  });
  it('ignores an unknown tab', () => {
    expect(tabFromUrl(at('?tab=nope'))).toBe('today');
    expect(tabFromUrl(at('?tab=constructor'))).toBe('today');
    expect(tabFromUrl(at('?tab='))).toBe('today');
  });
  it('opens Today with no parameters', () => expect(tabFromUrl(at(''))).toBe('today'));
  it('treats a legacy ?map or a shared route as the Map', () => {
    expect(tabFromUrl(at('?map&debug'))).toBe('map');
    expect(tabFromUrl(at('?r=-74.1,40.7;-87.9,43.0'))).toBe('map');
  });
  it('opens Weeks (where the loads are) for the Telegram login links', () => {
    expect(tabFromUrl(at('?finance=1'))).toBe('weeks');
    expect(tabFromUrl(at('', '#tgWebAppData=abc'))).toBe('weeks');
  });
  it('lets an explicit tab beat a route', () => {
    expect(tabFromUrl(at('?tab=weeks&r=1,2;3,4'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=money&r=1,2;3,4'))).toBe('weeks');
  });
  it('reads the tab in any letter case, old names included', () => {
    expect(tabFromUrl(at('?tab=Loads'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=MONEY'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=Trips'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=FuEl'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=WEEKS'))).toBe('weeks');
    expect(tabFromUrl(at('?tab=%20Map%20'))).toBe('map');
    expect(tabFromUrl(at('?tab=Elevation'))).toBe('map');
  });
  it('never opens a hidden page from an address', () => {
    for (const v of ['trips', 'money', 'TRIPS']) expect(TABS).toContain(tabFromUrl(at(`?tab=${v}`)));
  });
});

describe('resolveTab and resolvePage', () => {
  it('resolveTab knows the bar and the old names, and nothing else', () => {
    expect(resolveTab('weeks')).toBe('weeks');
    expect(resolveTab('trips')).toBe('weeks');
    expect(resolveTab('loads')).toBe('weeks');
    expect(resolveTab('toString')).toBeNull();
    expect(resolveTab('TOSTRING')).toBeNull();
    expect(resolveTab('Settings')).toBe('settings');
    expect(resolveTab('FINANCE')).toBe('weeks');
    expect(resolveTab(null)).toBeNull();
  });
  it('resolvePage: the old Trips and Money pages are gone (Part 12): the app asking for them gets Weeks', () => {
    expect(resolvePage('money')).toBe('weeks');
    expect(resolvePage('trips')).toBe('weeks');
    expect(resolvePage('loads')).toBe('weeks');
    expect(resolvePage('fuel')).toBe('weeks');
    expect(resolvePage('nope')).toBeNull();
    expect(PAGES).toEqual(['today', 'weeks', 'log', 'map', 'settings']);
  });
  it('every removed page name is in LEGACY_TABS (no address of an old page opens Today)', () => {
    for (const old of ['trips', 'money', 'loads', 'finance', 'fuel']) expect(LEGACY_TABS[old]).toBe('weeks');
    expect(Object.keys(LEGACY_TABS).filter((k) => !(TABS as readonly string[]).includes(k)).sort()).toEqual(['elevation', 'finance', 'fuel', 'loads', 'money', 'trips']);
  });
});

describe('opensElevation', () => {
  it('is true only for the old Elevation address', () => {
    expect(opensElevation(at('?tab=elevation'))).toBe(true);
    expect(opensElevation(at('?tab=Elevation'))).toBe(true);
    expect(opensElevation(at('?tab=map'))).toBe(false);
    expect(opensElevation(at(''))).toBe(false);
  });
});

describe('urlForTab', () => {
  it('drops tab for Today and keeps other parameters', () => {
    expect(urlForTab('today', at('?tab=map&debug'))).toBe('/Elevation-profile/?debug');
    expect(urlForTab('weeks', at('?debug'))).toBe('/Elevation-profile/?debug&tab=weeks');
  });
  it('sets tab for Map and Weeks and removes the legacy ?map and old tab names', () => {
    expect(urlForTab('map', at('?map&debug'))).toBe('/Elevation-profile/?debug&tab=map');
    expect(urlForTab('weeks', at('?tab=fuel'))).toBe('/Elevation-profile/?tab=weeks');
  });
  it('keeps the route and writes the tab so a reload stays on the page', () => {
    expect(urlForTab('weeks', at('?r=1,2;3,4'))).toBe('/Elevation-profile/?r=1,2;3,4&tab=weeks');
    expect(tabFromUrl(urlForTab('weeks', at('?r=1,2;3,4')))).toBe('weeks');
  });
  it('round-trips', () => {
    for (const t of TABS) expect(tabFromUrl(urlForTab(t, at('?r=1,2;3,4&debug')))).toBe(t);
  });
  it('drops an opened trip when the page changes', () => {
    expect(urlForTab('map', at('?tab=weeks&trip=L1'))).toBe('/Elevation-profile/?tab=map');
  });
});

describe('the trip address (§6.3)', () => {
  it('writes and reads ?tab=weeks&trip=<load id>', () => {
    const u = urlForTrip('L 1/2', at('?debug&tab=weeks'));
    expect(u).toBe('/Elevation-profile/?debug&tab=weeks&trip=L%201%2F2');
    expect(tripFromUrl(new URL(u, 'https://x.test'))).toBe('L 1/2');
    expect(tabFromUrl(new URL(u, 'https://x.test'))).toBe('weeks');
  });
  it('reads a trip only on Weeks', () => {
    expect(tripFromUrl(at('?tab=map&trip=L1'))).toBeNull();
    expect(tripFromUrl(at('?tab=money&trip=L1'))).toBe('L1');
    expect(tripFromUrl(at('?tab=weeks'))).toBeNull();
  });
});
