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
| 3 | T1-A | NY Thruway and NY bridges | Worker | ◐ | Thruway: 10 rows verified (157, 158, 169, 183–188); 159 Mario Cuomo Bridge + Spring Valley pending (NEEDS LEAD); NYSBA 160, 170–173 not started. Later parts may go ahead |
| 4 | T1-B | Indiana Toll Road, Illinois Tollway, Chicago Skyway | Worker | ☐ | |
| 5 | T1-D | NYC crossings, Garden State Parkway, Atlantic City Expressway, NYC congestion pricing | Worker | ☐ | |
| 6 | T1-C | New England (Mass Pike, Boston crossings, Maine, NH, Newport) | Worker | ☐ | |
| 7 | T1-E | Delaware River bridges, Delaware Memorial Bridge | Worker | ☐ | |
| 8 | T1-F | Delaware, Maryland, Chesapeake Bay Bridge-Tunnel | Worker | ☐ | |
| 9 | T1-G | Kansas, Oklahoma, WV Turnpike, PA secondary roads | Worker | ☐ | |
| 10 | T1-H | Florida's Turnpike | Worker | ☐ | |
| 11 | PROHIB | Express lanes: confirm truck bans | Worker | ☐ | |
| 12 | QA | Nationwide corridor check | **Lead** | ☐ | |
| 13 | T2-A | Dallas–Fort Worth | Worker | ☐ | |
| 14 | T2-B | Houston, Austin, other Texas | Worker | ☐ | |
| 15 | T2-C | Florida expressways and bridges | Worker | ☐ | |
| 16 | T2-D | California | Worker | ☐ | |
| 17 | T2-E | Virginia, Carolinas | Worker | ☐ | |
| 18 | T2-F | Colorado, Louisiana, Michigan, Washington, Utah, Alabama, Oregon–Washington bridges, RiverLink | Worker | ☐ | |
| 19 | QA-2 | Repeat the corridor check with Tier 2 corridors (Dallas → Houston, Austin → San Antonio, Miami → Orlando, Bay Area, Norfolk → Richmond) | **Lead** | ☐ | |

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
- **T1-G**: Extend the existing Pennsylvania adapter for the PA secondary roads; don't write a new one.
- **T1-H**: Record Florida's real indexing effective dates; don't assume Jan 1.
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
- **T2-A**: Confirm whether 5-axle trucks are allowed on the TEXpress lanes. If yes, model them as dynamic pricing with
  the published min–max.
- **T2-D**: Confirm the truck bans on the 91 Express and Bay Area express lanes, and record the charged direction of
  each Bay Area bridge.
- **T2-E**: Also cover the Elizabeth River Tunnels (inventory addition).
- **T2-F**: Also cover Louisville RiverLink and the Seattle SR 99 tunnel (inventory additions).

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

**T1-A (2026-12-14): Thruway done; ⏸ for two items. Later parts may go ahead.**
- **NEEDS LEAD: a third rate column in a pay rule.** The Mario Cuomo Bridge (charged southbound) and the Spring Valley
  commercial gantry (charged northbound) charge trucks three rates: NY E-ZPass peak, NY E-ZPass off-peak, and non-NY
  E-ZPass / Tolls by Mail. A `PayRule` holds two (`key` and `offPeak`). Both are in
  `scripts/tolls/ops/ny-thruway.mjs` as `pending` charge points (positions and directions verified). To price them,
  `types.ts`/`tariff.ts` need e.g. an agency rule that carries its own peak/off-peak pair. Rates: GMMCB
  `https://thruway.ny.gov/sites/default/files/2025-07/gmmcb-toll-charts.pdf` (2026 and 2027 tables; 5H 2026: NY peak
  $70.32, NY off-peak $35.16, non-NY $123.06), Spring Valley in `gantry-rate-toll-charts.pdf` (5H current: $14.18 /
  $7.09 / $24.82). The peak hours are not in either PDF: find them on thruway.ny.gov (incentive pricing pages:
  `2026-incentive-tolls-charts.pdf`).
- **NEEDS LEAD (router/matcher): maneuver-level toll flags.** Valhalla marks a whole maneuver as tolled; after Thruway
  exit 16 the 220 km NY 17 maneuver becomes an "unidentified" toll stretch
  (`tests/fixtures/valhalla-bronx-syracuse.json`, `tests/unit/tollNyThruway.test.ts`). Probably needs edge-level toll
  data or trimming flagged runs at the ramp.
- **Still to do (worker): NY State Bridge Authority** (FHWA 160 Newburgh-Beacon, 170 Kingston-Rhinecliff, 171 Rip Van
  Winkle, 172 Mid-Hudson, 173 Bear Mountain). New adapter `ops/nysba.mjs`, region `northeast`. Truck rates:
  `https://www.nysba.ny.gov/toll-rates-commercial-vehicles` (the main page lists E-ZPass and Tolls by Mail per class,
  "as of May 1, 2023"; check for a newer schedule). Confirm the charged direction of each bridge on the NYSBA site, and
  find official bridge positions (no NYSBA feed seen; the Thruway adapter's Valhalla `/locate` heading approach works
  for bearings). Do the NYSBA rates differ by E-ZPass issuer? If they need three columns, same NEEDS LEAD as above.
- **Done:** `scripts/tolls/ops/ny-thruway.mjs` (+ `ny-thruway-fares.mjs`): 2024 and 2027 versions, 18 official
  fixtures (calculator 2026-12-14 and the 2027 tables); route checks in `tests/unit/tollNyThruway.test.ts`. The
  calculator can be scripted (ASP.NET form at `https://tollcalculator.thruway.ny.gov/index.aspx`; class 5H = "over
  7'6\"", axle option value 7). The northeast region file is 786 KiB (161 KiB gzipped), most of it the 78×78
  Thruway pair table.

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
  column). Time bands: `timeBands` with `offPeak.agencies: ['*']` for any transponder, `peak.weekends` for weekend bands.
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
  and the guessed URLs `https://www.njta.gov/document/2027-turnpike-class-N-N-axle-trucks/` return 404.
- Official statement (2027 Budget in Brief, Dec 2026): 3.0% toll indexing takes effect 2027-01-01. Do **not** multiply
  2026 rates by 1.03: NJTA rounds per entry/exit pair, and the app uses only published tariffs.
- To finish: find the new document links on that page (or via
  `https://www.njta.gov/wp-json/wp/v2/10up_doc_manager?search=turnpike+class+5`). Then add a `2027` entry to
  `SRC.versions` in `scripts/tolls/ops/new-jersey.mjs` (classes 2–6, `from: 2027-01-01T00:00:00-05:00`, `to: null`).
  The 2026 version already ends at that time. Add class 5 fixtures (peak, off-peak, cash) from the official PDF to the
  adapter's `fixtures`, run `node scripts/tolls/build.mjs --refresh --only=new-jersey` (the report should say
  `NEW 2027 …` and `fixtures 6/6`), and update the NJ line in `docs/TOLLS.md` "Known limitations".
- Until then trips dated on or after 2027-01-01 show NJ charges as "Rate unavailable" (status expired), not a wrong price.
