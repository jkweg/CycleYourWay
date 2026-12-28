import { expect, type Page } from '@playwright/test'
import { end, halfway, start, test } from './mocks'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const distance = (page: Page, value: string) => page.locator('p').filter({ hasText: value + ' km' })

async function chooseAddress(page: Page, placeholder: string, name: string) {
  await page.getByPlaceholder(placeholder).fill(name)
  await page.getByRole('option', { name }).click()
}

async function planRoute(page: Page, mobile: boolean) {
  if (mobile) await button(page, /^Z A do B/).click()
  await chooseAddress(page, mobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu', 'Zakopane')
  await chooseAddress(page, mobile ? 'Dokąd jedziesz?' : 'Adres lub miejsce docelowe', 'Krupówki')
  const request = page.waitForRequest('https://api.invalid/api/route')
  await button(page, 'Wyznacz trasę').click()
  expect((await request).postDataJSON()).toMatchObject({ start, end })
  await expect(distance(page, '1,1')).toBeVisible()
  // Najpierw obejrzyj trasę po dopasowaniu mapy, zanim przejdziesz do nawigacji.
  const line = page.locator('.leaflet-overlay-pane path[fill="none"][stroke="#ee5a36"]')
  await expect(line).toHaveCSS('opacity', '1')
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0)
  await expect(line).toBeInViewport()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
})

test('strona główna → planer → pętla → szczegóły', async ({ page, isMobile }) => {
  await button(page, isMobile ? /^Pętla/ : 'Pętla treningowa').click()
  await chooseAddress(page, isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu', 'Zakopane')
  const request = page.waitForRequest('https://api.invalid/api/loop')
  await button(page, isMobile ? 'Wyznacz pętlę' : 'Wygeneruj pętlę').click()
  expect((await request).postDataJSON()).toMatchObject({ start, distance: 20 })
  if (isMobile) await button(page, 'Szczegóły trasy').click()
  await expect(distance(page, '20,2')).toBeVisible()
  await expect(page.getByText('142 m', { exact: true })).toBeVisible()
  await expect(page.getByText('Profil wysokościowy', { exact: true })).toBeVisible()
})

test('warianty mają nazwy z pomiaru, a brak danych to nie 0%', async ({ page, isMobile }) => {
  const feature = (lng: number, distance: number, duration: number, bike: number | null, main: number) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[start.lng, start.lat, 820], [lng, halfway.lat, 830], [end.lng, end.lat, 860]] },
    properties: {
      summary: { distance, duration },
      extras: { waytype: { summary: [{ value: 2, amount: main }] } },
      cyw_bike_share: bike,
    },
  })
  const first = feature(halfway.lng, 1121, 300, 64.6, 10)
  let road = feature(19.97, 1400, 240, 0, 89)
  await page.route('https://api.invalid/api/route', route => {
    const features = route.request().postDataJSON().includeAlternatives ? [first, road] : [first]
    return route.fulfill({ json: { type: 'FeatureCollection', features } })
  })
  await planRoute(page, isMobile)
  const variant = (name: string) => page.getByRole(isMobile ? 'radio' : 'button', { name })
  await expect(variant('Najwięcej dróg rowerowych')).toContainText('65%')
  await expect(variant('Najszybsza')).toContainText('0%')
  await variant('Najszybsza').click()
  await expect(distance(page, '1,4')).toBeVisible()

  road = feature(19.97, 1400, 240, null, 89)
  await page.reload()
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  await planRoute(page, isMobile)
  await expect(variant('Trasa 2')).toContainText('—')
  await expect(variant('Najszybsza')).toHaveCount(0)
})

test('trasa A → B z podpowiedzi adresów', async ({ page, isMobile }) => {
  await planRoute(page, isMobile)
  await expect(button(page, isMobile ? 'Jedź' : 'Nawiguj')).toBeEnabled()
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible()
})

test('jazda ze sztucznym GPS i podsumowanie', async ({ page, isMobile, context }) => {
  await planRoute(page, isMobile)
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: start.lat, longitude: start.lng, accuracy: 5 })
  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  const progress = page.getByRole('progressbar', { name: 'Przejechana część trasy' })
  await expect(page.getByText('GPS ±5 m')).toBeVisible()
  await expect(progress).toHaveAttribute('aria-valuenow', '0')
  await context.setGeolocation({ latitude: halfway.lat, longitude: halfway.lng, accuracy: 5 })
  await expect(progress).toHaveAttribute('aria-valuenow', '50')
  await button(page, 'Zakończ nawigację').click()
  await expect(page.getByText('Koniec jazdy')).toBeVisible()
  await expect(page.getByText('560 m', { exact: true })).toBeVisible()
})

test('zapis bez logowania otwiera logowanie i zachowuje trasę', async ({ page, isMobile }) => {
  await planRoute(page, isMobile)
  if (!isMobile) await button(page, /^Więcej akcji/).click()
  await button(page, /^Zapisz trasę/).click()
  const dialog = page.getByRole('dialog', { name: 'Witaj z powrotem' })
  await expect(dialog.getByRole('button', { name: 'Zaloguj się' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Zamknij' }).click()
  await expect(dialog).toBeHidden()
  await expect(distance(page, '1,1')).toBeVisible()
})

test('koniec jazdy w trakcie przybliżania mapy nie zgłasza błędu', async ({ page, isMobile, context }) => {
  await planRoute(page, isMobile)
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: start.lat, longitude: start.lng, accuracy: 5 })
  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await expect(page.getByText('GPS ±5 m')).toBeVisible()
  // Animacja Leaflet trwa 250 ms, więc przybliżenie i koniec jazdy idą w jednym wywołaniu.
  const closedWhileZooming = await button(page, 'Zakończ nawigację').evaluate(async (finish: HTMLElement) => {
    const nextFrame = () => new Promise(requestAnimationFrame)
    const map = document.querySelector('.leaflet-container')!
    const pane = map.querySelector('.leaflet-map-pane')!
    const { left, top } = map.getBoundingClientRect()
    map.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: left + 80, clientY: top + 120 }))
    while (!pane.classList.contains('leaflet-zoom-anim')) await nextFrame()
    finish.click()
    while (pane.isConnected) await nextFrame()
    return pane.classList.contains('leaflet-zoom-anim')
  })
  expect(closedWhileZooming).toBe(true)
  // Błąd pojawiłby się po czasie animacji; sprawdza to mocks.ts.
  await page.waitForTimeout(400)
})

// GPS odpowiada dopiero, gdy test zwolni wybraną prośbę.
async function holdGps(page: Page) {
  await page.evaluate(() => {
    const requests: unknown[] = []
    const getCurrentPosition = (resolve: unknown, reject: unknown) => requests.push({ resolve, reject })
    const value = { getCurrentPosition, watchPosition: () => 1, clearWatch: () => undefined }
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value })
    Object.assign(window, { gpsRequests: requests })
  })
  type Requests = { resolve: (position: unknown) => void; reject: (error: unknown) => void }[]
  const requests = () => page.evaluate(() => (window as unknown as { gpsRequests: Requests }).gpsRequests.length)
  const answer = (index: number, coords: object | null) => page.evaluate(async ({ index, coords }) => {
    const request = (window as unknown as { gpsRequests: Requests }).gpsRequests[index]
    if (coords) request.resolve({ coords, timestamp: Date.now() })
    else request.reject({ code: 2, message: '' })
    // Czas na reakcję aplikacji, zanim test sprawdzi, że nic się nie stało.
    await new Promise(resolve => setTimeout(resolve, 500))
  }, { index, coords })
  return { requests, answer, here: { latitude: start.lat, longitude: start.lng, accuracy: 5 } }
}

const locationDialog = (page: Page) => page.getByRole('dialog', { name: 'Potrzebujemy GPS do nawigacji' })
const allow = (page: Page) => locationDialog(page).getByRole('button', { name: 'Zezwól na lokalizację' })
const checking = (page: Page) => locationDialog(page).getByRole('button', { name: 'Sprawdzam…' })

test('spóźniona zgoda na lokalizację po Escape nie uruchamia jazdy', async ({ page, isMobile }) => {
  await planRoute(page, isMobile)
  const gps = await holdGps(page)
  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await allow(page).click()
  await expect(checking(page)).toBeDisabled()
  await locationDialog(page).getByRole('button', { name: 'Anuluj' }).focus()
  await page.keyboard.press('Escape')
  await expect(locationDialog(page)).toHaveCount(0)

  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await expect(allow(page)).toBeEnabled()
  await gps.answer(0, gps.here)
  await expect(allow(page)).toBeEnabled()
  await expect(button(page, 'Zakończ nawigację')).toHaveCount(0)

  await allow(page).click()
  await gps.answer(1, gps.here)
  await expect(button(page, 'Zakończ nawigację')).toBeVisible()
})

test('spóźniony błąd lokalizacji nie zmienia nowego okna', async ({ page, isMobile }) => {
  await planRoute(page, isMobile)
  const gps = await holdGps(page)
  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await allow(page).click()
  await locationDialog(page).getByRole('button', { name: 'Anuluj' }).click()
  await expect(locationDialog(page)).toHaveCount(0)

  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await allow(page).click()
  await gps.answer(0, null)
  await expect(checking(page)).toBeDisabled()
  await expect(locationDialog(page).getByText(/Nie udało się uzyskać lokalizacji/)).toHaveCount(0)

  await gps.answer(1, null)
  await expect(locationDialog(page).getByText(/Nie udało się uzyskać lokalizacji/)).toBeVisible()
  await expect(allow(page)).toBeEnabled()
})

test('spóźniona zgoda po zamknięciu okna nie zmienia startu', async ({ page, isMobile }) => {
  if (isMobile) await button(page, /^Z A do B/).click()
  const placeholder = isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu'
  await chooseAddress(page, placeholder, 'Zakopane')
  const field = page.getByPlaceholder(placeholder)
  const address = await field.inputValue()
  const gps = await holdGps(page)
  await button(page, 'Użyj mojej lokalizacji').click()
  await allow(page).click()
  await expect(checking(page)).toBeDisabled()
  await locationDialog(page).getByRole('button', { name: 'Zamknij' }).click()
  await expect(locationDialog(page)).toHaveCount(0)
  await gps.answer(0, gps.here)
  expect(await gps.requests()).toBe(1)
  await expect(field).toHaveValue(address)

  await button(page, 'Użyj mojej lokalizacji').click()
  await allow(page).click()
  await gps.answer(1, gps.here)
  expect(await gps.requests()).toBe(3)
  await gps.answer(2, gps.here)
  await expect(field).toHaveValue('Moja lokalizacja')
})

test('szybki start przy ograniczonych animacjach nie przesuwa treści', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(() => localStorage.removeItem('cyw_planner_onboarding_done'))
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Ustaw start')).toBeVisible()
  await page.evaluate(() => {
    const shifts = new Set<number>()
    Object.assign(window, { shifts })
    const measure = () => {
      document.querySelectorAll('[role="dialog"] h2 span, [role="dialog"] .absolute.inset-0').forEach(element => {
        shifts.add(new DOMMatrix(getComputedStyle(element).transform).m41)
      })
      requestAnimationFrame(measure)
    }
    measure()
  })
  await dialog.getByRole('button', { name: 'Dalej' }).click()
  await expect(dialog.getByText('Wybierz trasę')).toBeVisible()
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => [...(window as unknown as { shifts: Set<number> }).shifts])).toEqual([0])
})

test('logowanie przełącza się na rejestrację i reset hasła, a Escape je zamyka', async ({ page }) => {
  await button(page, 'Zaloguj się').first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Witaj z powrotem' })).toBeVisible()
  await dialog.getByRole('tab', { name: 'Rejestracja' }).click()
  await expect(dialog.getByRole('heading', { name: 'Załóż konto' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Utwórz konto' })).toBeVisible()
  await dialog.getByRole('tab', { name: 'Logowanie' }).click()
  await dialog.getByRole('button', { name: 'Nie pamiętam hasła' }).click()
  await expect(dialog.getByRole('heading', { name: 'Reset hasła' })).toBeVisible()
  await expect(dialog.getByLabel('Hasło')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Wróć do logowania' }).click()
  await dialog.getByLabel('E-mail').focus()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

const userId = '00000000-0000-4000-8000-000000000001'
const ride = {
  id: 'ride-1', route_name: 'Pętla przez Chochołów', mode: 'Loop', distance_meters: 42310,
  duration_seconds: 9120, avg_speed_kmh: 16.7, completed_at: '2026-12-20T14:10:00Z',
}
const accounts = [
  {
    name: 'z jazdami',
    stats: { routes: 7, favoriteRoutes: 3, rides: 12, rideDistanceMeters: 12345600, rideDurationSeconds: 104700 },
    rides: [ride],
    texts: [/12\s345,6\s*km/, /29\s*h\s*5\s*min/, 'Pętla przez Chochołów'],
  },
  {
    name: 'bez jazd',
    stats: { routes: 0, favoriteRoutes: 0, rides: 0, rideDistanceMeters: 0, rideDurationSeconds: 0 },
    rides: [],
    texts: [/0,0\s*km/, /0\s*min/, 'Po zakończeniu nawigacji jazdy pojawią się tutaj.'],
  },
]

for (const account of accounts) {
  test(`konto ${account.name} pokazuje statystyki`, async ({ page, isMobile }) => {
    await page.route('https://supabase.invalid/**', route => {
      const { pathname } = new URL(route.request().url())
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
      if (pathname === '/rest/v1/rpc/get_own_account_stats') return route.fulfill({ json: account.stats })
      if (pathname === '/rest/v1/rides') return route.fulfill({ json: account.rides })
      if (pathname === '/rest/v1/saved_routes') return route.fulfill({ json: [] })
      if (pathname === '/rest/v1/profiles') return route.fulfill({ json: [{ display_name: 'Kasia' }] })
      return route.fallback()
    })
    await page.evaluate(id => {
      const user = { id, aud: 'authenticated', role: 'authenticated', email: 'przyklad@example.com' }
      const session = { access_token: 'x.y.z', refresh_token: 'x', token_type: 'bearer', expires_in: 3e7, expires_at: 4102444800, user }
      localStorage.setItem('sb-supabase-auth-token', JSON.stringify(session))
    }, userId)
    await page.goto('/')
    if (isMobile) await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
    await page.getByRole('button', { name: isMobile ? 'Profil' : /Moje konto/ }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Kasia' })
    const stats = dialog.getByRole('region', { name: 'Twoje statystyki' })
    const [distanceText, timeText, rideText] = account.texts
    await expect(stats).toContainText(distanceText)
    await expect(stats).toContainText(timeText)
    await expect(stats).toContainText(`Jazdy${account.stats.rides}`)
    await expect(dialog.getByText(rideText)).toBeVisible()
  })
}
