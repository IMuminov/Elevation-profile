// Other costs (docs/WEEKS_TRIPS_PLAN.md §6.2 section 6): the costs added by hand that are dated in the week, a row
// each (kind, note, dollars; tap to change or delete), and "Add a cost". `costsInWeek` is pure.
import { COST_KIND_LABEL, kindOf, type CostSettings, type CostStore, type OneOffExpense } from '../money/costs';
import { usdCents } from '../money/summary';
import { row, rowGroup } from '../ui/listRow';
import { addDays } from '../work/clock';
import { openCostSheet } from './addCostSheet';
import { WORDS } from './words';

/** The costs dated Monday to Sunday of the week, by date. */
export const costsInWeek = (c: CostSettings, monday: string): OneOffExpense[] =>
  c.oneOffs.filter((x) => x.date >= monday && x.date <= addDays(monday, 6)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (d: string): string => `${SHORT[Number(d.slice(5, 7)) - 1] ?? ''} ${Number(d.slice(8, 10))}`;

export function otherCosts(monday: string, store: CostStore, today: string, onSaved: (date: string) => void): HTMLElement {
  const rows = costsInWeek(store.get(), monday).map((x) => {
    const label = COST_KIND_LABEL[kindOf(x)];
    const r: HTMLElement = row({
      title: x.name === label ? label : `${label} · ${x.name}`, subtitle: shortDay(x.date), value: usdCents(x.usd),
      onClick: () => openCostSheet({ store, today, opener: r, edit: x, onSaved }),
    });
    return r;
  });
  const add: HTMLElement = row({ title: WORDS.addCost, icon: 'plus', onClick: () => openCostSheet({ store, today: monday <= today && today <= addDays(monday, 6) ? today : monday, opener: add, onSaved }) });
  return rowGroup([...rows, add], { heading: 'Other costs', note: rows.length ? undefined : 'Parking, scales, repairs: paid out of pocket, a cost of the week of its date.' });
}
