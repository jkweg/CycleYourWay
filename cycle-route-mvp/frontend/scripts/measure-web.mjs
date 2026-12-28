// Measures how fast the site feels on a slow computer and a mid-range phone, in headless
// Chrome with a fixed CPU slowdown and network, so numbers from different days compare.
//
//   node scripts/measure-web.mjs [origin]      (default: https://www.cycleyourway.pl)
//
// Read-only: it opens the home page four times and the planner once, nothing else.
// About a minute. Run nothing else meanwhile: "busy" is the load of this computer just
// before each page, and above some 50% the times are too long to compare.
//
// "title" and "full view" say when the title and the last of the large pictures of the
// opening view were painted. Compare these, not LCP: Chrome paints the meadow on every
// visit but reports it as LCP only on some, so LCP jumps between the title and the meadow.
// Both lie under the intro on a first visit; "after intro" is when a person sees them.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'

const origin = (process.argv[2] || 'https://www.cycleyourway.pl').replace(/\/+$/, '')
const SETTLE_MS = 10_500

const chromePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) {
  console.error('Chrome not found. Set CHROME_PATH.')
  process.exit(1)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Load of the whole computer, in percent. */
async function busyPercent() {
  const read = () =>
    cpus().reduce(
      ([idle, all], { times }) => [idle + times.idle, all + Object.values(times).reduce((a, b) => a + b)],
      [0, 0],
    )
  const [idleBefore, allBefore] = read()
  await sleep(1000)
  const [idle, all] = read()
  return Math.round(100 * (1 - (idle - idleBefore) / (all - allBefore)))
}

const profile = mkdtempSync(join(tmpdir(), 'cyw-measure-'))
const chrome = spawn(chromePath, [
  '--headless=new',
  // Any free port, so that two people measuring at once do not steer each other's browser.
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--no-first-run',
  'about:blank',
])

async function connect() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const page = targets.find((target) => target.type === 'page' && target.url === 'about:blank')
      if (page) return new WebSocket(page.webSocketDebuggerUrl)
    } catch {
      // Chrome is still starting.
    }
    await sleep(250)
  }
  throw new Error('Chrome did not start.')
}

let exitCode = 0
try {
  const socket = await connect()
  let messageId = 0
  let bytes = 0
  const pending = new Map()
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id) {
      pending.get(message.id)?.(message)
      pending.delete(message.id)
    } else if (message.method === 'Network.loadingFinished') {
      bytes += message.params.encodedDataLength
    }
  }
  await new Promise((resolve) => {
    socket.onopen = resolve
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      messageId += 1
      pending.set(messageId, resolve)
      socket.send(JSON.stringify({ id: messageId, method, params }))
    })

  await send('Network.enable')
  await send('Page.enable')
  await send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__measure = { lcp: 0, lcpElement: '', cls: 0, blocking: 0, visible: 0, title: 0, pictures: 0 }
      const watch = (type, onEntry) =>
        new PerformanceObserver((list) => list.getEntries().forEach(onEntry)).observe({ type, buffered: true })
      watch('largest-contentful-paint', (e) => {
        __measure.lcp = e.startTime
        __measure.lcpElement = String(
          e.url.split('/').pop() || e.element?.id || e.element?.className || e.element?.tagName || '').slice(0, 30)
      })
      watch('layout-shift', (e) => { if (!e.hadRecentInput) __measure.cls += e.value })
      watch('longtask', (e) => { __measure.blocking += Math.max(0, e.duration - 50) })
      addEventListener('cyw:intro-done', () => { __measure.visible = performance.now() })
      // The mark has to be there before the first paint; an observer runs in time.
      const marks = { title: '#hero-title span, #hero-lead p', pictures: '#hero-world img, #hero-grass img' }
      new MutationObserver(() => {
        for (const [name, selector] of Object.entries(marks))
          for (const element of document.querySelectorAll(selector))
            if (!element.hasAttribute('elementtiming')) element.setAttribute('elementtiming', name)
      }).observe(document, { childList: true, subtree: true })
      watch('element', (e) => { __measure[e.identifier] = Math.max(__measure[e.identifier], e.renderTime) })
    `,
  })

  const seconds = (ms) => (ms ? `${(ms / 1000).toFixed(2)} s` : '-')
  const rows = []
  const phone = { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }
  const screen = (width, height) => ({ width, height, deviceScaleFactor: 1, mobile: false })
  for (const [label, path, size] of [
    ['first visit', '/', screen(1900, 815)],
    ['first visit', '/', screen(1440, 900)],
    ['first visit', '/', phone],
    ['repeat visit', '/', phone],
    ['planner', '/?mobile', phone],
  ]) {
    if (label === 'first visit') {
      await send('Page.navigate', { url: 'about:blank' })
      await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' })
      await send('Network.clearBrowserCache')
    }
    await send('Emulation.setDeviceMetricsOverride', size)
    const busy = await busyPercent()
    bytes = 0
    const navigation = await send('Page.navigate', { url: origin + path })
    if (navigation.result?.errorText) throw new Error(`${origin + path}: ${navigation.result.errorText}`)
    await sleep(SETTLE_MS)
    const response = await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `({ ...__measure, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0 })`,
    })
    const value = response.result.result.value
    rows.push({
      page: label,
      size: `${size.width}x${size.height}`,
      FCP: seconds(value.fcp),
      title: seconds(value.title),
      'full view': seconds(value.pictures && Math.max(value.title, value.pictures)),
      LCP: seconds(value.lcp),
      'after intro': seconds(value.visible),
      CLS: value.cls.toFixed(2),
      blocking: seconds(value.blocking),
      kB: Math.round(bytes / 1024),
      busy: `${busy}%`,
      'LCP element': value.lcpElement,
    })
  }
  console.log(`${origin} · ${new Date().toISOString().slice(0, 10)} · CPU 4x, 1.6 Mb/s, 150 ms`)
  console.table(rows)
  socket.close()
} catch (error) {
  console.error(error.message)
  exitCode = 1
} finally {
  chrome.kill()
  await sleep(800)
  try {
    rmSync(profile, { recursive: true, force: true })
  } catch {
    // Chrome may still hold the temporary profile; the system cleans it up.
  }
}
process.exit(exitCode)
