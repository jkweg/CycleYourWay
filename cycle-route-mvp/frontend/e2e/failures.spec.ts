import { expect, type Page, type Route } from '@playwright/test'
import { end, mockNetwork, start, test } from './mocks'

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
const loopRow = {
  id: '33333333-3333-4333-8333-333333333333', user_id: USER.id, name: 'Moja pętla', mode: 'Loop', tags: ['trening'],
  distance_km: 20.2, duration_seconds: 4200, is_favorite: false, created_at: '2026-12-01T10:00:00Z',
  geojson: {
    ...geojson,
    features: [{
      ...geojson.features[0],
      geometry: { type: 'LineString', coordinates: [[19.95, 49.3, 820], [20.02, 49.3, 900], [20.02, 49.25, 960], [19.95, 49.3, 820]] },
      properties: { summary: { distance: 20200, duration: 4200 } },
    }],
  },
}
const shared = { name: 'Zakopane', mode: 'AtoB', geojson, distance_km: 1.12, duration_seconds: 300 }

/** Odpowiedź zatrzymana do chwili, w której test ją puści. */
function gate() {
  let release = () => undefined as void
  const opened = new Promise<void>(resolve => { release = resolve })
  return { opened, release }
}

/** Czas, w którym spóźniona odpowiedź zdążyłaby jeszcze coś zmienić na ekranie. */
const settle = (page: Page) => page.evaluate(() => new Promise(resolve => { setTimeout(resolve, 300) }))

async function openPlanner(page: Page) {
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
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

  test('zamknięte okno awarii nie wraca po odświeżeniu', async ({ page }) => {
    await page.route(rpc, route => route.fulfill({ status: 500, json: { message: 'x' } }))
    await page.goto(SHARE)
    await page.getByRole('dialog', { name: 'Serwer nie odpowiada' }).getByRole('button', { name: 'Zaplanuj własną trasę' }).click()
    await expect(page).toHaveURL('/')
  })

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
  type Row = {
    id: string; name: string; mode?: string; tags?: string[]; distance_km?: number; is_favorite?: boolean
    geojson?: Record<string, unknown>
  }

  /**
   * Baza na atrapie: `answer` decyduje, co przeglądarka dostanie po zapisaniu wiersza,
   * a `arrive` zatrzymuje zapis w drodze, zanim baza go zobaczy. Z `lost` nadpisanie dochodzi,
   * ale ginie odpowiedź. Te same `rows` na dwóch stronach to jedno konto na dwóch urządzeniach.
   */
  async function signIn(
    page: Page,
    answer: (route: Route, attempt: number) => unknown = () => false,
    arrive: (method: string) => unknown = () => undefined,
    rows = new Map<string, Row>(),
  ) {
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
      const fate = await arrive(request.method())
      if (request.method() === 'PATCH') {
        const params = new URL(request.url()).searchParams
        const id = params.get('id')!.replace('eq.', '')
        const mark = rows.get(id)?.geojson?.save_id
        const allowed = params.getAll('geojson->>save_id').every(condition =>
          condition === 'is.null' ? !mark : condition.replace(/^in\.\(|\)$/g, '').split(',').includes(String(mark)))
        if (!rows.has(id) || !allowed) return reply([])
        rows.set(id, { ...rows.get(id)!, ...row })
        if (fate === 'lost') return route.abort('connectionreset')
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

  async function closeDialog(page: Page) {
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }

  async function openOnPhone(page: Page) {
    await button(page, 'Na telefon').click()
    // Okno słucha Escape dopiero wtedy, gdy ustawia kursor. Wcześniejszy klawisz by przepadł.
    await expect(page.getByRole('dialog', { name: 'Zeskanuj i jedź' }).getByRole('button', { name: 'Kopiuj' })).toBeFocused()
  }

  async function openSave(page: Page, isMobile: boolean) {
    await planRoute(page, isMobile)
    if (!isMobile) await button(page, /^Więcej akcji/).click()
    await button(page, /^Zapisz trasę/).click()
    const dialog = page.getByRole('dialog', { name: 'Zapisz trasę' })
    // Okno samo ustawia kursor w nazwie. Pisanie przed tą chwilą trafiłoby w złe pole.
    await expect(dialog.getByLabel('Nazwa trasy')).toBeFocused()
    return dialog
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

  const summary = (page: Page, isMobile: boolean) =>
    isMobile ? page.getByRole('region', { name: 'Podsumowanie trasy' }) : page.locator('main, body').first()
  const distance = (page: Page, isMobile: boolean, km: RegExp) => summary(page, isMobile).getByText(km).first()

  async function openLoop(page: Page, isMobile: boolean) {
    if (isMobile) {
      await button(page, 'Wstecz').click()
      await button(page, 'Wstecz').click()
    }
    await pickLoop(page, isMobile)
  }

  async function pickLoop(page: Page, isMobile: boolean) {
    await button(page, /^Zapisane/).first().click()
    await page.getByRole('listitem').filter({ hasText: 'Moja pętla' }).getByRole('button', { name: 'Pokaż' }).click()
    await expect(distance(page, isMobile, /^20[.,]2/)).toBeVisible()
  }

  test('ponowienie „Zapisz jako nową” nie nadpisuje oryginału', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'wczytaną trasę zapisuje się ponownie na telefonie')
    const rows = await signIn(page, (route, attempt) => attempt === 1 ? route.abort('connectionreset') : false)
    rows.set(loopRow.id, loopRow)
    await planRoute(page, isMobile)
    await openLoop(page, isMobile)
    await button(page, 'Zapisz trasę').click()
    const dialog = page.getByRole('dialog', { name: 'Zapisz trasę' })
    await dialog.getByLabel('Nazwa trasy').fill('Kopia')
    await dialog.getByRole('button', { name: 'Zapisz jako nową' }).click()
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => [row.name, row.tags])).toEqual([['Moja pętla', ['trening']], ['Kopia', ['trening']]])
  })

  test('spóźnione warianty nie podmieniają wczytanej trasy', async ({ page, isMobile }) => {
    const rows = await signIn(page)
    rows.set(loopRow.id, loopRow)
    const { opened, release } = gate()
    await page.route('**/api/route', async route => {
      if (!route.request().postDataJSON().includeAlternatives) return route.fulfill({ json: geojson })
      await opened
      await route.fulfill({ json: { ...geojson, features: [...geojson.features, ...geojson.features] } })
    })
    await planRoute(page, isMobile)
    await expect(distance(page, isMobile, /^1[.,]1/)).toBeVisible()
    await openLoop(page, isMobile)
    release()
    await settle(page)
    await expect(distance(page, isMobile, /^20[.,]2/)).toBeVisible()
    if (!isMobile) return
    await button(page, 'Zapisz trasę').click()
    await button(page, 'Nadpisz').click()
    await expect(page.getByRole('dialog')).toBeHidden()
    expect([...rows.values()].map(row => [row.mode, row.distance_km])).toEqual([['Loop', 20.2]])
  })

  test('„Na telefon” po zgubionym zapisie zostawia nazwę użytkownika', async ({ page, isMobile }) => {
    test.skip(isMobile, 'przycisk jest tylko na komputerze')
    const rows = await signIn(page, (route, attempt) => attempt === 1 ? route.abort('connectionreset') : false)
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Moja nazwa')
    await dialog.getByLabel('Tagi').fill('gravel')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    await closeDialog(page)
    await button(page, 'Na telefon').click()
    await expect(page.getByRole('dialog', { name: 'Zeskanuj i jedź' })).toBeVisible()
    expect([...rows.values()].map(row => [row.name, row.tags])).toEqual([['Moja nazwa', ['gravel']]])
  })

  test('spóźniony zapis nie podmienia trasy wczytanej później', async ({ page, isMobile }) => {
    const { opened, release } = gate()
    const rows = await signIn(page, async (_, attempt) => {
      if (attempt === 1) await opened
      return false
    })
    rows.set(loopRow.id, loopRow)
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Krótka')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(() => rows.size).toBe(2)
    await closeDialog(page)
    await openLoop(page, isMobile)
    release()
    await expect(page.getByText('Zapisano trasę „Krótka”.')).toBeVisible()
    await expect(distance(page, isMobile, /^20[.,]2/)).toBeVisible()
    if (!isMobile) return
    await button(page, 'Zapisz trasę').click()
    await expect(dialog.getByLabel('Nazwa trasy')).toHaveValue('Moja pętla')
    await button(page, 'Nadpisz').click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => [row.name, row.distance_km])).toEqual([['Moja pętla', 20.2], ['Krótka', 1.12]])
  })

  const variants = {
    ...geojson,
    features: [1121, 1800].map(meters => ({
      ...geojson.features[0], properties: { summary: { distance: meters, duration: 300 } },
    })),
  }
  const variant = (page: Page, isMobile: boolean, number: number) =>
    isMobile ? page.getByRole('radio').nth(number - 1) : button(page, number === 1 ? /^Najkrótsza/ : /^Trasa 2/)

  const chosen = (page: Page, isMobile: boolean) => isMobile
    ? page.getByRole('radio', { name: /^Trasa 2 1[.,]8/, checked: true })
    : page.getByRole('button', { name: /^Trasa 2/, pressed: true })

  test('spóźniony zapis nie cofa wybranego wariantu', async ({ page, isMobile }) => {
    const { opened, release } = gate()
    const rows = await signIn(page, async (_, attempt) => {
      if (attempt === 1) await opened
      return false
    })
    await page.route('**/api/route', route => route.fulfill({ json: variants }))
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Krótka')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(() => rows.size).toBe(1)
    await closeDialog(page)
    await variant(page, isMobile, 2).click()
    await expect(chosen(page, isMobile)).toBeVisible()
    release()
    await expect(page.getByText('Zapisano trasę „Krótka”.')).toBeVisible()
    await settle(page)
    await expect(chosen(page, isMobile)).toBeVisible()
    await button(page, 'Zapisz trasę').click()
    await dialog.getByLabel('Nazwa trasy').fill('Dłuższa')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => [row.name, row.distance_km])).toEqual([['Krótka', 1.12], ['Dłuższa', 1.8]])
  })

  test('spóźnione nadpisanie zostawia wariant, a okno zna nowe tagi', async ({ page, isMobile }) => {
    await signIn(page)
    await page.route('**/api/route', route => route.fulfill({ json: variants }))
    const dialog = page.getByRole('dialog', { name: 'Zapisz trasę' })
    await openSave(page, isMobile)
    if (isMobile) await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    else {
      await closeDialog(page)
      await openOnPhone(page)
      await closeDialog(page)
    }
    await expect(page.getByRole('dialog')).toBeHidden()
    const { opened, release } = gate()
    await page.route(SUPABASE + '/rest/v1/saved_routes*', async route => {
      if (route.request().method() === 'PATCH') await opened
      await route.fallback()
    })
    await button(page, 'Zapisz trasę').click()
    await expect(dialog.getByLabel('Nazwa trasy')).toBeFocused()
    await dialog.getByLabel('Nazwa trasy').fill('Nowa')
    await dialog.getByLabel('Tagi').fill('gravel')
    const overwrite = page.waitForRequest(request => request.method() === 'PATCH')
    await button(page, 'Nadpisz').click()
    await overwrite
    await closeDialog(page)
    await variant(page, isMobile, 2).click()
    release()
    await expect(page.getByText('Zaktualizowano trasę „Nowa”.')).toBeVisible()
    await settle(page)
    await expect(chosen(page, isMobile)).toBeVisible()
    await button(page, 'Zapisz trasę').click()
    await expect(dialog.getByLabel('Nazwa trasy')).toHaveValue('Nowa')
    await expect(dialog.getByLabel('Tagi')).toHaveValue('gravel')
  })

  const saving = (page: Page, name: string) => page.getByRole('status').filter({ hasText: `Zapisuję trasę „${name}”` })
  const saveButton = (page: Page) => button(page, /^(Zapisz trasę|Zapisywanie)/)

  /** Na telefonie zapis jest też w szczegółach trasy. */
  async function expectNoNextSave(page: Page, isMobile: boolean, name: string) {
    await expect(saving(page, name)).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()
    if (!isMobile) return
    await button(page, 'Szczegóły trasy').click()
    await expect(saving(page, name)).toBeVisible()
    await expect(button(page, 'Zapisz')).toBeDisabled()
    await button(page, 'Zwiń').click()
  }

  /** Trasa z dwoma wariantami, zapisana na koncie i nadal widoczna w planerze. */
  async function savedWithVariants(page: Page, isMobile: boolean) {
    await page.route('**/api/route', route => route.fulfill({ json: variants }))
    const dialog = await openSave(page, isMobile)
    if (isMobile) await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    else {
      await closeDialog(page)
      await openOnPhone(page)
      await closeDialog(page)
    }
    await expect(page.getByRole('dialog')).toBeHidden()
    return dialog
  }

  async function overwrite(page: Page, dialog: ReturnType<Page['getByRole']>, name: string) {
    await saveButton(page).click()
    await expect(dialog.getByLabel('Nazwa trasy')).toBeFocused()
    await dialog.getByLabel('Nazwa trasy').fill(name)
    await dialog.getByRole('button', { name: 'Nadpisz', exact: true }).click()
  }

  test('w czasie zapisu nie da się zacząć następnego, a po nim zostaje nowszy wariant', async ({ page, isMobile }) => {
    const { opened, release } = gate()
    let patches = 0
    const rows = await signIn(page, undefined, method => method === 'PATCH' && (patches += 1) === 1 ? opened : undefined)
    const dialog = await savedWithVariants(page, isMobile)
    await overwrite(page, dialog, 'Krótka')
    await expect.poll(() => patches).toBe(1)
    await closeDialog(page)
    await variant(page, isMobile, 2).click()
    await expectNoNextSave(page, isMobile, 'Krótka')
    release()
    await expect(page.getByText('Zaktualizowano trasę „Krótka”.')).toBeVisible()
    await expect(saving(page, 'Krótka')).toHaveCount(0)
    await expect(chosen(page, isMobile)).toBeVisible()
    await overwrite(page, dialog, 'Dłuższa')
    await expect(dialog).toBeHidden()
    await settle(page)
    expect([...rows.values()].map(row => [row.name, row.distance_km])).toEqual([['Dłuższa', 1.8]])
    await expect(distance(page, isMobile, /^1[.,]8/)).toBeVisible()
  })

  test('nieudany stary zapis nie pokazuje błędu w oknie otwartym ponownie', async ({ page, isMobile }) => {
    const { opened, release } = gate()
    const rows = await signIn(page, async (route, attempt) => {
      if (attempt > 1) return false
      await opened
      return route.abort('connectionreset')
    })
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Krótka')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(() => rows.size).toBe(1)
    await closeDialog(page)
    await expectNoNextSave(page, isMobile, 'Krótka')
    release()
    await expect(page.getByRole('alert').filter({ hasText: 'nie wiemy, czy trasa się zapisała' })).toBeVisible()
    await saveButton(page).click()
    await expect(dialog.getByLabel('Nazwa trasy')).toBeFocused()
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog).toBeHidden()
    expect(rows.size).toBe(1)
  })

  /** Przesunięty zegar wstrzymałby wjazd okna z dołu, więc bez animacji. */
  async function skipTime(page: Page) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.clock.install()
  }

  test('nadpisanie przyjęte po limicie czasu nie cofa nowszego', async ({ page, isMobile }) => {
    await skipTime(page)
    const { opened, release } = gate()
    let patches = 0
    const rows = await signIn(page, undefined, method => method === 'PATCH' && (patches += 1) === 1 ? opened : undefined)
    const dialog = await savedWithVariants(page, isMobile)
    await overwrite(page, dialog, 'Starsza')
    await expect.poll(() => patches).toBe(1)
    await page.clock.runFor(21_000)
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    await closeDialog(page)
    await variant(page, isMobile, 2).click()
    await overwrite(page, dialog, 'Nowsza')
    await expect(dialog).toBeHidden()
    release()
    await settle(page)
    expect([...rows.values()].map(row => [row.name, row.distance_km])).toEqual([['Nowsza', 1.8]])
  })

  test('nadpisanie doszło, ale odpowiedź zginęła: ponowienie i następny zapis przechodzą', async ({ page, isMobile }) => {
    let patches = 0
    const rows = await signIn(page, undefined, method => method === 'PATCH' && (patches += 1) === 1 ? 'lost' : undefined)
    const dialog = await savedWithVariants(page, isMobile)
    await overwrite(page, dialog, 'Pierwsza')
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    expect([...rows.values()].map(row => row.name)).toEqual(['Pierwsza'])
    await dialog.getByLabel('Nazwa trasy').fill('Druga')
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => row.name)).toEqual(['Druga'])
    if (!isMobile) return
    await overwrite(page, dialog, 'Trzecia')
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => row.name)).toEqual(['Trzecia'])
  })

  for (const [clock, hours] of [['spieszy się', 1], ['spóźnia się', -1]] as const) {
    test(`zapis z urządzenia, którego zegar ${clock} o godzinę, nie cofa nowszego z innego`, async ({ page, isMobile, browser, baseURL }) => {
      test.skip(!isMobile, 'wczytaną trasę zapisuje się ponownie na telefonie')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.clock.install({ time: Date.now() + hours * 3_600_000 })
      const { opened, release } = gate()
      let patches = 0
      const rows = await signIn(page, undefined, method => method === 'PATCH' && (patches += 1) === 1 ? opened : undefined)
      rows.set(loopRow.id, loopRow)
      const dialog = page.getByRole('dialog', { name: 'Zapisz trasę' })
      await planRoute(page, isMobile)
      await openLoop(page, isMobile)
      await overwrite(page, dialog, 'Urządzenie A')
      await expect.poll(() => patches).toBe(1)
      await page.clock.runFor(21_000)
      await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')

      const other = await browser.newPage()
      const unexpected = await mockNetwork(other, baseURL)
      await signIn(other, undefined, undefined, rows)
      const otherDialog = other.getByRole('dialog', { name: 'Zapisz trasę' })
      await openPlanner(other)
      await pickLoop(other, isMobile)
      await overwrite(other, otherDialog, 'Urządzenie B')
      await expect(otherDialog).toBeHidden()
      release()
      await settle(other)
      expect(rows.get(loopRow.id)?.name).toBe('Urządzenie B')
      expect(unexpected).toEqual([])
      await other.close()

      // A dowiaduje się o konflikcie, a jego praca zostaje na ekranie.
      await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
      await expect(dialog.getByRole('alert')).toContainText('zmieniła się w innym miejscu')
      await expect(dialog.getByLabel('Nazwa trasy')).toHaveValue('Urządzenie A')
      expect(rows.get(loopRow.id)?.name).toBe('Urządzenie B')
      await dialog.getByRole('button', { name: 'Zapisz jako nową' }).click()
      await expect(dialog).toBeHidden()
      expect([...rows.values()].map(row => row.name)).toEqual(['Urządzenie B', 'Urządzenie A'])
    })
  }

  test('nowa trasa zmieniona w innym miejscu po zgubionej odpowiedzi zapisuje się osobno', async ({ page, isMobile }) => {
    const rows = await signIn(page, (route, attempt) => attempt === 1 ? route.abort('connectionreset') : false)
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Stąd')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    const [saved] = rows.values()
    rows.set(saved.id, { ...saved, name: 'Stamtąd', geojson: { ...saved.geojson, save_id: crypto.randomUUID() } })
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog.getByRole('alert')).toContainText('zmieniła się w innym miejscu')
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => row.name)).toEqual(['Stamtąd', 'Stąd'])
  })

  test('zapisana trasa nie zdradza czasu zapisu, a każdy zapis ma nowy losowy znacznik', async ({ page, isMobile }) => {
    const rows = await signIn(page)
    const dialog = await savedWithVariants(page, isMobile)
    const [first] = rows.values()
    await overwrite(page, dialog, 'Druga')
    await expect(dialog).toBeHidden()
    const [second] = rows.values()
    for (const { geojson: stored } of [first, second]) {
      expect(stored).toEqual({
        type: 'FeatureCollection',
        features: expect.any(Array),
        save_id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      })
      // Żadnej liczby wielkości dzisiejszej daty w sekundach ani milisekundach, żadnej daty słownie.
      expect(JSON.stringify(stored!.features)).not.toMatch(/\b1[789]\d{8}(\d{3})?\b|\d{4}-\d\d-\d\dT/)
    }
    expect(second.geojson!.save_id).not.toBe(first.geojson!.save_id)
  })

  test('nowa trasa przyjęta po limicie czasu nie robi kopii, także po zmianie wariantu', async ({ page, isMobile }) => {
    await skipTime(page)
    const { opened, release } = gate()
    let posts = 0
    const rows = await signIn(page, undefined, method => method === 'POST' && (posts += 1) === 1 ? opened : undefined)
    await page.route('**/api/route', route => route.fulfill({ json: variants }))
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Pierwsza')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(() => posts).toBe(1)
    await page.clock.runFor(21_000)
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    await closeDialog(page)
    await variant(page, isMobile, 2).click()
    await variant(page, isMobile, 1).click()
    await saveButton(page).click()
    await expect(dialog.getByLabel('Nazwa trasy')).toBeFocused()
    await dialog.getByLabel('Nazwa trasy').fill('Druga')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog).toBeHidden()
    release()
    await settle(page)
    expect([...rows.values()].map(row => [row.name, row.distance_km])).toEqual([['Druga', 1.12]])
  })

  test('nadpisanie bez edycji zostawia tagi i ulubioną', async ({ page, isMobile }) => {
    const rows = await signIn(page, (route, attempt) => attempt === 1 && !isMobile ? route.abort('connectionreset') : false)
    const dialog = page.getByRole('dialog', { name: 'Zapisz trasę' })
    const favorite = dialog.getByRole('button', { name: 'W ulubionych' })
    if (isMobile) {
      rows.set(loopRow.id, { ...loopRow, is_favorite: true })
      await planRoute(page, isMobile)
      await openLoop(page, isMobile)
    } else {
      // Na komputerze trasę, którą da się nadpisać, zostawia na ekranie „Na telefon”.
      await openSave(page, isMobile)
      await dialog.getByLabel('Nazwa trasy').fill('Moja pętla')
      await dialog.getByLabel('Tagi').fill('trening')
      await dialog.getByRole('button', { name: 'Dodaj do ulubionych' }).click()
      await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
      await expect(dialog.getByRole('alert')).toBeVisible()
      await closeDialog(page)
      await openOnPhone(page)
      await closeDialog(page)
    }
    // Dwa razy: drugie okno startuje z tego, co zapisało pierwsze.
    for (let round = 0; round < (isMobile ? 2 : 1); round += 1) {
      await button(page, 'Zapisz trasę').click()
      await expect.soft(dialog.getByLabel('Tagi')).toHaveValue('trening')
      await expect.soft(favorite).toBeVisible()
      await button(page, 'Nadpisz').click()
      await expect(dialog).toBeHidden()
      expect([...rows.values()].map(row => [row.name, row.tags, row.is_favorite])).toEqual([['Moja pętla', ['trening'], true]])
    }
  })

  test('trasa wyznaczona w czasie zapisu nie dostaje jego id', async ({ page, isMobile }) => {
    const { opened, release } = gate()
    const rows = await signIn(page, async (route, attempt) => {
      if (attempt === 1) await opened
      return attempt === 2 ? route.abort('connectionreset') : false
    })
    const dialog = await openSave(page, isMobile)
    await dialog.getByLabel('Nazwa trasy').fill('Krótka')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(() => rows.size).toBe(1)
    await closeDialog(page)
    if (isMobile) await button(page, 'Wstecz').click()
    await (isMobile ? page.getByRole('tab', { name: 'Pętla' }) : button(page, 'Pętla treningowa')).click()
    await button(page, isMobile ? 'Wyznacz pętlę' : 'Wygeneruj pętlę').click()
    await expect(distance(page, isMobile, /^20[.,]2/)).toBeVisible()
    await expectNoNextSave(page, isMobile, 'Krótka')
    release()
    await expect(page.getByText('Zapisano trasę „Krótka”.')).toBeVisible()
    await button(page, 'Zapisz trasę').click()
    await dialog.getByLabel('Nazwa trasy').fill('Pętla')
    await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('nie wiemy, czy trasa się zapisała')
    await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click()
    await expect(dialog).toBeHidden()
    expect([...rows.values()].map(row => [row.name, row.distance_km])).toEqual([['Krótka', 1.12], ['Pętla', 20.2]])
  })
})

test.describe('spóźniona odpowiedź nie zmienia nowszego planu', () => {
  for (const change of ['cel', 'pętla'] as const) {
    test(`trasa, gdy zmienił się ${change === 'cel' ? 'cel' : 'rodzaj trasy'}`, async ({ page, isMobile }) => {
      const { opened, release } = gate()
      await page.route('**/api/route', async route => {
        await opened
        await route.fulfill({ json: geojson })
      })
      const request = page.waitForRequest('**/api/route')
      await planRoute(page, isMobile)
      await request
      if (change === 'cel') await page.getByPlaceholder(isMobile ? 'Dokąd jedziesz?' : 'Adres lub miejsce docelowe').fill('Gubałówka')
      else if (isMobile) await page.getByRole('tab', { name: 'Pętla' }).click()
      else await button(page, 'Pętla treningowa').click()
      release()
      await settle(page)
      await expect(button(page, isMobile ? 'Jedź' : 'Nawiguj')).toHaveCount(0)
      const submit = change === 'cel' ? 'Wyznacz trasę' : isMobile ? 'Wyznacz pętlę' : 'Wygeneruj pętlę'
      await expect(button(page, submit)).toBeVisible()
    })
  }

  test('adres nie kasuje gotowej trasy', async ({ page, isMobile }) => {
    test.skip(isMobile, 'przycisk „Szukaj” jest tylko na komputerze')
    const { opened, release } = gate()
    await planRoute(page, false)
    await expect(button(page, 'Nawiguj')).toBeVisible()
    await page.route('**/api/geocode?*', async route => {
      await opened
      await route.fulfill({ json: { results: [{ name: 'Kraków', lat: 50.06, lon: 19.94 }] } })
    })
    await button(page, 'Szukaj').first().click()
    await button(page, 'Wyznacz trasę').click()
    await expect(button(page, 'Nawiguj')).toBeVisible()
    release()
    await expect(button(page, '...')).toHaveCount(0)
    await settle(page)
    await expect(button(page, 'Nawiguj')).toBeVisible()
    await expect(page.getByPlaceholder('Adres lub miejsce startu')).toHaveValue('Zakopane')
  })
})
