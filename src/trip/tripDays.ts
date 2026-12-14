// The live day source: the app's recorder first (when this is the Android app), the bot as before.
import { loadAuth } from '../loads/auth';
import { has, isNative } from '../native/bridge';
import { fetchBotDay, fetchBotDays } from './botApi';
import { createDaySource } from './daySource';
import { fetchNativeDay, fetchNativeDays } from './nativeApi';

const auth = () => loadAuth();

export const tripDays = createDaySource({
  reachable: () => isNative() || auth() !== null,
  native: async () => isNative() && (await has('trip.days')) && (await has('trip.day')),
  loggedIn: () => auth() !== null,
  nativeDays: () => fetchNativeDays(),
  nativeDay: (date) => fetchNativeDay(date),
  botDays: () => { const a = auth(); return a ? fetchBotDays(a) : Promise.reject(new Error('Not logged in')); },
  botDay: (date, device) => { const a = auth(); return a ? fetchBotDay(a, date, { device }) : Promise.reject(new Error('Not logged in')); },
});
