export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const PHOTON_URL = 'https://photon.komoot.io';
export const OSRM_URL = 'https://router.project-osrm.org';
export const ORS_URL = 'https://api.openrouteservice.org';
export const US_BOUNDS: [[number, number], [number, number]] = [
  [-125.0, 24.4],
  [-66.9, 49.4],
];
export const SEARCH_BBOX = [-179.2, 18.9, -66.9, 71.4] as const;
export const DEFAULT_EXAGGERATION = 1.5;
export const DEFAULT_TINT_OPACITY = 0.55;
export const TILE_CACHE_MAX = 300;
export const TILE_FETCH_CONCURRENCY = 8;
export const MAX_TILES_PER_PROFILE = 600;
export const PROFILE_MAX_POINTS = 6000;
export const PROFILE_MIN_STEP = 25;
export const GRADE_WINDOW_M = 300;
export const DESPIKE_MAX_GRADE = 12;
export const DESPIKE_MAX_LEN_M = 500;
export const HYSTERESIS_M = 3;
export const STEEP_RULES = [
  { minGrade: 5, minLen: 805 },
  { minGrade: 4, minLen: 1609 },
];
export const STEEP_MERGE_GAP_M = 200;
export const CLIMB_MIN_GAIN_M = 60;
export const CLIMB_MIN_AVG_GRADE = 2;
export const CLIMB_MAX_DIP_M = 10;
export const OFF_ROUTE_M = 250;
export const OFF_ROUTE_FIXES = 3;
export const LOOKAHEAD_PRESETS_MI = [5, 10, 25, 50];
export const GRADE_CLASSES = [
  { max: 2, color: '#2e7d32', label: 'flat' },
  { max: 4, color: '#9ccc65', label: 'gentle' },
  { max: 6, color: '#fbc02d', label: 'moderate' },
  { max: 8, color: '#f57c00', label: 'steep' },
  { max: Infinity, color: '#c62828', label: 'very steep' },
];
