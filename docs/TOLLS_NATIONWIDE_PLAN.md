# Nationwide truck tolls: plan

Build plan for agents to carry out. This file is the plan, the rulebook and the status table.
**Do one part per session, in order (Part 0 first, then Part 1; after that any Tier 1 part, then Tier 2).** At the
end of each part:
- `npm run check` passes;
- the fixture tests for every operator you added pass;
- tick the status table at the bottom;
- log any deviation in `docs/DECISIONS.md`;
- commit `Tolls Part <id>: <title>`;
- then STOP and report.

Read `CLAUDE.md` and `docs/TOLLS.md` first. All their conventions apply.

Companion data: `docs/tolls-tiers.json` gives the tier, the part and the planned status of **every one of the 298
FHWA T-1 rows**, so no facility is forgotten. Part 1 makes the build read it.

---

## 1. Goal

For every truck trip, estimate the tolls a **5-axle tractor-trailer** pays. Do it for the routes the app's truck router
returns, anywhere in the 48 contiguous states, using only official published tariffs.

What already exists (see `docs/TOLLS.md`):
- **Routing.** Valhalla truck routing flags the toll stretches of a route (`src/routing/trip.ts`, `tollRunsOf`).
- **Matching.** The matcher (`src/tolls/match.ts`) handles ticket roads (charge by entry and exit) and charge points
  (bridges, tunnels, gantries).
- **Rate versions.** Versioned tariffs (`from`/`to`) are chosen by the estimated time of entry.
- **Costs.** Payment columns, fuel versus toll economics and route ranking are in place.
- **Refresh.** The refresh build is `scripts/tolls/build.mjs`, with its sources in `scripts/tolls/sources.mjs`.
- **Coverage.** 10 of 298 FHWA rows are verified (the Ohio, Pennsylvania and New Jersey turnpikes). Everything else
  shows "Rate unavailable".

So this plan is mostly **data work**: one small adapter per toll operator, plus a twice-yearly refresh that needs no
AI.

### 1.1 Rules that do not change
- **Official sources only.** These are an operator's rate schedule (PDF, web table or open data), or its own
  calculator for checking. No third-party toll sites and no crowd-sourced numbers.
- **Never $0 for an unknown charge.** An unpriced charge shows "Rate unavailable", and that route is not ranked by
  cost (as today).
- **5 axles is the default.** Store all axle classes an operator publishes (2–7+) so the setting still works.
- **Every adapter ships with 2–3 fixture tests.** Each one reproduces an official example (calculator result or
  printed schedule cell). A parse that drifts fails `npm test`.
- **No AI in the routine refresh.** AI sessions are only for writing a new adapter or fixing a broken one.

---

## 2. Update cadence (twice a year)

The owner's rule: rates are refreshed twice a year, for the **January 1** and **July 1** changes. Between refreshes the
app trusts the stored official numbers.

How this is carried out:

| When | What | Who |
|---|---|---|
| **Dec 10** and **Jun 10** | GitHub Action `tolls-refresh.yml` runs `node scripts/tolls/build.mjs --refresh` and then `npm test -- --run`. If the output changed, it opens a PR titled `Tolls refresh <date>`. | CI (no tokens) |
| Dec 10–20 / Jun 10–20 | The owner reviews the PR. Each operator's report line says whether a new version was found, its effective date, and whether the fixtures passed. Merging deploys. | Owner (about 30 min) |
| **Jan 2** and **Jul 2** | The same Action runs again as a safety net, for operators that publish late. | CI |
| If a refresh fails for one operator | Open **one** AI session scoped to that operator's adapter only (template in §8). | Agent |
| Monthly (optional) | `tolls-watch.yml` downloads each source and compares its SHA-256 hash with the stored one. A changed file opens an issue. Nothing is parsed or changed. | CI (no tokens) |

Why the 10th and not the 1st: operators publish new schedules weeks before they take effect. The app already switches
to a new version on its own effective date, so loading it in advance gives exact prices from day one. Some operators
also change rates on other dates (for example Pennsylvania 2027 starts 2027-01-03 at 12:00). The versions in the
build keep their real dates, and the twice-yearly cadence only controls when we *look* for new ones.

When a stored version's `to` date passes with no successor loaded, charges show "Rate unavailable (expired)". This
already exists. It prevents showing an old rate as if it were current.

---

## 3. Tiers (all 298 FHWA rows)

Row numbers are FHWA T-1 ids (see `docs/tolls-coverage.json` and `docs/tolls-tiers.json`). Text marked **verify** is a
belief that the part's research step must confirm on the operator's site before relying on it.

### Tier 1: long-haul truck corridors (8 parts, 102 rows)

| Part | Operators | FHWA rows | System | Notes |
|---|---|---|---|---|
| **T1-A** | NY State Thruway Authority; NY State Bridge Authority | 157–159, 169, 183–188; 160, 170–173 | Thruway: cashless gantries, priced by entry/exit pair and vehicle class. Bridges: one-direction charge points. | The Thruway is the largest gap. It has published class rates for Tolls By Mail, NY E-ZPass and non-NY E-ZPass (**verify**). The Tappan Zee row is now the Mario Cuomo Bridge. The Newburgh-Beacon bridge (I-84) matters most of the NYSBA bridges. |
| **T1-B** | Indiana Toll Road; Illinois Tollway; Chicago Skyway | 78; 72–74, 76, 77; 75 | Indiana: ticket road. Illinois: open-road plazas, each priced by class and time of day. Skyway: one charge point. | Indiana's site blocks bots, so the owner downloads its schedule by hand into `.cache/tolls/in/` (see §6.3). Illinois has separate daytime and overnight truck rates (**verify**). |
| **T1-C** | MassDOT (Turnpike, Tobin Bridge, Ted Williams/Callahan/Sumner tunnels); Maine Turnpike; NH DOT turnpikes; RI Newport Bridge | 100–103; 90; 117, 118, 120; 218 | Mass Pike: cashless gantries. Maine: plazas and ticket-style pricing. NH: plazas. | The Boston tunnels have hazmat restrictions: show a warning but still price them. |
| **T1-D** | Port Authority NY & NJ; MTA Bridges & Tunnels; NJTA Garden State Parkway; NJ 495; South Jersey Transportation Authority (Atlantic City Expressway) | 122–127; 161–166, 176, 177; 154, 153; 155 | Charge points. Some are one-way: for example the Verrazzano is charged one way and Port Authority crossings are charged New York-bound only. | The Port Authority truck rates depend on axles and time of day (peak, off-peak, overnight) (**verify**). Garden State Parkway: trucks over 10,000 lb are not allowed north of exit 105 (**verify**). The router should never send trucks there, but if a route does use it, the app flags it. **NYC's Manhattan congestion-pricing toll is missing from FHWA**, so add it in Part 1 as an inventory addition. |
| **T1-E** | Delaware River Joint Toll Bridge Commission; Delaware River Port Authority; Burlington County Bridge Commission; Delaware River & Bay Authority | 128, 129, 136–140; 130, 131, 141, 142; 134, 135; 27 | Charge points, mostly charged PA-bound or NJ-bound only (**verify** the direction of each). | Several small bridges have weight limits that ban 5-axle trucks (**verify**). Mark those `trucks-prohibited`, not priced. |
| **T1-F** | DelDOT (I-95 Newark plaza, SR-1); Maryland Transportation Authority (all); Chesapeake Bay Bridge-Tunnel | 28, 29; 91–99; 274 | Charge points; the I-95 express toll lanes (row 98) have time-of-day rates. | The Maryland Transportation Authority publishes one rate table for all its facilities: one adapter covers 9 rows. |
| **T1-G** | Kansas Turnpike; Oklahoma Turnpike Authority; WV Turnpike; Pennsylvania Turnpike Commission secondary roads | 83; 197–206; 288; 214–217, 311 | Kansas and Oklahoma are cashless and charged by entry/exit pair or gantry. WV has three plazas. | Oklahoma's turnpikes are cashless with transponder and plate-billed rates (**verify**). Extend the existing Pennsylvania adapter for the secondary roads. |
| **T1-H** | Florida's Turnpike Enterprise | 46, 47, 49, 50, 54, 56, 57, 61, 63, 64, 339 | Mostly cashless gantries; transponder and plate-billed rates by axle class. | One operator, 11 rows. Florida indexes rates on its own dates (**verify**), so watch its `from` dates. |

### Tier 2: regional and metro (6 parts, 88 rows)

| Part | Operators | FHWA rows | Notes |
|---|---|---|---|
| **T2-A** | NTTA (Dallas North Tollway, President George Bush Turnpike, Sam Rayburn Tollway, Chisholm Trail Parkway, Addison Airport, Mountain Creek, Lewisville Lake); TxDOT/TEXpress managed lanes (LBJ, North Tarrant Express, DFW Connector, I-30); NETRMA Loop 49 | 222, 223, 247, 254, 262, 305, 321; 307, 308, 323, 329; 261 | NTTA prices each gantry by axle count (**verify**). TEXpress lanes use dynamic pricing, and trucks may be allowed at a multiplier (**verify**). If allowed, show a published min–max range (§5.4). |
| **T2-B** | HCTRA (Houston); Fort Bend Grand Parkway; CTRMA (Austin 183A, 290); TxDOT (SH 130, SH 45, SH 45 SE, Loop 1, Camino Colombia); Cameron County SH 550; Camino Real Loop 375 | 224, 246, 248, 252, 253, 257; 324; 256, 331; 255, 258–260, 263; 330; 328 | Each Texas operator has its own rate page. TxTag, EZ TAG and TollTag are interoperable, so one transponder column covers them. SH 130 has a separate truck-rate structure (**verify**). |
| **T2-C** | CFX (Orlando); MDX/GMX (Miami); Tampa-Hillsborough Expressway Authority; FDOT (Sunshine Skyway, Alligator Alley); Mid-Bay, Garcon Point, Osceola Parkway, Pinellas Bayway, Card Sound; Lee County bridges | 48, 53, 58, 59, 301, 303; 45, 51, 55, 62, 315; 52; 30, 44; 32, 43, 60, 33, 31; 40–42 | SunPass and E-ZPass are interoperable in Florida (**verify**). The Miami operator was renamed GMX (**verify**). |
| **T2-D** | Bay Area Toll Authority (7 state-owned bridges); Golden Gate Bridge; Orange County toll roads (73, 133, 241, 261); SR-125; 91 Express Lanes | 8–14; 15; 19–21; 23; 18 | Bay Area bridges charge by axle count, westbound only (**verify**). The 91 Express Lanes use posted time-of-day rates, and trucks may be prohibited (**verify**). |
| **T2-E** | Virginia: Dulles Toll Road, Dulles Greenway, Richmond downtown/Boulevard/Powhite (RMA), Coleman Bridge, Chesapeake Expressway, Pocahontas 895; North Carolina Triangle Expressway; South Carolina Southern Connector and Cross Island Parkway | 279, 280, 272, 277, 276, 275, 281, 282; 193; 219, 221 | Also check the Elizabeth River Tunnels (Norfolk/Portsmouth), which are **missing from FHWA**. Add it in Part 1. |
| **T2-F** | Colorado E-470, Northwest Parkway; Lake Pontchartrain Causeway, LA 1; Mackinac Bridge; Tacoma Narrows, SR 520; Adams Avenue Parkway (UT); Alabama toll roads (American Roads); Hood River and Bridge of the Gods bridges | 26, 25; 87, 317; 104; 285, 316; 268; 1–4; 284, 207 | Also check the **Louisville RiverLink bridges** (I-65 and I-265, KY–IN) and the Washington SR 99 tunnel. Both are missing from FHWA; add them in Part 1. Hood River and Bridge of the Gods have weight and width limits (**verify**). |

### Express lanes where trucks are likely prohibited (19 rows): confirm, do not price

`PROHIB`, FHWA rows 16, 24, 113, 175, 267, 297, 298, 302, 309, 312, 313, 337, 338, 340, 341–345:
- Florida: I-95 Express and I-595 Express.
- Virginia: 495 Express.
- California: I-15 (San Diego), I-680, I-880/SR 237, I-110 and I-10 express lanes.
- Colorado: US 36 and the Denver express lanes.
- Washington: SR 167 lanes.
- Utah: Salt Lake City express lanes.
- Minnesota: MnPASS lanes.
- Houston: the METRO HOV/HOT lanes.
- New York: the Henry Hudson Bridge (parkway, no commercial vehicles).

These are usually HOV/HOT lanes with dynamic prices that ban trucks with 3 or more axles. Each part that meets one
**verifies** the ban on the operator's site. A confirmed ban gets status `trucks-prohibited`, and if a route uses it the
app shows a warning ("Trucks are not allowed on this facility") instead of a price. If trucks turn out to be allowed,
move the row into the nearest Tier 2 part.

The same check applies to express lanes **missing from FHWA**: Georgia Express Lanes, I-66 Express (VA), I-77 Express
(NC) and the C-470/I-25 Express Lanes (CO). Add them in Part 1 with status `trucks-prohibited?`.

### Tier 3: local, recreational and weight-limited (34 rows): only on request

`T3`, FHWA rows 17, 34, 36, 37, 71, 80, 82, 89, 108, 114, 115, 121, 133, 143, 145–148, 156, 174, 189, 190, 195, 213,
225, 269–271, 287, 299, 300, 304, 314, 318.

These are scenic and mountain roads (Seventeen Mile Drive, Pikes Peak, Mt. Washington, Whiteface and others), island
and beach causeways, small river bridges, and private roads. Most can't take a 5-axle truck. They get status `local`:
if a route somehow uses one, the app shows "Local toll, rate not tracked". Price one only if the owner asks for it.

### Out of scope (45 rows)

`OUT`, FHWA rows 5, 105–107, 109, 110, 112, 167, 168, 178–182, 226–245, 289–296, 306, 319, 320:
- Alaska (Whittier tunnel).
- Puerto Rico.
- Every Canada and Mexico border crossing.

They get status `out-of-scope`. The 48-state truck router never needs them for a domestic trip.

### States with no truck-relevant tolls

AZ, AR, CT, ID, IA (except two local bridges), MS, MT, NV (one park road), NM, ND, OR (two bridges), SD, TN, VT
(mountain roads only), WI and WY. Kentucky has only RiverLink (T2-F addition), Georgia only express lanes (PROHIB
addition), Missouri and Nebraska only local bridges.

### What this covers
- **After Tier 1:** every major toll corridor east of the Mississippi plus Kansas and Oklahoma. That is most of the toll
  dollars a long-haul 5-axle truck pays.
- **After Tier 2:** Texas, Florida metros, California, Virginia, the Carolinas and the remaining states.
- **What stays "Rate unavailable":** only Tier 3 local tolls and facilities added later.

---

## 4. Parts in order

| Part | Title | Depends on | Size |
|---|---|---|---|
| **0** | New Jersey 2027 rates (**urgent: take effect 2027-01-01**) | — | S |
| **1** | Framework: adapter layout, statuses, inventory, CI refresh | 0 | L |
| **T1-A … T1-H** | Tier 1 operators (any order; T1-A and T1-B first, they carry the most truck traffic) | 1 | M each |
| **T2-A … T2-F** | Tier 2 operators | 1 | M each |
| **QA** | Nationwide check against corridor routes | Tier 1 at least | M |
| **T3** | Local tolls, one at a time, only on request | 1 | S each |

### Part 0: New Jersey 2027 rates (do before Jan 1)
- Add the NJTA 2027 class schedules to `NJ` in `sources.mjs` as a new version from `2027-01-01T00:00:00-05:00`. Set
  `to` on the 2026 version.
- Run the build and add fixtures: at least one class 5 example for peak, off-peak and cash, taken from the official
  2027 schedule or calculator.
- Update the "Known limitations" line in `docs/TOLLS.md` that says the NJ 2027 rates are not loaded.

### Part 1: Framework (one session, careful; use the stronger model)

Split and generalize so that each later part only adds one adapter file and its fixtures.

1. **One adapter per operator.** Move each operator out of `build.mjs` (557 lines, over the 300-line rule) into
   `scripts/tolls/ops/<operator>.mjs`. Each adapter exports
   `{ id, operator, region, fhwaIds, sources, versions(), build(cache) → facilities[] }`.
   - `build.mjs` becomes a runner: it loads every adapter and writes the region files, `index.json` and the coverage
     file.
   - Ohio, Pennsylvania and New Jersey move with byte-identical output (prove it by comparing the generated JSON
     before and after).
2. **Statuses.** Extend the facility status (`src/tolls/types.ts`, coverage file) from `verified | pending` to
   `verified | pending | trucks-prohibited | local | out-of-scope`.
   - The build reads `docs/tolls-tiers.json` and writes `tier` and `part` into `docs/tolls-coverage.json`.
   - UI text: a `trucks-prohibited` facility on the route shows a warning, `local` shows "Local toll, rate not
     tracked", and `out-of-scope` is never shown.
3. **Inventory additions.** Add an `extra` list for facilities missing from FHWA. Each entry has an id like `X-1`, an
   operator, a source and a tier:
   - NYC congestion-pricing zone (T1-D)
   - Elizabeth River Tunnels (T2-E)
   - Louisville RiverLink (T2-F)
   - SR 99 tunnel, Seattle (T2-F)
   - Georgia Express Lanes, I-66 Express, I-77 Express, C-470/I-25 Express Lanes (PROHIB)
   - newer Texas and Florida segments found during their parts

   Also mark FHWA rows that have since closed or been renamed, with a note.
4. **Vehicle classes.** Add a normalizer `scripts/tolls/classes.mjs` that turns each operator's class scheme (by axles,
   by axles and height, by weight) into the app's `axles: 2..7` (plus `high-profile` where Pennsylvania-style height
   classes exist). A 5-axle tractor-trailer must map to exactly one class per operator; a fixture test enforces this.
5. **Transponders and payment.**
   - Add a per-facility `accepts: string[]` list (e-zpass, sunpass, txtag, peach-pass, fastrak, k-tag, pikepass,
     nc-quickpass, good-to-go, …) and a `columns` map from payment method to the published rate column.
   - Add a setting, "My transponder" (default E-ZPass), to the toll settings (`ep:tolls:v1`). Where the transponder
     isn't accepted, the plate-billed (pay-by-mail) rate applies.
   - Unit test for column selection.
6. **Pricing kinds.** Add `pricing: 'fixed' | 'time-of-day' | 'dynamic'` to facility versions. `dynamic` stores the
   published minimum and maximum (or the posted schedule). The estimate shows a range, and ranking uses the minimum as
   a lower bound, like today's "at least" logic (§5.4).
7. **Geometry helper.** `scripts/tolls/osm.mjs` fetches interchange and gantry positions for a facility from the
   public Overpass API and caches the replies in `.cache/tolls/osm/` (git-ignored, build-time only, never from the
   app).
   - It returns `motorway_junction` nodes with `ref` (exit number) and `highway=toll_gantry` / `barrier=toll_booth`
     nodes inside a bounding box.
   - Use the Valhalla tracing the Ohio adapter uses only where OSM exit numbers are missing.
   - Respect Overpass usage limits: at most one request every few seconds, and only during the build.
8. **Region files.** Split the output into regional files so a route downloads only what it needs: `northeast`,
   `midatlantic`, `midwest`, `southeast`, `florida`, `texas`, `plains`, `west`. `src/tolls/load.ts` already loads by
   bounding box. Keep each file under about 300 KiB gzip.
9. **Report.** `build.mjs` prints one line per operator, like
   `OK ohio 2026,2027,2028 fixtures 6/6` or `FAIL indiana: source changed / parse error …`. The exit code is non-zero
   on any FAIL, unless `--allow-fail=<op>` is given.
10. **CI.**
    - Add `.github/workflows/tolls-refresh.yml`: cron on Dec 10, Jun 10, Jan 2 and Jul 2, plus manual dispatch. It
      installs `poppler-utils`, runs the refresh and tests, and opens a PR with the report as its body if the output
      changed. It uses the default `GITHUB_TOKEN` and needs no secrets.
    - Add `tolls-watch.yml` (monthly) for the hash check (§2).
11. Update `docs/TOLLS.md` ("Refreshing the tariffs", coverage table generated from the coverage file).

Acceptance:
- The Ohio, Pennsylvania and New Jersey output is unchanged.
- All existing toll tests pass.
- There is a new unit test each for statuses, class mapping, column selection and dynamic-range ranking.
- The workflow passes on manual dispatch.

### Tier parts (T1-A … T2-F): the same steps each time

1. **Research (on the cheaper model, about 15 minutes).** For each operator in the part, fill in its entry in the
   adapter's `sources`:
   - official schedule URLs;
   - format (PDF, HTML, CSV/JSON, calculator only);
   - effective dates (current and announced next);
   - class scheme and the 5-axle class;
   - payment columns and accepted transponders;
   - direction of charge;
   - truck restrictions.

   Confirm or correct every **verify** in §3. If a site blocks automated downloads, say so and stop that operator (see
   §6.3).
2. **Adapter.** Write `scripts/tolls/ops/<op>.mjs`. Parse the official document into the existing compact format: a
   `rates[entry][exit]` cents array for ticket roads, or point rates for gantries, bridges and tunnels. Place
   interchanges and points with `osm.mjs`.
3. **Fixtures.** Add 2–3 official examples per operator to `tests/unit/tollTariff.test.ts` (and one matching case per
   facility kind to `tollMatch.test.ts`), copied from the operator's calculator or printed schedule. Write the source
   and date in a comment.
4. **Route check.** Pick one real route per operator, saved as a fixture Valhalla response (never call the live
   router in tests). Check that its toll runs match and price.
5. **Docs.** Update the coverage table in `docs/TOLLS.md` and tick this file.

Done when every row of the part is `verified`, `trucks-prohibited` or explicitly deferred in `docs/DECISIONS.md` with
a reason.

### Part QA: nationwide check
- Make 12 corridor fixtures (saved router responses):
  - NJ → Chicago
  - Boston → NYC
  - NYC → Washington DC
  - Philadelphia → Pittsburgh
  - Chicago → Indianapolis
  - Kansas City → Wichita
  - Oklahoma City → Tulsa
  - Dallas → Houston
  - Austin → San Antonio (SH 130)
  - Miami → Orlando
  - San Francisco Bay crossing
  - Norfolk → Richmond
- For each, compare the app's 5-axle total with the operators' own calculators summed by hand. Record both in
  `docs/TOLLS.md`. Any difference over $1 per facility must be explained or fixed.
- Add a Playwright check that the toll panel shows a priced total for the corridor fixtures, with all network mocked.

---

## 5. Data model notes

### 5.1 Facility kinds (unchanged)
- `ticket`: a closed system, priced from the entry interchange to the exit. Examples: the Ohio, Pennsylvania and
  Indiana turnpikes, and the NY Thruway where pricing is by entry and exit.
- `point`: one charge where the route crosses a location in a direction. Examples: bridges, tunnels, open-road
  gantries and barrier plazas.

Open systems with many gantries (Illinois, Florida, Texas, Mass Pike) are many `point`s. That's simpler and already
supported.

### 5.2 Versions
Every version has `from`/`to` in the operator's local time zone, as today. An announced future version is loaded as
soon as it's published. The refresh never deletes a version still in force.

### 5.3 Restrictions
Add an optional `restrictions` field to facilities: `{ trucksProhibited?, maxWeightLb?, maxHeightIn?, hazmat? }`. The
UI warns when a 5-axle truck (default 80,000 lb, 13 ft 6 in) breaks a limit.

### 5.4 Dynamic pricing
Where trucks are allowed on dynamically priced lanes:
- Show "≈ $min–$max (price varies)".
- The route total becomes a range.
- Ranking uses the provable bound (as in `rank.ts` today).

Never invent a "typical" value.

---

## 6. Rules for agents

### 6.1 Scope
- One part per session. Do not start the next part.
- Do not change matching or ranking logic (`match.ts`, `rank.ts`, `economics.ts`) outside Part 1. If a part needs a
  change, log it and stop.
- No new runtime dependencies. Build-time tools are `curl` and `pdftotext`; add a Node package only if a source can't
  be parsed otherwise (log it in `docs/DECISIONS.md`).

### 6.2 Accuracy
- Copy fixture values from the official site, never from memory.
- When a schedule is ambiguous (class definitions, which column applies), record the reading you chose in the
  adapter's `notes` and in `docs/DECISIONS.md`.
- If the 5-axle rate can't be determined from official material, leave the facility `pending`. A missing rate is
  better than a guessed one.

### 6.3 Blocked sites
If an operator's site refuses automated downloads (Indiana today), do not work around the block. Do this instead:
1. Write the exact URL(s) into `sources.mjs` with `manual: true`.
2. Make the adapter read the file from `.cache/tolls/<op>/<name>` when it's there.
3. Add a line to the refresh report: `MANUAL indiana: download <url> to .cache/tolls/in/…`.

The owner downloads the file in a normal browser. The CI refresh skips manual sources and lists them in the PR body.

### 6.4 Network in tests
- Never call operators, Overpass or Valhalla from unit or e2e tests. Use fixtures.
- Downloads happen only in `build.mjs --refresh`.

---

## 7. Cost and effort (rough)

| Phase | Sessions | Notes |
|---|---|---|
| Part 0 | 1 short | One version and a few fixtures. |
| Part 1 | 1–2 | The only large coding part. Use the stronger model. |
| Tier 1 | 8 | One per part; T1-A (Thruway) and T1-D (NYC crossings) are the biggest. |
| Tier 2 | 6 | T2-A/T2-B (Texas) have many gantries but simple tables. |
| QA | 1 | |
| **Total** | **about 17–18 sessions** | Then about 1 hour of owner review twice a year, plus the occasional one-adapter fix session. |

Expected failure modes to plan for:
- an operator changes its PDF layout, which breaks one adapter;
- a site starts blocking bots (→ §6.3);
- a renamed or new facility in OSM leaves a run "unidentified".

Each of these is a small, one-operator session.

---

## 8. Keeping token use low

1. **Small context.** Each session reads only `CLAUDE.md`, `docs/TOLLS.md`, this plan's §1, §5 and §6, its own part's
   rows in §3, and **one** existing adapter as a template. It doesn't read the whole repo.
2. **Cheaper model for routine parts.** Use the stronger model only for Part 1, QA and any matching change.
3. **Research in a file.** The research step writes its findings into the adapter's `sources` entry, so a follow-up
   session never repeats the web research.
4. **The scripts do the refresh.** The CI refresh is deterministic; AI is involved only when an operator FAILs.
5. **Copy-paste session prompt:**

   > Do Tolls Part `<id>` from `docs/TOLLS_NATIONWIDE_PLAN.md`. Read only CLAUDE.md, docs/TOLLS.md, plan §1, §3
   > (your part's row), §5, §6, and `scripts/tolls/ops/ohio.mjs` as a template. Follow "Tier parts: the same steps
   > each time". Stop after committing and report what is verified, prohibited or deferred.

6. **Fix-a-broken-operator prompt:**

   > The toll refresh reported `FAIL <op>: <message>`. Read `scripts/tolls/ops/<op>.mjs`, its fixtures and its
   > source URLs. Fix only that adapter so the new official schedule parses and the fixtures (updated from the
   > official source) pass. Do not touch other operators.

---

## Status

| Part | Title | Rows | Status |
|---|---|---|---|
| 0 | New Jersey 2027 rates | 4 | ☐ |
| 1 | Framework: adapters, statuses, inventory, CI refresh | — | ☐ |
| T1-A | NY Thruway + NY bridges | 15 | ☐ |
| T1-B | Indiana Toll Road, Illinois Tollway, Chicago Skyway | 7 | ☐ |
| T1-C | New England (Mass Pike, Boston crossings, Maine, NH, Newport) | 9 | ☐ |
| T1-D | NYC crossings, Garden State Parkway, Atlantic City Expressway, NYC congestion pricing | 17 + 1 | ☐ |
| T1-E | Delaware River bridges, Delaware Memorial Bridge | 14 | ☐ |
| T1-F | Delaware, Maryland, Chesapeake Bay Bridge-Tunnel | 12 | ☐ |
| T1-G | Kansas, Oklahoma, WV Turnpike, PA secondary roads | 17 | ☐ |
| T1-H | Florida's Turnpike | 11 | ☐ |
| T2-A | Dallas–Fort Worth | 12 | ☐ |
| T2-B | Houston, Austin, other Texas | 16 | ☐ |
| T2-C | Florida expressways and bridges | 22 | ☐ |
| T2-D | California | 13 | ☐ |
| T2-E | Virginia, Carolinas | 11 + 1 | ☐ |
| T2-F | Colorado, Louisiana, Michigan, Washington, Utah, Alabama, Oregon–Washington bridges, RiverLink | 14 + 2 | ☐ |
| PROHIB | Express lanes: confirm truck bans | 19 + 4 | ☐ |
| QA | Nationwide corridor check | — | ☐ |
| T3 | Local tolls (on request) | 34 | — |
| OUT | Alaska, Puerto Rico, border crossings | 45 | n/a |
| ✔ | Ohio, Pennsylvania, New Jersey turnpikes (already verified) | 10 | ☑ |
