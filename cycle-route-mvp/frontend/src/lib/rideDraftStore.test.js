import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RIDE_DRAFT_RETENTION_DAYS,
  canRestoreRideDraft,
  createRideSessionId,
  forgetOldEndedRides,
  hasRideEnded,
  isRideDraftExpired,
  markRideEnded,
  pickRideDraft,
  rideDraftExpiresAt,
  rideDraftSavedAt,
} from './rideDraftStore'

describe('ride draft identity boundaries', () => {
  it('creates distinct identifiers suitable for idempotent writes', () => {
    const first = createRideSessionId()
    const second = createRideSessionId()
    expect(first).toBeTruthy()
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(second).not.toBe(first)
  })

  it('restores guest drafts for the current device and owned drafts only for their owner', () => {
    const base = { sessionId: 'one', status: 'active', route: { feature: { type: 'Feature' } } }
    expect(canRestoreRideDraft(base, null)).toBe(true)
    expect(canRestoreRideDraft({ ...base, ownerId: 'user-a' }, 'user-a')).toBe(true)
    expect(canRestoreRideDraft({ ...base, ownerId: 'user-a' }, 'user-b')).toBe(false)
    expect(canRestoreRideDraft({ sessionId: 'broken' }, 'user-a')).toBe(false)
    expect(canRestoreRideDraft({ ...base, status: 'synced' }, 'user-a')).toBe(false)
  })
})

describe('ride draft retention', () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.parse('2026-10-07T12:00:00Z')
  const draft = (ageDays, status = 'completed') => ({
    sessionId: 'x',
    status,
    updatedAt: new Date(now - ageDays * day).toISOString(),
  })

  it('keeps unsent rides for the retention period after their last change', () => {
    expect(RIDE_DRAFT_RETENTION_DAYS).toBe(30)
    expect(isRideDraftExpired(draft(29), now)).toBe(false)
    expect(isRideDraftExpired(draft(30), now)).toBe(false)
    expect(isRideDraftExpired(draft(30.01), now)).toBe(true)
    expect(isRideDraftExpired(draft(1, 'active'), now)).toBe(false)
    expect(rideDraftExpiresAt(draft(0))).toBe(now + 30 * day)
  })

  it('expires synced leftovers and unreadable records immediately', () => {
    expect(isRideDraftExpired(draft(0, 'synced'), now)).toBe(true)
    expect(isRideDraftExpired({ sessionId: 'x', status: 'active' }, now)).toBe(true)
    expect(isRideDraftExpired({ ...draft(0), updatedAt: 'garbage' }, now)).toBe(true)
  })
})

describe('marks of ended rides', () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.parse('2026-10-07T12:00:00Z')
  afterEach(() => vi.unstubAllGlobals())

  function stubStorage(items = {}) {
    const hidden = (value) => ({ value, enumerable: false })
    const localStorage = Object.defineProperties({ ...items }, {
      getItem: hidden((key) => localStorage[key] ?? null),
      setItem: hidden((key, value) => { localStorage[key] = value }),
      removeItem: hidden((key) => { delete localStorage[key] }),
    })
    vi.stubGlobal('window', { localStorage })
    return localStorage
  }

  it('remembers only the ride id and the time', () => {
    const storage = stubStorage()
    expect(hasRideEnded('one')).toBe(false)
    markRideEnded('one', now)
    expect(hasRideEnded('one')).toBe(true)
    expect(hasRideEnded('two')).toBe(false)
    expect({ ...storage }).toEqual({ 'cyw:ride-ended:one': String(now) })
  })

  it('forgets marks after the retention period and leaves other data alone', () => {
    const storage = stubStorage({ loopDistanceKm: '20', 'cyw:ride-ended:broken': 'x' })
    markRideEnded('old', now - 30.01 * day)
    markRideEnded('recent', now - 29 * day)
    forgetOldEndedRides(now)
    expect(Object.keys(storage)).toEqual(['loopDistanceKm', 'cyw:ride-ended:recent'])
  })

  it('does not fail when storage is blocked', () => {
    vi.stubGlobal('window', { get localStorage() { throw new Error('blocked') } })
    expect(markRideEnded('one')).toBe(false)
    expect(() => forgetOldEndedRides()).not.toThrow()
    expect(hasRideEnded('one')).toBe(false)
  })
})

describe('one ride open in two tabs', () => {
  const draft = (points, status = 'active', updatedAt = 'stored') => ({
    sessionId: 'x',
    status,
    updatedAt,
    runtime: { track: Array.from({ length: points }, () => ({})) },
  })

  it('never replaces a longer track with a shorter one', () => {
    const stored = draft(3)
    expect(pickRideDraft(stored, draft(2))).toBe(stored)
    expect(pickRideDraft(stored, draft(2, 'completed'))).toBe(stored)
    const next = draft(4)
    expect(pickRideDraft(stored, next)).toBe(next)
  })

  it('lets a paused tab refresh only its own last save', () => {
    const stored = draft(3)
    const stale = draft(3, 'active', 'older')
    const own = draft(3)
    expect(pickRideDraft(stored, stale, { isPaused: true })).toBe(stored)
    expect(pickRideDraft(stored, own, { isPaused: true })).toBe(own)
  })

  it('does not bring back a finished or discarded ride', () => {
    const completed = draft(3, 'completed')
    expect(pickRideDraft(completed, draft(5))).toBe(completed)
    expect(pickRideDraft(undefined, draft(5))).toBe(null)
    const longer = draft(5, 'completed')
    expect(pickRideDraft(completed, longer)).toBe(longer)
  })

  it('does not save over the mark of an ended ride', () => {
    const ended = { sessionId: 'x', status: 'ended', updatedAt: 'stored' }
    expect(pickRideDraft(ended, draft(5), { isNew: true })).toBe(null)
    expect(pickRideDraft(ended, draft(5, 'completed'), { isNew: true })).toBe(null)
  })

  it('stores a new ride and accepts drafts saved without a track', () => {
    const next = draft(1)
    expect(pickRideDraft(undefined, next, { isNew: true })).toBe(next)
    expect(pickRideDraft({ sessionId: 'x', status: 'active' }, next)).toBe(next)
  })
})

describe('time of the last save', () => {
  const minute = 60_000
  const startedAt = Date.parse('2026-10-07T12:00:00Z')
  const at = (minutes) => startedAt + minutes * minute
  // An hour of riding with a point every 3 seconds.
  const track = Array.from({ length: 1201 }, (_, i) => ({ t: startedAt + i * 3000 }))
  const draft = (runtime, updatedAt = at(60)) => ({
    updatedAt: new Date(updatedAt).toISOString(),
    runtime: { startedAt, pausedMs: 0, track, ...runtime },
  })

  it('uses the stored time, but never one from the future', () => {
    expect(rideDraftSavedAt(draft({ savedAt: at(70) }), at(90))).toBe(at(70))
    expect(rideDraftSavedAt(draft({ savedAt: at(99) }), at(90))).toBe(at(90))
  })

  it('takes the last change of an older draft without it', () => {
    expect(rideDraftSavedAt(draft(), at(90))).toBe(at(60))
    expect(rideDraftSavedAt(draft({ track: [] }), at(90))).toBe(at(60))
  })

  it('does not count twice a break already added by a paused tab, which kept the old change time', () => {
    // Paused at 60, last saved at 70 with the 10 minutes in `pausedMs`.
    expect(rideDraftSavedAt(draft({ pausedMs: 10 * minute }), at(90))).toBe(at(70))
  })

  it('does not take a break between two points for riding', () => {
    const withBreak = [{ t: at(0) }, { t: at(0) + 3000 }, { t: at(20) }, { t: at(20) + 3000 }]
    expect(rideDraftSavedAt(draft({ track: withBreak, pausedMs: 19 * minute }, at(21)), at(90))).toBe(at(21))
  })

  it('falls back to now when nothing is known', () => {
    expect(rideDraftSavedAt({}, at(90))).toBe(at(90))
  })
})
