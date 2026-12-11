# Fuel + Finance redesign: calm, native-feeling, organised

Build plan for an agent (Sonnet) to carry out. It is the plan, the rulebook and the status table.
**Do one part per session, in order. At the end of each part: `npm run check` passes, the e2e specs you touched pass
(`npm run e2e -- --trace off <spec>`), tick the status table at the bottom, log deviations in `docs/DECISIONS.md`,
commit `Fuel+Finance Part N: <title>`, then STOP and report.** Read `CLAUDE.md` first. All its conventions apply:
strict TS, no framework, the `h()` helper, magic numbers in `src/config.ts`, pure logic with unit tests, modules under
~300 lines, `http.ts` for network calls, touch targets of at least 44 px.

Pictures (all in `docs/review/fuel-finance/`):

| What | File |
|---|---|
| Today, phone: Trips view, full length (~9,700 px, about 11 screens) | `before/phone-trips-full.png` |
| Today, phone: This trip · By week · Fill-ups · Recorded · Truck | `before/phone-other-views.png` |
| Today, iPad: everything stacked in one narrow column (~10,300 px) | `before/ipad-fuel-full.png` |
| Today, phone: Loads | `before/phone-loads.png` |
| Proposed phone, Fuel: Now · Fill-ups · Days · Day detail · Where the fuel went | `proposed/phone-fuel.png` (screens `p1`…`p5`) |
| Proposed phone, Finance: Week · load sheet · Costs, then Settings and Loads | `proposed/phone-finance.png` (screens `p6`…`p10`) |
| Proposed iPad, Fuel (Days, two panes) | `proposed/i1-fuel-days.png` |
| Proposed iPad, Finance (weeks, two panes) | `proposed/i2-finance.png` |
| Mockup source (open it in a browser, plain HTML/CSS) | `proposed/mockup.html` |

All numbers in the mockups are **sample data** (the e2e "story" day plus made-up weeks). Never copy them into the
app or the tests as facts.

---

## 1. Findings (why this redesign)

### 1.1 Information architecture
1. **Six segments for one page.** The Fuel page has *This trip · By week · Fill-ups · Recorded · Trips · Truck*,
   laid out as a 3×2 grid of pill buttons. That takes 150 px at the top of a phone screen, and the segments mix four
   kinds of thing:
   - **live driving**: This trip (forecast for the current route);
   - **fuel history**: Fill-ups, Trips (recorded-day analysis);
   - **money**: By week (fuel $ per week of loads), plus the Trips sections *Week and money*, *Cost of each load*
     and *Costs you enter*;
   - **setup and data sources**: Truck (truck settings), Recorded (import files, check the bot, remove days),
     *Calibrating the truck model*.
2. **Money is spread over three places that disagree.** The weekly net shows up on Loads (`left $1,488`, from the
   saved per-load *estimate*, `src/loads/weeks.ts`), in Trips → *Cost of each load* (`Net $1,487`, from *measured*
   fill-up gallons + DEF, `src/trip/insights.ts`) and in Trips → *Week and money* (different fuel: $94 vs $96). The
   owner cannot tell which net is the real one. The 12 % company cut is applied in three modules.
3. **The money only exists after the trip model runs.** `weekInsights`/`loadInsights` need a recorded day *and* a
   finished model run. A week with loads but no recorded day has no net profit anywhere except the Loads card.
4. **Typed costs live inside the Trips view**, below the waterfalls: you have to pick a recorded day to be able to
   enter your insurance.
5. **Settings are scattered**: the theme button sits in the Fuel header, truck settings are a Fuel segment,
   calibration is a Trips card, and importing data is a segment of its own.

### 1.2 Density (phone)
6. **The Trips view is about 9,700 px long**: Trips picker, 6 figure tiles, 6 weather tiles, timeline with legend,
   4 stops, fill-up intervals as tables, two waterfall cards with 6-row tables each, Week and money (13 label/value
   pairs), Cost of each load (10 pairs plus a toll input), 7 cost inputs, calibration (6 parameter blocks of 3 rows
   each), and detention text blocks. Nothing is collapsed.
7. **Every figure carries a provenance tag and a sentence** (`MEASURED from the GPS track, while moving`,
   `ESTIMATED weather model (Open-Meteo), scaled from 10 m…`). Each card opens with an explanatory paragraph of 3–7
   lines. That is honest, but it puts 2–3 lines of meta-text on every number, and the numbers get lost.
8. **The waterfall cards** ("Where the fuel went") show measured MPG, modelled MPG, an accuracy line with priors vs
   fitted, a 6-row table with bars, and a footnote, all at once and once per interval.
9. **Week and money** is a long list of label/value pairs with tags. The answer to "what did I make this week" is in
   the 12th pair.
10. The `Estimated` pill in the page header says nothing useful (it is always there).

### 1.3 Layout and native feel
11. **iPad**: the rail layout puts *every* view in the left column (`fp-left`: weeks, fill-ups, recorded, trips) and
    only *This trip* and *Truck settings* in the right one. The left column is ~10,000 px long and the right column
    is empty below 640 px (`before/ipad-fuel-full.png`).
12. No push navigation: nothing on the page can be opened. Everything is inline, so the only ways to reduce clutter
    today are `<details>` blocks or deleting things.
13. Segmented control: wrapping pill buttons instead of one compact segmented control. Not sticky; it scrolls away.
14. Big uppercase card captions plus nested cards (card inside card inside card for figures and detention) add
    padding and borders without adding meaning.
15. No pressed state on rows, no swipe-to-dismiss, no large-title behaviour, and no remembered segment or scroll
    position when coming back to the page.

---

## 2. Target design

### 2.1 Navigation (phone and iPad)

```
Phone bottom bar (5):  Loads · Map · Elevation · Fuel · Finance
iPad rail:             Loads · Map · Fuel · Finance            … (bottom) Settings
Gear button:           in the large-title header of Loads, Fuel and Finance (phone); the rail item (iPad)
```

- **Fuel** = operating the truck: `Now · Fill-ups · Days` (3 segments).
- **Finance** (new) = money: `Week · Month · Costs` (3 segments). The *Month* segment can ship as a simple version
  (the weeks of a calendar month added up); see Part 4.
- **Settings** (new pushed page, `?tab=settings`) = Truck, Trip recorder (recorded days, import files, check the bot,
  calibration), Appearance (night mode), Account (log out, moved from the Loads ••• menu if one exists there).
- Removed from the Fuel page: *By week* (now Finance → Week), *Recorded* (now Settings → Trip recorder, plus an
  empty-state button on Days), *Truck* (now Settings → Truck), the header `Estimated` pill and the theme button.

### 2.2 Disclosure rules (apply them everywhere, including in review)
1. **One hero number per screen or card**, plus at most **3 secondary figures**. Everything else goes behind a tap.
2. **List rows**: title, one subtitle line, a right-hand value of at most 2 lines, and a chevron if the row opens
   something. Height at least 56 px; the whole row is the button.
3. **Provenance**: no tags in lists and heroes. An estimated number is written with a leading `≈` (and a visually
   hidden "estimated" for screen readers). The full source sentence (Measured from… / Estimated from…) moves into
   the detail screen, under a row **How this is worked out** that opens a sheet. The data model keeps its
   `Measured/Estimated/Entered/Load board` labels; only the presentation changes.
4. **Explanatory paragraphs** move into those info sheets. At most one short `note` line (13 px, muted) under a list.
5. **Money**: whole dollars in lists and heroes (`$1,487`); cents only in breakdowns. Always use `tabular-nums`.
6. **Net next to gross, never alone**: a load row shows `$1,800` (gross) over `net $1,487` (green). A week shows
   *Gross* and *Net*. That makes it obvious that net = gross minus the deductions (the user's own example).

### 2.3 Screens (phone). See the mockups, with the screen id in brackets.

**Fuel → Now** `[p1]`: the current route's hero (route title, fuel $ big, `gal · mpg · mi`, a used/to-go bar while
driving). Then a **Drive** list: *Track fuel on this drive* (switch row), *Speed vs fuel ›* (opens the existing speed
panel in a pushed screen; the subtitle is a one-line summary), *Compare routes ›* (the existing comparison panel),
*Diagnostics ›* (only with `?debug`). Then **Today**: *Last fill-up* row. Empty state (no route): the existing
"Open a load's route on the Map" card.

**Fuel → Fill-ups** `[p2]`: a week stepper (`‹ This week ›`), hero `$689 · 203 gal` with *Avg price*, *MPG*
(measured, from usable intervals ending that week) and *Saved*. Then a list of that week's fill-ups (place, day and
time, $ and gal). Tapping a fill-up opens a **sheet**: gallons, price, odometer, engine hours, the linked stop on the
map, and its interval (the existing interval table moves here, for one interval). Sync status is one note line.

**Fuel → Days** `[p3]`: a list of recorded days (date; `mi · driving time · stops`; right side `mpg` and `$ fuel`).
Tapping one **pushes** the Day screen. *Compare several days* opens the existing multi-select picker in a sheet and
pushes a combined Day screen. Empty state: "No recorded days yet", with buttons *Check the bot* and *Import files*
(the same actions as Settings → Trip recorder).

**Day screen** `[p4]` (pushed, back = "Days", map button top right = *Show track on map*):
- 4 tiles: *Driven* (mi, moving time), *Fuel* (measured mpg and gal $ if an interval covers the day, else `≈`
  modelled), *Idle* (time, `≈ $`), *Cruise* (GPS mph, `≈` dash mph).
- **Timeline**: the existing bar (`renderTimeline` without its legend) plus one row of stop chips (`① Fuel 25 min`
  …; a detention chip is amber).
- **More about this day** list, each row pushing its own screen that holds the existing section:
  - *Stops*: subtitle `4 stops · 1 detention (1 h 10 min)` → stop list + detention blocks with Copy (`renderNotes`
    + `renderDetentions`);
  - *Where the fuel went*: subtitle = the 2 biggest causes → `[p5]`;
  - *Weather*: `13 mph tailwind · 41°F · 51 min rain` → the weather tiles (`renderWeather`);
  - *Fill-up intervals*: `1 usable of 2` → the intervals (`renderIntervals`);
  - *Driving*: `3 harsh events · 55.9 mph engine-on avg` → the remaining figure tiles (`renderStats`).

**Where the fuel went** `[p5]`: hero *Burned · Model · Gap* (one line), then the cause list (name, thin bar,
gallons). Dollars and the accuracy/priors/fitted text go into *How this is worked out*. With several intervals, a
row per card (*The selected days*, *Between two fill-ups · Dec 9 8:12 → 11:40*) pushes that card. Do not show them
all inline.

**Finance → Week** `[p6]`: week stepper, hero **NET PROFIT** (big, green; red if negative), `from $1,800 gross ·
N loads`, a stacked bar *Net / Company / Fuel + DEF / Tolls / Fixed / Maintenance* with a legend. Then a **Loads**
list (route, day, miles; right side gross over green net). Then **Per mile** tiles: *You earned* ($ per loaded mile)
and *Break-even*. Tapping a load opens the **load sheet** `[p7]`: the calculation as a receipt, *Gross, − Company
12 %, − Fuel (gal), − DEF, − Tolls (Add ›, an inline editor), = Net*, then *Per mile* and *Per hour* tiles, then *How
net is worked out ›*. The `+` button in the header opens *Add a cost* (a one-off expense this week; see Part 4).

**Finance → Costs** `[p8]`: hero *Fixed costs per week* `$700` with `$100 a day`. The **Every week** list holds the
fixed costs; each row opens a number sheet, and *Add a weekly cost* adds a named custom row (for the owner's future
costs). The **Per mile and per load** list: Maintenance reserve, Company cut % (read-only for now; it comes from
`LOADS_UI.companyCutPercent`), DEF price.

**Settings** `[p9]`: grouped lists as in the mockup. The Truck rows open number sheets that use the existing
`settingsPanel` fields. *Advanced truck model* pushes the existing Advanced block. *Model calibration* pushes the
existing calibration section.

**Loads** `[p10]`: the week card shows **Gross** and **Net** side by side, both big. `1 load · 204 mi` goes under them.
The `company 12% / fuel est. / left` line is removed. A load row shows gross with `net $…` under it, replacing
`$8.82/mi` (that moves into the load detail). The expanded load (phone) and the pane (iPad) keep their stat boxes
but read *Gross · Net* first.

### 2.4 iPad (rail, ≥ 600 px): master and detail, not stacked
- **Fuel** `[i1]`: the left column (360–380 px) holds the segmented control and the list of the current segment
  (days, fill-ups); the right pane shows the selected item (the Day screen, the fill-up sheet content). *Now* uses
  the full width with 2 columns (hero + Drive list on the left; Speed vs fuel open inline on the right).
- **Finance** `[i2]`: the left column holds the weeks list (week, loads count, green net over gross); the right pane
  holds the week: hero + 4 tiles (*Earned, Break-even, Fuel, Fixed so far*), then the loads list. A load opens as a
  sheet centred over the pane (iPad) or from the bottom (phone).
- The pushed screens open **inside the right pane** on iPad, with a back button in the pane header. They never cover
  the master list.
- The 1,194 × 834 landscape screen must show no empty half. Portrait (834 wide) keeps the two panes; Split View under
  600 px falls back to the phone layout (as today).

### 2.5 Native-feel checklist (Part 7 checks each one)
- One-row segmented control (`role="tablist"` with `role="tab"` buttons, or a radio group), **sticky** under the
  title, 36–40 px tall in a 44 px hit area.
- Large title (32 px) that collapses into a 17 px centred title in a thin bar once the user scrolls
  (IntersectionObserver on the `<h1>`, no scroll handlers).
- Push transition: the new screen slides in from the right (250 ms ease-out), the back button slides it out, and an
  edge swipe from the left (start x < 24 px, distance > 80 px) goes back. Use `history.pushState` so the Android back
  button and browser Back work. No animation under `prefers-reduced-motion`.
- Bottom sheet: dimmed background, a grab handle, swipe down to close, Esc closes, focus is trapped while open and
  returns to the opener on close, `aria-modal="true"`, and it stops at 92 % of the height (content scrolls inside).
- Rows: an `:active` pressed background (no hover-only states), `-webkit-tap-highlight-color: transparent`,
  `touch-action: manipulation`, and `user-select: none` on chrome (not on numbers).
- `overscroll-behavior: contain` on page scrollers; `env(safe-area-inset-*)` padding for the header, the tab bar and
  sheets.
- Remember the last segment per page (`localStorage`) and the scroll position per segment (in memory).
- Numbers use `font-variant-numeric: tabular-nums`. Money is green for net/positive, red for negative; never
  colour-only (the sign or the word "Net" is always there).
- Skeleton rows while loading instead of status sentences; errors stay a toast plus an inline *Try again* row.

---

## 3. Architecture

### 3.1 One money calculation (fixes finding 2)
Create `src/money/` (**not** `src/finance/`: that folder is the legacy Finance API mode; leave it alone).

```
src/money/
  ledger.ts        pure: loadMoney(load, inputs) and weekMoney(week, inputs). The ONLY place that subtracts
                   the company cut, fuel, DEF, tolls, fixed costs and maintenance. Unit-tested.
  costs.ts         moved from src/trip/costSettings.ts (keep a re-export there for one part, then remove it);
                   adds custom weekly cost rows { id, name, usdPerWeek } and one-off expenses { id, date, name, usd }.
  measured.ts      a tiny localStorage store: per load id, the measured fuel gallons/$ and DEF that Trips worked
                   out (written by tripsView after loadInsights runs). Finance reads it without running the model.
  months.ts        pure: group week totals into calendar months (a week split across months is split by days).
src/finance-page/  (or src/money/ui/) the Finance page: page.ts, weekView.ts, loadSheet.ts, costsView.ts, monthView.ts
```

**Definitions (implement exactly, unit-test each):**
- `fuelUsd(load)`: the measured value from `money/measured.ts` if there is one, else the saved estimate
  (`FuelStore` record `costUsd`), else `null`. Report which one was used (`'measured' | 'estimated' | null`).
- `defUsd(load)`: the measured DEF if present, else `fuelGal × TRIP.costs.defShareOfDiesel × (costs.defPerGal ?? TRIP.costs.defPerGalAssumed)`
  (the existing rule in `insights.ts`).
- `loadNet = rate − rate × companyCut − fuelUsd − defUsd − tolls(load)`; `null` when `rate` is null. When `fuelUsd`
  is null, the net is shown as `net —` with the subtitle `fuel pending`. Never treat missing fuel as $0.
- `weekNet = Σ loadNet − fixedWeekly × daysCounted / 7 − maintPerMile × weekMiles − oneOffExpenses(week)`, where
  `daysCounted` is 7 for a past week and `daysSoFar(monday, today)` for the current week (existing function in
  `insights.ts`; move it).
- Week membership stays `groupByWeek` from `src/loads/weeks.ts` (delivery-date rule, Monday exception).
- *Break-even per loaded mile* = (all of the week's costs except the company cut) ÷ loaded miles; *You earned per
  loaded mile* = gross after the cut ÷ loaded miles. Loaded miles = the load's bar miles (`barMiles`) unless Trips
  measured them.
- Replace the money parts of `src/loads/weeks.ts` (`companyUsd`, `afterFuelUsd`), `src/loads/loadView.ts`
  (`statBoxes`) and `src/trip/insights.ts` (`afterCut`, the net) with calls to `ledger.ts`. Loads, Finance and the
  load sheet must show **the same net for the same load**. Add a unit test that feeds one load through all three
  paths.

### 3.2 Shared UI pieces (new, in `src/ui/`)
```
segmented.ts   one-row segmented control; value + onChange; remembers its value under a key
stack.ts       push/pop navigation inside a container (phone: the page; iPad: the detail pane); title, back
               label, history integration, edge swipe, reduced motion
sheet.ts       bottom sheet (phone) / centred sheet (iPad): open(content, {title}), close, focus trap, swipe-down
listRow.ts     row({ title, subtitle?, value?, valueSub?, icon?, tone?, onClick? | toggle? }) → <button> or a
               switch row
hero.ts        hero card: caption, big value, sub line, optional bar + legend, optional pair of figures
tile.ts        reuse src/trip/tripTile.ts if it fits; otherwise a smaller tile without tags
largeTitle.ts  header with the large title and actions (gear, +), collapsing into a thin bar
infoSheet.ts   the "How this is worked out" sheet: takes the existing explanatory strings
```
CSS: one new `src/styles/native.css` for these pieces, using the existing tokens (`--c-bg`, `--c-panel`,
`--c-primary`, `--c-muted`, `--c-border`, the light and dark themes). Add `--c-card` (a lighter panel), `--c-ok`
and `--c-bad` tokens in both themes. Do not introduce a new colour palette.

### 3.3 Reuse, do not rewrite
The section renderers stay as they are and only get new homes:
`renderStats`, `renderTimeline`, `renderNotes`, `renderWeather`, `renderIntervals`, `renderModel`, `renderDetentions`,
`renderCalibration`, `createSettingsPanel`, `createSpeedPanel`, `createComparisonPanel`, `createDiagnostics`,
`renderFillups` (its list part), `createRecordedView`. Their explanatory paragraphs (`tr-note` / intro `<p>`s) get
an option `{ compact: true }` that leaves the paragraph out; the paragraph text goes into the info sheet instead.

`tripsView.ts` (319 lines, already over the limit) is split: the data/model orchestration stays as
`src/trip/tripController.ts` (no DOM; it exposes the `TripResult`, the weather, the model, the cards and their
state, and `subscribe`), and the new screens (`daysList.ts`, `dayScreen.ts`, `fuelWentScreen.ts`) render from it.

### 3.4 Navigation
- `src/nav/tabs.ts`: add `'finance'` and `'settings'` to `Tab`. `settings` is not in the bottom bar; on the rail it
  is the bottom item. Keep the existing `?finance=1` → Loads rule (the Telegram login). Update `tests/unit/nav`.
- Phone bottom bar: 5 items at 20 % width each. Check 360 px wide: the labels must not wrap; use 11 px labels.
- A rotated phone keeps the slim rail; Finance and Settings must fit (icons only, labels hidden under 420 px height).

---

## 4. Parts (one per session)

### Part 1: UI kit + navigation shell
- Build `segmented`, `stack`, `sheet`, `listRow`, `hero`, `largeTitle`, `infoSheet` and `native.css`.
- Add the Finance tab (an empty page with the large title, *Coming next*) and the Settings tab (an empty page).
- Unit tests: stack history (push, back, popstate), segmented persistence. e2e `nav.spec.ts`: 5 tabs on the phone,
  rail with Settings at the bottom, Back closes a pushed screen, Esc closes a sheet, focus returns to the opener.
- Accessibility: axe clean in light and dark on a demo stack + sheet (a test-only route or the empty pages).

### Part 2: the money ledger
- `src/money/ledger.ts`, `costs.ts` (moved and extended), `measured.ts`, plus the unit tests from §3.1, including
  the "same net in all three paths" test and the edge cases: no rate, no fuel yet, a current week on Monday (1 day
  counted), a past week (7 days), a negative net, a custom cost row, a one-off expense.
- Switch `loads/weeks.ts`, `loads/loadView.ts` and `trip/insights.ts` to the ledger. Make tripsView write
  `measured.ts` after `loadInsights`.
- No visible change yet except that Loads and Trips now agree. Update the e2e expectations that read those numbers.

### Part 3: Finance page
- Week (`[p6]`), the load sheet (`[p7]`) with the inline tolls editor (writes `costs.tolls`), Costs (`[p8]`) with
  custom weekly rows and the number sheet, and Month (a list of months; each shows gross, net and loads, and opens
  its weeks).
- The `+` header button: *Add a cost* sheet (name, amount, date, defaults to today) → a one-off expense.
- iPad: two panes (`[i2]`).
- Empty and logged-out states: "Log in on the Loads page to see your money" with a button to Loads.
- e2e `finance-page.spec.ts` (phone 390×844 and iPad 1194×834, all network mocked like `trips.spec.ts`): net shown
  for the story load and equal to the Loads page's net; typing insurance updates the hero; a custom cost row persists
  over a reload; axe clean in light and dark; no horizontal scroll; every button ≥ 44 px.
  Screenshots to `tests/e2e/shots/finance-*.png`.

### Part 4: Fuel → Now and Fill-ups; remove By week / Recorded / Truck
- Rewrite `src/fuel/page.ts` as a shell with 3 segments; `tripCards.ts` becomes the Now screen `[p1]` with pushed
  *Speed vs fuel*, *Compare routes* and *Diagnostics* screens.
- Fill-ups `[p2]`: the week stepper, hero, list, and the fill-up sheet (the interval table for that fill-up).
- Remove `byWeek.ts` (Finance replaces it) and the theme button. Move Truck and Recorded out (Part 6 gives them their
  new home. Until then, link to Settings).
- Update `tests/e2e/fuelpage.spec.ts`, `fuel.spec.ts` and the `fuelView` helper (new names: `Now`, `Fill-ups`,
  `Days`).

### Part 5: Fuel → Days and the Day screen
- Split `tripsView.ts` into the controller plus screens (§3.3). Days list `[p3]`, Day screen `[p4]`, Where the fuel
  went `[p5]`, and the Stops / Weather / Fill-up intervals / Driving screens. Each existing section appears in
  exactly one place.
- *Week and money* and *Cost of each load* are **removed from Trips** (they live in Finance now). *Costs you enter*
  is removed (Finance → Costs). *Calibrating the truck model* moves to Settings (Part 6).
- The summary lines in the Day list and in the "More about this day" subtitles come from pure helpers
  (`daySummary.ts`), unit-tested (biggest causes, detention count, weather one-liner).
- iPad: two panes `[i1]`.
- Update `trips.spec.ts`: the assertions stay, but each one first opens the screen where its section now lives.
  Keep the region names (`Trip figures`, `Timeline`, `Fill-up intervals`, `Weather`, `Where the fuel went`) so the
  assertions survive. Screenshots `trips-*` refreshed.

### Part 6: Settings page
- Truck (number sheets over `settingsPanel`'s fields, *Reset to defaults*, *Advanced* pushed), Trip recorder
  (*Recorded days* pushes the existing recorded view without its intro paragraph; *Import files*; *Check the bot*;
  *Model calibration* pushes `renderCalibration`), Appearance (night mode as a switch row; remove the theme button
  from every header), Account.
- Update `trip.spec.ts` (import now starts from Settings → Trip recorder, or from the Days empty state) and the
  calibration part of `trips.spec.ts`.

### Part 7: Loads gross/net and the polish pass
- Loads week card and rows as in `[p10]` (uses the ledger).
- Go through the §2.5 checklist item by item, in light and dark, at 360×780, 390×844, 412×915, 844×390 (rotated
  phone), 834×1194 and 1194×834. Fix anything that wraps, overflows or falls under 44 px.
- Information-sheet copy: the "How this is worked out" sheets hold the paragraphs removed in Parts 4–6. Check that
  no explanation was lost (grep the old strings).
- Refresh every screenshot in `tests/e2e/shots/` that changed, and add
  `docs/review/fuel-finance/after/` with the same views as `before/`, for comparison.
- Update `README.md` (pages), `docs/PROGRESS.md`, `CHANGELOG.md`.

---

## 5. Rules for the agent
- Do not change any calculation in `src/trip/` or `src/truck/` (model, calibration, stops, weather) except to move the
  money arithmetic into the ledger (Part 2). This is a presentation and organisation change.
- Do not delete information. Every figure shown today must still be reachable in at most **2 taps** from its page.
  Keep a table in `docs/DECISIONS.md` (old location → new location) as you move things.
- Keep the accessibility names of the regions and buttons that tests use, unless the screen they are on is gone.
- Phone first: build and screenshot at 390×844 before looking at the iPad layout.
- No new runtime dependencies. No framework.
- When a module goes over ~300 lines, split it before committing.

## 6. Open questions for the owner (ask once, at the start of the part that needs it; defaults in brackets)
1. Company cut: keep it fixed at 12 % in config, or editable in Finance → Costs? [read-only, shown in Costs]
2. Should one-off expenses (repairs, lumper) be typed in the app, or come from the bot later? [typed in the app,
   saved on the device, like the other costs]
3. Costs saved on the device only, or on the bot as well (like the fuel estimates)? [device only for now; build
   `costs.ts` behind an interface so a bot store can be added]

## Status
| Part | Title | Status |
|---|---|---|
| 1 | UI kit + navigation shell | ☑ |
| 2 | Money ledger | ☑ |
| 3 | Finance page | ☑ |
| 4 | Fuel → Now and Fill-ups | ☐ |
| 5 | Fuel → Days and Day screen | ☐ |
| 6 | Settings page | ☐ |
| 7 | Loads gross/net + polish | ☐ |
