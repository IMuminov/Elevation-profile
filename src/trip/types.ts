// Recorded trips from the Trip Logger phone (android/, upload format docs/trip-logger/UPLOAD.md). PLAN §4.
// Times are Unix ms UTC; coordinates [lng, lat]; metres, m/s, m/s², hPa. Missing values are null.

export interface TrackPoint {
  ts: number; lng: number; lat: number; altM: number | null; speedMps: number | null;
  bearingDeg: number | null; hAccM: number | null; pressureHpa: number | null;
}

/** One second (every 30 s parked) of accelerometer summary in the truck frame. */
export interface MotionSample {
  ts: number;
  /** Accelerometer samples in that second (≈ 50; more while the phone is in use). */
  n: number;
  long: number | null; lat: number | null; vert: number | null;
  longMax: number | null; longMin: number | null; latAbsMax: number | null; vertStd: number | null;
  /** The phone was being moved: the row says nothing about the truck (0.2.1+; null before). */
  handled: boolean | null;
}

export interface LoggerEvent { ts: number; type: string; detail: string }

/** The idle detector's 30 s window while parked (upload v2). */
export interface VibrationSample {
  ts: number; n: number; rateHz: number | null; magStd: number | null;
  bandLow: number | null; bandMid: number | null; bandHigh: number | null; peakHz: number | null; peakAmp: number | null;
}

/**
 * A live weather reading the phone logged every 15 minutes (upload v3, app 0.3.0+): the weather model's current value
 * for the 0.1° cell the truck was in. Units: m/s, degrees (wind FROM), °C, %, hPa, mm, cm.
 */
export interface LiveWeather {
  /** When the phone fetched it (the truck was in the cell then). */
  ts: number;
  /** The model's own time for the values (start of its interval), or null. */
  validTs: number | null;
  /** Length of that interval (s): `precipMm` is the amount over it. */
  intervalS: number | null;
  lng: number; lat: number;
  tempC: number | null; rhPct: number | null; pressureHpa: number | null;
  windMps: number | null; windDirDeg: number | null; gustMps: number | null;
  precipMm: number | null; rainMm: number | null; snowCm: number | null;
  /** WMO weather code. */
  code: number | null;
}

export interface RecordedDay {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** The phone's install id, or 'file' for days imported from exported files (they do not carry it). */
  deviceId: string;
  /** Where the day came from. */
  source: 'file' | 'bot';
  /** The zone the date is in, when known (bot days); file days use the phone's own zone. */
  tz: string | null;
  points: TrackPoint[];
  motion: MotionSample[];
  events: LoggerEvent[];
  vibration: VibrationSample[];
  /** Live weather readings (app 0.3.0+); absent on days saved before. */
  weather?: LiveWeather[];
}

/** What the day list shows without loading a whole day. */
export interface DaySummary {
  key: string;
  date: string;
  deviceId: string;
  source: 'file' | 'bot';
  points: number;
  motion: number;
  events: number;
  vibration: number;
  /** Rough track length (m): good fixes only, GPS jumps left out. */
  distanceM: number;
  firstTs: number | null;
  lastTs: number | null;
  /** When it was saved on this device (ms). */
  savedAt: number;
}

export const dayKey = (deviceId: string, date: string): string => `trip:day:${deviceId}:${date}`;

// ---- Part 4: analysis results ----
export type StopKind = 'pickup' | 'delivery' | 'fuel' | 'rest' | 'traffic' | 'weigh' | 'unknown';
export type EngineState = 'on' | 'off' | 'unknown';
/** `hours`: the dash's trip engine hours settled the stop's engine state (src/trip/engineHours.ts). */
export type EngineSource = 'label' | 'sensor' | 'heuristic' | 'hours';

export interface EngineSpan { startTs: number; endTs: number; state: EngineState }

export interface Stop {
  startTs: number; endTs: number; lng: number; lat: number; kind: StopKind;
  /** The state that holds more than half of the stop, else 'unknown'. */
  engine: EngineState;
  engineSource: EngineSource;
  engineSpans: EngineSpan[];
  /** Seconds of the stop in each engine state (they add up to the stop's length). */
  onS: number; offS: number; unknownS: number;
  loadId?: string; fillupId?: string; placeLabel?: string;
}

export type DriveMode = 'cruise' | 'highway-slow' | 'city' | 'creep';

/** Consecutive 60 s windows of one mode. Climb comes from the DEM in Part 8 and is added there. */
export interface Segment {
  startTs: number; endTs: number; mode: DriveMode; distanceM: number; movingS: number; windows: number;
  meanSpeedMps: number;
  /** Σ of speed increases ½(v₁² − v₀²) per kg: multiply by the mass for joules (Part 9). */
  posAccelJPerKg: number;
  harshEvents: number;
}

/** One 60 s window of GPS speed. */
export interface DriveWindow {
  startTs: number; endTs: number; durS: number; distanceM: number; meanMps: number;
  /** 90th minus 10th percentile of the 1 s speeds (mph). */
  spreadMph: number; stopStarts: number; mode: DriveMode;
}

export type HarshKind = 'brake' | 'accel' | 'corner';
export interface HarshEvent { ts: number; kind: HarshKind; peakMps2: number }
