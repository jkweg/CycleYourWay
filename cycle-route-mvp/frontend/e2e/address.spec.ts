import { expect, type Locator, type Page } from '@playwright/test'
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

/** The full search waits until the test answers it. */
async function holdSearch(page: Page) {
  const waiting: ((response: { status?: number; json: unknown }) => Promise<void>)[] = []
  await page.route('https://api.invalid/api/geocode**', async route => {
    if (new URL(route.request().url()).searchParams.get('autocomplete') === 'true') {
      return route.fulfill({ json: { results: [{ name: 'Rynek, Kraków', lat: 50.06, lon: 19.94 }] } })
    }
    waiting.push(response => route.fulfill(response))
  })
  return waiting
}

const found = { json: { results: [{ name: 'Rynek 12, Kraków', lat: 50.06, lon: 19.94 }] } }
const failed = { status: 500, json: { error: 'x' } }
const boxOf = (field: Locator) => {
  const box = field.locator('..')
  return { spinner: box.locator('.animate-spin'), status: box.getByRole('status') }
}

async function submitHouse(page: Page, field: Locator, waiting: unknown[]) {
  const before = waiting.length
  await field.fill('')
  await field.fill('Rynek 12')
  await expect(page.getByRole('option', { name: 'Rynek, Kraków' })).toBeVisible()
  await field.press('Enter')
  await expect.poll(() => waiting.length).toBe(before + 1)
  await expect(page.getByRole('option')).toHaveCount(0)
}

test('po Enter widać, że trwa szukanie, aż do wyniku', async ({ page, isMobile }) => {
  const { field } = await openPlanner(page, isMobile)
  const waiting = await holdSearch(page)
  const { spinner, status } = boxOf(field)
  await submitHouse(page, field, waiting)
  // On a computer the button next to the start already shows "...", so the field has no second sign.
  await expect(spinner).toHaveCount(isMobile ? 1 : 0)
  if (!isMobile) await expect(page.getByRole('button', { name: '...', exact: true })).toHaveCount(1)
  await expect(status).toHaveText('Szukanie trwa dłużej niż zwykle…', { timeout: 8000 })
  await waiting[0](found)
  await expect(field).toHaveValue('Rynek 12, Kraków')
  await expect(spinner).toHaveCount(0)
  await expect(status).toHaveCount(0)
})

test('znak szukania w przystanku znika po błędzie i po zmianie tekstu', async ({ page, isMobile }) => {
  await openPlanner(page, isMobile)
  const waiting = await holdSearch(page)
  if (!isMobile) await page.getByRole('button', { name: /^Więcej opcji/ }).click()
  await page.getByRole('button', { name: isMobile ? 'Przystanek' : '+ Punkt pośredni' }).click()
  const field = page.getByPlaceholder(isMobile ? 'Przez…' : 'Adres punktu pośredniego')
  const { spinner } = boxOf(field)

  await submitHouse(page, field, waiting)
  await expect(spinner).toHaveCount(1)
  await waiting[0](failed)
  await expect(spinner).toHaveCount(0)
  await expect(field).toHaveValue('Rynek 12')

  await submitHouse(page, field, waiting)
  await expect(spinner).toHaveCount(1)
  await field.fill('R')
  await expect(spinner).toHaveCount(0)

  // The first of two searches must not end the sign of the second.
  await submitHouse(page, field, waiting)
  await waiting[1](failed)
  await page.waitForTimeout(300)
  await expect(spinner).toHaveCount(1)
  await waiting[2](found)
  await expect(field).toHaveValue('Rynek 12, Kraków')
  await expect(spinner).toHaveCount(0)
})
