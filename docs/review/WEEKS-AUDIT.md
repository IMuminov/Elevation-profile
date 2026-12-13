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

## 5. Next

Run the audit again once this is live (the addresses are looked up again in the background: let the pipeline finish,
the chip on Weeks, before copying). Check F4 in the new section (found by *street*, nearest stop under 3 km), F5 and F6.
