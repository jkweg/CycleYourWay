import { expect, type Page } from '@playwright/test'
import { test } from './mocks'

const DARK = 'rgb(40, 54, 24)'
const CREAM = 'rgb(254, 250, 224)'
const SKY = 'rgb(126, 206, 253)'
const background = (page: Page) =>
  page.evaluate(() => [document.documentElement, document.body].map(element => getComputedStyle(element).backgroundColor))

test('start aplikacji na Androidzie: ciemne tło do końca intro', async ({ page }) => {
  await page.addInitScript(() => {
    // Tak aplikacja rozpoznaje Androida: most i obiekt Capacitor są na stronie przed jej skryptami.
    Object.assign(window, {
      androidBridge: { postMessage: () => undefined },
      Capacitor: {
        isNativePlatform: () => true,
        PluginHeaders: [{ name: 'App', methods: [{ name: 'addListener' }, { name: 'getLaunchUrl', rtype: 'promise' }] }],
        nativePromise: () => Promise.resolve({}),
        nativeCallback: () => 'atrapa',
      },
    })
  })
  await page.goto('/', { waitUntil: 'commit' })
  const intro = page.getByRole('status', { name: 'Ładowanie Cycle Your Way' })
  await expect(intro).toBeVisible()
  expect(await background(page)).toEqual([DARK, DARK])
  await intro.click()
  await expect(intro).toHaveCount(0)
  expect(await background(page)).toEqual([CREAM, CREAM])
})

test('pierwsza wizyta w przeglądarce: tło strony nie ciemnieje', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('#root > *').first()).toBeAttached()
  // The homepage paints the colour of its sky behind the page, for the pull past the top edge.
  const [behind, body] = await background(page)
  expect([CREAM, SKY]).toContain(behind)
  expect(body).toBe(CREAM)
})
