# Fuel-model audit: the physics behind the modelled MPG

Date: 2026-12-12. Scope: the truck fuel model (`src/truck/physics/*`), the route simulation used for planning and load
estimates (`src/truck/simulation/routeSimulator.ts`), the model run on recorded drives (`src/truck/simulation/drivenTrace.ts`,
`src/trip/tripModel.ts`), its calibration (`src/trip/calibrate.ts`, `calibFeatures.ts`) and the load fuel estimate
(`src/loads/fuelJob.ts`, `src/finance/fuelEstimate.ts`). The companion `MPG-AUDIT.md` covers measured MPG.

Method: the code was read end to end, then the model itself was run with test inputs: steady cruise, rolling hills, a long
6 % grade, GPS speed noise (raw and with the logger's 0.4.0 thinning rule) and DEM elevation noise through the real
terrain builder. All numbers below come from those runs unless marked as an estimate.

---

## 1. Summary

The physics is sound and its overall level agrees with your fill-ups. The problems are in **what goes into it**:

1. **Every load's fuel estimate uses one weight: 55,000 lb**, the settings value, whatever the load weighs. A 45,000 lb
   load is estimated about **11 % low**, a light load about 8 % high. The app already reads load weights for the trip
   model; the estimate just doesn't use them.
2. **The planning simulation always uses sea-level air.** On I-80 in Wyoming (6,000–8,000 ft) the air is about 18 %
   thinner, so the simulation over-states drag and planned MPG comes out about **12 % too low** there. It also ignores
   winter cold (about 8–9 % denser air near sea level) and wind.
3. **GPS speed jitter becomes fuel.** In the recorded-trip model, each tiny speed-up costs fuel but each tiny slow-down
   is thrown away. At one fix a second (logger before 0.4.0) that adds **2–11 %** to the modelled fuel. With the
   0.4.0 thinning it is 0–4 %.
4. **The planning simulation brakes to hold cruise speed on every downhill.** It never lets the truck run a few mph
   over, so rolling terrain costs it more fuel than a driver would burn. On ±4 % hills it shows 18 % worse MPG than flat.
5. **Idle is fixed at 0.7 gal/h.** Engine hours now give the idle *time*, so this rate is the only guess left in idle
   fuel. With the heater running or a high idle in winter, 0.8–1.2 gal/h is common (estimate). On the
   Cheyenne → Salt Lake leg that is up to 2.6 gal (3 %).

Smaller points: coasting is billed at idle instead of fuel cut-off, rolling resistance ignores cold and snow, the
efficiency curve has no full-load penalty, and some calibration multipliers can't be told apart. Section 4 lists
everything, most serious first.

---

## 2. What the model gives, for reference

Steady, level road, still air, as the code computes it (`evaluateFuel`). MPG (gal/h, engine kW):

| Gross weight | 55 mph | 60 | 65 | 69 | 72 | 75 |
|---|---|---|---|---|---|---|
| 35,000 lb, sea-level air (ρ 1.225) | 10.35 | 9.45 | 8.60 | 7.98 | 7.54 | 7.13 |
| 55,000 lb, sea-level air | 9.08 | 8.38 | 7.71 | **7.20** (9.6 gph, 152 kW) | 6.85 | 6.51 |
| 80,000 lb, sea-level air | 7.88 | 7.35 | 6.82 | 6.43 | 6.14 | 5.86 |
| 55,000 lb, ρ 1.0 (≈ 7,000 ft) | 10.02 | 9.34 | 8.67 | **8.16** | 7.79 | 7.43 |

- A 22 mph headwind at 69 mph and 55,000 lb: **4.87 mpg**. Wind is the single biggest outside factor.
- Engine efficiency (Willans line): 21 % at 10 kW, 37 % at 50 kW, 42 % at 140 kW, 44 % at rated power.
  That is 191–200 g/kWh at highway loads, which is plausible for a recent DD15, and near its best case.
- Gearing: 12th gear at 69 mph = 1,341 rpm, consistent with your readings.
- Power limit: 80,000 lb on a 6 % grade slows to 27 mph, which is realistic for 455 hp.

**Does the level agree with your fill-ups?** Roughly, yes.
- The model gives 7.20 mpg driving at 69 mph and 55,000 lb. Idle was about 8 % of the gallons on the one leg with engine
  hours, which brings that to about 6.6.
- Your measured average is 6.52 ground mpg.
- On Cheyenne → Salt Lake City (77.88 gal), the model matches with about 60,000 lb and a 13 mph average headwind, or
  75,000 lb and a 7 mph one. Both are plausible westbound on I-80 in December.

Without the track and load weight for that leg, the model can't be checked more tightly than this.

### Verified as correct
- **Forces:** rolling Crr·m·g·cos θ, drag ½ρ·CdA·v_air·|v_air| with a yaw term, grade m·g·sin θ, acceleration m·1.03·a.
  Units and signs are correct.
- **Fuel totals:** fuel is added up as gallons per second of driving, never as an average of MPGs.
- **Fuel by cause:** the six-run split adds up exactly to the total.
- **Wind and air density** (recorded trips): wind is scaled from 10 m to truck height (× 0.74). Density uses surface or
  station pressure, so altitude is handled there. Airport altimeter readings are reduced to station height correctly.
- **DEM grade noise does not bias fuel:** elevation noise up to 2 m changes fuel by ≤ 0.1 %, and 4 m noise by about 1 %.
  The terrain builder's smoothing works.
- **Power limit:** an engine-power cap is applied in both the planning model and the calibration features.

---

## 3. How it was tested

| Test | What | Result |
|---|---|---|
| E1 | Steady MPG grid (table above) | as above |
| E2 | Efficiency vs power and rpm | 0.208 → 0.440; rpm penalty only −4 % at 2,000 rpm |
| E3 | 1 h at 68 mph, Gaussian speed noise added at 1 Hz | +2.1 % (σ 0.1 m/s), +6.8 % (0.2), +9.0 % (0.3), +11.1 % (0.5) |
| E6 | The same, thinned by the logger 0.4.0 rule (keep on a 1 mph change or every 15 s) | 0.0 % (σ ≤ 0.1), +1.2–1.6 % (0.2), +2.4–3.8 % (0.3) |
| E7 | DEM elevation noise 0.5–4 m through `buildTruckTerrain` | ≤ +0.1 % up to 2 m, +1.4 % at 4 m |
| E4 | Planning sim on hills, 50 km, 69 mph target | ±2 %: 7.20 (= flat) at 55k; ±4 %: 5.87 (−18 %); ±6 %: 4.99 (−31 %) |
| E5 | Cheyenne → SLC, 470.6 ground mi, 17.6 engine h | needs 60k lb + 6 m/s head, or 75k + 3 m/s, to reach 77.88 gal |

---

## 4. Flaws, most serious first

### M1. Load fuel estimates ignore the load's weight (High, money)
`fuelJob.calculate` passes `weightLb: set.weightLb`, the single "Gross vehicle weight" setting (default 55,000 lb), to
every load (`src/loads/fuelJob.ts:106`). The trip model already builds the real weight: 35,000 lb tare
(`TRIP.calib.tareLb`) plus the cargo read from the load's weight text (`parseCargoLb`, `src/trip/loadMass.ts:11`). The
estimate doesn't.
- At 69 mph: 80,000 lb gives 6.43 mpg against 7.20 at 55,000, so a heavy load is under-estimated by about **11 %**.
- A 5,000 lb load (40,000 gross) is over-estimated by about 8 %.

This flows into saved estimates, the Money page fallback and rate-per-mile decisions.

**Fix:** gross = tare + `parseCargoLb(load.weight)`, else tare + `typicalCargoLb`. Keep the setting only for ad-hoc
routes. Store the weight used with the estimate (it already has a `weightLb` field).

### M2. Planning ignores altitude, temperature and wind (Medium-High)
The route simulation reads `profile.airDensity` (1.225, sea level, 15 °C) everywhere
(`vehicleDynamics.ts:57`, `routeSimulator.ts:55, 139`).
- At 7,000 ft the density is about 1.0, so drag is about 18 % lower. Modelled cruise MPG is 8.16 there, not 7.20.
- At −10 °C near sea level it is about 1.34, about 9 % more drag.

The elevation of every route point is already known, and `standardPressureHpa` and `airDensity` already exist in
`src/weather/vector.ts`. Wind isn't modelled in planning at all. That is fair for a plan made days ahead, but the
estimate should say so.
**Fix:** ρ per segment from the route's elevation (standard atmosphere) and a temperature: the forecast when the trip is
within a few days, otherwise a monthly normal. Optionally add a forecast headwind for trips in the next 48 h.

### M3. GPS speed jitter is counted as fuel (Medium)
`drivenTrace.runSegment` turns each step's speed change into acceleration (`drivenTrace.ts:89`; the same in
`calibFeatures.ts:76`). Speeds are the raw phone speed of each fix (`steps.ts:31`), not smoothed. A noisy speed-up step
pays fuel. A noisy slow-down step usually pushes the road demand below zero, which the model bills as idle and does not
credit back. So noise always adds fuel:
- Logger before 0.4.0 (1 fix/s, e.g. 23,338 points on 2026-12-11): **+2 % to +11 %**, depending on the phone's speed
  noise (0.1–0.5 m/s).
- Logger 0.4.0 with thinning: 0 % to +4 %.

The phantom fuel lands in the as-driven total, so the waterfall's "stop-and-go", "speed" and "terrain" bars and the
model-vs-measured comparison are inflated. Calibration then learns a kinetic multiplier below 1 to cancel it, and that
multiplier also shrinks real stop-and-go costs. The live tracker already smooths speed (τ 2 s, `truck/config.ts:167`).
The recorded-trip model does not.
**Fix:** smooth the speed before taking differences (τ ≈ 5–10 s, or a centred moving average), and keep the step
distance from positions. Check it on the 2026-12-11 raw day: highway "stop-and-go" fuel should drop to about zero.

### M4. The planning simulation brakes to hold cruise on every descent (Medium)
The speed controller pulls toward the target with τ = 4 s and brakes as soon as the truck is above it
(`vehicleDynamics.ts:62`). It never lets speed build on a downgrade and carry into the next climb. Real driving, and
cruise control with a brake offset, lets the truck run +3–5 mph before braking.
- On ±4 % rolling hills (2 km climbs) at 55,000 lb the sim gives 5.87 mpg against 7.20 flat, −18 %.
- Allowing +5 mph would recover roughly half of the energy braked away on each descent (estimate from kinetic energy:
  1.8 MJ of about 3.4 MJ per 4 km cycle).

This over-states the "terrain" part of planned fuel and of the speed comparison on hilly routes.
**Fix:** an overspeed band on descents (target + 3–5 mph before braking, capped at known limits), which is how a
cruise-control brake offset behaves. Make it a setting.

### M5. Idle fuel rate is a fixed 0.7 gal/h (Medium)
`TRUCK.priors.idleFuelGalPerH = 0.7` (`truck/config.ts:48`) applies to every idle second: stops, off-track engine hours,
and the idle allowance in load estimates. With engine hours, idle **time** is now known (8 h 41 m on the Salt Lake leg),
so this rate decides the idle gallons by itself.
- Cold-weather idling with the heater, and high idle, often runs 0.8–1.2 gal/h (estimate; not measured on this truck).
- On that leg, 0.7 gives 6.1 gal and 1.0 gives 8.7 gal: 3 % of the fill-up.

Calibration would learn it, but only after 15 good intervals.
**Fix:**
1. If the dash trip page shows **idle fuel** or **trip fuel used**, ask for it at each fill-up in the bot. It replaces
   the guess outright.
2. Otherwise, make the idle prior depend on outside temperature (the weather is already fetched).
3. Fit an idle-rate multiplier on its own from intervals with engine hours. Idle time is known there, so it separates
   from driving fuel after a few fill-ups, not 15.

### M6. Coasting is billed at idle, not fuel cut-off (Low)
When the road demand is negative, the model burns 0.7 gal/h unless `drivetrainEngaged === true` (`fuelModel.ts:128`).
Neither the planning sim nor the trip model ever sets it. A truck rolling downhill in gear injects no fuel. On a
mountain leg with 1–2 h of descents that is about 1 gal (≈ 1 %).
**Fix:** set `drivetrainEngaged: true` while moving above about 15 mph.

### M7. Rolling resistance doesn't change with cold or snow (Low-Medium, seasonal)
Crr is 0.0055 (`truck/config.ts:41`), × 1.15 only when it rained ≥ 0.1 mm in the hour (`drivenTrace.ts:75`). Cold tyres
and snow or slush raise rolling resistance well beyond that (literature, estimate: roughly +10–30 % in deep cold, more
on slush). The logger already records `snow_cm`. A single calibrated roll multiplier will be pulled by whatever season
the data came from.
**Fix:** Crr × (1 + k·max(0, 15 °C − T)) with k ≈ 0.005/°C as a prior, and a separate snow factor when snow is reported.

### M8. Efficiency keeps improving up to full power (Low)
The straight-line engine model makes efficiency rise steadily to 44 % at rated power. The rpm penalty is small (−4 % at
2,000 rpm). Real engines lose efficiency near full load and at high rpm. So fuel on long climbs at 80,000 lb, where the
engine sits at its power limit, is probably a few percent low. Without a DD15 fuel map this can't be pinned down
(see `docs/truck/ASSUMPTIONS.md`).
**Fix (optional):** a mild full-load penalty above about 80 % load, and leave it to calibration.

### M9. Calibration: some causes can't be separated, and "climb" is read as engine efficiency (Low, design)
On highway-only intervals at steady speed, the air-drag, rolling and base-load features all grow with the miles, so the
fit can only learn their sum. The card flags tangled pairs. Separately, `calibratedProfile` treats θ_climb as the engine's
efficiency and divides air drag and rolling by it. A grade-data or weight error on a hilly interval would then be read
as engine efficiency and change every cause.
**Fix:** as in MPG-AUDIT B14, fit one overall multiplier first (useful after 3–5 intervals). Turn on the six-way fit
only when its leave-one-out error beats the one-multiplier fit.

### M10. Two different idle calculations (Low)
- `planningFuel` works out idle as engine hours − trip miles ÷ **55 mph** (`measuredMpg.ts:34`).
- `engineHours.ts` uses the track's own running average.

If the truck averaged 62 mph, the 55 mph version under-states idle by about 1 h on a 470-mile leg (≈ 0.7 gal).
**Fix:** use the interval's track average speed when the track exists, as `engineTime` does.

---

## 5. Recommended order

1. **M1: the load's own weight** in the estimate. Biggest money effect, smallest change.
2. **M2: air density from route elevation**, plus a temperature. Small change, large effect on western routes.
3. **M3: smooth the GPS speed** in the trip model and calibration features, then bump `TRIP.calib.featureVersion`.
4. **M5: idle rate**: ask for dash idle fuel if the truck shows it, otherwise a temperature prior and its own fit.
5. **M4: descent overspeed band** in planning.
6. **M6–M10** as convenient. All are small.

None of these changes your measured MPG figures (fill-ups and trip miles). They change the **modelled** fuel: load
estimates, the route forecast, the fuel-by-cause cards and what calibration learns.

## 6. Resolutions (2026-12-12, owner: "fix all issues")

All ten are fixed; details and priors in `docs/DECISIONS.md` (same date). Checked with the planning simulation at 69 mph:

| Case | Before | After |
|---|---|---|
| Load estimate, 42,000 lb cargo (77,000 gross) vs one at 5,000 lb (40,000) | both at 55,000 lb: 7.20 mpg | 6.51 / 7.77 mpg |
| Level road at 2,100 m, December (sea-level 4 °C) | 7.20 (sea-level air) | 7.70 |
| Level road at 300 m, December | 7.20 | 7.04 (cold air, cold tyres) |
| ±4 % rolling hills, 55,000 lb | 5.87 | 6.08 (momentum kept; fuel cut-off downhill; full-load penalty on climbs) |
| Recorded drive, 0.3 m/s GPS speed noise at 1 fix/s | +6.8 % phantom fuel | < 1 % |

- **M1** each load at tare + its cargo; old estimates are redone once on their own.
- **M2** density from elevation and the month's temperature.
- **M3** GPS speed averaged over ±5 s before acceleration is read.
- **M4** 4 mph overspeed band on descents (never over a known limit).
- **M5** idle rate follows the outside temperature.
- **M6** fuel cut-off in gear.
- **M7** cold-tyre and snow factors on rolling resistance.
- **M8** full-load efficiency penalty.
- **M9** one overall multiplier from 3 good intervals; the six-way fit only when it predicts better.
- **M10** idle estimate at the truck's own running speed.

Calibration rows saved before this change were made with the old features and are left out until their days are modelled
again (they are redone in the background).
