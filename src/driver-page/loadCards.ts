// Past loads, loads ahead, and the loads not counted.
import { dur, labelText, num, when } from '../driver/words';
import { h } from '../ui/dom';
import type { Trip } from '../work/types';
import { aheadTrips, lane, pastGuessText, pastTrips, plainArrival, PLACE_WORDS, tripDay } from './lines';
import { card, content, emptyCard, line } from './parts';
import type { Snapshot } from './session';

function band(s: Snapshot, t: Trip): HTMLElement | null {
  const label = s.view.labels.get(t.id);
  if (!label) return s.parts.bands ? line('No tightness label: the delivery time or the miles are missing.', 'hb-muted') : null;
  const text = labelText(label, s.parts.units);
  return h('p', { class: 'hb-band' }, h('span', { class: 'hb-pill', 'data-band': label.band }, text.word), h('span', { class: 'hb-muted' }, text.detail));
}

const noScale = (s: Snapshot): HTMLElement | null => (s.parts.bands ? null : line('Tightness numbers are not set, so no load is called Tight or Relaxed.', 'hb-note'));

function pastCard(s: Snapshot, t: Trip): HTMLElement {
  const r = s.view.onTime.get(t.id);
  const guess = s.view.reportCard.predictions.find((p) => p.loadId === t.id);
  const guessText = guess && s.parts.prefs.on ? pastGuessText(guess, t.load.delivery) : null;
  const el = card(lane(t), tripDay(t), band(s, t),
    r ? h('p', { class: 'hb-result', 'data-tone': r.delivery.outcome === 'late' ? 'bad' : 'ok' }, r.text)
      : line('No recorded arrival, so on time or late is not known.', 'hb-muted'),
    r?.pickup ? line(`At the shipper: ${r.pickup.outcome === 'late' ? `late ${dur(r.pickup.afterDeadlineS)}` : r.pickup.outcome === 'early' ? `early by ${dur(r.pickup.afterTargetS)}` : 'on time'}.`, 'hb-muted') : null,
    guessText ? line(guessText, 'hb-muted') : null);
  el.dataset.load = t.id;
  return el;
}

export function pastScreen(s: Snapshot): HTMLElement {
  const trips = pastTrips(s.parts.model.trips);
  return content(noScale(s), ...(trips.length ? trips.map((t) => pastCard(s, t)) : [emptyCard('No finished loads yet.')]));
}

function step(n: number, title: string, ...lines: (string | null)[]): HTMLElement {
  return h('li', null, h('span', { class: 'hb-step', 'aria-hidden': 'true' }, String(n)),
    h('div', null, h('strong', null, title), ...lines.filter((x): x is string => x !== null).map((x) => line(x))));
}

const loadingText = ([lo, hi]: [number, number]): string =>
  dur(lo) === dur(hi) ? `Loading usually takes about ${dur(lo)}.` : `Loading usually takes ${dur(lo)} to ${dur(hi)}.`;

function aheadCard(s: Snapshot, t: Trip): HTMLElement {
  const p = s.view.predictions.get(t.id);
  const status = t.status === 'loaded' ? 'On the road' : t.status === 'at-pickup' ? 'At the shipper' : t.status === 'at-delivery' ? 'At the receiver' : 'Booked';
  const el = card(lane(t), status, band(s, t));
  el.dataset.load = t.id;
  if (!p) {
    el.append(line('You are at the receiver, so there is no arrival left to work out.', 'hb-muted'));
    return el;
  }
  const { pickup, delivery } = t.load;
  if (!s.parts.prefs.on) {
    const plain = plainArrival(t, p, s.parts.now);
    el.append(line('Your habits are off, so this is the plain estimate.', 'hb-muted'),
      plain ? line(`${dur(plain.driveS)} of driving at your cruising speed, no stops. Arrival ${when(plain.arriveTs, delivery)}.`) : line('Not enough is known to work out an arrival.'));
    return el;
  }
  const { shipper } = p;
  el.append(h('ol', { class: 'hb-steps' },
    step(1, 'Shipper',
      shipper.arriveTs !== null && t.status !== 'loaded' ? `Get there ${when(shipper.arriveTs, pickup)}.` : null,
      shipper.leaveTs === null ? 'No pickup time to start from.' : `Leave ${when(shipper.leaveTs, pickup)}${shipper.beforeLoading ? ' (time for loading is not learned yet)' : ''}.`,
      shipper.often && t.status !== 'loaded' ? loadingText(shipper.often) : null),
    step(2, 'On the road',
      p.arrivalTs === null ? null : `Arrival ${when(p.arrivalTs, delivery)}.`,
      p.range ? `Most likely between ${when(p.range[0], delivery)} and ${when(p.range[1], delivery)}.` : null,
      p.text),
    step(3, 'Receiver', p.freeAtTs === null ? 'When you are free again is not learned yet.' : `Free again about ${when(p.freeAtTs, delivery)}.`)));
  const idle = p.idle;
  if (idle && idle.places.length) {
    el.append(h('div', { class: 'hb-idle' },
      line(`Stopped about ${dur(idle.stoppedS)}. Engine running about ${dur(idle.idleS)}, about ${num(idle.gallons, 1)} gallons.`),
      h('ul', null, ...idle.places.map((x) => h('li', null, h('span', null, PLACE_WORDS[x.place]),
        h('span', { class: 'hb-muted' }, `${dur(x.stoppedS)} stopped${x.idleS === null ? ', engine not learned yet' : `, engine on ${dur(x.idleS)}`}`)))),
      idle.complete ? null : line('The gallons leave out the places not learned yet.', 'hb-muted')));
  }
  return el;
}

export function aheadScreen(s: Snapshot): HTMLElement {
  const trips = aheadTrips(s.parts.model.trips);
  return content(noScale(s), ...(trips.length ? trips.map((t) => aheadCard(s, t)) : [emptyCard('No loads ahead.')]));
}

export function skippedScreen(s: Snapshot): HTMLElement {
  const by = new Map(s.parts.model.trips.map((t) => [t.id, t]));
  const items = s.view.skipped.flatMap((x) => {
    const t = by.get(x.loadId);
    return t ? [h('div', { class: 'ns-row' }, h('span', { class: 'ns-row-text' }, h('span', { class: 'ns-row-title' }, lane(t)), h('span', { class: 'ns-row-sub' }, tripDay(t)), h('span', { class: 'hb-reason' }, x.reason)))] : [];
  });
  return content(line('These finished loads teach nothing, for the reason shown.', 'ns-note'),
    items.length ? h('div', { class: 'ns-list' }, ...items) : emptyCard('Every finished load was counted.'));
}
