// Weeks → Data (docs/WEEKS_TRIPS_PLAN.md §6.5), pushed from the header: the sources the weeks and trips are read from.
// Fill-ups (the log, the MPG and price charts) · Recorded days (the Days list and Day screen, the bot check, file
// import) · Costs (weekly and per mile) · Statements · Mileage log. Nothing new is read off them here.
import { saveWithUndo } from '../ui/undo';
import { sharedOutbox } from '../sync/shared';
import { renderFillups } from '../fuel/fillupsView';
import type { FillupStore } from '../fuel/fillupStore';
import { costsView } from '../finance-page/costsView';
import { settlementSection, shortDate } from '../finance-page/settlementView';
import { searchPlaces } from '../geocode/photon';
import type { Load } from '../loads/api';
import { loadAuth } from '../loads/auth';
import { isNative } from '../native/bridge';
import { sharedMileage } from '../loads/mileage';
import { createMileageCard } from '../loads/mileageCard';
import { todayKey } from '../loads/weeks';
import type { CostStore } from '../money/costs';
import { mileageRateOf } from '../money/settled';
import type { SettlementStore } from '../money/settlement';
import { usdCents } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import { toast } from '../ui/toast';
import { auditWork } from '../work/audit';
import { auditText } from '../work/auditText';
import { mondayOfDate } from '../work/clock';
import type { LoadPlaces } from '../trip/loadLink';
import type { WorkModel } from '../work/types';

export interface DataDeps {
  stack: Stack;
  fillups: FillupStore;
  costs: CostStore;
  settlements: SettlementStore;
  model(): WorkModel;
  /** The loads' geocoded places (the audit's stop matching); none: that section lists every stop as `no place`. */
  places?(): readonly LoadPlaces[];
  loads(): Load[];
  today(): string;
  /** Reads the bot again (new fill-ups reach the store); true when it answered. */
  sync(): Promise<boolean>;
  showMap(): void;
  /** Where the login is: Weeks itself. */
  showLogin(): void;
  width(): number;
}

export type DataItem = 'fillups' | 'days' | 'costs' | 'statements' | 'mileage' | 'audit';

function fillupsScreen(d: DataDeps): HTMLElement {
  const box = h('div', { class: 'fp-fillups' });
  let week: string | null = null;
  let reached: boolean | null = null;
  const paint = (): void => {
    box.replaceChildren(renderFillups({
      fillups: d.fillups.all(), syncedAt: d.fillups.syncedAt(), botReached: reached, now: new Date(), loggedIn: loadAuth() !== null, openLoads: d.showLogin,
      onAdd: (opener) => { void import('../entry/fuelSheet').then((m) => m.openFuelSheet({ opener })); },
      onDelete: (f) => { void saveWithUndo(sharedOutbox(), { kind: 'fuelup.delete', path: `/fuelups/${encodeURIComponent(f.id)}/delete`, body: {}, message: 'Fill-up deleted', undone: 'Fill-up kept' }); },
      weekKey: week, onWeek: (k) => { week = k === todayKey(Date.now()) ? null : k; paint(); },
    }));
  };
  paint();
  // an entry made in the app (or a deleted one) shows at once; the subscription ends when the screen is gone
  const off = d.fillups.subscribe(() => { if (box.isConnected) paint(); else off(); });
  void d.sync().then((ok) => { reached = ok; paint(); }, () => { reached = false; paint(); });
  return h('div', { class: 'ns-content' }, box);
}

function daysScreen(d: DataDeps): HTMLElement {
  const box = h('div', { class: 'ns-content wk-days' }, h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading the recorded days' }, h('span'), h('span')));
  // the Days list, the Day screen and the file import are their own chunks: read when this screen is opened
  void Promise.all([import('../trip/daysView'), import('../trip/recordedView'), import('../trip/tripStore')]).then(([dv, rv, ts]) => {
    const store = ts.sharedTripStore();
    const recorder = rv.createRecordedView({ store, showMap: d.showMap, showLoads: d.showLogin, notify: (t) => toast(t, { type: 'info' }) });
    const days = dv.createDaysView({
      store, fillups: d.fillups, loads: async () => d.loads(), search: (q) => searchPlaces(q), showMap: d.showMap,
      stack: d.stack, width: d.width, importFiles: () => recorder.pickFiles(), checkBot: () => { void recorder.readBot(); },
    });
    const actions = rowGroup([
      row({ title: 'Import files', subtitle: 'The exported CSVs or the Share zip', icon: 'upload', onClick: () => recorder.pickFiles() }),
      ...(loadAuth() || isNative() ? [row({ title: 'Check the bot', subtitle: 'Read the days the phone uploaded', icon: 'download', onClick: () => { void recorder.readBot(); } })] : []),
    ], { heading: 'Add days', note: 'Days recorded by the Trip Logger phone. Saved on this device.' });
    box.replaceChildren(days.el, actions, h('h2', { class: 'ns-group-title' }, 'Recorded days'), recorder.el, recorder.input);
    recorder.refresh();
    days.controller.sync();
  }, () => { box.replaceChildren(h('p', { class: 'ns-note', role: 'alert' }, 'The recorded days could not load.')); });
  return box;
}

function statementsScreen(d: DataDeps): HTMLElement {
  const list = d.settlements.all();
  if (!list.length) return h('div', { class: 'ns-content' }, h('p', { class: 'ns-note' }, 'No pay statement yet. They are typed into the bot when they arrive.'));
  const model = d.model();
  return h('div', { class: 'ns-content' }, rowGroup(list.map((s) => {
    const r: HTMLElement = row({
      title: `Settlement ${s.id}`, subtitle: `pay week ${shortDate(s.periodStart)} – ${shortDate(s.periodEnd)} · ${s.loads.length} load${s.loads.length === 1 ? '' : 's'}`,
      value: usdCents(s.netPayUsd), tone: 'ok',
      onClick: () => {
        const w = model.weeks.find((x) => x.key === mondayOfDate(s.periodStart));
        if (!w) return;
        const entry = { key: w.key, loads: w.trips.map((t) => t.load), money: w.money };
        d.stack.push({ title: `Settlement ${s.id}`, backLabel: 'Statements', content: h('div', { class: 'ns-content' }, settlementSection(s, entry, { today: d.today(), loads: d.loads(), fillups: d.fillups.all(), costs: d.costs })) });
      },
    });
    return r;
  }), { heading: 'Pay statements' }));
}

function mileageScreen(d: DataDeps): HTMLElement {
  const card = createMileageCard({ store: sharedMileage(), isOpen: true, onToggle: () => undefined });
  card.update(d.loads(), Date.now());
  return h('div', { class: 'ns-content' }, card.el);
}

/** Costs: drawn again whenever they change (a saved sheet), while the screen is open. */
function costsScreen(d: DataDeps): HTMLElement {
  const box = h('div', { class: 'ns-content' });
  const paint = (): void => { box.replaceChildren(costsView(d.costs, mileageRateOf(d.settlements.all()))); };
  paint();
  const off = d.costs.subscribe(() => { if (box.isConnected) paint(); else off(); });
  return box;
}

/** The audit of the work model on this device's data (Part 13): text with no dollar amount or load number, to copy. */
function auditScreen(d: DataDeps): HTMLElement {
  const now = Date.now();
  const text = auditText(auditWork(d.model(), now, d.places?.() ?? []), new Date(now).toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
  const pre = h('pre', { class: 'wk-audit', tabindex: '0', 'aria-label': 'The audit report' }, text);
  const btn = h('button', { type: 'button', class: 'fin-btn fin-primary', onclick: () => {
    void navigator.clipboard.writeText(text).then(() => true, () => false).then((ok) => {
      if (ok) { toast('Copied.', { type: 'success' }); return; }
      const range = document.createRange();
      range.selectNodeContents(pre);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      toast('Could not copy automatically. The text is selected: copy it by hand.', { type: 'error' });
    });
  } }, 'Copy the report');
  return h('div', { class: 'ns-content' },
    h('p', { class: 'ns-note' }, 'Checks the weeks and trips on this device’s data. Trips are T1, T2… in order; differences are percentages. No dollar amount, load number or place is in it, so it can be shared.'),
    btn, pre);
}

const ITEMS: readonly { id: DataItem; title: string; sub: string }[] = [
  { id: 'fillups', title: 'Fill-ups', sub: 'the log, MPG and price charts' },
  { id: 'days', title: 'Recorded days', sub: 'the Trip Logger’s days, the bot check, file import' },
  { id: 'costs', title: 'Costs', sub: 'weekly and per mile' },
  { id: 'statements', title: 'Statements', sub: 'the carrier’s pay statements' },
  { id: 'mileage', title: 'Mileage log', sub: 'the truck’s miles against the loads' },
  { id: 'audit', title: 'Audit', sub: 'check the weeks and trips; a report to copy' },
];

/** Pushes one source's screen (also opened straight from elsewhere: a trip's "Open the recorded days"). */
export function openData(d: DataDeps, item: DataItem): void {
  const it = ITEMS.find((x) => x.id === item)!;
  const content = item === 'fillups' ? fillupsScreen(d) : item === 'days' ? daysScreen(d) : item === 'costs' ? costsScreen(d)
    : item === 'statements' ? statementsScreen(d) : item === 'audit' ? auditScreen(d) : mileageScreen(d);
  d.stack.push({ title: it.title, backLabel: 'Data', content });
}

export function dataScreen(d: DataDeps): HTMLElement {
  return h('div', { class: 'ns-content wk-data' }, rowGroup(ITEMS.map((it) => row({ title: it.title, subtitle: it.sub, onClick: () => openData(d, it.id) })),
    { note: 'The sources the weeks and trips are read from.' }));
}
