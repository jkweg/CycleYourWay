import { expect, type Page, type Route } from '@playwright/test'
import { end, start, test } from './mocks'

const SUPABASE = 'https://supabase.invalid'
const SHARE = '/?share=11111111-1111-4111-8111-111111111111'
const USER = { id: '22222222-2222-4222-8222-222222222222', email: 'test@example.com', aud: 'authenticated' }
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const silence = () => undefined

const geojson = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[start.lng, start.lat, 820], [end.lng, end.lat, 860]] },
    properties: { summary: { distance: 1121, duration: 300 } },
  }],
}
const shared = { name: 'Zakopane', mode: 'AtoB', geojson, distance_km: 1.12, duration_seconds: 300 }

async function openPlanner(page: Page) {
  await page.goto('/')
  await page.getByText('Zaplanuj trasę', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
}

async function choose(page: Page, placeholder: string, name: string) {
  await page.getByPlaceholder(placeholder).fill(name)
  await page.getByRole('option', { name }).click()
}

async function planRoute(page: Page, isMobile: boolean) {
  await openPlanner(page)
  if (isMobile) await button(page, /^Z A do B/).click()
  await choose(page, isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu', 'Zakopane')
  await choose(page, isMobile ? 'Dokąd jedziesz?' : 'Adres lub miejsce docelowe', 'Krupówki')
  await button(page, 'Wyznacz trasę').click()
}

test.describe('serwer tras milczy', () => {
  // Mapa bez kafelków ma w testach własny komunikat, dlatego szukamy po treści.
  const serverAlert = (page: Page) => page.getByRole('alert').filter({ hasText: 'Serwer nie odpowiada' })

  test('trasa: oczekiwanie, błąd i ponowienie', async ({ page, isMobile }) => {
    await page.clock.install()
    await page.route('**/api/route', silence)
    await planRoute(page, isMobile)
    await page.clock.runFor(9_000)
    await expect(page.getByText(isMobile ? 'Jeszcze liczymy' : 'Serwer mógł się uśpić')).toBeVisible()
    // Uśpiony serwer potrzebuje ok. 30 s na start i do 45 s na trasę.
    await page.clock.runFor(70_000)
    await expect(serverAlert(page)).toHaveCount(0)
    await page.clock.runFor(15_000)
    await expect(serverAlert(page)).toBeVisible()
    await page.unroute('**/api/route')
    await (isMobile ? page : serverAlert(page)).getByRole('button', { name: 'Spróbuj ponownie' }).last().click()
    await expect(button(page, isMobile ? /^Zapisz trasę/ : 'Nawiguj')).toBeVisible()
    await expect(serverAlert(page)).toHaveCount(0)
  })

  test('pętla: błąd i ponowienie', async ({ page, isMobile }) => {
    test.skip(isMobile, 'telefon sprawdza test trasy')
    await page.clock.install()
    await page.route('**/api/loop', silence)
    await openPlanner(page)
    await button(page, 'Pętla treningowa').click()
    await choose(page, 'Adres lub miejsce startu', 'Zakopane')
    await button(page, 'Wygeneruj pętlę').click()
    await page.clock.runFor(106_000)
    await page.unroute('**/api/loop')
    await serverAlert(page).getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(button(page, 'Nawiguj')).toBeVisible()
  })

  test('szukanie adresu kończy się błędem, a przycisk wraca', async ({ page, isMobile }) => {
    test.skip(isMobile, 'przycisk jest tylko na komputerze')
    await page.clock.install()
    await page.route('**/api/geocode?*', silence)
    await openPlanner(page)
    await page.getByPlaceholder('Adres lub miejsce startu').fill('Zakopane')
    await button(page, 'Szukaj').first().click()
    await expect(button(page, '...')).toBeDisabled()
    await page.clock.runFor(76_000)
    await expect(serverAlert(page).first()).toBeVisible()
    await expect(button(page, '...')).toHaveCount(0)
  })
})

test.describe('udostępniony link', () => {
  const rpc = SUPABASE + '/rest/v1/rpc/get_shared_route*'
  const loaded = (page: Page) => page.getByText('Wczytano udostępnioną trasę „Zakopane”.')

  test('wyłączony albo nieistniejący', async ({ page }) => {
    await page.route(rpc, route => route.fulfill({ json: [] }))
    await page.goto(SHARE)
    const dialog = page.getByRole('dialog', { name: 'Ten link już nie działa' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Spróbuj ponownie' })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Zaplanuj własną trasę' }).click()
    await expect(dialog).toBeHidden()
  })

  test('brak internetu: ponowienie bez odświeżania', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => !('offline' in window), configurable: true }))
    await page.addInitScript(() => Object.assign(window, { offline: true }))
    await page.route(rpc, route => route.abort('internetdisconnected'))
    await page.goto(SHARE)
    const dialog = page.getByRole('dialog', { name: 'Brak internetu' })
    await expect(dialog).toBeVisible()
    await page.unroute(rpc)
    await page.route(rpc, route => route.fulfill({ json: [shared] }))
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(loaded(page)).toBeVisible()
    await expect(dialog).toBeHidden()
  })

  test('serwer milczy: oczekiwanie, błąd i ponowienie', async ({ page }) => {
    await page.clock.install()
    await page.route(rpc, silence)
    const request = page.waitForRequest(rpc)
    await page.goto(SHARE)
    await request
    await page.clock.runFor(4_000)
    await expect(page.getByRole('dialog', { name: 'Wczytuję trasę' })).toBeVisible()
    await page.clock.runFor(12_000)
    const dialog = page.getByRole('dialog', { name: 'Serwer nie odpowiada' })
    await expect(dialog).toBeVisible()
    await page.unroute(rpc)
    await page.route(rpc, route => route.fulfill({ json: [shared] }))
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(loaded(page)).toBeVisible()
  })
})

test.describe('zapis trasy', () => {
  /** Baza na atrapie: `answer` decyduje, co przeglądarka dostanie po zapisaniu wiersza. */
  async function signIn(page: Page, answer: (route: Route, attempt: number) => unknown = () => false) {
    const rows = new Map<string, { id: string; name: string }>()
    let attempts = 0
    await page.route(SUPABASE + '/**', async route => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      const reply = (json: unknown, status = 200) => route.fulfill({ status, json, headers: cors })
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if (pathname === '/auth/v1/user') return reply(USER)
      if (pathname !== '/rest/v1/saved_routes') return reply([])
      if (request.method() === 'GET') return reply([...rows.values()])
      const row = request.postDataJSON()
      if (request.method() === 'PATCH') {
        const id = new URL(request.url()).searchParams.get('id')!.replace('eq.', '')
        if (!rows.has(id)) return reply([])
        rows.set(id, { ...rows.get(id)!, ...row })
        return reply([rows.get(id)])
      }
      // Bez id nadaje je baza, tak jak gen_random_uuid().
      const id = row.id ?? crypto.randomUUID()
      if (rows.has(id)) return reply({ code: '23505', message: 'duplicate key value violates unique constraint' }, 409)
      rows.set(id, { ...row, id })
      attempts += 1
      if ((await answer(route, attempts)) === false) return reply([rows.get(id)], 201)
    })
    await page.addInitScript(user => {
      const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '')
      const expires = Math.floor(Date.now() / 1000) + 86_400
      const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: user.id, exp: expires }), 'x'].join('.')
      localStorage.setItem('sb-supabase-auth-token', JSON.stringify({
        access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 86_400, expires_at: expires, user,
      }))
    }, USER)
    return rows
  }

  async function openSave(page: Page, isMobile: boolean) {
    await planRoute(page, isMobile)
    if (!isMobile) await button(page, /^Więcej akcji/).click()
    await button(page, /^Zapisz trasę/).click()
    return page.getByRole('dialog', { name: 'Zapisz trasę' })
  }

  test('odpowiedź ginie po zapisie: ponowienie z nową nazwą daje jedną trasę', async ({ page, isMobile }) => {
    const rows = await signIn(page, (route, attempt) => attempt === 1 ? route.abort('connectionreset') : false)
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Zakopane 1')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    expect(rows.size).toBe(1)
    await dialog.getByLabel('Nazwa trasy').fill('Zakopane 2')
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => row.name)).toEqual(['Zakopane 2'])
  })

  test('serwer milczy: zapis ma limit czasu i nie robi kopii', async ({ page, isMobile }) => {
    await page.clock.install()
    const rows = await signIn(page, (_, attempt) => attempt === 1 ? undefined : false)
    const dialog = await openSave(page, isMobile)
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(() => rows.size).toBe(1)
    await page.clock.runFor(21_000)
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog).toBeHidden()
    expect(rows.size).toBe(1)
  })

  test('brak internetu nie wygląda jak wygasła sesja', async ({ page, isMobile }) => {
    const rows = await signIn(page)
    const dialog = await openSave(page, isMobile)
    await page.route(SUPABASE + '/auth/v1/user', route => route.abort('internetdisconnected'))
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('Brak połączenia z serwerem')
    await expect(page.getByText(/Sesja wygasła/)).toHaveCount(0)
    expect(rows.size).toBe(0)
  })

  test('wysłanie na telefon po zgubionej odpowiedzi nie robi kopii', async ({ page, isMobile }) => {
    test.skip(isMobile, 'przycisk jest tylko na komputerze')
    const rows = await signIn(page, (route, attempt) => attempt === 1 ? route.abort('connectionreset') : false)
    await planRoute(page, false)
    await button(page, /^Więcej akcji/).click()
    await button(page, 'Na telefon').click()
    await expect(page.getByRole('alert').filter({ hasText: 'nie wiemy, czy trasa się zapisała' })).toBeVisible()
    await button(page, 'Na telefon').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(rows.size).toBe(1)
  })
})
