import { expect, type Page } from '@playwright/test'
import { start, test } from './mocks'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })

type Phone = { answer: 'granted' | 'denied' | 'no-tap'; asked: number; spoken: string[] }
declare global {
  interface Window {
    phone: Phone
  }
}

/** Udaje iPhone'a: pytanie o kompas po dotknięciu, `webkitCompassHeading` i głos. */
async function startRide(page: Page, isMobile: boolean, answer: Phone['answer']) {
  await page.addInitScript(answer => {
    const phone: Phone = { answer, asked: 0, spoken: [] }
    window.phone = phone
    Reflect.deleteProperty(window, 'ondeviceorientationabsolute')
    // iPhone trzymany pionowo podaje 0; WebKit na Linuksie dla pionowego okna podaje inny kąt.
    Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => 0 })
    Object.assign(window.DeviceOrientationEvent, {
      requestPermission: async () => {
        phone.asked += 1
        if (phone.answer === 'no-tap') throw new DOMException('Potrzebne dotknięcie', 'NotAllowedError')
        return phone.answer
      },
    })
    Object.defineProperty(window, 'speechSynthesis', {
      value: { cancel() {}, speak: ({ text }: SpeechSynthesisUtterance) => phone.spoken.push(text) },
    })
    window.SpeechSynthesisUtterance = class { constructor(public text: string) {} } as typeof SpeechSynthesisUtterance
  }, answer)
  await page.context().grantPermissions(['geolocation'])
  await page.context().setGeolocation({ latitude: start.lat, longitude: start.lng, accuracy: 5 })
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
  if (isMobile) await button(page, /^Z A do B/).click()
  for (const [placeholder, name] of [
    [isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu', 'Zakopane'],
    [isMobile ? 'Dokąd jedziesz?' : 'Adres lub miejsce docelowe', 'Krupówki'],
  ]) {
    await page.getByPlaceholder(placeholder).fill(name)
    await page.getByRole('option', { name }).click()
  }
  await button(page, 'Wyznacz trasę').click()
  await button(page, isMobile ? 'Jedź' : 'Nawiguj').click()
  await expect(page.getByText('GPS ±5 m')).toBeVisible()
}

const turnPhone = (page: Page, heading: number) => page.evaluate(webkitCompassHeading => {
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), {
    alpha: 10, absolute: false, webkitCompassHeading,
  }))
}, heading)
const arrow = (page: Page) => page.locator('.cyw-arrow-inner')

test('iPhone: po zgodzie strzałka na postoju obraca się z telefonem', async ({ page, isMobile }) => {
  await startRide(page, isMobile, 'granted')
  await expect(button(page, 'Włącz kompas')).toBeHidden()
  await turnPhone(page, 90)
  await expect(arrow(page)).toHaveAttribute('style', /rotate\(90deg\)/)
  await turnPhone(page, 120)
  await expect(arrow(page)).toHaveAttribute('style', /rotate\(120deg\)/)
})

test('iPhone: bez dotknięcia przed jazdą jest przycisk kompasu', async ({ page, isMobile }) => {
  await startRide(page, isMobile, 'no-tap')
  await expect(button(page, 'Włącz kompas')).toBeVisible()
  await expect(button(page, 'Lista manewrów')).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => { window.phone.answer = 'granted' })
  await button(page, 'Włącz kompas').click()
  await expect(button(page, 'Włącz kompas')).toBeHidden()
})

test('iPhone: odmowa kompasu nie blokuje jazdy, a głos odzywa się po włączeniu', async ({ page, isMobile }) => {
  await startRide(page, isMobile, 'denied')
  expect(await page.evaluate(() => window.phone.asked)).toBeGreaterThan(0)
  await expect(button(page, 'Włącz kompas')).toBeHidden()
  await button(page, 'Włącz komunikaty głosowe').click()
  expect((await page.evaluate(() => window.phone.spoken))[0]).toBe('Komunikaty głosowe włączone.')
  await expect(button(page, 'Wyłącz komunikaty głosowe')).toBeVisible()
})
