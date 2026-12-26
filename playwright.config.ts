import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.PW_CHROMIUM_PATH;
const launchOptions = executablePath ? { executablePath, args: ['--no-sandbox'] } : {};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: true,
    timeout: 180_000,
  },
  use: { baseURL: 'http://localhost:4173', trace: 'off', serviceWorkers: 'block',
    // the pages are checked as they stand, not half way through a move: motion.spec.ts, glass.spec.ts and
    // menusize.spec.ts turn the full motion back on and check the moves themselves
    contextOptions: { reducedMotion: 'reduce' },
    // the menu keeps its size; tests/e2e/menusize.spec.ts turns the shrinking back on
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'ep:menuFold', value: 'off' }] }] },
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'], launchOptions } },
  ],
});
