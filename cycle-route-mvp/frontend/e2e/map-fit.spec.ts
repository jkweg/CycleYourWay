import { expect, type Page } from '@playwright/test'
import { end, start, test } from './mocks'

const shared = {
  name: 'Zakopane', mode: 'AtoB', distance_km: 1.12, duration_seconds: 300,
  geojson: {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[start.lng, start.lat, 820], [end.lng, end.lat, 860]] },
      properties: { summary: { distance: 1121, duration: 300 } },
    }],
  },
}
const id = '33333333-3333-4333-8333-333333333333'
const user = { id: '22222222-2222-4222-8222-222222222222', email: 'test@example.com', aud: 'authenticated' }
const map = (page: Page) => page.locator('.leaflet-container')
const line = (page: Page) => page.locator('.leaflet-overlay-pane path[fill="none"]')

/** Ile pikseli trasy wystaje poza widoczną część mapy (na telefonie dół zasłania panel). */
async function hiddenPixels(page: Page, mobile: boolean) {
  const route = (await line(page).boundingBox())!
  const area = (await map(page).boundingBox())!
  const bottom = mobile ? (await page.getByRole('button', { name: 'Zwiń panel' }).boundingBox())!.y : area.y + area.height
  return Math.max(
    area.y - route.y, route.y + route.height - bottom,
    area.x - route.x, route.x + route.width - area.x - area.width, 0,
  )
}

/** Otwiera link, a trasę oddaje dopiero wtedy, gdy mapa stoi już na ekranie w pełnej wysokości. */
async function openSharedRoute(page: Page, row = shared) {
  await page.route('https://supabase.invalid/rest/v1/rpc/get_shared_route*', async route => {
    await map(page).waitFor()
    await route.fulfill({ json: [row] })
  })
  await page.goto('/?share=11111111-1111-4111-8111-111111111111')
  await page.getByRole('button', { name: 'Pomiń' }).click()
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  // Przed dopasowaniem trasa jest kropką na mapie Polski.
  await expect.poll(async () => (await line(page).boundingBox())?.height ?? 0).toBeGreaterThan(100)
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0)
}

test('udostępniona trasa mieści się na mapie, także po zmianie rozmiaru okna', async ({ page, isMobile }) => {
  await openSharedRoute(page)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
  await page.setViewportSize(isMobile ? { width: 360, height: 640 } : { width: 1100, height: 640 })
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
})

// Pełna linia objeżdża prostą z `geometry` szerokim łukiem, więc widać i zakręty, i kadr.
const detour = [
  [start.lng, start.lat, 820], [start.lng + 0.012, start.lat - 0.002, 830],
  [start.lng + 0.014, start.lat - 0.006, 850], [end.lng, end.lat, 860],
]
const simplified = {
  ...shared,
  geojson: {
    ...shared.geojson,
    features: shared.geojson.features.map(feature => ({
      ...feature, properties: { ...feature.properties, cyw_full_coordinates: detour },
    })),
  },
}
/** Liczba odcinków każdej narysowanej warstwy trasy: jasnego brzegu i samej linii. */
const drawn = (page: Page) => page.locator('.leaflet-overlay-pane path').evaluateAll(paths =>
  paths.map(path => path.getAttribute('d')!.split('L').length - 1))

async function expectFullLine(page: Page, isMobile: boolean) {
  await expect.poll(() => drawn(page)).toEqual([3, 3])
  await expect.poll(async () => (await line(page).boundingBox())!.width).toBeGreaterThan(100)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
}

test('link z uproszczoną linią rysuje i kadruje pełną', async ({ page, isMobile }) => {
  await openSharedRoute(page, simplified)
  await expectFullLine(page, isMobile)
})

test('trasa z linku bez pełnej linii rysuje się z tej, którą ma', async ({ page }) => {
  await openSharedRoute(page)
  expect(await drawn(page)).toEqual([1, 1])
})

test('zapisana trasa z uproszczoną linią rysuje i kadruje pełną', async ({ page, isMobile }) => {
  await page.route('https://supabase.invalid/**', route => {
    const { pathname } = new URL(route.request().url())
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (pathname === '/auth/v1/user') return route.fulfill({ json: user, headers })
    const row = { ...simplified, id, user_id: user.id, tags: [], is_favorite: false, created_at: '2026-12-01T10:00:00Z' }
    const one = route.request().headers().accept?.includes('vnd.pgrst.object')
    return route.fulfill({ json: pathname !== '/rest/v1/saved_routes' ? [] : one ? row : [row], headers })
  })
  await page.addInitScript(account => {
    const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '')
    const expires = Math.floor(Date.now() / 1000) + 86_400
    const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: account.id, exp: expires }), 'x'].join('.')
    localStorage.setItem('sb-supabase-auth-token', JSON.stringify({
      access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 86_400, expires_at: expires, user: account,
    }))
  }, user)
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
  await page.getByRole('button', { name: /^Zapisane/ }).first().click()
  await page.getByRole('listitem').filter({ hasText: 'Zakopane' }).getByRole('button', { name: 'Pokaż' }).click()
  await expectFullLine(page, isMobile)
})

test('mapa przesunięta ręcznie nie wraca do trasy po zmianie rozmiaru okna', async ({ page, isMobile }) => {
  await openSharedRoute(page)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
  const area = (await map(page).boundingBox())!
  const x = area.x + area.width / 2 - 100
  await page.mouse.move(x, area.y + 200)
  await page.mouse.down()
  await page.mouse.move(x, area.y + 500, { steps: 5 })
  // Bez rozpędu: puszczona w ruchu mapa jedzie dalej i trasa potrafi całkiem zniknąć.
  await page.waitForTimeout(100)
  await page.mouse.up()
  await expect.poll(() => hiddenPixels(page, isMobile)).toBeGreaterThan(50)
  await page.setViewportSize(isMobile ? { width: 360, height: 780 } : { width: 1300, height: 860 })
  await page.waitForTimeout(500)
  expect(await hiddenPixels(page, isMobile)).toBeGreaterThan(50)
})

test('po wyczyszczeniu trasy kafelki sięgają dołu mapy', async ({ page, isMobile }) => {
  test.skip(isMobile, 'na telefonie mapa zawsze zajmuje cały ekran')
  await openSharedRoute(page)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
  await page.getByRole('button', { name: 'Wyczyść' }).first().click()
  await expect(line(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => {
    const area = document.querySelector('.leaflet-container')!.getBoundingClientRect()
    const tiles = [...document.querySelectorAll('.leaflet-tile')].map(tile => tile.getBoundingClientRect().bottom)
    return area.bottom - Math.max(...tiles)
  })).toBeLessThanOrEqual(0)
})
