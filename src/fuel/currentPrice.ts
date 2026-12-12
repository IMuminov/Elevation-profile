// Today's diesel price from the fill-ups kept on this device: what the truck, toll and Money panels use.
import { dieselPriceAt, type PriceBasis } from './dieselPrice';
import { sharedFillups } from './fillupStore';

/** The fill-up average for the days before `now`; null while no fill-up is known. */
export const currentDieselPrice = (now: number = Date.now()): PriceBasis | null => dieselPriceAt(sharedFillups().all(), now);

/** Called whenever the fill-ups change (the loads service read the bot, or a fill-up was saved). */
export const onDieselPriceChange = (fn: () => void): (() => void) => sharedFillups().subscribe(fn);
