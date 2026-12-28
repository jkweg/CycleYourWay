import { expect, type Locator, type Page } from '@playwright/test'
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

/**
 * Położenie samej linii, bez obrysu, który w WebKit zmienia wymiary przy tym samym kadrze. Po przybliżaniu Leaflet
 * stawia warstwę z linią z dokładnością do ułamka piksela, więc czy mapa stoi, sprawdza `frame`, a nie linia.
 */
const lineBox = (path: Locator) => path.evaluate((element: SVGPathElement) => {
  const svg = element.ownerSVGElement!
  const [frame, view, box] = [svg.getBoundingClientRect(), svg.viewBox.baseVal, element.getBBox()]
  return { x: frame.x + box.x - view.x, y: frame.y + box.y - view.y, width: box.width, height: box.height }
})

/** Kadr mapy bez patrzenia na linię: środek i zoom (z elementu, na którym zapisuje je Leaflet), przesunięcie, znaczniki. */
const frame = (page: Page) => map(page).evaluate(area => {
  const transform = (name: string) => area.querySelector<HTMLElement>(name)!.style.transform
  return {
    centre: transform('.leaflet-proxy').replace(/ scale.*/, ''),
    zoom: 1 + Math.log2(Number(/scale\((.+)\)/.exec(transform('.leaflet-proxy'))![1])),
    pane: transform('.leaflet-map-pane'),
    markers: [...area.querySelectorAll('.leaflet-marker-icon')].map(marker => {
      const { x, y } = marker.getBoundingClientRect()
      return [Math.round(x), Math.round(y)]
    }),
  }
})

/** Czeka, aż mapa stanie: po zmianie wysokości panelu dojeżdża do kadru jeszcze przez chwilę. */
async function settled(page: Page) {
  let last = ''
  await expect.poll(async () => {
    const previous = last
    last = JSON.stringify(await frame(page))
    return last === previous
  }, { intervals: [400] }).toBe(true)
}

/** Pomiary do komunikatu błędu: WebKit działa tylko w CI, więc jeden przebieg ma dać odpowiedź. */
const measures = async (page: Page, path: Locator) => JSON.stringify({
  frame: await frame(page), line: await lineBox(path), outline: await path.boundingBox(),
})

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

/** Przeciąga mapę myszą w pionie, bez rozpędu. */
async function dragMap(page: Page, by: number) {
  const area = (await map(page).boundingBox())!
  const x = area.x + area.width / 2 - 100
  await page.mouse.move(x, area.y + 200)
  await page.mouse.down()
  await page.mouse.move(x, area.y + 200 + by, { steps: 5 })
  await page.waitForTimeout(100)
  await page.mouse.up()
}

test('zwinięcie i rozwinięcie panelu nie cofa ruchu mapy', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'panel nad mapą jest tylko na telefonie')
  await openSharedRoute(page)
  // Bez wcześniejszego ruchu trasa dopasowuje się do miejsca nad panelem.
  await expect.poll(() => hiddenPixels(page, true)).toBe(0)
  await settled(page)
  const middle = async () => { const box = await lineBox(line(page)); return box.y + box.height / 2 }
  const above = await middle()
  const fitted = await frame(page)
  const first = await measures(page, line(page))
  await page.getByRole('button', { name: 'Zwiń panel' }).click()
  await expect.poll(middle).toBeGreaterThan(above + 50)
  await page.getByRole('button', { name: /^Pokaż panel/ }).click()
  await expect.poll(() => hiddenPixels(page, true)).toBe(0)
  await settled(page)
  expect(await frame(page), `${first} → ${await measures(page, line(page))}`).toEqual(fitted)

  await dragMap(page, 140)
  const moved = await frame(page)
  expect(moved.markers).toEqual(fitted.markers.map(([x, y]) => [x, y + 140]))
  const before = await measures(page, line(page))
  await page.getByRole('button', { name: 'Zwiń panel' }).click()
  await page.waitForTimeout(700)
  expect(await frame(page), `${before} → ${await measures(page, line(page))}`).toEqual(moved)
  await page.getByRole('button', { name: /^Pokaż panel/ }).click()
  await page.waitForTimeout(700)
  expect(await frame(page), `${before} → ${await measures(page, line(page))}`).toEqual(moved)
})

// Na tyle długa, że dopasowanie z widoku całej Polski jest animowane.
const long = {
  ...shared,
  geojson: {
    ...shared.geojson,
    features: [{ ...shared.geojson.features[0], geometry: { type: 'LineString', coordinates: [[19.4, 50.3], [19.9, 49.4]] } }],
  },
}

for (const moment of ['czekania na', 'animacji'] as const) {
  for (const input of ['klawiszem', 'przeciągnięciem'] as const) {
    test(`ruch mapy ${input} podczas ${moment} pierwszego dopasowania zostaje`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'klawiatura i mysz są na komputerze')
      // Ruch wykonuje sama strona, bo na trafienie w dopasowanie jest ok. 0,3 s.
      await page.addInitScript(({ animated, key }) => {
        const act = (area: HTMLElement) => {
          Object.assign(window, { moved: true })
          if (key) {
            area.focus({ preventScroll: true })
            area.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true }))
            return
          }
          const box = area.getBoundingClientRect()
          const send = (type: string, y: number) => area.dispatchEvent(
            new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, {
              bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: box.x + 200, clientY: box.y + 200 + y,
            }))
          send('pointerdown', 0)
          send('mousedown', 0)
          ;[20, 40, 60, 80].forEach((y, i) => setTimeout(() => send('mousemove', y), 10 * i + 10))
          setTimeout(() => { send('pointerup', 80); send('mouseup', 80) }, 200)
        }
        const observer = new MutationObserver(() => {
          const area = document.querySelector<HTMLElement>('.leaflet-container')
          if (!area?.querySelector('.leaflet-overlay-pane path')) return
          if (animated && !area.querySelector('.leaflet-zoom-anim')) return
          observer.disconnect()
          setTimeout(() => act(area), animated ? 60 : 10)
        })
        observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
      }, { animated: moment === 'animacji', key: input === 'klawiszem' })
      await page.route('https://supabase.invalid/rest/v1/rpc/get_shared_route*', async route => {
        await map(page).waitFor()
        await route.fulfill({ json: [long] })
      })
      await page.goto('/?share=11111111-1111-4111-8111-111111111111')
      await page.waitForFunction(() => 'moved' in window)
      await page.waitForTimeout(900)
      const [route, area] = [await lineBox(line(page)), (await map(page).boundingBox())!]
      if (moment === 'czekania na') {
        // Użytkownik był pierwszy: zostaje widok całej Polski z małą trasą.
        expect(route.height).toBeLessThan(100)
      } else {
        // Dopasowana trasa stoi na środku mapy, a ruch liczy się od tego miejsca.
        expect(route.height).toBeGreaterThan(300)
        const offset = route.y + route.height / 2 - area.y - area.height / 2
        expect(Math.abs(offset - (input === 'klawiszem' ? -80 : 80))).toBeLessThan(3)
      }
    })
  }
}

test('dołączone warianty nie cofają ruchu mapy, a wybrany wariant i nowa trasa są całe', async ({ page, isMobile }) => {
  const feature = (coordinates: number[][], distance: number) => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { summary: { distance, duration: 300 } },
  })
  const primary = feature([[start.lng, start.lat, 820], [end.lng, end.lat, 860]], 1121)
  const other = feature([[start.lng, start.lat, 820], [start.lng + 0.02, start.lat - 0.004, 830], [end.lng, end.lat, 860]], 3300)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('https://api.invalid/api/route', async route => {
    const alternatives = route.request().postDataJSON().includeAlternatives
    if (alternatives) await held
    await route.fulfill({ json: { type: 'FeatureCollection', features: alternatives ? [primary, other] : [primary] } })
  })
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
  if (isMobile) await page.getByRole('button', { name: /^Z A do B/ }).click()
  for (const [field, name] of [
    [isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu', 'Zakopane'],
    [isMobile ? 'Dokąd jedziesz?' : 'Adres lub miejsce docelowe', 'Krupówki'],
  ]) {
    await page.getByPlaceholder(field).fill(name)
    await page.getByRole('option', { name }).click()
  }
  await page.getByRole('button', { name: 'Wyznacz trasę', exact: true }).click()
  await expect(line(page)).toHaveCount(1)
  await expect.poll(async () => (await line(page).boundingBox())!.height).toBeGreaterThan(100)
  await expect(page.locator('.leaflet-zoom-anim')).toHaveCount(0)
  await expect.poll(() => hiddenPixels(page, isMobile)).toBe(0)
  await settled(page)

  await dragMap(page, 140)
  const chosen = page.locator('.leaflet-overlay-pane path[stroke="#ee5a36"]')
  const moved = await frame(page)
  const before = await measures(page, chosen)
  release()
  await expect(line(page)).toHaveCount(2)
  await page.waitForTimeout(700)
  expect(await frame(page), `${before} → ${await measures(page, chosen)}`).toEqual(moved)

  const variant = isMobile
    ? page.getByRole('radio', { name: /^Trasa 2 3,3 km/ })
    : page.getByRole('button', { name: /^Trasa 2/ })
  const expectWhole = async (minWidth: number) => {
    await page.waitForTimeout(700)
    const [route, area] = [(await chosen.boundingBox())!, (await map(page).boundingBox())!]
    const panel = isMobile ? (await page.getByRole('button', { name: 'Zwiń panel' }).boundingBox())!.y : Infinity
    expect(route.width).toBeGreaterThan(minWidth)
    expect(route.y).toBeGreaterThanOrEqual(area.y)
    expect(route.y + route.height).toBeLessThanOrEqual(Math.min(area.y + area.height, panel))
    expect(route.x).toBeGreaterThanOrEqual(area.x)
    expect(route.x + route.width).toBeLessThanOrEqual(area.x + area.width)
  }
  await variant.click()
  await expectWhole(100)

  // Ta sama trasa wyznaczona jeszcze raz to nowa prośba, więc znowu widać ją całą.
  await dragMap(page, 250)
  if (isMobile) await page.getByRole('button', { name: 'Wstecz' }).click()
  await page.getByRole('button', { name: 'Wyznacz trasę', exact: true }).click()
  await expect(line(page)).toHaveCount(2)
  await expectWhole(10)
})
