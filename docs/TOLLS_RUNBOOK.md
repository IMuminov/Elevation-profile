# Tolls runbook: the work queue

This file is the **single source of truth** for which toll part comes next, which model may do it, and where the last
session stopped. The plan itself (what each part means) is `docs/TOLLS_NATIONWIDE_PLAN.md`.

The owner starts every session with one of two short prompts:

- **Lead** (stronger model):
  `Continue the tolls work as lead: follow docs/TOLLS_RUNBOOK.md. When done, merge your branch into main and push.`
- **Worker** (cheaper model):
  `Continue the tolls work as worker: follow docs/TOLLS_RUNBOOK.md. When done, merge your branch into main and push.`

---

## Procedure for the agent (follow exactly)

1. **Sync.** `git fetch origin main` and start from the latest `main` (merge it into your branch), so you see the
   newest status.
2. **Find your part.** In the queue below, take the **first row whose status is not ☑**.
   - If it is **◐ (in progress)**, read its handoff notes at the bottom of this file and continue from there. Do not
     redo finished steps.
   - If it is **⏸ (blocked)**, skip it only if its notes say later parts may go ahead. Otherwise stop and tell the
     owner what unblocks it.
3. **Check the model.**
   - **Worker** sessions may only do rows marked `Worker`. If the next part is marked `Lead`, do **nothing**. Reply:
     "Next part is `<id>`: it needs the lead model. Start a lead session." Then stop.
   - **Lead** sessions may do any row.
4. **Claim it.** Set the row's status to ◐ and commit `Tolls <id>: start`. Push, then merge into main, so a parallel
   session can't take the same part.
5. **Read only what the part needs.** Always read `CLAUDE.md`, `docs/TOLLS.md`, and plan §1, §5 and §6. Then add:
   - for a tier part: plan §3 (your part's row only), plan "Tier parts: the same steps each time", your rows in
     `docs/tolls-tiers.json`, and `scripts/tolls/ops/ohio.mjs` as a template;
   - for Part 0, Part 1, PROHIB or QA: that part's section in the plan;
   - your part's **extra instructions** below.
6. **Do the part.** Follow the plan. If the session is getting long, stop at a clean point:
   - commit the work;
   - keep the status ◐;
   - write handoff notes at the bottom of this file (what's done, what's next, any file or URL half-done);
   - merge and push.
7. **Finish.**
   - `npm run check` passes.
   - Set the row to ☑ (or ⏸ with a reason).
   - Fill in the row's "Result" cell (e.g. `9 verified, 2 prohibited, 1 deferred`).
   - Delete your handoff notes, or leave a short "done" line.
   - Commit `Tolls Part <id>: <title>`.
   - Merge into `main` and push. If `main` moved, merge it first. Never force-push.
8. **Report to the owner** in a few lines:
   - what was verified, prohibited and deferred;
   - anything the owner must do by hand (e.g. download a blocked file);
   - **the next part, and whether it needs a Lead or a Worker session.**

### Trucks only (owner's rule, 2026-12-16)
The app prices tolls for **trucks only**. Do not add toll counting for cars or other non-trucks (car-only facilities,
passenger-car discounts, HOV / carpool pricing, motorcycle rates): drivers of small cars use Google Maps for that. A rate
table's 2-axle column may stay where an adapter already reads it (2-axle trucks pay it), but no part spends work on it.

### Estimates (owner's rule, 2026-12-14)
Show a number rather than "Rate unavailable" whenever official material lets you derive one within about 5–10%
(plan §1.1): mark it with the version's `estimated` / `estimatedCols` and an `estimateNote`, and log the method in
`docs/DECISIONS.md`. Never $0, never a number with no official basis.

### When a worker must stop and hand to lead
Stop, set the row to ⏸, write a handoff note starting with `NEEDS LEAD:`, and report, if the part needs any of:
- a change to `src/tolls/match.ts`, `rank.ts`, `economics.ts` or `types.ts`;
- a change to the adapter framework (`scripts/tolls/build.mjs`, `classes.mjs`, `osm.mjs`);
- a decision the plan does not cover.

The next lead session picks up ⏸ rows marked `NEEDS LEAD` before anything else.

---

## Queue

| # | Part | Title | Model | Status | Result |
|---|---|---|---|---|---|
| 1 | 0 | New Jersey 2027 rates (**before 2027-01-01**) | Worker | ⏸ | Blocked: NJTA has not published the 2027 class schedules yet |
| 2 | 1 | Framework: adapters, statuses, inventory, CI refresh | **Lead** | ☑ | 4 adapters (OH, PA, NJ, PANYNJ), output unchanged; 8 inventory additions; workflows not yet dispatched |
| 3 | T1-A | NY Thruway and NY bridges | Worker | ☑ | 15 rows verified: Thruway (11 rows) + 5 NYSBA bridges (160, 170–173); 2027 NY E-ZPass shoulder columns still unpriced (see notes) |
| 4 | T1-B | Indiana Toll Road, Illinois Tollway, Chicago Skyway | Worker | ☑ | 6 rows verified (Illinois 72–74, 76, 77; Skyway 75); Indiana 78 deferred to T1-B2 (site blocks scripts); Illinois: 80+ plazas, 4 not placed, 2 unpriced (see DECISIONS) |
| 4b | T1-B2 | Indiana Toll Road parser (needs the owner's download first) | Worker | ☑ | 1 verified (FHWA 78), full length only (IL line ↔ OH line, 2027 rates); partial trips unpriced → T1-B3 (see DECISIONS) |
| 4c | T1-B3 | Indiana Toll Road partial trips (exit 21 → Ohio and other pairs) | Worker | ☑ | Estimated by miles from the published segment totals (owner accepts ~5–10%); exact pairs can replace them if the owner reads the calculator |
| 5 | T1-D | NYC crossings, Garden State Parkway, Atlantic City Expressway, NYC congestion pricing | Worker | ☑ | Port Authority done: 5 verified (GWB upper, Goethals, Bayonne, Outerbridge, Lincoln), Holland trucks-prohibited; MTA (8 rows), GSP, NJ 495, ACE and congestion pricing deferred to T1-D2/T1-D3 (see DECISIONS) |
| 5b | T1-D2 | MTA bridges and tunnels (FHWA 161–166, 176, 177): find the official charged direction of each crossing, then price them | Worker | ☑ | 7 verified (162–166, 176, 177: both directions, NYCSC E-ZPass vs Tolls by Mail); RFK/Triborough 161 deferred to T1-D4 (see DECISIONS) |
| 5d | T1-D4 | RFK / Triborough Bridge (FHWA 161): find the official toll plaza layout (which movements between the Bronx, Manhattan and Queens spans are charged, and where), then price it | Worker | ☑ | 1 verified: one point per span toward Randalls Island (one charge per trip) |
| 5c | T1-D3 | Garden State Parkway, NJ 495, Atlantic City Expressway | **Lead** | ☑ | 3 verified: GSP 154 (south of 105; north `trucks-prohibited`), NJ 495 153 (Turnpike ticket), ACE 155 (trip-based ticket from SJTA's calculator); congestion pricing split to T1-D5 |
| 5e | T1-D5 | NYC congestion relief zone (X-1): area-charge rule in the matcher, then price it | **Lead** | ☑ | 1 verified (X-1): facility kind `zone` (MTA geofence, each entry, tunnel crossing credits); phases 2–3 as estimates until their day is announced |
| 6 | T1-C | New England (Mass Pike, Boston crossings, Maine, NH, Newport) | Worker | ☑ | 5 verified (Maine 90, Ted Williams 100, Sumner/Callahan 101, Tobin 102, Newport Pell 218); Mass Pike 103 and NH 117/118/120 deferred to T1-C2 (sites refuse scripts) |
| 6b | T1-C2 | Mass Pike gantry rates and NH turnpikes (needs the owner's downloads first) | Worker | ☑ | 4 verified from owner-saved files (Mass Pike 103, 5 axles only; NH 117, 118, 120 at the 2020 schedule); NH 2027 rates unavailable until the schedule is saved |
| 7 | T1-E | Delaware River bridges, Delaware Memorial Bridge | Worker | ☑ | 15 verified (DRJTBC 8 incl. Scudder Falls X-9, DRPA 4, BCBC 2, Delaware Memorial 27 with its 2027-02-01 phase II), 0 prohibited (no T1-E bridge bans 80,000 lb), 0 deferred |
| 8 | T1-F | Delaware, Maryland, Chesapeake Bay Bridge-Tunnel | Worker | ☑ | 7 verified (MDTA 91, 93–96; DelDOT I-95 28; CBBT 274), 1 prohibited (Baltimore Harbor Tunnel 92), Key Bridge 97 deferred (collapsed); SR 1, ETL, ICC and US 301 split to T1-F2 |
| 8b | T1-F2 | Delaware SR 1 (29) and US 301 (X-10) entry × exit grids; MDTA I-95 Express Toll Lanes (98) and ICC / MD 200 (99) | Worker | ☑ | 4 verified: SR 1 (29) and US 301 (X-10) from DelDOT's entry × exit pages, I-95 ETL (98) from MDTA's tables as two directional ticket facilities; ICC (99) split to T1-F3 |
| 8c | T1-F3 | MDTA ICC / MD 200 (FHWA 99): per-mile gantry tolls as estimates | Worker | ☑ | 1 estimated (ICC 99): per-mile rates × OSM road miles, 10 interchanges, 2-axle example fixtures exact; 5 axles = 6 × the 2-axle rate (2015 notice) |
| 9 | T1-G | Kansas, Oklahoma, WV Turnpike | Worker | ☑ | 15 verified: WV Turnpike 288; Kansas 83 (cash only, 2022 chart); Oklahoma 197–206 + X-11–X-13 from OTA's calculator; PA secondary roads split to T1-G2 (see DECISIONS) |
| 9b | T1-G2 | PA Turnpike secondary roads: Beaver Valley 376, Southern Beltway 576 (with the Findlay Connector), Amos K. Hutchinson Bypass 66, Mon/Fayette 43 (FHWA 214–217, 311): per-gantry charge points in the existing PA adapter | Worker | ☑ | 6 verified (FHWA 214–217, 311 + X-14): four ticket facilities, entry × exit tolls summed from the printed gantry tolls (2026 maps, 2027 tables) |
| 10 | T1-H | Florida's Turnpike | Worker | ☑ | 9 verified (46, 49, 50, 54, 56, 57, 61, 63, 64): gantries as charge points from FTE's region PDFs, each road with its own effective date; Beachline East 47 moved to T2-C (CFX shares its tolls), I-4 Connector 339 split to T1-H2 (see DECISIONS) |
| 10b | T1-H2 | I-4 Connector (FHWA 339): find which lanes or ramps at its one plaza carry the S, Z and T movements, then price each movement | Worker | ☑ | 1 verified (FHWA 339): S, Z and T movements as lane-group points (8 OSM gantries, 7–9 m radius) from FTE's map definitions; no recorded route yet (see DECISIONS) |
| 11 | PROHIB | Express lanes: confirm truck bans | Worker | ☑ | 20 prohibited (16 FHWA + X-5, X-7, X-15, X-16; Henry Hudson 175 as a facility, the express lanes as inventory statuses); 5 allowed and moved: I-66 outside the Beltway X-6 → T2-E, Colorado 24, 337, X-8 and Minnesota 113 → T2-F (see DECISIONS) |
| 12 | QA | Nationwide corridor check | **Lead** | ☑ | 7 Tier 1 corridors, every priced charge = the official figure ($0 difference); fixed the Indiana Toll Road cut at exit 144 (≈ $88 silently missing) and free roads past turnpike plazas shown as unidentified; Secaucus → GWB (NJ Eastern Spur 18E position) and earlier parts' calculator checks carried to QA-2 |
| 13 | T2-A | Dallas–Fort Worth | Worker | ☑ | 8 verified (NTTA: 247, 254, 262, 321, 222, 223, 305 + 360 Tollway X-17), 4 deferred (TEXpress 307, 308, 323, 329: trucks allowed, dynamic with no published maximum); Loop 49 split to T2-A2 |
| 13b | T2-A2 | Loop 49 / Toll 49, Tyler (FHWA 261; needs the owner's download first) | Worker | ☑ | 1 verified (FHWA 261): nine gantry rows from the owner's 2025 and 2027 rate cards (images, transcribed), 2025 in force until 2027-01-01 |
| 14 | T2-B | Houston, Austin, other Texas | Worker | ☑ | 8 verified (TxDOT Central Texas Turnpike 258, 259, 260 seg. 1–4, 263; FBCTRA Grand Parkway D 324 + Fort Bend Parkway X-18 + Westpark X-19; SH 550 330); Cesar Chavez 328 out of scope (tolls removed); HCTRA, CTRMA, SH 130 seg. 5–6 (X-20), Camino Colombia split to T2-B2; Houston TxDOT roads to T2-B3 |
| 14b | T2-B2 | HCTRA (224, 246, 248, 252, 253, 257), CTRMA (256, 331), SH 130 segments 5–6 (X-20), Camino Colombia (255) (needs the owner's downloads first) | Worker | ☑ | CTRMA verified from its live 2026 rates page (256, 331 + additions X-27 71 Toll Lane, X-28 45SW, X-29 183 Toll); HCTRA (owner file is the 2015 schedule, out of date), SH 130 5–6 and SH 255 split to T2-B4 |
| 14c | T2-B4 | HCTRA (224, 246, 248, 252, 253, 257): Sam Houston Tollway, Hardy, Westpark, Fort Bend Extension, Tomball, Katy Managed Lanes (owner's screen captures of hctra.org/TollRates, 2026-12-16) | Worker | ☑ | 6 verified from HCTRA's system map service (224, 248, 252, 253, 257 + Tomball X-31; 122 locations, 5 without an OSM gantry); Katy 246 pending (no rates in the service). See DECISIONS "Tolls T2-B4" |
| 14e | T2-B5 | SH 130 segments 5–6 (X-20) and Camino Colombia (255), from the owner summary (`docs/tolls-owner-files/T2-B4 …`) | Worker | ☑ | 1 verified (SH 130 seg. 5–6 X-20, Class D from the owner's transcription; 3 operator trips reproduced on recorded routes), Camino Colombia 255 out of scope (tolls ended 2017) |
| 14c | T2-B3 | TxDOT Houston: SH 99 Grand Parkway segments E–I (X-21), SH 249 (X-22) | Worker | ☑ | 2 verified (SH 99 X-21: 47 rows incl. segment D's Colonial Pkwy ramps, every main-lane plaza placed, 9 ramp rows not on the map; SH 249 X-22: 4 rows); segment D north of Fry Rd confirmed free |
| 15 | T2-C | Florida expressways and bridges (now also Beachline East, FHWA 47, from T1-H) | Worker | ☑ | 23 verified: FDOT in FTE's tables (30, 33, 43, 44, 59, Wekiva X-23), CFX (47, 48, 53, 58, 60, 301, 303, X-24–X-26), GMX (45, 51, 55, 62, 315), THEA Selmon 52 (3+ axles estimated), Card Sound 31; Mid-Bay 32 and Lee County 40–42 split to T2-C2 (sites refuse scripts) |
| 15b | T2-C2 | Mid-Bay Bridge (32), Lee County bridges (40 Sanibel, 41 Cape Coral, 42 Midpoint) (needs the owner's downloads first) | Worker | ☑ | 4 verified from the owner's transcriptions (Mid-Bay bridge plaza + Spence Parkway 32; Lee County Sanibel 40, Cape Coral 41, Midpoint 42): 5 axles $16 + $8; $15 / $8 / $8, one direction each; Spence and the three Lee bridges reproduced on recorded routes, the Mid-Bay plaza only on an OSM-built path (the router never crosses the bridge) |
| 16 | T2-D | California | Worker | ☑ | 8 verified (BATA 8–14, Golden Gate 15), 1 prohibited (91 Express Lanes 18); Orange County toll roads 19–21 and SR 125 (23) split to T2-D2 (sites refuse scripts) |
| 16b | T2-D2 | Orange County toll roads (TCA: SR 73, 133, 241, 261; FHWA 19–21) and SR 125 South Bay Expressway (23) (needs the owner's downloads first) | Worker | ☑ | 3 verified (TCA Eastern 19, Foothill 20, San Joaquin Hills 21) from the owner-saved FY 2027 rate card (time of day by direction, FasTrak / Non-Account, 2, 3–4, 5+ axles); SR 125 (23) split to T2-D3 |
| 16c | T2-D3 | SR 125 South Bay Expressway (23) (needs the owner's download first) | Worker | ☑ | 1 verified (SR 125 23): full length SR 905 ↔ SR 54 only, 5 axles $8.25 FasTrak / $10.50 cash (2-axle calculator × 3); partial trips, 6–7 axles unpriced; plate = cash + $2 (estimate) |
| 17 | T2-E | Virginia, Carolinas (now also I-66 Express outside the Beltway, X-6, from PROHIB: semi-trucks allowed, toll class 10, dynamic) | Worker | ☑ | 11 verified (Pocahontas 282, Chesapeake 281, Southern Connector 219, RMTA Downtown 277 + Powhite X-30, Powhite Ext. 276, Dulles Toll Road 279, Dulles Greenway 280, Triangle 193); Boulevard Bridge 272 trucks-prohibited; Cross Island 221 and Coleman 275 out of scope (tolls ended); I-66 X-6 pending (dynamic, no published min–max); ERT X-2 split to T2-E2 |
| 17b | T2-E2 | Elizabeth River Tunnels (X-2) (needs the owner's download first) | Worker | ☑ | 1 verified (X-2): heavy vehicles 2026 and 2027, peak / off-peak by time of entry, E-ZPass and Pay by Plate; holidays not modelled; tested on OSM-built paths (the router never uses the tunnels) |
| 18 | T2-F | Colorado, Louisiana, Michigan, Washington, Utah, Alabama, Oregon–Washington bridges, RiverLink (now also, from PROHIB: Colorado express lanes 24, US 36 337, C-470 / I-25 South X-8, and Minnesota E-ZPass lanes 113) | Worker | ☑ | 8 verified (WSDOT Tacoma Narrows 285, SR 520 316, SR 99 tunnel X-4; Bridge of the Gods 207; Mackinac 104; RiverLink X-3; Causeway 87; LA 1 317), Hood River 284 trucks-prohibited; Colorado → T2-F2, Alabama + Utah → T2-F3, Minnesota → T2-F4 |
| 18b | T2-F2 | Colorado: E-470 (26), Northwest Parkway (25), express lanes (24, US 36 337, C-470 / I-25 X-8: dynamic + $25 surcharge for 4+ axles) | Worker | ☑ | E-470 26 verified (plazas A–E, 30 of 40 tolled ramps, 3+ axle 9 a.m.–12 p.m. discount); Northwest Parkway → T2-F5, express lanes → T2-F6 |
| 18c | T2-F3 | Alabama toll roads (1–4: American Roads) and Adams Avenue Parkway (268, Utah) (needs the owner's downloads first) | Worker | ☑ | 4 verified (Montgomery Expressway 1, Tuscaloosa By-Pass 2, Emerald Mountain 3, Adams Avenue Parkway 268) from the operators' live pages (commercial table; Adams: base + $1 per added axle); Foley Beach Express 4 out of scope (tolls ended May 2024); no recorded route tests (see DECISIONS) |
| 18d | T2-F4 | Minnesota E-ZPass lanes (113): how to show "free off-peak, no tag for large trucks at peak" | **Lead** | ☑ | 113 → new coverage status `no-truck-toll` (MnDOT rule quoted; no facility, no charge points); 3 recorded Twin Cities truck routes: no toll stretch |
| 18e | T2-F5 | Northwest Parkway (25, Colorado) (needs the owner's download first) | Worker | ☑ | 1 verified (FHWA 25): mainline both directions + Dillon Road / US 287 and Sheridan ramps, 6 am–9 pm and 9 pm–6 am, from nwpky.com (live page); plate = tag + $1.35 processing fee; 5 axles $30.00 / $14.00 mainline, $15.15 / $7.65 ramps |
| 18f | T2-F6 | Colorado express lanes (24, US 36 337, C-470 / I-25 X-8): CDOT toll-rate schedules by segment and time, plus the $25 surcharge for 4+ axles; I-70 Mountain Express Lanes ban more than 2 axles | Worker | ☑ | 0 verified, 1 prohibited (I-70 Mountain Express Lanes, new X-32), 4 deferred (24, 337, X-8, new Central 70 X-33: trucks allowed for the toll + $25 per zone and every schedule published, but optional HOV-designated lanes the router never uses; rates recorded in `deferred`); 10 recorded routes, no toll stretch |
| 19 | QA-2 | Repeat the corridor check with Tier 2 corridors (Dallas → Houston, Austin → San Antonio, Miami → Orlando, Bay Area, Norfolk → Richmond); also the open items QA left (see its handoff note) | **Lead** | ☑ | 9 recorded routes (5 corridors + SH 130 via, Plano → Port Houston, Mid-Bay, VA 337), every priced charge = the official figure ($0 difference); South Norfolk Jordan Bridge added and priced (X-34: VA 337 was "No charge at Midtown Tunnel"); High Rise Bridge HOT-lane flag explained ("Rate unavailable", truth $0); Tier 1 calculator checks carried to QA-3 |
| 20 | QA-3 | Open checks: the Tier 1 calculator / route items QA and QA-2 could not reach (NJ Eastern Spur 18E, Maine south of Wells, I-95 ETL, ICC, Southern Beltway, Florida system-interchange ramps and Belvedere, I-4 Connector, BCBC date), and whether to add a lane-level rule for tolled lanes trucks may not use (I-64 High Rise Bridge, Colorado express lanes) | **Lead** | ☑ | Lane rule added (kind `lane`, by hand; X-35 Hampton Roads Express Lanes: Norfolk → Richmond now "No tolls"); stops on a toll road now keep one ticket (`joinRuns`); ICC 3 → 19 $16.06 checked; I-4 Connector Z movement checked; NJ 18E moved to the spur's end, 17 → 18E ≈ $8.13; Colorado needs no lane rule; still open: Maine south of Wells and I-95 ETL (router avoids them), Southern Beltway and Florida ramps (calculators), Belvedere position |

Legend: ☐ not started · ◐ in progress · ⏸ blocked (see notes) · ☑ done.

### Why these models
- **Lead (stronger model):** Part 1 restructures the build and the app's toll types, and must keep existing output
  byte-identical. QA and QA-2 debug mismatches across the matcher, tariffs and router. Both need careful reasoning over
  many files.
- **Worker (cheaper model):** every other part follows the same five steps for a few operators: research official
  sources, write one parser, copy official fixtures, check one route, update the docs. Anything outside that goes to
  the lead (see above).

---

## Extra instructions per part

- **0**:
  - Add the NJTA 2027 class schedules as a version from `2027-01-01T00:00:00-05:00` and close the 2026 version.
  - Add class 5 fixtures (peak, NJ off-peak, cash) copied from the official 2027 schedule or calculator.
  - Update the NJ line in "Known limitations" in `docs/TOLLS.md`.
  - Part 1 is done: add the version to `SRC.versions` in `scripts/tolls/ops/new-jersey.mjs` (and its fixtures there).
- **1**:
  - Do all 11 items in the plan.
  - Ohio, Pennsylvania and New Jersey output must stay byte-identical after the move to `scripts/tolls/ops/` (compare
    the generated JSON before and after).
  - Write the unit tests for statuses, class mapping, payment-column selection and dynamic-range ranking.
  - Leave notes for workers in the handoff section: adapter API, file names, how to run one operator.
- **T1-A**: This is the biggest part. If the Thruway alone fills the session, finish it, hand off the NY State Bridge
  Authority bridges in the notes, and keep the row ◐.
- **T1-B**: Indiana's site blocks bots, so set it up as a manual source (plan §6.3) and tell the owner the exact file
  to download. Model Illinois daytime and overnight truck rates as time bands.
- **T1-C**: Price the Boston tunnels and add the hazmat restriction as a warning.
- **T1-D**: Also cover the NYC congestion-pricing zone (inventory addition). Port Authority and MTA crossings are
  one-way, so record the charged direction of each.
- **T1-E**: Check the weight limit of every bridge. A bridge a 5-axle 80,000 lb truck can't use becomes
  `trucks-prohibited`, not priced.
- **T1-F**: MDTA publishes one rate table, so use one adapter for all 9 MDTA rows.
- **T1-G2**: Extend the existing Pennsylvania adapter for the PA secondary roads; don't write a new one.
- **T1-H**: Record Florida's real indexing effective dates; don't assume Jan 1.
- **T1-H2**: The rates are already parsed (`ops/florida-rates.mjs`, table "I-4 CONNECTOR": rows `0.4 - MAINLINE PLAZA (S-Move)`,
  `(Z-Move)`, `(T-Move)`). Find the official meaning of each movement (FTE's I-4 Connector map page, FDOT District 7) and which OSM
  gantry nodes near (-82.426, 27.9577) belong to each (their old 2-axle `charge` tags: $1.05 = S or T, $0.53 = Z). Add them to
  `florida-geometry.mjs` (`ROADS` / `OVERRIDES`) and the facility to `ops/florida-turnpike.mjs`.
- **T2-C (Beachline East, FHWA 47)**: FTE prints only the FDOT portion ($0.28 at the Dallas plaza and the SR 520 ramps); price it with CFX's
  SR 528 schedule so each gantry's charge is FDOT + CFX. The Beachline **West** plaza (`fl-beachline-west`) already includes CFX's portion:
  do not add a CFX charge there.
- **PROHIB**: For each listed facility, cite the official eligibility rule for a 5-axle tractor-trailer.
  - Banned → `trucks-prohibited`, with the source URL in its notes.
  - Allowed → move the row to the nearest Tier 2 part in `docs/tolls-tiers.json`, add it to that part's row here, and
    log it in `docs/DECISIONS.md`.
  - Report a table: facility, allowed or banned, source.
- **QA / QA-2**:
  - Fetch each corridor route from the live router **once**, at least 1.1 s apart, and save it as a fixture. Tests use
    only fixtures.
  - Compare the app's 5-axle E-ZPass total with the official calculators summed by hand, and record both in
    `docs/TOLLS.md`. Explain or fix any facility difference over $1.
  - Add the Playwright check with all network mocked (`npm run e2e -- --trace off`).
- **T2-C2**: Read each owner-saved file with `ctx.manual('<op>', '<name>', url)`: Mid-Bay Bridge Authority (`mid-bay`: the
  "Bridge Toll Schedule" and "Parkway toll schedule" pages of mid-bay.com; FDOT's FY 2023 annual report, Appendix A, last
  printed them: bridge mainline plaza $3.00 / $8.00 / $12.00 / $16.00 for 2–5 axles SunPass, Spence Parkway plaza $1.50 /
  $4.00 / $6.00 / $8.00, "effective October 1, 2015" — use it only to check the owner's file), Lee County (`lee-county`:
  leegov.com/tolls/cost, "Standard Toll Fares" by axle; Sanibel, Cape Coral and Midpoint plazas, one direction each — find it
  on the county's page). Place the plazas from OSM (`pinned-geometry.mjs`; the Panhandle and Fort Myers boxes are outside the
  Florida Overpass cache, query them like `gantries-panhandle` in `florida-geometry.mjs`). Lee County's off-peak discount for
  prepaid accounts applies to two-axle cars only (check).
- **T2-D2 / T2-D3** (TCA done in T2-D2; T2-D3 is SR 125 only): Read each owner-saved file with `ctx.manual('<op>', '<name>', url)`: TCA (`tca`: The Toll Roads' toll rate
  charts for SR 73, 133, 241 and 261, every toll point by axle class (2, 3, 4, 5+), FasTrak and pay-by-plate, with any
  weekday peak / off-peak / weekend columns and the effective date (rates change each July 1)); SR 125 (`sr125`: SANDAG's
  South Bay Expressway rate table or the toll calculator's 2-axle results for each plaza / ramp, FasTrak and pay-by-plate).
  SR 125 trucks: "Vehicles with 3-4 axles pay two times the 2-axle toll rate, and vehicles with 5 axles pay three times"
  (Caltrans, `dot.ca.gov/programs/traffic-operations/legal-truck-access/tolls`); 6+ axles are not stated (check). Place
  gantries from OSM like `bata.mjs` (Overpass mirror `maps.mail.ru`); TCA's are open-road gantries (mainline and ramps,
  `radiusM` small for ramps). Payment: FasTrak only (`accepts: ['fastrak']`), as in `bata.mjs`.
- **T2-B2 / T2-B4** (CTRMA done in T2-B2): Read each owner-saved file with `ctx.manual('<op>', '<name>', url)`: HCTRA (`hctra`, its toll rate schedule:
  plazas and ramps by axle count, EZ TAG and pay-by-mail), CTRMA (`ctrma`, 183A and 290 / Manor, tag and pay-by-mail), SH 130
  Concession (`sh130`, segments 5–6). Place gantries like `scripts/tolls/texas-geometry.mjs` (HCTRA's OSM gantries carry names; CTRMA's
  are "183A Toll Gantry" and need the cross-street table; SH 130 segment 5–6 nodes carry refs such as ML11, R59–R70). SH 255: price it
  only if the owner finds a published rate; otherwise mark it no toll with the owner's source.
- **T2-B3**: `parseCtts` reads TxDOT's table format; the SH 99 page has segments D–I (skip D: FBCTRA and a free TxDOT part) and SH 249
  two table pairs. Extend `parseCtts` to take the road list per page, then assign the OSM gantries by cross street in
  `texas-geometry.mjs` (`ASSIGN`). Check the HCTRA overlap at Grand Parkway segment D north of Fry Road (free).
- **T2-A2**: Loop 49. Read the owner-saved file with `ctx.manual('netrma', '<name>', url)`; add facility `netrma-toll-49`
  (charge points from OSM like `ntta-geometry.mjs`; Texas tags pay the tag rate, E-ZPass not accepted).
- **T2-A**: Confirm whether 5-axle trucks are allowed on the TEXpress lanes. If yes, model them as dynamic pricing with
  the published min–max.
- **T2-D**: Confirm the truck bans on the 91 Express and Bay Area express lanes, and record the charged direction of
  each Bay Area bridge.
- **T2-E**: Also cover the Elizabeth River Tunnels (inventory addition).
  - I-66 Express outside the Beltway (X-6): semi-trucks are toll class 10, 10× the posted toll factor in and out of
    peak (`ride66express.com/pricing/vehicle-classification/`); dynamic pricing with the published min–max. Inside the
    Beltway (X-15) and the I-95/I-395/495 Express Lanes are banned (done in PROHIB).
- **T2-F**: Also cover Louisville RiverLink and the Seattle SR 99 tunnel (inventory additions).
  - Colorado express lanes (24, 337, X-8): 4+ axle vehicles pay the dynamic toll plus a $25.00 surcharge (CDOT
    `codot.gov/programs/expresslanes/use`); model as dynamic pricing. The I-70 Mountain Express Lanes (Idaho Springs to
    Empire) ban more than two axles: if FHWA 24 covers them, give them their own `trucks-prohibited` facility. Express
    lanes beside general lanes must not get a charge point on the general lanes (see DECISIONS "Tolls PROHIB").
  - Minnesota 113: off-peak free and open to all; at peak a large truck gets no tag (MnDOT
    `dot.state.mn.us/ezpassmn/drive.html`). Decide how to show it (probably "No charge" off-peak, not usable at peak);
    a decision the plan does not cover goes to the lead.

---

## Outside the queue

- **The automatic refresh failed.** The owner starts a worker session with:
  `The toll refresh reported FAIL <operator>. Follow "Fixing a failed refresh" in docs/TOLLS_RUNBOOK.md, then merge into main and push.`
- **A local (Tier 3) toll is needed.** The owner starts a worker session with:
  `Price Tier 3 toll FHWA row <id> following docs/TOLLS_RUNBOOK.md "Tier 3 on request", then merge into main and push.`

### Fixing a failed refresh
1. Read only `CLAUDE.md`, `docs/TOLLS.md` "Refreshing the tariffs", `scripts/tolls/ops/<operator>.mjs`, its fixtures
   and its source URLs.
2. Fix only that adapter so the new official schedule parses.
3. Update the fixtures from the official source, with the date in a comment. Don't touch other operators.
4. If the fix needs framework or matcher changes: `NEEDS LEAD:` note, stop.
5. Commit `Tolls fix: <operator> <date>`.

### Tier 3 on request
Same steps as a tier part, for the one FHWA row named. Set its status in `docs/tolls-tiers.json` to `verified`, or
leave it `local` with a reason.

---

## Handoff notes

(Sessions write here when they stop mid-part or hand to lead. Newest first. Remove notes once the part is ☑.)

**QA-3 done (2026-12-16, lead).** Open Tier 1 checks and the lane rule (`tests/fixtures/valhalla-qa3.json`,
`tests/unit/tollQa3.test.ts`, `tests/unit/tollLane.test.ts`; table in `docs/TOLLS.md` "Open checks (Part QA-3)"; DECISIONS
"Tolls QA-3"). Owner: nothing.
- **Trucks only:** see "Trucks only" above; no part prices cars.
- **Adding a lane trucks may not use:** when a route shows "Rate unavailable" on a free road whose OSM carriageway is
  `toll=yes` only for an express / HOT lane that bans tractor-trailers, add the lane to `ops/lane-tolls.mjs` (the OSM
  way's nodes in travel order, the operator's ban quoted with its URL) and a test. Never for a lane trucks may use.
- **Still open (no route or calculator):** Maine Turnpike south of Wells, I-95 Express Toll Lanes, Southern Beltway both
  ways, Florida system-interchange ramps, Belvedere's position. Pick them up only if a route in the app shows a problem.

**QA-2 done (2026-12-16, lead).** Tier 2 corridors (`tests/fixtures/valhalla-qa2.json`, `tests/unit/tollQa2Corridors.test.ts`,
`tests/e2e/toll-corridors.spec.ts`; table in `docs/TOLLS.md` "Corridor check (Part QA-2)"; DECISIONS "Tolls QA-2"). New adapter
`ops/snjb.mjs` (South Norfolk Jordan Bridge, X-34). No matcher change. Owner: nothing.
- **Refresh, each January:** snjb.net shows a new year's card as an image: the build fails on the changed heading; a worker
  transcribes it into `ops/snjb.mjs` (`CARD_<year>`, a new version from Jan 1).
- **Running Playwright in a cloud session:** `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test … --trace off`
  (the project's Playwright wants a headless shell the container does not have).

**T2-F6 done (2026-12-16).** Colorado express lanes pending with their published rates, I-70 Mountain Express Lanes trucks-prohibited
(DECISIONS "Tolls T2-F6"). Owner: nothing.
- **For QA-2 / lead (optional):** whether "allowed but optional lanes the router never uses" deserves its own status (see DECISIONS).
- **Refresh:** none (no adapter). US 36 and I-25 Central schedules end 2026-12-31; only the `deferred` notes would change.

**T2-E2 done (2026-12-16).** Elizabeth River Tunnels verified (DECISIONS "Tolls T2-E2").
- **Each January:** ERC adds a new table; save the page and a worker adds the version in `ops/ert.mjs`. **For QA-2:** the VA 337 / Jordan Bridge "No charge" artefact (see DECISIONS).

**T2-D3 done (2026-12-16).** SR 125 full length verified (DECISIONS "Tolls T2-D3").
- **Optional follow-up (worker):** price the partial trips (East H St, Birch Rd, Otay Lakes Rd) once the OSM exits 1, 5, 6, 7 are tied to street names (the router's maneuver signs or SANDAG's map), and add them as pairs in `ops/sr125.mjs`.

**T2-C2 done (2026-12-16).** Mid-Bay and Lee County verified (DECISIONS "Tolls T2-C2").
- **Owner (optional):** the operators' pages carry no effective date; if either shows one, or the rates change, save the page to
  `.cache/tolls/mid-bay/` or `.cache/tolls/lee-county/` and a worker adds a version. Lee County's "prepaid off-peak 25 %" for trucks is unconfirmed.
- **For QA-2:** the public truck router does not route over the Mid-Bay Bridge (see DECISIONS); check a Niceville ↔ Destin route in the app.

**T2-B4 done (2026-12-16).** HCTRA verified from its own system map service, checked against the owner's screen captures;
Katy Managed Lanes pending (DECISIONS "Tolls T2-B4").
- **Refresh:** the service is read on each `--refresh`. A new or renamed tolling location fails the build ("no position for …"):
  run `node scripts/tolls/hctra-geometry.mjs` (it needs the Overpass caches `.cache/tolls/hctra/mainline.json`, `links.json` and
  `.cache/tolls/texas/gantries-houston*.json`; fetch them again if missing) and commit `scripts/tolls/data/hctra-gantries.json`.
- **Katy (246):** if HCTRA's `Katy_Toll_Sched.pdf` or a Katy rate appears in the service, add the six plazas (positions are in the
  service; they stand in the I-10 median over the managed lanes).
- **Owner, optional:** the 5 unplaced ramps (Tanner Rd, Cullen Blvd, FM 865) need an OSM gantry; until then they are not charged.

**T2-B5 done (2026-12-16).** SH 130 segments 5–6 verified, SH 255 out of scope (DECISIONS "Tolls T2-B5").
- **Owner, each November:** SH 130 rates change every November 11. Save mysh130.com's toll rates page (Class D, TxTag and Pay by Mail)
  to `.cache/tolls/sh130/`; a worker adds it as a new version in `ops/sh130-concession.mjs` (parser, `FILE`, version dates). Keep
  `owner-summary-2026-12-15.pdf` on any machine that refreshes (without it the build reports MANUAL and keeps the data).
- **Optional:** the other classes (2–4 axle trucks by shape) from the same page would price smaller trucks.

**Owner files received (2026-12-16): T2-B4, T2-C2, T2-D3, T2-E2, T2-F3, T2-F5.** The owner sent six PDFs, one per blocked part.
Each is a **compiled summary** of 5-axle rates with the operator pages it was read from, not the operator's own document. Originals
are in git at `docs/tolls-owner-files/`; working copies are at `.cache/tolls/<op>/owner-summary-2026-12-15.pdf` (`hctra`, `sh130`,
`camino-colombia`, `mid-bay`, `lee-county`, `sr125`, `ert`, `alabama`, `adams-avenue`, `northwest-parkway`). Rules for using them:
- **Use the live official page wherever it answers**, and use the summary only to cross-check it. Checked from here on 2026-12-16:
  `nwpky.com/driver-information/` (Northwest Parkway; new domain, the old one refuses TLS), `montgomeryexpressway.com/toll-rates`,
  `tuscaloosabypass.com/toll-rates`, `emeraldmountainexpressway.com/toll-rates` (Commercial table, "effective 11/9/2026") and
  `aaptoll.com` all answer to plain `curl` and match the summaries. Saved copies are next to the summaries.
- **Where the site still refuses scripts** (mysh130.com, mid-bay.com, leegov.com: 403; SANDAG calculator and driveerc.com: JS apps;
  ERC's rendered page shows the 2026 date and the $4.83 Pay by Plate fee but not the table), read the summary with
  `ctx.manual('<op>', 'owner-summary-2026-12-15.pdf', <operator url it cites>)`. Log in DECISIONS that the figures are the owner's
  transcription of that page, and pin 2–3 of them as fixtures.
- **Not official, do not use as a rate source:** items the summary takes from news, Wikipedia or tollguru (SH 255's 2017 toll removal;
  Foley Beach Express toll-free since 2024; the Bestpass note). SH 255: mark it out of scope with the owner's statement as the source,
  as the T2-B4 instructions already allow. Foley Beach Express: confirm on an official ALDOT or Baldwin County page, or leave it pending.
- **HCTRA (T2-B4), resolved 2026-12-16:** the owner re-sent the T2-B4 PDF with an appendix (pages 7–21): screen captures of
  HCTRA's own rate page `hctra.org/TollRates`, "All Axles" selected, captured 2026-12-15 (HCTRA no longer issues a schedule PDF). They
  are the source; the summary's tables only help. They confirm the summary's 5-axle figures (Ship Channel Bridge $8.00), so the summary
  was wrong only in saying the rates equal the 2015 schedule. Columns: 2 Axles EZ TAG Discount, 2–8 Axles TAG; no non-tag rates
  (HCTRA shows them only on its interactive map `hctra.org/TollRoadMap`, which a worker may try from here; otherwise leave the
  plate column unpriced). The images are extracted to `.cache/tolls/hctra/screens/p-000.png … p-015.png` (in road order as the
  appendix lists them); transcribe them like `ops/netrma.mjs` (images: the build only checks the file is there), read each at full
  size, and check every TAG row against its 2-axle figure (the printed classes are multiples of a base). Katy Managed Lanes: the
  capture only links HCTRA's Katy rate chart; the summary says "3+ axle vehicles: $7.00 per tolling plaza at all times" (from
  HCTRA's `Katy_Toll_Sched.pdf`): fetch that PDF if it answers, else leave Katy pending. Positions: HCTRA's OSM gantries carry
  names (see the T2-B2 / T2-B4 extra instructions).
- **Per part:** T2-D3 uses SANDAG's 2-axle figures × 3 (Caltrans' rule, already in the T2-D3 instructions); its pair rates beyond the
  full length come from SANDAG's 2016 model report (an official SANDAG document). The Pay by Plate $2 fee per trip is not stated by
  axle class, so leave it out or mark it estimated. T2-E2: 2026 and 2027 tables (2027 from 2027-01-01) with peak bands 5:30–9:00 and
  14:30–19:00 on weekdays, off-peak on weekends and the 7 listed holidays. T2-F5: 5 axles = base + 3 × additional axle.

**T2-F4 done (2026-12-15, lead).** Minnesota 113 is `no-truck-toll` (DECISIONS "Tolls T2-F4"). Owner: nothing.
- **Every part from now on:** a facility a 5-axle truck can use but is never charged on (free to trucks by the operator's rule)
  gets `planned_status: 'no-truck-toll'` with `noToll: { rule, url, checked }` in `docs/tolls-tiers.json`, not `pending`.

**T2-F2 done (2026-12-15).** E-470 verified (DECISIONS "Tolls T2-F2").
- **Owner, for T2-F5:** in a browser, save the Northwest Parkway toll rates page (northwestparkway.org, rates by axle) to
  `.cache/tolls/northwest-parkway/`. OSM gantries are known: mainline EB/WB at -105.0410, 39.9802; Sheridan Blvd and
  Dillon Road / US 287 ramps.
- **Refresh:** E-470's page is undated; `parseRates` fails on a changed column layout, and `e470Sites` fails when a ramp gantry
  in `RAMPS` is no longer tolled in the calculator data or a plaza moves more than 150 m from its OSM node.

**T2-F done (2026-12-15).** WSDOT, Bridge of the Gods, Mackinac, RiverLink, Causeway, LA 1 verified; Hood River trucks-prohibited
(DECISIONS "Tolls T2-F").
- **Owner, for T2-F3:** in a browser, save (1) the Alabama toll roads' rate pages (alabamatollroads.com / American Roads: Alabama
  River Parkway, Black Warrior Parkway, Emerald Mountain Expressway, Foley Beach Express, rates by axle) to `.cache/tolls/alabama/`,
  (2) the Adams Avenue Parkway (Ogden, Utah) toll page, or a note that it no longer charges, to `.cache/tolls/adams-avenue/`.
- **Refresh:** WSDOT pages are undated: a changed table fails on `EXPECT` in `ops/wsdot.mjs` (add a version with the Commission's
  date; the WSDOT SR 99 $8.80 misprint is handled in `TYPOS`). RiverLink: a new card each July 1 (transcribe into `CARD_<year>`,
  end the old version). LA 1: a changed rate sheet fails on its hash (transcribe `LA1_RATES`).
- **For QA:** Bridge of the Gods is not on any recorded route (the public truck router avoids it).

**T2-E done (2026-12-15).** Virginia and the Carolinas (DECISIONS "Tolls T2-E").
- **Owner, for T2-E2:** in a browser, save the Elizabeth River Tunnels' current toll rates (driveert.com, "Toll Rates"; the page as HTML or
  a PDF of it, with the heavy-vehicle rates by time of day) to `.cache/tolls/ert/`. Then start a worker session.
- **Refresh:** Dulles Toll Road rates are a transcribed image; when MWAA posts the 2028 table (the build fails: the page no longer names the
  2023 table), transcribe it into `TABLE` in `ops/dulles-toll-road.mjs` and end the 2023 version. Dulles Greenway: a new calculator file
  (`tolls-YYYY-MM-DD.json`) fails the build; set `JSON_FILE` and `FROM`, keeping the old version. Triangle: add NCTA's 2027 matrix (board
  materials, usually November) as a new version from 2027-01-01. Powhite Parkway Extension: when VDOT removes the toll (planned early
  2027), end the version and mark FHWA 276 out of scope.
- **Not charged (positions missing in OSM):** Dulles Greenway ramp booths at exits 3–6 (Shreve Mill, Belmont Ridge, Claiborne, Ryan).

**T2-A2 done (2026-12-15).** Toll 49 verified from the owner's rate cards (DECISIONS "Tolls T2-A2"). Owner: keep the two card images in
`.cache/tolls/netrma/` (`toll-rates-2025.webp`, `toll-rates-2027.jpg`) on any machine that refreshes; a new card (2029) is
transcribed into `ROWS` in `ops/netrma.mjs` by a worker session.

**T2-D2 done (2026-12-15).** The Toll Roads (SR 73, 133, 241, 261) verified from the owner's FY 2027 rate card (DECISIONS "Tolls T2-D2").
- **Owner, for T2-D3:** save the South Bay Expressway (SR 125) toll rates (myfastrak.511sd.com "Fee Schedule" / "Toll Calculator", or ask
  SANDAG at (619) 661-7070 for the rate table) to `.cache/tolls/sr125/`. Then start a worker session.
- **Owner, each June:** TCA's rate card changes every July 1. Save the new card (thetollroads.com, "Rate Card" PDF) to `.cache/tolls/tca/`; a
  worker adds it as a new version in `ops/tca.mjs` (file name, `FROM`, and `to` of the FY 2027 version). Keep `rate-card-fy27.pdf` on any machine
  that refreshes (the build reports MANUAL without it and keeps the data).
- **Refresh:** a ramp gantry added to OSM for an UNPLACED row (Irvine Blvd - West NB On, Portola Pkwy - West SB On, Portola Pkwy - South) goes into
  `SITES` in `ops/tca.mjs` with its direction.

**T2-D done (2026-12-15).** BATA's seven bridges and the Golden Gate Bridge verified, 91 Express Lanes trucks-prohibited
(DECISIONS "Tolls T2-D"). TCA and SR 125 moved to T2-D2.
- **Owner, for T2-D2:** in a browser, save (1) The Toll Roads' current toll rate charts for SR 73 and for SR 133 / 241 / 261
  (thetollroads.com, "Toll Rates"; PDF or the page as HTML) to `.cache/tolls/tca/`, (2) the South Bay Expressway (SR 125)
  toll rates (myfastrak.511sd.com "Fee Schedule" / "Toll Calculator", or ask SANDAG at (619) 661-7070 for the rate table) to
  `.cache/tolls/sr125/`. Then start a worker session.
- **Refresh:** BATA's PDF already holds 2026–2030; a new resolution needs its URL in `ops/bata.mjs`. Golden Gate: the page's
  "Toll rates are effective …" date becomes the version id; when July 2027 rates appear, keep the 2026 version too (add it
  as a fixed version with `to: 2027-07-01`).
- **For QA-2 (Bay Area corridor):** routes over the Bay Bridge, Golden Gate, Carquinez and San Mateo-Hayward are recorded
  (`tests/fixtures/valhalla-bay-area.json`); Richmond-San Rafael, Benicia-Martinez, Antioch and Dumbarton positions are not
  yet on a recorded route.

**T2-C done (2026-12-15).** FDOT facilities, CFX, GMX, THEA and Card Sound verified (DECISIONS "Tolls T2-C" parts 1–4).
Mid-Bay and Lee County moved to T2-C2 (owner downloads). Open ends: the Gateway Expressway SR 690/686A (FTE's "PINELLAS BAYWAY
SYSTEM (SR 690 and SR 686A)" table is parsed; it needs an inventory addition, positions and the facility entry) and the matcher
limitation that absorbs an unpriced neighbour's charge (for QA-2).
- **Owner, for T2-C2:** in a browser, save (1) the Mid-Bay Bridge Authority's bridge and Spence Parkway toll schedules
  (mid-bay.com) to `.cache/tolls/mid-bay/`, (2) Lee County's "Standard Toll Fares" page (leegov.com/tolls/cost) to
  `.cache/tolls/lee-county/`; HTML or PDF, any name (the worker reads them with `ctx.manual`).

**T2-B2 done (2026-12-15).** CTRMA's five roads verified from the live 2026 rates page (DECISIONS "Tolls T2-B2").
- **Owner, for T2-B4 (done 2026-12-16: screen captures received, see the note above):** in a browser, save (1) HCTRA's *current* toll rate schedule (hctra.org, "Toll Rates"; the file saved so far says
  "Rates Effective September 12, 2015", and HCTRA cut rates in September 2023) to `.cache/tolls/hctra/`, (2) SH 130 segments 5–6 toll rates
  (mysh130.com) to `.cache/tolls/sh130/`; and ask TxDOT whether Camino Colombia (SH 255, Laredo) still charges tolls. Then start a worker session.
- **Refresh:** the CTRMA page is read each run; a new January table changes its "effective as of" line: keep the old version (end it at the new
  date) and add the new one. A 183A Phase III gantry (San Gabriel, Whitewing) added to OSM needs an `ASSIGN` entry in `texas-geometry.mjs`.
- **For QA-2 (Dallas → Houston):** HCTRA is priced since T2-B4; only the Katy managed lanes stay "Rate unavailable".

**T2-B3 done (2026-12-15).** TxDOT SH 99 Grand Parkway E–I and SH 249 verified (DECISIONS "Tolls T2-B3"). Owner: nothing.
- **Refresh:** both TxDOT pages are read each run (`ops/txdot-houston.mjs`); a changed number of segment tables fails loudly. A ramp gantry
  added to OSM later (Franz, Mueschke, Gleannloch, Boudreaux, Gosling, I-45 connectors, Highlands, Ave. B, Kilgore) needs an `ASSIGN` entry in
  `scripts/tolls/texas-geometry.mjs` and a re-run.
- **For QA-2 (Dallas → Houston):** the Grand Parkway is priced now; HCTRA (Beltway 8, Hardy, Westpark, Katy managed lanes) still waits for T2-B2.

**T2-B done (2026-12-15).** TxDOT Central Texas Turnpike, FBCTRA and SH 550 verified (DECISIONS "Tolls T2-B").
- **Owner, for T2-B2:** in a browser, save (1) HCTRA's current toll rate schedule (hctra.org, "Toll Rates") to `.cache/tolls/hctra/`, (2) CTRMA's
  toll rates for 183A and 290 (mobilityauthority.com) to `.cache/tolls/ctrma/`, (3) SH 130 segments 5–6 toll rates (mysh130.com) to
  `.cache/tolls/sh130/`; and ask TxDOT whether Camino Colombia (SH 255, Laredo) still charges tolls. Then start a worker session. Until then those roads
  show "Rate unavailable". Later parts may go ahead.
- **Refresh:** TxDOT's Central Texas Turnpike page is read each run; a new January table changes its "effective" line: add it as a new version (the
  adapter keeps one version from the page date). New or moved TxDOT gantries need `ASSIGN` in `scripts/tolls/texas-geometry.mjs` updated by hand.
- **For QA-2 (Dallas → Houston):** the Houston end (HCTRA, Grand Parkway E–I) is not priced until T2-B2/T2-B3: expect "Rate unavailable" there.

**T2-A done (2026-12-15, lead).** NTTA's eight facilities verified (DECISIONS "Tolls T2-A"); TEXpress lanes deferred (no published maximum).
- **Refresh:** the NTTA rate-table PDF is found on `ntta.org/plan-your-trip` by name; the July 2027 schedule will be a new PDF (add it as a second
  version from 2027-07-01; the parser reads its "EFFECTIVE … THROUGH …" title). A gantry NTTA adds needs a re-run of `node scripts/tolls/ntta-geometry.mjs`
  (read its summary: rows with "NO POINT" and LEFT nodes).
- **For QA-2 (Dallas → Houston):** NTTA is checked; for the Houston side see the T2-B note.

**QA done (2026-12-15, lead).** Seven Tier 1 corridors (`tests/fixtures/valhalla-qa.json`, `tests/unit/tollQaCorridors.test.ts`,
`tests/e2e/toll-corridors.spec.ts`; table in `docs/TOLLS.md` "Corridor check"). Matcher changes (DECISIONS "Tolls QA"): pass-through
ramps (`trip.ts`) and plaza maneuvers as "No charge" up to 45 km (`match.ts` `exitTails`). Owner: nothing.
- **Every tier part from now on:** a ticket road whose exit leads straight onto a toll road the app does not yet know would get
  "No charge" on that stretch (up to 45 km): when adding a ticket road, check its ends (DECISIONS "Tolls QA", "Why 45 km").
- **For QA-2 (open items):** NJ Turnpike Eastern Spur 16E → GWB (NJTA's 18E position, `valhalla-crz.json`); and the calculator /
  route checks listed in the T1-C, T1-E, T1-F2, T1-F3, T1-G2, T1-H, T1-H2 notes below (each needs a calculator that refuses
  scripts or a route the public router will not give a 13 ft 6 in truck).

**PROHIB done (2026-12-15, lead).** Bans recorded in the tier plan / inventory with the operator's quote and URL (DECISIONS
"Tolls PROHIB"); `inventory.mjs` turns `planned_status: 'trucks-prohibited'` + `ban` into the row's status. Owner: nothing.
- **T2-E / T2-F:** see their extra instructions (I-66 outside the Beltway; Colorado's $25 surcharge and the I-70 Mountain
  ban; Minnesota).

**T1-H2 done (2026-12-15, lead).** I-4 Connector priced (DECISIONS "Tolls T1-H2"). QA: route Selmon ↔ I-4 and Port of Tampa through the plaza.

**T1-H done (2026-12-15, lead).** Florida's Turnpike and eight FTE expressways (DECISIONS "Tolls T1-H"). Owner: nothing.
- **Refresh:** the region PDFs are found on FTE's rate page by name; a new schedule changes the facility's version id (its newest
  table date) and the fixtures pin three printed cells. A gantry FTE adds needs a re-run of `node scripts/tolls/florida-geometry.mjs`
  (read its summary: rows with "NO POINT").
- **QA to do:** ramp gantries at system interchanges (Turnpike/HEFT, Turnpike/Sawgrass, Veterans/Suncoast) against the SunPass
  calculator; Belvedere plaza position (assumed); Miami → Orlando corridor.

**T1-G2 done (2026-12-15, lead).** PA secondary roads as ticket facilities (DECISIONS "Tolls T1-G2"). Owner: nothing.
- **QA to do:** the Southern Beltway toll points are read as charged both ways (map legend); the PA calculator would confirm
  (e.g. US 30 (2) → Westport Road (4), 5 axles high: $6.78 both ways in 2026).

**T1-G done (2026-12-14, lead).** WV (288), Kansas (83, cash only) and Oklahoma (197–206, X-11–X-13): DECISIONS "Tolls T1-G" parts 1–3.
- **Owner:** the Kansas chart is a manual file (`.cache/tolls/kansas/cash-rate-chart.pdf`, git-ignored); a current KTA rate page with transponder
  (K-TAG) and plate-billed rates would replace the 2022 cash-only chart.
- **Oklahoma refresh:** no manual step; OTA's calculator data is read on every refresh. A plaza OTA adds fails the build until it gets a position
  in `ops/ota-plazas.mjs`.

**T1-F3 done (2026-12-14).** ICC (99) priced as estimates by miles (DECISIONS "Tolls T1-F3"). Lead.
- **Owner:** nothing. If the owner ever reads exact pair tolls from driveezmd.com, put them in `ops/mdta-icc.mjs` and drop the pair from `estimated`.
- **QA to do:** the ICC has no recorded route fixture (the public router was not asked for a truck trip on MD 200); a QA route such as Gaithersburg → Laurel would test the node matching (node tolerance is 2 km) and the unidentified-stretch handling. The 5-axle multiplier (6×) comes from the 2015 notice.

**T1-F2 done (2026-12-14).** Details in DECISIONS "Tolls T1-F2". Lead.
- **QA to do:** (1) the public router does not send trucks onto the I-95 ETL (routes Baltimore ↔ Aberdeen only flag the Fort McHenry
  Tunnel), so the ETL is untested on a real route; (2) US 301 in Maryland (Centreville to the state line, 43 km) is flagged as tolled
  and stays "unidentified" next to the priced Delaware toll road (`tests/fixtures/valhalla-t1f2.json`); (3) I-95 near Christiana
  also touches SR 1's north end and shows a $0 SR 1 ticket (`tollMaryland.test.ts`); (4) the CBBT height refusal (see DECISIONS T1-F).
- **Owner:** nothing. Maryland's 2027 increase (from 2027-07-01 at the earliest) and DelDOT's next schedule are caught by the refresh
  (MDTA's date check fails loudly; DelDOT pages are parsed and the new `from` date must be added to `SRC` / `FROM`).

**T1-E done (2026-12-14).** Details in DECISIONS "Tolls T1-E". All one-way tolls; positions at the charged span's midpoint.
- **Overpass:** `overpass-api.de` now answers this network with "permanently banned"; `osm.mjs` treats a reply without
  `elements` as a failure and falls through to the `maps.mail.ru` mirror (504s often: retry, small bounding boxes).
- **QA to do:** BCBC's table is undated (dated 2026-12-14); DRJTBC plans open-road tolling at five former cash bridges
  (positions are span midpoints, so they should not move).

**T1-C2 done (2026-12-14).** Details in DECISIONS "Tolls T1-C2".
- **Owner, before 2027-01-01:** NH's new toll law takes effect then. When NHDOT posts the 2027 schedule, save it to
  `.cache/tolls/nh-turnpikes/rates-2027.pdf` (same layout as the 2020 one) and start a worker session to add it as version
  `2027` in `ops/nh-turnpikes.mjs` (now all-null, so it shows "Rate unavailable").
- **Owner, optional:** other axle counts for the Mass Pike (the reference covers 5 axles only).
- **Any machine that refreshes:** the manual files live in git-ignored `.cache/tolls/`; without them the build reports MANUAL
  and keeps the last data.
- **QA to do:** the public truck router avoids the Maine Turnpike south of Wells (see DECISIONS T1-C).

**T1-D5 done (2026-12-14).** NYC congestion relief zone verified (DECISIONS "Tolls T1-D5"): new facility kind `zone` in
`types.ts` / `src/tolls/zone.ts`, adapter `ops/congestion-relief-zone.mjs`. A future area charge copies that adapter.
- **QA to do:** the recorded Secaucus → Midtown route (`tests/fixtures/valhalla-crz.json`) has an *unidentified* stretch on NJ 495
  and the NJ Turnpike Eastern Spur northbound (from 16E, about 4 km): the Turnpike ticket is not matched there. Check it in QA.

**T1-D3 done (2026-12-14).** GSP, NJ 495 and ACE verified (DECISIONS "Tolls T1-D3"). `njta.gov` answers scripts again, so
Part 0 can run as soon as NJTA posts the 2027 Turnpike class PDFs (none yet on 2026-12-14). Lead also changed
`src/routing/trip.ts` (exit signs on a maneuver that stays on the same road are ignored).

**T1-D2 and T1-D4 done (2026-12-14).** MTA: all 8 crossings (RFK as one point per span toward Randalls Island). The
lead changed `match.ts` (a facility with a point per carriageway no longer emits "No charge" for the point not crossed).

**T1-D done (2026-12-14); MTA, NJTA and ACE left as T1-D2 / T1-D3.** Lead session; details in `docs/DECISIONS.md` "Tolls T1-D".
- **Types/tariff change:** `TimedColumn.byDay` (bands by weekday), used by the Port Authority's Sun–Thu truck overnight rate.
- **T1-D2 (MTA), next worker part:** rates are in hand (`https://www.mta.info/fares-tolls/tolls/vehicle-types/trucks`, plain
  `curl` works; browser User-Agents get 403; 5 axles NYCSC E-ZPass $36.84 / Tolls by Mail and non-NYCSC E-ZPass $65.10 at
  RFK, Bronx-Whitestone, Throgs Neck, Verrazzano, Queens Midtown, Carey; $18.43 / $32.55 at Cross Bay, Marine Parkway; Mid-Tier
  not modelled; effective 2026-01-04). Missing: the **official charged direction of each crossing** (look for the MTA toll
  history / Toll Payer Advocate pages or the E-ZPass NY site; do not guess). Positions: OSM bridge/tunnel ways as for the
  Port Authority (`ops/port-authority.mjs`; Overpass mirror `maps.mail.ru` works with small bounding boxes, retry on 504).
  Heights/limits: Queens Midtown and Carey 12 ft 1 in, hazmat banned there (MTA trucks page). The Verrazzano goes to the 6+ axle
  class "6 Axles or Greater" (no per-axle add-on is printed).
- **T1-D3 (lead), done 2026-12-14:** (1) NJTA GSP/NJ 495: `njta.gov` answers scripts with Cloudflare 403; per plan §6.3 make it a manual source
  (owner saves the GSP toll schedule PDFs); the Port Authority page says no trucks on the GSP, NJTA's own rule (over 10,000 lb
  north of exit 105) must be confirmed there. (2) ACE: SJTA's schedule is a PNG
  (`https://irp.cdn-website.com/fbd4c0ac/dms3rep/multi/2026+Toll+Rates+website.png`, transparent background, render it on white
  and read it at 2× before transcribing); also find the class definitions. (3) Congestion relief zone: an area rule in `match.ts`
  (polygon entry, crossing credit at the four tunnels), then inventory row X-1.
- **QA to do:** the public router avoids the Goethals, Bayonne, Outerbridge and GWB for a 13 ft 6 in truck (it routes Lincoln Tunnel
  or the Thruway), see DECISIONS; Part 0 and the NJ 2027 rates also need `njta.gov`, which is blocked from here today.

**T1-B done (2026-12-14); Indiana left as T1-B2.** The lead session also added `ChargePoint.radiusM` to the matcher
(a point's own matching radius; default 250 m): Illinois ramp gantries need 12–30 m or every truck passing an interchange
pays the ramp toll. Details in `docs/DECISIONS.md` "Tolls T1-B".
- **T1-B2/T1-B3 done (2026-12-14).** Indiana partial trips are estimates (see DECISIONS "estimates"). If the owner ever
  reads exact pairs from the operator's calculator, put them in `allRates` in `ops/indiana.mjs` and drop them from
  `estimated`.
- **Illinois, if ever needed:** to add plazas 7A, 12A, 303, 304 or to price 3 and 6 (Genoa Road, Illinois 47), the
  missing information is which ramp is which (EB exit vs EB entrance…). Put corrected plaza numbers in `OVERRIDES` of
  `scripts/tolls/illinois-geometry.mjs`, re-run it (`node scripts/tolls/illinois-geometry.mjs`; caches in
  `.cache/tolls/illinois/`) and rebuild with `node scripts/tolls/build.mjs --refresh --only=illinois`. Rates need no
  change when the Tollway publishes a new PDF: it is parsed on every refresh (a changed layout fails the fixtures).
- **Next 2027 changes to watch:** Illinois adjusts all rates every other year from 2029 (CPI-U); Skyway on Jan 1.

**T1-A done (2026-12-14).** Left for later: when the 2027 incentive chart appears (probably
`.../2026-12/2027-incentive-tolls-charts.pdf` on `https://thruway.ny.gov/travelers/toll-schedules`), add it as a second
chart in `incentivePricing` in `ops/ny-thruway.mjs` so the 2027 NY E-ZPass shoulder columns get prices (today `-1`).
NYSBA (`ops/nysba.mjs`): the rate page is undated, so a changed schedule shows up as failing fixtures; add the new
version's `from` date to `SRC.versions` then. Reference for route checks: `tests/unit/tollNyThruway.test.ts`,
`tests/unit/tollNysba.test.ts`.

**Part 1 done (2026-12-14). Notes for every tier part:**
- **Adapter API and how to write one:** `docs/TOLLS.md` "Writing an adapter". Template: `scripts/tolls/ops/ohio.mjs`
  (PDF + calculator), `ops/new-jersey.mjs` (PDF by word position, time bands), `ops/port-authority.mjs` (charge points).
  Register the file in `scripts/tolls/ops/index.mjs`. Region names: `scripts/tolls/regions.mjs`.
- **Run one operator:** `node scripts/tolls/build.mjs --refresh --only=<id>`; the others keep their published data.
  Then `npm test -- --run tests/unit/toll` (your adapter's `fixtures` are tested automatically).
- **Statuses:** a facility you add can be `verified`, `pending`, `trucks-prohibited` (with the official rule's URL in
  its `notes`/`sources`) or `local`. Rows you don't add get their status from `docs/tolls-tiers.json`.
- **Facilities missing from FHWA:** add to `scripts/tolls/data/inventory-extra.json` (`X-9`, …) and put the id in the
  facility's `extraIds`.
- **Payment:** set `accepts` (e.g. `['e-zpass']`, `['sunpass', 'e-zpass']`) and `payments` (ezpass/plate/cash → rate
  column). Time bands: `timeBands` with `offPeak.agencies: ['*']` for any transponder, `peak.weekends` for weekend bands, `peak.byDay` for bands on one weekday (Friday 19:00 on); issuer rules accept
  `agencies: ['*']` (any issuer, list it last) for three or more time-of-day columns.
  Dynamic lanes: version `pricing: 'dynamic'` with `rates` = published minimum and `ratesMax` = maximum.
- **Restrictions:** `restrictions: { maxWeightLb, maxHeightIn, hazmat, trucksProhibited }` (plan §5.3).
- **Blocked sites:** read the file with `ctx.manual('<op>', '<name>', url)`; the report then says `MANUAL …`.
- **Geometry:** `osmNodes(ctx, bbox)` from `scripts/tolls/osm.mjs`. Not yet run live (Overpass was unreachable from the
  Part 1 session); if it fails, report it in DECISIONS and fall back to official calculator coordinates or mileposts.
- **Owner, once:** enable Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests",
  then run the "Tolls refresh" workflow by hand once (plan acceptance "passes on manual dispatch"); the session could
  not dispatch it.

**Part 0 (checked 2026-12-13): BLOCKED, waiting for NJTA. Later parts may go ahead; rerun Part 0 as soon as NJTA publishes.**
- NJTA's 2026 class PDFs were posted on 2025-12-31, so the 2027 ones will probably appear in the last days of December.
  They are not listed yet on `https://www.njta.gov/travel-resources/toll-calculator/toll-schedules-new-jersey-turnpike/`,
  and the guessed URLs `https://www.njta.gov/document/2027-turnpike-class-N-N-axle-trucks/` return 404. Re-checked 2026-12-15 (twice): still only the 2026 class PDFs in the document API.
- Official statement (2027 Budget in Brief, Dec 2026): 3.0% toll indexing takes effect 2027-01-01. Do **not** multiply
  2026 rates by 1.03: NJTA rounds per entry/exit pair, and the app uses only published tariffs.
- To finish: find the new document links on that page (or via
  `https://www.njta.gov/wp-json/wp/v2/10up_doc_manager?search=turnpike+class+5`). Then add a `2027` entry to
  `SRC.versions` in `scripts/tolls/ops/new-jersey.mjs` (classes 2–6, `from: 2027-01-01T00:00:00-05:00`, `to: null`).
  The 2026 version already ends at that time. Add class 5 fixtures (peak, off-peak, cash) from the official PDF to the
  adapter's `fixtures`, run `node scripts/tolls/build.mjs --refresh --only=new-jersey` (the report should say
  `NEW 2027 …` and `fixtures 6/6`), and update the NJ line in `docs/TOLLS.md` "Known limitations".
- Until then trips dated on or after 2027-01-01 get the 2026 NJ rates as an estimate (about 3% low; marked "≈").
