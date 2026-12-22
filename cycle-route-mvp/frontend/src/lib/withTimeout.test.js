import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TIMEOUT_MESSAGE } from './userMessages'
import { READ_TIMEOUT_MS, withTimeout } from './withTimeout'

describe('withTimeout', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('ends a request that never answers', async () => {
    const result = expect(withTimeout(new Promise(() => {}))).rejects.toThrow(TIMEOUT_MESSAGE)
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS)
    await result
  })

  it('passes results and errors through and leaves no timer behind', async () => {
    await expect(withTimeout(Promise.resolve('ok'))).resolves.toBe('ok')
    await expect(withTimeout(Promise.reject(new Error('x')))).rejects.toThrow('x')
    expect(vi.getTimerCount()).toBe(0)
  })
})
