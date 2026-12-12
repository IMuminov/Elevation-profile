# Finance page

Owner-only revenue / expenses / net view, synced with the Telegram load-profit bot (`IMuminov/load-profit-bot`). The ledger
and API live in the bot's Cloudflare Worker + D1 database; this repo holds only the UI. **No financial data, credentials or
exports are ever stored here or in the bundle.**

## How it is reached
- One build serves both sites. On the **owner hostname** (Cloudflare Worker + Access, serves this `dist/`), the Finance button
  opens the in-app page and calls the same-origin `/api/finance/*`.
- On **GitHub Pages** there is no API. The button probes `/api/finance/meta`; if that is not JSON:
  - an owner address is known (`VITE_FINANCE_URL` at build time, or saved in `localStorage` as `ep:finance-url`): it opens there;
  - otherwise the page opens on **sample data** (`src/finance/demo.ts`, in memory, nothing saved or sent) under a
    "Preview with sample data" banner, with an optional inline field to save the owner address. No browser prompt.
- `vite.config.ts` denies `/api/*` to the service worker's navigation fallback, so CSV downloads and API calls are never
  answered with the app shell or a cached copy.

## Bot mode (data from the Telegram bot, before D1)
Finance → *Connect your Telegram bot* → enter the bot Worker address and its `FINANCE_READ_TOKEN`.
The page then reads `GET <worker>/finance-read/state` every 20 s and shows the open week's loads and the
closed weeks, computed with the bot's own rules. Read-only. Disconnect from the banner. Without a connection
the page shows clearly labelled sample data.

## Pay settlements
The carrier's weekly pay statements are typed in on the bot (`load-board-bot/src/settlements.js`) and come with
`GET /api/loads` as `settlements`. **What a statement says supersedes what was typed** (rates, the company share, billed fuel, tolls, deductions; see
`src/money/settled.ts`). Finance → Week shows a settled week's statement under its loads, lists where the typed figures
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
