import { useCallback, useEffect, useState } from 'react'
import {
  IconArrowLeft,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDeviceMobile,
  IconDots,
  IconLink,
  IconLinkOff,
  IconMap,
  IconPencil,
  IconPlayerPlayFilled,
  IconRefresh,
  IconSearch,
  IconTag,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { getAppOrigin } from './lib/appOrigin'
import { routeHasTurnByTurnInstructions } from './lib/navigation'
import { mapSavedRouteRow, supabase } from './supabaseClient'
import { useAuth } from './useAuth'
import { buildShareUrl } from './lib/shareLinks'
import { ROUTE_NAME_MAX, TAG_MAX, TAGS_MAX, clampText, normalizeTags } from './lib/dataLimits'
import { SLOW_MESSAGE, UNCONFIRMED_MESSAGE, toUserMessage } from './lib/userMessages'
import { useWaitedFor } from './lib/useWaitedFor'
import { WRITE_TIMEOUT_MS, withTimeout } from './lib/withTimeout'
import { Notice, Spinner } from './components/ui/controls'
import { Stamp } from './components/ui/ornaments'
import { STICKERS, stampsFor, viewsFor } from './lib/ornaments'

const LOAD_ERROR = 'Nie udało się pobrać tras. Spróbuj ponownie za chwilę.'
const saveChange = (request) => withTimeout(request, WRITE_TIMEOUT_MS, UNCONFIRMED_MESSAGE)

const formatDate = (value) => {
  if (!value) return ''
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatDay = (value) =>
  new Date(typeof value === 'number' ? value * 1000 : value).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' })

function countLabel(count) {
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14)
  return `${count} ${count === 1 ? 'trasa' : few ? 'trasy' : 'tras'}`
}

const SELECT_FIELDS =
  'id, name, mode, distance_km, duration_seconds, share_enabled, share_token, is_favorite, tags, created_at, user_id'
const SELECT_FIELDS_LEGACY = 'id, name, mode, distance_km, duration_seconds, created_at, user_id'
const DETAIL_FIELDS = `${SELECT_FIELDS}, geojson`
const DETAIL_FIELDS_LEGACY = `${SELECT_FIELDS_LEGACY}, geojson`
const PAGE_SIZE = 20

function isMissingColumnError(message) {
  const text = String(message || '').toLowerCase()
  return (
    text.includes('share_enabled') ||
    text.includes('share_token') ||
    text.includes('column') ||
    text.includes('schema cache')
  )
}

// Route outline for the 64×64 list thumbnail (downsampled, kept to scale).
function routeThumbnail(feature) {
  const coords = feature?.geometry?.coordinates
  if (!Array.isArray(coords) || coords.length < 2) return null
  const step = Math.max(1, Math.floor(coords.length / 60))
  const points = coords.filter((_, index) => index % step === 0 || index === coords.length - 1)
  const lngs = points.map((point) => point[0])
  const lats = points.map((point) => point[1])
  const minX = Math.min(...lngs)
  const maxX = Math.max(...lngs)
  const minY = Math.min(...lats)
  const maxY = Math.max(...lats)
  const span = Math.max(maxX - minX, maxY - minY) || 1
  const pad = 10
  const size = 64 - pad * 2
  const offsetX = pad + (size - ((maxX - minX) / span) * size) / 2
  const offsetY = pad + (size - ((maxY - minY) / span) * size) / 2
  const project = ([lng, lat]) => [offsetX + ((lng - minX) / span) * size, offsetY + ((maxY - lat) / span) * size]
  const projected = points.map(project)
  return {
    d: projected.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' '),
    start: projected[0],
  }
}

function MenuButton({ icon: Icon, danger = false, children, ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`press flex h-11 items-center gap-2 rounded-full px-3 text-[13px] font-semibold disabled:opacity-50 ${
        danger ? 'text-[#9a2212] hover:bg-[#fbe0d8]' : 'text-ink hover:bg-ink/5'
      }`}
    >
      <Icon size={16} stroke={2.2} />
      {children}
    </button>
  )
}

function SavedRoutes({
  onLoadRoute,
  onRideRoute,
  onOpenOnPhone,
  refreshKey = 0,
  activeRouteId = null,
  isPreparingRide = false,
  detailMode = false,
  onBackToList,
  onRouteRemoved,
}) {
  const { isAuthenticated, user } = useAuth()
  const [routes, setRoutes] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [tagEditingId, setTagEditingId] = useState(null)
  const [tagValue, setTagValue] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [filterMode, setFilterMode] = useState('all')
  const [sortMode, setSortMode] = useState('newest')
  const [shareInfo, setShareInfo] = useState('')
  const [menuOpenId, setMenuOpenId] = useState(null)
  const [page, setPage] = useState(0)
  const [totalRoutes, setTotalRoutes] = useState(0)
  const [routeActionId, setRouteActionId] = useState(null)
  // Errors of a single route show on its card, where the user is looking.
  const [routeError, setRouteError] = useState(null)
  const [changingId, setChangingId] = useState(null)
  const isSlow = useWaitedFor(isLoading, 5000)

  const applyRoutes = useCallback((data, count) => {
    setRoutes((data ?? []).map(mapSavedRouteRow))
    setTotalRoutes(Number.isFinite(count) ? count : (data ?? []).length)
  }, [])

  const buildOwnRoutesQuery = useCallback(
    (selectFields = SELECT_FIELDS, legacy = false) => {
      let query = supabase.from('saved_routes').select(selectFields, { count: 'exact' })

      // Defense in depth: own-route filter in addition to owner-only RLS.
      if (user?.id) {
        query = query.eq('user_id', user.id)
      }

      if (detailMode && activeRouteId) {
        return query.eq('id', activeRouteId).limit(1)
      }

      const queryText = searchTerm.trim().slice(0, 80)
      if (queryText) query = query.ilike('name', `%${queryText}%`)
      if (!legacy) {
        if (filterMode === 'favorite') query = query.eq('is_favorite', true)
        if (filterMode === 'public') query = query.eq('share_enabled', true)
      }
      if (filterMode === 'loop') query = query.eq('mode', 'Loop')
      if (filterMode === 'atob') query = query.eq('mode', 'AtoB')

      if (sortMode === 'distance') {
        query = query.order('distance_km', { ascending: false, nullsFirst: false })
      } else if (sortMode === 'favorite' && !legacy) {
        query = query.order('is_favorite', { ascending: false }).order('created_at', { ascending: false })
      } else {
        query = query.order('created_at', { ascending: false })
      }
      // Unique tie-breaker: equal sort keys (same distance, same created_at)
      // must not make range pages overlap or skip rows.
      query = query.order('id', { ascending: true })

      return query.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)
    },
    [user, detailMode, activeRouteId, searchTerm, filterMode, sortMode, page]
  )

  const fetchOwnRoutes = useCallback(async () => {
    const primary = await buildOwnRoutesQuery(detailMode ? DETAIL_FIELDS : SELECT_FIELDS)
    if (!primary.error) return primary

    // Read-only compatibility before the sharing migration; sharing stays disabled.
    if (isMissingColumnError(primary.error.message)) {
      return buildOwnRoutesQuery(detailMode ? DETAIL_FIELDS_LEGACY : SELECT_FIELDS_LEGACY, true)
    }
    return primary
  }, [buildOwnRoutesQuery, detailMode])

  const loadRoutes = useCallback(async () => {
    setIsLoading(true)
    setError('')
    try {
      const { data, error: fetchError, count } = await withTimeout(fetchOwnRoutes())

      if (fetchError) throw new Error(fetchError.message)
      const lastPage = Math.max(0, Math.ceil((count || 0) / PAGE_SIZE) - 1)
      if (!detailMode && page > lastPage && !data?.length) {
        setPage(lastPage)
        return
      }
      applyRoutes(data, count)
    } catch (loadError) {
      setError(toUserMessage(loadError, LOAD_ERROR))
    } finally {
      setIsLoading(false)
    }
  }, [applyRoutes, fetchOwnRoutes, detailMode, page])

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return undefined

    let cancelled = false

    const run = async () => {
      setIsLoading(true)
      setError('')
      try {
        const { data, error: fetchError, count } = await withTimeout(fetchOwnRoutes())

        if (fetchError) throw new Error(fetchError.message)
        if (!cancelled) {
          const lastPage = Math.max(0, Math.ceil((count || 0) / PAGE_SIZE) - 1)
          if (!detailMode && page > lastPage && !data?.length) {
            setPage(lastPage)
          } else {
            applyRoutes(data, count)
          }
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(toUserMessage(loadError, LOAD_ERROR))
          setRoutes([])
          setTotalRoutes(0)
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, user?.id, refreshKey, applyRoutes, fetchOwnRoutes, detailMode, page])

  const loadRouteGeometry = async (route) => {
    if (route.geojson?.features?.length) return route

    setRouteActionId(route.id)
    try {
      const fetchDetails = (fields) =>
        withTimeout(
          supabase.from('saved_routes').select(fields).eq('id', route.id).eq('user_id', user.id).maybeSingle()
        )
      let result = await fetchDetails(DETAIL_FIELDS)
      if (result.error && isMissingColumnError(result.error.message)) {
        result = await fetchDetails(DETAIL_FIELDS_LEGACY)
      }
      if (result.error) throw new Error(result.error.message)
      if (!result.data) throw new Error('Trasa nie istnieje lub nie masz do niej dostępu.')

      const hydrated = mapSavedRouteRow(result.data)
      setRoutes((current) => current.map((item) => (item.id === hydrated.id ? hydrated : item)))
      return hydrated
    } finally {
      setRouteActionId(null)
    }
  }

  const handleRouteAction = async (route, action) => {
    if (!action || routeActionId) return
    setRouteError(null)
    try {
      const hydrated = await loadRouteGeometry(route)
      await action(hydrated)
    } catch (actionError) {
      const message = toUserMessage(actionError, 'Nie udało się wczytać trasy. Spróbuj ponownie za chwilę.')
      setRouteError({ routeId: route.id, message })
    }
  }

  // One change at a time; a failed one keeps the typed text and says so on the card.
  const runChange = async (routeId, fallback, change) => {
    if (changingId) return
    setChangingId(routeId)
    setRouteError(null)
    try {
      await change()
    } catch (changeError) {
      setRouteError({ routeId, message: toUserMessage(changeError, fallback) })
    } finally {
      setChangingId(null)
    }
  }

  const updateOwnRoute = async (routeId, values) => {
    // .select() returns the changed rows: without it RLS can fake success at 0 rows.
    const { data, error: updateError } = await saveChange(
      supabase.from('saved_routes').update(values).eq('id', routeId).eq('user_id', user.id).select('id')
    )
    if (updateError) throw new Error(updateError.message)
    if (!data?.length) throw new Error('Nie zapisano zmiany. Odśwież listę i sprawdź, czy trasa nadal istnieje.')
  }

  const handleDelete = (routeId) => {
    if (!window.confirm('Usunąć zapisaną trasę?')) return
    void runChange(routeId, 'Nie udało się usunąć trasy. Spróbuj ponownie za chwilę.', async () => {
      const { data, error: deleteError } = await saveChange(
        supabase.from('saved_routes').delete().eq('id', routeId).eq('user_id', user.id).select('id')
      )
      if (deleteError) throw new Error(deleteError.message)
      if (!data?.length) throw new Error('Nie usunięto trasy. Odśwież listę i sprawdź, czy nadal istnieje.')

      setRoutes((current) => current.filter((route) => route.id !== routeId))
      setTotalRoutes((current) => Math.max(0, current - 1))
      if (routes.length === 1 && page > 0) setPage((current) => current - 1)
      setMenuOpenId((current) => (current === routeId ? null : current))
      onRouteRemoved?.(routeId)
    })
  }

  const handleRenameSave = (routeId) => {
    const nextName = clampText(renameValue, ROUTE_NAME_MAX)
    if (!nextName) {
      setRouteError({ routeId, message: 'Nazwa nie może być pusta.' })
      return
    }
    void runChange(routeId, 'Nie udało się zmienić nazwy. Spróbuj ponownie za chwilę.', async () => {
      await updateOwnRoute(routeId, { name: nextName })
      setRoutes((current) => current.map((route) => (route.id === routeId ? { ...route, name: nextName } : route)))
      setRenamingId(null)
      setRenameValue('')
    })
  }

  const handleTogglePublic = (route) => {
    setShareInfo('')
    const nextPublic = !route.isPublic
    void runChange(route.id, 'Nie udało się zmienić udostępniania. Spróbuj ponownie za chwilę.', async () => {
      const { data: shareToken, error: updateError } = await saveChange(
        supabase.rpc('set_route_sharing', { p_route_id: route.id, p_enabled: nextPublic })
      )
      if (updateError) throw new Error(updateError.message)
      if (nextPublic && !shareToken) throw new Error('Nie otrzymaliśmy linku do trasy. Spróbuj ponownie.')

      setRoutes((current) =>
        current.map((item) =>
          item.id === route.id ? { ...item, isPublic: nextPublic, shareToken: nextPublic ? shareToken : null } : item
        )
      )

      if (nextPublic) {
        const shareUrl = buildShareUrl(getAppOrigin(), shareToken)
        try {
          await navigator.clipboard.writeText(shareUrl)
          setShareInfo('Link udostępniania skopiowany do schowka.')
        } catch {
          setShareInfo(`Udostępniono: ${shareUrl}`)
        }
      } else {
        setShareInfo('Udostępnianie wyłączone. Poprzedni link przestał działać.')
      }
    })
  }

  const handleToggleFavorite = (route) => {
    const nextFavorite = !route.isFavorite
    void runChange(route.id, 'Nie udało się zmienić ulubionych. Spróbuj ponownie za chwilę.', async () => {
      await updateOwnRoute(route.id, { is_favorite: nextFavorite })
      setRoutes((current) =>
        current.map((item) => (item.id === route.id ? { ...item, isFavorite: nextFavorite } : item))
      )
    })
  }

  const handleTagsSave = (routeId) => {
    const tags = normalizeTags(tagValue)
    void runChange(routeId, 'Nie udało się zapisać tagów. Spróbuj ponownie za chwilę.', async () => {
      await updateOwnRoute(routeId, { tags })
      setRoutes((current) => current.map((route) => (route.id === routeId ? { ...route, tags } : route)))
      setTagEditingId(null)
      setTagValue('')
    })
  }

  if (!isAuthenticated) {
    return (
      <div className="rounded-[22px] border border-[#e6dfb4] bg-cream p-4 text-[15px] text-ink-muted">
        Zaloguj się, aby zapisywać i wczytywać swoje trasy.
      </div>
    )
  }

  const visibleRoutes = detailMode ? routes.filter((route) => route.id === activeRouteId) : routes
  const views = viewsFor(routes.map((route) => route.id))
  const stamps = stampsFor(routes.map((route) => route.id))
  const totalPages = Math.max(1, Math.ceil(totalRoutes / PAGE_SIZE))
  const filters = [
    { value: 'all', label: 'Wszystkie' },
    { value: 'favorite', label: 'Ulubione' },
    { value: 'loop', label: 'Pętle' },
    { value: 'atob', label: 'A → B' },
    { value: 'public', label: 'Udostępnione' },
  ]

  return (
    <div className="space-y-3 text-ink">
      {detailMode && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[15px] font-bold">Wczytana trasa</p>
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              className="tap press flex h-10 items-center gap-1 rounded-full px-3 text-sm font-semibold text-ink hover:bg-ink/5"
            >
              <IconArrowLeft size={16} stroke={2.2} /> Lista
            </button>
          )}
        </div>
      )}

      {!detailMode && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            {(routes.length > 0 || searchTerm || filterMode !== 'all') && (
              <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-sand bg-cream px-4 focus-within:border-sage focus-within:shadow-[0_0_0_4px_rgba(96,108,56,0.18)]">
                <IconSearch size={17} stroke={2.2} className="shrink-0 text-ink" aria-hidden="true" />
                <input
                  value={searchTerm}
                  onChange={(event) => {
                    setSearchTerm(event.target.value)
                    setPage(0)
                  }}
                  placeholder="Szukaj po nazwie"
                  aria-label="Szukaj tras"
                  className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#6f764c]"
                />
              </label>
            )}
            <button
              type="button"
              onClick={loadRoutes}
              aria-label="Odśwież listę"
              className="press ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-ink/5"
            >
              <IconRefresh size={18} stroke={2.2} />
            </button>
          </div>
          {(routes.length > 0 || searchTerm || filterMode !== 'all') && (
            <>
              <div className="no-scrollbar -mx-1 !-mb-1 !mt-1 flex items-center gap-0.5 overflow-x-auto px-1 py-1">
                {filters.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={filterMode === filter.value}
                    onClick={() => {
                      setFilterMode(filter.value)
                      setPage(0)
                    }}
                    className={`tap press h-9 shrink-0 rounded-full px-[11px] text-[13px] font-semibold ${
                      filterMode === filter.value ? 'bg-ink text-vanilla' : 'text-ink hover:bg-ink/5'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-sand/70 pt-1.5 text-[13px]">
                <p className="text-ink-muted">{countLabel(totalRoutes)}</p>
                <select
                  value={sortMode}
                  onChange={(event) => {
                    setSortMode(event.target.value)
                    setPage(0)
                  }}
                  aria-label="Sortowanie"
                  className="-my-1 -mr-1 h-11 rounded-full bg-transparent px-1 text-right font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-sage"
                >
                  <option value="newest">Najnowsze</option>
                  <option value="favorite">Ulubione najpierw</option>
                  <option value="distance">Najdłuższe</option>
                </select>
              </div>
            </>
          )}
        </div>
      )}

      {isLoading && (
        <div className="space-y-2">
          {isSlow && <Notice>{SLOW_MESSAGE}</Notice>}
          <div className="h-[146px] animate-pulse rounded-[14px] bg-vanilla-deep" />
          <div className="h-[146px] animate-pulse rounded-[14px] bg-vanilla-deep" />
        </div>
      )}
      {error && !isLoading && (
        <Notice tone="error" onRetry={loadRoutes}>
          {error}
        </Notice>
      )}
      {shareInfo && (
        <p className="rounded-2xl border border-[#b5cf6b] bg-sage-soft px-4 py-3 text-sm font-medium text-[#3f4a1f]">
          {shareInfo}
        </p>
      )}

      {!isLoading && visibleRoutes.length === 0 && !error && (
        <div className="px-4 py-6 text-center text-[15px] text-ink-muted">
          <img src={STICKERS.kubek} alt="" className="mx-auto mb-3 h-24 w-24 -rotate-6 object-contain" />
          {detailMode ? 'Nie znaleziono tej trasy.' : 'Brak zapisanych tras. Wyznacz trasę i zapisz ją.'}
        </div>
      )}

      <ul className="space-y-2.5">
        {visibleRoutes.map((route) => {
          const index = routes.indexOf(route)
          const feature = route.geojson?.features?.[0]
          const needsNavRefresh = feature && !routeHasTurnByTurnInstructions(feature)
          const isActive = activeRouteId === route.id || detailMode
          const thumb = routeThumbnail(feature)
          const menuOpen = menuOpenId === route.id

          return (
            <li key={route.id} className={`rounded-[14px] bg-cream p-2.5 shadow-[0_1px_2px_rgba(40,54,24,0.16),0_10px_22px_-14px_rgba(40,54,24,0.4)] transition-shadow duration-200 ${isActive ? 'ring-[2.5px] ring-sage' : ''}`}>
              <div className="flex gap-3">
                <div className="relative w-[92px] shrink-0 overflow-hidden rounded-md bg-sage-soft">
                  <img src={views[index]} alt="" width="216" height="270" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                  {thumb && (
                    <svg
                      role="img"
                      aria-label="Kształt trasy"
                      viewBox="0 0 64 64"
                      className="absolute inset-0 h-full w-full bg-ink/10"
                    >
                      {[
                        ['#fefae0', 5.5],
                        ['#ee5a36', 2.8],
                      ].map(([color, width]) => (
                        <path key={color} d={thumb.d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
                      ))}
                      <circle cx={thumb.start[0]} cy={thumb.start[1]} r="3.4" fill="#731414" stroke="#fefae0" strokeWidth="1.6" />
                    </svg>
                  )}
                </div>

                <div className="flex min-h-[116px] min-w-0 flex-1 flex-col">
                  {renamingId === route.id ? (
                    <div className="flex gap-1.5">
                      <input
                        value={renameValue}
                        maxLength={ROUTE_NAME_MAX}
                        onChange={(event) => setRenameValue(event.target.value)}
                        className="h-11 min-w-0 flex-1 rounded-xl border border-sand bg-vanilla px-3 text-[16px] outline-none focus:border-sage"
                        aria-label="Nowa nazwa trasy"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameSave(route.id)}
                        disabled={Boolean(changingId)}
                        className="press h-11 rounded-full bg-ink px-3 text-sm font-bold text-vanilla disabled:opacity-60"
                      >
                        {changingId === route.id ? 'Zapisywanie…' : 'Zapisz'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(null)
                          setRenameValue('')
                        }}
                        aria-label="Anuluj zmianę nazwy"
                        className="tap press -mr-1 grid h-11 w-8 shrink-0 place-items-center rounded-full text-ink hover:bg-ink/5"
                      >
                        <IconX size={16} stroke={2.4} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="break-words text-[16px] font-bold leading-snug [text-wrap:pretty]">{route.name}</p>
                        {route.distanceKm != null && (
                          <p className="mt-1 font-display text-[24px] leading-none text-wine">
                            {route.distanceKm.toFixed(1).replace('.', ',')}
                            <span className="font-sans text-[13px] font-bold normal-case tracking-normal text-ink"> km</span>
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(route)}
                        aria-pressed={route.isFavorite}
                        aria-label={route.isFavorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}
                        title={route.isFavorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}
                        className="press -mr-0.5 -mt-0.5 shrink-0 rounded-md p-0.5 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[#119da4]"
                      >
                        <Stamp kind={stamps[index]} on={route.isFavorite} />
                      </button>
                    </div>
                  )}
                  <p className="mt-1 text-[13px] text-[#4d5a2b]" title={formatDate(route.createdAt)}>
                    {route.mode === 'Loop' ? 'Pętla' : 'A → B'}
                    {route.createdAt && ` · ${formatDay(route.createdAt)}`}
                    {route.isPublic && (
                      <span className="whitespace-nowrap font-semibold text-sage">
                        {' · '}
                        <IconLink size={13} stroke={2.4} className="inline align-[-2px]" aria-hidden="true" /> link aktywny
                      </span>
                    )}
                  </p>
                  {route.tags.length > 0 && tagEditingId !== route.id && (
                    <p className="break-words text-[13px] text-[#4d5a2b]">{route.tags.join(', ')}</p>
                  )}
                  {tagEditingId === route.id && (
                    <div className="mt-2 flex gap-1.5">
                      <input
                        value={tagValue}
                        maxLength={TAGS_MAX * (TAG_MAX + 2)}
                        onChange={(event) => setTagValue(event.target.value)}
                        placeholder="tagi po przecinku"
                        aria-label="Tagi trasy"
                        className="h-11 min-w-0 flex-1 rounded-xl border border-sand bg-vanilla px-3 text-[16px] outline-none focus:border-sage"
                      />
                      <button
                        type="button"
                        onClick={() => handleTagsSave(route.id)}
                        disabled={Boolean(changingId)}
                        className="press h-11 rounded-full bg-ink px-3 text-sm font-bold text-vanilla disabled:opacity-60"
                      >
                        {changingId === route.id ? 'Zapisywanie…' : 'Zapisz'}
                      </button>
                    </div>
                  )}
                  {needsNavRefresh && (
                    <p className="mt-1 text-xs text-[#7d4312]">Starsza trasa — przy starcie odświeżymy nawigację.</p>
                  )}

                  <div className="mt-auto flex items-center gap-1 pt-2.5">
                    {onRideRoute && (
                      <button
                        type="button"
                        onClick={() => handleRouteAction(route, onRideRoute)}
                        disabled={isPreparingRide || Boolean(routeActionId)}
                        className="tap press flex h-10 items-center justify-center gap-1.5 rounded-full bg-leaf px-4 text-sm font-bold text-ink hover:bg-[#a9c65c] disabled:opacity-60"
                      >
                        <IconPlayerPlayFilled size={13} />
                        {isPreparingRide || routeActionId === route.id ? 'Przygotowanie…' : 'Jedź'}
                      </button>
                    )}
                    {!detailMode && (
                      <button
                        type="button"
                        onClick={() => handleRouteAction(route, onLoadRoute)}
                        disabled={Boolean(routeActionId)}
                        className={`tap press flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-bold hover:bg-ink/5 ${
                          activeRouteId === route.id ? 'text-sage' : 'text-ink'
                        }`}
                      >
                        {activeRouteId === route.id ? (
                          <IconCheck size={16} stroke={2.6} />
                        ) : (
                          <IconMap size={16} stroke={2.2} />
                        )}
                        {activeRouteId === route.id ? 'Na mapie' : 'Pokaż'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMenuOpenId((current) => (current === route.id ? null : route.id))}
                      aria-expanded={menuOpen}
                      aria-label="Więcej opcji"
                      className={`tap press ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full ${
                        menuOpen ? 'bg-ink text-vanilla' : 'text-ink hover:bg-ink/5'
                      }`}
                    >
                      <IconDots size={18} stroke={2.4} />
                    </button>
                  </div>
                </div>
              </div>

              {routeError?.routeId === route.id && (
                <Notice tone="error" className="mt-3">
                  {routeError.message}
                </Notice>
              )}
              {changingId === route.id && (
                <p role="status" className="mt-3 flex items-center gap-2 text-[13px] font-semibold text-ink-muted">
                  <Spinner /> Zapisywanie zmiany…
                </p>
              )}

              {menuOpen && (
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-sand/70 pt-2.5">
                  {onOpenOnPhone && (
                    <MenuButton
                      icon={IconDeviceMobile}
                      onClick={() => handleRouteAction(route, onOpenOnPhone)}
                      disabled={Boolean(routeActionId)}
                    >
                      Na telefonie
                    </MenuButton>
                  )}
                  <MenuButton
                    icon={IconPencil}
                    onClick={() => {
                      setRenamingId(route.id)
                      setRenameValue(route.name)
                    }}
                  >
                    Zmień nazwę
                  </MenuButton>
                  <MenuButton icon={route.isPublic ? IconLinkOff : IconLink} onClick={() => handleTogglePublic(route)}>
                    {route.isPublic ? 'Wyłącz link' : 'Udostępnij'}
                  </MenuButton>
                  <MenuButton
                    icon={IconTag}
                    onClick={() => {
                      setTagEditingId(route.id)
                      setTagValue(route.tags.join(', '))
                    }}
                  >
                    Tagi
                  </MenuButton>
                  <MenuButton icon={IconTrash} danger onClick={() => handleDelete(route.id)}>
                    Usuń
                  </MenuButton>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {!detailMode && totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={page === 0 || isLoading}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
            aria-label="Poprzednia strona"
            className="tap press grid h-10 w-10 place-items-center rounded-full border-[1.5px] border-ink/15 text-ink disabled:opacity-35"
          >
            <IconChevronLeft size={18} stroke={2.4} />
          </button>
          <span className="text-[13px] font-semibold text-ink-muted">
            {page + 1} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page + 1 >= totalPages || isLoading}
            onClick={() => setPage((current) => current + 1)}
            aria-label="Następna strona"
            className="tap press grid h-10 w-10 place-items-center rounded-full border-[1.5px] border-ink/15 text-ink disabled:opacity-35"
          >
            <IconChevronRight size={18} stroke={2.4} />
          </button>
        </div>
      )}
    </div>
  )
}

export default SavedRoutes
