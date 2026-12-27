import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
const screens = {
  telefon: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  komputer: { viewport: { width: 1440, height: 900 } },
}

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
    serviceWorkers: 'block',
  },
  projects: (['chromium', 'webkit'] as const).flatMap(browserName =>
    Object.entries(screens).map(([name, screen]) => ({
      name: `${browserName}-${name}`,
      use: {
        ...screen,
        browserName,
        ...(browserName === 'chromium'
          ? { launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] } }
          : {}),
      },
    })),
  ),
})
