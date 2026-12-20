// Hide / Show the elevation chart under the map (iPad and computer, Route view), so the routes have the room while
// planning. Folded, the band keeps one line: "Elevation ▲ climb · ▼ descent" and Show. Remembered on this device;
// starting to drive shows the chart again (it is what driving is for). The phone has no band (its chart is the
// Elevation view), and the Elevation view always shows the chart.
import type { Store } from '../state/store';
import { h } from './dom';
import { icon } from './icons';

const KEY = 'ep:chart-folded';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function save(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* not remembered */
  }
}

/** Adds the button to the chart's header (`actions`) and keeps `app`'s `chart-folded` class. */
export function mountChartFold(store: Store, app: HTMLElement, actions: HTMLElement): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: 'pp-btn pp-fold', 'aria-controls': 'chart-summary' });
  let folded = load();
  const apply = (): void => {
    app.classList.toggle('chart-folded', folded);
    btn.setAttribute('aria-expanded', String(!folded));
    btn.replaceChildren(icon(folded ? 'chevronUp' : 'chevronDown', 18), h('span', null, folded ? 'Show' : 'Hide'));
    btn.setAttribute('aria-label', folded ? 'Show the elevation chart' : 'Hide the elevation chart');
    window.dispatchEvent(new Event('ep:layout'));
  };
  btn.addEventListener('click', () => {
    folded = !folded;
    save(folded);
    apply();
  });
  let wasLive = store.get().liveMode !== 'off';
  store.subscribe(['liveMode'], (s) => {
    const live = s.liveMode !== 'off';
    if (live && !wasLive && folded) {
      folded = false;
      save(false);
      apply();
    }
    wasLive = live;
  });
  actions.prepend(btn);
  apply();
  return btn;
}
