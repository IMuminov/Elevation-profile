import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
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
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,mjs}'],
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
            // aerial photos and topo maps barely change: cache first, so the immersive view's preload pays off
            urlPattern: IMAGERY_CACHE.urlPattern,
            handler: 'CacheFirst',
            options: {
              cacheName: IMAGERY_CACHE.name,
              expiration: { maxEntries: IMAGERY_CACHE.maxEntries, maxAgeSeconds: IMAGERY_CACHE.maxAgeSeconds },
              cacheableResponse: { statuses: [0, 200] },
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
            urlPattern:
              /^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|api\.zippopotam\.us|router\.project-osrm\.org|api\.openrouteservice\.org)\//,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
});
