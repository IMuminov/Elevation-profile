# Navigation redesign — Loads · Map · Fuel (version A)

Build plan for an agent (Sonnet) to execute. It is the plan, the rulebook and the status table.
**Do one part per session, in order. At the end of each part: `npm run check` passes, tick the status table,
log deviations in `docs/DECISIONS.md`, commit, then STOP and report.** Read `CLAUDE.md` first; its conventions
(strict TS, no framework, `h()` helper, magic numbers in `src/config.ts`, pure logic + unit tests, modules < ~300
lines, `http.ts` for every network call, ≥ 44 px touch targets) all apply here.

The approved design is the canvas "Loads · Map · Fuel — navigation options"
(https://claude.ai/artifact/XtwKf4U7kKgj3DquYCLrAo), **version A**. Artboards to build from:

| Screen | Phone (390 × 844) | iPad landscape (1194 × 834) |
|---|---|---|
| Loads | `Main` (A — bottom tabs, weeks stacked) | `iPadA` |
| Map | `MapRoute`, `MapElevation`, `MapLive` | `MapiPad` |
| Fuel | `FuelTrip`, `FuelWeeks`, `FuelTruck` | `FueliPad` |
| Rules | `Artboard-f81m` ("The rules: week, live, fuel") | |

Versions B and C, and `MapTab`, are **not** to be built. All numbers on the canvas are sample data; never copy them
into the app or tests as facts.

---

## 1. What changes, in one paragraph

Today the map is the base of the app and Loads, Truck (fuel) and Finance are overlays opened from buttons scattered
through the route panel, the elevation panel and the loads header. After this work the app has **three equal
pages — Loads, Map, Fuel — switched by one navigation bar**: a bottom tab bar on phones, a left side rail on
wider screens. Loads is the start page and groups loads **by week** with the **weekly gross** on top, marks a load
in progress with a flashing red **LIVE** badge, and shows each load's **fuel cost**, worked out once in the
background and saved. Elevation, Tolls and Live tracking become modes of the **Map menu** (Route · Elevation ·
Tolls · Live), not separate places. The Truck page becomes the **Fuel** page (This trip · By week · Truck).

## 2. Rules (decided — implement exactly)

### 2.1 Which week a load counts in
- A week runs **Monday 00:00 to Sunday 23:59**, keyed by the ISO date of its Monday (`"2026-12-07"`).
- A load counts in the week of its **delivery date**.
- **Monday exception:** if the delivery date is a Monday **and** the pickup date is before that Monday, the load
  counts in the **previous** week.
- Examples (these become unit tests): Sat→Mon: previous week. Sun→Mon: previous week. Sat→Tue: the new week.
  Mon→Mon: the new week. Mon→Tue: the new week. Fri→Sun: that week.
- Dates are **calendar dates at the stop** (the date written in the load message), not converted to the device's
  time zone.
- Not delivered yet: use the **scheduled** delivery date (same rule).
- No delivery date: use the pickup date (no Monday exception). Neither date: put the load in an
  **"Undated"** group at the end, ordered by when the bot saved it.
- **Weekly gross** = sum of the rates of the week's loads. A load with no rate adds $0 and the week shows
  "1 load has no rate yet".

### 2.2 When a load is LIVE
- Live when `pickupAt ≤ now < deliveryAt`.
- Times are read from the message text (`stop.when`) and interpreted **in the stop's local time zone**, derived
  from the stop's US state (table in §4.2). The result is an absolute instant (epoch ms) so it can be compared
  with `Date.now()`.
- A date with no time: pickup counts from **00:00** that day, delivery until **23:59** that day (log in DECISIONS).
- Missing either date → never live.
- Re-evaluate every `LOADS_UI.liveTickMs` (30 s) while the Loads page is visible, and on visibility change.
- A live load is **pinned first** in its week and its week opens by default. Badge: red pill, white flashing dot
  (`@keyframes` blink, 1 s), the word **LIVE**; the dot stops flashing under `prefers-reduced-motion`. The badge
  has text, so it does not rely on colour alone.

### 2.3 Fuel cost per load — calculated once, saved
- In the background, the first time a load has both a pickup and a delivery address (or ZIP), the app:
  1. geocodes both stops (`searchPlaces`; ZIP fallback marks the result `approximate`),
  2. routes pickup → delivery with the user's routing settings (`getRouter(store state).route`, first route),
  3. builds the elevation profile (`buildProfile`),
  4. runs the Fuel page's model at the user's **normal cruising speed** (`SimulationClient.run`, the same
     scenario the Truck forecast calls its *reference*), adds deadhead gallons exactly as
     `src/finance/fuelEstimate.ts` does (`deadheadMiles / FINANCE.deadheadMpg`),
  5. prices it with the **diesel price set on the Fuel page** at that moment,
  6. **saves** the record (§4.4).
- After that the saved record is used everywhere and **never recalculated automatically**: not when the price,
  truck settings or model change. If the load's addresses change later, the record is marked stale and the load
  shows a **Recalculate** button (the only way to recalculate).
- No diesel price yet: save the gallons with `costUsd: null`; the load shows "Add a diesel price on the Fuel
  page". When a price is first entered, records with `costUsd: null` get their cost **once** from that price
  (gallons are not re-run). Log in DECISIONS.
- Failure (geocode/route/profile fails): record the failure in memory, retry at most
  `LOADS_UI.fuelRetries` times per session with backoff; the load shows "Fuel estimate failed — Retry".
- Jobs run **one at a time**, oldest-unestimated first, never more than one request in flight to Photon/Valhalla
  (public services), pause while the page is hidden, and use their **own** `SimulationClient` (its `run()`
  cancels the previous run, so sharing the Fuel page's client would cancel the page's forecast).
- The weekly fuel total = sum of the saved costs of the week's loads; "after fuel" = gross − fuel.

## 3. Decisions the agent must not reopen
- No framework, no new runtime dependency. Navigation is ~3 small modules.
- Pages stay mounted and are **hidden, not destroyed**, when switching (same as today), so the map, GPS tracking,
  route and forecast survive tab switches. The map container keeps its size when hidden (use
  `visibility:hidden` + `position:absolute`/`inset:0`, not `display:none`, and call `map.resize()` on show) —
  follow how `finance-open` / `truck-open` hide `#ui-root` today.
- Breakpoint: phone layout below `WORKSPACE_MIN_WIDTH` (600), rail layout at and above it (same switch
  `src/ui/layout.ts` uses), so iPad portrait, landscape and Split View get the rail.
- The **Finance API mode** (`src/finance/`, owner hostname, D1) is not linked from the new nav. Do not delete it;
  `openFinance` and `resolveFinanceEntry` stop being called. Log it in DECISIONS. Loads always uses `src/loads/`.
- Where fuel records are stored: **see D1 below** — build Part 4 against the `FuelStore` interface so either
  backing works.

### D1 — needs the user's answer before Part 4 (ask once; default if no answer)
Where the saved fuel estimates live:
- **(a) recommended:** in the load-board bot (new `POST /api/loads/:id/fuel`, KV key `fuel`), so phone and iPad
  show the same number; plus a local copy for instant display. Needs a small change and a deploy of the
  `IMuminov/load-board-bot` repo (Part 4b). Free-plan cost: one KV write per load.
- **(b)** on this device only (`localStorage`). No bot change, but each device calculates its own estimate.

Default if not answered: build (b) behind `FuelStore` in Part 4 and leave Part 4b unstarted.

---

## 4. Architecture

### 4.1 New and changed modules

```
src/nav/
  tabs.ts          pure: Tab = 'loads' | 'map' | 'fuel'; tabFromUrl(url), urlForTab(tab, url) — unit-tested
  shell.ts         builds the nav bar (bottom tabs on phone, side rail ≥ 600 px), owns the current tab,
                   shows/hides pages, history.pushState + popstate, focus to the page <h1> on switch
  icons.ts         the three stroke icons (list, folded map, fuel pump) as inline SVG
src/loads/
  time.ts          pure: parseStopWhen(when) → { date: 'YYYY-MM-DD', minutes: number|null } | null;
                   zoneForState(state) → IANA zone; stopInstant(stop, edge: 'start'|'end') → epoch ms | null
  weeks.ts         pure: weekKeyOf(load) per §2.1, groupByWeek(loads, fuel) → Week[] (newest first),
                   weekLabel(key, todayKey) ('This week' / 'Last week' / 'N weeks ago' + 'Dec 7 – 13')
  live.ts          pure: isLive(load, now) per §2.2
  fuelStore.ts     FuelStore interface + LocalFuelStore (localStorage) [+ BotFuelStore in Part 4b]
  fuelJob.ts       the background queue of §2.3 (deps injected: geocode, route, profile, simulate, store, now)
  fuelRecord.ts    pure: buildFuelRecord(...) and addressesHash(load) — unit-tested
  page.ts          rewritten: week sections + load rows + expanded detail (phone) / list + detail pane (rail)
  summary.ts       keep placeOf/placeName/barMiles; pickupTime/newestFirst replaced by time.ts/weeks.ts
src/ui/
  mapMenu.ts       Route · Elevation · Tolls · Live segmented control; writes store.mapMode
  routeSummary.ts  the Route mode card (miles, time, tolls, saved fuel of the matching load, alternatives,
                   Share, GPX) — moved out of routePanel.ts, not rewritten
src/fuel/
  page.ts          Fuel page shell: This trip · By week · Truck; wraps the existing truck UI pieces
  byWeek.ts        By week view (same week sections as Loads, fuel as the big number)
```

Changed: `src/main.ts` (boot the shell; Loads default; no more `openTruck`/`openFinance` wiring into panels),
`src/ui/routePanel.ts` and `src/ui/profilePanel.ts` (remove the Truck and Finance buttons), `src/ui/layout.ts`
(phone bottom sheet shows the panel of the current map mode; rail mode keeps the elevation chart docked under
the map), `src/truck/ui/mount.ts` + `page.ts` (no own close/back button; mounted into the Fuel page),
`src/state/store.ts` (`mapMode`, `routeSource`), `src/config.ts` (`NAV`, `LOADS_UI`, state→zone table),
CSS (`src/styles/nav.css` new; `loads.css`, `truck.css` adjusted).

### 4.2 Stop times and time zones (`src/loads/time.ts`)
- `parseStopWhen` accepts the two formats today's code already handles (`pickupTime` in `summary.ts`):
  `12-06-2026 asap` and `12/08/26 @ 21:00`. **Before writing it, collect every `when` value in
  `tests/unit/loads` and `load-board-bot/tests/fixtures` and make each one a test case**; support any other
  format found there. If a time range appears (e.g. `08:00-14:00`), use the first time for a pickup's start and
  the last time for a delivery's end. Month first. Two-digit years → 20xx. Anything unparseable → null (never
  guess).
- `zoneForState`: a table in `config.ts` of the 50 states + DC → one IANA zone. States split across zones
  use their most populous zone (e.g. TX → America/Chicago, FL → America/New_York, IN → America/Indiana/Indianapolis,
  AZ → America/Phoenix, TN → America/Chicago, KY → America/New_York, OR → America/Los_Angeles,
  ID → America/Boise, ND/SD/NE/KS → America/Chicago, MI → America/Detroit). Unknown state → the device's zone,
  and log it in DECISIONS.
- Convert local wall time → epoch ms with `Intl.DateTimeFormat(..., { timeZone })` offset lookup (two-pass to
  handle DST). Unit-test a DST-change day.
- The state comes from `placeOf(stop)?.state` (already parses `"…, NJ 07097"`).

### 4.3 Store additions (`src/state/store.ts`)
- `mapMode: 'route' | 'elevation' | 'tolls' | 'live'` (default `'route'`; persisted like other UI settings).
- `routeSource: { kind: 'user' } | { kind: 'load'; loadId: string }` — set to `load` only when the app filled
  the waypoints from a load. Used for the Map's "Live load's route" banner and so the app **never replaces a
  route the user made**.

### 4.4 Fuel record (`fuelRecord.ts`)
```ts
interface FuelRecord {
  v: 1; loadId: string; addressesHash: string;      // hash of pickup+delivery address/zip text
  gallons: number; loadedMiles: number; deadheadMiles: number; mpg: number;
  pricePerGal: number | null; costUsd: number | null;
  cruiseMph: number; weightLb: number; modelVersion: string;   // FINANCE.fuelModelVersion
  approximate: boolean;                               // ZIP centres or reduced terrain fidelity
  calculatedAt: string;                               // ISO
}
interface FuelStore { get(id): FuelRecord | null; all(): Map<string, FuelRecord>; put(r): Promise<void>;
  subscribe(fn): () => void }
```
`LocalFuelStore` key: `ep:fuel:v1` (one JSON object keyed by load id). Never overwrite a record unless the caller
passes `{ replace: true }` (only the Recalculate button does).

---

## 5. Parts

### Part 1 — Navigation shell (no content changes)
1. `src/nav/tabs.ts` + tests: `?tab=map` / `?tab=fuel`; no `tab` → loads; legacy `?map` or a shared route
   `r=` → map; `?finance=1` / `tgWebAppData` → loads (keep the Telegram login handling in `main.ts` as is).
2. `src/nav/shell.ts`: phone — fixed bottom bar, three equal buttons (icon + label, 12 px label, ≥ 44 px tall,
   `padding-bottom: env(safe-area-inset-bottom)`), current one blue `#1565c0` and `aria-current="page"`;
   rail — 92 px column on the left, 72 px wide items, current item on a light-blue tile. It is a
   `<nav aria-label="Pages">` with real `<a href="?tab=…">` links (click handler does pushState; middle-click
   still works). Resizing across 600 px swaps bar ↔ rail without re-creating pages.
3. Pages: Loads = existing loads page; Map = existing map UI (`#map` + `#ui-root`); Fuel = existing Truck page.
   Show/hide per §3. Map: `map.resize()` when shown. Remove the loads page's own "Loads / Map" buttons, the
   Truck page's back button, and the Truck/Finance buttons in `routePanel.ts` and `profilePanel.ts`.
4. Content area leaves room for the bar (phone: bottom padding = bar height; rail: left margin 92 px). The map's
   bottom sheet and stats strip sit above the bottom bar.
5. E2E (`tests/e2e/nav.spec.ts`, network mocked like the existing specs): opens on Loads; each tab shows its page
   and updates the URL; Back returns to the previous tab; reload keeps the tab; `?r=` opens Map; at 1194×834 the
   rail is visible and the bottom bar is not; at 390×844 the reverse. Update `loads.spec.ts`, `truck.spec.ts`,
   `layout.spec.ts`, `ipad.spec.ts` where they click the removed buttons.

### Part 2 — Loads: weeks, weekly gross, LIVE (phone + rail)
1. `time.ts`, `weeks.ts`, `live.ts` with unit tests for every example in §2.1 and §2.2 (incl. DST, date-only,
   missing dates, ranges, Monday exception, undated group, rate missing).
2. Rewrite `src/loads/page.ts` to the `Main` artboard (phone):
   - header: "Loads" (h1) + "Updated 7:29" status + Refresh; Log out and the theme toggle move into a small
     "⋯" menu button (≥ 44 px) to free the header.
   - one card per week, newest first: caption `THIS WEEK · DEC 7 – 13` (12 px caps, grey), weekly gross 30 px
     bold + "weekly gross", one line `3 loads · 1,685 mi · fuel est. $939 · after fuel $4,411`, Show/Hide.
     This week (and any week with a live load) open by default; the rest closed. Open/closed state per week kept
     in `sessionStorage`.
   - load row: [LIVE badge] route `City, ST → City, ST` (wraps, no ellipsis), second line
     `Wed 2 PM → Fri 8 AM · 535 mi`, rate right-aligned. Tap expands one load at a time.
   - expanded: Rate, **Fuel (estimate) − $298** in red, divider, **After fuel**, the note
     "535 mi ÷ 6.9 mpg × $3.85/gal. Calculated once on Dec 9 and saved." and a "Show route on map" link.
     Keep the existing extra lines (load #, broker, equipment/weight/commodity, "Original message" details).
     Until Part 4 the fuel lines read "Fuel estimate: coming soon" (hidden behind a feature flag, not shipped
     text) — or simply build Part 4 before shipping.
3. Rail layout (`iPadA`): middle column 440 px with the same week cards; selecting a load (not expanding)
   fills the right pane: LIVE badge, route title, times, a small static route preview (use a MapLibre static
   snapshot only if cheap; otherwise a simple SVG of the route line from the saved route geometry or omit it),
   four stat boxes Rate / Fuel (estimate) / After fuel / Miles, the fuel note, and the button
   "Open route on the map". First load of the newest week is selected by default; the live load wins.
4. "Show route on map" / "Open route on the map": set waypoints to the load's stops (geocode as in §2.3 step 1,
   reuse cached coordinates from the fuel job when present), `routeSource = load`, switch to the Map tab.
5. Live tick timer + visibility handling (§2.2). Live badge CSS in `loads.css`.
6. E2E: fixture loads spanning two weeks incl. a Sat→Mon load (lands in last week), a live load (freeze
   time with `page.clock`), a load with no rate; check grouping, gross text, LIVE visible, expand/collapse,
   rail selection at 1194×834.

### Part 3 — Map menu (Route · Elevation · Tolls · Live)
1. `mapMenu.ts`: segmented control. Phone: chips under the stops card (selected = blue fill, white text), plus
   the existing settings gear at the right. Rail: a 4-column segmented control in the side panel under the
   stops card. Writes `store.mapMode`.
2. Phone (`MapRoute/MapElevation/MapLive`): top = stops card (the existing search inputs restyled as one card
   with a dot per stop and "+ Stop"); above it, when `routeSource.kind === 'load'` and that load is live, a row
   with the LIVE badge, "Live load's route, loaded for you" and a "Load" link back to it. The bottom sheet shows
   **only the panel of the current mode**:
   - Route → `routeSummary.ts`: caption ROUTE, `535 mi` (30 px) + `8 h 40 min`, line "Tolls $48.20 · fuel est.
     $298 (saved with the load)" (fuel only when the route is a load's), alternatives as rows (selected row light
     blue), Share and GPX buttons. Moves the alternatives list + share/GPX out of `routePanel.ts`.
   - Elevation → existing `profilePanel` (chart, climb/descent/max grade, steep sections list styled as rows).
   - Tolls → existing `tollPanel` (total, per-road rows, avoid-tolls switch with the miles/fuel it adds).
   - Live → existing `liveControls` + `aheadPanel` as a 2×2 grid: net climb next 10 mi, next steep grade,
     miles to delivery, fuel left to burn (from the Fuel page's live tracker; hide the box when unknown), plus
     Start/Stop GPS and steep alerts.
   Panels are **re-parented**, never re-created (keep layout.ts's rule).
3. Rail (`MapiPad`): side panel = h1 "Map", stops card, segmented menu, the current mode's card; the map fills the
   rest; the elevation chart stays **docked under the map in every mode** (as the workspace layout does today),
   so in rail mode the Elevation card shows the summary + steep sections only.
4. Auto-load the live load's route: when the Map tab is opened, a load is live, and the map has no route or
   `routeSource` is a load — load the live load's route. Never when `routeSource.kind === 'user'`.
5. E2E: switching modes swaps the sheet content (phone) / card (rail); the chart stays visible in rail mode;
   share/GPX still work; tolls avoid toggle still reroutes; live mode starts the simulator.

### Part 4 — Background fuel estimate per load (+ Part 4b if D1 = a)
1. `fuelRecord.ts`, `fuelStore.ts` (`LocalFuelStore`), `fuelJob.ts` per §2.3/§4.4, all deps injected; unit tests
   with fakes for geocode/route/profile/simulate: computes once; never twice for the same load; marks stale on
   address change; respects retries/backoff; one job at a time; no price → `costUsd: null`, then filled once
   when a price appears; gallons math equals `previewEstimate` for the same inputs.
2. Wire it in `main.ts`: start after loads arrive (and on each refresh), regardless of the current tab; the
   truck settings come from `createSettingsStore(localStorage)` (same store the Fuel page uses — share one
   instance, don't create a second).
3. Loads page shows the record (§Part 2.2 expanded block, weekly totals); "Calculating fuel…" while queued/
   running; "Fuel estimate failed — Retry"; stale → "Addresses changed — Recalculate".
4. **Part 4b (only if D1 = a)**, in the `IMuminov/load-board-bot` repo, its own branch and PR:
   `POST /api/loads/:id/fuel` (owner-only, same Telegram auth as `GET /api/loads`; body = FuelRecord; refuses to
   overwrite an existing record with the same `addressesHash` unless `?replace=1`; KV key `fuel`, one JSON map);
   `GET /api/loads` returns `fuel` alongside `loads`; CORS allows `POST` and `Content-Type`. Tests in
   `tests/worker.test.mjs`. Then `BotFuelStore` here: reads from the GET, writes via POST, keeps the local copy
   for instant display and offline. Deploying the bot is the user's step — ask.

### Part 5 — Fuel page (This trip · By week · Truck)
1. `src/fuel/page.ts`: header h1 "Fuel" + "estimates" note; phone: 3-way segmented control under the header
   (`FuelTrip/FuelWeeks/FuelTruck`); rail (`FueliPad`): no segmented control — middle column = By week, right
   pane = This trip cards in a 2-column grid with the Truck settings row at the bottom.
2. This trip: re-use `metricsView`, `speedPanel`, `settingsPanel`, `comparisonPanel`, `diagnostics` from
   `src/truck/ui/`, restyled as cards:
   - trip card: LIVE badge + route when the active route is a load's; trip fuel cost (34 px) and "saved with the
     load" when a FuelRecord exists, else the live forecast's cost; gallons · trip mpg · diesel price; progress
     bar "Used so far $X · Left $Y" from the trip tracker (hidden when not tracking).
   - now card: Current MPG, Current speed (2 decimals, as today), the terrain sentence (existing `impact`).
   - cruising speed card: the existing slider + its sentence.
   - no route: one card "Open a load's route on the Map to see its fuel" with a button to the Map tab.
3. By week: same week cards as Loads (reuse the week component from Part 2 with a `metric: 'fuel'` option): big
   number = week's fuel, line `3 loads · 1,685 mi · 244 gal · 6.9 mpg`, open → each load's saved cost and
   "saved Dec 9".
4. Truck: the existing settings (weight, typical MPG, normal cruising speed, diesel price; Advanced collapsed)
   as labelled rows with the unit on the right, plus the note "Kept on this device. A load keeps the fuel
   estimate it was saved with; changing these affects only loads calculated from now on."
5. E2E: three views switch; slider updates the sentence; By week totals equal the sum of the fixture records;
   rail layout at 1194×834 shows weeks and trip together.

### Part 6 — Polish, accessibility, docs
- Dark theme for every new surface (existing `theme.css` tokens; no hard-coded colours outside the tokens added
  for this work). Contrast ≥ 4.5:1 for text, incl. 12 px grey captions (`#5b6475` on white passes; check dark).
- Keyboard: Tab order nav → page; arrow keys inside segmented controls (roving tabindex); visible focus rings.
- Screen readers: week buttons `aria-expanded`; selected rows `aria-pressed`/`aria-current`; LIVE badge text
  read as "Live"; tab switch moves focus to the page `<h1>` and announces via `src/ui/announce.ts`.
- Run `tests/e2e` incl. axe checks (`@axe-core/playwright`, already a dev dependency) on the three pages at
  390×844 and 1194×834.
- Screenshots for README (`docs/img/`), README "How to use" updated, `docs/QA.md` checklist items for the nav,
  week rule, LIVE and fuel. Remove the now-unused code paths (Truck back button, Finance buttons) once nothing
  references them; keep `src/finance/` (see §3).

## 6. Status

| Part | What | Status |
|---|---|---|
| 1 | Navigation shell | done (Nav 1) |
| 2 | Loads: weeks, gross, LIVE | done (Nav 2) |
| 3 | Map menu | done (Nav 3) |
| 4 | Fuel estimate per load (local) | done (Nav 4); D1 = (a) answered, see 4b |
| 4b | Bot storage for fuel (only if D1 = a) | built — bot branch `claude/fuel-storage` awaits review and deploy |
| 5 | Fuel page | done (Nav 5) |
| 6 | Polish, a11y, docs | not started |

## 7. Working rules for the agent
- Branch: the one the session names (e.g. `claude/<topic>`); commit at the end of each part with
  `Nav N: <title>`. **Never push to `main`** — GitHub Pages deploys every push to `main`. Ask before pushing
  anything, and before any change or deploy of `load-board-bot`.
- E2E must mock every network host (`page.route`), as the existing specs do; never call Photon/Valhalla/OSRM/the
  bot from tests. Use `npm run e2e -- --trace off`.
- When a rule in §2 can't be implemented as written (e.g. an unparseable time format seen in fixtures), keep the
  rule, handle the case conservatively (not live / undated), add a test, and log it in DECISIONS.
- Don't add sample numbers from the canvas to code, fixtures or copy.
- Stop at the end of each part with: what was done, what to check on a phone and an iPad, open questions.
