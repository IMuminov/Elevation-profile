// Trips → Days. On a phone the list pushes the Day screen over the page; on iPad the list stays on the left and the Day
// screen (and the screens it opens) fills the right pane, so the pushed screens never cover the list.
import '../styles/trips.css';
import { FUEL_UI } from '../config';
import { isCompact } from '../ui/compact';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { createStack, type Stack } from '../ui/stack';
import { dateLabel } from './dayList';
import { renderDay } from './dayScreen';
import { renderDaysList } from './daysList';
import { liveBox, pushLive, repaint, type Nav } from './liveScreen';
import { createTripController, type TripController, type TripControllerDeps, type TripState } from './tripController';

export interface DaysViewDeps extends Omit<TripControllerDeps, 'showMap'> {
  showMap(): void;
  /** The page's stack (phone): the Day screen is pushed on it. */
  stack: Stack;
  /** The width the page has (px), to choose between the phone and the two-pane layout. */
  width(): number;
  importFiles(): void;
  checkBot(): void;
}
export interface DaysView { el: HTMLElement; refresh(): void; controller: TripController }

/** "Wed, Dec 9" for one day, "3 days" for several. */
export const dayTitle = (s: TripState): string => {
  const picked = s.summaries.filter((d) => s.selected.includes(d.key));
  return picked.length === 1 ? dateLabel(picked[0]!.date) : `${picked.length} days`;
};

export function createDaysView(deps: DaysViewDeps): DaysView {
  const ctl = createTripController(deps);
  const list = h('div', { class: 'fp-days' });
  const detailBase = h('div', { class: 'ns-content fp-day-pane' });
  const detail = createStack(detailBase);
  const wide = (): boolean => !isCompact() && deps.width() >= FUEL_UI.splitMinWidth;
  let wasWide = false;
  let paneKey = '';
  let detailLive: { dispose(): void } | null = null;

  const mapButton = (): HTMLElement => h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Show track on map', onclick: () => ctl.showOnMap() }, icon('foldedMap', 22));

  /** Phone: pick the days and push the Day screen. */
  function openDay(keys: readonly string[]): void {
    ctl.select(keys);
    const nav: Nav = deps.stack;
    const title = dayTitle(ctl.get());
    pushLive(nav, ctl, { title: keys.length === 1 ? title : `${keys.length} days`, backLabel: 'Days', render: (s) => renderDay(s, ctl, nav, 'Day'), actions: [mapButton()] });
  }

  /** iPad: pick the days and show them in the pane. */
  function openPane(keys: readonly string[]): void {
    ctl.select(keys);
    detail.reset();
    paintList();
  }

  function paintDetail(): void {
    if (!wide()) return;
    const key = ctl.get().selected.join('|');
    if (detailLive && key === paneKey) return;
    paneKey = key;
    detailLive?.dispose();
    const box = liveBox(ctl, (s) => [
      s.selected.length ? h('header', { class: 'fp-day-head' }, h('h2', {}, dayTitle(s)), mapButton()) : null,
      ...renderDay(s, ctl, detail, dayTitle(s)),
    ].filter((x): x is HTMLElement => x !== null), 'fp-day-live');
    detailLive = box;
    detailBase.replaceChildren(box.el);
  }

  const master = h('div', { class: 'fp-days-master' });
  const splitMaster = h('div', { class: 'ns-split-master' });
  const split = h('div', { class: 'ns-split' }, splitMaster, h('div', { class: 'ns-split-detail' }, detail.el));

  function paintList(): void {
    const s = ctl.get();
    const isWide = wide() && s.summaries.length > 0;
    const open = isWide ? openPane : openDay;
    const nodes = renderDaysList(s, ctl, {
      open: (k) => open([k]), openMany: (ks) => open(ks), importFiles: deps.importFiles, checkBot: deps.checkBot,
      current: isWide && s.selected.length === 1 ? s.selected[0] : null,
    });
    const status = s.status && !s.result ? h('p', { class: 'tr-status', role: 'status' }, s.status) : null;
    repaint(master, [...nodes, status].filter((x): x is Node => x !== null));
    const want = isWide ? split : master;
    if (list.firstElementChild !== want) {
      if (isWide) splitMaster.replaceChildren(master);
      list.replaceChildren(want);
      if (!isWide) { detailLive?.dispose(); detailLive = null; paneKey = ''; detail.reset(); }
    }
    el.classList.toggle('is-split', isWide);
    if (isWide) paintDetail();
  }

  const el = h('div', { class: 'fp-days-view', 'aria-label': 'Days' }, list);
  ctl.subscribe(paintList);
  window.addEventListener('resize', () => { if (wide() !== wasWide) { wasWide = wide(); paintList(); } });
  wasWide = wide();
  paintList();

  return { el, controller: ctl, refresh() { ctl.refresh(); paintList(); } };
}
