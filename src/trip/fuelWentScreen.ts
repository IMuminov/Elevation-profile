// "Where the fuel went": the burned / modelled / gap hero and the cause list of one waterfall. With several (the picked
// days and each usable fill-up interval) the screen is a list of them and a row opens one. The explanations are behind
// "How this is worked out".
import { TRIP } from '../config';
import { fillupZone } from '../fuel/fillups';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { infoRow } from '../ui/infoSheet';
import { row, rowGroup } from '../ui/listRow';
import { fuelHero, waterfallNotes } from './daySummary';
import { pushLive, type Nav } from './liveScreen';
import { causeChart, causeTable, MODEL_NOTE } from './modelSection';
import { PART_TEXT, fmtGal } from './modelText';
import { PART_KEYS, type Waterfall } from './modelTotals';
import type { TripController, TripState } from './tripController';
import { localTimes } from '../util/placeTime';
import { zoneAlong } from '../work/zones';
import { fmtDayClock, fmtMiles } from './tripFormat';

const region = (...kids: Array<Node | null>): HTMLElement => h('section', { class: 'fp-fw', 'aria-label': 'Where the fuel went' }, ...kids);

function retry(ctl: TripController): HTMLElement {
  return h('button', { type: 'button', class: 'ns-btn', onclick: () => ctl.retryModel() }, 'Try again');
}

/** The status of the model as a screen body, or null when there are cards to show. */
function stateBody(s: TripState, ctl: TripController): HTMLElement | null {
  if (s.modelState === 'loading') return region(h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Working out where the fuel went' }, h('span'), h('span'), h('span')));
  if (s.modelState === 'failed') return region(h('p', { class: 'ns-note' }, 'The fuel model could not be run (the elevation map did not load). The rest of the day is not affected.'), retry(ctl));
  if (!s.cards.length) return region(h('p', { class: 'ns-note' }, 'There is no driving in these days to model.'));
  return null;
}

/** A fill-up interval runs from one pump to the next; the picked days follow the truck. */
function when(w: Waterfall, s: TripState): string {
  const tz = s.result?.tz ?? null, i = s.result?.intervals.find((x) => x.fromTs === w.fromTs && x.toTs === w.toTs);
  const along = localTimes() ? zoneAlong(s.result?.days.flatMap((d) => d.steps) ?? []) : () => tz;
  const zone = (id: string | undefined, ts: number): string | null => { const f = s.fills.find((x) => x.id === id); return f ? fillupZone(f, tz) : along(ts); };
  return `${fmtDayClock(w.fromTs, zone(i?.fromFillupId, w.fromTs))} → ${fmtDayClock(w.toTs, zone(i?.toFillupId, w.toTs))} · ${fmtMiles(w.distanceM)} driven`;
}

/** The note paragraphs of a waterfall: its own figures, then what the model is and what each cause means. */
function infoParagraphs(w: Waterfall, s: TripState): string[] {
  return [
    ...waterfallNotes(w, s.calibrated),
    MODEL_NOTE,
    ...PART_KEYS.map((k) => `${PART_TEXT[k].label}: ${PART_TEXT[k].what}`),
    ...(s.wxState === 'failed' ? ['The weather is not loaded, so wind is not included: still air everywhere.'] : []),
    ...((s.model?.gradeGapShare ?? 0) > TRIP.model.maxGradeGapShare ? [`⚑ The elevation map had no grade for ${Math.round((s.model?.gradeGapShare ?? 0) * 100)} % of the miles; those ran flat.`] : []),
  ];
}

/** One waterfall: hero (burned · model · gap), the cause table, and the explanations. */
export function renderWaterfall(w: Waterfall, s: TripState): HTMLElement {
  const f = fuelHero(w);
  return h('article', { class: 'fp-fw-card', 'aria-label': `Where the fuel went: ${w.title}` },
    hero({
      caption: w.title, value: w.parts.total > 0 ? `≈ ${fmtGal(w.parts.total)} gal` : '—', sub: when(w, s),
      figures: [{ label: 'Burned', value: f.burned }, { label: 'Model', value: f.model }, { label: 'Gap', value: f.gap }],
    }),
    causeChart(w),
    causeTable(w),
    infoRow(infoParagraphs(w, s)));
}

export function renderFuelWent(s: TripState, ctl: TripController, nav: Nav, backLabel: string): Node[] {
  const body = stateBody(s, ctl);
  if (body) return [body];
  if (s.cards.length === 1) return [region(renderWaterfall(s.cards[0]!, s))];
  const rows = s.cards.map((w) => row({
    title: w.title,
    subtitle: w.measured ? when(w, s) : `${fmtMiles(w.distanceM)} driven`,
    value: `≈ ${fmtGal(w.parts.total)} gal`,
    valueSub: w.measured ? `${fmtGal(w.measured.gallons)} burned` : undefined,
    onClick: () => pushLive(nav, ctl, {
      title: w.title, backLabel,
      render: (st) => { const c = st.cards.find((x) => x.id === w.id); return [region(c ? renderWaterfall(c, st) : h('p', { class: 'ns-note' }, 'This interval is no longer in the picked days.'))]; },
    }),
  }));
  return [region(rowGroup(rows, { note: 'Tap one to see the causes.' }))];
}
