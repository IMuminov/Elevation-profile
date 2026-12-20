# Manual QA checklist

Run on: iPhone Safari, Android Chrome, desktop Chrome and Firefox. Use the live site or `npm run preview`.

## Map
- [ ] 3D terrain renders; pinch/scroll zoom, rotate, tilt are smooth (≥ 30 fps on a mid-range phone).
- [ ] Legend shows elevation ramp in the selected units; "Cursor:" updates on hover/tap.
- [ ] Terrain controls: 3D toggle, exaggeration, tint opacity, hillshade.
- [ ] Attribution shows OpenStreetMap / OpenFreeMap, Mapzen/AWS Terrain Tiles, Photon, and the active router.

## Routing
- [ ] Newark, NJ → Milwaukee, WI: ~870 mi (OSRM), two alternatives; selecting one redraws the line and profile.
- [ ] Add a stop; swap; pick on map; "use my location" (HTTPS/localhost only).
- [ ] Truck routing: Settings → paste OpenRouteService key → provider "Truck"; vehicle dimensions sent.
- [ ] Unroutable points (ocean) → "No driving route found" toast; inputs stay usable.

## Profile
- [ ] Expected values for Newark → Milwaukee: highest ≈ 2,250 ft in central PA; climb 20–25k ft.
- [ ] Hover/drag on chart moves the map marker; zoom buttons / "Next 10 mi" windows work.
- [ ] Steep sections list: tapping an item zooms the map there.
- [ ] Keyboard: focus chart, ←/→ moves cursor (Shift = 10×), Enter flies the map there.

## Live mode
- [ ] Start driving (route card): permission prompt, safety notice, snaps to route, the drive bar (To go, Elevation, Grade, Next steep grade) updates.
- [ ] Denied permission → clear toast, app still usable.
- [ ] Leaving the route: the drive bar says "Off the route", a new route from the current position replaces the old one, and "New route from here" asks for it at once.
- [ ] Wake lock keeps the screen on while live; steep alert (if enabled) vibrates/beeps once per section.

## Layout / UX
- [ ] Phone (360×740, 390×844): sheet collapsed → half when a route exists; drag handle to full; no overlaps.
- [ ] Tablet/desktop (768+): side panel + docked chart, collapsible.
- [ ] Dark mode: panels, chart axes and grid readable.
- [ ] Settings → switch to metric updates every label (stats, chart, legend, scale bar) without reload.
- [ ] Offline: toggle airplane mode → "You're offline" banner.

## Sharing / persistence / PWA
- [ ] Share copies/opens a link; opening it restores route, provider and units.
- [ ] Reload restores the last route; "Clear route" removes it.
- [ ] Import `tests/fixtures/sample.gpx`; Export GPX opens in another app with elevations.
- [ ] Install to home screen; app opens standalone; update toast appears after a new deploy.
