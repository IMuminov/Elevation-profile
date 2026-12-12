// The Today page (design Part 7): the live load, the week so far, and what needs attention. The opening page.
import '../styles/today.css';
import { FX, LOADS_UI, TODAY_UI } from '../config';
import { buildModel, type MoneyModel } from '../finance-page/model';
import { tile } from '../finance-page/weekView';
import type { Load } from '../loads/api';
import type { FuelNow } from '../fuel/page';
import type { FuelView } from '../loads/fuelService';
import { localDate, mondayOf, type FuelLookup } from '../loads/weeks';
import { sharedFillups } from '../fuel/fillupStore';
import { sharedCostStore } from '../money/costs';
import { sharedMeasuredStore } from '../money/measured';
import { reconcile } from '../money/reconcile';
import { sharedFx } from '../money/fx';
import { loadMoney } from '../money/ledger';
import { sharedSettlements } from '../money/settlement';
import { stopInstant } from '../loads/time';
import { usdWhole } from '../money/summary';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import { createTitledPage } from '../ui/titledPage';
import { toast } from '../ui/toast';
import { waitChip } from '../ui/waitChip';
import { needsAttention, statementDiffCount } from './attention';
import { createCounters, type Counters, type Currency } from './counters';
import { extrapolateAlong, liveEarnings } from './earnings';
import { liveCardModel, type LiveCardModel } from './liveCard';
import { tripDistance } from '../live/tripDistance';

export interface TodayPageDeps {
  store: Store;
  /** The saved loads (fetching them first when this device has none yet). */
  loads(): Promise<Load[]>;
  fuel?: FuelView;
  /** Money, where the loads and the login are. */
  showMoney(): void;
  /** Money with this load's week showing and the load opened. */
  openLoad(id: string): void;
  showMap(): void;
  showSettings(): void;
  /** The current route's fuel cards (they were Fuel · Now); loaded when the row is tapped. */
  fuelNow?(): Promise<FuelNow>;
  now?(): number;
}

const NO_FUEL: FuelLookup = new Map();

export function mountTodayPage(app: HTMLElement, deps: TodayPageDeps): { open(): void; close(): void } {
  const now = (): number => (deps.now ?? Date.now)();
  const gear = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Settings', onclick: deps.showSettings }, icon('settings', 22));
  const page = createTitledPage({ page: 'today', title: 'Today', actions: [gear] });
  const body = h('div', { class: 'td-body' });
  page.content.append(body);
  app.append(page.el);

  // the current route's fuel: built by the Trips chunk, shown here as a pushed screen
  let nowOpening = false;
  const openFuelNow = (): void => {
    if (!deps.fuelNow || nowOpening) return;
    nowOpening = true;
    deps.fuelNow().then((now) => {
      const sub = (title: string, content: Node): void => page.stack.push({ title, backLabel: 'Fuel now', content: h('div', { class: 'ns-content fp-pushed fp-nowscreen' }, content) });
      now.attach(sub);
      now.setActive(true);
      page.stack.push({ title: 'Fuel now', backLabel: 'Today', content: h('div', { class: 'ns-content fp-pushed fp-nowscreen' }, now.el), onClose: () => now.setActive(false) });
    }, () => toast('Fuel now could not load', { type: 'error' })).finally(() => { nowOpening = false; });
  };
  const routeGroup = deps.fuelNow
    ? rowGroup([row({ title: 'Fuel now', subtitle: 'Fuel, cost and MPG of the route on the map', icon: 'fuelPump', onClick: openFuelNow })], { heading: 'Current route' })
    : null;

  let loads: Load[] = [];
  let loaded = false;
  let failed = false;
  let isOpen = false;
  let timer = 0;
  let counterTimer = 0;
  // what the live counters read 10×/s; set by render() while a live load with a rate is on the card
  let live: { load: Load; fuelUsd: number | null; counters: Counters; meter: HTMLElement | null; line: HTMLElement; tracked: boolean } | null = null;
  // the tracker's last update and when it came (to move on smoothly between updates); the furthest distance shown, per load
  let lastProgress: unknown = null;
  let lastProgressAt = 0;
  const shownAlong = new Map<string, number>();
  // the counters' currency: US dollars or Uzbek so'm (the choice is kept on this device)
  const fx = sharedFx();
  let inUzs = (() => { try { return localStorage.getItem(FX.currencyKey) === 'uzs'; } catch { return false; } })();
  const currency = (): Currency => {
    const rate = fx.get();
    return inUzs && rate ? { kind: 'uzs', rate } : { kind: 'usd' };
  };
  fx.subscribe(() => tickCounters());

  function currencyToggle(): HTMLButtonElement {
    const btn = h('button', { type: 'button', class: 'td-cur', 'aria-label': '$ UZS: show the money in Uzbek sum', 'aria-pressed': String(inUzs) },
      h('span', { class: 'td-cur-usd', 'aria-hidden': 'true' }, '$'), h('span', { class: 'td-cur-uzs', 'aria-hidden': 'true' }, 'UZS'));
    btn.addEventListener('click', () => {
      inUzs = !inUzs;
      btn.setAttribute('aria-pressed', String(inUzs));
      try { localStorage.setItem(FX.currencyKey, inUzs ? 'uzs' : 'usd'); } catch { /* private mode: the choice lasts until reload */ }
      tickCounters();
      if (inUzs && !fx.get()) {
        void fx.refresh(true).then((r) => {
          if (r) return;
          toast('The dollar to UZS rate could not load. Showing dollars.', { type: 'error' });
          inUzs = false;
          btn.setAttribute('aria-pressed', 'false');
          tickCounters();
        });
      }
    });
    return btn;
  }

  const track = (card: LiveCardModel | null): { alongM: number; totalM: number } | null => {
    const s = deps.store.get();
    if (!card || s.liveMode === 'off' || s.routeSource.kind !== 'load' || s.routeSource.loadId !== card.load.id) return null;
    if (!s.progress || !s.profile) return null;
    // after automatic reroutes: the planned trip length, done = that minus the miles left on the current route
    return tripDistance(s.tripPlannedM, s.profile.stats.totalDistance, s.progress.distanceAlong);
  };

  function liveCard(card: LiveCardModel, counters: Counters | null): HTMLElement {
    const pct = card.fraction === null ? null : Math.round(card.fraction * 100);
    const badge = h('span', { class: card.state === 'live' ? 'load-live' : 'td-next' }, card.state === 'live' ? [h('span', { class: 'load-live-dot', 'aria-hidden': 'true' }), 'LIVE'] : 'NEXT');
    return h('section', { class: 'td-card td-live', 'aria-label': card.state === 'live' ? 'Live load' : 'Next load' },
      counters ? h('div', { class: 'td-card-head' }, badge, currencyToggle()) : badge,
      h('h2', { class: 'td-load-title' }, card.title),
      pct === null ? null : h('div', { class: 'td-meter', role: 'progressbar', 'aria-label': 'Progress along the route', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, h('span', { style: `width:${pct}%` })),
      h('p', { class: 'td-line' }, card.line),
      counters?.el ?? null,
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary td-open', onclick: () => deps.openLoad(card.load.id) }, card.state === 'live' ? 'Open load' : 'See load'));
  }

  function statementDiffs(m: MoneyModel): Map<string, number> {
    const out = new Map<string, number>();
    const fillups = sharedFillups().all();
    const costs = sharedCostStore().get();
    for (const s of sharedSettlements().all()) {
      const key = mondayOf(s.periodStart);
      const n = statementDiffCount(reconcile(s, loads, fillups, costs, m.weeks.find((w) => w.key === key)?.loads ?? []));
      if (n > 0) out.set(key, n);
    }
    return out;
  }

  function render(): void {
    if (!isOpen) return;
    if (!loaded) {
      body.replaceChildren(failed
        ? h('section', { class: 'ns-empty' }, h('p', {}, 'Log in on the Money page to see today.'), h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: deps.showMoney }, 'Open Money'))
        : h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your loads' }, h('span'), h('span'), h('span')));
      return;
    }
    const t = now();
    const m = buildModel(loads, deps.fuel?.lookup() ?? NO_FUEL, sharedCostStore().get(), (id) => sharedMeasuredStore().get(id), t, sharedSettlements().all());
    const week = m.weeks.find((w) => w.key === mondayOf(localDate(t)));
    const base = liveCardModel(loads, t, null);
    const withTrack = base ? liveCardModel(loads, t, track(base)) : null;
    const wm = week?.money;
    const waiting = wm ? [wm.pendingFuel > 0 ? `${wm.pendingFuel} waiting for fuel` : '', wm.noRate > 0 ? `${wm.noRate} with no rate` : ''].filter(Boolean).join(' · ') : '';
    const items = needsAttention(m.weeks, statementDiffs(m));
    const counters = withTrack?.state === 'live' && withTrack.load.rate ? createCounters() : null;
    const card = withTrack ? liveCard(withTrack, counters) : null;
    live = card && counters && withTrack
      ? { load: withTrack.load, fuelUsd: loadMoney(withTrack.load, m.inputs).fuelUsd, counters, meter: card.querySelector<HTMLElement>('.td-meter > span'), line: card.querySelector<HTMLElement>('.td-line') ?? card, tracked: withTrack.fraction !== null }
      : null;
    tickCounters();
    body.replaceChildren(
      card ?? h('p', { class: 'ns-note td-none' }, 'No live or upcoming load.'),
      h('div', { class: 'ns-group' },
        h('h2', { class: 'ns-group-title' }, 'This week so far'),
        h('div', { class: 'ns-tiles', role: 'group', 'aria-label': 'This week in figures' },
          tile('Net so far', wm?.netUsd == null ? '—' : usdWhole(wm.netUsd)),
          tile('Gross', usdWhole(wm?.grossUsd ?? 0)),
          tile('Fuel', wm?.fuelUsd == null ? '—' : usdWhole(wm.fuelUsd)),
          tile('Miles', Math.round(wm?.miles ?? 0).toLocaleString('en-US'))),
        waiting ? h('div', { class: 'td-wait' }, waitChip(waiting)) : null),
      routeGroup ?? '',
      items.length
        ? rowGroup(items.map((it) => row({
          title: it.title, subtitle: it.detail, icon: it.kind === 'statement' ? 'receipt' : 'clock',
          onClick: deps.showMoney,
        })), { heading: 'Needs attention' })
        : h('p', { class: 'ns-note td-clear' }, 'Nothing needs attention.'),
    );
  }

  /** The live counters, 10×/s: the tracker's distance (moved on at the current speed), else the clock. */
  function tickCounters(): void {
    if (!live || !isOpen) return;
    const s = deps.store.get();
    const t = now();
    if (s.progress !== lastProgress) { lastProgress = s.progress; lastProgressAt = t; }
    const trip = s.routeSource.kind === 'load' && s.routeSource.loadId === live.load.id && s.profile
      ? tripDistance(s.tripPlannedM, s.profile.stats.totalDistance, s.progress?.distanceAlong ?? 0) : null;
    const own = trip?.totalM ?? null;
    const tracking = trip !== null && s.liveMode !== 'off' && s.progress !== null;
    let alongM: number | null = null;
    if (tracking && trip && own !== null) {
      // a GPS correction (or a reroute onto a longer road) must not wind the counters back
      const ahead = extrapolateAlong(trip.alongM, s.liveMode === 'gps' ? s.speedMps : null, t - lastProgressAt, TODAY_UI.counterExtrapolateMaxMs, own);
      alongM = Math.max(ahead, shownAlong.get(live.load.id) ?? 0);
      shownAlong.set(live.load.id, alongM);
    }
    const out = liveEarnings({
      rate: live.load.rate, cutPercent: LOADS_UI.companyCutPercent, fuelUsd: live.fuelUsd,
      pickupAt: stopInstant(live.load.pickup, 'start'), deliveryAt: stopInstant(live.load.delivery, 'end'), now: t,
      routeM: own, alongM, boardMiles: live.load.miles.loaded ?? live.load.miles.total,
    });
    if (!out) { live.counters.el.hidden = true; return; }
    live.counters.el.hidden = false;
    live.counters.set(out, currency());
    if (alongM !== null && own !== null && live.tracked) {
      if (live.meter) live.meter.style.width = `${Math.round((alongM / own) * 100)}%`;
      const c = liveCardModel([live.load], t, { alongM, totalM: own });
      if (c && live.line.textContent !== c.line) live.line.textContent = c.line;
    }
  }

  async function load(): Promise<void> {
    try { loads = await deps.loads(); loaded = true; failed = false; } catch { failed = true; }
    render();
  }
  deps.store.subscribe(['routeSource', 'liveMode', 'profile'], render);
  // progress itself is drawn by tickCounters; a full render only when the tracker starts or stops following the card's load
  deps.store.subscribe(['progress'], () => {
    if (!isOpen || !loaded) return;
    const base = liveCardModel(loads, now(), null);
    if (!live || (base !== null && track(base) !== null) !== live.tracked) render();
  });

  return {
    open() {
      isOpen = true; page.open(); render(); void load();
      timer = window.setInterval(render, TODAY_UI.tickMs);
      void fx.refresh();
      counterTimer = window.setInterval(tickCounters, TODAY_UI.counterTickMs);
    },
    close() { isOpen = false; page.close(); window.clearInterval(timer); window.clearInterval(counterTimer); },
  };
}
