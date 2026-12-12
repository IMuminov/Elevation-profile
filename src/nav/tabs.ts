/**
 * The pages and how they map to the address bar. Pure, so it is unit-tested. Elevation is a phone-only page (the map's
 * full-screen graph); wider screens show the elevation docked under the map and treat it as the Map.
 */
export type Tab = 'today' | 'loads' | 'map' | 'elevation' | 'fuel' | 'finance' | 'settings';
/** `settings` is not in the phone's bottom bar (the gear in a page header opens it); on the rail it is the bottom item. */
export const TABS: readonly Tab[] = ['today', 'loads', 'map', 'elevation', 'fuel', 'finance', 'settings'];

/** The tab a screen actually shows: Elevation exists only on phones. */
export const effectiveTab = (tab: Tab, compact: boolean): Tab => (tab === 'elevation' && !compact ? 'map' : tab);

const isTab = (v: string | null): v is Tab => v !== null && (TABS as readonly string[]).includes(v);
const toUrl = (url: string | URL): URL => (typeof url === 'string' ? new URL(url, 'http://app.invalid/') : url);

/**
 * Which page an address opens: an explicit `?tab=` wins; the Telegram login links (`finance=1`, `tgWebAppData`) open
 * Loads; a legacy `?map` or a shared route (`r=`) opens the Map; anything else opens Today.
 */
export function tabFromUrl(url: string | URL): Tab {
  const u = toUrl(url);
  const p = u.searchParams;
  const explicit = p.get('tab');
  if (isTab(explicit)) return explicit;
  if (p.get('finance') === '1' || u.hash.includes('tgWebAppData=')) return 'loads';
  if (p.has('map') || p.has('r')) return 'map';
  return 'today';
}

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
