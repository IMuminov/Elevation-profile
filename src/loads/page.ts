// The loads the Telegram load-board bot saved, as plain text (no money math yet). Before that: "Log in with Telegram".
import { LOADS } from '../config';
import { h } from '../ui/dom';
import { applyTheme } from '../util/theme';
import { fetchBotUsername, fetchLoads, LoadsError, type Load, type Stop } from './api';
import { fromWidget, loadAuth, saveAuth } from './auth';
import { barMiles, newestFirst, placeName, placeOf } from './summary';

export interface LoadsPage { el: HTMLElement; open(): void; close(): void }

const money = (n: number): string => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const saved = (iso?: string): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};

/** One load as plain lines of text (also used by the tests). */
export function loadLines(l: Load): string[] {
  const stop = (name: string, s: Stop | null) => (s && (s.when || s.address) ? `${name}: ${[s.when, s.address].filter(Boolean).join(' — ')}` : `${name}: not in the message`);
  const m = l.miles ?? { deadhead: null, loaded: null, total: null };
  const milesText = m.total != null
    ? `${m.total} mi${m.loaded != null ? ` (loaded ${m.loaded}${m.deadhead ? `, deadhead ${m.deadhead}` : ''})` : ''}`
    : 'not in the message';
  return [
    stop('Pickup', l.pickup),
    stop('Delivery', l.delivery),
    `Miles: ${milesText}`,
    `Rate: ${l.rate != null ? money(l.rate) : 'not set — reply to the bot with the rate'}`,
    [l.equipment, l.weight, l.commodity].filter(Boolean).join(' · '),
  ].filter(Boolean);
}

export function createLoadsPage(deps: { onClose(): void }): LoadsPage {
  const status = h('span', { class: 'fin-refresh', role: 'status' });
  const refreshBtn = h('button', { type: 'button', class: 'fin-btn', onclick: () => void refresh() }, 'Refresh');
  const logoutBtn = h('button', { type: 'button', class: 'fin-btn', onclick: () => { saveAuth(null); render(); } }, 'Log out');
  const themeBtn = h('button', { type: 'button', class: 'fin-btn', 'aria-label': 'Toggle light and dark theme', onclick: () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') }, '☾');
  const nav = h('nav', { class: 'loads-nav', 'aria-label': 'Pages' },
    h('button', { type: 'button', class: 'loads-tab', 'aria-current': 'page' }, 'Loads'),
    h('button', { type: 'button', class: 'loads-tab', onclick: () => deps.onClose() }, 'Map'));
  const head = h('header', { class: 'fin-head' },
    h('h1', { tabindex: '-1' }, 'Loads'), nav, status, refreshBtn, logoutBtn, themeBtn);
  const body = h('div', { class: 'fin-main' });
  const el = h('div', { class: 'fin-page loads-page', hidden: true, role: 'region', 'aria-label': 'Loads' }, head, h('div', { class: 'fin-body' }, body));

  let loads: Load[] = [];
  let ctl: AbortController | null = null;
  let timer = 0;
  let isOpen = false;

  // One load as a ticket-style bar: pickup on the left, delivery on the right, miles between. Tap for the rest.
  function card(l: Load): HTMLElement {
    const from = placeOf(l.pickup);
    const to = placeOf(l.delivery);
    const miles = barMiles(l);
    const title = `${placeName(from)} to ${placeName(to)}${miles != null ? `, ${miles.toLocaleString('en-US')} miles` : ''}`;
    const end = (cls: string, p: ReturnType<typeof placeOf>, label: string) => h('span', { class: `load-end ${cls}` },
      h('span', { class: 'load-label' }, label),
      h('span', { class: 'load-city' }, p ? p.city : 'Unknown'),
      h('span', { class: 'load-state' }, p ? p.state : ''));
    const detail = h('div', { class: 'load-detail', id: `load-${l.id}`, hidden: true },
      l.loadNo || l.broker ? h('p', { class: 'load-ref' }, [l.loadNo ? `Load ${l.loadNo}` : '', l.broker ?? ''].filter(Boolean).join(' · ')) : null,
      loadLines(l).map((t) => h('p', null, t)),
      h('p', { class: 'fin-hint' }, `Saved ${saved(l.addedAt ?? l.updatedAt)}`),
      l.text ? h('details', null, h('summary', null, 'Original message'), h('pre', null, l.text)) : null);
    const bar = h('button', { type: 'button', class: 'load-bar', 'aria-expanded': 'false', 'aria-controls': detail.id, 'aria-label': title,
      onclick: () => { const open = bar.getAttribute('aria-expanded') !== 'true'; bar.setAttribute('aria-expanded', String(open)); detail.hidden = !open; } },
      end('load-from', from, 'Pickup'),
      h('span', { class: 'load-mid', 'aria-hidden': 'true' },
        h('span', { class: 'load-miles' }, miles != null ? miles.toLocaleString('en-US') : '—'),
        h('span', { class: 'load-unit' }, 'miles'),
        h('span', { class: 'load-track' })),
      end('load-to', to, 'Delivery'));
    return h('article', { class: 'load-item', 'aria-label': title }, bar,
      l.rate != null || l.pickup?.when ? h('div', { class: 'load-meta' },
        h('span', null, l.pickup?.when ?? ''), l.rate != null ? h('strong', null, money(l.rate)) : null) : null,
      detail);
  }

  function showLoads(): void {
    body.replaceChildren(loads.length
      ? h('div', { class: 'loads-list' }, h('p', { class: 'fin-hint' }, `${loads.length} load${loads.length === 1 ? '' : 's'}, newest pickup first. Forward a load to the bot to add it.`), newestFirst(loads).map(card))
      : h('p', { class: 'fin-hint' }, 'No loads yet. Forward a load from the load board to your bot in Telegram.'));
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

  async function refresh(): Promise<void> {
    const auth = loadAuth();
    if (!auth) return render();
    ctl?.abort();
    const c = (ctl = new AbortController());
    status.textContent = 'Updating…';
    try {
      loads = await fetchLoads(auth, c.signal);
      status.textContent = `Updated ${saved(new Date().toISOString())}`;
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

  const onVisible = () => { if (isOpen && document.visibilityState === 'visible' && loadAuth()) void refresh(); };
  document.addEventListener('visibilitychange', onVisible);

  return {
    el,
    open() {
      isOpen = true;
      el.hidden = false;
      render();
      window.clearInterval(timer);
      timer = window.setInterval(onVisible, LOADS.pollMs);
      el.querySelector<HTMLElement>('h1')?.focus();
    },
    close() { isOpen = false; el.hidden = true; ctl?.abort(); window.clearInterval(timer); },
  };
}
