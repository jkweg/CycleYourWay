const DB_NAME = 'cycle-your-way'
// Unsent rides stay on the device at most this long after their last change.
export const RIDE_DRAFT_RETENTION_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
const DB_VERSION = 1
const STORE = 'ride-drafts'
// Kept outside the draft store: an ended ride leaves only its random id and the time, no track or location.
const ENDED_KEY = 'cyw:ride-ended:'
// Track points come every few seconds while riding; a longer gap can be a break.
const MAX_RIDING_GAP_MS = 30_000

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable'))
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'sessionId' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Could not open ride storage'))
  })
}

async function transact(mode, operation) {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = operation(transaction.objectStore(STORE))
      let result
      request.onsuccess = () => {
        result = request.result
      }
      request.onerror = () => reject(request.error || new Error('Ride storage operation failed'))
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(transaction.error || new Error('Ride storage transaction aborted'))
    })
  } finally {
    db.close()
  }
}

export function createRideSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Tells a ride that was discarded or sent from one whose draft the browser lost. */
export function hasRideEnded(sessionId) {
  try {
    return window.localStorage.getItem(ENDED_KEY + sessionId) !== null
  } catch {
    return false
  }
}

export function markRideEnded(sessionId, now = Date.now()) {
  try {
    window.localStorage.setItem(ENDED_KEY + sessionId, String(now))
    return true
  } catch {
    // Storage blocked or full: deleteRideDraft leaves the mark in the draft store.
    return false
  }
}

export function forgetOldEndedRides(now = Date.now()) {
  try {
    const { localStorage } = window
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(ENDED_KEY)) continue
      if (!(now - Number(localStorage.getItem(key)) <= RIDE_DRAFT_RETENTION_DAYS * DAY_MS)) localStorage.removeItem(key)
    }
  } catch {
    // Nothing to clean when storage is blocked.
  }
}

const trackLength = draft => draft?.runtime?.track?.length || 0

/**
 * Two tabs can hold the same ride, so a save must not undo what the other tab stored.
 * Returns the copy to keep: `next`, the stored one, or null when the ride was discarded.
 * `isNew`: a missing copy was never stored or the browser lost it, so `next` is stored (again).
 */
export function pickRideDraft(stored, next, { isNew = false, isPaused = false } = {}) {
  if (!stored) return isNew ? next : null
  if (stored.status === 'ended') return null
  if (stored.status !== 'active' && next.status === 'active') return stored
  if (trackLength(next) < trackLength(stored)) return stored
  // A paused tab only refreshes its own last save.
  if (isPaused && stored.updatedAt !== next.updatedAt) return stored
  return next
}

/**
 * Resolves with the copy kept in the store (see pickRideDraft). A paused save keeps
 * `draft.updatedAt`, so an old paused ride does not pass for the latest one.
 */
export async function saveRideDraft(draft, { isPaused = false } = {}) {
  if (!draft?.sessionId) throw new Error('Ride draft requires a sessionId')
  const updatedAt = (isPaused && draft.updatedAt) || new Date().toISOString()
  const record = { ...draft, version: 1, updatedAt }
  let kept
  await transact('readwrite', store => {
    const request = store.get(draft.sessionId)
    request.addEventListener('success', () => {
      kept = pickRideDraft(request.result, record, { isNew: !hasRideEnded(draft.sessionId), isPaused })
      if (kept === record) store.put(record)
    })
    return request
  })
  return kept
}

export function getRideDraft(sessionId) {
  return transact('readonly', store => store.get(sessionId))
}

export async function deleteRideDraft(sessionId) {
  if (!sessionId) return
  // First the mark, so that no other tab can save the ride again in between.
  const isMarked = markRideEnded(sessionId)
  await transact('readwrite', store => (
    isMarked
      ? store.delete(sessionId)
      : store.put({ sessionId, status: 'ended', updatedAt: new Date().toISOString() })
  ))
}

export async function markRideDraftSynced(sessionId) {
  if (!sessionId) return
  const existing = await getRideDraft(sessionId)
  if (!existing) return
  await saveRideDraft({ ...existing, status: 'synced' })
}

const allRecords = async () => (await transact('readonly', store => store.getAll())) || []

export async function listRideDrafts() {
  const drafts = (await allRecords()).filter(record => record.status !== 'ended')
  return drafts.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

/**
 * When the ride was last saved: the time from then until resuming is a break, not riding.
 * Drafts from before `savedAt` have only `updatedAt`, which a paused tab left unchanged while it
 * kept adding to `pausedMs`. Riding time proven by the track keeps that break from counting twice.
 */
export function rideDraftSavedAt(draft, now = Date.now()) {
  const { savedAt, startedAt = 0, pausedMs = 0, track = [] } = draft?.runtime || {}
  if (savedAt) return Math.min(savedAt, now)
  let ridingMs = 0
  for (let i = 1; i < track.length; i += 1) {
    const gap = track[i].t - track[i - 1].t
    if (gap <= MAX_RIDING_GAP_MS) ridingMs += gap
  }
  const known = Math.max(Date.parse(draft?.updatedAt) || 0, startedAt + pausedMs + ridingMs)
  return Math.min(known || now, now)
}

export function rideDraftExpiresAt(draft) {
  const updatedAt = Date.parse(draft?.updatedAt)
  return Number.isFinite(updatedAt) ? updatedAt + RIDE_DRAFT_RETENTION_DAYS * DAY_MS : null
}

// Synced leftovers and drafts without a readable timestamp are expired as well.
export function isRideDraftExpired(draft, now = Date.now()) {
  if (draft?.status === 'synced') return true
  const expiresAt = rideDraftExpiresAt(draft)
  return expiresAt == null || now > expiresAt
}

export async function purgeExpiredRideDrafts(now = Date.now()) {
  forgetOldEndedRides(now)
  const expired = (await allRecords()).filter(record => isRideDraftExpired(record, now))
  for (const { sessionId, status } of expired) {
    if (status === 'ended') await transact('readwrite', store => store.delete(sessionId))
    else await deleteRideDraft(sessionId)
  }
  return expired.length
}

export function canRestoreRideDraft(draft, userId) {
  if (!draft?.sessionId || !draft?.route?.feature) return false
  if (!['active', 'completed'].includes(draft.status)) return false
  return !draft.ownerId || draft.ownerId === userId
}
