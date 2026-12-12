import { describe, expect, it } from 'vitest';
import { opensElevation, resolveTab, tabFromUrl, TABS, urlForTab } from '../../../src/nav/tabs';

const at = (qs: string, hash = '') => `https://x.test/Elevation-profile/${qs}${hash}`;

describe('tabFromUrl', () => {
  it('reads ?tab=', () => {
    for (const t of TABS) expect(tabFromUrl(at(`?tab=${t}`))).toBe(t);
  });
  it('sends the addresses of the old five tabs to the pages that took their place', () => {
    expect(tabFromUrl(at('?tab=loads'))).toBe('money');
    expect(tabFromUrl(at('?tab=finance'))).toBe('money');
    expect(tabFromUrl(at('?tab=fuel'))).toBe('trips');
    expect(tabFromUrl(at('?tab=elevation'))).toBe('map');
    expect(tabFromUrl(at('?debug&tab=fuel&r=1,2;3,4'))).toBe('trips');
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
  it('opens Money (where the loads are) for the Telegram login links', () => {
    expect(tabFromUrl(at('?finance=1'))).toBe('money');
    expect(tabFromUrl(at('', '#tgWebAppData=abc'))).toBe('money');
  });
  it('lets an explicit tab beat a route', () => expect(tabFromUrl(at('?tab=money&r=1,2;3,4'))).toBe('money'));
  it('reads the tab in any letter case, old names included', () => {
    expect(tabFromUrl(at('?tab=Loads'))).toBe('money');
    expect(tabFromUrl(at('?tab=MONEY'))).toBe('money');
    expect(tabFromUrl(at('?tab=Trips'))).toBe('trips');
    expect(tabFromUrl(at('?tab=FuEl'))).toBe('trips');
    expect(tabFromUrl(at('?tab=%20Map%20'))).toBe('map');
    expect(tabFromUrl(at('?tab=Elevation'))).toBe('map');
  });
});

describe('resolveTab', () => {
  it('knows the new names and the old ones, and nothing else', () => {
    expect(resolveTab('trips')).toBe('trips');
    expect(resolveTab('loads')).toBe('money');
    expect(resolveTab('toString')).toBeNull();
    expect(resolveTab('TOSTRING')).toBeNull();
    expect(resolveTab('Settings')).toBe('settings');
    expect(resolveTab('FINANCE')).toBe('money');
    expect(resolveTab(null)).toBeNull();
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
    expect(urlForTab('money', at('?debug'))).toBe('/Elevation-profile/?debug&tab=money');
  });
  it('sets tab for Map and Trips and removes the legacy ?map and old tab names', () => {
    expect(urlForTab('map', at('?map&debug'))).toBe('/Elevation-profile/?debug&tab=map');
    expect(urlForTab('trips', at('?tab=fuel'))).toBe('/Elevation-profile/?tab=trips');
  });
  it('keeps the route and writes the tab so a reload stays on the page', () => {
    expect(urlForTab('money', at('?r=1,2;3,4'))).toBe('/Elevation-profile/?r=1,2;3,4&tab=money');
    expect(tabFromUrl(urlForTab('money', at('?r=1,2;3,4')))).toBe('money');
  });
  it('round-trips', () => {
    for (const t of TABS) expect(tabFromUrl(urlForTab(t, at('?r=1,2;3,4&debug')))).toBe(t);
  });
});
