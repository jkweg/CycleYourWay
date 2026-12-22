import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './e2e',
  outputDir: './node_modules/.cache/playwright-results',
  workers: 2,
  fullyParallel: true,
  webServer: {
    command: 'node e2e/server.mjs',
    url: baseURL,
    reuseExistingServer: false,
    env: {
      VITE_APP_ORIGIN: baseURL,
      VITE_API_URL: 'https://api.invalid',
      VITE_MAP_TILES_URL: 'https://tiles.invalid/{z}/{x}/{y}.png',
      VITE_SUPABASE_URL: 'https://supabase.invalid',
      VITE_SUPABASE_ANON_KEY: 'test-anon-key',
      VITE_SENTRY_DSN: '',
    },
  },
  use: {
    baseURL,
    browserName: 'chromium',
    serviceWorkers: 'block',
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] },
  },
  projects: [
    { name: 'telefon', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'komputer', use: { viewport: { width: 1440, height: 900 } } },
  ],
})
