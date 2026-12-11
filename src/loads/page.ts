// The loads the Telegram load-board bot saved, grouped by week, after "Log in with Telegram".
import { LOADS, LOADS_UI, NAV } from '../config';
import { parseFillups } from '../fuel/fillups';
import { sharedFillups, type FillupStore } from '../fuel/fillupStore';
import { isCompact } from '../ui/compact';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { applyTheme, saveTheme } from '../util/theme';
import { fetchBotUsername, fetchLoadsData, LoadsError, type Load } from './api';
import { fromWidget, loadAuth, saveAuth } from './auth';
import { isLive } from './live';
import type { FuelView } from './fuelService';
import { loadPane, type RowCtx } from './loadView';
import { createMileageCard } from './mileageCard';
import { sharedMileage, type MileageStore } from './mileage';
import { weekCard } from './weekCard';
import { groupByWeek, todayKey, type FuelLookup, type Week } from './weeks';

export interface LoadsPage {
  el: HTMLElement; open(): void; close(): void;
  /** The saved loads, fetching them first if this device has none yet (empty when logged out or unreachable). */
  ready(): Promise<Load[]>;
  /** Reads the bot now (sharing a request already under way); true when it answered. The fill-ups it holds go to the local store. */
  sync(): Promise<boolean>;
}
export interface LoadsDeps {
  /** "Show route on map": geocode the load's stops, set the map's waypoints and show the Map page. */
  onShowRoute(load: Load): void;
  /** Saved fuel estimates and their background job (Part 4); without it the page shows no fuel. */
  fuel?: FuelView;
  /** Where the bot's diesel fill-ups are kept on this device (default: the app's shared store). */
  fillups?: FillupStore;
  /** The mileage log (default: the app's, saved on this device). */
  mileage?: MileageStore;
}

const NO_FUEL: FuelLookup = new Map();

function readOpen(): Record<string, boolean> {
  try { return JSON.parse(sessionStorage.getItem(LOADS_UI.weekOpenKey) ?? '{}') as Record<string, boolean>; } catch { return {}; }
}

export function createLoadsPage(deps: LoadsDeps): LoadsPage {
  const status = h('span', { class: 'fin-refresh', role: 'status' });
  const refreshBtn = h('button', { type: 'button', class: 'fin-btn fin-icon', 'aria-label': 'Refresh', title: 'Refresh', onclick: () => void refresh() }, icon('refresh', 20));
  const logoutBtn = h('button', { type: 'button', class: 'fin-btn', onclick: () => { menuOpen(false); saveAuth(null); render(); } }, 'Log out');
  const themeBtn = h('button', { type: 'button', class: 'fin-btn', onclick: () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next); saveTheme(next); window.dispatchEvent(new Event('ep:theme'));
  } }, 'Dark / light theme');
  const menu = h('div', { class: 'loads-menu', id: 'loads-menu', hidden: true }, themeBtn, logoutBtn);
  const menuBtn = h('button', { type: 'button', class: 'fin-btn fin-icon loads-more', 'aria-label': 'More', title: 'More', 'aria-expanded': 'false', 'aria-controls': 'loads-menu', onclick: () => menuOpen(!!menu.hidden) }, icon('more', 20));
  function menuOpen(open: boolean): void { menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); }
  const head = h('header', { class: 'fin-head' }, h('h1', { tabindex: '-1' }, 'Loads'), status, refreshBtn, h('div', { class: 'loads-more-wrap' }, menuBtn, menu));
  const body = h('div', { class: 'fin-main' });
  const el = h('div', { class: 'fin-page loads-page', hidden: true, role: 'region', 'aria-label': 'Loads' }, head, h('div', { class: 'fin-body' }, body));

  let loads: Load[] = [];
  const fillupStore = deps.fillups ?? sharedFillups();
  let reached = false;
  let ctl: AbortController | null = null;
  let timer = 0;
  let tick = 0;
  let isOpen = false;
  let expandedId: string | null = null;
  let selectedId: string | null = null;
  let liveSig = '';
  const openWeeks = readOpen();
  const mileage = createMileageCard({
    store: deps.mileage ?? sharedMileage(), isOpen: openWeeks.mileage ?? false,
    onToggle: (open) => { openWeeks.mileage = open; try { sessionStorage.setItem(LOADS_UI.weekOpenKey, JSON.stringify(openWeeks)); } catch { /* ignore */ } },
  });
  // master/detail needs room for both panes: not on a phone (either orientation), and only when the page is wide enough
  const rail = () => !isCompact() && (el.clientWidth || window.innerWidth - NAV.railWidthPx) >= LOADS_UI.splitMinWidth;

  const liveIds = (now: number): Set<string> => new Set(loads.filter((l) => isLive(l, now)).map((l) => l.id));

  function showLoads(): void {
    if (!loads.length) { body.replaceChildren(h('p', { class: 'fin-hint' }, 'No loads yet. Forward a load from the load board to your bot in Telegram.')); return; }
    const now = Date.now();
    const live = liveIds(now);
    liveSig = [...live].sort().join(',');
    const weeks: Week[] = groupByWeek(loads, deps.fuel?.lookup() ?? NO_FUEL, now);
    const wide = rail();
    const all = weeks.flatMap((w) => w.loads);
    // rail: the live load wins, else keep the selection, else the newest week's first load
    if (wide && !(selectedId && all.some((l) => l.id === selectedId))) selectedId = all.find((l) => live.has(l.id))?.id ?? weeks[0]?.loads[0]?.id ?? null;
    const ctx: RowCtx = {
      fuel: deps.fuel?.lookup() ?? NO_FUEL, fuelRecords: deps.fuel ? deps.fuel.lookupRecords() : new Map(),
      fuelState: (id) => deps.fuel?.state(id) ?? 'none',
      onFuelAction: (l, a) => (a === 'retry' ? deps.fuel?.retry(l.id) : deps.fuel?.recalculate(l.id)),
      live, rail: wide, expandedId, selectedId,
      onShowRoute: (l) => deps.onShowRoute(l),
      onTap: (l) => {
        if (wide) { selectedId = l.id; showLoads(); body.querySelector<HTMLElement>(`[data-load="${CSS.escape(l.id)}"]`)?.focus(); return; }
        expandedId = expandedId === l.id ? null : l.id;
        for (const bar of body.querySelectorAll<HTMLElement>('.load-bar')) {
          const open = bar.dataset.load === expandedId;
          bar.setAttribute('aria-expanded', String(open));
          const d = document.getElementById(bar.getAttribute('aria-controls') ?? '');
          if (d) d.hidden = !open;
        }
      },
    };
    const today = todayKey(now);
    const cards = weeks.map((w) => weekCard(w, {
      ...ctx, today,
      isOpen: (k) => openWeeks[k ?? 'undated'] ?? (w.hasLive || k === today),
      onToggle: (k, open) => { openWeeks[k ?? 'undated'] = open; try { sessionStorage.setItem(LOADS_UI.weekOpenKey, JSON.stringify(openWeeks)); } catch { /* ignore */ } },
    }));
    mileage.update(loads, now);
    const list = h('div', { class: 'loads-list' }, mileage.el, cards);
    body.replaceChildren(wide ? h('div', { class: 'loads-split' }, list, loadPane(all.find((l) => l.id === selectedId) ?? null, ctx)) : list);
  }

  function showLogin(note = ''): void {
    const widget = h('div', { class: 'loads-widget' }, h('p', { class: 'fin-hint' }, 'Loading the Telegram button…'));
    body.replaceChildren(h('section', { class: 'loads-login' },
      h('h2', null, 'Log in with Telegram'),
      note ? h('p', { class: 'loads-note', role: 'alert' }, note) : null,
      h('p', null, 'Use the Telegram account that owns your load-board bot. Telegram confirms it is you; there is no password.'),
      widget,
      h('p', { class: 'fin-hint' }, 'Or, in Telegram, tap 🌐 Open Finance under a message from your bot.')));
    fetchBotUsername().then((username) => {
      (window as unknown as { epTelegramAuth?: (u: Record<string, unknown>) => void }).epTelegramAuth = (u) => {
        const a = fromWidget(u);
        if (a) { saveAuth(a); render(); }
      };
      const s = document.createElement('script');
      s.async = true;
      s.src = LOADS.widgetSrc;
      s.dataset.telegramLogin = username;
      s.dataset.size = 'large';
      s.dataset.onauth = 'epTelegramAuth(user)';
      widget.replaceChildren(s);
    }, (e: unknown) => { widget.replaceChildren(h('p', { class: 'loads-note' }, e instanceof Error ? e.message : 'The bot is not reachable.')); });
  }

  // One request at a time: the Fuel page asks for the loads and the fill-ups together, and both must get this answer
  let inflight: Promise<void> | null = null;
  function refresh(): Promise<void> {
    return (inflight ??= fetchAll().finally(() => { inflight = null; }));
  }
  async function fetchAll(): Promise<void> {
    const auth = loadAuth();
    reached = false;
    if (!auth) return render();
    ctl?.abort();
    const c = (ctl = new AbortController());
    status.textContent = 'Updating…';
    try {
      const data = await fetchLoadsData(auth, c.signal);
      loads = data.loads;
      if (data.fuelups !== undefined) fillupStore.merge(parseFillups(data.fuelups), new Date().toISOString()); // an older bot has none to give
      reached = true;
      deps.fuel?.hydrate(data.fuel); // the bot's estimates first, so nothing it already has is calculated again
      deps.fuel?.setLoads(loads);
      status.textContent = `Updated ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
      showLoads();
    } catch (e) {
      if (c.signal.aborted) return;
      status.textContent = '';
      if (e instanceof LoadsError && e.kind === 'login') { saveAuth(null); render(e.message); return; }
      const msg = e instanceof Error ? e.message : 'Could not load';
      if (loads.length) status.textContent = `Not updated: ${msg}`;
      else body.replaceChildren(h('div', { class: 'fin-retry', role: 'alert' }, h('span', null, msg), h('button', { type: 'button', class: 'fin-btn', onclick: () => void refresh() }, 'Retry')));
    }
  }

  function render(note = ''): void {
    const auth = loadAuth();
    refreshBtn.hidden = !auth;
    logoutBtn.hidden = !auth;
    if (!auth) { loads = []; status.textContent = ''; showLogin(note); return; }
    if (!loads.length) body.replaceChildren(h('p', { class: 'fin-hint' }, 'Loading your loads…'));
    void refresh();
  }

  // which load is live changes with the clock: re-check on a timer and when the page comes back, redraw only on a change
  const checkLive = (): void => {
    if (!isOpen || document.visibilityState !== 'visible' || !loads.length) return;
    if ([...liveIds(Date.now())].sort().join(',') !== liveSig) showLoads();
  };
  const onVisible = () => {
    if (!isOpen || document.visibilityState !== 'visible' || !loadAuth()) return;
    checkLive();
    void refresh();
  };
  document.addEventListener('visibilitychange', onVisible);
  // an estimate finishing (or failing) redraws the page, unless a login or error screen is showing
  deps.fuel?.subscribe(() => { if (isOpen && loads.length) showLoads(); });
  let wasRail = rail();
  window.addEventListener('resize', () => { if (rail() !== wasRail) { wasRail = rail(); if (isOpen && loads.length) showLoads(); } });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.parentElement!.contains(e.target as Node)) menuOpen(false); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { menuOpen(false); menuBtn.focus(); } });

  return {
    el,
    async ready() {
      if (!loads.length && loadAuth()) await refresh();
      return loads;
    },
    async sync() {
      if (loadAuth()) await refresh();
      return reached;
    },
    open() {
      isOpen = true;
      el.hidden = false;
      render();
      window.clearInterval(timer);
      timer = window.setInterval(onVisible, LOADS.pollMs);
      window.clearInterval(tick);
      tick = window.setInterval(checkLive, LOADS_UI.liveTickMs);
      el.querySelector<HTMLElement>('h1')?.focus();
    },
    close() { isOpen = false; el.hidden = true; ctl?.abort(); window.clearInterval(timer); window.clearInterval(tick); menuOpen(false); },
  };
}
