import { expect, test as base, type Page } from '@playwright/test'

export const start = { lat: 49.3, lng: 19.95 }
export const halfway = { lat: 49.295, lng: 19.951 }
export const end = { lat: 49.29, lng: 19.952 }

const places = [
  { name: 'Zakopane', lat: start.lat, lon: start.lng },
  { name: 'Krupówki', lat: end.lat, lon: end.lng },
]

function routeData(loop: boolean) {
  const origin = [start.lng, start.lat, 820]
  const coordinates = loop
    ? [origin, [20.02, 49.3, 900], [20.02, 49.255, 962], [19.95, 49.255, 910], origin]
    : [origin, [halfway.lng, halfway.lat, 841], [end.lng, end.lat, 860]]
  const summary = loop ? { distance: 20200, duration: 4200 } : { distance: 1121, duration: 300 }
  const last = coordinates.length - 1
  const steps = [
    { type: 11, instruction: 'Jedź prosto', way_points: [0, last], ...summary },
    { type: 10, instruction: 'Cel', way_points: [last, last], distance: 0, duration: 0 },
  ]
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'LineString', coordinates },
      properties: { summary, ascent: loop ? 142 : 40, segments: [{ ...summary, steps }] },
    }],
  }
}

/** Atrapy sieci dla jednego urządzenia. Zwraca błędy strony i zapytania, których nie powinno być. */
export async function mockNetwork(page: Page, baseURL?: string) {
  const context = page.context()
  const unexpected: string[] = []
  page.on('pageerror', error => unexpected.push(error.stack ?? error.message))
  await context.routeWebSocket('**/*', socket => socket.close())
  await context.route('**/*', async (route, request) => {
    const { origin, pathname, searchParams } = new URL(request.url())
    const method = request.method()
    if (origin === baseURL && method === 'GET' && !pathname.startsWith('/api/')) return route.continue()
    if (origin === 'https://tiles.invalid' && method === 'GET') {
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>',
      })
    }
    if (origin === 'https://api.invalid') {
      if (pathname === '/api/geocode' && method === 'GET') {
        const results = places.filter(place => place.name === searchParams.get('address'))
        return route.fulfill({ json: { results } })
      }
      if (pathname === '/api/reverse' && method === 'GET') return route.fulfill({ json: { result: places[0] } })
      if (method === 'POST' && ['/api/loop', '/api/route'].includes(pathname)) {
        return route.fulfill({ json: routeData(pathname === '/api/loop') })
      }
    }
    // Gość nie powinien zapisywać danych ani kontaktować się z innymi usługami.
    unexpected.push(method + ' ' + origin + pathname)
    if (origin === 'https://supabase.invalid') return route.fulfill({ status: 401, json: { error: 'guest' } })
    return route.abort()
  })
  return unexpected
}

export const test = base.extend({
  page: async ({ page, baseURL }, run) => {
    const unexpected = await mockNetwork(page, baseURL)
    await run(page)
    expect(unexpected).toEqual([])
  },
})
