import type { Store } from '../../state/store';
import type { TruckApp } from '../../truck/ui/mount';
import { applyTheme } from '../../util/theme';
import { FINANCE } from '../../config';
import { h } from '../../ui/dom';
import { financeApi, FinanceError, type PeriodQuery } from '../api';
import { fetchBotState, normalizeBotUrl, type BotConnection } from '../botSource';
import { clock, periodLabel, shortDate, miles, usd, CATEGORY_LABEL } from '../format';
import { createRefresher, type Refresher } from '../refresh';
import type { Entry, LoadRow, Page, Summary, Category } from '../types';
import { createDetail } from './detail';
import { openExpenseDialog } from './expenseDialog';
import { compact, empty, entryRow, money, retryBar, badge } from './parts';

export type FinanceMode = 'live' | 'bot' | 'preview';
export interface FinanceDeps {
  store: Store; getTruck(): Promise<TruckApp>; onClose(): void;
  /** live = Finance API; bot = the Telegram bot's stored data (read-only); preview = labelled sample data. */
  mode: FinanceMode;
  botUrl?: string | null;
  onConnect?(c: BotConnection): void;
  onDisconnect?(): void;
}
export interface FinancePage { el: HTMLElement; open(): void; close(): void }

type Tab = 'loads' | 'transactions';
type Group = '' | 'revenue' | 'expenses' | 'deposits';
interface Bundle { summary: Summary; loads: Page<LoadRow> | null; tx: Page<Entry> | null }

export function createFinancePage(deps: FinanceDeps): FinancePage {
  let kind: PeriodQuery['kind'] = 'week';
  let anchor: string | undefined;
  let tab: Tab = 'loads';
  const filter = { q: '', category: '', status: '', group: '' as Group };
  let more: { loads: LoadRow[]; tx: Entry[]; cursor: string | null } = { loads: [], tx: [], cursor: null };
  let detail: ReturnType<typeof createDetail> | null = null;
  let breakdown = false;

  const pq = (): PeriodQuery => ({ kind, anchor });
  const refresher: Refresher<Bundle> = createRefresher<Bundle>({
    pollMs: FINANCE.pollMs, minGapMs: FINANCE.minGapMs,
    async load(signal) {
      const summary = await financeApi.summary(pq(), signal);
      more = { loads: [], tx: [], cursor: null };
      if (tab === 'loads') return { summary, loads: await financeApi.loads(pq(), {}, signal), tx: null };
      const tx = await financeApi.transactions(pq(), { category: filter.category || undefined, group: filter.group || undefined, status: filter.status || undefined, q: filter.q || undefined }, signal);
      return { summary, loads: null, tx };
    },
  });

  // ---- static chrome ----
  const status = h('span', { class: 'fin-refresh', role: 'status' });
  const refreshBtn = h('button', { type: 'button', class: 'fin-btn', onclick: () => void refresher.refresh(true) }, 'Refresh');
  const themeBtn = h('button', { type: 'button', class: 'fin-btn', 'aria-label': 'Toggle light and dark theme', onclick: () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') }, '☾');
  const head = h('header', { class: 'fin-head' },
    h('button', { type: 'button', class: 'fin-btn', onclick: () => deps.onClose() }, '← Map'),
    h('h1', { tabindex: '-1' }, 'Finance'), status, refreshBtn, themeBtn);
  const seg = (k: PeriodQuery['kind'], label: string) => h('button', { type: 'button', class: 'fin-seg', 'aria-pressed': 'false', 'data-kind': k, onclick: () => { kind = k; anchor = anchor ?? undefined; reload(); } }, label);
  const segs = [seg('week', 'Week'), seg('month', 'Month')];
  const label = h('div', { class: 'fin-period', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'fin-btn fin-nav', 'aria-label': 'Previous period' }, '‹');
  const next = h('button', { type: 'button', class: 'fin-btn fin-nav', 'aria-label': 'Next period' }, '›');
  const date = h('input', { type: 'date', class: 'fin-date', 'aria-label': 'Jump to date', onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) { anchor = v; reload(); } } });
  const today = h('button', { type: 'button', class: 'fin-btn', onclick: () => { anchor = undefined; reload(); } }, 'Today');
  const controls = h('div', { class: 'fin-controls' }, h('div', { class: 'fin-segs', role: 'group', 'aria-label': 'Period' }, segs), prev, label, next, date, today);
  const totals = h('div', { class: 'fin-totals' });
  const notice = h('div', { class: 'fin-notice' });
  const tabs = h('div', { class: 'fin-tabs', role: 'tablist' });
  const toolbar = h('div', { class: 'fin-toolbar' });
  const list = h('div', { class: 'fin-list' });
  const foot = h('div', { class: 'fin-foot' });
  const main = h('div', { class: 'fin-main' }, deps.mode === 'preview' ? previewBanner() : deps.mode === 'bot' ? botBanner() : null, controls, totals, notice, tabs, toolbar, list, foot);
  const detailHost = h('div', { class: 'fin-detail-host', hidden: true });
  const el = h('div', { class: 'fin-page', hidden: true, role: 'region', 'aria-label': 'Finance' }, head, h('div', { class: 'fin-body' }, main, detailHost));

  const readOnly = deps.mode === 'bot';

  function connectForm(): HTMLElement {
    const url = h('input', { id: 'fin-bot-url', type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: FINANCE.botDefaultUrl, value: deps.botUrl ?? FINANCE.botDefaultUrl });
    const token = h('input', { id: 'fin-bot-token', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'FINANCE_READ_TOKEN' });
    const msg = h('p', { class: 'fin-hint', role: 'status' });
    // after a failed Connect: the bot's own status page says which settings the Worker can see (never their values)
    const status = h('a', { class: 'fin-hint', target: '_blank', rel: 'noopener', hidden: true }, 'Open the bot\'s status page');
    const go = h('button', { type: 'submit', class: 'fin-btn fin-primary' }, 'Connect');
    const make = h('button', { type: 'button', class: 'fin-btn' }, 'Create a token');
    make.addEventListener('click', () => {
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      token.value = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      (token as HTMLInputElement).type = 'text';
      const done = 'Token created. In Cloudflare open Workers & Pages → weekly-net → Settings → Variables and Secrets (not Build) → Add: type Secret, name FINANCE_READ_TOKEN, value this token → Deploy. Then tap Connect.';
      navigator.clipboard?.writeText(token.value).then(() => { msg.textContent = `Copied. ${done}`; }, () => { msg.textContent = done; });
      msg.textContent = done;
    });
    const form = h('form', { class: 'fin-connect' },
      h('label', { for: 'fin-bot-url' }, 'Bot address (the Cloudflare Worker URL)'), url,
      h('label', { for: 'fin-bot-token' }, 'Read token'), token, h('div', { class: 'fin-connect-actions' }, make, go), msg, status);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const u = normalizeBotUrl(url.value);
      if (!u) { msg.textContent = 'Enter the full https address of your bot.'; return; }
      if (token.value.trim().length < 32) { msg.textContent = 'The read token is at least 32 characters.'; return; }
      const c = { url: u, token: token.value.trim() };
      msg.textContent = 'Checking…';
      status.hidden = true;
      go.disabled = true;
      fetchBotState(c).then(() => deps.onConnect?.(c), (e: unknown) => {
        msg.textContent = e instanceof Error ? e.message : 'Could not connect';
        (status as HTMLAnchorElement).href = `${e instanceof FinanceError && e.code === 'unreachable' ? FINANCE.botDefaultUrl : u}${FINANCE.botStatusPath}`;
        status.hidden = false;
        go.disabled = false;
      });
    });
    return form;
  }

  function previewBanner(): HTMLElement {
    return h('section', { class: 'fin-preview', 'aria-label': 'Preview notice' },
      h('strong', null, 'Preview with sample data'),
      h('p', { class: 'fin-hint' }, 'Connect your Telegram bot to see the loads and weeks it has stored from your forwarded messages. The token is kept only on this device.'),
      h('details', { open: true }, h('summary', null, 'Connect your Telegram bot'), connectForm()));
  }

  function botBanner(): HTMLElement {
    return h('section', { class: 'fin-source', 'aria-label': 'Data source' },
      h('span', null, h('strong', null, 'From your Telegram bot'), ` · read-only · ${deps.botUrl ?? ''}`),
      h('button', { type: 'button', class: 'fin-btn', onclick: () => { if (window.confirm('Disconnect this device from the bot? The token is removed from this device.')) deps.onDisconnect?.(); } }, 'Disconnect'));
  }

  function reload(): void { breakdown = false; void refresher.reset(); }

  prev.addEventListener('click', () => { const p = refresher.get().data?.summary.period; if (p?.prev_anchor) { anchor = p.prev_anchor; reload(); } });
  next.addEventListener('click', () => { const p = refresher.get().data?.summary.period; if (p?.next_anchor) { anchor = p.next_anchor; reload(); } });

  const stat = (title: string, cents: number, sub: string, group: Group | 'net'): HTMLElement =>
    h('button', { type: 'button', class: `fin-total fin-total-${group}`, onclick: () => { if (group === 'net') { breakdown = !breakdown; render(); } else { openRecords(group); } } },
      h('span', { class: 'fin-card-label' }, title), h('span', { class: 'fin-total-value' }, usd(cents)), h('span', { class: 'fin-row-sub' }, sub));

  function openRecords(group: Group): void { tab = 'transactions'; filter.group = group; filter.category = ''; breakdown = false; void refresher.reset(); }

  function render(): void {
    const s = refresher.get();
    const d = s.data;
    status.textContent = s.loading && !d ? 'Loading…' : s.at ? `Updated ${clock(new Date(s.at))}${s.loading ? ' · refreshing' : ''}` : '';
    for (const b of segs) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    notice.replaceChildren();
    if (s.error) notice.append(retryBar(d ? `Showing the last update. ${s.error}` : `Could not load Finance. ${s.error}`, () => void refresher.refresh(true)));
    if (!d) { totals.replaceChildren(); tabs.replaceChildren(); toolbar.replaceChildren(); list.replaceChildren(s.error ? h('span') : empty('Loading…')); foot.replaceChildren(); return; }
    const t = d.summary.totals, p = d.summary.period;
    label.textContent = periodLabel(p);
    (prev as HTMLButtonElement).disabled = !p.prev_anchor;
    (next as HTMLButtonElement).disabled = !p.next_anchor;
    date.value = p.anchor ?? p.today;
    const pend = t.rate_pending ? `${t.rate_pending} rate${t.rate_pending > 1 ? 's' : ''} pending` : '';
    totals.replaceChildren(
      stat('Revenue', t.revenue_cents, [pend, `${t.loads} load${t.loads === 1 ? '' : 's'} · ${miles(t.miles)}`].filter(Boolean).join(' · '), 'revenue'),
      stat('Expenses', t.expenses_cents, d.summary.summary_only ? 'old bot kept only totals (incl. deposit)' : t.estimated_cents ? `${usd(t.estimated_cents)} still estimated` : 'all actual', 'expenses'),
      stat('Net after deductions', t.net_cents, d.summary.summary_only ? 'week total from the bot' : `after ${usd(t.deposits_cents)} refundable deposit`, 'net'));
    const bd = d.summary.by_category;
    if (breakdown) {
      notice.append(h('div', { class: 'fin-breakdown' }, (Object.keys(bd) as Category[]).map((c) =>
        h('button', { type: 'button', class: 'fin-row', onclick: () => { tab = 'transactions'; filter.category = c; filter.group = ''; breakdown = false; void refresher.reset(); } },
          h('span', { class: 'fin-row-title' }, CATEGORY_LABEL[c]), h('span', { class: 'fin-money' }, usd(c === 'freight_revenue' || c === 'adjustment' ? bd[c] ?? 0 : -(bd[c] ?? 0)))))));
    }
    tabs.replaceChildren(...(['loads', 'transactions'] as Tab[]).map((k) =>
      h('button', { type: 'button', role: 'tab', class: 'fin-tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; filter.group = ''; void refresher.reset(); } }, k === 'loads' ? 'Loads' : 'Transactions')));
    renderToolbar();
    const rows: HTMLElement[] = [];
    if (tab === 'loads' && d.loads) {
      const items = [...d.loads.items, ...more.loads];
      if (!items.length) rows.push(empty(d.summary.summary_only ? 'This week was closed in the bot, which keeps only week totals (shown above), not the individual loads.' : p.week_id || p.kind === 'month' ? 'No loads in this period. Forward a load to the Telegram bot.' : 'There is no week here yet.'));
      let last = '';
      for (const l of items) {
        const day = l.delivery_date ?? 'No delivery date';
        if (day !== last) { rows.push(h('h3', { class: 'fin-day' }, l.delivery_date ? shortDate(l.delivery_date) : day)); last = day; }
        rows.push(loadRow(l));
      }
      more.cursor = more.cursor ?? d.loads.next_cursor;
    } else if (d.tx) {
      const items = [...d.tx.items, ...more.tx];
      if (!items.length) rows.push(empty('No transactions match.'));
      for (const e of items) rows.push(entryRow(e, () => openEntry(e)));
      more.cursor = more.cursor ?? d.tx.next_cursor;
    }
    list.replaceChildren(...rows);
    foot.replaceChildren(...compact([
      more.cursor ? h('button', { type: 'button', class: 'fin-btn', onclick: () => void loadMore() }, 'Show more') : null,
      readOnly ? null : h('button', { type: 'button', class: 'fin-btn fin-primary', onclick: () => void addExpense() }, 'Add expense'),
      h('a', { class: 'fin-btn', href: financeApi.exportUrl(pq(), { category: filter.category || undefined, status: filter.status || undefined, q: filter.q || undefined }), download: deps.mode === 'live' ? '' : `finance-${deps.mode === 'bot' ? 'bot' : 'sample'}.csv` }, 'Export CSV')]));
    const lw = d.summary.legacy.weeks;
    if (lw.length && !d.summary.summary_only) {
      const g = lw.reduce((a, w) => a + w.gross_cents, 0), n = lw.reduce((a, w) => a + w.net_cents, 0);
      foot.append(h('section', { class: 'fin-legacy' }, h('h3', null, 'Closed weeks from the bot (not in the totals above)'),
        h('p', { class: 'fin-hint' }, `The bot keeps only each closed week's totals, so they are listed by closing date instead of split into days. Together: gross ${usd(g)}, net ${usd(n)}.`),
        d.summary.legacy.weeks.map((w) => h('div', { class: 'fin-row' }, h('span', { class: 'fin-row-main' }, h('span', { class: 'fin-row-title' }, `Week closed ${w.label}`), h('span', { class: 'fin-row-sub' }, `${w.loads} loads · ${miles(w.miles)} · gross ${usd(w.gross_cents)}`)), h('span', { class: 'fin-money' }, usd(w.net_cents))))));
    }
  }

  function renderToolbar(): void {
    if (tab !== 'transactions') { toolbar.replaceChildren(); return; }
    const q = h('input', { type: 'search', class: 'fin-search', placeholder: 'Search transactions', 'aria-label': 'Search transactions', value: filter.q });
    let t: number | undefined;
    q.addEventListener('input', () => { window.clearTimeout(t); t = window.setTimeout(() => { filter.q = q.value; void refresher.reset(); }, 300); });
    const catSel = h('select', { 'aria-label': 'Category', onchange: (e: Event) => { filter.category = (e.target as HTMLSelectElement).value; filter.group = ''; void refresher.reset(); } },
      h('option', { value: '' }, 'All categories'), (Object.keys(CATEGORY_LABEL) as Category[]).map((c) => h('option', { value: c, selected: filter.category === c }, CATEGORY_LABEL[c])));
    const stSel = h('select', { 'aria-label': 'Estimated or actual', onchange: (e: Event) => { filter.status = (e.target as HTMLSelectElement).value; void refresher.reset(); } },
      h('option', { value: '' }, 'Estimated + actual'), h('option', { value: 'estimated', selected: filter.status === 'estimated' }, 'Estimated'), h('option', { value: 'actual', selected: filter.status === 'actual' }, 'Actual'));
    toolbar.replaceChildren(...compact([q, catSel, stSel, filter.group ? h('button', { type: 'button', class: 'fin-btn', onclick: () => { filter.group = ''; void refresher.reset(); } }, `Showing ${filter.group} ✕`) : null]));
  }

  const loadRow = (l: LoadRow): HTMLElement => h('button', { type: 'button', class: 'fin-row', onclick: () => openDetail(l.id) },
    h('span', { class: 'fin-row-main' },
      h('span', { class: 'fin-row-title' }, l.load_ref ? `Load ${l.load_ref}` : `${l.pu_zip ?? '?'} → ${l.del_zip ?? '?'}`),
      h('span', { class: 'fin-row-sub' }, `${l.pu_zip ?? '?'} → ${l.del_zip ?? '?'} · ${miles(l.miles)}${l.broker ? ` · ${l.broker}` : ''}`),
      l.pending.some((x) => x !== 'Rate pending') ? h('span', { class: 'fin-row-sub' }, l.pending.filter((x) => x !== 'Rate pending').map((x) => badge(x, 'pend'))) : null),
    h('span', { class: 'fin-row-side' }, l.rate_cents == null ? badge('Rate pending', 'pend') : money(l.rate_cents)));

  async function loadMore(): Promise<void> {
    const d = refresher.get().data; if (!d || !more.cursor) return;
    const cursor = more.cursor;
    if (tab === 'loads') { const p = await financeApi.loads(pq(), { cursor }); more.loads.push(...p.items); more.cursor = p.next_cursor; }
    else { const p = await financeApi.transactions(pq(), { cursor, category: filter.category || undefined, status: filter.status || undefined, q: filter.q || undefined }); more.tx.push(...p.items); more.cursor = p.next_cursor; }
    render();
  }

  async function addExpense(): Promise<void> {
    const p = refresher.get().data?.summary.period;
    if (await openExpenseDialog({ loadId: null, loadLabel: null, weekId: p?.week_id ?? null, estimates: [], defaultDate: p?.today ?? new Date().toISOString().slice(0, 10) })) void refresher.refresh(true);
  }
  function openEntry(e: Entry): void {
    if (e.load_id) { openDetail(e.load_id); return; }
    if (e.source === 'manual' && e.revision) void openExpenseDialog({ loadId: null, loadLabel: null, weekId: e.week_id, estimates: [], edit: e, defaultDate: e.posting_date }).then((ok) => { if (ok) void refresher.refresh(true); });
  }

  function openDetail(id: string): void {
    detail?.stop();
    const todayIso = refresher.get().data?.summary.period.today ?? new Date().toISOString().slice(0, 10);
    detail = createDetail({
      store: deps.store, getTruck: deps.getTruck, loadId: id, today: todayIso, readOnly,
      back: closeDetail, changed: () => void refresher.refresh(true),
      openWeek: (a) => { closeDetail(); kind = 'week'; anchor = a; reload(); },
    });
    detailHost.replaceChildren(detail.el);
    detailHost.hidden = false; main.hidden = true;
  }
  function closeDetail(): void { detail?.stop(); detail = null; detailHost.hidden = true; main.hidden = false; detailHost.replaceChildren(); void refresher.refresh(); }

  refresher.subscribe(render);
  return {
    el,
    open() { el.hidden = false; refresher.start(); render(); el.querySelector<HTMLElement>('h1')?.focus(); },
    close() { el.hidden = true; refresher.stop(); detail?.stop(); detail = null; detailHost.hidden = true; main.hidden = false; },
  };
}
