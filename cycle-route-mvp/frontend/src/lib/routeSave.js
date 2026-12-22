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

async function write(request) {
  const { data, error, status } = await withTimeout(request, WRITE_TIMEOUT_MS, SAVE_UNCONFIRMED_MESSAGE)
  if (!error) return { data }
  // The request may have reached the database even though its answer did not come back.
  if (isNetworkError(error) || status >= 500) throw new Error(SAVE_UNCONFIRMED_MESSAGE)
  return { error }
}

export async function updateSavedRoute(id, userId, payload) {
  const { data, error } = await write(
    supabase
      .from('saved_routes')
      .update(payload)
      .eq('id', id)
      .eq('user_id', userId)
      .select('id, name')
      .maybeSingle(),
  )
  if (error) throw new Error(polishSaveError(error.message))
  if (!data?.id) throw new Error('Nie znaleziono tej trasy na koncie. Zapisz ją jako nową.')
  return data
}

/**
 * Adds a route under an id chosen here. Repeating the call with the same id after a lost
 * answer finds the row that was already saved and updates it, so no copy appears.
 */
export async function insertSavedRoute(id, userId, payload) {
  const { data, error } = await write(
    supabase
      .from('saved_routes')
      .insert({ id, user_id: userId, ...payload })
      .select('id, name')
      .maybeSingle(),
  )
  if (error?.code === '23505') return updateSavedRoute(id, userId, payload)
  if (error) throw new Error(polishSaveError(error.message))
  if (!data?.id) throw new Error(SAVE_UNCONFIRMED_MESSAGE)
  return data
}
