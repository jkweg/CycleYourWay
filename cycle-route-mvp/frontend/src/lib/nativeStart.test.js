import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hide = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const isNativePlatform = vi.hoisted(() => vi.fn(() => true))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ hide }) }))
vi.mock('./platform', () => ({ isNativePlatform }))

const { hideNativeSplash } = await import('./nativeStart')

describe('hideNativeSplash', () => {
  let page

  beforeEach(() => {
    vi.useFakeTimers()
    page = Object.assign(new EventTarget(), {
      innerHeight: 846,
      screen: { height: 924 },
      setTimeout: (...args) => setTimeout(...args),
      clearTimeout: (id) => clearTimeout(id),
    })
    vi.stubGlobal('window', page)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.clearAllMocks()
    isNativePlatform.mockReturnValue(true)
  })

  it('waits until the page fills the screen', () => {
    hideNativeSplash()
    page.dispatchEvent(new Event('resize'))
    expect(hide).not.toHaveBeenCalled()
    page.innerHeight = 923
    page.dispatchEvent(new Event('resize'))
    vi.runAllTimers()
    expect(hide).toHaveBeenCalledTimes(1)
  })

  it('hides at once when the page already fills the screen', () => {
    page.innerHeight = 924
    hideNativeSplash()
    expect(hide).toHaveBeenCalledTimes(1)
  })

  it('does not keep the splash when the page never fills the screen', () => {
    hideNativeSplash()
    vi.advanceTimersByTime(600)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  it('does nothing after cancelling or in the browser', () => {
    hideNativeSplash()()
    isNativePlatform.mockReturnValue(false)
    hideNativeSplash()
    vi.runAllTimers()
    expect(hide).not.toHaveBeenCalled()
  })
})
