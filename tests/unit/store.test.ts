// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TERRAIN_SCHEMA } from '../../src/config';
import { SETTINGS_KEY, createStore, defaultState, loadSettings, readTerrain, saveSettings } from '../../src/state/store';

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

  it('keeps the look and 3D between visits; a bad look reads as Map', () => {
    expect(defaultState().terrain).toEqual({ enabled3d: false, basemap: 'map' });
    const s = createStore(defaultState());
    s.set({ terrain: { enabled3d: true, basemap: 'satellite' } });
    saveSettings(s.get());
    expect(loadSettings().terrain).toEqual({ enabled3d: true, basemap: 'satellite' });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ terrain: { enabled3d: true, basemap: 'nope' }, terrainSchema: TERRAIN_SCHEMA }));
    expect(loadSettings().terrain).toEqual({ enabled3d: true, basemap: 'map' });
  });

  it('reads the six-look build: relief looks and Topo become Map, Satellite stays, old terrain fields go', () => {
    for (const old of ['shaded', 'swiss', 'atlas', 'topo', 'map']) expect(readTerrain({ basemap: old }, undefined).basemap).toBe('map');
    expect(readTerrain({ basemap: 'satellite' }, undefined).basemap).toBe('satellite');
    const old = { enabled3d: true, exaggeration: 7, tintOpacity: 0.5, hillshade: false, basemap: 'atlas', immersiveBasemap: 'topo' };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ terrain: old, exagSchema: 4, roadPalette: true }));
    expect(loadSettings().terrain).toEqual({ enabled3d: false, basemap: 'map' });
  });

  it('turns 3D off once after the update, then keeps the driver\'s choice', () => {
    // saved by the build before (no terrainSchema): 3D on reads as off
    expect(readTerrain({ enabled3d: true }, undefined).enabled3d).toBe(false);
    expect(readTerrain({ enabled3d: true }, 3).enabled3d).toBe(false);
    // saved by this build: kept, on or off
    expect(readTerrain({ enabled3d: true }, TERRAIN_SCHEMA).enabled3d).toBe(true);
    expect(readTerrain({ enabled3d: false }, TERRAIN_SCHEMA).enabled3d).toBe(false);
    const s = defaultState();
    s.terrain.enabled3d = true;
    saveSettings(s);
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toMatchObject({ terrainSchema: TERRAIN_SCHEMA });
    expect(loadSettings().terrain?.enabled3d).toBe(true);
  });

  it('keeps the map mode between visits, ignores a bad one, and starts on Route', () => {
    expect(defaultState().mapMode).toBe('route');
    const s = createStore(defaultState());
    s.set({ mapMode: 'elevation' });
    saveSettings(s.get());
    expect(loadSettings().mapMode).toBe('elevation');
    // A view saved before Tolls and Live moved into Route opens on Route.
    for (const old of ['tolls', 'live']) {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ mapMode: old }));
      expect(loadSettings().mapMode).toBe('route');
    }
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
    expect(loaded.terrain).toEqual(s.terrain);
  });

  it('tolerates corrupt storage', () => {
    localStorage.setItem(SETTINGS_KEY, '{not json');
    expect(loadSettings()).toEqual({});
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ units: 'bogus' }));
    expect(loadSettings()).toEqual({});
  });
});
