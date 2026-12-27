import { supabase } from '../supabaseClient'
import { polishSaveError } from './plannerHelpers'
import {
  isNetworkError,
  NETWORK_ERROR_MESSAGE,
  SAVE_UNCONFIRMED_MESSAGE,
  SESSION_MESSAGE,
  TIMEOUT_MESSAGE,
} from './userMessages'
import { withTimeout, WRITE_TIMEOUT_MS } from './withTimeout'

/** The signed-in user. A lost connection is not reported as an expired session. */
export async function getSignedInUser() {
  const { data, error } = await withTimeout(supabase.auth.getUser())
  if (data?.user) return data.user
  if (isNetworkError(error)) throw new Error(NETWORK_ERROR_MESSAGE)
  // Auth uses this name for failures worth repeating: no connection and 5xx answers.
  if (error?.name === 'AuthRetryableFetchError' || error?.status >= 500) throw new Error(TIMEOUT_MESSAGE)
  throw new Error(SESSION_MESSAGE)
}

let lastStamp = 0

/**
 * Marks when this version of a route was sent, always later than the version it replaces.
 * The table has no such column, so the mark travels inside the route.
 */
function stamp(payload, replacedStamp) {
  lastStamp = Math.max(Date.now(), lastStamp + 1, (Number(replacedStamp) || 0) + 1)
  return { ...payload, geojson: { ...payload.geojson, saved_at: lastStamp } }
}

async function write(request) {
  const controller = new AbortController()
  const { data, error, status } = await withTimeout(
    request.abortSignal(controller.signal),
    WRITE_TIMEOUT_MS,
    SAVE_UNCONFIRMED_MESSAGE,
  ).catch((timeoutError) => {
    controller.abort()
    throw timeoutError
  })
  if (!error) return { data }
  // The request may have reached the database even though its answer did not come back.
  if (isNetworkError(error) || status >= 500) throw new Error(SAVE_UNCONFIRMED_MESSAGE)
  return { error }
}

// Only an older version gives way, so a save the server gets to after our time limit cannot
// undo a newer one. Two requests instead of one `or`: PostgREST 12 rejects `or` on an update.
async function replaceOlder(id, userId, stamped) {
  const replace = () => supabase.from('saved_routes').update(stamped).eq('id', id).eq('user_id', userId)
  for (const request of [
    replace().lt('geojson->saved_at', stamped.geojson.saved_at),
    // Routes saved before the mark existed.
    replace().is('geojson->saved_at', null),
  ]) {
    const { data, error } = await write(request.select('id, name'))
    if (error) throw new Error(polishSaveError(error.message))
    if (data?.length) return data[0]
  }
  throw new Error(
    'Tej trasy nie ma już na koncie albo zmieniła się w innym miejscu. ' +
      'Otwórz ją ponownie z „Zapisanych” albo zapisz jako nową.',
  )
}

/** `replacedStamp` is the `saved_at` of the version on the screen. */
export function updateSavedRoute(id, userId, payload, replacedStamp) {
  return replaceOlder(id, userId, stamp(payload, replacedStamp))
}

/**
 * Adds a route under an id chosen here. Repeating the call with the same id after a lost
 * answer finds the row that was already saved and updates it, so no copy appears.
 */
export async function insertSavedRoute(id, userId, payload) {
  const stamped = stamp(payload)
  const { data, error } = await write(
    supabase
      .from('saved_routes')
      .insert({ id, user_id: userId, ...stamped })
      .select('id, name'),
  )
  if (error?.code === '23505') return replaceOlder(id, userId, stamped)
  if (error) throw new Error(polishSaveError(error.message))
  if (!data?.length) throw new Error(SAVE_UNCONFIRMED_MESSAGE)
  return data[0]
}
