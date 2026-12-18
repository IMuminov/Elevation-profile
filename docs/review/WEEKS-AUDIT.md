# Weeks and trips: audit on the real data (Part 13)

`docs/WEEKS_TRIPS_PLAN.md` §9 Part 13. The work model was run on the owner's own data in the app on his device
(Weeks → Data → Audit, 2026-12-13 17:00 UTC) and the report pasted back. **No real figure is in this file**: trips are
T1…T7 in order, differences are percentages.

The data: 7 trips over 2 weeks (2026-11-30, settled; 2026-12-07, the current week), no undated load.

## 1. Invariants

| | Result | Notes |
|---|---|---|
| I1 Tiling | ok, 28 spans | phases and gaps touch from the first trip's start to now |
| I2 Fuel conserved | ok, 6 closed intervals | |
| I3 One week | ok, 14 trips and gap pieces | |
| I4 Sums | ok, 11 sums | 2026-11-30's work-view sums skipped: T2 has no net (finding F3) |
| I8 Two views, one net | ok, 1 week | 2026-11-30 skipped: T2 has no net (F3) |

Every invariant holds on the real data. Everything below is about **inputs and coverage**, not arithmetic.

## 2. Sources

| Figure | Sources over the 7 trips |
|---|---|
| Arrived at / left the shipper | board 6, none 1 (T2) |
| Arrived at / left the receiver | board 5, GPS 2 |
| Loaded miles | board 6, planned route 1 (T7) |
| Weight | assumed 6, scale 1 |
| Fuel method | miles 5, model 1, none 1 (T2) |
| Week | pickup date 4, statement 3 |

No moment came from the bot's buttons: they went live the same day. **No pickup was matched to a recorded stop** (F4),
although T6 and T7 were fully recorded.

## 3. Findings and fixes

| # | Found | Cause | Fix |
|---|---|---|---|
| F1 | The week's GPS and dash miles are `—` on every week, with or without a recording | Never built: Part 3 left `Week.miles.gps` and `dash` null for later parts and no part filled them | `work/weekMiles.ts`: GPS = the trips' loaded phases + the week's gap pieces, only when each is closed and covered ≥ 90 % (a part sum would read as miles the track lacks); dash = Σ of the week's fill-up trip miles as ground miles, `—` when a fill-up has none. The Week screen says why a row is `—` |
| F2 | The current week's carrier miles read +0.0 % | For a week without a statement `truckMiles` is loaded + empty again: the check compared the figure with itself | `Week.miles.carrier` is the statement's only; else `—` "no statement yet" |
| F3 | T2 (closed, settled week) has no shipper time from any source: a zero-length trip, so no fuel, no net, and its week has no work view; its loaded driving and fuel fell into "between loads" (against R1/R2) | §3.1: "a phase with no evidence has zero length" | A fifth source for *left the shipper* (`anchors.ts`): arrived at the receiver − the loaded miles at the running speed (55 mph), `assumed≈`, with a warning on the trip ("Tap Picked up in the bot, or correct the pickup time"). Logged in DECISIONS |
| F4 | 0 of 7 pickups and 5 of 7 deliveries not matched to a recorded stop, also on T6 and T7 (100 % recorded) | Found in the code: the load-place lookup took the geocoder's first hit without checking its state (the Map's route already checks it: "a street number alone must never pull a stop into another state"); a shipper put on a same-named street elsewhere is never within the 3 km link radius. Not yet proven on the real data | `trip/loadPlaces.ts` takes the first hit in the stop's state; the kept lookups (`ep:work:places:v1`) are dropped so every address is looked up again; each place says which query found it. The audit gained **Stops matched to loads**: per pickup and delivery, found by street / city / ZIP, the stops around the appointment and the nearest one's distance and time |
| F5 | T6: GPS +16 % against the board's loaded miles, recording 100 % | Most likely F4: with no stop matched, the loaded phase runs from the pickup appointment's end; when the truck was still on its way to the shipper then, deadhead is counted as loaded | Expected to go with F4; to check on the next run |
| F6 | The settled week (2026-11-30): the carrier's truck miles are +46 % against loaded + empty; empty miles are only 1 % of the week | Open. Candidates: the deadhead to T1 is counted nowhere (no gap before the first trip in the app); T2's loaded driving sat in a gap whose empty miles are the statement's (F3); the carrier's pay week is not the model's | Re-check after F3/F4 on the next run |

## 4. What only better input can fix (§8)

- **Weight**: assumed on 6 of 7 trips. Tap ⚖️ Weight in the bot whenever the truck is scaled.
- **Picked up / Delivered**: no tap yet (the buttons went live the same day). Each tap replaces an appointment time and
  would have given T2 its pickup (F3).
- **Dash trip miles** at every fill-up (and reset the counter): the week's dash column (F1) is `—` while one fill-up
  of the week lacks them.
- **T1's fuel** is 10 % measured: it began before the first full fill-up in the app. It does not get better; later trips
  are 100 %.
- **T7's loaded miles** are the planned route's: the load board gave none.
- **Recording**: T1–T5 have no GPS miles for the loaded phase; the Trip Logger phone on power and running.

## 5. Second run (2026-12-13 17:14 UTC)

| | Result |
|---|---|
| Invariants | all hold; I4 17 sums and I8 2 weeks, **nothing skipped**: both weeks have a work view now |
| F3 (T2) | fixed: its shipper moments are `assumed`, it has fuel (100 % measured) and a net |
| F1, F2 | GPS `—` on both weeks (T1–T5 not recorded), dash `—` (a fill-up without trip miles), carrier only on the settled week: as intended |
| F5 (T6) | GPS −1.0 % against the board, 96 % covered (+16 % before) |
| F6 | unchanged: +46 % on the settled week |
| F4 | **not answered**: every pickup and delivery was "no place", and no stop was matched, the 2 deliveries of the first run included. The model was built before any load address was looked up |

F4's own cause, found from this run:

| # | Found | Cause | Fix |
|---|---|---|---|
| F7 | After the app opens the model has no load place until a whole pipeline pass ends, so no stop is matched in the meantime and every trip falls back to the appointments | `pipeline.ts` kept the places in memory only and made them at the end of a pass, after the truck phone's days were read; the kept lookups (dropped by the F4 fix) were not used before that | At the start of every pass the places are made from the kept lookups, with no network, before any day is read; the model is rebuilt with them |
| F8 | ~40 lookups for 7 loads, 12 a pass, a pass every 5 minutes or more: most loads had no place for a long time; nothing on Weeks said so | One round of lookups a pass | Rounds of 12, 3 s apart, up to 8 in one pass (`WORK.pipeline.geocodeRounds`, `geocodePauseMs`); the chip says "Looking up the load addresses" meanwhile |
| F9 | With more than 8 loads in the recorded days, the others would never get a place | `relevantLoads` keeps at most `TRIP.ui.maxLoadsGeocoded` (8), a limit for one day's view | The pipeline asks for every load of the recorded days |
| — | The audit could not tell "not looked up yet" from "not found" | | The stops around each appointment are counted from the load's own times when it has no place; a report with no place at all says to wait for the chip and copy again |

## 6. Third run (2026-12-13 18:02 UTC)

The places were there. T1–T4: no place and no recorded stop around them (no recording on those days: input, §8).

| Load stop | Found by | Nearest recorded stop around the appointment |
|---|---|---|
| T5 pickup | street | none recorded within ±24 h |
| T5 delivery (matched) | street | 1.3 km, 15 h after the window |
| T6 pickup | city | 9.3 km, 1.4 h before the window |
| T6 delivery (matched) | street | nearest a rest stop 0.2 km, 13 h after the window |
| T7 pickup | city | 16 km, 1.4 h off (a fill-up stop) |
| T7 delivery | city | 6.9 km, 1.1 h off |

And T6's GPS went back to +16 % once its delivery came from a matched stop; with the appointment it was −1 % (second run).

| # | Found | Cause | Fix |
|---|---|---|---|
| F10 | Shippers found only by their city were never matched: the stop just before the window was 7–16 km from the city centre | One radius (3 km) for every place, however it was found | First pass: a stop of ≥ 15 min within 4 h of the window and within 8 km (street), 20 km (ZIP) or 30 km (city) of the place, nearest in time then distance (`TRIP.link.loadNearH`, `loadNearRadiusM`, `loadMinDwellMin`) |
| F11 | Deliveries matched to a stop 13–15 h after the window, the night's parking near the receiver: the loaded phase ran on past the real delivery (T6 +16 %) | The only rule was "within 3 km and 24 h, nearest in time + distance": a stop at the address half a day later beat an unloading stop a few km away in the window, which was outside 3 km | The first pass above is in time first; the old rule stays only as a fallback (a late truck) |
| — | The audit showed the nearest stop even when another one was matched | | It shows the matched stop and every stop's length |
| — | The trips e2e "geocoder down" reached the real ZIP service | `api.zippopotam.us` not mocked | Mocked down with the rest |

## 7. The owner on miles (2026-12-13)

The weekly statement's loaded and empty miles are not accurate: the app no longer uses them. The loads' own miles and
deadhead (sent to the bot, zip to zip) are accurate and come first, then the truck route, then the GPS. The per-mile
truck mileage charge is taken as correct. So F6 changes meaning: the settled week's "empty share 1 %" came from the
statement's empty miles; the next run shows the week on the loads' deadhead, against the carrier's charged miles.

## 8. Next

Run the audit again once this is live (the addresses are looked up again in the background: let the pipeline finish,
the chip on Weeks, before copying). Check F4 in the new section (found by *street*, nearest stop under 3 km), F5 and F6.
