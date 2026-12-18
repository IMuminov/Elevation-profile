// Weeks → Week, design B "Tiles" (owner, 2026-12-18), built to the mock-up: the stepper on one line; a big net tile
// with the week's net as a line along its bottom; six tiles two to a row; the week's trips as tiles; Where the gross
// went as a tile with one bar; Other costs and the pay statement as rows; Add a cost · Add a load · Data as pills.
// Every tile and row opens its detail (the sections the page had before) as a screen of its own. No per-hour figure.
// Wide pages (an iPad): two columns, the net and the tiles on the left, the trips and the money on the right.
import { waterfallChart } from '../chart/waterfall';
import { settlementSection } from '../finance-page/settlementView';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import { weekLabel } from '../loads/weeks';
import { COST_KIND_LABEL, kindOf, type CostStore } from '../money/costs';
import type { Settlement } from '../money/settlement';
import { usdCents, usdWhole } from '../money/summary';
import { weekWaterfall, type WaterfallRow } from '../money/waterfall';
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import { waitChip } from '../ui/waitChip';
import { mondayOfDate } from '../work/clock';
import type { Trip, Week, WorkModel } from '../work/types';
import { betweenSection } from './betweenSection';
import { cash, signedCash } from './cash';
import { weekFuelSection } from './fuelSection';
import { hoursBar } from './hoursBar';
import { milesSection } from './milesSection';
import { weekRoadSection } from './roadSection';
import { costsInWeek, otherCosts } from './otherCosts';
import { tripTile } from './tripTiles';
import { heroText } from './weekHero';
import { ringAt, runningNet, weekLineSvg } from './weekLine';
import { weekTiles, type TileId } from './weekTiles';
import { changeText, dayLabel, plural, WORDS } from './words';
import { wallToEpoch } from '../loads/time';
import { WORK } from '../config';

export interface WeekScreenDeps {
  model: WorkModel; index: number; now: number; wide: boolean;
  fillups: readonly Fillup[]; costs: CostStore; settlements: readonly Settlement[]; loads: readonly Load[];
  pick(i: number): void;
  openTrip(t: Trip, opener: HTMLElement): void;
  /** Pushes a detail screen over the page. */
  push(title: string, content: HTMLElement): void;
  /** A cost was saved on this date: show its week (the pushed screen closes). */
  onCostSaved(date: string): void;
  addCost(opener: HTMLElement): void;
  addLoad(opener: HTMLElement): void;
  openData(opener: HTMLElement): void;
}

/** ‹ This week · Dec 14 – 20 › */
function stepper(model: WorkModel, index: number, pick: (i: number) => void): HTMLElement {
  const w = model.weeks[index]!;
  const lab = weekLabel(w.key, model.today);
  const btn = (label: string, to: number, glyph: IconName): HTMLElement =>
    h('button', { type: 'button', class: 'wk-step-btn', 'aria-label': label, disabled: to < 0 || to >= model.weeks.length, onclick: () => pick(to) }, icon(glyph, 20));
  return h('div', { class: 'wk-step' }, btn('Older week', index + 1, 'chevronLeft'),
    h('div', { class: 'wk-step-label' }, h('strong', null, lab.name), h('span', null, ` · ${lab.range}`)),
    btn('Newer week', index - 1, 'chevronRight'));
}

function hero(w: Week, model: WorkModel, now: number): HTMLElement {
  const t = heroText(w, model.today);
  const start = wallToEpoch(w.key, 0, WORK.weekZone);
  const run = runningNet(w, start, now);
  const change = w.compare ? changeText(w.rates.netPerHour168, w.compare.netPerHour168, w.compare.weeks) : null;
  const pic = run ? h('div', { class: 'wk-hero-line' }, weekLineSvg(run), (() => { const p = ringAt(run); return h('span', { class: 'wk-hero-ring', style: { left: `min(${p.left.toFixed(2)}%, calc(100% - 11px))`, top: `${p.top.toFixed(2)}%` } }); })()) : null;
  const sub = [w.money.grossUsd > 0 ? `from ${cash(w.money.grossUsd)} gross` : null, t.refill].filter(Boolean).join(' · ');
  return h('section', { class: 'wk-hero', 'aria-label': `${t.caption} ${t.value}`, 'data-line': pic ? 'true' : null },
    h('div', { class: 'wk-hero-head' }, h('span', { class: 'wk-hero-cap' }, `${t.caption} · ${t.status}`), change ? h('span', { class: 'wk-chip-up', 'data-down': change.startsWith('−') ? 'true' : null }, change.replace(/ vs .*/, '')) : null),
    h('div', { class: 'wk-hero-value', 'data-tone': w.money.netUsd !== null && w.money.netUsd < 0 ? 'bad' : null }, w.money.netUsd === null ? '—' : cash(w.money.netUsd)),
    h('div', { class: 'wk-hero-sub' }, sub || plural(w.trips.length, 'trip')),
    t.waiting ? waitChip(t.waiting) : null,
    pic);
}

const FLOW_TONE: Record<string, string> = { cut: 'cut', fuel: 'fuel', tolls: 'tolls', fixed: 'fixed', truck: 'truck', maint: 'maint', oneoff: 'other', pending: 'pending', net: 'net' };

function grossTile(w: Week, open: (opener: HTMLElement) => void): HTMLElement | null {
  const rows = weekWaterfall(w.money);
  const parts = rows.filter((r): r is WaterfallRow & { usd: number } => (r.kind === 'cost' || r.kind === 'total') && r.usd !== null && r.usd > 0);
  if (!(w.money.grossUsd > 0) && !parts.length) return null;
  const sum = parts.reduce((s, r) => s + r.usd, 0);
  const legend = [...parts.filter((r) => r.kind === 'cost').sort((a, b) => b.usd - a.usd).slice(0, 3), ...parts.filter((r) => r.kind === 'total')];
  const btn: HTMLElement = h('button', { type: 'button', class: 'wk-tile wk-flow-tile', 'data-tile': 'flow', onclick: () => open(btn) },
    h('span', { class: 'wk-tile-head' }, h('span', { class: 'wk-tile-label' }, 'Where the gross went'), icon('chevronRight', 12)),
    h('span', { class: 'wk-tile-value' }, cash(w.money.grossUsd)),
    h('span', { class: 'wk-flow-bar', 'aria-hidden': 'true' }, ...parts.map((r) => h('span', { 'data-part': FLOW_TONE[r.id] ?? 'other', style: { flexGrow: String(r.usd / (sum || 1)) } }))),
    h('span', { class: 'wk-flow-key' }, ...legend.map((r) => h('span', { class: 'wk-flow-item' },
      h('span', { class: 'wk-flow-sw', 'data-part': FLOW_TONE[r.id] ?? 'other' }), h('span', { class: 'wk-flow-name' }, r.id === 'fuel' ? 'Fuel' : r.label), h('b', { 'data-net': r.kind === 'total' ? 'true' : null }, cash(r.usd))))));
  return btn;
}

/** The rates without a per-hour figure (owner, 2026-12-18). */
function ratesScreen(w: Week): HTMLElement {
  const r = w.rates, c = w.compare;
  const vs = (now: number | null, before: number | null | undefined): string | undefined => (c && before !== undefined ? changeText(now, before, c.weeks) ?? undefined : undefined);
  return h('div', { class: 'ns-content wk-detail wk-rates-screen' }, rowGroup([
    row({ title: 'Per mile, all miles', subtitle: vs(r.netPerMile, c?.netPerMile), value: r.netPerMile === null ? '—' : usdCents(r.netPerMile) }),
    row({ title: 'Gross per loaded mile', subtitle: vs(r.grossPerLoadedMile, c?.grossPerLoadedMile), value: r.grossPerLoadedMile === null ? '—' : usdCents(r.grossPerLoadedMile) }),
    row({ title: w.status === 'current' ? 'Per day so far' : 'Per day', value: r.netPerDay === null ? '—' : usdWhole(r.netPerDay) }),
    row({ title: 'Cost per mile', value: r.costPerMile === null ? '—' : usdCents(r.costPerMile) }),
    row({ title: 'Empty miles', value: r.emptyShare === null ? '—' : `${Math.round(r.emptyShare * 100)}%` }),
  ], { heading: 'Rates', note: c ? `Against the mean of the ${plural(c.weeks, 'week')} before.` : undefined }));
}

const pill = (label: string, name: IconName, fkey: string, on: (opener: HTMLElement) => void): HTMLElement => {
  const b: HTMLElement = h('button', { type: 'button', class: 'td-pill', 'data-fkey': fkey, onclick: () => on(b) }, icon(name, 17), h('span', null, label));
  return b;
};

export function weekScreen(d: WeekScreenDeps): HTMLElement {
  const { model, index, now } = d;
  const w = model.weeks[index]!;
  const start = wallToEpoch(w.key, 0, WORK.weekZone);
  const elapsedH = Math.min(Math.max((now - start) / 3_600_000, 0), 168);
  const screen = (cls: string, ...kids: (HTMLElement | null)[]): HTMLElement => h('div', { class: `ns-content wk-detail ${cls}` }, ...kids);
  const openTile = (id: TileId): void => {
    const title = { miles: 'Miles', fuel: 'Fuel', perMile: 'Rates', gross: 'Rates', hours: WORDS.hours168, between: WORDS.between }[id];
    const content = id === 'miles' ? screen('wk-miles-screen', milesSection(w), weekRoadSection(w))
      : id === 'fuel' ? screen('wk-fuel-screen', weekFuelSection(w, d.fillups, new Date(now)))
        : id === 'hours' ? screen('wk-hours-screen', hoursBar(w))
          : id === 'between' ? screen('wk-between-screen', betweenSection(w))
            : ratesScreen(w);
    d.push(title, content);
  };
  const earned = w.trips.reduce((s, t) => s + (t.money.earnedUsd ?? 0), 0);
  const trips = [...w.trips].sort((a, b) => Number(b.endTs === null && b.status !== 'booked') - Number(a.endTs === null && a.status !== 'booked') || (b.startTs ?? 0) - (a.startTs ?? 0));
  const tripsPart = h('section', { class: 'wk-part', 'aria-label': 'Trips this week' },
    h('h2', { class: 'wk-head' }, h('span', null, 'Trips this week'), w.trips.length ? h('span', { class: 'wk-head-r' }, `${w.trips.length} · ${cash(earned)} earned`) : null),
    w.trips.length ? h('div', { class: 'wk-ttiles' }, ...trips.map((t) => tripTile(t, now, model.profiles[t.id], d.openTrip))) : h('p', { class: 'ns-note' }, WORDS.noTrips));
  const s = d.settlements.find((x) => mondayOfDate(x.periodStart) === w.key);
  const costs = costsInWeek(d.costs.get(), w.key);
  const costSum = costs.reduce((a, x) => a + x.usd, 0);
  const kinds = [...new Set(costs.map((x) => COST_KIND_LABEL[kindOf(x)].toLowerCase()))].join(', ');
  const entry = { key: w.key, loads: w.trips.map((t) => t.load), money: w.money };
  const rowsCard = h('div', { class: 'td-rows wk-rows' },
    rowBtn('Other costs', costs.length ? kinds : 'none this week', costs.length ? signedCash(-costSum) : '$0', () => d.push('Other costs', screen('wk-costs-screen', otherCosts(w.key, d.costs, model.today, d.onCostSaved))), 'costs'),
    rowBtn('Pay statement', s ? `check ${dayLabel(wallToEpoch(s.checkDate, 720, WORK.weekZone))}` : 'from the carrier, after the week', s ? cash(s.netPayUsd) : 'Not yet', s ? () => d.push('Pay statement', screen('wk-statement-screen', settlementSection(s, entry, { today: model.today, loads: d.loads, fillups: d.fillups, costs: d.costs }))) : null, 'statement'));
  const flow = grossTile(w, () => d.push('Where the gross went', screen('wk-flow-screen', h('section', { class: 'ns-group wk-flow' }, waterfallChart({ rows: weekWaterfall(w.money), format: usdWhole, step: 1, title: w.money.grossUsd > 0 ? 'Where the gross went' : 'Costs so far' })))));
  const pills = h('div', { class: 'td-pills wk-pills', role: 'group', 'aria-label': 'Add' },
    pill(WORDS.addCost, 'receipt', 'add-cost', d.addCost), pill('Add a load', 'download', 'add-load', d.addLoad), pill(WORDS.data, 'list', 'data', d.openData));
  const older = model.weeks.slice(index + 1);
  const left = h('div', { class: 'wk-col2' }, hero(w, model, now), weekTiles({ week: w, older, elapsedH, open: (id) => openTile(id) }));
  const right = h('div', { class: 'wk-col2' }, tripsPart, flow, rowsCard, pills);
  return h('div', { class: 'wk-week', 'data-week': w.key }, stepper(model, index, d.pick), h('div', { class: d.wide ? 'wk-cols2 is-wide' : 'wk-cols2' }, left, right));
}

/** A row of the rows card (Today's look): title and a line under it, the value, a chevron; no `open`: not a button. */
function rowBtn(title: string, sub: string, value: string, open: ((b: HTMLElement) => void) | null, id?: string): HTMLElement {
  const kids = [h('span', { class: 'wk-row-text' }, h('span', { class: 'wk-row-title' }, title), h('span', { class: 'wk-row-sub' }, sub)), h('span', { class: 'wk-row-v', 'data-muted': open ? null : 'true' }, value)];
  if (!open) return h('div', { class: 'td-row wk-row', 'data-row': id ?? null }, ...kids);
  const b: HTMLElement = h('button', { type: 'button', class: 'td-row wk-row', 'data-row': id ?? null, onclick: () => open(b) }, ...kids, icon('chevronRight', 13));
  return b;
}
