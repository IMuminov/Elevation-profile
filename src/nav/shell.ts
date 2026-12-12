import { NAV, WORKSPACE_MIN_WIDTH } from '../config';
import { isCompact, onCompactChange } from '../ui/compact';
import { announce } from '../ui/announce';
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { effectiveTab, tabFromUrl, TABS, urlForTab, type Tab } from './tabs';

/** What the shell needs from a page: show it (and hide it again). Pages stay mounted; they are only hidden. */
export interface PageHandle {
  show(): void;
  hide(): void;
}

export interface Shell {
  tab(): Tab;
  go(tab: Tab): void;
}

export interface ShellDeps {
  app: HTMLElement;
  pages: Record<Tab, PageHandle>;
  /** Called after the Map page is shown (the map was covered, so it may need to re-measure). */
  onMapShown?(): void;
}

const LABELS: Record<Tab, string> = { today: 'Today', loads: 'Loads', map: 'Map', elevation: 'Elevation', fuel: 'Fuel', finance: 'Finance', settings: 'Settings' };
const ICONS: Record<Tab, IconName> = { today: 'sun', loads: 'list', map: 'foldedMap', elevation: 'mountain', fuel: 'fuelPump', finance: 'dollar', settings: 'settings' };
const HEADINGS: Record<Tab, string> = { today: '.ns-page[data-page="today"] h1', loads: '.loads-page h1', map: '.rp-title', elevation: '.pp-chart', fuel: '.ns-page[data-page="fuel"] h1', finance: '.ns-page[data-page="finance"] h1', settings: '.ns-page[data-page="settings"] h1' };
/** The Map and Elevation tabs show the same page (the map's UI), arranged differently. */
const isMapPage = (t: Tab): boolean => t === 'map' || t === 'elevation';

/**
 * One navigation bar for the pages (Elevation only on phones, see effectiveTab): a bottom tab bar on portrait phones, a left rail from WORKSPACE_MIN_WIDTH up
 * (slim on a rotated phone). Real
 * links (`?tab=…`), so a middle-click opens another tab; a plain click switches in place and pushes history, so Back
 * returns to the previous page. Resizing across the breakpoint only changes `data-nav` (CSS does the rest).
 */
export function mountShell(deps: ShellDeps): Shell {
  const { app, pages } = deps;
  const root = document.documentElement;
  let current: Tab = effectiveTab(tabFromUrl(location.href), isCompact());

  const links = new Map<Tab, HTMLAnchorElement>();
  for (const t of TABS) {
    const a = h('a', { class: 'nav-item', href: urlForTab(t, location.href), 'data-tab': t },
      icon(ICONS[t], 24), h('span', { class: 'nav-label' }, LABELS[t]));
    a.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (t !== current) go(t, true);
    });
    links.set(t, a);
  }
  const nav = h('nav', { class: 'nav-shell', 'aria-label': 'Pages' }, ...links.values());
  document.body.append(nav);

  const layoutMode = () => {
    // portrait phone: bottom bar; rotated phone: a slim rail (height is the scarce dimension); tablet and up: the full rail
    const rail = window.innerWidth >= WORKSPACE_MIN_WIDTH;
    root.dataset.nav = rail ? 'rail' : 'bar';
    root.style.setProperty('--nav-h', `${NAV.barHeightPx}px`);
    root.style.setProperty('--nav-w', `${rail && isCompact() ? NAV.compactRailWidthPx : NAV.railWidthPx}px`);
  };
  layoutMode();
  window.addEventListener('resize', layoutMode);
  onCompactChange(layoutMode);
  // a phone rotated or resized into a tablet layout has no Elevation page: it shows the Map (elevation docked under it)
  onCompactChange((compact) => {
    if (compact || current !== 'elevation') return;
    history.replaceState(null, '', urlForTab('map', location.href));
    apply('map', false);
  });

  function apply(next: Tab, focusHeading: boolean): void {
    for (const t of TABS) if (t !== next && !(isMapPage(t) && isMapPage(next))) pages[t].hide();
    current = next;
    app.dataset.tab = next;
    for (const [t, a] of links) {
      if (t === next) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    pages[next].show();
    window.dispatchEvent(new CustomEvent('ep:tab', { detail: next }));
    if (isMapPage(next)) {
      window.dispatchEvent(new Event('ep:layout'));
      deps.onMapShown?.();
    }
    if (focusHeading) {
      announce(`${LABELS[next]} page`);
      const sel = HEADINGS[next];
      if (sel) window.setTimeout(() => document.querySelector<HTMLElement>(sel)?.focus(), 0);
    }
    for (const [t, a] of links) a.href = urlForTab(t, location.href);
  }

  function go(next: Tab, push: boolean): void {
    if (push) history.pushState(null, '', urlForTab(next, location.href));
    apply(next, true);
  }

  window.addEventListener('popstate', () => {
    const next = effectiveTab(tabFromUrl(location.href), isCompact());
    if (next !== current) apply(next, true);
  });
  // route edits rewrite the address (src/state/persist.ts); keep the links' hrefs in step
  window.addEventListener('ep:url', () => {
    for (const [t, a] of links) a.href = urlForTab(t, location.href);
  });

  apply(current, false);
  return { tab: () => current, go: (t) => { if (t !== current) go(t, true); } };
}
