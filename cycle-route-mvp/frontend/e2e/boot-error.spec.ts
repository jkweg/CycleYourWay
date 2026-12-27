import { expect, test as plain, type Page } from '@playwright/test'
import { test } from './mocks'

const MAIN_FILE = /\/assets\/index-[\w-]+\.js$/
const message = (page: Page) => page.getByRole('alert').filter({ hasText: 'Aplikacja się nie wczytała' })
const retry = (page: Page) => page.getByRole('button', { name: 'Spróbuj ponownie' })
const expectStarted = async (page: Page) => {
  await expect(page.locator('#root > *').first()).toBeAttached()
  await expect(page.locator('#boot-splash')).toHaveCount(0)
}

/** Atrapa Androida: zapisuje wywołania wtyczek z index.html, zanim ruszy główny plik. */
async function stubAndroid(page: Page) {
  await page.addInitScript(() => {
    const calls: string[] = []
    Object.assign(window, {
      nativeCalls: calls,
      androidBridge: { postMessage: () => undefined },
      Capacitor: {
        isNativePlatform: () => true,
        PluginHeaders: [{ name: 'App', methods: [{ name: 'addListener' }, { name: 'getLaunchUrl', rtype: 'promise' }] }],
        nativePromise: (plugin: string, method: string) => {
          calls.push(`${plugin}.${method}`)
          return Promise.resolve({})
        },
        nativeCallback: () => 'atrapa',
      },
    })
  })
}

for (const android of [true, false]) {
  test(`zablokowany główny plik, ${android ? 'Android' : 'przeglądarka'}: komunikat i ponowienie`, async ({ page }) => {
    if (android) await stubAndroid(page)
    await page.route(MAIN_FILE, route => route.abort())
    let loads = 0
    page.on('domcontentloaded', () => { loads += 1 })
    await page.goto('/')
    await expect(message(page)).toBeVisible({ timeout: 2000 })
    if (android) {
      // Inaczej ekran startowy zasłaniałby komunikat jeszcze przez kilka sekund.
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { nativeCalls: string[] }).nativeCalls), { timeout: 2000 })
        .toEqual(['SplashScreen.hide'])
    }

    // Ponowienie bez skutku: znów komunikat, bez samoczynnych przeładowań.
    await retry(page).click()
    await expect.poll(() => loads).toBe(2)
    await expect(message(page)).toBeVisible()
    await page.waitForTimeout(1000)
    expect(loads).toBe(2)

    // Plik znów jest dostępny: ponowienie z klawiatury uruchamia aplikację.
    await page.unroute(MAIN_FILE)
    await retry(page).focus()
    await page.keyboard.press('Enter')
    await expectStarted(page)
    await expect(message(page)).toHaveCount(0)
  })
}

// Bez wspólnych atrap, bo one odrzucają każdy błąd na stronie, a tu błąd jest celowy.
plain('błąd wykonania głównego pliku: komunikat od razu', async ({ page }) => {
  await page.route(MAIN_FILE, route => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("atrapa")' }))
  await page.goto('/')
  await expect(message(page)).toBeVisible({ timeout: 2000 })
})

test('główny plik nic nie uruchamia: komunikat po 4 s, znika po późnym starcie', async ({ page }) => {
  let main = ''
  await page.route(MAIN_FILE, route => {
    main = route.request().url()
    return route.fulfill({ contentType: 'text/javascript', body: '' })
  })
  await page.clock.install()
  await page.goto('/')
  await page.clock.fastForward(3000)
  await expect(message(page)).toHaveCount(0)
  await page.clock.fastForward(1500)
  await expect(message(page)).toBeVisible()

  await page.unroute(MAIN_FILE)
  await page.evaluate(url => { void import(url) }, `${main}?pozny-start`)
  await expectStarted(page)
  await expect(message(page)).toHaveCount(0)
})

for (const android of [true, false]) {
  test(`wolny, ale udany start, ${android ? 'Android' : 'przeglądarka'}: bez komunikatu`, async ({ page }) => {
    if (android) await stubAndroid(page)
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.getElementById('boot-error')) document.documentElement.dataset.bootError = 'tak'
      }).observe(document, { childList: true, subtree: true })
    })
    let release = () => {}
    const downloaded = new Promise<void>(resolve => { release = resolve })
    await page.route(MAIN_FILE, async route => {
      await downloaded
      await route.continue()
    })
    await page.clock.install()
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.locator('#root')).toBeAttached()
    await page.clock.fastForward(60_000)
    await expect(page.locator('#boot-splash')).toBeEmpty()
    release()
    await expectStarted(page)
    await page.clock.fastForward(5000)
    await expect(page.locator('html')).not.toHaveAttribute('data-boot-error')
  })
}
