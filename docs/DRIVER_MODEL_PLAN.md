# Your driving habits: arrival time first, plus speed and idling for fuel (plan)

Written 2026-12-18 at the owner's request; revised four times the same day to the owner's answers (§1.1). **It
replaces the "Driving history and fuel" feature (`src/history/`, 2026-12-16) completely and removes every
hours-of-service rule from the app.**

**The philosophy.** It shows the owner's driving habits:
- how fast the owner really drives on each kind of road;
- how long the owner takes to deliver a load;
- whether the owner is usually on time or late;
- and when late, whether it's **the owner's habits** or **something that had to happen**: the broker gave too little
  time, the shipper held the truck, or the road was bad.

It's mostly an **arrival-time** model. Fuel and MPG keep the model they have today (elevation, weather, fill-ups,
weight, calibration). The habits only add two things to it: the speed the owner really drives, and the hours the truck will be
stopped, and where (idling). It's for the owner's info and stats first, as accurate as the data allows but not
strict, and the rest of the app uses it.

This repository is public. Every number in this file, the tests and the fixtures is made up or is a rule of thumb the
owner gave. Real loads, times, places and fuel stay in the bot and on the owner's devices.

**How to use it.** One part per session, in order. At the start: read `CLAUDE.md`, §11 (status) and the part you are
about to do, plus the sections it names. At the end: `npm run check` passes, the e2e specs you touched pass
(`npm run e2e -- --trace off <spec>`), tick §11, add a line to `docs/PROGRESS.md`, log deviations in
`docs/DECISIONS.md`, commit `Driver Part N: <title>`, push, then STOP and report. All `CLAUDE.md` conventions apply.

The prompt to start each session: *"Read CLAUDE.md and docs/DRIVER_MODEL_PLAN.md. Do the next part that is not ticked
in §11, exactly as written, then stop and report."*

---

## 1. What the owner asked for

> Learn my driving habits and fuel usage and make a better model for MPG and fuel, and arrival time based on how I
> drive. Human factors are always at play: if the delivery window is not tight, I take more time — I stop, take a
> shower, do laundry, rest. If it is tight, there is much less room: I might never stop.

### 1.1 The owner's answers (2026-12-18)

**Measuring speed, stops and idle**
- Measure flat-road speed, the slowdown factor, short stops on tight loads, and idling.
- Split idling by where it happens: truck stops, facilities (shipper and receiver), and on the road.
- A stop on the side of the highway is usually a restroom break of a couple of minutes. Learn that habit.
- Laundry is usually between loads, sometimes during one. That's hard to predict, but learn it anyway.

**Data and rules**
- Use all the data that's already there, from the very beginning.
- **No hours of service anywhere in the app.** Remove any that exists. Don't assume anything about the clock, solo or
  team driving. This is an experimental app for the owner's own use.
- Aim for the **start** of the delivery window.

**How tight a window is**
- 1,000 miles of non-stop driving takes about 15 h. With a fuel stop, about **18 h is the borderline minimum**.
- Anything that isn't ideal makes it late: a jam at the fuel island, trucks left at the pumps while drivers shower,
  a parking lot that takes 15 minutes to clear.
- Less than the minimum is impossible. If it ever happened, it was heroic.
- **About 2 h of spare time per 1,000 miles on top of that minimum is borderline very tight.** For example, 500 mi
  with 1 h spare is very tight.
- About 24 h per 1,000 mi is normal. 1,200 mi in 24 h is tight. 30 h per 1,000 mi is open.

**Learn the owner's own times**
- Learn how long the owner usually takes to drive 1,000 miles, using trips longer than that: every 1,000-mile
  stretch and how long it took. The same for 500 miles, and other distances.
- Learn night driving vs day driving, and anything else that can be derived from GPS, speed, locations and loads.
  "Go raw": extract as much as possible, be creative.

**What this is for, and how strict to be (third answer)**
- "Your driving habits" is mainly for the owner: info, stats, lore, for the geek in the owner. It should be as accurate as
  the data allows, but it doesn't need strict calibration.
- MPG keeps using everything it already uses: the elevation map, the weather, past fill-ups, the weight, the truck
  calibration. The habits are *additional* data on top.
- The habits matter for the whole app. Today, Fuel now, Live, load planning, Weeks, Alternatives and the route
  weather times all use them.

**Speed by kind of road, average speeds, on time and why (fourth answer)**
- Measure speed by where it happens:
  - on the highway;
  - in the city and urban areas;
  - around the facility, meaning within 10 miles of the shipper or receiver;
  - everything else.
- Measure the moving average speed while driving, not counting stops.
- Measure the total average speed: the miles of the load ÷ the time it took from pickup to delivery.
- Show how long the owner takes to deliver, and whether the owner is usually on time or late.
- When late, show whether it's the owner's habits or something that had to happen. For example: was the load late at
  the shipper? Or is the owner late even when the pickup went on time or early?

**The shipper and receiver have many dimensions**
- The owner sometimes arrives very early and rests there for 2–5 h.
- Loading sometimes starts early. Sometimes the owner picks up early.
- It may take a while to leave after loading.
- A line at the check-in gate can take 40 minutes, for example when a truck is stuck at the gate.
- The owner never says when loading starts or ends. Use the Trip Logger, and the Picked up button when it was
  pressed. The prediction doesn't need to be very accurate.

| # | Requirement |
|---|---|
| R1 | Arrival time that reflects how the owner really drives and stops |
| R2 | Tightness = spare time per 1,000 miles on top of the owner's fastest realistic time for those miles |
| R3 | The owner's own times for every distance (pace curves), from all recorded driving |
| R4 | Fuel and MPG estimates that use the owner's real speed and idling, with idling split by place |
| R5 | As many facts as the data supports, shown in plain English; the useful ones feed the predictions |
| R6 | Accurate as far as the data allows, but not strict: habits are used once learned, the report card shows how close they've been, and a habit is dropped only if it's clearly worse than the plain estimate |
| R7 | It learns from all recorded history, from the first day |
| R8 | No hours-of-service rule anywhere in the app, and no assumed rest or clock |
| R9 | Works on the iPad and in a plain browser, from data the app already has. No new permission, account or key |
| R10 | Every load already in the system, past and booked, gets a small tightness label (how much time it gave, how tight) |
| R11 | The fuel/MPG model stays as it is (elevation, weather, fill-ups, weight, calibration). Habits are an extra input to it and to every other part of the app |
| R12 | Speed by kind of road (highway, urban, around the facility within 10 mi, other) and the moving and total average speeds |
| R13 | On time or late for every load, and why: the owner's habits or what had to happen (too little time given, shipper delay, road conditions) |

## 2. Why the old feature is thrown away

The review of 2026-12-18 found:
- **It counted slowdowns twice.** Your average speed, which already includes hills and traffic, became the
  simulator's set speed, and then the simulator slowed you down for hills again.
- **Its idle numbers didn't measure the same thing.**
- **It almost never produced a score.**
- **Its route matching failed on straight east–west and north–south roads.**
- **It never looked at the delivery window.**

The new design avoids all five on purpose.

## 3. The idea in eight rules

0. **Arrival time first.** The human factor is in time, not fuel. Physics explains the time you're moving;
   everything else is you: gate lines, loading, restroom breaks, truck stops, rests, how you spend spare time. So
   most of this plan is about time. Fuel gets two things from it: your real speed, and the hours you'll be stopped
   and where.
1. **The fuel model stays; habits are added on top.** MPG and fuel keep using everything they use today: the
   elevation map, the weather along the route, past fill-ups, the weight, and the physics simulator with its fill-up
   calibration (`src/truck/`, `src/trip/calibrate.ts`). None of that changes. The habits are *additional inputs* to
   it: the speed you really drive, your stops, and your idling. They also feed every other section of the app (§9).
   Fuel = the existing truck model, driven at your speeds, + your idling.
2. **Measure first, then predict.** A large set of facts (§6) is pulled from every recorded day, stop, fill-up and
   load. Predictions use only the facts that prove useful.
3. **Two ways to predict arrival, and the better one wins** (§4):
   - **"Your pace"** is how long *you* took for that distance on loads like this one, from your own recordings;
   - **"Route build-up"** adds up this route's hills, your speed, your slowdowns and your stops.
   The backtest decides which one to trust for each kind of load, or a blend of the two.
4. **Learn from every finished load, scored right away.** For each past load, predict it again using *only the loads
   before it*, then compare with what really happened. Every load with a good recording counts, from the first day.
5. **Only what the owner really did.** No legal rules, no assumed clock. The only starting numbers are the owner's own
   (the Settings cruise speed and the owner's 18 h per 1,000 mi). Until a habit has enough data, the screen says so
   instead of guessing.
6. **Each number has one job.** Nothing is counted twice: flat-road speed, slowdown, hills (simulator) and stops are
   separate.
7. **Accurate, but not strict.** This is mainly for the owner's info and stats. A habit is used as soon as it's
   learned (3 loads). The backtest is a report card ("how close it's been"), not a gate. A habit is set aside only
   when it's *clearly* worse than the plain estimate (§8).

## 4. How a load is predicted

### 4.1 The timeline

```
① at the shipper   arrive (predicted or recorded) → gate line → loading → leave            (§5.7)
② on the road      leave shipper → … driving, roadside breaks, truck stops, long rests … → arrive receiver
③ at the receiver  arrive → gate line → unloading → leave                                  (§5.7)
```

### 4.2 Step ② has two ways to predict the earliest arrival

**A. "Your pace."** From the pace curves (§5.6): how long you took to cover this many miles, on loads in the same
tightness band (very tight and tight loads use your *fast* curve). It knows nothing about this particular route, but
it holds every real-life delay you've ever had.

**B. "Route build-up."** Built from this route:

```
moving time  = highway parts: simulator time at your flat-road speed (per state when known, §5.5) × your
                              highway slowdown (day/night, §5.5)
             + urban, around-facility and other-road parts: their miles ÷ your moving average speed there (§5.5a)
+ roadside breaks (§5.4)
+ truck stops (§5.3: tight-load rate)
+ long rests: placed at your usual hours (§5.8), not by any rule
```

**Which one is used.** A blend of A and B. Until the backtest has 3 scored loads in that band, they're weighted
equally. After that, each is weighted by `1 / error²`, so the one that's been closer counts more. If only one is
available, it's used alone.

### 4.3 Arrival

```
arrival = the later of:  earliest (from 4.2)   and   delivery window start − how early you arrive for this band (§5.9)
```

If the window is tight, `earliest` wins: "driving through." If it's loose, you'll take your time and show up about
as early as you usually do for that band. That's where showers, laundry and long rests end up; their length doesn't
need to be predicted.

### 4.4 Fuel

```
fuel  = simulator gallons on the route at your flat-road speed (truck calibration as today)
      + idle hours × idle gal/h
idle hours = Σ over places (shipper, roadside, truck stop, long rest, receiver) of predicted stopped hours ×
             your idle share for that place and weather (§5.10)
MPG   = miles ÷ fuel
```

## 5. The math, exactly

All numbers live in `src/config.ts` under `DRIVER`.

### 5.1 Weighting

- **Every recorded load and day from the first day counts** (R7). Newer data counts a bit more:
  `w = 2^(−age_days / 180)`.
- **Weighted median** for every typical value, and the **weighted 10th and 90th percentiles** for the fast and slow
  ends.
- **Effective count** `n = (Σw)² / Σw²`. Every fact shows "from N loads".
- **Starting values** exist only where the owner gave one:
  - flat-road speed starts at the Settings cruise speed;
  - the slowdown starts at 1;
  - the fastest realistic pace starts at **18 h per 1,000 mi** (§1.1).
  These use `(n·yours + 3·start) / (n + 3)`. Everything else needs **at least 3 loads**, and until then it's shown as
  "not learned yet".

### 5.2 Which loads count (`src/driver/eligible.ts`)

A finished trip counts if all of these hold. Every rejection keeps its reason, which is shown in Settings.
- The shipper departure and receiver arrival are real times (Trip Logger at the pin, button, or hand correction).
- The recording covers at least 70% of the loaded phase.
- Use as much as the data allows. A gap in the recording doesn't throw out the trip: each fact uses the parts it
  can (for example, a pace window skips a gap, a stop is still placed). Only facts that need the whole trip, such
  as "door to door time", skip it.
- The trip isn't flagged as overlapping or held open.
- It ended after the "Learn from" date (default: the first recorded day).

Pace curves (§5.6) also use **every** recorded stretch of driving, deadhead and between-loads included. Distance and
time don't need a load.

### 5.3 Where each stop happens (`src/driver/places.ts`)

| Place | How it's recognized |
|---|---|
| **Shipper / receiver** | Within the pin radius of the load's pickup or delivery (`work/atPin.ts`) |
| **Gate line** | Slow driving or short halts within 1.5 km of a shipper/receiver pin, before parking at it (§5.7) |
| **Roadside** | A halt on the highway itself (§5.4) |
| **Traffic** | Under 10 min in the middle of driving and not roadside (`TRIP.stopTrafficMaxS`). Counted in the slowdown, not as a stop |
| **Fuel stop** | A stop where a fill-up was linked (`Stop.fillupId`) |
| **Long rest** | Any stop of 6 h or more that isn't at a shipper or receiver |
| **Truck stop** | Every other stop: anywhere the truck left the highway to park (truck stops, rest areas, lots) |

### 5.4 Roadside breaks

Today's stop finder ignores stops under 3 minutes (`TRIP.stopMinS`), so a new detector works on the recorded
samples. A **roadside halt** is:
- 45 seconds to 20 minutes below 3 mph;
- with highway-speed driving within 2 minutes before and after;
- within 60 m of the straight line between the positions 1 minute before and 1 minute after, i.e. it didn't turn
  off the road;
- not at a pin.

Facts: halts per driving hour, median length, and the time of day they happen.

### 5.5 Speed and slowdown

**Flat-road speed.**
- From 1-minute stretches that are all of: mode `cruise`, grade within ±1% (`trackGrade.ts`), at least 3 minutes
  after a stop, under 85 mph.
- Per trip, the **85th percentile** of those speeds. Trips with fewer than 20 such minutes are skipped.
- Also kept **per state** (the state the stretch is in) and **day vs night**. A state or night value with at least 3
  trips and 60 minutes replaces the overall value there.

**Slowdown (highway).**
- Per trip, `recorded moving seconds ÷ simulator moving seconds` over the **highway** parts of the recorded path
  (§5.5a), with the simulator at that trip's own flat-road speed (existing driven-trace simulation, in the worker).
  Urban, around-facility and other-road parts have their own speeds (§5.5a), so nothing is counted twice.
- Valid between 0.8 and 1.6. Kept overall and day vs night.
- It scales time only, not fuel.

**Night and day.** Night is when the sun is below the horizon at the truck's position, from a solar-position formula
in `src/util/sun.ts` (pure, no network).

### 5.5a Speed by where you drive, and your average speeds

**Every recorded moving minute gets one road context**, checked in this order:

| Context | How it's recognized |
|---|---|
| **Around the facility** | Within 10 mi (16 km) of the pickup or delivery pin of the load being driven. On deadhead, the next load's pickup pin |
| **Urban** | Inside a US urban area: the Census 2020 Urban Areas (public domain), bundled simplified as `public/places/urban-areas.json`. If simplified polygons can't be kept under about 400 KB, use the areas of 50,000+ people, or bounding boxes, and log it in DECISIONS |
| **Highway** | Trip Logger mode `cruise` or `highway-slow`, outside the two above |
| **Other roads** | Everything else: small towns, two-lane roads, the countryside |

**Truck stops are recognized by place too.** The Pilot / Flying J list is already in the app
(`public/stops/pilot-flying-j.json`, All the Places, CC0). Add Love's and TA / Petro from the same source in the same
format. A stop within 300 m of one is a truck stop for sure (§5.3).

**Speeds.** All from the recording, in ground miles, per load and overall (§5.1):

| Speed | Formula | What it says |
|---|---|---|
| **Moving average** | miles ÷ moving time (every stop left out) | "When you're rolling you average 57 mph." Also per context |
| **Highway cruising** | flat-road speed (§5.5) | "On flat highway you cruise at 63." |
| **Highway average** | highway miles ÷ highway moving time | hills and traffic included |
| **Urban / around facility / other roads** | that context's miles ÷ its moving time | "Around facilities you average 19 mph. The last 10 miles to a receiver take you about 32 min." |
| **Door to door** | loaded miles ÷ (arrived at receiver − left shipper) | every stop on the way included: "Door to door you average 44 mph." |
| **Whole load** | loaded miles ÷ (left receiver − arrived at shipper) | both facilities included |

Per context it also keeps the share of miles, the share of moving time, and the **time lost** compared with
highway cruising ("Urban areas cost you about 25 min per load").

Speeds by context feed route build-up (§4.2 B). The planned route is split into the same contexts: the same 10-mile
circles, the same urban areas, and highway everywhere else.

### 5.6 Pace curves: how long you take for each distance

For each distance **D** in 100, 250, 500, 750, 1,000, 1,500, 2,000 and 3,000 miles:
- From every continuous recorded stretch that starts when the truck leaves a place, take each window of D driven
  miles starting at each departure from a stop of 10 minutes or more.
- Measure the **elapsed hours** to cover it, stops included. Windows crossing a recording gap of 30 minutes or more
  are skipped.
- Weight each window so that one trip adds a total of `w` (§5.1) per D, however many windows it has. Long trips
  don't count more just because they're long.
- Tag each window: on a load (and that load's band), deadhead, or between loads.

This gives, per D:
- **fastest realistic** = 10th percentile of loaded windows;
- **usual** = median;
- **per band** = median within very tight, tight, normal, relaxed, open.

Between distances, values are interpolated linearly in D. Beyond the longest D with data, extend at that D's
**hours per 1,000 mi**. Screen sentence: "1,000 miles usually takes you 23 h. Your fastest was 18 h 40 min.
500 miles usually 10 h."

### 5.7 At the shipper and the receiver

All from what's really recorded: Trip Logger positions and stops near the pin, the Picked up button, appointment
times.

```
first near   = first time within 1.5 km of the pin
parked       = first stop at the pin
gate line    = parked − first near            (the 40-minute check-in jam shows up here)
picked up    = the button, when pressed
left         = leaving the pin (Trip Logger) or a hand correction
on site      = left − parked
after pickup = left − picked up                (when the button was pressed)
vs appointment = left − appointment            (negative: loaded early)
early arrival  = appointment − parked          (how early you got there)
```

Each of these is kept per facility as well as overall, so a place you've been to twice already has its own numbers.

**Predicting the shipper departure**, using distributions rather than one number:
- If you're expected **before** the appointment, `left = appointment + typical(vs appointment | arrived early)`.
  This can be negative, because loading sometimes starts early.
- If you're expected **after** the appointment, `left = arrival + typical(gate line) + typical(on site)`.
- Once Picked up is tapped: `left = picked up + typical(after pickup)`.
- When the facility has 2 or more visits, its own values replace the overall values, pulled toward them per §5.1.

The receiver uses the same, for idle fuel and the "free at" time. Shown as rough: "about 2 h, often 1–4 h".

### 5.8 Long rests

- From the owner's long rests (§5.3), learn:
  - when they usually start (hour of day, as a circular median);
  - how long they last;
  - how many hours you've driven since the last one when you take one.
- In route build-up, a long rest is placed at your usual start hour when the timeline passes it, or when the
  driving since the last rest reaches your usual stretch, whichever comes first.
- Learned only from very tight and tight loads, where rest is need rather than comfort.
- With fewer than 3 recorded long rests, none are added and the screen says so.
- No rule of any kind decides a rest (R8).

### 5.9 How tight the window is

```
hours available = delivery window start − the moment the prediction starts from
                  (leaving the shipper when planning; now, while driving)
miles left      = route miles from that point to the receiver
fastest         = your fastest realistic time for those miles (pace curve §5.6, starts at 18 h per 1,000 mi)
spare per 1,000 = (hours available − fastest) ÷ (miles left ÷ 1,000)
```

| Spare per 1,000 mi | Band | Owner's examples (with the 18 h start) |
|---|---|---|
| under 0 | **Not possible** ("would take a heroic drive") | 1,000 mi in 16 h |
| 0 to 2 h | **Very tight** | 1,000 mi in 19 h; 500 mi with 1 h spare |
| 2 to 5 h | **Tight** | 1,200 mi in 24 h (20 h per 1,000) |
| 5 to 8 h | **Normal** | 1,500 mi in 36 h (24 h per 1,000) |
| 8 to 12 h | **Relaxed** | 1,000 mi in 28 h |
| 12 h and over | **Open** | 1,000 mi in 30 h or more |

The edges are in `config.ts` (`DRIVER.bands`). Because they're measured from *your* fastest time, they move as that
time is learned. On screen: "Tight: 2 h 40 min to spare (needs 21 h for 1,000 mi, you have 24 h)."

### 5.9a Every load gets a tightness label, past ones included

The owner described these habits from memory. The loads already in the system show what brokers actually give, so
**every load in the system gets a band**: past, current and booked, with or without a recording.

```
given time   = delivery window start − pickup appointment                    (what the broker gave)
had time     = delivery window start − left the shipper (recorded)          (what was really left)
               — falls back to `given time` when the departure is not recorded
miles        = the load's loaded miles (`load.miles.loaded`), else the routed miles between the pins
band         = §5.9 on `had time` and `miles`
```

- The label uses the fastest time **as known now**, so all labels are on one scale and change together as it's
  learned. The backtest and the learning still use the fastest time as it was known *then* (§8), so nothing sees the
  future.
- A load without a readable delivery time, or without miles, has no band. It shows nothing, not a guess.
- The label is **one small word in the band's color**: *Not possible*, *Very tight*, *Tight*, *Normal*, *Relaxed*,
  *Open*. Next to it, in small text: "36 h for 1,500 mi · 5 h spare".
- Where it shows:
  - **Trips list:** the word on every trip row.
  - **Trip screen:** the word and the line "Given 36 h for 1,500 mi (24 h per 1,000). You left with 33 h, 6 h
    spare."
  - **Load screen (booked loads):** the same, from the appointments.
  - **Weeks:** a count per week ("2 tight, 1 normal").
  - **Your driving facts:** the spread over all loads ("Of your 140 loads: 8% very tight, 21% tight, 44% normal,
    19% relaxed, 8% open"), how that spread changed month by month, and the median given hours per 1,000 mi.
- **Given vs had** is a fact of its own: how much of the broker's time went before you left the shipper (gate line,
  loading, waiting).
- The label is cheap pure arithmetic, so it's computed with the work model, not in the worker.

**How early you arrive** is learned per band, from loads where the receiver arrival was recorded:
`window start − arrival` (negative means late). The *Not possible* band is never predicted as on time: arrival =
`earliest`, flagged red.

### 5.10 Idling by place and weather

- Each stop already has an engine state (`Stop.onS/offS/unknownS`).
- For each place (§5.3) and temperature band (cold under 40°F, mild, hot over 80°F), the idle share is
  `Σ engine-on seconds ÷ Σ seconds with a known engine state`. A share needs at least 2 hours of known stops,
  otherwise it borrows from the same place's other bands.
- One correction factor `c` (clamped 0.7–1.3) makes the shares match the dash engine hours entered at fill-ups
  (`FillupInterval.engineTime`).
- Gallons = idle hours × the truck's idle gal/h. The shares say *how often* the engine runs, the truck rate says
  *how much* it burns.

### 5.12 On time, late, and why

For every finished load with a recorded receiver arrival and a readable delivery time:

**Result.**
- **Early:** before the window start.
- **On time:** inside the window, or within 15 min of its start when there's no range.
- **Late:** after that.
- Late minutes = `arrival − window start` (the owner aims for the start).
- The same for the pickup: arrival at the shipper vs the pickup appointment.

**Why, in parts that add up.** Everything is measured against what was needed:

```
needed road time = your fastest realistic time for these miles (§5.6)
expected leave   = later of (pickup appointment, arrived at shipper) + your usual time on site (§5.7)
spare            = window start − (pickup appointment + usual time on site) − needed road time
                   (what the broker's schedule allowed)

late  =  got to the shipper late   max(0, arrived at shipper − pickup appointment)
       + shipper held you          left shipper − expected leave              (loading took longer than usual)
       + slower driving            moving time − your usual moving time for this route   (traffic, weather, work zones)
       + stops on the way          road time − moving time − the stop time of a tight load (rests, showers, long breaks)
       − spare
```

Each part is in minutes, and a negative part means time made up. The causes, in plain words:

| Cause | Shown when |
|---|---|
| **Not enough time given** | `spare` is negative: even your fastest drive from an on-time pickup couldn't make it (*Not possible* band) |
| **Got to the shipper late** | You arrived after the pickup appointment |
| **The shipper held you** | You left later than you usually do after being there on time |
| **Road conditions** | You moved slower than usual. Named "rain", "snow" or "strong wind" when the recorded weather says so, otherwise "traffic or work zones" |
| **Your stops** | You stopped longer on the way than a tight load needs. This one is the habit |

- **Verdict** of a late load = the biggest positive cause. Every part of 10 min or more is listed: "Late 1 h 20 min.
  The shipper held you 2 h (left 3 h after the appointment; usually 1 h). You made up 40 min on the road."
- **Unknown, not guessed:** a part that can't be measured (no pickup appointment, no recording at the shipper) shows
  as "unknown". The verdict uses the parts that are known.

**Across all loads** (facts, "On time" group, §6):
- On-time rate overall, per band and per month.
- **"When the pickup went on time, you delivered on time on 92% of loads. When the shipper held you: 60%."** This
  answers "am I late even when the pickup was on time or early?"
- Late minutes by cause: "45% shipper, 30% not enough time given, 15% your stops, 10% road."
- Late because of your own stops: "3 of 120 loads."
- How early you usually arrive, per band.

Descriptive results use today's learned values (like the labels, §5.9a). Predictions and the report card use only
what was known at the time (§8).

### 5.11 Range for arrival

The likely time comes with a range: the 10th to 90th percentile of the backtest errors for that band. With fewer than
5 scored loads in the band, the range is left out and the screen says "range after 5 loads like this".

## 6. Your driving facts: everything the data can say

Everything below is measured by `src/driver/facts/` from data the app already has:
- the recorded samples, stops and segments;
- the weather recorded on trips;
- loads, with their appointments and the Picked up / Delivered taps;
- fill-ups, with gallons, dash miles and engine hours;
- the truck calibration.

Each fact has a plain sentence, a number, "from N loads/days", and where it makes sense, a small chart. Facts marked
**P** feed predictions; the rest are for the owner's interest and may feed predictions later if the backtest shows
they help.

| Group | Facts |
|---|---|
| **Pace** | P: hours per 100/250/500/750/1,000/1,500/2,000/3,000 mi: fastest, usual, per band (§5.6). Best 24 h (most miles in any 24 h). Miles per day on loads, deadhead and between loads |
| **Speed** | P: moving average speed overall and per context: highway, urban, around the facility, other roads (§5.5a). Highway cruising and highway average. Door-to-door and whole-load average speed per load. Time lost per context. P: flat-road speed overall, per state, day vs night. Speed by grade (−6% to +6% in 1% steps). Speed in rain, snow, strong headwind. Speed by weight (under 30k, 30–40k, over 40k lb cargo). Share of time over the Settings cruise speed |
| **Slowdown** | P: overall, day vs night. By hour of day (24 bars). By weekday. Worst metro areas (the 100 km cells where you lose the most time vs the simulator) |
| **When you drive** | Driving hours by hour of day (24 bars) and weekday. Share of night driving. Usual first-drive start time and last-drive end time of a day. Longest continuous drive without a stop over 10 min |
| **Stops** | P: roadside halts per hour and their length. P: truck stops per driving hour on tight loads. Fuel stop length (pull in to pull out). Truck stops of 30–120 min (meal or shower length) per day on relaxed vs tight loads. Long rests: start hour, length, driving before (§5.8) |
| **Shipper / receiver** | P: gate line, on site, after pickup, vs appointment, early arrival (§5.7), overall and per facility. On-time rate (before window start / inside the window / late). How often loading started before the appointment |
| **On time** | On-time / early / late per load, and why (§5.12). On-time rate overall, per band and per month. On-time rate when the pickup went on time vs when the shipper held you. Late minutes by cause. Loads late because of your own stops. Pickup arrivals vs appointments |
| **Windows** | Spread of bands across all your loads, by month (§5.9a). Median given hours per 1,000 mi. Given vs had: broker time used up before you left the shipper. How early you arrive per band (P). How much of the spare time you spend at truck stops vs at the receiver |
| **Between loads** | Hours between loads, miles of deadhead, the longest truck-stop stays (where laundry and showers usually happen), share of time idling |
| **Idle** | P: share by place and weather (§5.10). Idle hours per day and per week. Idle gallons per week. Agreement with the dash hours (`c`) |
| **Fuel** | MPG by speed band, weight band, temperature and terrain, from fill-up intervals (each interval's average conditions; shown only with at least 4 intervals per bar). Gallons per 1,000 mi on loads vs deadhead. Fuel lost to idling vs driving |
| **Driving style** | Harsh braking and acceleration per 100 mi (existing `harsh.ts`). Speed steadiness on flat road (spread of 1-minute speeds) |

Facts are computed in the worker, cached per recorded day and load in IndexedDB (`ep-driver`), and recomputed only for
days or loads that changed.

## 7. No hours of service anywhere (R8)

Removed from the app in Part 0:
- `withRests` and the `rests` input in `src/weather/routePlan.ts`;
- the "Count rest breaks (30 min after 8 h of driving, 10 h after 11 h)" checkbox in `src/today/routeWeatherView.ts`;
- the "your 10-h break is due" note in `src/today/weather.ts`;
- `restsOn` in `src/weather/sharedRouteWeather.ts` and every caller (`fuel/routeWeatherFeed.ts`,
  `fuel/alternatives.ts`, `loads/fuelService.ts`, `loads/loadWeather.ts`);
- `breakAfterS`, `breakS`, `restAfterS`, `restS` and `restsKey` in `config.ts`, and the localStorage key
  `ep:wx-route-rests`;
- the matching tests: rewritten to plain driving pace, not deleted to get green.

Until Part 7 the route weather times use plain driving pace. After it, they use the driver timeline (§4.1).

The bot's pay statements list an "HOS monitoring" fee. That's a cost the owner is charged, not a feature, so it stays.
The Android app has no hours-of-service code.

## 8. The report card (backtest)

`backtest.ts` walks the eligible loads in date order. For load *k*, it builds everything (facts, pace curves, habits)
from data **before load k left the shipper**, then predicts load *k* from what was known at that moment. The weather
recorded on the trip is used for every method, so the comparison is fair.

- **Methods scored for arrival:**
  - plain (Settings cruise speed, no stops);
  - A "your pace";
  - B "route build-up";
  - the A+B blend.
  Score: median absolute error in minutes and the early/late lean, per band and overall.
- **Fuel** is scored per **fill-up interval**, because pump gallons are the only real fuel truth:
  - habits = the recorded path at your flat-road speed + your idle shares;
  - plain = Settings speed + generic idle;
  - weighted % error and lean;
  - the truck calibration is the leave-one-out fit that excludes that interval (`calibrate.ts` already has it).
- **Report card, not a gate.** Habits are used as soon as they're learned. The scores are shown on the Settings page
  as "how close it's been". A method is set aside only when, over at least 5 scored loads (or intervals), its error
  is more than 25% *higher* than the plain estimate's. It comes back on its own once it stops being that much
  worse.
- Results are cached by a hash of each load's inputs. Nothing to migrate.

## 9. Screens

| Where | What shows |
|---|---|
| **Settings → Your driving habits** (replaces "Driving history and fuel") | On/off. "Learn from" date (default: first recorded day). The scoreboard in plain English: "Arrival on tight loads: off by 35 min on average with your pace, 1 h 50 min without, so the app is using your pace." The same per band and for fuel. The loads that didn't count, with the reason. A link to **Your driving facts**. |
| **Your driving facts** (new page) | Every fact of §6 in groups, sentence + number + count + small chart. Facts not learned yet are listed with "needs N more loads". |
| **Load / Fuel now, before pickup** | The band and the spare time. The timeline ①②③ with times and rough ranges. The arrival with its range and one line of why: "Tight: driving through, roadside breaks only." or "Relaxed: you usually get there about 3 h before it opens." Fuel and MPG, with idle split by place. |
| **Fuel now / Live, while driving** | The same from where you are now. Recomputed when you stop or reroute, at most once a minute. |
| **Today → Weather** | Weather times along the route from the driver timeline. |
| **Trips list** | The small band word on every trip (§5.9a), and a small "On time", "Early" or "Late 1 h 20" next to it. |
| **Trip screen, after delivery** | On time or late, and why, with its parts (§5.12). Speeds of this load: moving average, door to door, and per context. The band word and "Given 36 h for 1,500 mi, you left with 33 h, 6 h spare." "Predicted 2:45 PM, arrived 3:05 PM (20 min late)." The band it was. Gate line and time on site at both ends. Predicted vs measured fuel. |
| **Alternatives** | Each route's fuel and arrival with your habits. |

Plain English everywhere. No "WAPE", "bias", "percentile", "backtest" or "model" on screen. Use "off by", "runs
early/late", "usually", "fastest", "rough".

## 10. Parts

### Part 0 — Remove the old feature and all hours-of-service code
- Delete `src/history/`, `tests/unit/history/`, `tests/e2e/history.spec.ts` and `docs/DRIVING_HISTORY_HANDOFF.md`.
- **Keep, but move out first:**
  - `hills.ts` → `src/truck/simulation/hills.ts`;
  - `destinationTime` → `src/loads/time.ts`;
  - `importLocal.ts`, `dayProcessor.ts`, `dayWorker.ts` → `src/work/`;
  - the generic part of `budget.ts` → `src/fuel/idlePlan.ts`.
- Unwire every caller: `main.ts`, `settings-page/page.ts`, `weeks-page/{page,tripsList,tripScreen}.ts`,
  `fuel/{fuelNow,alternatives,routeFuelSource}.ts`, `loads/fuelService.ts`, `truck/ui/forecast.ts`,
  `truck/worker/handler.ts`, `truck/simulation/types.ts`, `work/appPipeline.ts`.
  - Each uses the plain estimate.
  - Remove the Trips page's history filters and repeat-facility list, the paired second-speed simulation, and
    `HISTORY` in `config.ts`.
- Remove every hours-of-service piece in §7.
- On startup, once: delete IndexedDB `ep-history-index` and `ep-departure-forecasts`, and the localStorage keys
  `history:*` and `ep:wx-route-rests`. Recorded days, fill-ups, loads and the truck calibration aren't touched.
- DECISIONS and PROGRESS updated.
- Gate: `npm run check` and the e2e suite pass. A search of `src` and `tests` for `history/`, `withRests`, `restsOn`
  and `hours of service` finds nothing.

### Part 1 — Places, halts and the learning rows
`src/driver/{types,eligible,places,halts,rows}.ts` and `src/util/sun.ts`.
- One row per eligible trip, plus one per between-loads stretch, with:
  - every stop placed (§5.3);
  - roadside halts (§5.4);
  - shipper/receiver moments (§5.7);
  - long rests;
  - day/night split.
- Reject reasons are kept.
- Tests with made-up fixtures:
  - a roadside halt vs a fuel-stop exit;
  - a 40-minute gate line;
  - a 5-hour early arrival and rest at the shipper;
  - loading before the appointment;
  - a range window;
  - a recording gap;
  - sunrise and sunset at a few places and dates.

### Part 2 — Pace curves, tightness bands and load labels
`src/driver/pace.ts`, `bands.ts` and `loadBand.ts` (§5.6, §5.9, §5.9a).
- Every load in the work model, past, current and booked, gets its band. The small colored word shows on the
  Trips list, Trip screen, Load screen, and as a count per week. This is the first thing the owner sees from this plan.
- Tests:
  - a 2,300-mile trip yields the right 1,000-mile windows, and its weight per D is `w`;
  - windows across a gap are skipped;
  - interpolation and extension;
  - the owner's examples in §5.9 land in the stated bands with the 18 h start;
  - a load with no recorded departure is labeled from its appointments;
  - a load with no delivery time or no miles has no label.
- e2e: the label shows on a made-up trip row and its trip screen.

### Part 3 — Speed by kind of road
`src/driver/{context,speed}.ts` (§5.5, §5.5a), with the driven-trace simulation injectable.
- Bundle `public/places/urban-areas.json` (Census 2020 Urban Areas, public domain, simplified; script in `scripts/`).
- Add Love's and TA / Petro to `public/stops/` from All the Places (CC0).
- Tests:
  - each context is recognized on made-up tracks;
  - hills don't lower flat-road speed;
  - traffic raises highway slowdown and not speed;
  - door-to-door and whole-load averages;
  - per-state and night values replace the overall only with enough data.

### Part 4 — Stops, facilities, long rests, idle
`src/driver/{stops,facility,rests,idle}.ts` (§5.3, §5.4, §5.7, §5.8, §5.10).
- Tests:
  - per-facility values pulled toward overall;
  - the Picked up button changes the departure;
  - no long rest with fewer than 3 recorded;
  - idle shares and `c` in range.

### Part 5 — On time, late, and why
`src/driver/onTime.ts` (§5.12). Pure.
- Shows on the Trips list and the Trip screen right away (§9).
- Tests:
  - the parts add up to the late minutes;
  - each cause wins on a made-up load built for it;
  - unknown parts stay unknown;
  - the "when pickup was on time" split.
- e2e: a made-up late load shows its verdict on the trip screen.

### Part 6 — The facts catalog
`src/driver/facts/` (§6): every fact as `{ id, group, sentence, value, count, chart? }`, computed in the worker,
cached per day and load.
- Tests for each fact's arithmetic on made-up data, and that facts below their minimum count say "not learned yet".

### Part 7 — Arrival and fuel prediction, report card
`src/driver/{arrival,fuelPlan,backtest,profile,runtime}.ts` (§4, §8, §5.11).
- Tests:
  - no load ever sees later data;
  - a very tight load is predicted as "driving through", an open one as window start − early margin;
  - *Not possible* is flagged;
  - the blend weights;
  - a habit is set aside only when clearly worse (over 25% more error over 5 loads), and comes back.

### Part 8 — Screens
Wire into Fuel now, load planning, Live, Alternatives, the Trip screen and the Today weather times (§9).
- e2e with mocked network and made-up loads.
- Phone and iPad screenshots, synthetic data only.

### Part 9 — Settings and "Your driving facts"
The Settings panel and the facts page (§9).
- e2e: renders every group, survives reload, stays per account.

### Later (only if the owner asks after using it)
- A per-load "Taking my time / Straight through" switch that overrides the band.
- Busy-hour fuel islands: how long fuel stops take by place and hour.
- Seasonal facts (winter vs summer pace and idle) once a full year is recorded.

## 11. Status

| Part | Title | Done |
|---|---|---|
| 0 | Remove the old feature and all hours-of-service code | [ ] |
| 1 | Places, halts and the learning rows | [ ] |
| 2 | Pace curves, tightness bands and load labels | [ ] |
| 3 | Speed by kind of road | [ ] |
| 4 | Stops, facilities, long rests, idle | [ ] |
| 5 | On time, late, and why | [ ] |
| 6 | The facts catalog | [ ] |
| 7 | Arrival and fuel prediction, report card | [ ] |
| 8 | Screens | [ ] |
| 9 | Settings and "Your driving facts" | [ ] |
