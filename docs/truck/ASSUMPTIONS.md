# Truck — assumptions and sources (T01, researched 2026-12-09)

Research budget: 5 web requests. **Nothing usable for a DD15 BSFC map, torque curve data or DT12 per-gear ratios was
found in accessible text.** No dataset is bundled. The spec's priors are kept; none is verified vehicle data.

## Findings
| Topic | Result | Source |
|---|---|---|
| DD15 BSFC map | Not public in anything found. Do not invent one; use a documented generic efficiency model. | search results (Detroit spec sheets list ratings only) |
| DD15 455 hp / 1650 lb-ft | Ratings listed (e.g. 455 hp @ 1625 rpm, 1650 lb-ft @ 975 rpm in one sheet; 1800/1100 rpm in another, so rating speeds are inconsistent between sheets). Curve described only qualitatively ("flat 1000–1600 rpm"). Plots exist as images, not data. | https://xr793.com/wp-content/uploads/2022/09/2020-Freightliner-Detroit-DD15-Engine.pdf ; https://www.demanddetroit.com/engines/dd15 |
| DT12 ratios | Only overall ranges seen: 14.56–0.78 (OD) / 18.80–1.00 (DD) on Detroit's page (HE model, not necessarily the user's variant). Per-gear table not extracted (PDF unreadable as text). Variant unknown. | https://demanddetroit.com/transmission/dt12-on-highway ; https://dtnacontent-dtna.prd.freightliner.com/content/dam/enterprise/documents/DETROIT-DT12-ON-HIGHWAY-TECHNICAL-SPECS.pdf |
| EPA GEM CdA (Phase 2) | High-roof sleeper bins I–VII: 7.15, 6.55, 5.95, 5.40, 4.90, 4.40, 3.90 m² (MY2027+: GEM subtracts 0.3 m² internally). Prior 5.5 m² ≈ Bin IV, plausible. | https://www.law.cornell.edu/cfr/text/40/1037.520 (40 CFR 1037.520 Table 5; US federal regulation, public domain) |
| EPA GEM Crr / drivetrain eff. | §1037.520 gives no defaults (tire TRRL measured per ISO 28580; axle/transmission efficiency from maps §1037.560/565). Default numbers live in the GEM User Guide / Phase 2 RIA, not retrieved. | same; https://www.nhtsa.gov/sites/nhtsa.gov/files/phase-2-hd-fuel-efficiency-ghg-final-ria.pdf (not read) |

## Parameters
| Parameter | Value | Unit | Source | Applicability / licence |
|---|---:|---|---|---|
| Crr | 0.0055 | – | engineering prior (unverified) | typical low-RR steer/drive tyres on dry asphalt; EPA gives none |
| CdA | 5.5 | m² | prior; consistent with EPA GEM high-roof sleeper bin IV (5.40) | 53-ft dry van, aero level unknown |
| Air density | 1.225 | kg/m³ | ISA sea level | no altitude/temperature correction |
| Drivetrain efficiency | 0.95 | – | engineering prior (unverified) | not an EPA default; do not double-count with a fuel map |
| Engine thermal efficiency | 0.42 | – | engineering prior (unverified) | representative powered condition; real BSFC varies with load/rpm |
| Diesel LHV | 135 | MJ/US gal | engineering prior (typical ~128–137) | |
| Auxiliary load | 4 | kW | engineering prior (unverified) | |
| Idle fuel rate | 0.7 | gal/h | engineering prior (unverified) | |
| Tire revolutions/mile | 517 | rev/mi | spec §3 estimate | configurable; not tyre-model verified |
| Reference mass | 55,000 | lb | user-reported | |
| Planning max mass | 80,000 | lb | user-reported | not a legal-weight determination |
| Rated power / torque | 455 hp / 1,650 lb-ft | | user-reported, consistent with Detroit ratings | curve shape unknown |
| Recent trip MPG | 7.75 over about 4,192 ground mi | | corrected from 8.1 MPG over 4,382.3 dash mi | mixed trip including idle and bobtail |
| Earlier trip MPG | About 8 over 7,000 mi | | user-reported | separate historical observation |
| Normal cruise default | 69 | mph ground speed | roughly equal use of indicated 70 and 75 | editable |

## Dash distance and fuel economy

At 33.0 milepost miles the dash showed 34.5 miles, a 4.55% overcount. Convert this truck's dash
trip miles and dash MPG using the factor 33 / 34.5. The implied fuel stays about 541 gallons
(4,382.3 / 8.1), subject to rounding and dash fuel accuracy. GPS speeds and route distances are
ground measurements and flow straight into the model. The 55,000 lb planning default represents
a reference configuration. The average weight for the observed trip is unknown.

The live fuel calculation already uses GPS-derived acceleration. The forecast models acceleration and grade
as part of route demand. Braking dissipates excess energy, and scheduled parking or overnight idling
needs separate trip information. There is no fixed driving-style adjustment to the historical MPG.

## Observed RPM

The driver's milepost check measured 71.5 mph at 75 mph indicated. The provisional proportional correction
uses 71.5 / 75 to estimate ground speed for the other dashboard readings. See [Observed engine RPM](SPEC.md#observed-engine-rpm)
for the raw readings and the excluded 12th-gear observation. The corrected coefficients are about
19.432 RPM per ground mph in 12th and 24.598 in 11th. With the provisional estimate of 517 tire rev/mi,
the effective ratios are about 2.26 and 2.85, respectively. GPS and planned ground speeds feed the model directly.

## Conclusions
- Keep spec priors; label calibration provisional in the UI. No bundled third-party data, so no licence obligations.
- Possible follow-up (manual, not done): read GEM User Guide v3.5.1 for default Crr/efficiency; obtain a DT12 spec
  sheet with per-gear ratios.
