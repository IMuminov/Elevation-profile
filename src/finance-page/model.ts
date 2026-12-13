// A week as the Weeks screens' stepper, net chart and statement check take it: its Monday, its loads and its money (the
// work model's `Week`, cut down). The Money page's own model went with that page in Weeks Part 12; every figure is the
// work model's now (docs/WEEKS_TRIPS_PLAN.md I5).
import type { Load } from '../loads/api';
import type { WeekMoney } from '../money/ledger';

export interface WeekEntry {
  /** Monday's ISO date. */
  key: string;
  loads: Load[];
  money: WeekMoney;
}
