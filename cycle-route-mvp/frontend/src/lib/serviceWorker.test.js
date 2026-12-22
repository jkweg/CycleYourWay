import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
const ORIGIN = 'https://cyw.test'
const href = (key) => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href

const file = (body, type, status = 200) => () =>
  new Response(body, { status, headers: { 'Content-Type': type } })
const html = (entry) => file(`<script src="/assets/${entry}"></script>`, 'text/html')
const js = (body = '') => file(body, 'application/javascript')

class FakeCache {
  entries = new Map()
  match = async (key) => this.entries.get(href(key))?.clone()
  put = async (key, response) => void this.entries.set(href(key), response)
  delete = async (key) => this.entries.delete(href(key))
  keys = async () => [...this.entries.keys()].map((url) => ({ url }))
  addAll = async (paths) => {
    for (const path of paths) await this.put(path, new Response('icon'))
  }
  paths = () => [...this.entries.keys()].map((url) => new URL(url).pathname)
}

describe('service worker', () => {
  let stores, server, handlers

  const run = async (type, extra = {}) => {
    const pending = []
    let answer
    handlers[type]({
      ...extra,
      waitUntil: (promise) => pending.push(promise),
      respondWith: (promise) => (answer = promise),
    })
    const response = await answer
    await Promise.all(pending)
    return response
  }
  const visit = (path, mode = 'navigate') =>
    run('fetch', { request: { url: ORIGIN + path, method: 'GET', mode, headers: new Headers() } })

  beforeEach(() => {
    stores = new Map()
    handlers = {}
    server = {
      '/': html('index-aaaaaaaa.js'),
      '/assets/index-aaaaaaaa.js': js('import("./Planner-aaaaaaaa.js")'),
      '/assets/Planner-aaaaaaaa.js': js(),
    }
    const caches = {
      open: async (name) => stores.get(name) || stores.set(name, new FakeCache()).get(name),
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
    }
    const self = {
      location: { origin: ORIGIN },
      addEventListener: (type, handler) => (handlers[type] = handler),
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
    }
    const fetch = async (key) => {
      if (!server) throw new TypeError('offline')
      return (server[new URL(href(key)).pathname] || file('NOT_FOUND', 'text/plain', 404))()
    }
    new Function('self', 'caches', 'fetch', source)(self, caches, fetch)
  })

  it('installs the page together with its lazy files', async () => {
    await run('install')
    expect(stores.get('cyw-shell-v5').paths()).toEqual(
      expect.arrayContaining([
        '/index.html',
        '/assets/index-aaaaaaaa.js',
        '/assets/Planner-aaaaaaaa.js',
      ]),
    )
  })

  it('rejects an incomplete install and leaves the old cache alone', async () => {
    const v4 = new FakeCache()
    await v4.put('/index.html', html('index-old00000.js')())
    stores.set('cyw-shell-v4', v4)
    delete server['/assets/Planner-aaaaaaaa.js']

    await expect(run('install')).rejects.toThrow('Planner')
    expect(v4.paths()).toEqual(['/index.html'])
    expect(stores.get('cyw-shell-v5').paths()).not.toContain('/index.html')
  })

  it('takes real files from v4 but not HTML saved under a script address', async () => {
    const v4 = new FakeCache()
    await v4.put('/assets/Ride-old00000.js', js()())
    await v4.put('/assets/Planner-old00000.js', html('index-old00000.js')())
    stores.set('cyw-shell-v4', v4)

    await run('install')
    await run('activate')
    expect([...stores.keys()]).toEqual(['cyw-shell-v5'])
    expect(stores.get('cyw-shell-v5').paths()).toContain('/assets/Ride-old00000.js')
    expect(stores.get('cyw-shell-v5').paths()).not.toContain('/assets/Planner-old00000.js')
  })

  it('never saves a 404 as the start page', async () => {
    await run('install')
    expect((await visit('/assets/nie-ma.js')).status).toBe(404)
    server = null
    expect(await (await visit('/')).text()).toContain('index-aaaaaaaa.js')
  })

  it('switches to the next deploy only when all its files are saved', async () => {
    await run('install')
    server['/'] = html('index-bbbbbbbb.js')
    await visit('/')
    const cache = stores.get('cyw-shell-v5')
    expect(await (await cache.match('/index.html')).text()).toContain('index-aaaaaaaa.js')

    server['/assets/index-bbbbbbbb.js'] = js()
    await visit('/')
    expect(await (await cache.match('/index.html')).text()).toContain('index-bbbbbbbb.js')
    expect(cache.paths()).toContain('/assets/index-aaaaaaaa.js')

    server['/'] = html('index-cccccccc.js')
    server['/assets/index-cccccccc.js'] = js()
    await visit('/')
    expect(cache.paths()).toContain('/assets/index-bbbbbbbb.js')
    expect(cache.paths()).not.toContain('/assets/index-aaaaaaaa.js')
  })
})
