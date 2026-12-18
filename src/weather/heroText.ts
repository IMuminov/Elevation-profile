// The words and numbers of the Weather screen's big card (pure): one model per kind of card, drawn by
// src/today/weatherHero.ts. Times are on the 24-hour clock in each place's own time zone.
import { WEATHER } from '../config';
import { displaySpeed, formatTempShort } from '../util/units';
import { compassPoint, conditionText } from './now';
import { placeName, precipBars, windSide } from './hazardSummary';
import { arrivalText, inText } from './routeForecast';
import type { RouteWeatherRow } from './routeForecastService';
import { roadBearingAt, snowInches, spanOf, windChillC, type Hero, type HeroKind } from './heroPick';

export interface HeroBar { v: number; strong: boolean }

export interface HeroModel {
  kind: HeroKind;
  /** Night where the truck is now (the clear card shows the moon). */
  night: boolean;
  /** The small line on top ("Snow ahead · in 3 h 20 min"). */
  cap: string;
  /** The headline; '\n' breaks it. */
  title: string;
  /** A big number ("52", "−22°") with its unit and a note beside it; null: none. */
  big: string | null;
  bigUnit: string;
  bigNote: string;
  sub: string;
  /** Three numbers along the bottom. */
  stats: Array<[string, string]>;
  /** One line of advice ("Winter fuel or anti-gel…"); '' none. */
  tip: string;
  /** Bars per place on the way (snow, rain, gusts) with an optional threshold line (0..1) and its label. */
  bars: HeroBar[] | null;
  barLine: { at: number; label: string } | null;
  /** The temperature per place on the way (°C), with a marked threshold. */
  temps: number[] | null;
  tempMark: { c: number; label: string } | null;
  /** Labels under the chart, spread evenly. */
  ticks: string[];
  /** Wind against the truck: where it comes from relative to the nose (deg, 0 = head-on), and in words. */
  windRel: number | null;
  windWords: string;
}

export interface HeroCtx {
  now: number;
  night: boolean;
  /** The weather where the truck is now. */
  hereC: number | null;
  hereCode: number | null;
  /** The truck's heading (deg) for the wind right here; null: unknown. */
  heading: number | null;
  /** A route is on the map (rows are the route's), else rows hold only "here". */
  hasRoute: boolean;
  loading: boolean;
}

const mph = (mps: number): number => displaySpeed(mps, 'imperial') ?? 0;
const deg = formatTempShort;

/** "21:00" in the place's zone. */
export function clockText(ts: number, tz: string | null): string {
  const f = (zone: string | undefined): string => new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts));
  try { return f(tz ?? undefined); } catch { return f(undefined); }
}

const clockOf = (r: RouteWeatherRow): string => clockText(r.cp.arriveTs, r.timezone);

function ticks(rows: readonly RouteWeatherRow[]): string[] {
  if (!rows.length) return [];
  const n = Math.min(4, rows.length), out: string[] = [];
  for (let k = 0; k < n; k++) {
    const r = rows[n === 1 ? 0 : Math.round((k * (rows.length - 1)) / (n - 1))]!;
    out.push(r.cp.kind === 'here' ? 'Now' : clockOf(r));
  }
  return out;
}

function base(kind: HeroKind, ctx: HeroCtx): HeroModel {
  return { kind, night: ctx.night, cap: '', title: '', big: null, bigUnit: '', bigNote: '', sub: '', stats: [], tip: '', bars: null, barLine: null, temps: null, tempMark: null, ticks: [], windRel: null, windWords: '' };
}

export function heroModel(hero: Hero, rows: readonly RouteWeatherRow[], ctx: HeroCtx): HeroModel {
  const m = base(hero.kind, ctx), live = rows.filter((r) => r.hour), r = hero.row;
  const t = ctx.now;
  const when = (x: RouteWeatherRow): string => (x.cp.kind === 'here' ? 'now' : inText(x.cp.arriveTs - t));
  const at = (x: RouteWeatherRow): string => (x.cp.kind === 'here' ? 'Where you are, now' : `${placeName(x)} · ${arrivalText(x.cp.arriveTs, t, x.timezone)}`);
  m.ticks = ticks(live);
  const temps = live.map((x) => x.hour!.tempC).filter((c): c is number => c !== null);

  if (hero.kind === 'clear' || !r) {
    const last = rows[rows.length - 1];
    m.cap = ctx.hasRoute ? 'Your drive' : 'Where you are';
    m.title = ctx.loading ? 'Checking the route…' : ctx.hasRoute ? 'Clear all\nthe way' : ctx.hereC === null ? 'Loading the weather…' : 'Nothing\nto watch';
    m.big = ctx.hereC === null ? null : deg(ctx.hereC);
    const sky = ctx.hereCode === null ? '' : conditionText(ctx.hereCode);
    m.sub = ctx.hasRoute && last && !ctx.loading ? `${sky ? `${sky} here, ` : ''}dry roads to ${placeName(last)} · ${arrivalText(last.cp.arriveTs, t, last.timezone)}` : ctx.hasRoute ? '' : 'Put a route on the map to see what is ahead.';
    if (temps.length > 1) {
      const g = Math.max(...live.map((x) => x.hour!.gustMps ?? x.hour!.windMps ?? 0));
      m.stats = [[deg(Math.max(...temps)), 'warmest'], [deg(Math.min(...temps)), 'coolest'], [`${mph(g)} mph`, 'strongest wind']];
    }
    return m;
  }
  const x = r.hour!;
  const span = hero.worst ? spanOf(rows, r, hero.worst.hazard) : [r];
  const from = span[0]!, to = span[span.length - 1]!;
  const spanTimes = from === to ? (from.cp.kind === 'here' ? 'now' : `at ${clockOf(from)}`) : `${from.cp.kind === 'here' ? 'now' : clockOf(from)} – ${clockOf(to)}`;
  const spanPlaces = from === to ? at(from) : `${placeName(from)} to ${placeName(to)}`;
  const coldest = span.reduce<number | null>((a, b) => (b.hour?.tempC != null && (a === null || b.hour.tempC < a) ? b.hour.tempC : a), null);

  switch (hero.kind) {
    case 'ice': {
      m.cap = `Black ice · ${when(r)}`;
      m.title = 'Black ice\nlikely';
      const road = x.surfaceC ?? x.tempC;
      m.big = road === null ? null : deg(road);
      m.bigNote = 'road surface';
      m.sub = `${at(r)}. ${hero.worst?.why ?? ''}`.trim();
      break;
    }
    case 'snow': case 'rain': case 'storm': {
      const word = hero.kind === 'snow' ? (span.some((b) => b.hour?.code === 75 || b.hour?.code === 86) ? 'Heavy snow' : 'Snow') : hero.kind === 'rain' ? 'Heavy rain' : 'Storms';
      m.cap = `${hero.kind === 'snow' ? 'Snow' : hero.kind === 'rain' ? 'Heavy rain' : 'Thunderstorms'} ahead · ${when(from)}`;
      m.title = `${word}\n${spanTimes}`;
      m.sub = spanPlaces;
      m.bars = precipBars(live).map((b) => ({ v: b.level ? b.h : 0, strong: b.level > 0 }));
      const vis = span.reduce<number | null>((a, b) => (b.hour?.visibilityM != null && (a === null || b.hour.visibilityM < a) ? b.hour.visibilityM : a), null);
      const visText = vis === null ? '—' : vis >= 16_000 ? '10+ mi' : vis < 805 ? `${(vis / 1609.344).toFixed(1)} mi` : `${Math.round(vis / 1609.344)} mi`;
      const amount = hero.kind === 'snow' ? `${snowInches(span) || '<1'} in` : `${(span.reduce((s, b) => s + (b.hour?.precipMm ?? 0), 0) / 25.4).toFixed(1)} in`;
      m.stats = [[amount, hero.kind === 'snow' ? 'snow, about' : 'rain, about'], [visText, 'you can see'], [coldest === null ? '—' : deg(coldest), 'coldest']];
      break;
    }
    case 'fog': {
      m.cap = `Fog · ${when(from)}`;
      m.title = `Fog\n${spanTimes}`;
      const vis = x.visibilityM;
      m.big = vis === null ? null : (vis / 1609.344).toFixed(1);
      m.bigUnit = vis === null ? '' : 'mi';
      m.bigNote = 'you can see';
      m.sub = spanPlaces;
      break;
    }
    case 'wind': {
      const g = x.gustMps ?? x.windMps ?? 0;
      m.cap = `Strong wind · ${when(r)}`;
      m.title = 'Gusts';
      m.big = String(mph(g));
      m.bigUnit = 'mph';
      m.sub = `${at(r)}${x.windMps !== null ? ` · steady ${mph(x.windMps)} mph` : ''}`;
      const road = r.cp.kind === 'here' && ctx.heading !== null ? ctx.heading : roadBearingAt(rows, r);
      if (x.windFromDeg !== null) {
        const side = road === null ? null : windSide(x.windFromDeg, road);
        m.windRel = side ? side.relDeg : x.windFromDeg;
        m.windWords = side ? side.text : `from the ${compassPoint(x.windFromDeg)}`;
      }
      const top = Math.max(WEATHER.route.gustWarnMps * 1.4, ...live.map((b) => b.hour!.gustMps ?? b.hour!.windMps ?? 0));
      m.bars = live.map((b) => { const v = b.hour!.gustMps ?? b.hour!.windMps ?? 0; return { v: v / top, strong: v >= WEATHER.route.gustWarnMps }; });
      m.barLine = { at: WEATHER.route.gustWarnMps / top, label: `${mph(WEATHER.route.gustWarnMps)} mph` };
      break;
    }
    case 'cold': case 'hot': {
      const c = x.tempC ?? 0, cold = hero.kind === 'cold';
      m.cap = cold ? 'Bitter cold' : 'Hot on the way';
      m.big = deg(c);
      m.bigNote = `${cold ? 'Coldest' : 'Hottest'}\n${placeName(r)}\n${r.cp.kind === 'here' ? 'now' : clockOf(r)}`;
      const feel = cold ? windChillC(c, x.windMps) : c;
      m.sub = cold
        ? `${Math.round(feel) < Math.round(c) ? `Feels like ${deg(feel)} with the wind. ` : ''}No snow, no ice: the cold is the thing to watch.`
        : 'No storms or wind on the way: the heat is the thing to watch.';
      m.temps = temps.length > 1 ? temps : null;
      const gel = WEATHER.hero.gelC;
      m.tempMark = cold ? { c: gel, label: `${deg(gel)}: diesel can gel` } : { c: WEATHER.hero.hotC, label: `${deg(WEATHER.hero.hotC)}` };
      m.tip = cold ? (c <= gel ? 'Winter fuel or anti-gel before it gets this cold' : '') : 'Check tire pressure and coolant; rest in the shade';
      break;
    }
  }
  if (!ctx.hasRoute) m.sub = `${m.sub}${m.sub && !/[.!?]$/.test(m.sub) ? '.' : ''} Put a route on the map to see what is ahead.`.trim();
  return m;
}
