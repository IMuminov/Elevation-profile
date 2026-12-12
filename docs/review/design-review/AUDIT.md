# Independent audit of the Design Review Plan (Parts 0–9)

I audited `claude/kind-cerf-82zuov` at `46f017d`, which is the same commit as `origin/main`, on 2026-12-12. I checked it against `docs/DESIGN_REVIEW_PLAN.md`.

Method: I read every Part's diff against the plan's steps and "Done when" lines. I ran the full test gates myself. I looked at walkthrough screenshots at 1440 × 900 in the default night scheme. I re-checked the most serious findings in the code by hand.

## 0. Verdict

All ten status rows say "done". That is **mostly true for Parts 1–5 and 9, thin for Part 6, and loose for Parts 7–8**. The test gates are green or close to it. The bugs that remain are in the things the tests do not exercise: logged-out and error states, the night versions of schemes, touch input, and wide screens.

Deviations were usually logged honestly. The clear exceptions are Part 6, which has no DECISIONS entry at all, and several Today-page changes from Part 7.

| Gate | Result (my own run) |
|---|---|
| `npm run check` | **Pass.** lint 0 errors / 3 warnings (`console.log` in `walkthrough.mjs`); typecheck clean; **927/927 unit tests**; build OK |
| Full e2e (300 tests, both projects) | **271 passed, 6 failed, 23 skipped** (skips are network-only or project-gated, all legitimate) |
| e2e failures | All 6 are the "known failures" the session logs list: `fuel.spec` "each load is estimated once" (desktop and mobile), `fuel.spec` "the bot keeps the estimates" (mobile), `ipad.spec` toll comparison ×2, `trips.spec` iPad two panes (mobile). **None were fixed during the redesign;** they have been carried forward since Part 1. |
| `any` / `@ts-ignore` added | None |
| Modules > 300 lines touched | `tripController.ts` 370 → 417 (logged), `main.ts` 292 → 309, `profilePanel.ts` 490, `profileChart.ts` 463 (already over before the redesign) |

---

## 1. Confirmed bugs (I verified each in the code myself)

| # | Severity | Where | What |
|---|---|---|---|
| B1 | **High** | `src/today/page.ts:219`, `src/loads/service.ts:85-88` | **Today never shows "Log in" and never reports a failed bot read.** `failed` is set only if `deps.loads()` throws. But `svc.ready()` never throws: logged out it returns `[]`, and fetch errors are caught inside the service. The default page then shows a normal-looking empty Today: "No live or upcoming load", $0 tiles and "Nothing needs attention". This breaks CLAUDE.md rule 8: no toast. |
| B2 | **High** | `src/today/page.ts` | **Today never re-reads the bot.** It has no poll, no `visibilitychange` handler and no `svc.subscribe`. `ready()` fetches only when nothing is cached. The old default page (Loads) polled. A driver who reopens the app sees loads as they were at the last Money visit or at app start. |
| B3 | **Medium** | `src/styles/tokens.css:696` vs `:75` etc. | **"Classic grade colours" does nothing to the five steepness colours at night.** `[data-scheme][data-theme='dark']` (specificity 0,2,0) beats `[data-grades='classic']` (0,1,0). Only climb and descent switch. The e2e checks day only. |
| B4 | **Medium** | `src/styles/today.css:28` | **The $/so'm pill uses a hard-coded `color:#fff` on `--c-primary`.** Contrast is **1.78:1** on the default night scheme (white on amber; plainly visible in my 1440 screenshot), and 1.17:1 on Ink night. It should use `--c-on-primary`, which Part 9 created for exactly this. The bug came in with the so'm commit after Part 9. |
| B5 | Medium | `src/money/rateDots.ts:28-32` | **The month break-even on G3 is weighted wrongly.** It weights each week by all its loaded miles, but each week's break-even is costs ÷ miles of the loads *with fuel* only (`ledger.ts:155,178`). The correct combination is Σcosts ÷ ΣfuelMiles. Weeks with loads waiting for fuel are over-weighted. The unit test only checks the formula as written. |
| B6 | Medium | `src/chart/tooltip.ts:36-39` | **Chart tooltips don't work on touch.** A tap fires `focus` (show) and then `pointerleave` (hide) at once. On a phone, unlabelled marks on G3, G4 and G5 can't be read. This is a phone-first app. |
| B7 | Medium | `src/trip/dayChart.ts:63-66` | **An overnight stop is never "held".** "Held ≥ 2 h" is measured on the piece cut to the day (`timeline.ts:36`), not on the whole stop. For example, 22:30–01:00 becomes two "stopped" pieces. There is no test for this. |
| B8 | Low | `src/money/waterfall.ts`, `finance-page/netChart.ts` | On Month, the G1 average and the screen-reader "over N weeks" count a week split across two months as two weeks. |
| B9 | Low | `src/config.ts:290` | An orphaned JSDoc comment; the constant it described was deleted in Part 5. |
| B10 | Low | `src/trip/tripSections.ts:50-57` | The "Driving modes" screen still shows five colour swatches (`--tl-*`) that key a ten-colour strip G7 removed. The legend now keys nothing. |

## 2. Accessibility and contrast

- The generator's and the unit test's 4.5:1 check covers text on bg, card, panel and field only. It does **not** check `--c-field-hover`, `--c-primary-soft`, `--c-warn-bg` or `--c-bad-bg`. These surfaces fail and are in use:
  - muted text on primary-soft (the selected route card): Night cab 4.33, Ink night 4.05;
  - muted text on warn-bg: Night cab 4.45;
  - bad or primary text on warn-bg in the ahead banner: 4.04–4.49 in Road sign, Carnival and Paper night.
- **Carnival's climb (magenta) and descent (teal) merge under deuteranopia**: ΔE 15 by day and **5 by night**. This fails Part 9 step 6's "opposed hues" rule for exactly the users it was written for.
- The ▲/▼ marks for Ink (step 6) exist only in the legend chips, not on the strip. This is unlogged.
- The G3 and G4 hit targets are 44 px but overlap at real densities: about 15–16 marks on a phone puts centres about 17 px apart.
- The G2 waterfall bars are hover-only, not focusable.
- `.tr-dc-plots` is a focusable `div` with `aria-label` and no role.
- `schemes.spec.ts` runs axe on the top-level views only. Pushed screens, sheets, the Elevation view and the ahead cards are never checked in any scheme.
- The intervals screen's light-mode axe check (Part 2 "Done when") was never added.

## 3. Part by part

### Part 1 — D1 week names, D2 covered screens: **Done, solid**
- D1 is fixed at the root: `weeks.ts:101` takes the Monday of both dates. The unit tests cover Mon–Sun and a year end. The Saturday e2e checks run on phone, iPad and Fill-ups. Every week-naming path goes through `weekLabel`, including the new Today page. There is no D1-style regression.
- D2 is still in place at HEAD (`native.css:14-15`). The hit-test e2e is real and still meaningful after G7, because `.tr-p` is still rendered.
- Gaps:
  - The Finance pushed screens (Month detail) named in §1.3 were never tested.
  - The "Done when" walkthrough evidence was never committed.

### Part 2 — Readability: **Done; part of it has decayed since**
- Done as asked: D3 cards (by container query at **640 px**, not `WORKSPACE_MIN_WIDTH` = 600; the reason is logged, but the change of number is not named), the D4 interim, the 8 px mileage bar with the separator fixed, the waiting chip with "so far", and "Waiting for GPS".
- Decay:
  - **The README pictures are stale again.** `docs/img/mobile.png` shows the old five-tab Loads·Map·Elevation·Fuel·Finance bar in Paper colours, the exact defect §1.4 #8 was meant to fix. Parts 8 and 9 never retook them.
  - `docs/PROGRESS.md:173`: the stale `loads.spec` note is still an open `[ ]`, although the log says it was dealt with.
  - Today (Part 7) re-implements `waitingText` inline with different wording ("2 waiting for fuel" vs "2 loads waiting for fuel").
  - `.week-wait` is dead CSS.

### Part 3 — Chart kit, G1, G2: **Done; well tested; some rule bends**
- The kit is pure and properly unit-tested. The edge cases are handled: zero span, NaN ticks, negatives, a loss below zero, largest-remainder rounding.
- G1 has keyboard support (roving tabindex, arrows, Home and End).
- The G2 e2e "rows sum to hero" check genuinely parses and sums the rows.
- Deviations:
  - The waterfall's net bar is coloured `--c-ok`/`--c-bad`, which §2.3 says are "status only, never a series". It is logged, but the reason is thin.
  - G1 shows **6 columns at 360 px** (the plan says 8–12); the log only mentions 390 px.
  - The magic numbers `0.6` and `56` in `page.ts:190` are not in `config.ts` (rule 4).
  - `CHARTS.gapPx` and `CHARTS.waterfallBarPx` are dead config; the CSS hard-codes `2px` and `14px`.
  - `--viz-pos` is defined and never used.
- **"Not in the net yet"** is a single blended plug. It adds back a waiting load's gross after cut, and takes away a no-rate load's costs, in one number printed as "− $X". In my 1440 shot it reads **"− $3,872"**: larger than every real cost combined, and it looks like a cost. It is arithmetically exact but misleading. It should be split into two rows.
- The week waterfall is hidden when gross is 0, so a week where every load lacks a rate shows no cost breakdown.
- In the load sheet the cents are not reconciled, so the rows can be off from the net by $0.01.

### Part 4 — G3, G4, G5: **Done; one money bug**
- Every chart has its empty state. G4's switch to odometer intervals is logged and well reasoned.
- **G1 has no empty state** (one week draws one column), although the log says "every chart".
- B5 (break-even weighting) is a real bug in money arithmetic.
- The plan's `receiptRetailPerGal` field never existed. This is a plan error and harmless.
- `LEFT_PCT = 12`, the 0.22 headroom and the −18 px label offset are not in `CHARTS`.
- The window/grouping code in `netChart.ts` and `rateChart.ts` has no unit tests.

### Part 5 — G6, G7, G8: **Done; good quality**
- G6 rounds the same way as the table. G7 has exactly three classes, a visible key, stop numbers, and a shared time axis. G8 tokens are read from computed style and repaint on `ep:theme`. `gradeColor.ts` is deleted, leaving one signed encoding. The grade literals are gone from `trips.css`.
- Problems:
  - B7 (overnight "held") and B10 (an orphaned legend).
  - Magic numbers in `dayChartView.ts`: a 30 m altitude floor, a 10 mph speed floor, key steps of 1/48 and 1/8, 0.025, and 1.5×.
  - The grade strip paints *inside* the bottom 10 px of the plot (logged), so it can cover a low point.
  - `buildGradeGradient` is kept with its test but is no longer used by the app: dead code.
- **In my 1440 screenshot of the day, the altitude strip is a flat line labelled "3,611 ft" with no area.** That may be the synthetic track, but nobody checked it.

### Part 6 — Wide screens: **Under-delivered, unlogged, unverified**
- The whole commit is **28 lines of CSS**. It has **no DECISIONS.md entry**, although it deviates heavily from the plan.
- The plan's three panes (list · detail · charts) were built nowhere:
  - Days: the detail splits into two columns at ≥ 760 px.
  - Finance Week: two columns.
  - Loads: only the max-width cap was raised, and Part 8 then deleted that page, so the change is dead.
- The `calc(100dvh − …)` heights were retuned, not removed. The 300–360 px master column is unchanged and **its rule is duplicated** (`native.css:147` and `:155`). `workspace.css` and `finance.css`, both named in the plan, were not touched.
- **The "~70 characters" measure exists only as a comment** (`native.css:153`); there is no rule behind it.
- "Done when, at 1440 × 900, ≤ 25 % blank" **fails in my screenshots**:
  - Money · Week: the master list is 4 rows tall in a 900 px column.
  - Trips · Day: the day list is 1 row.
  - Today: content is centred in about 730 px, with about 300 px of empty margin on the left and the "Today" title out of line with the content.
  - **G1 at full width puts 4 columns in the right third of a 940 px chart; about 70 % of the chart is empty.**
- Nothing in the repo supports the log's "Checked at 1440 × 900". `polish.spec.ts`'s largest viewport is 1194 px, and no spec checks any wide layout.

### Part 7 — Today: **Built; the edge states are broken**
- Good: the pure `attention.ts` covers all three kinds (no rate, waiting for fuel, statement differences), with tests. The progress meter comes from the tracker, with a fallback to times. Today is the default tab.
- B1 and B2 above.
- **Not built as specified, and not logged:**
  - "Open route" is "Open load" and goes to Money, not to the route.
  - There are four week tiles instead of "net so far of gross" and "fuel this trip".
  - Attention rows all open the Money page, not the load or the statement, although `MoneyPage.showLoad` exists.
- **Re-renders:**
  - With GPS live and no rated live load, every progress tick (about 1 Hz) rebuilds the whole body.
  - A 30 s timer also rebuilds it.
  - Each rebuild destroys keyboard and screen-reader focus, including on the currency switch.
- Telegram: links now open Money (logged in Part 8). But the login cleanup's `replaceState(… pathname)` strips `tab`, so a reload lands on Today. The e2e title "Telegram login links still open Loads" now asserts Money.
- In the 1440 screenshot the live card shows **"Per hour $2,285.21/h"** next to "planned $69.33/h", and **724 mi on Today vs 780 mi** for the same load on Money. The cause: earned comes from route progress, the hours from the pickup time, and the miles from the route rather than the load. Part of this is the sample data, but the two pages disagree on miles for one load, and a near-zero divisor yields absurd rates.

### Part 8 — Navigation: **Done in substance; loose ends**
- Good:
  - `resolveTab` is pure and safe against prototype keys, and tested.
  - The URL rewrite keeps `debug` and `r=`. `?tab=elevation` still opens Elevation.
  - The Trips items were moved, not copied. The Loads page modules were deleted.
  - The service has a single poll and shares in-flight reads.
  - The e9765d6 resize redraw has no loop.
- Money polls every 30 s, and each poll emits "updating" and then "updated". **Each emit rebuilds the whole Money body**, so focus and scroll are lost twice a minute while Money is open.
- §1.4 #3, "same facts in two places", is **only half solved**:
  - The loads are listed once now.
  - Fill-ups are still in Trips and again as costs in Money.
  - Today's four tiles repeat the Money hero.
- **Dead code and stale text:**
  - CSS: `.week-card`, `.week-figures`, `.week-loads`, `.week-net`, `.week-wait`, `.fin-btn.fin-icon` (`loads.css:14-31`).
  - The `finance/mount.ts` module is imported by nothing.
  - Comments still say "Loads page" and "Fuel page"; `calibScreen.ts:1` points to "Trips → Recorded" for a screen that lives in Settings.
- `?tab=Loads` (capitalised) silently goes to Today; there is no test.

### Part 9 — Tokens and schemes: **Done well; two real bugs**
- Good:
  - `tokens.css` is **byte-identical** to the output of `scripts/make-tokens.mjs`.
  - Every §2.4 hex value matches. The one exception, Carnival day ok `#086b42`, is logged.
  - Text and muted text pass 4.5:1 on page and card in all 10 sets; `--c-on-primary` passes everywhere.
  - Old `ep:theme` values still work, and scheme changes repaint the route and the charts.
- B3 and B4 above, plus the §2 contrast gaps.
- **No test checks that the generator and the CSS agree.** A hand edit to `tokens.css` would go unnoticed.
- **Theme flash:** there is no inline script in `index.html`. Every non-default scheme, and night mode, flashes Instrument day on load. `<meta name="theme-color">` is fixed at `#1565c0`, so the browser bar stays bright blue at night.
- Literals that are left and not logged:
  - `tolls.css:16 #f29900`
  - `comparisonPanel.ts:119-121` (the uPlot series ignore tokens)
  - `overview.ts:45`
  - `--c-start` and `--c-end`, which are the same green and red in every scheme, Ink included
- DECISIONS says the route is "violet in Carnival". By day it is the same `#1a73e8` blue as every other scheme.
- "Full palette" for Carnival means three `viz-*` tokens; no scheme defines more.
- The default night pair (amber against salmon) is a weak diverging pair: ΔE 28 under deuteranopia.
- The log admits iPad and desktop were never looked at. That is true, and my desktop shots show the B4 pill.

### Off-plan commits merged during the redesign
- **The live money counters** and **the $/so'm switch** are logged and pure+tested, with URLs in config, `fetchJson` with a timeout, and a toast on failure.
  - The switch introduced B4.
  - It passes no abort signal.
- **The update toast** is not logged and has no test. As a bug fix that is acceptable.
- **Calibration in the background** is logged and unit-tested.

---

## 4. Process findings

1. **The "Done when" evidence was never committed for any Part.** The walkthrough writes to a temporary folder. Every "checked at …", "looked at …" or "shots show no overlap" claim in the log cannot be verified, and the Part 6 one is contradicted by what I saw.
2. **The six known e2e failures were carried through nine sessions without anyone fixing them.** Each Part treated "known failure unchanged" as passing. Two of them, the toll comparison tests, are not flakes.
3. **The tests check daytime scheme colours and top-level views only,** so the bugs hid at night, in pushed screens and on touch. The checks need to reach those states.
4. Magic numbers keep leaking into view modules (Parts 3, 4, 5), contrary to CLAUDE.md rule 4. No step checks for this.
5. DECISIONS coverage: Parts 2, 3, 4, 5, 7, 8 and 9 have entries. **Parts 1 and 6 have none.** Part 1 needed none; Part 6 needed one badly.

## 5. Suggested fix list, in priority order

1. **Today:** show a logged-out or error state (expose `status` from the service and act on it, with a toast). Subscribe to the service, and refresh on `visibilitychange` and on a poll while open. (B1, B2)
2. Fix `today.css` to use `--c-on-primary` (B4). Raise the specificity of `[data-grades='classic']`, or emit classic night blocks per scheme (B3). Add the night case to `schemes.spec`.
3. Fix the touch tooltip (B6): show on tap and dismiss on tap outside. Thin the G3 and G4 hit targets, or use a nearest-mark hit layer.
4. Use Σcosts ÷ ΣfuelMiles for the month break-even (B5). Measure held stops on the whole stop (B7).
5. Split "Not in the net yet" into "Waiting loads" and "Costs of loads with no rate".
6. **Redo Part 6 properly:**
   - a real wide-screen layout for Today, Money and Trips;
   - fix G1's empty-space problem at width (spread the columns, or show more weeks);
   - a 1440 viewport in `polish.spec`;
   - a DECISIONS entry.
7. Make every token surface pass contrast in the generator and the unit test (field-hover, primary-soft, warn-bg, bad-bg). Re-pick Carnival's climb and descent colours for deuteranopia. Add an inline theme bootstrap script and a `theme-color` per scheme. Add a test that the generator and `tokens.css` agree.
8. Stop the full-body re-renders on Today and Money (update in place, or keep focus).
9. Clean-up:
   - dead CSS and dead modules (`finance/mount.ts`, `.week-*`, `buildGradeGradient`, `--viz-pos`, `CHARTS.gapPx`, `waterfallBarPx`);
   - the orphaned config comment;
   - the stale legend and comments;
   - move the magic numbers into `config.ts`;
   - reuse `waitingText` on Today.
10. Retake the README pictures. Close or remove `PROGRESS.md:173`. Fix or quarantine-with-issue the six e2e failures.
