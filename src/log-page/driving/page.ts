// Driving, the second half of the Log page (owner's choice R, 2026-12-23): your day as a road to scroll, with the
// driver's view inside it. The shields on top pick the usual day or one of the last days. A wide screen (iPad) shows
// the road and the driver's view side by side.
import '../../styles/driving.css';
import { HABITS } from '../../config';
import type { DayView, HabitsView } from '../../habits/dayView';
import { h, svg } from '../../ui/dom';
import { createCabView, type CabView } from './cabView';
import { roadView } from './roadView';
import type { HabitSource } from './source';

export interface DrivingDeps {
  source(): Promise<HabitSource>;
  /** The switch, the full screen button and the gear. */ bar: HTMLElement;
  /** What to show when there is no recorded day; null while it may still come. */ empty(): HTMLElement | null;
}
export interface DrivingPage { el: HTMLElement; open(): void; close(): void; /** The login or the bot's state changed. */ refresh(): void }

const SHIELD = 'M9 3c4 3 9 3 13 0 4 3 9 3 13 0l6 8c-3 5-1 10 0 15 0 10-10 13-19 18C13 39 3 36 3 26c1-5 3-10 0-15z';

export function createDrivingPage(deps: DrivingDeps): DrivingPage {
  const shields = h('div', { class: 'dr-shields', role: 'group', 'aria-label': 'Pick a day' });
  const top = h('div', { class: 'dr-top' }, deps.bar, shields);
  const body = h('div', { class: 'dr-body' });
  const el = h('div', { class: 'dr-page', hidden: true }, body, top);
  let source: HabitSource | null = null, view: HabitsView | null = null, cab: CabView | null = null;
  let key: string | null = null; // the day picked; null: the first one
  let roadAt = 0; // where the road was left for the driver's view
  let inCab = false, isOpen = false, drawn = '', size = '', asked = false;

  const wide = (): boolean => el.clientWidth >= HABITS.splitPx;
  const day = (): DayView | null => view?.days.find((d) => d.key === key) ?? view?.days[0] ?? null;

  function drawShields(): void {
    const cur = day(), left = shields.scrollLeft;
    shields.replaceChildren(...(view?.days ?? []).map((d) => h('button', {
      type: 'button', class: d.usual ? 'dr-usual' : 'dr-shield', 'aria-label': d.title, 'aria-pressed': String(d === cur),
      onclick: () => { key = d.key; roadAt = 0; draw(null, true); shields.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true }); },
    }, d.usual ? null : svg('svg', { width: 48, height: 50, viewBox: '0 0 44 46', 'aria-hidden': 'true' }, svg('path', { d: SHIELD })), h('span', null, d.short))));
    shields.scrollLeft = left;
  }

  /** `at`: the hour the driver's view opens at. `fresh`: another day, so the road starts at its top again. */
  function draw(at: number | null, fresh = false): void {
    const scroll = fresh ? 0 : body.querySelector('.dr-road')?.scrollTop ?? 0;
    cab?.stop();
    cab = null;
    drawShields();
    const v = day();
    if (!view || !v) {
      const none = source ? deps.empty() : null;
      el.dataset.mode = 'empty';
      body.replaceChildren(h('div', { class: 'dr-empty' }, none ?? h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your days' }, h('span'), h('span'), h('span'))));
      return;
    }
    const all = view, split = wide(), W = el.clientWidth, H = el.clientHeight;
    el.dataset.mode = split ? 'split' : inCab ? 'cab' : 'road';
    // the bars over the drawing: the shields on top (beside it on a wide screen), the page bar at the bottom
    const barH = top.offsetHeight, navH = parseFloat(getComputedStyle(body).scrollPaddingBottom) || 0;
    const roadW = split ? Math.round(W * 0.46) : W, cabW = split ? W - roadW : W;
    const make = (): CabView => createCabView(v, all, { width: cabW, height: H, top: barH, bottom: navH, back: split ? null : () => toRoad() });
    const road = (): HTMLElement => h('div', { class: 'dr-road', tabindex: '0', role: 'region', 'aria-label': `${v.title} as a road`, style: { width: `${roadW}px` } },
        roadView(v, all, { width: roadW, scale: Math.min(1.35, roadW / 402), top: barH, bottom: navH, open: (t) => { if (split) cab?.goTo(t); else { roadAt = body.querySelector('.dr-road')?.scrollTop ?? 0; inCab = true; draw(t); body.querySelector<HTMLElement>('.dr-back')?.focus({ preventScroll: true }); } } }));
    const panes: HTMLElement[] = [];
    if (split || !inCab) panes.push(road());
    if (split || inCab) { cab = make(); if (at !== null) cab.goTo(at); panes.push(cab.el); }
    body.replaceChildren(...panes);
    const r = body.querySelector('.dr-road');
    if (r) r.scrollTop = scroll || roadAt;
  }
  function toRoad(): void {
    inCab = false;
    draw(null);
    roadAt = 0;
    body.querySelector<HTMLElement>('.dr-truck')?.focus({ preventScroll: true });
  }

  function update(): void {
    if (!isOpen || !source) return;
    const next = source.view(), sig = JSON.stringify([next, next.days.length ? '' : deps.empty()?.textContent]);
    if (sig === drawn) return;
    drawn = sig;
    view = next;
    const at = cab?.time() ?? null;
    draw(at === null || !day() ? null : at + 0.01);
  }

  const ro = new ResizeObserver(() => {
    const s = `${el.clientWidth}x${el.clientHeight}`;
    if (!isOpen || !el.clientWidth || s === size) return;
    size = s;
    const at = cab?.time() ?? null;
    draw(at === null ? null : at + 0.01);
  });
  ro.observe(el);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') cab?.stop(); });

  return {
    el,
    open() {
      isOpen = true;
      el.hidden = false;
      size = `${el.clientWidth}x${el.clientHeight}`;
      draw(null);
      if (asked) { update(); void source?.more(); return; }
      asked = true;
      void deps.source().then((s) => { source = s; s.subscribe(update); update(); void s.more(); }, () => { asked = false; source = null; el.dataset.mode = 'empty'; body.replaceChildren(h('div', { class: 'dr-empty', role: 'alert' }, 'Your recorded days could not be opened. Reload the page to try again.')); });
    },
    close() { isOpen = false; cab?.stop(); el.hidden = true; inCab = false; key = null; drawn = ''; },
    refresh: update,
  };
}
