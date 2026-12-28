import { TIMEOUT_MESSAGE } from './userMessages'

// Supabase retries reads for about 7 s when the network drops; stay above that.
export const READ_TIMEOUT_MS = 15_000
export const WRITE_TIMEOUT_MS = 20_000

// The route API falls asleep when idle and needs about 30 s to start. On top of that it may
// work on an address for about 35 s, on a route for 45 s and on a loop for 60 s.
export const ADDRESS_TIMEOUT_MS = 75_000
export const ROUTE_TIMEOUT_MS = 90_000
export const LOOP_TIMEOUT_MS = 105_000

/**
 * Stops the UI from waiting forever. The request itself is not cancelled, so a
 * write needs a `message` that admits the change may still have gone through.
 * @param {PromiseLike<any>} request
 * @param {number} [ms]
 * @param {string} [message]
 * @returns {Promise<any>}
 */
export function withTimeout(request, ms = READ_TIMEOUT_MS, message = TIMEOUT_MESSAGE) {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([request, limit]).finally(() => clearTimeout(timer))
}
