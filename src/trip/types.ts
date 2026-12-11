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
