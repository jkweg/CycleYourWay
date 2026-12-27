import { expect } from '@playwright/test'
import { test } from './mocks'

test('przewijanie strony głównej nie cofa się samo', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.intro-screen')).toHaveCount(0)

  const positions = await page.evaluate(async () => {
    const seen: number[] = []
    for (const top of [150, 300, 450]) {
      window.scrollTo(0, top)
      // The phone moves with the scroll a frame later; a shifted page shows up right after that.
      for (let frame = 0; frame < 10; frame++) await new Promise(requestAnimationFrame)
      seen.push(Math.round(window.scrollY))
    }
    return seen
  })
  expect(positions).toEqual([150, 300, 450])
})
