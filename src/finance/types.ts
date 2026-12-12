/** The fuel-estimate payload saved with a load (built by fuelEstimate.ts; owner Finance API, docs/FINANCE.md). */
export interface FuelEstimateBody {
  expected_revision: number; route_ref: string; gallons: number; price_milli?: number; price_source?: string; price_date?: string;
  model_version: string; scenario: Record<string, unknown>; terrain_quality: string; approximate: boolean;
  loaded_miles: number; deadhead_miles: number;
}
