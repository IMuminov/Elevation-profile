/**
 * The pages and how they map to the address bar. Pure, so it is unit-tested. Four pages grouped by the question asked
 * (design review Part 8): Today · Trips · Money · Map, plus Settings. Addresses from before the regrouping
 * (`?tab=loads|finance|fuel|elevation`) still open the page that took their place.
 */
export type Tab = 'today' | 'trips' | 'money' | 'map' | 'settings';
/** `settings` is not in the phone's bottom bar (the gear in a page header opens it); on the rail it is the bottom item. */
export const TABS: readonly Tab[] = ['today', 'trips', 'money', 'map', 'settings'];

/** Where the pages of the five-tab layout went. Elevation is a view of the Map (see `opensElevation`). */
export const LEGACY_TABS: Readonly<Record<string, Tab>> = { loads: 'money', finance: 'money', fuel: 'trips', elevation: 'map' };

const isTab = (v: string | null): v is Tab => v !== null && (TABS as readonly string[]).includes(v);
const toUrl = (url: string | URL): URL => (typeof url === 'string' ? new URL(url, 'http://app.invalid/') : url);

/** A `?tab=` value as written by hand or by an old link: `Loads`, ` MONEY ` and `money` name the same page. */
const normalise = (value: string | null): string | null => (value === null ? null : value.trim().toLowerCase());

/** The page a `?tab=` value names (any letter case), old names included; null when it names none. */
export function resolveTab(value: string | null): Tab | null {
  const v = normalise(value);
  if (isTab(v)) return v;
  return v !== null && Object.hasOwn(LEGACY_TABS, v) ? LEGACY_TABS[v]! : null;
}

/**
 * Which page an address opens: an explicit `?tab=` wins (old names are redirected); the Telegram login links
 * (`finance=1`, `tgWebAppData`) open Money, where the loads now are; a legacy `?map` or a shared route (`r=`) opens
 * the Map; anything else opens Today.
 */
export function tabFromUrl(url: string | URL): Tab {
  const u = toUrl(url);
  const p = u.searchParams;
  const explicit = resolveTab(p.get('tab'));
  if (explicit) return explicit;
  if (p.get('finance') === '1' || u.hash.includes('tgWebAppData=')) return 'money';
  if (p.has('map') || p.has('r')) return 'map';
  return 'today';
}

/** An old `?tab=elevation` address (any letter case): the Map should open on its Elevation view. */
export const opensElevation = (url: string | URL): boolean => normalise(toUrl(url).searchParams.get('tab')) === 'elevation';

/**
 * The address for showing `tab`, keeping every other parameter. Today is the default, so it carries `tab=today`
 * only when something else in the address (a route) would otherwise send a reload to the Map.
 */
export function urlForTab(tab: Tab, url: string | URL): string {
  const u = toUrl(url);
  // edit the raw text: other parameters (the route's `r=`) must keep their exact spelling
  const parts = u.search.replace(/^\?/, '').split('&').filter((kv) => kv && !/^(tab|map|finance)(=|$)/.test(kv));
  if (tab !== 'today' || parts.some((kv) => /^r(=|$)/.test(kv))) parts.push(`tab=${tab}`);
  return `${u.pathname}${parts.length ? `?${parts.join('&')}` : ''}${u.hash}`;
}
