import { TIMEOUT_MESSAGE } from './userMessages'

// Supabase retries reads for about 7 s when the network drops; stay above that.
export const READ_TIMEOUT_MS = 15_000
export const WRITE_TIMEOUT_MS = 20_000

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
