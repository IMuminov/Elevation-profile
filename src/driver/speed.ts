// How fast the truck is really driven, learned from the rows. Pure.
import { DRIVER } from '../config';
import { effectiveCount, habit, weightOfAge } from './stats';
import { FLAT_GROUP } from './rowSpeed';
import { weightedMedian } from '../habits/days';
import type { Context, Habit, Moved, Row, SpeedStats } from './types';

const CONTEXTS: readonly Context[] = ['facility', 'urban', 'open'];

export function learnSpeed(rows: readonly Row[], now: number, cruiseSettingMps: number | null): SpeedStats {
  const weighted = rows.map((r) => ({ r, id: r.id, w: weightOfAge(r.endTs, now) }));
  const of = (pick: (r: Row) => Moved | undefined): Habit => habit(weighted.flatMap(({ r, id, w }) => {
    const m = pick(r);
    return m && m.movingS >= DRIVER.speedMinMovingS ? [{ id, w, v: m.distanceM / m.movingS }] : [];
  }));
  const perLoad = (value: (r: Row) => number | null): Habit => habit(weighted.flatMap(({ r, id, w }) => {
    const v = value(r);
    return v === null ? [] : [{ id, w, v }];
  }));

  const withCruise = weighted.filter((x) => x.r.speed.cruise.length);
  // flat minutes only, unless no load has a profile to tell flat from hilly
  const flat = withCruise.filter((x) => x.r.speed.cruiseFlat);
  const used = flat.length >= DRIVER.minLoads ? flat : withCruise;
  const measured = used.length >= DRIVER.minLoads
    ? weightedMedian(used.flatMap(({ r, w }) => r.speed.cruise.map((c) => ({ v: c.v, w: w * c.movingS })))) : null;
  const n = measured === null ? 0 : effectiveCount(used.map((x) => x.w));
  const p = DRIVER.cruisePriorLoads;
  const blended = measured === null ? cruiseSettingMps : cruiseSettingMps === null ? measured : (n * measured + p * cruiseSettingMps) / (n + p);

  const heavyRows = weighted.filter((x) => x.r.heavy === true), lightRows = weighted.filter((x) => x.r.heavy === false);
  const gradeOf = (xs: typeof weighted, i: number): Habit => habit(xs.flatMap(({ r, id, w }) => {
    const m = r.speed.grade?.[i];
    return m && m.movingS >= DRIVER.speedMinMovingS ? [{ id, w, v: m.distanceM / m.movingS }] : [];
  }));
  const grade = Array.from({ length: DRIVER.gradeEdgesPct.length + 1 }, (_, i) => {
    const heavy = gradeOf(heavyRows, i), light = gradeOf(lightRows, i);
    const split = heavy.value !== null && light.value !== null;
    return { all: gradeOf(weighted, i), heavy: split ? heavy : null, light: split ? light : null };
  });

  const lost = (c: Context): Habit => perLoad((r) => {
    const m = r.speed.context[c];
    return r.kind === 'trip' && blended !== null && blended > 0 && r.speed.all.movingS >= DRIVER.speedMinMovingS
      ? Math.max(0, m.movingS - m.distanceM / blended) : null;
  });
  const hours = (r: Row, key: 'leg' | 'whole'): number | null => {
    const [a, b] = key === 'leg' ? [r.legStartTs, r.legEndTs] : [r.facility[0]?.arrivedTs ?? null, r.facility[1]?.leftTs ?? null];
    return r.kind === 'trip' && r.recordedM !== null && a !== null && b !== null && b > a ? r.recordedM / ((b - a) / 1000) : null;
  };
  const states = [...new Set(rows.flatMap((r) => Object.keys(r.speed.byState)))];
  const flatOpen = grade[FLAT_GROUP]!.all.value;

  return {
    moving: of((r) => r.speed.all),
    context: Object.fromEntries(CONTEXTS.map((c) => [c, of((r) => r.speed.context[c])])) as Record<Context, Habit>,
    highway: of((r) => r.speed.highway), other: of((r) => r.speed.other),
    cruise: { value: measured, average: null, loads: used.length }, cruiseBlendedMps: blended, cruiseFlat: used === flat,
    grade,
    doorToDoor: perLoad((r) => hours(r, 'leg')), wholeLoad: perLoad((r) => hours(r, 'whole')),
    timeLostS: Object.fromEntries(CONTEXTS.map((c) => [c, lost(c)])) as Record<Context, Habit>,
    flatSlowdown: flatOpen !== null && measured !== null && measured > 0 ? flatOpen / measured : null,
    byState: Object.fromEntries(states.map((s) => [s, of((r) => r.speed.byState[s])])),
    day: of((r) => r.speed.day), night: of((r) => r.speed.night),
  };
}
