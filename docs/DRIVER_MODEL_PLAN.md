# Your driving habits: arrival time first, plus speed and idling for fuel (plan)

Written 2026-12-18 at the owner's request. Reviewed and corrected the same day against the conversation and the code
(§15 lists what changed and why). **It replaces the "Driving history and fuel" feature (`src/history/`, 2026-12-16)
completely.**

**The philosophy.** It shows the owner's driving habits:
- how fast the truck is really driven on each kind of road;
- how long a load takes to deliver;
- whether deliveries are usually on time or late;
- and when late, whether it was **the driver's own habits** or **something that had to happen**: too little time
  given, the shipper held the truck, or the road was bad.

It's mostly an **arrival-time** model. Fuel and MPG keep the model they have today (elevation, weather, fill-ups,
weight, calibration). The habits add two things to it: the real cruising speed, and the hours the truck will be
stopped, and where (idling). It's for the owner's info and stats first: as accurate as the data allows, not strict.
The rest of the app uses it.

**Privacy.** This repository is public. Every number here, in the tests and in the fixtures is made up or is a
setting. Real loads, times, places and fuel stay in the bot and on the owner's devices. The owner's own words about
their habits aren't kept here: they're in the private repository (`../elevation-android/docs/DRIVER_MODEL_OWNER_NOTES.md`).
Don't copy them into this repository, its commit messages or `docs/DECISIONS.md`.

**How to use it.** One part per session, in order. At the start: read `CLAUDE.md`, §14 (status) and the part you are
about to do, plus the sections it names. At the end: `npm run check` passes, the e2e specs you touched pass
(`npm run e2e -- --trace off <spec>`), tick §14, add a line to `docs/PROGRESS.md`, log deviations in
`docs/DECISIONS.md`, commit `Driver Part N: <title>`, push, then STOP and report. All `CLAUDE.md` conventions apply.

The prompt to start each session: *"Read CLAUDE.md and docs/DRIVER_MODEL_PLAN.md. Do the next part that is not ticked
in §14, exactly as written, then stop and report."*

---

## 1. Requirements

| # | Requirement |
|---|---|
| R1 | Arrival time that reflects how the truck is really driven and stopped |
| R2 | How tight a load is = the hours it gives per 1,000 miles, on the owner's scale (§5) |
| R3 | Every load already in the system, past and booked, gets a small tightness label |
| R4 | The owner's own times for every distance (pace curves), from all recorded driving |
| R5 | Speed by kind of road (highway, urban, within 10 mi of a facility, other), moving average, door-to-door average |
| R6 | On time or late for every load, and why: own habits, or what had to happen |
| R7 | Stops by place: shipper and receiver, truck stops, quick stops by the road. Idling split the same way |
| R8 | The shipper and receiver are rough: early arrival and rest, early loading, gate lines, leaving late. Predict roughly, say it's rough |
| R9 | As many facts as the data supports, in plain English. The useful ones feed the predictions |
| R10 | The fuel/MPG model stays as it is. Habits are an extra input to it and to every other part of the app |
| R11 | Accurate as far as the data allows, but not strict: habits are used once learned, a report card shows how close they've been |
| R12 | It learns from all recorded history, from the first day. Nothing is assumed: an unlearned habit is shown as "not learned yet" |
| R13 | The app has no driving-hour rules. Rest and stop times come only from the recordings (§10) |
| R14 | Works on the iPad and in a plain browser, from data the app already has. No new permission, account or key |

## 2. Why the old feature is thrown away

The review of 2026-12-18 found:
- **It counted slowdowns twice.** The average speed, which already includes hills and traffic, became the simulator's
  set speed, and then the simulator slowed down for hills again.
- **Its idle numbers didn't measure the same thing.**
- **It almost never produced a score.**
- **Its route matching failed on straight east–west and north–south roads.**
- **It never looked at the delivery window.**

## 3. The idea in eight rules

1. **Arrival time first.** The human factor is in time, not fuel. Physics explains the time spent moving. Everything
   else is the driver: gate lines, loading, quick stops, truck stops, rests, how spare time is spent.
2. **The fuel model stays; habits are added on top.** Fuel keeps the elevation map, the weather, the fill-ups, the
   weight and the simulator with its calibration (`src/truck/`, `src/trip/calibrate.ts`). Habits supply the cruising
   speed and the stopped hours by place.
3. **Measure first, then predict.** Facts (§9) come from every recorded day, stop, fill-up and load. Predictions use
   the few that matter.
4. **Time comes from the recordings, not from the simulator.** The driver's own speed on each kind of road and
   grade already includes the truck, the hills and the traffic. Each mile is timed once, so nothing is counted
   twice.
5. **Two ways to predict arrival, blended** (§8): "your pace" (how long that distance took before) and "route
   build-up" (this route's roads and hills at the learned speeds, plus the learned stops).
6. **Learn from every finished load, scored right away**, by predicting each past load again from only the loads
   before it.
7. **Only what really happened.** No rules, no assumed clock. The only starting numbers are settings: the cruise
   speed and the tightness scale.
8. **Accurate, but not strict.** A habit is used as soon as it has 3 loads. The report card informs; it doesn't
   gate.

## 4. What the data really is

Everything is computed from data the app already keeps. A part must not need anything else.

| Data | What it holds | Limits that shape this plan |
|---|---|---|
| **Day facts** (`work/dayFacts.ts`) | 60-second samples (time, seconds moving, metres, mean speed, last position), stops of 3 min or more with engine state, driving segments with a mode, holes | Raw GPS points are kept for 14 days only, so **all history is read from the 60-second samples**. A very long day may have coarser samples (120 s and up): minute-level facts skip those days |
| **Holes** | Gaps in the recording, with how far the truck moved across each | A hole where the truck **stood** (logger paused while parked) is stopped time, not missing data. Only a hole the truck **moved** across (over 2 km) breaks a measurement |
| **Stops' engine state** | Seconds on / off / unknown, and where that came from | Only `label` and `sensor` are measurements. `heuristic` is a guess from the time of day, and `hours` (applied later in the model) spreads the dash hours evenly. Neither may be used to learn idle by place |
| **Enrichment** (`work/enrich.ts`) | Per trip and gap: elevation profile with grade, terrain, weather summary | Kept for the newest 400 records. Grade facts exist only for trips that have one |
| **Loads** | Appointments (`parseStopWhen`), miles, Picked up / Delivered taps, pins | A time **range** has a start and an end. A **single time** is an appointment. A **date with no time** has no start to aim for: its deadline is the end of that day |
| **Seen at the pins** (`work/atPin.ts`) | Arrived / left at the pickup and delivery pins, with every visit, and its early-arrival rule | Radius 200 m (pickup), 300 m (delivery), stays within 500 m |
| **Fill-ups** | Gallons, dash miles, dash engine hours per interval | The engine hours are the only exact idle total |
| **Planned route** | Geometry, distance, the router's duration, elevation profile | **No road class and no speed limits.** A planned mile can be placed (near a facility, in an urban area) and graded, nothing more |
| **Speed already measured** | `Trip.driving.movingAvgMph`, `cruiseGpsMph` (`work/driving.ts`, `trip/speedReport.ts`) | Reuse them. Speeds are GPS mph; the dash reads higher (`dashMphPerGpsMph`) and is shown the way the app already shows it |

## 5. How tight a load is

### 5.1 The scale

```
hours available = target − start
hours per 1,000 = hours available ÷ (miles ÷ 1,000)
```

| Hours per 1,000 mi | Band | Example |
|---|---|---|
| under 18 | **Not possible** | 1,000 mi in 16 h |
| 18 to 20 | **Very tight** | 1,000 mi in 19 h; 500 mi in 10 h |
| over 20, to 23 | **Tight** | 500 mi in 11 h |
| over 23, under 26 | **Normal** | 1,500 mi in 36 h |
| 26 to under 30 | **Relaxed** | 500 mi in 13 h |
| 30 and over | **Open** | 1,000 mi in 30 h |

- The scale is the owner's own (18 is the floor, 24 the middle, 30 open), kept as settings in `config.ts`
  (`DRIVER.bands`). **It is not moved by the data.** The data is shown next to it instead (§5.3), so the owner can
  retune it.
- Exactly 20 h per 1,000 mi is the border between very tight and tight; it counts as very tight.
- Spare time, shown beside the label, is `hours available − 18 × miles ÷ 1,000`.

### 5.2 Start, target and miles

- **Target:** the start of the delivery window. For a date with no time: the end of that day, and the label says
  "by end of day".
- **Start,** in this order:
  1. while driving: now;
  2. a finished or loaded trip: when the truck left the shipper (recorded);
  3. otherwise: the pickup appointment + the usual time at the shipper (§6.4) once that's learned. Before that, the
     pickup appointment alone, and the label says "before loading".
- **Miles:** from where the start is to the receiver. For a whole load: `load.miles.loaded`, else the routed miles
  between the pins.
- A load with no readable delivery date, or no miles, has no label. It shows nothing, not a guess.

### 5.3 The label on every load

Every load in the system gets one, past, current and booked, with or without a recording.

- **One small word in the band's color**, with small text beside it: "36 h for 1,500 mi · 9 h spare".
- A past load in the *Not possible* band that was delivered on time is labeled **Heroic**.
- Where it shows:
  - the Trips list, on every row;
  - the Trip screen: "Given 38 h for 1,500 mi. You left with 36 h, 9 h spare.";
  - the Load screen, for booked loads;
  - Weeks: a count per week ("2 tight, 1 normal").
- **Given vs had** is kept as a fact: the time the broker gave (pickup appointment to target) against the time left
  when the truck pulled out.
- **The scale against reality** (facts): the spread of bands over all loads and by month; the on-time rate in each
  band; the fastest and usual recorded times for 1,000 mi (§6.6) beside the scale's 18 and 24.
- It's cheap arithmetic, computed with the work model, not in the worker.

## 6. What is measured

All numbers live in `src/config.ts` under `DRIVER`.

### 6.1 Weighting

- Every recorded load and day counts, from the first. Newer data counts a bit more: `w = 2^(−age_days / 180)`.
- The typical value is the **weighted median**. The plain average is shown beside it where the owner asked for
  averages (pace).
- "From N loads" on screen is the real count of loads. The effective count `n = (Σw)² / Σw²` is used only inside
  formulas.
- A habit needs **at least 3 loads**. Until then it's "not learned yet (1 of 3)" and is left out of predictions.
- The cruising speed is the one habit with a starting value, the Settings cruise speed:
  `(n·measured + 3·setting) / (n + 3)`.

### 6.2 Which loads count (`src/driver/eligible.ts`)

- The shipper departure and receiver arrival are real times (Trip Logger at the pin, button, hand correction).
- The recording covers at least 70% of the loaded phase.
- The trip isn't flagged as overlapping or held open.
- It ended after the "Learn from" date (default: the first recorded day).
- A gap doesn't throw out a trip. Each fact uses the parts it can, and a fact that needs the whole trip skips it.
  Every skip keeps its reason for the Settings page.

### 6.3 Where each stop happens (`src/driver/places.ts`)

Checked in this order:

| Place | How it's recognized |
|---|---|
| **Shipper / receiver** | A visit at the load's pickup or delivery pin (`visitsNear`, `work/atPin.ts`) |
| **Fuel stop** | A stop with a linked fill-up (`Stop.fillupId`) |
| **Long rest** | A stop of 6 h or more anywhere else |
| **Quick stop by the road** | §6.3a |
| **Traffic** | A stop under 10 min in the middle of driving that isn't a quick stop. It counts as driving time, not as a stop |
| **Truck stop** | Every other stop. Named when it's within 300 m of a known truck stop: the Pilot / Flying J list (`public/stops/`, All the Places, CC0), plus Love's and TA / Petro added from the same source |

### 6.3a Quick stops by the road

The stop finder ignores stops under 3 minutes, and raw points are gone after 14 days, so quick stops are read from
the 60-second samples:

- **A halt:** consecutive samples whose standing seconds (`dt − mv`) add up to 45 seconds or more, and to 20 minutes
  at most. Existing stops of 3 to 20 minutes are tested the same way.
- **It's a quick stop by the road when the truck came straight off highway speed and went straight back:** one of
  the two samples before the halt and one of the two after it have a mean speed of 45 mph or more. A truck can't
  leave the highway, park at a truck stop and be back at speed inside two minutes each way.
- Not at a pin, and not within 300 m of a known truck stop.
- Days with samples coarser than 60 s are skipped for this fact.
- Limits, stated on the facts page: a pull-through rest area counts as a quick stop, and a dead stop on a closed
  highway looks the same as one.

Facts: quick stops per driving hour, their usual length, the hours of the day they happen.

### 6.4 At the shipper and the receiver (`src/driver/facility.ts`)

Built on the visits `work/atPin.ts` already finds, the Picked up tap, and the appointment:

```
arrived       = start of the first visit at the pin
left          = end of the final visit (or a hand correction)
gate crawl    = the unbroken slow time (samples under 10 mph, within 2 km) just before `arrived`
service time  = left − later of (arrived, appointment)
early by      = appointment − arrived                    (positive: got there early)
after pickup  = left − Picked up                         (when the button was pressed)
```

- **Service time is the core number.** Resting at the shipper before the appointment isn't in it, so a 5-hour early
  arrival doesn't look like 5 hours of loading. It can be negative: loaded and gone before the appointment.
- **The gate crawl only sees the part of a line that's outside the facility.** A line inside the pin's radius is
  part of the service time. The screen says so.
- Each number is kept overall and **per facility** (same pin). With 2 or more visits, a facility's own value is
  used, pulled toward the overall value: `(n·own + 3·overall) / (n + 3)`.
- **Predicting when the truck leaves the shipper:**
  - not there yet: `later of (expected arrival, appointment) + usual service time`;
  - once Picked up is tapped: `Picked up + usual after pickup`.
- The receiver has the same numbers: used for idle fuel and the "free at" time.
- Always shown as rough: "about 2 h, often 1 to 4 h" (the middle 80% of visits).

### 6.5 Speed by kind of road (`src/driver/{context,speed}.ts`)

**Every recorded moving minute gets one context**, checked in this order:

| Context | How it's recognized |
|---|---|
| **Around the facility** | Within 10 mi (16 km, straight line) of the pickup or delivery pin of the load being driven. Between loads: the receiver just left and the next shipper |
| **Urban** | Inside a US urban area of 50,000 people or more: Census 2020 Urban Areas (public domain), simplified and bundled as `public/places/urban-areas.json` by a script in `scripts/`. Target size about 400 KB; if it can't be met, use bounding boxes and log it in DECISIONS |
| **Open road** | Everything else |

A planned route can be split the same way, because all three are decided by position alone. The facts page also
splits the open road into **highway** (Trip Logger mode `cruise` or `highway-slow`) and **other roads** (the rest).
That split is for display: a planned route has no road class, so predictions use open road as one.

**Speeds**, per load and overall (§6.1):

| Speed | Formula |
|---|---|
| **Moving average** | recorded miles ÷ moving time. Overall and per context. Reuses `Trip.driving.movingAvgMph` |
| **Cruising speed** | the median speed of `cruise`-mode minutes on flat road (grade within ±2%). Reuses the way `cruiseGpsMph` is measured |
| **By grade, on the open road** | miles ÷ moving time in each grade bucket: below −4%, −4 to −2, flat (−2 to 2), 2 to 4, 4 to 6, over 6. Heavy and light loads kept apart (gross over / under 60,000 lb) when both have 3 loads |
| **Door to door** | recorded loaded miles ÷ (arrived at receiver − left shipper). Every stop on the way included |
| **Whole load** | the same miles ÷ (left receiver − arrived at shipper). Both facilities included |

- **Grade** comes from the trip's saved elevation profile (`EnrichRecord.profile`), averaged over 1.5 km, which is
  what one 60-second sample covers at highway speed. No new elevation downloads. Trips without a profile give speeds
  by context but not by grade.
- **Time lost** per context: its moving time minus what its miles would take at the cruising speed. "Urban areas
  cost about 25 min per load."
- **Slowdown on flat road** (a fact): flat open-road average ÷ cruising speed. "Traffic and slow stretches cost 6% on
  flat road."
- **Night and day:** from a solar-position formula (`src/util/sun.ts`, pure). **By state:** from simplified state
  outlines (Census cartographic boundaries, public domain, bundled as `public/places/states.json`). Both are facts.
  They join the predictions only if the report card shows they help.

### 6.6 Pace curves: how long each distance takes (`src/driver/pace.ts`)

For each distance **D** in 100, 250, 500, 750, 1,000, 1,500, 2,000 and 3,000 miles:
- A window starts each time the truck leaves a stop of 10 minutes or more, and ends when D miles are driven.
- Its length is the **elapsed hours**, stops and standing holes included.
- A window that crosses a hole the truck moved across (over 2 km unrecorded) is skipped.
- One trip leg, or one between-loads stretch, adds a total weight of `w` (§6.1) per D however many windows it has.
- Each window is tagged: on a load (with the load's band at that moment), or between loads.

Per D this gives:

| Curve | What it is | Used for |
|---|---|---|
| **Usual** | median and average of the loaded windows | facts |
| **Pushing** | median of the windows on very tight and tight loads. Until 3 such trips exist: the 25th percentile of all loaded windows, marked "estimated" | the earliest arrival (§8) |
| **Fastest** | the shortest window, and the 10th percentile | facts, beside the scale's 18 h |

Between distances, values are interpolated in D. Beyond the longest D with data, they continue at that D's hours per
1,000 mi. "1,000 miles usually takes 23 h. The fastest was 18 h 40 min. 500 miles usually takes 10 h."

### 6.7 Stops and long rests on the road (`src/driver/{stops,rests}.ts`)

- **Quick stops:** per driving hour, and their length (§6.3a).
- **Truck-stop and fuel-stop time when pushing:** minutes per driving hour on very tight and tight loads.
- **Long rests,** from every loaded leg and between-loads stretch:
  - **driving before a long rest:** the driving hours since the previous stop of 6 h or more, anywhere, when the
    recording between the two is whole;
  - **length:** from very tight and tight loads when there are 3; otherwise from all loads, marked "includes relaxed
    loads";
  - **start hour** (a fact): the circular median of the local hour they begin.
- In route build-up, a long rest is added each time the predicted driving since the last one reaches the usual
  stretch. If the usual start hour is within 2 hours of that moment, the rest is moved to it.
- With fewer than 3 long rests on record, none are added. Route build-up then isn't used for a drive longer than
  the longest rest-free drive on record, and "your pace" stands alone (§8.2).

### 6.8 Idling by place and weather (`src/driver/idle.ts`)

- **Measured share:** for each place (§6.3), `engine-on seconds ÷ seconds with a measured engine state`, using only
  stops whose source is `label` or `sensor`, read from the day facts.
- **Weather:** cold (under 40°F), mild, hot (over 80°F), from the mean temperature of the trip or gap the stop is in
  (`EnrichRecord.weather`). Stops without one go in "any weather".
- A share needs 2 hours of measured stops. Otherwise it borrows: the same place in any weather, then all places.
- **Quick stops** have no engine record. They count as engine on. At about 4 minutes each, the fuel is a few
  hundredths of a gallon.
- **Check against the dash:** one factor `c`, clamped to 0.7–1.3, scales the shares so that predicted idle hours
  match the idle hours from the dash engine hours over the fill-up intervals (`FillupInterval.engineTime`).
- **Gallons** = idle hours × the truck's idle gal/h (the calibration's). The share says how often the engine runs,
  the truck rate says how much it burns.

## 7. On time, late, and why (`src/driver/onTime.ts`)

For every finished load with a recorded receiver arrival and a readable delivery time.

### 7.1 The result

| Delivery says | Target (the aim) | Deadline |
|---|---|---|
| A range, 8:00–14:00 | 8:00 | 14:00 |
| One time, 8:00 | 8:00 | 8:15 (15 min grace) |
| A date only | none | the end of that day |

- **Early:** before the target. **On time:** by the deadline. **Late:** after it.
- Two numbers are kept: minutes after the target, and minutes after the deadline. "Late" and every late-minutes
  total use the deadline.
- The pickup gets the same result against the pickup appointment.

### 7.2 Why: parts that add up exactly

```
pushing time   = usual moving time for the route driven (§8.2 B, at today's learned speeds)
               + the stops a pushed load needs for that much driving (§6.7)
expected leave = later of (pickup appointment, arrived at shipper) + usual service time (§6.4)
spare          = target − (pickup appointment + usual service time) − pushing time

after target =   got to the shipper late    max(0, arrived at shipper − pickup appointment)
               + the shipper held you       left shipper − expected leave
               + slower driving             moving time − usual moving time for the route
               + stops on the way           stopped time on the road − the stops a pushed load needs
               − spare
```

The four parts minus the spare equal `arrival − target` exactly, because the pushing time is defined as the same two
pieces the road parts are measured against. A negative part is time made up.

| Cause | Shown when |
|---|---|
| **Not enough time given** | The spare is negative: an on-time pickup at the usual pushing pace still couldn't make it |
| **Got to the shipper late** | Arrived after the pickup appointment |
| **The shipper held you** | Left later than usual after being there on time |
| **Road conditions** | Moved slower than usual. Named "rain" or "snow" when the trip's weather summary shows it, otherwise "traffic or slow roads" |
| **Your stops** | Stopped longer on the way than a pushed load needs. This one is the habit |

- **Verdict** of a late load: the biggest positive cause. Every part of 10 minutes or more is listed: "Late 1 h 20
  min. The shipper held you 2 h (left 3 h after the appointment; usually 1 h). You made up 40 min on the road."
- **Unknown, not guessed.** With no pickup time, the shipper parts are "unknown" and the spare is counted from when
  the truck really left. With a date-only delivery, the parts are measured to the deadline.
- These results use today's learned values. Predictions and the report card use only what was known at the time
  (§11).

### 7.3 Across all loads

- On-time rate overall, per band and per month.
- **"When the pickup went on time, the delivery was on time on 92% of loads. When the shipper held the truck:
  60%."** A pickup "went on time" when the truck left within 30 minutes of the expected leave.
- Late minutes by cause: "45% shipper, 30% not enough time given, 15% your stops, 10% road."
- Loads late because of the driver's own stops: "3 of 120."
- How early the truck usually arrives, per band.

## 8. Predictions

### 8.1 The timeline

```
① at the shipper   arrive (predicted the same way, toward the pickup appointment) → service → leave      (§6.4)
② on the road      leave → driving, quick stops, truck stops, long rests → arrive at the receiver
③ at the receiver  arrive → service → leave                                                              (§6.4)
```

### 8.2 The earliest arrival, two ways

**A. "Your pace":** the pushing curve (§6.6) for the miles left. It knows nothing about this route, but it holds
every real delay there has been.

**B. "Route build-up":**

```
moving time = around-facility miles ÷ the around-facility speed
            + urban miles ÷ the urban speed
            + open-road miles in each grade bucket ÷ the open-road speed for that grade (heavy or light)
+ quick stops         driving hours × stops per hour × usual length
+ truck stops         driving hours × pushing minutes per hour
+ long rests          §6.7
```

- The planned route's grades are averaged over the same 1.5 km as the recordings (§6.5).
- Every mile is timed once, with a speed measured on that kind of mile. The simulator isn't used for time.
- For a past load (report card), the route is the path that was driven.

**The blend.** Equal weights until 3 loads in that band have been scored. After that, each is weighted by
`1 ÷ (its median error)²`. If only one is available, it's used alone.

**The lean.** If the blend has run early or late on past loads in the same band, the prediction is shifted by
`n ÷ (n + 5) × the median of those errors`, with `n` the number of scored loads, and never by more than 10% of the
road time.

### 8.3 Arrival

```
very tight, tight, not possible:   arrival = earliest
normal, relaxed, open:             arrival = the later of (earliest, target − the usual early margin for that band)
```

- The **early margin** is `target − arrival` on past loads of that band (negative: late). A band with fewer than 3
  loads borrows from the two looser bands, then the tighter one.
- With no margin learned at all, the screen shows both times instead of one: "Earliest 2:45 PM. The window opens
  Thursday 8:00 AM."
- The band is recomputed while driving (§5.2), so a relaxed load turns tight when the spare time is used up.
- **Range:** the middle 80% of the report card's errors for that band, from 5 scored loads on. Before that: "range
  after 5 loads like this".

### 8.4 What the habits add to fuel

```
moving fuel = the simulator as today, with the cruise speed set to the measured cruising speed (§6.5)
idle fuel   = Σ over places of predicted stopped hours × idle share for the place and forecast weather × idle gal/h
```

Predicted stopped hours:
- shipper and receiver: early wait + service time (§6.4);
- on the road: quick stops, truck stops, long rests (§8.2 B);
- **the waiting on a loose load:** `arrival − earliest`, split between truck stops and the receiver the way past
  loads of that band split it. On an open load in cold or hot weather, this is the largest idle item.

This idle replaces the generic idle per mile for a load. It is never added to it.

### 8.5 "What we said"

When the truck leaves the shipper, the prediction is saved with the trip in IndexedDB `ep-driver`: arrival, range,
band, method, fuel. The Trip screen shows it against what happened. It's a record for the owner, never a gate. For
loads from before this feature, the arrival is worked out afterwards (§11) and marked that way; there's no fuel
figure.

## 9. Your driving facts

Measured by `src/driver/facts/` in the worker, cached per day and load in `ep-driver`, recomputed only for what
changed. Each fact: a plain sentence, a number, "from N loads", and a small chart where it helps. **P** = feeds a
prediction.

| Group | Facts |
|---|---|
| **Tightness** | Spread of bands over all loads and by month. Median hours per 1,000 mi given. Given vs had. On-time rate per band. The scale beside the real fastest and usual 1,000 mi |
| **Pace** | P: hours for 100 to 3,000 mi: usual (median and average), pushing, fastest. Most miles in any 24 h. Miles per day on loads and between loads |
| **Speed** | P: moving average per context. P: open-road speed by grade, heavy vs light. P: cruising speed. Highway vs other roads. Door-to-door and whole-load average. Time lost per context. Slowdown on flat road. By state. Day vs night. In rain and snow. Share of time over the Settings cruise speed |
| **When you drive** | Driving hours by hour of day and weekday. Share at night. Usual first and last drive of a day. Longest drive without a stop over 10 min |
| **Stops** | P: quick stops per hour and length. P: truck-stop minutes per driving hour when pushing. Fuel stop length. Truck stops of 30–120 min per day, relaxed vs tight loads. P: long rests: driving before, length; start hour |
| **Shipper / receiver** | P: service time, after pickup. Gate crawl, early by. Overall and per facility. How often loading started before the appointment |
| **On time** | §7.3 |
| **Spare time** | P: early margin per band. P: where the waiting happens: truck stops vs the receiver |
| **Between loads** | Hours between loads, empty miles, the longest truck-stop stays, share of time idling |
| **Idle** | P: share by place and weather. Idle hours and gallons per day and week. Agreement with the dash (`c`) |
| **Fuel** | MPG by speed, weight, temperature and terrain, from fill-up intervals (a bar needs 4 intervals). Gallons per 1,000 mi on loads vs empty. Fuel to idling vs driving |
| **Driving style** | Harsh braking and acceleration per 100 mi (`harsh.ts`). Steadiness of speed on flat road |

## 10. The rest-break option is removed (R13)

The app doesn't model driving-hour rules. Removed in Part 0:
- `withRests`, the `rests` input and their uses in `src/weather/routePlan.ts`;
- the "Count rest breaks" checkbox: `src/today/routeWeatherView.ts`, `src/today/weatherScreen.ts`, its styles in
  `src/styles/today.css`;
- the break-due note and `restNote` in `src/today/weather.ts`;
- `restsOn` in `src/weather/sharedRouteWeather.ts` and every caller (`fuel/routeWeatherFeed.ts`,
  `fuel/alternatives.ts`, `loads/fuelService.ts`, `loads/loadWeather.ts`);
- `breakAfterS`, `breakS`, `restAfterS`, `restS`, `restsKey` and their comments in `config.ts`; the localStorage key
  `ep:wx-route-rests`;
- the tests that cover them (`tests/unit/weather/routeWeather.test.ts`, `tests/unit/today/*.dom.test.ts`,
  `tests/unit/loads/loadWeather.test.ts`, `tests/e2e/today.spec.ts`): rewritten to plain driving pace, not deleted
  to get green.

Until Part 8 the route weather times use plain driving pace. After it they use the timeline of §8.1.

## 11. The report card

`backtest.ts` walks the eligible loads in date order. For load *k*, every habit, curve and band is rebuilt from data
**before load k left the shipper**, and load *k* is predicted from that. It's cheap: the windows, rows and speeds are
cached per load and only the medians are redone.

- **Arrival.** Scored: driving time only (miles ÷ cruising speed, what a plain estimate gives), A, B, and the blend
  with its lean. Score: the median of the absolute error, and the early/late lean, per band and overall.
- **Idle.** Per fill-up interval: the idle hours predicted from the recorded stops and the shares known before that
  interval, against the idle hours from the dash. This checks exactly what the habits add to fuel, with exact truth
  and no simulator run.
- **Fuel overall** keeps the accuracy report the truck calibration already has. Going forward, "what we said"
  (§8.5) is shown against each trip's measured fuel.
- **Not a gate.** Habits are used once learned. An arrival method is set aside only when, over 5 or more scored
  loads, its error is more than 25% higher than driving time only. It comes back when that stops being true.

## 12. Screens

| Where | What shows |
|---|---|
| **Trips list** | The band word (§5.3) and "On time", "Early" or "Late 1 h 20" on every trip |
| **Trip screen** | Band and given-vs-had line. On time or late, and why (§7.2). Speeds of the load: moving, door to door, per context. Gate crawl and service time at both ends. "What we said" against what happened |
| **Load screen, booked loads** | The band. The timeline ①②③ with rough times. The arrival with its range and one line of why: "Tight: driving through, quick stops only." or "Relaxed: you usually get there about 3 h before it opens." Fuel and MPG, with idle by place |
| **Fuel now / Live** | The same from where the truck is now. Recomputed on a stop or reroute, at most once a minute |
| **Today → Weather** | Weather times along the route from the timeline |
| **Weeks** | Bands per week; on-time count per week |
| **Alternatives** | Each route's fuel and arrival with the habits |
| **Your driving facts** (new page) | Every group of §9. Unlearned facts are listed with "needs N more loads" |
| **Settings → Your driving habits** (replaces "Driving history and fuel") | On/off: off means predictions go back to the plain estimate; labels, on-time results and facts stay. "Learn from" date. The tightness scale (editable). The report card in plain words: "Arrival on tight loads: off by 35 min on average." Loads that didn't count, with the reason. Link to the facts page |

Plain English everywhere. No "WAPE", "bias", "percentile", "backtest" or "model" on screen. Use "off by", "runs
early / late", "usually", "fastest", "rough".

## 13. Parts

### Part 0 — Remove the old feature and the rest-break option
- Delete `src/history/`, `tests/unit/history/`, `tests/e2e/history.spec.ts`, `docs/DRIVING_HISTORY_HANDOFF.md`, and
  the history test in `tests/e2e/trips.spec.ts`.
- **Keep, but move out first:**
  - `hills.ts` → `src/truck/simulation/hills.ts`;
  - `destinationTime` (`arrival.ts`) → `src/loads/time.ts`;
  - `importLocal.ts`, `dayProcessor.ts`, `dayWorker.ts` → `src/work/`;
  - the generic part of `budget.ts` → `src/fuel/idlePlan.ts`;
  - `forecastId` (`identity.ts`) → `src/fuel/forecastId.ts`, without the behavior fields.
- Unwire every caller: `main.ts`, `settings-page/page.ts`, `weeks-page/{page,tripsList,tripScreen}.ts`,
  `fuel/{fuelNow,alternatives,routeFuelSource}.ts`, `loads/fuelService.ts`, `truck/ui/forecast.ts`,
  `truck/worker/handler.ts`, `truck/simulation/types.ts`, `work/appPipeline.ts`. Each uses the plain estimate.
- Remove `HISTORY` from `config.ts`, the Trips page's history filters and repeat-facility list, and the second-speed
  run in `fuelService.ts`.
- Remove everything in §10.
- On startup, once: delete IndexedDB `ep-history-index` and `ep-departure-forecasts`, and the localStorage keys
  `history:*` and `ep:wx-route-rests`. Recorded days, fill-ups, loads and the truck calibration aren't touched.
- Gate: `npm run check` and the whole e2e suite pass. A search of `src` and `tests` for `history/`, `withRests`,
  `restsOn` and `rest break` finds nothing.

### Part 1 — Tightness labels on every load
`src/driver/{types,bands,loadBand}.ts` (§5). Pure; needs nothing else from this plan.
- The label on the Trips list, Trip screen, Load screen and Weeks.
- Tests: every example in §5.1; exactly 20 h per 1,000 is very tight; a range, a single time and a date-only
  delivery; "before loading"; no label without a date or miles; Heroic.
- e2e: the label on a made-up trip row and its trip screen.

### Part 2 — Rows and places
`src/driver/{eligible,places,halts,facility,rows}.ts`, `src/util/sun.ts` (§4, §6.2–§6.4).
- One row per eligible trip and one per between-loads stretch: every stop placed, quick stops, facility moments,
  day/night seconds.
- Add Love's and TA / Petro to `public/stops/`.
- Part 1's "usual time at the shipper" refinement is switched on here.
- Tests: a quick stop found in 60-second samples, a fuel-stop exit not called one; a coarse-sample day skipped; a
  standing hole kept and a moving hole breaking; a 5-hour early arrival not counted as service; loading before the
  appointment; a gate crawl; per-facility pull; sunrise and sunset at a few places and dates.

### Part 3 — Speed by kind of road
`src/driver/{context,speed}.ts` (§6.5).
- Bundle `public/places/urban-areas.json` and `public/places/states.json` (scripts in `scripts/`).
- Tests: each context on made-up tracks; the same split on a planned route; grade buckets from a saved profile at
  1.5 km; a trip without a profile; heavy vs light; door-to-door and whole-load averages.

### Part 4 — Pace, stops, long rests, idle
`src/driver/{pace,stops,rests,idle}.ts` (§6.6–§6.8).
- Tests: a 2,300-mile trip yields the right 1,000-mile windows and a total weight of `w`; the pushing curve and its
  fallback; interpolation and extension; no long rest with fewer than 3; idle shares ignore `heuristic` and `hours`
  stops; borrowing; `c` stays in 0.7–1.3.

### Part 5 — On time, late, and why
`src/driver/onTime.ts` (§7). Shows on the Trips list and Trip screen.
- Tests: the parts equal `arrival − target` to the second on made-up loads; each cause wins on a load built for it;
  a range, a single time and a date-only delivery; unknown parts; the "pickup went on time" split.
- e2e: a made-up late load shows its verdict.

### Part 6 — The facts page
`src/driver/facts/` and the page (§9).
- Tests for each fact's arithmetic, and that a fact under its minimum says "not learned yet".
- e2e: every group renders from made-up data.

### Part 7 — Predictions and the report card
`src/driver/{arrival,fuelPlan,backtest,said,runtime}.ts` (§8, §11).
- Tests: no load ever sees later data; a very tight load is "driving through", an open one lands at target − margin;
  both times shown with no margin; build-up refused for a long drive with no rests learned; the blend weights; the
  lean and its cap; the waiting hours of a loose load reach idle fuel; idle replaces the generic idle; a method set
  aside and brought back.

### Part 8 — Screens
Wire §12 into Fuel now, Live, load planning, Alternatives, Weeks and the Today weather times.
- e2e with mocked network and made-up loads. Phone and iPad screenshots, synthetic data only.

### Part 9 — Settings
The panel of §12, with the editable scale.
- e2e: survives reload, stays per account, "off" keeps labels and facts.

### Later (only if the owner asks after using it)
- A per-load "Taking my time / Straight through" switch that overrides the band.
- How long fuel stops take by place and hour.
- Winter vs summer pace and idle, once a full year is recorded.

## 14. Status

| Part | Title | Done |
|---|---|---|
| 0 | Remove the old feature and the rest-break option | [ ] |
| 1 | Tightness labels on every load | [ ] |
| 2 | Rows and places | [ ] |
| 3 | Speed by kind of road | [ ] |
| 4 | Pace, stops, long rests, idle | [ ] |
| 5 | On time, late, and why | [ ] |
| 6 | The facts page | [ ] |
| 7 | Predictions and the report card | [ ] |
| 8 | Screens | [ ] |
| 9 | Settings | [ ] |

## 15. What the review of 2026-12-18 changed, and why

| # | Before | Now | Why |
|---|---|---|---|
| 1 | The tightness bands were measured from a "fastest time" learned from the data | The bands are the owner's fixed scale; the data is shown beside it | Almost every recorded 1,000 miles contains a long rest, so the learned fastest would drift well above 18 h and relabel a 24-hour load from normal to tight or not possible |
| 2 | Booked loads were labeled from pickup appointment to delivery | The usual time at the shipper comes off first | Otherwise a short load looks one or two bands looser before pickup than after |
| 3 | A date-only delivery was aimed at midnight | Its deadline is the end of that day | `stopInstant(…, 'start')` gives 00:00 for a date with no time |
| 4 | The lateness parts were said to add up | They now do, exactly | The old "needed time" came from the pace curve while the road parts were measured against other numbers; the sum was off by the difference |
| 5 | A load inside its window was "on time" with late minutes | Target and deadline are separate | Late minutes counted every on-time load that arrived after the window opened |
| 6 | Time on site included resting before the appointment | Service time starts at the later of arrival and appointment | A 5-hour early arrival read as 5 hours of loading, and then inflated the forecast for a late arrival |
| 7 | The gate line ran from first coming within 1.5 km | Only the unbroken crawl just before arriving | Parking nearby overnight, or passing on the highway, counted as hours of line |
| 8 | Quick stops needed 45-second speed data and a 60 m straight-line test | Read from 60-second samples; "straight off highway speed and straight back" | Raw points are kept 14 days. The straight-line test fails on any curve: over a one-minute chord the road bows hundreds of metres |
| 9 | Moving time = the simulator × a slowdown factor from "the driven-trace simulation" | Moving time from the recorded speed on each kind of road and grade | That simulation replays recorded speeds; it can't say how long a free drive would take. Recorded speeds already hold hills and traffic, once |
| 10 | Planned routes were split into highway and other roads | Around facility, urban, open road | Routes carry no road class, so the old split couldn't be made for a planned route |
| 11 | Urban = every Census urban area | Areas of 50,000 or more | The full list includes towns of 5,000, which would turn long rural interstates urban |
| 12 | Speed per state with no way to tell the state | A bundled state outline file | Nothing in the app maps a point to a state |
| 13 | Pace windows were dropped at any 30-minute recording gap | Only at a gap the truck moved across | The logger pauses while parked; that rule would drop most long windows |
| 14 | Tight loads used a "fast curve" that could mean the 10th percentile | A pushing curve: the median on tight loads | Predicting with the fastest tenth would be early nine times in ten |
| 15 | The early margin applied to every band | Only normal, relaxed, open | On tight loads it stacked a second correction on the pace |
| 16 | Long rests were learned from tight loads only and placed at the usual hour or the usual stretch, whichever came first | Stretch from all loads; the hour only nudges; build-up refused for long drives until rests are learned | Too little data, a rest placed an hour after leaving the shipper, and a 1,500-mile build-up with no sleep in it |
| 17 | Idle shares used every stop's engine state | Only `label` and `sensor` | `heuristic` is a guess by time of day; `hours` spreads the dash total evenly, which erases the place differences being learned |
| 18 | Idle used "the weather recorded on the trip" per stop | The trip's or gap's mean temperature | Per-stop weather isn't kept in the day facts |
| 19 | Waiting on a loose load had no idle | It's counted, by where the waiting happens | It's the largest idle item on an open load |
| 20 | Fuel was scored by simulating every past fill-up interval at a habit speed, with a leave-one-out calibration | Idle hours against the dash; fuel shown against "what we said" from now on | The leave-one-out figure in `calibrate.ts` is a gallons prediction, not a truck profile to simulate with; and the full re-simulation is heavy for a few percent |
| 21 | No correction when predictions lean early or late | A capped lean correction per band | The owner asked whether it calibrates itself from past loads |
| 22 | The rest-break removal list missed four files | Complete, with a search gate | `weatherScreen.ts`, `today.css`, `today.spec.ts`, `weatherScreen.dom.test.ts` |
| 23 | `forecastId` and the history test in `trips.spec.ts` weren't mentioned in Part 0 | Listed | Both would break the build |
| 24 | The owner's own statements were quoted here | Moved to the private repository | This repository is public |
| 25 | Labels came after the learning rows | Labels are Part 1 | They need only appointments and miles, and they're the first thing the owner asked to see |
