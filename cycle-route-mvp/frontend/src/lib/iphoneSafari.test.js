import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { headingFromOrientation, requestCompassPermission } from './compass'
import { keepAwake } from './keepAwake'
import { cancelSpeech, confirmSpeech, speakText } from './tts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('headingFromOrientation', () => {
  it('reads the absolute Android compass as before', () => {
    expect(headingFromOrientation({ type: 'deviceorientationabsolute', alpha: 90, absolute: true })).toBe(270)
    expect(headingFromOrientation({ type: 'deviceorientation', alpha: 90, absolute: true }, 90)).toBe(0)
    expect(headingFromOrientation({ type: 'deviceorientation', alpha: 90, absolute: false })).toBeNull()
  })

  it('takes the iPhone heading as it is, already clockwise from north', () => {
    const event = { type: 'deviceorientation', alpha: 12, absolute: false }
    expect(headingFromOrientation({ ...event, webkitCompassHeading: 90 })).toBe(90)
    expect(headingFromOrientation({ ...event, webkitCompassHeading: 0 })).toBe(0)
    expect(headingFromOrientation({ ...event, webkitCompassHeading: 300 }, 90)).toBe(30)
  })

  it('ignores an invalid iPhone heading and missing data', () => {
    expect(headingFromOrientation({ type: 'deviceorientation', alpha: 12, webkitCompassHeading: -1 })).toBeNull()
    expect(headingFromOrientation({ type: 'deviceorientationabsolute', alpha: null, absolute: true })).toBeNull()
  })
})

describe('requestCompassPermission', () => {
  const answer = (requestPermission) => {
    vi.stubGlobal('DeviceOrientationEvent', { requestPermission })
    return requestCompassPermission()
  }

  it('needs no question outside Safari on iPhone', async () => {
    vi.stubGlobal('DeviceOrientationEvent', undefined)
    expect(await requestCompassPermission()).toBe('granted')
    vi.stubGlobal('DeviceOrientationEvent', class {})
    expect(await requestCompassPermission()).toBe('granted')
  })

  it('reports consent, refusal, a missing tap and a failure', async () => {
    expect(await answer(async () => 'granted')).toBe('granted')
    expect(await answer(async () => 'denied')).toBe('denied')
    expect(await answer(async () => {
      throw new DOMException('Needs a user gesture', 'NotAllowedError')
    })).toBe('needs-tap')
    expect(await answer(() => {
      throw new Error('broken')
    })).toBe('denied')
  })

  it('asks synchronously and only once while the question is open', async () => {
    let reply
    const requestPermission = vi.fn(() => new Promise((resolve) => {
      reply = resolve
    }))
    const first = answer(requestPermission)
    const second = requestCompassPermission()
    expect(requestPermission).toHaveBeenCalledTimes(1)
    reply('granted')
    expect(await Promise.all([first, second])).toEqual(['granted', 'granted'])
  })
})

describe('speech', () => {
  const speechSynthesis = { speak: vi.fn(), cancel: vi.fn() }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    vi.stubGlobal('window', { speechSynthesis })
    vi.stubGlobal('SpeechSynthesisUtterance', class {
      constructor(text) {
        this.text = text
      }
    })
    cancelSpeech()
    speechSynthesis.cancel.mockClear()
  })

  it('speaks within the tap and lets the confirmation finish', () => {
    confirmSpeech('Włączone')
    expect(speechSynthesis.speak).toHaveBeenCalledTimes(1)
    speechSynthesis.cancel.mockClear()
    speakText('Skręć w lewo')
    expect(speechSynthesis.speak).toHaveBeenCalledTimes(2)
    expect(speechSynthesis.cancel).not.toHaveBeenCalled()
  })

  it('later directions replace the previous ones', () => {
    confirmSpeech('Włączone')
    vi.advanceTimersByTime(4000)
    speechSynthesis.cancel.mockClear()
    speakText('Skręć w lewo')
    expect(speechSynthesis.cancel).toHaveBeenCalledTimes(1)
  })
})

describe('keepAwake in the browser', () => {
  let page
  let locks
  const request = vi.fn()
  const fire = async (type) => {
    page.dispatchEvent(new Event(type))
    await new Promise((resolve) => setTimeout(resolve))
  }

  beforeEach(() => {
    page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    locks = []
    request.mockReset().mockImplementation(async () => {
      const lock = { released: false, release: async () => { lock.released = true } }
      locks.push(lock)
      return lock
    })
    vi.stubGlobal('document', page)
    vi.stubGlobal('navigator', { wakeLock: { request } })
  })

  it('takes the lock again after the page was hidden', async () => {
    const release = await keepAwake()
    locks[0].released = true
    page.visibilityState = 'hidden'
    await fire('visibilitychange')
    expect(request).toHaveBeenCalledTimes(1)
    page.visibilityState = 'visible'
    await fire('visibilitychange')
    expect(request).toHaveBeenCalledTimes(2)
    await release()
    expect(locks[1].released).toBe(true)
  })

  it('tries again on a tap when the browser refused, and holds one lock at a time', async () => {
    request.mockRejectedValueOnce(new DOMException('No tap', 'NotAllowedError'))
    const release = await keepAwake()
    expect(locks).toHaveLength(0)
    await fire('click')
    await fire('click')
    expect(locks).toHaveLength(1)
    await release()
    await fire('click')
    expect(request).toHaveBeenCalledTimes(2)
  })
})
