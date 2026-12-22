import { build, preview } from 'vite'

// Oddzielna paczka bez lokalnych plików .env. Podgląd bez proxy /api z vite.config.ts.
const config = { envDir: false, build: { outDir: 'node_modules/.cache/e2e-dist' }, logLevel: 'error' }
await build(config)
await preview({
  ...config,
  configFile: false,
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
