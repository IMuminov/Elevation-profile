import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { buildCsp } from './src/security/csp';

/** The Content-Security-Policy in the built index.html (src/security/csp.ts), with the hashes of its inline scripts. */
function cspMeta(): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build', // the dev server injects its own scripts; the policy is for what GitHub Pages serves
    transformIndexHtml: {
      order: 'post',
      handler(html: string): string {
        const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
          .map((m) => `sha256-${createHash('sha256').update(m[1] ?? '').digest('base64')}`);
        const meta = `<meta http-equiv="Content-Security-Policy" content="${buildCsp(hashes)}" />`;
        if (!/<meta charset="UTF-8" \/>/.test(html)) throw new Error('csp-meta: <meta charset> not found in index.html');
        return html.replace(/<meta charset="UTF-8" \/>/, (m) => `${m}\n    ${meta}`);
      },
    },
  };
}
import { BASEMAP_CACHE, BASEMAP_META_CACHE, BASEMAP_META_URL, BASEMAP_TILE_URL, DEM_CACHE, IMAGERY_CACHE } from './src/config';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/maplibre-gl')) return 'maplibre-gl';
          return undefined;
        },
      },
    },
  },
  server: { host: true },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'US Elevation Profile',
        short_name: 'Elevation',
        description: 'Driving routes with an interactive elevation profile and live look-ahead.',
        theme_color: '#eef1f4', // Instrument day page (the default scheme); the app updates <meta name="theme-color"> per scheme
        background_color: '#eef1f4',
        display: 'standalone',
        // both orientations: a dash-mounted phone is often landscape (the system rotation setting still applies)
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,mjs,woff2}'],
        globIgnores: ['**/*.map'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // control the page the worker was installed from, so the first visit's tiles are cached too (there is no older
        // worker on a first install; updates still wait for the user's Reload, registerType 'prompt')
        clientsClaim: true,
        navigateFallback: 'index.html',
        // the Finance API (including CSV downloads) must never get the app shell or a cached copy
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\//,
            handler: 'CacheFirst',
            options: {
              cacheName: DEM_CACHE.name,
              expiration: { maxEntries: DEM_CACHE.maxEntries, maxAgeSeconds: DEM_CACHE.maxAgeSeconds },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: BASEMAP_META_URL,
            handler: 'NetworkFirst',
            options: {
              cacheName: BASEMAP_META_CACHE.name,
              networkTimeoutSeconds: BASEMAP_META_CACHE.networkTimeoutSeconds,
              expiration: { maxEntries: BASEMAP_META_CACHE.maxEntries },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: BASEMAP_TILE_URL,
            handler: 'CacheFirst',
            options: {
              cacheName: BASEMAP_CACHE.name,
              expiration: { maxEntries: BASEMAP_CACHE.maxEntries, maxAgeSeconds: BASEMAP_CACHE.maxAgeSeconds },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // aerial photos barely change: cache first, so a place seen once opens at once next time
            urlPattern: IMAGERY_CACHE.urlPattern,
            handler: 'CacheFirst',
            options: {
              cacheName: IMAGERY_CACHE.name,
              expiration: { maxEntries: IMAGERY_CACHE.maxEntries, maxAgeSeconds: IMAGERY_CACHE.maxAgeSeconds },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // the toll index names the current region files: always asked from the network first (a cached copy only
            // offline), so a tariff update reaches the phone on the next route instead of one app start later
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.endsWith('/tolls/index.json'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ep-tolls-index',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 2 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // toll tariffs: never precached; a region file is fetched only when a route crosses it, then kept
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/tolls\/[^/]+\.json$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'ep-tolls',
              expiration: { maxEntries: 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // the Pilot / Flying J list: one small static file, fetched when a route first needs it, then kept
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/stops\/[^/]+\.json$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'ep-stops', expiration: { maxEntries: 4 }, cacheableResponse: { statuses: [200] } },
          },
          {
            // the state outlines ("150 mi → AZ" on the chart): one static file, fetched when driving first needs it
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/states\/[^/]+\.json$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'ep-states', expiration: { maxEntries: 2 }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern:
              /^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|api\.zippopotam\.us|router\.project-osrm\.org|api\.openrouteservice\.org)\//,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
    cspMeta(), // last, so it hashes the final inline scripts
  ],
});
