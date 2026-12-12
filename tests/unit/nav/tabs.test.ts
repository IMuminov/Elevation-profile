import { describe, expect, it } from 'vitest';
import { effectiveTab, tabFromUrl, urlForTab } from '../../../src/nav/tabs';

const at = (qs: string, hash = '') => `https://x.test/Elevation-profile/${qs}${hash}`;

describe('tabFromUrl', () => {
  it('reads ?tab=', () => {
    expect(tabFromUrl(at('?tab=map'))).toBe('map');
    expect(tabFromUrl(at('?tab=fuel'))).toBe('fuel');
    expect(tabFromUrl(at('?tab=loads'))).toBe('loads');
    expect(tabFromUrl(at('?tab=elevation'))).toBe('elevation');
    expect(tabFromUrl(at('?tab=finance'))).toBe('finance');
    expect(tabFromUrl(at('?tab=settings'))).toBe('settings');
  });
  it('ignores an unknown tab', () => expect(tabFromUrl(at('?tab=nope'))).toBe('today'));
  it('opens Today with no parameters', () => expect(tabFromUrl(at(''))).toBe('today'));
  it('reads ?tab=today', () => expect(tabFromUrl(at('?tab=today'))).toBe('today'));
  it('treats a legacy ?map or a shared route as the Map', () => {
    expect(tabFromUrl(at('?map&debug'))).toBe('map');
    expect(tabFromUrl(at('?r=-74.1,40.7;-87.9,43.0'))).toBe('map');
  });
  it('opens Loads for the Telegram login links', () => {
    expect(tabFromUrl(at('?finance=1'))).toBe('loads');
    expect(tabFromUrl(at('', '#tgWebAppData=abc'))).toBe('loads');
  });
  it('lets an explicit tab beat a route', () => expect(tabFromUrl(at('?tab=loads&r=1,2;3,4'))).toBe('loads'));
});

describe('urlForTab', () => {
  it('drops tab for Today and keeps other parameters', () => {
    expect(urlForTab('today', at('?tab=map&debug'))).toBe('/Elevation-profile/?debug');
    expect(urlForTab('loads', at('?debug'))).toBe('/Elevation-profile/?debug&tab=loads');
  });
  it('sets tab for Map and Fuel and removes the legacy ?map', () => {
    expect(urlForTab('map', at('?map&debug'))).toBe('/Elevation-profile/?debug&tab=map');
    expect(urlForTab('fuel', at(''))).toBe('/Elevation-profile/?tab=fuel');
  });
  it('keeps the route and writes the tab so a reload stays on the page', () => {
    expect(urlForTab('loads', at('?r=1,2;3,4'))).toBe('/Elevation-profile/?r=1,2;3,4&tab=loads');
    expect(tabFromUrl(urlForTab('loads', at('?r=1,2;3,4')))).toBe('loads');
  });
  it('round-trips', () => {
    for (const t of ['today', 'loads', 'map', 'elevation', 'fuel', 'finance', 'settings'] as const) expect(tabFromUrl(urlForTab(t, at('?r=1,2;3,4&debug')))).toBe(t);
  });
});

describe('effectiveTab', () => {
  it('keeps Elevation on a phone', () => expect(effectiveTab('elevation', true)).toBe('elevation'));
  it('shows the Map for Elevation on wider screens (the chart is docked there)', () => expect(effectiveTab('elevation', false)).toBe('map'));
  it('leaves the other pages alone', () => {
    for (const t of ['today', 'loads', 'map', 'fuel'] as const) {
      expect(effectiveTab(t, true)).toBe(t);
      expect(effectiveTab(t, false)).toBe(t);
    }
  });
});
