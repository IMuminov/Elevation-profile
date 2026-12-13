// Between loads (docs/WEEKS_TRIPS_PLAN.md §6.2 section 5): the business expense of running empty and waiting, then the
// week by the work (§4.7): Trips + Between loads − Other costs − Tank ± = Net. `betweenText` and `workRows` are pure.
import { usdCents } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Week } from '../work/types';
import { hoursText, milesText, pct, signedUsd, usdOr, WORDS } from './words';

/** Σ of the pieces' recorded time: "6 h 10 min · 2 h · 9 h 30 min"; `—` when a piece has no recording. */
function drivingIdleOff(pieces: Week['between']['pieces']): string {
  if (!pieces.length) return 'none';
  if (pieces.some((p) => p.time.movingS === null)) return `— ${WORDS.noRecording}${pieces.some((p) => p.time.movingS !== null) ? ' for part of it' : ''}`;
  const sum = (k: 'movingS' | 'idleS' | 'offS'): number => pieces.reduce((t, p) => t + (p.time[k] ?? 0), 0);
  return [sum('movingS'), sum('idleS'), sum('offS')].map((x) => hoursText(x / 3600)).join(' · ');
}

export function betweenText(w: Week): { label: string; value: string }[] {
  const b = w.between;
  const fuelEst = b.pieces.some((p) => p.fuel.gal !== null && p.fuel.measuredShare < 1);
  const idle = b.idleS;
  return [
    { label: 'Empty miles', value: b.emptyMiles === null ? '—' : `${milesText(b.emptyMiles)}${w.rates.emptyShare === null ? '' : ` · ${pct(w.rates.emptyShare)} of all miles`}` },
    { label: 'Hours', value: `${hoursText(b.hours)}${idle === null ? '' : ` · idle ${hoursText(idle / 3600)}`}` },
    { label: 'Driving · idle · engine off', value: drivingIdleOff(b.pieces) },
    { label: 'Fuel', value: usdOr(b.fuelUsd, fuelEst) },
    { label: 'Truck costs for the empty miles', value: usdOr(b.truckUsd) },
    { label: 'Fixed costs for the hours not on a load', value: usdOr(b.fixedUsd) },
  ];
}

/** The week by the work, as rows; null with the reason when a trip has no net (I8). */
export function workRows(w: Week): { rows: { label: string; value: string }[]; missing: string | null } {
  const v = w.work;
  if (!v) return { rows: [], missing: w.money.workMissing ?? 'a trip has no net yet' };
  return {
    missing: null,
    rows: [
      { label: 'Trips', value: signedUsd(v.tripsUsd) },
      { label: WORDS.between, value: signedUsd(-v.betweenUsd) },
      { label: 'Other costs', value: signedUsd(-v.otherCostsUsd) },
      { label: 'Tank', value: signedUsd(v.tankUsd) },
      { label: WORDS.net, value: signedUsd(v.netUsd).replace(/^\+/, '') },
    ],
  };
}

export function betweenSection(w: Week): HTMLElement {
  const b = w.between;
  const cost = h('div', { class: 'wk-between-cost' },
    h('span', { class: 'wk-between-v' }, b.costUsd === null ? '—' : usdOr(b.costUsd)),
    h('span', { class: 'wk-between-l' }, b.perLoadedMile === null ? 'the cost of running empty and waiting' : `adds ${usdCents(b.perLoadedMile)} to every loaded mile`));
  const work = workRows(w);
  const workGroup: HTMLElement = work.missing
    ? rowGroup([row({ title: 'By the work', subtitle: `— ${work.missing}`, value: '—' })], { heading: 'The week by the work' })
    : rowGroup(work.rows.map((r, i) => row({ title: r.label, value: r.value, tone: i === work.rows.length - 1 ? (w.work!.netUsd < 0 ? 'bad' : 'ok') : undefined })),
      { heading: 'The week by the work', note: 'Trips − between loads − other costs, plus what the tank gave: the same net as the paycheck.' });
  workGroup.classList.add('wk-work');
  return h('div', { class: 'wk-between' },
    rowGroup([...betweenText(w).map((r) => row({ title: r.label, value: r.value }))], { heading: WORDS.between, note: 'Deadhead, waiting and idling between two loads: a business expense of the week, in no trip.' }),
    cost, workGroup);
}
