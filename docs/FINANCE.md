# Money (on the Weeks page; formerly the Finance and Money pages)

Owner-only money view, fed by the Telegram load-board bot. The loads, fill-ups, statements and the costs you type are kept
by the bot's Cloudflare Worker (and a copy on the device); this repo holds only the UI and the rules. **No financial data,
credentials or exports are ever stored here or in the bundle.**

## How it is reached
Since docs/WEEKS_TRIPS_PLAN.md Part 12 the money is on **Weeks** and **Today** (`src/weeks-page/`, `src/today/`), both reading
the one work model (`src/work/service.ts`), which reads the loads the bot saves (`src/loads/service.ts`, `GET /api/loads` with
the Telegram login). The Money page (`src/finance-page/page.ts`) and the Trips page (`src/fuel/page.ts`) are gone; their old
addresses (`?tab=money|loads|finance|trips|fuel`) open Weeks (`LEGACY_TABS`, `src/nav/tabs.ts`).

- **Weeks → Week**: the week's net (the paycheck), where the gross went, the week in order (trips and the time between
  loads), the week by the work, miles, the 168 hours, fuel, and a settled week's pay statement.
- **A trip's screen** (tap a trip): its receipt (gross − company − fuel − tolls = earned; − truck costs − share of fixed costs
  = net), **Tolls on this load** (typed by hand until a statement has them), the load's fuel estimate (calculating, failed →
  *Retry*, addresses changed → *Recalculate*), and *Correct the pickup and delivery times*.
- **Weeks → Month**: the months, each opening its weeks. **Weeks → Data**: Fill-ups, Recorded days, Costs (weekly, per mile),
  Statements, Mileage log. The **+** button adds a one-off cost (parking, scale, repair, other).
- **Today**: the live or next load, "This week so far" (net, per hour of 168, trips, loaded miles) and what needs attention.

The earlier owner-hostname Finance overlay (`src/finance/ui`, `/api/finance/*`) was removed on 2026-12-12. `vite.config.ts`
still keeps `/api/*` away from the service worker's navigation fallback.

## Pay settlements
The carrier's weekly pay statements are typed in on the bot (`load-board-bot/src/settlements.js`) and come with
`GET /api/loads` as `settlements`. **What a statement says supersedes what was typed** (rates, the company share, billed fuel,
tolls, deductions; see `src/money/settled.ts`). Weeks → Week shows a settled week's statement, lists where the typed figures
differed, and offers *Use as weekly costs for unsettled weeks*; Weeks → Data → Statements lists them all. Code:
`src/money/settlement.ts` (parser), `src/money/settled.ts` (the rule), `src/money/reconcile.ts` (differences + costs),
`src/finance-page/settlementView.ts`. To add a statement: add it to the top of `SETTLEMENTS` in the bot, deploy the bot,
then send `/import` so the billed fuel reaches the fill-ups.

## Code map
`src/money/ledger.ts` the one place that subtracts the company cut, fuel, tolls, deductions, truck mileage, maintenance and
the costs you add · `src/money/costs.ts` the typed costs (weekly, per mile, tolls per load, one-offs) · `src/work/tripMoney.ts`
a trip's earned and net · `src/work/model.ts` the weeks, trips and gaps · `src/finance-page/` what Weeks still uses of the
Money page (the costs screen, the form sheet, the net-by-week chart, the settlement view, the week stepper) ·
`src/loads/fuelJob.ts` + `src/loads/fuelService.ts` the background fuel estimate of each load · `src/weeks-page/tripActions.ts`
the trip's tolls sheet and fuel-estimate line.

## Fuel estimate flow
Each load with addresses is estimated once in the background (`src/loads/fuelJob.ts`): its stops are geocoded, routed and run
through the truck model; the gallons are saved (on the device and on the bot) and priced at the fill-ups when shown. It is
never recalculated on its own: changed addresses mark it stale and the trip's screen offers *Recalculate*; a failure offers
*Retry*. Once the load is driven, its fuel is its share of the fill-ups (docs/WEEKS_TRIPS_PLAN.md §4.4).

## Verification
`tests/unit/money/*`, `tests/unit/work/*` (the rules), `tests/e2e/finance-page.spec.ts` (the week, the statement, the
receipt and its tolls, Costs, Month, the charts, axe light + dark, iPad), `tests/e2e/fuel.spec.ts` (the background estimates),
`tests/e2e/loads.spec.ts` (login, the trips, the mileage log), `tests/e2e/weeks.spec.ts`.
