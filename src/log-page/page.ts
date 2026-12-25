// The Log page (owner, 2026-12-23): Fill-ups, the owner's choice E. The price paid and the MPG with their trend, on two
// graphs that share one cursor, then the states the diesel is bought in.
// The full list, week by week, is the screen behind "All fill-ups" (the same as Weeks → Data → Fill-ups).
import '../styles/finance.css';
import '../styles/fuel.css';
import '../styles/today.css';
import '../styles/log.css';
import { LOADS, LOG_UI } from '../config';
import { addFillup, fillupsScreen } from '../fuel/fillupsScreen';
import { stateSummary } from '../fuel/fillupStates';
import type { FillupStore } from '../fuel/fillupStore';
import { fillupTrends } from '../fuel/fillupTrends';
import { rememberPlace } from '../finance-page/keepPlace';
import type { StateShape } from '../live/stateLines';
import { createStateShapesLoader } from '../live/stateLinesLoad';
import { loadAuth } from '../loads/auth';
import type { LoadsService } from '../loads/service';
import { sharedOutbox } from '../sync/shared';
import { createSyncStrip } from '../sync/pendingUi';
import { createAppFullscreenButton } from '../ui/appFullscreen';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { createTitledPage } from '../ui/titledPage';
import { toast } from '../ui/toast';
import { statesCard, statesScreen } from './statesCard';
import { trendCards } from './trendCards';

export interface LogPageDeps {
  service: LoadsService;
  fillups: FillupStore;
  showSettings(): void;
  /** Where the login is: Weeks itself. */
  showLogin(): void;
}
export interface LogPage { open(): void; close(): void }

const DAY_MS = 86_400_000;

export function mountLogPage(app: HTMLElement, deps: LogPageDeps): LogPage {
  const svc = deps.service;
  const page = createTitledPage({ page: 'log', title: 'Log', noHeading: true });
  const add: HTMLElement = h('button', { type: 'button', class: 'lg-add', 'aria-label': 'Fill up', onclick: () => addFillup(add) }, icon('fuelPump', 18), h('span', null, 'Fill up'));
  const top = h('div', { class: 'lg-top' }, h('span', { class: 'lg-title', 'aria-hidden': 'true' }, 'Fill-ups'), add, createAppFullscreenButton({ kind: 'disc' }),
    h('button', { type: 'button', class: 'td-gear', 'aria-label': 'Settings', onclick: deps.showSettings }, h('span', { class: 'td-gear-disc' }, icon('settings', 18))));
  const body = h('div', { class: 'lg-body' });
  page.content.append(h('h1', { class: 'sr-only', tabindex: '-1' }, 'Log'), top, createSyncStrip(sharedOutbox(), svc), body);
  app.append(page.el);

  const loadShapes = createStateShapesLoader();
  let shapes: StateShape[] | null | 'failed' = null;
  let isOpen = false;
  let selected: string | null = null; // the fill-up under the cursor; null = the newest
  let poll = 0;

  function render(): void {
    if (!isOpen) return;
    const restore = rememberPlace(body);
    add.hidden = loadAuth() === null;
    body.replaceChildren(...build());
    restore();
  }

  function build(): HTMLElement[] {
    const trends = fillupTrends(deps.fillups.all());
    if (!trends.points.length) return [empty()];
    return [trendCards(trends, new Date(), selected, (f, newest) => { selected = newest ? null : f.id; }), side()];
  }

  /** The states and the way to the full list. */
  function side(): HTMLElement {
    const all = deps.fillups.all(), now = Date.now();
    const states = stateSummary(all, Array.isArray(shapes) ? shapes : null, now - LOG_UI.statesDays * DAY_MS);
    const openStates = (): void => { if (states) page.stack.push({ title: 'States', backLabel: 'Fill-ups', content: statesScreen(states) }); };
    const list = h('button', { type: 'button', class: 'lg-card lg-all', 'data-fkey': 'all', onclick: openList }, h('span', null, 'All fill-ups'), h('strong', null, all.length.toLocaleString('en-US')), icon('chevronRight', 18));
    return h('div', { class: 'lg-side' }, states ? statesCard(states, shapes, openStates) : null, list);
  }

  function openList(): void {
    page.stack.push({ title: 'All fill-ups', backLabel: 'Fill-ups', content: fillupsScreen({ fillups: deps.fillups, sync: () => svc.sync(), showLogin: deps.showLogin }) });
  }

  const logIn = (what: string): HTMLElement => h('section', { class: 'ns-empty' }, h('p', null, `Log in on the Weeks page to see your ${what}.`),
    h('button', { type: 'button', class: 'ns-btn', onclick: deps.showLogin }, 'Open Weeks'));
  function empty(): HTMLElement {
    const st = svc.status();
    if (!loadAuth()) return logIn('fill-ups');
    if (st.phase === 'error') {
      return h('section', { class: 'ns-empty', role: 'alert' }, h('p', null, 'The bot could not be reached, and no fill-ups are saved on this device yet.'),
        h('button', { type: 'button', class: 'ns-btn', onclick: () => void svc.refresh() }, 'Retry'));
    }
    if (st.phase !== 'updated') return h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your fill-ups' }, h('span'), h('span'), h('span'));
    return h('section', { class: 'ns-empty' }, h('p', null, 'No fill-ups yet. Tap Fill up to add the first one.'));
  }

  /** The outlines came (or did not): only the states are drawn again, so a finger on a graph keeps its hold. */
  function drawSide(): void {
    const shown = body.querySelector('.lg-side');
    if (!isOpen || !shown) return;
    const restore = rememberPlace(body);
    shown.replaceWith(side());
    restore();
  }

  function readShapes(): void {
    if (Array.isArray(shapes)) return;
    void loadShapes().then((s) => { shapes = s; drawSide(); }, () => {
      const first = shapes !== 'failed';
      shapes = 'failed';
      if (first && isOpen) toast('The map of the states could not load.', { type: 'error' });
      drawSide();
    });
  }

  let drawn = '';
  const sig = (): string => JSON.stringify([deps.fillups.all(), loadAuth() !== null, deps.fillups.all().length ? '' : svc.status().phase]);
  const update = (): void => { if (!isOpen) return; const s = sig(); if (s !== drawn) { drawn = s; render(); } };
  deps.fillups.subscribe(update);
  svc.subscribe(update);
  const fresh = (): void => { if (isOpen && document.visibilityState === 'visible' && loadAuth()) void svc.refreshIfStale(LOADS.refreshMinGapMs); };
  document.addEventListener('visibilitychange', fresh);

  return {
    open() {
      isOpen = true;
      page.open();
      drawn = sig();
      render();
      readShapes();
      fresh();
      window.clearInterval(poll);
      poll = window.setInterval(fresh, LOADS.pollMs);
    },
    close() { isOpen = false; selected = null; page.close(); window.clearInterval(poll); },
  };
}
