// The truck changes and the times not in the truck of the app's mileage log, for the code that reads the fill-ups or the
// recording without the work model (charts, planning MPG, the Trip Logger screens). Pure code takes them as arguments.
import { sharedMileage, type OffTruck } from './mileage';

/** When another truck was picked up (ms), oldest first. */
export const truckSwapTimes = (): number[] => sharedMileage().get().swaps.map((s) => s.ts);
/** The times not in the truck, oldest first. */
export const offTruckSpans = (): OffTruck[] => sharedMileage().get().offTruck;
