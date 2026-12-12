// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_EXAGGERATION } from '../../src/config';
import { SETTINGS_KEY, createStore, defaultState, loadSettings, saveSettings } from '../../src/state/store';

describe('store', () => {
  beforeEach(() => localStorage.clear());

  it('notifies only on listed keys that changed', () => {
    const s = createStore(defaultState());
    const fn = vi.fn();
    s.subscribe(['units'], fn);
    s.set({ liveMode: 'gps' });
    expect(fn).not.toHaveBeenCalled();
    s.set({ units: 'metric' });
    expect(fn).toHaveBeenCalledTimes(1);
    s.set({ units: 'metric' });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(s.get().units).toBe('metric');
  });

  it('keeps the map looks (normal and immersive) between visits; old or bad saves get Map and Satellite', () => {
    expect(defaultState().terrain.basemap).toBe('map');
    expect(defaultState().terrain.immersiveBasemap).toBe('satellite');
    const s = createStore(defaultState());
    s.set({ terrain: { ...s.get().terrain, basemap: 'topo', immersiveBasemap: 'map' } });
    saveSettings(s.get());
    expect(loadSettings().terrain).toMatchObject({ basemap: 'topo', immersiveBasemap: 'map' });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ terrain: { enabled3d: true, hillshade: true, basemap: 'nope' } }));
    expect(loadSettings().terrain).toMatchObject({ basemap: 'map', immersiveBasemap: 'satellite' });
  });

  it('keeps the map mode between visits, ignores a bad one, and starts on Route', () => {
    expect(defaultState().mapMode).toBe('route');
    const s = createStore(defaultState());
    s.set({ mapMode: 'tolls' });
    saveSettings(s.get());
    expect(loadSettings().mapMode).toBe('tolls');
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ mapMode: 'nope' }));
    expect(loadSettings().mapMode).toBeUndefined();
  });

  it('unsubscribes', () => {
    const s = createStore(defaultState());
    const fn = vi.fn();
    const off = s.subscribe(['units'], fn);
    off();
    s.set({ units: 'metric' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('persists settings', () => {
    const s = defaultState();
    s.units = 'metric';
    s.orsApiKey = 'abc';
    saveSettings(s);
    expect(localStorage.getItem(SETTINGS_KEY)).toContain('metric');
    const loaded = loadSettings();
    expect(loaded.units).toBe('metric');
    expect(loaded.orsApiKey).toBe('abc');
    expect(loaded.terrain?.exaggeration).toBe(s.terrain.exaggeration);
  });

  it('resets exaggeration saved before the 50x default, keeps newer values', () => {
    const terrain = { enabled3d: true, exaggeration: 2, tintOpacity: 0.5, hillshade: true };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ terrain }));
    expect(loadSettings().terrain?.exaggeration).toBe(DEFAULT_EXAGGERATION);
    expect(DEFAULT_EXAGGERATION).toBe(1.5);
    // the 3× default saved by the build before: 1.5×
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ terrain: { ...terrain, exaggeration: 3 }, exagSchema: 3, roadPalette: true }));
    expect(loadSettings().terrain?.exaggeration).toBe(1.5);
    const s = defaultState();
    s.terrain.exaggeration = 7;
    saveSettings(s);
    expect(loadSettings().terrain?.exaggeration).toBe(7);
  });

  it('tolerates corrupt storage', () => {
    localStorage.setItem(SETTINGS_KEY, '{not json');
    expect(loadSettings()).toEqual({});
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ units: 'bogus' }));
    expect(loadSettings()).toEqual({});
  });
});
