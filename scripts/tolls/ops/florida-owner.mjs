// Helpers for the two Florida adapters that read the owner's T2-C2 summary (mid-bay.mjs, lee-county.mjs).
import { cents } from '../lib.mjs';

/** Pure: a table's "2 axles", "3 axles", "Each additional axle" and "5 axles" rows → the chosen price columns, each [two, three, each additional] in cents. */
export function pickRows(section, what, cols) {
  const row = (re) => {
    const m = section.match(re);
    if (!m) throw new Error(`${what}: missing row ${re}`);
    return [...m[0].matchAll(/\$([\d,]+\.\d\d)/g)].map((x) => cents(x[1]));
  };
  const two = row(/^\s*2 axles.*$/m);
  const three = row(/^\s*3 axles.*$/m);
  const add = row(/^\s*Each additional axle.*$/m);
  const five = row(/^\s*5 axles.*$/m);
  return cols.map((c) => {
    if (three[c] === undefined || five[c] !== three[c] + 2 * add[c]) throw new Error(`${what}: 5 axles ≠ 3 axles + 2 × additional (column ${c})`);
    return [two[c], three[c], add[c]];
  });
}

/** [two, three, each additional] → axles 2–7. */
export const addAxles = ([two, three, add]) => [two, three, three + add, three + 2 * add, three + 3 * add, three + 4 * add];
