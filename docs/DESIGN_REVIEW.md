# Design review and redesign plan (2026-12-12)

Audit of every page on a phone (390 px) and desktop (1280 px), light and dark, with mocked data.
Visual version with mock-ups and sample charts: https://claude.ai/artifact/N3WLvPgxBNb3LcQoBFck1m (private to the owner).

## How to use this file
A new session gets one line: "Read docs/DESIGN_REVIEW.md and do phase N."
- Read CLAUDE.md first and follow it (strict TS, values in `src/config.ts`, pure logic unit-tested in `tests/unit`,
  `npm run check` must pass, deviations in `docs/DECISIONS.md`, progress in `docs/PROGRESS.md`).
- Work on the session's designated branch. Do ONLY the requested phase. Commit `Design phase N: <title>` and push.
- Before finishing, take Playwright screenshots of every page touched at 390×844 and 1280×800, light and dark,
  look at them, fix what is wrong, then report what changed. Tick the phase's items below.

## Findings

Pages today: Loads, Map, Elevation (phone only), Fuel (Now · Fill-ups · Days), Finance (Week · Month · Costs), Settings.

**Access to data.** Easy (0–2 taps): this week's net, one load's breakdown, the live load, a recorded day, the
settlement check. Slow: fuel spent per month (step week by week and add up), empty miles (buried in a sentence),
next steep grade on phone, where the steep parts are (colour fails for colour-blind users). Not possible: month vs
month, net per mile vs break-even over time, MPG trend. Apart from the elevation profile there are no trend charts.

**Problems, worst first**
1. A live load makes `src/loads/autoNav.ts` start live GPS at launch; a denied permission shows a red toast
   ("Location permission denied…", `src/live/geolocation.ts`) over Loads/Finance/Settings. Show it only on
   Map/Elevation, as a quiet banner with a "Turn on" button.
2. On phone, tapping Map while a load is live lands on Elevation (auto nav switches the tab). Keep the tapped tab;
   offer a tappable "Live" banner instead.
3. Fuel → Days → day screen (dark especially): the sticky Now/Fill-ups/Days control and header overlap the scrolled
   content. The map strip ("500 mi" scale, info button) shows above the tab bar on non-map pages.
4. Loads mileage card (`src/loads/mileageCard.ts`) reads "loaded 870 mi 14%deadhead + personal 5,377 mi 86%":
   missing spaces, split hidden in a sentence. Replace with a two-part bar labelled at each end.
5. "net —" means three things (fuel pending / no rate / not delivered). Use labelled chips.
6. The same week appears twice in different layouts (Loads week card: Gross|Net; Finance Week: Net hero + bar).
7. Phone Elevation page is a chart only. Add climb / steepest / next steep above it, also before Live starts.
8. Fuel → Now hero reads "Trip fuel cost —" with no fill-ups. Lead with gallons/MPG instead.
9. Colours sit in three layers that override each other: `styles/base.css` (slate/blue), `styles/theme.css`
   (warm paper), `styles/native.css` (`--c-card/ok/bad/warn`), plus hex values in `config.ts`.
10. Grade colours (`config.ts`: #2e7d32, #9ccc65, #fbc02d, #f57c00, #c62828) fail colour-blindness checks:
    red vs green ΔE 4.2 for deuteranopes (needs ≥ 8); yellow on cream is 1.5:1.
11. Finance "statement vs what was typed" is a long flat list. Make it a two-column table of differences only.
12. Headers differ: Loads has a small title with round icon buttons; Fuel/Finance a large title + segmented
    control. Use the large title everywhere.
13. Desktop Map: the left panel is mostly empty during a live load. Move the "what's ahead" figures there.

## Colours (validated with a colour-blindness palette validator)
- **Grade, signed** (thresholds stay 2/4/6/8 %): flat #b9b2a6 (dark #5b636d);
  climbs #eaa060, #d9742c, #b44f17, #7f2c0b (dark #f9c48d, #f19a52, #e0732c, #c8541a);
  descents #84b9f3, #338ced, #1b64be, #0e3d7e (dark #b6d5f8, #6aabf1, #338ced, #1b64be).
- **Money categories, fixed order:** Net = status ok green, Company #257de0, Fuel #f47230, DEF #00b894,
  Tolls #f2a600, Other #6a4ce2 (dark #338ced, #e76624, #00a888, #d28e05, #9887ef). Three are below 3:1 on white:
  always show text labels next to them.
- **Schemes** (one tokens file, light + dark), ground / card / ink / primary / net:
  Road atlas (default, current look) #f7f2e7 / #fffdf8 / #2a241b / #205d83 / #1f6b40;
  Highway sign #ffffff / #f2f5f8 / #0d1b2a / #1f4ea3 / #1d6b44;
  Cab at night #0f1418 / #192128 / #e8eef3 / #4fc1c6 / #4cc27e.

## Charts
Small SVG/HTML in `src/chart/mini/`, scale maths as pure tested functions. Every mark has a tap tooltip and a
"Show as table" link. One y-axis only; no pies.

| Data | Chart | Page |
|---|---|---|
| Weekly net | Columns, gross as a pale column behind, pending weeks hatched | Home, Money → Week |
| Net per mile | Line + dashed break-even line | Money → Week |
| One load | Gross → net waterfall | Load sheet |
| Week split | Segmented bar (keep) | Money → Week |
| Diesel price | Dot per fill-up + weekly average line | Fuel → Fill-ups |
| MPG | Line per fill-up interval | Fuel → Fill-ups |
| Loaded vs empty miles | Two-part bar | Loads |
| Fixed costs | Ranked horizontal bars | Money → Costs |
| Daily net | One-hue calendar heat map | Money → Month |
| Elevation | Area coloured by signed grade, "Next steep: X% in N mi" labelled | Drive |
| Recorded day | Existing timeline + speed sparkline | Drive → History |

## Chosen layout: Home first
Tabs: Home · Loads · Drive (Map + Elevation, draggable split on phone) · Fuel · Money (Week · Month · Year · Costs).
Days move from Fuel to Drive → History. Driving mode: open on Drive when a load is live and GPS speed > 10 mph.
Same order on every page: title row (period stepper, gear) → headline figure + change since last period →
trend chart → breakdown → list → explanation text. Desktop/iPad: list on the left, detail on the right everywhere.

## Phases
- [ ] **Phase 1 — Fixes** (~1 day): problems 1–5 and 12.
- [ ] **Phase 2 — One tokens file** (2–3 days): `src/styles/tokens.css` with `light-dark()`, merging base/theme/native;
  signed grade colours in `config.ts` plus legend, map line-gradient and uPlot paint; money-category tokens;
  optional scheme setting.
- [ ] **Phase 3 — Charts** (3–5 days): `src/chart/mini/` + weekly series (pure, in `money/summary.ts`,
  `fuel/fillupWeeks.ts`) + the charts above on their current pages; problems 7, 8, 11; Playwright shots + axe.
- [ ] **Phase 4 — Home and new tabs** (4–6 days): `nav/tabs.ts` (old `?tab=` links keep working via `urlForTab`),
  Drive merge, Days move, Money rename, driving mode, problems 6 and 13; record it all in DECISIONS.md.
