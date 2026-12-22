// Minimalny service worker — instalacja PWA + aplikacja bez sieci.
// NIE cache'ujemy odpowiedzi API / Supabase (dane tras muszą być zawsze świeże).
// Zasada: index.html trafia do pamięci dopiero, gdy są w niej wszystkie jego pliki JS i CSS.
const CACHE = 'cyw-shell-v5'
const SHELL = '/index.html'
const ICONS = ['/manifest.webmanifest', '/app-icon.png', '/favicon.png', '/apple-touch-icon.png']

const shouldBypassCache = (request, url) => {
  if (request.method !== 'GET') return true

  // Cross-origin data backends — always network (browser default).
  if (url.origin !== self.location.origin) return true

  if (url.pathname.startsWith('/api')) return true

  const accept = request.headers.get('Accept') || ''
  if (accept.includes('application/json')) return true

  return false
}

const isHtml = (response) => (response.headers.get('Content-Type') || '').includes('text/html')

// Vite wpisuje nazwy plików (z hashem) wprost w HTML i JS, także tych wczytywanych później.
const findAssets = (text) =>
  [...text.matchAll(/["'`](?:\.\/|\/?assets\/)([\w.-]+-[\w-]{8}\.(?:js|css))["'`]/g)].map(
    (match) => `/assets/${match[1]}`,
  )

/** Wszystkie pliki JS i CSS jednej wersji: Map adres → odpowiedź. */
const collectBuild = async (html, load) => {
  const build = new Map()
  const visit = async (path) => {
    if (build.has(path)) return
    build.set(path, null)
    const response = await load(path)
    build.set(path, response)
    if (response && path.endsWith('.js')) {
      await Promise.all(findAssets(await response.clone().text()).map(visit))
    }
  }
  await Promise.all(findAssets(html).map(visit))
  return build
}

/** Zapisuje wersję w całości albo odrzuca obietnicę i zostawia poprzednią. */
const storeBuild = async (page) => {
  const cache = await caches.open(CACHE)
  const html = await page.clone().text()
  const previous = await cache.match(SHELL)
  const previousHtml = previous ? await previous.text() : ''
  if (html === previousHtml) return

  const build = await collectBuild(html, async (path) => {
    const response = (await cache.match(path)) || (await fetch(path, { priority: 'low' }))
    if (!response.ok || isHtml(response)) throw new Error(`Brak pliku ${path}`)
    return response
  })
  if (build.size === 0) throw new Error('To nie jest strona aplikacji')

  await Promise.all([...build].map(([path, response]) => cache.put(path, response)))
  await cache.put(SHELL, page)

  // Pliki poprzedniej wersji zostają dla otwartych kart, starsze usuwamy.
  const old = await collectBuild(previousHtml, (path) => cache.match(path))
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url)
    if (/^\/assets\/.*\.(js|css)$/.test(pathname) && !build.has(pathname) && !old.has(pathname)) {
      await cache.delete(request)
    }
  }
}

const install = async () => {
  const page = await fetch('/', { cache: 'no-store' })
  if (!page.ok || !isHtml(page)) throw new Error('Brak strony aplikacji')
  await storeBuild(page)
  await (await caches.open(CACHE)).addAll(ICONS)
  await self.skipWaiting()
}

// Otwarta karta może jeszcze potrzebować plików starej wersji, więc najpierw je przenosimy.
// v4 mogło zapisać HTML pod adresem brakującego pliku z /assets/ — tego nie bierzemy.
const activate = async () => {
  const cache = await caches.open(CACHE)
  for (const key of await caches.keys()) {
    if (key === CACHE) continue
    const oldCache = await caches.open(key)
    for (const request of await oldCache.keys()) {
      if (!new URL(request.url).pathname.startsWith('/assets/')) continue
      const response = await oldCache.match(request)
      if (response && !isHtml(response) && !(await cache.match(request))) {
        await cache.put(request, response)
      }
    }
    await caches.delete(key)
  }
  await self.clients.claim()
}

self.addEventListener('install', (event) => event.waitUntil(install()))
self.addEventListener('activate', (event) => event.waitUntil(activate()))

const fromCache = async (key) =>
  (await (await caches.open(CACHE)).match(key, { ignoreVary: true })) || Response.error()

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  if (shouldBypassCache(request, url)) {
    return
  }

  const isPage = request.mode === 'navigate'
  const isAsset = url.pathname.startsWith('/assets/')

  // Zawsze network-first, żeby deploy od razu działał; pamięć dopiero bez sieci.
  event.respondWith(
    fetch(request)
      .then((response) => {
        const clone = response.clone()
        if (isPage && !isAsset && response.ok && isHtml(response)) {
          event.waitUntil(storeBuild(clone).catch(() => undefined))
        } else if (!isPage && response.ok && !(isAsset && isHtml(response))) {
          event.waitUntil(
            caches.open(CACHE).then((cache) => cache.put(request, clone)).catch(() => undefined),
          )
        }
        return response
      })
      .catch(() => fromCache(isPage ? SHELL : request)),
  )
})
