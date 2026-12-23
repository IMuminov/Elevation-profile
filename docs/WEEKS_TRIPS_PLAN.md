# Weeks and trips: one model for the whole working life (findings, rules, plan)

Written 2026-12-12 at the owner's request, against `793fdea` (this repo) and `9475b7c` (`load-board-bot`).
**Revised 2026-12-13 to the owner's second set of rules (§7): a trip runs from the shipper to the receiver; everything
between loads is a business expense of the week; the map is cut down to two looks (Part 1).**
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

In his words, shortened (2026-12-12): "One trip is a load that was picked up and delivered. That is the unit.
Everything that happens during that trip goes into that trip: the load, the weight, the elevations, the weather, the
driving from the Trip Logger, the fuel. The bigger object is the week. A week contains trips and has its own totals:
loads, miles, fuel, MPG, idle hours. Fuel is part of the trip and part of the week, not separate information. My work
revolves around the weekly gross, what I get, what I spend on fuel, the fixed costs, and how much each trip earned
me. Show me what I made, what I make an hour if I worked 168 hours a week, what I make a mile."

And on 2026-12-13, replacing what he said before about deadhead and idling: "The trip is from the shipper to the
receiver. That's it. Anything in between is just business expense: even the deadhead is a business expense for that
week. Categorize it separately. Simplify the map as much as possible: one terrain look and the satellite, remove
everything else; it should load really fast. Add a section where I can add a cost (parking, scales, repairs). For
when a load was picked up and delivered: the bot if I put it there, else the logger, else the load's own times."

| # | Requirement | Where it is met |
|---|---|---|
| R1 | A trip is one load, from arriving at its shipper to leaving its receiver | §3.1 |
| R2 | Everything between two loads (deadhead, waiting, idling, its fuel) is not in any trip: it is a business expense of the week it happens in, shown as its own category | §3.2, §4.6, §6.2 |
| R3 | Pickup and delivery times: a hand correction, else Picked up / Delivered (bot or app), else what the Trip Logger saw at the load's exact address (`atPin.ts`), else the load's own times (owner, 2026-12-16) | §3.1 |
| R4 | Load facts, weight, terrain, weather, driving, stops, fill-ups and fuel all hang on the trip | §3.1, §4, §6.3 |
| R5 | Trip fuel comes from the fill-ups around the trip | §4.4 |
| R6 | A week holds whole trips and has totals: loads, miles, fuel, MPG, idle hours, money | §3.3, §4.7, §6.2 |
| R7 | Load information is the authority; the Trip Logger cross-checks it | §4.1 |
| R8 | Money per week: gross, what is paid, fuel, fixed costs; money per trip | §4.6, §4.7 |
| R9 | Dollars per hour over 168 hours, dollars per mile, and other rates | §4.8 |
| R10 | Fuel is never a separate page of its own | §6.1, §6.5 |
| R11 | The same number on every screen | §3.5 (I5), Part 5 |
| R12 | A place to add a cost paid out of pocket; it is a business expense of its week | §4.7, §6.2 |
| R13 | The map: two looks (the terrain map, satellite), nothing else to set, fast | Part 1 |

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
| Deadhead and waiting | Folded into the load's miles and fuel, or nowhere | load | Not visible as what it is: the cost of getting the next load |

Structural gaps:

1. **No trip object.** `loadSpans()` in `src/trip/insights.ts` is the closest thing: it cuts the picked days into
   loaded and deadhead windows per delivered load. It works only inside days picked by hand and is not stored.
2. **Time between loads belongs to nothing.**
3. **Two week rules.** The app files a load by delivery date; the carrier pays by pickup date (DECISIONS 2026-12-11).
   A load jumps weeks when its statement arrives.
4. **Three fuel bases.** Statement share (settled), measured or modelled (one device), saved estimate (others).
5. **Derived results are not shared.** Anything worked out from the GPS track lives in the page's memory.
6. **The map carries too much** (measured 2026-12-13 on a production build): six looks, an options panel with four
   sliders and switches, an immersive view with a drone camera, contour lines computed on the device, a legend, an
   Illinois-only overlay, three terrain sources where the default view needs two, and a 111-layer basemap with 3D
   buildings. MapLibre itself (1.12 MB, 307 KB gzipped, plus a 524 KB worker) is run 4 s after the app opens on any
   page.

What already works and must be kept: the ledger as the one place that subtracts (`money/ledger.ts`); the statement
rule (`money/settled.ts`); fill-up intervals with partial and split fills (`trip/intervals.ts`); engine hours split
into driving and idle (`trip/engineHours.ts`); stop detection, load and fill-up linking, detention text
(`trip/stops.ts`, `loadLink.ts`, `fillupLink.ts`); the fuel model on a recorded track and its scaling to measured
gallons (`trip/tripModel.ts`, `modelTotals.ts`); weather per segment; the chart kit (`src/chart/`); Today; on the Map:
the planner, the route, the elevation graph, tolls and live navigation.

---

## 3. The model

Three things. A **trip** is one load, shipper to receiver. **Between loads** is everything from leaving a receiver to
arriving at the next shipper. A **week** holds whole trips, the between-loads time that falls in it, the fuel bought
in it and its costs.

### 3.1 Trip

One load from the bot (`Load`, `src/loads/api.ts`). **It starts when the truck arrives at the shipper and ends when
the truck leaves the receiver.** Three phases, always in this order:

| Phase | From | To | What belongs to it |
|---|---|---|---|
| `pickup` | arrived at the shipper | left the shipper | time on site, detention, idle |
| `loaded` | left the shipper | arrived at the receiver | loaded miles, every stop on the way (fuel, rest, scale), fill-ups, idle |
| `delivery` | arrived at the receiver | left the receiver | time on site, detention, idle |

The four moments, each from the first source that has it. **Owner, 2026-12-16: what the owner gives wins; then what
the Trip Logger saw at the load's exact address; else the load's own times as sent to the bot.** The recording sets a
moment only at the bot's house or block pin (`src/work/atPin.ts`): within 200 m of the shipper's pin, 300 m of the
receiver's; a visit lasts 10 min or more; a stay that ends over an hour before the appointment is only "arrived early";
a drop-off and the next pickup in one stay are split near the arrival. No stop elsewhere, no "assumed" time from the
loaded miles, no "trailer drop" guess. Final moments are kept on the bot (`work.seen`).

| Moment | 1st | 2nd | 3rd | 4th | 5th |
|---|---|---|---|---|---|
| Arrived at the shipper (the trip starts) | a time corrected by hand on the trip | the Trip Logger at the pin | the pickup appointment's start (`stopInstant`) | the "left the shipper" moment | |
| Left the shipper | corrected by hand | **Picked up** (`pickedUpAt`: the bot's button or the app) | the Trip Logger at the pin | the pickup appointment's end (its start when it has no end) | |
| Arrived at the receiver | corrected by hand | the Trip Logger at the pin | the delivery appointment's start | the "left the receiver" moment | |
| Left the receiver (the trip ends) | corrected by hand | **Delivered** (`deliveredAt`: the bot's button or the app) | the Trip Logger at the pin | the delivery appointment's end (its start when it has no end) | a statement's date at noon when the load has no dates at all |

- Each moment keeps its source (`Src`: `override`, `button`, `gps`, `board`, `statement`). A moment taken from the
  load's own times is drawn with `≈` and the trip says "left the receiver: from the appointment".
- The four moments are made to run forward: a moment earlier than the one before it is set to that one and the trip
  is flagged "times out of order".
- A phase with no evidence has zero length.
- Trips are ordered by their start. A trip that would start before the previous trip ended (two loads at once, or
  wrong times) starts at the previous trip's end and is flagged "times overlap". But a trip that lies wholly inside the
  previous one keeps its times: the previous trip is cut back to its start and flagged instead (owner, 2026-12-16: a
  Delivered tapped on an old load must not flatten every trip after it).
- A load with neither a pickup nor a delivery date is *undated*: listed apart, in no week.
- Status: `booked` (not yet at the shipper), `at-pickup`, `loaded`, `at-delivery`, `closed`.
- A load with more than one pickup or delivery (rare; the bot stores one of each) is one trip from its first shipper
  to its last receiver; the stops in between are stops of the `loaded` phase.

### 3.2 Between loads

A **gap** runs from the end of one trip to the start of the next. It holds the empty miles (the deadhead), every stop
(waiting for a load, rest, fuel), the idle and the fuel burned. It is in no trip. It is a business expense of the week
(R2).

- A gap is cut at every Monday 00:00 (`WORK.weekZone`); each piece belongs to the week it lies in.
- The newest gap is open: from the last trip's end to now, or to the next booked trip's start once that is known.
- Nothing before the first trip's start is counted.
- A gap of zero length (overlapping trips) exists and is empty.

Example (made up). A is unloaded 09:10–10:20 on Tuesday; the truck stays parked at the receiver, engine running,
until 11:40, and no button was tapped. It then drives 40 minutes to a truck stop, parks 12:20–15:30, and reaches load
B's shipper at 18:45. Then: A `delivery` 09:10–11:40 and A ends 11:40 (the GPS stop's end). The gap is 11:40–18:45: the
40-minute move, the 3 h 10 min wait and the drive to the shipper. B starts 18:45. Had the owner tapped Delivered at
10:20, A would end at 10:20 and the 1 h 20 min of idling at the dock would be between loads.

Consequence: **every minute from the first trip's start to now is in exactly one trip phase or one gap.**

### 3.3 Week

Monday 00:00 to Sunday 24:00, keyed by its Monday (`mondayOf`, `src/loads/weeks.ts`), on the clock of
`WORK.weekZone` (`America/New_York`, the carrier's pay week and the bot's `TIMEZONE`; owner, 2026-12-13).

A trip belongs to one week, whole, the first of these that applies:

1. the pay week of the statement that lists its load number (`settledWeek`, as today);
2. the week of its **pickup date** (the carrier's rule, so a trip does not change weeks when its statement arrives);
3. the week of its delivery date; else it is undated.

Rule 2 replaces the delivery-date rule of `weekKeyOf` (owner, 2026-12-12).

What a week holds:

| Part of the week | Which | By |
|---|---|---|
| Trips: gross, loaded miles, fuel burned on loads, time on loads, terrain, weather | its member trips, whole | the rule above |
| Between loads: empty miles, hours, idle, fuel burned | the gap pieces that lie in it | the clock |
| Fuel bought | the fill-ups dated in it (`fillupDay`) | the clock |
| Costs: carrier deductions, typed weekly costs, costs added by hand | dated in it | the clock |
| Statement | its pay week | the statement |

The **168 hours** bar (§6.2) is the calendar week, cut out of the phases and gaps whichever trip they belong to.

### 3.4 Where each figure comes from

Every figure carries its source and whether it is an estimate. Estimates show with `≈`. Missing is `—`, never `0`.

| Source (`Src`) | Meaning |
|---|---|
| `statement` | the carrier's pay statement |
| `scale` | a scale ticket typed in the bot (⚖️ Weight) |
| `dash` | read off the dash at a fill-up (trip miles, engine hours) |
| `fillups` | gallons and dollars of the fill-ups |
| `button` | Picked up or Delivered tapped in the bot (Part 11) |
| `gps` | the Trip Logger's track |
| `board` | the load's own information: the load board message, its appointments |
| `route` | the planned route on the map (the saved fuel estimate) |
| `model` | the fuel model |
| `typed` | typed in the app (costs, tolls) |
| `assumed` | a default from `src/config.ts` |
| `override` | a pickup or delivery time corrected by hand on the trip |

### 3.5 Invariants (unit-tested in every part that touches them)

- **I1 Tiling.** For trips in order with the gaps between them: each ends where the next begins; inside a trip the
  phases touch; from the first trip's start to `now` nothing is left out and nothing is counted twice.
- **I2 Fuel is conserved.** For every closed fill-up interval, the gallons and dollars given to trips and gap pieces
  add up to the interval's, within 1e-6.
- **I3 One week per trip.** Every dated trip is in exactly one week; every gap piece is in exactly one week.
- **I4 Sums.** A week's totals equal the sums over its trips and its gap pieces.
- **I5 One model.** Today, the Week screen, the Trip screen and the lists read the same `WorkModel` object; no screen
  recomputes a figure.
- **I6 Missing is not zero.** A figure with no input is `null` and is drawn as `—` with the reason.
- **I7 Statement wins.** Where a statement gives a figure, it is used (the rule of `money/settled.ts`, unchanged).
- **I8 Two views, one net.** A week's net by the paycheck (§4.7) equals its net by the work (trips − between loads −
  other costs + tank), to the cent, whenever every trip of the week has a net; otherwise the work view shows `—` and
  names the trip that lacks a rate or miles.

---

## 4. The calculations

### 4.1 Miles

Revised 2026-12-13 (Part 13, the owner): the miles of the loads sent to the bot are accurate (zip to zip, and the
deadhead); the **weekly statement's** loaded and empty miles are not, and are **never used**. The first source that exists:

| Miles | 1st | 2nd | 3rd | 4th |
|---|---|---|---|---|
| Loaded (a trip) | the load's `miles.loaded` (or `total − deadhead`) | the planned truck route, pickup to delivery (`FuelRecord.loadedMiles`) | GPS, when it covers ≥ `WORK.miles.minCoverage` of the `loaded` phase's time | `—` |
| Empty (a gap) | that load's `miles.deadhead` | GPS (same coverage rule) | `—` | |

The carrier's truck mileage **charge** (≈ $0.09 a mile) stays as the statement prints it: it is a cost, not a mile count.

- GPS miles of a span = Σ `Step.driveM` inside it, plus the straight-line length of holes where the truck moved
  (`intervalTrack().movedM`); coverage = (seconds with track + seconds of parked holes) ÷ the span's seconds.
- A gap cut by a Monday gives each piece its miles by the GPS when there is track, else by time.
- Miles driven inside the `pickup` and `delivery` phases (yard moves) are not counted.
- **Cross-check.** When GPS covers a span and differs from the figure used by more than
  `WORK.miles.crossCheckWarnShare` (5 %), it shows "GPS: 812 mi, +4.1 % against the load's 780 mi".
- **Week cross-check table** (§6.2): loaded + empty miles · GPS miles · dash trip miles (Σ of the fill-up readings
  whose fill is in the week, dash → ground) · the carrier's truck miles (statement mileage charge ÷ rate).

### 4.2 Time

With GPS, per phase and per gap piece: moving seconds; stopped seconds by stop kind (`pickup`, `delivery`, `fuel`,
`rest`, `traffic`, `weigh`, `unknown`); engine-on, engine-off and unknown seconds at stops (after
`applyEngineHours`); standing in traffic (`standstillS`); unrecorded seconds (holes where the truck moved). Without
GPS only the length is known; driving time is `≈ miles ÷ run mph` (`src/fuel/runSpeed.ts`, else
`TRIP.engineHours.fallbackRunMph`).

### 4.3 Idle

Idle = engine running, truck not moving. The truck has no APU and no bunk heater (owner, 2026-12-13), so all fuel
burned standing is engine idle.

- Inside a fill-up interval that has engine hours: `engineTime()` (`src/trip/engineHours.ts`) is the fact. Its
  `idleAtStopsS` is placed on the stops (`applyEngineHours`) and so lands in the trip phase or the gap each stop is
  in. Its `idleOffTrackS` is shared over the trips and gaps of the interval by their unrecorded plus engine-unknown
  seconds (by their elapsed seconds when those are all zero).
- Without engine hours: what the phone sensed (`engine: on` spans), with the unknown time shown as a range, as today.
- Without GPS but with engine hours: `idle ≈ engine hours − miles ÷ run mph`, shared over the interval's trips and
  gaps by elapsed time. Estimate.
- Idle gallons = idle seconds × `idleGalPerH` × the temperature factor ÷ 3600; idle dollars = gallons × the fuel
  dollars per gallon of the trip or gap it is in.

### 4.4 Fuel: from the fill-ups around the trip

The only measured fuel is a **closed interval**: between two full fill-ups, the later one's gallons (plus partial
fills folded in) were burned (`fillupIntervals`, unchanged). An interval's dollars are the totals of the fills that
make up those gallons. Trips and gaps tile time (I1), so each interval is cut into **slices**: one per trip and one
per gap piece it overlaps.

```
for each closed interval k (gallons_k, usd_k):
    for each slice s of k:  w_s = weight(s)
    W = Σ w_s            (when W = 0: w_s = the slice's seconds)
    gal_s = gallons_k × w_s ÷ W        usd_s = usd_k × w_s ÷ W
trip fuel (measured)          = Σ of its slices
between-loads fuel of a week  = Σ of the slices of its gap pieces
```

`weight` is the best tier the interval supports; the tier is kept on the trip or gap (`fuel.method`):

| Tier | Needs | Weight of a slice |
|---|---|---|
| `model` | track covering ≥ `TRIP.link.minCoverage` of the interval and a fuel-model run (Part 9) | the model's gallons in the slice: driving segments (loaded at the load's weight, empty at tare) plus engine-on stop time (what `build()` in `modelTotals.ts` adds up), plus the slice's share of off-track idle |
| `miles` | the miles of §4.1 | miles in the slice + idle hours in the slice × `idleGalPerH` × planning MPG (idle as mile-equivalents). A span cut by the interval's edge gives its miles by GPS when there is track, else by time |
| `time` | nothing | the slice's seconds |

Time after the newest full fill-up is the **open stretch**: nothing is measured yet. A trip's or gap's part of it is
`≈ miles ÷ planning MPG + idle hours × idleGalPerH` (`planningFuel()`, `src/fuel/measuredMpg.ts`; the model's gallons
× the mean scale of the last closed intervals once Part 9 exists), priced at the newest fill-up's price. It is marked
**pending**: "final at the next full fill-up". Time before the first fill-up ever is estimated the same way and stays
an estimate.

```
fuel.gal           = measured + estimated
fuel.usd           = measured dollars + estimated gallons × price
fuel.measuredShare = measured gallons ÷ all gallons
trip.fuel.mpg      = loaded miles ÷ gal
```

Example (made up). Full fill Monday 08:00; full fill Tuesday 20:00 of 120.0 gal for $456.00. The interval holds the
last 400 mi of trip A and 2 h of idle at A's receiver; then, between loads, 100 empty miles and 1 h of idle; then the
first 304 mi of trip B. Tier `miles`, idle 0.8 gal/h, planning 6.7 mpg, so an idle hour counts as 5.36 mi.
A: 400 + 2 × 5.36 = 410.72. Between loads: 100 + 5.36 = 105.36. B: 304. Sum 820.08. A gets 60.10 gal and $228.38;
between loads 15.42 gal and $58.58; B 44.48 gal and $169.04. Together 120.00 gal and $456.00.

Consequences: every fill-up dollar lands on a trip or on between loads (I2); a trip is not charged for the deadhead
or for filling the tank for the next one; a figure becomes final when the next full fill-up closes its last interval.

This replaces `MeasuredLoad` (`money/measured.ts`), the statement's fuel share per load (`settledLookup().load().fuelUsd`)
and the saved estimate as a load's fuel. The saved estimate stays as the fuel **plan** of a booked or live trip.

**No DEF.** The truck takes none (owner, 2026-12-13): `defFromGallons`, every `defUsd`, the DEF price setting and
`TRIP.costs.defShareOfDiesel` / `defPerGalAssumed` are removed (Part 5).

**Tank.** Learned per truck from the gauge readings of the fill-ups (`src/fuel/tankModel.ts`, 2026-12-23; before: a fixed
190–200 gal). Used here for two warnings: a fill-up above the model's `maxFillGal` ("check the gallons"), and an open
stretch whose estimate is above its `fullGal` ("a fill-up is probably missing").

### 4.5 Terrain, weather, driving, weight (per trip)

- **Terrain.** With GPS: DEM along the driven track of the `loaded` phase (`trackAxis`, `trackTerrain`): climb and
  descent (ft), highest and lowest point, steepest grade held for `WORK.terrain.steepWindowM`, miles in each grade
  class (`GRADE_CLASSES`). Without GPS: the planned route's figures, saved with the fuel estimate (`FuelRecord` v2
  gains `climbM`, `descentM`, `maxElevM`), shown as "planned route".
- **Weather.** With GPS: `computeTripWeather` over the trip's days, cut to the trip: temperature low, high and mean;
  mean head or tail wind; wet and snow time. Without GPS: `—` ("no recording").
- **Driving.** With GPS: mean moving speed, cruise speed (GPS and dash), time over `TRIP.model.targetGpsMph`, speed
  bands, harsh events and per 100 mi (`combineStats`, cut to the trip).
- **Weight.** Cargo pounds: `scale` (`weightFromScale`) > `board` (`parseCargoLb(weight)`) > `assumed`
  (`TRIP.calib.typicalCargoLb`). Gross = `TRIP.calib.tareLb` + cargo, or `scaleLbs` when present.

A week's road and weather line is the sum over its trips; gaps get no terrain or weather figures of their own.

### 4.6 Trip money, and what between loads costs

```
TRIP
gross   the statement's pay for this load number (line haul; detention, layover or cancelled-load pay when the
        statement puts it on the load) > the rate typed in the bot > —
cut     statement (gross − paid) > gross × LOADS_UI.companyCutPercent
fuel    burned from arriving at the shipper to leaving the receiver (§4.4)
tolls   statement tolls with this load number > costs.tolls[id] > 0
earned  = gross − cut − fuel − tolls                       (null without a gross or without fuel)

truck   = loaded miles × (the carrier's truck-mileage rate + costs.maintPerMile)
fixed   = the week's fixed costs ÷ 168 × the trip's hours
          (the week's fixed costs: a settled week's `otherUsd`, else `weeklyFixedTotal`; owner 2026-12-13: by hours)
net     = earned − truck − fixed
```

`earned` is "how much this trip earned me". `net` is what is left after the truck's own costs for the miles and the
hours the trip took.

```
BETWEEN LOADS (one figure per week)
fuel    Σ of the week's gap pieces (§4.4)
truck   = the week's truck-mileage and maintenance (§4.7) − Σ trips' truck        (the empty miles' share)
fixed   = the week's fixed costs − Σ trips' fixed                                (the hours not on a load)
cost    = fuel + truck + fixed
```

Example (made up). Gross $2,400, cut 12 % = $288, fuel $310, tolls $18: earned $1,784. 780 loaded miles at
$0.10 + $0.05 = $117; 34 h of a $700 week = $141.67; net $1,525.33.

A trip also shows, as information only and in no sum of the trip: "Before this load: 96 empty mi, 18 h 30 min between
loads (in the week's costs)".

### 4.7 Week money

Two views of the same week. Both are shown; they end on the same net (I8).

**By the paycheck** (owner, 2026-12-12): the week's fuel is what was **bought** in the week, as the statement deducts
it.

```
gross        settled: the statement's (plus trips of the week not on it) · else Σ trips
cut          settled: gross − earnings · else Σ trips
fuelBought   settled: the statement's fuel deduction · else Σ fill-ups whose day (fillupDay) is in the week
tolls        settled: the statement's · else Σ trips
deductions   settled: every other deduction − other pay (`otherUsd`) · else weeklyFixedTotal × days counted ÷ 7
truckMileage settled: the statement's · else (loaded + empty miles) × the newest rate
netPay       = gross − cut − fuelBought − tolls − deductions − truckMileage
maintenance  = (loaded + empty miles) × costs.maintPerMile
other costs  = the costs added by hand that are dated in the week (parking, scales, repairs, other)
net          = netPay − maintenance − other costs
```

**By the work**:

```
trips          Σ trips' net (§4.6)
between loads  − its cost (§4.6)
other costs    − the same figure as above, plus statement tolls that name no load
tank           + (fuelBurned − fuelBought)      fuelBurned = Σ trips' fuel + between-loads fuel
net            = the same net
```

The tank line reads "You burned ≈ $70 more than you bought: it comes out of next week's first fill-up" (or the
reverse). In the **current** week the hero also shows `net after refilling ≈ net − pending fuel dollars` so a week
with no fill-up yet does not read rich. For a settled week `netPay` must equal the statement's net pay (advances
aside) to the cent; the settlement check (`money/reconcile.ts`) keeps reporting any difference.

**A cost added by hand** (R12): date, kind (`Parking` · `Scale` · `Repair` · `Other`), dollars, an optional note.
It is `OneOffExpense` (`src/money/costs.ts`) with a new optional `kind`. It counts in the week of its date, once, and
on no trip.

### 4.8 Rates

| Figure | Formula | On |
|---|---|---|
| Per hour, 168 h | week net ÷ 168 (current week: ÷ hours since Monday 00:00, labelled "so far") | week |
| Per day | week net ÷ 7 (current: ÷ days counted) | week |
| Per mile, all miles | week net ÷ (loaded + empty miles) | week |
| Gross per loaded mile | gross ÷ loaded miles | week, trip |
| Gross per mile, all miles | gross ÷ (loaded + empty miles) | week |
| Cost per mile | (gross − net) ÷ (loaded + empty miles) | week |
| Break-even per loaded mile | as today (`breakEvenPerMile`) | week |
| Earned per loaded mile | trip earned ÷ loaded miles | trip |
| Net per loaded mile | trip net ÷ loaded miles | trip |
| Per hour of the trip | trip net ÷ the trip's hours | trip |
| Per driving hour | trip net ÷ moving hours | trip |
| MPG | trip: loaded miles ÷ gallons · week: Σ dash miles ÷ Σ gallons of the intervals that end in the week, else (loaded + empty miles) ÷ gallons burned | trip, week |
| Empty share | empty miles ÷ (loaded + empty miles) | week |
| Hours on loads | Σ trips' hours inside the week ÷ 168 | week |
| Idle share | idle hours ÷ elapsed hours | week, trip |
| Between loads per loaded mile | between-loads cost ÷ loaded miles (what the empty running adds to every loaded mile) | week |

A rate is `null` when its numerator or divisor is.

---

## 5. Data and storage

### 5.1 Layers

| Layer | What | Made by | Kept |
|---|---|---|---|
| Sources | loads, fill-ups, settlements, fuel estimates (`GET /api/loads`); raw recorded days (R2) | the bot, the phone | the bot |
| **Day facts** (new) | a digest of one recorded day: stops with engine spans, driving segments (time, mode, metres, moving seconds), holes, one sample a minute (time, position, speed, metres) | the browser, once per day, from the raw day | IndexedDB; the bot (Part 10) |
| **Trip enrichment** (new) | per trip: model gallons per interval slice and per cause, terrain, weather, driving; per gap: model gallons per slice | the browser, in the background (Part 9) | localStorage; the bot (Part 10) |
| **Edits** (new) | per trip: pickup and delivery arrival and departure times corrected by hand | the owner | localStorage; the bot (Part 10) |
| Costs (weekly, per mile, added by hand), mileage log | as today | the owner | localStorage; the bot (Part 10) |
| **Work model** | trips, gaps and weeks | a pure function of everything above, on every device, on every change | memory |

A raw day is megabytes; its facts are tens of kilobytes and are enough for the four moments, phases, gaps, miles, time, idle and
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

### 5.3 Bot endpoints (Part 10; owner only, Telegram login, like `/api/loads`)

| Call | Body or answer | Storage |
|---|---|---|
| `GET /api/loads` | adds `work: { edits, enrich, costs }`; each load may carry `pickedUpAt`, `deliveredAt` (Part 11) | KV `work`, KV `data` |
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

`Today · Weeks · Map`, plus Settings. **Weeks** takes the place of Trips and Money (owner, 2026-12-12).
`?tab=trips|money|loads|finance|fuel` and the Telegram login links open Weeks.

Weeks has one segmented control: `Week · Trips · Month`. Its header has Refresh, **Add a cost**, and **Data**.

### 6.2 Week (one week at a time)

At the top: the net-by-week column chart (as today; tap a column) and the `‹ This week · Dec 7 – 13 ›` stepper.

| # | Section | Content |
|---|---|---|
| 1 | Hero | `NET` (current week: `NET SO FAR`) big. Under it: "from $X gross · N trips · M loaded mi". Status chip: `Day 5 of 7` / `Closed · not settled` / `Settled · statement <id>`. Waiting chip when a trip has no rate. Current week: second line "after refilling ≈ $Y" |
| 2 | Rate tiles | Per hour (168 h) · Per day · Per mile (all miles) · Gross per loaded mile. Each with the change against the mean of the previous `WORK.ui.compareWeeks` weeks |
| 3 | Where the gross went | the waterfall, by the paycheck (§4.7): Gross, Company, Fuel bought, Tolls, Carrier deductions, Truck mileage, Maintenance, Other costs, Net |
| 4 | The week in order | the week's trips and gaps in time order, newest first. A trip is a card (§6.4). A gap is a thin row between two cards: "Between loads · 96 empty mi · 18 h 30 min · ≈ $58 fuel"; it opens to its stops, hours (driving, idle, engine off) and fuel. The live trip, or the open gap ("Between loads since Tue 11:40 AM"), is first |
| 5 | Between loads | the business expense of running empty and waiting: empty miles and their share of all miles; hours (driving · idle · engine off); cost = fuel + truck costs for the empty miles + fixed costs for the hours not on a load; "adds $0.21 to every loaded mile". Then the week by the work (§4.7): Trips +$X · Between loads −$Y · Other costs −$Z · Tank ±$T = Net |
| 6 | Other costs | the costs added by hand that are dated in the week: a row each (kind, note, dollars; tap to change or delete) and `Add a cost` |
| 7 | Miles | a bar: loaded / empty, with shares; then the cross-check table of §4.1 |
| 8 | Your 168 hours | one stacked bar of the calendar week. On loads: Driving · At shipper and receiver · Stopped. Between loads: Driving empty · Idle (engine on) · Stopped, engine off. And Not recorded. Hours and shares in the key |
| 9 | Fuel | Bought: N fill-ups, gallons, dollars, mean price, saved against the pump price; a row per fill-up (opens the fill-up sheet). Burned: on loads and between loads, gallons and dollars. MPG (§4.8). Idle: hours, gallons, dollars. The tank line (§4.7) |
| 10 | Road and weather | total climb; highest point; mean head or tail wind; temperature range; wet hours (the week's trips) |
| 11 | Statement | the settlement check (as today), when settled |

Wide screens: two columns (1–6 left, 7–11 right), as Design Part 6.

### 6.3 Trip (pushed screen; `?tab=weeks&trip=<load id>`)

> 2026-12-20: redesigned as four answer cards (made, cost, time, how it went), with the sections below moved onto
> pushed screens Money and fuel, Stops and phases, How it went, The load. See DECISIONS 2026-12-20.

| # | Section | Content |
|---|---|---|
| 1 | Header | "Dallas, TX → Atlanta, GA"; load number · broker · week chip; status (`Booked`, `At shipper`, `Loaded`, `At receiver`, `Closed`) |
| 2 | Hero | `TRIP EARNED` big, "from $X gross". Tiles: Gross per loaded mile · Net per hour · MPG · Took (shipper to receiver) |
| 3 | Receipt | waterfall: Gross − Company − Fuel − Tolls = Earned; − Truck costs for the miles − Share of fixed costs (N h of 168) = Net. Under it, small: "Before this load: 96 empty mi, 18 h 30 min between loads (in the week's costs)" |
| 4 | The trip in time | the phase bar (three colours, lengths by time, each labelled with its length); under it the trip chart: speed line, altitude area, numbered stops, weather ticks, day separators (the Day chart over the trip's span) |
| 5 | Phases | a row per phase: from → to (on the clock of the place), length, miles, driving, stopped, idle. Each of the four moments shows its source: `Bot`, `Logger`, `≈ Appointment`, `Corrected` |
| 6 | Stops | numbered: kind, place, length, engine on or off, detention; "Copy detention text" on pickup and delivery |
| 7 | Load | cargo and gross weight with source; commodity; equipment; appointment against arrival ("38 min early", "1 h 12 min late") |
| 8 | Miles | loaded miles: the figure used and its source; GPS beside it |
| 9 | Fuel | gallons, dollars, MPG; chip `Measured · 2 fill-ups` / `82 % measured` / `Estimate until the next fill-up`; the fill-ups made during the trip; idle hours, gallons, dollars; "Where the fuel went" bars (Part 9) |
| 10 | Road | climb, descent, highest point, steepest grade, miles over 4 %; elevation profile with the grade strip; `Show on map` |
| 11 | Weather | temperature range, wind, wet and snow time |
| 12 | Driving | mean moving speed, cruise speed, time over the target speed, harsh events |
| 13 | What this stands on | one line per input: measured, from the load, or estimated; what is missing and how to add it ("No recording on Dec 4: these miles are the load board's", "Left the receiver: from the appointment. Tap Delivered in the bot next time", "Weight assumed: tap ⚖️ Weight in the bot") |
| 14 | Actions | Open the route on the Map · Correct the pickup and delivery times · Open the days (raw) |

Sections whose data does not exist yet are drawn with `—` and the reason, not hidden, so the page has one shape.

### 6.4 Trip card (in a week and in the Trips list)

Line 1: route, status chip. Line 2: "Fri 8 AM → Sat 6 PM · 1 d 10 h · 780 mi". Right: earned (big) over gross.
Line 3 (small): `$3.08/mi gross · $45/h · 6.9 mpg`. Estimates carry `≈`.

The **Trips** segment lists every trip, newest first, under week headers (week name, net). Sort chips: Newest ·
Gross per mile · Per hour · MPG · Earned. Undated loads at the end. Gaps are not listed here.

### 6.5 Month, Data, Add a cost, Today

- **Month**: as today, plus trips, loaded and empty miles, MPG, between-loads cost and per-hour for each month.
- **Data** (pushed from the header): Fill-ups (the log, the MPG and price charts) · Recorded days (the Days list and
  Day screen, the bot check, file import) · Costs (weekly and per mile) · Statements · Mileage log. These are the
  sources; nothing new is read off them that a week or a trip does not show.
- **Add a cost** (header button, and in §6.2 section 6): a sheet with Date (today), Kind (Parking · Scale · Repair ·
  Other, as four buttons), Dollars, Note. Save puts it in the week of its date and shows that week.
- **Today**: the live card is the current trip (phase, elapsed, miles so far, the counters), or, between loads,
  "Between loads since Tue 11:40 AM · 42 mi · 6 h 20 min" with the next booked load under it. "This week so far"
  shows net, per hour (168 h), trips and loaded miles from the work model. Attention rows add data gaps (a fill-up
  without trip miles, a day the phone did not record, a load without weight or rate, a delivered load with no
  Delivered tap and no recording).

---

## 7. Decisions (all the owner's)

| Date | Question | Answer |
|---|---|---|
| 2026-12-13 | What is a trip? | Shipper to receiver: from arriving at the shipper to leaving the receiver (§3.1). This replaces the 2026-12-12 answer (a trip started when the truck left the previous receiver) |
| 2026-12-13 | Deadhead, waiting and idling between loads | Not in any trip. A business expense of the week, shown as its own category, "Between loads" (§3.2, §4.6) |
| 2026-12-13 | When was a load picked up and delivered? | The bot's buttons; else the Trip Logger; else the load's own times (§3.1). He may forget the buttons |
| 2026-12-12 | Which week is a trip in before its statement arrives? | The week of its pickup date; the statement wins once it is in (§3.3) |
| 2026-12-12 | A week's fuel | What was bought that week, so the week matches the paycheck; each trip shows what it burned (§4.7) |
| 2026-12-12 | Navigation | `Today · Weeks · Map` (§6.1) |
| 2026-12-13 | A trip's share of fixed costs | By its hours out of 168 (§4.6) |
| 2026-12-13 | Week clock | Eastern time (§3.3) |
| 2026-12-13 | The map | One terrain look and the satellite; everything else removed; fast (Part 1) |
| 2026-12-13 | Tank | About 180–200 gal, not sure: warnings only (§4.4) |
| 2026-12-13 | APU, bunk heater | None. He will say when that changes |
| 2026-12-13 | DEF | The truck takes none: removed from every figure (§4.4) |
| 2026-12-13 | Costs out of pocket | Parking, scales, sometimes repairs: a place to add a cost; business expenses (§4.7) |
| 2026-12-13 | ELD reports | Not to be included |
| 2026-12-13 | Multi-stop loads | Rare: one trip from the first shipper to the last receiver (§3.1); no other work now |
| 2026-12-13 | Detention, layover, cancelled-load pay | They show on the statement; the statement's pay for a load number is that trip's gross (§4.6) |

Readings of his words made while planning (tell him; change the named place if he says otherwise):

| # | Reading | Alternative | Changes |
|---|---|---|---|
| A1 | "One terrain profile, the satellite" = two looks: the terrain map and Satellite | Satellite only | `BASEMAPS` in Part 1 |
| A2 | "Starts at shipper" = arriving there; "ends at receiver" = leaving it. Time on site is in the trip | Loaded time only (left shipper → arrived receiver) | §3.1, `phases.ts` |
| A3 | The category is named "Between loads" | Any other name | one string table in `src/weeks-page/` |
| A4 | 3D is off after the update; one tap turns it on | On as before | `terrainSchema` in Part 1 |

## 8. What is needed from the owner

Habits (they decide how much is measured and how much is estimated):

1. Tap **Picked up** when you leave the shipper and **Delivered** when you leave the receiver (once Part 11 is in).
   Forgotten taps fall back to the Trip Logger, then to the appointment.
2. Every fill-up: gallons, price, trip miles, engine hours; reset both counters; type `partial` when the tank is not
   filled. One missing reading makes that tank's miles and idle an estimate.
3. Scale weight with ⚖️ Weight whenever you scale.
4. The Trip Logger phone on power and running the whole time. A day without recording falls back to the load's miles
   and has no stops, idle, terrain or weather; the empty miles between loads are then the board's estimate.
5. Each weekly statement as soon as it arrives (it is typed into the bot's `settlements.js`).
6. Add a cost when you pay for parking, a scale or a repair.

Nothing else is needed to start. Still open, for when it comes up: the exact tank size (the next time the tank is
run low and filled, the gallons say it); an APU, if one is ever fitted.

---

## 9. The parts

New code goes in `src/work/` (the model, pure) and `src/weeks-page/` (the screens). Tests in `tests/unit/work/`,
fixtures in `tests/fixtures/work/` (made up: four weeks, nine loads, twelve fill-ups with one partial, one statement,
six days of facts). Types are in Appendix A, config in Appendix B. Part 1 is on its own: it touches only the Map.

### Part 1 — The map made simple and fast

The owner: "Leave only one terrain profile, the satellite, and remove everything else. It should be very simple, and
it should load really fast. The map is what's clogging everything right now."

**What stays on the Map page**: the planner, the route with its alternatives, markers, the elevation graph and its
link to the map (hover point), tolls, live navigation and the position dot, the recorded-day track, the grade sign,
long-press on the map (elevation, set start or end), zoom and compass, full screen, the scale, the attribution.
Everything in the list below goes.

1. **Measure first**, on a production build (`npm run build && npm run preview`), network mocked as in the e2e
   helpers, with a script `scripts/map-speed.mjs` (Playwright). Three cases: (a) the app opened on Today, 10 s;
   (b) the Map opened with the fixture route; (c) Satellite switched on. For each: requests by host and kind,
   whether `maplibre-gl-*.js` was run, `map.getStyle().layers.length`, the number of sources, the bytes of the entry
   chunk and of the map chunks. Write the table to `docs/review/MAP-SPEED.md` (before), and again at the end (after).
2. **Two looks.** `BASEMAPS = ['map', 'satellite']` (`src/state/store.ts`). A stored `shaded`, `swiss`, `atlas` or
   `topo` reads as `map`. `immersiveBasemap` goes. Delete the relief looks from `src/map/lookPaint.ts` (keep
   `hillshadeStrength` and `tintOpacity`, moved into `layers.ts`; the file goes), the topo source and layer
   (`basemapMode.ts`, `RASTER_BASEMAPS.topo`), `ATLAS_RAMP`. `layerVisible` keeps two cases.
3. **One terrain look, nothing to set.** The Map look is the road map with the height colours and the shading, at
   fixed strengths: `MAP_LOOK = { exaggeration: 1.5, tintOpacity: 0.1 }` in `src/config.ts`. `terrain` in the store
   becomes `{ enabled3d, basemap }`: `exaggeration`, `tintOpacity`, `hillshade` and their migration code go, with
   `EXAGGERATION_MIN/MAX/STEP/SCHEMA` and `DEFAULT_*`. Shading is always on in the Map look and off on Satellite.
4. **Buttons on the map**: replace `TerrainControl` and its popover (`terrainControls.ts`, `basemapSwitch.ts`,
   `tiltSlider.ts`) with `src/map/mapButtons.ts`: one button that flips Map ⇄ Satellite (label = the look it switches
   to, `aria-pressed`), and the 3D button. The theme button leaves the map (Settings → Appearance has it).
5. **3D** stays as one button, off after this update (`terrainSchema: 1` in the saved settings; a saved state
   without it reads `enabled3d: false` once). The `dem-terrain` source is added the first time 3D is switched on,
   not at start. `MAP_MAX_PITCH = 60`.
6. **Removed outright** (modules, their styles, tests and config): the immersive view and the drone camera
   (`immersiveControl.ts`, `immersiveBar.ts`, `droneController.ts`, `droneMath.ts`, `cameraLift.ts`,
   `tilePreload.ts`, `src/styles/immersive.css`, store `immersive` and `drone`, the `ep:immersive` button in
   `ui/profilePanel.ts`, the immersive branches of `ui/layout.ts`, config `IMMERSIVE`, `DRONE`, `PRELOAD`,
   `CAMERA_MIN_HEIGHT_SHARE`); contour lines (`contours.ts`, the `maplibre-contour` package, `CONTOUR_*`); the
   legend (`legend.ts`, `LEGEND_TICKS`); the Illinois DOT overlay (`idot-restrictions`, `IDOT_RESTRICTIONS_TILES`).
   `boot.ts` then mounts the kept items only and has no deferred extras.
7. **A lean basemap.** `leanStyle(style)` (pure, `src/map/style.ts`), applied before `paletteStyle`, drops what a
   truck route does not need, by `MAP_LEAN` in config: the `ne2_shaded` raster source and its layer `natural_earth`
   (the app has its own shading); `building`, `building-3d`; `poi_*`; `aeroway_*`, `airport`; `landuse_pitch`,
   `landuse_track`, `landuse_cemetery`, `landuse_hospital`, `landuse_school`; `road_area_pattern`,
   `highway-name-path`; and every layer whose id contains `path_pedestrian` or `transit_rail`. A style without these
   ids passes through unchanged. Roads, road names and shields, borders, water, parks, woods and place names stay.
8. **Nothing of the map before the Map is opened.** Delete the `MAP_PREFETCH_MS` timer in `src/main.ts` (it runs
   1.1 MB of MapLibre 4 s after the app opens on Today; the service worker already stores the file). The start-up
   route of a live load stays as it is: Today reads it.
9. Tests. Unit: `leanStyle` (the ids above go, the rest and the order stay, an unknown style is untouched); the
   store's reading of old saved settings (old looks, old terrain fields, the one-time 3D reset); `layerVisible` for
   the two looks. Remove the tests of removed modules; move what they covered that still exists. e2e:
   `basemap.spec.ts` (two looks, the button, 44 px), `ipad.spec.ts`, helpers; delete `immersive.spec.ts`; a new
   check that opening on Today makes no request to a tile host and does not run MapLibre for 10 s.
10. Docs: README (Map section, pictures), CHANGELOG, `docs/DECISIONS.md` (everything removed, and readings A1 and
    A4 of §7), `docs/review/MAP-SPEED.md`.

- Done when: the after-table shows, against the before-table, no MapLibre and no tile request before the Map is
  opened; fewer layers and sources on the Map; no contour, topo, IDOT or preload request anywhere; `npm run check`
  and the Map e2e specs pass; nothing in the "stays" list is lost.

### Part 2 — Types, the four moments, trips and gaps (pure)

- `src/work/types.ts` (Appendix A). `WORK` in `src/config.ts` (Appendix B).
- `src/work/anchors.ts`: `anchorsOf(load, stops, edits)` → the four moments of §3.1, each `{ ts, src }`, by the
  table of §3.1 row by row (`pickedUpAt` and `deliveredAt` are read when the load has them; they arrive with
  Part 11), then made to run forward.
- `src/work/order.ts`: `orderLoads(loads, anchors)` → dated loads in trip order, and the undated ones; the overlap
  rule of §3.1.
- `src/work/phases.ts`: `phasesOf(anchors, now)` → the three phases; `statusOf(anchors, now)`.
- `src/work/gaps.ts`: `gapsOf(trips, now)` → the gaps between trips and the open one; `piecesOf(gap, weekZone)` →
  cut at every Monday 00:00.
- Tests: every cell of §3.1's table (a test per moment and source); the example of §3.2 both ways (with and without
  the Delivered tap); times out of order; overlapping trips; a booked future load; the open gap; a gap over a Monday;
  an undated load; I1 on the fixture.
- Done when: I1 holds on the fixture and each row of the table has tests named after its moment.

### Part 3 — Weeks, miles, the basic work model (pure, no track)

- `src/work/weekOf.ts`: §3.3 rules 1–3. `src/loads/weeks.ts` keeps `mondayOf`, `weekLabel`, `localDate`;
  `weekKeyOf` calls the new rule so nothing else files loads differently.
- `src/work/miles.ts`: §4.1: `loadedMiles(trip, …)`, `emptyMiles(gap, nextLoad, …)` with source and coverage, the
  split of a gap's miles over its pieces, `crossCheck`.
- `src/work/weight.ts`: §4.5 weight.
- `src/work/model.ts`: `buildWork(input): WorkModel`: moments → order → phases → gaps → miles → weeks. Fuel and
  money are filled in Parts 4 and 5. Input: loads, fill-ups, settlements, costs, estimates, edits, day facts (empty
  for now), enrichment (empty), `now`.
- Tests: precedence tables row by row; I3; a trip changing weeks only when a statement lists it; a week's empty
  miles are those of its gap pieces.
- Done when: `buildWork` on the fixture gives every trip a week, phases and loaded miles, and every week its gap
  pieces with empty miles, all with sources.

### Part 4 — Fuel and idle allocation (pure)

- `src/work/intervals.ts`: closed intervals and the open stretch from `fillupIntervals` (dollars of an interval =
  the later fill plus folded partials; ids of the fills).
- `src/work/fuelAlloc.ts`: §4.4: `slicesOf` (trips and gap pieces), `allocate(intervals, open, spans, weight)`; tiers
  `miles` and `time` here (`model` arrives in Part 9 through the same `weight` argument).
- `src/work/idleAlloc.ts`: §4.3 for the no-GPS case and the off-track share (the GPS case arrives with Part 7).
- `src/work/weekFuel.ts`: fuel bought in a week (`fillupDay`), burned on loads and between loads, measured MPG of the
  intervals ending in it, tank delta; the two tank warnings of §4.4.
- Tests: the example of §4.4 to the cent; I2 on the fixture; a partial fill; a trip inside one interval; a trip over
  three intervals; a gap over a Monday inside one interval; the open stretch marked pending.
- Done when: I2 holds and every trip and gap piece of the fixture has gallons, dollars, `measuredShare`, `method`.

### Part 5 — Money on trips, between loads and weeks (the ledger)

- Remove DEF (§4.4): `defFromGallons`, every `defUsd`, the DEF row of every waterfall and receipt, the DEF price in
  Costs, `TRIP.costs.defShareOfDiesel`, `defPerGalAssumed`; `parseCosts` ignores a stored `defPerGal`.
- `src/work/tripMoney.ts`: §4.6 trip, calling `companyCut` and `netOf` from `money/ledger.ts`.
- `src/work/betweenMoney.ts`: §4.6 between loads (the residuals).
- `src/money/ledger.ts`: `loadMoney` takes its fuel from the trip's allocation (the `estimate`/`measured` inputs
  become one `fuelOf(loadId)`); `FuelSource` becomes `'measured' | 'mixed' | 'estimated'` by `measuredShare`
  (≥ `TRIP.costs.measuredMinShare` → measured; 0 → estimated). `weekMoney` follows §4.7: `fuelBoughtUsd`,
  `fuelBurnedUsd`, `tankDeltaUsd`, `netPayUsd`, `netAfterRefillUsd`, `betweenUsd`, `otherCostsUsd`, and the work
  view. Keep the settled-week path and I7.
- `src/money/costs.ts`: `OneOffExpense.kind?: 'parking' | 'scale' | 'repair' | 'other'` (absent reads as `other`).
- `src/work/rates.ts`: §4.8. `src/work/weekTotals.ts`: the week object (sums, compare against the previous weeks).
- Remove `money/measured.ts` and its writers once nothing reads it. Update the existing ledger, weeks, today and
  finance tests to the new basis; do not delete cases, rewrite their expectations and say so in DECISIONS.
- Tests: the example of §4.6 to the cent; a made-up statement whose `netPay` the week reproduces to the cent; I4;
  I6 (no rate, no miles, no fill-ups); I8 on every week of the fixture, settled and open.
- Done when: Money and Today still pass their e2e specs on the new figures and DECISIONS lists what changed.

### Part 6 — The Weeks page: Week screen, trip cards, Trip screen, Add a cost (what needs no track)

- `src/nav/tabs.ts`, `shell.ts`: tab `weeks`; redirects of §6.1; unit tests for every old address.
- `src/work/service.ts`: holds the `WorkModel`, rebuilds it when the loads service, the fill-up store, the cost
  store, the estimates or the edits change; `subscribe`. One instance for the app (I5).
- `src/weeks-page/`: `page.ts` (segments, header), `weekScreen.ts`, `weekHero.ts`, `rateTiles.ts`, `weekOrder.ts`
  (trip cards and gap rows in time order), `tripCard.ts`, `gapRow.ts`, `betweenSection.ts`, `otherCosts.ts`,
  `addCostSheet.ts`, `tripsList.ts`, `tripScreen.ts`, `tripReceipt.ts`, `phaseBar.ts`, `milesSection.ts`,
  `fuelSection.ts`, `standsOn.ts`, `dataScreen.ts`, `words.ts` (every label, so "Between loads" is named in one
  place). Reuse `chart/waterfall.ts`, `columns.ts`, `ui/listRow.ts`, `ui/stack.ts`,
  `finance-page/settlementView.ts`, `monthView.ts`, `costsView.ts`, `fuel/fillupsView.ts`, `trip/recordedView.ts`.
- §6.2 sections 1–7, 9, 11; §6.3 sections 1–3, 5 (moments from the load's times), 7–9, 13, 14 (Open the route; the
  corrections arrive in Part 12); §6.4; §6.5 Month, Data and Add a cost. Sections that wait for a later part draw
  `—` and the reason.
- The old Trips and Money pages are no longer in the bar; their modules stay until Part 12.
- e2e `tests/e2e/weeks.spec.ts` (phone, iPad, 1440): the week's net equals the sum shown in the waterfall and the
  net of the work view; a trip card's figures equal the Trip screen's; a cost added for last Tuesday appears in last
  week and lowers its net by that amount; old links land on Weeks; 44 px targets; axe light and dark. New pictures
  with `docs/review/design-review/walkthrough.mjs` (extend it) into `docs/review/weeks/`.
- Done when: the owner can open a week, see its trips and what lay between them, open a trip and read its money,
  miles and fuel, and add a cost.

### Part 7 — Day facts and the pipeline (GPS into trips)

- `src/work/dayFacts.ts`: `factsOf(dayData): DayFacts` (pure) and `parseFacts`; the minute samples from `Step`s.
- `src/work/factsStore.ts`: IndexedDB store `facts` in the `ep-trip` database (`TRIP.dbVersion` + 1, upgrade adds
  the store; injectable like `DayDb`).
- `src/work/pipeline.ts`: §5.2, built on `fetchBotDays`, `fetchBotDay`, `prepareDay`, `TripStore`; deps injected.
- `src/work/trackTrip.ts` (pure): facts of the days + loads' places → linked stops (`linkTrip` on the facts'
  stops), the GPS moments, per-phase and per-gap time (§4.2), GPS miles and coverage (§4.1), idle with engine hours
  (§4.3). Geocoding of load addresses goes through `buildLoadPlaces` with its cache, in the pipeline, not in the
  pure part.
- `buildWork` now takes the facts: moments, phases, gaps, the miles cross-check and idle use them.
- Tests: facts round-trip; a trip over three days and two time zones; a day missing in the middle (coverage falls,
  miles fall back to the load's, flagged); engine hours placing idle at the receiver in the trip and idle at a truck
  stop afterwards between loads.
- Done when: with the fixture's facts, R1–R3 hold on real stops and the week shows idle hours on loads and between.

### Part 8 — Trip in time, stops, the 168 hours

- `src/trip/dayChart.ts` → works over any span from minute samples (the Day screen keeps using it for one day).
- `src/weeks-page/tripChart.ts`, `stopsSection.ts`, `hoursBar.ts`, `drivingSection.ts`, `gapScreen.ts` (a gap's
  stops, hours and fuel, opened from its row).
- `src/work/weekHours.ts` (pure): the calendar week cut out of the phases, gaps and stops into the seven classes of
  §6.2 section 8.
- §6.3 sections 4, 5 (GPS times), 6, 12; §6.2 section 8; `Show on map` draws the trip's track
  (`map/tripTrackLayer.ts` from the minute samples, raw points when the raw day is on the device).
- e2e: a stop row's times match the chart; the hours bar adds up to 168 h for a past week.

### Part 9 — Fuel model, terrain and weather per trip

- `src/work/enrich.ts`: for a trip whose days have raw copies: `computeTrip` over the trip's days, weather
  (`computeTripWeather`), `runTripModel` with `tripMass`, then per interval slice the model's gallons (the `model`
  weight of §4.4), the parts per cause for the trip, terrain (§4.5; expose the elevations `trackTerrain` already
  samples), weather and driving summaries. For a gap: the model's gallons per slice at tare weight. One at a time,
  in the background, newest first.
- `src/work/enrichStore.ts`: localStorage, keyed by load id (gaps by the id of the load they lead to), with a
  fingerprint of its inputs (facts versions, fill-up ids and gallons, load weight, `modelBasis`); stale records are
  redone.
- `FuelRecord` v2 with the planned route's climb, descent and highest point (`loads/fuelRecord.ts`, `fuelJob.ts`,
  the bot's `cleanFuelRecord`: accept v1 and v2).
- §6.3 sections 9 (bars), 10, 11; §6.2 section 10. The calibration keeps collecting intervals (`saveIntervals`).
- Tests: with model weights I2 still holds; a trip without raw days keeps tier `miles`.

### Part 10 — The bot keeps the derived data (load-board-bot, then the app)

- Bot: the endpoints of §5.3 (`src/work.js`, `src/facts.js`, routes in `worker.js`, CORS adds PUT), cleaners,
  tests in `tests/work.test.mjs`; README. Deploy the bot before the app change.
- App: `src/work/sync.ts`: edits, enrichment, costs (with the costs added by hand) and mileage log are read with the
  loads and written on change; facts are uploaded after they are made and downloaded before a raw day is asked for.
  Costs: the bot's copy wins on first read when its `rev` is newer; a 409 re-reads and re-applies the change once.
- Done when: a second browser profile, logged in, shows the same trips and the same added costs with no raw day on
  it.

### Part 11 — Bot buttons: Picked up, Delivered (load-board-bot, then the app)

- Bot: two buttons on the keyboard under the chat, **Picked up** and **Delivered**. Each lists the loads it can
  apply to (Picked up: booked loads not yet picked up, nearest pickup first; Delivered: picked-up loads not yet
  delivered), one tap picks the load and stamps now; "Other time" lets him type a time for a tap he forgot. Saved on
  the load as `pickedUpAt` / `deliveredAt` (the same format as `addedAt`), returned by `/api/loads`, changeable by
  tapping again. A reminder is NOT sent: the app falls back by itself (§3.1). Tests; README.
- App: `anchorsOf` already reads the two fields (Part 2). The trip's phases show `Bot` as the source. Today's
  attention row "Delivered load with no Delivered tap and no recording" (§6.5).
- Done when: a tap in the bot moves the trip's end on the Trip screen after Refresh, above the logger's time.

### Part 12 — Corrections, Today, the old pages go

- Trip screen action "Correct the pickup and delivery times": a sheet with the four moments, each prefilled with
  what is used now and its source; the recorded stops near each are offered as choices. They are edits; each can be
  cleared.
- Today reads the work model (§6.5): `today/page.ts`, `liveCard.ts`, `attention.ts`, `earnings.ts` inputs.
- Delete the Trips page shell (`fuel/page.ts` segments), the Money page shell (`finance-page/page.ts`) and what only
  they used; keep the modules Data reuses. `LEGACY_TABS` covers every removed address.
- README (Pages, pictures), CHANGELOG, `docs/FINANCE.md`.
- e2e: `today.spec.ts`, `nav.spec.ts`, `polish.spec.ts` over every page; the specs of removed pages are moved to the
  screens that took over, not deleted.

### Part 13 — Audit on the real data

- With the owner's login: run the model on the real loads and print the invariants I1–I4 and I8, every trip's
  sources, and the week cross-check table. Write `docs/review/WEEKS-AUDIT.md` with findings (no real figures in it:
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
| 0 | Findings, model and plan (this file) | ✔ 2026-12-12, revised 2026-12-13 |
| 1 | The map made simple and fast | ✔ 2026-12-13 |
| 2 | Types, the four moments, trips and gaps | ✔ 2026-12-13 |
| 3 | Weeks, miles, the basic work model | ✔ 2026-12-13 |
| 4 | Fuel and idle allocation | ✔ 2026-12-13 |
| 5 | Money on trips, between loads and weeks | ✔ 2026-12-13 |
| 6 | The Weeks page | ✔ 2026-12-13 |
| 7 | Day facts and the pipeline | ✔ 2026-12-13 |
| 8 | Trip in time, stops, the 168 hours | ✔ 2026-12-13 |
| 9 | Fuel model, terrain and weather per trip | ✔ 2026-12-13 |
| 10 | The bot keeps the derived data | ✔ 2026-12-13 (bot not yet deployed) |
| 11 | Bot buttons: Picked up, Delivered | ✔ 2026-12-13 (bot not yet deployed) |
| 12 | Corrections, Today, the old pages go | ✔ 2026-12-13 |
| 13 | Audit on the real data | ✔ 2026-12-13 (`docs/review/WEEKS-AUDIT.md`; re-run by the owner to confirm F4–F6) |

## 12. Session log

- 2026-12-12 — Part 0. Read both repositories; wrote this file. No app code changed. The owner answered four
  questions the same day (trip start, week of a trip, a week's fuel, navigation).
- 2026-12-13 — Part 0 revised. The owner changed the trip: shipper to receiver, everything between loads a business
  expense of the week (§3, §4.6, §4.7 rewritten; invariant I8 added). He answered the open questions (§7), asked for
  a place to add a cost and for the map to be cut down: the map was read and measured and became Part 1; the bot
  buttons became a definite part with his three-source order. Parts renumbered 1–13. No app code changed.
- 2026-12-13 — Part 1. Measured the map first (`scripts/map-speed.mjs`, `docs/review/MAP-SPEED.md`), then cut it down:
  two looks (Map, Satellite) on one button plus 3D (off after the update, its terrain source added on first use); the
  terrain options, the relief and Topo looks, the immersive view and drone, contours, the legend, the IDOT layer and the
  map's theme button removed; `leanStyle` drops buildings, POIs, airports, footpaths, transit rail and the natural-earth
  raster from the basemap; no MapLibre prefetch behind Today. Deviations and the full list in `docs/DECISIONS.md`.
- 2026-12-13 — Part 2. `src/work/`: `types.ts` (Appendix A plus `TripEdit`, `Anchors`), `anchors.ts` (the four moments
  by §3.1's table, run forward), `order.ts` (trip order, overlap), `phases.ts` (phases, status, span), `gaps.ts` (gaps,
  the open one, pieces cut at Monday 00:00 Eastern), `clock.ts`; `WORK` in config; `Load.pickedUpAt/deliveredAt`.
  Fixture of nine made-up loads; tests per moment and source, §3.2 both ways, I1 on the fixture. Deviations in
  `docs/DECISIONS.md`.
- 2026-12-13 — Part 3. `src/work/`: `weekOf.ts` (§3.3 rules 1–3; `weekKeyOf` in `loads/weeks.ts` calls it, so every page
  now files a load by its pickup week: two old unit tests of the delivery-week rule rewritten), `miles.ts` (§4.1 loaded and
  empty miles with source and coverage, `splitMiles` over gap pieces, `crossCheck`, `gpsFromSteps`), `weight.ts` (§4.5),
  `statement.ts` (the statement line of a load), `model.ts` (`buildWork`). A made-up statement added to the fixture.
  `Load.scaleLbs`; `Week.money` null until Part 5. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 4. `src/work/`: `intervals.ts` (`fuelTimeline`: closed intervals with their dollars and receipts,
  the stretch before the first full fill-up and the open one after the newest), `fuelAlloc.ts` (`slicesOf`,
  `splitInterval` by the first tier that weighs every slice, `allocate`; tiers `miles` and `time`), `idleAlloc.ts`
  (no-GPS idle, the off-track share), `weekFuel.ts` (bought, burned on loads and between loads, MPG of the intervals
  ending in the week, tank delta, the two tank warnings). `buildWork` fills every trip's and gap piece's fuel and the
  week's; `WorkModel.intervals` and `Week.fuel.notes` added. Fixture fill-ups (made up). Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 5. DEF removed everywhere (config, ledger, waterfall, Costs, Loads, Trips; a stored `defPerGal` is
  ignored); `money/measured.ts` and its writers gone. `src/work/`: `tripMoney.ts` (§4.6: earned, truck, fixed by the
  hour, net; a booked trip on its fuel plan), `betweenMoney.ts` (the week's residuals), `rates.ts` (§4.8, compare),
  `weekTotals.ts` (the week object, every settled week listed), `ledgerOf.ts`. `money/ledger.ts` rewritten: a load's
  fuel from the trip allocation (`fuelOf`, source measured/mixed/estimated), `weekMoney` by §4.7 (paycheck view: fuel
  bought, burned, tank delta, net pay, net after refill; work view: trips − between − other + tank = net), the settled
  path kept. `OneOffExpense.kind`. Money and Today read the work model. Existing ledger, weeks, Today and Money tests
  moved to the new basis (no case deleted); new `tests/unit/work/money.test.ts` (§4.6 example to the cent, a made-up
  statement's net pay to the cent, I4, I6, I8 on every fixture week). Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 6. The bar is Today · Weeks · Map (Settings from the gear and the rail). `nav/tabs.ts`: tab `weeks`,
  the §6.1 redirects (`?tab=trips|money|loads|finance|fuel`, `finance=1`, the Telegram login) and a trip's own address
  (`?tab=weeks&trip=`), unit tests for every old address. `work/service.ts` (one work model, rebuilt on changes, with
  `subscribe`), `work/months.ts`. `src/weeks-page/`: the Week screen (§6.2 sections 1–7, 9, 11; 8 and 10 draw `—` and
  the part they wait for), trip cards and gap rows, the Trip screen (§6.3 sections 1–3, 5, 7–9, 13, 14; the rest `—`),
  the Trips list (§6.4), Month, Data and Add a cost (§6.5). The old Trips and Money pages leave the bar; they stay
  reachable from inside the app until Part 12. E2E `tests/e2e/weeks.spec.ts` (phone, iPad, 1440); the older specs
  reach the old pages with `gotoAddress`/`goTab`. Screenshots in `docs/review/weeks/` (`walkthrough.mjs weeks`).
  Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 7. `src/work/`: `dayFacts.ts` (`factsOf`, `parseFacts`; minute samples are runs of steps with no hole,
  read back as steps by `stepsOf`), `factsStore.ts` (store `facts`, `TRIP.dbVersion` 2, one `openTripDb` for both
  stores), `pipeline.ts` (§5.2, deps injected) and `appPipeline.ts` (the app's wiring: bot, `TripStore`, Photon with a
  kept cache), `trackTrip.ts` (pure: linked stops, engine hours placed, GPS miles and coverage, `TimeSplit` per span,
  idle per interval slice, missing dates). `buildWork` takes `facts` and `places`; `allocate` takes the track's idle.
  Weeks: the pipeline's chip; idle on loads · between loads; between loads' driving · idle · engine off. Fixture: six
  made-up days as a timeline (`facts.json`, built by `tests/unit/work/factsKit.ts`). Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 8. `trip/timeline.ts` `spanRow`, `midnightsIn`; `trip/dayChart.ts` `spanChartData`, `spanBinS` (the Day
  screen unchanged). `src/work/`: `weekHours.ts` (seven classes, `Week.hours`), `driving.ts` (`Trip.driving` off the
  facts), `tripTrack.ts` (the map track); `Track.driving/samples/segments`, `WorkModel.track`. `src/weeks-page/`:
  `tripChart.ts`, `stopsSection.ts`, `hoursBar.ts`, `drivingSection.ts`, `gapScreen.ts` (the gap row opens it);
  `trip/shown.ts` carries any track (`showPoints`). Unit `tests/unit/work/hours.test.ts`; e2e in `weeks.spec.ts` with two
  made-up days of facts stored before the app opens. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 9. `src/work/`: `enrich.ts` (the record per closed trip and gap, its fingerprint, `enrichTodo`, tier
  `model`), `enrichJob.ts` + `appEnrich.ts` (in the background, newest first: the raw days, weather, the fuel model at the
  trip's weight, the calibration fed), `enrichStore.ts`, `terrainOf.ts` (`TripModelRun.tracks` exposes the DEM the model
  sampled), `weatherOf.ts`, `enrichApply.ts`. `buildWork` takes the records: covered intervals weighed by the model (I2
  holds), the open stretch scaled by the newest model intervals, parts per cause, terrain, weather. `FuelRecord` v2
  (app and bot). Trip screen sections 9–11, Week section 10. Load-board-bot: `cleanFuelRecord` v1 and v2, test, README.
  Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 10. Load-board-bot: `src/work.js` (KV `work`: corrections merged with `clear`, trip records where the
  newer `madeAt` wins, costs with the mileage log under a revision, 409 with the stored copy), `src/facts.js` (R2
  `facts/<device>/<date>.json.gz`, every element checked, rows in the object's metadata, fewer rows never replace more),
  routes in `worker.js` (owner only; CORS adds PUT; `GET /api/loads` adds `work`), `tests/work.test.mjs`, README. App:
  `work/botWork.ts` (the calls), `work/editsStore.ts` (the corrections on the device, now a source of the work model),
  `work/sync.ts` + `appSync.ts` (read with the loads, written a moment after a change; costs merged three ways on a 409;
  facts uploaded after they are made), the pipeline takes the bot's facts before a raw day. Unit `sync.test.ts`, a
  pipeline case; e2e `sync.spec.ts` (two browser profiles, one made-up bot). **The bot is not deployed from this
  session**: deploy it before the app change goes out. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 11. Load-board-bot: `src/stamp.js` (the **📦 Picked up** and **🏁 Delivered** buttons on a second row
  of the keyboard, `/pickedup`, `/delivered`: the loads each applies to, one tap stamps now, **🕒 Other time** then the
  load then a typed time on the stop's clock; the two last stamped listed again with ✓ to change them; a Delivered before
  its Picked up refused), `pickedUpAt`/`deliveredAt` on the load (UTC, like `addedAt`), shown in `/loads`, kept when the
  load is forwarded again; `tests/stamp.test.mjs`, a worker case, README. App: the Trip screen redraws from the new
  model while open and has its own Refresh (it was built once, so a Refresh did not reach it); Today's attention row
  "Delivered: no Delivered tap and no recording" (`noTapItems`, the work model read by Today). Unit
  `tests/unit/today/attention.test.ts`; e2e `weeks.spec.ts` (a Delivered tap beats the Logger after Refresh) and
  `today.spec.ts`. **The bot is not deployed from this session.** Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 12. `work/corrections.ts` (pure: the stops around a trip, the choices near each moment, the rows,
  Eastern-time boxes, the edit from the boxes) and `weeks-page/correctSheet.ts`: the Trip screen's **Correct the pickup
  and delivery times**; the Trip screen also gets **Tolls on this load** and the load's fuel-estimate line (Retry,
  Recalculate), both only on the deleted Money load card before (`weeks-page/tripActions.ts`). Today reads the work model:
  `today/liveCard.ts` (the trip's phase, elapsed, miles so far; Between loads since … with the next booked load),
  `today/attention.ts` (weight, fill-ups without trip miles, unrecorded days, by calendar weeks), `today/view.ts` (This
  week so far: net, per hour of 168, trips, loaded miles), `today/page.ts`. Removed `fuel/page.ts` (its Fuel now part is
  `fuel/fuelNow.ts`), `finance-page/page.ts`, `loadSheet.ts`, `monthView.ts`, `rateChart.ts`, `money/rateDots.ts`,
  `work/ledgerOf.ts`; `LEGACY_TABS` covers trips, money, loads, finance, fuel, elevation. Found by the moved e2e: Data →
  Recorded days had no height on a wide screen, Back inside its day pane closed Data (`ui/stack.ts` history entries now
  keep every stack's depth), and Data → Costs did not redraw after a save. E2E of the removed pages moved onto Weeks
  (fuelpage, trips, trip, finance-page, loads, fuel, uikit, schemes), `polish.spec.ts` over every page, `nav.spec.ts`,
  `today.spec.ts`. README (Pages, pictures), CHANGELOG, `docs/FINANCE.md`. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 13, first half. The owner's login cannot be had in a cloud session, so the audit runs in the app on
  his device (his choice): `work/audit.ts` (I1–I4 and I8 reported, not asserted; every trip's sources; the week
  cross-check as percentages) and `work/auditText.ts`, shown at Weeks → Data → **Audit** with **Copy the report**. The
  report holds no dollar amount, load number or place (trips T1…, differences in %). Unit `audit.test.ts` (holds on the
  fixture, each check fails on a model broken by hand, nothing real in the text); e2e `weeks.spec.ts`. Still to do: the
  owner pastes the report; then `docs/review/WEEKS-AUDIT.md`, the fixes and the §8 list. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 13, second half. The owner's report: I1–I4 and I8 hold on the real data. Found and fixed: the week's
  GPS and dash miles were never built (`work/weekMiles.ts`); the open week's carrier miles compared the loads with
  themselves (statement only now); a trip whose shipper had no time anywhere was zero hours long, with no fuel or net and
  its loaded driving between loads (a fifth source, `assumed`: the loaded miles' driving time before the receiver); no
  pickup was matched to a recorded stop: the load-place lookup took the geocoder's first hit in any state (now the stop's
  state, the old lookups dropped, and the audit's new "Stops matched to loads" section). Open, for the next run: the
  settled week's carrier miles +46 %, one trip's GPS +16 %. Unit `auditFixes.test.ts`; e2e `weeks.spec.ts`,
  `today.spec.ts`, `sync.spec.ts`. `docs/review/WEEKS-AUDIT.md`. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 13, second run. The trip with no shipper time is fixed (both weeks have a work view, nothing
  skipped), the GPS difference on one trip went from +16 % to −1 %. The stop matching could not be judged: the model had
  no load place at all. Fixed: places from the kept lookups at the start of every pass, lookups in rounds in one pass with
  a chip, no 8-load cap. The audit says when nothing was looked up yet. Also the map's buttons: one width, corner,
  surface and colour for every group and the ⓘ, Map ⇄ Satellite as an icon, only 3D filled when on (`theme.css`,
  `mapButtons.ts`; e2e `basemap.spec.ts`). Unit `pipeline.test.ts`. Deviations in `docs/DECISIONS.md`.
- 2026-12-13 — Part 13, third run. The places were there: shippers found only by city sat 7–16 km from the stop just
  before the window; deliveries matched the night's parking 13–15 h late. Matching is now in time first (4 h, ≥ 15 min,
  radius by how the place was found), the old 3 km / 24 h rule a fallback; the audit shows the matched stop and lengths.
  Unit `tests/unit/trip/loadLink.test.ts`; e2e `trips.spec.ts` (ZIP service mocked), `weeks`, `trip`, `today`, `sync`.
- 2026-12-13 — Part 13, the owner on miles: the weekly statement's loaded and empty miles are never used; the loads'
  own miles and deadhead (sent to the bot) are accurate and come first, then the truck route, then the GPS. §4.1
  rewritten (a first reading, truck route before the load, was corrected by the owner the same day). The settlement row no longer compares the statement's empty miles. `miles.ts`,
  `model.ts`, `words.ts` ("the truck route"); unit `miles.test.ts`, `trackTrip.test.ts`; e2e `weeks.spec.ts`.

---

## Appendix A — Types (`src/work/types.ts`)

```ts
import type { Load } from '../loads/api';
import type { TraceParts } from '../truck/simulation/drivenTrace';
import type { Stop } from '../trip/types';

export type Src = 'statement' | 'scale' | 'dash' | 'fillups' | 'button' | 'gps' | 'board' | 'route' | 'model' | 'typed' | 'assumed' | 'override';
/** A figure with where it came from. `est`: drawn with ≈. */
export interface Num { v: number; src: Src; est: boolean }
export interface At { ts: number; src: Src }

/** Time split of a phase or a gap piece; every field null without a track. */
export interface TimeSplit { movingS: number | null; stoppedS: number | null; idleS: number | null; offS: number | null; unknownS: number | null; unrecordedS: number | null }
/** Fuel of a trip or a gap piece (§4.4). */
export interface FuelShare {
  gal: number | null; usd: number | null;
  /** 0–1 of the gallons that come from closed fill-up intervals. */ measuredShare: number;
  method: 'model' | 'miles' | 'time' | 'estimate' | null;
  /** Gallons of the open stretch (final at the next full fill-up). */ pendingGal: number; pendingUsd: number;
  idleS: number | null; idleGal: number | null; idleUsd: number | null;
  intervalIds: string[];
}

export type PhaseKind = 'pickup' | 'loaded' | 'delivery';
export interface Phase { kind: PhaseKind; startTs: number; /** null: still running. */ endTs: number | null; time: TimeSplit }

export type TripStatus = 'booked' | 'at-pickup' | 'loaded' | 'at-delivery' | 'closed';
export interface TripMiles { loaded: Num | null; gps: number | null; /** 0–1 of the loaded phase the track accounts for. */ coverage: number | null }
export interface TripFuel extends FuelShare { mpg: number | null; fillupIds: string[]; parts: TraceParts | null }
export interface TripMoney {
  grossUsd: number | null; cutUsd: number | null; fuelUsd: number | null; tollsUsd: number;
  earnedUsd: number | null; truckUsd: number | null; fixedUsd: number | null; netUsd: number | null;
  settlementId: string | null;
  rates: { grossPerLoadedMile: number | null; earnedPerLoadedMile: number | null; netPerLoadedMile: number | null; netPerHour: number | null; netPerDrivingHour: number | null };
}
export interface TripTerrain { src: 'gps' | 'route'; climbM: number; descentM: number; maxElevM: number | null; minElevM: number | null; steepestPct: number | null; milesByGrade: number[] }
export interface TripWeatherSum { tempMinC: number | null; tempMaxC: number | null; tempMeanC: number | null; headMps: number | null; wetS: number; snowS: number }
export interface TripDriving { movingAvgMph: number | null; cruiseGpsMph: number | null; overTargetS: number; harsh: number; harshPer100Mi: number | null }
export interface QualityNote { level: 'info' | 'warn'; text: string; fix?: string }

export interface Trip {
  id: string; load: Load; order: number;
  weekKey: string | null; weekSrc: 'statement' | 'pickup-date' | 'delivery-date' | null;
  status: TripStatus;
  /** The four moments of §3.1. The trip runs from pickup.arrive to delivery.depart. */
  pickup: { arrive: At | null; depart: At | null }; delivery: { arrive: At | null; depart: At | null };
  startTs: number | null; endTs: number | null;
  phases: Phase[]; stops: Stop[];
  miles: TripMiles; weight: { cargoLb: Num; grossLb: Num };
  fuel: TripFuel; money: TripMoney;
  terrain: TripTerrain | null; weather: TripWeatherSum | null; driving: TripDriving | null;
  /** The gap that led to this trip, for the "Before this load" line; in no sum of the trip. */ before: { emptyMiles: Num | null; hours: number } | null;
  notes: QualityNote[];
}

/** Between two trips (§3.2). `toTripId` null: the open gap. */
export interface Gap { id: string; fromTripId: string; toTripId: string | null; startTs: number; /** null: still running. */ endTs: number | null; emptyMiles: Num | null; stops: Stop[]; pieces: GapPiece[] }
/** The part of a gap inside one week. */
export interface GapPiece { gapId: string; weekKey: string; startTs: number; endTs: number; emptyMiles: Num | null; time: TimeSplit; fuel: FuelShare }

export interface WeekHours { loadDrivingS: number; onSiteS: number; loadStoppedS: number; emptyDrivingS: number; betweenIdleS: number; betweenOffS: number; unrecordedS: number }
export interface WeekBetween { pieces: GapPiece[]; emptyMiles: number | null; hours: number; idleS: number | null; fuelGal: number | null; fuelUsd: number | null; truckUsd: number | null; fixedUsd: number | null; costUsd: number | null; perLoadedMile: number | null }
export interface Week {
  key: string; status: 'future' | 'current' | 'closed' | 'settled'; trips: Trip[]; between: WeekBetween;
  money: import('../money/ledger').WeekMoney;
  /** The week by the work (§4.7); null when a trip has no net (I8). */ work: { tripsUsd: number; betweenUsd: number; otherCostsUsd: number; tankUsd: number; netUsd: number } | null;
  miles: { loaded: number; empty: number | null; total: number | null; gps: number | null; dash: number | null; carrier: number | null };
  fuel: { boughtGal: number; boughtUsd: number; fillupIds: string[]; burnedGal: number | null; burnedUsd: number | null; mpg: Num | null; idleS: number | null; idleGal: number | null; idleUsd: number | null; tankDeltaUsd: number | null; /** The tank warnings of §4.4. */ notes: QualityNote[] };
  hours: WeekHours | null;
  rates: { netPerHour168: number | null; netPerDay: number | null; netPerMile: number | null; grossPerLoadedMile: number | null; costPerMile: number | null; emptyShare: number | null; hoursOnLoads: number | null };
  compare: { weeks: number; netPerHour168: number | null; netPerMile: number | null; grossPerLoadedMile: number | null } | null;
}
export interface WorkModel { trips: Trip[]; gaps: Gap[]; weeks: Week[]; undated: Load[];
  /** Every closed fill-up interval and what each trip and gap piece got of it (§4.4, I2; Part 4). */ intervals: import('./fuelAlloc').IntervalAlloc[];
  /** The trip under way, or null between loads. */ current: Trip | null; openGap: Gap | null; today: string }
```

## Appendix B — Config (`WORK` in `src/config.ts`)

```ts
export const WORK = {
  /** Hours in a week: the divisor of "per hour, 168 h". */
  hoursPerWeek: 168,
  /** The clock a week is cut on (the carrier's pay week; the bot's TIMEZONE). */
  weekZone: 'America/New_York',
  miles: { /** GPS counts for a span only above this share of its time. */ minCoverage: 0.9, /** GPS against the load's miles: say so above this. */ crossCheckWarnShare: 0.05 },
  /** The owner's estimate (180–200 gal): warnings only, no tank level. */
  tank: { approxGal: 190, maxGal: 200 },
  terrain: { /** The steepest grade is the mean over this length. */ steepWindowM: 800 },
  pipeline: { daysPerRun: 3, keepRawDays: 14, minIntervalMs: 5 * 60_000, /** Seconds per sample in the day facts. */ sampleS: 60, startDelayMs: 4_000, geocodePerRun: 12 },
  facts: { version: 1, maxBytes: 300_000 },
  storage: { editsKey: 'ep:work:edits:v1', enrichKey: 'ep:work:enrich:v1', placesKey: 'ep:work:places:v1', placesMax: 500 },
  ui: { /** Weeks a rate is compared with. */ compareWeeks: 4, tripsListMax: 300 },
} as const;
```
