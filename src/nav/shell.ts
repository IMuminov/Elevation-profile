import { NAV, WORKSPACE_MIN_WIDTH } from '../config';
import { isCompact, onCompactChange } from '../ui/compact';
import { announce } from '../ui/announce';
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { tabFromUrl, TABS, urlForTab, type Tab } from './tabs';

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

const LABELS: Record<Tab, string> = { loads: 'Loads', map: 'Map', fuel: 'Fuel' };
const ICONS: Record<Tab, IconName> = { loads: 'list', map: 'foldedMap', fuel: 'fuelPump' };
const HEADINGS: Record<Tab, string> = { loads: '.loads-page h1', map: '.rp-title', fuel: '.truck-page h1' };

/**
 * One navigation bar for the three pages: a bottom tab bar on portrait phones, a left rail from WORKSPACE_MIN_WIDTH up
 * (slim on a rotated phone). Real
 * links (`?tab=…`), so a middle-click opens another tab; a plain click switches in place and pushes history, so Back
 * returns to the previous page. Resizing across the breakpoint only changes `data-nav` (CSS does the rest).
 */
export function mountShell(deps: ShellDeps): Shell {
  const { app, pages } = deps;
  const root = document.documentElement;
  let current: Tab = tabFromUrl(location.href);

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

  function apply(next: Tab, focusHeading: boolean): void {
    for (const t of TABS) if (t !== next) pages[t].hide();
    current = next;
    app.dataset.tab = next;
    for (const [t, a] of links) {
      if (t === next) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    pages[next].show();
    if (next === 'map') {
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
    const next = tabFromUrl(location.href);
    if (next !== current) apply(next, true);
  });
  // route edits rewrite the address (src/state/persist.ts); keep the links' hrefs in step
  window.addEventListener('ep:url', () => {
    for (const [t, a] of links) a.href = urlForTab(t, location.href);
  });

  apply(current, false);
  return { tab: () => current, go: (t) => { if (t !== current) go(t, true); } };
}
