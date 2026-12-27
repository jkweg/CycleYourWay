import { useCallback, useEffect, useMemo, useState } from 'react'
import { mapSavedRouteRow, supabase } from '../supabaseClient'
import { useAuth } from '../useAuth'
import { fetchAllPages } from '../lib/paginatedExport'
import { DISPLAY_NAME_MAX, HOME_AREA_MAX, clampText } from '../lib/dataLimits'
import { SLOW_MESSAGE, toUserMessage } from '../lib/userMessages'
import { useWaitedFor } from '../lib/useWaitedFor'
import { WRITE_TIMEOUT_MS, withTimeout } from '../lib/withTimeout'
import { IconDownload, IconLogout } from '@tabler/icons-react'
import LocalRideDrafts from './LocalRideDrafts'
import Sheet from './ui/Sheet'
import { Button, Card, Field, Notice, SectionTitle, Segmented, Spinner } from './ui/controls'
import { Stamp } from './ui/ornaments'
import { stampsFor, viewsFor } from '../lib/ornaments'
import {
  CLIMB_PREFERENCES,
  DEFAULT_CLIMB_PREFERENCE,
  DEFAULT_FITNESS_LEVEL,
  DEFAULT_RIDE_STYLE,
  DEFAULT_SURFACE_PREFERENCE,
  FITNESS_LEVELS,
  RIDE_STYLES,
  SURFACE_PREFERENCES,
} from '../lib/routePreferences'

const ROUTE_SELECT =
  'id, name, mode, distance_km, duration_seconds, share_enabled, share_token, is_favorite, tags, created_at'
const ROUTE_SELECT_LEGACY = 'id, name, mode, distance_km, duration_seconds, is_public, created_at'

const EXPORT_TIMEOUT_MS = 45_000

const PROFILE_SELECT = [
  'display_name',
  'prefer_avoid_main_roads',
  'default_loop_distance_km',
  'ride_style',
  'fitness_level',
  'preferred_distance_km',
  'max_distance_km',
  'preferred_duration_min',
  'surface_preference',
  'climb_preference',
  'prefer_asphalt',
  'avoid_unpaved',
  'avoid_dark_routes',
  'home_area',
].join(', ')

function isMissingSchemaError(message) {
  const text = String(message || '').toLowerCase()
  return text.includes('schema cache') || text.includes('column') || text.includes('relation')
}

function clampNumber(value, min, max, fallback) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, Math.round(numeric)))
}

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' })
}

const formatKm = (km) => km.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min'
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours} h ${rest} min` : `${minutes} min`
}

function defaultProfile(email) {
  return {
    display_name: email?.split('@')[0] || '',
    prefer_avoid_main_roads: false,
    default_loop_distance_km: 30,
    ride_style: DEFAULT_RIDE_STYLE,
    fitness_level: DEFAULT_FITNESS_LEVEL,
    preferred_distance_km: 30,
    max_distance_km: 80,
    preferred_duration_min: 120,
    surface_preference: DEFAULT_SURFACE_PREFERENCE,
    climb_preference: DEFAULT_CLIMB_PREFERENCE,
    prefer_asphalt: false,
    avoid_unpaved: false,
    avoid_dark_routes: false,
    home_area: '',
  }
}

/** One of three equal tiles under the distance. Values like "12 h 5 min" break between the parts. */
function StatTile({ label, value, hint, color }) {
  const parts = String(value).match(/[^\s]+(\s(h|min)\+?)?/g) || ['—']
  return (
    <div className="flex min-w-0 flex-col rounded-[18px] px-3 py-3 text-ink sm:px-4" style={{ background: color }}>
      <dt className="order-2 mt-auto pt-2 text-[13px] font-bold leading-tight">{label}</dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5 font-display text-[26px] leading-[1.1] sm:text-[32px]">
        {parts.map((part) => {
          const [number, unit] = part.split(' ')
          return (
            <span key={part} className="whitespace-nowrap">
              {number}
              {unit && <span className="font-sans text-[13px] font-bold normal-case tracking-normal"> {unit}</span>}
            </span>
          )
        })}
      </dd>
      {hint && <dd className="order-3 mt-0.5 text-[12px] leading-tight">{hint}</dd>}
    </div>
  )
}

function EmptyState({ children }) {
  return (
    <p className="rounded-[22px] border border-dashed border-sand px-4 py-5 text-center text-sm text-ink-muted">
      {children}
    </p>
  )
}

/** A lower version of the postcard from saved routes. */
function ListRow({ view, title, distance, meta, tags = [], stamp }) {
  return (
    <li className="flex gap-3 rounded-[14px] bg-cream p-2 shadow-[0_1px_2px_rgba(40,54,24,0.16),0_10px_22px_-14px_rgba(40,54,24,0.4)]">
      <span className="relative min-h-[60px] w-[60px] shrink-0 overflow-hidden rounded-md bg-sage-soft">
        <img
          src={view}
          alt=""
          width="216"
          height="270"
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      </span>
      <span className="min-w-0 flex-1 self-center">
        <strong className="line-clamp-2 text-[15px] leading-snug text-ink [overflow-wrap:anywhere]">{title}</strong>
        <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[13px] text-[#4d5a2b]">
          {distance && (
            <span className="whitespace-nowrap font-display text-[19px] leading-tight text-wine">
              {distance}
              <span className="font-sans text-[13px] font-bold normal-case tracking-normal text-ink"> km</span>
            </span>
          )}
          <span>{meta.filter(Boolean).join(' · ')}</span>
        </span>
        {tags.length > 0 && <span className="block text-[13px] text-[#4d5a2b] [overflow-wrap:anywhere]">{tags.join(', ')}</span>}
      </span>
      {stamp != null && (
        <span className="shrink-0 self-start">
          <Stamp kind={stamp} on />
          <span className="sr-only">Ulubiona</span>
        </span>
      )}
    </li>
  )
}

function ChoiceGroup({ label, items, value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-bold text-ink">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={value === item.id}
            onClick={() => onChange(item.id)}
            className={`press h-11 rounded-full px-4 text-[15px] font-semibold ${
              value === item.id ? 'bg-ink text-vanilla' : 'border-[1.5px] border-sand bg-transparent text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Toggle({ label, checked, onChange }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 px-4 py-3 text-[15px] text-ink">
      <span>{label}</span>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-sand transition-colors duration-200 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-cream after:shadow after:transition-transform after:duration-200 after:ease-[var(--ease-out)] peer-checked:bg-sage peer-checked:after:translate-x-5 peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#119da4]"
      />
    </label>
  )
}

function findLabel(items, id, fallback) {
  return items.find((item) => item.id === id)?.label || fallback
}

const HEADER = { color: '#f9cfc8', sticker: 'kubek' }

function ProfileModal({ isOpen, onClose, onApplied, onOpenPrivacy, onOpenTerms, onOpenRideDraft }) {
  const { user, isAuthenticated, logout } = useAuth()
  // Auth events replace the user object; only a different account may reload the form.
  const userId = user?.id
  const userEmail = user?.email
  const [profile, setProfile] = useState(() => defaultProfile(userEmail))
  const [routes, setRoutes] = useState([])
  const [rides, setRides] = useState([])
  const [activeTab, setActiveTab] = useState('dashboard')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  // Without the real profile the form would show defaults and saving would overwrite it.
  const [loadError, setLoadError] = useState('')
  const [ridesFailed, setRidesFailed] = useState(false)
  const isSlow = useWaitedFor(isLoading, 5000)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [accountStats, setAccountStats] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const loadAccount = useCallback(async () => {
    if (!isAuthenticated || !userId) return

    setIsLoading(true)
    setLoadError('')
    setError('')
    setInfo('')
    setConfirmDelete(false)

    try {
      const [profileResult, routeResult, ridesResult, statsResult] = await withTimeout(Promise.all([
        supabase.from('profiles').select(PROFILE_SELECT).eq('id', userId).maybeSingle(),
        supabase
          .from('saved_routes')
          .select(ROUTE_SELECT)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(8),
        supabase
          .from('rides')
          .select('id, route_name, mode, distance_meters, duration_seconds, avg_speed_kmh, completed_at')
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(8),
        supabase.rpc('get_own_account_stats'),
      ]))

      if (profileResult.error) {
        throw new Error(profileResult.error.message)
      }

      if (profileResult.data) {
        setProfile({ ...defaultProfile(userEmail), ...profileResult.data })
      } else {
        setProfile(defaultProfile(userEmail))
      }

      if (routeResult.error) {
        if (isMissingSchemaError(routeResult.error.message)) {
          const legacyRoutes = await withTimeout(
            supabase
              .from('saved_routes')
              .select(ROUTE_SELECT_LEGACY)
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(8)
          )
          if (legacyRoutes.error) throw new Error(legacyRoutes.error.message)
          setRoutes((legacyRoutes.data || []).map(mapSavedRouteRow))
        } else {
          throw new Error(routeResult.error.message)
        }
      } else {
        setRoutes((routeResult.data || []).map(mapSavedRouteRow))
      }

      setRidesFailed(Boolean(ridesResult.error))
      setRides(ridesResult.data || [])
      setAccountStats(statsResult.error ? null : statsResult.data)
    } catch (accountError) {
      setLoadError(toUserMessage(accountError, 'Nie udało się wczytać danych konta. Spróbuj ponownie za chwilę.'))
    } finally {
      setIsLoading(false)
    }
  }, [isAuthenticated, userId, userEmail])

  useEffect(() => {
    if (!isOpen) return
    Promise.resolve().then(() => {
      void loadAccount()
    })
  }, [isOpen, loadAccount])

  const stats = useMemo(() => {
    const rideDistance = rides.reduce((sum, ride) => sum + (Number(ride.distance_meters) || 0), 0)
    const rideSeconds = rides.reduce((sum, ride) => sum + (Number(ride.duration_seconds) || 0), 0)
    const favoriteRoutes = routes.filter((route) => route.isFavorite).length
    return accountStats
      ? {
          routes: Number(accountStats.routes || 0),
          favoriteRoutes: Number(accountStats.favoriteRoutes || 0),
          rides: Number(accountStats.rides || 0),
          rideDistance: formatKm(Number(accountStats.rideDistanceMeters || 0) / 1000),
          rideTime: formatDuration(Number(accountStats.rideDurationSeconds || 0)),
        }
      : {
          routes: `${routes.length}${routes.length === 8 ? '+' : ''}`,
          favoriteRoutes: `${favoriteRoutes}${routes.length === 8 ? '+' : ''}`,
          rides: ridesFailed ? '—' : `${rides.length}${rides.length === 8 ? '+' : ''}`,
          rideDistance: ridesFailed ? '—' : `${formatKm(rideDistance / 1000)}${rides.length === 8 ? '+' : ''}`,
          rideTime: ridesFailed ? '—' : `${formatDuration(rideSeconds)}${rides.length === 8 ? '+' : ''}`,
        }
  }, [accountStats, rides, ridesFailed, routes])

  const updateProfile = (key, value) => {
    setProfile((current) => ({ ...current, [key]: value }))
  }

  const handleSave = async (event) => {
    event.preventDefault()
    if (!user?.id) return

    setIsSaving(true)
    setError('')
    setInfo('')

    const payload = {
      id: user.id,
      display_name: clampText(profile.display_name, DISPLAY_NAME_MAX) || null,
      prefer_avoid_main_roads: Boolean(profile.prefer_avoid_main_roads),
      default_loop_distance_km: clampNumber(profile.default_loop_distance_km, 5, 200, 30),
      ride_style: profile.ride_style || DEFAULT_RIDE_STYLE,
      fitness_level: profile.fitness_level || DEFAULT_FITNESS_LEVEL,
      preferred_distance_km: clampNumber(profile.preferred_distance_km, 5, 250, 30),
      max_distance_km: clampNumber(profile.max_distance_km, 5, 300, 80),
      preferred_duration_min: clampNumber(profile.preferred_duration_min, 15, 1440, 120),
      surface_preference: profile.surface_preference || DEFAULT_SURFACE_PREFERENCE,
      climb_preference: profile.climb_preference || DEFAULT_CLIMB_PREFERENCE,
      prefer_asphalt: Boolean(profile.prefer_asphalt),
      avoid_unpaved: Boolean(profile.avoid_unpaved),
      avoid_dark_routes: Boolean(profile.avoid_dark_routes),
      home_area: clampText(profile.home_area, HOME_AREA_MAX) || null,
    }

    try {
      const { error: upsertError } = await withTimeout(
        supabase.from('profiles').upsert(payload),
        WRITE_TIMEOUT_MS,
        'Serwer nie potwierdził zapisu. Zmiany zostały w formularzu, spróbuj zapisać ponownie.'
      )
      if (upsertError) throw new Error(upsertError.message)

      setProfile({ ...defaultProfile(userEmail), ...payload })
      setInfo('Zapisano profil i preferencje planowania.')
      onApplied?.(payload)
    } catch (saveError) {
      setError(
        toUserMessage(saveError, 'Nie udało się zapisać profilu. Zmiany zostały w formularzu, spróbuj ponownie za chwilę.')
      )
    } finally {
      setIsSaving(false)
    }
  }

  const handleExportData = async () => {
    if (!user?.id || isExporting) return
    setIsExporting(true)
    setError('')
    setInfo('Przygotowujemy kompletny eksport danych…')
    try {
      const fetchResource = (table, orderColumn) =>
        fetchAllPages(async (from, to) => {
          const { data, error: fetchError } = await withTimeout(
            supabase
              .from(table)
              .select('*')
              .eq('user_id', user.id)
              .order(orderColumn, { ascending: true })
              .order('id', { ascending: true })
              .range(from, to),
            EXPORT_TIMEOUT_MS
          )
          if (fetchError) throw new Error(fetchError.message)
          return data || []
        })
      const [profileResult, allRoutes, allRides] = await Promise.all([
        withTimeout(supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(), EXPORT_TIMEOUT_MS),
        fetchResource('saved_routes', 'created_at'),
        fetchResource('rides', 'created_at'),
      ])
      if (profileResult.error) throw new Error(profileResult.error.message)

      const payload = {
        format: 'cycle-your-way-account-export',
        version: 1,
        exportedAt: new Date().toISOString(),
        user: {
          id: user.id,
          email: user.email,
          createdAt: user.created_at || null,
          lastSignInAt: user.last_sign_in_at || null,
        },
        profile: profileResult.data,
        routes: allRoutes,
        rides: allRides,
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `cycle-your-way-data-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      setInfo(`Wyeksportowano ${allRoutes.length} tras i ${allRides.length} jazd.`)
    } catch (exportError) {
      setInfo('')
      setError(toUserMessage(exportError, 'Nie udało się przygotować eksportu. Spróbuj ponownie za chwilę.'))
    } finally {
      setIsExporting(false)
    }
  }

  const handleLogout = async () => {
    setError('')
    try {
      await withTimeout(logout(), WRITE_TIMEOUT_MS)
      onClose()
    } catch (logoutError) {
      setError(toUserMessage(logoutError, 'Nie udało się wylogować. Spróbuj ponownie za chwilę.'))
    }
  }

  const handleDeleteAccount = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      setInfo('')
      setError('Potwierdź usunięcie konta — usuniemy profil, trasy i historię jazd.')
      return
    }

    setIsDeleting(true)
    setError('')
    setInfo('')

    try {
      const { error: rpcError } = await withTimeout(
        supabase.rpc('delete_own_account'),
        WRITE_TIMEOUT_MS,
        'Serwer nie potwierdził usunięcia konta. Zaloguj się ponownie i sprawdź, zanim spróbujesz jeszcze raz.'
      )
      if (rpcError) throw new Error(rpcError.message)
      await withTimeout(logout(), WRITE_TIMEOUT_MS)
      onClose()
    } catch (deleteError) {
      setError(toUserMessage(deleteError, 'Nie udało się usunąć konta. Spróbuj ponownie za chwilę.'))
    } finally {
      setIsDeleting(false)
    }
  }

  const tabs = [
    { value: 'dashboard', label: 'Przegląd' },
    { value: 'profile', label: 'Profil' },
    { value: 'privacy', label: 'Prywatność' },
  ]
  const displayName = profile.display_name || user?.email?.split('@')[0] || 'Rowerzysta'
  const recentRoutes = routes.slice(0, 6)
  const routeViews = viewsFor(recentRoutes.map((route) => route.id))
  const routeStamps = stampsFor(recentRoutes.map((route) => route.id))
  const rideViews = viewsFor(rides.map((ride) => ride.id))

  const footer =
    activeTab === 'profile' && !loadError ? (
      <Button type="submit" form="profile-form" className="w-full" disabled={isSaving || isDeleting || isLoading}>
        {isSaving && <Spinner />}
        {isSaving ? 'Zapisywanie…' : 'Zapisz profil'}
      </Button>
    ) : null

  const logoutButton = (
    <Button tone="outline" className="w-full" onClick={handleLogout}>
      <IconLogout size={18} stroke={2.2} />
      Wyloguj się
    </Button>
  )

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      eyebrow="Moje konto"
      title={displayName}
      description={user?.email}
      size="lg"
      header={HEADER}
      footer={footer}
    >
      <div className="space-y-5">
        <Segmented label="Sekcje konta" value={activeTab} onChange={setActiveTab} options={tabs} />

        {error && <Notice tone="error">{error}</Notice>}
        {info && <Notice tone="success">{info}</Notice>}

        {isLoading ? (
          <div className="space-y-3" aria-label="Ładowanie danych konta">
            {isSlow && <Notice>{SLOW_MESSAGE}</Notice>}
            <div className="h-24 w-3/4 animate-pulse rounded-[18px] bg-vanilla-deep" />
            <div className="grid grid-cols-3 gap-2">
              <div className="h-24 animate-pulse rounded-[18px] bg-vanilla-deep" />
              <div className="h-24 animate-pulse rounded-[18px] bg-vanilla-deep" />
              <div className="h-24 animate-pulse rounded-[18px] bg-vanilla-deep" />
            </div>
            <div className="h-20 animate-pulse rounded-[14px] bg-vanilla-deep" />
            <div className="h-20 animate-pulse rounded-[14px] bg-vanilla-deep" />
          </div>
        ) : (
          <>
            {loadError && activeTab !== 'privacy' && (
              <>
                <Notice tone="error" onRetry={loadAccount}>
                  {loadError}
                </Notice>
                {logoutButton}
              </>
            )}

            {activeTab === 'dashboard' && !loadError && (
              <div className="space-y-5">
                <section aria-label="Twoje statystyki">
                  <dl>
                    <div>
                      <dt className="text-[15px] font-bold text-ink">Przejechane</dt>
                      <dd className="mt-1 whitespace-nowrap font-display text-[clamp(56px,20vw,112px)] leading-[1.05] text-wine">
                        {stats.rideDistance}
                        {stats.rideDistance !== '—' && <span className="font-sans text-[0.32em] font-bold normal-case text-ink"> km</span>}
                      </dd>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
                      <StatTile label="W siodle" value={stats.rideTime} color="#b4e1fb" />
                      <StatTile label="Jazdy" value={stats.rides} color="#cfe08f" />
                      <StatTile
                        label="Zapisane trasy"
                        value={stats.routes}
                        hint={`Ulubione: ${stats.favoriteRoutes}`}
                        color="#f3cf98"
                      />
                    </div>
                  </dl>
                </section>

                <section>
                  <SectionTitle
                    action={
                      <button
                        type="button"
                        onClick={() => setActiveTab('profile')}
                        className="tap press text-sm font-semibold text-rust underline underline-offset-4"
                      >
                        Edytuj
                      </button>
                    }
                  >
                    Twoje preferencje
                  </SectionTitle>
                  <div className="flex flex-wrap gap-2">
                    {[
                      findLabel(RIDE_STYLES, profile.ride_style, 'Gravel'),
                      findLabel(SURFACE_PREFERENCES, profile.surface_preference, 'Mieszana'),
                      `Podjazdy: ${findLabel(CLIMB_PREFERENCES, profile.climb_preference, 'Normalne').toLowerCase()}`,
                      `Pętla ${profile.default_loop_distance_km} km`,
                      `Zwykle ${profile.preferred_distance_km} km`,
                      `${profile.preferred_duration_min} min jazdy`,
                    ].map((label) => (
                      <span
                        key={label}
                        className="rounded-full border border-[#e6dfb4] bg-cream px-3 py-1.5 text-sm font-semibold text-ink"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                </section>

                <section>
                  <SectionTitle>Ostatnie jazdy</SectionTitle>
                  {ridesFailed ? (
                    <Notice tone="error" onRetry={loadAccount}>
                      Nie udało się wczytać historii jazd. Twoje jazdy są bezpieczne na koncie.
                    </Notice>
                  ) : rides.length === 0 ? (
                    <EmptyState>Po zakończeniu nawigacji jazdy pojawią się tutaj.</EmptyState>
                  ) : (
                    <ul className="space-y-2">
                      {rides.map((ride, index) => (
                        <ListRow
                          key={ride.id}
                          view={rideViews[index]}
                          title={ride.route_name || 'Jazda'}
                          distance={formatKm(Number(ride.distance_meters || 0) / 1000)}
                          meta={[
                            formatDate(ride.completed_at),
                            formatDuration(Number(ride.duration_seconds || 0)),
                            Number.isFinite(Number(ride.avg_speed_kmh)) && Number(ride.avg_speed_kmh) > 0
                              ? `${Number(ride.avg_speed_kmh).toFixed(1).replace('.', ',')} km/h`
                              : null,
                          ]}
                        />
                      ))}
                    </ul>
                  )}
                </section>

                <section>
                  <SectionTitle>Ostatnie trasy</SectionTitle>
                  {routes.length === 0 ? (
                    <EmptyState>Zapisane trasy pojawią się tutaj.</EmptyState>
                  ) : (
                    <ul className="space-y-2">
                      {recentRoutes.map((route, index) => (
                        <ListRow
                          key={route.id}
                          view={routeViews[index]}
                          title={route.name}
                          distance={route.distanceKm != null ? formatKm(route.distanceKm) : null}
                          meta={[route.mode === 'Loop' ? 'Pętla' : 'A → B']}
                          tags={route.tags}
                          stamp={route.isFavorite ? routeStamps[index] : undefined}
                        />
                      ))}
                    </ul>
                  )}
                </section>

                {logoutButton}
              </div>
            )}

            {activeTab === 'profile' && !loadError && (
              <form id="profile-form" className="space-y-4" onSubmit={handleSave}>
                <Card className="grid gap-4 sm:grid-cols-2 [&_input]:bg-vanilla">
                  <Field
                    id="profile-name"
                    label="Wyświetlana nazwa"
                    value={profile.display_name || ''}
                    maxLength={DISPLAY_NAME_MAX}
                    onChange={(event) => updateProfile('display_name', event.target.value)}
                  />
                  <Field
                    id="profile-area"
                    label="Okolica startowa"
                    value={profile.home_area || ''}
                    maxLength={HOME_AREA_MAX}
                    onChange={(event) => updateProfile('home_area', event.target.value)}
                    placeholder="np. Kraków, Grzegórzki"
                  />
                </Card>

                <Card className="space-y-5">
                  <ChoiceGroup
                    label="Styl jazdy"
                    items={RIDE_STYLES}
                    value={profile.ride_style || DEFAULT_RIDE_STYLE}
                    onChange={(value) => updateProfile('ride_style', value)}
                  />
                  <ChoiceGroup
                    label="Kondycja"
                    items={FITNESS_LEVELS}
                    value={profile.fitness_level || DEFAULT_FITNESS_LEVEL}
                    onChange={(value) => updateProfile('fitness_level', value)}
                  />
                  <ChoiceGroup
                    label="Nawierzchnia"
                    items={SURFACE_PREFERENCES}
                    value={profile.surface_preference || DEFAULT_SURFACE_PREFERENCE}
                    onChange={(value) => updateProfile('surface_preference', value)}
                  />
                  <ChoiceGroup
                    label="Podjazdy"
                    items={CLIMB_PREFERENCES}
                    value={profile.climb_preference || DEFAULT_CLIMB_PREFERENCE}
                    onChange={(value) => updateProfile('climb_preference', value)}
                  />

                </Card>

                <Card className="grid grid-cols-2 items-end gap-4 [&_input]:bg-vanilla">
                  <Field
                    id="profile-loop"
                    label="Domyślna pętla (km)"
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={200}
                    value={profile.default_loop_distance_km}
                    onChange={(event) => updateProfile('default_loop_distance_km', event.target.value)}
                  />
                  <Field
                    id="profile-typical"
                    label="Typowy dystans (km)"
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={250}
                    value={profile.preferred_distance_km}
                    onChange={(event) => updateProfile('preferred_distance_km', event.target.value)}
                  />
                  <Field
                    id="profile-max"
                    label="Maks. dystans (km)"
                    type="number"
                    inputMode="numeric"
                    min={5}
                    max={300}
                    value={profile.max_distance_km}
                    onChange={(event) => updateProfile('max_distance_km', event.target.value)}
                  />
                  <Field
                    id="profile-duration"
                    label="Czas jazdy (min)"
                    type="number"
                    inputMode="numeric"
                    min={15}
                    max={1440}
                    value={profile.preferred_duration_min}
                    onChange={(event) => updateProfile('preferred_duration_min', event.target.value)}
                  />
                </Card>

                <div className="pt-1">
                  <SectionTitle>Przy planowaniu</SectionTitle>
                  <div className="divide-y divide-ink/10 overflow-hidden rounded-[22px] border border-[#e6dfb4] bg-cream">
                    {[
                      ['prefer_avoid_main_roads', 'Unikaj dróg głównych'],
                      ['prefer_asphalt', 'Preferuj asfalt i drogi utwardzone'],
                      ['avoid_unpaved', 'Unikaj nieutwardzonych odcinków'],
                      ['avoid_dark_routes', 'Unikaj słabo oświetlonych tras'],
                    ].map(([key, label]) => (
                      <Toggle
                        key={key}
                        label={label}
                        checked={Boolean(profile[key])}
                        onChange={(checked) => updateProfile(key, checked)}
                      />
                    ))}
                  </div>
                </div>
              </form>
            )}

            {activeTab === 'privacy' && (
              <div className="space-y-4">
                <Card>
                  <h3 className="text-[17px] font-bold text-ink">Dokumenty</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                    Polityka prywatności i regulamin — też pod stałymi adresami na cycleyourway.pl.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button tone="outline" size="sm" onClick={() => onOpenPrivacy?.()}>
                      Polityka prywatności
                    </Button>
                    <Button tone="outline" size="sm" onClick={() => onOpenTerms?.()}>
                      Regulamin
                    </Button>
                  </div>
                </Card>

                <LocalRideDrafts userId={user?.id || null} onOpenDraft={onOpenRideDraft} />

                <Card>
                  <h3 className="text-[17px] font-bold text-ink">Eksport danych</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">
                    Pobierz plik JSON z profilem, trasami i historią jazd.
                  </p>
                  <Button tone="outline" size="sm" className="mt-3" disabled={isExporting} onClick={handleExportData}>
                    {isExporting ? <Spinner /> : <IconDownload size={16} stroke={2.2} />}
                    {isExporting ? 'Przygotowywanie…' : 'Eksportuj dane'}
                  </Button>
                </Card>

                <div className="rounded-[22px] border border-[#eba391] bg-[#fbe0d8] p-4">
                  <h3 className="text-[17px] font-bold text-wine">Usunięcie konta</h3>
                  <p className="mt-1 text-sm leading-relaxed text-wine">
                    Usuwa profil, zapisane trasy i historię jazd. Tej operacji nie da się cofnąć.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button tone="danger" size="sm" disabled={isDeleting || isSaving} onClick={handleDeleteAccount}>
                      {isDeleting && <Spinner />}
                      {isDeleting ? 'Usuwanie…' : confirmDelete ? 'Tak, usuń konto na zawsze' : 'Usuń konto'}
                    </Button>
                    {confirmDelete && !isDeleting && (
                      <Button
                        tone="ghost"
                        size="sm"
                        onClick={() => {
                          setConfirmDelete(false)
                          setError('')
                        }}
                      >
                        Anuluj
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

export default ProfileModal
