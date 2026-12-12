// Turns the Truck Optimization reference scenario into the payload saved with a load. Pure.
import { FINANCE } from '../config';
import type { FuelEstimateBody } from './types';

export interface EstimateInput {
  loadRevision: number;
  routeRef: string;
  /** Reference scenario of the existing forecast (normal cruising speed). */
  sim: { speedMph: number; fuelGal: number; distanceM: number; reducedFidelity: boolean; terrainUsableFraction: number };
  truck: { weightLb: number; cruiseMph: number };
  deadheadMiles: number;
  dieselPriceUsd: number | null;
  priceSource: string;
  priceDate: string;
  /** True when the route came from ZIP centres rather than confirmed street addresses. */
  zipOnly: boolean;
  /** MPG for the deadhead miles: the one measured from the fill-ups (src/fuel/measuredMpg.ts), else FINANCE.deadheadMpg. */
  deadheadMpg?: number;
  /** Idle gallons per loaded mile from the trip engine hours (the simulation is driving only); 0 without any. */
  idleGalPerMile?: number;
}

export interface EstimatePreview {
  loadedMiles: number;
  loadedGallons: number;
  deadheadGallons: number;
  idleGallons: number;
  deadheadMpg: number;
  gallons: number;
  priceMilli: number | null;
  costCents: number | null;
}

export function previewEstimate(i: EstimateInput): EstimatePreview {
  const loadedMiles = i.sim.distanceM / FINANCE.metersPerMile; // GPS / mapped distance, used as is (no odometer correction)
  const deadheadMpg = i.deadheadMpg !== undefined && i.deadheadMpg > 0 ? i.deadheadMpg : FINANCE.deadheadMpg;
  const deadheadGallons = i.deadheadMiles > 0 ? i.deadheadMiles / deadheadMpg : 0; // measured MPG: idle included
  const idleGallons = loadedMiles * Math.max(0, i.idleGalPerMile ?? 0);
  const gallons = i.sim.fuelGal + deadheadGallons + idleGallons;
  const priceMilli = i.dieselPriceUsd != null && i.dieselPriceUsd > 0 ? Math.round(i.dieselPriceUsd * 1000) : null;
  return {
    loadedMiles, loadedGallons: i.sim.fuelGal, deadheadGallons, idleGallons, deadheadMpg, gallons, priceMilli,
    costCents: priceMilli == null ? null : Math.round((gallons * priceMilli) / 10),
  };
}

export function buildEstimateBody(i: EstimateInput): FuelEstimateBody {
  const p = previewEstimate(i);
  const quality = i.sim.reducedFidelity ? 'reduced' : i.sim.terrainUsableFraction >= 0.95 ? 'good' : 'limited';
  return {
    expected_revision: i.loadRevision,
    route_ref: i.routeRef,
    gallons: Math.round(p.gallons * 1000) / 1000,
    ...(p.priceMilli == null ? {} : { price_milli: p.priceMilli, price_source: i.priceSource, price_date: i.priceDate }),
    model_version: FINANCE.fuelModelVersion,
    // everything needed to explain the number later; later price or model changes never rewrite it
    scenario: {
      weightLb: i.truck.weightLb, cruiseMph: i.truck.cruiseMph, speedMph: i.sim.speedMph, distance_basis: 'mapped',
      odometerCorrection: false, loadedGallons: p.loadedGallons, deadheadGallons: p.deadheadGallons,
      deadheadMethod: i.deadheadMiles > 0 ? `miles / ${Math.round(p.deadheadMpg * 100) / 100} mpg` : 'none', idleGallons: Math.round(p.idleGallons * 1000) / 1000, zipOnly: i.zipOnly,
      terrainUsableFraction: i.sim.terrainUsableFraction,
    },
    terrain_quality: quality,
    approximate: i.zipOnly || i.sim.reducedFidelity,
    loaded_miles: Math.round(p.loadedMiles * 10) / 10,
    deadhead_miles: i.deadheadMiles,
  };
}
