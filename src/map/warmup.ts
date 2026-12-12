// Network warm-up for the Map page, kept out of the lazy map chunk (no MapLibre code here): while MapLibre downloads,
// open the connections to the tile servers and fetch the basemap style, so the map does not do these one after another.
import type { StyleSpecification } from 'maplibre-gl';
import { BASEMAP_STYLE_URL, STYLE_TIMEOUT_MS, TERRARIUM_URL } from '../config';
import { fetchJson } from '../util/http';

export function preconnect(urls: readonly string[], doc: Document = document): void {
  for (const url of urls) {
    const origin = new URL(url).origin;
    if (doc.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) continue;
    const link = doc.createElement('link');
    link.rel = 'preconnect';
    link.href = origin;
    link.crossOrigin = 'anonymous'; // tiles and the style are fetched with CORS
    doc.head.append(link);
  }
}

/** Starts the map's network work; resolves with the basemap style (createMap's first attempt uses it). */
export function warmMapNetwork(): Promise<StyleSpecification> {
  preconnect([BASEMAP_STYLE_URL, TERRARIUM_URL]);
  const style = fetchJson<StyleSpecification>(BASEMAP_STYLE_URL, { timeoutMs: STYLE_TIMEOUT_MS, retries: 0 });
  style.catch(() => undefined); // createMap reports a failure (and offers Retry)
  return style;
}
