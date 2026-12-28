import { expect, type Page } from '@playwright/test'
import { test } from './mocks'

const places: Record<string, { name: string; lat: number; lon: number }> = {
  Kraków: { name: 'Kraków, woj. małopolskie', lat: 50.06, lon: 19.94 },
  Tarnów: { name: 'Tarnów, woj. małopolskie', lat: 50.01, lon: 20.99 },
  'Rynek 12': { name: 'Rynek, Kraków', lat: 50.06, lon: 19.94 },
}

/** Answers like the backend; the suggestions for Tarnów wait until the test lets them go. */
async function openPlanner(page: Page, isMobile: boolean) {
  let release = () => {}
  const released = new Promise<void>(resolve => { release = resolve })
  const submitted: string[] = []
  await page.route('https://api.invalid/api/geocode**', async route => {
    const query = new URL(route.request().url()).searchParams
    const address = query.get('address') ?? ''
    const place = places[address]
    if (query.get('autocomplete') !== 'true') {
      submitted.push(address)
      const exact = address === 'Rynek 12' ? { ...place, name: 'Rynek 12, Kraków' } : place
      return route.fulfill({ json: { results: [exact] } })
    }
    if (address === 'Tarnów') await released
    // The box may have given up on this answer already.
    await route.fulfill({ json: { results: place ? [place] : [] } }).catch(() => {})
  })
  await page.goto('/')
  await page.locator('header').getByRole('button', { name: 'Zaplanuj trasę' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pomiń' }).click()
  if (isMobile) await page.getByRole('button', { name: /^Z A do B/ }).click()
  const field = page.getByPlaceholder(isMobile ? 'Skąd startujesz?' : 'Adres lub miejsce startu')
  return { field, submitted, release }
}

test('Enter nie wybiera podpowiedzi do poprzedniego tekstu', async ({ page, isMobile }) => {
  const { field, submitted, release } = await openPlanner(page, isMobile)
  await field.fill('Kraków')
  await expect(page.getByRole('option', { name: /^Kraków/ })).toBeVisible()
  await field.fill('Tarnów')
  await field.press('Enter')
  await expect(field).toHaveValue('Tarnów, woj. małopolskie')
  expect(submitted).toEqual(['Tarnów'])
  release()
  // Longer than the pause before a search, so a late or a new list would be open by now.
  await page.waitForTimeout(700)
  await expect(page.getByRole('option')).toHaveCount(0)
})

test('lista nie otwiera się ponownie po wyborze', async ({ page, isMobile }) => {
  const { field, submitted } = await openPlanner(page, isMobile)
  // The label that lands in the field has an answer too.
  places['Kraków, woj. małopolskie'] = places['Kraków']
  await field.fill('Kraków')
  await expect(page.getByRole('option', { name: /^Kraków/ })).toBeVisible()
  await field.press('Enter')
  await expect(field).toHaveValue('Kraków, woj. małopolskie')
  await page.waitForTimeout(700)
  await expect(page.getByRole('option')).toHaveCount(0)
  expect(submitted).toEqual([])
})

test('Enter szuka numeru domu, którego nie ma w podpowiedzi', async ({ page, isMobile }) => {
  const { field, submitted } = await openPlanner(page, isMobile)
  await field.fill('Rynek 12')
  await expect(page.getByRole('option', { name: 'Rynek, Kraków' })).toBeVisible()
  await field.press('Enter')
  await expect(field).toHaveValue('Rynek 12, Kraków')
  expect(submitted).toEqual(['Rynek 12'])
})
