import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { PAGES, renderPageHtml, type PageId } from './src/lib/pageMeta'

const pkg = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'package.json'), 'utf8'),
) as { version: string }

/** Copies the built index.html for each document address, so robots without JavaScript get its own head. */
function documentPages(): Plugin {
  return {
    name: 'cyw-document-pages',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) throw new Error('Brak katalogu wyjściowego')
      const html = readFileSync(join(dir, 'index.html'), 'utf8')
      for (const id of Object.keys(PAGES) as PageId[]) {
        // For the home page this only checks that index.html matches pageMeta.
        const page = renderPageHtml(html, id)
        if (id === 'home') continue
        for (const path of [PAGES[id].path, ...PAGES[id].aliases]) {
          mkdirSync(join(dir, path), { recursive: true })
          writeFileSync(join(dir, path, 'index.html'), page)
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), documentPages()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(`cycleyourway@${pkg.version}`),
  },
  build: {
    // Small fonts stay files. Inside the stylesheet they would delay the first paint.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
})
