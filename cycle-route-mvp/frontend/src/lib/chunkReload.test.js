import { afterEach, describe, expect, it, vi } from 'vitest'
import { isChunkLoadError, reloadForNewVersion } from './chunkReload'

describe('stale chunk reload', () => {
  it('recognizes stale-deploy chunk failures across browsers', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/RideView-abc.js'))).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/mapTiles-abc.css'))).toBe(true)
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'lat')"))).toBe(false)
  })

  describe('reload guard', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    })

    it('reloads once per minute, so a broken deploy cannot loop', () => {
      const store = new Map()
      const reload = vi.fn()
      vi.stubGlobal('sessionStorage', {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
      })
      vi.stubGlobal('window', { location: { reload } })
      vi.useFakeTimers()

      expect(reloadForNewVersion()).toBe(true)
      expect(reloadForNewVersion()).toBe(false)
      vi.advanceTimersByTime(59_000)
      expect(reloadForNewVersion()).toBe(false)
      expect(reload).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(2_000)
      expect(reloadForNewVersion()).toBe(true)
      expect(reload).toHaveBeenCalledTimes(2)
    })
  })
})
