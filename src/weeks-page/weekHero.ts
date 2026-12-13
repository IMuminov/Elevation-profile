// The week's hero (docs/WEEKS_TRIPS_PLAN.md §6.2 section 1): NET (NET SO FAR in the current week) big; "from $X
// gross · N trips · M loaded mi"; a status chip; a waiting chip when a trip has no rate; the current week's "after
// refilling ≈ $Y". `heroText` is pure.
import { daysCounted } from '../money/ledger';
import { usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { waitChip } from '../ui/waitChip';
import type { Week } from '../work/types';
import { milesText, plural, WORDS } from './words';

export interface HeroText { caption: string; value: string; sub: string; status: string; waiting: string | null; refill: string | null }

export function heroText(w: Week, today: string): HeroText {
  const m = w.money;
  const current = w.status === 'current';
  const status = w.status === 'current' ? `Day ${daysCounted(w.key, today)} of 7`
    : w.status === 'settled' ? `Settled · statement ${m.settlementId ?? ''}`.trim()
      : w.status === 'future' ? 'Ahead' : 'Closed · not settled';
  const sub = [m.grossUsd > 0 ? `from ${usdWhole(m.grossUsd)} gross` : null, plural(w.trips.length, 'trip'), `${milesText(w.miles.loaded)} loaded`].filter(Boolean).join(' · ');
  return {
    caption: current ? WORDS.netSoFar : WORDS.net,
    value: m.netUsd === null ? '—' : usdWhole(m.netUsd),
    sub, status,
    waiting: m.noRate > 0 ? `${plural(m.noRate, 'trip')} without a rate` : null,
    refill: current && m.netAfterRefillUsd !== null && Math.abs(m.netAfterRefillUsd - (m.netUsd ?? 0)) >= 0.5 ? `after refilling ≈ ${usdWhole(m.netAfterRefillUsd)}` : null,
  };
}

export function weekHero(w: Week, today: string): HTMLElement {
  const t = heroText(w, today);
  const net = w.money.netUsd;
  const el = hero({
    caption: t.caption, value: t.value, tone: net === null ? undefined : net < 0 ? 'bad' : 'ok',
    sub: t.sub, badge: t.waiting ? waitChip(t.waiting) : null,
  });
  el.classList.add('wk-hero');
  el.append(h('div', { class: 'wk-hero-foot' }, h('span', { class: 'wk-chip', 'data-week': w.status }, t.status), t.refill ? h('span', { class: 'wk-refill' }, t.refill) : null));
  return el;
}
