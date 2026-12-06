# Phase 00 — Scaffold, tooling, CI/CD

**Before starting:** read `CLAUDE.md` and `docs/PLAN.md` (§2, §3.1, §12, §13, §14). Do only this phase.

## Goal
An empty-but-deployable Vite + TypeScript app with linting, formatting, unit tests, e2e test harness, CI, and
GitHub Pages deployment. The page shows a header "US Elevation Profile" and an empty `#map` div filling the screen.

## Steps

### 0.1 Scaffold
1. The repo root already contains `CLAUDE.md`, `docs/`, `phases/`, `scripts/`. Do NOT delete them.
2. Scaffold Vite vanilla-ts **into the current directory** without clobbering existing files. Safest approach:
   `npm create vite@latest tmp-scaffold -- --template vanilla-ts`, then move its files (`index.html`, `src/`,
   `public/`, `tsconfig*.json`, `package.json`) into the repo root, merge its `.gitignore` entries into the existing `.gitignore`, then delete `tmp-scaffold/`.
   Delete the demo files (`src/counter.ts`, `src/typescript.svg`, `public/vite.svg`, demo CSS).
3. `package.json`: `"name": "elevation-profile"`, `"private": true`, `"type": "module"`.
4. Install runtime deps: `maplibre-gl` (latest 6.x), `uplot` (latest).
5. Install dev deps: `vitest`, `jsdom`, `@vitest/coverage-v8`, `eslint`, `@eslint/js`, `typescript-eslint`,
   `eslint-config-prettier`, `globals`, `prettier`, `@playwright/test`.
6. After installing, **pin exact versions** (remove `^`/`~`) in package.json, run `npm install` again to update the lockfile.
   Check TS/ESLint compatibility (PLAN §2.1). Log chosen versions in `docs/DECISIONS.md`.

### 0.2 Config files
- `tsconfig.json`: `strict: true`, `noUncheckedIndexedAccess: true`, `noUnusedLocals: true`, `noUnusedParameters: true`,
  `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `lib: ["ES2022","DOM","DOM.Iterable","WebWorker"]`,
  `types: ["vite/client"]`, `include: ["src", "tests", "*.ts"]`, `skipLibCheck: true`, `noEmit: true`.
- `vite.config.ts`: `base: './'`, `build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1500 }`,
  `server: { host: true }`. Configure `build.rollupOptions.output.manualChunks` to put `maplibre-gl` in its own chunk.
- `vitest.config.ts`: `environment: 'node'` default, `include: ['tests/unit/**/*.test.ts']`, coverage v8 over `src/**`.
  (Individual test files that need DOM use `// @vitest-environment jsdom` docblock.)
- `eslint.config.js` (flat): `@eslint/js` recommended + `typescript-eslint` recommended(type-checked is optional) +
  `eslint-config-prettier`; ignores `dist`, `coverage`, `playwright-report`, `test-results`. Rule
  `@typescript-eslint/no-explicit-any: error`, `no-console: ['warn', { allow: ['warn','error'] }]`.
- `.prettierrc`: `{ "singleQuote": true, "printWidth": 110, "trailingComma": "all" }`; `.prettierignore` (dist, coverage, package-lock.json).
- `playwright.config.ts`: `testDir: 'tests/e2e'`, `webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', port: 4173, reuseExistingServer: true }`,
  `use: { baseURL: 'http://localhost:4173', trace: 'off' }`, projects: `desktop-chromium` (Desktop Chrome) and
  `mobile-chromium` (Pixel 7). If env `PW_CHROMIUM_PATH` is set, pass `launchOptions: { executablePath }`
  (cloud sessions have Chromium at `/opt/pw-browsers/chromium`).
- `.gitignore`: add `dist`, `coverage`, `playwright-report`, `test-results`, `.env*`, `logs/`, `.phase-runner/`.

### 0.3 Scripts in package.json
```json
"dev": "vite",
"build": "vite build",
"preview": "vite preview",
"lint": "eslint .",
"format": "prettier --write .",
"typecheck": "tsc --noEmit",
"test": "vitest",
"e2e": "playwright test",
"check": "npm run lint && npm run typecheck && npm test -- --run && npm run build"
```

### 0.4 App shell
- `index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`,
  `<meta name="theme-color" content="#1565c0">`, title "US Elevation Profile", `<link rel="icon" href="./favicon.svg">`.
  Body: `<div id="app"><div id="map" aria-label="Elevation map"></div><div id="ui-root"></div></div>`.
- `public/favicon.svg`: simple mountain glyph (two triangles) in #1565c0.
- `src/styles/base.css`: CSS variables (`--c-primary: #1565c0`, `--c-bg`, `--c-fg`, `--c-panel`, `--radius: 10px`,
  `--shadow`, `--font: system-ui, -apple-system, Segoe UI, Roboto, sans-serif`), reset, `html, body, #app { height: 100%; margin: 0 }`,
  `#map { position: absolute; inset: 0; }`. Dark panel vars under `@media (prefers-color-scheme: dark)`.
- `src/styles/layout.css` and `src/styles/components.css`: empty placeholders with a header comment.
- `src/config.ts`: copy PLAN §13 verbatim.
- `src/types.ts`: copy PLAN §3.4 verbatim.
- `src/state/store.ts`: implement PLAN §3.3 (createStore with get/set/subscribe; subscribe fires only if one of the
  listed keys changed by reference; `loadSettings()`/`saveSettings()` for the persisted subset with try/catch around
  localStorage). Export `defaultState()`.
- `src/ui/dom.ts`: `h(tag, props?, ...children)` helper (props: attributes, `class`, `style` object, `on*` listeners,
  `dataset`), plus `qs()`.
- `src/ui/toast.ts`: `toast(message, { type: 'info'|'error'|'success', timeoutMs = 4000 })` with a container
  `<div class="toasts" aria-live="polite">`.
- `src/util/units.ts`: `M_PER_FT = 0.3048`, `M_PER_MI = 1609.344`; `formatElevation(m, units)` → "1,234 ft"/"376 m";
  `formatDistance(m, units)` → "12.3 mi"/"19.8 km" (1 decimal < 100, 0 decimals ≥ 100); `formatGrade(pct)` → "+5.2 %";
  `toDisplayDistance(m, units)`, `toDisplayElevation(m, units)`, `fromDisplayDistance`.
- `src/util/http.ts`: `HttpError` (status, url), `TimeoutError`, `fetchJson<T>(url, { method, headers, body, timeoutMs = 15000, signal, retries = 1 })`:
  combines external signal with timeout via `AbortSignal.any` if available (else manual), retries only on network
  errors/5xx/429 with 500 ms × attempt backoff, never retries on abort.
- `src/util/debounce.ts`: `debounce(fn, ms)`, `throttle(fn, ms)`, `rafThrottle(fn)`.
- `src/main.ts`: imports CSS, creates the store, renders nothing else yet except a small header badge
  "US Elevation Profile" inside `#ui-root` (absolute, top-left). Export nothing.

### 0.5 Tests
- `tests/unit/units.test.ts`: conversions and formatting.
- `tests/unit/store.test.ts`: set/subscribe semantics; unsubscribe; settings persistence (mock localStorage via jsdom env).
- `tests/unit/http.test.ts`: retries on 500, no retry on 404, timeout raises TimeoutError (mock `globalThis.fetch` with `vi.fn`).
- `tests/e2e/smoke.spec.ts`: page loads, title correct, `#map` exists, no console errors.

### 0.6 GitHub workflows
- `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` exactly as PLAN §12.1–12.2. Use node 22.
  Before writing, check the latest major versions of `actions/checkout`, `actions/setup-node`, `actions/configure-pages`,
  `actions/upload-pages-artifact`, `actions/deploy-pages` (e.g. `gh api repos/actions/deploy-pages/releases/latest --jq .tag_name`
  or WebFetch); if you cannot check, use checkout@v4, setup-node@v4, configure-pages@v5, upload-pages-artifact@v3, deploy-pages@v4.
- The deploy workflow triggers on push to `main` and `workflow_dispatch`.

### 0.7 Docs
- `README.md`: project one-liner, features list (planned), local dev commands, deployment instructions (including the
  one-time "Settings → Pages → Source: GitHub Actions" step), Cloudflare Pages alternative, data sources & attribution
  (OpenFreeMap/OpenStreetMap contributors, AWS Terrain Tiles/Mapzen, Photon/komoot, OSRM, OpenRouteService), and the
  phase workflow (`scripts/run-phases.sh`).
- Update `docs/PROGRESS.md` Phase 00 checklist with the sub-items above, ticked.

## Acceptance
- `npm run check` passes.
- `npm run e2e -- --project=desktop-chromium --trace off` passes (smoke).
- `dist/index.html` references assets with relative paths (`./assets/...`).
- `git status` shows no `node_modules`/`dist` tracked.
