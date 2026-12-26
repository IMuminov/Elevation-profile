// Fuel of a week (docs/WEEKS_TRIPS_PLAN.md §6.2 section 9) and of a trip (§6.3 section 9). A week: what was bought
// (a row per fill-up, each opens its sheet), what was burned on loads and between loads, MPG, idle and the tank line.
// A trip: gallons, dollars, MPG, how much is measured, the fill-ups made during it, idle. The texts are pure.
import { openFillup } from '../fuel/fillupsView';
import { fillupTotals, placeText, usd, whenLabel, type Fillup } from '../fuel/fillups';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { FuelShare, Trip, Week } from '../work/types';
import { approx, galText, hoursText, pct, plural, usdOr, WORDS } from './words';
import { TRIP } from '../config';
import { divergingBars } from '../chart/divergingBars';
import { causeRows } from '../trip/causeBars';
import { fmtGal } from '../trip/modelText';

/** "Measured · 2 fill-ups" / "82 % measured" / "Estimate until the next fill-up" (§6.3 section 9). */
export function measuredChip(f: FuelShare, fillups: number): string {
  if (f.gal === null) return 'Not known yet';
  if (f.measuredShare >= 1 - 1e-9) return `Measured · ${plural(fillups, 'fill-up')}`;
  if (f.dateOnly) return 'Estimate · a fill-up has no time';
  if (f.measuredShare <= 0) return 'Estimate until the next fill-up';
  return `${pct(f.measuredShare)} measured`;
}

/** The tank line (§4.7): what the week burned against what it bought. */
export function tankLine(w: Week): string | null {
  const d = w.money.tankDeltaUsd;
  if (d === null || Math.abs(d) < 0.5) return null;
  if (d > 0 && w.trips.some((t) => t.status === 'booked')) return `With the loads still to be driven, the week burns ≈ ${usdWhole(d)} more than you have bought so far.`;
  return d > 0
    ? `You burned ≈ ${usdWhole(d)} more than you bought: it comes out of next week's first fill-up.`
    : `You bought ≈ ${usdWhole(-d)} more than you burned: it is in the tank for next week.`;
}

export function weekFuelRows(w: Week, fillups: readonly Fillup[]): { label: string; value: string }[] {
  const f = w.fuel;
  const mine = fillups.filter((x) => f.fillupIds.includes(x.id));
  const tot = fillupTotals(mine);
  const onLoads = w.trips.filter((t) => t.status !== 'booked');
  const loadsGal = onLoads.every((t) => t.fuel.gal !== null) ? onLoads.reduce((s, t) => s + t.fuel.gal!, 0) : null;
  const loadsUsd = onLoads.every((t) => t.fuel.usd !== null) ? onLoads.reduce((s, t) => s + t.fuel.usd!, 0) : null;
  const estOf = (xs: readonly FuelShare[]): boolean => xs.some((x) => x.gal !== null && x.measuredShare < 1);
  const est = estOf(onLoads.map((t) => t.fuel)), betweenEst = estOf(w.between.pieces.map((p) => p.fuel));
  return [
    { label: 'Bought', value: tot.count ? `${plural(tot.count, 'fill-up')} · ${galText(tot.gallons)} · ${usdCents(tot.spendUsd)}` : 'no fill-up this week' },
    { label: 'Mean price', value: tot.avgPrice === null ? '—' : `${usdCents(tot.avgPrice)}/gal${tot.savedUsd > 0 ? ` · saved ${usdCents(tot.savedUsd)} against the pump` : ''}` },
    { label: 'Burned on loads', value: loadsGal === null ? '—' : `${approx(est)}${galText(loadsGal)} · ${usdOr(loadsUsd, est)}` },
    { label: 'Burned between loads', value: w.between.fuelGal === null ? (w.between.pieces.length ? '—' : 'none') : `${approx(betweenEst)}${galText(w.between.fuelGal)} · ${usdOr(w.between.fuelUsd, betweenEst)}` },
    { label: 'MPG', value: f.mpg === null ? '—' : `${approx(f.mpg.est)}${f.mpg.v.toFixed(1)}` },
    { label: 'Idle', value: f.idleS === null ? '— no engine hours or recording' : `${hoursText(f.idleS / 3600)} · ${f.idleGal === null ? '—' : galText(f.idleGal)} · ${usdOr(f.idleUsd, true)}` },
    { label: 'Idle on loads · between loads', value: idleSplit(onLoads.map((t) => t.fuel.idleS), w.between.idleS) },
  ];
}

/** "4 h 10 min · 6 h 30 min": the idle of the week's trips and of its gap pieces; `—` for a part with none known. */
function idleSplit(trips: readonly (number | null)[], between: number | null): string {
  const known = trips.filter((x): x is number => x !== null);
  const onLoads = known.length ? hoursText(known.reduce((t, x) => t + x, 0) / 3600) : '—';
  return `${onLoads} · ${between === null ? '—' : hoursText(between / 3600)}`;
}

export function weekFuelSection(w: Week, fillups: readonly Fillup[], now: Date): HTMLElement {
  const mine = fillups.filter((x) => w.fuel.fillupIds.includes(x.id));
  const rows = mine.map((x) => {
    const r: HTMLElement = row({ title: placeText(x.location), subtitle: whenLabel(x, now), value: usd(x.totalUsd), valueSub: galText(x.gallons), subTone: 'muted', onClick: () => openFillup(x, now, r) });
    return r;
  });
  const tank = tankLine(w);
  const notes = w.fuel.notes.map((n) => h('p', { class: 'ns-note', 'data-level': n.level }, n.text, n.fix ? ` ${n.fix}.` : ''));
  return h('div', { class: 'wk-fuel' },
    rowGroup(weekFuelRows(w, fillups).map((r) => row({ title: r.label, value: r.value })), { heading: 'Fuel', note: tank ?? undefined }),
    rows.length ? rowGroup(rows, { heading: 'Fill-ups this week' }) : null, ...notes);
}

export function tripFuelRows(t: Trip): { label: string; value: string }[] {
  const f = t.fuel;
  const est = f.gal !== null && f.measuredShare < 1;
  return [
    { label: 'Fuel', value: f.gal === null ? '— not known yet' : `${approx(est)}${galText(f.gal)} · ${usdOr(f.usd, est)}` },
    { label: 'How sure', value: measuredChip(f, f.fillupIds.length) },
    { label: 'MPG', value: f.mpg === null ? '—' : `${approx(est)}${f.mpg.toFixed(1)}` },
    { label: 'Idle', value: f.idleS === null ? '— no engine hours or recording' : `${hoursText(f.idleS / 3600)} · ${f.idleGal === null ? '—' : galText(f.idleGal)} · ${usdOr(f.idleUsd, true)}` },
    { label: 'Where the fuel went', value: f.parts ? 'the fuel model over the trip’s recorded days, below' : `— ${WORDS.waitsForDays}` },
  ];
}

/** §6.3 section 9: what each cause cost or saved against the baseline, the model's parts scaled to the trip's gallons. */
export function fuelWentChart(t: Trip): HTMLElement | null {
  const p = t.fuel.parts;
  if (!p || !(p.total > 0)) return null;
  const perGal = t.fuel.gal !== null && t.fuel.usd !== null && t.fuel.gal > 0 ? t.fuel.usd / t.fuel.gal : null;
  return divergingBars({
    title: 'Where the fuel went',
    rows: causeRows({ parts: p, price: perGal === null ? null : { perGal, label: 'the trip’s fuel' } }),
    sides: ['Saved', 'Extra'],
    speak: (g) => `${fmtGal(g)} gallons`,
    empty: 'No causes to show.',
    note: `Against the baseline of ${fmtGal(p.baseline)} gal: the same miles on a flat road, in still air, at ${TRIP.model.targetGpsMph} mph at most. The fuel model's split of the trip's ${galText(p.total)}.`,
  });
}

export function tripFuelSection(t: Trip, fillups: readonly Fillup[], now: Date): HTMLElement {
  const during = fillups.filter((x) => t.fuel.fillupIds.includes(x.id));
  const rows = during.map((x) => {
    const r: HTMLElement = row({ title: placeText(x.location), subtitle: whenLabel(x, now), value: usd(x.totalUsd), onClick: () => openFillup(x, now, r) });
    return r;
  });
  return h('div', { class: 'wk-fuel' },
    rowGroup(tripFuelRows(t).map((r) => row({ title: r.label, value: r.value })), { heading: 'Fuel', note: t.fuel.pendingGal > 0 ? 'Final at the next full fill-up.' : undefined }),
    fuelWentChart(t),
    rows.length ? rowGroup(rows, { heading: 'Fill-ups it was measured by' }) : null);
}
