export type LngLat = [number, number]; // [lng, lat] ALWAYS in this order (GeoJSON order)
export interface Waypoint {
  id: string;
  lngLat: LngLat;
  label: string;
}
export interface Route {
  coordinates: LngLat[]; // full geometry
  distance: number; // meters (from provider)
  duration: number; // seconds (from provider)
  provider: 'valhalla' | 'osrm' | 'ors-hgv' | 'gpx';
  elevations?: Array<[distanceMeters: number, elevationMeters: number]>;
  summary?: string; // e.g. "I-78 W, I-80 W"
  /** stretches the router marks as tolled (coordinate index ranges); undefined = provider gives no toll data */
  tollRuns?: TollRun[];
  /** how the candidate was requested */
  candidate?: 'standard' | 'avoid-tolls';
  /** turns along the route, in order (Valhalla's maneuvers); undefined = the provider gives none */
  turns?: RouteTurn[];
}
export type TurnKind =
  | 'slight-right' | 'right' | 'sharp-right' | 'uturn-right' | 'uturn-left' | 'sharp-left' | 'left' | 'slight-left'
  | 'ramp-straight' | 'ramp-right' | 'ramp-left' | 'exit-right' | 'exit-left' | 'keep-right' | 'keep-left'
  | 'merge' | 'merge-right' | 'merge-left' | 'roundabout' | 'ferry' | 'arrive' | 'arrive-right' | 'arrive-left';
/** One turn of a route. */
export interface RouteTurn {
  atM: number; // distance along the route, meters
  kind: TurnKind;
  road?: string; // the road it goes onto ("I 80 West", "Washington Street")
  exit?: string; // exit number ("34A")
  roundaboutExit?: number;
}
/** A continuous toll-flagged stretch of a route. */
export interface TollRun {
  from: number; // index into Route.coordinates
  to: number;
  names: string[]; // street names on the stretch
  exit?: string; // exit number signed where the route leaves it
}
export interface ProfilePoint {
  d: number; // distance along route, meters
  lng: number;
  lat: number;
  eRaw: number; // sampled elevation, meters
  e: number; // smoothed elevation, meters
  grade: number; // percent, signed, smoothed over window (+ = uphill in travel direction)
}
export interface Profile {
  points: ProfilePoint[]; // evenly spaced by `step`
  step: number; // meters between points
  demZoom: number; // zoom level of DEM tiles used
  stats: ProfileStats;
  climbs: Segment[]; // significant climbs
  descents: Segment[]; // significant descents
  steepSections: Segment[]; // |grade| over threshold for min length
  missingFraction?: number; // 0..1 share of samples with no DEM data (filled by interpolation)
}
export interface ProfileStats {
  totalDistance: number;
  ascent: number;
  descent: number;
  minElev: number;
  maxElev: number;
  minElevAt: number;
  maxElevAt: number;
  maxGrade: number;
  maxGradeAt: number;
  minGrade: number;
  minGradeAt: number;
}
export interface Segment {
  startD: number;
  endD: number; // meters along route
  startE: number;
  endE: number; // meters
  gain: number; // signed meters
  avgGrade: number;
  maxGrade: number; // percent (signed)
}
export interface GeoFix {
  lngLat: LngLat;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}
export interface RouteProgress {
  distanceAlong: number; // meters
  offsetMeters: number; // perpendicular distance from route
  segmentIndex: number; // index into profile.points
  offRoute: boolean;
  snapped: LngLat;
}
