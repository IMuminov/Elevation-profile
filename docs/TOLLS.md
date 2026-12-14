# Toll estimates

The planner shows **estimated tolls** for each candidate route, together with fuel cost and a cost comparison.
Rates come only from official published tariffs. A charge that cannot be priced from a verified tariff is shown as
"Rate unavailable". It is never shown as $0, and a route with such a charge is never ranked by cost.

## How a route is priced

1. **Router flags.** The truck router (FOSSGIS Valhalla, `directions_type: 'maneuvers'`) marks which maneuvers use
   a toll road, with their street names and the signed exit where the route leaves. `src/routing/trip.ts`
   (`tollRunsOf`) turns these into continuous *toll runs* (coordinate index ranges). The map shows them in amber at
   once, before any tariff is loaded.
2. **Tariffs, loaded lazily.** `src/tolls/load.ts` reads `public/tolls/index.json` and fetches only the regional
   files whose bounding box overlaps the routes. Nothing is precached: the service worker caches a region file
   (`ep-tolls`, stale-while-revalidate) the first time a route needs it.
3. **Matching** (`src/tolls/match.ts`):
   - *Ticket roads* (turnpikes). A charge runs from the interchange nearest the start of the run to the signed exit,
     or else to the interchange nearest its end. Interchanges merely passed are ignored. A ticket split over
     several runs less than 8 km apart counts once. A single interchange hit counts only if the street names
     match the facility.
   - *Charge points* (bridges, tunnels, gantries). These are charged only when the route crosses the point within
     250 m and within ±60° of the charged direction. Driving under the point, on a parallel road or the other way
     costs nothing. A flagged approach that stops short of the point is listed as "No charge".
   - *Unidentified.* A flagged stretch longer than 1 km that matches no facility on record is listed with
     "Rate unavailable".
   - A route the router calls toll-free is checked against the tariffs (`checkTollFree`). It is reported as "No
     tolls" only if one tariff region covers the whole route.
4. **Prices** (`src/tolls/tariff.ts`). The rate version in force at the estimated time of entry is chosen. The
   entry time is the departure time plus the share of the route's duration up to that point. The payment column
   depends on the payment method, the issuing agency and the time bands, for example NJ E-ZPass off-peak. An
   expired or missing version, a pending facility or a missing interchange pair gives `amount: null`.
5. **Comparison** (`src/tolls/economics.ts`, `src/tolls/rank.ts`):
   - Fuel = miles ÷ MPG × diesel price.
   - Trip = fuel + tolls.
   - Net savings = selected trip − alternative trip.
   - Break-even extra miles = toll saved × MPG ÷ diesel price.

   When at least two routes are fully priced, the cheapest is labelled "Lowest estimated cost among the routes
   compared". With one side unpriced, only a provable bound is given: "saves at least $X" or "costs at least $X
   more". Otherwise the difference is shown as unknown.

Default inputs: 5 axles, E-ZPass (issuer "other"), departure now, diesel $4.00/gal, 7.5 MPG. The inputs are stored
in `localStorage` (`ep:tolls:v1`), except the departure time, which is per trip.

## Candidate routes

The standard truck request asks for up to 2 alternates on long two-stop trips. If the trip is at least 80 km long
and any route has a toll run, one extra request with `exclude_tolls: true` is sent:

- It goes out after the first routes are on screen.
- It keeps the public server's one-request-per-second spacing (1.1 s).
- It uses the same abort controller, so changing the stops cancels it.
- Its result is dropped if it matches a listed route (distance within 0.3 % and time within 1 %).
- At most 4 routes are kept in total.

A failure leaves the standard routes in place.

## Coverage (2026-12-09)

The inventory is FHWA *Toll Facilities in the United States*, Table T-1: 298 facilities (`docs/tolls-coverage.json`,
one row per facility with its status).

| Facility | FHWA rows | Status | Tariff | Directions |
| --- | --- | --- | --- | --- |
| Ohio Turnpike | 196 | verified | 2026 (official calculator logic), 2027 and 2028 (parsed from the official schedule-of-tolls PDFs): classes 2–7 (axles), cash, E-ZPass, V-Toll, plate | both; barrier tolls at Westgate (4) and Eastgate (239) plus the ticket between 49 and 211 |
| Pennsylvania Turnpike (mainline, Western, Eastern, NE and Delaware River extensions) | 208–212, 132 | verified | 2026 (from 2026-01-04) and 2027 (from 2027-01-03 12:00) schedules, high-profile 2H–7H, E-ZPass and Toll By Plate | directional pairs, e.g. Delaware River Bridge 43 → 2 $248.60, 2 → 43 $249.81 (5H E-ZPass) |
| New Jersey Turnpike (incl. Newark Bay and Pearl Harbor Memorial extensions) | 150–152 | verified | 2026 classes 2–6 (7 axles pay class 6): peak E-ZPass, NJ E-ZPass off-peak, cash/mail | both; time bands by time of entry (America/New_York) |
| Holland Tunnel | 124 | pending | not verified | New York-bound only; the NJ-bound approach is recognised as "No charge" |
| 288 other facilities | — | pending | not loaded | — |

### Coverage by part

<!-- coverage:start (generated by scripts/tolls/build.mjs; do not edit) -->
Generated 2026-12-14 from `docs/tolls-coverage.json`: 306 rows (298 FHWA T-1, 8 additions).

| Part | Rows | verified | pending | trucks-prohibited | local | out-of-scope |
| --- | --- | --- | --- | --- | --- | --- |
| P0 | 10 | 10 |  |  |  |  |
| T1-A | 15 |  | 15 |  |  |  |
| T1-B | 7 |  | 7 |  |  |  |
| T1-C | 9 |  | 9 |  |  |  |
| T1-D | 18 |  | 18 |  |  |  |
| T1-E | 14 |  | 14 |  |  |  |
| T1-F | 12 |  | 12 |  |  |  |
| T1-G | 17 |  | 17 |  |  |  |
| T1-H | 11 |  | 11 |  |  |  |
| PROHIB | 23 |  | 23 |  |  |  |
| T2-A | 12 |  | 12 |  |  |  |
| T2-B | 16 |  | 16 |  |  |  |
| T2-C | 22 |  | 22 |  |  |  |
| T2-D | 13 |  | 13 |  |  |  |
| T2-E | 12 |  | 12 |  |  |  |
| T2-F | 16 |  | 16 |  |  |  |
| T3 | 34 |  |  |  | 34 |  |
| OUT | 45 |  |  |  |  | 45 |
| **All** | **306** | **10** | **217** | **0** | **34** | **45** |

Facilities with a status other than pending:

- `nj-turnpike` (verified): FHWA/addition rows 150, 151, 152
- `pa-turnpike` (verified): FHWA/addition rows 132, 208, 209, 210, 211, 212
- `ohio-turnpike` (verified): FHWA/addition rows 196
<!-- coverage:end -->

Values checked against the official calculators or schedules (fixture tests in `tests/unit/tollTariff.test.ts` and
`tests/unit/tollMatch.test.ts`):

- NJ 14 → 14C, class 5: peak $14.29, NJ off-peak $13.58, cash $15.70.
- PA 2 → 247 (5H, E-ZPass): $168.05.
- PA 95 → 74: $15.20.
- PA 43 → 2: $248.60; PA 2 → 43: $249.81.
- Ohio 239 → 218, class 5 E-ZPass: $9.25.

## Refreshing the tariffs

```bash
node scripts/tolls/build.mjs --refresh
```

- Needs `curl` and `pdftotext` (poppler-utils). Downloads are cached in `.cache/tolls/` (git-ignored).
  Without `--refresh`, the cached copies are reused.
- Sources and effective dates live in `scripts/tolls/sources.mjs`. When an operator publishes a new schedule, add a
  version there with its `from`/`to` dates, run the build, check the values against the operator's calculator, and
  update the fixture tests.
- The build writes:
  - `public/tolls/<region>.<date>.json`: compact rates, where `rates[entry][exit]` is a flat cents array ordered
    pay-major × axles, and `-1` means no published rate;
  - `public/tolls/index.json`;
  - `docs/tolls-coverage.json`.

  Region files are versioned by name, so caches never mix old and new tariffs.
- Then run `npm test -- --run`. The fixture tests fail if a parsed value drifts from the official examples.

## Known limitations

The plan to cover all 48 states is `docs/TOLLS_NATIONWIDE_PLAN.md` (tiers in `docs/tolls-tiers.json`).


- Only Ohio, Pennsylvania and New Jersey Turnpike tariffs are verified. Every other facility (288 FHWA rows,
  including the Holland Tunnel, Port Authority crossings, the Garden State Parkway, the Indiana Toll Road and the
  New York Thruway) shows "Rate unavailable".
- **New Jersey 2026 rates end on 2027-01-01.** Its 2027 schedule is published but not parsed yet, so trips from
  that date show NJ charges as "Rate unavailable" (status *expired*) until the next refresh. Ohio has 2026–2028.
- **Indiana Toll Road is not covered yet.** Its official rate page is behind a bot challenge, so no verified rate
  table has been loaded; its charges show "Rate unavailable".
- The router flags part of **I-78 Express** west of NJ Turnpike interchange 14 as tolled. It matches no facility,
  so routes using it stay "unidentified / rate unavailable" rather than $0. This is most likely an OpenStreetMap
  tagging issue.
- Ohio interchange positions come from official mileposts placed along a centreline traced once with Valhalla.
  The error is about 0.5 mi. Matching uses a 2 km tolerance.
- NJ rule not modelled: leaving at 18W and 19W within 20 minutes charges only the 18W toll. Both are listed
  separately.
- Entry times are estimated from the route's average speed, so a trip near a time-band boundary may get the other
  band's rate.
- The OSRM and OpenRouteService providers give no toll data. Their routes show "Toll data unavailable".
- A mixed route (tolls on part of the trip, avoided elsewhere) is not requested. The comparison covers the routes
  the router returns plus one toll-avoiding candidate.
