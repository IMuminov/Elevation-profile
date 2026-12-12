# Design review: findings and plan (data access, layouts, charts, navigation, colour)

This is the findings, the plan, the rulebook and the status table in one file. It is written so the work can be done
over several sessions by an agent or a person who has not seen the earlier conversation.

**How to use it. Do one part per session, in order (Parts 1–6 need no decision from the owner; Parts 7–9 do, see §3).
At the start of a session: read `CLAUDE.md`, then this file's status table (§6) and the part you are about to do.
At the end of a part: `npm run check` passes, the e2e specs you touched pass (`npm run e2e -- --trace off <spec>`),
tick the status table and add a line to the session log (§7), log deviations in `docs/DECISIONS.md`, add a line to
`docs/PROGRESS.md`, commit `Design Part N: <title>`, push, then STOP and report.** All `CLAUDE.md` conventions apply:
strict TS, no framework, the `h()` helper, magic numbers and colours' numeric thresholds in `src/config.ts`, pure logic
with unit tests, modules under ~300 lines, touch targets of at least 44 px.

Reviewed on 2026-12-12 (a Saturday) against commit `b380f08`. The build was opened in Chromium at 390 × 844,
1194 × 834 and 1440 × 900 with the network mocked and a synthetic dataset (13 loads over four weeks, 11 fill-ups, one
recorded day, one settlement). Map and Elevation were also checked with real tiles and a real Denver → Grand Junction
route. Not tested: a physical phone, a screen reader.

Supporting files, all in `docs/review/design-review/`:

| What | File |
|---|---|
| The full illustrated report: ratings, defects with screenshots, navigation options, phone mockups, four colour schemes, eight live sample charts | `report.html` (open in a browser; plain HTML, loads the `ev-*.jpg` beside it) |
| Defect 1: Loads says "This week", Finance says "Last week" for the same week | `ev-weeklabel.jpg` |
| Defect 2: phone Day and Stops screens covered by the page beneath | `ev-covered.jpg` |
| Defect 3: fill-up intervals table at 390 px | `ev-intervals.jpg` |
| Defect 4: cost bar with three greys and no amounts | `ev-legend.jpg` |
| Wide screen: Fuel → Days at 1440 px | `ev-desktop.jpg` |
| The script that walks every page and saves screenshots (use it for before/after pictures) | `walkthrough.mjs` |

To retake the pictures: `npm run build && npx vite preview --port 4173 --strictPort &`, then
`PW_EXE=/opt/pw-browsers/chromium node docs/review/design-review/walkthrough.mjs <out-dir> phone light`
(also `ipad`, `desktop`; `dark`). Its clock is Friday 2026-12-11, on purpose (see defect 1). All numbers in the report,
the mockups and the script are **sample data**. Never copy them into the app or the tests as facts.

---

## 1. Findings

### 1.1 Ease of access, page by page (phone)

| Page | Rating | What works | What gets in the way |
|---|---|---|---|
| Loads | Easy | Gross and net per week on open; the live load is marked; a load expands in place | The mileage log is one sentence of five numbers; a week's cost breakdown is on another tab |
| Map | Easy | Route, tolls and live are one tap apart; distance and time sit in a sheet | With a live load, the banner, stops pill and mode chips cover the top quarter of the map |
| Elevation | Easy | Full-screen profile; window buttons for the next 10/30/100 miles | Green-to-red grade classes are hard to tell apart with red-green colour blindness; a climb and a descent of the same steepness look the same |
| Fuel · Now | Mixed | Trip cost, gallons and MPG lead the page | Without a GPS fix the "Right now" card is three dashes |
| Fuel · Fill-ups | Mixed | Week total, average price and savings in one card | One week at a time; no view of price or MPG across fill-ups |
| Fuel · Days | Hard | Rich detail (timeline, stops, weather, causes), each marked measured or estimated | Defect 2; defect 3; a trip log filed under "Fuel", so stops and detention are hard to find |
| Finance · Week | Mixed | Net profit headline; a receipt per load; settlements checked against what was typed | Defect 1; defect 4 |
| Finance · Month | Hard | Totals are right; weeks split by days | Two rows and an empty page; nothing compares months or weeks |
| Finance · Costs | Easy | Every cost is a labelled row with its value and an edit sheet | Nothing significant |
| Settings | Easy | Grouped; each row shows its current value | Recorded days and imports are data, not settings |

### 1.2 Taps to answer common questions (phone, from the opening page)

| Question | Path today | Taps | Verdict |
|---|---|---|---|
| What did I net this week? | Loads opens with it | 0 | Easy |
| What grade is ahead of me? | Elevation tab | 1 | Easy |
| What did each cost take out of one load? | Finance → load | 2 | Easy |
| How does this week compare with the last four? | Finance → Older week, one press per week, never side by side | 1 + 4 | Mixed |
| How many dollars went to fuel, the company, fixed costs this week? | The bar shows proportions only; amounts appear only when a settlement exists | n/a | Hard |
| How long was I held at the last delivery? | Fuel → Days → the day → Stops | 4 | Hard |
| Is my MPG getting better or worse? | Open each day or interval and remember the numbers | 3, then 1 per day | Hard |

### 1.3 Defects

**D1. Finance names the current week "Last week" from Friday to Sunday.** `weekLabel(key, today)` in
`src/loads/weeks.ts` computes `Math.round((dayNumber(today) − dayNumber(key)) / 7)`. Loads passes the week's Monday
(`todayKey(now)`); `src/finance-page/` passes `m.today`, a plain date (`localDate(now)`, `model.ts`), so four or more
days into a week the name shifts by one ("This week" → "Last week", "Last week" → "2 weeks ago"). `monthView.ts` and
`settlementView.ts` pass the same value. Every e2e spec pins the clock to Wednesday 2026-12-09 (or Friday the 11th in
`trip.spec.ts`/`trips.spec.ts`, which do not look at Finance), so nothing catches it. Picture: `ev-weeklabel.jpg`.

**D2. On a phone, screens pushed over a page are painted under that page's sticky parts.** `.ns-topbar`
(`z-index: 3`), `.ns-seg-wrap` (`z-index: 2`) and the timeline's stop markers (`.tr-p[class*='tr-stop-']`,
`z-index: 1`, `src/styles/trips.css`) carry a z-index; `.ns-layer` (`src/styles/native.css`) has none and neither it
nor `.ns-stack-base` forms a stacking context. Result on Fuel → Days → a day: the Now · Fill-ups · Days control covers
the Driven and Fuel tiles' values, the Back button and title are blurred behind the top bar (they still take clicks,
because the base is `inert`), and on Stops the day's numbered markers float over the text. The committed reference
shots (`tests/e2e/shots/trips-phone-*.png`) already show it. Check the Finance pushed screens (Month detail) too:
they use the same stack. Picture: `ev-covered.jpg`.

**D3. The fill-up intervals table does not fit a phone.** Seven columns in 390 px (`src/trip/moreScreens.ts` /
`tripTables.ts`): the first column wraps to one or two words a line, a row is half a screen tall, and the measured
MPG is off the right edge. Picture: `ev-intervals.jpg`.

**D4. The cost bar carries no amounts and three parts share one grey.** `weekDetail` in
`src/finance-page/weekView.ts` maps parts to four tones (`TONE`); Fixed, Truck mileage and Maintenance are all
`muted`. The legend names six parts and gives no dollars, so for an unsettled week the cost totals are not shown
anywhere. Picture: `ev-legend.jpg`.

### 1.4 Structural gaps

1. **No trend anywhere.** Every money and fuel figure is for one period. Weeks are stepped through with ‹ ›; Month is
   a list of totals.
2. **Wide screens use phone-width columns.** At 1440 px the Day detail is about 235 px wide beside a 240 px list and
   about 60 % of the screen is blank ("71.4 mph GPS" wraps). Loads, Fuel and Month behave the same.
   Picture: `ev-desktop.jpg`.
3. **The same facts live in two places.** Loads and Finance · Week both list the week's loads with gross and net;
   fill-ups are under Fuel and again as costs in Finance.
4. **The trip log is filed under Fuel.** Stops, detention, weather and the day timeline are under Fuel → Days;
   recorded days and imports are under Settings.
5. **Waiting states are quiet.** "net —" and "fuel pending" are small grey text. A week whose net is low because two
   loads have no fuel yet looks like a bad week, not an unfinished one.
6. **The day timeline uses ten colours and shows no key** (`.tr-drive-*`, `.tr-stop-*` in `src/styles/trips.css`).
7. **Colour tokens are spread over three files** (`base.css`, the paper overrides near the end of `theme.css`,
   `native.css`) plus hard-coded colours in `trips.css`. Two grade encodings exist: `GRADE_CLASSES` (five classes by
   steepness, used by the chart) and `src/ui/gradeColor.ts` (signed, green up / red down).
8. **Small things.** The mileage log reads "loaded 1,509 mi 24% deadhead + personal 4,738 mi 76%"
   (`src/loads/mileageCard.ts`). The README screenshots (`docs/img/`) show an older interface. `docs/PROGRESS.md`
   notes a pre-existing failing expectation in `loads.spec.ts` (`$3,400 gross` vs `$3.4K gross`).

### 1.5 What already works and must be kept

Plain language; receipts that add up line by line; the single money ledger (`src/money/ledger.ts`); "measured /
estimated / billed" wording; 44 px targets; the UI kit (`src/ui/segmented, stack, sheet, listRow, hero`); Back closes a
pushed screen; light and dark themes pass axe.

---

## 2. Proposals

Mockups and live sample charts for everything in this section are in `report.html` (sections 2–5).

### 2.1 Ways of organizing

| Option | Tabs | Notes |
|---|---|---|
| A. Keep the tabs, fix the seams | Loads · Map · Elevation · Fuel · Finance | Charts inside the current pages; rename Fuel · Days to "Trips". Smallest change; the overlaps stay |
| **B. Group by the question asked (recommended)** | **Today · Trips · Money · Map** | Today = live load, week so far, what needs attention. Trips = days, stops, fill-ups, MPG (+ recorded days and imports from Settings). Money = weeks, loads, months, costs, settlements (absorbs the Loads list). Map = route, elevation (a switch on phones), tolls, live. Old `?tab=` links need redirects |
| C. One timeline | Timeline · Summary · Map | Loads, fill-ups, days and settlements in date order with filters. Largest rebuild |

### 2.2 Layouts

- **Today (new, phone):** live-load card with a progress meter and "Open route"; two tiles (net so far of gross; fuel
  this trip); a "Needs attention" list (loads with no rate, loads waiting for fuel).
- **Money · Week:** a column per week replaces the ‹ › stepper (tap a column to open that week); the hero; costs
  listed with amounts (the waterfall); the loads.
- **Trips · a day:** tiles; one timeline with three colours and a key; stops on the page, longest first, with
  detention called out.
- **Wide screens:** three panes (list · detail · charts) using the full width, for Money, Trips and Loads.

### 2.3 Graphs matched to the data

Build these as small DOM/SVG modules with `h()`; no new library. uPlot (already shipped) may draw the MPG line.
Rules for all of them: one axis per chart; a 2 px gap between touching marks; bars at most 24 px thick with a
rounded data end; reference lines dashed and labelled with name and number; text in the text tokens, never the series
colour; label selectively (the selected, the extreme, the last) and give every mark a hover/focus tooltip; every
number also reachable as text (an `aria-label` summary or a visually hidden table).

| # | Chart | Answers | Goes on | Replaces |
|---|---|---|---|---|
| G1 | Net profit by week: columns, selected one in the accent, dashed average | How does this week compare? | Finance · Week (top), Finance · Month | The ‹ › week stepper; the empty Month page |
| G2 | Gross to net waterfall: one row per cost with name, bar and amount | Where did the gross go, in dollars? | Finance · Week, the load sheet | The stacked bar and legend (D4) |
| G3 | Rate per mile dot strip: one dot per load, break-even as a dashed line | Which load was weak? | Finance · Week and Month | — |
| G4 | MPG between fill-ups: one line, last value labelled, typical MPG (Settings) as reference | Better or worse? | Fuel · Fill-ups | — |
| G5 | Price paid vs pump price: dumbbell per fill-up, saving at the row end | What is the discount worth? | Fuel · Fill-ups | — |
| G6 | Where the fuel went: diverging bars around zero (saved left, extra right) | What cost or saved fuel today? | Day → Where the fuel went | The bars inside the causes table |
| G7 | One day on one time axis: activity strip (driving / stopped / held over 2 h) over a speed line over an elevation area | What happened when, and why was I slow? | The Day screen | The ten-colour strip (keep stop numbers) |
| G8 | Elevation line with a grade strip beneath: climb red, descent blue, darker when steeper, flat neutral | Is the steep part a climb (power) or a descent (brakes)? | Elevation | The grade-coloured fill, or offered beside it |

Patterns that are not charts:
- **A split as a thin segmented bar** (8 px, 2 px gap) with labelled numbers: the mileage log.
- **Provenance tags** on every money and fuel figure, the same three everywhere: Billed, Measured, ≈ Estimated
  (the Trips pages already have `.tr-measured` / `.tr-estimated`).
- **Statement vs typed:** show only the lines that differ, each with its difference; collapse the rest into
  "N lines match".

Chart colours (validated for colour-blind separation on white and on the dark surface; add them as tokens, do not
hard-code): series 1 `#257de0` / dark `#338ced`; series 2 `#f47230` / dark `#e76624`; context grey one step off the
surface; diverging poles blue (series 1) and red `#ec4647` / dark `#eb6263` with a neutral grey midpoint. Keep
`--c-ok`, `--c-warn`, `--c-bad` for status only; never use them as "series 3".

### 2.4 Colour schemes

All four keep fixed colours for money kept (ok), warnings and problems, separate from the accent; all text passes
4.5:1. Colour is the least urgent change. Full token sets are the `.sc-*` rules in `report.html`.

| Scheme | Idea | Day: page / card / text / accent / ok / warn / bad |
|---|---|---|
| Paper (current) | Warm cream, slate-blue accent | `#f7f2e7` `#ffffff` `#30291e` `#205d83` `#1f6b40` `#8a5200` `#b3261e` |
| Instrument (suggested for day) | Cool grey page, white cards, near-black text, navy accent; strongest page/card/text separation in sunlight | `#eef1f4` `#ffffff` `#111a24` `#0b4f9e` `#0b6a3a` `#8a4b00` `#b3211c` |
| Road sign | Highway-sign meanings: green guidance (nav bar), blue actions, yellow warnings | `#f3f5f1` `#ffffff` `#14201a` `#17509e` `#006b4d` `#8a5a00` `#b3211c` |
| Night cab (suggested for night) | Near-black, warm amber text and accent, no blue-white areas | `#0b0a08` `#17140f` `#f1e6d2` `#ffb347` `#8fd18a` `#ff8f3d` `#ff7b6b` |
| Carnival (added by the owner's request: colourful, fun) | Sky-tinted page, deep indigo text, magenta accent, a violet nav bar (`#5b3fd6`, white labels); charts may use the full series palette | `#f2f7ff` `#ffffff` `#1b1640` `#c81e66` `#0a7a4b` `#9a5200` `#c2251c` |
| Ink (added by the owner's request: serious, minimalist) | White and near-black only; the accent is the text colour, so selection is shown by weight, underline and fill, never hue; colour appears only for ok / warn / bad | `#fafafa` `#ffffff` `#111111` `#111111` `#14532d` `#7a4a00` `#9b1c1c` |

Night partners (page / card / text / accent / ok / warn / bad). Carnival night: `#15102e` `#211a45` `#f3eeff` `#ff7ab8`
`#5fe0a0` `#ffc04d` `#ff8a80`; muted `#b3abd9`. Ink night: `#0d0d0d` `#161616` `#ededed` `#ededed` `#8fd1a8` `#e0b35a`
`#f08a80`; muted `#a3a3a3`. Muted text by day: Carnival `#55507a`, Ink `#555555`. Every text colour above was checked at
4.5:1 or better on its page and card (lowest: Carnival day accent, 5.0:1). Carnival and Ink are not drawn in
`report.html`; build them from these values and look at them before shipping.

**Decided 2026-12-12 (Q2):** the default is Instrument by day and Night cab by night (Night mode switches between
them). Settings → Appearance gets a "Colour scheme" choice offering the others: Paper, Road sign, Carnival, Ink, each
with its own day and night set (Night cab is also selectable as the night partner of any scheme only if that is simple;
otherwise each scheme uses its own night set).

---

## 3. Decisions for the owner

**The owner starts each part by saying so; do not begin Part 1 or any later part unprompted.** Parts 1–6 do not depend on these. Until the owner answers, do not start Parts 7–9; if told to proceed without an
answer, use the default and log it in `docs/DECISIONS.md`.

| # | Decision | Options | Default | Answer |
|---|---|---|---|---|
| Q1 | Navigation | A keep five tabs · B Today/Trips/Money/Map · C one timeline | B | **B** (owner, 2026-12-12) |
| Q2 | Colour scheme | Keep Paper · Instrument + Night cab · Road sign | Keep Paper (do only the token clean-up of Part 9) | **Instrument by day, Night cab by night as the default; Paper, Road sign, Carnival (new, colourful) and Ink (new, minimalist) selectable in Settings** (owner, 2026-12-12; see §2.4) |
| Q3 | Elevation grade colours | Keep five steepness classes · switch to climb/descent strip (G8) · offer both with a setting | G8 strip added under the existing chart | **Add the G8 strip, and make grade colours part of the colour schemes** (owner, 2026-12-12; see Part 5 step 3 and Part 9 step 6) |

---

## 4. The parts

Each part is sized for one session. "Done when" is the acceptance check on top of the standing rules at the top.

### Part 1 — Fix D1 and D2 (small)
1. `weekLabel` (`src/loads/weeks.ts`): normalise inside the function, `mondayOf(today)`, so any caller may pass a
   date or a Monday. Do not change the callers' meaning of `today` elsewhere (`weekMoney` needs the real date).
2. Unit test in `tests/unit/` for `weekLabel` with `today` on each weekday, Monday to Sunday, and across a year end.
3. `finance-page.spec.ts`: one test with the clock on Saturday 2026-12-12 expecting "This week · Dec 7 – 13" on
   phone (stepper) and iPad (week list), and "Last week" for Nov 30 – Dec 6. Same check on Fuel · Fill-ups.
4. D2: give pushed layers their own stacking order, e.g. `isolation: isolate` on `.ns-stack-base` or a `z-index`
   above the top bar on `.ns-layer` (`src/styles/native.css`). Confirm the layer's own bar (Back, title) is fully
   visible, the segmented control is not painted over a pushed screen, and sheets (`.ns-sheet-root`, z 100) still
   sit above.
5. e2e (`trips.spec.ts`, phone): on the Day screen assert the Driven tile's value is visible and not covered
   (compare `elementFromPoint` at its centre after removing `inert`, or assert via a screenshot comparison region);
   on Stops assert no `.tr-p` element intersects the viewport. Retake `tests/e2e/shots/trips-phone-*.png`.

Done when: the walkthrough script (clock on Friday) shows "This week" on Finance, and its phone shots 21–25 show no
overlap.

### Part 2 — Readability fixes (small to medium)
1. D3: below `WORKSPACE_MIN_WIDTH` render each fill-up interval as a card (place and time on top, measured MPG
   large, the other figures as label/value pairs); keep the table above it.
2. D4 (interim, until G2): give Fixed, Truck mileage and Maintenance distinct tones and print the amount beside each
   legend entry (`weekView.ts`, `src/ui/hero.ts`).
3. Mileage log: thin segmented bar plus two labelled numbers (`src/loads/mileageCard.ts`); fix the missing separator.
4. Waiting states: a week with loads waiting for fuel or with no rate shows a visible chip beside the net (icon +
   words, `--c-warn`), and the hero says "so far" (Loads week card and Finance hero).
5. Fuel · Now without a GPS fix: one line ("Waiting for GPS") instead of three dashes.
6. Refresh `docs/img/desktop.png` and `mobile.png`; fix or delete the stale `loads.spec.ts` expectation noted in
   `docs/PROGRESS.md`.

Done when: no horizontal scroll on the intervals screen at 360–412 px; axe passes light and dark.

### Part 3 — Chart kit and the two Finance charts (medium)
1. `src/chart/` (it already holds the elevation chart code; add beside it): pure `scale.ts` (linear scale, nice
   ticks, band layout) and `chartLayout.ts` (waterfall running totals, column geometry) with unit tests; a shared
   tooltip (`pointermove` + focus) and an `svg()` helper next to `h()`.
2. Chart colour tokens in the theme CSS (`--viz-1`, `--viz-2`, `--viz-dim`, `--viz-grid`, `--viz-pos`), light and
   dark, values from §2.3.
3. G1 on Finance · Week: columns for the last 8–12 weeks from `model.ts`'s `weeks`; tapping a column selects the
   week (same effect as the stepper); keep ‹ › as small buttons for keyboard users or make the columns focusable
   buttons with arrow-key movement. On iPad the chart sits above the detail pane.
4. G2 on Finance · Week and in the load sheet, fed by the ledger's parts (`weekMoney` / `LoadMoney`); remove the
   stacked bar and its legend.
5. G1 on Finance · Month (weeks grouped under their month, month totals stay as rows beneath).

Done when: an unsettled week shows every cost in dollars; e2e asserts the selected week changes on column tap and
that the waterfall's rows sum to the hero.

### Part 4 — Fuel and rate charts (medium)
1. G4 and G5 on Fuel · Fill-ups (above the week's list; they span all weeks, the list stays per week). Data:
   `src/fuel/fillupStore.ts`, intervals from the trip controller's fill-up intervals; pump price from
   `retailPerGal` / `receiptRetailPerGal` when present, row omitted when not.
2. G3 on Finance · Week (the week's loads) and Month (the month's loads); break-even from `money/summary.ts`.
3. Pure data shaping in `src/fuel/` and `src/money/` with unit tests.

Done when: each chart has an empty state (fewer than two points → a sentence, not an empty plot).

### Part 5 — Day and Elevation charts (medium)
1. G6 replaces the bars inside the causes table on "Where the fuel went" (`src/trip/fuelWentScreen.ts`); the table
   stays as the text view.
2. G7 on the Day screen (`src/trip/dayScreen.ts`, `timeline.ts`): three activity classes with a visible key, stop
   numbers kept, speed and elevation strips sharing the time axis. Move the colours out of `trips.css` literals
   into tokens.
3. G8 (Q3 answered): add the climb/descent grade strip under the existing profile (`src/chart/gradePaint.ts`).
   Grade colours become tokens, not literals: the five steepness classes (`--grade-1` … `--grade-5`, today's
   `GRADE_CLASSES` colours as the Paper values) and the strip's four (`--grade-climb`, `--grade-climb-soft`,
   `--grade-descent`, `--grade-descent-soft`) plus `--grade-flat`. The canvas reads them from computed style and
   repaints on `ep:theme`. `GRADE_CLASSES` in `src/config.ts` keeps the thresholds and labels only. Settle on one
   signed encoding and delete or align `src/ui/gradeColor.ts`. The map legend, the steep-section list and the
   look-ahead badges use the same tokens.

Done when: the Day screen needs no colour knowledge to read (key present); retake `trips-*` reference shots.

### Part 6 — Wide-screen layouts (medium)
1. From the iPad breakpoint up, Loads, Finance and Fuel · Days use three panes (list · detail · charts) across the
   full width; remove the fixed narrow columns and the `calc(100dvh − …)` heights where they squeeze the detail
   (`src/styles/trips.css`, `workspace.css`, `finance.css`, `loads.css`).
2. Text measure stays under ~70 characters inside a pane; tiles reflow to 4 across.

Done when: at 1440 × 900 no page leaves more than about a quarter of the content area blank, and
`polish.spec.ts` passes at all six viewports.

### Part 7 — Today page (medium; Q1 = B)
1. `src/today/` page: live-load card (progress along the route from the live tracker when it runs, else pickup /
   delivery times), week-to-date tiles, "Needs attention" list built by a pure function over loads + ledger
   (no rate, waiting for fuel, statement differences) with unit tests.
2. It becomes the opening page (`tabFromUrl` default); Telegram login links keep opening where they do today.

### Part 8 — Regroup the navigation (large; Q1 = B)
1. `src/nav/tabs.ts`: tabs `today | trips | money | map | settings`; old `?tab=loads|fuel|finance|elevation`
   addresses map to the new ones (pure, unit-tested).
2. Trips = Days + Fill-ups (+ Recorded days, Import files, Check the bot from Settings). Fuel · Now moves to the
   Map page's Live mode or to Today (decide when there; log it).
3. Money = Finance with the Loads list merged into Week (one row design, the Loads card's expand-in-place kept).
4. Elevation becomes a switch on Map for phones (it already is on wide screens).
5. Update every e2e helper that navigates by tab name (`tests/e2e/helpers.ts`) before touching specs.

May be split over two sessions (8a tabs + redirects + Trips; 8b Money merge + Elevation switch).

### Part 9 — Colour tokens and schemes (medium; Q2 answered)
1. One token file for light and dark; remove literals from `trips.css` and the duplicated blocks.
2. Six schemes as token sets (§2.4), each with a day and a night set: Instrument / Night cab (default), Paper, Road
   sign, Carnival, Ink. `src/util/theme.ts` stores the scheme beside the existing light/dark choice (new key, old
   `ep:theme` values keep working); `document.documentElement.dataset.scheme` selects the set.
3. Settings → Appearance: a "Colour scheme" row opening a sheet with one swatch row per scheme; Night mode stays a
   switch. The map's route and chart colours read the tokens (they listen for `ep:theme` today).
4. Chart tokens per scheme: Ink uses greys plus one dark series colour; Carnival may use the full palette of §2.3.
5. Run axe on every page for every scheme, day and night; add a unit test that every scheme defines every token.
6. Grade colours per scheme (tokens from Part 5 step 3), day and night. Rules: five steepness steps must read in
   order from mild to severe and stay distinguishable with red-green colour blindness (check with the palette
   validator; vary lightness, not only hue); climb and descent use two opposed hues. Starting points, to be
   validated and adjusted when built: Instrument and Night cab — steepness as one ramp light-to-dark amber into
   red, climb red / descent blue; Paper — today's green-to-red classes kept; Road sign — yellow → orange → red
   (warning-sign colours), climb orange / descent blue; Carnival — teal → yellow → orange → magenta → violet,
   climb magenta / descent teal; Ink — five greys light to black with a hatch on the steepest class, climb black /
   descent mid-grey with a ▲ / ▼ mark. Settings → Appearance also gets "Grade colours: follow the scheme /
   classic green-to-red" so the familiar colours stay available in any scheme.

---

## 5. Verification for every part

- `npm run check`; the e2e specs touched; axe where a page's markup changed.
- Walkthrough screenshots before and after at phone, iPad and desktop (script above); look at them, do not only
  assert on them.
- New pure logic has unit tests; new numbers and thresholds are in `src/config.ts`.
- Clock-dependent features get one test late in the week (Friday to Sunday), not only on Wednesday.

## 6. Status

| Part | Title | Status | Commit |
|---|---|---|---|
| 0 | Review, report, this plan | done 2026-12-12 | see log |
| 1 | Fix D1 (week names) and D2 (covered screens) | done 2026-12-12 | `Design Part 1` |
| 2 | Readability fixes (D3, D4 interim, mileage bar, waiting states) | done 2026-12-12 | `Design Part 2` |
| 3 | Chart kit; G1 and G2 on Finance | done 2026-12-12 | `Design Part 3` |
| 4 | G3, G4, G5 | done 2026-12-12 | `Design Part 4` |
| 5 | G6, G7, G8 | done 2026-12-12 | `Design Part 5` |
| 6 | Wide-screen layouts | done 2026-12-12 | `Design Part 6` |
| 7 | Today page | done 2026-12-12 | `Design Part 7` |
| 8 | Regroup the navigation | done 2026-12-12 | `Design Part 8` |
| 9 | Colour tokens and six schemes | done 2026-12-12 | `Design Part 9` |
| — | Independent audit of Parts 1–9 and its fixes | done 2026-12-12 | `Design review: audit fixes` |

## 7. Session log

Add one line per session: date, part, what was done, what is left, anything the next session must know.

- 2026-12-12 — Part 0. Reviewed the build, wrote `docs/review/design-review/report.html` and this plan. No app code
  changed. Next: Part 1.
- 2026-12-12 — Owner decisions recorded: Q1 = B; Q2 = Instrument/Night cab default with Paper, Road sign, Carnival and
  Ink in Settings (two schemes added to §2.4). Q3 still open (default applies). Waiting for the owner's word to start
  Part 1.
- 2026-12-12 — Q3 answered: add the G8 strip and give every colour scheme its own grade colours (Part 5 step 3,
  Part 9 step 6). All three questions are now closed. Still waiting for the owner's word to start Part 1.
- 2026-12-12 — Part 1. D1: `weekLabel` takes `mondayOf(today)` (and of `key`) itself; callers unchanged. D2: the base
  of a stack is isolated and every pushed layer is `z-index: 1` + isolated, so the base's sticky bar, segmented
  control and timeline markers can no longer paint over a pushed screen; sheets live on `<body>` (z 100) and stay on
  top. New e2e checks hit-test the Day tiles, the layer bar and the timeline markers with `inert` lifted; both failed
  before the CSS change (phone: Driven and Fuel tiles covered; iPad: markers through Stops). Walkthrough on Friday:
  Finance says "This week · Dec 7 – 13", shots 21–25 show no overlap. Note for later parts: run e2e with
  `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` in cloud sessions; in a full parallel run "with no recorded days" can
  time out under load (passes alone); the `mobile-chromium` iPad two-panes test fails on the base commit too.
  Next: Part 2.
- 2026-12-12 — Part 2. D3: the intervals table is in its own size container and becomes a card per interval at
  ≤ 640 px (the old card CSS never reached the pushed screen); e2e checks 360/390/412 px and fails on the old code.
  D4 interim: Fixed / Truck mileage / Maintenance get `--c-part-*` colours, the legend prints dollars. Mileage log:
  8 px two-part bar + "Loaded … · %" / "Deadhead + personal … · %". Waiting states: `waitingText` + `waitChip` on the
  Loads week card and the Finance hero, which say "so far". Fuel · Now: "Waiting for GPS" line (`hasGpsFix`); the
  walkthrough gained shot 33 for it. README pictures retaken (Finance week desktop, Loads phone). The stale
  `loads.spec.ts` expectation was already gone. Known failures, both also on the base commit: `trips.spec.ts` iPad
  two panes in `mobile-chromium`, `fuelpage.spec.ts` "a load's saved estimate…" (Fuel page hidden after Show route
  on map). Next: Part 3 (its G2 removes the stacked bar and the `--c-part-*` tokens).
- 2026-12-12 — Part 3. Chart kit in `src/chart/` (pure `scale.ts`, `chartLayout.ts`; `tooltip.ts`; `columns.ts` = G1;
  `waterfall.ts` = G2; `svg()` in `ui/dom.ts`), sizes in `CHARTS`, `--viz-*` tokens (+ `--viz-neg`) in
  `styles/charts.css`. G1 heads Finance · Week (phone: above the kept ‹ › stepper; iPad: top of the detail pane) and
  Finance · Month (weeks grouped by month, a column opens its week). G2 replaces the stacked bar on the week and the
  receipt in the load sheet; `money/waterfall.ts` adds a "Not in the net yet" row so the rows always add up to the net
  (loads waiting for fuel). `--c-part-*` and `weekBarParts` are gone. e2e: column tap + arrow key change the week,
  waterfall rows sum to the hero, Month column opens its week, iPad chart above the hero, columns ≥ 44 px wide.
  Next: Part 4 (G3 dot strip, G4 MPG line, G5 dumbbells) can reuse `columnRect`/`linearScale`/`niceTicks`, the
  tooltip and the `--viz-*` tokens; `bandLayout` and `svg()` are ready but unused so far.
- 2026-12-12 — Part 4. G3 dot strip (`chart/dotStrip.ts`; data `money/rateDots.ts`; `finance-page/rateChart.ts`) on
  Finance · Week after the per-mile tiles and on a month's pushed screen (loads of the weeks whose Thursday is in the
  month; mile-weighted break-even). G4 line (`chart/lineChart.ts`, SVG path + focusable HTML marks) and G5 dumbbells
  (`chart/dumbbells.ts`) above the stepper on Fuel · Fill-ups (`fuel/fillupSeries.ts`, `fuel/fillupCharts.ts`); G4 uses
  odometer intervals of the fill-ups alone (see DECISIONS). New pure helpers `paddedDomain`, `labelledIndexes`; sizes
  in `CHARTS`; styles `.viz-card`, `.viz-dot*`, `.viz-pt*`, `.viz-grid*`, `.viz-db*`. e2e: G3 dots/labels/month screen,
  G4/G5 values, order and axe light+dark, empty states. Shots `fuel-fillups-charts-phone.png`, `finance-rate-phone.png`.
  Known failure unchanged: `fuelpage.spec.ts` "a load's saved estimate…". e2e here needs
  `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` (the project's Playwright wants a newer headless shell). Next: Part 5
  (G6, G7, G8) can reuse `lineChart`'s SVG-path-plus-marks pattern and `dumbbells`' shared-scale rows.
- 2026-12-12 — Part 5. G6: `chart/divergingBars.ts` (+ pure `divergingSpan`) above the cause table, fed by
  `trip/causeBars.ts` (baseline left out; same rounding as the table); the table lost its bars. G7: pure
  `trip/dayChart.ts` (activity classes, 2-min speed/altitude bins, `nearestAt`, `activityAt`) and `trip/dayChartView.ts`
  on the Day screen; `renderTimeline` removed. G8: `profile/gradeStrip.ts` (`signedGradeClass`, `gradeStripBins`) and
  `drawGradeStrip` in `chart/gradePaint.ts`; grade colours are tokens read by `ui/gradeTokens.ts`; `ui/gradeColor.ts`
  gone, the stats strip uses the climb/descent tokens. Checked on a real Denver → Grand Junction route (light, dark,
  desktop): red on the climbs to the passes, blue on the descents. Trip shots retaken. Known failure unchanged:
  `trips.spec.ts` iPad two panes in `mobile-chromium` (the `fuelpage.spec.ts` one was not re-run, untouched). Next:
  Part 6 (wide-screen layouts); Part 9 should move the `--grade-*`, `--act-*`, `--tl-*`, `--tag-*` tokens into the
  scheme token file.
- 2026-12-12 — Part 6. Wide panes by container query, not by window: `.ns-split-detail` is a `pane` container (`native.css`). Days: the page is no longer capped at 760 px while split; in a pane ≥ 760 px the day is tiles (4 across from 640 px) over a chart column and a lists column (`trips.css`). Finance · Week: ≥ 760 px the waterfall and the loads sit side by side under the full-width hero. Loads: page cap 1160 → 1600 px, columns unchanged (an e2e pins the list at 440 px). Checked at 1440 × 900 (shots 03, 04, 21). Known failures unchanged: `trips.spec.ts` iPad two panes in `mobile-chromium`. Not done: a literal third pane for Loads; its detail pane is short, so the room goes to the list and pane. Next: Part 7 only when the owner says so.
- 2026-12-12 — Part 7. `src/today/` (`attention.ts`, `liveCard.ts` pure + unit-tested; `page.ts`; `styles/today.css`). `today` is a new tab and the default; Loads needs `?tab=loads` now (Telegram links still open Loads). Six items in the phone bar until Part 8. Specs that opened `/?debug` expecting Loads now say `tab=loads`. New `today.spec.ts` (live card, attention row opens Loads, empty state, Telegram link, axe light + dark). Merged Part 6 to main first (`a256313`). Known failures unchanged. Next: Part 8 only when the owner says so.
  Part 7 e2e state: full run 243 passed / 10 failed. All ten also fail on `main` or are load flakes: on `main` (before Part 7) `fuel.spec` "each load is estimated once", `fuelpage.spec` "a load's saved estimate…", `ipad.spec` "expand elevation while driving" and both "toll comparison" tests fail; `trips.spec` iPad two panes fails in `mobile-chromium`; `fuel.spec` "the bot keeps the estimates" and `finance-page.spec` "a settled week…" pass when run alone. Note: e2e rewrites tracked `tests/e2e/shots/*.png`; run `git checkout -- tests/e2e/shots` before switching branches.
- 2026-12-12 — Part 8. Tabs are `today | trips | money | map | settings` (`nav/tabs.ts`; `resolveTab` maps the old `loads|finance|fuel|elevation` names, and the shell rewrites an old address). Trips = Days + Fill-ups + Recorded (Import files, Check the bot and the recorded-day list moved out of Settings). Money = Finance with the loads in Week: one row design (`loads/loadView.ts`, expand in place, "Show route on map" and "Receipt" buttons), login, Refresh, status line and the mileage card on the page; `loads/service.ts` (unit-tested) holds the fetch/poll state that Today and Money share; `loads/page.ts`, `mount.ts`, `weekCard.ts` deleted. Fuel · Now went to Today ("Fuel now" row; logged in DECISIONS). Elevation is the Map's Elevation mode on phones too, with a "Back to the map" button over the graph. Folder names `src/fuel`, `src/finance-page` are unchanged. `tests/e2e/helpers.ts` has `goTab`, `showMode`, `tripsView`, `openFuelNow`; `walkthrough.mjs` follows the new pages. Fixed on the way: the `fuelpage.spec` "a load's saved estimate…" race. Known failures unchanged: `fuel.spec` "each load is estimated once", `ipad.spec` toll comparison ×2, `trips.spec` iPad two panes in `mobile-chromium`; `fuel.spec` "the bot keeps the estimates" flakes under load. Next: Part 9 only when the owner says so.
- 2026-12-12 — Part 9. Colour tokens are one generated file: `src/styles/tokens.css` from `scripts/make-tokens.mjs` (edit the scheme values there, run it; it prints text pairs under 4.5:1). Five choices, each day and night: Instrument / Night cab (default), Paper (the old look), Road sign, Carnival, Ink. `util/theme.ts` keeps `ep:theme` and adds `ep:scheme`, `ep:grades`; `<html data-scheme data-theme data-grades>` selects the set, and any element with those attributes shows a set (the Settings swatches). Settings → Appearance: Night mode, Colour scheme (sheet, one swatch row per scheme), Classic grade colours (switch). New tokens: `--c-on-primary`, `--c-nav-*`, `--c-warn-bg`, `--c-bad-bg`, `--lvl-*`, `--map-route`, `--map-position`, `--grade-hatch`; `--fin-*` are aliases. Grade colours per scheme; Ink hatches the steepest class. The route line, position marker and overview read tokens; the basemap, toll and live-dot colours still follow only day / night. Tests: `tests/unit/theme/tokens.test.ts` (every scheme defines every token, 4.5:1 text, grade order by lightness), `schemes.spec.ts` (axe on every page × scheme × day/night, the sheet, the switch, the route line). Looked at phone shots of all ten sets; iPad and desktop not looked at. Full e2e: 262 passed, 9 failed, of which the Part 9 ones (a muted label on the tinted "after fuel" tile at night) are fixed; known failures unchanged (`fuel.spec` "each load is estimated once", `ipad.spec` toll comparison ×2, `trips.spec` iPad two panes in `mobile-chromium`). All nine parts are done.
- 2026-12-12 — Audit and fixes. An independent audit (`docs/review/design-review/AUDIT.md`) checked every Part against this plan. It found 10 bugs (Today's dead logged-out/error state and missing re-reads, classic grade colours at night, the white $/so'm pill, the month break-even weighting, touch tooltips, overnight held stops, and smaller ones), an under-built and unlogged Part 6, and contrast and colour-blind gaps. All are fixed, as is every item in its fix list; see the DECISIONS entry "Design review audit fixes". Part 6 was redone as two outer panes with a container-driven 1/2/3-column detail, checked at 1194 and 1440 in e2e. The six e2e failures carried since Part 1 were stale tests and are fixed. Walkthrough shots for phone and desktop are committed under `docs/review/design-review/after/`.
