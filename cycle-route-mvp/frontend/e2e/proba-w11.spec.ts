import { expect, type Page } from '@playwright/test'
import { end, start, test } from './mocks'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const LNG = 19.951
type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const drafts = (page: Page): Promise<Any[]> => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('cycle-your-way', 1)
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const all = open.result.transaction('ride-drafts').objectStore('ride-drafts').getAll()
    all.onsuccess = () => { open.result.close(); resolve(all.result) }
  }
}))
const wipe = (page: Page) => page.evaluate(() => new Promise<void>(resolve => {
  const open = indexedDB.open('cycle-your-way', 1)
  open.onsuccess = () => {
    const tx = open.result.transaction('ride-drafts', 'readwrite')
    tx.objectStore('ride-drafts').clear()
    tx.oncomplete = () => { open.result.close(); resolve() }
  }
}))
const len = async (page: Page) => (await drafts(page))[0]?.runtime.track.length
const gps = async (page: Page, i: number) => {
  await page.context().setGeolocation({ latitude: 49.295 - i * 0.0005, longitude: LNG, accuracy: 5 })
  await page.waitForTimeout(250)
}
const skip = async (page: Page, seconds: number) => {
  for (let left = seconds; left > 0; left -= 10) { await page.clock.fastForward(Math.min(left, 10) * 1000); await page.waitForTimeout(120) }
}
async function seed(page: Page, points = 2) {
  await page.context().grantPermissions(['geolocation'])
  await gps(page, 0)
  await page.clock.install()
  await page.goto('/manifest.webmanifest')
  await page.evaluate(({ points }) => new Promise<void>(resolve => {
    const open = indexedDB.open('cycle-your-way', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('ride-drafts', { keyPath: 'sessionId' })
    open.onsuccess = () => {
      const now = Date.now(), tx = open.result.transaction('ride-drafts', 'readwrite')
      tx.objectStore('ride-drafts').put({
        sessionId: 'proba', ownerId: null, status: 'active', version: 1, updatedAt: new Date(now).toISOString(),
        route: { name: 'Zakopane', mode: 'ab', feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[19.95, 49.3], [19.951, 49.295], [19.952, 49.29]] }, properties: { summary: { distance: 1121, duration: 300 }, segments: [] } } },
        runtime: { track: Array.from({ length: points }, (_, i) => ({ lat: 49.3 - i * 0.0005, lng: 19.95, t: now })), startedAt: now - 1000, pausedMs: 0, offRouteEvents: 0, recalculations: 0, maxSpeedMps: 5 },
      })
      tx.oncomplete = () => { open.result.close(); resolve() }
    }
  }), { points })
}
const openTab = async (page: Page) => {
  await page.goto('/')
  await expect(page.getByText('Jazda wstrzymana')).toBeVisible({ timeout: 15_000 })
}
const resume = async (page: Page) => {
  await button(page, 'Wznów jazdę').click()
  await expect(page.getByText('GPS ±5 m')).toBeVisible()
  await page.waitForTimeout(250)
}
const finish = async (page: Page) => {
  await button(page, 'Zakończ nawigację').click()
  await expect(page.getByText('Koniec jazdy')).toBeVisible({ timeout: 4_000 })
}
const twice = (page: Page, name: string) => button(page, name).evaluate((el: HTMLElement) => { el.click(); el.click() })
const near = (value: number, wanted: number, tolerance: number) => expect(Math.abs(value - wanted), `${value} zamiast ${wanted}`).toBeLessThanOrEqual(tolerance)
const metres = (track: Any[]) => track.slice(1).reduce((sum, p, i) => {
  const r = Math.PI / 180, q = track[i], a = Math.sin((p.lat - q.lat) * r / 2) ** 2 + Math.cos(p.lat * r) * Math.cos(q.lat * r) * Math.sin((p.lng - q.lng) * r / 2) ** 2
  return sum + 2 * 6371000 * Math.asin(Math.sqrt(a))
}, 0)

test('jedna karta: cała jazda od planera', async ({ page, isMobile }) => {
  test.setTimeout(60_000)
  await page.context().grantPermissions(['geolocation'])
  await gps(page, 0)
  await page.clock.install()
  await page.goto('/')
  await page.getByText('Zaplanuj trasę', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
  if (isMobile) await button(page, /^Z A do B/).click()
  for (const [field, name] of [[isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu', 'Zakopane'], [isMobile ? 'Dokąd jedziesz?' : 'Adres lub miejsce docelowe', 'Krupówki']]) {
    await page.getByPlaceholder(field).fill(name)
    await page.getByRole('option', { name }).click()
  }
  const request = page.waitForRequest('https://api.invalid/api/route')
  await button(page, 'Wyznacz trasę').click()
  expect((await request).postDataJSON()).toMatchObject({ start, end })
  await expect(page.locator('.leaflet-overlay-pane path[fill="none"]')).toHaveCSS('opacity', '1')
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0)
  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await expect(page.getByText('GPS ±5 m')).toBeVisible()
  await gps(page, 1); await gps(page, 2)
  await skip(page, 10)
  expect(await len(page)).toBe(3)
  await gps(page, 3)
  await skip(page, 10)
  expect(await len(page)).toBe(4)
  await button(page, 'Wstrzymaj').click()
  await gps(page, 4)
  await skip(page, 60)
  let [d] = await drafts(page)
  expect(d.runtime.track.length).toBe(4)
  near(d.runtime.pausedMs, 60_000, 4_000)
  await resume(page)
  await gps(page, 5)
  await skip(page, 20)
  expect(await len(page)).toBe(5)
  await page.reload()
  await expect(page.getByText('Jazda wstrzymana')).toBeVisible({ timeout: 15_000 })
  await skip(page, 30)
  await resume(page)
  await gps(page, 6)
  await skip(page, 10)
  const before = await page.evaluate(() => Date.now())
  await finish(page)
  await expect.poll(async () => (await drafts(page))[0].status).toBe('completed')
  ;[d] = await drafts(page)
  expect(d.runtime.track.length).toBe(6)
  expect(d.summary.pointCount).toBe(6)
  near(d.summary.distanceMeters, metres(d.runtime.track), 1)
  near(d.runtime.pausedMs, 90_000, 6_000)
  near(d.summary.durationSeconds * 1000, before - d.runtime.startedAt - d.runtime.pausedMs, 2_000)
  await page.reload()
  await expect(page.getByText('Odzyskano niezapisaną jazdę z tego urządzenia.')).toBeVisible({ timeout: 15_000 })
  expect((await drafts(page))[0]).toEqual(d)
})

test('pauza w obu kartach, wznowienie w drugiej, potem w pierwszej', async ({ page }) => {
  await seed(page); await openTab(page)
  const b = await page.context().newPage(); await openTab(b)
  await resume(page); await gps(page, 1); await skip(page, 10)
  await button(page, 'Wstrzymaj').click(); await skip(page, 40)
  const saved = (await drafts(page))[0]
  await resume(b); await gps(b, 2); await skip(b, 20)
  let [d] = await drafts(b)
  expect(d.runtime.track.length).toBe(saved.runtime.track.length + 1)
  near(d.runtime.pausedMs, saved.runtime.pausedMs, 4_000)
  await button(b, 'Wstrzymaj').click(); await skip(b, 20)
  await resume(page); await gps(page, 3); await skip(page, 10)
  ;[d] = await drafts(page)
  expect(d.runtime.track.length).toBe(saved.runtime.track.length + 2)
  await finish(page); await expect.poll(async () => (await drafts(page))[0].status).toBe('completed')
  await skip(b, 20)
  expect((await drafts(b))[0]).toMatchObject({ status: 'completed', summary: { pointCount: saved.runtime.track.length + 2 } })
})

test('obie karty jadą naraz: zostaje dłuższy ślad', async ({ page }) => {
  await seed(page); await openTab(page)
  const b = await page.context().newPage(); await openTab(b)
  await resume(page); await gps(page, 1)
  await resume(b); await gps(b, 2); await gps(b, 3)
  let longest = 0
  for (let i = 4; i < 7; i += 1) {
    await gps(page, i); await skip(page, 10)
    const now = (await len(page))!
    expect(now).toBeGreaterThanOrEqual(longest); longest = now
  }
  await finish(b)
  await expect.poll(async () => (await drafts(b))[0].status).toBe('completed')
  expect(await len(b)).toBeGreaterThanOrEqual(longest)
  await gps(page, 7); await skip(page, 10)
  const alert = page.getByRole('alert').filter({ hasText: 'zakończona lub usunięta w innej karcie' })
  await expect(alert).toBeInViewport({ ratio: 1 })
  expect(await alert.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })).toBe(true)
  await page.screenshot({ path: `node_modules/.cache/w11-komunikat-${test.info().project.name}.png` })
  await finish(page); await page.waitForTimeout(300)
  expect(await len(page)).toBe(longest + 1)
})

test('podwójne kliknięcie Wznów i Zakończ', async ({ page }) => {
  await seed(page); await openTab(page)
  await skip(page, 60)
  await twice(page, 'Wznów jazdę'); await page.waitForTimeout(400)
  await skip(page, 10)
  if (await page.getByText('Jazda wstrzymana').isVisible()) await resume(page)
  await gps(page, 1); await skip(page, 10)
  near((await drafts(page))[0].runtime.pausedMs, 60_000, 12_000)
  await twice(page, 'Zakończ nawigację')
  await expect(page.getByText('Koniec jazdy')).toHaveCount(1)
  await page.waitForTimeout(300)
  const all = await drafts(page)
  expect(all).toHaveLength(1)
  expect(all[0]).toMatchObject({ status: 'completed', summary: { pointCount: 3 } })
})

test('Wznów i od razu Zakończ', async ({ page }) => {
  await seed(page); await openTab(page); await skip(page, 60)
  await page.evaluate(() => {
    const all = [...document.querySelectorAll('button')]
    all.find(b => b.textContent === 'Wznów jazdę')!.click()
    all.find(b => b.getAttribute('aria-label') === 'Zakończ nawigację')!.click()
  })
  await expect(page.getByText('Koniec jazdy')).toBeVisible()
  await expect.poll(async () => (await drafts(page))[0].status).toBe('completed')
  const [d] = await drafts(page)
  near(d.runtime.pausedMs, 60_000, 4_000); expect(d.summary.durationSeconds).toBeLessThan(6)
})

test('brak miejsca: jazda trwa, komunikat widać, po zwolnieniu zapis wraca', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args as [unknown])
      if ((window as unknown as { full?: boolean }).full) this.transaction.abort()
      return request
    }
  })
  await seed(page); await openTab(page); await resume(page); await gps(page, 1); await skip(page, 10)
  await page.evaluate(() => { (window as unknown as { full: boolean }).full = true })
  await gps(page, 2); await skip(page, 10)
  await expect(page.getByText(/Nie można aktualizować lokalnej kopii/)).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('GPS ±5 m')).toBeVisible()
  expect(await len(page)).toBe(3)
  await page.evaluate(() => { (window as unknown as { full: boolean }).full = false })
  await gps(page, 3); await skip(page, 10)
  await expect(page.getByText(/Nie można aktualizować lokalnej kopii/)).toBeHidden()
  expect(await len(page)).toBe(5)
  await page.evaluate(() => { (window as unknown as { full: boolean }).full = true })
  await finish(page)
  await expect(page.getByText(/Nie udało się zachować jazdy na tym urządzeniu/)).toBeVisible()
})

test('baza przeglądarki nie odpowiada: Zakończ nadal pokazuje podsumowanie', async ({ page }) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...args) {
      return (window as unknown as { hang?: boolean }).hang ? ({} as IDBOpenDBRequest) : open.apply(this, args)
    }
  })
  await seed(page); await openTab(page); await resume(page); await gps(page, 1); await skip(page, 10)
  await page.evaluate(() => { (window as unknown as { hang: boolean }).hang = true })
  await skip(page, 10)
  await finish(page)
})

test('zapis znika w trakcie jazdy w jedynej karcie: ślad z pamięci nie ginie', async ({ page }) => {
  await seed(page); await openTab(page); await resume(page); await gps(page, 1); await skip(page, 10)
  await wipe(page)
  await gps(page, 2); await skip(page, 20)
  await finish(page)
  await expect.poll(async () => (await drafts(page))[0]?.summary?.pointCount).toBe(4)
})

test('druga karta wznawia 10 minut po zamknięciu pierwszej: przerwa to nie jazda', async ({ page }) => {
  await seed(page); await openTab(page)
  const b = await page.context().newPage(); await openTab(b)
  await resume(page); await gps(page, 1); await skip(page, 20)
  await page.close()
  await b.clock.fastForward(600_000); await b.waitForTimeout(300)
  await resume(b); await finish(b)
  await expect.poll(async () => (await drafts(b))[0].status).toBe('completed')
  expect((await drafts(b))[0].summary.durationSeconds).toBeLessThan(60)
})

test('odświeżenie po 10 minutach zamknięcia: przerwa to nie jazda', async ({ page }) => {
  await seed(page); await openTab(page); await resume(page); await gps(page, 1); await skip(page, 20)
  await page.goto('/manifest.webmanifest')
  await page.clock.fastForward(600_000)
  await openTab(page); await resume(page); await finish(page)
  await expect.poll(async () => (await drafts(page))[0].status).toBe('completed')
  expect((await drafts(page))[0].summary.durationSeconds).toBeLessThan(60)
})
