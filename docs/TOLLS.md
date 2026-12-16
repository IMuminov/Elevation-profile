# Toll estimates

The planner shows **estimated tolls** for each candidate route, together with fuel cost and a cost comparison.
Rates come only from official published tariffs. A charge that cannot be priced from a verified tariff is shown as
"Rate unavailable". It is never shown as $0, and a route with such a charge is never ranked by cost.

## How a route is priced

1. **Router flags.** The truck router (FOSSGIS Valhalla, `directions_type: 'maneuvers'`) marks which maneuvers use
   a toll road, with their street names and the signed exit where the route leaves. `src/routing/trip.ts`
   (`tollRunsOf`) turns these into continuous *toll runs* (coordinate index ranges). A stop placed on a toll road ends
   one leg's run and starts the next one's at the same point; `joinRuns` makes them one run (the truck drives straight
   on: one ticket, not an exit and a re-entry). The map shows them in amber at once, before any tariff is loaded.
2. **Tariffs, loaded lazily.** `src/tolls/load.ts` reads `public/tolls/index.json` and fetches only the regional
   files (`northeast`, `midatlantic`, `midwest`, `southeast`, `florida`, `texas`, `plains`, `west`; only regions with
   facilities exist) whose bounding box, padded by 0.1°, overlaps the routes. Nothing is precached: the service worker
   caches a region file (`ep-tolls`, stale-while-revalidate) the first time a route needs it.
3. **Matching** (`src/tolls/match.ts`):
   - *Ticket roads* (turnpikes). A charge runs from the interchange nearest the start of the run to the signed exit,
     or else to the interchange nearest its end. Interchanges merely passed are ignored. A ticket split over
     several runs less than 8 km apart counts once. A single interchange hit counts only if the street names
     match the facility. An exit sign on a tolled maneuver that stays on the same road (same street name as
     the tolled maneuver before it) is a fork, not an exit: the router signs "exit 41" where the Atlantic City Expressway
     mainline splits.
   - *Charge points* (bridges, tunnels, gantries). These are charged only when the route crosses the point within
     250 m (or the point's own `radiusM`, small for ramp gantries) and within ±60° of the charged direction. Driving under the point, on a parallel road or the other way
     costs nothing. A flagged approach that stops short of the point is listed as "No charge", unless a point the route does cross claims it (crossings are matched first).
   - *Zones* (the NYC congestion relief zone). Charged each time the route enters one of the zone's polygons from
     outside the zone (sampled every 10 m). The gaps between the official polygons are the excluded roadways (FDR
     Drive, West Side Highway): driving on them, or across them from one polygon to another, is not an entry, and a
     route that starts inside is charged only after it leaves and comes back. A stretch inside a polygon shorter than
     60 m is a geometry offset, not an entry. A crossing credit is subtracted when a listed tunnel charge point is
     crossed within 3 km before the route reaches the zone area (or within 3 km after it leaves); the largest one
     applies. Streets the router flags inside the zone belong to the entry's charge (or are "No charge" when the route
     started inside).
   - *Lanes trucks may not use* (kind `lane`, `src/tolls/lane.ts`). Where OpenStreetMap tags a whole carriageway
     `toll=yes` because one of its lanes is an express / HOT lane that bans tractor-trailers, the router flags the
     general lanes too. A flagged stretch that no facility explains and that runs at least 200 m along such a lane's
     line (within 15 m, same direction), and is at most 5 km longer than that overlap, is "No charge" with the
     operator's ban quoted. The lanes are listed by hand (`ops/lane-tolls.mjs`): today the Hampton Roads Express Lane
     at the I-64 High Rise Bridge (X-35). OSM tags cannot find them in general (DECISIONS "Tolls QA-3").
   - *Unidentified.* A flagged stretch longer than 1 km that matches no facility on record is listed with
     "Rate unavailable".
   - *Flagged ramps.* The router flags whole maneuvers, so a free road reached from a tolled exit ramp can arrive
     flagged (NY 17 after Thruway exit 16). When a flagged maneuver starts by taking a signed exit where the route
     leaves a matched ticket road, the ticket ends there and the rest of that maneuver (beyond 3 km of ramp) is
     listed as "No charge" with a note. Signed ramps after which the route comes straight back onto the same road
     (same street name) are a pass-through, not the exit (the router does this at Indiana Toll Road exit 144).
   - *Plaza maneuvers.* For the same reason the maneuver through a ticket road's exit plaza arrives flagged to its
     end (I-78 west of NJ Turnpike 14, I-376 after PA Turnpike 57), and the one through an entry plaza from its start
     (I-70 through Kansas City to the Kansas Turnpike's Eastern Terminal). A flagged stretch from where the route
     leaves a matched ticket road to where the flags end (or from where they start to where it gets on), at most
     45 km (`TOLL_EXIT_TAIL_MAX_M`) and claimed by no charge point or zone, is listed as "No charge" with a note.
   - A route the router calls toll-free is checked against the tariffs (`checkTollFree`). It is reported as "No
     tolls" only if the route lies within the joint extent of the tariff regions it overlaps.
   - Facility status: `trucks-prohibited` shows "Trucks not allowed" and a warning, `local` shows "Local toll, rate
     not tracked", `out-of-scope` is never shown. Published restrictions (weight, height, hazmat) that the default
     truck (80,000 lb, 13 ft 6 in) breaks are shown as a warning on the charge.
4. **Prices** (`src/tolls/tariff.ts`). The rate version in force at the estimated time of entry is chosen. The
   entry time is the departure time plus the share of the route's duration up to that point. The payment column
   depends on the payment method, "My transponder", the issuing agency and the time bands, for example NJ E-ZPass
   off-peak. Issuer rules (`payments.ezpass.issuers`) give transponders from one agency their own columns, optionally
   by time of entry: NY E-ZPass at the Mario Cuomo Bridge pays off-peak, 15-minute shoulder or peak rates (`'*'` = any
   issuer, listed last). Peak bands can be set per weekday (`timeBands.peak.byDay`, e.g. Friday from 19:00). Paying by transponder where the facility does not accept yours (`accepts`) bills the plate rate. An
   expired or missing version, a pending facility or a missing interchange pair gives `amount: null`.
   A version's `pricing` is `fixed` (default), `time-of-day` (columns by time band) or `dynamic`: then `rates` holds
   the published minimum and `ratesMax` the maximum, the charge shows "≈ $min–$max (price varies)" and the route
   total becomes a range.
5. **Comparison** (`src/tolls/economics.ts`, `src/tolls/rank.ts`):
   - Fuel = miles ÷ MPG × diesel price.
   - Trip = fuel + tolls.
   - Net savings = selected trip − alternative trip.
   - Break-even extra miles = toll saved × MPG ÷ diesel price.

   When at least two routes are fully priced, the cheapest is labelled "Lowest estimated cost among the routes
   compared". With one side unpriced or priced as a range, only a provable bound is given (`savingsBounds`: unpriced
   = at least fuel + known tolls; a range = between its minimum and maximum): "saves at least $X" or "costs at
   least $X more". Otherwise the difference is shown as unknown.

Default inputs: 5 axles, transponder payment with E-ZPass (issuer "other"), departure now, diesel $4.00/gal, 7.5 MPG. The inputs are stored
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

## Coverage

The inventory is FHWA *Toll Facilities in the United States*, Table T-1: 298 facilities (snapshot in
`scripts/tolls/data/fhwa-t1.json`), plus facilities FHWA lacks (`X-1`… in `scripts/tolls/data/inventory-extra.json`:
NYC congestion pricing, Elizabeth River Tunnels, RiverLink, SR 99 tunnel, four express-lane systems, the Scudder Falls Toll Bridge and the South Norfolk Jordan Bridge, among others). Notes on
renamed or replaced FHWA rows are in the same file. `docs/tolls-coverage.json` has one row per facility with its
tier, part (from `docs/tolls-tiers.json`), planned and actual status. Statuses: `verified`, `pending`,
`trucks-prohibited`, `local`, `out-of-scope`, and (coverage rows only, no facility) `no-truck-toll`: the operator's
rule means a 5-axle truck is never charged (recorded with the rule in the tier plan's `noToll`, like a ban's `ban`).

| Facility | FHWA rows | Status | Tariff | Directions |
| --- | --- | --- | --- | --- |
| Ohio Turnpike | 196 | verified | 2026 (official calculator logic), 2027 and 2028 (parsed from the official schedule-of-tolls PDFs): classes 2–7 (axles), cash, E-ZPass, V-Toll, plate | both; barrier tolls at Westgate (4) and Eastgate (239) plus the ticket between 49 and 211 |
| Pennsylvania Turnpike (mainline, Western, Eastern, NE and Delaware River extensions) | 208–212, 132 | verified | 2026 (from 2026-01-04) and 2027 (from 2027-01-03 12:00) schedules, high-profile 2H–7H, E-ZPass and Toll By Plate | directional pairs, e.g. Delaware River Bridge 43 → 2 $248.60, 2 → 43 $249.81 (5H E-ZPass) |
| New Jersey Turnpike (incl. Newark Bay and Pearl Harbor Memorial extensions; NJ 495 link, no plaza of its own) | 150–153 | verified | 2026 classes 2–6 (7 axles pay class 6): peak E-ZPass, NJ E-ZPass off-peak, cash/mail | both; time bands by time of entry (America/New_York) |
| NY Thruway (mainline, Berkshire, Niagara, New England; Yonkers, New Rochelle, Grand Island, Harriman, Spring Valley gantries) | 157, 158, 169, 183–188 | verified | 2024 tables to 2027-01-01, 2027 tables after: 2H–7H, NY E-ZPass and non-NY E-ZPass / Tolls by Mail | ticket by entry/exit; gantries one direction each (Spring Valley northbound) |
| Governor Mario M. Cuomo Bridge | 159 | verified | 2026 and 2027: NY E-ZPass off-peak / shoulder / peak by weekday time of entry, non-NY E-ZPass / Tolls by Mail | southbound only (round trip) |
| NY State Bridge Authority: Newburgh-Beacon, Bear Mountain, Mid-Hudson, Kingston-Rhinecliff, Rip Van Winkle | 160, 170–173 | verified | one commercial schedule for all five spans (page undated; dated 2023-05-01): 2–6 axles, E-ZPass (any issuer) and Tolls by Mail; 7 axles = 6 + extra axle | eastbound only (NYSBA toll history); position = span midpoint (OSM) |
| Chicago Skyway | 75 | verified | 2026 and 2027 (from 2027-01-01) tables from the Skyway's toll page: 2–6 axles and "7 or more", peak 4 am–8 pm / off-peak 8 pm–4 am | both (one plaza, one gantry per carriageway) |
| Illinois Tollway (Jane Addams I-90, Reagan I-88, Veterans I-355, Tri-State I-294/I-94/I-80, IL 390) | 72–74, 76, 77 | verified | 2026 truck rates by plaza and the schedule from 2027-01-01 (approved 2026-08-19): small / medium / large (5+ axles), daytime 6 am–10 pm and overnight, I-PASS / E-ZPass, Pay By Plate, Invoice | per plaza: only the directions with a gantry; ramp plazas only when the route uses the ramp. Not placed: 7A, 12A, 303, 304. Unpriced: 3, 6 |
| Indiana Toll Road | 78 | verified | 2027 (from 2027-01-01; also used for earlier dates as an estimate): Class 2–7 = 2–7+ axles; ETC (E-ZPass) and cash; Illinois line ↔ Ohio line published, every other pair estimated by miles; manual source | both directions |
| Kansas Turnpike (21 plazas, 17 Southern Terminal … 217 Eastern Terminal) | 83 | verified | **from 2026-09-01 (cashless):** KTA per-mile rates (3 axles $0.068, 5 axles $0.144 by transponder; plate = twice the transponder toll of each zone) × the billing zone miles of KTA's July 2024 gantry map, summed zone by zone (`ops/kansas.mjs` ZONES); 3 and 5 axles only, other axle counts "Rate unavailable"; "Cash" is billed by plate. Every pair checked against the owner's Class 3 & 5 reference sheet (2026-12-16, 1,680 cells). **2022-02-01 … 2026-09-01:** the KTA cash rate chart (manual source; Class 2–9 = 2–9 axles; cash only) | both directions |
| West Virginia Turnpike (Ghent, Pax, Chelyan plazas) | 288 | verified | 2026 (PDF created 2026-04-10, no printed effective date): classes 5–9 = 2–6+ axles; cash, WV E-ZPass commercial, non-WV E-ZPass; plate pays the cash rate; North Beckley (Route 19) side toll not priced | both directions, each plaza |
| Oklahoma Turnpike Authority: Turner, Will Rogers, H.E. Bailey (with the Norman Spur), Indian Nation, Muskogee, Cimarron, John Kilpatrick, Creek, Chickasaw, Cherokee, Kickapoo, Southwest John Kilpatrick, Gilcrease | 197–206, X-11–X-13 | verified | OTA toll calculator data (rates loaded 2026-11-12): Class 2–5 = 2–5 axles, Class 6 = 6+; PIKEPASS (also K-TAG, TxTag) and PlatePay (cashless); E-ZPass not accepted → PlatePay; Kilpatrick and Creek PlatePay by size, 5+ axles read as "Large" (estimate) | as published, per entry → exit |
| Port Authority of NY & NJ: George Washington (upper level), Goethals, Bayonne, Outerbridge, Lincoln Tunnel | 122, 123, 125, 126, 127 | verified | 2026 (from 2026-01-04): 2–5 axles, 6 axles + additional axles; NY/NJ E-ZPass off-peak / peak / weekday overnight for trucks, Tolls by Mail for every other issuer, plate and cash | New York-bound only; the NJ-bound approach is "No charge" |
| MTA Bridges and Tunnels: RFK (Triborough) | 161 | verified | as the other major MTA crossings | one charge per trip: one point per span, toward Randalls Island |
| MTA Bridges and Tunnels: Bronx-Whitestone, Throgs Neck, Verrazzano-Narrows, Queens Midtown Tunnel, Hugh L. Carey Tunnel, Marine Parkway, Cross Bay | 162, 163, 164, 165, 166, 176, 177 | verified | 2026 (from 2026-01-04): 2–5 axles, 6+ axles one flat charge; NY (NYCSC) E-ZPass, Tolls by Mail for every other issuer, plate and cash | both directions (one charge point per carriageway) |
| Garden State Parkway (south of Interchange 105) | 154 | verified | 2026 classes 2–6 (7 axles pay class 6): E-ZPass, NJ E-ZPass truck off-peak, cash / Toll By Mail; barrier plazas and tolled ramps | barriers one direction each (Toms River both, half rate); ramps the listed movements (NE, SX …); positions from OSM booths |
| Garden State Parkway north of Interchange 105 | — | trucks-prohibited | heavy trucks (10,000 lb+) banned (NJTA schedule footnote) | five barrier plazas, both directions |
| Atlantic City Expressway | 155 | verified | 2026 (all-electronic from 2026-01-04), from SJTA's calculator data: Class 17 (2-axle dual), 3, 4, 5 (5+ axles); E-ZPass, Toll By Plate | ticket by first and last gantry (entry/exit), both directions |
| NYC Congestion Relief Zone (Manhattan south of and including 60th Street) | X-1 | verified | TBTA CBD charges, phase 1 (from 2025-01-05), phases 2 (2028) and 3 (2031) as estimates until their day is announced: single-unit (2 axles) and multi-unit trucks (3+), E-ZPass peak / overnight, Tolls by Mail peak / overnight; peak crossing credits with E-ZPass | each entry from outside (no daily cap for trucks); official MTA geofence, FDR Drive and West Side Highway excluded |
| MassDOT: Ted Williams Tunnel, Sumner and Callahan tunnels, Tobin Bridge | 100, 101, 102 | verified | EZDriveMA tunnel and Tobin table (undated; read 2026-12-14): commercial 2-axle, 3–7 axles; E-ZPass (any issuer), Pay By Plate | both directions (one point per tube or deck); hazmat warning in the tunnels |
| Claiborne Pell Newport Bridge | 218 | verified | RITBA per-axle tolls (from 2021-12-01): E-ZPass $2.00, bill by mail $3.00 per axle | both directions |
| Maine Turnpike | 90 | verified | toll rate charts effective 2021-11-01: Class 2 (2-axle six-tire) – Class 6 (6+ axles); E-ZPass (any issuer), cash (also plate) | ticket by entrance/exit, both directions; trips past exit 103 = the 102 fare (estimate) |
| Massachusetts Turnpike (13 gantries west of the Ted Williams Tunnel) | 103 | verified | owner-saved five-axle reference built from the EZDriveMA calculator (2026-12-14): 5 axles only, E-ZPass and Pay By Plate | gantry `point`s, both directions |
| NH Blue Star, Everett and Spaulding turnpikes (Hampton, Hooksett, Bedford, Dover, Rochester) | 117, 118, 120 | verified | NHDOT schedule effective 2020-01-01 (owner-saved), to 2027-01-01; 2027 schedule not yet loaded (rate unavailable) | barrier `point`s; Hampton side ramp booths; NH E-ZPass vs cash |
| Delaware River Joint Toll Bridge Commission: Trenton-Morrisville, Scudder Falls (I-295), New Hope-Lambertville, I-78, Easton-Phillipsburg, Portland-Columbia, Delaware Water Gap, Milford-Montague | 128, 129, 136–140, X-9 | verified | 2026 (from 2026-01-01): $6.50 per axle E-ZPass (any issuer), $8.00 TOLL BY PLATE; cashless | Pennsylvania-bound only |
| Delaware River Port Authority: Ben Franklin, Walt Whitman, Betsy Ross, Commodore Barry | 130, 131, 141, 142 | verified | from 2024-09-01: trucks $18.00 + $9.00 per additional axle, cash and E-ZPass alike | westbound (to Pennsylvania) only |
| Burlington County Bridge Commission: Tacony-Palmyra, Burlington-Bristol | 134, 135 | verified | undated table (read 2026-12-14): 2–6-axle trucks, +$6.00 per additional axle, cash and E-ZPass alike | Pennsylvania-bound only |
| Delaware Memorial Bridge | 27 | verified | phase I from 2025-04-01 and phase II from 2027-02-01: 2–6 axles, per-axle rate over six; E-ZPass, cash (video tolls at cash) | southbound (to Delaware) only |
| Maryland Transportation Authority: Fort McHenry Tunnel, JFK Memorial Highway (I-95), Hatem, Bay and Nice/Middleton bridges | 93, 94, 95, 96, 91 | verified | one table effective 2021-04-29: 2–5 axles and 6+ (7 axles pay 6+); E-ZPass Maryland, other E-ZPass, Pay-By-Plate (stored), Video Toll (1.5 × base, ≤ +$15) | Fort McHenry both; JFK northbound, Hatem and Bay Bridge eastbound, Nice southbound |
| Baltimore Harbor Tunnel | 92 | trucks-prohibited | over 96 in wide and all doubles banned (MDTA): a 102-in trailer may not use it | — |
| Delaware Turnpike (I-95), Newark Toll Plaza | 28 | verified | from 2025-08-15: 2–6 axles, cash = E-ZPass (any issuer) | both |
| Chesapeake Bay Bridge-Tunnel | 274 | verified | from 2024-01-01: Classes 9–13 (2–6 axles), all payment types alike | both (each one-way crossing) |
| Florida's Turnpike Enterprise: Turnpike mainline (SR 91), Homestead Extension (SR 821), Beachline West, Sawgrass, Veterans, Seminole, Southern Connector Extension, Suncoast, Polk | 46, 49, 50, 54, 56, 57, 61, 63, 64 | verified | FTE region PDFs, each table with its own effective date (2023-07-01 … 2026-08-14): 2–5 axles + additional axle; SunPass (any accepted transponder, E-ZPass included), TOLL-BY-PLATE | every gantry both ways: mainline plazas and tolled ramps (OSM gantries) |
| Mid-Bay Bridge Authority: Mid-Bay Bridge and Walter Francis Spence Parkway (Niceville / Destin) | 32 | verified | owner's transcription of mid-bay.com (the site refuses scripts; no effective date, first read 2026-12-15): 2 axles, 3 axles, + $4.00 (bridge) / $2.00 (parkway) per additional axle: 5 axles $16.00 + $8.00; SunPass, cash (bridge) or Toll-By-Plate; E-ZPass not named, so billed as a plate | bridge plaza booths and parkway gantries, both directions (OSM) |
| Lee County: Sanibel Causeway, Cape Coral Bridge, Midpoint Memorial Bridge | 40, 41, 42 | verified | owner's transcription of leegov.com/tolls/cost (the site refuses scripts; no effective date, first read 2026-12-15): 5 axles $15.00 Sanibel, $8.00 Cape Coral and Midpoint; transponder, or pay-by-plate + $3.00 per toll; the prepaid off-peak discount is not applied | one gantry per bridge, only Fort Myers → Cape Coral / Sanibel (the return trip is free: "No charge"); OSM gantries |
| Henry Hudson Bridge | 175 | trucks-prohibited | parkway: only vehicles authorized on parkways (MTA truck page); NYC DOT bars commercial vehicles from the Henry Hudson Parkway | — |
| Express lanes (FL, VA, GA, NC, Houston, UT, WA, CA): PROHIB rows | see "Confirmed truck bans" below | trucks-prohibited | inventory status only, no charge points (the lanes run beside the general lanes; the router does not use HOV/HOT ways) | — |
| North Texas Tollway Authority: Dallas North Tollway, President George Bush Turnpike, Sam Rayburn Tollway, Chisholm Trail Parkway, 360 Tollway, Addison Airport Toll Tunnel, Mountain Creek Lake Bridge, Lewisville Lake Toll Bridge | 247, 254, 262, 321, X-17, 222, 223, 305 | verified | rate tables effective 2025-07-01 through 2027-06-30: 2, 3, 4, 5 and 6+ axles (7 axles pay 6+); TollTag (TxTag, EZ TAG, K-TAG, PIKEPASS, ExpressToll, SunPass) and ZipCash (twice TollTag; E-ZPass is not accepted, so it is billed ZipCash) | every gantry: main lanes both ways, ramp gantries only when the route uses the ramp (OSM gantries) |
| NETRMA Toll 49 (Loop 49, Tyler, with the Lindale Relief Route) | 261 | verified | NETRMA rate cards 2025 (to 2027-01-01) and 2027 (owner-saved images, transcribed): 2-axle base, 3 = 2×, 4 = 3×, 5 = 4×, 6+ = 5×; transponder (Texas tags) and Pay by Mail (1.5×; E-ZPass billed by mail) | main-lane gantries both ways (5), ramp gantries only when the ramp is used (4 pairs); OSM gantries |
| Central Texas Regional Mobility Authority: 183A Toll, 290 Toll (Manor Expressway), 71 Toll Lane, 45SW Toll, 183 Toll (Bergstrom Expressway) | 256, 331, X-27, X-28, X-29 | verified | CTRMA rates page "effective as of January 1, 2026" (read each refresh; the January CPI step adds a version): 2–6 axles (7 not published); TxTag (Texas tags) and Pay by Mail (E-ZPass billed by mail) | every gantry: main lanes both ways, ramp gantries only when the route uses the ramp (OSM gantries by CTRMA's stick maps; 183A Phase III San Gabriel and Whitewing not yet in OSM) |
| Harris County Toll Road Authority: Sam Houston Tollway (with the Airport Connector), Ship Channel (Tapia) Bridge, Hardy, Westpark, Fort Bend Parkway Extension, Tomball Tollway | 248, 224, 252, 253, 257, X-31 | verified | HCTRA's system map service (what hctra.org/TollRoadMap shows; read each refresh), checked against the owner's captures of hctra.org/TollRates (2026-12-15): 2–7 axles; tag (EZ TAG, TxTag, TollTag; HCTRA's 2-axle EZ TAG discount not modelled) and non-tag (E-ZPass billed as non-tag) | main-lane plazas and gantries both ways; ramp gantries only when the route uses the ramp, ramp points moved along the ramp clear of the main lanes; 5 ramps with no gantry on the map are not charged (Tanner Rd, Cullen Blvd, FM 865) |
| HCTRA Katy Managed Lanes (I-10) | 246 | pending | HCTRA's service lists its six plazas with no rates, and its Katy rate chart does not download from here (part T2-B4) | — |
| SH 130 segments 5–6 (Mustang Ridge to Seguin), SH 130 Concession Company | X-20 | verified | owner's transcription of mysh130.com (the site refuses scripts), 2026-11-11 to 2027-11-11 (rates adjust each November 11): Class D (a vehicle with one trailer: 5–7 axle tractor-trailers) only, 2–4 axles not priced; TxTag and Pay by Mail (E-ZPass billed by mail) | main-lane plazas Skyline and Bluebonnet both ways; six ramp pairs (SH 21, FM 1185, SH 142, SH 80, FM 621, FM 20), one northbound and one southbound ramp each; OSM gantries |
| Camino Colombia (SH 255) | 255 | out-of-scope | tolls ended September 1, 2017 (owner's answer; no TxDOT statement on SH 255 itself) | — |
| TEXpress lanes (LBJ, North Tarrant Express, DFW Connector / SH 114, I-30) | 307, 308, 323, 329 | pending | trucks allowed (Class 16, base × 4) but dynamic with no published maximum: not priced (plan §5.4) | — |
| Colorado express lanes: I-25 Central, US 36, C-470, I-25 North and South Gap, Central 70 | 24, 337, X-8, X-33 | pending | trucks (4+ axles) allowed: CDOT's posted toll + $25.00 per zone; schedules published, but the lanes are optional and the truck router never uses them (`hov=designated` ways): no facility, no charge points | — |
| I-70 Mountain Express Lanes (Idaho Springs – Empire) | X-32 | trucks-prohibited | more than two axles banned (CDOT) | — |
| Hampton Roads Express Lanes (I-64 and I-664 express / HOV lanes) | X-35 | trucks-prohibited | VDOT: trucks with more than two axles may not use the express lanes. Listed as a `lane` facility so the router's flag on the I-64 High Rise Bridge general lanes reads "No charge" | the eastbound High Rise Bridge express lane (OSM way 123061056) |
| Holland Tunnel | 124 | trucks-prohibited | no tractor-trailers or trucks with 4+ axles (Port Authority Truckers' Guide) | — |
| Bay Area Toll Authority: San Francisco-Oakland Bay, Carquinez, Benicia-Martinez, Richmond-San Rafael, Antioch, San Mateo-Hayward, Dumbarton bridges | 8–14 | verified | BATA Resolution 184 (one table per calendar year, 2026 … 2030 from Jan 1): 2, 3, 4, 5, 6, 7+ axles; FasTrak, License Plate Account (+$0.25 from 2027), invoice (+$1.00 from 2027); E-ZPass not read in California → plate rate | one way: eastbound (I-80 east, I-680 north, SR 160 north) at Carquinez, Benicia-Martinez, Antioch; westbound at the other four; positions = OSM plaza gantries |
| Elizabeth River Tunnels (Downtown and Midtown, Norfolk – Portsmouth), Elizabeth River Crossings | X-2 | verified | owner's transcription of driveerc.com (a JavaScript app): heavy vehicles (3+ axles) 2026 and from 2027-01-01, E-ZPass $13.59 / $7.25 (2027 $14.07 / $7.50), Pay by Plate incl. the processing fee; peak 5:30–9:00 a.m. and 2:30–7:00 p.m. Monday–Friday, weekends off-peak; holidays not modelled; 2 axles not priced | both tunnels, both directions (OSM gantries) |
| South Norfolk Jordan Bridge (VA 337, Chesapeake – Portsmouth), United Bridge Partners (private) | X-34 | verified | snjb.net "2026 Standard Toll Rates" (rate card image, transcribed; page read on each build): 3+ axles E-ZPass $7.30 off-peak / $13.60 peak (weekdays 5:30–9:00 a.m., 2:30–7:00 p.m.), 2 axles $3.70; Pay by Mail + $5.50; holidays not modelled. Found in QA-2: the public truck router takes it between Norfolk and Portsmouth | bridge midpoint, both directions (OSM way 47473690, no gantry node) |
| SR 125 South Bay Expressway (SANDAG, San Diego) | 23 | verified | owner's transcription of SANDAG's calculator (2-axle $2.75 FasTrak / $3.50 cash, "effective 06/30/2012") × Caltrans' rule (3–4 axles 2×, 5 axles 3×): full length SR 905 ↔ SR 54 only ($8.25 / $10.50 for 5 axles); Pay-by-Plate = cash + $2 (estimate); 6–7 axles and shorter trips "Rate unavailable"; FasTrak, E-ZPass billed by plate | ticket facility: the interchanges are nodes (OSM), so a partial trip stays unpriced |
| Golden Gate Bridge | 15 | verified | from 2026-07-01 (goldengate.org): 2–7+ axles; FasTrak, License Plate Account / One-Time Payment, toll invoice (= cash, none collected) | southbound only, into San Francisco |
| Minnesota E-ZPass lanes (I-35E, I-35W, I-394, with the I-394 reversible lanes) | 113 | no-truck-toll | MnDOT: free for all when signed "open to all traffic"; large trucks (more than two axles, over 26,000 lb) get no E-ZPass tag, so they cannot use the lanes when tolled (peak hours; the I-394 reversible lanes whenever open). No facility, no charge points: the lanes run beside the general lanes, and the router keeps trucks off them (I-394, I-35W, I-35E routes recorded) | — |
| Route 91 Express Lanes | 18 | trucks-prohibited | "Can large trucks or vehicles towing trailers use the Express Lanes? Unfortunately, no." (91 Express Lanes FAQ) | — |
| The Toll Roads (TCA): Eastern (SR 133, 241 north of the 133, 261), Foothill (SR 241 south), San Joaquin Hills (SR 73) | 19, 20, 21 | verified | rate card "Rates effective July 1, 2026" (owner-saved PDF, parsed): two-axle, three and four-axle, five or more axles; FasTrak account by weekday time band and direction, one weekend rate; Non-Account (= peak rate, E-ZPass billed here) | main-line plazas both ways (Orange Grove, Windy Ridge, Irvine Ranch, Tomato Springs, Oso Bridge, Catalina View), priced ramps only when used; OSM gantries (3 priced ramps not in OSM yet) |
| SR 125 South Bay Expressway | 23 | pending | rates only in SANDAG's calculator: part T2-D3, owner download | — |
| other facilities | — | pending | not loaded | — |

### Coverage by part

<!-- coverage:start (generated by scripts/tolls/build.mjs; do not edit) -->
Generated 2026-12-16 from `docs/tolls-coverage.json`: 333 rows (298 FHWA T-1, 35 additions).

| Part | Rows | verified | pending | trucks-prohibited | local | out-of-scope | no-truck-toll |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P0 | 10 | 10 |  |  |  |  |  |
| T1-A | 15 | 15 |  |  |  |  |  |
| T1-B | 7 | 7 |  |  |  |  |  |
| T1-C | 9 | 9 |  |  |  |  |  |
| T1-D | 18 | 17 |  | 1 |  |  |  |
| T1-E | 15 | 15 |  |  |  |  |  |
| T1-F | 9 | 7 | 1 | 1 |  |  |  |
| T1-F2 | 3 | 3 |  |  |  |  |  |
| T1-F3 | 1 | 1 |  |  |  |  |  |
| T1-G | 15 | 15 |  |  |  |  |  |
| T1-G2 | 6 | 6 |  |  |  |  |  |
| T1-H | 9 | 9 |  |  |  |  |  |
| T1-H2 | 1 | 1 |  |  |  |  |  |
| PROHIB | 20 |  |  | 20 |  |  |  |
| T2-A | 12 | 8 | 4 |  |  |  |  |
| T2-A2 | 1 | 1 |  |  |  |  |  |
| T2-B | 9 | 8 |  |  |  | 1 |  |
| T2-B2 | 5 | 5 |  |  |  |  |  |
| T2-B3 | 2 | 2 |  |  |  |  |  |
| T2-B4 | 7 | 6 | 1 |  |  |  |  |
| T2-B5 | 2 | 1 |  |  |  | 1 |  |
| T2-C | 23 | 23 |  |  |  |  |  |
| T2-C2 | 4 | 4 |  |  |  |  |  |
| T2-D | 9 | 8 |  | 1 |  |  |  |
| T2-D2 | 3 | 3 |  |  |  |  |  |
| T2-D3 | 1 | 1 |  |  |  |  |  |
| T2-E | 13 | 9 | 1 | 1 |  | 2 |  |
| T2-E2 | 1 | 1 |  |  |  |  |  |
| T2-F | 9 | 8 |  | 1 |  |  |  |
| T2-F2 | 1 | 1 |  |  |  |  |  |
| T2-F3 | 5 | 4 |  |  |  | 1 |  |
| T2-F4 | 1 |  |  |  |  |  | 1 |
| T2-F5 | 1 | 1 |  |  |  |  |  |
| T2-F6 | 5 |  | 4 | 1 |  |  |  |
| T3 | 34 |  |  |  | 34 |  |  |
| OUT | 45 |  |  |  |  | 45 |  |
| QA-2 | 1 | 1 |  |  |  |  |  |
| QA-3 | 1 |  |  | 1 |  |  |  |
| **All** | **333** | **210** | **11** | **27** | **34** | **50** | **1** |

Facilities with a status other than pending:

- `al-montgomery-expressway` (verified): FHWA/addition rows 1
- `al-tuscaloosa-bypass` (verified): FHWA/addition rows 2
- `al-emerald-mountain` (verified): FHWA/addition rows 3
- `bata-bay-bridge` (verified): FHWA/addition rows 8
- `bata-carquinez` (verified): FHWA/addition rows 9
- `bata-benicia-martinez` (verified): FHWA/addition rows 10
- `bata-richmond-san-rafael` (verified): FHWA/addition rows 11
- `bata-antioch` (verified): FHWA/addition rows 12
- `bata-san-mateo-hayward` (verified): FHWA/addition rows 13
- `bata-dumbarton` (verified): FHWA/addition rows 14
- `golden-gate-bridge` (verified): FHWA/addition rows 15
- `tca-eastern` (verified): FHWA/addition rows 19
- `tca-foothill` (verified): FHWA/addition rows 20
- `tca-sjh` (verified): FHWA/addition rows 21
- `sr125-south-bay` (verified): FHWA/addition rows 23
- `northwest-parkway` (verified): FHWA/addition rows 25
- `e470` (verified): FHWA/addition rows 26
- `deldot-i95-newark` (verified): FHWA/addition rows 28
- `deldot-sr1` (verified): FHWA/addition rows 29
- `drba-delaware-memorial-bridge` (verified): FHWA/addition rows 27
- `fl-sunshine-skyway` (verified): FHWA/addition rows 30
- `card-sound` (verified): FHWA/addition rows 31
- `mid-bay` (verified): FHWA/addition rows 32
- `fl-pinellas-bayway` (verified): FHWA/addition rows 33
- `lee-sanibel` (verified): FHWA/addition rows 40
- `lee-cape-coral` (verified): FHWA/addition rows 41
- `lee-midpoint` (verified): FHWA/addition rows 42
- `fl-garcon-point` (verified): FHWA/addition rows 43
- `fl-alligator-alley` (verified): FHWA/addition rows 44
- `gmx-sr836` (verified): FHWA/addition rows 45
- `fl-turnpike` (verified): FHWA/addition rows 46
- `cfx-beachline-east` (verified): FHWA/addition rows 47
- `cfx-sr528` (verified): FHWA/addition rows 48
- `fl-beachline-west` (verified): FHWA/addition rows 49
- `fl-heft` (verified): FHWA/addition rows 50
- `gmx-sr874` (verified): FHWA/addition rows 51
- `thea-selmon` (verified): FHWA/addition rows 52
- `cfx-sr408` (verified): FHWA/addition rows 53
- `fl-sawgrass` (verified): FHWA/addition rows 54
- `gmx-sr112` (verified): FHWA/addition rows 55
- `fl-veterans` (verified): FHWA/addition rows 56
- `fl-seminole` (verified): FHWA/addition rows 57
- `cfx-sr417` (verified): FHWA/addition rows 58
- `fl-western-beltway-c` (verified): FHWA/addition rows 59
- `cfx-sr522` (verified): FHWA/addition rows 60
- `fl-southern-connector` (verified): FHWA/addition rows 61
- `gmx-sr924` (verified): FHWA/addition rows 62
- `fl-suncoast` (verified): FHWA/addition rows 63
- `fl-polk` (verified): FHWA/addition rows 64
- `cfx-sr551` (verified): FHWA/addition rows 301
- `cfx-sr414` (verified): FHWA/addition rows 303
- `gmx-sr878` (verified): FHWA/addition rows 315
- `fl-i4-connector` (verified): FHWA/addition rows 339
- `illinois-tollway` (verified): FHWA/addition rows 72, 73, 74, 76, 77
- `chicago-skyway` (verified): FHWA/addition rows 75
- `indiana-toll-road` (verified): FHWA/addition rows 78
- `kansas-turnpike` (verified): FHWA/addition rows 83
- `lake-pontchartrain-causeway` (verified): FHWA/addition rows 87
- `la1-expressway` (verified): FHWA/addition rows 317
- `maine-turnpike` (verified): FHWA/addition rows 90
- `mdta-nice-middleton-bridge` (verified): FHWA/addition rows 91
- `mdta-baltimore-harbor-tunnel` (trucks-prohibited): FHWA/addition rows 92
- `mdta-fort-mchenry-tunnel` (verified): FHWA/addition rows 93
- `mdta-jfk-highway` (verified): FHWA/addition rows 94
- `mdta-hatem-bridge` (verified): FHWA/addition rows 95
- `mdta-bay-bridge` (verified): FHWA/addition rows 96
- `mdta-i95-etl-so` (verified): FHWA/addition rows 98
- `mdta-icc` (verified): FHWA/addition rows 99
- `massdot-ted-williams-tunnel` (verified): FHWA/addition rows 100
- `massdot-sumner-callahan-tunnels` (verified): FHWA/addition rows 101
- `massdot-tobin-bridge` (verified): FHWA/addition rows 102
- `massdot-turnpike` (verified): FHWA/addition rows 103
- `mackinac-bridge` (verified): FHWA/addition rows 104
- `nh-blue-star-turnpike` (verified): FHWA/addition rows 117
- `nh-everett-turnpike` (verified): FHWA/addition rows 118
- `nh-spaulding-turnpike` (verified): FHWA/addition rows 120
- `nj-turnpike` (verified): FHWA/addition rows 150, 151, 152, 153
- `gsp` (verified): FHWA/addition rows 154
- `atlantic-city-expressway` (verified): FHWA/addition rows 155
- `pa-george-washington-bridge` (verified): FHWA/addition rows 122
- `pa-goethals-bridge` (verified): FHWA/addition rows 123
- `holland-tunnel` (trucks-prohibited): FHWA/addition rows 124
- `pa-bayonne-bridge` (verified): FHWA/addition rows 125
- `pa-outerbridge-crossing` (verified): FHWA/addition rows 126
- `pa-lincoln-tunnel` (verified): FHWA/addition rows 127
- `drjtbc-i-78` (verified): FHWA/addition rows 128
- `drjtbc-delaware-water-gap` (verified): FHWA/addition rows 129
- `drpa-ben-franklin` (verified): FHWA/addition rows 130
- `drpa-walt-whitman` (verified): FHWA/addition rows 131
- `pa-turnpike` (verified): FHWA/addition rows 132, 208, 209, 210, 211, 212
- `bcbc-tacony-palmyra` (verified): FHWA/addition rows 134
- `bcbc-burlington-bristol` (verified): FHWA/addition rows 135
- `drjtbc-trenton-morrisville` (verified): FHWA/addition rows 136
- `drjtbc-easton-phillipsburg` (verified): FHWA/addition rows 137
- `drjtbc-portland-columbia` (verified): FHWA/addition rows 138
- `drjtbc-milford-montague` (verified): FHWA/addition rows 139
- `drjtbc-new-hope-lambertville` (verified): FHWA/addition rows 140
- `drpa-betsy-ross` (verified): FHWA/addition rows 141
- `drpa-commodore-barry` (verified): FHWA/addition rows 142
- `ny-thruway-grand-island` (verified): FHWA/addition rows 157, 158, 185
- `ny-mario-cuomo-bridge` (verified): FHWA/addition rows 159
- `nysba-newburgh-beacon` (verified): FHWA/addition rows 160
- `mta-rfk-bridge` (verified): FHWA/addition rows 161
- `mta-bronx-whitestone-bridge` (verified): FHWA/addition rows 162
- `mta-throgs-neck-bridge` (verified): FHWA/addition rows 163
- `mta-verrazzano-narrows-bridge` (verified): FHWA/addition rows 164
- `mta-queens-midtown-tunnel` (verified): FHWA/addition rows 165
- `mta-hugh-l-carey-tunnel` (verified): FHWA/addition rows 166
- `ny-thruway` (verified): FHWA/addition rows 169, 183, 184, 187, 188
- `nysba-kingston-rhinecliff` (verified): FHWA/addition rows 170
- `nysba-rip-van-winkle` (verified): FHWA/addition rows 171
- `nysba-mid-hudson` (verified): FHWA/addition rows 172
- `nysba-bear-mountain` (verified): FHWA/addition rows 173
- `mta-henry-hudson-bridge` (trucks-prohibited): FHWA/addition rows 175
- `mta-marine-parkway-bridge` (verified): FHWA/addition rows 176
- `mta-cross-bay-bridge` (verified): FHWA/addition rows 177
- `ny-thruway-new-rochelle` (verified): FHWA/addition rows 186
- `triangle-expressway` (verified): FHWA/addition rows 193
- `ohio-turnpike` (verified): FHWA/addition rows 196
- `ota-turner` (verified): FHWA/addition rows 197
- `ota-will-rogers` (verified): FHWA/addition rows 198
- `ota-he-bailey` (verified): FHWA/addition rows 199
- `ota-indian-nation` (verified): FHWA/addition rows 200
- `ota-muskogee` (verified): FHWA/addition rows 201
- `ota-cimarron` (verified): FHWA/addition rows 202
- `ota-kilpatrick` (verified): FHWA/addition rows 203
- `ota-creek` (verified): FHWA/addition rows 204
- `ota-chickasaw` (verified): FHWA/addition rows 205
- `ota-cherokee` (verified): FHWA/addition rows 206
- `bridge-of-the-gods` (verified): FHWA/addition rows 207
- `pa-amos-k-hutchinson` (verified): FHWA/addition rows 214
- `pa-beaver-valley` (verified): FHWA/addition rows 215
- `pa-mon-fayette` (verified): FHWA/addition rows 216, 217
- `pa-southern-beltway` (verified): FHWA/addition rows 311, X-14
- `ritba-newport-pell-bridge` (verified): FHWA/addition rows 218
- `southern-connector` (verified): FHWA/addition rows 219
- `ntta-aatt` (verified): FHWA/addition rows 222
- `ntta-mclb` (verified): FHWA/addition rows 223
- `hctra-ship-channel` (verified): FHWA/addition rows 224
- `ntta-dnt` (verified): FHWA/addition rows 247
- `hctra-sam-houston` (verified): FHWA/addition rows 248
- `hctra-hardy` (verified): FHWA/addition rows 252
- `hctra-westpark` (verified): FHWA/addition rows 253
- `ntta-pgbt` (verified): FHWA/addition rows 254
- `ctrma-183a` (verified): FHWA/addition rows 256
- `hctra-fort-bend-extension` (verified): FHWA/addition rows 257
- `txdot-sh45n` (verified): FHWA/addition rows 258
- `txdot-sh45se` (verified): FHWA/addition rows 259
- `txdot-sh130` (verified): FHWA/addition rows 260
- `netrma-toll-49` (verified): FHWA/addition rows 261
- `ntta-srt` (verified): FHWA/addition rows 262
- `txdot-loop-1` (verified): FHWA/addition rows 263
- `ntta-lltb` (verified): FHWA/addition rows 305
- `ntta-ctp` (verified): FHWA/addition rows 321
- `fbctra-grand-parkway` (verified): FHWA/addition rows 324
- `ccrma-sh550` (verified): FHWA/addition rows 330
- `ctrma-290` (verified): FHWA/addition rows 331
- `adams-avenue-parkway` (verified): FHWA/addition rows 268
- `cbbt` (verified): FHWA/addition rows 274
- `powhite-extension` (verified): FHWA/addition rows 276
- `rmta-downtown` (verified): FHWA/addition rows 277
- `dulles-toll-road` (verified): FHWA/addition rows 279
- `dulles-greenway` (verified): FHWA/addition rows 280
- `chesapeake-expressway` (verified): FHWA/addition rows 281
- `pocahontas-895` (verified): FHWA/addition rows 282
- `wsdot-tacoma-narrows` (verified): FHWA/addition rows 285
- `wsdot-sr520` (verified): FHWA/addition rows 316
- `wv-turnpike` (verified): FHWA/addition rows 288
- `nyc-congestion-relief-zone` (verified): FHWA/addition rows X-1
- `elizabeth-river-tunnels` (verified): FHWA/addition rows X-2
- `riverlink` (verified): FHWA/addition rows X-3
- `wsdot-sr99-tunnel` (verified): FHWA/addition rows X-4
- `drjtbc-scudder-falls` (verified): FHWA/addition rows X-9
- `deldot-us301` (verified): FHWA/addition rows X-10
- `ota-kickapoo` (verified): FHWA/addition rows X-11
- `ota-gilcrease` (verified): FHWA/addition rows X-12
- `ota-southwest-kilpatrick` (verified): FHWA/addition rows X-13
- `ntta-360` (verified): FHWA/addition rows X-17
- `fbctra-fort-bend-parkway` (verified): FHWA/addition rows X-18
- `fbctra-westpark` (verified): FHWA/addition rows X-19
- `sh130-concession` (verified): FHWA/addition rows X-20
- `txdot-sh99` (verified): FHWA/addition rows X-21
- `txdot-sh249` (verified): FHWA/addition rows X-22
- `fl-wekiva` (verified): FHWA/addition rows X-23
- `cfx-sr429` (verified): FHWA/addition rows X-24
- `cfx-sr453` (verified): FHWA/addition rows X-25
- `cfx-sr538` (verified): FHWA/addition rows X-26
- `ctrma-71` (verified): FHWA/addition rows X-27
- `ctrma-45sw` (verified): FHWA/addition rows X-28
- `ctrma-183` (verified): FHWA/addition rows X-29
- `rmta-powhite` (verified): FHWA/addition rows X-30
- `hctra-tomball` (verified): FHWA/addition rows X-31
- `snjb` (verified): FHWA/addition rows X-34
- `hampton-roads-express-lanes` (trucks-prohibited): FHWA/addition rows X-35

Confirmed truck bans without a facility in the app (the operator's rule, checked on the date shown):

- 16 I-15 Value Pricing Project (California): Caltrans HOV Guidelines (Feb 2020), Appendix A, Vehicle Code 22406 / 21654: "trucks with three or more axles, or vehicles with trailers, are not allowed to use the HOV lanes" (SANDAG prints no truck rule of its own) [source](https://dot.ca.gov/-/media/dot-media/programs/traffic-operations/documents/hov/hov-guidelines-2020-a11y.pdf), 2026-12-15
- 18 Route 91 Express Lanes (California): "Can large trucks or vehicles towing trailers use the Express Lanes? Unfortunately, no. The only oversized vehicles allowed on the 91 Express Lanes are motor homes and buses." (91 Express Lanes FAQ, OCTA / RCTC) [source](https://91expresslanes.com/faqs/), 2026-12-15
- 297 I-680 SMART Carpool Lanes (California): "Larger trucks or cars towing a trailer (three or more total axles) may not drive in the express lanes, even if they qualify for carpool." (Alameda CTC); statewide: Caltrans HOV Guidelines (Feb 2020), Appendix A, Vehicle Code 22406 / 21654: "trucks with three or more axles, or vehicles with trailers, are not allowed to use the HOV lanes" [source](https://www.alamedactc.org/programs-projects/expresslanesops), 2026-12-15
- 298 I-880 / SR 237 Express Connector (California): Caltrans HOV Guidelines (Feb 2020), Appendix A, Vehicle Code 22406 / 21654: "trucks with three or more axles, or vehicles with trailers, are not allowed to use the HOV lanes" (VTA prints no truck rule of its own) [source](https://dot.ca.gov/-/media/dot-media/programs/traffic-operations/documents/hov/hov-guidelines-2020-a11y.pdf), 2026-12-15
- 313 I-110 Express Lanes (California): "Trucks are not allowed (other than 2-axle)" (Metro ExpressLanes Toll Policy, Attachment B, amended 2016-01-28); statewide: Caltrans HOV Guidelines (Feb 2020), Appendix A, Vehicle Code 22406 / 21654: "trucks with three or more axles, or vehicles with trailers, are not allowed to use the HOV lanes" [source](https://libraryarchives.metro.net:443/DB_Attachments/BP-Links/policy-2016-01-28-expressLanes-toll-policy.pdf), 2026-12-15
- 338 I-10 Express Lanes (California): "Trucks are not allowed (other than 2-axle)" (Metro ExpressLanes Toll Policy, Attachment B, amended 2016-01-28); statewide: Caltrans HOV Guidelines (Feb 2020), Appendix A, Vehicle Code 22406 / 21654: "trucks with three or more axles, or vehicles with trailers, are not allowed to use the HOV lanes" [source](https://libraryarchives.metro.net:443/DB_Attachments/BP-Links/policy-2016-01-28-expressLanes-toll-policy.pdf), 2026-12-15
- 302 I-95 Express (Florida): "Trucks with three or more axles and trailers are not allowed in the 95 Express lanes unless they are designated as emergency vehicles responding to specific incidents." [source](https://www.95express.com/faq), 2026-12-15
- 340 I-595 Express (Florida): "Only Two-Axle vehicles, and Buses, are allowed on the Express Lanes. No Trucks are allowed." [source](https://i595express.com/), 2026-12-15
- 284 Hood River (Oregon - Washington): "WEIGHT RESTRICTED – Effective March 1, 2024 … 32 tons for Type 3S2 and Type 3-3" (Port of Hood River): a 5-axle tractor-trailer may weigh at most 64,000 lb; lanes 9 ft 4¾ in wide, 14 ft 7 in high. [source](https://www.portofhoodriver.com/hood-river-bridge), 2026-12-15
- 341 IH 45 North (North Freeway) HOV/HOT Lane (Texas): "No trucks with more than two axles or a gross weight capacity of one ton or greater"; "Trailer towing is prohibited" (METRO, I-45, US 59 / I-69 and US 290 lanes) [source](https://www.ridemetro.org/riding-metro/faqs/-in-category/topics/using-the-lanes-hov), 2026-12-15
- 342 IH 45 South (Gulf Freeway ) HOV/HOT Lane (Texas): "No trucks with more than two axles or a gross weight capacity of one ton or greater"; "Trailer towing is prohibited" (METRO, I-45, US 59 / I-69 and US 290 lanes) [source](https://www.ridemetro.org/riding-metro/faqs/-in-category/topics/using-the-lanes-hov), 2026-12-15
- 343 US 59 (Southwest Freeway) HOV/HOT lane (Texas): "No trucks with more than two axles or a gross weight capacity of one ton or greater"; "Trailer towing is prohibited" (METRO, I-45, US 59 / I-69 and US 290 lanes) [source](https://www.ridemetro.org/riding-metro/faqs/-in-category/topics/using-the-lanes-hov), 2026-12-15
- 344 US 59 (Eastex Freeway) HOV/HOT lane (Texas): "No trucks with more than two axles or a gross weight capacity of one ton or greater"; "Trailer towing is prohibited" (METRO, I-45, US 59 / I-69 and US 290 lanes) [source](https://www.ridemetro.org/riding-metro/faqs/-in-category/topics/using-the-lanes-hov), 2026-12-15
- 345 US 290 (Northwest Freeway) HOV/HOT lane (Texas): "No trucks with more than two axles or a gross weight capacity of one ton or greater"; "Trailer towing is prohibited" (METRO, I-45, US 59 / I-69 and US 290 lanes) [source](https://www.ridemetro.org/riding-metro/faqs/-in-category/topics/using-the-lanes-hov), 2026-12-15
- 267 Express Lanes (Salt Lake City) (Utah): "Vehicles not Allowed in the Express Lanes": "Vehicles with a gross vehicle weight greater than 18,000 lbs", "Vehicles pulling trailers" [source](https://connect.udot.utah.gov/public/express-lanes/express-lanes-frequently-asked-questions/), 2026-12-15
- 272 Boulevard (SR 161) (Virginia): "The following height and weight restrictions apply on the Boulevard Bridge at all times: 11’6” height and 7,500 pounds" (RMTA toll rates page): a loaded 5-axle truck may not cross. [source](https://www.rmtaonline.org/toll-rates/), 2026-12-15
- 312 495 Express Lanes (Virginia): "Trucks with more than two axles are not permitted on the I-95, I-395 or I-495 Express Lanes." (VDOT); "trucks with more than two axles can't use the Express Lanes" (expresslanes.com/faqs) [source](https://www.vdot.virginia.gov/travel-traffic/commuters/hov/), 2026-12-15
- 309 SR 167 - HOT Lanes (Washington): "Trucks weighing over 10,000 pounds GVW cannot use HOV or express toll lanes." (WSDOT HOV policy; WAC 468-510-010) [source](https://wsdot.wa.gov/travel/roads-bridges/hov-lanes/hov-policy), 2026-12-15
- X-5 Georgia Express Lanes (I-75, I-85, I-575) (Georgia): "Vehicles with more than 2 axles or 6 wheels are not allowed in the lanes (except for over-the-road buses)." "Vehicles with trailers and tractor-trailer trucks are not allowed in the lanes." [source](https://peachpass.com/travel-the-express-lanes/i-85-and-i-85-ext/), 2026-12-15
- X-7 I-77 Express Lanes (Charlotte) (North Carolina): "Are tractor-trailers allowed to use I-77 Express? No. Vehicles towing trailers ... cannot exceed a total of three axles" [source](https://www.i77express.com/faq), 2026-12-15
- X-15 I-66 Express Lanes inside the Beltway (I-495 to US 29, Rosslyn) (Virginia): "Tractor trailer trucks are not permitted on the HOV lanes in the Hampton Roads area or on I-66 inside the Beltway at any time." [source](https://www.vdot.virginia.gov/travel-traffic/commuters/hov/), 2026-12-15
- X-16 I-95 and I-395 Express Lanes (Northern Virginia) (Virginia): "Trucks with more than two axles are not permitted on the I-95, I-395 or I-495 Express Lanes." [source](https://www.vdot.virginia.gov/travel-traffic/commuters/hov/), 2026-12-15
- X-32 I-70 Mountain Express Lanes (Idaho Springs to Empire, eastbound and westbound) (Colorado): "Due to the narrow nature of the Mountain Express Lanes, no vehicle with more than two axles or exceeding 25 feet in length can travel in these Express Lanes at any time." (also on CDOT's toll schedule: "the following vehicles are prohibited: Those with more than two axles. Vehicles exceeding 25 feet in length. Vehicles towing trailers."); "4+ axle vehicles can use all Colorado Express Lanes except on I-70 from Idaho Springs to Empire" (codot.gov/programs/expresslanes/use) [source](https://www.codot.gov/programs/expresslanes/enforcementprogram), 2026-12-16

Never charged to a 5-axle truck (no-truck-toll; the operator's rule, checked on the date shown):

- 113 MNPass (Minnesota): "When the overhead sign says, ‘open to all traffic,’ the lanes are free for all drivers"; "Large commercial vehicles that have more than two axles and weigh more than 26,000 pounds are discouraged from using the E-ZPass lanes during peak hours and will not be assigned an E-ZPass tag"; "Solo motorists without an E-ZPass tag cannot use the E-ZPass lane"; "The I-394 reversible lanes are tolled any time the lanes are open." A 5-axle truck pays nothing when the lanes are open to all and cannot use them when they are tolled. [source](https://www.dot.state.mn.us/ezpassmn/drive.html), 2026-12-15
<!-- coverage:end -->

Values checked against the official calculators or schedules (fixture tests in `tests/unit/tollTariff.test.ts` and
`tests/unit/tollMatch.test.ts`):

- NJ 14 → 14C, class 5: peak $14.29, NJ off-peak $13.58, cash $15.70.
- PA 2 → 247 (5H, E-ZPass): $168.05.
- PA 95 → 74: $15.20.
- PA 43 → 2: $248.60; PA 2 → 43: $249.81.
- Ohio 239 → 218, class 5 E-ZPass: $9.25.
- NYSBA 5 axles: E-ZPass $15.25, Tolls by Mail $20.00 (`tests/unit/tollNysba.test.ts`, Newburgh → Beacon route).
- Chicago Skyway 5 axles: 2026 $47.20 peak / $33.80 off-peak; 2027 $49.50 / $35.40 (`tests/unit/tollSkyway.test.ts`).
- Illinois Tollway, large class (5+ axles), I-PASS: 2026 South Beloit $10.60 daytime / $7.95 overnight, Plum Grove Road (IL 390) Pay Online $6.15; 2027 Aurora Mainline $11.00, York Mainline Pay By Plate overnight $12.40, Invoice daytime $22.00. Route sums (`tests/unit/tollIllinois.test.ts`): Rockford → O'Hare $39.55 (2026) / $51.30 (2027); I-80 → Wisconsin line over the Tri-State $51.85 (2026) / $67.40 (2027).
- NYC Congestion Relief Zone, multi-unit truck (CBD charges, phase 1): E-ZPass peak $21.60, overnight $5.40, Tolls by
  Mail $32.40; recorded Secaucus → West 34th Street (entry across 60th Street) $21.60, Fort Lee → Lincoln Tunnel → Midtown
  $21.60 − $12.00 credit = $9.60 (`tests/unit/tollCongestionZone.test.ts`).
- New England 5 axles (`tests/unit/tollNewEngland.test.ts`): Maine Turnpike York → West Gardiner E-ZPass $26.80, cash $32.00,
  York → Wells $3.80; Ted Williams Tunnel / Sumner–Callahan E-ZPass $4.40, Pay By Plate $4.70; Tobin Bridge $3.75 / $4.05;
  Newport Pell Bridge $10.00 E-ZPass, $15.00 by mail (recorded routes over the Pell, the Ted Williams Tunnel and the Tobin).
  Mass Pike Sturbridge → Weston (gantries 083–120) E-ZPass $5.80, Pay By Plate $7.30 (reference rows sum to the 3 → 137 trip
  $26.95); NH Hampton northbound NH E-ZPass $4.95, cash and other payments $5.50 (class 8).
- Delaware River crossings, 5 axles (`tests/unit/tollDelawareRiver.test.ts`, recorded routes both ways): DRJTBC I-78 westbound
  E-ZPass $32.50, plate $40.00; DRPA Walt Whitman westbound $45.00; Burlington-Bristol to Pennsylvania $30.00; Delaware Memorial
  southbound E-ZPass $35.00, cash $40.00, from 2027-02-01 $45.00. The other direction of each is free.
- T1-F, 5 axles (`tests/unit/tollMaryland.test.ts`, recorded routes): Fort McHenry Tunnel E-ZPass $24.00 each way, video $36.00; Bay Bridge
  eastbound $24.00; JFK Highway northbound $48.00, video $63.00; Nice/Middleton southbound $36.00; Hatem eastbound $48.00; CBBT $48.00
  each way; I-95 Newark $10.00 each way. The reverse directions of the one-way tolls are free.
- Port Authority 5 axles (Truckers' Guide, rates from 2026-01-04): NY/NJ E-ZPass off-peak $108.35, peak $113.35, weekday
  overnight $100.85; Tolls by Mail $128.35; 6 axles off-peak $130.02 (`tests/unit/tollPortAuthority.test.ts`).
- NY Thruway 23 → 53, 5H: NY E-ZPass $66.38, non-NY $116.20; Mario Cuomo Bridge 5H 2026: NY E-ZPass peak $70.32,
  off-peak $35.16, 6:15–6:29 $43.95, non-NY $123.06; Spring Valley 5H: NY E-ZPass peak $14.18, non-NY $24.82
  (`tests/unit/tollNyThruway.test.ts`).

- NTTA, 5 axles TollTag (`tests/unit/tollNtta.test.ts`, recorded routes): Dallas North Tollway Wycliff → US 380 main lanes $27.00 (= 4 × NTTA's calculator $6.75 for two axles); Sam Rayburn I-35E → US 75 $19.56 (MacArthur ramp, Josey and Custer main lanes); Chisholm Trail Parkway Fort Worth → Cleburne $27.24; 360 Tollway $8.08; Lewisville Lake Toll Bridge $6.20, ZipCash (also E-ZPass) $12.40.

- Florida's Turnpike, 5 axles SunPass (`tests/unit/tollFlorida.test.ts`, recorded routes): Florida City → Miami Lakes (HEFT) $16.24, TOLL-BY-PLATE
  $20.84; Fort Pierce → Kissimmee $19.20 (Fort Pierce $8.85 and Three Lakes $10.35 plazas); Tampa → Brooksville (Veterans + Suncoast) $18.48.

### Corridor check (Part QA, 2026-12-15)

Public truck-router routes (13 ft 6 in, 80,000 lb) recorded once (`tests/fixtures/valhalla-qa.json`); 5 axles, E-ZPass
issued by another state, leaving Wednesday 2026-12-16 10:00 ET. "Official" is each charge summed by hand from the
operator's own schedule or calculator data (the file the adapter reads, read independently of the parser). Unit test:
`tests/unit/tollQaCorridors.test.ts`; the panel shows the same totals in `tests/e2e/toll-corridors.spec.ts`. Tier 2
corridors (Dallas → Houston, Austin → San Antonio, Miami → Orlando, Bay Area, Norfolk → Richmond) are Part QA-2.

| Corridor (router's road) | Charges, official | Official total | App | Diff |
| --- | --- | --- | --- | --- |
| Carteret NJ → Chicago (NJ Turnpike, I-78, I-80, Ohio and Indiana toll roads, Skyway) | NJ Turnpike 12 → 14 $12.25; Delaware Water Gap (to PA) $32.50; Ohio Turnpike 218 → Indiana line $49.75 (Newton Falls ↔ Swanton $42.50 + Westgate $7.25); Indiana Toll Road Through $94.15 (2027 notice: estimate); Skyway off-peak $33.80 | $222.45 | ≈ $222.45 | $0 |
| Boston (South Station) → Bronx (Mass Pike, I-84, I-684) | Mass Pike 134 → 78 $12.80 (Pay By Plate $15.20) | $12.80 | $12.80 | $0 |
| Bronx → Washington (Thruway, I-287, I-295, Delaware Memorial Bridge, SR 1, US 301, US 50) | Yonkers $7.42 and Spring Valley $24.82 (5H non-NY E-ZPass); Delaware Memorial southbound $35.00; SR 1 165 → 148 no plaza; US 301 SR 1 → Stateline $12.00; GWB and Bay Bridge not charged this way | $79.24 | $79.24 | $0 |
| King of Prussia → Pittsburgh (PA Turnpike, US 30 Breezewood → Bedford) | 326 → 161 $107.12; 146 → 57 $48.64 (2026 E-ZPass 5H; a through 326 → 57 would be $164.68) | $155.76 | $155.76 | $0 |
| Chicago → Indianapolis (I-94, I-65) | none | $0 | "No tolls" (verified since T2-F widened the midwest region over central Indiana; "No tolls reported (not verified)" on 2026-12-15) | — |
| Kansas City → Wichita (Kansas Turnpike 217 → 50) | 5 axles, transponder $26.93, plate $53.86 (cashless rates from September 2026; the 2022 cash chart gave $36.50) | $26.93 | $26.93; cash billed by plate $53.86 | $0 |
| Oklahoma City → Tulsa (Turner Turnpike) | PIKEPASS $22.12, PlatePay $44.03 (E-ZPass not accepted) | $44.03 | $44.03 | $0 |

Found and fixed (DECISIONS "Tolls QA"): the Indiana Toll Road was cut at exit 144 (the router's off-and-on ramp) and its
remaining 145 miles disappeared into the Skyway crossing (≈ $88 too low, silently); free roads beyond turnpike plazas
(I-78, I-376, Kellogg Avenue, I-70 in Kansas City, I-44 in Texas, US 301 in Maryland) were "unidentified".

### Corridor check (Part QA-2, 2026-12-16)

The Tier 2 corridors, the same way as Part QA: public truck-router routes (13 ft 6 in, 80,000 lb) recorded once
(`tests/fixtures/valhalla-qa2.json`); 5 axles, E-ZPass issued by another state, leaving Wednesday 2026-12-16 10:00 ET.
"Official" is summed by hand from the operator's own schedule (the file the adapter reads, read independently of the
parser). Unit test `tests/unit/tollQa2Corridors.test.ts`; the panel shows the same totals in `tests/e2e/toll-corridors.spec.ts`.

| Corridor (router's road) | Charges, official | Official total | App | Diff |
| --- | --- | --- | --- | --- |
| Dallas → Houston, downtown to downtown (I-45) | none | $0 | "No tolls" (verified) | — |
| Plano → Port Houston (I-45, Hardy Toll Road, I-610) | HCTRA Hardy North and Hardy South plazas, 5 axles no-tag $8.40 each (Texas tag $7.00; E-ZPass is not read in Texas) | $16.80 | $16.80 | $0 |
| Round Rock → San Antonio (I-35) | none (the router keeps to I-35) | $0 | "No tolls" (verified) | — |
| Georgetown → San Antonio via SH 130 (via point at Skyline Plaza) | TxDOT Mustang Creek, Cameron, Decker Creek, Airport plazas non-tag $13.44 each; SH 130 Concession Class D Pay by Mail Skyline $17.12, Bluebonnet $33.56 (= the concession's posted "I-35 to I-10, full 91 mi" $104.44; TxTag $80.04) | $104.44 | $104.44 (TxTag $80.04) | $0 |
| Miami → Orlando (I-95, Florida's Turnpike Golden Glades → 259, I-4, SR 408 → Mills Ave) | FTE SunPass 5 axles: Golden Glades $4.64, Pompano Beach $4.64, Lantana $1.50, Forest Blvd $0.90, Belvedere $0.70, 45th Street $1.75, PGA Blvd $0.70, Jupiter $1.50, Stuart $3.70, Becker Road $1.10, Port St. Lucie $0.90, Midway Road $2.15, Fort Pierce $8.85, Three Lakes $10.35 (no charge leaving at 259: its ramp gantries stand on the entrance ramps); CFX Mills Avenue $0.70 | $44.08 | $44.08 | $0 |
| Oakland → San Francisco (I-80, Bay Bridge westbound) | BATA 2026, 5 axles $30.50 | $30.50 | $30.50 | $0 |
| Norfolk → Richmond (I-464, I-64 High Rise Bridge, I-664, I-64) | none for a tractor-trailer | $0 | "$0 + 1 unpriced" (the High Rise Bridge express-lane flag, see below); since QA-3 "No tolls" | explained, fixed in QA-3 |
| Norfolk → Portsmouth (VA 337, South Norfolk Jordan Bridge) | SNJB 3+ axles E-ZPass off-peak $7.30 | $7.30 | $7.30 (was "No charge at Midtown Tunnel", $0) | $0 |
| Niceville → Destin (round by Fort Walton Beach) | none (the router does not cross the Mid-Bay Bridge) | $0 | "No tolls" (verified) | — |

Found and fixed (DECISIONS "Tolls QA-2"): the South Norfolk Jordan Bridge (private, not in FHWA T-1) was missing, so the
router's VA 337 toll flag was explained as "No charge at Midtown Tunnel" (an undercount of $7.30–$19.10 per crossing,
with the route called complete); now addition X-34, priced. Explained, not changed: the I-64 High Rise Bridge carriageway
is `toll=yes` in OSM for its HOV/express lane, which tractor-trailers may not use, so the app shows "Rate unavailable" for
1.3 km where the true cost is $0 (never a wrong price). Part QA-3 releases it as "No charge" (lane rule above).

### Open checks (Part QA-3, 2026-12-16)

The Tier 1 items QA and QA-2 left open. Routes recorded once from the public truck router
(`tests/fixtures/valhalla-qa3.json`; Secaucus → Midtown is `valhalla-crz.json`), checked in `tests/unit/tollQa3.test.ts`;
5 axles, E-ZPass, Wed 2026-12-16 10:00 ET.

| Item | Finding | Result |
| --- | --- | --- |
| ICC (MD 200) route | Gaithersburg → Laurel with two stops on the ICC: the router uses it. A stop on a toll road split the trip into two runs, so the first recording (a stop just off the ICC) read 3 → 10 and 13 → 19, and stops on the ICC read as one exit and re-entry. Fixed: `joinRuns` | 3 → 19, 15.74 mi × $1.02 off-peak = $16.06 (estimate, as every ICC trip) |
| I-4 Connector movement | Tampa (I-275 → I-4 east) → Connector → Selmon east: FTE's Z movement (west I-4 ↔ east Selmon) | Z, $2.28 SunPass = FTE's table |
| NJ Turnpike Eastern Spur 18E | NJTA's calculator puts 18E beside 16E in Secaucus. OSM ends the tolled spur in Ridgefield Park (−74.0267, 40.8252 northbound): 18E moved there. NJTA prints no 17 ↔ 18E toll, only "17 → 17" (the Interchange 17 plaza) and no 16E ↔ 18E toll | Secaucus → Midtown: 17 → 18E ≈ $8.13 (the 17 toll, estimate), route complete; was "Only one interchange identified" + 4 km unidentified |
| Colorado express lanes | Denver → Fort Collins (I-25) and Denver → Silverthorne (I-70): OSM maps the lanes as separate roads; no flags | "No tolls" (verified); no lane rule needed |
| Lane-level rule | Added (kind `lane`, X-35); see "How a route is priced" | Norfolk → Richmond "No tolls" |
| Maine Turnpike south of Wells, I-95 Express Toll Lanes | The router still avoids both (Portsmouth → Portland keeps to US 1 the whole way, even with a stop placed near Ogunquit; Baltimore → Aberdeen takes the Fort McHenry Tunnel, $24, and the I-95 general lanes) | open: no route to check |
| Southern Beltway both ways; Florida system-interchange ramps | Need the PA Turnpike / FTE calculators, which this session may not script | open |
| Belvedere (Florida's Turnpike) | OSM has no gantry between exits 97 (SR 80) and 98; FTE's table lists it with the mainline gantries (Forest Blvd, 45th Street), so the placement at Belvedere Road stays an assumption | open (position) |
| BCBC date | The rate page is undated; the version starts on the day it was first read. It only matters for trips dated before that day | accepted, no change |

## Refreshing the tariffs

Automatic, twice a year: the GitHub Action `tolls-refresh.yml` runs on Dec 10, Jun 10, Jan 2 and Jul 2 (and on manual
dispatch). It downloads every source again, rebuilds, runs the toll tests and, if anything changed, opens a PR
`Tolls refresh <date>` whose body is the report below. `tolls-watch.yml` runs monthly and only compares source hashes
(`scripts/tolls/data/source-hashes.json`); a change opens an issue. Neither needs a secret. The PR step needs
"Allow GitHub Actions to create and approve pull requests" in the repository's Actions settings.

By hand:

```bash
node scripts/tolls/build.mjs --refresh             # download every source again
node scripts/tolls/build.mjs                       # reuse cached downloads in .cache/tolls/
node scripts/tolls/build.mjs --only=new-jersey     # rebuild one operator; the others keep their published data
node scripts/tolls/build.mjs --allow-fail=indiana  # exit 0 even if that operator fails
node scripts/tolls/build.mjs --refresh-fhwa        # re-download FHWA T-1 into the snapshot
node scripts/tolls/watch.mjs                       # the monthly hash check
npm test -- --run tests/unit/toll
```

- Needs `curl` and `pdftotext` (poppler-utils). Downloads are cached in `.cache/tolls/` (git-ignored).
- The report has one line per operator:
  - `OK ohio 2026,2027,2028 fixtures 4/4`, with `NEW <version> from <date>` when a version is not in the previous data;
  - `FAIL <op>: <reason> (kept previous data: …)`: the exit code is non-zero unless `--allow-fail=<op>`;
  - `MANUAL <op>: download <url> to .cache/tolls/<op>/<name>`: a source the operator's site will not serve to
    scripts (plan §6.3); the previous data is kept and the exit code is unaffected;
  - `REGION <id> <file> <size>`, and `WARN` when a region file passes 300 KiB gzipped.
  It is also written to `.cache/tolls/report.txt`.
- The build writes:
  - `public/tolls/<region>.<date>.json` (a second change on the same day adds `-<8 hex of its hash>`, so phones never keep old content under a name they hold): compact rates, where `rates[entry][exit]` is a flat cents array ordered
    pay-major × axles, and `-1` means no published rate. A region whose content did not change keeps its file, so a
    refresh that finds nothing new changes nothing. Files no longer referenced are deleted;
  - `public/tolls/index.json` (regions, coverage counts, each operator's facilities);
  - `docs/tolls-coverage.json`, the coverage table above, `scripts/tolls/data/source-hashes.json`.
- FHWA's site resets scripted connections from some networks, so the routine build reads the snapshot.

### Writing an adapter

One file per operator in `scripts/tolls/ops/<operator>.mjs`, listed in `scripts/tolls/ops/index.mjs`. Copy
`ops/ohio.mjs`. It exports a default object:

| Field | What |
| --- | --- |
| `id`, `operator` | adapter id (e.g. `indiana`) and the operator's name |
| `region` | one of `scripts/tolls/regions.mjs` |
| `fhwaIds` | FHWA T-1 rows covered (additions go in each facility's `extraIds`) |
| `sources` | every official URL read (hashed for the monthly watch); `volatile`: pages that change on every download |
| `versions()` | version ids, for the report |
| `classes` | `{ scheme, classes: [{ id, axles: [..], high?, weightLb?: [min, max] }] }`: `scripts/tolls/classes.mjs` maps it onto axles 2–7 (`axleMap`); a 5-axle tractor-trailer must match exactly one class |
| `build(ctx)` | returns facilities (shape: `src/tolls/types.ts`, rates as `{ [entry]: { [exit]: { [payKey]: cents[6] } } }` for axles 2–7; a point's exit is `'*'`; a `zone` facility has `zone: { polygons, credits }`, its charge in `rates.entry['*']` and each credit in `rates[credit.id]['*']`, see `ops/congestion-relief-zone.mjs`). `ctx.text(url)`, `ctx.pdfPages(url)`, `ctx.pdfBbox(url)` download and cache; `ctx.manual(op, name, url)` returns a hand-downloaded file's path; `ctx.log()` adds to the report line; `ctx.today` |
| `fixtures` | 2–3 official examples `{ facility, entry, exit, axles, pay, at, cents, source }` (`pay` = rate column, `at` = time of entry). Checked on every build and by `tests/unit/tollFramework.test.ts` |

Geometry: `scripts/tolls/osm.mjs` (`osmNodes(ctx, bbox)`) returns OSM `motorway_junction` nodes with exit numbers and
toll gantries/booths from Overpass, cached in `.cache/tolls/osm/`, at most one request every 5 s.

## Known limitations

The plan to cover all 48 states is `docs/TOLLS_NATIONWIDE_PLAN.md` (tiers in `docs/tolls-tiers.json`).


- Verified tariffs: Ohio, Pennsylvania and New Jersey turnpikes, the Garden State Parkway (south of 105), the Atlantic City Expressway, the Port Authority bridges and the Lincoln Tunnel, the eight MTA crossings, the NYC congestion relief zone, the Delaware River bridges and the Delaware Memorial Bridge, the Maryland bridges and tunnels (MDTA) and, as estimates by miles, the Intercounty Connector, the Delaware I-95 Newark plaza, the Chesapeake Bay Bridge-Tunnel, the Maine Turnpike, the Boston tunnels and Tobin Bridge, the Newport Pell Bridge, the West Virginia Turnpike, the Kansas Turnpike (cashless per-mile rates from September 2026, 3 and 5 axles), the Oklahoma turnpikes, the PA Turnpike secondary roads (Toll 376, Southern Beltway 576, Turnpike 66, Mon/Fayette 43), Florida's Turnpike and eight FTE expressways, the FDOT facilities in FTE's tables (Sunshine Skyway, Alligator Alley, Pinellas Bayway, Garcon Point Bridge, Western Beltway C, Wekiva Parkway), the Central Florida Expressway Authority roads (SR 408, 414, 417, 429, 453, 528 and Beachline East, 538, 551, Osceola Parkway), the Greater Miami Expressway Agency roads (SR 836, 874, 112, 924, 878), the Selmon Expressway (2-axle rates; trucks ≈ by THEA's per-axle rule), the Card Sound Road toll, the Mid-Bay Bridge and Spence Parkway, the Lee County bridges, the North Texas Tollway Authority roads and bridges, Toll 49 around Tyler (NETRMA), the Austin CTRMA roads (183A, 290, 71 Toll Lane, 45SW, 183 Toll), the seven Bay Area state-owned bridges (BATA), the Golden Gate Bridge, the Orange County toll roads (TCA: SR 73, 133, 241, 261), the Tacoma Narrows Bridge, SR 520 bridge and SR 99 tunnel (WSDOT), the Bridge of the Gods, the Mackinac Bridge, the Louisville RiverLink bridges, the Lake Pontchartrain Causeway, the South Norfolk Jordan Bridge, LA 1 at Leeville, E-470 (Colorado), the NY Thruway (mainline, Berkshire, Yonkers,
  Harriman, New Rochelle, Grand Island bridges, Mario Cuomo Bridge, Spring Valley; current rates and the 2027 rates
  from 2027-01-01) and the five NY State Bridge Authority bridges. Every other facility
  (see the coverage table) shows "Rate unavailable".
- **Estimates.** Where the official material does not give a figure but lets one be derived (owner's rule, plan §1.1),
  the charge shows "≈ $X (estimate)" and the route total "≈ $X"; the charge's note says how it was derived. Today:
  a date with no schedule in force uses the nearest published one (e.g. NJ 2026 rates after 2027-01-01, Indiana 2027
  rates before it); Indiana partial trips; the 2027 Thruway shoulder steps; every Maryland ICC (MD 200) trip
  (per-mile rates × miles along MD 200; `ops/mdta-icc.mjs`).
- **NY Thruway:** the NY E-ZPass discount needs "E-ZPass issued by: New York". At the Mario Cuomo Bridge and Spring
  Valley the 2027 NY E-ZPass shoulder steps (15-minute bands around the peak) are not published yet: they are
  estimated at their 2026 position between the 2027 off-peak and peak rates. Holidays and the Special Commercial Discount are
  not modelled.
- **NYSBA bridges:** the rate page prints no effective date (dated 2023-05-01 from the toll history) and embeds a
  CSRF token, so it is excluded from the monthly hash watch; the build parses the visible table and checks the
  fixtures. Charged direction is eastbound by NYSBA's toll history (1970 entry; no later change recorded).
- Valhalla flags whole maneuvers as tolled. A free road reached from a tolled ramp or plaza is released as "No charge"
  only next to a matched ticket road (its signed exit, or a flagged stretch of at most 45 km running from its exit or
  up to its entry); otherwise it shows as an unidentified stretch.
- **NJ Turnpike 17 ↔ 18E** is an estimate (the Interchange 17 toll): NJTA prints no figure for the pair. 18E is placed
  where OSM ends the tolled Eastern Spur, not where NJTA's calculator puts it (QA-3).
- **Lanes trucks may not use** are released only where listed by hand (`ops/lane-tolls.mjs`); another carriageway tagged
  toll for its express lane shows "Rate unavailable" until it is added.
- **New Jersey 2026 rates end on 2027-01-01.** NJTA has not published the 2027 class schedules yet (checked
  2026-12-13), so trips from that date get the 2026 NJ rates as an estimate (NJTA announced +3% indexing, so they
  read about 3% low) until Part 0 adds them. Ohio has 2026–2028.
- "No tolls" for a toll-free route means it lies within the joint extent of the loaded tariff regions; facilities
  still pending and without geometry there cannot be detected.
- `scripts/tolls/osm.mjs` has not yet been run against the live Overpass API (unreachable from the session that
  wrote it); its reply parser is unit-tested.
- **Kansas Turnpike: cashless per-mile rates from September 2026, 3 and 5 axles only.** KTA publishes per-mile rates
  only; trip tolls add the rounded charge of each billing zone between the two exits, using the zone miles of KTA's July
  2024 gantry map (a zone added or re-measured since then is not known). The plate toll is twice the rounded transponder
  toll of each zone (KTA's 2024 schedule); if KTA rounds plate tolls separately a full trip differs by a few cents
  ($68.24 instead of $68.26 for 5 axles). The exact start day in September 2026 is not printed (the 1st is used). The
  I-70 branch at exit 183 (zone 182 → 183, 2 miles) is not charged: exits 182 and 183 are one plaza here. Trucks with
  2, 4, 6 or 7 axles get "Rate unavailable" from September 2026. E-ZPass is treated as accepted (no `accepts` list),
  as before. Trips before September 2026 keep the 2022 cash chart; when the chart is not saved in `.cache`, a rebuild
  reads that version back from `public/tolls`. The router flags I-70 east of the Eastern Terminal (217) into Kansas
  City as tolled (the plaza maneuver): "No charge".
- **Oklahoma:** the calculator publishes no effective date (version dated by its "rates loaded" date). E-ZPass is not
  accepted (PIKEPASS is interoperable with K-TAG and TxTag), so an E-ZPass driver is quoted PlatePay. The router's last
  maneuver on I-44 south of the H.E. Bailey runs on into Texas (28 km, the plaza maneuver): "No charge".
- **PA Turnpike secondary roads (T1-G2):** Toll 376 (Beaver Valley), Turnpike 576 (Southern Beltway with the Findlay
  Connector), Turnpike 66 (Amos K. Hutchinson Bypass) and Turnpike 43 (Mon/Fayette) are ticket facilities whose entry × exit
  tolls are summed from the printed per-gantry tolls (`ops/pennsylvania-secondary.mjs`): mainline toll points both ways, ramp
  plazas only in their printed direction ("Toll paid at Entry Westbound and Exit Eastbound"); a trip passing no gantry is $0.
  The 2026 tolls of 376, 576 and 66 are printed only on the maps (read by word position; each must stay within 10% below the
  2027 table). The Southern Beltway toll points are read as charged both ways (ORT toll points, not the schedule's "one-way
  toll point" symbol). Arona Road (66, exit 1) is left out because it lies within 2 km of the Turnpike mainline. Exit 57 of
  Turnpike 43 is listed as "Toll" with no amount in the 2027 table and "No Toll" on the map: no toll assumed.
- **Florida's Turnpike (T1-H):** FTE publishes no coordinates; gantries are placed from OpenStreetMap
  (`scripts/tolls/florida-geometry.mjs` → `scripts/tolls/data/florida-gantries.json`). Not detected (no gantry on the map): HEFT NW 170th
  Street, Suncoast SR 44, Polk Braddock Road ramps; Belvedere plaza (MP 98) is placed by assumption at Belvedere Road. Each road's version
  starts on its table's own effective date; the TOLL-BY-PLATE $2.50 invoice charge is not included. Beachline East is priced with CFX (T2-C).
- **Florida expressways and bridges (T2-C):** gantries are OSM nodes pinned to the operators' rows by hand (`florida-geometry.mjs`,
  `cfx-geometry.mjs`, `gmx-geometry.mjs`, `thea-geometry.mjs`). Not detected: the Wekiva Parkway Orange plaza, the westbound
  Plant Ave exit on the Selmon, the westbound GMX ramp to SR 826 south / Flagler St (a gantry not in GMX's schedule). CFX's Mercy
  Drive ramp shows "Rate unavailable" (no published rate); CFX's McCoy / Jetport and Card Sound's frequent-user rebates are not
  modelled. Selmon Expressway rates for 3+ axles are estimates ((axles − 1) × the printed 2-axle rate). GMX's schedule is undated
  (file of 2022; the same rates in GMX's 2025 financial report). Mid-Bay Bridge and the Lee County bridges are priced from the owner's transcriptions (T2-C2). Where an unpriced toll road meets a priced one, the unpriced stretch's charge can disappear without a
  warning (matcher limitation, DECISIONS "Tolls T2-C (part 1 of 2)").
- **NTTA (T2-A):** NTTA publishes no coordinates; gantries are placed from OpenStreetMap (`scripts/tolls/ntta-geometry.mjs` → `scripts/tolls/data/ntta-gantries.json`). Five Dallas North Tollway ramp tolls have no gantry on the map and are not detected (Keller Springs Road, Parker Road, Legacy Drive, Main Street, First Street: $0.34–$1.05 for two axles); through trips pay only the main-lane gantries, so they are unaffected. The Sam Rayburn Tollway's "South" and "North" Standridge Drive and Josey Lane rows are read as the side of the Josey main-lane gantry. Rates end on 2027-06-30 (NTTA raises them every other year on July 1); later trips use them as an estimate until the next table is loaded. E-ZPass is not accepted in Texas: an E-ZPass truck is quoted ZipCash.
- **Austin, Fort Bend, SH 550 (T2-B):** TxDOT's Central Texas Turnpike gantries carry no names in OpenStreetMap; each was assigned to its rate row by hand from its ramp destination or nearest cross street (`scripts/tolls/texas-geometry.mjs` → `scripts/tolls/data/texas-gantries.json`). Not detected (no gantry on the map): the Loop 1 → SH 45 direct connectors (T45-SL1; a trip is charged the same $4.80 at SH 45's O'Connor gantries), SH 130 CR 138 / Gattis ramps (charged as FM 685 / Gattis, same rate), the Westpark → Grand Parkway direct connector and SH 550's direct connector. FBCTRA and CCRMA print no effective date and no 7-axle rate (shown as unavailable); TxDOT's 7-axle rate is 6 × the two-axle rate by its N − 1 rule. E-ZPass is not accepted in Texas: on TxDOT roads an E-ZPass truck is quoted the non-tag rate (+50%), on FBCTRA roads (no pay-by-mail) the invalid-transaction rate (2×), on SH 550 pay-by-mail. Houston's HCTRA roads, CTRMA (183A, 290) and SH 130 south of SH 45 SE are not priced yet (T2-B2, owner downloads); TxDOT's Grand Parkway segments E–I and SH 249: see the next item.
- **Houston, HCTRA (T2-B4):** positions from `scripts/tolls/hctra-geometry.mjs` (`scripts/tolls/data/hctra-gantries.json`): the nearest OSM toll gantry to each of HCTRA's tolling locations. Most ramp gantries stand at the gore, a few metres from the main lanes, so their points are moved along the ramp until they are 25 m clear of the main lanes; where the ramp forks first, the point keeps a small radius at the gantry. Not detected (no gantry on the map): Tanner Rd (both ramps), Cullen Blvd westbound on ramp, FM 865–Cullen eastbound off ramp, Bellaire Blvd southbound ramp. A truck using one of them is quoted less than it pays.
- **Houston, TxDOT (T2-B3):** SH 99 Grand Parkway segments E–I with the Colonial Pkwy ramps of segment D (`txdot-sh99`, X-21) and SH 249 Aggie Expressway (`txdot-sh249`, X-22), from TxDOT's two rate pages (`ops/txdot-houston.mjs`, tag and non-tag, effective 2026-01-01). Every main-lane plaza is placed; ramp gantries are placed where OpenStreetMap has them (assigned by hand in `texas-geometry.mjs`). Not detected (no gantry on the map): ramps at Franz Rd, Mueschke Rd, Gleannloch Forest Dr, Boudreaux Rd (FM 2920), Gosling Rd, the I-45 North direct connectors, Highlands Pkwy, FM 565 (Ave. B) and Kilgore Pkwy; only one of the two ramps is mapped at Colonial Pkwy, Clay Rd and SH 249's FM 149 and FM 1486 ramps. A truck that uses one of those ramps is quoted less than it pays (never more). Segment D north of Fry Rd (Harris County) is free.
- **TEXpress lanes (LBJ, NTE, DFW Connector, I-30):** trucks may use them (Class 16, four times the posted toll; TxDOT segments N − 1 by axles), but the price is dynamic and no maximum is published, so they stay "Rate unavailable"; the public truck router keeps trucks on the general lanes. **Loop 49 (Tyler)** waits for the owner's download (NETRMA's site refuses scripts).
- **West Virginia Turnpike:** the North Beckley side toll (Route 19, Exit 48) is not priced; the rate PDF has no printed
  effective date.
- **Indiana Toll Road: partial trips are estimates.** The official rate page (a manual source: it answers scripts with
  HTTP 403; the owner saves it as `.cache/tolls/indiana/rates.pdf` or `rates.html`) publishes only the full-segment
  totals (Westpoint, Portage–Eastpoint, Through). Illinois line ↔ Ohio line is the published Through; every other pair,
  including the usual truck entry from I-80/94 at exit 21 (≈ $89.49 to Ohio, 5 axles E-ZPass), is pro-rated by
  mileposts. The page carries the 2027 rates only; earlier trips use them as an estimate. No plate rate is published. Tall (13 ft 6 in – 14 ft 6 in) or
  wide trucks pay the Class 7 toll: not modelled.
- **Illinois Tollway:** the Tollway publishes no coordinates; plazas are placed from OpenStreetMap gantry nodes
  (`scripts/tolls/illinois-geometry.mjs`, committed result `scripts/tolls/data/illinois-plazas.json`). Plazas 7A, 12A,
  303, 304 are not placed (a toll there is not detected) and 3 and 6 are unpriced (same-number ramps with different rates
  cannot be told apart). The 2027 sheet is titled "Proposed Toll Rates"; it is the approved schedule (Board vote
  2026-08-19). The $3 invoice fee and the passenger-vehicle columns are ignored. Charge points have a matching radius
  (`ChargePoint.radiusM`): 60 m + spread on the mainline, 12–30 m on ramps.
- **Chicago Skyway:** the toll page prints no start date for the current table (dated 2026-01-01); a missed-toll
  (plate) bill has no published rate, so the posted rate is used.
- The router flags **I-78** west of NJ Turnpike interchange 14 as tolled because OpenStreetMap tags the ways at the
  interchange `toll=yes` (checked 2026-12-15): it is the plaza maneuver, listed as "No charge".
- Ohio interchange positions come from official mileposts placed along a centreline traced once with Valhalla.
  The error is about 0.5 mi. Matching uses a 2 km tolerance.
- **Port Authority:** only NY/NJ E-ZPass gets the E-ZPass rates (other issuers pay Tolls by Mail); the Mid-Tier rate (tag not
  read) is not modelled. The public truck router sends a 13 ft 6 in truck through the Lincoln Tunnel and the Verrazzano,
  not over the Goethals, Bayonne, Outerbridge or George Washington bridges; the Lincoln Tunnel's 13 ft limit gives the
  default truck a height warning. Holland Tunnel: trucks with 4+ axles are prohibited.
- **New England (T1-C, T1-C2):** mass.gov, dot.nh.gov (also its document host and the legislature's RSA pages) refuse
  scripted downloads and EZDriveMA's Pike calculator fails after a few requests, so the Pike and NH rates come from files the
  owner saved by hand (`.cache/tolls/massdot-pike/rates.pdf`, `.cache/tolls/nh-turnpikes/rates.pdf`; a refresh elsewhere keeps
  the last data). The Pike file is a five-axle reference compiled from the official calculator, not a MassDOT document: other
  axle counts show "Rate unavailable", and Pay By Plate excludes the $0.60 invoice fee. NH raised its tolls by law from
  2027-01-01; until the new NHDOT schedule is loaded, NH trips from that date show "Rate unavailable". NH E-ZPass rates apply
  only to NH-issued tags (choose "New Hampshire" as the issuer); Hooksett Ramp and Merrimack Industrial are not placed. The
  Boston tunnel/Tobin table and the Maine charts print no new date (Maine: effective 2021-11-01; Boston: read 2026-12-14).
  The Boston tunnels get a hazmat warning without detail (the MassDOT rule is on mass.gov). The public truck router avoids
  the Maine Turnpike south of Wells (it detours by US 1, ME 4 or I-295), so Maine is checked with a synthetic route. Maine
  plate payment uses the cash chart (no plate rate is published).
- **NYC Congestion Relief Zone:** the entry is judged from the route's geometry against the MTA geofence, so a route that
  only touches a polygon for less than 60 m (an excluded roadway drawn slightly off) is not charged, and South Street under
  the elevated FDR Drive may read as the excluded FDR. One crossing credit per entry (the largest); the credit is counted
  when the tunnel is crossed within 3 km of reaching the zone area. Gridlock Alert Days (up to 25% more) and exemptions are
  not modelled. Phase 2 and 3 rates are used from January 1, 2028 and 2031 as estimates (the day is not announced).
  The MTA is collecting the toll "until further notice" while the federal challenge is in court.
- **Garden State Parkway:** priced only south of Interchange 105; north of it a truck gets "Trucks not allowed" at the five barrier
  plazas (a trip between two northern ramps that passes no barrier is not detected). Ramp booths come from OpenStreetMap and
  match within 30 m. Other E-ZPass issuers are assumed to pay the E-ZPass sheet (as on the Turnpike); 7 axles pay class 6.
- **Atlantic City Expressway:** the ACX frequent-user plan is not modelled; exit 7 uses the Parkway-north figures (Atlantic City → 7S
  by plate differs and is marked as an estimate).
- **Delaware River crossings (T1-E):** all one-way tolls, placed at the midpoint of the charged span (not at the plaza). BCBC prints
  no effective date (dated from 2026-12-14). DRPA's truck row is read as $9.00 per axle ("$18.00, each additional axle +$9.00").
  Delaware Memorial: over-width loads (special rate, lane 13) are not modelled; the DE/NJ E-ZPass discount is for cars only.
  DRJTBC's former (pre-2026) rates are not loaded, so earlier trips get the 2026 rates as the nearest version.
- **Maryland, Delaware, CBBT (T1-F):** MDTA's table is dated 2021-04-29 and no new schedule is approved (an increase is planned
  for FY2028). The *plate* payment is billed as a Video Toll; Pay-By-Plate (registered plates, E-ZPass Maryland rate) is stored
  but not selectable. The Key Bridge (collapsed 2024) is not on the map; the ICC (MD 200) is still "Rate unavailable" (Part T1-F3). The Baltimore Harbor Tunnel is "Trucks not allowed" (over
  96 in wide). The public truck router refuses the CBBT for a 13 ft 6 in truck (OSM tunnel height tags) and detours by the Bay
  Bridge. The CBBT and I-95 Newark publish no rate for 7 axles.
- **Delaware SR 1, US 301, I-95 Express Toll Lanes (T1-F2):** SR 1 and US 301 are entry × exit tables read from DelDOT's calculator pages
  (rates from 2025-08-15; only a Delaware E-ZPass account gets SR 1's E-ZPass rate, other issuers pay cash; no plate/video rate on SR 1;
  the weekend rate is Friday 7 pm to Sunday 11 pm). A trip the grid shows blank crosses no plaza or ramp toll and is priced $0. The ETL
  rate page is undated (treated as in force from 2024-12-01); every E-ZPass pays the E-ZPass rate; plate and cash pay the Video Toll.
  The public router does not route trucks onto the ETL, so it is priced only if a route flags it. US 301 in Maryland (north of
  Centreville) is flagged as tolled by the router (the Stateline gantry's maneuver): "No charge" since QA.
- **E-470 (T2-F2):** the rate page is undated (2024 rates frozen; in force from 2026-12-15 as first read). Plazas A–E charge
  both directions; 30 of the 40 tolled ramps have an OSM gantry; the other 10 (Gartrell Road, 38th Avenue, Sable Boulevard,
  Quebec Street) are not charged, so a trip using them is under-priced by $1.25 ($2.05 by plate) each. Only Colorado and
  Kansas / Oklahoma / Texas / Florida tags are read; E-ZPass pays the License Plate Toll.
- **Colorado express lanes (T2-F6):** I-25 Central (24), US 36 (337), C-470 and I-25 North / South Gap (X-8) and Central 70
  (X-33) are open to 5-axle trucks for the posted toll + $25.00 per zone, but they are optional lanes beside the free
  general lanes, mapped as `hov=designated` ways (or lanes of the general carriageway) that the truck router never uses:
  they stay pending with CDOT's published rates in their `deferred` note, and no charge is shown. If a route ever used one
  of those ways, the stretch would show as unidentified ("Rate unavailable"). The I-70 Mountain Express Lanes (X-32) ban
  vehicles with more than two axles.
- **Minnesota E-ZPass lanes (T2-F4):** `no-truck-toll`, nothing to price. If the router ever sent a truck onto the I-394
  reversible lanes (the only E-ZPass ways mapped as separate toll roads in OSM, `oneway=reversible`), that stretch would
  show as unidentified; the app gives no warning that a large truck cannot use them at peak.
- NJ rule not modelled: leaving at 18W and 19W within 20 minutes charges only the 18W toll. Both are listed
  separately.
- Entry times are estimated from the route's average speed, so a trip near a time-band boundary may get the other
  band's rate.
- The OSRM and OpenRouteService providers give no toll data. Their routes show "Toll data unavailable".
- A mixed route (tolls on part of the trip, avoided elsewhere) is not requested. The comparison covers the routes
  the router returns plus one toll-avoiding candidate.
