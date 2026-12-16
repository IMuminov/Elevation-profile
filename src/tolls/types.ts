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
  /** a route is charged when it passes this close (m); default TOLL_POINT_TOL_M. Small for ramp gantries near a mainline. */
  radiusM?: number;
}

/** A time-of-entry column: applies when the entry time falls in one of its bands ("HH:MM", end exclusive). */
export interface TimedColumn {
  key: string;
  label: string;
  weekdays: Array<[string, string]>;
  /** Sat/Sun bands; absent = none */
  weekends?: Array<[string, string]>;
  /** bands by weekday (0 = Sunday … 6 = Saturday); a weekday listed here uses these bands instead of `weekdays`/`weekends` (e.g. "Sunday–Thursday nights") */
  byDay?: Partial<Record<number, Array<[string, string]>>>;
}

/**
 * Columns for transponders issued by the listed agencies (e.g. NY E-ZPass at the Mario Cuomo Bridge): `key` by
 * default, or the first `steps` column whose bands contain the entry time (wall clock in `zone`).
 */
export interface IssuerRule {
  /** issuing agencies ('*' = any; list a '*' rule last) */
  agencies: string[];
  key: string;
  label: string;
  zone?: string;
  steps?: TimedColumn[];
}

export interface PayRule {
  key: string;
  label: string;
  /** off-peak column, for transponders issued by the listed agencies ('*' = any), outside the peak time bands */
  offPeak?: { key: string; agencies: string[]; label: string };
  /** issuer-specific columns; the first rule listing the driver's agency wins over `key`/`offPeak` */
  issuers?: IssuerRule[];
}

/** fixed: one rate per pair; time-of-day: columns chosen by the facility's time bands; dynamic: a published min–max. */
export type PricingKind = 'fixed' | 'time-of-day' | 'dynamic';

/**
 * verified: official tariff loaded; pending: known facility, tariff not verified; trucks-prohibited: a 5-axle truck
 * may not use it (warning, no price); local: local toll whose rate is not tracked; out-of-scope: never shown.
 */
export type FacilityStatus = 'verified' | 'pending' | 'trucks-prohibited' | 'local' | 'out-of-scope';

/** Published limits (plan §5.3). The app warns when the default truck breaks one. */
export interface Restrictions {
  trucksProhibited?: boolean;
  maxWeightLb?: number;
  maxHeightIn?: number;
  /** e.g. "No hazardous materials" */
  hazmat?: string;
}

/**
 * A crossing credit of an area charge: entering the zone just after crossing one of `entry` (charge-point ids, in
 * their charged direction), or leaving it just before crossing one of `exit`, reduces the entry charge by the rate in
 * `rates[id]['*']` (same columns as the charge; 0 where no credit is given).
 */
export interface ZoneCredit {
  id: string;
  label: string;
  entry: string[];
  exit: string[];
}

/**
 * An area charge (kind 'zone'): charged each time the route enters one of `polygons` from outside the zone. Gaps
 * between the polygons are excluded roadways: using them does not enter the zone, and driving between two polygons
 * across them is not an entry. The charge is `rates['entry']['*']`.
 */
export interface ZoneRule {
  /** outer rings [lng, lat] (first point repeated or not) */
  polygons: LngLat[][];
  credits?: ZoneCredit[];
}

export interface RateVersion {
  id: string;
  /** ISO date-time the rates take effect; `to` exclusive, null = open-ended */
  from: string;
  to: string | null;
  sources: SourceRef[];
  /** absent = fixed */
  pricing?: PricingKind;
  /** axle counts of the rate arrays (2..7) */
  axles: number[];
  /** rate columns in each pair array, pay-major */
  pay: string[];
  /** rates[entry][exit] = flat cents, pay-major × axles; -1 = no rate published */
  rates: Record<string, Record<string, number[]>>;
  /** dynamic pricing only: the published maximum, same shape as `rates` (which then holds the minimum) */
  ratesMax?: Record<string, Record<string, number[]>>;
  /**
   * Pairs whose rates are estimates, not published figures (entry → exits; '*' = every exit of that entry, or every
   * entry when used as the key). Quoted with status 'estimated' and `estimateNote` as the reason.
   */
  estimated?: Record<string, string[]>;
  /** payment columns whose rates are estimates in every pair (e.g. a year's unpublished shoulder steps) */
  estimatedCols?: string[];
  /** axle counts whose rates are estimates in every pair (the operator prints only some classes and a rule for the rest) */
  estimatedAxles?: number[];
  /** how the estimates were derived, shown to the driver */
  estimateNote?: string;
}

/**
 * A roadway whose OSM toll tag belongs to one lane (an HOV / express lane on the same way as the general lanes) that a
 * 5-axle truck may not use: the router flags the whole roadway, but a truck in the general lanes pays nothing.
 */
export interface LaneToll {
  /** e.g. the OSM way id ("way/123061056") */
  id: string;
  name: string;
  /** the roadway's line [lng, lat], in its direction of travel */
  line: LngLat[];
  /** the operator's rule that keeps the truck out of the lane, quoted */
  rule: string;
  url: string;
}

export interface Facility {
  id: string;
  name: string;
  operator: string;
  states: string[];
  fhwaIds: number[];
  /** inventory additions not in FHWA T-1 (X-1, X-2, …; docs/tolls-coverage.json) */
  extraIds?: string[];
  kind: 'ticket' | 'point' | 'zone' | 'lane';
  status: FacilityStatus;
  roads: string[];
  vehicleClass?: { scheme: string; note: string };
  payments?: Record<PaymentMethod, PayRule>;
  /** transponders accepted (e-zpass, sunpass, txtag, …); with another one the plate-billed rate applies */
  accepts?: string[];
  restrictions?: Restrictions;
  timeBands?: {
    zone: string;
    /** peak bands; on Sat/Sun `weekends` when given, else all day (weekendAllDay) or none */
    peak: {
      weekdays: Array<[string, string]>;
      weekendAllDay: boolean;
      weekends?: Array<[string, string]>;
      /** peak bands by weekday (0 = Sunday … 6 = Saturday), used instead of the above for the days listed (e.g. Friday 19:00 on) */
      byDay?: Partial<Record<number, Array<[string, string]>>>;
    };
    basis: string;
  };
  nodes?: TollNode[];
  points?: ChargePoint[];
  /** kind 'zone' only */
  zone?: ZoneRule;
  /** kind 'lane' only: roadways the router flags as tolled because of a lane trucks may not use (never charged) */
  lanes?: LaneToll[];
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
  /** byStatus also counts `no-truck-toll`: coverage rows whose operator never charges a 5-axle truck (no facility) */
  coverage: { verified: number; total: number; byStatus?: Partial<Record<FacilityStatus | 'no-truck-toll', number>> };
  /** per adapter: its region and facility ids (build bookkeeping) */
  ops?: Record<string, { region: string; facilities: string[] }>;
}

/** Driver/vehicle inputs for pricing. */
export interface TollOptions {
  axles: number;
  payment: PaymentMethod;
  /** transponder issuing agency, e.g. "NJ", "PA", "OH", "other" */
  agency: string;
  /** the driver's transponder (e-zpass, sunpass, …); absent = e-zpass */
  transponder?: string;
  /** departure time (ms epoch) */
  departure: number;
}
