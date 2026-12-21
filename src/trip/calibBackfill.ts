// New fill-ups reach the calibration on their own (owner, 2026-12-12). Before, an interval was only modelled when the
// owner picked every day between two fill-ups in the Days view. This finds the fill-up intervals the calibration has no
// row for (or a row made with other truck settings), whose days are all saved on this device, and runs the same
// pipeline as the Days view on each, one at a time, quietly: read the days, match loads, weather, the fuel model, save
// the usable rows. `planBackfill` is pure; `createCalibBackfill` only schedules. Storage and the pipeline are injected.
import { TRIP } from '../config';
import { dashFactorAt } from '../fuel/dashMiles';
import { wallClock, type Fillup } from '../fuel/fillups';
import type { KeyValueStorage } from '../truck/state/truckStore';
import type { CalibRow } from './calibrate';
import { fillupInstant } from './fillupLink';
import { foldFills } from './intervals';
import type { DaySummary } from './types';

export interface PendingInterval {
  /** The calibration row's key (`fromId>toId`, the ids after split fills are joined, as intervals.ts makes them). */
  key: string;
  /** The saved days covering it, oldest first (one per local date). */
  days: DaySummary[];
  /** Changes when the days, the two fill-ups or the truck settings change: a tried interval is tried again then. */
  signature: string;
}

const addDay = (date: string, n: number): string => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A later truck's dash factor is part of it, so its intervals are tried again when the factor changes. */
const fillSig = (f: Fillup): string => {
  const k = dashFactorAt(wallClock(f));
  return `${f.when}:${f.gallons}:${f.odometer ?? ''}${k === TRIP.link.groundMilesPerDashMile ? '' : `:${k.toFixed(5)}`}`;
};

/**
 * The intervals worth modelling, newest first: consecutive fill-ups with exact times (a date-only fill-up is never usable),
 * every local date between them saved here, at most `autoMaxDays` dates, and no row for the current `basis` yet. Ones
 * already tried with the same signature are left out.
 */
export function planBackfill(
  fillups: readonly Fillup[], days: readonly DaySummary[], rows: Readonly<Record<string, CalibRow>>, basis: string,
  tried: Readonly<Record<string, string>>,
): PendingInterval[] {
  const byDate = new Map<string, DaySummary>();
  for (const d of days) {
    if (d.points <= 0) continue;
    const had = byDate.get(d.date);
    if (!had || d.points > had.points) byDate.set(d.date, d); // one copy of a date: the fuller one
  }
  // times without a zone are enough here: only the order, the 30-minute split-fill test and the local dates are used
  const timed = fillups.map((f) => ({ f, inst: fillupInstant(f, null) }))
    .filter((x): x is { f: Fillup; inst: NonNullable<typeof x.inst> } => x.inst !== null)
    .sort((a, b) => a.inst.ts - b.inst.ts);
  const list = foldFills(timed);
  const out: PendingInterval[] = [];
  for (let i = list.length - 1; i >= 1; i--) {
    const a = list[i - 1]!, b = list[i]!;
    if (!a.inst.exact || !b.inst.exact) continue;
    const key = `${a.f.id}>${b.f.id}`;
    if (rows[key]?.basis === basis) continue;
    const from = wallClock(a.f)?.slice(0, 10), to = wallClock(b.f)?.slice(0, 10);
    if (!from || !to || to < from) continue;
    const span: DaySummary[] = [];
    for (let d = from, n = 0; d <= to && n <= TRIP.calib.autoMaxDays; d = addDay(d, 1), n++) {
      const s = byDate.get(d);
      if (!s) break;
      span.push(s);
    }
    const dates = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (dates > TRIP.calib.autoMaxDays || span.length !== dates) continue;
    const signature = `${basis}|${fillSig(a.f)}|${fillSig(b.f)}|${span.map((s) => `${s.key}@${s.savedAt}`).join(',')}`;
    if (tried[key] === signature) continue;
    out.push({ key, days: span, signature });
  }
  return out;
}

/** The intervals tried in the background (key → signature), kept on this device; the newest `autoTriedMax`. */
export function createTriedStore(storage: KeyValueStorage | null): { get(): Record<string, string>; add(key: string, sig: string): void } {
  let state: Record<string, string> = {};
  try {
    const raw: unknown = JSON.parse(storage?.getItem(TRIP.calib.autoTriedKey) ?? 'null');
    if (typeof raw === 'object' && raw !== null) {
      for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') state[k] = v;
    }
  } catch { state = {}; }
  return {
    get: () => state,
    add(key, sig) {
      const next = { ...state };
      delete next[key]; // re-added last, so the oldest entries are the ones dropped
      next[key] = sig;
      state = Object.fromEntries(Object.entries(next).slice(-TRIP.calib.autoTriedMax));
      try { storage?.setItem(TRIP.calib.autoTriedKey, JSON.stringify(state)); } catch { /* kept in memory this session */ }
    },
  };
}

export interface CalibBackfillDeps {
  /** Every saved day (not only the listed ones). */
  days(): Promise<DaySummary[]>;
  fillups(): readonly Fillup[];
  rows(): Readonly<Record<string, CalibRow>>;
  basis(): string;
  tried: ReturnType<typeof createTriedStore>;
  /** The Days view's pipeline on these days; saves the usable rows. A throw counts as tried (it is not retried in a loop). */
  model(days: readonly DaySummary[], signal: AbortSignal): Promise<void>;
  /** Injectable for tests. */
  delayMs?: number;
}

export interface CalibBackfill {
  /** Look again soon (after a change to the days, the fill-ups or the settings). */
  poke(): void;
  stop(): void;
}

export function createCalibBackfill(deps: CalibBackfillDeps): CalibBackfill {
  const delay = deps.delayMs ?? TRIP.calib.autoDelayMs;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  let again = false;
  let stopped = false;
  const ctl = new AbortController();

  async function work(): Promise<void> {
    if (busy) { again = true; return; }
    busy = true;
    try {
      for (;;) {
        again = false;
        let days: DaySummary[];
        try { days = await deps.days(); } catch { return; }
        const next = planBackfill(deps.fillups(), days, deps.rows(), deps.basis(), deps.tried.get())[0];
        if (!next || stopped) break;
        try { await deps.model(next.days, ctl.signal); } catch { /* left out; the Days view still shows why */ }
        if (stopped) break;
        deps.tried.add(next.key, next.signature);
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    } finally {
      busy = false;
    }
    if (again && !stopped) schedule();
  }
  function schedule(): void {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void work(); }, delay);
  }
  schedule();
  return {
    poke: schedule,
    stop() { stopped = true; if (timer) clearTimeout(timer); ctl.abort(); },
  };
}
