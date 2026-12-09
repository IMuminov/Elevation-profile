# Phase T03 — Core physics and calibration

Spec sections: §3 (table only), §4 (priors and calibration modes), §6, and the physics bullets of §13. Read NOTES.md
and ASSUMPTIONS.md first.

## Steps
1. `src/truck/physics/units.ts`: central conversions with the exact constants from §6.
2. `src/truck/physics/profile.ts`: a `TruckProfile` type plus defaults, validation (finite values, physical ranges)
   and calibration provenance (`historicalTrip` | `measuredFlat` | `manual`). The historical 8 MPG / 7,000 mi value
   is stored as evidence only.
3. `roadResistance.ts`: rolling (with cos θ), aero, grade (sin θ), acceleration with effective mass, and wheel power.
4. `fuelModel.ts`: engine power = wheel/ηdt + aux for propulsion. Fuel rate uses a load/RPM-aware efficiency surface
   (simple, documented and configurable; constant η as fallback), an explicit low-load/idle model, and operating
   states (propulsion, low load, power limited, coasting, possible cutoff, braking required, idle, unavailable).
   Negative wheel power never yields negative fuel. MPG is undefined at 0 speed, and the model returns
   structured `null`/state values instead of NaN or Infinity.
5. `calibration.ts`: the optional measured-flat mode (derive road load from speed/MPG, split rolling/aero by a
   documented share, solve Crr/CdA, reject impossible combinations). Historical mode does not fit anything.
6. Tests: unit conversions; grade sign and angle; +1 % grade at 55,000 lb and 70 mph ≈ 102.7 wheel hp, +2 % ≈ 205.3;
   force monotonic in grade and mass; aero ∝ v² and power ∝ v³; zero speed; invalid input; nonnegative fuel;
   the flat fixture reproduces 8 MPG / 8.75 gal/h at 70 mph and 55,000 lb; historical mode is not treated as flat;
   100 mi @ 4 MPG + 100 mi @ 12 MPG = 33.333 gal and 6 MPG.

Gate: physics tests pass and `npm run check` is green.
