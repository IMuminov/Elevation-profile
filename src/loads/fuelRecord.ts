// The fuel estimate saved with a load: pure helpers. The gallons maths is `previewEstimate` (src/finance/fuelEstimate.ts).
import { FINANCE } from '../config';
import { previewEstimate } from '../finance/fuelEstimate';
import { weightOf } from '../work/weight';
import type { PriceBasis } from '../fuel/dieselPrice';
import type { Load } from './api';
import { pinsHash } from './pin';

export interface FuelRecord {
  forecastId?: string;
  /** 2: with the planned route's climb, descent and highest point (Weeks Part 9). 1 is still read. */
  v: 1 | 2;
  loadId: string;
  /** Hash of the pickup and delivery address/ZIP text the estimate was calculated for. */
  addressesHash: string;
  /** The bot's exact pickup and delivery pins the route ran between (src/loads/pin.ts); missing when it used a lookup. */
  pinsHash?: string;
  gallons: number;
  loadedMiles: number;
  deadheadMiles: number;
  /** Total miles per gallon of the saved estimate (loaded + deadhead). */
  mpg: number;
  /** Filled in when shown, from the fill-ups before the trip's delivery (src/loads/fuelPrice.ts); saved as null. */
  pricePerGal: number | null;
  costUsd: number | null;
  /** Where the shown price came from (never saved). */
  priceBasis?: PriceBasis | null;
  cruiseMph: number;
  weightLb: number;
  modelVersion: string;
  /** ZIP centres were used, or the terrain model ran with reduced fidelity. */
  approximate: boolean;
  calculatedAt: string;
  /** v2: the planned route's total climb and descent and its highest point (m), shown as "planned route" without GPS. */
  climbM?: number;
  descentM?: number;
  maxElevM?: number;
}

/** The planned route's terrain kept with a v2 record (`Profile.stats`). */
export interface RouteTerrain { climbM: number; descentM: number; maxElevM: number }

/** What the simulator reports for the reference (normal cruising speed) scenario. */
export interface SimSummary {
  forecastId?: string;
  idleGalPerMile?: number;
  speedMph: number;
  fuelGal: number;
  distanceM: number;
  reducedFidelity: boolean;
  terrainUsableFraction: number;
  /** The run drove through the weather forecast (true) or in still air after looking (false); absent: not looked. */
  weather?: boolean;
}

export interface FuelInputs {
  load: Load;
  sim: SimSummary;
  weightLb: number;
  cruiseMph: number;
  /** A stop was placed by its ZIP centre rather than its street address. */
  zipOnly: boolean;
  nowIso: string;
  /** Learned from the fill-ups (src/fuel/measuredMpg.ts): deadhead MPG and idle gallons per loaded mile. */
  planning?: { deadheadMpg: number; idleGalPerMile: number };
  /** The planned route's climb, descent and highest point: makes a v2 record. */
  terrain?: RouteTerrain | null;
}

const norm = (s: string | null | undefined): string => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Small stable string hash (FNV-1a, hex). */
function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * The truck's gross weight while hauling this load (model audit M1): the tare (tractor + empty trailer) plus the cargo
 * read from the load's weight text, else plus the typical cargo (`assumed`). The same rule the trip model uses.
 */
export function loadGrossLb(load: Pick<Load, 'weight' | 'scaleLbs'>): { lb: number; assumed: boolean } {
  const { grossLb } = weightOf(load);
  return { lb: grossLb.v, assumed: grossLb.est };
}

/** A saved estimate that the current model would not reproduce: another weight for the load, or an older model. */
export const isOutdated = (r: Pick<FuelRecord, 'weightLb' | 'modelVersion'>, load: Pick<Load, 'weight' | 'scaleLbs'>): boolean =>
  r.weightLb !== loadGrossLb(load).lb || baseModel(r.modelVersion) !== FINANCE.fuelModelVersion;

const TAGS = [FINANCE.fuelWeatherTag.weather, FINANCE.fuelWeatherTag.still];
/** The model version without its weather tag. */
const baseModel = (v: string): string => TAGS.reduce((x, t) => (x.endsWith(t) ? x.slice(0, -t.length) : x), v);

/** Whether a saved plan drove through the weather forecast: 'weather', 'still' (looked, none reached), or 'before' (made
 *  before plans had the weather). */
export function planWeather(r: Pick<FuelRecord, 'modelVersion'>): 'weather' | 'still' | 'before' {
  return r.modelVersion.endsWith(FINANCE.fuelWeatherTag.weather) ? 'weather' : r.modelVersion.endsWith(FINANCE.fuelWeatherTag.still) ? 'still' : 'before';
}

/** Identity of the two stops' addresses; a change means the saved estimate no longer describes the load. */
export function addressesHash(load: Pick<Load, 'pickup' | 'delivery'>): string {
  const part = (s: Load['pickup']) => `${norm(s?.address)}|${norm(s?.zip)}`;
  return fnv(`${part(load.pickup)}>${part(load.delivery)}`);
}

const round = (x: number, places: number): number => {
  const k = 10 ** places;
  return Math.round(x * k) / k;
};

export function buildFuelRecord(i: FuelInputs): FuelRecord {
  const deadheadMiles = Math.max(0, i.load.miles.deadhead ?? 0);
  const p = previewEstimate({
    loadRevision: 0, routeRef: '', sim: i.sim, truck: { weightLb: i.weightLb, cruiseMph: i.cruiseMph },
    deadheadMiles, dieselPriceUsd: null, priceSource: '', priceDate: '', zipOnly: i.zipOnly,
    deadheadMpg: i.planning?.deadheadMpg, idleGalPerMile: i.sim.idleGalPerMile ?? i.planning?.idleGalPerMile,
  });
  const miles = p.loadedMiles + deadheadMiles;
  const t = i.terrain && [i.terrain.climbM, i.terrain.descentM, i.terrain.maxElevM].every(Number.isFinite) ? i.terrain : null;
  return {
    v: t ? 2 : 1,
    ...(i.sim.forecastId ? {forecastId:i.sim.forecastId} : {}),
    loadId: i.load.id,
    addressesHash: addressesHash(i.load),
    ...(pinsHash(i.load) !== null ? { pinsHash: pinsHash(i.load)! } : {}),
    gallons: round(p.gallons, 3),
    loadedMiles: round(p.loadedMiles, 1),
    deadheadMiles,
    mpg: p.gallons > 0 ? round(miles / p.gallons, 2) : 0,
    pricePerGal: null, // the price comes from the fill-ups when the record is shown
    costUsd: null,
    cruiseMph: i.cruiseMph,
    weightLb: i.weightLb,
    modelVersion: FINANCE.fuelModelVersion + (i.sim.weather === undefined ? '' : i.sim.weather ? FINANCE.fuelWeatherTag.weather : FINANCE.fuelWeatherTag.still),
    approximate: i.zipOnly || i.sim.reducedFidelity,
    calculatedAt: i.nowIso,
    ...(t ? { climbM: round(t.climbM, 1), descentM: round(t.descentM, 1), maxElevM: round(t.maxElevM, 1) } : {}),
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isNumOrNull = (x: unknown): x is number | null => x === null || isNum(x);
const isElev = (x: unknown): x is number => isNum(x) && x > -1000 && x < 10_000;

/** A saved record read back from storage; anything malformed is dropped. */
export function parseFuelRecord(x: unknown): FuelRecord | null {
  if (typeof x !== 'object' || x === null) return null;
  const r = x as Record<string, unknown>;
  if ((r.v !== 1 && r.v !== 2) || typeof r.loadId !== 'string' || typeof r.addressesHash !== 'string') return null;
  if (!isNum(r.gallons) || !isNum(r.loadedMiles) || !isNum(r.deadheadMiles) || !isNum(r.mpg)) return null;
  if (!isNumOrNull(r.pricePerGal) || !isNumOrNull(r.costUsd) || !isNum(r.cruiseMph) || !isNum(r.weightLb)) return null;
  if (typeof r.modelVersion !== 'string' || typeof r.approximate !== 'boolean' || typeof r.calculatedAt !== 'string') return null;
  const v2 = r.v === 2;
  if (v2 && !(isNum(r.climbM) && r.climbM >= 0 && isNum(r.descentM) && r.descentM >= 0 && isElev(r.maxElevM))) return null;
  return {
    ...(typeof r.forecastId === 'string' ? {forecastId:r.forecastId} : {}),
    v: v2 ? 2 : 1, loadId: r.loadId, addressesHash: r.addressesHash, gallons: r.gallons, loadedMiles: r.loadedMiles,
    deadheadMiles: r.deadheadMiles, mpg: r.mpg, pricePerGal: r.pricePerGal, costUsd: r.costUsd, cruiseMph: r.cruiseMph,
    weightLb: r.weightLb, modelVersion: r.modelVersion, approximate: r.approximate, calculatedAt: r.calculatedAt,
    ...(v2 ? { climbM: r.climbM as number, descentM: r.descentM as number, maxElevM: r.maxElevM as number } : {}),
    ...(typeof r.pinsHash === 'string' && r.pinsHash.length <= 128 ? { pinsHash: r.pinsHash } : {}),
  };
}
