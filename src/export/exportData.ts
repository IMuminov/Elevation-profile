// Settings → Export all data: every piece of data this app holds, as files for one zip (owner, 2026-12-16: "so that I
// can use Claude to improve the model"). The sources are injected (the browser's are in `sources.ts`), so the files
// are made and checked without a browser. The login and API keys are never in it.
import { LOADS } from '../config';

/** One object store of one IndexedDB database, every record. */
export interface StoreDump { db: string; store: string; records: { key: unknown; value: unknown }[] }

export interface ExportSources {
  now: Date;
  /** This device's localStorage. */
  storage: { keys(): string[]; get(key: string): string | null };
  /** Every IndexedDB database's stores. */
  databases(): Promise<StoreDump[]>;
  /** A fresh `GET /api/loads` from the bot; null when not logged in or it could not be read. */
  bot(): Promise<unknown>;
  /** The work model as the app works it out (trips, gaps, weeks); null when it could not be built. */
  work(): Promise<unknown>;
  appVersion: string;
}

export interface ExportFile { name: string; bytes: Uint8Array }

/** A store whose records together are bigger than this (bytes of JSON) is written one record per file. */
const ONE_FILE_MAX = 2 * 1024 * 1024;
/** Never in the export: the Telegram login. */
const NEVER = new Set<string>([LOADS.authStorageKey]);
/** Fields whose value is a key or a token: replaced by "(removed)". */
const SECRET = /(api_?key|token|secret|password|sealed)$/i;

/** A plain-JSON copy: bytes and Blobs as base64, Maps and Sets as objects and arrays, secret fields removed. */
export async function plain(x: unknown, depth = 0): Promise<unknown> {
  if (depth > 60) return '(too deep)';
  if (x === null || typeof x !== 'object') return typeof x === 'bigint' ? String(x) : x;
  if (x instanceof Date) return x.toISOString();
  if (typeof Blob !== 'undefined' && x instanceof Blob) return { blobType: x.type, base64: base64(new Uint8Array(await x.arrayBuffer())) };
  if (x instanceof ArrayBuffer) return { base64: base64(new Uint8Array(x)) };
  if (ArrayBuffer.isView(x)) return { base64: base64(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) };
  if (x instanceof Map) return plain(Object.fromEntries([...x].map(([k, v]) => [String(k), v])), depth + 1);
  if (x instanceof Set) return plain([...x], depth + 1);
  if (Array.isArray(x)) { const out: unknown[] = []; for (const v of x) out.push(await plain(v, depth + 1)); return out; }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x)) out[k] = SECRET.test(k) && typeof v === 'string' && v ? '(removed)' : await plain(v, depth + 1);
  return out;
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const enc = new TextEncoder();
const json = (x: unknown): Uint8Array => enc.encode(JSON.stringify(x, null, 1));
const safe = (s: string): string => s.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120) || '_';

/** The files of the export, in order: the guide first. */
export async function exportFiles(src: ExportSources): Promise<ExportFile[]> {
  const files: ExportFile[] = [];
  const notes: string[] = [];
  const counts: Record<string, number> = {};

  // this device's settings and everything typed or kept in localStorage (parsed where it is JSON)
  const local: Record<string, unknown> = {};
  for (const k of src.storage.keys().sort()) {
    if (NEVER.has(k)) continue;
    const v = src.storage.get(k);
    if (v === null) continue;
    let parsed: unknown = v;
    try { parsed = JSON.parse(v); } catch { /* a plain string */ }
    local[k] = await plain(parsed);
  }
  files.push({ name: 'device/local-storage.json', bytes: json(local) });
  counts['local-storage keys'] = Object.keys(local).length;

  // every IndexedDB store: recorded days, day facts, the offline copy of the bot, history, weather
  let dbs: StoreDump[] = [];
  try { dbs = await src.databases(); } catch { notes.push('The databases on this device could not be read.'); }
  for (const d of dbs) {
    const records = [];
    for (const r of d.records) records.push({ key: await plain(r.key), value: await plain(r.value) });
    counts[`${d.db}/${d.store}`] = records.length;
    const all = json(records);
    const dir = `device/indexeddb/${safe(d.db)}`;
    if (all.length <= ONE_FILE_MAX) { files.push({ name: `${dir}/${safe(d.store)}.json`, bytes: all }); continue; }
    records.forEach((r, i) => files.push({ name: `${dir}/${safe(d.store)}/${String(i + 1).padStart(4, '0')}-${safe(typeof r.key === 'string' ? r.key : JSON.stringify(r.key))}.json`, bytes: json(r) }));
  }

  // the bot's copy: loads, fill-ups, fuel estimates, statements, corrections, costs
  let bot: unknown = null;
  try { bot = await src.bot(); } catch { /* noted below */ }
  if (bot) files.push({ name: 'bot/loads-api.json', bytes: json(await plain(bot)) });
  else notes.push('The bot could not be read (not logged in, or offline): its last copy on this device is in device/indexeddb/ep-sync/kv.json.');

  // what the app works out from all of it
  let work: unknown = null;
  try { work = await src.work(); } catch { /* noted below */ }
  if (work) files.push({ name: 'derived/work-model.json', bytes: json(await plain(work)) });
  else notes.push('The trips and weeks could not be worked out on this device (no loads yet, or not logged in).');

  const manifest = { format: 'elevation-data-export', version: 1, madeAt: src.now.toISOString(), app: src.appVersion, counts, notes, files: files.map((f) => ({ name: f.name, bytes: f.bytes.length })) };
  return [{ name: 'README.md', bytes: enc.encode(readme(src.now, notes)) }, { name: 'manifest.json', bytes: json(manifest) }, ...files];
}

/** What the export holds, written for the owner and for Claude. */
export function readme(now: Date, notes: readonly string[]): string {
  return `# Elevation Profile: all data (${now.toISOString().slice(0, 10)})

Everything the Elevation Profile app had on this device, plus a fresh copy from the bot. Made to be read by Claude to
improve the trip, fuel and time models. The Telegram login and API keys are left out ("(removed)").

Conventions: times are epoch milliseconds unless written as ISO text; distances and elevations are metres, speeds m/s,
coordinates [longitude, latitude]; money is US dollars. The website's code is github.com/IMuminov/Elevation-profile.

## Files
- \`manifest.json\`: when it was made, the app version, how many records each part has, every file.
- \`bot/loads-api.json\`: the bot's \`GET /api/loads\`: \`loads\` (as forwarded from the load board: pickup and delivery
  with address, exact \`pin\`, appointment \`when\`, \`pickedUpAt\` / \`deliveredAt\` taps, rate, weight), \`fuel\` (saved fuel
  estimates per load), \`fuelups\` (fill-ups: gallons, price, odometer, engine hours, place), \`settlements\` (pay
  statements), \`work\` (\`edits\`: times corrected by hand; \`seen\`: times the Trip Logger saw at the exact pins;
  \`enrich\`: fuel model, terrain and weather per trip; \`costs\`).
- \`derived/work-model.json\`: what the app worked out: \`trips\` (the four moments with their source, phases, miles,
  fuel, money, notes), \`gaps\` (between loads), \`weeks\`, \`seen\` (times at the pins).
- \`device/local-storage.json\`: settings and what was typed on this device (truck settings, fuel-model calibration,
  costs, mileage log, corrections, ...).
- \`device/indexeddb/<database>/<store>.json\` (or a folder with one file per record when big):
  - \`ep-trip/days\`: the Trip Logger's recorded days as kept on this device (GPS points, motion, weather; recent days);
    \`ep-trip/summaries\`: one line per recorded day; \`ep-trip/facts\`: the day facts, a digest of every recorded day
    (minute samples with position and speed, stops, driving segments, holes).
  - \`ep-sync/kv\`: the last good copy of the bot's data; \`ep-sync/outbox\`: changes waiting to reach the bot.
  - \`ep-history-index\`, \`ep-departure-forecasts\`: past routes and the fuel forecasts made before leaving.
  - \`ep-weather\`: weather that was looked up (a cache).
${notes.length ? `\n## Notes\n${notes.map((n) => `- ${n}`).join('\n')}\n` : ''}`;
}
