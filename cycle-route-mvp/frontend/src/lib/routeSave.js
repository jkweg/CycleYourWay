import { supabase } from '../supabaseClient'
import { createRideSessionId } from './rideDraftStore'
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

/** Thrown when the row holds a version made elsewhere, or is gone. Nothing was written. */
export class RouteChangedError extends Error {
  constructor() {
    super(
      'Tej trasy nie ma już na koncie albo zmieniła się w innym miejscu. ' +
        'Otwórz ją ponownie z „Zapisanych” albo zapisz jako nową.',
    )
  }
}

// Row id → versions sent from here whose answer never came, so each may or may not be in the row.
const unconfirmed = new Map()

/**
 * Gives this attempt its own random version id. The table has no such column, so it travels
 * inside the route. Shared links show the whole route: the id must say nothing, not even the time.
 */
function newVersion(id, payload) {
  const saveId = createRideSessionId()
  const ours = unconfirmed.get(id) ?? []
  unconfirmed.set(id, [...ours, saveId])
  return { ours, saveId, row: { ...payload, geojson: { ...payload.geojson, save_id: saveId } } }
}

function confirmed(id, { saveId }, saved) {
  unconfirmed.delete(id)
  return { ...saved, saveId }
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

// Replaces only a version we know: the one on the screen or an earlier attempt from here. A save
// the server gets to after our time limit finds a newer version in its place and changes nothing.
async function replaceKnown(id, userId, version, opened) {
  const replace = () => supabase.from('saved_routes').update(version.row).eq('id', id).eq('user_id', userId)
  const known = [...opened, ...version.ours]
  const requests = []
  // Routes saved before the version id existed. A separate request: PostgREST 12 rejects `or` on an update.
  if (known.includes(null)) requests.push(replace().is('geojson->>save_id', null))
  const ids = known.filter(Boolean)
  if (ids.length) requests.push(replace().in('geojson->>save_id', ids))
  for (const request of requests) {
    const { data, error } = await write(request.select('id, name'))
    if (error) throw new Error(polishSaveError(error.message))
    if (data?.length) return confirmed(id, version, data[0])
  }
  throw new RouteChangedError()
}

/** `openedSaveId` is the `saveId` of the version on the screen, empty for a route saved without one. */
export function updateSavedRoute(id, userId, payload, openedSaveId) {
  return replaceKnown(id, userId, newVersion(id, payload), [openedSaveId ?? null])
}

/**
 * Adds a route under an id chosen here. Repeating the call with the same id after a lost
 * answer finds the row that was already saved and updates it, so no copy appears.
 */
export async function insertSavedRoute(id, userId, payload) {
  const version = newVersion(id, payload)
  const { data, error } = await write(
    supabase
      .from('saved_routes')
      .insert({ id, user_id: userId, ...version.row })
      .select('id, name'),
  )
  if (error?.code === '23505') return replaceKnown(id, userId, version, [])
  if (error) throw new Error(polishSaveError(error.message))
  if (!data?.length) throw new Error(SAVE_UNCONFIRMED_MESSAGE)
  return confirmed(id, version, data[0])
}
