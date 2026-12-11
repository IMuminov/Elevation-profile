// Insights and money in the Trips view (PLAN Part 10): a card per week, a card per load, and the costs the owner types.
// Model figures are tagged Estimated, fill-up figures Measured, typed ones Entered.
import { LOADS_UI, TRIP } from '../config';
import { weekLabel } from '../loads/weeks';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import { FIXED_KEYS, FIXED_LABEL, parseUsd, type CostSettings } from '../money/costs';
import { weekSentence, type LoadInsight, type WeekInsight } from './insights';

type Kind = 'measured' | 'estimated' | 'entered' | 'loadboard';
const TAG_TEXT: Record<Kind, string> = { measured: 'Measured', estimated: 'Estimated', entered: 'Entered', loadboard: 'Load board' };
// the load board's figures use the "entered" look: typed by a person, not measured or modelled here
const tag = (k: Kind) => h('b', { class: `tr-tag tr-${k === 'loadboard' ? 'entered' : k}` }, TAG_TEXT[k]);
const fromFills = (share: number): string => (share >= 0.005 ? ` · ${Math.round(share * 100)} % scaled to your fill-ups` : ' · model only (no usable fill-up interval)');
const usd0 = (v: number | null): string => (v === null ? '—' : `$${Math.round(v).toLocaleString('en-US')}`);
const usd2 = (v: number | null): string => (v === null ? '—' : `$${v.toFixed(2)}`);
const mil = (v: number): string => `${Math.round(v).toLocaleString('en-US')} mi`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function rows(list: Array<[string, string, Kind | null]>): HTMLElement {
  return h('dl', { class: 'tr-kv' }, list.flatMap(([k, v, t]) => [h('dt', null, k), h('dd', null, v, t ? ' ' : '', t ? tag(t) : null)]));
}

function weekCard(w: WeekInsight, today: string): HTMLElement {
  const lab = weekLabel(w.key, today);
  const c = w.costs;
  const list: Array<[string, string, Kind | null]> = [
    ['Miles driven', `${mil(w.miles)} (GPS)`, 'measured'],
    ['Loaded / empty', `${mil(w.loadedMiles)} loaded, ${mil(w.deadheadMiles)} empty${w.unknownMiles > 0.5 ? `, ${mil(w.unknownMiles)} load unknown` : ''} (from the stops matched to your loads)`, 'estimated'],
    ['Fuel', `${w.gal.toFixed(1)} gal${c?.fuel != null ? ` · ${usd0(c.fuel)} at ${usd2(w.pricePerGal)}/gal` : ' · no fill-up price yet'}${fromFills(w.measuredShare)}`, 'estimated'],
  ];
  if (w.measured) list.push(['Fill-up log', `${w.measured.mpg.toFixed(2)} mpg over ${plural(w.measured.n, 'interval')} ending this week (${w.measured.gallons.toFixed(1)} gal)`, 'measured']);
  if (c) {
    list.push(['DEF', usd0(c.def), 'estimated'], ['Tolls', usd0(c.tolls), 'entered'], ['Maintenance reserve', usd0(c.maint), 'entered'],
      ['Fixed costs', `${usd0(c.fixed)} (${w.fixedDays === TRIP.costs.daysPerWeek ? 'the whole week' : `${plural(w.fixedDays, 'day')} of ${TRIP.costs.daysPerWeek} so far`})`, 'entered'], ['Total cost', usd0(c.total), 'estimated']);
  }
  if (w.costPerMile !== null) list.push(['Cost per mile', `${usd2(w.costPerMile)} over all miles`, 'estimated']);
  if (w.breakEvenPerLoadedMile !== null) list.push(['Break-even rate', `${usd2(w.breakEvenPerLoadedMile)} per loaded mile (${usd2(w.breakEvenPerMile)} per mile counting empty miles)`, 'estimated']);
  if (w.revenue) list.push(['Loads delivered', `${usd0(w.revenue.usd)} after the ${LOADS_UI.companyCutPercent} % company cut (${usd0(w.revenue.grossUsd)} gross) from ${plural(w.revenue.loads, 'load')}${w.revenue.perLoadedMile !== null ? ` · ${usd2(w.revenue.perLoadedMile)} per loaded mile of those loads` : ''}`, 'loadboard']);
  const kids: Array<HTMLElement | null> = [
    h('h3', { class: 'tr-date' }, `${lab.name} · ${lab.range}`, h('span', { class: 'tr-meta' }, ` · ${plural(w.days, 'day')} recorded`)),
    h('p', { class: 'tr-week-text' }, tag('estimated'), ' ', weekSentence(w)),
    rows(list),
  ];
  if (w.idle.unknownGal > 0.05) kids.push(h('p', { class: 'tr-hint' }, `Idle is a range: up to ${w.idle.unknownGal.toFixed(1)} gal more if the stops with unknown engine state were idling.`));
  if (w.breakEvenPerLoadedMile !== null && w.revenue?.perLoadedMile != null) {
    const gap = w.revenue.perLoadedMile - w.breakEvenPerLoadedMile;
    kids.push(h('p', { class: `tr-week-gap${gap < 0 ? ' tr-flag' : ''}` }, gap < 0 ? '⚑ ' : '', `Loads delivered this week paid ${usd2(Math.abs(gap))} per loaded mile ${gap < 0 ? 'under' : 'over'} the break-even rate.`));
  }
  if (!w.costs?.fixed && FIXED_KEYS.length) kids.push(h('p', { class: 'tr-hint' }, 'Fixed costs are 0 until you enter them below, so the cost per mile is not complete.'));
  return h('article', { class: 'tr-wf', 'aria-label': `Week ${lab.range}` }, ...kids.filter((x): x is HTMLElement => x !== null));
}

export function renderWeeks(weeks: readonly WeekInsight[], today: string): HTMLElement {
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Weekly insights' },
    h('h2', { class: 'fp-card-title' }, 'Week and money'),
    h('p', { class: 'tr-hint' }, 'Fuel is your fill-ups\' measured gallons where a usable fill-up interval covers the time, split by the model (Estimated); elsewhere the model alone. It is priced at your fill-ups. Costs you typed below are Entered; rates come from the load board. MPG is on ground miles; each cause is removed in turn from the as-driven fuel, so the losses add up to the gap to the baseline.'),
    ...(weeks.length ? weeks.map((w) => weekCard(w, today)) : [h('p', { class: 'tr-empty' }, 'Pick days with driving to see the week.')]));
}

function loadCard(l: LoadInsight, setToll: (id: string, usd: number | null) => void): HTMLElement {
  const id = `tr-toll-${l.loadId}`;
  const input = h('input', { type: 'text', inputmode: 'decimal', id, class: 'tr-input', value: l.tolls ? String(l.tolls) : '', placeholder: '0' }) as HTMLInputElement;
  input.addEventListener('change', () => {
    const r = parseUsd(input.value);
    if (!r.ok) { toast(r.error, { type: 'error' }); input.value = l.tolls ? String(l.tolls) : ''; return; }
    setToll(l.loadId, r.value);
  });
  const miles = l.loadedMiles + l.deadheadMiles;
  const list: Array<[string, string, Kind | null]> = [
    ['Miles', `${mil(l.loadedMiles)} loaded + ${mil(l.deadheadMiles)} empty before it (GPS)`, 'measured'],
    ['Fuel', `${l.gal.toFixed(1)} gal${l.fuel !== null ? ` · ${usd0(l.fuel)} at ${usd2(l.pricePerGal)}/gal` : ''}${fromFills(l.measuredShare)}`, 'estimated'],
    ['DEF', usd0(l.def), 'estimated'], ['Maintenance reserve', usd0(l.maint), 'entered'],
    ['Rate', l.rate === null ? 'not on the load' : usd0(l.rate), l.rate === null ? null : 'loadboard'],
  ];
  if (l.cut !== null) list.push([`Company cut (${LOADS_UI.companyCutPercent} %)`, usd0(l.cut), 'loadboard']);
  if (l.net !== null) list.push(['Net after the cut, those and tolls', usd0(l.net), 'estimated'], ['Per mile', `${usd2(l.netPerMile)} (${usd2(l.netPerLoadedMile)} per loaded mile)`, 'estimated'], ['Per hour', `${usd2(l.netPerHour)} over ${(l.hours).toFixed(1)} h`, 'estimated']);
  return h('article', { class: 'tr-wf', 'aria-label': `Load ${l.loadNo ?? l.loadId}` },
    h('h3', { class: 'tr-date' }, `Load ${l.loadNo ?? l.loadId}`, h('span', { class: 'tr-meta' }, ` · ${mil(miles)} driven`)),
    rows(list),
    h('label', { class: 'tr-field', for: id }, h('span', null, 'Tolls paid on this load ($)'), input),
    ...l.flags.map((f) => h('p', { class: 'tr-hint' }, `⚑ ${f}`)));
}

export function renderLoadCosts(list: readonly LoadInsight[], setToll: (id: string, usd: number | null) => void): HTMLElement {
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Cost per load' },
    h('h2', { class: 'fp-card-title' }, 'Cost of each load'),
    h('p', { class: 'tr-hint' }, `The fuel for the loaded miles plus the empty miles before the pickup, at the price of your fill-ups around the delivery. The net takes off the ${LOADS_UI.companyCutPercent} % company cut. Fixed costs are not shared out here; see the week above. There is no toll record per load yet, so type the tolls you paid.`),
    ...(list.length ? list.map((l) => loadCard(l, setToll)) : [h('p', { class: 'tr-empty' }, 'No delivery of a saved load was found on these days.')]));
}

export function renderCostForm(c: CostSettings, save: (next: CostSettings) => void): HTMLElement {
  const field = (id: string, label: string, value: number | null, apply: (n: CostSettings, v: number | null) => CostSettings, hint?: string): HTMLElement => {
    const input = h('input', { type: 'text', inputmode: 'decimal', id, class: 'tr-input', value: value === null ? '' : String(value), placeholder: '0' }) as HTMLInputElement;
    input.addEventListener('change', () => {
      const r = parseUsd(input.value);
      if (!r.ok) { toast(r.error, { type: 'error' }); input.value = value === null ? '' : String(value); return; }
      save(apply(c, r.value));
    });
    return h('label', { class: 'tr-field', for: id }, h('span', null, label), input, hint ? h('span', { class: 'tr-meta' }, hint) : null);
  };
  const fixed = FIXED_KEYS.map((k) => field(`tr-cost-${k}`, `${FIXED_LABEL[k]} ($ per week)`, c.fixedWeekly[k] || null, (n, v) => ({ ...n, fixedWeekly: { ...n.fixedWeekly, [k]: v ?? 0 } })));
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Costs you enter' },
    h('h2', { class: 'fp-card-title' }, 'Costs you enter', ' ', tag('entered')),
    h('p', { class: 'tr-hint' }, `Saved on this device only. Weekly costs count in full for a past week and for the days so far this week. DEF is assumed at ${Math.round(TRIP.costs.defShareOfDiesel * 100)} % of the diesel gallons.`),
    h('div', { class: 'tr-fields' }, ...fixed,
      field('tr-cost-maint', 'Maintenance reserve ($ per mile)', c.maintPerMile || null, (n, v) => ({ ...n, maintPerMile: v ?? 0 })),
      field('tr-cost-def', 'DEF price ($ per gallon)', c.defPerGal, (n, v) => ({ ...n, defPerGal: v }), c.defPerGal === null ? `Assumed ${usd2(TRIP.costs.defPerGalAssumed)} until you enter it.` : undefined)));
}

