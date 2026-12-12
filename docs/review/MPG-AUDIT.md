# MPG audit: how the app calculates fuel economy, and what's wrong with it

Date: 2026-12-12. Scope: the website (`Elevation-profile`) and the Telegram bot (`load-board-bot`).
Data used: the 7 fill-ups in the bot's backup (`load-board-bot`, branch `fillups-data`, `fillups.json`, 2026-12-12 06:09 UTC),
run through the app's own code (`parseFillups` → `fillupIntervals` → `mpgSeries`).

**Ground rule for this audit (owner's instruction):** the trip miles, gallons and engine hours typed in the bot are the
truck's own numbers. They are the most trustworthy data and should come first. GPS, the physics model and fixed settings
should only fill gaps.

---

## 1. Summary

1. **Your measured MPG is 6.67 mpg by the truck's numbers** (2,030 trip miles ÷ 304.44 gal over the last 3 fill-ups).
   The app shows **6.38**, because it lowers every trip-mile reading by 4.35 % before dividing.
2. **Your engine hours are thrown away.** The website never reads them, and the bot's own idle estimate treats them
   as a running total, which doesn't fit a counter you reset at every fill-up. Your one reading (17:38 on the
   Cheyenne → Salt Lake leg) shows about **half the engine time was idling**. That is the biggest fuel lever in the data,
   and the app can't see it.
3. **Every planning figure assumes about 7.5–7.75 mpg.** That covers the deadhead fuel, the toll comparison and the
   "typical" line. Your measured 6.38 (ground) is 18 % worse, so planned fuel costs come out about 18 % low. Saved load
   estimates also count **0 gal of idle**.
4. **The app can overrule your numbers with GPS and model checks.** If the phone's GPS track misses more than 10 % of the
   miles, a fill-up interval is dropped from the day view, the weekly measured MPG, the per-load fuel and the calibration.
   That happens even when your trip miles and gallons are complete.
5. **"Measured" fuel per load on Money can be 100 % modelled.** The label doesn't change.
6. **A latent double-count is waiting on last night's fill-up.** It was saved with **Now** at 11:09 PM in Salt Lake City.
   The bot dates it **12/12** (New York clock), but the fuel card will bill it **12/11**. When that statement is added,
   the bot won't match the two and will add the 77.88 gal a second time.

---

## 2. Your data, and what the app makes of it

| # | When (as saved) | Where | Gallons | Trip mi | Engine h | Notes |
|---|---|---|---|---|---|---|
| 1 | Dec 4 (date only) | Hubbard, OH | 139.48 | – | – | receipt + statement (typed 139.478 @ $4.20) |
| 2 | Dec 6 07:36 | Bloomsburg, PA | 19.95 | – | – | $4.99/gal: probably a **partial top-up** |
| 3 | Dec 6 (date only) | Hubbard, OH | 167.69 | – | – | added from statement ST-006218 (no typed fill-up) |
| 4 | Dec 9 03:16 | Hubbard, OH | 127.08 | – | – | receipt #1448858 |
| 5 | Dec 10 03:00 | Grand Island, NE | 149.00 | **1,024** | – | no coordinates (typed text) |
| 6 | Dec 11 08:27 UTC (Now) | Cheyenne, WY | 77.56 | **514** | – | |
| 7 | Dec 12 06:09 UTC (Now) | Salt Lake City, UT | 77.88 | **492** | **17:38** | 11:09 PM local on Dec 11 |

MPG for each interval between consecutive fill-ups:

| Interval | Gallons | Truck trip mi | **MPG, truck numbers** | App "trip miles" | **MPG the app shows** | App verdict (no GPS loaded) |
|---|---|---|---|---|---|---|
| Hubbard Dec 9 → Grand Island Dec 10 | 149.00 | 1,024 | **6.87** | 979.5 | 6.57 | not usable: low coverage |
| Grand Island → Cheyenne Dec 11 | 77.56 | 514 | **6.63** | 491.7 | 6.34 | not usable: low coverage |
| Cheyenne → Salt Lake City Dec 12 | 77.88 | 492 | **6.32** | 470.6 | 6.04 | not usable: low coverage |
| **All three** | 304.44 | 2,030 | **6.67** | 1,941.7 | **6.38** | |

The trip miles check out against the map. Hubbard → Grand Island on I-80 is about 1,040 mi, so the counter was reset at
the Dec 9 fill even though no reading was typed there. Cheyenne → Salt Lake City is about 440 mi of interstate.
Grand Island → Cheyenne is about 310 mi direct, so 514 means a detour (Denver?). Worth confirming, but not a sign of a typo.

Intervals 1–3 have no trip miles, so they get no MPG unless the phone's GPS track covers them. Their gallons are still
used.

### What your engine hours say (Cheyenne → Salt Lake City)
- Time between the two fill-ups: 21 h 42 m. Engine on: **17 h 38 m**. Off: about 4 h.
- 492 mi ÷ 17.6 engine hours = **27.9 mph per engine hour**.
- At the bot's assumed 55 mph moving: about 8 h 57 m driving and **8 h 41 m idling (49 %)**.
- At the model's 0.7 gal/h idle rate, that is about 6.1 gal of idle. The driving-only figure is then about **6.85 mpg**
  (truck miles), against 6.32 overall. Idling cost roughly half an mpg on this leg.

None of this appears anywhere in the app today (see B1, B2).

---

## 3. Every way the app calculates MPG

| # | Where it shows | How it is calculated | Inputs | Code |
|---|---|---|---|---|
| M1 | Trips → Fill-ups, "MPG between fill-ups" chart | later fill-up's trip miles × 33/34.5 ÷ its gallons; intervals flagged mpg-low/high, trip-miles-bad or no-miles are hidden | fill-ups only | `src/fuel/fillupSeries.ts:27`, `src/trip/intervals.ts:66` |
| M2 | Trips → fill-up table, "Measured MPG" | the same as M1, else GPS miles ÷ gallons when the track covers ≥ 90 % of the time | fill-ups + GPS track | `src/trip/tripTables.ts:30`, `intervals.ts:89-96` |
| M3 | Day screen "Fuel" tile | M2 of the newest **usable** interval, else modelled miles ÷ modelled gallons (≈) | M2, the physics model | `src/trip/dayScreen.ts:30` |
| M4 | "Where the fuel went" cards | measured (M2) next to modelled gallons; "model vs measured %" | M2, the model on the GPS track | `src/trip/modelTotals.ts:121`, `daySummary.ts:90` |
| M5 | Weekly insight headline "x mpg (ground) vs y baseline" | GPS miles ÷ modelled gallons scaled to usable intervals; the measured MPG of usable intervals is a secondary field | model, M2 | `src/trip/insights.ts:150-158, 209` |
| M6 | Money: per-load fuel marked "measured" | the model's gallons over the load's GPS miles, scaled by usable intervals **where there are any** | model, M2 | `insights.ts:175`, `tripController.ts:369`, `money/ledger.ts:71` |
| M7 | Money: settled weeks | the statement's billed fuel, shared over its loads by miles | settlement | `money/ledger.ts:61` |
| M8 | Load fuel estimate ("Saved with the load", Trip MPG) | physics simulation over the mapped route + deadhead miles ÷ **7.75**; idle = 0 | route, weight, cruise speed | `finance/fuelEstimate.ts:238`, `loads/fuelRecord.ts:72` |
| M9 | Fuel now / route forecast, live "Trip MPG" | physics model (route + live GPS); not measured | model | `truck/ui/viewModel.ts:78`, `truck/live/tripTracker.ts:143` |
| M10 | Compare tolls | its own MPG setting, default **7.5** | settings | `config.ts:393`, `tolls/economics.ts:14` |
| M11 | Settings "Typical fuel economy" | default 7.75 (an old 8.1 dash-mpg trip × 33/34.5); used **only** as the chart's reference line, unless "flat reference" is switched on | settings | `truck/config.ts:17-21, 239`, `truckSettings.ts:90` |
| M12 | Calibration (Part 9) | ridge fit of the model's gallons to fill-up gallons over **usable** intervals; switches on after 15 good ones | M2, model, loads | `trip/calibrate.ts`, `calibRows.ts` |
| M13 | Bot: saved-fill-up message and /fuelups | engine-hours and mileage differences against an earlier fill-up → driving/idle split at 55 mph (no MPG) | bot fill-ups | `load-board-bot/src/fuelup.js:123` |

### Order of preference in the app today
- **Gallons:** fuel-card statement (if the same day and within 1 gal) → receipt → what you typed.
  This is reasonable: the billed gallons are what the pump metered.
- **Miles:** your trip miles **× 0.9565** → GPS miles (only with ≥ 90 % of the time covered) → none.
- **Engine-on and idle time:** the phone's vibration sensor at stops; "unknown" stops count as 0 idle.
  **Your engine hours: never used.**
- **Fuel per load on Money:** statement → "measured" (M6, may be pure model) → saved estimate (M8).
- **Planning MPG:** fixed constants (7.75 / 7.5). Never learned from your fill-ups.

---

## 4. Bugs and mistakes, most serious first

### B1. Engine hours are dropped by the website (High)
`parseFillups` builds the `Fillup` record without `engineMinutes`, and the type has no such field
(`src/fuel/fillups.ts:7-28, 45-56`). Nothing downstream can use them. Idle fuel comes from the phone's vibration-based
engine state instead (`trip/modelTotals.ts:37-46, 58`), and stops it can't classify count as **0 idle**. Your 8½ hours of
idle on the Salt Lake leg can only reach the app as a "range".
**Fix:** keep `engineMinutes` in `Fillup`. For each interval, set engine-on time = the later fill-up's engine hours.
Then idle time = engine-on − driving time (from GPS while moving, or trip miles ÷ moving speed), and use it as the
interval's idle hours ahead of the sensor guess.

### B2. The bot treats your trip miles and engine hours as running totals (High)
`engineEstimate` subtracts the previous fill-up's readings (`fuelup.js:125, 128-129`). `previousWithHours` looks for the
fill-up with "the highest engine reading **below** this one" (`fuelup.js:138-145`). The tests lock this in
(`tests/fuelup.test.mjs:286-294`). With counters reset at every fill-up:
- The next reading lower than 17:38 finds no "previous" fill-up, so you get no estimate.
- A higher one is compared with an unrelated old fill-up. For example, 20:00 next time would report "2:22 engine hours
  since the last fill-up".
- Miles come out null (a lower trip reading) or as the difference of two unrelated trips.

The question itself also invites the wrong number: "What was the mileage **(odometer)** at this fuel-up?"
(`fuelup.js:87`). The website, meanwhile, assumes it is the trip counter (`intervals.ts:3`). If the truck's total
odometer is ever typed (e.g. 512,345), the bot accepts it (it allows up to 5,000,000, `fuelup.js:219`). The website
then ignores it, flagged as trip-miles-bad.
**Fix:** ask "Trip miles since the last fill-up (dash trip counter)" and "Trip engine hours". Use the readings as they
are (no subtraction): driving = miles ÷ mph, idle = engine − driving. Reject values over about 3,000 mi in the bot,
right when they are typed.

### B3. Your trip miles are lowered 4.35 % before every MPG, without a label (High for trust; Medium for maths)
`milesOdometer = tripDash × 33/34.5` (`intervals.ts:82`, `config.ts:616`). The factor comes from one milepost check.
It agrees with the speedometer check (75 indicated = 71.5 real), so the **ground** miles are probably right. But:
- Every measured MPG the app shows is 0.28–0.30 below what the truck's own numbers give (6.04 vs 6.32).
- The fill-up table's "**Trip miles**" column shows **979** where you typed **1,024** (`tripTables.ts:27`). The Fill-ups
  list says "1,024 mi since last fill-up" (`fillups.ts:113`), and the chart tooltip on the same page says "979 mi on
  149 gal" (`fillupCharts.ts:17`).
- Fuel tax (IFTA), the fuel card and the dash all work in odometer miles. 6.04 can't be checked against any of them.

**Fix:** show the truck-number MPG (trip miles ÷ gallons) as the headline everywhere, labelled "by the truck". Show the
ground-mile figure only where it is compared with GPS or the model, labelled "ground". Show the typed miles exactly as
entered.

### B4. Planning MPG is hard-coded and about 18 % too optimistic (High, money)
- Deadhead fuel = deadhead miles ÷ **7.75** (`config.ts:491`, `fuelEstimate.ts:240`).
- Compare tolls uses **7.5** (`config.ts:393`), a second MPG setting separate from the truck settings.
- "Typical MPG" defaults to **7.75**, from an old trip at 8.1 dash mpg (`truck/config.ts:17-21`).
- Saved load estimates set `idleGallons: 0` (`fuelEstimate.ts:262`). There is no idle at all, and your data shows
  about 49 % idle time.

Your measured average is 6.38 ground (6.67 truck). At 7.75, deadhead and toll maths assume **18 % less fuel** than the
truck burns. Saved load estimates also miss idle entirely.
**Fix:** one MPG source of truth: the rolling average of trip-mile intervals (say the last 10, gallon-weighted), with
the settings value only as a fallback before there are any. Use it for deadhead, tolls and the chart line. Add an idle
allowance to load estimates from the measured idle share.

### B5. GPS-coverage gating throws out your real numbers (High)
An interval is `usable` only with ≥ 90 % track coverage **and** exact times on both fill-ups (`intervals.ts:113`). With
trip miles, coverage = GPS miles ÷ trip miles (`intervals.ts:92`). Only `usable` intervals reach:
- the Day "Fuel" tile (`modelTotals.ts:125` → `dayScreen.ts:32`), which otherwise shows the **model** as ≈;
- the week's measured MPG (`insights.ts:150`);
- the scaling of per-load fuel to measured gallons (`modelTotals.ts:76`);
- calibration (`calibRows.ts:16`).

So if the phone misses one tenth of a leg, the measured MPG from your trip miles and gallons disappears from those
views. A date-only fill-up (rows 1 and 3, both from receipts or the statement) also makes both its intervals unusable.
**Fix:** split the verdict in two. The **MPG** is valid whenever trip miles and gallons are good. Only the *breakdown*
(idle / terrain / wind) and the calibration need the track.

### B6. "Measured" per-load fuel can be pure model (High, money)
`loadInsights` returns `gal = loaded.parts.total + deadhead` (`insights.ts:183`). That is the model scaled only where a
usable interval exists. `measuredShare` is worked out but not checked. `writeMeasured` stores every load
(`tripController.ts:373`). `loadMoney` then prefers it over the saved estimate and labels it `fuelSource: 'measured'`
(`ledger.ts:71-74`). A load driven with no usable interval (B5) shows modelled fuel as "measured".
**Fix:** label it "measured" only when `measuredShare` ≥ about 0.8. Otherwise show "modelled" and the share.

### B7. Model vs measured is skewed by missing track (Medium)
The model's gallons for an interval add up **only the tracked segments** (`modelTotals.ts:47-60`, `calibRows.ts:17`).
The measured gallons cover the **whole** interval. At the minimum allowed coverage (90 %), the scale factor `k`
(`modelTotals.ts:78`) is up to 11 % too high. That error flows into:
- the "model is x % under the fill-up" figure;
- the per-load fuel (B6);
- the calibration, which learns a truck that burns more than it does.

**Fix:** scale the modelled gallons by trip miles ÷ GPS miles (or model the gaps) before comparing.

### B8. Unknown idle gets spread over driving (Medium)
Stops whose engine state is unknown add 0 idle (`modelTotals.ts:58-59`). When the interval is scaled to the measured
gallons, every part gets the same factor (`scaleParts`, `modelTotals.ts:84`). So missing idle fuel turns up as extra
"terrain", "wind" and "speed" fuel in the waterfall and in the weekly sentence. Engine hours (B1) would close the gap.

### B9. Every fill-up is assumed to fill the tank (Medium)
"Consecutive fill-ups, all full fills" (`intervals.ts:1, 80`). The bot never asks. Row 2 (19.95 gal at $4.99 in
Bloomsburg) looks like a top-up. If trip miles had been typed around it, the interval ending there would read
absurdly high and the next one low. **Fix:** add a "Tank full? Yes / No (partial)" step to the bot. Add a partial fill's
gallons to the next full fill's, and don't reset the trip miles there.

### B10. A "Now" fill-up's day depends on which clock reads it, which risks double gallons (Medium, live risk)
- The bot dates a Now fill-up on the **New York** clock (`settlements.js:62`, `TIMEZONE`).
- The website dates it on **the device's** clock (`fillups.ts:64-68`, used by `settled.ts:42`).
- The fuel card dates it on **the station's** clock.

Row 7 was 11:09 PM in Salt Lake City: **Dec 11** for the card, **Dec 12** for the bot. When its statement is added,
`sameFill` won't match (`settlements.js:67`). The bot will add a second 77.88 gal transaction (`settlements.js:100`).
That doubles the fuel in that interval and in the week. **Fix:** match a Now fill-up by the local date at its
coordinates (or the truck's time zone that day), or allow ±1 day when the gallons agree within 1.

### B11. Typed times are read in different zones (Low)
The bot reads a typed time like "3:45 pm" on the New York clock (`fuelup.js:236`, README). The website reads the stored
wall-clock time in the zone where the truck was that day, or in the device's zone (`fillupLink.ts:11-25`). A fill-up
typed in Mountain time can land 2 h off. That moves which GPS miles fall in the interval and how stops are linked. It
doesn't change trip-mile MPG.

### B12. The "Typical MPG" setting does nothing, or the wrong thing (Low)
In the default mode it "fits nothing" (`truckSettings.ts:94-102`, `calibration.ts:24`). It only draws the dashed line on
the chart. Switching on "flat-road reference" feeds that same number, defined in the hint as "trip MPG **including stops
and idle**" (`truck/ui/settingsPanel.ts:33`), into a steady flat-road calibration (`calibration.ts:26`). That treats idle
and stop-and-go fuel as air drag and rolling resistance.

### B13. A saved load's MPG reads like a fact (Low)
"Trip MPG: x mpg, Saved with the load" (`fuel/savedMetrics.ts:16`) is the model's estimate, frozen when it was calculated
(`fuelRecord.ts:86`). It mixes mapped loaded miles with the load board's deadhead miles. Label it as an estimate.

### B14. Calibration will take a long time to arrive (design note)
It needs **15** good intervals (`config.ts:680`). Each must have ≥ 90 % track, exact times, weather, grades and matched
load weights, and be within 40 % of the uncalibrated model. Your trip-mile intervals alone could already correct the
overall level (one multiplier) long before the 6-way fit is possible.

---

## 5. Recommended order of fixes

1. **Bot questions** (B2, B9): "Trip miles since last fill-up", "Trip engine hours", "Tank full?". Fix `engineEstimate`
   for reset counters and update its tests.
2. **Your numbers first** (B3, B5): truck-number MPG as the headline; trip miles + gallons valid without GPS; show the
   miles you typed.
3. **Use engine hours** (B1, B8): carry `engineMinutes` to the website; idle hours per interval = engine − driving.
4. **One learned MPG** (B4): a rolling measured MPG replaces 7.75 / 7.5 for deadhead, tolls and the reference line;
   add idle to load estimates.
5. **Honest labels** (B6, B13): "measured" only when it is.
6. **Model comparisons** (B7): correct for track coverage.
7. **Day matching** (B10, B11): station-local day for matching statements, one zone rule for typed times.

## 6. Resolutions (2026-12-12, after the owner's answers)
- **B1, B8 — fixed.** The website reads trip engine hours. Idle = engine hours − track driving − untracked trip miles at the running average speed. It settles unknown stops and counts off-track idle (`src/trip/engineHours.ts`).
- **B2 — suggested, not changed** (owner to decide). See the end of this section.
- **B3 — kept, by the owner's rule.** The dash reads 4.35 % high. The exception is the map-measured 1,024 mi (`TRIP.link.groundTripMilesIds`).
- **B4, B12 — fixed.** Planning MPG comes from the newest 10 ordinary fill-up intervals: 6.52 ground mpg today (`src/fuel/measuredMpg.ts`). The toll MPG is a read-out.
- **B5 — suggested, not changed.** See below.
- **B6 — fixed.** "Measured" only with ≥ 80 % fill-up-backed gallons, otherwise "modelled".
- **B9 — fixed.** Partial fill-ups: the bot's "19.95 partial", plus Bloomsburg listed in config.
- **B10, B11 — fixed.** Each fill-up has its own time zone (bot and website). Typed times are read in the fill-up's zone.
- **Trip miles, gallons and engine hours are never doubted.** Out-of-the-ordinary rules flag the fill-up record instead: MPG < 4.5 or > 11, track miles > trip miles + 5 %, or a small fill-up (< 40 gal) not marked partial with no MPG.
- **Bot question** now asks for "trip miles" and "trip engine hours".

**Suggestion for B2 (bot `engineEstimate`).** Use the fill-up's own readings, since both counters are reset at every fill-up:
- driving h = trip miles × 33/34.5 ÷ running average mph;
- idle = trip engine hours − driving.

Drop `previousWithHours` and the subtraction.

**Suggestion for B5 (coverage gate).** Split the verdict:
- Trip-mile MPG is always shown and used (day, week, per-load fuel scale), whatever the GPS coverage.
- Only the per-segment breakdown and the calibration need ≥ 90 % track.
- With a gap, scale the model's gallons by trip miles ÷ track miles before comparing, so the missing stretch is not read as model error.
