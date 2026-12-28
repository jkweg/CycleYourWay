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
async function openSharedRoute(page: Page) {
  await page.route('https://supabase.invalid/rest/v1/rpc/get_shared_route*', async route => {
    await map(page).waitFor()
    await route.fulfill({ json: [shared] })
  })
  await page.goto('/?share=11111111-1111-4111-8111-111111111111')
  await page.getByRole('button', { name: 'Pomiń' }).click()
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  // Przed dopasowaniem trasa jest kropką na mapie Polski.
  await expect.poll(async () => (await line(page).boundingBox())?.height ?? 0).toBeGreaterThan(200)
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0)
}

test('udostępniona trasa mieści się na mapie, także po zmianie rozmiaru okna', async ({ page, isMobile }) => {
  await openSharedRoute(page)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
  await page.setViewportSize(isMobile ? { width: 360, height: 640 } : { width: 1100, height: 640 })
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
})

test('mapa przesunięta ręcznie nie wraca do trasy po zmianie rozmiaru okna', async ({ page, isMobile }) => {
  await openSharedRoute(page)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
  const area = (await map(page).boundingBox())!
  const x = area.x + area.width / 2 - 100
  await page.mouse.move(x, area.y + 200)
  await page.mouse.down()
  await page.mouse.move(x, area.y + 500, { steps: 5 })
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
