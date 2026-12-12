# Changelog

## Unreleased
- Truck mileage: the carrier charges per truck mile ($0.09 on the latest statement). A settled week shows the miles it was charged for (charge ÷ rate) beside the loads' miles; every week not settled yet is charged the newest rate on its miles, as its own line (Finance bar, net, break-even). Finance → Costs shows the rate; a weekly "Truck mileage" row no longer counts once the rate is known
- Fuel → Days: a day saved on the phone while it was still being recorded is brought up to date from the bot (when the Fuel page opens, at most every 5 minutes), so Days shows the whole day, as Settings → Trip recorder does, instead of the part saved earlier
- Pay settlements supersede what was typed: a settled load's rate, the company share as paid, the fuel as billed (a fill-up takes the billed gallons and price; one only the statement has is added), the tolls and the deductions are what Loads, Finance and Fuel use. A settled week's net is the net pay minus DEF, maintenance and one-off costs. Finance lists where the typed figures differed
- Finance → Week: pay settlements. A week the carrier has settled shows the statement under the loads: the net pay, earnings, fuel and tolls, other deductions, and everything printed on it in a sheet. It is checked against the app line by line (each load found, same rate, counted in the same week; the billed fuel against the fill-ups; the tolls; the company cut; the net), and *Use these deductions in Costs* copies insurance, IFTA, the truck rental per week, the fees, the deposit, the truck mileage and each load's tolls into Finance → Costs. The statements are typed in on the bot (private), never in this repository
- Fuel+Finance redesign, Part 7: Loads shows Gross and Net side by side for each week (the same net as Finance) and each load as its gross over `net $…`; the $ per mile moved into the load's detail. Every page was checked at six screen sizes in light and dark: nothing overflows, every button is at least 44 px, the bottom bar labels stay on one line
- Fuel+Finance redesign, Part 6: the Settings page. Truck settings are rows that open a number sheet (Advanced truck model and Reset below them), the Trip recorder holds your recorded days, Import files, Check the bot and the model calibration, Night mode is a switch, and Log out moved here from the Loads menu. The Days list offers Import files and Check the bot when there are no days yet
- Fuel+Finance redesign, Part 3: the Finance page. Week: your net profit big and green with a bar of where the money went, each load with its gross over its net, and your earnings and break-even per mile; tap a load for the receipt (gross − company − fuel − DEF − tolls = net) and type its tolls right there. Month: months with gross and net, a week across two months split by days. Costs: your weekly costs (including ones you name), maintenance per mile and the DEF price. The + button adds a one-off cost such as a repair. On an iPad the weeks sit on the left and the week on the right. Break-even per mile no longer counts the miles of a load that is still waiting for its fuel figure
- Fuel+Finance redesign, Part 2: one money calculation. A load's net (rate − 12 % company cut − fuel − DEF − tolls) is now worked out in one place, so Loads and Trips show the same number; once Trips has measured a load's fuel, Loads uses the measured fuel instead of the saved estimate. A load with no fuel figure yet shows no net instead of counting fuel as $0. The typed costs gain custom weekly rows and one-off expenses (no screen for them yet)
- Fuel+Finance redesign, Part 1: a native-feeling UI kit (sticky segmented control, push screens with Back, bottom sheets, list rows, hero card, collapsing large title) and two new pages in the navigation: Finance (empty for now) and Settings (rail only; gear button on phones)
- Trip Logger 0.4.0: about 15× less data per day with the same MPG inputs — a GPS point only when speed or heading changes, motion every 5 s plus strong seconds, only the columns the web app reads, no GPX; motion always at 50 Hz so parked rows count for the engine state; the bot keeps only the new columns
- Fuel page: Fill-ups view — the diesel fill-ups logged with the bot's ⛽ Fill up button (date, gallons × price, total, mileage, location with a Google Maps link); a copy is kept on the device, so they show even when the bot cannot be reached; fill-ups from receipts also show the pump price, savings and receipt number
- Finance page (owner-only): week/month revenue, expenses and net after deductions with drill-down to loads and transactions, expenses, fuel estimates from the Truck forecast, CSV export; synced with the Telegram load-profit bot (docs/FINANCE.md)
- Truck fuel page: modelled fuel use, terrain impact and a cruising-speed comparison for a 55,000 lb tractor-trailer (estimates only, not validated against real data; see docs/truck/FINAL_REPORT.md)
- Terrain exaggeration defaults to 50× (slider 1–100×)
- Modern compact UI: glass cards, SVG icons, collapsible route planner and elevation legend

## 1.0.0
- Phase 00: scaffold, CI, GitHub Pages deploy
- Phase 01: 3D terrain map with elevation tint, hillshade, legend, inspect popup
- Phase 02: Terrarium elevation sampler with tile cache
- Phase 03: Photon geocoding, OSRM/ORS routing, waypoint UI
- Phase 04: profile computation (despike, smoothing, grades, climbs, steep sections)
- Phase 05: grade-colored profile chart synced with the map
- Phase 06: live GPS tracking, look-ahead, alerts, simulator
- Phase 07: responsive layout (bottom sheet / side panel), dark mode, full settings, accessibility
- Phase 08: URL sharing, last route, recent searches, GPX import/export, PWA
- Phase 09: robustness tests, attribution, docs, README screenshots, release
