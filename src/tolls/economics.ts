/**
 * Trip economics for toll comparison. Inputs in miles and dollars (the user's units for fuel price and MPG);
 * intermediates are never rounded — round only for display.
 */
export interface FuelInputs {
  /** dollars per gallon */
  dieselPrice: number;
  /** miles per gallon */
  mpg: number;
}

/** Fuel = miles ÷ MPG × price. */
export function fuelCost(miles: number, f: FuelInputs): number {
  return (miles / f.mpg) * f.dieselPrice;
}

/** Trip = fuel + tolls. */
export function tripCost(miles: number, tolls: number, f: FuelInputs): number {
  return fuelCost(miles, f) + tolls;
}

/** Net savings of an alternative = selected cost − alternative cost (positive: the alternative is cheaper). */
export function netSavings(selectedCost: number, alternativeCost: number): number {
  return selectedCost - alternativeCost;
}

/** Break-even extra miles = toll saved × MPG ÷ price: the detour length at which avoiding the toll stops paying. */
export function breakEvenExtraMiles(tollSaved: number, f: FuelInputs): number {
  return (tollSaved * f.mpg) / f.dieselPrice;
}

export interface CandidateCost {
  miles: number;
  hours: number;
  /** known toll subtotal, dollars */
  tolls: number;
  /** true only when every charge on the route is priced */
  complete: boolean;
}

export interface Comparison {
  fuel: number;
  trip: number;
  extraMiles: number;
  extraHours: number;
  /** vs the selected route; null when either side is not fully priced */
  savings: number | null;
  breakEvenMiles: number | null;
}

/** Compare a candidate against the selected route. */
export function compare(selected: CandidateCost, alt: CandidateCost, f: FuelInputs): Comparison {
  const fuel = fuelCost(alt.miles, f);
  const trip = fuel + alt.tolls;
  const priced = selected.complete && alt.complete;
  const tollSaved = selected.tolls - alt.tolls;
  return {
    fuel,
    trip,
    extraMiles: alt.miles - selected.miles,
    extraHours: alt.hours - selected.hours,
    savings: priced ? netSavings(tripCost(selected.miles, selected.tolls, f), trip) : null,
    breakEvenMiles: priced && tollSaved > 0 ? breakEvenExtraMiles(tollSaved, f) : null,
  };
}
