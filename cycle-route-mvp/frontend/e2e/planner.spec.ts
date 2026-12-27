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
  const line = page.locator('.leaflet-overlay-pane path[fill="none"]')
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
