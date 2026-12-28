import { expect, type Page } from '@playwright/test'
import { test } from './mocks'

/** The opening view comes first; the page is whole once its footer is there. */
async function openHome(page: Page) {
  await page.goto('/')
  // The page comes first: before React starts there is no welcome either, and it has a footer of its own.
  await expect(page.locator('.zjazd footer')).toBeAttached({ timeout: 15_000 })
  // The welcome alone takes 3.8 s, too close to the usual 5 s limit on a slow machine.
  await expect(page.locator('.intro-screen')).toHaveCount(0, { timeout: 15_000 })
}

function collectConsoleErrors(page: Page) {
  const errors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('przewijanie strony głównej nie cofa się samo', async ({ page }) => {
  await openHome(page)

  const positions = await page.evaluate(async () => {
    const seen: number[] = []
    for (const top of [150, 300, 450]) {
      window.scrollTo(0, top)
      // The pictures move with the scroll a frame later; a shifted page shows up right after that.
      for (let frame = 0; frame < 10; frame++) await new Promise(requestAnimationFrame)
      seen.push(Math.round(window.scrollY))
    }
    return seen
  })
  expect(positions).toEqual([150, 300, 450])
})

test('strona główna od góry do końca, potem planer i powrót', async ({ page }) => {
  const errors = collectConsoleErrors(page)
  await openHome(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('swojemu')

  // Like a visitor: half a screen at a time, so that every picture has a reason to load.
  await page.evaluate(async () => {
    const end = () => document.documentElement.scrollHeight - window.innerHeight
    for (let top = 0; top < end(); top += window.innerHeight / 2) {
      window.scrollTo(0, top)
      for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame)
    }
    window.scrollTo(0, end())
  })
  await expect(page.locator('footer').getByRole('button', { name: 'Zaplanuj trasę' })).toBeInViewport()
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLImageElement>('main img')]
          .filter(image => !(image.complete && image.naturalWidth > 0))
          // A phone shows one sticker per step and never asks for the other one.
          .filter(image => !(image.loading === 'lazy' && image.closest('.sticker')))
          .map(image => image.currentSrc),
      ),
    )
    .toEqual([])
  expect(await sidewaysScroll(page)).toBe(0)

  const openPlanner = page.locator('main').getByRole('button', { name: 'Otwórz planer' })
  await openPlanner.scrollIntoViewIfNeeded()
  await openPlanner.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
  await expect(page.locator('main #hero')).toHaveCount(0)

  // The page cleans up after itself, so it starts again from the top.
  await page.getByRole('button', { name: 'Strona główna' }).first().click()
  await expect(page.locator('footer')).toBeAttached()
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
  expect(errors).toEqual([])
})

test('konto w górnym pasku: gość widzi logowanie', async ({ page }) => {
  await openHome(page)
  await page.locator('header').getByRole('button', { name: 'Konto', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Witaj z powrotem' })).toBeVisible()
})

test('konto w górnym pasku: zalogowany widzi swoje konto', async ({ page }) => {
  await page.route('https://supabase.invalid/**', route => route.fulfill({ json: [] }))
  await page.addInitScript(() => {
    const user = { id: '00000000-0000-4000-8000-000000000001', email: 'rowerzysta@example.com', aud: 'authenticated' }
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      token_type: 'bearer',
      expires_in: 86400,
      expires_at: Math.floor(Date.now() / 1000) + 86400,
      user: { ...user, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }
    localStorage.setItem('sb-supabase-auth-token', JSON.stringify(session))
  })
  await openHome(page)
  await page.locator('header').getByRole('button', { name: 'Moje konto' }).click()
  await expect(page.getByRole('dialog').getByText('rowerzysta@example.com').first()).toBeVisible()
})

test('górny pasek mieści się na najwęższym telefonie', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openHome(page)
  const bar = await page.locator('header .bar').boundingBox()
  for (const name of ['Konto', 'Zaplanuj trasę']) {
    const box = await page.locator('header').getByRole('button', { name, exact: true }).boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.x + box!.width).toBeLessThanOrEqual(bar!.x + bar!.width)
  }
  expect(await sidewaysScroll(page)).toBe(0)
})

test('ograniczony ruch: cała treść jest widoczna bez animacji', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openHome(page)
  const headings = page.locator('main h2')
  expect(await headings.count()).toBeGreaterThan(3)
  for (const heading of await headings.all()) {
    await heading.scrollIntoViewIfNeeded()
    await expect(heading).toBeVisible()
    await expect(heading).toHaveCSS('opacity', '1')
  }
})

/** Clicks a link of the top bar in the first frame, while the page is only its opening view. */
async function clickBeforeSections(page: Page, name: string, thenScrolls = false) {
  await page.addInitScript(() => localStorage.setItem('cyw:intro-seen', '1'))
  await page.route('**/mountains*', () => {}) // The opening picture never comes.
  await page.goto('/', { waitUntil: 'commit' })
  const early = await page.waitForFunction(
    ([label, scrolls]) => {
      const link = [...document.querySelectorAll<HTMLElement>('header nav a')].find(a => a.textContent === label)
      if (!link) return null
      const sectionsMissing = !document.getElementById('navigation')
      link.click()
      if (scrolls) link.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }))
      return { sectionsMissing }
    },
    [name, thenScrolls] as const,
  )
  expect(await early.jsonValue()).toEqual({ sectionsMissing: true })
  await expect(page.locator('footer')).toBeAttached()
}

const distanceFromTop = (page: Page, id: string) =>
  page.evaluate(id => Math.round(document.getElementById(id)!.getBoundingClientRect().top), id)

test('kliknięcie w pasku przed załadowaniem sekcji też do niej prowadzi', async ({ page }) => {
  await clickBeforeSections(page, 'Nawigacja')
  await expect(page.locator('#navigation')).toBeFocused()
  await expect.poll(() => distanceFromTop(page, 'navigation').then(Math.abs)).toBeLessThan(5)
})

test('czekający skok przepada, gdy ktoś sam zacznie przewijać', async ({ page }) => {
  await clickBeforeSections(page, 'Nawigacja', true)
  await page.waitForTimeout(300)
  await expect(page.locator('#navigation')).not.toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5)
})

test('adres z kotwicą i linki w stopce prowadzą do sekcji', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cyw:intro-seen', '1'))
  await page.goto('/#history')
  await expect(page.locator('#history')).toBeFocused()
  await expect.poll(() => distanceFromTop(page, 'history').then(Math.abs)).toBeLessThan(5)

  await page.locator('footer').getByRole('link', { name: 'Nawigacja' }).click()
  await expect(page.locator('#navigation')).toBeFocused()
  await expect.poll(() => distanceFromTop(page, 'navigation').then(Math.abs)).toBeLessThan(5)
})

test('zwykły klik otwiera dokument w oknie, klik z Ctrl lub Cmd zostaje przeglądarce', async ({ page }) => {
  await openHome(page)
  for (const name of ['Prywatność', 'Regulamin']) {
    const link = page.locator('footer').getByRole('link', { name })
    const leftToBrowser = await link.evaluate(element =>
      (['ctrlKey', 'metaKey'] as const).map(key => {
        let left = false
        // Runs after the app and stops the new tab itself.
        window.addEventListener(
          'click',
          event => {
            left = !event.defaultPrevented
            event.preventDefault()
          },
          { once: true },
        )
        element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true }))
        return left
      }),
    )
    expect(leftToBrowser).toEqual([true, true])
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  // The page slides off the footer, so its links can be clicked only at the very end.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.locator('footer').getByRole('link', { name: 'Prywatność' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
