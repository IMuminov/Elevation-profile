import type { Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import { createBottomSheet } from './bottomSheet';
import { h } from './dom';
import type { ProfilePanelHandle } from './profilePanel';
import { setRoutePanelCollapsed } from './routePanel';

const DESKTOP_QUERY = '(min-width: 768px)';

export interface Layout {
  isDesktop(): boolean;
}

/**
 * Arranges the route panel, profile panel and map padding for phone (bottom sheet + top card) or
 * desktop (side panel + docked chart). Elements are re-parented, never duplicated.
 */
export function mountLayout(
  uiRoot: HTMLElement,
  routePanel: HTMLElement,
  profile: ProfilePanelHandle,
  map: MlMap,
  store: Store,
): Layout {
  const sideExtra = h('div', { class: 'side-extra' });
  const sidePanel = h('div', { class: 'side-panel' }, routePanel, sideExtra);
  uiRoot.prepend(sidePanel);
  const offline = h(
    'div',
    { class: 'offline-banner', role: 'status', hidden: true },
    "You're offline — map tiles and routing unavailable",
  );
  uiRoot.append(offline);

  const { root, body, parts } = profile;
  const canonical = [
    parts.status,
    parts.ahead,
    parts.summaryP,
    parts.chartEl,
    parts.live,
    parts.controls,
    parts.overview,
    parts.tiles,
    parts.legend,
    parts.steepDetails,
  ].filter((x): x is HTMLElement => x !== null);
  const dockOnly = [
    parts.status,
    parts.live,
    parts.controls,
    parts.summaryP,
    parts.chartEl,
    parts.overview,
    parts.legend,
  ].filter((x): x is HTMLElement => x !== null);
  const extras = [parts.ahead, parts.tiles, parts.steepDetails].filter((x): x is HTMLElement => x !== null);

  const mq = window.matchMedia(DESKTOP_QUERY);
  const tablet = window.matchMedia('(min-width: 900px)');
  const app = map.getContainer().parentElement!;
  const layoutSelect = h('select', { class: 'rp-select', 'aria-label': 'Dashboard layout' },
    h('option', { value: 'navigation' }, 'Navigation first'),
    h('option', { value: 'vertical' }, 'Vertical split'),
    h('option', { value: 'immersive' }, 'Immersive'));
  let savedLayout = 'vertical';
  try { savedLayout = localStorage.getItem('ep:dashboard-layout') ?? savedLayout; } catch { /* ignore */ }
  layoutSelect.value = ['navigation', 'vertical', 'immersive'].includes(savedLayout) ? savedLayout : 'vertical';
  app.dataset.layout = layoutSelect.value;
  const picker = h('label', { class: 'dashboard-layout-picker', hidden: true }, 'Layout', layoutSelect);
  uiRoot.append(picker);
  layoutSelect.addEventListener('change', () => {
    app.dataset.layout = layoutSelect.value;
    try { localStorage.setItem('ep:dashboard-layout', layoutSelect.value); } catch { /* ignore */ }
    schedulePadding();
  });
  const statsBody = h('div', { class: 'dashboard-stats-body' });
  const moreStats = h('button', { type: 'button', class: 'pp-btn', 'aria-expanded': 'false' }, 'More statistics');
  const statsToggle = h('button', { type: 'button', class: 'pp-btn', 'aria-expanded': 'true' }, 'Hide statistics');
  const stats = h('section', { class: 'dashboard-stats', hidden: true, 'aria-label': 'Driving statistics' },
    h('div', { class: 'dashboard-stats-header' }, statsToggle), statsBody);
  const liveDock = h('div', { class: 'dashboard-live-dock', hidden: true });
  uiRoot.append(liveDock);
  uiRoot.append(stats);
  statsBody.classList.add('stats-compact');
  moreStats.addEventListener('click', () => {
    const compact = statsBody.classList.toggle('stats-compact');
    moreStats.textContent = compact ? 'More statistics' : 'Fewer statistics';
    moreStats.setAttribute('aria-expanded', String(!compact));
    schedulePadding();
  });
  statsToggle.addEventListener('click', () => {
    statsBody.hidden = !statsBody.hidden;
    statsToggle.textContent = statsBody.hidden ? 'Show statistics' : 'Hide statistics';
    statsToggle.setAttribute('aria-expanded', String(!statsBody.hidden));
    schedulePadding();
  });
  const sheet = createBottomSheet(
    root,
    body,
    () => (mq.matches ? 0 : Math.ceil(sidePanel.getBoundingClientRect().bottom)),
    () => schedulePadding(),
  );

  // desktop dock collapse
  const collapse = root.querySelector<HTMLElement>('.pp-collapse');

  let padRaf = 0;
  const applyPadding = () => {
    padRaf = 0;
    const desktop = mq.matches;
    const dashboard = tablet.matches && !root.hidden;
    app.classList.toggle('dashboard', dashboard);
    app.classList.toggle('dashboard-profile-collapsed', body.hidden === true);
    app.classList.toggle('dashboard-stats-collapsed', statsBody.hidden === true);
    stats.hidden = !dashboard;
    picker.hidden = !dashboard;
    liveDock.hidden = !dashboard;
    if (dashboard) {
      sideExtra.hidden = true;
      document.documentElement.style.setProperty('--profile-h', '0px');
      document.documentElement.style.setProperty('--side-w', '0px');
      map.resize();
      const immersive = layoutSelect.value === 'immersive';
      const top = immersive ? Math.ceil(stats.getBoundingClientRect().bottom - app.getBoundingClientRect().top) : 0;
      const bottom = immersive ? Math.ceil(app.getBoundingClientRect().bottom - root.getBoundingClientRect().top) : 0;
      const padding = map.getPadding();
      if (padding.top !== top || padding.bottom !== bottom || padding.left !== 0 || padding.right !== 0) {
        map.setPadding({ top, bottom, left: 0, right: 0 });
      }
      return;
    }
    map.resize();
    // route-only extras (look-ahead, stat tiles, steep list) are meaningless without a profile
    sideExtra.hidden = !desktop || root.hidden;
    const spRect = sidePanel.getBoundingClientRect();
    const profileHidden = root.hidden;
    const bottom = profileHidden
      ? 0
      : desktop
        ? Math.ceil(root.offsetHeight) + 10
        : Math.ceil(sheet.visibleHeight());
    // collapsed route card + no profile: only the visible children of the side panel count
    let right = spRect.left;
    for (const c of Array.from(sidePanel.children)) {
      const r = c.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) right = Math.max(right, r.right);
    }
    const left = desktop ? Math.ceil(right) + 10 : 0;
    const top = desktop ? 0 : Math.ceil(spRect.bottom);
    document.documentElement.style.setProperty('--profile-h', `${bottom}px`);
    // the legend follows --side-w only while the profile dock sits beside the side panel
    document.documentElement.style.setProperty('--side-w', `${profileHidden && desktop ? 10 : left}px`);
    try {
      map.setPadding({ top, bottom, left, right: 0 });
    } catch {
      /* map not ready */
    }
  };
  function schedulePadding() {
    if (!padRaf) padRaf = requestAnimationFrame(applyPadding);
  }

  const arrange = () => {
    const desktop = mq.matches;
    root.classList.toggle('dock', desktop);
    root.classList.toggle('sheet', !desktop);
    sheet.enable(!desktop);
    if (desktop) {
      if (tablet.matches) {
        body.replaceChildren(...dockOnly.filter((el) => el !== parts.live));
        if (parts.live) liveDock.replaceChildren(parts.live);
        const details = h('div', { class: 'stats-secondary' }, ...[parts.tiles, parts.steepDetails].filter((el): el is HTMLElement => el !== null));
        statsBody.replaceChildren(...[parts.ahead, moreStats, details].filter((el): el is HTMLElement => el !== null));
        sideExtra.replaceChildren();
      } else {
        body.replaceChildren(...dockOnly);
        sideExtra.replaceChildren(...extras);
      }
      sideExtra.hidden = root.hidden;
      body.hidden = false;
    } else {
      body.replaceChildren(...canonical);
      sideExtra.replaceChildren();
      sideExtra.hidden = true;
      sheet.layout();
    }
    schedulePadding();
  };
  mq.addEventListener('change', arrange);
  tablet.addEventListener('change', arrange);
  arrange();

  const ro = new ResizeObserver(schedulePadding);
  ro.observe(sidePanel);
  ro.observe(root);
  ro.observe(stats);
  ro.observe(map.getContainer());
  window.addEventListener('resize', () => {
    sheet.layout();
    schedulePadding();
  });
  window.addEventListener('ep:layout', schedulePadding);
  collapse?.addEventListener('click', schedulePadding);
  new MutationObserver(schedulePadding).observe(root, { attributes: true, attributeFilter: ['hidden'] });

  // mobile behaviours: sheet snaps with state, route card collapses once a route exists
  let sheetShown = false;
  store.subscribe(['routes', 'profileStatus', 'routeStatus'], (s) => {
    if (mq.matches) return;
    const has = s.routeStatus === 'loading' || s.routes.length > 0;
    if (has && !sheetShown) {
      sheetShown = true;
      sheet.setSnap('half');
      setRoutePanelCollapsed(true);
    }
    if (!has) sheetShown = false;
    if (s.routeStatus === 'error') {
      setRoutePanelCollapsed(false);
      sheetShown = false;
    }
  });
  store.subscribe(['liveMode'], (s) => {
    if (!mq.matches && s.liveMode !== 'off') sheet.setSnap('half');
    if (tablet.matches && s.liveMode !== 'off') setRoutePanelCollapsed(true);
  });

  // offline banner
  const setOnline = () => {
    store.set({ online: navigator.onLine });
    offline.hidden = navigator.onLine;
  };
  window.addEventListener('online', setOnline);
  window.addEventListener('offline', setOnline);
  setOnline();

  return { isDesktop: () => mq.matches };
}
