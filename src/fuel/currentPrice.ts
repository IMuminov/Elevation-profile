// Today's diesel price from the fill-ups kept on this device: what the truck, toll and finance panels use.
import { dieselPriceAt, type PriceBasis } from './dieselPrice';
import { sharedFillups } from './fillupStore';

/** The fill-up average for the days before `now`; null while no fill-up is known. */
export const currentDieselPrice = (now: number = Date.now()): PriceBasis | null => dieselPriceAt(sharedFillups().all(), now);

/** Called whenever the fill-ups change (the Loads page reads the bot). */
export const onDieselPriceChange = (fn: () => void): (() => void) => sharedFillups().subscribe(fn);
