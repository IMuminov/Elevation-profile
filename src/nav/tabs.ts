/**
 * The pages and how they map to the address bar. Pure, so it is unit-tested. The bar holds Today · Weeks · Map, plus
 * Settings (docs/WEEKS_TRIPS_PLAN.md §6.1). Weeks took the place of Trips and Money: their addresses
 * (`?tab=trips|money|loads|finance|fuel`) and the Telegram login links open Weeks.
 *
 * Until Part 12 of the plan the old Trips and Money pages are still mounted, off the bar and with no address of their
 * own: only the app itself opens them (`ep:go` with `trips` or `money`).
 */
export type BarTab = 'today' | 'weeks' | 'map' | 'settings';
/** The old pages, kept off the bar until Part 12. */
export type HiddenTab = 'trips' | 'money';
export type Tab = BarTab | HiddenTab;
/** `settings` is not in the phone's bottom bar (the gear in a page header opens it); on the rail it is the bottom item. */
export const TABS: readonly BarTab[] = ['today', 'weeks', 'map', 'settings'];
/** Every page the shell mounts: the bar's and the hidden ones. */
export const PAGES: readonly Tab[] = [...TABS, 'trips', 'money'];

/** Where the addresses of earlier layouts go. Elevation is a view of the Map (see `opensElevation`). */
export const LEGACY_TABS: Readonly<Record<string, BarTab>> = { trips: 'weeks', money: 'weeks', loads: 'weeks', finance: 'weeks', fuel: 'weeks', elevation: 'map' };

const isBarTab = (v: string | null): v is BarTab => v !== null && (TABS as readonly string[]).includes(v);
const isPage = (v: string | null): v is Tab => v !== null && (PAGES as readonly string[]).includes(v);
const toUrl = (url: string | URL): URL => (typeof url === 'string' ? new URL(url, 'http://app.invalid/') : url);

/** A `?tab=` value as written by hand or by an old link: `Loads`, ` MONEY ` and `money` name the same page. */
const normalise = (value: string | null): string | null => (value === null ? null : value.trim().toLowerCase());

/** The page a `?tab=` value names (any letter case), old names redirected; null when it names none. */
export function resolveTab(value: string | null): BarTab | null {
  const v = normalise(value);
  if (isBarTab(v)) return v;
  return v !== null && Object.hasOwn(LEGACY_TABS, v) ? LEGACY_TABS[v]! : null;
}

/** The page the app itself asks for (`ep:go`): a hidden page by its own name, anything else as an address would. */
export function resolvePage(value: string | null): Tab | null {
  const v = normalise(value);
  return isPage(v) ? v : resolveTab(v);
}

/**
 * Which page an address opens: an explicit `?tab=` wins (old names are redirected); the Telegram login links
 * (`finance=1`, `tgWebAppData`) open Weeks, where the loads now are; a legacy `?map` or a shared route (`r=`) opens
 * the Map; anything else opens Today.
 */
export function tabFromUrl(url: string | URL): BarTab {
  const u = toUrl(url);
  const p = u.searchParams;
  const explicit = resolveTab(p.get('tab'));
  if (explicit) return explicit;
  if (p.get('finance') === '1' || u.hash.includes('tgWebAppData=')) return 'weeks';
  if (p.has('map') || p.has('r')) return 'map';
  return 'today';
}

/** The trip an address opens on Weeks (`?tab=weeks&trip=<load id>`), or null. */
export function tripFromUrl(url: string | URL): string | null {
  const u = toUrl(url);
  const id = u.searchParams.get('trip');
  return id && tabFromUrl(u) === 'weeks' ? id : null;
}

/** An old `?tab=elevation` address (any letter case): the Map should open on its Elevation view. */
export const opensElevation = (url: string | URL): boolean => normalise(toUrl(url).searchParams.get('tab')) === 'elevation';

/**
 * The address for showing `tab`, keeping every other parameter (a trip opened on Weeks is dropped). Today is the
 * default, so it carries `tab=today` only when something else in the address (a route) would otherwise send a reload
 * to the Map.
 */
export function urlForTab(tab: Tab, url: string | URL): string {
  const u = toUrl(url);
  // edit the raw text: other parameters (the route's `r=`) must keep their exact spelling
  const parts = u.search.replace(/^\?/, '').split('&').filter((kv) => kv && !/^(tab|map|finance|trip)(=|$)/.test(kv));
  if (tab !== 'today' || parts.some((kv) => /^r(=|$)/.test(kv))) parts.push(`tab=${tab}`);
  return `${u.pathname}${parts.length ? `?${parts.join('&')}` : ''}${u.hash}`;
}

/** The address of a trip on Weeks: the Weeks address with `trip=<load id>`. */
export function urlForTrip(id: string, url: string | URL): string {
  const base = urlForTab('weeks', url);
  const hash = base.indexOf('#');
  const [path, frag] = hash < 0 ? [base, ''] : [base.slice(0, hash), base.slice(hash)];
  return `${path}${path.includes('?') ? '&' : '?'}trip=${encodeURIComponent(id)}${frag}`;
}
