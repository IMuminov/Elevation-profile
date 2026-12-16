// The pipeline of §5.2 wired to the app: the bot (logged in with Telegram), the recorded days kept on this device,
// the facts store, the public geocoder with a cache kept in localStorage. Runs with the app and after every bot read.
import { indexLocalDays } from '../history/importLocal';
import { WORK } from '../config';
import { searchPlaces } from '../geocode/photon';
import { loadAuth } from '../loads/auth';
import type { LoadsService } from '../loads/service';
import { dayZone, fetchBotDay, fetchBotDays } from '../trip/botApi';
import type { GeoCache } from '../trip/loadPlaces';
import { prepareDay } from '../trip/tripData';
import { sharedTripStore } from '../trip/tripStore';
import type { LngLat } from '../types';
import { getFacts, listFacts } from './botWork';
import { dateIn } from './clock';
import { parseFacts } from './dayFacts';
import { sharedFactsStore, type FactsStore } from './factsStore';
import { createPipeline, type Pipeline } from './pipeline';

/** The geocoder's answers kept between visits (query → place, null: not found). */
function loadGeo(): GeoCache {
  const m: GeoCache = new Map();
  try {
    // the answers kept before the state check (Part 13) may be on a street of the same name in another state
    for (const k of WORK.storage.placesOldKeys) localStorage.removeItem(k);
    const raw: unknown = JSON.parse(localStorage.getItem(WORK.storage.placesKey) ?? '[]');
    if (Array.isArray(raw)) {
      for (const e of raw) {
        if (!Array.isArray(e) || typeof e[0] !== 'string') continue;
        const p: unknown = e[1];
        if (p === null) m.set(e[0], null);
        else if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') m.set(e[0], [p[0], p[1]] as LngLat);
      }
    }
  } catch { /* nothing kept */ }
  return m;
}
function saveGeo(m: GeoCache): void {
  try { localStorage.setItem(WORK.storage.placesKey, JSON.stringify([...m.entries()].slice(-WORK.storage.placesMax))); } catch { /* storage full */ }
}

const saveData = (): boolean => {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return c?.saveData === true;
};

export interface AppPipeline { pipeline: Pipeline; facts: FactsStore }

export async function createAppPipeline(loads: LoadsService): Promise<AppPipeline> {
  const [facts, trips] = await Promise.all([sharedFactsStore(), sharedTripStore()]);
  await facts.all();
  const geo = loadGeo();
  const tz = dayZone();
  const pipeline = createPipeline({
    botDays: () => { const a = loadAuth(); return a ? fetchBotDays(a, tz) : null; },
    botDay: (date, device) => { const a = loadAuth(); return a ? fetchBotDay(a, date, { tz, device }) : Promise.reject(new Error('Not logged in')); },
    zone: tz,
    facts,
    remote: {
      list: () => { const a = loadAuth(); return a ? listFacts(a) : Promise.resolve([]); },
      get: async (device, date) => { const a = loadAuth(); return a ? parseFacts(await getFacts(a, device, date)) : null; },
    },
    raw: { list: () => trips.list(), get: (d, date) => trips.get(d, date), save: (days) => trips.save(days), remove: (k) => trips.remove(k) },
    prepare: prepareDay,
    loads: () => loads.current(),
    search: (q) => searchPlaces(q),
    geo,
    saveGeo: () => saveGeo(geo),
    today: () => dateIn(Date.now(), tz),
    dateOf: (ts) => dateIn(ts, tz),
    saveData,
  });
  // Local exported days are not present in the bot's list. Index them once, using the same persisted facts.
  let pending = false;
  let indexing = false;
  const local = (): void => {
    pending = true;
    if (indexing) return;
    indexing = true;
    void (async () => {
      while (pending) {
        pending = false;
        await indexLocalDays(trips, facts, dateIn(Date.now(), tz)).catch(() => undefined);
      }
    })().finally(() => { indexing = false; });
  };
  trips.subscribe(local);
  local();
  // every bot read: the phone may have sent more of the day
  loads.subscribe(() => { if (loads.status().phase === 'updated') void pipeline.run(); });
  return { pipeline, facts };
}
