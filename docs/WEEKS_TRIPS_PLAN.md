# Weeks and trips: one model for the whole working life (findings, rules, plan)

Written 2026-12-12 at the owner's request, against `793fdea` (this repo) and `9475b7c` (`load-board-bot`).
This file is the findings, the rules, the screen designs, the parts and the status table in one place. It is written so
an agent that has not seen the conversation can do the work over several sessions.

**How to use it. Do one part per session, in order. At the start of a session: read `CLAUDE.md`, then §11 (status) and
the part you are about to do, plus the sections that part names. At the end of a part: `npm run check` passes, the e2e
specs you touched pass (`npm run e2e -- --trace off <spec>`), tick §11, add a line to §12 and to `docs/PROGRESS.md`,
log deviations in `docs/DECISIONS.md`, commit `Weeks Part N: <title>`, push, then STOP and report.** All `CLAUDE.md`
conventions apply (strict TS, no framework, `h()`, numbers in `src/config.ts`, pure logic with unit tests, modules
under ~300 lines, 44 px targets, every network call through `src/util/http.ts`).

**This repository is public. Never put a real rate, statement figure, load number, broker or address in the code, the
tests, the fixtures or this file.** Every number below is made up. Real data lives in the bot (a private repo) and in
the browser.

The prompt to start each session: *"Read CLAUDE.md and docs/WEEKS_TRIPS_PLAN.md. Do the next part that is not ticked
in §11, exactly as written, then stop and report."*

---

## 1. What the owner asked for

In his words, shortened: "One trip is a load that was picked up and delivered. That is the unit. Everything that
happens during that trip goes into that trip: the load, the weight, the elevations, the weather, the driving from the
Trip Logger, the fuel. If there is a deadhead, include it. If I idled between trips, that idling goes to the load that
was delivered; the minute I start driving to the next load, the next trip has started. The bigger object is the week.
A week contains trips and has its own totals: loads, miles, fuel, MPG, idle hours. Fuel is part of the trip and part of
the week, not separate information. My work revolves around the weekly gross, what I get, what I spend on fuel, the
fixed costs, and how much each trip earned me. Show me what I made, what I make an hour if I worked 168 hours a week,
what I make a mile."

| # | Requirement | Where it is met |
|---|---|---|
| R1 | A trip is one load, from leaving the previous load's receiver to leaving its own receiver | §3.1, §3.2 |
| R2 | The deadhead before the pickup belongs to the trip | §3.2 |
| R3 | Waiting and idling at the receiver belong to the delivered load; driving away starts the next trip | §3.2 |
| R4 | Load facts, weight, terrain, weather, driving, stops, fill-ups and fuel all hang on the trip | §3.1, §4, §6.3 |
| R5 | Trip fuel comes from the fill-ups around the trip | §4.4 |
| R6 | A week holds whole trips and has totals: loads, miles, fuel, MPG, idle hours, money | §3.3, §4.7, §6.2 |
| R7 | Load information is the authority; the Trip Logger cross-checks it | §4.1 |
| R8 | Money per week: gross, what is paid, fuel, fixed costs; money per trip | §4.6, §4.7 |
| R9 | Dollars per hour over 168 hours, dollars per mile, and other rates | §4.8 |
| R10 | Fuel is never a separate page of its own | §6.1, §6.5 |
| R11 | The same number on every screen | §3.5 (I5), Part 4 |
| R12 | Say what else is needed for the complete picture | §8 |

---

## 2. What is wrong today

The data and most of the arithmetic already exist. They are filed under four different keys, so no screen shows one
trip or one week whole.

| Information | Where it is today | Keyed by | Problem |
|---|---|---|---|
| Load, rate, net | Money → Week → a load opens in place (`finance-page/`, `money/ledger.ts`) | load, week of the delivery date | No driving, stops, terrain, weather. Fuel is an estimate, a "measured" figure from one device, or a statement share |
| Driving, stops, timeline, weather, "where the fuel went" | Trips → Days → a day (`trip/`) | calendar day picked by hand | A load spans several days; a day holds parts of two loads. The load is only a label on a stop |
| Fill-ups, MPG chart | Trips → Fill-ups (`fuel/`) | week the fuel was bought | Not tied to a trip. MPG is per tank, not per load or per week of work |
| Raw recorded days | Trips → Recorded | day, device | A day must be downloaded by hand before anything can use it |
| Week totals | Money → Week (`weekMoney`) | week | Money only: no miles split, hours, idle, MPG. A settled week uses fuel bought; an open week uses fuel estimated per load |
| Per-load measured fuel | `money/measured.ts` (localStorage) | load | Exists only on the device that opened the right days; other devices show something else |
| Costs, mileage log | localStorage | device | Phone and iPad disagree |
| Idle | Day tiles; engine hours inside a fill-up interval | day, tank | Never per load, never per week |

Structural gaps:

1. **No trip object.** `loadSpans()` in `src/trip/insights.ts` is the closest thing: it cuts the picked days into
   loaded and deadhead windows per delivered load. It works only inside days picked by hand and is not stored.
2. **Time is not tiled.** Time after a delivery belongs to nothing. Deadhead starts at the previous delivery or at the
   start of the recording, whichever the picked days happen to hold.
3. **Two week rules.** The app files a load by delivery date; the carrier pays by pickup date (DECISIONS 2026-12-11).
   A load jumps weeks when its statement arrives.
4. **Three fuel bases.** Statement share (settled), measured or modelled (one device), saved estimate (others).
5. **Derived results are not shared.** Anything worked out from the GPS track lives in the page's memory.

What already works and must be kept: the ledger as the one place that subtracts (`money/ledger.ts`); the statement
rule (`money/settled.ts`); fill-up intervals with partial and split fills (`trip/intervals.ts`); engine hours split
into driving and idle (`trip/engineHours.ts`); stop detection, load and fill-up linking, detention text
(`trip/stops.ts`, `loadLink.ts`, `fillupLink.ts`); the fuel model on a recorded track and its scaling to measured
gallons (`trip/tripModel.ts`, `modelTotals.ts`); weather per segment; the chart kit (`src/chart/`); Today; the Map.

---

## 3. The model

Two objects. A **week** holds whole **trips**. A trip is one load. Everything else is a property of one of the two.

### 3.1 Trip

One load from the bot (`Load`, `src/loads/api.ts`). Its time span is cut into four phases, always in this order:

| Phase | From | To | What belongs to it |
|---|---|---|---|
| `deadhead` | trip start (§3.2) | arrival at the pickup | empty miles, every stop on the way (fuel, rest, waiting for the load), their idle |
| `pickup` | arrival at the shipper | departure from the shipper | time on site, detention, idle |
| `loaded` | departure from the shipper | arrival at the receiver | loaded miles, stops, rest, fill-ups, idle |
| `delivery` | arrival at the receiver | departure from the receiver | time on site, detention, and any waiting or idling there after unloading |

A phase with no evidence has zero length (for example `pickup` when there is no GPS and only an appointment time).

### 3.2 Where one trip ends and the next begins (owner, 2026-12-12)

**A trip ends, and the next one starts, the moment the truck leaves the receiver.** The very first trip starts when
the truck leaves its shipper (it has no deadhead and no pickup phase; what was driven before it is "before the first
trip").

Trips are ordered by pickup time (the GPS arrival at the pickup stop when it is matched, else the appointment start,
else the statement's pickup date at noon; ties by `addedAt`). A load with neither a pickup nor a delivery date is
*undated*: it is listed apart, is in no week and takes no part in the tiling.

"Leaving the receiver" of a trip is the first of these that exists:

| # | Evidence | Time | `Src` |
|---|---|---|---|
| 1 | The owner set it by hand (§6.3, section 14) | that time | `override` |
| 2 | The GPS stop matched to the delivery (`Stop.kind === 'delivery'`, `loadId`) | the stop's end. A stop lasts while the truck stays within `TRIP.stopRadiusM`, so waiting at the receiver's dock or yard after unloading is inside it | `gps` |
| 3 | The Delivered button in the bot (Part 11) | the stamped time | `button` |
| 4 | Only the appointment | its end (`stopInstant(delivery, 'end')`); the trip is flagged "left the receiver: assumed from the appointment" | `assumed` |

When the next trip's pickup arrival is not after that time (appointments overlap and there is no GPS), the next trip
starts at the earlier of the two and is flagged "times overlap".

Example (made up). A is unloaded 09:10–10:20 on Tuesday and the truck stays parked at the receiver, engine running,
until 11:40. It then drives 40 minutes to a truck stop, parks 12:20–15:30, and reaches load B's shipper at 18:45.
Then: A `delivery` 09:10–11:40 (with 1 h 20 min of idle after unloading), A ends 11:40. B starts 11:40; B `deadhead`
11:40–18:45 holds the 40-minute move, the 3 h 10 min wait and the drive to the shipper.

Consequence: **every minute from the first trip's start to the newest departure from a receiver belongs to exactly
one phase of exactly one trip.**

**The open tail.** After the newest delivery, until a next load exists, the time, miles, idle and fuel belong to no
trip yet. They are shown as "Since your last delivery" (Today, and on top of the current week's trips) and become the
next trip's deadhead as soon as that load is in the bot. A load booked ahead owns that time at once.

A booked load whose previous trip has not left its receiver yet has status `booked` and no start.

### 3.3 Week

Monday 00:00 to Sunday 24:00, keyed by its Monday (`mondayOf`, `src/loads/weeks.ts`), on the clock of
`WORK.weekZone` (default `America/New_York`, the bot's `TIMEZONE`).

A trip belongs to one week, the first of these that applies:

1. the pay week of the statement that lists its load number (`settledWeek`, as today);
2. the week of its **pickup date** (the carrier's rule, so a trip does not change weeks when its statement arrives);
3. the week of its delivery date; else it is undated.

Rule 2 replaces the delivery-date rule of `weekKeyOf` (owner, 2026-12-12: decision D2, §7).

A week's **trips, gross, miles, fuel burned, idle, terrain and weather** are the sums of its member trips.
A week's **fuel bought, carrier deductions, typed weekly costs and statement** are those dated inside the week.
The **168 hours** bar (§6.2, section 6) is the calendar week, cut out of the phases whichever trip they belong to.
What lies outside every trip (before the first trip, the open tail) is listed on the week as "not on a load".

### 3.4 Where each figure comes from

Every figure carries its source and whether it is an estimate. Estimates show with `≈`. Missing is `—`, never `0`.

| Source (`Src`) | Meaning |
|---|---|
| `statement` | the carrier's pay statement |
| `scale` | a scale ticket typed in the bot (⚖️ Weight) |
| `dash` | read off the dash at a fill-up (trip miles, engine hours) |
| `fillups` | gallons and dollars of the fill-ups |
| `gps` | the Trip Logger's track |
| `button` | a button tapped in the bot at the moment (Picked up, Delivered: Part 11) |
| `board` | the load board message |
| `route` | the planned route on the map (the saved fuel estimate) |
| `model` | the fuel model |
| `typed` | typed in the app (costs, tolls) |
| `assumed` | a default from `src/config.ts` |
| `override` | a pickup or delivery time set by hand on the trip |

### 3.5 Invariants (unit-tested in every part that touches them)

- **I1 Tiling.** For started trips in order, `trip[i].endTs === trip[i+1].startTs`; inside a trip the phases touch;
  a trip's end is its departure from the receiver.
- **I2 Fuel is conserved.** For every closed fill-up interval, the gallons and dollars given to trips (plus
  "not on a load": time outside any trip) add up to the interval's, within 1e-6.
- **I3 One week per trip.** Every dated trip is in exactly one week.
- **I4 Sums.** A week's trip-based totals equal the sums over its trips.
- **I5 One model.** Today, the Week screen, the Trip screen and the lists read the same `WorkModel` object; no screen
  recomputes a figure.
- **I6 Missing is not zero.** A figure with no input is `null` and is drawn as `—` with the reason.
- **I7 Statement wins.** Where a statement gives a figure, it is used (the rule of `money/settled.ts`, unchanged).

---

## 4. The calculations

### 4.1 Miles

Load information is the authority; the track cross-checks it (R7). Per phase, the first source that exists:

| Miles | 1st | 2nd | 3rd | 4th |
|---|---|---|---|---|
| Loaded | load board `miles.loaded` (or `total − deadhead`) | planned route (`FuelRecord.loadedMiles`) | GPS, when it covers ≥ `WORK.miles.minCoverage` of the phase's time | `—` |
| Deadhead | statement `emptyMiles` of the load | GPS (same coverage rule) | load board `miles.deadhead` (shown as "the board's estimate") | `—` |

- GPS miles of a phase = Σ `Step.driveM` inside it, plus the straight-line length of holes where the truck moved
  (`intervalTrack().movedM`); coverage = (seconds with track + seconds of parked holes) ÷ the phase's seconds.
- `miles.total` = loaded + deadhead. It is `null` only when loaded is `null`. The first trip has no deadhead (§3.2):
  a statement's `emptyMiles` on it are listed under "not on a load".
- **Cross-check.** When GPS covers a phase and differs from the figure used by more than
  `WORK.miles.crossCheckWarnShare` (5 %), the trip shows "GPS: 812 mi, +4.1 % against the load's 780 mi".
- **Week cross-check table** (§6.2, section 5): trips' miles (plus "not on a load") · GPS miles · dash trip miles (Σ of the fill-up readings
  whose fill is in the week, dash → ground) · the carrier's truck miles (statement mileage charge ÷ rate).

### 4.2 Time

With GPS, per phase: moving seconds; stopped seconds by stop kind (`pickup`, `delivery`, `fuel`, `rest`, `traffic`,
`weigh`, `unknown`); engine-on, engine-off and unknown seconds at stops (after `applyEngineHours`); standing in
traffic (`standstillS`); unrecorded seconds (holes where the truck moved). Without GPS only the phase's length is
known; driving time is `≈ miles ÷ run mph` (`src/fuel/runSpeed.ts`, else `TRIP.engineHours.fallbackRunMph`).

### 4.3 Idle

Idle = engine running, truck not moving.

- Inside a fill-up interval that has engine hours: `engineTime()` (`src/trip/engineHours.ts`) is the fact. Its
  `idleAtStopsS` is placed on the stops (`applyEngineHours`) and so lands in the phase and trip each stop is in
  (idle at the receiver after unloading is in the delivered trip's `delivery` phase). Its
  `idleOffTrackS` is shared over the trips of the interval by their unrecorded plus engine-unknown seconds (by their
  elapsed seconds when those are all zero).
- Without engine hours: what the phone sensed (`engine: on` spans), with the unknown time shown as a range, as today.
- Without GPS but with engine hours: `idle ≈ engine hours − miles ÷ run mph`, shared over the interval's trips by
  elapsed time. Estimate.
- Idle gallons = idle seconds × `idleGalPerH` × the temperature factor ÷ 3600; idle dollars = gallons × the trip's
  fuel dollars per gallon.

### 4.4 Fuel: from the fill-ups around the trip

The only measured fuel is a **closed interval**: between two full fill-ups, the later one's gallons (plus partial
fills folded in) were burned (`fillupIntervals`, unchanged). An interval's dollars are the totals of the fills that
make up those gallons. Trips tile time, so each interval is cut into **slices**, one per trip it overlaps (and
"not on a load" for time outside any trip).

```
for each closed interval k (gallons_k, usd_k):
    for each slice s of k:  w_s = weight(s)
    W = Σ w_s            (when W = 0: w_s = the slice's seconds)
    gal_s = gallons_k × w_s ÷ W        usd_s = usd_k × w_s ÷ W
trip fuel (measured) = Σ of its slices
```

`weight` is the best tier the interval supports; the tier is kept on the trip (`fuel.method`):

| Tier | Needs | Weight of a slice |
|---|---|---|
| `model` | track covering ≥ `TRIP.link.minCoverage` of the interval and a fuel-model run (Part 8) | the model's gallons in the slice: driving segments plus engine-on stop time (what `build()` in `modelTotals.ts` adds up), plus the slice's share of off-track idle |
| `miles` | the trips' phase miles (§4.1) | miles in the slice + idle hours in the slice × `idleGalPerH` × planning MPG (idle as mile-equivalents). A phase cut by the interval's edge gives its miles by GPS when there is track, else by time |
| `time` | nothing | the slice's seconds |

Time after the newest full fill-up is the **open stretch**: nothing is measured yet. A trip's part of it is
`≈ miles ÷ planning MPG + idle hours × idleGalPerH` (`planningFuel()`, `src/fuel/measuredMpg.ts`; the model's gallons
× the mean scale of the last closed intervals once Part 8 exists), priced at the newest fill-up's price. It is marked
**pending**: "final at the next full fill-up". Time before the first fill-up ever is estimated the same way and stays
an estimate.

```
trip.fuel.gal           = measured + estimated
trip.fuel.usd           = measured dollars + estimated gallons × price
trip.fuel.measuredShare = measured gallons ÷ all gallons
trip.fuel.mpg           = miles.total ÷ gal
```

Example (made up). Full fill Monday 08:00; full fill Tuesday 20:00 of 120.0 gal for $456.00. The interval holds the
last 500 mi of trip A, 3 h of A's idle at its receiver, and the first 304 mi of trip B. Tier `miles`, idle 0.8 gal/h,
planning 6.7 mpg, so an idle hour counts as 5.36 mi. A: 500 + 3 × 5.36 = 516.08. B: 304. A gets
120 × 516.08 ÷ 820.08 = 75.52 gal and $286.96; B gets 44.48 gal and $169.04. Together 120 gal and $456.00.

Consequences: every fill-up dollar lands on a trip (I2); a trip is not charged for filling the tank for the next
one; a trip's fuel becomes final when the next full fill-up closes its last interval.

This replaces `MeasuredLoad` (`money/measured.ts`), the statement's fuel share per load (`settledLookup().load().fuelUsd`)
and the saved estimate as a load's fuel. The saved estimate stays as the fuel **plan** of a booked or live trip.
DEF stays `defFromGallons(gal)`.

### 4.5 Terrain, weather, driving, weight

- **Terrain.** With GPS: DEM along the driven track (`trackAxis`, `trackTerrain`), per phase and for the trip: climb
  and descent (ft), highest and lowest point, steepest grade held for `WORK.terrain.steepWindowM`, miles in each
  grade class (`GRADE_CLASSES`). Without GPS: the planned route's figures, saved with the fuel estimate
  (`FuelRecord` v2 gains `climbM`, `descentM`, `maxElevM`), shown as "planned route".
- **Weather.** With GPS: `computeTripWeather` over the trip's days, cut to the trip: temperature low, high and mean;
  mean head or tail wind; wet and snow time. Without GPS: `—` ("no recording").
- **Driving.** With GPS: mean moving speed, cruise speed (GPS and dash), time over `TRIP.model.targetGpsMph`, speed
  bands, harsh events and per 100 mi (`combineStats`, cut to the trip).
- **Weight.** Cargo pounds: `scale` (`weightFromScale`) > `board` (`parseCargoLb(weight)`) > `assumed`
  (`TRIP.calib.typicalCargoLb`). Gross = `TRIP.calib.tareLb` + cargo, or `scaleLbs` when present.

### 4.6 Trip money

```
gross      statement line gross > the rate typed in the bot > —
cut        statement (gross − paid) > gross × LOADS_UI.companyCutPercent
fuel       §4.4          def = defFromGallons(fuel gallons)
tolls      statement tolls with this load number > costs.tolls[id] > 0
margin     = gross − cut − fuel − def − tolls                      (null without a gross or without fuel)

perMile    = miles.total × (carrier's truck-mileage rate + costs.maintPerMile)
fixedShare = the week's fixed costs ÷ 168 × the trip's elapsed hours
             (the week's fixed costs: a settled week's `otherUsd`, else `weeklyFixedTotal`)
net        = margin − perMile − fixedShare
```

`margin` is today's "load net". `net` is new: what the trip earned after the truck's standing costs for the hours it
took. Because trips tile time, the fixed shares of all trips add up to the fixed costs over any long period.

### 4.7 Week money

Paycheck basis (decision D3, §7): the week's fuel is what was **bought** in the week, as the statement deducts it.

```
gross        settled: the statement's (plus trips of the week not on it) · else Σ trips
cut          settled: gross − earnings · else Σ trips
fuelBought   settled: the statement's fuel deduction · else Σ fill-ups whose day (fillupDay) is in the week
tolls        settled: the statement's · else Σ trips
deductions   settled: every other deduction − other pay (`otherUsd`) · else weeklyFixedTotal × days counted ÷ 7
truckMileage settled: the statement's · else the week's miles × the newest rate
netPay       = gross − cut − fuelBought − tolls − deductions − truckMileage
own costs    DEF (Σ trips) + maintenance (miles × maintPerMile) + one-offs dated in the week
net          = netPay − own costs
```

The tank: `fuelBurned` = Σ trips' fuel. `tankDelta = fuelBurned − fuelBought` is shown as one line ("You burned ≈ $70
more than you bought: it comes out of next week's first fill-up"). In the **current** week the hero also shows
`net after refilling ≈ net − pending fuel dollars` so a week with no fill-up yet does not read rich.
For a settled week `netPay` must equal the statement's net pay (advances aside) to the cent; the settlement check
(`money/reconcile.ts`) keeps reporting any difference.

### 4.8 Rates

| Figure | Formula | On |
|---|---|---|
| Per hour, 168 h | week net ÷ 168 (current week: ÷ hours since Monday 00:00, labelled "so far") | week |
| Per day | week net ÷ 7 (current: ÷ days counted) | week |
| Per mile, all miles | net ÷ `miles.total` | week, trip |
| Gross per loaded mile | gross ÷ loaded miles | week, trip |
| Gross per mile, all miles | gross ÷ `miles.total` | week, trip |
| Cost per mile | (gross − net) ÷ `miles.total` | week |
| Break-even per loaded mile | as today (`breakEvenPerMile`) | week |
| Per hour of the trip | trip net ÷ the trip's elapsed hours | trip |
| Per driving hour | trip net ÷ moving hours | trip |
| Per day of the trip | trip net ÷ elapsed days | trip |
| MPG | miles ÷ gallons | trip; week: Σ dash miles ÷ Σ gallons of the intervals that end in the week, else Σ trips |
| Deadhead share | deadhead miles ÷ `miles.total` | week, trip |
| Idle share | idle hours ÷ elapsed hours | week, trip |

A rate is `null` when its numerator or divisor is.

---

## 5. Data and storage

### 5.1 Layers

| Layer | What | Made by | Kept |
|---|---|---|---|
| Sources | loads, fill-ups, settlements, fuel estimates (`GET /api/loads`); raw recorded days (R2) | the bot, the phone | the bot |
| **Day facts** (new) | a digest of one recorded day: stops with engine spans, driving segments (time, mode, metres, moving seconds), holes, one sample a minute (time, position, speed, metres) | the browser, once per day, from the raw day | IndexedDB; the bot (Part 9) |
| **Trip enrichment** (new) | per trip: model gallons per interval slice and per cause, terrain, weather, driving | the browser, in the background (Part 8) | localStorage; the bot (Part 9) |
| **Edits** (new) | per trip: pickup and delivery arrival and departure times set by hand | the owner | localStorage; the bot (Part 9) |
| Costs, mileage log | as today | the owner | localStorage; the bot (Part 9) |
| **Work model** | trips and weeks | a pure function of everything above, on every device, on every change | memory |

A raw day is megabytes; its facts are tens of kilobytes and are enough for boundaries, phases, miles, time, idle and
the trip chart. So a device that never downloaded a raw day still shows the trip whole once facts are shared.

### 5.2 The pipeline (no hand work)

`src/work/pipeline.ts`, started with the app and on every bot read:

1. List the bot's days (`fetchBotDays`). For each date from the first trip's start to today that has no facts, or
   whose facts were made from fewer rows than the bot now has: download the raw day (`fetchBotDay`), run
   `prepareDay`, write the facts. Newest first, at most `WORK.pipeline.daysPerRun` days per run, one at a time.
2. Keep the raw copy of the newest `WORK.pipeline.keepRawDays` days; older raw copies are dropped (their facts stay;
   the Day screen re-reads a raw day when opened).
3. Rebuild the work model. A chip shows progress: "Reading Dec 9 from the truck phone · 3 of 7 days".

Skipped when the browser asks to save data (`navigator.connection.saveData`); then the chip offers "Read now".

### 5.3 Bot endpoints (Part 9; owner only, Telegram login, like `/api/loads`)

| Call | Body or answer | Storage |
|---|---|---|
| `GET /api/loads` | adds `work: { edits, enrich, costs }` | KV `work` |
| `POST /api/work/edits/:loadId` | `{ v: 1, pickupTs?, pickupEndTs?, deliveryTs?, deliveryEndTs?, clear?: string[] }` | KV `work.edits` |
| `POST /api/work/enrich/:loadId` | the enrichment record, at most 20 KB, checked field by field | KV `work.enrich` |
| `POST /api/work/costs` | `{ v: 1, baseRev, costs, mileage }`; 409 with the stored copy when `baseRev` is old | KV `work.costs` |
| `PUT /api/trip/facts/:device/:date` | day facts, gzip, at most 300 KB | R2 `facts/<device>/<date>.json.gz` |
| `GET /api/trip/facts?from=&to=` | the list; `GET /api/trip/facts/:device/:date` one | R2 |

Every body is cleaned like `cleanFuelRecord` (`load-board-bot/src/fuel.js`): known fields only, each checked. The
app must work with a bot that lacks these (fields undefined, 404): it then keeps everything on the device.

---

## 6. The screens

### 6.1 Navigation

`Today · Weeks · Map`, plus Settings. **Weeks** takes the place of Trips and Money (owner, 2026-12-12: decision D4).
`?tab=trips|money|loads|finance|fuel` and the Telegram login links open Weeks.

Weeks has one segmented control: `Week · Trips · Month`. Its header has Refresh, Add a cost, and **Data**.

### 6.2 Week (one week at a time)

At the top: the net-by-week column chart (as today; tap a column) and the `‹ This week · Dec 7 – 13 ›` stepper.

| # | Section | Content |
|---|---|---|
| 1 | Hero | `NET` (current week: `NET SO FAR`) big. Under it: "from $X gross · N trips · M mi". Status chip: `Day 5 of 7` / `Closed · not settled` / `Settled · statement <id>`. Waiting chip when a trip has no rate. Current week: second line "after refilling ≈ $Y" |
| 2 | Rate tiles | Per hour (168 h) · Per day · Per mile (all miles) · Gross per loaded mile. Each with the change against the mean of the previous `WORK.ui.compareWeeks` weeks |
| 3 | Where the gross went | the waterfall (as today): Gross, Company, Fuel bought, Tolls, Carrier deductions, Truck mileage, DEF, Maintenance, One-offs, Net |
| 4 | Trips | one card per trip, newest first (§6.4). The live trip first; in the current week the open tail (§3.2) above them as "Since your last delivery · 6 h 20 min · 42 mi" |
| 5 | Miles | a bar: loaded / deadhead / not on a load, with shares; then the cross-check table of §4.1 |
| 6 | Your 168 hours | one stacked bar of the calendar week: Driving · At shipper and receiver · Idle (engine on) · Stopped, engine off · Not recorded. Hours and shares in the key |
| 7 | Fuel | Bought: N fill-ups, gallons, dollars, mean price, saved against the pump price; a row per fill-up (opens the fill-up sheet). Burned by this week's trips: gallons, dollars. MPG (§4.8). Idle: hours, gallons, dollars. The tank line (§4.7) |
| 8 | Road and weather | total climb; highest point; mean head or tail wind; temperature range; wet hours |
| 9 | Statement | the settlement check (as today), when settled |

Wide screens: two columns (1–4 left, 5–9 right), as Design Part 6.

### 6.3 Trip (pushed screen; `?tab=weeks&trip=<load id>`)

| # | Section | Content |
|---|---|---|
| 1 | Header | "Dallas, TX → Atlanta, GA"; load number · broker · week chip; status (`Booked`, `Driving to pickup`, `At shipper`, `Loaded`, `At receiver`, `Closed`) |
| 2 | Hero | `TRIP NET` big, "from $X gross". Tiles: Per mile (all miles) · Per hour · MPG · Took (elapsed) |
| 3 | Receipt | waterfall: Gross − Company − Fuel − DEF − Tolls = Margin; − Truck mileage and maintenance − Share of fixed costs (N h of 168) = Net |
| 4 | The trip in time | the phase bar (four colours, lengths by time, each labelled with its length); under it the trip chart: speed line, altitude area, numbered stops, weather ticks, day separators (the Day chart over the trip's span) |
| 5 | Phases | a row per phase: from → to (on the clock of the place), length, miles, driving, stopped, idle |
| 6 | Stops | numbered: kind, place, length, engine on or off, detention; "Copy detention text" on pickup and delivery |
| 7 | Load | cargo and gross weight with source; commodity; equipment; appointment against arrival ("38 min early", "1 h 12 min late") |
| 8 | Miles | used figure and source per phase; GPS beside it; deadhead share |
| 9 | Fuel | gallons, dollars, MPG; chip `Measured · 2 fill-ups` / `82 % measured` / `Estimate until the next fill-up`; the fill-ups made during the trip; idle hours, gallons, dollars; "Where the fuel went" bars (Part 8) |
| 10 | Road | climb, descent, highest point, steepest grade, miles over 4 %; elevation profile with the grade strip; `Show on map` |
| 11 | Weather | temperature range, wind, wet and snow time |
| 12 | Driving | mean moving speed, cruise speed, time over the target speed, harsh events |
| 13 | What this stands on | one line per input: measured, from the load, or estimated; what is missing and how to add it ("No recording on Dec 4: these miles are the load board's", "Weight assumed: tap ⚖️ Weight in the bot") |
| 14 | Actions | Open the route on the Map · Set the pickup and delivery times (arrived, left) · Open the days (raw) |

Sections whose data does not exist yet are drawn with `—` and the reason, not hidden, so the page has one shape.

### 6.4 Trip card (in a week and in the Trips list)

Line 1: route, status chip. Line 2: "Fri 8 AM → Sat 6 PM · 1 d 10 h · 920 mi (140 empty)". Right: net (big) over
gross. Line 3 (small): `$1.84/mi · $52/h · 6.9 mpg`. Estimates carry `≈`.

The **Trips** segment lists every trip, newest first, under week headers (week name, net). Sort chips: Newest ·
Per mile · Per hour · MPG · Net. Undated loads at the end.

### 6.5 Month, Data, Today

- **Month**: as today, plus trips, miles, MPG and per-hour for each month.
- **Data** (pushed from the header): Fill-ups (the log, the MPG and price charts) · Recorded days (the Days list and
  Day screen, the bot check, file import) · Costs · Statements · Mileage log. These are the sources; nothing new is
  read off them that a week or a trip does not show.
- **Today**: the live card is the current trip (phase, elapsed, miles so far, the counters), or the open tail
  ("Since your last delivery") when no load is booked. "This week so far" shows
  net, per hour (168 h), trips and miles from the work model. Attention rows add data gaps (a fill-up without trip
  miles, a day the phone did not record, a load without weight or rate).

---

## 7. Decisions

Answered by the owner on 2026-12-12:

| # | Question | Answer |
|---|---|---|
| D1 | When does a trip start? | When the truck leaves the previous load's receiver. The very first trip starts when it leaves its shipper (§3.2) |
| D2 | Which week is a trip in before its statement arrives? | The week of its pickup date; the statement wins once it is in (§3.3) |
| D3 | A week's fuel | What was bought that week, so the week matches the paycheck; each trip shows what it burned (§4.7) |
| D4 | Navigation | `Today · Weeks · Map` (§6.1) |

Defaults the owner has not been asked about (change the named rule if he says otherwise):

| # | Question | Default | Alternative | Changes |
|---|---|---|---|---|
| D5 | A trip's share of fixed costs | By hours (÷ 168) | By miles, or none | `tripMoney.ts` |
| D6 | Week clock | Eastern time | The device's zone | `WORK.weekZone` |

## 8. What is needed from the owner

Habits (they decide how much is measured and how much is estimated):

1. The moment you leave a receiver ends that trip and starts the next. With the Trip Logger recording it is read off
   the track. Without a recording it is taken from the appointment, which can be hours off: then set the time on the
   trip (or tap Delivered in the bot once Part 11 exists).
2. Every fill-up: gallons, price, trip miles, engine hours; reset both counters; type `partial` when the tank is not
   filled. One missing reading makes that tank's miles and idle an estimate.
3. Scale weight with ⚖️ Weight whenever you scale.
4. The Trip Logger phone on power and running the whole time. A day without recording falls back to the load's miles
   and has no stops, idle, terrain or weather.
5. Each weekly statement as soon as it arrives (it is typed into the bot's `settlements.js`).

One-time answers:

1. Tank size in gallons (both tanks together): lets the app say how full the tank is and catch a missed fill-up.
2. Is there an APU or a bunk heater? Its fuel is not in the engine hours.
3. How is DEF bought: on the fuel card (then it is on the statement) or out of pocket?
4. Which costs are paid out of pocket and should count: parking, scales, lumpers, repairs, washes, phone, food?
5. Can you see or export the carrier's ELD reports (odometer, engine hours, idle time, fuel used)? Even a weekly
   screenshot is the best cross-check there is.
6. Do you ever carry two loads at once, or loads with more than one pickup or delivery? The bot reads one of each.
7. How do detention, layover and cancelled-load pay show on the statement?

---

## 9. The parts

New code goes in `src/work/` (the model, pure) and `src/weeks-page/` (the screens). Tests in `tests/unit/work/`,
fixtures in `tests/fixtures/work/` (made up: four weeks, nine loads, twelve fill-ups with one partial, one statement,
six days of facts). Types are in Appendix A, config in Appendix B.

### Part 1 — Types, order, boundaries, phases (pure)

- `src/work/types.ts` (Appendix A). `WORK` in `src/config.ts` (Appendix B).
- `src/work/anchors.ts`: `anchorsOf(load, stops, edits)` → pickup arrival and departure, delivery arrival and
  departure, each `{ ts, src }`. Precedence: edit > matched GPS stop (`Stop.loadId`, `kind`) > appointment
  (`stopInstant`) > statement pickup date at noon.
- `src/work/order.ts`: `orderLoads(loads, anchors)` → dated loads in trip order, and the undated ones.
- `src/work/boundaries.ts`: `tripStarts(ordered, anchors, stops, edits)` → `{ startTs, startSrc, flags }` per load,
  §3.2 exactly: a trip starts at the previous trip's departure from its receiver (the four kinds of evidence in
  order), the first trip at its departure from the shipper, overlapping times flagged; `openTail(...)`.
- `src/work/phases.ts`: `phasesOf(start, anchors, now)` → the four phases; `statusOf(phases, now)`.
- Tests: each row of §3.2's table (the example of §3.2 verbatim); the first trip; no GPS at all; a load booked
  ahead; the open tail with and without a next load; overlapping appointments; an undated load; I1 on the fixture.
- Done when: I1 holds on the fixture and each row of the table has a test named after its number.

### Part 2 — Weeks, miles, the basic work model (pure, no track)

- `src/work/weekOf.ts`: §3.3 rules 1–3. `src/loads/weeks.ts` keeps `mondayOf`, `weekLabel`, `localDate`;
  `weekKeyOf` calls the new rule (D2) so nothing else files loads differently.
- `src/work/miles.ts`: §4.1: `phaseMiles(...)` with source and coverage, `tripMiles`, `crossCheck`.
- `src/work/weight.ts`: §4.5 weight.
- `src/work/model.ts`: `buildWork(input): WorkModel`: order → starts → phases → miles → weeks. Fuel and money are
  filled in Parts 3 and 4. Input: loads, fill-ups, settlements, costs, estimates, edits, day facts (empty for now),
  enrichment (empty), `now`.
- Tests: precedence tables row by row; I3; a trip changing weeks only when a statement lists it.
- Done when: `buildWork` on the fixture gives every trip a week, phases and miles with sources.

### Part 3 — Fuel and idle allocation (pure)

- `src/work/intervals.ts`: closed intervals and the open stretch from `fillupIntervals` (dollars of an interval =
  the later fill plus folded partials; ids of the fills).
- `src/work/fuelAlloc.ts`: §4.4: `slicesOf`, `allocate(intervals, open, trips, weight)`; tiers `miles` and `time`
  here (`model` arrives in Part 8 through the same `weight` argument).
- `src/work/idleAlloc.ts`: §4.3 for the no-GPS case and the off-track share (the GPS case arrives with Part 6).
- `src/work/weekFuel.ts`: fuel bought in a week (`fillupDay`), measured MPG of the intervals ending in it, tank delta.
- Tests: the example of §4.4 to the cent; I2 on the fixture; a partial fill; a trip inside one interval; a trip over
  three intervals; the open stretch marked pending; time outside any trip goes to "not on a load".
- Done when: I2 holds and every trip of the fixture has gallons, dollars, `measuredShare` and `method`.

### Part 4 — Money on trips and weeks (the ledger)

- `src/work/tripMoney.ts`: §4.6, calling `companyCut`, `defFromGallons`, `netOf` from `money/ledger.ts`.
- `src/money/ledger.ts`: `loadMoney` takes its fuel from the trip's allocation (the `estimate`/`measured` inputs
  become one `fuelOf(loadId)`); `FuelSource` becomes `'measured' | 'mixed' | 'estimated'` by `measuredShare`
  (≥ `TRIP.costs.measuredMinShare` → measured; 0 → estimated). `weekMoney` follows §4.7 (D3): `fuelBoughtUsd`,
  `fuelBurnedUsd`, `tankDeltaUsd`, `netPayUsd`, `netAfterRefillUsd`. Keep the settled-week path and I7.
- `src/work/rates.ts`: §4.8.
- `src/work/weekTotals.ts`: the week object (sums, compare against the previous weeks).
- Remove `money/measured.ts` and its writers once nothing reads it. Update the existing ledger, weeks, today and
  finance tests to the new basis; do not delete cases, rewrite their expectations and say so in DECISIONS.
- Tests: a made-up statement whose `netPay` the week reproduces to the cent; I4; I6 (no rate, no miles, no fill-ups).
- Done when: Money and Today still pass their e2e specs on the new figures and DECISIONS lists what changed.

### Part 5 — The Weeks page: Week screen, trip cards, Trip screen (what needs no track)

- `src/nav/tabs.ts`, `shell.ts`: tab `weeks` (D4); redirects of §6.1; unit tests for every old address.
- `src/work/service.ts`: holds the `WorkModel`, rebuilds it when the loads service, the fill-up store, the cost
  store, the estimates or the edits change; `subscribe`. One instance for the app (I5).
- `src/weeks-page/`: `page.ts` (segments, header), `weekScreen.ts`, `weekHero.ts`, `rateTiles.ts`, `tripCard.ts`,
  `tripsList.ts`, `tripScreen.ts`, `tripReceipt.ts`, `phaseBar.ts`, `milesSection.ts`, `fuelSection.ts`,
  `standsOn.ts`, `dataScreen.ts`. Reuse `chart/waterfall.ts`, `columns.ts`, `ui/listRow.ts`, `ui/stack.ts`,
  `finance-page/settlementView.ts`, `monthView.ts`, `costsView.ts`, `fuel/fillupsView.ts`, `trip/recordedView.ts`.
- §6.2 sections 1–5, 7, 9; §6.3 sections 1–3, 5 (phases from appointments), 7–9, 13, 14 (Open the route; the time
  edits arrive in Part 10); §6.4; §6.5 Month and Data. Sections that wait for a later part draw `—` and the reason.
- The old Trips and Money pages are no longer in the bar; their modules stay until Part 10.
- e2e `tests/e2e/weeks.spec.ts` (phone, iPad, 1440): the week's net equals the sum shown in the waterfall; a trip
  card's figures equal the Trip screen's; old links land on Weeks; 44 px targets; axe light and dark. New pictures
  with `docs/review/design-review/walkthrough.mjs` (extend it) into `docs/review/weeks/`.
- Done when: the owner can open a week, see its trips, open a trip and read its money, miles and fuel.

### Part 6 — Day facts and the pipeline (GPS into trips)

- `src/work/dayFacts.ts`: `factsOf(dayData): DayFacts` (pure) and `parseFacts`; the minute samples from `Step`s.
- `src/work/factsStore.ts`: IndexedDB store `facts` in the `ep-trip` database (`TRIP.dbVersion` + 1, upgrade adds
  the store; injectable like `DayDb`).
- `src/work/pipeline.ts`: §5.2, built on `fetchBotDays`, `fetchBotDay`, `prepareDay`, `TripStore`; deps injected.
- `src/work/trackTrip.ts` (pure): facts of the trip's days + loads' places → linked stops (`linkTrip` on the facts'
  stops), GPS anchors, per-phase time (§4.2), GPS miles and coverage (§4.1), idle with engine hours (§4.3).
  Geocoding of load addresses goes through `buildLoadPlaces` with its cache, in the pipeline, not in the pure part.
- `buildWork` now takes the facts: boundaries, phases, miles cross-check and idle use them.
- Tests: facts round-trip; a trip over three days and two time zones; a day missing in the middle (coverage falls,
  miles fall back to the load's, flagged); engine hours placing idle at the receiver in the delivered trip and idle at
  a truck stop afterwards in the next trip's deadhead.
- Done when: with the fixture's facts, R1–R3 hold on real stops and the week shows idle hours.

### Part 7 — Trip in time, stops, the 168 hours

- `src/trip/dayChart.ts` → works over any span from minute samples (the Day screen keeps using it for one day).
- `src/weeks-page/tripChart.ts`, `stopsSection.ts`, `hoursBar.ts`, `drivingSection.ts`.
- `src/work/weekHours.ts` (pure): the calendar week cut out of the phases and stops into the five classes of §6.2.
- §6.3 sections 4, 5 (GPS times), 6, 12; §6.2 section 6; `Show on map` draws the trip's track
  (`map/tripTrackLayer.ts` from the minute samples, raw points when the raw day is on the device).
- e2e: a stop row's times match the chart; the hours bar adds up to 168 h for a past week.

### Part 8 — Fuel model, terrain and weather per trip

- `src/work/enrich.ts`: for a trip whose days have raw copies: `computeTrip` over the trip's days, weather
  (`computeTripWeather`), `runTripModel` with `tripMass`, then per interval slice the model's gallons (the `model`
  weight of §4.4), the parts per cause for the trip, terrain (§4.5; expose the elevations `trackTerrain` already
  samples), weather and driving summaries. One trip at a time, in the background, newest first.
- `src/work/enrichStore.ts`: localStorage, keyed by load id, with a fingerprint of its inputs (facts versions,
  fill-up ids and gallons, load weight, `modelBasis`); stale records are redone.
- `FuelRecord` v2 with the planned route's climb, descent and highest point (`loads/fuelRecord.ts`, `fuelJob.ts`,
  the bot's `cleanFuelRecord`: accept v1 and v2).
- §6.3 sections 9 (bars), 10, 11; §6.2 section 8. The calibration keeps collecting intervals (`saveIntervals`).
- Tests: with model weights I2 still holds; a trip without raw days keeps tier `miles`.

### Part 9 — The bot keeps the derived data (load-board-bot, then the app)

- Bot: the endpoints of §5.3 (`src/work.js`, `src/facts.js`, routes in `worker.js`, CORS adds PUT), cleaners,
  tests in `tests/work.test.mjs`; README. Deploy the bot before the app change.
- App: `src/work/sync.ts`: edits, enrichment, costs and mileage log are read with the loads and written on change;
  facts are uploaded after they are made and downloaded before a raw day is asked for. Costs: the bot's copy wins on
  first read when its `rev` is newer; a 409 re-reads and re-applies the change once.
- Done when: a second browser profile, logged in, shows the same trips with no raw day on it.

### Part 10 — Edits, Today, the old pages go

- Trip screen action "Set the pickup and delivery times": a sheet with the four times (arrived and left, at the
  shipper and at the receiver), each prefilled with what is used now and its source; for "left the receiver" the
  recorded stops near that time are offered as choices. They are edits; each can be cleared.
- Today reads the work model (§6.5): `today/page.ts`, `liveCard.ts`, `attention.ts`, `earnings.ts` inputs.
- Delete the Trips page shell (`fuel/page.ts` segments), the Money page shell (`finance-page/page.ts`) and what only
  they used; keep the modules Data reuses. `LEGACY_TABS` covers every removed address.
- README (Pages, pictures), CHANGELOG, `docs/FINANCE.md`.
- e2e: `today.spec.ts`, `nav.spec.ts`, `polish.spec.ts` over every page; the specs of removed pages are moved to the
  screens that took over, not deleted.

### Part 11 — Bot buttons: Picked up, Delivered (ask the owner first)

- Bot: two buttons under the chat. Each lists the open loads, stamps the time (Now or typed) and the place, and
  saves `pickupAt` / `deliveredAt` on the load. App: `anchorsOf` reads them as source `button` (§3.2 row 3): used when
  no GPS stop is matched. Worth building because the trip boundary is the departure from the receiver, and without a
  recording only the appointment says when that was.

### Part 12 — Audit on the real data

- With the owner's login: run the model on the real loads and print the invariants I1–I4, every trip's sources,
  and the week cross-check table. Write `docs/review/WEEKS-AUDIT.md` with findings (no real figures in it:
  differences as percentages), fix what it finds, and list what only better input can fix (§8).

## 10. Verification for every part

1. `npm run check` with zero errors.
2. The unit tests named in the part, plus the invariant tests of §3.5 that the part touches.
3. The e2e specs named, on the phone, iPad and desktop projects, network mocked.
4. No real figure in the diff (`git diff` read once for dollar amounts, load numbers and places).
5. `docs/PROGRESS.md`, §11 and §12 updated; deviations in `docs/DECISIONS.md`.

## 11. Status

| Part | Title | Done |
|---|---|---|
| 0 | Findings, model and plan (this file) | ✔ 2026-12-12 |
| 1 | Types, order, boundaries, phases | |
| 2 | Weeks, miles, the basic work model | |
| 3 | Fuel and idle allocation | |
| 4 | Money on trips and weeks | |
| 5 | The Weeks page | |
| 6 | Day facts and the pipeline | |
| 7 | Trip in time, stops, the 168 hours | |
| 8 | Fuel model, terrain and weather per trip | |
| 9 | The bot keeps the derived data | |
| 10 | Edits, Today, the old pages go | |
| 11 | Bot buttons (ask the owner first) | |
| 12 | Audit on the real data | |

## 12. Session log

- 2026-12-12 — Part 0. Read both repositories; wrote this file. No app code changed. The owner answered D1–D4 the
  same day (§7); §3.2 and §3.3 are written to his answers. D5 and D6 are defaults.

---

## Appendix A — Types (`src/work/types.ts`)

```ts
import type { Load } from '../loads/api';
import type { TraceParts } from '../truck/simulation/drivenTrace';
import type { Stop } from '../trip/types';

export type Src = 'statement' | 'scale' | 'dash' | 'fillups' | 'gps' | 'button' | 'board' | 'route' | 'model' | 'typed' | 'assumed' | 'override';
/** A figure with where it came from. `est`: drawn with ≈. */
export interface Num { v: number; src: Src; est: boolean }
export interface At { ts: number; src: Src }

export type PhaseKind = 'deadhead' | 'pickup' | 'loaded' | 'delivery';
export interface Phase {
  kind: PhaseKind; startTs: number; /** null: still running. */ endTs: number | null; startSrc: Src;
  miles: Num | null; gpsMiles: number | null; /** 0–1 of the phase's time the track accounts for; null without track. */ coverage: number | null;
  movingS: number | null; stoppedS: number | null; idleS: number | null; offS: number | null; unknownS: number | null; unrecordedS: number | null;
}

export type TripStatus = 'booked' | 'deadhead' | 'at-pickup' | 'loaded' | 'at-delivery' | 'closed';
export interface TripMiles { loaded: Num | null; deadhead: Num | null; total: number | null; gpsTotal: number | null; deadheadShare: number | null }
export interface TripFuel {
  gal: number | null; usd: number | null; mpg: number | null;
  /** 0–1 of the gallons that come from closed fill-up intervals. */ measuredShare: number;
  method: 'model' | 'miles' | 'time' | 'estimate' | null;
  /** Gallons of the open stretch (final at the next full fill-up). */ pendingGal: number; pendingUsd: number;
  idleS: number | null; idleGal: number | null; idleUsd: number | null;
  fillupIds: string[]; intervalIds: string[]; parts: TraceParts | null;
}
export interface TripMoney {
  grossUsd: number | null; cutUsd: number | null; fuelUsd: number | null; defUsd: number | null; tollsUsd: number;
  marginUsd: number | null; perMileUsd: number | null; fixedShareUsd: number | null; netUsd: number | null;
  settlementId: string | null;
  rates: { netPerMile: number | null; grossPerLoadedMile: number | null; grossPerMile: number | null; netPerHour: number | null; netPerDrivingHour: number | null; netPerDay: number | null };
}
export interface TripTerrain { src: 'gps' | 'route'; climbM: number; descentM: number; maxElevM: number | null; minElevM: number | null; steepestPct: number | null; milesByGrade: number[] }
export interface TripWeatherSum { tempMinC: number | null; tempMaxC: number | null; tempMeanC: number | null; headMps: number | null; wetS: number; snowS: number }
export interface TripDriving { movingAvgMph: number | null; cruiseGpsMph: number | null; overTargetS: number; harsh: number; harshPer100Mi: number | null }
export interface QualityNote { level: 'info' | 'warn'; text: string; fix?: string }

export interface Trip {
  id: string; load: Load; order: number;
  weekKey: string | null; weekSrc: 'statement' | 'pickup-date' | 'delivery-date' | null;
  status: TripStatus; startTs: number | null; startSrc: Src | null; endTs: number | null;
  pickup: { arrive: At | null; depart: At | null }; delivery: { arrive: At | null; depart: At | null };
  phases: Phase[]; stops: Stop[];
  miles: TripMiles; weight: { cargoLb: Num; grossLb: Num };
  fuel: TripFuel; money: TripMoney;
  terrain: TripTerrain | null; weather: TripWeatherSum | null; driving: TripDriving | null;
  notes: QualityNote[];
}

export interface WeekHours { drivingS: number; onSiteS: number; idleS: number; offS: number; unrecordedS: number }
export interface Week {
  key: string; status: 'future' | 'current' | 'closed' | 'settled'; trips: Trip[];
  money: import('../money/ledger').WeekMoney;
  miles: { loaded: number; deadhead: number; /** Outside every trip (before the first trip, the open tail). */ offLoad: number; total: number; gps: number | null; dash: number | null; carrier: number | null };
  fuel: { boughtGal: number; boughtUsd: number; fillupIds: string[]; burnedGal: number | null; burnedUsd: number | null; mpg: Num | null; idleS: number | null; idleGal: number | null; idleUsd: number | null; tankDeltaUsd: number | null };
  hours: WeekHours | null;
  rates: { netPerHour168: number | null; netPerDay: number | null; netPerMile: number | null; grossPerLoadedMile: number | null; costPerMile: number | null };
  compare: { weeks: number; netPerHour168: number | null; netPerMile: number | null; grossPerLoadedMile: number | null } | null;
}
/** Time, miles and fuel since the newest departure from a receiver, while no next load exists (§3.2). */
export interface OpenTail { fromTs: number; miles: number | null; movingS: number | null; idleS: number | null; gal: number | null; usd: number | null }
export interface WorkModel { trips: Trip[]; weeks: Week[]; undated: Load[]; offLoad: { gal: number; usd: number; miles: number }; tail: OpenTail | null; current: Trip | null; today: string }
```

## Appendix B — Config (`WORK` in `src/config.ts`)

```ts
export const WORK = {
  /** Hours in a week: the divisor of "per hour, 168 h". */
  hoursPerWeek: 168,
  /** The clock a week is cut on (the carrier's pay week; the bot's TIMEZONE). */
  weekZone: 'America/New_York',
  miles: { /** GPS counts for a phase only above this share of its time. */ minCoverage: 0.9, /** GPS against the load's miles: say so above this. */ crossCheckWarnShare: 0.05 },
  terrain: { /** The steepest grade is the mean over this length. */ steepWindowM: 800 },
  pipeline: { daysPerRun: 3, keepRawDays: 14, minIntervalMs: 5 * 60_000, /** Seconds per sample in the day facts. */ sampleS: 60 },
  facts: { version: 1, maxBytes: 300_000 },
  storage: { editsKey: 'ep:work:edits:v1', enrichKey: 'ep:work:enrich:v1' },
  ui: { /** Weeks a rate is compared with. */ compareWeeks: 4, tripsListMax: 300 },
} as const;
```
