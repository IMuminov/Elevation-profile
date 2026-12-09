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
| Observed trip MPG | 8 over 7,000 mi | | user-reported | historical evidence only, not flat-road |

## Observed RPM (user observations, retained verbatim)
| Speed | Gear | RPM | Status |
|---:|---:|---:|---|
| 60 mph | 11 | 1,400 | used |
| 70 mph | 11 | 1,650 | used |
| 65 mph | 12 | 1,200 | used |
| 70 mph | 12 | 1,300 | used |
| 75 mph | 12 | 1,300 | **outlier flag**: fixed ratio predicts ≈1,389; excluded from fit unless reconfirmed |

Provisional (rounded engineering fits, not measured ratios): **18.525 RPM/mph in 12th, 23.45 RPM/mph in 11th**.
At **517 rev/mi** wheel RPM = mph × 517 / 60 (8.617 per mph), giving effective overall ratios of about **2.15 (12th)**
and about **2.72 (11th)**. Direct-drive 1.00 × axle 2.15, or overdrive 0.78 × axle 2.75, are illustrative only;
no DT12 variant is assigned. Lower gears need a sourced or explicitly approximate set, else a power-limited model.

## Conclusions
- Keep spec priors; label calibration provisional in the UI. No bundled third-party data, so no licence obligations.
- Possible follow-up (manual, not done): read GEM User Guide v3.5.1 for default Crr/efficiency; obtain a DT12 spec
  sheet with per-gear ratios.
