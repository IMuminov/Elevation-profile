// The driving facts by group, and how close the arrival times were.
import type { Method } from '../driver/arrival';
import type { Fact, FactGroup } from '../driver/facts/kit';
import { BAND_NAMES, BAND_ORDER, loadsWord, num } from '../driver/words';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import type { Units } from '../util/units';
import { bars, METHOD_ORDER, METHOD_WORDS, scoreText } from './lines';
import { card, content, emptyCard, line } from './parts';
import type { Snapshot } from './session';

const learned = (g: FactGroup): number => g.facts.filter((f) => f.learned).length;

function factItem(f: Fact, units: Units): HTMLElement {
  const xs = bars(f, units);
  return h('div', { class: 'hb-fact', 'data-learned': String(f.learned) }, h('h3', null, f.label), line(f.text),
    xs.length > 1 ? h('details', null, h('summary', null, 'Show the chart'),
      h('ul', { class: 'hb-bars' }, ...xs.map((x) => h('li', null, h('span', null, x.label), h('span', { class: 'hb-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.round(x.share * 100)}%` } })), h('span', null, x.text))))) : null);
}

export function factsScreen(s: Snapshot, stack: Stack): HTMLElement {
  const groups = s.view.facts.filter((g) => g.facts.length);
  const open = (g: FactGroup): void => stack.push({ title: g.title, backLabel: 'Facts', content: content(h('div', { class: 'ns-list' }, ...g.facts.map((f) => factItem(f, s.parts.units)))) });
  return content(groups.length ? rowGroup(groups.map((g) => {
    const r = row({ title: g.title, subtitle: `${num(learned(g))} of ${num(g.facts.length)} learned`, onClick: () => open(g) });
    r.dataset.group = g.id;
    return r;
  })) : emptyCard('Nothing to show yet.'));
}

export function reportScreen(s: Snapshot): HTMLElement {
  const { overall, byBand, idle } = s.view.reportCard;
  const block = (title: string, scores: Record<Method, { loads: number; offByS: number | null; leansS: number | null }>): HTMLElement =>
    card(title, null, ...METHOD_ORDER.filter((m) => scores[m].loads > 0).map((m) => h('div', { class: 'hb-score' },
      h('strong', null, METHOD_WORDS[m]), line(scoreText(scores[m])), line(`From ${loadsWord(scores[m].loads)}.`, 'hb-muted'))));
  const bands = BAND_ORDER.flatMap((b) => { const x = byBand[b]; return x && x.arrival.loads > 0 ? [block(`${BAND_NAMES[b]} loads`, x)] : []; });
  const scored = METHOD_ORDER.some((m) => overall[m].loads > 0);
  return content(
    line('Each past load is guessed again, using only what was known when you left the shipper, then compared with when you got there.', 'ns-note'),
    scored ? block('All loads', overall) : emptyCard('Not enough finished loads to check yet.'),
    ...bands,
    card('Idle time between fill-ups', null, ...(idle.intervals > 0 ? [line(scoreText(idle)), line(`Checked against the engine hours on the dash, ${num(idle.intervals)} times.`, 'hb-muted')] : [line('Not enough fill-ups with engine hours to check yet.', 'hb-muted')])));
}
