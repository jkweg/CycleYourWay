// Measures how fast the site feels on a mid-range phone, in headless Chrome with
// a fixed CPU slowdown and network, so numbers from different days compare.
//
//   node scripts/measure-web.mjs [origin]      (default: https://www.cycleyourway.pl)
//
// Read-only: it opens the home page twice and the planner once, nothing else.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const origin = (process.argv[2] || 'https://www.cycleyourway.pl').replace(/\/+$/, '')
const PORT = 9555
const SETTLE_MS = 13_000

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
const profile = mkdtempSync(join(tmpdir(), 'cyw-measure-'))
const chrome = spawn(chromePath, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  'about:blank',
])

async function connect() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      const page = targets.find((target) => target.type === 'page')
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
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
  await send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__measure = { lcp: 0, lcpElement: '', cls: 0, blocking: 0, visible: 0 }
      const watch = (type, onEntry) =>
        new PerformanceObserver((list) => list.getEntries().forEach(onEntry)).observe({ type, buffered: true })
      watch('largest-contentful-paint', (e) => {
        __measure.lcp = e.startTime
        __measure.lcpElement = String(e.element?.className || e.element?.tagName || '').slice(0, 50)
      })
      watch('layout-shift', (e) => { if (!e.hadRecentInput) __measure.cls += e.value })
      watch('longtask', (e) => { __measure.blocking += Math.max(0, e.duration - 50) })
      addEventListener('cyw:intro-done', () => { __measure.visible = performance.now() })
    `,
  })

  const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`
  const rows = []
  for (const [label, path] of [
    ['first visit', '/'],
    ['repeat visit', '/'],
    ['planner', '/?mobile'],
  ]) {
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
      FCP: seconds(value.fcp),
      LCP: seconds(value.lcp),
      'after intro': seconds(value.visible),
      CLS: value.cls.toFixed(2),
      blocking: seconds(value.blocking),
      kB: Math.round(bytes / 1024),
      'LCP element': value.lcpElement,
    })
  }
  console.log(`${origin} · ${new Date().toISOString().slice(0, 10)} · 390x844, CPU 4x, 1.6 Mb/s, 150 ms`)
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
