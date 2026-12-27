import { expect, type Page } from '@playwright/test'
import { halfway, start, test } from './mocks'

const SESSION = 'ride-in-two-tabs'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

type Draft = { status: string; updatedAt: string; runtime: { track: { lat: number }[] } }

const storedDrafts = (page: Page) => page.evaluate(() => new Promise<Draft[]>((resolve, reject) => {
  const open = indexedDB.open('cycle-your-way', 1)
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const request = open.result.transaction('ride-drafts').objectStore('ride-drafts').getAll()
    request.onsuccess = () => {
      open.result.close()
      resolve(request.result)
    }
  }
}))
const trackLength = async (page: Page) => (await storedDrafts(page))[0]?.runtime.track.length

/** Szkic w formacie sprzed zmiany, żeby sprawdzić też wczytywanie starych jazd. */
async function seedRide(page: Page, points: number) {
  await page.evaluate(({ sessionId, points, start }) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('cycle-your-way', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('ride-drafts', { keyPath: 'sessionId' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const now = Date.now()
      const transaction = open.result.transaction('ride-drafts', 'readwrite')
      transaction.objectStore('ride-drafts').put({
        sessionId,
        ownerId: null,
        status: 'active',
        version: 1,
        updatedAt: new Date(now).toISOString(),
        route: {
          name: 'Zakopane',
          mode: 'ab',
          feature: {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[19.95, 49.3], [19.951, 49.295], [19.952, 49.29]] },
            properties: { summary: { distance: 1121, duration: 300 }, segments: [] },
          },
        },
        runtime: {
          track: Array.from({ length: points }, (_, i) => ({ lat: start.lat - i * 0.0005, lng: start.lng, t: now - 1000 })),
          startedAt: now - 1000,
          pausedMs: 0,
          offRouteEvents: 0,
          recalculations: 0,
          maxSpeedMps: 5,
        },
      })
      transaction.oncomplete = () => {
        open.result.close()
        resolve()
      }
    }
  }), { sessionId: SESSION, points, start })
}

async function openPausedTab(page: Page) {
  await page.clock.install()
  await page.goto('/')
  await expect(page.getByText('Jazda wstrzymana')).toBeVisible({ timeout: 15_000 })
}

/** Dwa zapisy kontrolne: wcześniejszy mógł już trwać, gdy zmienił się ślad. */
async function checkpoint(page: Page) {
  for (let i = 0; i < 2; i += 1) {
    await page.clock.fastForward(10_000)
    await page.waitForTimeout(200)
  }
}

async function openTwoTabs(page: Page, points: number) {
  await page.context().grantPermissions(['geolocation'])
  await page.context().setGeolocation({ latitude: halfway.lat, longitude: halfway.lng, accuracy: 5 })
  await page.goto('/manifest.webmanifest')
  await seedRide(page, points)
  await openPausedTab(page)
  const second = await page.context().newPage()
  await openPausedTab(second)
  return second
}

async function rideOn(page: Page, points: number, latitude = 49.294) {
  await button(page, 'Wznów jazdę').click()
  // „GPS ±5 m” widać też podczas pauzy, a pozycja z pauzy nie trafia do śladu i WebKit jej nie powtórzy.
  await expect(button(page, 'Wstrzymaj')).toBeVisible()
  await page.context().setGeolocation({ latitude, longitude: halfway.lng, accuracy: 5 })
  await expect(async () => {
    await checkpoint(page)
    expect(await trackLength(page)).toBe(points)
  }).toPass({ timeout: 8_000 })
}

test('punkt GPS z chwili wznowienia trafia do śladu', async ({ page }) => {
  await page.addInitScript(({ latitude, longitude }) => {
    const watch = navigator.geolocation.watchPosition.bind(navigator.geolocation)
    navigator.geolocation.watchPosition = (onUpdate, ...rest) => {
      // Przycisk pojawia się przed efektami Reacta. Obserwator zdąży podać pozycję właśnie wtedy.
      new MutationObserver((_, observer) => {
        if (![...document.querySelectorAll('button')].some(({ textContent }) => textContent === 'Wstrzymaj')) return
        observer.disconnect()
        onUpdate({ coords: { latitude, longitude, accuracy: 5 }, timestamp: Date.now() } as GeolocationPosition)
      }).observe(document.body, { childList: true, subtree: true, characterData: true })
      return watch(onUpdate, ...rest)
    }
  }, { latitude: 49.294, longitude: halfway.lng })
  await openTwoTabs(page, 2)
  await button(page, 'Wznów jazdę').click()
  await expect(button(page, 'Wstrzymaj')).toBeVisible()
  await checkpoint(page)
  expect(await trackLength(page)).toBe(3)
})

test('wstrzymana karta nie cofa śladu, a po wznowieniu jedzie od najnowszego', async ({ page }) => {
  const second = await openTwoTabs(page, 2)
  await rideOn(page, 3)
  // Zegar jest wspólny dla kart, więc po zamknięciu pierwszej zapisuje już tylko wstrzymana.
  await page.close()
  const [before] = await storedDrafts(second)
  await checkpoint(second)
  expect((await storedDrafts(second))[0]).toEqual(before)

  await rideOn(second, 4, 49.292)
  await second.reload()
  await expect(second.getByText('Jazda wstrzymana')).toBeVisible()
  expect(await trackLength(second)).toBe(4)
})

test('zakończona jazda nie wraca z drugiej karty', async ({ page }) => {
  const second = await openTwoTabs(page, 2)
  await rideOn(page, 3)
  await button(page, 'Zakończ nawigację').click()
  await expect(page.getByText('Koniec jazdy')).toBeVisible()
  await expect.poll(async () => (await storedDrafts(page))[0].status).toBe('completed')

  await checkpoint(second)
  expect((await storedDrafts(page))[0]).toMatchObject({ status: 'completed' })
  expect(await trackLength(page)).toBe(3)
  await button(second, 'Wznów jazdę').click()
  await expect(second.getByText('Koniec jazdy')).toBeVisible()
})

test('zakończenie w drugiej karcie zachowuje najnowszy ślad', async ({ page }) => {
  const second = await openTwoTabs(page, 1)
  await rideOn(page, 2)
  await button(second, 'Zakończ nawigację').click()
  await expect(second.getByText('Koniec jazdy')).toBeVisible()
  await expect.poll(async () => (await storedDrafts(page))[0]?.status).toBe('completed')
  await checkpoint(page)
  expect((await storedDrafts(page))[0]).toMatchObject({ status: 'completed' })
  expect(await trackLength(page)).toBe(2)
})

test('odrzucona jazda nie wraca z drugiej karty', async ({ page }) => {
  const second = await openTwoTabs(page, 1)
  await button(page, 'Zakończ nawigację').click()
  await expect.poll(() => storedDrafts(page)).toEqual([])
  await checkpoint(second)
  expect(await storedDrafts(page)).toEqual([])
  await button(second, 'Wznów jazdę').click()
  await expect(second.getByText('Jazda wstrzymana')).toBeHidden()
  expect(await storedDrafts(page)).toEqual([])
})
