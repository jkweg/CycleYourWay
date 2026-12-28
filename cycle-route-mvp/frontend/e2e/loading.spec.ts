import { expect, type Page } from '@playwright/test'
import { test } from './mocks'

const welcome = (page: Page) => page.getByRole('progressbar', { name: 'Ładowanie Cycle Your Way' })

test('ekran ładowania: „Pomiń” od razu odsłania stronę, a druga wizyta go nie pokazuje', async ({ page }) => {
  await page.goto('/')
  await expect(welcome(page)).toContainText('Cycle Your Way')

  const skip = welcome(page).getByRole('button', { name: 'Pomiń' })
  const box = await skip.boundingBox()
  expect(box?.height).toBeGreaterThanOrEqual(44)
  await skip.click()
  await expect(welcome(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('swojemu')

  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('swojemu')
  await expect(welcome(page)).toHaveCount(0)
})

test('ekran ładowania: spóźnione obrazy niczego nie przesuwają', async ({ page }) => {
  let release = () => {}
  const late = new Promise<void>(resolve => { release = resolve })
  await page.route(/\.(avif|webp)$/, async route => {
    await late
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(welcome(page)).toBeVisible()
  // Not `document.fonts.ready`: Safari settles it after the page has loaded, and the pictures hold that up.
  await page.evaluate(() => Promise.all([...document.fonts].map(font => font.load())).then(() => undefined))

  const places = () =>
    page.locator('.ls-title, .ls-lead, .ls-scene, .ls-bar button').evaluateAll(parts =>
      parts.map(part => {
        const { x, y, width, height } = part.getBoundingClientRect()
        return [x, y, width, height].map(Math.round)
      }),
    )
  const before = await places()
  expect(before).toHaveLength(4)
  // The page waits for its pictures, so the welcome stays until they are here.
  release()
  await expect(page.locator('.ls-cyclist.is-loaded')).toBeVisible()
  expect(await places()).toEqual(before)
})

test('ekran ładowania przy ograniczonym ruchu: rowerzysta stoi na środku, pod napisem', async ({ page, isMobile }) => {
  // A low, wide window leaves the least room between the words and the hills.
  if (!isMobile) await page.setViewportSize({ width: 1900, height: 815 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // Without the main picture the page is not ready yet, so there is time to look twice.
  await page.route(/mountains.*\.webp$/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1500))
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })
  const cyclist = page.locator('.ls-cyclist.is-loaded')
  await expect(cyclist).toBeVisible()
  const first = await cyclist.boundingBox()
  await page.waitForTimeout(300)
  expect(await cyclist.boundingBox()).toEqual(first)

  const { width } = page.viewportSize()!
  expect(first!.x).toBeGreaterThan(0)
  expect(first!.x + first!.width).toBeLessThan(width)
  const words = (await page.locator('.ls-words').boundingBox())!
  expect(first!.y).toBeGreaterThanOrEqual(words.y + words.height)
  await expect(welcome(page)).toHaveCount(0, { timeout: 15_000 })
})

for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
  test(`ekran ładowania z tekstem 200% na ${size.width}×${size.height}: wszystko widać i nic na siebie nie nachodzi`, async ({ page }) => {
    await page.setViewportSize(size)
    // Bez głównego obrazu strona nie jest gotowa, więc ekran zostaje.
    let release = () => {}
    const late = new Promise<void>(resolve => { release = resolve })
    await page.route(/mountains.*\.webp$/, async route => {
      await late
      await route.continue()
    })
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.locator('.ls-cyclist.is-loaded')).toBeVisible()
    await page.evaluate(() => {
      const parts = [...document.querySelectorAll<HTMLElement>('.loading-screen, .loading-screen *')]
      const sizes = parts.map(part => parseFloat(getComputedStyle(part).fontSize))
      parts.forEach((part, index) => { part.style.fontSize = `${sizes[index] * 2}px` })
    })

    const problems = () => page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      const [words, cyclist, scene, skip, percent] =
        ['.ls-words', '.ls-cyclist', '.ls-scene', '.ls-bar button', '.ls-percent'].map(box)
      const wide = (selector: string) => document.querySelector(selector)!.scrollWidth > innerWidth
      const outside = (part: DOMRect) =>
        part.left < 0 || part.top < 0 || part.right > innerWidth || part.bottom > innerHeight
      return Object.entries({
        'słowa szersze niż okno': wide('.ls-words'),
        'pasek szerszy niż okno': wide('.ls-bar'),
        'słowa poza oknem': outside(words),
        '„Pomiń” poza oknem': outside(skip),
        'procent poza oknem': outside(percent),
        'krajobraz na słowach': Math.min(scene.top, cyclist.top) < words.bottom - 1,
        'krajobraz na pasku': scene.bottom > Math.min(skip.top, percent.top) + 1,
        'procent na „Pomiń”': percent.left < skip.right && percent.top < skip.bottom,
      }).filter(([, wrong]) => wrong).map(([name]) => name)
    })
    await expect.poll(problems).toEqual([])
    await expect(page.locator('.ls-lead')).toHaveCSS('font-size', '36px')
    release()
    await expect(welcome(page)).toHaveCount(0, { timeout: 15_000 })
  })
}
