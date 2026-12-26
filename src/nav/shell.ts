import { MOTION, NAV, WORKSPACE_MIN_WIDTH } from '../config';
import { isCompact, onCompactChange } from '../ui/compact';
import { announce } from '../ui/announce';
import { moving } from '../ui/motion';
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { mountNavDrop } from './navDrop';
import { mountMenuSize } from './menuSize';
import { PAGES, tabFromUrl, TABS, urlForTab, type Tab } from './tabs';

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
  /** The page's own item was tapped while it is showing. */
  onReselect?(tab: Tab): void;
}

const LABELS: Record<Tab, string> = { today: 'Today', weeks: 'Weeks', log: 'Log', map: 'Map', settings: 'Settings' };
const ICONS: Record<Tab, IconName> = { today: 'sun', weeks: 'truck', log: 'list', map: 'foldedMap', settings: 'settings' };
const HEADINGS: Record<Tab, string> = {
  today: '.ns-page[data-page="today"] h1', weeks: '.ns-page[data-page="weeks"] h1', log: '.ns-page[data-page="log"] h1', map: '.rp-title', settings: '.ns-page[data-page="settings"] h1',
};

/**
 * One navigation bar for the pages: a bottom tab bar on portrait phones, a left rail from WORKSPACE_MIN_WIDTH up
 * (slim on a rotated phone). Real
 * links (`?tab=…`), so a middle-click opens another tab; a plain click switches in place and pushes history, so Back
 * returns to the previous page. Resizing across the breakpoint only changes `data-nav` (CSS does the rest).
 */
export function mountShell(deps: ShellDeps): Shell {
  const { app, pages } = deps;
  const root = document.documentElement;
  let current: Tab = tabFromUrl(location.href);
  // an address with an old page name (`?tab=loads`) is rewritten to the page that took its place, so a reload stays
  // there (a trip opened on Weeks, `trip=`, is kept)
  const named = new URL(location.href).searchParams.get('tab');
  if (named !== null && named !== current) {
    const trip = new URL(location.href).searchParams.get('trip');
    const next = urlForTab(current, location.href);
    history.replaceState(history.state, '', trip && current === 'weeks' ? `${next}${next.includes('?') ? '&' : '?'}trip=${encodeURIComponent(trip)}` : next);
  }

  const links = new Map<Tab, HTMLAnchorElement>();
  for (const t of TABS) {
    const a = h('a', { class: 'nav-item', href: urlForTab(t, location.href), 'data-tab': t, draggable: 'false' },
      icon(ICONS[t], 24), h('span', { class: 'nav-label' }, LABELS[t]));
    a.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (t !== current) go(t, true);
      else deps.onReselect?.(t);
    });
    links.set(t, a);
  }
  const nav = h('nav', { class: 'nav-shell', 'aria-label': 'Pages' }, ...links.values());
  document.body.append(nav);
  mountNavDrop(nav); // first: it reads where a finger lands before the small menu grows
  mountMenuSize(nav);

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
  /**
   * Page to page, as an iOS tab bar does it: the new page dissolves in over the old one, coming a little from its side
   * of the menu. The page left stays under it for that moment (`data-leaving`), only as a picture. The moves are CSS
   * (src/styles/motion.css), so a page that is still loading makes its entrance when it is ready.
   */
  let leaveTimer = 0, passing = false;
  function passFrom(prev: Tab, next: Tab): void {
    const left = (): void => {
      for (const p of app.querySelectorAll('.ns-page[data-leaving]')) { p.removeAttribute('data-leaving'); p.removeAttribute('aria-hidden'); }
    };
    window.clearTimeout(leaveTimer);
    if (!passing) moving(true);
    passing = true;
    left();
    root.dataset.pageGo = PAGES.indexOf(next) > PAGES.indexOf(prev) ? 'next' : 'prev';
    const page = app.querySelector(`.ns-page[data-page="${prev}"]:not([hidden])`);
    page?.setAttribute('data-leaving', 'true');
    page?.setAttribute('aria-hidden', 'true'); // not `inert`: see restyle() in src/ui/motion.ts
    leaveTimer = window.setTimeout(() => { left(); passing = false; moving(false); }, MOTION.pageMs);
  }
  function apply(next: Tab, focusHeading: boolean): void {
    if (next !== current) passFrom(current, next);
    for (const t of PAGES) if (t !== next) pages[t].hide();
    current = next;
    app.dataset.tab = next;
    for (const [t, a] of links) {
      if (t === next) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    pages[next].show();
    window.dispatchEvent(new CustomEvent('ep:tab', { detail: next }));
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
