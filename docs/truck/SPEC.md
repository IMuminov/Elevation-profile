# Truck Optimization — complete implementation specification for Sonnet 5.1

## 1. Mission and scope

Extend the existing Elevation Profile navigation application with a separate **Truck Optimization** page. Predict instantaneous fuel consumption, full-route fuel requirements, terrain impact and the financial/time trade-off of different cruising speeds. Keep the engineering sophisticated and the interface minimal, intuitive and immediately understandable. Target landscape iPad use, with responsive portrait and desktop layouts. Preserve existing navigation, map, elevation profile, fullscreen elevation, statistics bar, GPS, themes and routing functionality.

Implement deterministic vehicle physics, route simulation, approximate engine/transmission dynamics, live fuel estimates, remaining-route predictions and speed optimization. No machine learning, automatic self-calibration, weather/wind integration, mandatory J1939 telemetry, paid APIs, vehicle control or unrelated redesign. Calculations must work client-side with cached route data. This is a planning and estimation tool, not a safety system or an ECM fuel meter.

## 2. Execution instructions

Read repository instructions (including CLAUDE.md if present), inspect the relevant architecture and run existing tests/build to establish a baseline. Identify route geometry, elevation processing, gradients, speed/GPS, map matching, navigation state, page routing, persistence and themes. Work on a feature branch; commit logical tested phases. Do not merge automatically. Do not stop after writing another plan: implement the feature.

Keep context and token usage efficient: inspect relevant files and dependencies only, reuse existing utilities/components, avoid repeated repository scans and large file dumps, maintain a short implementation progress document listing completed phases, decisions, files, tests and blockers. Update it before context compaction. Avoid unrelated refactoring and unnecessary dependencies. Document any baseline failures rather than hiding them.

## 3. Vehicle profile and evidence

### User-reported configuration

| Parameter | Value |
|---|---|
| Tractor | 2020 Freightliner Cascadia, new-generation sleeper |
| Engine | Detroit DD15, approximately 15 L (14.8 L nominal) |
| Rated power | 455 hp |
| Maximum rated torque | 1,650 lb-ft |
| Transmission | Detroit DT12 Efficiency, 12-speed automated manual |
| Tire size | 295/75R22.5 |
| Reference gross weight | Approximately 55,000 lb |
| Default planning maximum gross weight | 80,000 lb; not a legal-weight determination |
| Trailer | Standard 53-ft dry van, working assumption from prior app profile |
| Reference cruising speed | 69 mph ground speed |
| Observed fuel economy | 7.75 US MPG over about 4,192 corrected miles |
| Wind/weather | Excluded; standard dry-road reference conditions |

Do not reuse the former Cummins/Eaton drivetrain. Exact axle ratio, DT12 variant, tire make and loaded circumference, trailer aerodynamic equipment, actual engine efficiency map and torque curve remain unknown. The latest corrected MPG comes from a mixed trip with hills, bobtail miles, stops and idling. An earlier report of approximately 8 MPG over 7,000 miles is a separate observation. Use both as historical evidence.

### Observed engine RPM

At **75 mph indicated**, the driver's milepost check gave **71.5 mph ground speed**. For the earlier highway observations, provisionally use a proportional correction: `groundMph = indicatedMph × (71.5 / 75)`. Only the 75 mph reading was checked against mileposts. The other ground speeds below are estimates, rounded to one decimal place.

| Indicated mph | Ground mph | Gear | Reported RPM (approx.) | Use in fit |
|---:|---:|---:|---:|---|
| 60 | 57.2 | 11 | 1,400 | Include |
| 70 | 66.7 | 11 | 1,650 | Include |
| 65 | 62.0 | 12 | 1,200 | Include |
| 70 | 66.7 | 12 | 1,300 | Include |
| 75 | 71.5 | 12 | 1,300 | Exclude pending a repeat RPM reading |

For a fully engaged gear with negligible slip, calculate RPM from **ground speed**. Convert the plan's existing coefficients to RPM per ground mph using the exact factor below. Feed GPS speed and planned ground speed directly into these equations. Apply the speedometer correction once, only to dashboard readings.

```text
12th gear RPM = groundMph × (18.525 × 75 / 71.5)   ≈ groundMph × 19.432
11th gear RPM = groundMph × (23.45  × 75 / 71.5)   ≈ groundMph × 24.598
```

At 71.5 ground mph, the 12th-gear model predicts about 1,389 RPM. The reported 1,300 RPM at that speed duplicates the reading at 66.7 ground mph, so retain it as an observation outside the fit.

| Ground mph | Estimated 12th-gear RPM | Estimated 11th-gear RPM |
|---:|---:|---:|
| 50 | 972 | 1,230 |
| 55 | 1,069 | 1,353 |
| 60 | 1,166 | 1,476 |
| 65 | 1,263 | 1,599 |
| 70 | 1,360 | 1,722 |
| 75 | 1,457 | 1,845 |
| 80 | 1,555 | 1,968 |

With the provisional tire estimate of 517 revolutions/mile, use `wheelRPM = groundMph × 517 / 60`. The corresponding effective engine-to-wheel ratios are approximately **2.26 in 12th** and **2.85 in 11th**, calculated as the corrected RPM-per-mph coefficient × 60 / 517. Use the unrounded coefficients for implementation and test expectations. For lower gears, use a sourced or explicitly approximate ratio set, with a power-limited fallback if ratios are unavailable.

## 4. Research and initial calibration

Investigate accessible public engineering data, preferably Detroit/Daimler manufacturer documents and EPA heavy-duty Greenhouse Gas Emissions Model (GEM) documentation/data. Seek representative DD15 brake-specific fuel consumption (BSFC) maps, torque curves, DT12 gear ratios, shift ranges, drivetrain losses, aerodynamic drag and rolling resistance. Record source URLs, version/year, engine rating and applicability in a local assumptions document. Verify redistribution rights before bundling datasets. Never fabricate a map or label a generic engine map as verified DD15 data. If no applicable map is available, use documented configurable approximations and continue. Do not require network access at runtime for calculations.

### Initial engineering priors (not verified specifications)

| Parameter | Starting value |
|---|---:|
| Crr | 0.0055 |
| Effective CdA | 5.5 m² |
| Air density | 1.225 kg/m³ |
| Drivetrain efficiency | 0.95 |
| Engine thermal efficiency | 0.42 representative powered condition |
| Diesel lower heating value | 135 MJ/US gallon |
| Auxiliary load | 4 kW |
| Idle fuel rate | 0.7 gal/h |
| Tire revolutions/mile | 517 |

Check these values for plausibility and consistency; replace with better-supported values if available. Avoid double-counting accessory or drivetrain losses when using a sourced fuel map. A 35% rolling / 65% aerodynamic reference road-load split is an optional alternative calibration assumption, not an additional constraint to impose on independently chosen Crr and CdA.

### Calibration modes

- **Observed trip MPG (default):** Store the corrected 7.75 MPG over about 4,192 miles as historical evidence. Trip weight varied and its average is unknown. Use independently derived engineering priors for the initial physical model. Compare predictions to the observed MPG only as a broad plausibility check; do not automatically fit unknown route conditions or pretend the observation proves flat MPG. Show that calibration is provisional.
- **Measured flat-road MPG (optional advanced input):** if a genuine steady-state reference becomes available, derive fuel energy rate from speed/MPG, subtract auxiliary demand after engine efficiency conversion, apply drivetrain efficiency and derive reference road load. Split rolling and aerodynamic forces using a documented assumption, solve Crr and CdA, and keep gravity physically correct. Alternatively fit one parameter with others fixed. Reproduce the measured reference within numerical tolerance. Reject impossible parameter combinations.
- **Manual calibration only:** no automated learning or self-calibration. The user cannot currently supply MPG tests at multiple speeds. Do not block implementation on these tests. If historical route/speed/weight/fuel records become available later, a manual offline fit may be considered separately.

One MPG observation cannot independently identify drag, rolling resistance, engine efficiency and auxiliary loads. A trip MPG observation cannot uniquely determine flat-road MPG. Explicitly preserve this uncertainty. The default model need not produce exactly 8 MPG at 70 mph on flat ground. For the optional flat-reference test fixture only, 8 MPG at 70 mph corresponds to 8.75 gal/h.

## 5. Shared data and elevation quality

Use one shared source of truth for active route, elevation, GPS position/speed/timestamps, route progress and vehicle profile. No duplicate GPS watchers, network requests or independent route state. Adapt existing architecture. Keep the map-matched position aligned with route chainage and route version.

The application previously showed implausible interstate grades of 25%, 37% and 72%. Investigate whether already resolved. Identify duplicate/near-duplicate coordinates, short distances, unit mistakes, geometry errors, DEM resolution, terrain-versus-road mismatch, bridges, tunnels and overpasses. Do not blindly clamp gradients or claim filtering fixes terrain-vs-road errors.

- Compute horizontal geographic distance along route geometry; distinguish horizontal from inclined travel distance.
- Remove duplicates, resample at consistent distance intervals, detect discontinuities and isolated spikes, apply distance-based robust filtering and preserve sustained climbs/descents.
- Grade fraction = elevation change / horizontal distance; grade percent = fraction × 100; angle = atan(fraction). Keep units explicit.
- Suggested initial windows: responsive 50–100 m, fuel 100–250 m, sustained 250–500 m. Adjust to source resolution, do not imply interpolation adds accuracy.
- Preserve segment endpoint elevation and overall climbing energy as far as possible; test for filtering bias and distortion of real grades.
- Mark quality as reliable, estimated, low confidence or unavailable; propagate quality into live and route forecasts. For missing spans, either explicitly labeled fallback with coverage information or unavailable result, not fabricated terrain.
- Use bridge/tunnel/road-level data when genuinely available. Keep existing elevation UI functional and verify any changes do not regress it.

## 6. Core physics engine

Build pure, reusable functions independent of React. SI internally (kg, m, m/s, N, W, J, Nm, s); convert centrally to mph, lb, hp, US gallons and MPG. Use g = 9.80665 m/s², 1 mph = 0.44704 m/s, 1 lb = 0.45359237 kg, 1 mechanical hp ≈ 745.7 W. Validate finite inputs, physical parameter ranges, time intervals and unit conversions.

For mass m, speed v, slope angle θ, acceleration a and effective mass m_eff:

```text
F_roll = Crr × m × g × cos(θ)
F_aero = 0.5 × rho × CdA × v²
F_grade = m × g × sin(θ)
F_accel = m_eff × a
F_total = F_roll + F_aero + F_grade + F_accel
P_wheel = F_total × v
P_engine = P_wheel / drivetrainEfficiency + auxiliaryPower  (positive propulsion)
fuelRateGPH = P_engine × 3600 / (engineEfficiency × dieselEnergyJPerGallon)
MPG = speedMPH / fuelRateGPH
```

Use effective mass allowance for rotating components if documented. For a BSFC map in g/kWh, compute fuel mass/hour = BSFC × brake power kW, then convert using a consistent diesel density to US gallons/hour. Interpolate within valid RPM/load domains; do not extrapolate wildly. A simplified load/RPM efficiency surface may be used when sourced maps are unavailable. Model low-load/idle consumption explicitly; constant efficiency is a fallback. Keep accessory treatment consistent.

At 55,000 lb and 70 mph, each 1 percentage point of grade contributes about 102.7 wheel hp (2% about 205.3 hp); independent of rolling/aero calibration. A 0.5-point grade error contributes about 51 hp uncertainty. Do not tune gravitational force to match fuel economy.

### Operating states and numerical safeguards

Normal propulsion, low load, uphill power limited, coasting, possible fuel cutoff, engine/service braking required, stationary/idling, unavailable. Negative wheel power means braking/coasting may be required, not negative fuel. Fuel cutoff depends on engaged drivetrain/engine operating conditions and is not guaranteed by a downhill grade. Use documented idle/coast fallback where uncertain. For zero speed show MPG unavailable and optional estimated idle rate; for potential cutoff show “Coasting” rather than infinity. Never render NaN, Infinity, negative fuel or misleading precision. Distinguish required horsepower from achievable horsepower. No regenerative braking.

## 7. Engine, wheels and transmission

Wheel speed is estimated from GPS ground speed, not measured wheel telemetry. wheelRPM = v × 60 / loaded circumference; equivalent mph × rev/mile / 60. engineRPM = wheelRPM × effectiveGearRatio. Use the observed 11th/12th coefficients and allow advanced configuration of the full drivetrain.

```text
hp = torqueLbFt × RPM / 5252
P_available = min(ratedPower, torqueCurve(RPM) × angularVelocity)
```

Maximum rated torque and maximum rated power are not simultaneously available at every RPM. Use a sourced or explicitly approximate torque curve and configurable RPM range. Apply drivetrain efficiency and auxiliary load to obtain available wheel power. Compute force from torque/gear/rolling radius or power/speed with a low-speed-safe formulation. Never divide by zero at launch.

Gear selection considers speed, required wheel force, RPM, available torque/power, grade, vehicle mass and reserve. Prefer efficient feasible operating range; downshift when needed, upshift when reserve exists. Use hysteresis, minimum dwell time and approximate shift delays. Avoid gear hunting and out-of-range RPM. This does not reproduce proprietary Detroit shift logic. If lower gear ratios/torque map are incomplete, retain useful simplified power-limited behavior with clearly marked reduced fidelity. Do not invent actual gear readings.

Acceleration = (tractive force − road resistance)/effective mass. Carry speed through simulation steps. Limit demand to achievable torque/power; transient measured GPS speed may exceed sustainable speed because the truck is decelerating. Do not label such a measurement impossible. Downhill control uses modeled speed constraints and braking demand; do not imply brake thermal capacity or safe descent is guaranteed.

## 8. Real-time prediction and trip tracking

Use existing GPS speed, timestamps, position, processed local grade, profile and weight. Derive acceleration from filtered speed history using actual elapsed time. Reject stale/inaccurate updates, unrealistic jumps, duplicate timestamps and map-matching discontinuities. Update approximately once per second; do not create a second location subscription. Use modest display smoothing, separate raw calculations from filtered display and fuel integration.

Integrate fuel rate over elapsed time using suitable numerical integration; never integrate arithmetic MPG. Track estimated fuel consumed since tracking started, distance, time and coverage. Handle stationary periods, GPS loss, app background/suspension, reopening, route deviations, recalculation and explicit trip reset. Do not invent fuel during data gaps; disclose incomplete coverage. Preserve accumulated valid estimates on route changes and page switches. Use a persistent trip identity and avoid double counting elapsed intervals. Do not label estimated fuel as measured fuel.

## 9. Full-route simulation

Reuse processed route geometry/elevation and known speed constraints. Resample to approximately 25–100 m depending on source resolution. Use smaller integration steps where needed for numerical stability. Simulate from a documented initial speed; use same initial/end conditions across comparisons. For each step determine grade, speed target/constraints, achievable tractive force, acceleration/deceleration, gear/engine state, time and fuel. Carry speed and gear state to next step. Include anticipatory deceleration for known speed changes where feasible. Do not reset speed to the target at every segment. Handle near-zero speed robustly and avoid nontermination. Model moving time; stops/traffic/rest periods are not predicted unless supplied, and label ETA accordingly.

Known legal road/truck restrictions take precedence over target speed. If speed limit data is unavailable, comparisons are hypothetical targets, not driving recommendations. Do not introduce an independent routing engine or new paid API. Never assume safe downhill speed from physics alone.

```text
segmentFuel = integral(fuelRateGPH × dtHours)
totalFuel = sum(segmentFuel)
tripMPG = totalDistanceMiles / totalFuel
totalDrivingTime = sum(segmentTime)
fuelCost = totalFuel × dieselPrice
```

Never average instantaneous MPG. Keep internal precision until display. Store cumulative distance/time/fuel arrays for efficient lookup and remaining-route estimation. Interpolate within current segment appropriately. For remaining predictions use current map-matched progress; if current speed/gear differs materially from planned state, recompute remaining segment/route as needed with throttling. Updated total = accumulated estimated fuel + remaining predicted fuel only when tracking coverage supports it. Otherwise distinguish route forecast from partial trip tracking. Preserve original forecast separately.

### Terrain impact

Simulate a flat equivalent with same traveled distance, truck profile, target speed, road constraints and comparable initial/end conditions. terrainFuelImpact = actualTerrainFuel − flatEquivalentFuel. Positive means extra fuel, negative means modeled savings. No regenerative recovery. This is a modeled counterfactual, not a measured loss. Cache the flat equivalent.

## 10. Speed optimization — central feature

Compare the same route and truck at target cruising speeds 55, 60, 65, 70, 75 mph initially; allow a 1 mph slider with configurable range. Respect known restrictions; scenarios above unknown limits are hypothetical. Maintain consistent route, weight, initial/end conditions and model parameters. Distinguish target from achieved average speed. Calculate MPG, fuel, cost, modeled moving time, changes relative to normal cruise, and savings per extra hour. No automatic truck control.

```text
fuelSavings = referenceFuel − selectedFuel
moneySavings = fuelSavings × dieselPrice
extraHours = selectedTime − referenceTime
savingsPerExtraHour = moneySavings / extraHours  (only meaningful positive extra time)
modeledCost = fuelCost + drivingTimeHours × optionalHourlyTimeValue
```

Support minimum fuel, balanced (optional monetary value of driving time), and minimum moving time comparisons in expanded detail only. Choose best among feasible modeled scenarios, not a universal optimum. Balanced cost excludes maintenance, depreciation and other business expenses. Guard near-zero time differences. Use language that correctly handles all sign combinations: slower may cost more, faster may save fuel in unusual modeled conditions. Example: $60 saved for 45 additional minutes = $80 per extra hour.

For responsive slider behavior, cache common scenarios and debounce exact computation for intermediate speeds in a worker. If displaying interpolation temporarily, label it as approximate and replace with exact model output. Never show stale results as current. Optional alternative-route comparisons only if the current app already provides alternatives and integration is straightforward; design simulation API to support them later.

## 11. Mandatory minimal UI — supersedes earlier eight-metric designs

Create a separate **Truck Optimization** page/tab. Do not add fuel metrics to the existing elevation dashboard. Page switching preserves active route, navigation/GPS, map matching, settings, cached forecasts and accumulated trip estimates. No unnecessary reloads.

### Main dashboard: exactly six primary metrics

| Metric | Presentation |
|---|---|
| Current predicted MPG | Prominent live number; “Coasting”/unavailable when appropriate |
| Predicted trip MPG | Prominent forecast number |
| Total trip fuel | US gallons |
| Remaining fuel | US gallons |
| Estimated trip fuel cost | USD; unavailable if no price entered |
| Terrain fuel impact | Signed gallons with plain-language meaning |

Use a small contextual operating/quality indicator rather than additional cards. Show an unobtrusive “Estimated” label and contextual low-confidence/missing data messages. Hide horsepower, gallons/hour, RPM, gear, forces, torque, confidence details and numerical internals in optional collapsed diagnostics. No state-by-state fuel stats, redundant rolling averages or multiple dashboards.

### Main interaction: one cruising-speed slider

Show selected target speed prominently, default/reference 70 mph. Immediately below display predicted trip MPG, money saved/extra cost and additional time/time saved. Add one plain-language sentence, e.g. “At 65 mph, you could save $24 in fuel and spend 33 more minutes driving compared with 70 mph.” Example values are illustrative only; use actual computed values in production. Provide savings per extra hour and fuel gallons saved in expandable details. Use safe zero/unavailable states.

Detailed comparison chart/table are **collapsed by default**. Chart metric toggle: MPG, fuel cost, moving time. Table columns: target speed, trip MPG, gallons, cost, time. Highlight reference and selected scenario; show best fuel or balanced scenario only when data supports it. Optional hourly time value and optimization modes belong here, not the main dashboard.

### Ordinary settings: only four

1. Gross vehicle weight (default 55,000 lb).
2. Typical fuel economy (default 7.75 MPG from about 4,192 corrected trip miles).
3. Normal cruising speed (default 70 mph).
4. Diesel price per US gallon (user-entered; no assumed current price).

Persist using existing storage. Validate values, allow reset. Advanced configuration collapsed: flat reference mode, engine power/torque and curves, drag, rolling resistance, efficiencies, density, auxiliary and idle loads, tire circumference/revolutions, effective gear ratios, axle ratio, RPM bounds, shift behavior, speed range, optional time value. Keep assumptions and source notes accessible. Do not require user to understand engineering parameters.

### Design and accessibility

Follow existing visual identity; consumer-app simplicity inspired by Google Maps/Apple, not a fleet spreadsheet. Large numbers, generous whitespace, minimal borders/cards, restrained colors, smooth subtle transitions, fast rendering, consistent light/dark themes, responsive layout, large touch targets (aim ≥44 CSS px), screen-reader labels, keyboard access and reduced-motion support. Use green for favorable outcomes, amber for uncertainty/power limit, red for significant errors/cost, blue for selection; never rely on color alone. Avoid constant animations. Main view understandable at a glance; detailed interaction and settings intended while parked. Show sensible empty states when no route or GPS exists.

## 12. Architecture and performance

Adapt to repository conventions, suggested feature structure:

```text
src/features/truck-optimization/
  components/  TruckOptimizationPage, LiveFuelStats, TripFuelSummary,
               SpeedSlider, SpeedComparison, TruckSettings, DiagnosticsPanel
  physics/     units, roadResistance, calibration, fuelModel,
               engineModel, transmissionModel, vehicleDynamics
  simulation/  routeSimulator, speedOptimizer, terrainComparison, tripAggregator
  hooks/       useLiveFuelPrediction, useRouteSimulation, useSpeedOptimization
  state/       truckProfile, tripTracking, simulationCache
  workers/     routeSimulationWorker
  tests/
```

Use typed interfaces where supported; one shared physics model for live and simulation. No duplicate formulas. Keep pure calculations, simulation orchestration, state and UI separate. Reuse chart libraries if already installed. Use Web Worker for heavy route/scenario computation when profiling warrants; support cancellation/versioned requests and prevent stale results overwriting newer ones. Avoid main-thread freezes.

Cache by route identity, elevation version, physics model version, vehicle profile, speed scenario, initial state and relevant simulation settings. Recompute when physics inputs change, not on each GPS tick. Changing diesel price or time value only recalculates financial rankings from cached physical outputs. Live updates approximately 1 Hz. Memoize stable data, minimize renders, bound cache memory. Target live computation under 10 ms and long-route simulations within a few seconds if feasible; these are goals, not verified benchmarks. Profile on available hardware and disclose if iPad testing is unavailable.

## 13. Automated tests and validation

Use existing test framework; add focused numerical, integration and UI regression tests. Do not weaken tests to pass. Include:

- Unit conversions, grade sign/fraction/angle, zero speed, invalid input, nonnegative fuel, no NaN/Infinity in UI.
- Keep the default historical 7.75 MPG in historical mode. Optional measured-flat fixture exactly reproduces 8 MPG/8.75 gal/h at 70 mph and 55,000 lb.
- Gravity at 55,000 lb and 70 mph: approximately 102.7 additional wheel hp at +1%, 205.3 at +2%; use exact trig with reasonable tolerance.
- Increasing positive grade raises force; negative grade reduces it; heavier mass increases rolling and climbing force; aero force ∝ v² and power ∝ v³.
- Fuel cutoff conditional; idle/stationary behavior; power/torque ceilings and drivetrain losses; transient deceleration handled; no regenerative braking.
- Wheel/engine RPM: 62.0/66.7 ground mph in 12th and 57.2/66.7 ground mph in 11th reproduce reported values within rounding tolerance; flag the 75 indicated mph (71.5 ground mph) outlier; gear bounds, shifts, hysteresis, missing-ratio fallback.
- Synthetic elevation spike/duplicate/short distance; real sustained grade preserved; missing or road-vs-terrain uncertain section surfaced; elevation energy consistency.
- Flat 500-mile test with explicit flat calibration, steady 70 mph and no stops/acceleration: 62.5 gal, 8 MPG, approximately 7 h 9 min. This is a test fixture, not a claimed DD15 measurement.
- 100 miles at 4 MPG + 100 miles at 12 MPG = 33.333 gal and 6 MPG, not 8 MPG.
- Sustained climb, downhill, mixed terrain, reduced sustainable speed, continuous state, route termination, step-size convergence (choose/document tolerance, e.g. 1% fuel/time on clean synthetic cases and investigate failures).
- Flat counterfactual consistency; equal elevation endpoints do not imply zero terrain fuel impact.
- Trip tracking with irregular timestamps, GPS gaps, reroute, background/resume, reset and no double-counting.
- Speed comparisons share route/profile; only target changes; legal constraints where known; hypothetical labels otherwise; zero/negative time difference handling; correct sign of savings; price/time changes do not rerun physics.
- 2,000–3,000-mile performance test with multiple scenarios, memory bounds, cancellation, stale worker results, fast page switching.
- UI: exactly six primary metrics; slider and plain-language summary; expanded details/diagnostics; four ordinary settings; persistence; empty/missing/uncertain states; light/dark, portrait/landscape, accessibility.
- Existing app regressions: navigation, GPS, routes, map, elevation, fullscreen elevation, bottom statistics, theme, responsiveness. Production build must pass or preexisting failures must be explicitly documented.

## 14. Implementation phases and gates

1. **Repository baseline and research:** inspect relevant architecture, test/build, branch, sources/assumptions and progress document. Gate: integration interfaces identified.
2. **Elevation quality:** audit/fix gradient pipeline, confidence propagation, synthetic tests. Gate: no isolated spikes masquerade as sustained grades; existing elevation functionality preserved.
3. **Physics and calibration:** units, profile, road resistance, fuel model, optional flat reference, historical reference handling. Gate: physics tests pass.
4. **Advanced drivetrain:** measured effective ratios, torque/power limits, gear selection/fallback, acceleration/braking. Gate: RPM and sustainable-speed tests pass.
5. **Live prediction and tracking:** reuse GPS, integrate fuel, handle gaps and route changes. Gate: tracking tests pass.
6. **Route simulation:** continuous speed dynamics, aggregation, terrain comparison, remaining forecast. Gate: synthetic and convergence tests pass.
7. **Speed optimization:** scenario cache/worker, cost and time trade-offs, exact slider calculation. Gate: consistent scenario results and financial tests.
8. **Dedicated minimal UI:** six metrics, one slider, four settings, collapsed details, accessibility and themes. Gate: shared state and UI regression tests pass.
9. **Integration/performance/delivery:** long-route profiling, production build, full regression, documentation and feature-branch commits.

Do not implement automatic self-calibration. Do not sacrifice engineering accuracy for visual simplicity. Do not stop at mock data: production dashboard must use the implemented physics engine.

## 15. Acceptance criteria and final report

Deliver a working separate optimization page with six primary metrics, intuitive speed slider, four ordinary settings, shared navigation state, real-time estimated MPG, route/remaining fuel, terrain comparison, engine and transmission-aware dynamics, at least five speed scenarios, optional financial/time balancing and collapsed technical details. No paid runtime dependency. Preserve existing features. Document all approximations and data limitations. No unverified accuracy guarantees: a controlled-condition trip error below 5% is an aspirational target only; actual accuracy requires independent real-world validation. Instantaneous estimates are especially sensitive to grade, speed and acceleration errors. Wind, traffic, actual engine state and weather remain unmodeled unless explicitly supplied in future work.

Report files changed, architecture, sources, calibration choices, drivetrain assumptions, gradient fixes, model equations, test/build results, performance measurements, known blockers, and branch/commit IDs. Generate real calculated examples using the implemented engine at 55/60/65/70/75 mph and grades −2%, −1%, 0%, +1%, +2%, +4%, +6%; show power-limited states rather than impossible steady-speed MPG. Include a representative route simulation and speed comparison using actual implemented outputs, distinguishing synthetic from real route data. Report incomplete work and preexisting failures honestly. Do not claim iPad testing, real-world validation, source verification or successful tests that did not happen. Leave final merge to repository owner.

Begin implementation now, following the phases above.
