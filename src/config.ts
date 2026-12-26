export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/** The Satellite look (src/map/basemapMode.ts): USGS The National Map aerial photos, US public domain, no key. */
export const RASTER_BASEMAPS = {
  satellite: {
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>',
  },
  maxzoom: 16,
} as const;
export const PHOTON_URL = 'https://photon.komoot.io';
/** Fallback geocoder when Photon fails or returns nothing (OSM Nominatim; CORS-enabled). */
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
/** US ZIP code lookup (CORS-enabled, no key). */
export const ZIP_LOOKUP_URL = 'https://api.zippopotam.us/us';
export const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
export const DRY_VAN = {
  height: 13.5 * 0.3048,
  width: 8.5 * 0.3048,
  length: 65 * 0.3048,
  weight: 80000 * 0.00045359237,
};
export const OSRM_URL = 'https://router.project-osrm.org';
export const ORS_URL = 'https://api.openrouteservice.org';
export const US_BOUNDS: [[number, number], [number, number]] = [
  [-125.0, 24.4],
  [-66.9, 49.4],
];
export const SEARCH_BBOX = [-179.2, 18.9, -66.9, 71.4] as const;
/**
 * The Map look, fixed (WEEKS_TRIPS_PLAN Part 1): 3D terrain height (visual only, never in any elevation, grade or cost
 * figure) and the strength of the height colours. The shading is always on in the Map look, off on Satellite.
 */
export const MAP_LOOK = { exaggeration: 1.5, tintOpacity: 0.1 } as const;
/** Saved-settings version of the map settings: 1 = two looks, 3D off after the update (src/state/store.ts readTerrain). */
export const TERRAIN_SCHEMA = 1;
/**
 * Basemap layers a truck route does not need, dropped from the style before it is set (src/map/style.ts leanStyle):
 * exact ids, ids that start with one of `prefixes` and ids that contain one of `idParts`. Sources left without a layer go too.
 */
export const MAP_LEAN = {
  ids: [
    'natural_earth', 'building', 'building-3d', 'airport',
    'landuse_pitch', 'landuse_track', 'landuse_cemetery', 'landuse_hospital', 'landuse_school', 'road_area_pattern',
    'highway-name-path',
  ],
  prefixes: ['poi_', 'aeroway_'],
  idParts: ['path_pedestrian', 'transit_rail'],
} as const;
export const TILE_CACHE_MAX = 300;
export const TILE_FETCH_CONCURRENCY = 8;
export const MAX_TILES_PER_PROFILE = 600;
export const PROFILE_MAX_POINTS = 6000;
export const PROFILE_MIN_STEP = 25;
export const GRADE_WINDOW_M = 500;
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
/** Five steepness classes by |grade| (%). Their colours are the tokens `--grade-1` … `--grade-5` (src/styles/charts.css). */
export const GRADE_CLASSES = [
  { max: 2, label: 'flat' },
  { max: 4, label: 'gentle' },
  { max: 6, label: 'moderate' },
  { max: 8, label: 'steep' },
  { max: Infinity, label: 'very steep' },
];
/**
 * Design G8, the signed grade strip under the profile: flat under `flatPct`, a soft climb / descent up to `steepPct`, a
 * strong one from there (tokens `--grade-flat`, `--grade-climb(-soft)`, `--grade-descent(-soft)`). Each `binPx`-wide
 * column of the strip shows the mean grade under it, so single noisy samples do not speckle it. Sizes in CSS px.
 * The profile's y range leaves `heightPx + gapPx + lineClearPx` under the lowest point, so the strip never covers the line.
 * `markMinPx`: in a scheme without hues (Ink, `--grade-marks: 1`) a climb or descent run at least this wide carries a ▲ / ▼.
 */
export const GRADE_STRIP = { flatPct: 2, steepPct: 6, heightPx: 10, gapPx: 2, binPx: 4, lineClearPx: 2, markMinPx: 16 } as const;

// Live tracking (phase 6)
export const TRACKER_WINDOW_BACK = 50;
export const TRACKER_WINDOW_FWD = 400;
export const TRACKER_FULL_SCAN_M = 1000;
export const TRACKER_PREFER_AHEAD_M = 30;
export const TRACKER_BEHIND_TOLERANCE_M = 30;
export const GPS_STALE_MS = 15000;
/**
 * Live numbers (chart marker, stats, lookahead) move with each GPS fix (~1/s). When a fix is late (none for
 * `LIVE_DEAD_RECKON_AFTER_MS`), they are carried forward every `LIVE_TICK_MS` by dead-reckoning. Was 300 ms always:
 * three redraws of every live screen a second for no visible change (battery, phone heat; DECISIONS 2026-12-21).
 */
export const LIVE_TICK_MS = 1000;
export const LIVE_DEAD_RECKON_AFTER_MS = 1500;
/**
 * The truck on the map and the follow camera move in steps this far apart (5 a second), each one map redraw: a redraw
 * is the most expensive thing the app does on a phone (DECISIONS 2026-12-21).
 */
export const LIVE_DRAW_FRAME_MS = 200;
/** Road and place names appear at once: MapLibre redraws the map every frame while a name fades in or out. */
export const MAP_LABEL_FADE_MS = 0;
/** The GPS accuracy circle shows only when it reaches past the truck's dot (px): each move of it redraws the map again. */
export const ACCURACY_CIRCLE_MIN_PX = 14;
/** Parked while driving mode is on: with no move of `moveM` for `afterMs` the screen may go dark; moving keeps it on again. */
export const PARKED_SCREEN = { afterMs: 10 * 60_000, moveM: 75 } as const;
/** The place name on the dashboard chart: ask the geocoder again only after this far and this long. */
export const CITY_LABEL = { minMoveM: 1500, minGapMs: 15_000 } as const;
/**
 * "150 mi → AZ" beside the city name: miles to the next state line (owner, 2026-12-21). Outlines: public/states/, made by
 * scripts/states/build.mjs from the US Census 1:5,000,000 state boundaries (public domain). The route's state is looked
 * up every `strideM` and each change narrowed down; a stay in a state shorter than `minStayM` is a wobble over the line.
 */
export const STATE_LINES = { url: './states/borders.json', strideM: 2000, minStayM: 500, fetchTimeoutMs: 15000 } as const;
/** Never extrapolate further than this past the last GPS fix. */
export const LIVE_EXTRAPOLATE_MAX_MS = 4000;
export const FOLLOW_PAUSE_MS = 10000;
/**
 * Live follow: the truck sits this fraction of the *visible* map's height below its centre, so more road ahead shows.
 * Visible = the map minus what the planner card and the bottom sheet cover (the map's padding); 0.25 puts the truck
 * three quarters of the way down the part of the map you can see.
 */
export const FOLLOW_AHEAD_FRACTION = 0.25;

/** Camera tilt (degrees) whenever the app tilts the map into 3D: the 3D button, live follow, chart jumps. */
export const MAP_TILT = 45;


/** The map's tilt limit (degrees). */
export const MAP_MAX_PITCH = 60;

/** Expanded elevation chart: one-finger swipe pans the visible range (see src/chart/swipePan.ts). */
export const CHART_SWIPE_SLOP_PX = 8;
/** Press and hold this long without moving, then drag, to scrub the cursor instead of panning. */
export const CHART_SCRUB_HOLD_MS = 350;
/** Fling: velocity decays as exp(-t / tau). */
export const CHART_FLING_TAU_MS = 325;
/** Fling stops below this speed (px/ms); a release slower than it starts no fling at all. */
export const CHART_FLING_MIN_PX_PER_MS = 0.05;
export const ALERT_DISTANCE_M = 3218.688; // 2 mi
/** A route's name on the Map (src/routing/mainRoads.ts): at most `maxRoads` roads, each at least `minShare` of its length. */
export const ROUTE_NAME = { maxRoads: 3, minShare: 0.08 } as const;
/** A burst of changes to the stops or the truck (a pin dragged, a number typed) asks for a route once, this long after
 *  the last one. A single change asks at once. */
export const ROUTE_REQUEST_DEBOUNCE_MS = 400;
/** "Grade in 3 sec": project the truck this many seconds ahead at its current speed. */
export const PREDICT_HORIZON_S = 3;
export const MIN_MOVING_MPS = 2;
export const MIN_ETA_SPEED_MPS = 5;
export const SPEED_EMA_ALPHA = 0.3;

/** Persistence (PLAN §10) */
export const LAST_ROUTE_KEY = 'ep:last-route:v1';
export const RECENT_KEY = 'ep:recent:v1';
export const RECENT_MAX = 8;
export const URL_UPDATE_DEBOUNCE_MS = 500;
export const REVERSE_GEOCODE_INTERVAL_MS = 1100;
export const GPX_MAX_BYTES = 20 * 1024 * 1024;

/** PWA runtime caching (PLAN §10) */
export const DEM_CACHE = { name: 'dem-tiles', maxEntries: 2000, maxAgeSeconds: 30 * 24 * 3600 };
/** Basemap tiles, fonts and icons: their addresses carry the data version (`/planet/<version>/…`), so a cached copy is kept, not fetched again. */
export const BASEMAP_CACHE = { name: 'basemap', maxEntries: 3000, maxAgeSeconds: 30 * 24 * 3600 };
/** The basemap style and tile index name the current version: network first, the cached copy when the network is slow or down. */
export const BASEMAP_META_CACHE = { name: 'basemap-meta', maxEntries: 10, networkTimeoutSeconds: 3 };
/** OpenFreeMap requests that name the data version: the style (`/styles/…`) and the TileJSON (`/planet`). */
export const BASEMAP_META_URL = /^https:\/\/tiles\.openfreemap\.org\/(styles\/[^/]+|planet)\/?$/;
/** Every other OpenFreeMap request: versioned vector tiles, the natural-earth relief, fonts and sprites. */
export const BASEMAP_TILE_URL = /^https:\/\/tiles\.openfreemap\.org\/(?!styles\/[^/]+\/?$|planet\/?$)/;
/** USGS aerial tiles: kept on the device for a month, so a place seen once opens at once next time. */
export const IMAGERY_CACHE = {
  name: 'imagery-tiles',
  urlPattern: /^https:\/\/basemap\.nationalmap\.gov\/arcgis\/rest\/services\//,
  maxEntries: 4000,
  maxAgeSeconds: 30 * 24 * 3600,
};

/** Warn when more than this share of a route has no elevation data. */
export const MISSING_DATA_WARN_FRACTION = 0.05;

/** Map long-press (tap and hold) to inspect a point. */
export const LONG_PRESS_MS = 600;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;
/** After a long press fires, the release click within this window is ignored. */
export const LONG_PRESS_CLICK_SUPPRESS_MS = 400;
/** Ignore the click that the browser sends right after a long press is released. */
export const LONG_PRESS_CLICK_GUARD_MS = 500;

/** Hillshade strength ramps up with zoom: [zoom, exaggeration] stops. */
export const HILLSHADE_ZOOM_STOPS: Array<[number, number]> = [
  [5, 0.1],
  [10, 0.15],
  [14, 0.2],
];
/** Tint fades at high zoom (factor × user tint opacity) so streets, buildings and trails show through. */
export const TINT_ZOOM_FADE: Array<[number, number]> = [
  [12, 1],
  [16, 0.45],
];


/** Startup: the basemap style may be slow; the planner and terrain never wait for it. */
export const STYLE_TIMEOUT_MS = 20000;

/** iPad workspace layout (CSS px). */
export const WORKSPACE_MIN_WIDTH = 600;
/** Navigation between the pages (Today · Trips · Money · Map): a bottom bar below WORKSPACE_MIN_WIDTH, a side rail from it up. */
export const NAV = { barHeightPx: 56, railWidthPx: 92, compactRailWidthPx: 64,
  /** The menu shrinks to half its size after this long without a touch. */
  idleMs: 3000,
  /** …and this long after it grew because a scroll stopped. */
  afterScrollMs: 2000,
  /** This long with no movement means the scroll has stopped. */
  stopMs: 250,
  /** A finger or a held mouse moving this far is scrolling, not tapping. */
  dragPx: 8,
  /** A finger sliding along the menu may stray this far off it (px) and still choose. */
  slideReachPx: 40,
  /** The mouse this close to the small menu (px) makes it grow. */
  mouseNearPx: 40,
  /** localStorage: 'off' keeps the menu always full size (browser tests). */
  foldKey: 'ep:menuFold' } as const;
/** The native-feeling UI kit (src/ui/stack.ts, sheet.ts, largeTitle.ts). */
/** The Money page. */
export const MONEY_UI = {
  /** The weeks list and the week sit side by side from this page width (px), and never on a phone. */
  splitMinWidth: 640,
  /** Remembered segment key of the Money page. */
  segmentKey: 'money',
} as const;
/** The small DOM/SVG charts (src/chart/columns.ts, src/chart/waterfall.ts; design review §2.3). */
export const CHARTS = {
  /** Height of a column chart's plot area (px), not counting the labels under it. */
  columnPlotPx: 112,
  /** A column is a tap target: at least this wide (px), so the chart shows as many weeks as fit, within these bounds. */
  columnMinPx: 44,
  minColumns: 4,
  maxColumns: 12,
  /** Bars are at most this thick (px) with this gap between touching marks (set as `--viz-gap` on the chart). */
  barMaxPx: 24,
  gapPx: 2,
  /** A non-zero bar is at least this many px long, so a small value never vanishes. */
  minBarPx: 2,
  /** A column's slot is at most this wide (px): with few weeks on a wide screen the group is centred, not stretched thin. */
  columnSlotMaxPx: 120,
  /** Headroom above / below the tallest column for its printed value (a share of the value span). */
  columnHeadroom: 0.22,
  /** A printed column value sits this far (px) above a positive bar's top, and `columnLabelGapPx` below a negative one. */
  columnLabelPx: 18,
  columnLabelGapPx: 2,
  /** The week chart's share of the page width beside the weeks list (wide Money), and the page + card padding (px). */
  columnPaneShare: 0.6,
  columnInsetPx: 56,
  /** A waterfall bar's thickness (px; set as `--viz-wf-bar` on the chart), and its least width (% of the track). */
  waterfallBarPx: 14,
  waterfallMinPct: 0.6,
  /** Height of a dot strip's / line chart's plot (px). */
  dotPlotPx: 120,
  linePlotPx: 120,
  /** The point charts' marks start this far in (% of the width; the axis labels live to its left) and end by this. */
  pointLeftPct: 12,
  pointRightPct: 96,
  /** A dot's diameter (px). */
  dotPx: 12,
  /** The MPG line shows at most this many fill-up intervals (the newest). */
  maxLinePoints: 16,
  /** The price dumbbells show at most this many fill-ups (the newest). */
  maxDumbbells: 8,
} as const;
export const FUEL_UI = {
  /** Remembered segment key of the Trips page. */
  segmentKey: 'trips',
  /** Days: the list and the Day screen sit side by side from this page width (px), and never on a phone. */
  splitMinWidth: 640,
} as const;
/** Pull to refresh (src/ui/pullRefresh.ts): drag a page down from its top, let go past the threshold. */
export const PULL_REFRESH = {
  /** The finger must travel this far (px) before the page follows it (a tap or a wobble is not a pull). */
  startPx: 10,
  /** Past this much pull (px of the indicator's travel) letting go refreshes. */
  thresholdPx: 64,
  /** The indicator never goes further than this (px): the pull gets heavier the further it goes. */
  maxPx: 110,
  /** The spinner stays at least this long (ms), so a quick answer still reads as a refresh. */
  minSpinMs: 700,
  /** A new web version is waited for this long (ms) after the check before the pull gives up on it. */
  updateWaitMs: 6000,
} as const;

/**
 * How things move (docs/DECISIONS.md, 2026-12-26). One critically damped spring for everything that slides, as iOS has
 * it: quick to start, soft to stop, no bounce. The CSS side of it is in src/styles/motion.css.
 */
export const MOTION = {
  /** Seconds: the spring's "response". 0.38 has done 90 % of the way in about 0.24 s and rests at about 0.5 s. */
  response: 0.38,
  /** A slide is over when it is this near its end (px), and never lasts longer than this (ms). */
  restPx: 0.2,
  maxMs: 640,
  /** One key frame every this many ms, for screens of up to 120 pictures a second (the browser fills in between them). */
  frameMs: 8,
  /** The screen under a pushed one moves this share of the width, and is dimmed this much. */
  parallax: 0.3,
  /** Page to page (the menu): how long the page left stays under the new one. Same as --m-page in motion.css. */
  pageMs: 300,
  /** Something changed in place: the old look dissolves into the new one. */
  fadeMs: 220,
  /** With "reduce motion" on, slides become dissolves of this length. */
  reducedMs: 160,
  /** A section opening or closing. */
  revealMs: 340,
  /** A sheet or a message leaving. Same as --m-out in motion.css. */
  outMs: 280,
  /** A finger's move is a side swipe after this many px, this many times more across than down. */
  lockPx: 10,
  lockRatio: 1.3,
  /** Finger speed is read over the last this many ms; letting go projects the slide this many ms further. */
  speedMs: 100,
  projectMs: 180,
  /** The pull past the last page gets heavier: Apple's 0.55. */
  rubber: 0.55,
} as const;

/** Coming back to Safari with the page enlarged by itself (src/ui/zoomGuard.ts). */
export const ZOOM_GUARD = {
  /** A zoom up to this is the usual size. */
  slack: 1.02,
  /** When to look after the return (ms), and how long the size is held at 1. */
  checksMs: [0, 400, 1200],
  holdMs: 300,
} as const;

export const NATIVE = {
  /** A back swipe starts within this many px of the left edge and must travel at least this far (and further across than down). */
  edgeSwipeStartPx: 24,
  edgeSwipeMinPx: 80,
  /** A side swipe across a page (Weeks: the week; a trip: the trip) turns it when it travels this far, at least this
   *  many times further across than down, within this time. */
  pageSwipeMinPx: 60,
  pageSwipeRatio: 1.8,
  pageSwipeMaxMs: 800,
  /** Let go while moving back faster than this (px/ms): the swipe is called off. */
  swipeBackOffSpeed: 0.1,
  /** A sheet is dismissed by dragging it down this far, or faster than the velocity (px/ms). */
  sheetDismissPx: 80,
  sheetDismissVelocity: 0.6,
  /** Height of the thin bar that the large title collapses into. */
  barHeightPx: 44,
  /** Where a segmented control remembers its value (localStorage key prefix). */
  segmentKeyPrefix: 'ep:seg:',
} as const;
/**
 * One decision for "this is a phone" (layout, navigation, Loads, chart): narrower than WORKSPACE_MIN_WIDTH, or a
 * landscape touch screen that is short (a rotated phone), or a touch device whose screen's short side is at most
 * PHONE_SCREEN_MAX_PX (any phone, in either orientation, whatever its browser reports about its pointer).
 * Mirrored by `data-compact` on <html>.
 */
const LANDSCAPE_PHONE = '(orientation: landscape) and (max-width: 1100px) and (max-height: 540px)';
export const COMPACT_QUERY = [
  `(max-width: ${WORKSPACE_MIN_WIDTH - 0.02}px)`,
  `${LANDSCAPE_PHONE} and (pointer: coarse)`,
  `${LANDSCAPE_PHONE} and (any-pointer: coarse)`,
  `${LANDSCAPE_PHONE} and (hover: none)`,
].join(', ');
/** A touch screen whose shorter side (CSS px) is at most this is a phone; the smallest iPad is 744. */
export const PHONE_SCREEN_MAX_PX = 540;
/** A chart whose box is smaller than this switches to the three-label dashboard axes (also on tablets). */
export const CHART_CRAMPED = { width: 420, height: 220 } as const;
/**
 * Dashboard chart: axis numerals, profile outline and the size of the live tags (amber elevation, blue distance). `liveTagShift`: the live elevation
 * tag's centre sits this many times as far from the chart's left edge as it would right against the plot (1.5 = 50 %
 * further right, owner's request).
 */
export const CHART_COMPACT = { fontPx: 17, outlinePx: 3, liveTickPx: 20, liveTagShift: 1.5 } as const;
/** Below this width the sidebar floats over the map instead of taking a column. */
export const SIDEBAR_DOCK_MIN_WIDTH = 900;
export const SIDEBAR_WIDTH = 360;
export const SIDEBAR_TRANSITION_MS = 320;

// ---- tolls (estimated; see docs/TOLLS.md) ----
/** Static tariff files built by scripts/tolls/build.mjs from official sources. */
export const TOLL_INDEX_URL = './tolls/index.json';
/** An interchange counts as passed when the route comes this close to it. */
export const TOLL_NODE_TOL_M = 2000;
/** A flagged ramp/approach this short, touching a matched ticket facility, is part of that trip. */
export const TOLL_RAMP_MAX_M = 3000;
/** A flagged stretch this long or shorter, from where the route leaves a matched ticket road to where the router's
 *  flags end (or from where they start to where it gets on), is the exit (entry) plaza's maneuver: the router flags
 *  whole maneuvers. Listed as "No charge" (src/tolls/match.ts exitTails). */
export const TOLL_EXIT_TAIL_MAX_M = 45_000;
/** Two uses of the same ticket facility closer than this are one trip (the router sometimes splits them). */
export const TOLL_MERGE_GAP_M = 8000;
/** Flagged stretches shorter than this that match no facility are ignored (ramp fragments). */
export const TOLL_UNCOVERED_MIN_M = 1000;
/** A charge point (bridge, tunnel, gantry) is crossed when the route passes this close… */
export const TOLL_POINT_TOL_M = 250;
/** …heading within this angle of the charged direction. */
export const TOLL_POINT_BEARING_DEG = 60;
/** A flagged approach this close to a charge point it does not cross is explained by it (no charge). */
export const TOLL_AREA_TOL_M = 3000;
/** Lane-only tolls: the route follows a listed roadway within this distance (m)… */
export const TOLL_LANE_TOL_M = 15;
/** …for at least this length (m) of a flagged stretch: the flag is the truck-banned lane's, "No charge". */
export const TOLL_LANE_MIN_M = 200;
/** …and the flagged stretch is no longer than the roadway followed plus this (m): the router flags a whole maneuver. */
export const TOLL_LANE_SLACK_M = 5000;
/** Area charges (NYC congestion relief zone): the route is sampled at least this often (m)… */
export const TOLL_ZONE_STEP_M = 10;
/** …a sample outside the zone's polygons but this close to one is on an excluded roadway between them (FDR Drive, West Side Highway)… */
export const TOLL_ZONE_EDGE_M = 150;
/** …a stretch inside a polygon shorter than this is a geometry offset of an excluded roadway, not a use of local streets… */
export const TOLL_ZONE_MIN_INSIDE_M = 60;
/** …and a crossing-credit tunnel counts when crossed this close (along the route) before the entry or after the exit. */
export const TOLL_ZONE_CREDIT_M = 3000;
/** Long trips also get a toll-avoiding candidate (one extra, rate-limited request). */
export const TOLL_AVOID_MIN_M = 80_000;
/** The public truck router rejects one request longer than 1500 km; long trips are split into legs of at most this. */
export const TRUCK_MAX_LEG_M = 1_000_000;
/**
 * A trip this long by road (straight line × `roadFactor`) is sent to OpenRouteService's truck profile, when the owner
 * has entered a key: it takes up to 6,000 km in one request (public API, 2,000 requests a day), where the public truck
 * router refuses over 1,500 km and the trip would be split into legs. Without a key, or if ORS fails, the legs are used.
 */
export const LONG_TRIP = { roadFactor: 1.2, minRoadM: 1_300_000 } as const;
/** At most this many route candidates are shown. */
export const MAX_ROUTE_CANDIDATES = 4;

/**
 * Other ways to go (src/routing/corridors.ts): when the router offers fewer than `minRoutes` routes for a trip of at
 * least `minTripM` (the public truck router offers none over 1,500 km), extra routes, up to `wantRoutes` in all, are
 * steered through a hub city well
 * away from every route found: at least `minOffsetM` or `offsetShare` of the trip from each, at most `maxDetour` times the
 * straight line, and not within `endShare` of the trip from either end. At most `maxTries` hubs are tried; a route more
 * than `maxSlower` times the fastest is dropped. The hubs are interstate junction cities (public places, rounded).
 */
/**
 * Picking the best route (src/routing/decide.ts). The owner's order: bad weather first, then the time to get there, then
 * money (tolls + fuel), then miles; climb only settles what is still even. A factor decides only when two routes differ by at least its margin; a smaller
 * difference passes the decision to the next factor.
 */
export const DECIDE = {
  /** Weather score (src/weather/routesCompare.ts HAZARD_WEIGHT): about one snowy place. */
  weatherScore: 4,
  /** Tolls + fuel (dollars). */
  costUsd: 10,
  /** Time to get there, rest breaks included (s): half an hour. */
  timeS: 1_800,
  /** Distance (m): 25 miles. */
  distanceM: 40_234,
  /** Total climb (m): about 3,000 ft. */
  climbM: 914.4,
} as const;

/** Planning near the pickup: the app does not start driving by itself until the truck is this far from it (30 miles). */
export const AUTO_DRIVE = {
  pickupRadiusM: 48_280,
  /** How long to wait for a position before deciding (ms); no position means no automatic start. */
  hereTimeoutMs: 10_000,
} as const;

export const CORRIDOR = {
  minTripM: 300_000,
  minRoutes: 2,
  wantRoutes: 3,
  maxDetour: 1.25,
  minOffsetM: 120_000,
  offsetShare: 0.06,
  endShare: 0.15,
  maxTries: 4,
  maxSlower: 1.3,
  hubs: [
    ['Albuquerque NM', [-106.65, 35.08]],
    ['Amarillo TX', [-101.83, 35.22]],
    ['Atlanta GA', [-84.39, 33.75]],
    ['Baltimore MD', [-76.61, 39.29]],
    ['Billings MT', [-108.50, 45.78]],
    ['Birmingham AL', [-86.80, 33.52]],
    ['Boise ID', [-116.20, 43.62]],
    ['Buffalo NY', [-78.88, 42.89]],
    ['Butte MT', [-112.53, 46.00]],
    ['Charlotte NC', [-80.84, 35.23]],
    ['Chattanooga TN', [-85.31, 35.05]],
    ['Cheyenne WY', [-104.82, 41.14]],
    ['Chicago IL', [-87.63, 41.88]],
    ['Cincinnati OH', [-84.51, 39.10]],
    ['Cleveland OH', [-81.69, 41.50]],
    ['Columbus OH', [-82.99, 39.96]],
    ['Dallas TX', [-96.80, 32.78]],
    ['Denver CO', [-104.99, 39.74]],
    ['Des Moines IA', [-93.61, 41.59]],
    ['Detroit MI', [-83.05, 42.33]],
    ['El Paso TX', [-106.49, 31.76]],
    ['Fargo ND', [-96.79, 46.88]],
    ['Flagstaff AZ', [-111.65, 35.20]],
    ['Fort Worth TX', [-97.33, 32.76]],
    ['Grand Junction CO', [-108.55, 39.06]],
    ['Harrisburg PA', [-76.88, 40.27]],
    ['Houston TX', [-95.37, 29.76]],
    ['Indianapolis IN', [-86.16, 39.77]],
    ['Jackson MS', [-90.18, 32.30]],
    ['Jacksonville FL', [-81.66, 30.33]],
    ['Kansas City MO', [-94.58, 39.10]],
    ['Knoxville TN', [-83.92, 35.96]],
    ['Laredo TX', [-99.51, 27.53]],
    ['Las Vegas NV', [-115.14, 36.17]],
    ['Little Rock AR', [-92.29, 34.75]],
    ['Los Angeles CA', [-118.24, 34.05]],
    ['Louisville KY', [-85.76, 38.25]],
    ['Lubbock TX', [-101.85, 33.58]],
    ['Memphis TN', [-90.05, 35.15]],
    ['Minneapolis MN', [-93.27, 44.98]],
    ['Missoula MT', [-114.00, 46.87]],
    ['Nashville TN', [-86.78, 36.16]],
    ['New Orleans LA', [-90.07, 29.95]],
    ['Oklahoma City OK', [-97.52, 35.47]],
    ['Omaha NE', [-95.94, 41.26]],
    ['Phoenix AZ', [-112.07, 33.45]],
    ['Pittsburgh PA', [-79.99, 40.44]],
    ['Portland OR', [-122.68, 45.52]],
    ['Rapid City SD', [-103.23, 44.08]],
    ['Reno NV', [-119.81, 39.53]],
    ['Richmond VA', [-77.44, 37.54]],
    ['Sacramento CA', [-121.49, 38.58]],
    ['Salt Lake City UT', [-111.89, 40.76]],
    ['San Antonio TX', [-98.49, 29.42]],
    ['Seattle WA', [-122.33, 47.61]],
    ['Shreveport LA', [-93.75, 32.53]],
    ['Sioux Falls SD', [-96.73, 43.55]],
    ['Spokane WA', [-117.43, 47.66]],
    ['Springfield MO', [-93.29, 37.21]],
    ['St. Louis MO', [-90.20, 38.63]],
    ['Tucson AZ', [-110.97, 32.22]],
    ['Tulsa OK', [-95.99, 36.15]],
    ['Wichita KS', [-97.34, 37.69]],
    ['Winnemucca NV', [-117.74, 40.97]],
    ['Rock Springs WY', [-109.20, 41.59]],
    ['North Platte NE', [-100.77, 41.12]],
    ['Salina KS', [-97.61, 38.84]],
    ['Tucumcari NM', [-103.72, 35.17]],
    ['Green River UT', [-110.16, 38.99]],
    ['Columbia SC', [-81.03, 34.00]],
    ['Raleigh NC', [-78.64, 35.78]],
    ['Mobile AL', [-88.04, 30.69]],
    ['Albany NY', [-73.76, 42.65]],
    ['Bismarck ND', [-100.78, 46.81]],
    ['Twin Falls ID', [-114.46, 42.56]],
  ] as ReadonlyArray<readonly [string, readonly [number, number]]>,
} as const;
/** Defaults for the cost comparison (editable in the Compare tolls panel). */
export const TOLL_DEFAULTS = {
  axles: 5,
  payment: 'ezpass',
  agency: 'other',
  transponder: 'e-zpass',
  dieselPrice: 4.0,
  mpg: 7.5,
} as const;

/** Transponders a facility may accept (Facility.accepts); "My transponder" in the toll settings. */
export const TRANSPONDERS: ReadonlyArray<readonly [string, string]> = [
  ['e-zpass', 'E-ZPass'],
  ['sunpass', 'SunPass'],
  ['txtag', 'TxTag'],
  ['peach-pass', 'Peach Pass'],
  ['fastrak', 'FasTrak'],
  ['k-tag', 'K-TAG'],
  ['pikepass', 'PikePass'],
  ['nc-quickpass', 'NC Quick Pass'],
  ['good-to-go', 'Good To Go!'],
  ['expresstoll', 'ExpressToll'],
];
/** The truck checked against published restrictions (plan §5.3): 5-axle tractor-trailer, 80,000 lb, 13 ft 6 in. */
export const TOLL_TRUCK = { weightLb: 80_000, heightIn: 162 } as const;

/** The elevation profile's Y axis never spans less than this (100 ft; 30 m for metric). */
export const Y_MIN_SPAN_FT = 100;
export const Y_MIN_SPAN_M = 30;

/** Loads from the Telegram load-board bot (repository IMuminov/load-board-bot), shown on Money and Today.
 *  Telegram confirms who is asking ("Log in with Telegram", or opened from the bot's button), so there is nothing to set up here. */
export const LOADS = {
  api: 'https://load-board-bot.imuminov1-618.workers.dev/api',
  /** The Telegram login saved on this device (Telegram's signed login, not a password). */
  authStorageKey: 'ep:loads-auth',
  /** The login code from the bot's /app is this many digits (12 since the bot's Phase 20 change). */
  codeDigits: 12,
  /** An older bot gives 8-digit codes: still accepted, so the site works with either bot. */
  oldCodeDigits: 8,
  widgetSrc: 'https://telegram.org/js/telegram-widget.js?22',
  requestTimeoutMs: 12_000,
  /** Refresh while the page is open and visible. */
  pollMs: 60_000,
  /** Opening a page or returning to the app re-reads the bot only when the last read began at least this long ago (ms). */
  refreshMinGapMs: 10_000,
} as const;

/** Diesel fill-ups the owner logs in the bot (button "Fill up"), shown on Trips → Fill-ups. */
export const FILLUPS = {
  /** A Google Maps search for a fill-up's saved coordinates (lat,lng appended). */
  mapsQueryUrl: 'https://www.google.com/maps/search/?api=1&query=',
  /** The copy kept on this device (one JSON object: { v, syncedAt, items }). */
  storageKey: 'ep:fillups:v1',
  /** The most fill-ups kept (the oldest go first). */
  maxKept: 2000,
  /** Planning fuel economy (deadhead fuel, the toll comparison, the MPG chart's line, idle in load estimates) is learned
   *  from the newest this many fill-up intervals with trip miles (src/fuel/measuredMpg.ts; owner, 2026-12-12). */
  planningIntervals: 10,
} as const;

/** The Fill-ups page (Log in the bar; owner's choice E, 2026-12-23): price and MPG with their trend, and the states. */
export const LOG_UI = {
  /** The newest this many fill-ups are on the two graphs. */
  chartFills: 30,
  /** The trend line is the average of this many fill-ups up to each one; it starts once there are `trendMin`. */
  trendFills: 5, trendMin: 3,
  /** The arrow compares the newest `trendFills` with as many before; fewer when there are fewer, never under this. */
  arrowMin: 2,
  /** The states count the fill-ups of the last this many days. */
  statesDays: 365,
  /** Rows shown on the page (the rest behind "All states"), and how many states the heading names. */
  stateRows: 4, headStates: 3,
  /** Height of a graph (px), the marks' inset from its left and right (% of the width), and its smallest value span. */
  plotPx: 110, plotLeftPct: 14, plotRightPct: 97, minSpanUsd: 0.2, minSpanMpg: 1,
  /** Month names under a graph are at least this far apart (% of the width). */
  axisGapPct: 12,
  /** The map of the states: its drawing width (units) and how many shades from "less" to "more" (log.css has them). */
  mapWidth: 358, mapShades: 4,
} as const;

/** Driving habits (Log → Driving, owner's choice R, 2026-12-23): src/habits/ and src/log-page/driving/. */
export const HABITS = {
  /** A stop is the truck standing this long; a rest this long ends the driving day. */
  stopMinS: 600, restMinS: 7 * 3600,
  /** Two times parked with less driving than this between them (gate to dock, pump to parking) are one stop. */
  yardM: 800,
  /** The truck moved but nothing was recorded for longer than this: "not recorded", in no figure. */
  gapMinS: 600,
  /** Less driving than this is no driving day. */
  dayMinS: 1800,
  /** A stop this long is "held" (orange). */
  heldS: 7200,
  /** Highway minutes are over `highwayMph`; "fast" is `fastMph` or more (GPS rounded to a whole mph). */
  highwayMph: 55, fastMph: 72,
  /** "Usual" is the middle value of the finished days of this many days; it needs `usualMinDays` of them. */
  usualDays: 28, usualMinDays: 3,
  /** Trends: the last this many days against as many before, `trendMinDays` driving days in each. */
  trendDays: 14, trendMinDays: 4, trendMax: 2,
  /** Smaller changes than these are not a trend. */
  trendMin: { stretchS: 600, dayS: 1200, stopS: 300, startS: 1200, speedMph: 1 },
  /** Shields of single days. */
  dayShields: 21,
  /** Places: the visits of this many days; stops this close are one place; the board has this many. */
  placeDays: 90, placeM: 500, placeMin: 2, placeRows: 4,
  /** A place with no name of its own is "near" the city of a listed truck stop this close, or "… mi from" it. */
  nearCityM: 40_000, farCityM: 800_000,
  /** Pulling away: from standing to `launchMph` in one go (no slowing by more than `dipMph`), within `maxS`. */
  launch: { mph: 50, stillMps: 0.9, dipMph: 4, maxS: 180, gapMs: 5000, minCount: 5, days: 14, storageKey: 'ep:launches:v1' },
  /** The driver's view: hours of road a second while playing, and while parked. */
  playHps: 0.62, playParkedHps: 0.45, glideMs: 1700,
  /** From this width the road and the driver's view stand side by side (px). */
  splitPx: 900,
} as const;

/** The fuel in the tanks (Today → Fuel now): an estimate that counts down from the newest full fill-up
 *  (src/fuel/tankLevel.ts). How much the tanks hold is learned from the gauge readings (src/fuel/tankModel.ts). */
export const TANK = {
  /** The starting guess for a truck whose tanks are not known (`tank` in TRUCKS, src/truck/config.ts): gallons from F down to E on the dash, and how far off it may be (one standard deviation).
   *  Owner's readings of the truck before, gallons pumped to the click (2026-12-18): from 1/8 150 gal, from 1/16 167 gal. */
  spanGal: 175,
  spanSdGal: 35,
  /** Gallons below E per gallon from E to F, and the doubt in them (gal). No gauge shows them: the truck before had two
   *  120-gallon tanks, 230 gal to the click, so 55 below E. */
  belowEPerSpan: 55 / 175,
  belowESdGal: 15,
  /** How far off one reading is (gal): the needle read by eye, the click. At E itself the needle may have been lower. */
  readingSdGal: 8,
  atESdGal: 20,
  /** A fill-up of less than this share of the gauge says nothing about the tank. */
  minEmptyShare: 0.1,
  /** Readings that would make the span smaller or bigger than this are mistakes. */
  minSpanGal: 80,
  maxSpanGal: 300,
  /** A reading this many standard deviations from what the others say is left out. */
  outlierSd: 4,
  /** No truck holds more (two 150-gallon tanks). */
  maxFullGal: 300,
  /** A truck change in the mileage log this long after a truck's pick-up time in TRIP.link.laterTrucks is another truck,
   *  with tanks that are not known; a closer one is the same change, logged twice (ms). */
  sameChangeMs: 2 * 24 * 60 * 60_000,
  /** Driving since the fill-up comes from the recording; a fill-up this recent counts as no driving yet (ms). */
  freshMs: 60 * 60_000,
  /** The open Fuel now screen reads the recording again this often (ms). */
  refreshMs: 5 * 60_000,
  /** A recording that ends this long before now says how far it goes (the phone has not sent the latest driving). */
  staleMs: 30 * 60_000,
  /** Fuel now: under this many miles until the gauge reads E the pill turns amber (design A, owner 2026-12-18). */
  lowToEMi: 150,
} as const;

/** Pilot / Flying J truck stops (src/stops/), not shown on the map (owner, 2026-12-21): the Weather screen's "Stop before
 *  it" and the fill-ups' match to a stop use them. Locations: public/stops/, made by scripts/make-truck-stops.mjs from
 *  All the Places (CC0). */
export const TRUCK_STOPS = {
  url: './stops/pilot-flying-j.json',
  /** A stop this close to the selected route (straight line to the line) is "along the route": an exit's stop sits
   *  a few hundred metres off the interstate, its lot further. */
  corridorM: 1600,
  /** A fill-up whose saved GPS point is this close to a stop was made there (a big lot: pumps far from the pin). */
  fillupMatchM: 500,
  fetchTimeoutMs: 15000,
} as const;

/** The diesel price every fuel cost uses, taken from the fill-ups (no price is typed anywhere). */
export const DIESEL_PRICE = {
  /** A trip's price: the gallon-weighted average of the fill-ups in this many days before its delivery date and time. */
  windowDays: 7,
  /** No fill-up in that window: the average of this many fill-ups just before it (or, before the first, just after). */
  fallbackCount: 3,
} as const;

/** The loads (LIVE badge, fuel estimates, the mileage log's open state); shown on Money since design Part 8. */
export const LOADS_UI = {
  /** Google Maps driving directions from where the device is, started at once (the destination's address appended). */
  navigateUrl: 'https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=',
  /** Share of every load's rate kept by the company the truck is leased on (percent); taken off before fuel. */
  companyCutPercent: 12,
  /** How often Money re-checks which load is live while it is visible. */
  liveTickMs: 30_000,
  /** App start with a live load: wait this long after setting its route before reading the route/profile state (the
   *  routing controller is debounced by 400 ms). */
  autoNavSettleMs: 700,
  /** …and give up starting live navigation if the route and profile are not ready within this time. */
  autoNavTimeoutMs: 90_000,
  /** A date with no time: pickup counts from 00:00, delivery until 23:59 that day (minutes after midnight). */
  dateOnlyEndMinutes: 23 * 60 + 59,
  /** Whether the mileage log (Money → Month) is open; kept for the browser session. */
  mileageOpenKey: 'ep:mileage-open',
  /** Saved fuel estimates (one JSON object keyed by load id). */
  fuelKey: 'ep:fuel:v1',
  /** Automatic retries per load and session after a failed estimate; then the load shows "Retry". */
  fuelRetries: 2,
  /** Wait before each automatic retry (ms), by attempt. */
  fuelBackoffMs: [15_000, 60_000],
  /** Pause between two background estimates so the public geocoder and router are never hammered. */
  fuelGapMs: 1_200,
} as const;

/**
 * Mileage log on Money → Month: the truck's miles since the rental was picked up, against the loaded miles of the loads
 * since then; the rest is deadhead and personal driving. Saved on this device and in the
 * bot's private storage. No real reading belongs in this file: the repository is public.
 */
export const MILEAGE = {
  storageKey: 'ep:mileage-log:v1',
  /** Highest reading accepted (miles since pickup). */
  maxMiles: 500_000,
  /** At most this many truck changes, and as many times not in the truck (the bot keeps the same). */
  maxTruckEvents: 200,
  /** Longest note on a time not in the truck. */
  noteLength: 120,
  /** Longest single time not in the truck (days): a longer one is a typing mistake. */
  maxOffTruckDays: 14,
  /** The start date of a log with nothing in it yet: before any load, and never shown. */
  noStart: '2000-01-01',
} as const;

/** One IANA time zone per US state (+ DC); split states use their most populous zone. Used to read a stop's local time. */
export const STATE_ZONES: Readonly<Record<string, string>> = {
  AL: 'America/Chicago', AK: 'America/Anchorage', AZ: 'America/Phoenix', AR: 'America/Chicago', CA: 'America/Los_Angeles',
  CO: 'America/Denver', CT: 'America/New_York', DE: 'America/New_York', DC: 'America/New_York', FL: 'America/New_York',
  GA: 'America/New_York', HI: 'Pacific/Honolulu', ID: 'America/Boise', IL: 'America/Chicago', IN: 'America/Indiana/Indianapolis',
  IA: 'America/Chicago', KS: 'America/Chicago', KY: 'America/New_York', LA: 'America/Chicago', ME: 'America/New_York',
  MD: 'America/New_York', MA: 'America/New_York', MI: 'America/Detroit', MN: 'America/Chicago', MS: 'America/Chicago',
  MO: 'America/Chicago', MT: 'America/Denver', NE: 'America/Chicago', NV: 'America/Los_Angeles', NH: 'America/New_York',
  NJ: 'America/New_York', NM: 'America/Denver', NY: 'America/New_York', NC: 'America/New_York', ND: 'America/Chicago',
  OH: 'America/New_York', OK: 'America/Chicago', OR: 'America/Los_Angeles', PA: 'America/New_York', RI: 'America/New_York',
  SC: 'America/New_York', SD: 'America/Chicago', TN: 'America/Chicago', TX: 'America/Chicago', UT: 'America/Denver',
  VT: 'America/New_York', VA: 'America/New_York', WA: 'America/Los_Angeles', WV: 'America/New_York', WI: 'America/Chicago',
  WY: 'America/Denver',
};

/** A load's fuel estimate (src/finance/fuelEstimate.ts; payload documented in docs/FINANCE.md). */
export const FINANCE = {
  /** Fuel model identity saved with every estimate; bump when the simulator changes. */
  fuelModelVersion: 'truck-sim-4',
  /** Added to the saved model version: the plan drove through the weather forecast ('+wx'), or looked for one and found
   *  none ('+still'). The bot keeps the version as it is. A plan without either is from before (owner, 2026-12-18). */
  fuelWeatherTag: { weather: '+wx', still: '+still' },
  /** Mixed-trip MPG for deadhead miles that the route simulation does not cover, used only until the fill-ups give a
   *  measured one (src/fuel/measuredMpg.ts): an old 8.1 dash-mpg trip in ground miles. */
  deadheadMpg: 7.75,
  metersPerMile: 1609.344,
} as const;

/** Recorded trips from the Trip Logger phone (phases/trip/PLAN.md; data model PLAN §4). */
export const TRIP = {
  /** IndexedDB database holding the recorded days (several MB each, so never localStorage). */
  dbName: 'ep-trip',
  /** The one clock every recorded day is cut on (the bot's TIMEZONE, the pay week's clock). It used to be the zone the
   *  phone or tablet happened to be in: a truck that crosses a zone a day then read one day to 11 PM and the next from
   *  midnight an hour later, so the days kept on a device overlapped by an hour going east and lost an hour going west. */
  dayZone: 'America/New_York',
  /** 2: adds the store `facts` (the day facts, src/work/factsStore.ts; Weeks Part 7). */
  dbVersion: 2,
  /** The bot's read API (load-board-bot src/trip.js): day list, a day's stored objects, one object. */
  api: 'https://load-board-bot.imuminov1-618.workers.dev/api/trip',
  requestTimeoutMs: 20_000,
  /** Objects of one day fetched at once from the bot. */
  objectConcurrency: 4,
  /** Largest file accepted by the import (a zip of a month of days is far smaller). */
  importMaxBytes: 200 * 1024 * 1024,
  /** Map track: fixes worse than this are left out; a gap longer than this breaks the line. */
  trackMaxHAccM: 50,
  trackGapMs: 5 * 60_000,
  /** Track colour by GPS speed (mph): red stopped/creeping → green at highway cruise. */
  trackSpeedStopsMph: [
    [0, '#b71c1c'],
    [15, '#e65100'],
    [35, '#f9a825'],
    [55, '#7cb342'],
    [68, '#1b5e20'],
  ] as ReadonlyArray<readonly [number, string]>,
  /** Consecutive fixes whose speed stays within this many mph share one drawn piece. */
  trackSpeedBucketMph: 5,
  /** The rough day distance ignores steps implying more than this speed (GPS jumps). */
  maxStepMps: 60,
  // ---- Part 4: stops, engine state, driving modes, harsh events (thresholds start as priors; tune on real days) ----
  /** Stay-point detection (PLAN Part 4.1): fixes within the radius of the first fix for at least this long. */
  stopHAccM: 30,
  stopRadiusM: 150,
  stopMinS: 180,
  /** Stops closer than this in time and place are one stop. A hole in the fixes longer than stopMaxGapS ends a stop. */
  stopMergeS: 120,
  stopMaxGapS: 15 * 60,
  /** Stop kinds that need no outside data: under 10 min 'traffic', 30 min or more 'rest'; Part 5 refines the rest. */
  stopTrafficMaxS: 10 * 60,
  stopRestMinS: 30 * 60,
  /** Engine state while parked (first labelled data, DECISIONS 2026-12-11): rolling median of vert_std. */
  engine: {
    onAboveVertStd: 0.1,
    offBelowVertStd: 0.06,
    /** Rows needed in the rolling window, and the window's half width (30 s parked rows: 5 rows = 2.5 min). */
    minRows: 5,
    halfWindowS: 75,
    maxWindowS: 300,
    /** vert_std grows with the sample rate: only rows with about 50 samples a second are comparable. */
    nominalN: [35, 70] as readonly [number, number],
    /** A hole in the rows longer than twice this is 'unknown'. */
    rowReachS: 60,
    /** An Engine on/off tap counts from this long before the stop began. */
    labelLeadS: 5 * 60,
    /** With no usable rows: stops over nightMinH hours around the night are off, under shortStopMin on. */
    nightFromH: 22,
    nightToH: 6,
    nightMinH: 2,
    shortStopMin: 15,
  },
  /** Driving modes on 60 s windows of GPS speed (PLAN Part 4.3). */
  mode: {
    windowS: 60,
    minLastWindowS: 30,
    /** A segment of one mode is cut after this long, so the weather and heading taken at its middle (one wind per
     *  segment, PLAN Part 7.2) stay close to the truth along it: a long cruise can turn and cross weather. */
    maxSegmentS: 600,
    /** A hole in the fixes longer than this inside a moving stretch ends the stretch. */
    driveGapS: 15,
    /** Below this GPS speed the truck counts as standing. */
    movingMps: 1,
    /** A fix without a GPS speed counts as moving only when the speed implied by the positions is at least this and the
     *  step is longer than the two fixes' reported accuracies added: parked GPS drift easily makes 1 m/s between two fixes. */
    impliedMovingMps: 3,
    cruiseMinMph: 60,
    cruiseSpreadMph: 5,
    slowMinMph: 45,
    creepMaxMph: 10,
    cityStopStartsPerKm: 1,
  },
  /** Cruise speed is reported in GPS mph; the dash reads more (75 indicated = 71.5 ground, owner's milepost check). */
  dashMphPerGpsMph: 75 / 71.5,
  /** Part 5: linking fill-ups and loads to stops, detention, fill-up intervals (PLAN Part 5). */
  link: {
    /** A fill-up matches a stop that overlaps its time ± this (the bot's time is typed by hand or tapped "Now"). */
    fillupWindowMin: 30,
    /** …and lies within this of the fill-up's saved place (when it has one). */
    fillupRadiusM: 500,
    /** A stop of this length at a known fuel place, with no fill-up, is flagged "possible unlogged fill-up". */
    fuelStopMinMin: 10,
    fuelStopMaxMin: 60,
    /** A load's address is often only a ZIP centre: a stop this close to it can be the pickup/delivery. */
    loadRadiusM: 3000,
    /** The stop's time must fall within the appointment window widened by this (hours). */
    loadSlackH: 24,
    /** First pass (Part 13 audit): a stop of at least `loadMinDwellMin` within this many hours of the appointment window,
     *  as far from the found place as its precision allows, is taken before any stop further off in time. The owner's
     *  data: shippers found only by city were 7–16 km from the stop 1–1.5 h from the window, and the stop nearest a
     *  receiver's street was the night's parking 13–15 h later. */
    loadNearH: 4,
    loadNearRadiusM: { street: 8_000, zip: 20_000, city: 30_000 },
    loadMinDwellMin: 15,
    /** A stop this close to a street address is at the place: it is taken before stops further off (a truck stop down
     *  the road nearer in time; owner, 2026-12-14: drop and hook). */
    loadAtAddressM: 500,
    /** Time on site beyond this is detention (hours). */
    detentionFreeH: 2,
    /** Stops split at midnight (one per recorded day) are joined when closer than this in time. */
    joinGapS: 10 * 60,
    /** A date-only fill-up is placed at this local hour (and marked approximate). */
    dateOnlyHour: 12,
    /** Measured MPG (ground miles) outside this is suspicious: an unlogged fill-up or a typo. */
    mpgLow: 4.5,
    mpgHigh: 11,
    /** Track miles above the trip miles by more than this share flag the interval (fewer track miles are only low coverage). */
    odoGpsTolerance: 0.05,
    /** Intervals with less track coverage than this are shown but left out of calibration. */
    minCoverage: 0.9,
    /** Fill-up intervals of the picked days count the track of the other saved days they span, at most this many dates
     *  around the picked ones (an interval is one tank: a day or three). */
    contextMaxDays: 7,
    /** A hole in the track whose two sides are this close is the truck parked with the logger stopped (power off), not
     *  missing track (GPS drift and a cold first fix stay well under it). */
    parkedHoleM: 500,
    /** …and the time before the first fix / after the last one is parked when that fix is this close to the fill-up's
     *  saved place (the bot's place may be the station's, not the pump's). */
    parkedEdgeM: 1500,
    /** Fill-ups this close in time (and not at different odometer readings) are one fill split over two receipts or
     *  tanks: their gallons are added up. Untuned prior. */
    splitFillMin: 30,
    /** …and whose dash trip readings differ by at most this many miles (moving to the next pump), or the second reads
     *  at most this (the counter was reset after the first pump). */
    splitFillOdoMi: 2,
    /** Dash odometer miles → ground miles (owner's check, measured more than once: the dash reads 4.35 % high; same as
     *  src/truck/config.ts). The fill-up's odometer is the dash TRIP counter, reset at every fill-up: never in doubt. */
    groundMilesPerDashMile: 33 / 34.5,
    /** The trucks after that one, oldest first: fill-ups from `from` on (local clock where the truck was) use that
     *  truck's own factor. Owner's milepost check, 2026-12-21: 106 miles by the mileposts read 105.1 on the dash. */
    laterTrucks: [{ from: '2026-12-19T13:00', groundMilesPerDashMile: 106 / 105.1 }] as readonly { from: string; groundMilesPerDashMile: number }[],
    /** Fill-ups whose trip miles were worked out on a map, so they are ground miles already (no dash → ground factor).
     *  Owner, 2026-12-12: one fill-up's trip miles were taken off a map, not the dash. */
    groundTripMilesIds: ['F1796903241521'] as readonly string[],
    /** Fill-ups that did not fill the tank (their gallons go to the next full fill-up). Owner, 2026-12-12: one small top-up
     *  before cheaper diesel. New ones are marked in the bot ("<gallons> partial"). */
    partialFillIds: ['F1797052041215'] as readonly string[],
    /** Out-of-the-ordinary rule: a fill-up under this many gallons, not marked partial, whose interval has no MPG to
     *  confirm it (with miles, a partial fill shows as MPG above mpgHigh instead). */
    smallFillGal: 40,
  },
  /** The dash's trip engine hours (entered at each fill-up, reset there) split into driving and idle (owner, 2026-12-12):
   *  engine-on time is the fact; driving is the track's driving segments plus the trip miles the track missed at the
   *  Trip Logger's running average speed; the rest is idle (src/trip/engineHours.ts). */
  engineHours: {
    /** The newest running average speed from a recorded interval is kept here for planning's idle estimate (model audit M10). */
    runMphKey: 'ep:run-mph:v1',
    /** Running average speed (ground mph) for trip miles without track when the interval has no driving track of its own
     *  to average (the bot's own assumption, AVG_DRIVING_MPH). */
    fallbackRunMph: 55,
  },
  /** Part 6: the Trips view. */
  /** Saved days that the bot has more of (saved mid-day) are re-read from it (src/trip/daySync.ts). */
  botSync: {
    /** At most one check of the bot's day list this often (a forced refresh, e.g. Check the bot, ignores it). */
    minIntervalMs: 5 * 60_000,
    /** Days re-read per check (each is a few MB), newest first. */
    maxDaysPerSync: 3,
  },
  ui: {
    /** Days listed in the picker (newest first). */
    maxDaysListed: 31,
    /** A timeline row covers at least this many hours (rounded out to whole hours) and shows at most this many ticks. */
    minRowH: 3,
    maxTicks: 6,
    /** Load addresses are looked up one after the other, at most this many loads per view. */
    maxLoadsGeocoded: 8,
    /** Design G7, the Day chart: a stop this long or longer is "held" (the 2 h free time at a dock). */
    heldMinS: 2 * 3600,
    /** Speed and altitude are averaged over bins this long (s); a bin with no fix breaks the line. */
    chartBinS: 120,
    /** Heights of the Day chart's activity strip, speed line and altitude area (px). */
    chartActivityPx: 30,
    chartSpeedPx: 56,
    chartAltPx: 40,
    /** The altitude area spans at least this many metres, so a flat day stays a low band, not a magnified wobble. */
    chartAltMinSpanM: 30,
    /** The speed line's top is rounded up to a multiple of this (mph), and is never below it. */
    chartSpeedStepMph: 10,
    /** Arrow keys move the Day chart's cursor by this share of the row (Shift: the larger step). */
    chartKeyStep: 1 / 48,
    chartKeyStepShift: 1 / 8,
    /** A stop piece narrower than this share of the row shows no number (it would not fit). */
    chartStopNumMinWidth: 0.025,
    /** The cursor reads a speed or altitude bin within this many bins of it; further away the line has a gap. */
    chartReadGapBins: 1.5,
  },
  /** Part 8: the truck model run on the recorded drive. */
  model: {
    /** The owner's clear-road target (GPS mph; "71–72", PLAN §3): the "speed" counterfactual holds speeds at or under it. */
    targetGpsMph: 72,
    /** The DEM is sampled about this often along the driven track (m); coarser than a tile pixel gains nothing. */
    demSpacingM: 50,
    /** GPS speeds are averaged over ± this many seconds before the model reads acceleration from them (model audit M3):
     *  at one fix a second, phone speed noise of 0.2–0.5 m/s otherwise adds 7–11 % phantom fuel. */
    speedSmoothS: 5,
    /** Rolling at least this fast (m/s, about 15 mph) the truck is taken to be in gear: a road that asks for no power burns
     *  no fuel (the engine's fuel cut-off), not idle fuel (model audit M6). Slower, it may be in neutral or the clutch. */
    cutoffMinMps: 6.7,
    /** DEM grades missing for more than this share of the miles are flagged in the waterfall. */
    maxGradeGapShare: 0.1,
    /** Segment results kept in memory (six run totals each). */
    cacheMax: 4000,
    /** An interval's modelled and measured gallons further apart than this share are flagged "far apart" (uncalibrated model). */
    farApartShare: 0.25,
    /** Part 10: money uses the MEASURED gallons of a usable fill-up interval (model × measured/modelled); a ratio outside
     *  this range is taken as a bad interval and the model is used alone there. */
    scaleMin: 0.5,
    scaleMax: 2,
  },
  /** Part 9: calibration from fill-up intervals (ridge regression toward the physics priors). */
  calib: {
    /** Weights: tare = tractor + empty trailer (owner, 2026-12-11); cargo is added while loaded. */
    tareLb: 35_000,
    /** Cargo assumed when a load's weight text cannot be read, and the largest cargo a weight text may state. */
    typicalCargoLb: 20_000,
    maxCargoLb: 50_000,
    /** Model audit M9: the calibrated profile can be switched on from `minScaleIntervals` good intervals, fitting ONE
     *  overall multiplier (prior 1 ± scalePriorSd); the six separate multipliers are fitted from `minGoodIntervals` and
     *  used only when they predict the intervals better (leave-one-out) than the one multiplier. */
    minScaleIntervals: 3,
    scalePriorSd: 0.25,
    minGoodIntervals: 15,
    /** How far one interval's fuel can stray from the fitted model (gallons): pump shut-off at two fill-ups, plus a share
     *  of the gallons for what the model leaves out (traffic, route detail, weather error). Sets how much one interval weighs. */
    noiseAbsGal: 2,
    noiseRelShare: 0.04,
    /** Standard deviation of each multiplier around its prior of 1 (how far the data may move it): the ridge strength. */
    priorSd: { aero: 0.2, roll: 0.25, climb: 0.15, kinetic: 0.3, idle: 0.35, move: 0.2 },
    /** A good interval: grades missing for at most this share of its miles, weather missing for at most this share of
     *  its time, and the truck's load known (a load matched to its stops) for at least this share of its time. */
    maxGradeGapShare: 0.1,
    maxNoWeatherShare: 0.25,
    minMassKnownShare: 0.9,
    /** An interval whose measured gallons differ from the prior model's by more than this share is left out: that gap is a
     *  missing fill-up or a typo, not something to teach the model. */
    maxPriorMissShare: 0.4,
    /** …and a load's weight assumed (unreadable text) for at most this share of its time, and the idle fuel of stop
     *  time with an unknown engine state at most this share of its gallons (fuel the features would be missing). */
    maxAssumedCargoShare: 0.1,
    maxUnknownIdleShare: 0.05,
    /** The calibrated profile keeps every multiplier inside this range (a fit outside it is applied at the limit and
     *  flagged in the card). */
    multMin: 0.5,
    multMax: 2,
    /** Saved on this device (a few KB: one row of six numbers per interval). */
    /** Bump when the features' maths changes: saved rows of an older version are left out of the fit. */
    featureVersion: 4,
    /** Two fitted multipliers whose posterior correlation is at least this (in size) are shown as not separable. */
    tangledCorr: 0.7,
    storageKey: 'ep:trip-calibration',
    maxRows: 300,
    /** New fill-ups are modelled in the background (src/trip/calibBackfill.ts): which intervals were tried, so one that
     *  gave no usable row is not re-run every visit (it is again when its days, fill-ups or the truck settings change). */
    autoTriedKey: 'ep:trip-calibration-tried',
    autoTriedMax: 200,
    /** Wait this long after a change before looking (the Days view's own work goes first). */
    autoDelayMs: 4000,
    /** Intervals spanning more local dates than this are left to the Days view (a long run of days is heavy to model). */
    autoMaxDays: 10,
  },
  /** Part 10: insights and money. Everything the owner pays is typed by them (saved on this device); these are only fallbacks. */
  costs: {
    storageKey: 'ep:trip-costs',
    /** Fixed costs are entered per week and shared over the days of the week that were recorded. */
    daysPerWeek: 7,
    /** Largest amount accepted in a cost box ($). */
    maxUsd: 100_000,
    /** Limits for the rows the owner adds (custom weekly costs, one-off expenses) and their names. */
    maxCustomRows: 30,
    maxOneOffs: 500,
    maxNameLength: 60,
    /** A trip's fuel is shown as "measured" only when at least this share of its gallons comes from closed fill-up
     *  intervals; above none, as "mixed"; none, as "estimated" (owner, 2026-12-12; docs/WEEKS_TRIPS_PLAN.md §4.4). */
    measuredMinShare: 0.8,
  },
  /** Harsh events on the 1 s mean accelerations (m/s²), only while the truck moves and the phone is not handled. */
  harsh: { brakeMps2: -2.5, accelMps2: 2, lateralMps2: 2.5, mergeS: 3, minTruckMps: 1, fixReachS: 5 },
} as const;

/** Weather along recorded trips (phases/trip/PLAN.md Part 7). Free sources, no key; calls send only 0.25° cells and hours. */
export const WEATHER = {
  /**
   * The weather where the truck is now (Today's tile and the Weather screen): Open-Meteo's forecast API, free with no
   * key (about 10,000 calls a day). Its "current" values change every 15 minutes, so asking every 5 minutes while the
   * page is open is plenty; a move of more than `nowMoveKm` asks again at once.
   */
  now: {
    url: 'https://api.open-meteo.com/v1/forecast',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,is_day',
    refreshMs: 5 * 60_000,
    moveKm: 15,
    /** After a failed try, wait this long: a GPS fix asks every second, and offline each would be a new request. */
    retryMs: 30_000,
    /** Older than this, the tile says how old (the phone was offline). */
    staleMs: 30 * 60_000,
  },
  /** The drive bar's weather (the left rail): air at or under this (°C, 0°F) counts as dangerously cold; a reading older than `now.staleMs` is not shown. */
  drive: { coldC: -18 },
  /** The live compass: heading smoothing (0..1 of the new reading per event) and the "calibrate" hint threshold (°). */
  compass: {
    smoothing: 0.25, badAccuracyDeg: 25,
    /** Tilt (as a sine, about 25°) under which the phone counts as lying flat: the heading is then alpha alone. */
    flatSine: 0.42,
    /** No heading this long after opening: the device has no compass here. */
    noSensorMs: 3_000,
  },
  openMeteo: {
    /** Recent days (the model's own forecasts as they were issued). */
    historical: 'https://historical-forecast-api.open-meteo.com/v1/forecast',
    /** Older days, or a second try: reanalysis with a lag of a few days. */
    archive: 'https://archive-api.open-meteo.com/v1/archive',
    hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation,surface_pressure',
    /** Points per call (the URL carries them all). */
    maxPointsPerCall: 40,
  },
  iem: {
    asos: 'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py',
    network: (state: string): string => `https://mesonet.agron.iastate.edu/geojson/network/${state}_ASOS.geojson`,
    /** A station farther than this from a point is not used for it. */
    maxStationKm: 150,
  },
  requestTimeoutMs: 20_000,
  /** One sample point per this much driven track, snapped to a grid of this many degrees (privacy and caching). */
  sampleSpacingM: 25_000,
  cellDeg: 0.25,
  /** Wind at 10 m → the truck's height: × ln(truck/z0) / ln(10/z0), z0 a prior (PLAN Part 7.2). */
  windRefHeightM: 10,
  truckHeightM: 3,
  roughnessM: 0.1,
  /** Spatial blend: the nearest series within this distance, inverse-distance weighted. */
  blendCount: 3,
  blendMaxKm: 120,
  /** Hourly rain at or above this wets the road (mm/h). */
  wetMm: 0.1,
  /** Dry air gas constant (J/kg/K) and the standard density the model used before Part 7 (kg/m³). */
  gasConstant: 287.05,
  stdDensity: 1.225,
  /** Weather rows older than a day are kept this long in IndexedDB (ms). */
  cacheDb: 'ep-weather',
  cacheTtlMs: 30 * 24 * 3_600_000,
  /** A timeline tick shows weather only with a GPS fix this close in time (ms). */
  tickReachMs: 45 * 60_000,
  /**
   * The phone's live readings (app 0.3.0+, one per 15 min): a reading counts for a place and time within these
   * reaches; elsewhere the backfill (Open-Meteo history, then airports) fills in. Two readings further apart than
   * `maxGapMs` are not bridged.
   */
  live: { reachMs: 20 * 60_000, maxGapMs: 40 * 60_000, maxKm: 40 },
  /**
   * Weather along the route (Today → Weather): the route on the map cut into places every `spacingM` (and where the
   * truck is, and the end), the time the truck gets to each from the router's average speed, and Open-Meteo's hourly
   * forecast for that hour at that place. One call for all places, asked again after
   * `refreshMs`. Places are snapped to the 0.25° grid for the forecast (privacy, as the trip's weather).
   */
  route: {
    url: 'https://api.open-meteo.com/v1/forecast',
    hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,is_day,dew_point_2m,soil_temperature_0cm,cloud_cover',
    spacingM: 80_467, // 50 mi
    maxPoints: 20,
    /** The fuel forecast's weather (src/weather/routeAir.ts): the road's heading every this many metres, for the wind's
     *  head and cross parts within a span; the route's places are looked at again this often (ms; no call unless due). */
    headingStepM: 500,
    fuelTickMs: 60_000,
    refreshMs: 30 * 60_000,
    /** The same places and hours are never asked twice within this, even when the answer lacked some; also the wait after a failure. */
    retryMs: 2 * 60_000,
    /** Open-Meteo forecasts 16 days ahead. */
    maxForecastHours: 384,
    /** An arrival further than this from the nearest forecast hour has no forecast. */
    hourReachMs: 90 * 60_000,
    /** No router time: this pace (mph). */
    fallbackMph: 55,
    /** The truck further than this from the route is not driving it: the times run from the route's start. */
    offRouteM: 50_000,
    /** Warnings: gusts at or over this, sustained wind at or over this (m/s; 40 / 30 mph), visibility under this (m). */
    gustWarnMps: 17.88, windWarnMps: 13.41, visibilityWarnM: 1_609,
    /** Rain at or below this temperature (°C) may freeze on the road. */
    iceTempC: 1,
    /**
     * Black ice, estimated from the forecast (src/weather/blackIce.ts): the road counts as wet after this much rain or
     * snow (mm) in the `wetHours` before, the surface as frozen at or under `freezeC` (the model's ground-surface
     * temperature, else the air's), and frost is possible when the dew point is within `frostSpreadC` of a surface at or
     * under `nearC`.
     */
    ice: { wetMm: 0.2, wetHours: 3, freezeC: 0, nearC: 1.5, frostSpreadC: 2 },
    /** "Stop before it": a Pilot / Flying J within `corridorM` of the route, at least `minLeadM` and at most `maxLeadM` before the hazard. */
    stopBefore: { corridorM: 2_000, minLeadM: 16_093, maxLeadM: 241_402 },
  },
  /**
   * The Weather screen's big card (src/weather/heroPick.ts): the worst hazard on the way takes it; with none, the cold
   * at or under `coldC`, the heat at or over `hotC`, else the clear sky. Under `gelC` (°C) diesel can gel. In the small
   * tiles, gusts at or over `gustWatchMps` (30 mph) are "watch"; the snow total assumes `snowRatio` mm of snow per mm of
   * water.
   */
  hero: { coldC: -15, hotC: 35, gelC: -15, gustWatchMps: 13.41, snowRatio: 10 },
} as const;
/** US dollar → Uzbek so'm for the Today money counters (src/money/fx.ts). Both sources are free, keyless and CORS-open. */
export const FX = {
  /** The Central Bank of Uzbekistan's official rate of the day: `[{ Ccy: 'USD', Rate: '12172.12', Date: 'dd.mm.yyyy' }]`. */
  cbuUrl: 'https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/',
  /** Fallback when the bank does not answer: `{ result: 'success', rates: { UZS: … }, time_last_update_unix }`. */
  fallbackUrl: 'https://open.er-api.com/v6/latest/USD',
  timeoutMs: 10_000,
  /** The last rate fetched, kept on this device (used offline and until the next day's fetch). */
  storageKey: 'ep:fx-usd-uzs:v1',
  /** Which currency the Today counters show ('usd' | 'uzs'). */
  currencyKey: 'ep:today-currency',
  /** A rate outside this range is a bad answer, not a rate. */
  sane: { min: 1_000, max: 100_000 },
  /** While the page stays open, check this often whether the saved rate is from an earlier day (ms). */
  recheckMs: 60 * 60_000,
} as const;

/** The Today page (design Part 7). */
/** The traffic ETA on the Today card: the bot asks TomTom (GET /api/eta, truck mode with live traffic). */
export const TRAFFIC_ETA = {
  /** Asked this often while a load is live and the truck's position is known (ms). */
  refreshMs: 10 * 60_000,
  /** After a failed ask, the next try waits this long (ms). */
  retryMs: 2 * 60_000,
  /** An answer older than this is not shown (the truck has moved on; ms). */
  staleMs: 25 * 60_000,
  /** One ask may take this long (ms): the bot itself waits up to 12 s for TomTom. */
  timeoutMs: 20_000,
} as const;

export const TODAY_UI = {
  /** "Needs attention" looks at this many weeks, newest first (the current week counts). */
  attentionWeeks: 4,
  /** …and lists at most this many items. */
  attentionMax: 8,
  /** A loaded trip above this MPG is not possible for a loaded truck: a fill-up is missing around it. */
  attentionMpgMax: 10,
  /** The live card re-reads the clock this often (ms). */
  tickMs: 30_000,
  /** The live money counters (net profit, est. MPG, ETA, average speed) redraw this often (ms): once a second. */
  counterTickMs: 1000,
  /** Between tracker updates the counters move on at the current speed for at most this long (ms). */
  counterExtrapolateMaxMs: 1000,
  /** Per hour shows only from this many hours after pickup (a few minutes in, it is noise). */
  perHourMinHours: 0.25,
  /**
   * …and only while it is believable: at most this many times the planned rate (net over the pickup-to-delivery window)
   * and never above `perHourMaxUsd`. A tracker far ahead of the clock (a route started late, a simulation) is not a rate.
   */
  perHourMaxRatio: 3,
  perHourMaxUsd: 500,
  /** Average speed shows only while it is believable (mph); above this the tracker is ahead of the clock. */
  avgMphMax: 90,
  /** From this page width (px) Today shows two columns (live card and week | attention and fuel); src/styles/today.css. */
  wideMinPx: 1000,
  /**
   * The terrain strip under the arrival time (src/today/terrainStrip.ts): the route's elevation drawn in at most
   * `maxPoints` points across a `width` × `height` view box, the highest point `padTop` from the top. Its height on the
   * page is in src/styles/today.css.
   */
  terrain: { maxPoints: 160, width: 1000, height: 100, padTop: 8 },
} as const;

/** Colour schemes (design review §2.4). The first is the default; the colours are in src/styles/tokens.css. */
export const SCHEMES = [
  { id: 'instrument', name: 'Calm', note: 'The Today mock-up by day, warm graphite by night' },
  { id: 'paper', name: 'Paper', note: 'Warm cream, slate-blue accent' },
  { id: 'roadsign', name: 'Road sign', note: 'Highway-sign green, blue and yellow' },
  { id: 'carnival', name: 'Carnival', note: 'Colourful: magenta, violet and sky' },
  { id: 'ink', name: 'Ink', note: 'Black, white and grey only' },
] as const;
export type SchemeId = (typeof SCHEMES)[number]['id'];
/** Grade colours: the scheme's own, or the classic green-to-red in any scheme. */
export const GRADE_COLOR_MODES = ['scheme', 'classic'] as const;
export type GradeColorMode = (typeof GRADE_COLOR_MODES)[number];
/** localStorage keys of the appearance choices. */
/** `theme`: 'auto' (follow the phone's or iPad's light/dark setting, the default), 'light' or 'dark'. A new key, not
    the old 'ep:theme': a night or day picked before Match device existed does not keep a device from following. */
export const THEME_KEYS = { theme: 'ep:appearance', scheme: 'ep:scheme', grades: 'ep:grades', glass: 'ep:glass', glassClear: 'ep:glass-clear' } as const;
/** Liquid Glass (Settings → Colour scheme; src/util/glass.ts, src/ui/glassLens.ts, src/styles/glass.css). */
export const GLASS = {
  /** The slider, 0 (tinted: nearly solid) to 100 (clear: what is behind shows through), and where it starts. */
  clearStart: 50, clearStep: 5,
  /** The bent edge: how wide the rounded rim is and how far it shifts what is behind it (px), at most this share of
      the element's short side. */
  bezelPx: 18, bezelShare: 0.42, shiftPx: 34,
  /** Larger elements get the plain frosted glass: bending a big surface costs the phone too much. */
  lensMaxPx2: 90_000,
  /** The controls whose edges bend the light (Chrome and the Android app only: Safari cannot do it). */
  lensSelector: '.nav-shell, .map-menu, .maplibregl-ctrl-group, .route-panel.collapsed, .route-pill, .recenter-btn, .ns-glass',
} as const;
/** The hatch over the steepest grade class in a scheme without hues (Ink): line spacing and width, px. */
export const GRADE_HATCH = { spacingPx: 6, widthPx: 1.5 } as const;


/**
 * Automatic reroute while driving with GPS (src/live/reroute.ts, autoReroute.ts). Once the tracker reports off route
 * (OFF_ROUTE_M for OFF_ROUTE_FIXES fixes), a new route is asked from the current position to the stops not yet passed.
 * `minGapMs`: never two requests closer than this; each failure doubles the wait up to `maxBackoffMs`.
 * `maxAccuracyM`: a fix this vague never starts one. `nearEndM`: no reroute this close (straight line) to the last stop.
 * `passedMarginM`: a stop counts as passed once the last on-route position is this far beyond it.
 * `headingMinMps`: send the travel heading (so the router does not start with a U-turn) only at this speed or more.
 */
export const REROUTE = {
  minGapMs: 20_000,
  maxBackoffMs: 120_000,
  maxAccuracyM: 100,
  nearEndM: 500,
  passedMarginM: 200,
  headingMinMps: 3,
} as const;

/** Whose clock times are shown on (Settings → Local times): 'eastern' | 'local', kept on this device. */
export const PLACE_TIME = { key: 'ep:times' } as const;

/** Weeks and trips (docs/WEEKS_TRIPS_PLAN.md, Appendix B). */
export const WORK = {
  /** Hours in a week: the divisor of "per hour, 168 h". */
  hoursPerWeek: 168,
  /** The clock a week is cut on (the carrier's pay week; the bot's TIMEZONE). */
  weekZone: 'America/New_York',
  /** A statement's date (no time on it) is read at this wall time on the week clock: noon. */
  statementMinutes: 12 * 60,
  miles: { /** GPS counts for a span only above this share of its time. */ minCoverage: 0.9, /** Enough of it to weigh a tank's shares when a span's miles are not known (work/fuelAlloc.ts). */ weighCoverage: 0.5, /** GPS against the load's miles: say so above this. */ crossCheckWarnShare: 0.05 },
  terrain: {
    /** The steepest grade is the mean over this length. */ steepWindowM: 800,
    /** A recorded trip's terrain is not believed (and not shown) when its climb or descent is more than this per metre
     *  driven plus `climbAllowanceM`: about 132 ft a mile, three times what the most mountainous interstate runs average
     *  (I-80 over Wyoming ≈ 42 ft a mile), plus one long pass anywhere so a short leg up a mountain still counts. */
    maxClimbPerM: 0.025, climbAllowanceM: 1500,
    /** A recorded trip's terrain is not shown when less than this share of its track's elevation samples was trusted: the
     *  climb and grade miles of the rest would pass for the whole trip's. */ minTrustedShare: 0.75,
  },
  /** Trip enrichment (Part 9): the fuel model, terrain and weather per trip and gap, in the background. */
  enrich: {
    /** The job starts this long after the work model changed (several changes run it once). */ delayMs: 3_000,
    /** Records kept (newest first); a record is at most `maxBytes` as JSON. */ maxRecords: 400, maxBytes: 20_000,
    /** Points of the elevation profile kept for the Trip screen. */ profilePoints: 160,
    /** Part of every record's fingerprint: bump when how a record is made changes, so records are made again from the raw days still kept.
     *  2: untrusted DEM samples left out of the terrain; parked GPS drift without a speed no longer counted as driving.
     *  3: elevation tiles decoded from the PNG bytes, not a canvas (no anti-fingerprinting noise); the trusted share kept.
     *  4: climb and descent counted the way the planned route's are (terrainOf.ts `climbOf`), not every rise between samples. */ recordVersion: 4,
    /** The open stretch is the model's gallons × the mean scale (measured ÷ modelled) of this many newest model-tier intervals. */ scaleIntervals: 3,
    /** A record's span may differ from the trip's by this much and still be used (ms). */ spanToleranceMs: 1_000,
    /** Grade (%) above which miles count as "over 4 %" on the Trip screen. */ steepPct: 4,
    /** Wet time at or below this temperature (°C) counts as snow (the weather gives no snow of its own). */ snowMaxC: 0,
  },
  pipeline: {
    daysPerRun: 3, keepRawDays: 14, minIntervalMs: 5 * 60_000, /** Seconds per sample in the day facts. */ sampleS: 60,
    /** The pipeline starts this long after the app opens (the first screen is drawn first). */ startDelayMs: 4_000,
    /** Load addresses looked up per round (one after the other, a polite pace for the public geocoder). */ geocodePerRun: 12,
    /** Rounds of lookups in one pass, this far apart; what is left waits for the next pass. */ geocodeRounds: 8, geocodePauseMs: 3_000,
  },
  facts: { version: 1, maxBytes: 300_000 },
  /** The bot's copy (Part 10): a change is sent this long after it was made; at most this many records and days a run. */
  sync: { delayMs: 1_500, enrichPerRun: 20, factsPerRun: 7 },
  /** A load past its delivery appointment stays live (src/work/held.ts): for at most `maxH` hours after it; its delivery
   *  moments are kept `aheadMs` ahead of the clock meanwhile. */
  late: { maxH: 72, aheadMs: 60_000 },
  /** The four moments seen by the Trip Logger at a load's exact pins (src/work/atPin.ts; owner, 2026-12-16). */
  atPin: {
    /** In the facility: within this of the exact pin (m). The receiver's is wider (big yards), not so wide a truck stop next door counts. */
    pickupRadiusM: 200, deliveryRadiusM: 300,
    /** Once inside, the truck is still at the facility while within this of the pin (m): a postal plant's doors and staging are
     *  300 to 400 m from the pin of its address, and the stay ended the moment the truck backed onto a door. */
    stayRadiusM: 500,
    /** A pin the bot placed along the block (precision `street`: the house number between two cross streets) can be this far
     *  from the building (m): a visit to it begins that much further out. */
    streetPinExtraM: 100,
    /** A stay counts from this long (min): driving past is not a visit. Stays this close in time (min) are one (yard moves, GPS jumps). */
    minVisitMin: 10, mergeGapMin: 20,
    /** Facilities let a truck in about 30 min before the appointment: a stay that ends earlier than this before it (min) was "arrived early", not loaded. */
    earlyEntryMin: 60,
    /** Looked for from this long before the appointment (h), and until this long after its end (h). */
    beforeH: 24, pickupAfterH: 36, deliveryAfterH: 48,
    /** Gone this long (h) without coming back: the departure is final and is kept on the bot. */
    settleH: 6,
    /** A drop-off and the next pickup in one stay at the same place: the drop-off ends this long after arriving (h) at most, at half the stay. */
    sameSiteUnloadH: 2,
  },
  storage: { /** The times seen at the pins (atPin.ts), as the bot keeps them. */ seenKey: 'ep:work:seen:v1', editsKey: 'ep:work:edits:v1', enrichKey: 'ep:work:enrich:v1', /** What the bot's copy was when last in step (sync.ts). */ syncKey: 'ep:work:sync:v1', /** The load addresses already looked up (query → place). */ placesKey: 'ep:work:places:v2', /** Dropped on start: kept before hits had to be in the stop's state. */ placesOldKeys: ['ep:work:places:v1'] as readonly string[], placesMax: 500 },
  ui: { /** Weeks a rate is compared with. */ compareWeeks: 4, tripsListMax: 300,
    /** Month calendar: a gap of at most this many hours is "between loads" (waiting for the next one); longer is off. */ homeGapH: 48,
    /** The month's pace ("≈ $9,300 pace") shows from this day of the month. */ paceMinDays: 3, /** Remembered segment of the Weeks page. */ segmentKey: 'weeks', /** Weeks: two columns from this page width (px). */ twoColumnMinWidth: 1000,
    /** The trip chart (Part 8): at most this many speed bins over the trip (longer trips get longer bins). */ chartMaxBins: 240,
    /** The Trip screen's answers (design C, 2026-12-20): "usual" is the middle of this many trips before it, shown from `usualMin` of them. */
    usualTrips: 12, usualMin: 3,
    /** How it went: a shipper stay this long or longer is slow; arriving later than the appointment by more than `lateGraceMin` is late. */
    slowSiteH: 1.5, lateGraceMin: 15,
    /** How it went: up to this many harsh events (brakes, starts, turns) on a trip is smooth driving. */ harshOk: 3,
    /** How it went: one word (Great, Good…) only when at least this many things could be judged. */ judgeMin: 2,
    /** "Fuel was $31 less than usual": a difference under this many dollars reads "about usual". */ fuelSameUsd: 10 },
  /** The work model is rebuilt when a source changes, and at least this often while it is read (a live trip grows). */
  service: { maxAgeMs: 60_000 },
  /** "Correct the pickup and delivery times" (Part 12): recorded stops within this many hours of a moment are offered, at most `choices` of them. */
  corrections: { nearH: 12, choices: 4 },
  /** The audit on the owner's data (Part 13): how far a sum may be from its parts. */
  audit: { galTol: 1e-6, usdTol: 0.005, centTol: 0.005, milesTol: 1e-6 },
} as const;
/** The Android app's bridge (window.ElevationNative, PLAN §6 in the app's own repository). */
export const NATIVE_APP = {
  /** A bridge call that gets no answer within this time fails with code `timeout`. */
  callTimeoutMs: 15_000,
  /** Saving a file can take longer (a large file is written to Downloads). */
  fileTimeoutMs: 60_000,
  /** Reading the recorder's days over the bridge (a whole day can be several MB of rows). */
  tripTimeoutMs: 60_000,
  /** Base64 is made from slices of this many bytes (a multiple of 3), never one huge string spread. */
  base64ChunkBytes: 0x6000,
  /** Where the app says files are saved (shown in the toast). */
  downloadsFolder: 'Downloads/Elevation',
  /** The app saves a file of at most 20 MB (elevation-android FileRules.MAX_BYTES): a bigger export is cut into parts of this. */
  saveMaxBytes: 19 * 1024 * 1024,
  /** App updates (src/native/appUpdate.ts): the bot's latest build is checked at most this often, unless asked. */
  updateCheckEveryMs: 6 * 3_600_000,
  /** When the last check found nothing newer (localStorage). */
  updateCheckedKey: 'ep:native:update-checked',
  /** The answer to app.installUpdate comes at once; Android's prompt or a failure must follow within this time. */
  updateTimeoutMs: 180_000,
  /** The first check waits until the app has settled after start. */
  updateStartDelayMs: 8_000,
} as const;
/**
 * The settings backup file (Settings → Backup, src/state/deviceBackup.ts). Everything the site keeps in localStorage
 * under `ep:` is a setting or something the owner typed, EXCEPT what is listed here. IndexedDB (recorded days, day
 * facts, weather) is never in the file: it is re-read from the bot.
 */
export const DEVICE_BACKUP = {
  format: 'elevation-device-backup',
  version: 1,
  fileMaxBytes: 5 * 1024 * 1024,
  maxItems: 2000,
  /** Keys that do not start with `ep:` but belong in the file (none today: checked with grep of every localStorage use). */
  extraKeys: [] as readonly string[],
  /** Never exported: the exact keys, each with its reason. */
  excludedKeys: [
    LOADS.authStorageKey, // the login: never leaves the device in a file
    FX.storageKey, // the dollar → so'm rate: fetched again
    'ep:fillups:v1', // a copy of the bot's fill-ups: read again from the bot
    'ep:fuel:v1', // saved fuel estimates: the bot keeps them
    'ep:last-route:v1', // the last route on the map: not a setting
    'ep:run-mph:v1', // a number worked out from recorded days
    'ep:launches:v1', // pulling-away times worked out from recorded days
    'ep:trip-calibration-tried', // which intervals were already tried: worked out again
    'ep:work:edits:v1', // corrections: the bot keeps them
    'ep:work:enrich:v1', // fuel and weather per trip: worked out again
    'ep:work:sync:v1', // what the bot's copy was when last in step: wrong on another device
    'ep:work:places:v1', // the load addresses already looked up: a cache
    'ep:work:places:v2', // the load addresses already looked up: a cache
    'ep:mileage-open', // whether a list is open: a one-time view flag
    'ep:mapmode:chosen', // one-time flag
    'ep:safety-ack', // one-time flag: the driving warning is acknowledged again on the new device
    'ep:native:update-checked', // when the app last checked for a new build: per device
  ] as readonly string[],
} as const;
/** Offline copy and outbox (src/sync/): changes made in the app are kept on the device until the bot has them. */
/** Undo after a save or a delete (owner, 2026-12-18: "an undo that appears for at least 5 seconds"). A change to the
 *  bot is held on the device this long before it is sent, so Undo only has to drop it. */
export const UNDO = {
  ms: 8_000,
} as const;

export const SYNC = {
  /** While something waits, the outbox is tried again this often. */
  flushEveryMs: 60_000,
  /** The IndexedDB database of the offline copy (store `kv`) and the outbox (store `outbox`). */
  dbName: 'ep-sync',
  /** Wait before the next try after this many tries (index = tries; the last repeats). */
  backoffMs: [0, 5_000, 15_000, 60_000] as readonly number[],
  /** The key of the last good `GET /api/loads` answer in store `kv`. */
  loadsKey: 'loads',
  /** The empty truck and trailer, in pounds: a scale weight minus this is the load (the bot's EMPTY_TRUCK_LBS). */
  emptyTruckLbs: 35_000,
} as const;

/** Limits for what is typed into the app's own forms. They mirror the bot's (load-board-bot `src/fuelup.js`: MAX_GALLONS,
 *  MIN_PRICE, MAX_PRICE, MAX_TRIP_MILES, the engine-hours rule; `src/weight.js`: MAX_SCALE_LBS, EMPTY_TRUCK_LBS), which
 *  refuses anything outside them: the form says so before the change is saved. */
export const ENTRY = {
  fuel: { maxGallons: 500, minPrice: 0.5, maxPrice: 20, maxTripMiles: 3000, maxEngineMinutes: 999 * 60 + 59, futureSlackMs: 24 * 3_600_000, geoTimeoutMs: 10_000 },
  weight: { maxLbs: 150_000, emptyTruckLbs: SYNC.emptyTruckLbs },
  /** The bot's validRate (src/bot.js): at least this much and less than that. */
  rate: { min: 50, max: 100_000 },
  /** MAX_TEXT of the bot's src/apply.js: a longer load text is refused. */
  loadTextMax: 8000,
} as const;

/** Saved data of a removed feature, deleted from the device once at startup (src/state/removedData.ts). */
export const REMOVED_DATA = {
  doneKey: 'ep:removed-data-1',
  databases: ['ep-history-index', 'ep-departure-forecasts'],
  keyPrefixes: ['history:'],
  keys: ['ep:wx-route-rests'],
} as const;

/** Tying a pay statement line under another number to the app's load (src/money/statementLinks.ts). */
export const STATEMENT_LINK = {
  /** The app's pickup date may be this many days from the statement's. */
  pickupDays: 2,
} as const;

/** Driving habits (src/driver/): how the recorded days are read. The tightness band limits are NOT here: they are typed
 *  into this device (src/driver/bands.ts). */
export const DRIVER = {
  bandsKey: 'ep:driver-bands',
  /** Habits on or off, and the date to learn from (src/driver/prefs.ts). */
  prefsKey: 'ep:driver-prefs',
  /** One delivery time (no range) may be this much late and still be on time. */
  singleTimeGraceMin: 15,
  /** Newer data counts more: a load this many days old counts half. A habit needs this many loads. */
  halfLifeDays: 180, minLoads: 3,
  /** A trip counts when the recording covers this share of its loaded drive. */
  minCoverage: 0.7,
  longRestS: 6 * 3600, trafficMaxS: 600, truckStopNameM: 300,
  /** A quick stop by the road: standing this long, with highway speed within two samples before and after. */
  quick: { minS: 45, maxS: 1200, speedMph: 45, edgeSamples: 2, edgeS: 150, stopMinS: 180 },
  /** Samples longer than this are a coarse day: not used for minute-level figures. */
  coarseSampleS: 90,
  /** The slow line before a shipper or receiver. */
  gate: { speedMph: 10, radiusM: 2000 },
  /** "Around the facility": this far (straight line) from the pickup or delivery pin. */
  facilityRadiusM: 16_093,
  /** A planned route is split at steps this long. */
  splitStepM: 500,
  gradeWindowM: 1500,
  /** Upper edges of the grade groups (%); the last group is everything steeper. Flat is from -flatPct to flatPct. */
  gradeEdgesPct: [-4, -2, 2, 4, 6], flatPct: 2,
  heavyGrossLb: 60_000,
  /** A load's speed in a context or grade group counts with at least this much driving in it. */
  speedMinMovingS: 300,
  /** The cruise setting counts as this many loads beside the measured speed. */
  cruisePriorLoads: 3,
  /** A facility's own figure needs this many visits, and is pulled toward the overall one by this many. */
  facility: { minVisits: 2, priorVisits: 3, sameM: 500 },
  paceMiles: [100, 250, 500, 750, 1000, 1500, 2000, 3000],
  /** A recording hole the truck moved further than this across breaks a measurement. */
  paceHoleM: 2000, paceStopS: 600,
  idle: { coldF: 40, hotF: 80, minMeasuredS: 2 * 3600, cMin: 0.7, cMax: 1.3, intervalCover: 0.9 },
  /** On time, late and why: a part this long is listed; this much rain or snow names the road; the pickup "went on
   *  time" when the truck left no later than this after the usual leaving time. */
  onTime: { listMin: 10, wetS: 1800, pickupSlackMin: 30 },
  /** Predictions: loads in a band before the two ways are weighted by error; the lean is shrunk by n ÷ (n + leanLoads)
   *  and capped at this share of the road time; a way this much worse than plain driving time over `judgeLoads` loads
   *  is set aside; a range needs `rangeLoads` scored loads. */
  predict: { weighLoads: 3, leanLoads: 5, leanCap: 0.1, judgeLoads: 5, worseBy: 1.25, rangeLoads: 5 },
  /** Facts: a fuel-mileage bar needs this many fill-up intervals; a mid-length truck stop, in seconds. */
  facts: { fuelIntervals: 4, midStopS: [1800, 7200], months: 12, hillyClimbPerM: 0.008, mpgSplitMph: 55 },
} as const;
