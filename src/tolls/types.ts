import type { LngLat } from '../types';

/** How the driver pays. Facilities map these onto their own rate columns. */
export type PaymentMethod = 'ezpass' | 'plate' | 'cash';

export interface SourceRef {
  title: string;
  url: string;
}

export interface TollNode {
  /** interchange number as the operator publishes it (e.g. "74", "14C", "239") */
  id: string;
  name: string;
  road: string;
  /** official milepost, where published */
  mp?: number;
  /** one or more locations (both carriageways / plazas) */
  at: LngLat[];
}

/** A charge collected at one place in one direction (bridge, tunnel, gantry). */
export interface ChargePoint {
  id: string;
  name: string;
  at: LngLat;
  /** compass bearing of the charged direction of travel */
  bearing: number;
}

export interface PayRule {
  key: string;
  label: string;
  /** off-peak column, for transponders issued by the listed agencies, outside the peak time bands */
  offPeak?: { key: string; agencies: string[]; label: string };
}

export interface RateVersion {
  id: string;
  /** ISO date-time the rates take effect; `to` exclusive, null = open-ended */
  from: string;
  to: string | null;
  sources: SourceRef[];
  /** axle counts of the rate arrays (2..7) */
  axles: number[];
  /** rate columns in each pair array, pay-major */
  pay: string[];
  /** rates[entry][exit] = flat cents, pay-major × axles; -1 = no rate published */
  rates: Record<string, Record<string, number[]>>;
}

export interface Facility {
  id: string;
  name: string;
  operator: string;
  states: string[];
  fhwaIds: number[];
  kind: 'ticket' | 'point';
  /** verified: official tariff loaded; pending: known facility, tariff not verified */
  status: 'verified' | 'pending';
  roads: string[];
  vehicleClass?: { scheme: string; note: string };
  payments?: Record<PaymentMethod, PayRule>;
  timeBands?: {
    zone: string;
    peak: { weekdays: Array<[string, string]>; weekendAllDay: boolean };
    basis: string;
  };
  nodes?: TollNode[];
  points?: ChargePoint[];
  notes: string[];
  sources: SourceRef[];
  verified: string;
  versions: RateVersion[];
}

export interface TariffRegion {
  schema: number;
  region: string;
  generated: string;
  bbox: [number, number, number, number];
  facilities: Facility[];
}

export interface TariffIndex {
  schema: number;
  generated: string;
  regions: Array<{ id: string; file: string; bbox: [number, number, number, number]; states: string[] }>;
  coverage: { verified: number; total: number };
}

/** Driver/vehicle inputs for pricing. */
export interface TollOptions {
  axles: number;
  payment: PaymentMethod;
  /** transponder issuing agency, e.g. "NJ", "PA", "OH", "other" */
  agency: string;
  /** departure time (ms epoch) */
  departure: number;
}
