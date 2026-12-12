// The fuel estimate saved with a load: pure helpers. The gallons maths is `previewEstimate` (src/finance/fuelEstimate.ts).
import { FINANCE, TRIP } from '../config';
import { previewEstimate } from '../finance/fuelEstimate';
import { parseCargoLb } from '../trip/loadMass';
import type { PriceBasis } from '../fuel/dieselPrice';
import type { Load } from './api';

export interface FuelRecord {
  v: 1;
  loadId: string;
  /** Hash of the pickup and delivery address/ZIP text the estimate was calculated for. */
  addressesHash: string;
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
}

/** What the simulator reports for the reference (normal cruising speed) scenario. */
export interface SimSummary {
  speedMph: number;
  fuelGal: number;
  distanceM: number;
  reducedFidelity: boolean;
  terrainUsableFraction: number;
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
export function loadGrossLb(load: Pick<Load, 'weight'>): { lb: number; assumed: boolean } {
  const cargo = parseCargoLb(load.weight);
  return { lb: TRIP.calib.tareLb + (cargo ?? TRIP.calib.typicalCargoLb), assumed: cargo === null };
}

/** A saved estimate that the current model would not reproduce: another weight for the load, or an older model. */
export const isOutdated = (r: Pick<FuelRecord, 'weightLb' | 'modelVersion'>, load: Pick<Load, 'weight'>): boolean =>
  r.weightLb !== loadGrossLb(load).lb || r.modelVersion !== FINANCE.fuelModelVersion;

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
    deadheadMpg: i.planning?.deadheadMpg, idleGalPerMile: i.planning?.idleGalPerMile,
  });
  const miles = p.loadedMiles + deadheadMiles;
  return {
    v: 1,
    loadId: i.load.id,
    addressesHash: addressesHash(i.load),
    gallons: round(p.gallons, 3),
    loadedMiles: round(p.loadedMiles, 1),
    deadheadMiles,
    mpg: p.gallons > 0 ? round(miles / p.gallons, 2) : 0,
    pricePerGal: null, // the price comes from the fill-ups when the record is shown
    costUsd: null,
    cruiseMph: i.cruiseMph,
    weightLb: i.weightLb,
    modelVersion: FINANCE.fuelModelVersion,
    approximate: i.zipOnly || i.sim.reducedFidelity,
    calculatedAt: i.nowIso,
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isNumOrNull = (x: unknown): x is number | null => x === null || isNum(x);

/** A saved record read back from storage; anything malformed is dropped. */
export function parseFuelRecord(x: unknown): FuelRecord | null {
  if (typeof x !== 'object' || x === null) return null;
  const r = x as Record<string, unknown>;
  if (r.v !== 1 || typeof r.loadId !== 'string' || typeof r.addressesHash !== 'string') return null;
  if (!isNum(r.gallons) || !isNum(r.loadedMiles) || !isNum(r.deadheadMiles) || !isNum(r.mpg)) return null;
  if (!isNumOrNull(r.pricePerGal) || !isNumOrNull(r.costUsd) || !isNum(r.cruiseMph) || !isNum(r.weightLb)) return null;
  if (typeof r.modelVersion !== 'string' || typeof r.approximate !== 'boolean' || typeof r.calculatedAt !== 'string') return null;
  return {
    v: 1, loadId: r.loadId, addressesHash: r.addressesHash, gallons: r.gallons, loadedMiles: r.loadedMiles,
    deadheadMiles: r.deadheadMiles, mpg: r.mpg, pricePerGal: r.pricePerGal, costUsd: r.costUsd, cruiseMph: r.cruiseMph,
    weightLb: r.weightLb, modelVersion: r.modelVersion, approximate: r.approximate, calculatedAt: r.calculatedAt,
  };
}
