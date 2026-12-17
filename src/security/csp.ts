// The site's Content-Security-Policy (Phase 20 of elevation-android). GitHub Pages cannot send headers, so the build
// puts it in a <meta http-equiv> as the first thing in <head> (vite.config.ts). Pure: tests/unit/security/csp.test.ts.
// Every server the page may talk to comes from the addresses in src/config.ts, so a new one is added there, not here.
import {
  BASEMAP_STYLE_URL, FX, LOADS, NOMINATIM_URL, ORS_URL, OSRM_URL, PHOTON_URL, RASTER_BASEMAPS, TERRARIUM_URL, TRIP,
  VALHALLA_URL, ZIP_LOOKUP_URL, WEATHER,
} from '../config';

/** Telegram's login button: its script, and the window/frame it opens. */
const TELEGRAM_FRAME = 'https://oauth.telegram.org';

/** `https://host[:port]` of an address (a tile template's `{z}` is fine: only the origin is read). */
export const originOf = (url: string): string => new URL(url).origin;

/** Every server the page fetches from (tiles, styles, search, routing, weather, rates, the bot). */
export function connectOrigins(): string[] {
  const urls = [
    TERRARIUM_URL, BASEMAP_STYLE_URL, RASTER_BASEMAPS.satellite.tiles,
    PHOTON_URL, NOMINATIM_URL, ZIP_LOOKUP_URL, VALHALLA_URL, OSRM_URL, ORS_URL,
    LOADS.api, TRIP.api, WEATHER.now.url, WEATHER.openMeteo.historical, WEATHER.openMeteo.archive, WEATHER.iem.asos, FX.cbuUrl, FX.fallbackUrl,
  ];
  return [...new Set(urls.map(originOf))].sort();
}

/**
 * The policy. `inlineScriptHashes` are the `sha256-…` of the page's own inline <script>s (computed by the build).
 * - script: the site's own files, those inline scripts, Telegram's login script. 'unsafe-eval' only because that
 *   script runs its `data-onauth` text with eval; no inline handlers or other sites' scripts are allowed.
 * - style 'unsafe-inline': MapLibre and uPlot add <style>/style attributes.
 * - worker blob:: MapLibre's worker. img blob:/data:: map images.
 */
export function buildCsp(inlineScriptHashes: readonly string[]): string {
  const hashes = inlineScriptHashes.map((h) => `'${h}'`);
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...hashes, "'unsafe-eval'", originOf(LOADS.widgetSrc)]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...connectOrigins()]],
    ['worker-src', ["'self'", 'blob:']],
    ['frame-src', [TELEGRAM_FRAME]],
    ['manifest-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}
