// Settings → Driving habits: the one screen everything about them opens from. Inside the Android app only.
import '../styles/habits.css';
import { onHabitErase } from '../driver/erase';
import { readPrefs, writePrefs, type DriverPrefs } from '../driver/prefs';
import { createBandStore } from '../driver/bands';
import { runDriving } from '../driver/run';
import { num } from '../driver/words';
import { loadAuth } from '../loads/auth';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import { factsScreen, reportScreen } from './factScreens';
import { openLearnFrom, openScaleScreen } from './inputScreens';
import { aheadTrips, dayText, pastTrips } from './lines';
import { aheadScreen, pastScreen, skippedScreen } from './loadCards';
import { content, emptyCard, line } from './parts';
import { openRoad } from './road';
import { createSession, type Session, type Snapshot } from './session';
import { gatherInput, type HabitsAppDeps } from './source';

export function openHabits(stack: Stack, deps: HabitsAppDeps): void {
  const box = h('div', { class: 'hb-hub' });
  const results = h('div', { class: 'hb-results', 'aria-live': 'polite' });
  let session: Session | null = null;
  let off: (() => void) | null = null;
  const push = (title: string, body: HTMLElement): void => stack.push({ title, backLabel: 'Habits', content: body });

  const link = (name: string, title: string, sub: string, onClick: () => void): HTMLElement => {
    const r = row({ title, subtitle: sub, onClick });
    r.dataset.habits = name;
    return r;
  };

  function loadGroups(s: Snapshot): HTMLElement[] {
    const { trips } = s.parts.model, facts = s.view.facts.flatMap((g) => g.facts);
    return [
      rowGroup([
        link('ahead', 'Loads ahead', `${num(aheadTrips(trips).length)} booked or under way`, () => push('Loads ahead', aheadScreen(s))),
        link('past', 'Past loads', `${num(pastTrips(trips).length)} finished`, () => push('Past loads', pastScreen(s))),
      ], { heading: 'Your loads' }),
      rowGroup([
        link('facts', 'Driving facts', `${num(facts.filter((f) => f.learned).length)} of ${num(facts.length)} learned`, () => push('Driving facts', factsScreen(s, stack))),
        link('report', 'How close the arrival times were', 'Checked against your past loads', () => push('How close they were', reportScreen(s))),
        link('skipped', 'Loads not counted', `${num(s.view.skipped.length)}, with the reason`, () => push('Loads not counted', skippedScreen(s))),
      ], { heading: 'What was learned' }),
    ];
  }

  function paintResults(): void {
    const s = session?.state() ?? { phase: 'loading' as const };
    results.dataset.phase = s.phase;
    if (s.phase === 'ready') results.replaceChildren(...loadGroups(s));
    else if (s.phase === 'error') {
      results.replaceChildren(h('section', { class: 'ns-empty', role: 'alert' }, h('p', null, 'Your habits could not be worked out.'),
        h('button', { type: 'button', class: 'ns-btn', onclick: () => session?.refresh() }, 'Try again')));
    } else results.replaceChildren(h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Working out your habits' }, h('span'), h('span'), h('span')), line('Working out your habits…', 'ns-note'));
  }

  function settings(): HTMLElement {
    const prefs = readPrefs(localStorage), bands = createBandStore().get();
    const save = (next: Partial<DriverPrefs>, focus: string): void => {
      writePrefs(localStorage, { ...readPrefs(localStorage), ...next });
      paint();
      box.querySelector<HTMLElement>(`[data-habits="${focus}"]`)?.focus({ preventScroll: true });
      session?.refresh();
    };
    const on = row({ title: 'Use my habits', subtitle: 'Off: plain arrival estimates', toggle: { checked: prefs.on, onChange: (v) => save({ on: v }, 'on') } });
    on.dataset.habits = 'on';
    const scale = link('scale', 'Tightness numbers', bands ? 'Set' : 'Not set yet', () => openScaleScreen(stack, () => { paint(); session?.refresh(); }));
    const from: HTMLElement = link('from', 'Learn from', prefs.learnFrom ? dayText(Date.parse(`${prefs.learnFrom}T12:00:00`)) : 'Everything recorded',
      () => openLearnFrom(from, prefs.learnFrom, (date) => save({ learnFrom: date }, 'from')));
    return rowGroup([on, scale, from], { heading: 'Choices' });
  }

  function paint(): void {
    if (!loadAuth()) {
      box.replaceChildren(emptyCard('Log in on the Weeks page to see your driving habits.', h('button', { type: 'button', class: 'ns-btn', onclick: deps.showLogin }, 'Open Weeks')));
      return;
    }
    const road = link('road', 'Your days as a road', 'Your recorded driving, day by day', () => openRoad(stack, deps));
    const unset = createBandStore().get() ? null
      : emptyCard('Your tightness numbers are not set, so no load is called Tight or Relaxed.',
        h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: () => openScaleScreen(stack, () => { paint(); session?.refresh(); }) }, 'Type my numbers'));
    box.replaceChildren(...[unset, results, rowGroup([road], { heading: 'Your driving' }), settings(),
      line('All of this is worked out on this phone. The results are not sent anywhere.', 'ns-note')].filter((x): x is HTMLElement => x !== null));
  }

  const start = (): void => {
    session = createSession({ gather: () => gatherInput(deps), run: runDriving, changed: paintResults });
    session.refresh();
  };
  const stop = (): void => { session?.close(); session = null; };

  paint();
  stack.push({ title: 'Driving habits', backLabel: 'Settings', content: content(box), onClose: () => { stop(); off?.(); } });
  if (loadAuth()) { paintResults(); start(); }
  off = onHabitErase(() => { stop(); paint(); });
}
