# Money (formerly the Finance page)

Owner-only revenue / expenses / net view, synced with the Telegram load-profit bot (`IMuminov/load-profit-bot`). The ledger
and API live in the bot's Cloudflare Worker + D1 database; this repo holds only the UI. **No financial data, credentials or
exports are ever stored here or in the bundle.**

## How it is reached
The money views are the **Money** and **Today** pages (`src/finance-page/`, `src/today/`), fed by the loads the Telegram
load-board bot saves (`src/loads/service.ts`, `GET /api/loads` with the Telegram login). The earlier owner-hostname Finance
overlay (`src/finance/ui`, `/api/finance/*`, bot mode, sample data) was removed on 2026-12-12: nothing in the app opened it any
more. `vite.config.ts` still keeps `/api/*` away from the service worker's navigation fallback.

## Pay settlements
The carrier's weekly pay statements are typed in on the bot (`load-board-bot/src/settlements.js`) and come with
`GET /api/loads` as `settlements`. **What a statement says supersedes what was typed** (rates, the company share, billed fuel, tolls, deductions; see
`src/money/settled.ts`). Money → Week shows a settled week's statement under its loads, lists where the typed figures
differed, and offers *Use as weekly costs for unsettled weeks*. Code: `src/money/settlement.ts` (parser), `src/money/settled.ts` (the rule), `src/money/reconcile.ts` (differences + costs),
`src/finance-page/settlementView.ts`. To add a statement: add it to the top of `SETTLEMENTS` in the bot, deploy the bot,
then send `/import` so the billed fuel reaches the fill-ups.

## Code map (`src/finance/`)
`api.ts` typed client (timeout, no auto-retry on writes, typed `FinanceError`, 409 carries the current record) ·
`refresh.ts` refresh-on-open/foreground then 20 s poll while visible, last good data kept on failure ·
`fuelEstimate.ts` turns the Truck forecast's reference scenario into the saved payload · `format.ts` · `entry.ts` ·
`ui/page.ts` (week/month, totals, loads, transactions, legacy) · `ui/detail.ts` · `ui/fuelPanel.ts` · `ui/expenseDialog.ts`.
`TruckApp` now exposes `forecast` and `settings` (read-only use) so Finance reuses the existing simulation worker.

## Fuel estimate flow
Load detail → **Route this load** (ZIPs → existing geocoder → map waypoints; labelled *approximate*; previous route can be
restored) or **Use current route**. Loaded miles come from the mapped route as is (no odometer correction). Deadhead miles are
entered separately and added at 7.75 mpg (stored separately in the scenario). Cost = gallons × entered price; no price → gallons
saved, cost *pending*, mileage fallback keeps counting. Accepted estimates **supersede** the mileage fallback (never both).
Saved estimates keep their inputs/outputs verbatim.

## Verification
`tests/unit/finance/*` (format, refresher, estimate payload), `tests/e2e/finance.spec.ts` (mocked API: totals, drill-down, add
expense, detail, month + legacy, failed refresh keeps data, public-site redirect, 44 px targets, axe light + dark, screenshots
at iPad landscape/portrait/phone).
