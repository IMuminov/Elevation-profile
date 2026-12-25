// Where each stop happens: at the shipper or receiver, a fuel stop, a long rest, a quick stop, traffic, or a truck stop.
import { DRIVER, WORK } from '../config';
import type { TruckStop } from '../stops/truckStops';
import type { Stop } from '../trip/types';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { PlacedStop, QuickStop, WeatherBin } from './types';

export interface PlaceContext {
  /** The pins that are a shipper or a receiver for this stretch. */ pins: readonly { at: LngLat; role: 'shipper' | 'receiver' }[];
  quick: readonly QuickStop[];
  truckStops: readonly TruckStop[];
  weather: WeatherBin;
  /** The day facts' stop with the same start: its engine state before the dash hours were spread over it. */
  raw: ReadonlyMap<number, Stop>;
}

export function truckStopNear(at: LngLat, stops: readonly TruckStop[]): TruckStop | null {
  const pad = DRIVER.truckStopNameM / 111_000;
  return stops.find((s) => Math.abs(s.lngLat[1] - at[1]) <= pad && haversine(at, s.lngLat) <= DRIVER.truckStopNameM) ?? null;
}

/** Seconds with a measured engine state (the phone's label or sensor, never a guess or the dash hours spread out). */
export function measuredEngine(s: Stop): { measuredS: number; onS: number } {
  return s.engineSource === 'label' || s.engineSource === 'sensor' ? { measuredS: s.onS + s.offS, onS: s.onS } : { measuredS: 0, onS: 0 };
}

export function placeStop(s: Stop, c: PlaceContext): PlacedStop {
  const at: LngLat = [s.lng, s.lat];
  const lengthS = (s.endTs - s.startTs) / 1000;
  const radius = { shipper: WORK.atPin.pickupRadiusM, receiver: WORK.atPin.deliveryRadiusM };
  const pin = c.pins.find((p) => haversine(at, p.at) <= Math.max(radius[p.role], WORK.atPin.stayRadiusM));
  const listed = truckStopNear(at, c.truckStops);
  const place = pin ? pin.role
    : s.kind === 'pickup' ? 'shipper' : s.kind === 'delivery' ? 'receiver'
      : s.fillupId || s.kind === 'fuel' ? 'fuel'
        : lengthS >= DRIVER.longRestS ? 'longRest'
          : c.quick.some((q) => q.startTs < s.endTs && q.endTs > s.startTs) ? 'quick'
            : lengthS < DRIVER.trafficMaxS && !listed ? 'traffic' : 'truckStop';
  return { startTs: s.startTs, endTs: s.endTs, at, place, name: listed?.name ?? null, weather: c.weather, ...measuredEngine(c.raw.get(s.startTs) ?? s) };
}
