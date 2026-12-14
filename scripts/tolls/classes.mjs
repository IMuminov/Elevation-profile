// Vehicle-class normalizer: turns each operator's class scheme (by axles, by axles and height, by weight) into the
// app's axle counts 2..7. Every adapter declares `classes: { scheme, classes: [...] }`; a class matches a vehicle when
//   - `axles` lists the vehicle's axle count,
//   - `high` (if given) equals whether the vehicle is over 7 ft 6 in (Pennsylvania/Ohio-style height classes),
//   - `weightLb` (if given) is a [min, max] range (inclusive, max null = open) containing the gross weight.
// The app prices trucks as high-profile, 80,000 lb at 5 axles (Part 1, plan §5.3).
import { AXLES } from './lib.mjs';

/** The default vehicle: 5-axle tractor-trailer, 80,000 lb, 13 ft 6 in. */
export const TRACTOR_TRAILER = { axles: 5, high: true, weightLb: 80000, heightIn: 162 };

/** Gross weight assumed per axle count when a scheme classifies by weight (legal maximum on the Interstate). */
const WEIGHT_FOR_AXLES = { 2: 26000, 3: 50000, 4: 66000, 5: 80000, 6: 80000, 7: 80000 };

export function matches(cls, v) {
  if (!cls.axles.includes(v.axles)) return false;
  if (cls.high !== undefined && cls.high !== v.high) return false;
  if (cls.weightLb) {
    const [lo, hi] = cls.weightLb;
    if (v.weightLb < lo || (hi != null && v.weightLb > hi)) return false;
  }
  return true;
}

/** Ids of every class of the scheme that matches the vehicle (a well-formed scheme gives exactly one). */
export function classesFor(scheme, v) {
  return scheme.classes.filter((c) => matches(c, v)).map((c) => c.id);
}

/**
 * Class id for each app axle count 2..7 (a truck: high profile, legal weight), or null where the operator has no
 * class for it. Throws when a vehicle matches more than one class: the scheme is ambiguous.
 * @returns {Record<number, string | null>}
 */
export function axleMap(scheme) {
  /** @type {Record<number, string | null>} */
  const out = {};
  for (const axles of AXLES) {
    const ids = classesFor(scheme, { axles, high: true, weightLb: WEIGHT_FOR_AXLES[axles], heightIn: 162 });
    if (ids.length > 1) throw new Error(`${scheme.scheme}: ${axles} axles match classes ${ids.join(', ')}`);
    out[axles] = ids[0] ?? null;
  }
  return out;
}
