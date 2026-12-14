// Parsers for the Trip Logger's data (pure): the exported CSV files and the bot's stored objects / day JSON.
// Columns are always read by NAME (UPLOAD.md: older apps lack some, e.g. motion "handled" before 0.2.1).
import type { LiveWeather, LoggerEvent, MotionSample, RecordedDay, TrackPoint, VibrationSample } from './types';

export type Table = 'points' | 'motion' | 'events' | 'vibration' | 'weather';
export const TABLES: readonly Table[] = ['points', 'motion', 'events', 'vibration', 'weather'];

export interface DayRows { points: TrackPoint[]; motion: MotionSample[]; events: LoggerEvent[]; vibration: VibrationSample[]; weather: LiveWeather[] }
export const emptyRows = (): DayRows => ({ points: [], motion: [], events: [], vibration: [], weather: [] });

/** Thrown when a file or answer is not Trip Logger data at all (a bad row is skipped instead). */
export class TripParseError extends Error {
  constructor(message: string) { super(message); this.name = 'TripParseError'; }
}

// ---- CSV ----
/** RFC 4180 CSV: quoted fields with "" escapes, CRLF or LF. Returns the rows (header included). */
export function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---- values ----
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') { const n = Number(v); return Number.isFinite(n) ? n : null; }
  return null;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

type Getter = (row: readonly unknown[], name: string) => unknown;
const getterFor = (columns: readonly string[]): Getter => {
  const at = new Map(columns.map((c, i) => [c.trim(), i]));
  return (row, name) => { const i = at.get(name); return i === undefined ? undefined : row[i]; };
};

const REQUIRED: Record<Table, string[]> = { points: ['ts', 'lng', 'lat'], motion: ['ts'], events: ['ts', 'type'], vibration: ['ts'], weather: ['ts', 'lng', 'lat'] };

/** One table's rows (arrays, values as numbers/strings/null) with its column names -> typed records, sorted by ts. */
export function tableRows<T extends Table>(table: T, columns: readonly string[], rows: readonly (readonly unknown[])[]): DayRows[T] {
  for (const c of REQUIRED[table]) if (!columns.includes(c)) throw new TripParseError(`The ${table} data has no "${c}" column.`);
  const g = getterFor(columns);
  const out: Array<DayRows[Table][number]> = [];
  for (const r of rows) {
    const ts = num(g(r, 'ts'));
    if (ts === null || !Number.isInteger(ts)) continue;
    const n = (name: string) => num(g(r, name));
    if (table === 'points') {
      const lng = n('lng'), lat = n('lat');
      if (lng === null || lat === null || Math.abs(lng) > 180 || Math.abs(lat) > 90) continue;
      out.push({ ts, lng, lat, altM: n('alt_m'), speedMps: n('speed_mps'), bearingDeg: n('bearing_deg'), hAccM: n('hacc_m'), pressureHpa: n('pressure_hpa') });
    } else if (table === 'motion') {
      const h = n('handled');
      out.push({
        ts, n: n('n') ?? 0, long: n('long'), lat: n('lat'), vert: n('vert'), longMax: n('long_max'), longMin: n('long_min'),
        latAbsMax: n('lat_abs_max'), vertStd: n('vert_std'), handled: h === null ? null : h !== 0,
      });
    } else if (table === 'events') {
      const type = str(g(r, 'type'));
      if (type) out.push({ ts, type, detail: str(g(r, 'detail')) });
    } else if (table === 'weather') {
      const lng = n('lng'), lat = n('lat');
      if (lng === null || lat === null || Math.abs(lng) > 180 || Math.abs(lat) > 90) continue;
      out.push({
        ts, validTs: n('valid_ts'), intervalS: n('interval_s'), lng, lat, tempC: n('temp_c'), rhPct: n('rh_pct'), pressureHpa: n('pressure_hpa'),
        windMps: n('wind_mps'), windDirDeg: n('wind_dir_deg'), gustMps: n('gust_mps'), precipMm: n('precip_mm'), rainMm: n('rain_mm'), snowCm: n('snow_cm'), code: n('code'),
      });
    } else {
      out.push({ ts, n: n('n') ?? 0, rateHz: n('rate_hz'), magStd: n('mag_std'), bandLow: n('band_low'), bandMid: n('band_mid'), bandHigh: n('band_high'), peakHz: n('peak_hz'), peakAmp: n('peak_amp') });
    }
  }
  out.sort((a, b) => a.ts - b.ts);
  return out as DayRows[T];
}

/** A whole CSV export file (header + rows) of one table. */
export function parseCsvTable<T extends Table>(table: T, text: string): DayRows[T] {
  const [header, ...rows] = readCsv(text);
  if (!header) return [] as unknown as DayRows[T];
  return tableRows(table, header, rows);
}

/** Which table and day an exported file name holds: trip-2026-12-10-points.csv → points, 2026-12-10. */
export function exportFileName(name: string): { date: string; table: Table } | null {
  const m = /(?:^|\/)trip-(\d{4}-\d{2}-\d{2})-(points|motion|events|vibration|weather)\.csv$/i.exec(name);
  return m ? { date: m[1]!, table: m[2]!.toLowerCase() as Table } : null;
}

// ---- merging ----
const rowKey = (t: Table, r: { ts: number; type?: string }): string | number => (t === 'events' ? `${r.ts}|${r.type ?? ''}` : r.ts);
/**
 * Several row sets of the same day -> one: one row per ts (per ts + type for events), sorted, the LATER set winning,
 * and only rows with from ≤ ts < to. The same rule the bot uses for repeated uploads.
 */
export function mergeDayRows(sets: readonly DayRows[], from = -Infinity, to = Infinity): DayRows {
  const out = emptyRows();
  for (const t of TABLES) {
    const m = new Map<string | number, DayRows[Table][number]>();
    for (const s of sets) for (const r of s[t]) if (r.ts >= from && r.ts < to) m.set(rowKey(t, r as { ts: number; type?: string }), r);
    const rows = [...m.values()].sort((a, b) => a.ts - b.ts);
    (out as Record<Table, unknown[]>)[t] = rows;
  }
  return out;
}

// ---- the bot ----
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const rowsOf = (v: unknown): unknown[][] => (Array.isArray(v) ? v.filter((r): r is unknown[] => Array.isArray(r)) : []);

/**
 * One body with `columns` and table arrays: a stored object of the bot (`format: 1`, or the phone's upload as sent),
 * or the bot's merged day answer. Tables without columns are empty.
 */
export function parseColumnar(body: unknown): DayRows {
  if (!isObj(body) || !isObj(body.columns)) throw new TripParseError('This is not Trip Logger data.');
  const cols = body.columns;
  const out = emptyRows();
  for (const t of TABLES) {
    const c = cols[t];
    if (!Array.isArray(c) || !c.every((x) => typeof x === 'string')) continue;
    (out as Record<Table, unknown[]>)[t] = tableRows(t, c as string[], rowsOf(body[t]));
  }
  return out;
}

export interface BotDayInfo { date: string; device: string; points: number; motion: number; events: number; vibration: number; weather: number; distanceM: number; firstTs: number | null; lastTs: number | null;
  /** Where this entry was read: the phone itself (inside the app) or the bot. Absent = the bot. */ source?: 'phone' | 'bot' }

/** GET /api/trip/days → its days (unknown fields ignored, bad entries skipped). */
export function parseBotDays(body: unknown): { tz: string | null; days: BotDayInfo[] } {
  if (!isObj(body) || !Array.isArray(body.days)) throw new TripParseError('The bot did not send a day list.');
  const days: BotDayInfo[] = [];
  for (const d of body.days) {
    if (!isObj(d) || typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || typeof d.device !== 'string' || !d.device) continue;
    const n = (k: string) => num(d[k]) ?? 0;
    days.push({ date: d.date, device: d.device, points: n('points'), motion: n('motion'), events: n('events'), vibration: n('vibration'), weather: n('weather'), distanceM: n('distanceM'), firstTs: num(d.firstTs), lastTs: num(d.lastTs) });
  }
  return { tz: typeof body.tz === 'string' ? body.tz : null, days };
}

/** GET /api/trip/day/:date?raw=1 → the window and the stored objects to fetch (oldest upload first). */
export function parseBotDayObjects(body: unknown): { date: string; tz: string | null; device: string; from: number; to: number; keys: string[] } {
  if (!isObj(body) || !Array.isArray(body.objects)) throw new TripParseError('The bot did not send the day.');
  const from = num(body.from), to = num(body.to);
  if (typeof body.date !== 'string' || typeof body.device !== 'string' || from === null || to === null) throw new TripParseError('The bot did not send the day.');
  const keys = body.objects.flatMap((o) => (isObj(o) && typeof o.key === 'string' ? [o.key] : []));
  return { date: body.date, tz: typeof body.tz === 'string' ? body.tz : null, device: body.device, from, to, keys };
}

/** Builds a RecordedDay. */
export const recordedDay = (date: string, deviceId: string, source: RecordedDay['source'], tz: string | null, rows: DayRows): RecordedDay =>
  ({ date, deviceId, source, tz, ...rows });
