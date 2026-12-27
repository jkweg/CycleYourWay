import { expect, type Page } from '@playwright/test'
import { halfway, start, test } from './mocks'

const SESSION = 'ride-in-two-tabs'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

type Draft = {
  status: string
  updatedAt: string
  runtime: { track: { lat: number }[] }
  summary?: { durationSeconds: number }
}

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

async function openOneTab(page: Page, points: number) {
  await page.context().grantPermissions(['geolocation'])
  await page.context().setGeolocation({ latitude: halfway.lat, longitude: halfway.lng, accuracy: 5 })
  await page.goto('/manifest.webmanifest')
  await seedRide(page, points)
  await openPausedTab(page)
}

async function openTwoTabs(page: Page, points: number) {
  await openOneTab(page, points)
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

/** Pamięć localStorage pełna co do znaku: nie zmieści się już nawet krótki wpis. */
const fillLocalStorage = (page: Page) => page.evaluate(() => {
  let used = ''
  for (let size = 2 ** 22; size >= 1; size /= 2) {
    try {
      for (;;) {
        localStorage.setItem('full', used + 'x'.repeat(size))
        used += 'x'.repeat(size)
      }
    } catch {
      // Połowa mniejszy kawałek może się jeszcze zmieścić.
    }
  }
})

test('odrzucona jazda nie wraca z drugiej karty także przy pełnym localStorage', async ({ page }) => {
  const second = await openTwoTabs(page, 1)
  await fillLocalStorage(page)
  await button(page, 'Zakończ nawigację').click()
  await expect(page.getByText('Jazda wstrzymana')).toBeHidden()
  await checkpoint(second)
  // Zostaje sam znak końca jazdy, bez śladu i trasy.
  expect(await storedDrafts(page)).toEqual([{ sessionId: SESSION, status: 'ended', updatedAt: expect.any(String) }])
  await button(second, 'Wznów jazdę').click()
  await expect(second.getByText('Jazda wstrzymana')).toBeHidden()
  await second.reload()
  await expect(second.locator('header').getByRole('button', { name: 'Zaplanuj trasę' })).toBeVisible()
  await checkpoint(second)
  await expect(second.getByText('Jazda wstrzymana')).toBeHidden()
})

async function finish(page: Page) {
  await button(page, 'Zakończ nawigację').click()
  await expect(page.getByText('Koniec jazdy')).toBeVisible()
}

/** Przeglądarka czyści dane: znika zapis, ale nikt nie zakończył jazdy. */
const loseDrafts = (page: Page) => page.evaluate(() => new Promise<void>((resolve, reject) => {
  const open = indexedDB.open('cycle-your-way', 1)
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const transaction = open.result.transaction('ride-drafts', 'readwrite')
    transaction.objectStore('ride-drafts').clear()
    transaction.oncomplete = () => {
      open.result.close()
      resolve()
    }
  }
}))

/** Od teraz baza przeglądarki przyjmuje polecenia, ale nigdy nie odpowiada. */
const hangStorage = (page: Page) => page.evaluate(() => {
  IDBFactory.prototype.open = () => ({}) as IDBOpenDBRequest
})

test('zapis usunięty przez przeglądarkę w trakcie jazdy wraca z pamięci karty', async ({ page }) => {
  await openOneTab(page, 2)
  await rideOn(page, 3)
  await loseDrafts(page)
  expect(await storedDrafts(page)).toEqual([])
  await finish(page)
  await expect.poll(async () => (await storedDrafts(page))[0]?.status).toBe('completed')
  expect(await trackLength(page)).toBe(3)
})

test('jazda trwa dalej po usunięciu zapisu przez przeglądarkę', async ({ page }) => {
  await openOneTab(page, 2)
  await rideOn(page, 3)
  await loseDrafts(page)
  await checkpoint(page)
  expect(await trackLength(page)).toBe(3)
})

test('gdy baza przeglądarki nie odpowiada, „Wznów” i „Zakończ” nadal działają', async ({ page }) => {
  await openOneTab(page, 3)
  await hangStorage(page)
  await button(page, 'Wznów jazdę').click()
  await expect(button(page, 'Wstrzymaj')).toBeVisible()
  await finish(page)
  await expect(page.getByText('Nie udało się zachować jazdy na tym urządzeniu.')).toBeVisible()
})

test('gdy baza przeglądarki nie odpowiada, krótką jazdę można zamknąć', async ({ page }) => {
  await openOneTab(page, 1)
  await hangStorage(page)
  await button(page, 'Zakończ nawigację').click()
  await expect(page.getByText('Jazda wstrzymana')).toBeHidden({ timeout: 8_000 })
  await expect(page.getByText('Koniec jazdy')).toBeHidden()
})

const BREAK_MS = 600_000
const finishedSeconds = async (page: Page) => {
  await finish(page)
  await expect.poll(async () => (await storedDrafts(page))[0]?.status).toBe('completed')
  return (await storedDrafts(page))[0].summary?.durationSeconds
}

test('przerwa między zamknięciem jednej karty a wznowieniem w drugiej to nie jazda', async ({ page }) => {
  const second = await openTwoTabs(page, 2)
  await rideOn(page, 3)
  await page.close()
  await second.clock.fastForward(BREAK_MS)
  await button(second, 'Wznów jazdę').click()
  await expect(button(second, 'Wstrzymaj')).toBeVisible()
  expect(await finishedSeconds(second)).toBeLessThan(BREAK_MS / 2000)
})

test('przerwa między zamknięciem strony a powrotem to nie jazda', async ({ page }) => {
  await openOneTab(page, 2)
  await rideOn(page, 3)
  await page.goto('/manifest.webmanifest')
  await page.clock.fastForward(BREAK_MS)
  await page.goto('/')
  await button(page, 'Wznów jazdę').click()
  await expect(button(page, 'Wstrzymaj')).toBeVisible()
  expect(await finishedSeconds(page)).toBeLessThan(BREAK_MS / 2000)
})

test('przerwa nie liczy się też w jeździe zapisanej przed aktualizacją aplikacji', async ({ page }) => {
  await page.goto('/manifest.webmanifest')
  await seedRide(page, 2)
  await page.clock.install({ time: Date.now() + BREAK_MS })
  await page.goto('/')
  await button(page, 'Wznów jazdę').click()
  await expect(button(page, 'Wstrzymaj')).toBeVisible()
  expect(await finishedSeconds(page)).toBeLessThan(BREAK_MS / 2000)
})
