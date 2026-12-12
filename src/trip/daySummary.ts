// The one-line summaries of the Days list and the Day screen (pure): subtitles, the biggest causes, the weather line.
// They only format what the analysis already worked out.
import type { Detention, FillupInterval } from './link';
import { fmtDur, fmtMiles, fmtTempF, fmtWind } from './tripFormat';
import { PART_KEYS, isFarApart, type Waterfall } from './modelTotals';
import { PART_TEXT, fmtGal, fmtUsd } from './modelText';
import { engineText } from './engineHours';
import type { TripStats } from './tripStats';
import type { TripWeather } from './tripWeather';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const SEP = ' · ';

/** What is known about a day before it is opened: its moving time and stop count (from the analysis, once done). */
export interface DayBrief { movingS: number; stops: number }

/** "142 mi · 3 h 20 min driving · 4 stops"; the parts that are not known yet are left out. */
export function daySubtitle(distanceM: number, brief: DayBrief | null | undefined): string {
  const parts = [fmtMiles(distanceM)];
  if (brief) parts.push(`${fmtDur(brief.movingS)} driving`, plural(brief.stops, 'stop'));
  return parts.join(SEP);
}

/** The right-hand side of a Days row: the day's modelled mpg and fuel dollars (`≈`: both are modelled), once the day was opened. */
export function dayFuelValue(fuel: { mpg: number | null; usd: number | null } | undefined): { value: string; sub?: string } | null {
  if (!fuel || (fuel.mpg === null && fuel.usd === null)) return null;
  return { value: fuel.mpg === null ? '—' : `≈ ${fuel.mpg.toFixed(1)} mpg`, sub: fuel.usd === null ? undefined : `≈ $${Math.round(fuel.usd).toLocaleString('en-US')} fuel` };
}

/** The picked days' modelled mpg and fuel dollars from the "selected days" waterfall. */
export function fuelOfWaterfall(w: Waterfall | undefined): { mpg: number | null; usd: number | null } | null {
  if (!w || !(w.parts.total > 0)) return null;
  const mi = w.distanceM / 1609.344;
  return { mpg: mi > 0 ? mi / w.parts.total : null, usd: w.price ? w.parts.total * w.price.perGal : null };
}

/** Everything that cost more fuel than the baseline, biggest first (labels only). */
export function biggestCauses(w: Waterfall, n = 2): Array<{ label: string; gal: number }> {
  return PART_KEYS.filter((k) => k !== 'baseline' && w.parts[k] > 0.05)
    .map((k) => ({ label: PART_TEXT[k].label, gal: w.parts[k] }))
    .sort((a, b) => b.gal - a.gal)
    .slice(0, n);
}

/** "Terrain 12.3 gal · Wind and weather 3.1 gal", or why there is nothing to say. */
export function causesLine(w: Waterfall | undefined, state: 'loading' | 'failed' | 'ready'): string {
  if (state === 'loading') return 'Working it out…';
  if (state === 'failed') return 'The model did not run. Tap to try again.';
  if (!w) return 'No driving to model';
  const top = biggestCauses(w);
  return top.length ? top.map((c) => `${c.label} ${fmtGal(c.gal)} gal`).join(SEP) : `${fmtGal(w.parts.total)} gal, close to the baseline`;
}

/** "4 stops · 1 detention (1 h 10 min)". */
export function stopsLine(stops: number, detentions: readonly Detention[]): string {
  const owed = detentions.filter((d) => d.detentionS > 0);
  const text = owed.length ? `${plural(owed.length, 'detention')} (${fmtDur(owed.reduce((t, d) => t + d.detentionS, 0))})` : 'no detention';
  return `${plural(stops, 'stop')}${SEP}${text}`;
}

/** "13 mph tailwind · 41°F · 51 min rain". */
export function weatherLine(w: TripWeather | null, state: 'loading' | 'failed' | 'ready'): string {
  if (state === 'loading') return 'Getting the weather…';
  if (state === 'failed' || !w) return 'Not loaded. Tap to try again.';
  const s = w.summary;
  if (s.windMps === null) return 'No weather found along the track';
  const wind = s.headMps === null || Math.abs(s.headMps) < 0.5 ? `${fmtWind(s.windMps)} wind` : `${fmtWind(Math.abs(s.headMps))} ${s.headMps < 0 ? 'tailwind' : 'headwind'}`;
  const temp = s.tempMinC === null || s.tempMaxC === null ? null : Math.round(s.tempMinC) === Math.round(s.tempMaxC) ? fmtTempF(s.tempMinC) : `${fmtTempF(s.tempMinC)} – ${fmtTempF(s.tempMaxC)}`;
  return [wind, temp, s.wetS > 0 ? `${fmtDur(s.wetS)} rain` : null].filter((x): x is string => x !== null).join(SEP);
}

/** "1 usable of 2". */
export function intervalsLine(intervals: readonly FillupInterval[]): string {
  if (!intervals.length) return 'None in these days';
  return `${intervals.filter((i) => i.usable).length} usable of ${intervals.length}`;
}

/** "3 harsh events · 55.9 mph engine-on avg". */
export function drivingLine(s: TripStats): string {
  const avg = s.engineOnAvgMph;
  return [plural(s.harsh.total, 'harsh event'), avg ? `${((avg.high + avg.low) / 2).toFixed(1)} mph engine-on avg` : null].filter((x): x is string => x !== null).join(SEP);
}

/** The "Where the fuel went" hero: the measured gallons, the model's, and how far apart they are. */
export function fuelHero(w: Waterfall): { burned: string; model: string; gap: string } {
  const gap = w.vsMeasured === null ? '—' : `${w.vsMeasured > 0 ? '+' : w.vsMeasured < 0 ? '−' : ''}${Math.abs(Math.round(w.vsMeasured * 100))} %`;
  return { burned: w.measured ? `${fmtGal(w.measured.gallons)} gal` : '—', model: `${fmtGal(w.parts.total)} gal`, gap };
}

/** The paragraphs behind "How this is worked out" on a waterfall: dollars, accuracy, priors vs fitted, caveats. */
export function waterfallNotes(w: Waterfall, calibrated: boolean): string[] {
  const out: string[] = [];
  const mi = w.distanceM / 1609.344;
  if (w.measured) {
    const m = w.measured;
    out.push(`Measured: ${m.mpg === null ? 'no mpg' : `${m.mpg.toFixed(2)} mpg`}, ${fmtGal(m.gallons)} gal burned${m.miles === null ? '' : ` over ${Math.round(m.miles).toLocaleString('en-US')} ${m.source === 'odometer' ? 'trip-counter (ground)' : 'GPS'} miles`}. From your fill-up log: the later fill-up's gallons, every fill-up is full.`);
  }
  out.push(`Estimated: ${mi > 0 && w.parts.total > 0 ? `${(mi / w.parts.total).toFixed(2)} mpg` : '—'} modelled, ${fmtGal(w.parts.total)} gal${w.price ? `, ${fmtUsd(w.parts.total * w.price.perGal)} at ${fmtUsd(w.price.perGal)}/gal (${w.price.label})` : '. Add a fill-up price to see dollars.'}`);
  if (w.vsMeasured !== null && w.measured) {
    const pct = Math.round(Math.abs(w.vsMeasured) * 100);
    out.push(`${isFarApart(w) ? '⚑ ' : ''}Model vs measured: the model (${calibrated ? 'calibrated' : 'priors'}) is ${pct} % ${w.vsMeasured < 0 ? 'under' : 'over'} the fill-up gallons.${w.calib || calibrated ? '' : ' The model is not calibrated yet (priors only), so this is its honest accuracy.'}`);
  }
  if (w.calib) {
    const p = (e: number): string => `${e > 0 ? '+' : e < 0 ? '−' : ''}${Math.abs(Math.round(e * 100))} %`;
    out.push(`Honest accuracy ${p(w.calib.looErr)}: predicted without this interval in the fit. Priors ${p(w.calib.priorErr)}, fitted ${p(w.calib.fitErr)} (fitted is flattering: this interval is in it).`);
  }
  if (w.engine) out.push(engineText(w.engine));
  if (w.idleUnknownGal > 0.05) out.push(`Idle is a range: if the stops whose engine state is unknown were idling too, add up to ${fmtGal(w.idleUnknownGal)} gal${w.price ? ` (${fmtUsd(w.idleUnknownGal * w.price.perGal)})` : ''}.`);
  if (w.noWeatherShare > 0.01) out.push(`For ${Math.round(w.noWeatherShare * 100)} % of the driving no weather was found: still air, ρ 1.225 there.`);
  return out;
}
